"use client";

// Create or edit a listing. Details are saved as a draft first; photos and
// publishing come after, because uploads need the property to exist.

import { AMENITY_GROUPS, LAND_TERRAIN_LABELS, LAND_USE_LABELS, LAUNCH_STATES, NIGERIAN_STATES, PROPERTY_TYPE_LABELS, TITLE_TYPE_LABELS } from "@lettr/types";
import { calculateMoveInCost, formatCurrency, formatDate, MARKETPLACE_RULES, MODERATION_FLAG_LABELS } from "@lettr/utils";
import { CreateListingSchema } from "@lettr/zod-schemas";
import { Check } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { useCreateListing, useListingStatusAction, useUpdateListing } from "../../hooks/useListings";
import { errorCode, errorMessage } from "../../lib/api";
import { cn } from "../../lib/cn";
import type { Listing } from "../../lib/types";
import { useAuthStore } from "../../stores/authStore";
import { toast } from "../../stores/toastStore";
import { FormError } from "../auth/AuthHeading";
import { CostBreakdown } from "../listings/CostBreakdown";
import { Button } from "../ui/button";
import { Card, StatusPill } from "../ui/display";
import { Checkbox, Field, Input, Select, Textarea } from "../ui/field";
import { ListingFeeDialog } from "./MarketplaceDialogs";
import { PhotoManager } from "./PhotoManager";

/** What is being listed. Fixed once the listing exists. */
type Kind = "rent" | "sale" | "land";

const KINDS: Array<{ kind: Kind; label: string; description: string }> = [
  { kind: "rent", label: "A home to rent", description: "Free to list. Tenants pay into escrow." },
  { kind: "sale", label: "A home for sale", description: `Your first sale listing is free, then ${formatCurrency(MARKETPLACE_RULES.saleListingFee)} for ${MARKETPLACE_RULES.saleListingDays} days.` },
  { kind: "land", label: "Land for sale", description: "Plots, with their title document and size." },
];

const HOME_TYPES = Object.entries(PROPERTY_TYPE_LABELS).filter(([value]) => value !== "LAND");

interface FormState {
  kind: Kind;
  price: string;
  isPriceNegotiable: boolean;
  authorityConfirmed: boolean;
  titleType: string;
  titleReference: string;
  landUse: string;
  plots: string;
  terrain: string;
  isFenced: boolean;
  hasRoadAccess: boolean;
  title: string;
  description: string;
  propertyType: string;
  address: string;
  neighbourhood: string;
  lga: string;
  state: string;
  bedrooms: string;
  bathrooms: string;
  toilets: string;
  parkingSpaces: string;
  sizeInSqm: string;
  isFurnished: boolean;
  isServiced: boolean;
  isNewBuild: boolean;
  amenities: string[];
  annualRent: string;
  cautionFee: string;
  serviceCharge: string;
  legalFee: string;
  availableFrom: string;
  minimumLeaseTerm: string;
  maximumOccupants: string;
  petsAllowed: boolean;
  smokingAllowed: boolean;
  requiresEmployment: boolean;
  requiresGuarantor: boolean;
  additionalRequirements: string;
}

const today = () => new Date().toISOString().slice(0, 10);

function kindOf(listing?: Listing): Kind | undefined {
  if (!listing) return undefined;
  if (listing.property.propertyType === "LAND") return "land";
  return listing.dealType === "SALE" ? "sale" : "rent";
}

