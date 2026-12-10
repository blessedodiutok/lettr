// Marketplace payments: what listers pay Lettr (listing fees, promotions).
//  - A separate ledger from rent. Rent stays in Payment and in escrow; these
//    are Lettr's own revenue and are never held for anyone.
//  - Every charge is applied exactly once: webhook, manual verify and the local
//    simulation all go through processMarketplaceCharge, which claims the row.
//  - A charge that doesn't match, or that can no longer be honoured (the listing
//    was suspended or sold in the meantime), is refunded in full.
//  - Verification reports (Stage C) are ordered through verificationRequests.service,
//    which creates the request and then checks out here; a paid charge moves the
//    request to PAID. Subscriptions have a purpose already but aren't sold yet.
//  - Reservation deposits are refused: holding buyers' money needs legal sign-off.
//  - Period extensions and promotions are added in one SQL statement each, so two
//    payments applied at the same moment both count.
//  - If Paystack refuses a refund, the payment is flagged for an admin to refund
//    by hand (metadata.refundNeeded); it is never left looking settled.

import { formatCurrency, MARKETPLACE_RULES, nairaToKobo, VERIFICATION_RULES, type PromotionPlanKey } from "@lettr/utils";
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

const NOT_YET: PaymentPurpose[] = ["AGENT_SUBSCRIPTION", "DEVELOPER_SUBSCRIPTION"];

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
    verificationPackages: Object.entries(VERIFICATION_RULES.packages).map(([pkg, value]) => ({
      package: pkg,
      label: value.label,
      description: value.description,
      price: value.price,
      turnaroundDays: value.turnaroundDays,
      checks: value.checks,
    })),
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
  if (input.purpose === "VERIFICATION_REPORT") {
    throw createError("Order a verification from the listing page.", 400, { code: "USE_VERIFICATION_REQUESTS" });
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
  // Don't sell featured days a sale listing won't be live for.
  const now = new Date();
  const startsAt = listing.promotedUntil && listing.promotedUntil > now ? listing.promotedUntil : now;
  const endsAt = new Date(startsAt.getTime() + details.days * DAY_MS);
  if (listing.dealType === "SALE" && listing.expiresAt && endsAt > listing.expiresAt) {
    throw createError(
      `This listing is live until ${listing.expiresAt.toDateString()}, before the promotion would end. Extend the listing first, or choose a shorter promotion.`,
      409,
      { code: "PROMOTION_OUTLASTS_LISTING", data: { expiresAt: listing.expiresAt.toISOString() } },
    );
  }
  return {
    amount: details.price,
    description: `Featured for ${details.days} days: ${listing.property.title}`,
    metadata: { listingId: listing.id, plan },
    plan,
  };
}

export async function initiate(input: { purpose: PaymentPurpose; listingId: string; plan?: string }, userId: string) {
  const priced = await quote(input, userId);
  return checkout(userId, {
    purpose: input.purpose,
    listingId: input.listingId,
    ...priced,
    ...(priced.plan && { promotion: { create: { listingId: input.listingId, purchasedById: userId, plan: priced.plan } } }),
  });
}

interface CheckoutInput extends Quote {
  purpose: PaymentPurpose;
  listingId: string;
  promotion?: Prisma.PromotionCreateNestedOneWithoutPaymentInput;
  verificationRequest?: Prisma.VerificationRequestCreateNestedOneWithoutPaymentInput;
}

