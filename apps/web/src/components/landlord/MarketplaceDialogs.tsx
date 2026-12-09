"use client";

import { formatCurrency } from "@lettr/utils";
import { useState } from "react";
import { useMarketplacePricing, useStartMarketplaceCheckout } from "../../hooks/useListings";
import { IS_DEMO } from "../../lib/demo";
import type { Listing } from "../../lib/types";
import { Button } from "../ui/button";
import { Dialog } from "../ui/dialog";
import { Skeleton } from "../ui/display";

const paystackNote = IS_DEMO ? "This is a demo: the next page simulates the payment and no money moves." : "You'll pay on Paystack's secure page.";

/** Pay the sale listing fee: publishes the listing, or adds a period to a live one. */
export function ListingFeeDialog({ listing, open, onOpenChange }: { listing: Listing; open: boolean; onOpenChange: (open: boolean) => void }) {
  const pricing = useMarketplacePricing();
  const checkout = useStartMarketplaceCheckout();
  const fee = pricing.data?.listingFee;
  const renewing = listing.status === "ACTIVE" || listing.status === "PENDING_REVIEW";
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={renewing ? "Extend this sale listing" : "Publish this sale listing"}
      description={
        fee
          ? renewing
            ? `Adds ${fee.days} days to the time buyers can see it.`
            : `Your first sale listing was free. Each one after that is ${formatCurrency(fee.amount)} for ${fee.days} days. Rentals stay free.`
          : undefined
      }
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            variant="accent"
            disabled={!fee}
            isLoading={checkout.isPending}
            onClick={() => checkout.mutate({ purpose: "LISTING_FEE", listingId: listing.id })}
          >
            {fee ? `Pay ${formatCurrency(fee.amount)}` : "Pay"}
          </Button>
        </>
      }
    >
      {pricing.isPending ? <Skeleton className="h-10 w-full" /> : <p className="text-sm text-ink-2">{paystackNote}</p>}
    </Dialog>
  );
}

/** Buy a featured slot above search results. */
export function PromoteDialog({ listing, open, onOpenChange }: { listing: Listing; open: boolean; onOpenChange: (open: boolean) => void }) {
  const pricing = useMarketplacePricing();
  const checkout = useStartMarketplaceCheckout();
  const [plan, setPlan] = useState("");
  const plans = pricing.data?.promotionPlans ?? [];
  const chosen = plans.find((p) => p.plan === plan);
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Feature this listing"
      description={`Featured listings are shown above the results to people searching in the same area. Up to ${pricing.data?.featuredSlots ?? 3} at a time, taking turns.`}
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            variant="accent"
            disabled={!chosen}
            isLoading={checkout.isPending}
            onClick={() => checkout.mutate({ purpose: "PROMOTION", listingId: listing.id, plan })}
          >
            {chosen ? `Pay ${formatCurrency(chosen.price)}` : "Choose a plan"}
          </Button>
        </>
      }
    >
      {pricing.isPending ? (
        <Skeleton className="h-24 w-full" />
      ) : (
        <fieldset className="grid gap-2">
          <legend className="sr-only">Promotion plan</legend>
          {plans.map((p) => (
            <label
              key={p.plan}
              className="flex cursor-pointer items-center justify-between gap-3 rounded-control border border-line px-4 py-3 has-[:checked]:border-navy has-[:checked]:bg-surface-2"
            >
              <span className="flex items-center gap-3">
                <input type="radio" name="plan" value={p.plan} checked={plan === p.plan} onChange={() => setPlan(p.plan)} />
                <span className="text-sm font-semibold text-ink">{p.label}</span>
              </span>
              <span className="tnum text-sm text-ink-2">{formatCurrency(p.price)}</span>
            </label>
          ))}
          {listing.promotedUntil && new Date(listing.promotedUntil) > new Date() && (
            <p className="text-[13px] text-muted">Already featured: the new days are added after the current ones.</p>
          )}
          <p className="mt-1 text-[13px] text-muted">{paystackNote}</p>
        </fieldset>
      )}
    </Dialog>
  );
}
