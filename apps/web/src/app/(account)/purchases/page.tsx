"use client";

// Offers and purchases for the signed-in buyer or seller (Stage D, research preview).

import { PURCHASE_RULES, formatCurrency, formatDate } from "@lettr/utils";
import { Handshake } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { PLAN_KEYS, PlanBreakdown, PurchaseLine, ResearchPreview } from "../../../components/purchases/PurchaseParts";
import { Button } from "../../../components/ui/button";
import { Dialog } from "../../../components/ui/dialog";
import { Card, EmptyState, ErrorState, PageHeader, Skeleton, StatusPill } from "../../../components/ui/display";
import { Field, Input } from "../../../components/ui/field";
import { type OfferResponse, useMyPurchases, useRespondToOffer } from "../../../hooks/usePurchases";
import { errorMessage } from "../../../lib/api";
import { PURCHASES_ENABLED } from "../../../lib/features";
import type { PurchaseOffer, PurchasePlanKey } from "../../../lib/types";
import { useAuthStore } from "../../../stores/authStore";
import { toast } from "../../../stores/toastStore";

export default function PurchasesPage() {
  const user = useAuthStore((s) => s.user);
  const query = useMyPurchases(PURCHASES_ENABLED);

  if (!PURCHASES_ENABLED) {
    return (
      <EmptyState
        icon={<Handshake className="size-5" aria-hidden />}
        title="Buying through Lettr isn't available yet"
        description="Offers and escrow payments are being tested and aren't switched on here."
      />
    );
  }

  return (
    <>
      <PageHeader
        title="Purchases"
        actions={<ResearchPreview />}
        description="Offers you've made or received on homes and land for sale, and purchases whose money is held by an escrow partner."
      />
      <p className="-mt-2 mb-6 text-[13px] leading-relaxed text-muted">{PURCHASE_RULES.disclaimer}</p>
      {query.isPending ? (
        <Skeleton className="h-40 w-full" />
      ) : query.isError ? (
        <ErrorState message={errorMessage(query.error)} onRetry={() => query.refetch()} />
      ) : query.data.offers.length === 0 && query.data.transactions.length === 0 ? (
        <EmptyState
          icon={<Handshake className="size-5" aria-hidden />}
          title="No offers yet"
          description="On a home or plot for sale, choose “Make an offer”. Offers you receive on your own listings appear here too."
          action={
            <Button asChild variant="secondary">
              <Link href="/listings?dealType=SALE">Browse homes for sale</Link>
            </Button>
          }
        />
      ) : (
        <div className="grid gap-8">
          {query.data.transactions.length > 0 && (
            <section aria-labelledby="purchases-heading">
              <h2 id="purchases-heading" className="mb-3 text-lg font-semibold text-ink">
                Purchases
              </h2>
              <ul className="grid gap-3">
                {query.data.transactions.map((purchase) => (
                  <li key={purchase.id}>
                    <Link href={`/purchases/${purchase.id}`} className="block">
                      <Card className="transition-colors hover:border-line-strong">
                        <PurchaseLine purchase={purchase} viewerId={user?.id} />
                      </Card>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {query.data.offers.length > 0 && (
            <section aria-labelledby="offers-heading">
              <h2 id="offers-heading" className="mb-3 text-lg font-semibold text-ink">
                Offers
              </h2>
              <ul className="grid gap-3">
                {query.data.offers.map((offer) => (
                  <li key={offer.id}>
                    <OfferCard offer={offer} viewerId={user?.id} />
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </>
  );
}

function OfferCard({ offer, viewerId }: { offer: PurchaseOffer; viewerId?: string }) {
  const respond = useRespondToOffer();
  const [dialog, setDialog] = useState<"accept" | "counter" | null>(null);
  const [plan, setPlan] = useState<PurchasePlanKey>("RESERVE_AND_BALANCE");
  const [counter, setCounter] = useState("");
  const isSeller = viewerId === offer.sellerId;
  const open = offer.status === "SUBMITTED" || offer.status === "COUNTERED";
  // The price on the table: the buyer's offer, or the seller's counter once there is one.
  const price = offer.status === "COUNTERED" && offer.counterAmount ? offer.counterAmount : offer.amount;
  const counterValue = Number(counter.replace(/[^\d]/g, ""));

  const send = (body: OfferResponse, done: string) =>
    respond.mutate(
      { id: offer.id, ...body },
      {
        onSuccess: () => {
          setDialog(null);
          toast.success(done);
        },
      },
    );

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <Link href={`/listings/${offer.listingId}`} className="truncate font-semibold text-ink hover:underline">
            {offer.listing.property.title}
          </Link>
          <p className="text-[13px] text-ink-2">
            {isSeller ? `From ${offer.buyer.firstName} ${offer.buyer.lastName}` : "Your offer"} · {formatCurrency(offer.amount)} ·{" "}
            {offer.financing === "MORTGAGE" ? "mortgage" : "cash"}
            {offer.listing.price ? ` · asking ${formatCurrency(offer.listing.price)}` : ""}
          </p>
          {offer.counterAmount && <p className="text-[13px] font-semibold text-ink">Seller&apos;s counter-offer: {formatCurrency(offer.counterAmount)}</p>}
          {offer.message && <p className="mt-1 whitespace-pre-line text-[13px] text-ink-2">“{offer.message}”</p>}
          {open && <p className="text-[13px] text-muted">Open until {formatDate(offer.expiresAt)}</p>}
        </div>
        <StatusPill kind="purchaseOffer" status={offer.status} />
      </div>

      {open && (
        <div className="mt-3 flex flex-wrap gap-2">
          {isSeller && offer.status === "SUBMITTED" && (
            <>
              <Button size="sm" variant="accent" onClick={() => setDialog("accept")}>
                Accept
              </Button>
              <Button size="sm" variant="secondary" onClick={() => setDialog("counter")}>
                Counter
              </Button>
            </>
          )}
          {isSeller && (
            <Button size="sm" variant="ghost" isLoading={respond.isPending} onClick={() => send({ action: "REJECT" }, "Offer declined")}>
              Decline
            </Button>
          )}
          {!isSeller && offer.status === "COUNTERED" && (
            <Button size="sm" variant="accent" onClick={() => setDialog("accept")}>
              Accept counter-offer
            </Button>
          )}
          {!isSeller && (
            <Button size="sm" variant="ghost" isLoading={respond.isPending} onClick={() => send({ action: "WITHDRAW" }, "Offer withdrawn")}>
              Withdraw
            </Button>
          )}
        </div>
      )}

      <Dialog
        open={dialog === "accept"}
        onOpenChange={(value) => !value && setDialog(null)}
        title={`Agree a price of ${formatCurrency(price)}`}
        description={`The buyer then has ${PURCHASE_RULES.reservationFundingHours} hours to pay the reservation deposit into escrow. Choose how the price is paid.`}
        footer={
          <>
            <Button variant="ghost" onClick={() => setDialog(null)}>
              Cancel
            </Button>
            <Button variant="accent" isLoading={respond.isPending} onClick={() => send({ action: "ACCEPT", plan }, "Price agreed. The purchase has started.")}>
              Agree and start the purchase
            </Button>
          </>
        }
      >
        <fieldset className="grid gap-3">
          <legend className="sr-only">Payment plan</legend>
          {PLAN_KEYS.map((key) => (
            <label key={key} className="flex cursor-pointer gap-3 rounded-control border border-line p-3 has-[:checked]:border-navy">
              <input type="radio" name={`plan-${offer.id}`} value={key} checked={plan === key} onChange={() => setPlan(key)} className="mt-1" />
              <span className="min-w-0 flex-1">
                <span className="font-semibold text-ink">{PURCHASE_RULES.plans[key].label}</span>
                <PlanBreakdown plan={key} price={price} />
              </span>
            </label>
          ))}
        </fieldset>
      </Dialog>

      <Dialog
        open={dialog === "counter"}
        onOpenChange={(value) => !value && setDialog(null)}
        title="Make a counter-offer"
        description={`The buyer has ${PURCHASE_RULES.offerValidityDays} days to accept it.`}
        footer={
          <>
            <Button variant="ghost" onClick={() => setDialog(null)}>
              Cancel
            </Button>
            <Button
              variant="accent"
              disabled={!counterValue}
              isLoading={respond.isPending}
              onClick={() => send({ action: "COUNTER", counterAmount: counterValue }, "Counter-offer sent")}
            >
              Send counter-offer
            </Button>
          </>
        }
      >
        <Field label="Your price">
          <Input prefix="₦" inputMode="numeric" value={counter} onChange={(e) => setCounter(e.target.value)} />
        </Field>
      </Dialog>
    </Card>
  );
}
