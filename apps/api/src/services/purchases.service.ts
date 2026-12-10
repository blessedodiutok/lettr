// Purchase workflows (Stage D, research only; off unless PURCHASE_WORKFLOWS_ENABLED).
//
//   Offer      SUBMITTED ─► COUNTERED ─► ACCEPTED (becomes a purchase) │ REJECTED │ WITHDRAWN │ EXPIRED
//   Purchase   AWAITING_RESERVATION ─► RESERVED ─► IN_PROGRESS ─► COMPLETED │ CANCELLED
//   Stage      PENDING ─► FUNDED ─► RELEASE_REQUESTED ─► RELEASED │ REFUNDED │ CANCELLED
//
// Money: every stage is paid into the escrow partner's account and paid out by the partner.
// Lettr only records what the partner reports (applyEscrowEvent), and every report is stored
// once in purchase_events, so retried webhooks change nothing. Release needs the seller to ask
// and the buyer to approve; the reservation deposit is released last, at completion.
// Cancelling refunds everything still held. Forfeiture rules for deposits are a legal question
// for the gates in docs/stages/STAGE_D.md, so this research build always refunds in full.

import { PURCHASE_RULES, splitPrice, type PurchasePlanKey } from "@lettr/utils";
import type { Prisma, PurchaseMilestoneStatus, PurchaseOfferStatus, PurchaseStatus, UserRole } from "@prisma/client";
import crypto from "node:crypto";
import { escrowProvider, mortgageProvider, trusteeProvider } from "../integrations/purchasePartners.js";
import { prisma } from "../lib/prisma.js";
import { createError } from "../middleware/errorHandler.js";
import { notify } from "./notify.js";

type Actor = { id: string; role: UserRole };
const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const LIVE: PurchaseStatus[] = ["AWAITING_RESERVATION", "RESERVED", "IN_PROGRESS"];
const HELD: PurchaseMilestoneStatus[] = ["FUNDED", "RELEASE_REQUESTED"];

const PARTY = { select: { id: true, firstName: true, lastName: true } } as const;
const LISTING = {
  select: { id: true, status: true, dealType: true, price: true, landlordId: true, property: { select: { title: true, lga: true, state: true, propertyType: true } } },
} as const;

const TRANSACTION_INCLUDE = {
  listing: LISTING,
  buyer: PARTY,
  seller: PARTY,
  milestones: { orderBy: { sequence: "asc" } },
  offer: { select: { id: true, amount: true, counterAmount: true, message: true } },
} satisfies Prisma.PurchaseTransactionInclude;

function escrow() {
  const provider = escrowProvider();
  if (!provider) throw createError("No escrow partner is configured.", 503, { code: "NO_ESCROW_PARTNER" });
  return provider;
}

function newReference() {
  return `PT-${crypto.randomBytes(4).readUInt32BE(0).toString(36).toUpperCase().padStart(6, "0").slice(-6)}`;
}

const name = (person: { firstName: string; lastName: string }) => `${person.firstName} ${person.lastName}`;

// ── Offers ─────────────────────────────────────────────────────────────────

export async function makeOffer(input: { listingId: string; amount: number; financing: "CASH" | "MORTGAGE"; message?: string }, actor: Actor, now = new Date()) {
  if (actor.role !== "TENANT" && actor.role !== "LANDLORD") throw createError("Only buyers can make offers.", 403);
  const listing = await prisma.listing.findUnique({ where: { id: input.listingId }, ...LISTING });
  if (!listing || listing.status !== "ACTIVE") throw createError("This property isn't on the market.", 409, { code: "NOT_ON_MARKET" });
  if (listing.landlordId === actor.id) throw createError("You can't make an offer on your own listing.", 403);
  const asking = Number(listing.price ?? 0);
  if (listing.dealType !== "SALE") {
    throw createError("Offers are for homes and land for sale.", 409, { code: "NOT_FOR_SALE" });
  }
  if (input.amount < asking * PURCHASE_RULES.minOfferShare) {
    throw createError(`Offers below ${Math.round(PURCHASE_RULES.minOfferShare * 100)}% of the asking price aren't sent.`, 400, { code: "OFFER_TOO_LOW" });
  }
  try {
    const offer = await prisma.purchaseOffer.create({
      data: {
        listingId: listing.id,
        buyerId: actor.id,
        sellerId: listing.landlordId,
        amount: input.amount,
        financing: input.financing,
        message: input.message,
        expiresAt: new Date(now.getTime() + PURCHASE_RULES.offerValidityDays * DAY_MS),
      },
    });
    await notify({ userId: listing.landlordId, type: "OFFER_MADE", title: "New offer", body: `An offer on "${listing.property.title}".`, link: "/purchases" });
    return offer;
  } catch (error) {
    if ((error as { code?: string }).code === "P2002") throw createError("You already have an open offer on this property.", 409, { code: "OFFER_OPEN" });
    throw error;
  }
}

