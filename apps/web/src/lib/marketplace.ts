// Wording shared by cards, listing pages and dashboards for rentals, sales and land.

import { LAND_USE_LABELS, LISTER_TYPE_LABELS, TITLE_TYPE_LABELS } from "@lettr/types";
import { formatPropertyType } from "@lettr/utils";
import type { DealType, Listing, Property } from "./types";

export const isLand = (property: Pick<Property, "propertyType">) => property.propertyType === "LAND";
export const isSale = (listing: { dealType?: DealType }) => listing.dealType === "SALE";

/** Short title names for cards: "C of O", "Governor's Consent". */
export function shortTitleType(titleType: string | null | undefined) {
  if (!titleType) return null;
  if (titleType === "CERTIFICATE_OF_OCCUPANCY") return "C of O";
  return TITLE_TYPE_LABELS[titleType as keyof typeof TITLE_TYPE_LABELS] ?? null;
}

export const titleTypeLabel = (titleType: string | null | undefined) =>
  titleType ? (TITLE_TYPE_LABELS[titleType as keyof typeof TITLE_TYPE_LABELS] ?? titleType) : null;
export const landUseLabel = (landUse: string | null | undefined) =>
  landUse ? (LAND_USE_LABELS[landUse as keyof typeof LAND_USE_LABELS] ?? landUse) : null;
export const listerTypeLabel = (listerType: string | null | undefined) =>
  listerType ? (LISTER_TYPE_LABELS[listerType as keyof typeof LISTER_TYPE_LABELS] ?? listerType) : null;

export const formatSqm = (sqm: number | null | undefined) => (sqm ? `${Number(sqm).toLocaleString("en-NG")} sqm` : null);

/** "Land · 600 sqm · Residential" or "Duplex · 4 bed · 5 bath · Serviced". */
export function propertyFacts(property: Property, dealType?: DealType) {
  if (isLand(property)) {
    return [
      "Land",
      formatSqm(property.sizeInSqm),
      property.landDetails?.plots ? `${Number(property.landDetails.plots)} plot${Number(property.landDetails.plots) === 1 ? "" : "s"}` : null,
      landUseLabel(property.landDetails?.landUse),
    ].filter(Boolean) as string[];
  }
  return [
    formatPropertyType(property.propertyType),
    property.bedrooms ? `${property.bedrooms} bed` : null,
    `${property.bathrooms} bath`,
    dealType === "SALE" ? formatSqm(property.sizeInSqm) : null,
    property.isServiced ? "Serviced" : null,
    property.isFurnished ? "Furnished" : null,
  ].filter(Boolean) as string[];
}

/** What the listing is, for headings and alt text: "home", "property", "plot". */
export function listingNoun(listing: Pick<Listing, "dealType"> & { property: Pick<Property, "propertyType"> }) {
  if (isLand(listing.property)) return "plot";
  return isSale(listing) ? "property" : "home";
}

export const isFeatured = (listing: Pick<Listing, "promotedUntil">, now = Date.now()) =>
  Boolean(listing.promotedUntil && new Date(listing.promotedUntil).getTime() > now);
