// Listing search, detail, creation, publishing and saved homes.

import { calculateMoveInCost, detectContentFlags, MARKETPLACE_RULES, shouldHoldForReview } from "@lettr/utils";
import type { ListingStatus, Prisma, UserRole } from "@prisma/client";
import { purchasesEnabled } from "../config/env.js";
import { prisma } from "../lib/prisma.js";
import { deleteStoredFile } from "../lib/storage.js";
import { createError } from "../middleware/errorHandler.js";
import * as listingsRepo from "../repositories/listings.repository.js";
import type { SearchFilters } from "../repositories/listings.repository.js";
import { notify } from "./notify.js";
import { publicChecksFor } from "./verificationChecks.service.js";

type Money = { toNumber(): number };
type ListingRecord = NonNullable<Awaited<ReturnType<typeof listingsRepo.findListingById>>>;

interface SearchQuery extends SearchFilters {
  page: number;
  limit: number;
  sortBy?: string;
}

/** What a tenant pays to move in. Sales have no move-in cost: the buyer and seller agree terms off Lettr. */
function costOf(listing: { annualRent: Money | null; cautionFee: Money | null; serviceCharge: Money; legalFee: Money }) {
  if (!listing.annualRent || !listing.cautionFee) return null;
  return calculateMoveInCost({
    annualRent: listing.annualRent.toNumber(),
    cautionFee: listing.cautionFee.toNumber(),
    serviceCharge: listing.serviceCharge.toNumber(),
    legalFee: listing.legalFee.toNumber(),
  });
}

function enrich<T extends ListingRecord>(listing: T, savedIds?: Set<string>) {
  return { ...listing, moveInCost: costOf(listing), isSaved: savedIds?.has(listing.id) ?? false };
}

/**
 * The street address and exact pin are private until a tenant has paid; the
 * tenancy agreement shows them then. Everyone else sees neighbourhood and area.
 */
function forPublic<T extends { property: { address: string; latitude: number | null; longitude: number | null; titleReference?: string | null } }>(listing: T): T {
  const round = (value: number | null) => (value === null ? null : Math.round(value * 100) / 100);
  return {
    ...listing,
    property: {
      ...listing.property,
      address: "",
      // The document number would let anyone impersonate the owner at the land registry.
      titleReference: null,
      latitude: round(listing.property.latitude),
      longitude: round(listing.property.longitude),
    },
  };
}

export async function searchListings(query: SearchQuery, userId?: string) {
  const skip = (query.page - 1) * query.limit;
  const [{ listings, total }, featured] = await Promise.all([
    listingsRepo.searchListings(query, skip, query.limit, query.sortBy),
    query.page === 1 ? listingsRepo.findFeatured(query, MARKETPLACE_RULES.featuredSlots) : Promise.resolve([]),
  ]);
  const ids = [...listings, ...featured].map((l) => l.id);
  const savedIds = userId ? await listingsRepo.getSavedListingIds(userId, ids) : undefined;
  return {
    listings: listings.map((listing) => forPublic(enrich(listing, savedIds))),
    featured: featured.map((listing) => forPublic(enrich(listing, savedIds))),
    pagination: { page: query.page, limit: query.limit, total, totalPages: Math.max(1, Math.ceil(total / query.limit)) },
  };
}

export async function getMapListings(query: SearchFilters) {
  // Pins show the area, not the exact building.
  const pins = await listingsRepo.getMapListings(query);
  const round = (value: number | null) => (value === null ? null : Math.round(value * 100) / 100);
  return pins.map((pin) => ({ ...pin, property: { ...pin.property, latitude: round(pin.property.latitude), longitude: round(pin.property.longitude) } }));
}

/**
 * Active listings are public. Owners and admins see any status. A tenant with a
 * conversation or tenancy for the home can still see it after it's taken.
 */
async function canView(listing: ListingRecord, userId?: string, role?: UserRole) {
  if (listing.status === "ACTIVE") return true;
  if (!userId) return false;
  if (listing.landlordId === userId || role === "ADMIN") return true;
  const link = await prisma.inquiry.findUnique({ where: { listingId_tenantId: { listingId: listing.id, tenantId: userId } }, select: { id: true } });
  if (link) return true;
  // Stage D: a buyer who made an offer can still open the listing once it's reserved or sold.
  if (!purchasesEnabled) return false;
  const offer = await prisma.purchaseOffer.findFirst({ where: { listingId: listing.id, buyerId: userId }, select: { id: true } });
  return Boolean(offer);
}