type OfferAction = "ACCEPT" | "REJECT" | "COUNTER" | "WITHDRAW";

export async function respondToOffer(id: string, actor: Actor, input: { action: OfferAction; counterAmount?: number; plan?: PurchasePlanKey }, now = new Date()) {
  const offer = await prisma.purchaseOffer.findUnique({ where: { id } });
  if (!offer || (offer.buyerId !== actor.id && offer.sellerId !== actor.id)) throw createError("Offer not found.", 404);
  const isSeller = offer.sellerId === actor.id;

  if ((offer.status === "SUBMITTED" || offer.status === "COUNTERED") && offer.expiresAt < now) {
    await prisma.purchaseOffer.updateMany({ where: { id, status: offer.status }, data: { status: "EXPIRED" } });
    throw createError("This offer has expired.", 409, { code: "OFFER_EXPIRED" });
  }

  // Who may do what, from which status, and what it becomes.
  const allowed: Record<OfferAction, { from: string[]; by: "seller" | "buyer" | "either" }> = {
    ACCEPT: { from: [isSeller ? "SUBMITTED" : "COUNTERED"], by: "either" },
    REJECT: { from: ["SUBMITTED", "COUNTERED"], by: "seller" },
    COUNTER: { from: ["SUBMITTED"], by: "seller" },
    WITHDRAW: { from: ["SUBMITTED", "COUNTERED"], by: "buyer" },
  };
  const rule = allowed[input.action];
  if ((rule.by === "seller" && !isSeller) || (rule.by === "buyer" && isSeller) || !rule.from.includes(offer.status)) {
    throw createError("That isn't possible for this offer now.", 409, { code: "WRONG_STATUS" });
  }

  if (input.action === "ACCEPT") return accept(offer, isSeller ? Number(offer.amount) : Number(offer.counterAmount), input.plan ?? "RESERVE_AND_BALANCE", now);

  if (input.action === "COUNTER" && !input.counterAmount) throw createError("Enter your counter-offer.", 400);
  const status = input.action === "COUNTER" ? "COUNTERED" : input.action === "REJECT" ? "REJECTED" : "WITHDRAWN";
  const moved = await prisma.purchaseOffer.updateMany({
    where: { id, status: offer.status },
    data: {
      status,
      respondedAt: now,
      ...(input.action === "COUNTER" && { counterAmount: input.counterAmount, expiresAt: new Date(now.getTime() + PURCHASE_RULES.offerValidityDays * DAY_MS) }),
    },
  });
  if (moved.count === 0) throw createError("This offer changed. Refresh and try again.", 409, { code: "WRONG_STATUS" });
  await notify({
    userId: isSeller ? offer.buyerId : offer.sellerId,
    type: "OFFER_MADE",
    title: { COUNTERED: "Counter-offer received", REJECTED: "Offer declined", WITHDRAWN: "Offer withdrawn" }[status],
    body: "Open your purchases to see it.",
    link: "/purchases",
  });
  return prisma.purchaseOffer.findUniqueOrThrow({ where: { id } });
}

