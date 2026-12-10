"use client";

// "Verify this property": buyers and the lister can order a paid title search, survey
// check or full land verification by a licensed partner firm (Stage C). Lettr never
// takes money for the sale itself; this pays only for the partner's report.

import { formatCurrency } from "@lettr/utils";
import { FileSearch } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { useOrderVerification, useVerificationOptions } from "../../hooks/useVerification";
import type { Listing, VerificationPackage } from "../../lib/types";
import { useAuthStore } from "../../stores/authStore";
import { Button } from "../ui/button";
import { Dialog } from "../ui/dialog";
import { Skeleton } from "../ui/display";
import { Field, Textarea } from "../ui/field";

export function VerifyListing({ listing }: { listing: Listing }) {
  const user = useAuthStore((s) => s.user);
  const canOrder = user?.role === "TENANT" || user?.role === "LANDLORD";
  const options = useVerificationOptions(listing.id, canOrder);
  const order = useOrderVerification();
  const [choice, setChoice] = useState<VerificationPackage | null>(null);
  const [notes, setNotes] = useState("");
  const chosen = options.data?.packages.find((p) => p.package === choice);

  return (
    <section className="rounded-card border border-line bg-surface p-5" aria-labelledby="verify-heading">
      <h2 id="verify-heading" className="flex items-center gap-2 text-base font-semibold text-ink">
        <FileSearch className="size-5 text-navy" aria-hidden /> Get this {listing.property.propertyType === "LAND" ? "land" : "property"} verified
      </h2>
      <p className="mt-1 text-[14px] text-ink-2">
        A licensed lawyer or surveyor checks the title at the state registry, charts the survey plan, or visits the site, and sends you a signed report.
      </p>

      {!user ? (
        <p className="mt-3 text-[14px]">
          <Link href={`/auth/login?next=${encodeURIComponent(`/listings/${listing.id}`)}`} className="font-semibold text-navy hover:underline">
            Log in
          </Link>{" "}
          to order a verification.
        </p>
      ) : !canOrder ? null : options.isPending ? (
        <Skeleton className="mt-4 h-24 w-full" />
      ) : options.data && !options.data.eligible ? (
        <p className="mt-3 text-[14px] text-muted">{options.data.reason}</p>
      ) : options.data ? (
        <>
          <ul className="mt-4 grid gap-3">
            {options.data.packages.map((pkg) => (
              <li key={pkg.package} className="rounded-control border border-line p-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="font-semibold text-ink">{pkg.label}</p>
                  <p className="tnum font-semibold text-ink">{formatCurrency(pkg.price)}</p>
                </div>
                <p className="mt-1 text-[13px] text-ink-2">{pkg.description}</p>
                <p className="mt-1 text-[13px] text-muted">
                  {pkg.checks.map((c) => c.label).join(" · ")} · about {pkg.turnaroundDays} days
                </p>
                <div className="mt-3">
                  {pkg.underWay ? (
                    <Link href={`/verifications/${pkg.underWay.id}`} className="text-[14px] font-semibold text-navy hover:underline">
                      Under way ({pkg.underWay.reference}): follow it
                    </Link>
                  ) : (
                    <Button size="sm" variant="secondary" onClick={() => setChoice(pkg.package)}>
                      Order {pkg.label.toLowerCase()}
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-[12px] leading-relaxed text-muted">{options.data.disclaimer}</p>
          {options.data.isLister && (
            <p className="mt-1 text-[12px] text-muted">As the lister, checks that come back clear are shown on this listing. A buyer&apos;s report stays private to them.</p>
          )}
        </>
      ) : null}

      <Dialog
        open={Boolean(chosen)}
        onOpenChange={(open) => !open && setChoice(null)}
        title={chosen ? `Order a ${chosen.label.toLowerCase()}` : ""}
        description={chosen ? `${formatCurrency(chosen.price)}, paid to Lettr through Paystack. Refunded in full if we can't do it.` : undefined}
        footer={
          <>
            <Button variant="ghost" onClick={() => setChoice(null)}>
              Cancel
            </Button>
            <Button
              variant="accent"
              isLoading={order.isPending}
              onClick={() => chosen && order.mutate({ listingId: listing.id, package: chosen.package, notes: notes.trim() || undefined })}
            >
              Continue to payment
            </Button>
          </>
        }
      >
        <Field label="Anything the partner should know" optional hint="For example the survey plan number, or the name on the title the seller showed you.">
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={1000} rows={3} />
        </Field>
      </Dialog>
    </section>
  );
}
