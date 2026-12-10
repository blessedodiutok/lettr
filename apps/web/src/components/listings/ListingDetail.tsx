"use client";

import { AMENITY_LABELS, LAND_TERRAIN_LABELS, VERIFICATION_KIND_LABELS } from "@lettr/types";
import { formatCurrency, formatDate, formatPropertyType, formatRelativeDate, pluralise } from "@lettr/utils";
import { Bath, BedDouble, CalendarDays, Car, Check, FileText, Fence, LandPlot, Map as MapIcon, Route, Ruler, ShieldAlert, ShieldCheck, Toilet } from "lucide-react";
import Link from "next/link";
import { useListingReviews } from "../../hooks/useAccount";
import { useListing } from "../../hooks/useListings";
import { errorMessage } from "../../lib/api";
import { PURCHASES_ENABLED } from "../../lib/features";
import { formatSqm, isLand, isSale, landUseLabel, listerTypeLabel, listingNoun, titleTypeLabel } from "../../lib/marketplace";
import type { Listing } from "../../lib/types";
import { Avatar, ErrorState, Skeleton, Stars, StatusPill, VerifiedBadge } from "../ui/display";
import { CostBreakdown } from "./CostBreakdown";
import { SaveButton } from "./ListingCard";
import { ListingActions } from "./ListingActions";
import { ListingGallery } from "./ListingGallery";
import { MakeOffer } from "./MakeOffer";
import { ReportListing } from "./ReportListing";
import { VerifyListing } from "./VerifyListing";

function Fact({ icon: Icon, children }: { icon: typeof BedDouble; children: React.ReactNode }) {
  return (
    <li className="flex items-center gap-2 rounded-control border border-line bg-surface px-3 py-2 text-[13px] text-ink-2">
      <Icon className="size-4 text-muted" aria-hidden />
      {children}
    </li>
  );
}

/** Shown on every sale: Lettr doesn't handle sale money, so buyers need to protect themselves. */
function BuyerSafety({ land }: { land: boolean }) {
  return (
    <section className="rounded-card border border-warn/30 bg-warn-soft p-5">
      <h2 className="flex items-center gap-2 text-base font-semibold text-ink">
        <ShieldAlert className="size-5 text-warn" aria-hidden /> Before you pay anything
      </h2>
      <ul className="mt-3 grid gap-2 text-[14px] leading-relaxed text-ink-2">
        <li>Lettr doesn&apos;t take or hold money for sales. Agree the price and pay with your own lawyer, not through Lettr.</li>
        <li>Never pay to view, and never pay a deposit before you have seen the {land ? "land" : "property"} and checked the documents.</li>
        <li>Ask your lawyer to search the title at the state land registry{land ? " and a surveyor to chart the survey plan" : ""}.</li>
        <li>Pay only into an account in the name of the owner on the title, and get a signed receipt and deed.</li>
      </ul>
    </section>
  );
}