async function accept(offer: { id: string; status: string; listingId: string; buyerId: string; sellerId: string; financing: "CASH" | "MORTGAGE" }, price: number, plan: PurchasePlanKey, now: Date) {
  const stages = PURCHASE_RULES.plans[plan]?.stages;
  if (!stages) throw createError("Choose a payment plan.", 400);
  const amounts = splitPrice(Math.round(price), stages.map((stage) => stage.share));
  const reservationDueAt = new Date(now.getTime() + PURCHASE_RULES.reservationFundingHours * HOUR_MS);
  const provider = escrow();

  let transactionId: string;
  try {
    transactionId = await prisma.$transaction(async (tx) => {
      const moved = await tx.purchaseOffer.updateMany({ where: { id: offer.id, status: offer.status as PurchaseOfferStatus }, data: { status: "ACCEPTED", respondedAt: now } });
      if (moved.count === 0) throw createError("This offer changed. Refresh and try again.", 409, { code: "WRONG_STATUS" });
      const listing = await tx.listing.findUniqueOrThrow({ where: { id: offer.listingId }, select: { status: true } });
      if (listing.status !== "ACTIVE") throw createError("This property is no longer on the market.", 409, { code: "NOT_ON_MARKET" });
      const created = await tx.purchaseTransaction.create({
        data: {
          reference: newReference(),
          offerId: offer.id,
          listingId: offer.listingId,
          buyerId: offer.buyerId,
          sellerId: offer.sellerId,
          agreedPrice: price,
          plan,
          financing: offer.financing,
          escrowProvider: provider.name,
          reservationDueAt,
          milestones: {
            create: stages.map((stage, index) => ({
              sequence: index + 1,
              kind: stage.kind,
              label: stage.label,
              amount: amounts[index]!,
              dueAt: stage.kind === "RESERVATION_DEPOSIT" ? reservationDueAt : new Date(now.getTime() + stage.dueDays * DAY_MS),
            })),
          },
        },
        select: { id: true },
      });
      return created.id;
    });
  } catch (error) {
    if ((error as { code?: string }).code === "P2002") throw createError("This property is already in a purchase.", 409, { code: "PURCHASE_IN_PROGRESS" });
    throw error;
  }

  const transaction = await prisma.purchaseTransaction.findUniqueOrThrow({ where: { id: transactionId }, include: { ...TRANSACTION_INCLUDE, buyer: { select: { id: true, firstName: true, lastName: true, email: true } }, seller: { select: { id: true, firstName: true, lastName: true, email: true } } } });
  try {
    const account = await provider.openAccount({
      transactionReference: transaction.reference,
      agreedPrice: price,
      buyer: { id: transaction.buyer.id, email: transaction.buyer.email, name: name(transaction.buyer) },
      seller: { id: transaction.seller.id, email: transaction.seller.email, name: name(transaction.seller) },
    });
    const trustee = trusteeProvider();
    const appointed = trustee ? await trustee.appoint({ transactionReference: transaction.reference, propertyTitle: transaction.listing.property.title }) : null;
    await prisma.purchaseTransaction.update({
      where: { id: transactionId },
      data: { escrowAccountRef: account.accountRef, ...(appointed && { trusteeProvider: trustee!.name, trusteeRef: appointed.trusteeRef }) },
    });
  } catch (error) {
    await cancelInternal(transactionId, null, "The escrow account couldn't be opened.", now);
    console.error("Escrow account not opened:", error);
    throw createError("The escrow partner couldn't open an account. Nothing was charged; try again later.", 502, { code: "ESCROW_UNAVAILABLE" });
  }
  await Promise.all(
    [offer.buyerId, offer.sellerId].map((userId) =>
      notify({
        userId,
        type: "OFFER_MADE",
        title: "Offer accepted",
        body: `${transaction.reference}: the reservation deposit is due within ${PURCHASE_RULES.reservationFundingHours} hours, paid to the escrow partner.`,
        link: `/purchases/${transactionId}`,
      }),
    ),
  );
  return getTransaction(transactionId, { id: offer.buyerId, role: "TENANT" });
}

// ── Reading ────────────────────────────────────────────────────────────────

export async function listMine(actor: Actor) {
  const [offers, transactions] = await Promise.all([
    prisma.purchaseOffer.findMany({
      where: { OR: [{ buyerId: actor.id }, { sellerId: actor.id }], status: { not: "ACCEPTED" } },
      include: { listing: LISTING, buyer: PARTY, seller: PARTY },
      orderBy: { createdAt: "desc" },
      take: 100,
    }),
    prisma.purchaseTransaction.findMany({ where: { OR: [{ buyerId: actor.id }, { sellerId: actor.id }] }, include: TRANSACTION_INCLUDE, orderBy: { createdAt: "desc" }, take: 100 }),
  ]);
  return { offers, transactions, disclaimer: PURCHASE_RULES.disclaimer };
}

