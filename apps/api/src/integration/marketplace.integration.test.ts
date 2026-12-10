// Stage B against a real database: constraints from the migration, rental-first search,
// listing fees and promotions applied exactly once (including at the same moment), refunds
// that fail, and report holds. See setup.ts for how to run these.

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type * as PaystackModule from "../lib/paystack.js";
import type { prisma as PrismaClientInstance } from "../lib/prisma.js";
import { configureIntegrationEnv, Fixtures, integrationUrl } from "./setup.js";

configureIntegrationEnv();

// Paystack is simulated (no secret key). Refunds can be made to fail on demand.
const refundBehaviour = vi.hoisted(() => ({ fail: false }));
vi.mock("../lib/paystack.js", async (importOriginal) => {
  const original = await importOriginal<typeof PaystackModule>();
  return {
    ...original,
    refundTransaction: async (...args: Parameters<typeof original.refundTransaction>) => {
      if (refundBehaviour.fail) throw new Error("Paystack is unavailable");
      return original.refundTransaction(...args);
    },
  };
});

const DAY = 24 * 60 * 60 * 1000;
const days = (from: Date | null | undefined, to: Date | null | undefined) => Math.round(((to?.getTime() ?? 0) - (from?.getTime() ?? 0)) / DAY);

describe.skipIf(!integrationUrl)("marketplace on a real database", () => {
  let prisma: typeof PrismaClientInstance;
  let fx: Fixtures;

  beforeAll(async () => {
    ({ prisma } = await import("../lib/prisma.js"));
    fx = new Fixtures(prisma);
  });

  afterAll(async () => {
    await fx.cleanup();
    await prisma.$disconnect();
  });

  describe("database constraints from the Stage B migration", () => {
    it("refuses a rental without its rent terms", async () => {
      const lister = await fx.user("LANDLORD");
      const listing = await fx.listing(lister.id);
      await expect(prisma.listing.update({ where: { id: listing.id }, data: { annualRent: null } })).rejects.toThrow(/listings_rent_terms_check/);
    });

    it("refuses a rental whose price differs from its annual rent", async () => {
      const lister = await fx.user("LANDLORD");
      const listing = await fx.listing(lister.id);
      await expect(prisma.listing.update({ where: { id: listing.id }, data: { price: 1 } })).rejects.toThrow(/listings_rent_terms_check/);
    });

    it("allows a sale without rent terms", async () => {
      const lister = await fx.user("LANDLORD");
      const listing = await fx.listing(lister.id, { dealType: "SALE" });
      expect(listing.annualRent).toBeNull();
      expect(Number(listing.price)).toBe(45_000_000);
    });

    it("requires a verification check to be about exactly one subject", async () => {
      const lister = await fx.user("LANDLORD");
      const listing = await fx.listing(lister.id, { dealType: "SALE" });
      await expect(
        prisma.verificationCheck.create({ data: { kind: "TITLE_DOCUMENT", userId: lister.id, propertyId: listing.propertyId } }),
      ).rejects.toThrow(/verification_checks_one_subject_check/);
    });
  });

  describe("search", () => {
    it("returns rentals by default, and sales or land only when asked", async () => {
      const { ListingSearchSchema } = await import("@lettr/zod-schemas");
      const { searchListings } = await import("../services/listings.service.js");
      const lister = await fx.user("LANDLORD");
      await fx.listing(lister.id, { status: "ACTIVE" });
      await fx.listing(lister.id, { dealType: "SALE", status: "ACTIVE", expiresInDays: 30 });
      await fx.listing(lister.id, { dealType: "SALE", status: "ACTIVE", land: true, expiresInDays: 30 });
      await fx.listing(lister.id, { dealType: "SALE", status: "ACTIVE", expiresInDays: -1 }); // period over: hidden

      const search = (params: Record<string, string>) => searchListings(ListingSearchSchema.parse({ q: fx.tag, ...params }) as never);
      const rent = await search({});
      expect(rent.listings.map((l) => l.dealType)).toEqual(["RENT"]);
      const homes = await search({ dealType: "SALE", category: "homes" });
      expect(homes.listings).toHaveLength(1);
      expect(homes.listings[0]!.property.propertyType).not.toBe("LAND");
      const land = await search({ dealType: "SALE", category: "land" });
      expect(land.listings.map((l) => l.property.propertyType)).toEqual(["LAND"]);
    });
  });

  describe("listing fees", () => {
    it("charges for a second sale listing, then publishes it once paid, exactly once", async () => {
      const { publishListing } = await import("../services/listings.service.js");
      const payments = await import("../services/marketplacePayments.service.js");
      const lister = await fx.user("LANDLORD", { listerType: "AGENT" });
      await fx.listing(lister.id, { dealType: "SALE", status: "ACTIVE", expiresInDays: 20 }); // the free one
      const second = await fx.listing(lister.id, { dealType: "SALE" });

      await expect(publishListing(second.id, lister.id)).rejects.toMatchObject({ statusCode: 402, code: "LISTING_FEE_REQUIRED" });

      const checkout = await payments.initiate({ purpose: "LISTING_FEE", listingId: second.id }, lister.id);
      expect(checkout.simulated).toBe(true);
      expect(checkout.reference).toMatch(/^LTR-MP-/);
      await payments.simulateSuccess(checkout.reference, lister.id);

      const live = await prisma.listing.findUniqueOrThrow({ where: { id: second.id } });
      expect(live.status).toBe("ACTIVE");
      expect(days(new Date(), live.expiresAt)).toBe(60);

      // Paystack retries webhooks: the same charge again changes nothing.
      const payment = await prisma.marketplacePayment.findUniqueOrThrow({ where: { reference: checkout.reference } });
      await payments.processMarketplaceCharge(checkout.reference, { status: "success", reference: checkout.reference, amount: 1_000_000, currency: "NGN", raw: {} });
      const after = await prisma.listing.findUniqueOrThrow({ where: { id: second.id } });
      expect(after.expiresAt).toEqual(live.expiresAt);
      expect(payment.status).toBe("SUCCEEDED");
    });

    it("adds both periods when two renewals are applied at the same moment", async () => {
      const payments = await import("../services/marketplacePayments.service.js");
      const lister = await fx.user("LANDLORD");
      const listing = await fx.listing(lister.id, { dealType: "SALE", status: "ACTIVE", expiresInDays: 10 });
      const before = await prisma.listing.findUniqueOrThrow({ where: { id: listing.id } });
      const a = await payments.initiate({ purpose: "LISTING_FEE", listingId: listing.id }, lister.id);
      const b = await payments.initiate({ purpose: "LISTING_FEE", listingId: listing.id }, lister.id);
      await Promise.all([payments.simulateSuccess(a.reference, lister.id), payments.simulateSuccess(b.reference, lister.id)]);
      const after = await prisma.listing.findUniqueOrThrow({ where: { id: listing.id } });
      expect(days(before.expiresAt, after.expiresAt)).toBe(120);
    });

    it("refuses a listing fee for a rental", async () => {
      const payments = await import("../services/marketplacePayments.service.js");
      const lister = await fx.user("LANDLORD");
      const rental = await fx.listing(lister.id, { status: "ACTIVE" });
      await expect(payments.initiate({ purpose: "LISTING_FEE", listingId: rental.id }, lister.id)).rejects.toMatchObject({ code: "NO_FEE_FOR_RENTALS" });
    });
  });

  describe("promotions", () => {
    it("stacks two promotions applied at the same moment", async () => {
      const payments = await import("../services/marketplacePayments.service.js");
      const lister = await fx.user("LANDLORD");
      const listing = await fx.listing(lister.id, { status: "ACTIVE" }); // a rental: no sale period to outlast
      const a = await payments.initiate({ purpose: "PROMOTION", listingId: listing.id, plan: "FEATURED_7_DAYS" }, lister.id);
      const b = await payments.initiate({ purpose: "PROMOTION", listingId: listing.id, plan: "FEATURED_7_DAYS" }, lister.id);
      const start = new Date();
      await Promise.all([payments.simulateSuccess(a.reference, lister.id), payments.simulateSuccess(b.reference, lister.id)]);
      const after = await prisma.listing.findUniqueOrThrow({ where: { id: listing.id } });
      expect(days(start, after.promotedUntil)).toBe(14);
      const promotions = await prisma.promotion.findMany({ where: { listingId: listing.id }, orderBy: { endsAt: "asc" } });
      expect(promotions.map((p) => p.status)).toEqual(["ACTIVE", "ACTIVE"]);
      expect(promotions[0]!.endsAt).toEqual(promotions[1]!.startsAt);
    });

    it("won't sell featured days beyond a sale listing's period", async () => {
      const payments = await import("../services/marketplacePayments.service.js");
      const lister = await fx.user("LANDLORD");
      const listing = await fx.listing(lister.id, { dealType: "SALE", status: "ACTIVE", expiresInDays: 5 });
      await expect(payments.initiate({ purpose: "PROMOTION", listingId: listing.id, plan: "FEATURED_7_DAYS" }, lister.id)).rejects.toMatchObject({
        code: "PROMOTION_OUTLASTS_LISTING",
      });
    });

    it("ends a listing's promotions when it is marked sold", async () => {
      const payments = await import("../services/marketplacePayments.service.js");
      const { markSold } = await import("../services/listings.service.js");
      const lister = await fx.user("LANDLORD");
      const listing = await fx.listing(lister.id, { dealType: "SALE", status: "ACTIVE", expiresInDays: 40 });
      const checkout = await payments.initiate({ purpose: "PROMOTION", listingId: listing.id, plan: "FEATURED_7_DAYS" }, lister.id);
      await payments.simulateSuccess(checkout.reference, lister.id);
      await markSold(listing.id, lister.id);
      const promotion = await prisma.promotion.findFirstOrThrow({ where: { listingId: listing.id } });
      expect(promotion.status).toBe("CANCELLED");
      expect((await prisma.listing.findUniqueOrThrow({ where: { id: listing.id } })).promotedUntil).toBeNull();
    });
  });

  describe("refunds", () => {
    it("flags a payment for a manual refund when Paystack refuses, until an admin records it", async () => {
      const payments = await import("../services/marketplacePayments.service.js");
      const lister = await fx.user("LANDLORD");
      const admin = await fx.user("ADMIN");
      const listing = await fx.listing(lister.id, { status: "ACTIVE" });
      const checkout = await payments.initiate({ purpose: "PROMOTION", listingId: listing.id, plan: "FEATURED_7_DAYS" }, lister.id);
      await prisma.listing.update({ where: { id: listing.id }, data: { status: "SUSPENDED" } }); // can't be featured any more

      refundBehaviour.fail = true;
      try {
        await payments.simulateSuccess(checkout.reference, lister.id);
      } finally {
        refundBehaviour.fail = false;
      }
      const flagged = await prisma.marketplacePayment.findUniqueOrThrow({ where: { reference: checkout.reference } });
      expect(flagged.status).toBe("SUCCEEDED");
      expect(flagged.metadata).toMatchObject({ refundNeeded: { amount: 7_500, error: "Paystack is unavailable" } });

      await payments.markRefunded(flagged.id, admin.id, "Refunded in Paystack, ref RF-1");
      const refunded = await prisma.marketplacePayment.findUniqueOrThrow({ where: { id: flagged.id } });
      expect(refunded.status).toBe("REFUNDED");
      expect(refunded.metadata).not.toHaveProperty("refundNeeded");
      expect(await prisma.adminAction.count({ where: { targetId: flagged.id, action: "MARKETPLACE_PAYMENT_REFUNDED" } })).toBe(1);
    });
  });

  describe("reports", () => {
    it("holds a sale after three people report it, and restores it when the reports are dismissed", async () => {
      const reports = await import("../services/reports.service.js");
      const lister = await fx.user("LANDLORD");
      const admin = await fx.user("ADMIN");
      const listing = await fx.listing(lister.id, { dealType: "SALE", status: "ACTIVE", expiresInDays: 30 });
      const reporters = await Promise.all([fx.user("TENANT"), fx.user("TENANT"), fx.user("TENANT")]);
      for (const reporter of reporters) await reports.reportListing(listing.id, reporter.id, { reason: "SCAM" });

      const held = await prisma.listing.findUniqueOrThrow({ where: { id: listing.id } });
      expect(held.status).toBe("PENDING_REVIEW");
      expect(held.moderationFlags).toContain("REPORTED");

      const open = await prisma.listingReport.findMany({ where: { listingId: listing.id, status: "OPEN" } });
      for (const report of open) await reports.resolveReport(report.id, admin.id, { action: "DISMISS", resolution: "Checked the title documents: genuine." });
      const restored = await prisma.listing.findUniqueOrThrow({ where: { id: listing.id } });
      expect(restored.status).toBe("ACTIVE");
    });

    it("never takes a rental offline because of reports", async () => {
      const reports = await import("../services/reports.service.js");
      const lister = await fx.user("LANDLORD");
      const listing = await fx.listing(lister.id, { status: "ACTIVE" });
      for (let i = 0; i < 3; i += 1) {
        const reporter = await fx.user("TENANT");
        await reports.reportListing(listing.id, reporter.id, { reason: "MISLEADING" });
      }
      expect((await prisma.listing.findUniqueOrThrow({ where: { id: listing.id } })).status).toBe("ACTIVE");
    });
  });
});