export async function getListing(id: string, userId?: string, role?: UserRole) {
  const listing = await listingsRepo.findListingById(id);
  if (!listing || !(await canView(listing, userId, role))) throw createError("This home isn't available.", 404);
  if (listing.landlordId !== userId && listing.status === "ACTIVE") {
    listingsRepo.incrementViewCount(id).catch(() => undefined);
  }
  const [savedIds, checks] = await Promise.all([
    userId ? listingsRepo.getSavedListingIds(userId, [id]) : Promise.resolve(undefined),
    publicChecksFor(listing.propertyId),
  ]);
  const enriched = { ...enrich(listing, savedIds), checks };
  return listing.landlordId === userId || role === "ADMIN" ? enriched : forPublic(enriched);
}

async function ownedListing(id: string, landlordId: string) {
  const listing = await listingsRepo.findListingById(id);
  if (!listing) throw createError("Listing not found.", 404);
  if (listing.landlordId !== landlordId) throw createError("You can only manage your own listings.", 403);
  return listing;
}

type ListingBody = Record<string, unknown> & {
  dealType?: "RENT" | "SALE";
  price?: number;
  annualRent?: number;
  cautionFee?: number;
  authorityConfirmed?: boolean;
  availableFrom?: string;
};

/**
 * Turns validated form input into listing columns. For a rental the headline
 * price is always the annual rent (a database CHECK insists). A sale carries
 * no rent terms, and is available from today unless the lister says otherwise.
 */
export function listingColumns(input: ListingBody, dealType: "RENT" | "SALE", now = new Date()) {
  const { authorityConfirmed, dealType: _ignored, ...rest } = input;
  const columns: Record<string, unknown> = { ...rest };
  if (dealType === "RENT") {
    delete columns.price;
    if (input.annualRent !== undefined) columns.price = input.annualRent;
  } else {
    delete columns.annualRent;
    delete columns.cautionFee;
  }
  if (authorityConfirmed === true) columns.authorityConfirmedAt = now;
  return columns;
}

export async function createListing(body: { property: Record<string, unknown>; listing: ListingBody }, landlordId: string) {
  const dealType = body.listing.dealType ?? "RENT";
  const listing = await listingsRepo.createPropertyWithListing({
    landlordId,
    property: body.property,
    listing: {
      ...listingColumns(body.listing, dealType),
      dealType,
      availableFrom: body.listing.availableFrom ?? new Date().toISOString(),
    },
  });
  return enrich(listing);
}

// Terms that are locked once a tenant is committing money to them.
const LOCKED_TERMS = ["annualRent", "cautionFee", "serviceCharge", "legalFee", "availableFrom", "minimumLeaseTerm", "price"];

export async function updateListing(
  id: string,
  body: { property?: Record<string, unknown>; listing?: Record<string, unknown> },
  landlordId: string,
) {
  const listing = await ownedListing(id, landlordId);
  const committed: ListingStatus[] = ["UNDER_OFFER", "TAKEN"];
  if (committed.includes(listing.status) && body.listing && Object.keys(body.listing).some((key) => LOCKED_TERMS.includes(key))) {
    throw createError("Rent, fees and dates can't change while a tenant is committed to this home.", 409);
  }
  const wasLand = listing.property.propertyType === "LAND";
  const nextType = body.property?.propertyType;
  if (nextType !== undefined && (nextType === "LAND") !== wasLand) {
    throw createError("A home can't become land or the other way round. Create a new listing instead.", 409, { code: "CATEGORY_LOCKED" });
  }
  const terms = body.listing ? listingColumns(body.listing as ListingBody, listing.dealType) : undefined;
  if (listing.dealType === "SALE" && typeof terms?.price === "number" && terms.price < MARKETPLACE_RULES.minSalePrice) {
    throw createError(`Asking price must be at least ₦${MARKETPLACE_RULES.minSalePrice.toLocaleString("en-NG")}.`, 400);
  }
  const updated = await listingsRepo.updatePropertyAndListing(id, listing.propertyId, body.property, terms);
  return enrich(updated);
}

/** Checks that apply whatever the deal type: the listing can be shown at all. */
export function assertPublishable(listing: ListingRecord) {
  if (listing.status === "SUSPENDED") throw createError("This listing was suspended by Lettr. Contact support to reinstate it.", 409);
  if (listing.status === "UNDER_OFFER" || listing.status === "TAKEN") {
    throw createError(listing.dealType === "SALE" ? "This property is marked as sold." : "This home is already let or held for a tenant.", 409);
  }
  if (listing.status === "PENDING_REVIEW") throw createError("Lettr is reviewing this listing. We'll let you know when it's live.", 409, { code: "IN_REVIEW" });
  if (listing.property.photos.length === 0) throw createError("Add at least one photo before publishing.", 409, { code: "PHOTOS_REQUIRED" });
  const verification = listing.landlord.landlordProfile?.verificationStatus;
  if (verification !== "VERIFIED" && verification !== "PENDING_REVIEW") {
    throw createError("Submit an ID document for verification before publishing.", 409, { code: "VERIFICATION_REQUIRED" });
  }
  if (listing.dealType === "SALE" && !listing.authorityConfirmedAt) {
    throw createError("Confirm you own this property or are authorised to sell it.", 409, { code: "AUTHORITY_REQUIRED" });
  }
}