export async function getTransaction(id: string, actor: Actor) {
  const transaction = await prisma.purchaseTransaction.findUnique({ where: { id }, include: { ...TRANSACTION_INCLUDE, events: { orderBy: { createdAt: "asc" }, select: { type: true, provider: true, createdAt: true } } } });
  if (!transaction || (actor.role !== "ADMIN" && transaction.buyerId !== actor.id && transaction.sellerId !== actor.id)) throw createError("Purchase not found.", 404);
  return { ...transaction, simulated: escrowProvider()?.simulated ?? false, disclaimer: PURCHASE_RULES.disclaimer };
}

async function load(id: string, actor: Actor) {
  const transaction = await prisma.purchaseTransaction.findUnique({ where: { id }, include: { milestones: { orderBy: { sequence: "asc" } }, listing: LISTING } });
  if (!transaction || (actor.role !== "ADMIN" && transaction.buyerId !== actor.id && transaction.sellerId !== actor.id)) throw createError("Purchase not found.", 404);
  return transaction;
}

function milestoneOf(transaction: Awaited<ReturnType<typeof load>>, milestoneId: string) {
  const milestone = transaction.milestones.find((item) => item.id === milestoneId);
  if (!milestone) throw createError("Payment stage not found.", 404);
  return milestone;
}

// ── Paying into escrow ─────────────────────────────────────────────────────

/** Stages are funded in order, and only the reservation deposit before the property is reserved. */
function assertFundable(transaction: Awaited<ReturnType<typeof load>>, milestoneId: string) {
  const milestone = milestoneOf(transaction, milestoneId);
  if (milestone.status !== "PENDING") throw createError("This stage is already paid.", 409, { code: "WRONG_STATUS" });
  const earlierUnpaid = transaction.milestones.some((item) => item.sequence < milestone.sequence && item.status === "PENDING");
  if (earlierUnpaid) throw createError("Pay the earlier stage first.", 409, { code: "OUT_OF_ORDER" });
  const okStatus = milestone.kind === "RESERVATION_DEPOSIT" ? transaction.status === "AWAITING_RESERVATION" : transaction.status === "RESERVED" || transaction.status === "IN_PROGRESS";
  if (!okStatus) throw createError("This stage can't be paid now.", 409, { code: "WRONG_STATUS" });
  return milestone;
}

export async function fundingInstructions(id: string, milestoneId: string, actor: Actor) {
  const transaction = await load(id, actor);
  if (transaction.buyerId !== actor.id) throw createError("Only the buyer pays into escrow.", 403);
  const milestone = assertFundable(transaction, milestoneId);
  return escrow().fundingInstructions({ accountRef: transaction.escrowAccountRef ?? "", milestoneId, amount: Number(milestone.amount), label: milestone.label });
}

/** Simulation only: stands in for the escrow partner confirming the buyer's payment. */
export async function simulateFunding(id: string, milestoneId: string, actor: Actor) {
  const provider = escrow();
  if (!provider.simulated) throw createError("Not found", 404);
  const transaction = await load(id, actor);
  if (transaction.buyerId !== actor.id) throw createError("Only the buyer pays into escrow.", 403);
  assertFundable(transaction, milestoneId);
  await applyEscrowEvent(provider.name, { id: `sim-fund-${milestoneId}`, type: "milestone.funded", milestoneId, providerRef: `SIM-${milestoneId.slice(-8)}` });
  return getTransaction(id, actor);
}

export interface EscrowEvent {
  id: string;
  type: "milestone.funded" | "milestone.released" | "milestone.refunded";
  milestoneId: string;
  providerRef?: string;
  data?: Record<string, unknown>;
}

