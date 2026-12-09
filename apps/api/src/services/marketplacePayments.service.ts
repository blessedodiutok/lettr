// Marketplace payments: what listers pay Lettr (listing fees, promotions).
//  - A separate ledger from rent. Rent stays in Payment and in escrow; these
//    are Lettr's own revenue and are never held for anyone.
//  - Every charge is applied exactly once: webhook, manual verify and the local
//    simulation all go through processMarketplaceCharge, which claims the row.
//  - A charge that doesn't match, or that can no longer be honoured (the listing
//    was suspended or sold in the meantime), is refunded in full.
//  - Subscriptions and verification reports have a purpose already, so the
//    ledger, webhook and admin views need no change when they launch.
//  - Reservation deposits are refused: holding buyers' money needs legal sign-off.

import { formatCurrency, MARKETPLACE_RULES, nairaToKobo, type PromotionPlanKey } from "@lettr/utils";
import type { PaymentPurpose, Prisma, UserRole } from "@prisma/client";
import crypto from "node:crypto";
import { env, isDemo, isPaystackSimulated } from "../config/env.js";
import * as paystack from "../lib/paystack.js";
import { prisma } from "../lib/prisma.js";
import { createError } from "../middleware/errorHandler.js";
import * as listingsRepo from "../repositories/listings.repository.js";
import { assertPublishable, publishPaidListing } from "./listings.service.js";
import { notify } from "./notify.js";

export const MARKETPLACE_REFERENCE_PREFIX = "LTR-MP-";
const DAY_MS = 24 * 60 * 60 * 1000;

/** Rent checkouts say RENT or, if made before Stage B, nothing at all. */
export function isMarketplaceCharge(purpose: string | undefined, reference: string) {
  return (Boolean(purpose) && purpose !== "RENT") || reference.startsWith(MARKETPLACE_REFERENCE_PREFIX);
}

const NOT_YET: PaymentPurpose[] = ["AGENT_SUBSCRIPTION", "DEVELOPER_SUBSCRIPTION", "VERIFICATION_REPORT"];

/** Prices shown before a lister pays. The amounts live in MARKETPLACE_RULES only. */
export function getPricing() {
  return {
    currency: "NGN",
    listingFee: {
      amount: MARKETPLACE_RULES.saleListingFee,
      days: MARKETPLACE_RULES.saleListingDays,
      freeSaleListings: MARKETPLACE_RULES.freeSaleListings,
      rentalListingFee: MARKETPLACE_RULES.rentalListingFee,
    },
    promotionPlans: Object.entries(MARKETPLACE_RULES.promotionPlans).map(([plan, value]) => ({ plan, ...value })),
    featuredSlots: MARKETPLACE_RULES.featuredSlots,
    comingSoon: NOT_YET,
  };
}

function newReference() {
  return `${MARKETPLACE_REFERENCE_PREFIX}${crypto.randomUUID().replace(/-/g, "").slice(0, 20).toUpperCase()}`;
}

async function ownedListing(listingId: string, userId: string) {
  const listing = await listingsRepo.findListingById(listingId);
  if (!listing) throw createError("Listing not found.", 404);
  if (listing.landlordId !== userId) throw createError("You can only pay for your own listings.", 403);
  return listing;
}

interface Quote {
  amount: number;
  description: string;
  metadata: Record<string, string>;
  plan?: PromotionPlanKey;
}

async function quote(input: { purpose: PaymentPurpose; listingId: string; plan?: string }, userId: string): Promise<Quote> {
  if (input.purpose === "RESERVATION_DEPOSIT" || input.purpose === "RENT") {
    throw createError("Lettr doesn't take deposits for sales or reservations.", 403, { code: "PURPOSE_NOT_PERMITTED" });
  }
  if (NOT_YET.includes(input.purpose)) {
    throw createError("This isn't available yet.", 501, { code: "PURPOSE_NOT_AVAILABLE" });
  }
  const listing = await ownedListing(input.listingId, userId);

  if (input.purpose === "LISTING_FEE") {
    if (listing.dealType !== "SALE") throw createError("Rentals are free to list.", 409, { code: "NO_FEE_FOR_RENTALS" });
    // Renewing a live listing is allowed; anything else must be publishable before we take money.
    if (listing.status !== "ACTIVE" && listing.status !== "PENDING_REVIEW") assertPublishable(listing);
    return {
      amount: MARKETPLACE_RULES.saleListingFee,
      description: `Sale listing for ${MARKETPLACE_RULES.saleListingDays} days: ${listing.property.title}`,
      metadata: { listingId: listing.id },
    };
  }

  // PROMOTION
  const plan = input.plan as PromotionPlanKey | undefined;
  const details = plan ? MARKETPLACE_RULES.promotionPlans[plan] : undefined;
  if (!plan || !details) throw createError("Choose a promotion plan.", 400);
  if (listing.status !== "ACTIVE") throw createError("Only live listings can be featured.", 409, { code: "LISTING_NOT_LIVE" });
  return {
    amount: details.price,
    description: `Featured for ${details.days} days: ${listing.property.title}`,
    metadata: { listingId: listing.id, plan },
    plan,
  };
}