function fromListing(listing?: Listing, kind: Kind = "rent"): FormState {
  const p = listing?.property;
  return {
    kind: kindOf(listing) ?? kind,
    price: listing?.dealType === "SALE" ? String(listing.price) : "",
    isPriceNegotiable: listing?.isPriceNegotiable ?? false,
    authorityConfirmed: Boolean(listing?.authorityConfirmedAt),
    titleType: p?.titleType ?? "",
    titleReference: p?.titleReference ?? "",
    landUse: p?.landDetails?.landUse ?? "",
    plots: p?.landDetails?.plots ? String(p.landDetails.plots) : "",
    terrain: p?.landDetails?.terrain ?? "",
    isFenced: p?.landDetails?.isFenced ?? false,
    hasRoadAccess: p?.landDetails?.hasRoadAccess ?? false,
    title: p?.title ?? "",
    description: p?.description ?? "",
    propertyType: p?.propertyType ?? "",
    address: p?.address ?? "",
    neighbourhood: p?.neighbourhood ?? "",
    lga: p?.lga ?? "",
    state: p?.state ?? "Lagos",
    bedrooms: String(p?.bedrooms ?? 1),
    bathrooms: String(p?.bathrooms ?? 1),
    toilets: String(p?.toilets ?? 1),
    parkingSpaces: String(p?.parkingSpaces ?? 0),
    sizeInSqm: p?.sizeInSqm ? String(p.sizeInSqm) : "",
    isFurnished: p?.isFurnished ?? false,
    isServiced: p?.isServiced ?? false,
    isNewBuild: p?.isNewBuild ?? false,
    amenities: p?.amenities.map((a) => a.type) ?? [],
    annualRent: listing?.annualRent != null ? String(listing.annualRent) : "",
    cautionFee: listing?.cautionFee != null ? String(listing.cautionFee) : "",
    serviceCharge: listing?.serviceCharge ? String(listing.serviceCharge) : "",
    legalFee: listing?.legalFee ? String(listing.legalFee) : "",
    availableFrom: listing ? listing.availableFrom.slice(0, 10) : today(),
    minimumLeaseTerm: String(listing?.minimumLeaseTerm ?? 12),
    maximumOccupants: listing?.maximumOccupants ? String(listing.maximumOccupants) : "",
    petsAllowed: listing?.petsAllowed ?? false,
    smokingAllowed: listing?.smokingAllowed ?? false,
    requiresEmployment: listing?.requiresEmployment ?? false,
    requiresGuarantor: listing?.requiresGuarantor ?? false,
    additionalRequirements: listing?.additionalRequirements ?? "",
  };
}

const num = (v: string) => Number(v.replace(/[^\d.]/g, ""));
const optionalNum = (v: string) => (v.trim() ? num(v) : undefined);

function toPayload(f: FormState) {
  const land = f.kind === "land";
  const sale = f.kind !== "rent";
  return {
    property: {
      title: f.title,
      description: f.description,
      propertyType: land ? "LAND" : f.propertyType,
      address: f.address,
      neighbourhood: f.neighbourhood,
      lga: f.lga,
      state: f.state,
      bedrooms: land ? 0 : num(f.bedrooms),
      bathrooms: land ? 0 : num(f.bathrooms),
      toilets: land ? 0 : num(f.toilets),
      parkingSpaces: land ? 0 : num(f.parkingSpaces || "0"),
      sizeInSqm: optionalNum(f.sizeInSqm),
      isFurnished: !land && f.isFurnished,
      isServiced: !land && f.isServiced,
      isNewBuild: !land && f.isNewBuild,
      amenities: land ? [] : f.amenities.map((type) => ({ type })),
      ...(sale && { titleType: f.titleType || undefined, titleReference: f.titleReference.trim() || undefined }),
      ...(land &&
        f.landUse && {
          landDetails: { landUse: f.landUse, plots: optionalNum(f.plots), terrain: f.terrain || undefined, isFenced: f.isFenced, hasRoadAccess: f.hasRoadAccess },
        }),
    },
    listing: sale
      ? {
          dealType: "SALE" as const,
          price: optionalNum(f.price),
          isPriceNegotiable: f.isPriceNegotiable,
          authorityConfirmed: f.authorityConfirmed,
        }
      : {
          dealType: "RENT" as const,
          annualRent: num(f.annualRent),
          cautionFee: num(f.cautionFee || "0"),
          serviceCharge: num(f.serviceCharge || "0"),
          legalFee: num(f.legalFee || "0"),
          availableFrom: new Date(`${f.availableFrom}T00:00:00`).toISOString(),
          minimumLeaseTerm: num(f.minimumLeaseTerm),
          maximumOccupants: optionalNum(f.maximumOccupants),
          petsAllowed: f.petsAllowed,
          smokingAllowed: f.smokingAllowed,
          requiresEmployment: f.requiresEmployment,
          requiresGuarantor: f.requiresGuarantor,
          additionalRequirements: f.additionalRequirements.trim() || undefined,
        },
  };
}

function Section({ step, title, description, children }: { step: number; title: string; description?: string; children: React.ReactNode }) {
  return (
    <Card>
      <div className="mb-5 flex gap-3">
        <span className="grid size-7 shrink-0 place-items-center rounded-full bg-navy-soft text-[13px] font-bold text-navy">{step}</span>
        <div>
          <h2 className="font-semibold text-ink">{title}</h2>
          {description && <p className="text-sm text-muted">{description}</p>}
        </div>
      </div>
      {children}
    </Card>
  );
}