/** Automatic checks: risky wording, contact details, and the same property listed by someone else. */
export async function moderationFlagsFor(listing: ListingRecord) {
  const flags: string[] = detectContentFlags(`${listing.property.title}\n${listing.property.description}`);
  const address = listing.property.address.trim();
  if (address.length >= 8) {
    const sameAddress = await prisma.listing.findMany({
      where: {
        id: { not: listing.id },
        status: { in: ["ACTIVE", "PENDING_REVIEW", "UNDER_OFFER"] },
        property: { address: { equals: address, mode: "insensitive" }, lga: { equals: listing.property.lga, mode: "insensitive" } },
      },
      select: { landlordId: true },
    });
    if (sameAddress.some((other) => other.landlordId !== listing.landlordId)) flags.push("DUPLICATE_OTHER_LISTER");
    else if (sameAddress.length) flags.push("DUPLICATE_OWN");
  }
  return flags;
}

/**
 * Does publishing this sale listing need a listing fee? The lister's first sale
 * listing is free. Otherwise the listing must still be inside a period it has
 * already been given (it was archived or held for review), or be paid for.
 */
export async function saleFeeRequired(listing: ListingRecord, now = new Date()) {
  if (listing.dealType !== "SALE") return false;
  if (listing.expiresAt && listing.expiresAt > now) return false;
  if (listing.publishedAt) return true;
  const earlier = await prisma.listing.count({
    where: { landlordId: listing.landlordId, dealType: "SALE", publishedAt: { not: null }, id: { not: listing.id } },
  });
  return earlier >= MARKETPLACE_RULES.freeSaleListings;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Puts a listing live, or holds it for review when an automatic check matched.
 * `extendPeriod` starts a fresh sale period (a paid fee, or the free first listing).
 * Used by publishing and by a successful listing-fee payment.
 */
export async function goLive(listing: ListingRecord, options: { extendPeriod: boolean; now?: Date }) {
  const now = options.now ?? new Date();
  const flags = await moderationFlagsFor(listing);
  // Rentals keep publishing straight away, as before; the flags still show in admin.
  const hold = listing.dealType === "SALE" && shouldHoldForReview(flags);
  const extra: Prisma.ListingUpdateInput = { moderationFlags: flags, publishedAt: listing.publishedAt ?? now };
  if (listing.dealType === "SALE" && options.extendPeriod) {
    const from = listing.expiresAt && listing.expiresAt > now ? listing.expiresAt : now;
    extra.expiresAt = new Date(from.getTime() + MARKETPLACE_RULES.saleListingDays * DAY_MS);
  }
  return listingsRepo.updateListingStatus(listing.id, hold ? "PENDING_REVIEW" : "ACTIVE", extra);
}

export async function publishListing(id: string, landlordId: string) {
  const listing = await ownedListing(id, landlordId);
  if (listing.status === "ACTIVE") return enrich(listing);
  assertPublishable(listing);

  const now = new Date();
  const feeRequired = await saleFeeRequired(listing, now);
  if (feeRequired) {
    throw createError(
      `Sale listings after your first cost ₦${MARKETPLACE_RULES.saleListingFee.toLocaleString("en-NG")} for ${MARKETPLACE_RULES.saleListingDays} days.`,
      402,
      { code: "LISTING_FEE_REQUIRED", data: { amount: MARKETPLACE_RULES.saleListingFee } },
    );
  }
  const inPeriod = Boolean(listing.expiresAt && listing.expiresAt > now);
  const published = await goLive(listing, { extendPeriod: listing.dealType === "SALE" && !inPeriod, now });
  return enrich(published);
}

/** Called by a successful listing-fee payment: same checks as publishing, minus the fee. */
export async function publishPaidListing(id: string) {
  const listing = await listingsRepo.findListingById(id);
  if (!listing) throw createError("Listing not found.", 404);
  assertPublishable(listing);
  return goLive(listing, { extendPeriod: true });
}

/** A sale is agreed off Lettr; the lister records it so buyers stop asking. */
export async function markSold(id: string, landlordId: string) {
  const listing = await ownedListing(id, landlordId);
  if (listing.dealType !== "SALE") throw createError("Rentals are marked as let when the tenant pays.", 409);
  if (listing.status === "TAKEN") return enrich(listing);
  const open = await prisma.inquiry.findMany({
    where: { listingId: id, status: { notIn: ["DECLINED", "EXPIRED"] } },
    select: { id: true, tenantId: true },
  });
  const sold = await prisma.$transaction(async (tx) => {
    await tx.inquiry.updateMany({
      where: { id: { in: open.map((i) => i.id) } },
      data: { status: "DECLINED", closedAt: new Date(), closedReason: "Property sold" },
    });
    await tx.promotion.updateMany({ where: { listingId: id, status: "ACTIVE" }, data: { status: "CANCELLED" } });
    return tx.listing.update({
      where: { id },
      data: { status: "TAKEN", takenAt: new Date(), promotedUntil: null },
      include: listingsRepo.LISTING_INCLUDE,
    });
  });
  await Promise.all(
    open.map((inquiry) =>
      notify({
        userId: inquiry.tenantId,
        type: "SYSTEM",
        title: `${listing.property.title} has been sold`,
        body: "The seller has marked this property as sold.",
        link: `/messages/${inquiry.id}`,
      }),
    ),
  );
  return enrich(sold);
}

export async function archiveListing(id: string, landlordId: string) {
  const listing = await ownedListing(id, landlordId);
  if (listing.status === "UNDER_OFFER" || (listing.status === "TAKEN" && listing.dealType === "RENT")) {
    throw createError("You can't archive a home that a tenant has accepted or paid for.", 409);
  }
  if (listing.status === "SUSPENDED") throw createError("Suspended listings are managed by Lettr.", 409);

  const open = await prisma.inquiry.findMany({
    where: { listingId: id, status: { notIn: ["DECLINED", "EXPIRED", "ACCEPTED"] } },
    select: { id: true, tenantId: true },
  });
  const archived = await prisma.$transaction(async (tx) => {
    await tx.inquiry.updateMany({
      where: { id: { in: open.map((i) => i.id) } },
      data: { status: "DECLINED", closedAt: new Date(), closedReason: "Listing taken off the market" },
    });
    return tx.listing.update({ where: { id }, data: { status: "ARCHIVED" }, include: listingsRepo.LISTING_INCLUDE });
  });
  await Promise.all(
    open.map((inquiry) =>
      notify({
        userId: inquiry.tenantId,
        type: "SYSTEM",
        title: `${listing.property.title} is no longer available`,
        body: "The landlord has taken this home off the market.",
        link: `/messages/${inquiry.id}`,
      }),
    ),
  );
  return enrich(archived);
}

/** Drafts that never reached a tenant are deleted outright; anything else is archived. */
export async function deleteListing(id: string, landlordId: string) {
  const listing = await ownedListing(id, landlordId);
  const hasHistory = await prisma.inquiry.count({ where: { listingId: id } });
  if (listing.status !== "DRAFT" || hasHistory) return archiveListing(id, landlordId);

  await prisma.$transaction(async (tx) => {
    await tx.savedListing.deleteMany({ where: { listingId: id } });
    await tx.listing.delete({ where: { id } });
    const otherListings = await tx.listing.count({ where: { propertyId: listing.propertyId } });
    if (!otherListings) await tx.property.delete({ where: { id: listing.propertyId } });
  });
  await Promise.all(listing.property.photos.map((photo) => deleteStoredFile(photo.publicId)));
  return { deleted: true };
}

export async function saveListing(listingId: string, userId: string) {
  const listing = await prisma.listing.findUnique({ where: { id: listingId }, select: { status: true } });
  if (!listing) throw createError("Listing not found.", 404);
  if (listing.status !== "ACTIVE") throw createError("Only available homes can be saved.", 409);
  await listingsRepo.saveListing(userId, listingId);
  return { saved: true };
}

export async function unsaveListing(listingId: string, userId: string) {
  await listingsRepo.unsaveListing(userId, listingId);
  return { saved: false };
}

export async function getSavedListings(userId: string) {
  const saved = await listingsRepo.getSavedListings(userId);
  return saved.map((entry) => ({ savedAt: entry.createdAt, listing: forPublic({ ...enrich(entry.listing), isSaved: true }) }));
}

export async function getMyListings(landlordId: string) {
  const listings = await listingsRepo.getListingsByLandlord(landlordId);
  const now = new Date();
  return Promise.all(
    listings.map(async ({ _count, ...listing }) => ({
      ...enrich(listing),
      openInquiries: _count.inquiries,
      savedCount: _count.savedBy,
      // Lets the dashboard say "Publish" or "Pay ₦10,000 and publish" before the lister clicks.
      listingFeeRequired: listing.status === "ACTIVE" ? false : await saleFeeRequired(listing, now),
    })),
  );
}

/** A landlord's own listing in any status, for the editor. */
export async function getMyListing(id: string, landlordId: string) {
  const listing = await ownedListing(id, landlordId);
  return { ...enrich(listing), listingFeeRequired: listing.status === "ACTIVE" ? false : await saleFeeRequired(listing) };
}