export async function initiate(input: { purpose: PaymentPurpose; listingId: string; plan?: string }, userId: string) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { email: true } });
  const priced = await quote(input, userId);

  const payment = await prisma.marketplacePayment.create({
    data: {
      userId,
      purpose: input.purpose,
      amount: priced.amount,
      description: priced.description,
      listingId: input.listingId,
      reference: newReference(),
      metadata: priced.metadata as Prisma.InputJsonValue,
      ...(priced.plan && {
        promotion: { create: { listingId: input.listingId, purchasedById: userId, plan: priced.plan } },
      }),
    },
  });

  const query = `reference=${encodeURIComponent(payment.reference)}`;
  try {
    const checkout = await paystack.initializeTransaction({
      email: user.email,
      amountKobo: nairaToKobo(priced.amount),
      reference: payment.reference,
      callbackUrl: `${env.WEB_URL}/checkout/result?${query}`,
      metadata: { purpose: input.purpose, marketplacePaymentId: payment.id, ...priced.metadata },
      simulateUrl: `${isDemo ? "" : env.WEB_URL}/checkout/simulate?${query}`,
    });
    await prisma.marketplacePayment.update({ where: { id: payment.id }, data: { paystackAccessCode: checkout.accessCode } });
    return {
      reference: payment.reference,
      authorizationUrl: checkout.authorizationUrl,
      simulated: isPaystackSimulated,
      amount: priced.amount,
      purpose: input.purpose,
      description: priced.description,
    };
  } catch (error) {
    await prisma.marketplacePayment.update({ where: { id: payment.id }, data: { status: "FAILED" } });
    await prisma.promotion.updateMany({ where: { paymentId: payment.id }, data: { status: "CANCELLED" } });
    throw error;
  }
}

// ── Process a confirmed charge ─────────────────────────────────────────────

interface Charge {
  status: string;
  reference: string;
  amount: number; // kobo
  currency: string;
  raw: Record<string, unknown>;
}

async function refund(paymentId: string, amountNaira: number, reason: string) {
  const payment = await prisma.marketplacePayment.findUniqueOrThrow({ where: { id: paymentId } });
  await paystack.refundTransaction(payment.reference, nairaToKobo(amountNaira));
  await prisma.marketplacePayment.update({ where: { id: paymentId }, data: { status: "REFUNDED", refundedAt: new Date() } });
  await prisma.promotion.updateMany({ where: { paymentId }, data: { status: "CANCELLED" } });
  await notify({
    userId: payment.userId,
    type: "PAYMENT_FAILED",
    title: "Your payment is being refunded",
    body: `${reason} ${formatCurrency(amountNaira)} is on its way back to you. Paystack refunds usually arrive within 5–10 working days.`,
    link: "/landlord/listings",
    email: true,
  });
  const admins = await prisma.user.findMany({ where: { role: "ADMIN", isActive: true }, select: { id: true } });
  await Promise.all(
    admins.map((admin) =>
      notify({ userId: admin.id, type: "SYSTEM", title: "Marketplace payment refunded", body: `${payment.reference}: ${reason}`, link: "/admin/marketplace" }),
    ),
  );
}

/** Extends a live listing's sale period, or publishes it. */
async function applyListingFee(listingId: string, now: Date) {
  const listing = await listingsRepo.findListingById(listingId);
  if (!listing) throw new Error("Listing no longer exists.");
  if (listing.status === "ACTIVE" || listing.status === "PENDING_REVIEW") {
    const from = listing.expiresAt && listing.expiresAt > now ? listing.expiresAt : now;
    await prisma.listing.update({
      where: { id: listingId },
      data: { expiresAt: new Date(from.getTime() + MARKETPLACE_RULES.saleListingDays * DAY_MS) },
    });
    return listing.status;
  }
  const published = await publishPaidListing(listingId);
  return published.status;
}

async function applyPromotion(paymentId: string, now: Date) {
  const promotion = await prisma.promotion.findUnique({ where: { paymentId }, include: { listing: true } });
  if (!promotion) throw new Error("Promotion record missing.");
  if (promotion.listing.status !== "ACTIVE") throw new Error("The listing is no longer live.");
  const days = MARKETPLACE_RULES.promotionPlans[promotion.plan as PromotionPlanKey].days;
  // Buying again while featured adds the days on the end rather than overlapping.
  const startsAt = promotion.listing.promotedUntil && promotion.listing.promotedUntil > now ? promotion.listing.promotedUntil : now;
  const endsAt = new Date(startsAt.getTime() + days * DAY_MS);
  await prisma.$transaction([
    prisma.promotion.update({ where: { id: promotion.id }, data: { status: "ACTIVE", startsAt, endsAt } }),
    prisma.listing.update({ where: { id: promotion.listingId }, data: { promotedUntil: endsAt } }),
  ]);
  return endsAt;
}