/** Records a pending payment and opens a Paystack checkout for it. */
export async function checkout(userId: string, input: CheckoutInput) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { email: true } });
  const priced = input;
  const payment = await prisma.marketplacePayment.create({
    data: {
      userId,
      purpose: input.purpose,
      amount: priced.amount,
      description: priced.description,
      listingId: input.listingId,
      reference: newReference(),
      metadata: priced.metadata as Prisma.InputJsonValue,
      ...(input.promotion && { promotion: input.promotion }),
      ...(input.verificationRequest && { verificationRequest: input.verificationRequest }),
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
      paymentId: payment.id,
    };
  } catch (error) {
    await prisma.marketplacePayment.update({ where: { id: payment.id }, data: { status: "FAILED" } });
    await prisma.promotion.updateMany({ where: { paymentId: payment.id }, data: { status: "CANCELLED" } });
    await prisma.verificationRequest.updateMany({
      where: { paymentId: payment.id, status: "AWAITING_PAYMENT" },
      data: { status: "CANCELLED", cancelledAt: new Date(), cancelReason: "The checkout couldn't be opened." },
    });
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

async function notifyAdmins(title: string, body: string) {
  const admins = await prisma.user.findMany({ where: { role: "ADMIN", isActive: true }, select: { id: true } });
  await Promise.all(admins.map((admin) => notify({ userId: admin.id, type: "SYSTEM", title, body, link: "/admin/marketplace" })));
}

function metadataOf(value: Prisma.JsonValue | null): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

/** Where a buyer or lister goes to see what they paid for. */
function linkFor(payment: { purpose: PaymentPurpose }) {
  return payment.purpose === "VERIFICATION_REPORT" ? "/verifications" : "/landlord/listings";
}

/** A refunded verification request can't go ahead. A finished one keeps its report. */
async function cancelVerificationFor(paymentId: string, reason: string) {
  await prisma.verificationRequest.updateMany({
    where: { paymentId, status: { notIn: ["COMPLETED", "CANCELLED"] } },
    data: { status: "CANCELLED", cancelledAt: new Date(), cancelReason: reason },
  });
}

async function refund(paymentId: string, amountNaira: number, reason: string) {
  const payment = await prisma.marketplacePayment.findUniqueOrThrow({ where: { id: paymentId } });
  await prisma.promotion.updateMany({ where: { paymentId, status: { not: "ACTIVE" } }, data: { status: "CANCELLED" } });
  await cancelVerificationFor(paymentId, reason);
  try {
    await paystack.refundTransaction(payment.reference, nairaToKobo(amountNaira));
  } catch (error) {
    // The money was taken and nothing was given for it. Keep a visible record until someone refunds it by hand.
    const detail = error instanceof Error ? error.message : "Paystack refused the refund.";
    await prisma.marketplacePayment.update({
      where: { id: paymentId },
      data: { metadata: { ...metadataOf(payment.metadata), refundNeeded: { amount: amountNaira, reason, error: detail, at: new Date().toISOString() } } as Prisma.InputJsonValue },
    });
    await notifyAdmins(
      "Refund needs attention",
      `${payment.reference}: ${reason} The automatic refund of ${formatCurrency(amountNaira)} failed (${detail}). Refund it in Paystack, then mark it refunded.`,
    );
    return;
  }
  await prisma.marketplacePayment.update({ where: { id: paymentId }, data: { status: "REFUNDED", refundedAt: new Date() } });
  await notify({
    userId: payment.userId,
    type: "PAYMENT_FAILED",
    title: "Your payment is being refunded",
    body: `${reason} ${formatCurrency(amountNaira)} is on its way back to you. Paystack refunds usually arrive within 5–10 working days.`,
    link: linkFor(payment),
    email: true,
  });
  await notifyAdmins("Marketplace payment refunded", `${payment.reference}: ${reason}`);
}

/** Adds the sale period on to the later of now and the current end, in one statement. */
async function extendSalePeriod(listingId: string, now: Date) {
  const rows = await prisma.$queryRaw<{ expiresAt: Date }[]>`
    UPDATE "listings"
    SET "expiresAt" = GREATEST(COALESCE("expiresAt", ${now}), ${now}) + make_interval(days => ${MARKETPLACE_RULES.saleListingDays}::int),
        "updatedAt" = ${now}
    WHERE "id" = ${listingId}
    RETURNING "expiresAt"`;
  if (!rows.length) throw new Error("Listing no longer exists.");
  return rows[0]!.expiresAt;
}

/** Extends a live listing's sale period, or publishes it. */
async function applyListingFee(listingId: string, now: Date) {
  const listing = await listingsRepo.findListingById(listingId);
  if (!listing) throw new Error("Listing no longer exists.");
  if (listing.status === "ACTIVE" || listing.status === "PENDING_REVIEW") {
    await extendSalePeriod(listingId, now);
    return listing.status;
  }
  const published = await publishPaidListing(listingId);
  return published.status;
}

async function applyPromotion(paymentId: string, now: Date) {
  const promotion = await prisma.promotion.findUnique({ where: { paymentId } });
  if (!promotion) throw new Error("Promotion record missing.");
  const days = MARKETPLACE_RULES.promotionPlans[promotion.plan as PromotionPlanKey].days;
  // Buying again while featured adds the days on the end rather than overlapping. One statement,
  // so two promotions applied at once both count.
  return prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ promotedUntil: Date }[]>`
      UPDATE "listings"
      SET "promotedUntil" = GREATEST(COALESCE("promotedUntil", ${now}), ${now}) + make_interval(days => ${days}::int),
          "updatedAt" = ${now}
      WHERE "id" = ${promotion.listingId} AND "status" = 'ACTIVE'
      RETURNING "promotedUntil"`;
    if (!rows.length) throw new Error("The listing is no longer live.");
    const endsAt = rows[0]!.promotedUntil;
    const startsAt = new Date(endsAt.getTime() - days * DAY_MS);
    await tx.promotion.update({ where: { id: promotion.id }, data: { status: "ACTIVE", startsAt, endsAt } });
    return endsAt;
  });
}