export function ListingEditor({ listing, initialKind }: { listing?: Listing; initialKind?: Kind }) {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const [form, setForm] = useState<FormState>(() => fromListing(listing, initialKind));
  const [feeOpen, setFeeOpen] = useState(false);
  const land = form.kind === "land";
  const sale = form.kind !== "rent";
  const noun = land ? "land" : "home";
  const [errors, setErrors] = useState<Record<string, string>>({});
  const create = useCreateListing();
  const update = useUpdateListing(listing?.id ?? "");
  const statusAction = useListingStatusAction();
  const saving = create.isPending || update.isPending;
  const committed = listing && ["UNDER_OFFER", "TAKEN"].includes(listing.status);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((f) => ({ ...f, [key]: value }));
  const text = (key: keyof FormState) => ({
    value: form[key] as string,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => set(key, e.target.value as never),
  });
  const err = (path: string) => errors[path];

  const preview = useMemo(() => {
    if (form.kind !== "rent") return null;
    const rent = num(form.annualRent);
    return rent >= 100000 ? calculateMoveInCost({ annualRent: rent, cautionFee: num(form.cautionFee || "0"), serviceCharge: num(form.serviceCharge || "0"), legalFee: num(form.legalFee || "0") }) : null;
  }, [form.kind, form.annualRent, form.cautionFee, form.serviceCharge, form.legalFee]);

  const save = () => {
    const payload = toPayload(form);
    const parsed = CreateListingSchema.safeParse(payload);
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) next[issue.path.join(".")] ??= issue.message;
      setErrors(next);
      toast.error("Check the highlighted fields.");
      return;
    }
    setErrors({});
    const body = committed ? { property: payload.property } : payload;
    if (listing) {
      update.mutate(body, { onSuccess: () => toast.success("Changes saved"), onError: (e) => toast.error(errorMessage(e)) });
    } else {
      create.mutate(payload, {
        onSuccess: (created) => {
          toast.success("Draft saved — now add photos");
          router.replace(`/landlord/listings/${created.id}/edit#photos`);
        },
        onError: (e) => toast.error(errorMessage(e)),
      });
    }
  };

  const verification = user?.landlordProfile?.verificationStatus;
  const needsVerification = verification !== "VERIFIED" && verification !== "PENDING_REVIEW";
  const photoCount = listing?.property.photos.length ?? 0;
  const canPublish = listing && ["DRAFT", "ARCHIVED", "EXPIRED"].includes(listing.status);
  const authorityMissing = sale && listing && !listing.authorityConfirmedAt;
  const publish = () => {
    if (!listing) return;
    if (listing.listingFeeRequired) return setFeeOpen(true);
    statusAction.mutate(
      { id: listing.id, action: "publish" },
      {
        onError: (e) => {
          if (errorCode(e) === "VERIFICATION_REQUIRED") router.push("/landlord/verification");
          if (errorCode(e) === "LISTING_FEE_REQUIRED") setFeeOpen(true);
        },
      },
    );
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start">
      <div className="grid min-w-0 gap-5">
        {listing ? (
          <p className="text-sm text-muted">
            Listing type: <b className="text-ink">{KINDS.find((k) => k.kind === form.kind)?.label}</b>. This can&apos;t be changed; create a new listing instead.
          </p>
        ) : (
          <Card>
            <h2 className="mb-3 font-semibold text-ink">What are you listing?</h2>
            <div role="radiogroup" className="grid gap-2 sm:grid-cols-3">
              {KINDS.map((k) => (
                <button
                  key={k.kind}
                  type="button"
                  role="radio"
                  aria-checked={form.kind === k.kind}
                  onClick={() => set("kind", k.kind)}
                  className={cn(
                    "rounded-control border p-3 text-left",
                    form.kind === k.kind ? "border-navy bg-navy-soft" : "border-line-strong bg-surface hover:border-navy",
                  )}
                >
                  <span className="block text-sm font-semibold text-ink">{k.label}</span>
                  <span className="mt-0.5 block text-[13px] text-muted">{k.description}</span>
                </button>
              ))}
            </div>
            {err("property.propertyType") && land && <p className="mt-2 text-sm text-bad">{err("property.propertyType")}</p>}
          </Card>
        )}

        <Section step={1} title={land ? "The land" : "The home"} description="What it is and where it is.">
          <div className="grid gap-4">
            <Field
              label="Listing title"
              hint={land ? "e.g. 600 sqm dry plot off Lekki-Epe Expressway" : "e.g. Bright 2-bedroom flat near Admiralty Way"}
              error={err("property.title")}
            >
              <Input {...text("title")} maxLength={120} />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              {!land && (
                <Field label="Home type" error={err("property.propertyType")}>
                  <Select {...text("propertyType")}>
                    <option value="">Choose…</option>
                    {HOME_TYPES.map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </Select>
                </Field>
              )}
              <Field label="State" error={err("property.state")}>
                <Select {...text("state")}>
                  {[...LAUNCH_STATES, ...NIGERIAN_STATES.filter((s) => !LAUNCH_STATES.includes(s))].map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </Select>
              </Field>
            </div>
            <Field
              label={land ? "Plot address or location" : "Street address"}
              hint={sale ? "Not shown publicly. Share it with buyers when you arrange a viewing." : "Only shown to tenants once they've paid."}
              error={err("property.address")}
            >
              <Input {...text("address")} />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Neighbourhood" hint="e.g. Lekki Phase 1, Yaba, Wuse 2" error={err("property.neighbourhood")}>
                <Input {...text("neighbourhood")} />
              </Field>
              <Field label="Local government area" hint="e.g. Eti-Osa" error={err("property.lga")}>
                <Input {...text("lga")} />
              </Field>
            </div>
            <Field
              label="Description"
              hint={`${form.description.trim().length}/2000 · at least 50 characters. ${land ? "Mention access, the surroundings and the state of the documents." : "Mention power, water, security and what's nearby."} Don't include phone numbers: buyers and tenants message you on Lettr.`}
              error={err("property.description")}
            >
              <Textarea rows={6} {...text("description")} maxLength={2000} />
            </Field>
          </div>
        </Section>

        {land ? (
          <Section step={2} title="Size and features">
            <div className="grid gap-4">
              <div className="grid gap-4 sm:grid-cols-3">
                <Field label="Size in sqm" error={err("property.sizeInSqm")} hint={`At least ${MARKETPLACE_RULES.minLandSizeSqm}`}>
                  <Input inputMode="decimal" {...text("sizeInSqm")} />
                </Field>
                <Field label="Number of plots" optional>
                  <Input inputMode="decimal" {...text("plots")} />
                </Field>
                <Field label="Land use" error={err("property.landDetails.landUse")}>
                  <Select {...text("landUse")}>
                    <option value="">Choose…</option>
                    {Object.entries(LAND_USE_LABELS).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
              <Field label="Terrain" optional>
                <Select {...text("terrain")} className="max-w-72">
                  <option value="">Not stated</option>
                  {Object.entries(LAND_TERRAIN_LABELS).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </Select>
              </Field>
              <div className="flex flex-wrap gap-x-6">
                <Checkbox label="Fenced" checked={form.isFenced} onChange={(e) => set("isFenced", e.target.checked)} />
                <Checkbox label="Road access" checked={form.hasRoadAccess} onChange={(e) => set("hasRoadAccess", e.target.checked)} />
              </div>
            </div>
          </Section>
        ) : (
        <Section step={2} title="Rooms and features">
          <div className="grid gap-4">
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <Field label="Bedrooms" error={err("property.bedrooms")}>
                <Input type="number" min={0} max={20} {...text("bedrooms")} />
              </Field>
              <Field label="Bathrooms" error={err("property.bathrooms")}>
                <Input type="number" min={1} max={20} {...text("bathrooms")} />
              </Field>
              <Field label="Toilets" error={err("property.toilets")}>
                <Input type="number" min={1} max={20} {...text("toilets")} />
              </Field>
              <Field label="Parking" error={err("property.parkingSpaces")}>
                <Input type="number" min={0} max={20} {...text("parkingSpaces")} />
              </Field>
            </div>
            <Field label="Size in m²" optional>
              <Input inputMode="decimal" {...text("sizeInSqm")} className="max-w-40" />
            </Field>
            <div className="flex flex-wrap gap-x-6">
              <Checkbox label="Furnished" checked={form.isFurnished} onChange={(e) => set("isFurnished", e.target.checked)} />
              <Checkbox label="Serviced" checked={form.isServiced} onChange={(e) => set("isServiced", e.target.checked)} />
              <Checkbox label="New build" checked={form.isNewBuild} onChange={(e) => set("isNewBuild", e.target.checked)} />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              {AMENITY_GROUPS.map((group) => (
                <fieldset key={group.label}>
                  <legend className="mb-2 text-sm font-semibold text-ink">{group.label}</legend>
                  <div className="flex flex-wrap gap-2">
                    {group.items.map((item) => {
                      const on = form.amenities.includes(item.type);
                      return (
                        <button
                          key={item.type}
                          type="button"
                          aria-pressed={on}
                          onClick={() => set("amenities", on ? form.amenities.filter((a) => a !== item.type) : [...form.amenities, item.type])}
                          className={cn(
                            "inline-flex h-8 items-center gap-1 rounded-full border px-3 text-[13px] font-medium",
                            on ? "border-navy bg-navy-soft text-navy" : "border-line-strong bg-surface text-ink-2 hover:border-navy",
                          )}
                        >
                          {on && <Check className="size-3.5" aria-hidden />}
                          {item.label}
                        </button>
                      );
                    })}
                  </div>
                </fieldset>
              ))}
            </div>
          </div>
        </Section>
        )}

        {sale && (
          <Section step={3} title="Price and documents" description="Buyers see the price and the type of title. The document number stays private.">
            <div className="grid gap-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Asking price" error={err("listing.price")}>
                  <Input prefix="₦" inputMode="numeric" {...text("price")} />
                </Field>
                <Field label="Title document" optional>
                  <Select {...text("titleType")}>
                    <option value="">Not stated</option>
                    {Object.entries(TITLE_TYPE_LABELS).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
              <Field label="Document or survey plan number" optional hint="Only you and Lettr see this. It helps us check the listing if there's a complaint.">
                <Input {...text("titleReference")} maxLength={80} className="max-w-80" />
              </Field>
              <Checkbox label="The price is negotiable" checked={form.isPriceNegotiable} onChange={(e) => set("isPriceNegotiable", e.target.checked)} />
              <div className="rounded-control border border-line bg-surface-2 p-3">
                <Checkbox
                  label={`I own this ${noun}, or the owner has given me written authority to sell it`}
                  description="Listing property you aren't authorised to sell is fraud. Lettr suspends such listings and may share details with the police."
                  checked={form.authorityConfirmed}
                  onChange={(e) => set("authorityConfirmed", e.target.checked)}
                />
                {err("listing.authorityConfirmed") && <p className="mt-1 text-sm text-bad">{err("listing.authorityConfirmed")}</p>}
              </div>
            </div>
          </Section>
        )}

        {!sale && (
        <Section step={3} title="Rent and terms" description={committed ? "Rent and dates are locked while a tenant is committed to this home." : "Annual amounts in naira. Tenants see the full total before paying."}>
          <fieldset disabled={committed} className="grid gap-4 disabled:opacity-60">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Annual rent" error={err("listing.annualRent")}>
                <Input prefix="₦" inputMode="numeric" {...text("annualRent")} />
              </Field>
              <Field label="Caution fee" hint="Refundable deposit" error={err("listing.cautionFee")}>
                <Input prefix="₦" inputMode="numeric" {...text("cautionFee")} />
              </Field>
              <Field label="Service charge" optional>
                <Input prefix="₦" inputMode="numeric" {...text("serviceCharge")} />
              </Field>
              <Field label="Legal fee" optional>
                <Input prefix="₦" inputMode="numeric" {...text("legalFee")} />
              </Field>
              <Field label="Available from" error={err("listing.availableFrom")}>
                <Input type="date" min={listing ? undefined : today()} {...text("availableFrom")} />
              </Field>
              <Field label="Minimum lease">
                <Select {...text("minimumLeaseTerm")}>
                  {[6, 12, 18, 24, 36].map((m) => (
                    <option key={m} value={m}>
                      {m} months
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <div className="grid gap-1">
              <Checkbox label="Pets allowed" checked={form.petsAllowed} onChange={(e) => set("petsAllowed", e.target.checked)} />
              <Checkbox label="Smoking allowed indoors" checked={form.smokingAllowed} onChange={(e) => set("smokingAllowed", e.target.checked)} />
              <Checkbox label="Tenant must show proof of income" checked={form.requiresEmployment} onChange={(e) => set("requiresEmployment", e.target.checked)} />
              <Checkbox label="Guarantor required" checked={form.requiresGuarantor} onChange={(e) => set("requiresGuarantor", e.target.checked)} />
            </div>
            <Field label="Other requirements" optional>
              <Textarea rows={2} {...text("additionalRequirements")} maxLength={500} />
            </Field>
          </fieldset>
        </Section>
        )}

        <div className="flex flex-wrap gap-3">
          <Button size="lg" isLoading={saving} onClick={save}>
            {listing ? "Save changes" : "Save and add photos"}
          </Button>
          <Button asChild variant="ghost" size="lg">
            <Link href="/landlord/listings">Cancel</Link>
          </Button>
        </div>
        <FormError message={create.isError ? errorMessage(create.error) : update.isError ? errorMessage(update.error) : null} />

        {listing && (
          <section id="photos" className="scroll-mt-24">
            <Section
              step={4}
              title="Photos"
              description={land ? "Photos of the plot, the access road and the surroundings. The first is the cover." : "Wide, bright photos of every room. The first photo is the cover people see in search."}
            >
              <PhotoManager propertyId={listing.propertyId} photos={listing.property.photos} />
            </Section>
          </section>
        )}
      </div>

      <aside className="grid gap-4 lg:sticky lg:top-24">
        {listing && (
          <Card>
            <div className="flex items-center justify-between">
              <h2 className="font-semibold text-ink">Status</h2>
              <StatusPill kind="listing" status={listing.status} dealType={listing.dealType} />
            </div>
            {listing.status === "PENDING_REVIEW" && (
              <p className="mt-3 text-sm text-ink-2">
                Lettr is checking this listing
                {listing.moderationFlags.length > 0 && ` (${listing.moderationFlags.map((flag) => MODERATION_FLAG_LABELS[flag] ?? flag).join(", ").toLowerCase()})`}. Edit anything
                that needs fixing; we&apos;ll let you know when it&apos;s live.
              </p>
            )}
            {sale && listing.expiresAt && listing.status === "ACTIVE" && <p className="mt-3 text-sm text-muted">Live until {formatDate(listing.expiresAt)}</p>}
            {canPublish && (
              <>
                <ul className="mt-4 grid gap-2 text-sm">
                  {sale && (
                    <li className={!authorityMissing ? "text-ok" : "text-muted"}>{!authorityMissing ? "✓" : "○"} Authority to sell confirmed (save it above)</li>
                  )}
                  <li className={photoCount ? "text-ok" : "text-muted"}>{photoCount ? "✓" : "○"} At least one photo</li>
                  <li className={!needsVerification ? "text-ok" : "text-muted"}>
                    {!needsVerification ? "✓" : "○"} ID submitted for verification{" "}
                    {needsVerification && (
                      <Link href="/landlord/verification" className="font-semibold text-navy hover:underline">
                        Verify now
                      </Link>
                    )}
                  </li>
                </ul>
                <Button
                  className="mt-4"
                  block
                  variant="accent"
                  disabled={!photoCount || needsVerification || Boolean(authorityMissing)}
                  isLoading={statusAction.isPending}
                  onClick={publish}
                >
                  {listing.listingFeeRequired ? `Pay ${formatCurrency(MARKETPLACE_RULES.saleListingFee)} and publish` : "Publish listing"}
                </Button>
                {sale && !listing.listingFeeRequired && listing.status === "DRAFT" && (
                  <p className="mt-2 text-center text-[13px] text-muted">Your first sale listing is free.</p>
                )}
              </>
            )}
            <ListingFeeDialog listing={listing} open={feeOpen} onOpenChange={setFeeOpen} />
            {listing.status === "ACTIVE" && (
              <div className="mt-4 grid gap-2">
                <Button asChild variant="secondary" block>
                  <Link href={`/listings/${listing.id}`}>View live listing</Link>
                </Button>
                <Button variant="ghost" block isLoading={statusAction.isPending} onClick={() => statusAction.mutate({ id: listing.id, action: "archive" })}>
                  Take off the market
                </Button>
              </div>
            )}
            {listing.status === "SUSPENDED" && <p className="mt-3 text-sm text-bad">Lettr suspended this listing. Contact support to reinstate it.</p>}
            {committed && (
              <p className="mt-3 text-sm text-muted">{listing.dealType === "SALE" ? "Marked as sold." : "A tenant has accepted or paid for this home."}</p>
            )}
          </Card>
        )}
        {preview && (
          <Card>
            <h2 className="mb-3 font-semibold text-ink">What tenants will pay</h2>
            <CostBreakdown cost={preview} showSaving={false} />
            <p className="mt-3 text-[13px] text-muted">You receive everything except Lettr&apos;s 3% fee, paid out when the tenant moves in.</p>
          </Card>
        )}
      </aside>
    </div>
  );
}