function TitleAndChecks({ listing }: { listing: Listing }) {
  const title = titleTypeLabel(listing.property.titleType);
  const checks = listing.checks ?? [];
  if (!title && !checks.length) return null;
  return (
    <section>
      <h2 className="text-lg font-semibold text-ink">Documents and checks</h2>
      <ul className="mt-3 grid gap-2">
        {title && (
          <li className="flex items-start gap-2 text-[15px] text-ink-2">
            <FileText className="mt-0.5 size-4 shrink-0 text-muted" aria-hidden />
            <span>
              {title} <span className="text-muted">(stated by the {listing.landlord.landlordProfile?.listerType === "AGENT" ? "agent" : "seller"})</span>
            </span>
          </li>
        )}
        {checks.map((check) => (
          <li key={`${check.kind}-${check.completedAt}`} className="flex items-start gap-2 text-[15px] text-ink-2">
            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-ok" aria-hidden />
            <span>
              <span className="font-semibold text-ink">{VERIFICATION_KIND_LABELS[check.kind as keyof typeof VERIFICATION_KIND_LABELS] ?? check.kind}</span>
              {check.summary && <>: {check.summary}</>}
              {check.completedAt && <span className="text-muted"> · {formatDate(check.completedAt)}</span>}
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-[13px] text-muted">Checks record what Lettr or a licensed partner found on the date shown. They are not a guarantee of title; your own lawyer should still advise you before you pay.</p>
    </section>
  );
}

function Reviews({ listingId }: { listingId: string }) {
  const { data } = useListingReviews(listingId);
  if (!data?.length) return null;
  return (
    <section className="border-t border-line pt-8">
      <h2 className="text-lg font-semibold text-ink">What tenants say</h2>
      <ul className="mt-4 grid gap-4">
        {data.map((review) => (
          <li key={review.id} className="rounded-card border border-line bg-surface p-5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <Avatar person={review.reviewer} size={32} />
                <div>
                  <p className="text-sm font-semibold text-ink">
                    {review.reviewer.firstName} {review.reviewer.lastName.charAt(0)}.
                  </p>
                  <p className="text-xs text-muted">{formatRelativeDate(review.createdAt)}</p>
                </div>
              </div>
              <Stars rating={review.rating} />
            </div>
            <p className="mt-3 text-sm font-semibold text-ink">{review.title}</p>
            <p className="mt-1 text-sm text-ink-2">{review.body}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function ListingDetail({ id, initial }: { id: string; initial?: Listing }) {
  const { data: listing, isPending, isError, error } = useListing(id, initial);

  if (isPending && !listing) {
    return (
      <div className="page py-8">
        <Skeleton className="aspect-[16/7] w-full rounded-media" />
        <Skeleton className="mt-6 h-9 w-2/3" />
        <Skeleton className="mt-3 h-4 w-1/3" />
      </div>
    );
  }
  if (isError || !listing) {
    return (
      <div className="page py-16">
        <ErrorState message={error ? errorMessage(error, "This listing isn't available.") : "This listing isn't available."} />
        <Link href="/listings" className="mt-4 inline-block text-sm font-semibold text-navy hover:underline">
          ← Browse other listings
        </Link>
      </div>
    );
  }

  const { property, landlord } = listing;
  const profile = landlord.landlordProfile;
  const sale = isSale(listing);
  const land = isLand(property);
  const noun = listingNoun(listing);
  const browse = land ? { href: "/listings?dealType=SALE&category=land", label: "Land" } : sale ? { href: "/listings?dealType=SALE", label: "For sale" } : { href: "/listings", label: "Homes" };
  const lister = (profile?.listerType && profile.listerType !== "OWNER" ? listerTypeLabel(profile.listerType) : null) ?? (sale ? "Seller" : "Landlord");
  const amenities = property.amenities.map((a) => AMENITY_LABELS[a.type as keyof typeof AMENITY_LABELS] ?? a.type);
  const rules = [
    listing.petsAllowed ? "Pets allowed" : "No pets",
    listing.smokingAllowed ? "Smoking allowed" : "No smoking indoors",
    `Minimum lease ${listing.minimumLeaseTerm} months`,
    listing.maximumOccupants ? `Up to ${listing.maximumOccupants} occupants` : null,
    listing.requiresEmployment ? "Proof of income required" : null,
    listing.requiresGuarantor ? "Guarantor required" : null,
  ].filter(Boolean) as string[];

  return (
    <div className="page py-6 sm:py-8">
      <nav aria-label="Breadcrumb" className="mb-4 text-[13px] text-muted">
        <Link href={browse.href} className="hover:text-navy">
          {browse.label}
        </Link>
        {" › "}
        <Link href={`${browse.href}${browse.href.includes("?") ? "&" : "?"}state=${encodeURIComponent(property.state)}`} className="hover:text-navy">
          {property.state}
        </Link>
        {" › "}
        <span>{property.neighbourhood}</span>
      </nav>

      <div className="relative">
        <ListingGallery photos={property.photos} title={property.title} />
        <SaveButton listing={listing} className="absolute left-3 top-3 z-10" />
      </div>

      <div className="mt-8 grid gap-10 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start">
        <div className="min-w-0 space-y-8">
          <div>
            <div className="mb-2 flex flex-wrap gap-2">
              {listing.status !== "ACTIVE" && <StatusPill kind="listing" status={listing.status} dealType={listing.dealType} />}
              {sale && <span className="rounded-full bg-navy px-2.5 py-0.5 text-xs font-semibold text-on-navy">For sale</span>}
              <span className="rounded-full bg-surface-2 px-2.5 py-0.5 text-xs font-semibold text-muted">{formatPropertyType(property.propertyType)}</span>
            </div>
            <h1 className="font-display text-[30px] font-medium leading-tight text-ink sm:text-[36px]">{property.title}</h1>
            <p className="mt-1.5 text-[15px] text-muted">
              {property.neighbourhood}, {property.lga}, {property.state}
            </p>
            {land ? (
              <ul className="mt-5 flex flex-wrap gap-2">
                {property.sizeInSqm && <Fact icon={Ruler}>{formatSqm(property.sizeInSqm)}</Fact>}
                {property.landDetails?.plots && <Fact icon={LandPlot}>{pluralise(Number(property.landDetails.plots), "plot", "plots")}</Fact>}
                {property.landDetails && <Fact icon={MapIcon}>{landUseLabel(property.landDetails.landUse)}</Fact>}
                {property.landDetails?.terrain && (
                  <Fact icon={LandPlot}>{LAND_TERRAIN_LABELS[property.landDetails.terrain as keyof typeof LAND_TERRAIN_LABELS] ?? property.landDetails.terrain}</Fact>
                )}
                {property.landDetails?.isFenced && <Fact icon={Fence}>Fenced</Fact>}
                {property.landDetails?.hasRoadAccess && <Fact icon={Route}>Road access</Fact>}
              </ul>
            ) : (
              <ul className="mt-5 flex flex-wrap gap-2">
                {property.bedrooms > 0 && <Fact icon={BedDouble}>{pluralise(property.bedrooms, "bedroom", "bedrooms")}</Fact>}
                <Fact icon={Bath}>{pluralise(property.bathrooms, "bathroom", "bathrooms")}</Fact>
                <Fact icon={Toilet}>{pluralise(property.toilets, "toilet", "toilets")}</Fact>
                {property.parkingSpaces > 0 && <Fact icon={Car}>{pluralise(property.parkingSpaces, "parking space", "parking spaces")}</Fact>}
                {property.sizeInSqm && <Fact icon={Ruler}>{property.sizeInSqm} m²</Fact>}
                {!sale && <Fact icon={CalendarDays}>Available {formatDate(listing.availableFrom)}</Fact>}
              </ul>
            )}
          </div>

          {sale && <BuyerSafety land={land} />}

          <section>
            <h2 className="text-lg font-semibold text-ink">About this {noun}</h2>
            <p className="mt-2 whitespace-pre-line text-[15px] leading-relaxed text-ink-2">{property.description}</p>
          </section>

          {amenities.length > 0 && (
            <section>
              <h2 className="text-lg font-semibold text-ink">What&apos;s included</h2>
              <ul className="mt-3 grid gap-2 sm:grid-cols-2">
                {amenities.map((label) => (
                  <li key={label} className="flex items-center gap-2 text-[15px] text-ink-2">
                    <Check className="size-4 text-ok" aria-hidden />
                    {label}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {sale ? (
            <>
              <TitleAndChecks listing={listing} />
              <VerifyListing listing={listing} />
              {PURCHASES_ENABLED && <MakeOffer listing={listing} />}
            </>
          ) : (
            <section>
              <h2 className="text-lg font-semibold text-ink">House rules and requirements</h2>
              <ul className="mt-3 grid gap-2 sm:grid-cols-2">
                {rules.map((rule) => (
                  <li key={rule} className="text-[15px] text-ink-2">
                    {rule}
                  </li>
                ))}
              </ul>
              {listing.additionalRequirements && <p className="mt-3 text-[15px] text-ink-2">{listing.additionalRequirements}</p>}
            </section>
          )}

          <section className="flex flex-wrap items-center gap-4 rounded-card border border-line bg-surface p-5">
            <Avatar person={landlord} size={48} />
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-ink">
                {profile?.businessName ?? `${landlord.firstName} ${landlord.lastName}`}
                <span className="ml-2 rounded-full bg-surface-2 px-2 py-0.5 align-middle text-[11px] font-semibold text-muted">{lister}</span>
              </p>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-muted">
                {profile?.verificationStatus === "VERIFIED" && <VerifiedBadge />}
                {profile && profile.totalRentalsCompleted > 0 && <span>{profile.totalRentalsCompleted} tenancies on Lettr</span>}
                {profile && profile.totalReviews > 0 && (
                  <span className="inline-flex items-center gap-1">
                    <Stars rating={profile.averageRating} size={12} /> {profile.averageRating.toFixed(1)} ({profile.totalReviews})
                  </span>
                )}
                <span>On Lettr since {formatDate(landlord.createdAt).split(" ").slice(1).join(" ")}</span>
              </div>
            </div>
            <Link href={`/landlords/${landlord.id}`} className="text-sm font-semibold text-navy hover:underline">
              View profile
            </Link>
          </section>

          {!sale && <Reviews listingId={listing.id} />}
          <ReportListing listing={listing} />
        </div>

        <aside id="booking" className="scroll-mt-20 lg:sticky lg:top-24">
          <div className="rounded-media border border-line bg-surface p-5 shadow-2">
            {sale ? (
              <>
                <p className="text-[13px] font-semibold uppercase tracking-wide text-muted">Asking price</p>
                <p className="tnum text-[28px] font-bold tracking-tight text-ink">{formatCurrency(listing.price)}</p>
                <p className="mt-1 text-sm text-muted">{listing.isPriceNegotiable ? "Open to offers" : "Price is fixed"} · No fee to the buyer on Lettr</p>
                <p className="mt-4 rounded-control bg-surface-2 p-3 text-[13px] leading-relaxed text-ink-2">
                  Message the {lister.toLowerCase()} to ask questions and arrange a viewing. The sale itself, and the money, are handled between you and the seller with
                  your own lawyer.
                </p>
              </>
            ) : (
              <>
                <p className="tnum text-[28px] font-bold tracking-tight text-ink">
                  {formatCurrency(listing.annualRent ?? listing.price)} <span className="text-sm font-medium text-muted">/ year</span>
                </p>
                {listing.moveInCost && <CostBreakdown cost={listing.moveInCost} className="mt-4" />}
              </>
            )}
            <div className="mt-5">
              <ListingActions listing={listing} />
            </div>
          </div>
        </aside>
      </div>

      {/* Phones: keep the price and next step within thumb reach. */}
      <div className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-between gap-3 border-t border-line bg-surface px-4 pt-3 lg:hidden" style={{ paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 0.75rem)" }}>
        <div>
          <p className="tnum text-lg font-bold text-ink">
            {formatCurrency(listing.price ?? listing.annualRent ?? 0)} {!sale && <span className="text-xs font-medium text-muted">/yr</span>}
          </p>
          <p className="text-xs text-muted">{sale ? (listing.isPriceNegotiable ? "Open to offers" : "Asking price") : "No agent fee"}</p>
        </div>
        <a href="#booking" className="inline-flex h-11 items-center rounded-control bg-navy px-5 text-sm font-semibold text-on-navy">
          {sale ? `Contact the ${lister.toLowerCase()}` : "See costs and contact"}
        </a>
      </div>
      <div className="h-20 lg:hidden" aria-hidden />
    </div>
  );
}
