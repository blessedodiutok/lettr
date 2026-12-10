// Stage B service rules against a mocked database: sale publishing and fees,
// marketplace charges, refused payment purposes and report holds.
import { MARKETPLACE_RULES } from "@lettr/utils";
import { beforeEach, describe, expect, it, vi } from "vitest";

const prisma = {
  listing: { count: vi.fn(), findMany: vi.fn(), findUnique: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
  marketplacePayment: { findUnique: vi.fn(), findUniqueOrThrow: vi.fn(), updateMany: vi.fn(), update: vi.fn(), create: vi.fn() },
  promotion: { findUnique: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
  verificationRequest: { findUnique: vi.fn(), updateMany: vi.fn() },
  listingReport: { findFirst: vi.fn(), create: vi.fn(), update: vi.fn(), groupBy: vi.fn() },
  user: { findMany: vi.fn(), findUniqueOrThrow: vi.fn() },
  $transaction: vi.fn(async (ops: unknown) => (Array.isArray(ops) ? Promise.all(ops) : ops)),
};
const repo = { findListingById: vi.fn(), updateListingStatus: vi.fn(), LISTING_INCLUDE: {} };
const paystack = { refundTransaction: vi.fn(), initializeTransaction: vi.fn() };

vi.mock("../lib/prisma.js", () => ({ prisma }));
vi.mock("../lib/paystack.js", () => paystack);
vi.mock("../repositories/listings.repository.js", () => repo);
vi.mock("./notify.js", () => ({ notify: vi.fn() }));
vi.mock("./verificationChecks.service.js", () => ({ publicChecksFor: vi.fn().mockResolvedValue([]) }));
vi.mock("../config/env.js", () => ({
  env: { NODE_ENV: "test", WEB_URL: "http://localhost:3000" },
  isProduction: false,
  isDemo: false,
  isPaystackSimulated: true,
}));

const DAY = 24 * 60 * 60 * 1000;

function saleListing(overrides: Record<string, unknown> = {}) {
  return {
    id: "listing-1",
    landlordId: "seller-1",
    propertyId: "property-1",
    status: "DRAFT",
    dealType: "SALE",
    publishedAt: null,
    expiresAt: null,
    authorityConfirmedAt: new Date(),
    property: { title: "4-bedroom duplex", description: "Finished duplex in a gated estate.", address: "Plot 9, Ocean Breeze Estate", lga: "Eti-Osa", photos: [{ id: "p1" }] },
    landlord: { landlordProfile: { verificationStatus: "VERIFIED" } },
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  prisma.user.findMany.mockResolvedValue([]);
  prisma.listing.findMany.mockResolvedValue([]);
  repo.updateListingStatus.mockImplementation(async (id: string, status: string, extra: object) => ({ ...saleListing(), id, status, ...extra }));
});

describe("publishing a sale", () => {
  it("publishes the lister's first sale free, for the sale period", async () => {
    repo.findListingById.mockResolvedValue(saleListing());
    prisma.listing.count.mockResolvedValue(0);
    const { publishListing } = await import("./listings.service.js");
    const before = Date.now();
    const result = await publishListing("listing-1", "seller-1");
    expect(result.status).toBe("ACTIVE");
    const extra = repo.updateListingStatus.mock.calls[0]![2] as { expiresAt: Date };
    expect(extra.expiresAt.getTime()).toBeGreaterThanOrEqual(before + MARKETPLACE_RULES.saleListingDays * DAY - 1000);
  });

  it("asks for the listing fee for later sales", async () => {
    repo.findListingById.mockResolvedValue(saleListing());
    prisma.listing.count.mockResolvedValue(1);
    const { publishListing } = await import("./listings.service.js");
    await expect(publishListing("listing-1", "seller-1")).rejects.toMatchObject({ statusCode: 402, code: "LISTING_FEE_REQUIRED" });
    expect(repo.updateListingStatus).not.toHaveBeenCalled();
  });

  it("asks for the fee to renew an expired sale", async () => {
    repo.findListingById.mockResolvedValue(saleListing({ status: "EXPIRED", publishedAt: new Date(Date.now() - 70 * DAY), expiresAt: new Date(Date.now() - DAY) }));
    const { publishListing } = await import("./listings.service.js");
    await expect(publishListing("listing-1", "seller-1")).rejects.toMatchObject({ statusCode: 402 });
  });

  it("holds a sale with contact details in it for review", async () => {
    repo.findListingById.mockResolvedValue(saleListing({ property: { ...saleListing().property, description: "Serious buyers call 0803 123 4567" } }));
    prisma.listing.count.mockResolvedValue(0);
    const { publishListing } = await import("./listings.service.js");
    const result = await publishListing("listing-1", "seller-1");
    expect(result.status).toBe("PENDING_REVIEW");
    expect(repo.updateListingStatus.mock.calls[0]![2]).toMatchObject({ moderationFlags: ["CONTACT_DETAILS"] });
  });

  it("flags the same address listed by someone else", async () => {
    repo.findListingById.mockResolvedValue(saleListing());
    prisma.listing.count.mockResolvedValue(0);
    prisma.listing.findMany.mockResolvedValue([{ landlordId: "someone-else" }]);
    const { publishListing } = await import("./listings.service.js");
    expect((await publishListing("listing-1", "seller-1")).status).toBe("PENDING_REVIEW");
  });

  it("publishes a rental straight away even when flagged, as before", async () => {
    repo.findListingById.mockResolvedValue(
      saleListing({ dealType: "RENT", authorityConfirmedAt: null, property: { ...saleListing().property, description: "WhatsApp me" } }),
    );
    const { publishListing } = await import("./listings.service.js");
    expect((await publishListing("listing-1", "seller-1")).status).toBe("ACTIVE");
    expect(prisma.listing.count).not.toHaveBeenCalled();
  });

  it("needs the seller's confirmation of authority", async () => {
    repo.findListingById.mockResolvedValue(saleListing({ authorityConfirmedAt: null }));
    const { publishListing } = await import("./listings.service.js");
    await expect(publishListing("listing-1", "seller-1")).rejects.toMatchObject({ code: "AUTHORITY_REQUIRED" });
  });
});

describe("marketplace payments", () => {
  const payment = { id: "mp-1", userId: "seller-1", purpose: "LISTING_FEE", listingId: "listing-1", reference: "LTR-MP-1", currency: "NGN", amount: { toNumber: () => 10_000 } };
  const charge = (amount: number) => ({ status: "success", reference: "LTR-MP-1", amount, currency: "NGN", raw: {} });

  it("refuses reservation deposits and not-yet-launched purposes", async () => {
    const { initiate } = await import("./marketplacePayments.service.js");
    prisma.user.findUniqueOrThrow.mockResolvedValue({ email: "seller@example.com" });
    await expect(initiate({ purpose: "RESERVATION_DEPOSIT", listingId: "listing-1" }, "seller-1")).rejects.toMatchObject({ statusCode: 403 });
    await expect(initiate({ purpose: "AGENT_SUBSCRIPTION", listingId: "listing-1" }, "seller-1")).rejects.toMatchObject({ statusCode: 501 });
    expect(prisma.marketplacePayment.create).not.toHaveBeenCalled();
  });

  it("does not charge a listing fee for a rental", async () => {
    const { initiate } = await import("./marketplacePayments.service.js");
    prisma.user.findUniqueOrThrow.mockResolvedValue({ email: "seller@example.com" });
    repo.findListingById.mockResolvedValue(saleListing({ dealType: "RENT" }));
    await expect(initiate({ purpose: "LISTING_FEE", listingId: "listing-1" }, "seller-1")).rejects.toMatchObject({ code: "NO_FEE_FOR_RENTALS" });
  });

  it("publishes the listing when the fee is paid", async () => {
    prisma.marketplacePayment.findUnique.mockResolvedValue(payment);
    prisma.marketplacePayment.updateMany.mockResolvedValue({ count: 1 });
    repo.findListingById.mockResolvedValue(saleListing({ publishedAt: new Date(), status: "EXPIRED" }));
    const { processMarketplaceCharge } = await import("./marketplacePayments.service.js");
    await processMarketplaceCharge("LTR-MP-1", charge(1_000_000));
    expect(repo.updateListingStatus).toHaveBeenCalledWith("listing-1", "ACTIVE", expect.objectContaining({ expiresAt: expect.any(Date) }));
    expect(paystack.refundTransaction).not.toHaveBeenCalled();
  });

  it("applies a charge once when the webhook and verify race", async () => {
    prisma.marketplacePayment.findUnique.mockResolvedValue(payment);
    prisma.marketplacePayment.updateMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 });
    repo.findListingById.mockResolvedValue(saleListing({ publishedAt: new Date(), status: "EXPIRED" }));
    const { processMarketplaceCharge } = await import("./marketplacePayments.service.js");
    await Promise.all([processMarketplaceCharge("LTR-MP-1", charge(1_000_000)), processMarketplaceCharge("LTR-MP-1", charge(1_000_000))]);
    expect(repo.updateListingStatus).toHaveBeenCalledTimes(1);
  });

  it("refunds a charge for the wrong amount", async () => {
    prisma.marketplacePayment.findUnique.mockResolvedValue(payment);
    prisma.marketplacePayment.updateMany.mockResolvedValue({ count: 1 });
    prisma.marketplacePayment.findUniqueOrThrow.mockResolvedValue(payment);
    const { processMarketplaceCharge } = await import("./marketplacePayments.service.js");
    await processMarketplaceCharge("LTR-MP-1", charge(500_000));
    expect(paystack.refundTransaction).toHaveBeenCalledWith("LTR-MP-1", 500_000);
    expect(prisma.marketplacePayment.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "REFUNDED" }) }));
    expect(repo.updateListingStatus).not.toHaveBeenCalled();
  });

  it("refunds a fee for a listing that was suspended before the charge arrived", async () => {
    prisma.marketplacePayment.findUnique.mockResolvedValue(payment);
    prisma.marketplacePayment.updateMany.mockResolvedValue({ count: 1 });
    prisma.marketplacePayment.findUniqueOrThrow.mockResolvedValue(payment);
    repo.findListingById.mockResolvedValue(saleListing({ status: "SUSPENDED" }));
    const { processMarketplaceCharge } = await import("./marketplacePayments.service.js");
    await processMarketplaceCharge("LTR-MP-1", charge(1_000_000));
    expect(paystack.refundTransaction).toHaveBeenCalledWith("LTR-MP-1", 1_000_000);
  });

  it("records the promotion window the database computed (stacking is tested in src/integration)", async () => {
    const endsAt = new Date(Date.now() + 10 * DAY);
    const tx = { $queryRaw: vi.fn().mockResolvedValue([{ promotedUntil: endsAt }]), promotion: { update: vi.fn() } };
    prisma.$transaction.mockImplementationOnce(async (fn: unknown) => (fn as (t: typeof tx) => Promise<unknown>)(tx));
    prisma.marketplacePayment.findUnique.mockResolvedValue({ ...payment, purpose: "PROMOTION", amount: { toNumber: () => 7_500 } });
    prisma.marketplacePayment.updateMany.mockResolvedValue({ count: 1 });
    prisma.promotion.findUnique.mockResolvedValue({ id: "promo-1", plan: "FEATURED_7_DAYS", listingId: "listing-1" });
    const { processMarketplaceCharge } = await import("./marketplacePayments.service.js");
    await processMarketplaceCharge("LTR-MP-1", charge(750_000));
    expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
    expect(tx.promotion.update).toHaveBeenCalledWith({
      where: { id: "promo-1" },
      data: { status: "ACTIVE", startsAt: new Date(endsAt.getTime() - 7 * DAY), endsAt },
    });
    expect(paystack.refundTransaction).not.toHaveBeenCalled();
  });

  it("refunds a promotion bought for a listing that is no longer live", async () => {
    const tx = { $queryRaw: vi.fn().mockResolvedValue([]), promotion: { update: vi.fn() } };
    prisma.$transaction.mockImplementationOnce(async (fn: unknown) => (fn as (t: typeof tx) => Promise<unknown>)(tx));
    prisma.marketplacePayment.findUnique.mockResolvedValue({ ...payment, purpose: "PROMOTION", amount: { toNumber: () => 7_500 } });
    prisma.marketplacePayment.findUniqueOrThrow.mockResolvedValue({ ...payment, purpose: "PROMOTION", metadata: {} });
    prisma.marketplacePayment.updateMany.mockResolvedValue({ count: 1 });
    prisma.promotion.findUnique.mockResolvedValue({ id: "promo-1", plan: "FEATURED_7_DAYS", listingId: "listing-1" });
    const { processMarketplaceCharge } = await import("./marketplacePayments.service.js");
    await processMarketplaceCharge("LTR-MP-1", charge(750_000));
    expect(tx.promotion.update).not.toHaveBeenCalled();
    expect(paystack.refundTransaction).toHaveBeenCalledWith("LTR-MP-1", 750_000);
  });
});

