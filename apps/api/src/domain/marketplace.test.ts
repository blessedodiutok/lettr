// Stage B rules that need no database: validation, search, moderation and payment routing.
import { CreateListingSchema, InitiateMarketplacePaymentSchema, ListingSearchSchema, SignupSchema } from "@lettr/zod-schemas";
import { detectContentFlags, formatListingPrice, getListingStatusMeta, MARKETPLACE_RULES, shouldHoldForReview } from "@lettr/utils";
import { describe, expect, it, vi } from "vitest";

vi.mock("../lib/prisma.js", () => ({ prisma: {} }));
vi.mock("../config/env.js", () => ({
  env: { NODE_ENV: "test", WEB_URL: "http://localhost:3000" },
  isProduction: false,
  isDemo: false,
  isPaystackSimulated: true,
}));

const property = {
  title: "3-bedroom flat in a quiet close",
  description: "A bright flat with good light, a fitted kitchen and space for two cars. Close to schools and the market.",
  propertyType: "THREE_BEDROOM",
  address: "12 Example Close",
  neighbourhood: "Gwarinpa",
  lga: "Municipal Area Council",
  state: "Abuja (FCT)",
  bedrooms: 3,
  bathrooms: 2,
  toilets: 3,
};
const rentTerms = { annualRent: 2_400_000, cautionFee: 500_000, availableFrom: new Date().toISOString() };
const issues = (input: unknown) => {
  const result = CreateListingSchema.safeParse(input);
  return result.success ? [] : result.error.issues.map((issue) => issue.path.join("."));
};

describe("listing validation by deal type", () => {
  it("accepts a rental exactly as before Stage B (no deal type sent)", () => {
    const parsed = CreateListingSchema.parse({ property, listing: rentTerms });
    expect(parsed.listing.dealType).toBe("RENT");
  });

  it("requires the rent terms for a rental", () => {
    expect(issues({ property, listing: { dealType: "RENT" } })).toEqual(
      expect.arrayContaining(["listing.annualRent", "listing.cautionFee", "listing.availableFrom"]),
    );
  });

  it("requires a price and the lister's authority for a sale, not rent terms", () => {
    expect(issues({ property, listing: { dealType: "SALE" } })).toEqual(["listing.price", "listing.authorityConfirmed"]);
    expect(issues({ property, listing: { dealType: "SALE", price: 45_000_000, authorityConfirmed: true } })).toEqual([]);
  });

  it("refuses a sale price below the minimum", () => {
    expect(issues({ property, listing: { dealType: "SALE", price: MARKETPLACE_RULES.minSalePrice - 1, authorityConfirmed: true } })).toEqual([
      "listing.price",
    ]);
  });

  it("only lets land be sold, with land details and a real size", () => {
    const land = { ...property, propertyType: "LAND", bedrooms: 0, bathrooms: 0, toilets: 0 };
    expect(issues({ property: land, listing: rentTerms })).toContain("property.propertyType");
    expect(issues({ property: land, listing: { dealType: "SALE", price: 18_000_000, authorityConfirmed: true } })).toEqual(
      expect.arrayContaining(["property.landDetails.landUse", "property.sizeInSqm"]),
    );
    expect(
      issues({
        property: { ...land, sizeInSqm: 600, landDetails: { landUse: "RESIDENTIAL" } },
        listing: { dealType: "SALE", price: 18_000_000, authorityConfirmed: true },
      }),
    ).toEqual([]);
  });

  it("still requires bathrooms and toilets for homes", () => {
    expect(issues({ property: { ...property, bathrooms: 0, toilets: 0 }, listing: rentTerms })).toEqual(["property.bathrooms", "property.toilets"]);
  });
});