/** Applies what the escrow partner reports. Each event id is applied once. */
export async function applyEscrowEvent(provider: string, event: EscrowEvent, now = new Date()) {
  const milestone = await prisma.purchaseMilestone.findUnique({ where: { id: event.milestoneId }, include: { transaction: { include: { milestones: true, listing: LISTING } } } });
  if (!milestone) throw createError("Unknown payment stage.", 404);
  const transaction = milestone.transaction;
  try {
    await prisma.purchaseEvent.create({
      data: { transactionId: transaction.id, provider, providerEventId: event.id, type: event.type, payload: event as unknown as Prisma.InputJsonValue },
    });
  } catch (error) {
    if ((error as { code?: string }).code === "P2002") return { duplicate: true };
    throw error;
  }

  if (event.type === "milestone.funded") {
    // A stage cancelled with its purchase can still be paid late; it is then refunded below.
    const fundable: PurchaseMilestoneStatus[] = transaction.status === "CANCELLED" ? ["PENDING", "CANCELLED"] : ["PENDING"];
    const moved = await prisma.purchaseMilestone.updateMany({ where: { id: milestone.id, status: { in: fundable } }, data: { status: "FUNDED", fundedAt: now, providerRef: event.providerRef } });
    if (moved.count === 0) return { applied: false };
    if (transaction.status === "CANCELLED") {
      // Money arrived after the purchase was stopped: send it straight back.
      await refundMilestone(transaction.escrowAccountRef, { id: milestone.id, amount: Number(milestone.amount) }, "The purchase was cancelled before this payment arrived.", now);
      return { applied: true, refunded: true };
    }
    if (milestone.kind === "RESERVATION_DEPOSIT") {
      await prisma.$transaction([
        prisma.purchaseTransaction.updateMany({
          where: { id: transaction.id, status: "AWAITING_RESERVATION" },
          data: { status: "RESERVED", reservedUntil: new Date(now.getTime() + PURCHASE_RULES.reservationDays * DAY_MS) },
        }),
        // Off the market while reserved. Only a live listing changes; the old status comes back on cancel.
        prisma.listing.updateMany({ where: { id: transaction.listingId, status: "ACTIVE" }, data: { status: "UNDER_OFFER" } }),
      ]);
      await Promise.all(
        [transaction.buyerId, transaction.sellerId].map((userId) =>
          notify({ userId, type: "FUNDS_IN_ESCROW", title: "Property reserved", body: `${transaction.reference}: the reservation deposit is held by the escrow partner.`, link: `/purchases/${transaction.id}` }),
        ),
      );
    } else {
      await prisma.purchaseTransaction.updateMany({ where: { id: transaction.id, status: "RESERVED" }, data: { status: "IN_PROGRESS" } });
      await notify({ userId: transaction.sellerId, type: "FUNDS_IN_ESCROW", title: "Payment held in escrow", body: `${transaction.reference}: ${milestone.label} is held by the escrow partner.`, link: `/purchases/${transaction.id}` });
    }
    return { applied: true };
  }

  if (event.type === "milestone.released") {
    const moved = await prisma.purchaseMilestone.updateMany({ where: { id: milestone.id, status: { in: HELD } }, data: { status: "RELEASED", releasedAt: now } });
    if (moved.count === 0) return { applied: false };
    const remaining = await prisma.purchaseMilestone.count({ where: { transactionId: transaction.id, status: { not: "RELEASED" } } });
    if (remaining === 0) await complete(transaction.id, transaction.listingId, now);
    return { applied: true };
  }

  const moved = await prisma.purchaseMilestone.updateMany({ where: { id: milestone.id, status: { in: HELD } }, data: { status: "REFUNDED", refundedAt: now } });
  return { applied: moved.count > 0 };
}

async function complete(transactionId: string, listingId: string, now: Date) {
  await prisma.$transaction([
    prisma.purchaseTransaction.updateMany({ where: { id: transactionId, status: { in: LIVE } }, data: { status: "COMPLETED", completedAt: now } }),
    prisma.listing.update({ where: { id: listingId }, data: { status: "TAKEN", takenAt: now, promotedUntil: null } }),
    prisma.promotion.updateMany({ where: { listingId, status: "ACTIVE" }, data: { status: "CANCELLED" } }),
    prisma.purchaseOffer.updateMany({ where: { listingId, status: { in: ["SUBMITTED", "COUNTERED"] } }, data: { status: "EXPIRED" } }),
  ]);
  const transaction = await prisma.purchaseTransaction.findUniqueOrThrow({ where: { id: transactionId }, select: { reference: true, buyerId: true, sellerId: true } });
  await Promise.all(
    [transaction.buyerId, transaction.sellerId].map((userId) =>
      notify({ userId, type: "FUNDS_RELEASED", title: "Purchase completed", body: `${transaction.reference}: every stage has been released to the seller.`, link: `/purchases/${transactionId}`, email: true }),
    ),
  );
}

