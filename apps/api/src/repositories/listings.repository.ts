// Prisma queries for listings and properties.

import type { ListingStatus, Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma.js";

export const LISTING_INCLUDE = {
  property: {
    include: {
      photos: { orderBy: { displayOrder: "asc" as const } },
      amenities: true,
      landDetails: true,
    },
  },
  landlord: {
    select: {
      id: true,
      firstName: true,
      lastName: true,
      avatarUrl: true,
      createdAt: true,
      landlordProfile: {
        select: {
          verificationStatus: true,
          averageRating: true,
          totalReviews: true,
          totalRentalsCompleted: true,
          businessName: true,
          listerType: true,
        },
      },
    },
  },
} satisfies Prisma.ListingInclude;

export interface SearchFilters {
  /** Missing means RENT, so older clients keep seeing only rentals. */
  dealType?: "RENT" | "SALE";
  category?: "homes" | "land";
  minPrice?: number;
  maxPrice?: number;
  minSize?: number;
  maxSize?: number;
  titleType?: string;
  landUse?: string;
  listerType?: string;
  /** Only listers whose identity Lettr has verified. */
  verifiedOnly?: boolean;
  q?: string;
  state?: string;
  lga?: string;
  neighbourhood?: string;
  propertyType?: string;
  minRent?: number;
  maxRent?: number;
  bedrooms?: number;
  isFurnished?: boolean;
  isServiced?: boolean;
}

export function buildSearchWhere(filters: SearchFilters, now = new Date()): Prisma.ListingWhereInput {
  const insensitive = (value: string) => ({ equals: value, mode: "insensitive" as const });
  const contains = (value: string) => ({ contains: value, mode: "insensitive" as const });
  const terms = filters.q?.split(/[\s,]+/).filter((term) => term.length > 1).slice(0, 5) ?? [];
  const range = (min?: number, max?: number) =>
    min !== undefined || max !== undefined ? { ...(min !== undefined && { gte: min }), ...(max !== undefined && { lte: max }) } : undefined;

  // minRent/maxRent are the older names for the price range; for rentals price equals the annual rent.
  const price = range(filters.minPrice ?? filters.minRent, filters.maxPrice ?? filters.maxRent);
  const size = range(filters.minSize, filters.maxSize);
  const propertyType: Prisma.EnumPropertyTypeFilter | undefined = filters.propertyType
    ? { equals: filters.propertyType as Prisma.EnumPropertyTypeFilter["equals"] }
    : filters.category === "land"
      ? { equals: "LAND" }
      : filters.category === "homes"
        ? { not: "LAND" }
        : undefined;
  const profile: Prisma.LandlordProfileWhereInput = {
    ...(filters.listerType && { listerType: filters.listerType as Prisma.EnumListerTypeFilter["equals"] }),
    ...(filters.verifiedOnly && { verificationStatus: "VERIFIED" }),
  };

  return {
    status: "ACTIVE",
    dealType: filters.dealType ?? "RENT",
    // A sale listing past its paid period is hidden even before the nightly job marks it expired.
    OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
    ...(price && { price }),
    ...(Object.keys(profile).length && { landlord: { landlordProfile: profile } }),
    property: {
      ...(filters.state && { state: insensitive(filters.state) }),
      ...(filters.lga && { lga: insensitive(filters.lga) }),
      ...(filters.neighbourhood && { neighbourhood: contains(filters.neighbourhood) }),
      ...(propertyType && { propertyType }),
      ...(filters.bedrooms !== undefined && { bedrooms: { gte: filters.bedrooms } }),
      ...(filters.isFurnished && { isFurnished: true }),
      ...(filters.isServiced && { isServiced: true }),
      ...(size && { sizeInSqm: size }),
      ...(filters.titleType && { titleType: filters.titleType as Prisma.EnumTitleTypeNullableFilter["equals"] }),
      ...(filters.landUse && { landDetails: { landUse: filters.landUse as Prisma.EnumLandUseFilter["equals"] } }),
      // Every search word must match somewhere: "lekki 3 bedroom" narrows rather than widens.
      ...(terms.length && {
        AND: terms.map((term) => ({
          OR: [{ title: contains(term) }, { neighbourhood: contains(term) }, { lga: contains(term) }, { state: contains(term) }, { address: contains(term) }],
        })),
      }),
    },
  };
}

const ORDER: Record<string, Prisma.ListingOrderByWithRelationInput[]> = {
  price_asc: [{ price: "asc" }],
  price_desc: [{ price: "desc" }],
  newest: [{ publishedAt: "desc" }],
  popular: [{ viewCount: "desc" }, { publishedAt: "desc" }],
};

export async function searchListings(filters: SearchFilters, skip: number, take: number, sortBy = "newest") {
  const where = buildSearchWhere(filters);
  const [listings, total] = await prisma.$transaction([
    prisma.listing.findMany({ where, include: LISTING_INCLUDE, orderBy: ORDER[sortBy] ?? ORDER.newest, skip, take }),
    prisma.listing.count({ where }),
  ]);
  return { listings, total };
}

/** Promoted listings that match the search, for the featured strip above the results. */
export async function findFeatured(filters: SearchFilters, take: number, now = new Date()) {
  const where = buildSearchWhere(filters, now);
  const candidates = await prisma.listing.findMany({
    where: { ...where, promotedUntil: { gt: now } },
    include: LISTING_INCLUDE,
    orderBy: { promotedUntil: "desc" },
    take: 20,
  });
  // Rotate so every paying lister gets seen, not only the one whose promotion ends last.
  for (let i = candidates.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [candidates[i], candidates[j]] = [candidates[j]!, candidates[i]!];
  }
  return candidates.slice(0, take);
}

export function getMapListings(filters: SearchFilters) {
  const where = buildSearchWhere(filters);
  return prisma.listing.findMany({
    where: { ...where, property: { ...(where.property as Prisma.PropertyWhereInput), latitude: { not: null }, longitude: { not: null } } },
    select: {
      id: true,
      annualRent: true,
      price: true,
      dealType: true,
      property: {
        select: {
          title: true,
          latitude: true,
          longitude: true,
          propertyType: true,
          bedrooms: true,
          neighbourhood: true,
          photos: { where: { isCover: true }, select: { url: true }, take: 1 },
        },
      },
    },
    take: 500,
  });
}

export function findListingById(id: string) {
  return prisma.listing.findUnique({ where: { id }, include: LISTING_INCLUDE });
}

export function createPropertyWithListing(input: {
  landlordId: string;
  property: Record<string, unknown>;
  listing: Record<string, unknown>;
}) {
  return prisma.$transaction(async (tx) => {
    const { amenities, landDetails, ...propertyData } = input.property as {
      amenities?: Array<{ type: string; notes?: string }>;
      landDetails?: Prisma.LandDetailsCreateWithoutPropertyInput;
    };
    const property = await tx.property.create({
      data: {
        ...(propertyData as Omit<Prisma.PropertyUncheckedCreateInput, "landlordId">),
        landlordId: input.landlordId,
        ...(amenities?.length && { amenities: { create: amenities as Prisma.AmenityCreateWithoutPropertyInput[] } }),
        ...(landDetails && { landDetails: { create: landDetails } }),
      },
    });
    return tx.listing.create({
      data: {
        ...(input.listing as Omit<Prisma.ListingUncheckedCreateInput, "propertyId" | "landlordId" | "availableFrom">),
        availableFrom: new Date(String(input.listing.availableFrom)),
        propertyId: property.id,
        landlordId: input.landlordId,
        status: "DRAFT",
      },
      include: LISTING_INCLUDE,
    });
  });
}

export function updatePropertyAndListing(
  id: string,
  propertyId: string,
  propertyData?: Record<string, unknown>,
  listingData?: Record<string, unknown>,
) {
  return prisma.$transaction(async (tx) => {
    if (propertyData) {
      const { amenities, landDetails, ...fields } = propertyData as {
        amenities?: Array<{ type: string; notes?: string }>;
        landDetails?: Prisma.LandDetailsCreateWithoutPropertyInput;
      };
      await tx.property.update({ where: { id: propertyId }, data: fields as Prisma.PropertyUpdateInput });
      if (landDetails) {
        await tx.landDetails.upsert({ where: { propertyId }, create: { ...landDetails, propertyId }, update: landDetails });
      }
      if (Array.isArray(amenities)) {
        await tx.amenity.deleteMany({ where: { propertyId } });
        if (amenities.length) {
          await tx.amenity.createMany({
            data: amenities.map((amenity) => ({ propertyId, type: amenity.type as Prisma.AmenityCreateManyInput["type"], notes: amenity.notes })),
          });
        }
      }
    }
    return tx.listing.update({
      where: { id },
      data: {
        ...(listingData as Prisma.ListingUpdateInput),
        ...(listingData?.availableFrom ? { availableFrom: new Date(String(listingData.availableFrom)) } : {}),
      },
      include: LISTING_INCLUDE,
    });
  });
}

export function updateListingStatus(id: string, status: ListingStatus, extra: Prisma.ListingUpdateInput = {}) {
  return prisma.listing.update({ where: { id }, data: { status, ...extra }, include: LISTING_INCLUDE });
}

export function incrementViewCount(id: string) {
  return prisma.listing.update({ where: { id }, data: { viewCount: { increment: 1 } }, select: { id: true } });
}

export async function getListingsByLandlord(landlordId: string) {
  const listings = await prisma.listing.findMany({
    where: { landlordId },
    include: {
      ...LISTING_INCLUDE,
      _count: { select: { inquiries: { where: { status: { notIn: ["DECLINED", "EXPIRED"] } } }, savedBy: true } },
    },
    orderBy: { updatedAt: "desc" },
  });
  return listings;
}

export function saveListing(userId: string, listingId: string) {
  return prisma.savedListing.upsert({
    where: { userId_listingId: { userId, listingId } },
    create: { userId, listingId },
    update: {},
  });
}

export function unsaveListing(userId: string, listingId: string) {
  return prisma.savedListing.deleteMany({ where: { userId, listingId } });
}

export function getSavedListings(userId: string) {
  return prisma.savedListing.findMany({
    where: { userId },
    include: { listing: { include: LISTING_INCLUDE } },
    orderBy: { createdAt: "desc" },
  });
}

export async function getSavedListingIds(userId: string, listingIds?: string[]): Promise<Set<string>> {
  const saved = await prisma.savedListing.findMany({
    where: { userId, ...(listingIds && { listingId: { in: listingIds } }) },
    select: { listingId: true },
  });
  return new Set(saved.map((s) => s.listingId));
}