describe("search", () => {
  it("defaults to rentals so older clients never see sales", () => {
    expect(ListingSearchSchema.parse({}).dealType).toBe("RENT");
  });

  it("builds a sale search on price, size, title and lister", async () => {
    const { buildSearchWhere } = await import("../repositories/listings.repository.js");
    const now = new Date("2026-12-09T12:00:00Z");
    const where = buildSearchWhere(
      { dealType: "SALE", category: "land", minPrice: 10_000_000, maxSize: 1000, titleType: "CERTIFICATE_OF_OCCUPANCY", listerType: "DEVELOPER", verifiedOnly: true },
      now,
    );
    expect(where).toMatchObject({
      status: "ACTIVE",
      dealType: "SALE",
      price: { gte: 10_000_000 },
      OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
      landlord: { landlordProfile: { listerType: "DEVELOPER", verificationStatus: "VERIFIED" } },
      property: { propertyType: { equals: "LAND" }, sizeInSqm: { lte: 1000 }, titleType: "CERTIFICATE_OF_OCCUPANCY" },
    });
  });

  it("keeps minRent and maxRent working for rentals", async () => {
    const { buildSearchWhere } = await import("../repositories/listings.repository.js");
    expect(buildSearchWhere({ minRent: 1_000_000, maxRent: 3_000_000 })).toMatchObject({ dealType: "RENT", price: { gte: 1_000_000, lte: 3_000_000 } });
    expect(buildSearchWhere({ category: "homes" }).property).toMatchObject({ propertyType: { not: "LAND" } });
  });
});

describe("moderation", () => {
  it("flags scam wording and contact details, and holds for review", () => {
    expect(detectContentFlags("Pay inspection fee before the viewing")).toContain("SCAM_PHRASE");
    expect(detectContentFlags("Call me on 08031234567")).toContain("CONTACT_DETAILS");
    expect(detectContentFlags("Call +234 803 123 4567")).toContain("CONTACT_DETAILS");
    expect(detectContentFlags("Ready from 2025 with 3 bedrooms")).toEqual([]);
    expect(shouldHoldForReview(["CONTACT_DETAILS"])).toBe(true);
    expect(shouldHoldForReview(["DUPLICATE_OWN"])).toBe(false);
    expect(detectContentFlags(property.description)).toEqual([]);
  });
});

describe("listing columns", () => {
  it("sets a rental's price to its annual rent, whatever the client sent", async () => {
    const { listingColumns } = await import("../services/listings.service.js");
    expect(listingColumns({ annualRent: 2_000_000, cautionFee: 0, price: 1 }, "RENT")).toMatchObject({ price: 2_000_000, annualRent: 2_000_000 });
  });

  it("drops rent terms from a sale and records the authority confirmation", async () => {
    const { listingColumns } = await import("../services/listings.service.js");
    const now = new Date();
    const columns = listingColumns({ price: 40_000_000, annualRent: 1, cautionFee: 1, authorityConfirmed: true }, "SALE", now);
    expect(columns).toMatchObject({ price: 40_000_000, authorityConfirmedAt: now });
    expect(columns).not.toHaveProperty("annualRent");
    expect(columns).not.toHaveProperty("authorityConfirmed");
  });
});

describe("payments and labels", () => {
  it("tells rent and marketplace charges apart, including rent checkouts from before Stage B", async () => {
    const { isMarketplaceCharge } = await import("../services/marketplacePayments.service.js");
    expect(isMarketplaceCharge("RENT", "cm123")).toBe(false);
    expect(isMarketplaceCharge(undefined, "cm123")).toBe(false);
    expect(isMarketplaceCharge("PROMOTION", "anything")).toBe(true);
    expect(isMarketplaceCharge(undefined, "LTR-MP-ABC")).toBe(true);
  });

  it("needs a plan to buy a promotion", () => {
    expect(InitiateMarketplacePaymentSchema.safeParse({ purpose: "PROMOTION", listingId: "cmabcdefghijklmnopqrstuvw" }).success).toBe(false);
  });

  it("shows a sold sale as Sold and prices sales without '/ year'", () => {
    expect(getListingStatusMeta("TAKEN", "SALE").label).toBe("Sold");
    expect(formatListingPrice({ dealType: "SALE", price: 85_000_000 })).not.toContain("year");
    expect(formatListingPrice({ dealType: "RENT", price: 2_000_000 })).toContain("year");
  });

  it("accepts an agent signing up", () => {
    const parsed = SignupSchema.parse({
      email: "agent@example.com",
      password: "Str0ng!Password",
      firstName: "Bisi",
      lastName: "Adeyemi",
      role: "LANDLORD",
      listerType: "AGENT",
      businessName: "Adeyemi Realty",
    });
    expect(parsed.listerType).toBe("AGENT");
  });
});