// ── Releasing ──────────────────────────────────────────────────────────────

/** The seller asks for a funded stage to be paid out. The deposit goes last, at completion. */
export async function requestRelease(id: string, milestoneId: string, actor: Actor, now = new Date()) {
  const transaction = await load(id, actor);
  if (transaction.sellerId !== actor.id) throw createError("Only the seller asks for release.", 403);
  const milestone = milestoneOf(transaction, milestoneId);
  if (milestone.kind === "RESERVATION_DEPOSIT" && transaction.milestones.some((item) => item.id !== milestone.id && item.status !== "RELEASED")) {
    throw createError("The reservation deposit is released last, with the final stage.", 409, { code: "DEPOSIT_RELEASED_LAST" });
  }
  const moved = await prisma.purchaseMilestone.updateMany({ where: { id: milestoneId, status: "FUNDED", transaction: { status: { in: LIVE } } }, data: { status: "RELEASE_REQUESTED", releaseRequestedAt: now } });
  if (moved.count === 0) throw createError("Only money held in escrow can be released.", 409, { code: "WRONG_STATUS" });
  await notify({ userId: transaction.buyerId, type: "PAYMENT_INITIATED", title: "Release requested", body: `${transaction.reference}: the seller asked for ${milestone.label} to be released. Approve it only once you're satisfied.`, link: `/purchases/${id}` });
  return getTransaction(id, actor);
}

/** The buyer approves; the escrow partner is instructed to pay the seller. */
export async function approveRelease(id: string, milestoneId: string, actor: Actor) {
  const transaction = await load(id, actor);
  if (transaction.buyerId !== actor.id) throw createError("Only the buyer approves a release.", 403);
  const milestone = milestoneOf(transaction, milestoneId);
  if (milestone.status !== "RELEASE_REQUESTED") throw createError("The seller hasn't asked for this release.", 409, { code: "WRONG_STATUS" });
  const provider = escrow();
  const result = await provider.release({ accountRef: transaction.escrowAccountRef ?? "", milestoneId, amount: Number(milestone.amount) });
  if (result.status === "DONE") await applyEscrowEvent(provider.name, { id: `release-${result.providerRef}`, type: "milestone.released", milestoneId, providerRef: result.providerRef });
  return getTransaction(id, actor);
}

// ── Cancelling ─────────────────────────────────────────────────────────────

async function refundMilestone(accountRef: string | null, milestone: { id: string; amount: number }, reason: string, now: Date) {
  const provider = escrow();
  const result = await provider.refund({ accountRef: accountRef ?? "", milestoneId: milestone.id, amount: milestone.amount, reason });
  if (result.status === "DONE") await applyEscrowEvent(provider.name, { id: `refund-${result.providerRef}`, type: "milestone.refunded", milestoneId: milestone.id, providerRef: result.providerRef }, now);
}

async function cancelInternal(id: string, byUserId: string | null, reason: string, now: Date) {
  const moved = await prisma.purchaseTransaction.updateMany({ where: { id, status: { in: LIVE } }, data: { status: "CANCELLED", cancelledAt: now, cancelledById: byUserId, cancelReason: reason } });
  if (moved.count === 0) return false;
  const transaction = await prisma.purchaseTransaction.findUniqueOrThrow({ where: { id }, include: { milestones: true } });
  await prisma.purchaseMilestone.updateMany({ where: { transactionId: id, status: "PENDING" }, data: { status: "CANCELLED" } });
  for (const milestone of transaction.milestones.filter((item) => HELD.includes(item.status))) {
    await refundMilestone(transaction.escrowAccountRef, { id: milestone.id, amount: Number(milestone.amount) }, reason, now);
  }
  // Back on the market if this purchase had taken it off.
  await prisma.listing.updateMany({ where: { id: transaction.listingId, status: "UNDER_OFFER" }, data: { status: "ACTIVE" } });
  return true;
}

