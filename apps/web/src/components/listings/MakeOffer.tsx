"use client";

// "Make an offer" on a home or land for sale (Stage D, research preview). Shown only when
// NEXT_PUBLIC_PURCHASE_WORKFLOWS is on. An accepted offer becomes a purchase whose money
// is paid in stages to an escrow partner, never to Lettr.

import { PURCHASE_RULES, formatCurrency } from "@lettr/utils";
import { Handshake } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { useMakeOffer, useMyPurchases } from "../../hooks/usePurchases";
import type { Listing, PurchaseFinancing } from "../../lib/types";
import { useAuthStore } from "../../stores/authStore";
import { Button } from "../ui/button";
import { Dialog } from "../ui/dialog";
import { Field, Input, Select, Textarea } from "../ui/field";

export function MakeOffer({ listing }: { listing: Listing }) {
  const user = useAuthStore((s) => s.user);
  const isLister = user?.id === listing.landlordId;
  const canOffer = (user?.role === "TENANT" || user?.role === "LANDLORD") && !isLister;
  const mine = useMyPurchases(canOffer);
  const make = useMakeOffer();
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState(String(listing.price));
  const [financing, setFinancing] = useState<PurchaseFinancing>("CASH");
  const [message, setMessage] = useState("");

  const openOffer = mine.data?.offers.find((o) => o.listingId === listing.id && (o.status === "SUBMITTED" || o.status === "COUNTERED"));
  const live = mine.data?.transactions.find((t) => t.listingId === listing.id && t.status !== "CANCELLED");
  const value = Number(amount.replace(/[^\d]/g, ""));
  const floor = Math.ceil(listing.price * PURCHASE_RULES.minOfferShare);
  const tooLow = value > 0 && value < floor;

  if (listing.status !== "ACTIVE" || isLister) return null;

  return (
    <section className="rounded-card border border-line bg-surface p-5" aria-labelledby="offer-heading">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="offer-heading" className="flex items-center gap-2 text-base font-semibold text-ink">
          <Handshake className="size-5 text-navy" aria-hidden /> Make an offer
        </h2>
        <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-muted">Research preview</span>
      </div>
      <p className="mt-1 text-[14px] text-ink-2">
        If the seller accepts, you pay a {Math.round(PURCHASE_RULES.plans.RESERVE_AND_BALANCE.stages[0].share * 100)}% reservation deposit into a licensed escrow
        account to take the property off the market for {PURCHASE_RULES.reservationDays} days, then the balance in stages. The seller is paid only when you approve each
        release.
      </p>

      <div className="mt-3">
        {!user ? (
          <p className="text-[14px]">
            <Link href={`/auth/login?next=${encodeURIComponent(`/listings/${listing.id}`)}`} className="font-semibold text-navy hover:underline">
              Log in
            </Link>{" "}
            to make an offer.
          </p>
        ) : !canOffer ? null : live ? (
          <Link href={`/purchases/${live.id}`} className="text-[14px] font-semibold text-navy hover:underline">
            You&apos;re buying this ({live.reference}): follow it
          </Link>
        ) : openOffer ? (
          <Link href="/purchases" className="text-[14px] font-semibold text-navy hover:underline">
            Your offer of {formatCurrency(openOffer.amount)} is with the seller: see it
          </Link>
        ) : (
          <Button variant="secondary" size="sm" onClick={() => setOpen(true)}>
            Make an offer
          </Button>
        )}
      </div>
      <p className="mt-3 text-[12px] leading-relaxed text-muted">{PURCHASE_RULES.disclaimer}</p>

      <Dialog
        open={open}
        onOpenChange={setOpen}
        title="Make an offer"
        description={`Asking price ${formatCurrency(listing.price)}. Your offer stays open for ${PURCHASE_RULES.offerValidityDays} days.`}
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="accent"
              disabled={!value || tooLow}
              isLoading={make.isPending}
              onClick={() =>
                make.mutate(
                  { listingId: listing.id, amount: value, financing, message: message.trim() || undefined },
                  { onSuccess: () => setOpen(false) },
                )
              }
            >
              Send offer
            </Button>
          </>
        }
      >
        <div className="grid gap-4">
          <Field label="Your offer" error={tooLow ? `Offers below ${formatCurrency(floor)} aren't sent.` : undefined}>
            <Input prefix="₦" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </Field>
          <Field label="How you'll pay" hint="With a mortgage, you can check pre-qualification with a partner lender once the offer is accepted.">
            <Select value={financing} onChange={(e) => setFinancing(e.target.value as PurchaseFinancing)}>
              <option value="CASH">Cash</option>
              <option value="MORTGAGE">Mortgage</option>
            </Select>
          </Field>
          <Field label="Message to the seller" optional>
            <Textarea value={message} onChange={(e) => setMessage(e.target.value)} maxLength={1000} rows={3} />
          </Field>
        </div>
      </Dialog>
    </section>
  );
}