/** A paid verification request goes to the admin queue for a partner to be assigned. */
async function applyVerification(paymentId: string, now: Date) {
  const request = await prisma.verificationRequest.findUnique({ where: { paymentId }, select: { id: true, reference: true, status: true } });
  if (!request) throw new Error("Verification request missing.");
  try {
    const moved = await prisma.verificationRequest.updateMany({
      where: { id: request.id, status: "AWAITING_PAYMENT" },
      data: { status: "PAID", paidAt: now },
    });
    if (moved.count === 0) throw new Error("This verification request was cancelled.");
  } catch (error) {
    // uq_verification_request_open: the same check is already paid for and under way.
    if ((error as { code?: string }).code === "P2002") throw new Error("You already have this verification under way for this listing.");
    throw error;
  }
  await notifyAdmins("Verification to assign", `${request.reference} is paid. Assign a partner firm.`);
  return request;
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
    } else if (payment.purpose === "VERIFICATION_REPORT") {
      const request = await applyVerification(payment.id, now);
      await notify({
        userId: payment.userId,
        type: "PAYMENT_CONFIRMED",
        title: "Verification ordered",
        body: `Payment received for ${request.reference}. We'll assign a licensed partner and tell you when the report is ready.`,
        link: `/verifications/${request.id}`,
      });
    }
  } catch (error) {
    const reason = error instanceof Error ? error.message : "The purchase couldn't be applied.";
    await refund(payment.id, capturedNaira, `We couldn't apply your payment: ${reason}`);
  }
}

/** Refund a taken payment in full, e.g. when a paid verification is cancelled. */
export async function refundPayment(paymentId: string, reason: string) {
  const payment = await prisma.marketplacePayment.findUnique({ where: { id: paymentId } });
  if (!payment || payment.status !== "SUCCEEDED") return false;
  await refund(paymentId, payment.amount.toNumber(), reason);
  return true;
}

/** Admin: record a refund made by hand in Paystack after the automatic one failed. */
export async function markRefunded(paymentId: string, adminId: string, note: string) {
  const payment = await prisma.marketplacePayment.findUnique({ where: { id: paymentId } });
  if (!payment) throw createError("Payment not found.", 404);
  if (payment.status === "REFUNDED") throw createError("This payment is already refunded.", 409);
  if (payment.status !== "SUCCEEDED") throw createError("Only a payment that was taken can be refunded.", 409);
  const now = new Date();
  const metadata = metadataOf(payment.metadata);
  delete metadata.refundNeeded;
  await prisma.$transaction([
    prisma.marketplacePayment.update({
      where: { id: paymentId },
      data: { status: "REFUNDED", refundedAt: now, metadata: { ...metadata, manualRefund: { by: adminId, note, at: now.toISOString() } } as Prisma.InputJsonValue },
    }),
    prisma.promotion.updateMany({ where: { paymentId, status: { not: "EXPIRED" } }, data: { status: "CANCELLED" } }),
    prisma.verificationRequest.updateMany({
      where: { paymentId, status: { notIn: ["COMPLETED", "CANCELLED"] } },
      data: { status: "CANCELLED", cancelledAt: now, cancelReason: note },
    }),
    prisma.adminAction.create({ data: { adminId, action: "MARKETPLACE_PAYMENT_REFUNDED", targetType: "MARKETPLACE_PAYMENT", targetId: paymentId, reason: note } }),
  ]);
  return { id: paymentId, status: "REFUNDED" };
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
  verificationRequest: { select: { id: true, reference: true, package: true, status: true } },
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