/** Buyer or seller before any money is released; an admin at any point before completion. */
export async function cancel(id: string, actor: Actor, reason: string, now = new Date()) {
  const transaction = await load(id, actor);
  if (actor.role !== "ADMIN" && transaction.milestones.some((item) => item.status === "RELEASED")) {
    throw createError("Money has already been released. Contact Lettr to stop this purchase.", 409, { code: "ALREADY_RELEASED" });
  }
  if (!(await cancelInternal(id, actor.id, reason, now))) throw createError("This purchase is finished.", 409, { code: "WRONG_STATUS" });
  if (actor.role === "ADMIN") {
    await prisma.adminAction.create({ data: { adminId: actor.id, action: "PURCHASE_CANCELLED", targetType: "PURCHASE_TRANSACTION", targetId: id, reason } });
  }
  await Promise.all(
    [transaction.buyerId, transaction.sellerId]
      .filter((userId) => userId !== actor.id)
      .map((userId) => notify({ userId, type: "PAYMENT_FAILED", title: "Purchase cancelled", body: `${reason} Anything held in escrow is refunded to the buyer.`, link: `/purchases/${id}`, email: true })),
  );
  return getTransaction(id, actor);
}

// ── Mortgage ───────────────────────────────────────────────────────────────

export async function prequalifyMortgage(id: string, actor: Actor) {
  const transaction = await load(id, actor);
  if (transaction.buyerId !== actor.id) throw createError("Only the buyer can apply.", 403);
  if (transaction.financing !== "MORTGAGE") throw createError("This purchase is paid in cash.", 409, { code: "NOT_MORTGAGE" });
  if (!LIVE.includes(transaction.status)) throw createError("This purchase is finished.", 409, { code: "WRONG_STATUS" });
  const provider = mortgageProvider();
  if (!provider) throw createError("No mortgage partner is connected yet.", 501, { code: "NO_MORTGAGE_PARTNER" });
  const result = await provider.prequalify({ buyerId: actor.id, amount: Number(transaction.agreedPrice), transactionReference: transaction.id });
  await prisma.purchaseTransaction.update({ where: { id }, data: { mortgageProvider: provider.name, mortgageRef: result.applicationRef, mortgageStatus: result.status } });
  return getTransaction(id, actor);
}

// ── Webhook, sweeps and admin ──────────────────────────────────────────────

export async function handleEscrowWebhook(rawBody: Buffer, signature: string) {
  const provider = escrowProvider();
  if (!provider) throw createError("Not found", 404);
  if (!provider.verifyWebhook(rawBody, signature)) throw createError("Invalid webhook signature", 401);
  const event = JSON.parse(rawBody.toString("utf8")) as EscrowEvent;
  if (!event?.id || !event.milestoneId || !["milestone.funded", "milestone.released", "milestone.refunded"].includes(event.type)) {
    throw createError("Unrecognised event", 400);
  }
  return applyEscrowEvent(provider.name, event);
}

/** Lapses unanswered offers, and cancels purchases whose reservation deposit never arrived. */
export async function expireStale(now = new Date()) {
  const offers = await prisma.purchaseOffer.updateMany({ where: { status: { in: ["SUBMITTED", "COUNTERED"] }, expiresAt: { lt: now } }, data: { status: "EXPIRED" } });
  const unpaid = await prisma.purchaseTransaction.findMany({ where: { status: "AWAITING_RESERVATION", reservationDueAt: { lt: now } }, select: { id: true } });
  for (const item of unpaid) await cancelInternal(item.id, null, "The reservation deposit wasn't paid in time.", now);
  return offers.count + unpaid.length;
}

export async function adminList(query: { status?: PurchaseStatus; page: number; limit: number }) {
  const where: Prisma.PurchaseTransactionWhereInput = query.status ? { status: query.status } : {};
  const [items, total] = await prisma.$transaction([
    prisma.purchaseTransaction.findMany({ where, include: TRANSACTION_INCLUDE, orderBy: { createdAt: "desc" }, skip: (query.page - 1) * query.limit, take: query.limit }),
    prisma.purchaseTransaction.count({ where }),
  ]);
  return { items, pagination: { page: query.page, limit: query.limit, total, totalPages: Math.max(1, Math.ceil(total / query.limit)) } };
}