export async function processMarketplaceCharge(reference: string, charge: Charge): Promise<void> {
  const payment = await prisma.marketplacePayment.findUnique({ where: { reference } });
  if (!payment) return;

  if (charge.status !== "success") {
    await prisma.marketplacePayment.updateMany({
      where: { id: payment.id, status: "PENDING" },
      data: { status: "FAILED", paystackData: charge.raw as Prisma.InputJsonValue },
    });
    return;
  }

  // Claim it. FAILED and CANCELLED are included: a charge can succeed after the checkout was abandoned.
  const now = new Date();
  const claimed = await prisma.marketplacePayment.updateMany({
    where: { id: payment.id, status: { in: ["PENDING", "FAILED", "CANCELLED"] } },
    data: { status: "SUCCEEDED", paidAt: now, paystackData: charge.raw as Prisma.InputJsonValue },
  });
  if (claimed.count === 0) return;

  const capturedNaira = charge.amount / 100;
  if (charge.currency !== payment.currency || charge.amount !== nairaToKobo(payment.amount.toNumber())) {
    await refund(payment.id, capturedNaira, "The amount charged didn't match the price.");
    return;
  }

  try {
    if (payment.purpose === "LISTING_FEE" && payment.listingId) {
      const status = await applyListingFee(payment.listingId, now);
      await notify({
        userId: payment.userId,
        type: "PAYMENT_CONFIRMED",
        title: "Listing fee received",
        body:
          status === "PENDING_REVIEW"
            ? "Thanks. Lettr is checking your listing and will put it live shortly."
            : `Your listing is live for ${MARKETPLACE_RULES.saleListingDays} days.`,
        link: "/landlord/listings",
      });
    } else if (payment.purpose === "PROMOTION") {
      const endsAt = await applyPromotion(payment.id, now);
      await notify({
        userId: payment.userId,
        type: "PAYMENT_CONFIRMED",
        title: "Your listing is featured",
        body: `It appears in the featured spaces until ${endsAt.toDateString()}.`,
        link: "/landlord/listings",
      });
    }
  } catch (error) {
    const reason = error instanceof Error ? error.message : "The purchase couldn't be applied.";
    await refund(payment.id, capturedNaira, `We couldn't apply your payment: ${reason}`);
  }
}

// ── Reads, verification and local simulation ──────────────────────────────

const PUBLIC_SELECT = {
  id: true,
  purpose: true,
  status: true,
  amount: true,
  currency: true,
  description: true,
  listingId: true,
  reference: true,
  metadata: true,
  paidAt: true,
  refundedAt: true,
  createdAt: true,
  promotion: { select: { plan: true, status: true, startsAt: true, endsAt: true } },
} satisfies Prisma.MarketplacePaymentSelect;

export async function getByReference(reference: string, userId: string, role: UserRole) {
  const payment = await prisma.marketplacePayment.findUnique({ where: { reference }, select: { ...PUBLIC_SELECT, userId: true } });
  if (!payment || (payment.userId !== userId && role !== "ADMIN")) throw createError("Payment not found.", 404);
  const { userId: _owner, ...rest } = payment;
  return rest;
}

export function getMine(userId: string) {
  return prisma.marketplacePayment.findMany({ where: { userId }, select: PUBLIC_SELECT, orderBy: { createdAt: "desc" }, take: 100 });
}

export async function verify(reference: string, userId: string, role: UserRole) {
  const payment = await getByReference(reference, userId, role);
  if (payment.status === "PENDING" && !isPaystackSimulated) {
    const charge = await paystack.verifyTransaction(reference);
    if (charge.status === "success") await processMarketplaceCharge(reference, charge);
  }
  return getByReference(reference, userId, role);
}

/** Local development and the demo only: complete a checkout without Paystack. */
export async function simulateSuccess(reference: string, userId: string) {
  if (!isPaystackSimulated) throw createError("Not found", 404);
  const payment = await prisma.marketplacePayment.findUnique({ where: { reference } });
  if (!payment || payment.userId !== userId) throw createError("Payment not found.", 404);
  await processMarketplaceCharge(reference, {
    status: "success",
    reference,
    amount: nairaToKobo(payment.amount.toNumber()),
    currency: payment.currency,
    raw: { simulated: true, at: new Date().toISOString() },
  });
  return getByReference(reference, userId, "LANDLORD");
}