describe("reports", () => {
  it("takes a sale off the market once enough different people report it", async () => {
    prisma.listing.findUnique.mockResolvedValue({ id: "listing-1", landlordId: "seller-1", status: "ACTIVE", dealType: "SALE", property: { title: "Plot" } });
    prisma.listingReport.findFirst.mockResolvedValue(null);
    prisma.listingReport.create.mockResolvedValue({ id: "r1", status: "OPEN" });
    prisma.listingReport.groupBy.mockResolvedValue(Array.from({ length: MARKETPLACE_RULES.reportsToHold }, (_, i) => ({ reporterId: `u${i}` })));
    prisma.listing.updateMany.mockResolvedValue({ count: 1 });
    const { reportListing } = await import("./reports.service.js");
    await reportListing("listing-1", "buyer-1", { reason: "SCAM" });
    expect(prisma.listing.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "PENDING_REVIEW" }) }));
  });

  it("never takes a rental offline because of reports alone", async () => {
    prisma.listing.findUnique.mockResolvedValue({ id: "listing-1", landlordId: "landlord-1", status: "ACTIVE", dealType: "RENT", property: { title: "Flat" } });
    prisma.listingReport.findFirst.mockResolvedValue(null);
    prisma.listingReport.create.mockResolvedValue({ id: "r1", status: "OPEN" });
    prisma.listingReport.groupBy.mockResolvedValue(Array.from({ length: 10 }, (_, i) => ({ reporterId: `u${i}` })));
    const { reportListing } = await import("./reports.service.js");
    await reportListing("listing-1", "tenant-1", { reason: "SCAM" });
    expect(prisma.listing.updateMany).not.toHaveBeenCalled();
  });

  it("does not let a lister report their own listing", async () => {
    prisma.listing.findUnique.mockResolvedValue({ id: "listing-1", landlordId: "seller-1", status: "ACTIVE", dealType: "SALE", property: { title: "Plot" } });
    const { reportListing } = await import("./reports.service.js");
    await expect(reportListing("listing-1", "seller-1", { reason: "SCAM" })).rejects.toMatchObject({ statusCode: 409 });
  });
});
