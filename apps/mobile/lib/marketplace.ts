// Wording for sale and land listings, shared by the card and the listing screen.
// Mirrors apps/web/src/lib/marketplace.ts so both apps describe a listing the same way.

import { LAND_USE_LABELS, LISTER_TYPE_LABELS, TITLE_TYPE_LABELS } from "@lettr/types";
import { formatPropertyType } from "@lettr/utils";
import type { Listing } from "./types";

export const isLand = (listing: Pick<Listing, "property">) => listing.property.propertyType === "LAND";
export const isSale = (listing: Pick<Listing, "dealType">) => listing.dealType === "SALE";

/** "C of O", "Governor's Consent"… */
export function shortTitleType(titleType: string | null | undefined) {
  if (!titleType) return null;
  if (titleType === "CERTIFICATE_OF_OCCUPANCY") return "C of O";
  return TITLE_TYPE_LABELS[titleType as keyof typeof TITLE_TYPE_LABELS] ?? null;
}

export const titleTypeLabel = (titleType: string | null | undefined) =>
  titleType ? (TITLE_TYPE_LABELS[titleType as keyof typeof TITLE_TYPE_LABELS] ?? titleType) : null;

export const listerTypeLabel = (listerType: string | null | undefined) =>
  listerType && listerType !== "OWNER" ? (LISTER_TYPE_LABELS[listerType as keyof typeof LISTER_TYPE_LABELS] ?? listerType) : null;

export const formatSqm = (sqm: number | null | undefined) => (sqm ? `${Number(sqm).toLocaleString("en-NG")} sqm` : null);

/** "Land · 600 sqm · Residential" or "Duplex · 4 bed · 5 bath". */
export function propertyFacts(listing: Listing) {
  const p = listing.property;
  if (isLand(listing)) {
    const plots = p.landDetails?.plots ? Number(p.landDetails.plots) : null;
    return [
      "Land",
      formatSqm(p.sizeInSqm),
      plots ? `${plots} plot${plots === 1 ? "" : "s"}` : null,
      p.landDetails?.landUse ? (LAND_USE_LABELS[p.landDetails.landUse as keyof typeof LAND_USE_LABELS] ?? null) : null,
    ].filter(Boolean) as string[];
  }
  return [
    formatPropertyType(p.propertyType),
    p.bedrooms ? `${p.bedrooms} bed` : null,
    `${p.bathrooms} bath`,
    isSale(listing) ? formatSqm(p.sizeInSqm) : null,
  ].filter(Boolean) as string[];
}

/** The noun buyers and renters see: "home", "property", "plot". */
export const listingNoun = (listing: Listing) => (isLand(listing) ? "plot" : isSale(listing) ? "property" : "home");
