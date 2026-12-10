"use client";

// One purchase (Stage D, research preview): the escrow account, each payment stage, and
// the actions open to the buyer or the seller. Money moves only between the buyer, the
// escrow partner and the seller; Lettr records what the partner confirms.

import { formatCurrency, formatDate, formatRelativeDate } from "@lettr/utils";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { ResearchPreview } from "../../../../components/purchases/PurchaseParts";
import { Button } from "../../../../components/ui/button";
import { ConfirmDialog, Dialog } from "../../../../components/ui/dialog";
import { Card, EmptyState, ErrorState, PageHeader, Skeleton, StatusPill } from "../../../../components/ui/display";
import { Field, Textarea } from "../../../../components/ui/field";
import { usePurchase, usePurchaseAction } from "../../../../hooks/usePurchases";
import { errorMessage } from "../../../../lib/api";
import { PURCHASES_ENABLED } from "../../../../lib/features";
import type { PurchaseDetail, PurchaseMilestone } from "../../../../lib/types";
import { useAuthStore } from "../../../../stores/authStore";

const LIVE = ["AWAITING_RESERVATION", "RESERVED", "IN_PROGRESS"];
const HELD = ["FUNDED", "RELEASE_REQUESTED"];

const EVENT_LABELS: Record<string, string> = {
  "milestone.funded": "Payment received into escrow",
  "milestone.released": "Paid out to the seller",
  "milestone.refunded": "Refunded to the buyer",
};

export default function PurchasePage() {
  const { id } = useParams<{ id: string }>();
  const query = usePurchase(PURCHASES_ENABLED ? id : "");
  if (!PURCHASES_ENABLED) return <EmptyState title="Buying through Lettr isn't available yet" description="Offers and escrow payments aren't switched on here." />;
  if (query.isPending) return <Skeleton className="h-72 w-full" />;
  if (query.isError) return <ErrorState message={errorMessage(query.error, "We couldn't find this purchase.")} />;
  return <Purchase purchase={query.data} />;
}

function Purchase({ purchase: p }: { purchase: PurchaseDetail }) {
  const user = useAuthStore((s) => s.user);
  const action = usePurchaseAction(p.id);
  const [approve, setApprove] = useState<PurchaseMilestone | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState("");
  const isBuyer = user?.id === p.buyerId;
  const isSeller = user?.id === p.sellerId;
  const live = LIVE.includes(p.status);
  const anyReleased = p.milestones.some((m) => m.status === "RELEASED");
  const canCancel = live && (user?.role === "ADMIN" || ((isBuyer || isSeller) && !anyReleased));
  const held = p.milestones.filter((m) => HELD.includes(m.status)).reduce((sum, m) => sum + m.amount, 0);
  const property = p.listing.property;

  return (
    <div className="max-w-3xl">
      <PageHeader
        eyebrow={p.reference}
        title={property.title}
        description={
          <>
            <Link href={`/listings/${p.listing.id}`} className="text-navy hover:underline">
              See the listing
            </Link>{" "}
            · {property.lga}, {property.state}
          </>
        }
        actions={
          <>
            <ResearchPreview />
            <StatusPill kind="purchase" status={p.status} />
          </>
        }
      />

      <Card>
        <dl className="grid gap-3 text-[14px] sm:grid-cols-2">
          <Item label="Agreed price" value={formatCurrency(p.agreedPrice)} />
          <Item label="Held in escrow now" value={formatCurrency(held)} />
          <Item label="Buyer" value={`${p.buyer.firstName} ${p.buyer.lastName}${isBuyer ? " (you)" : ""}`} />
          <Item label="Seller" value={`${p.seller.firstName} ${p.seller.lastName}${isSeller ? " (you)" : ""}`} />
          <Item label="Escrow partner" value={`${p.escrowProvider}${p.simulated ? " (simulated)" : ""}${p.escrowAccountRef ? ` · ${p.escrowAccountRef}` : ""}`} />
          {p.trusteeProvider && <Item label="Trustee" value={`${p.trusteeProvider}${p.trusteeRef ? ` · ${p.trusteeRef}` : ""}`} />}
          {p.status === "AWAITING_RESERVATION" && <Item label="Deposit due by" value={formatDate(p.reservationDueAt)} />}
          {p.reservedUntil && live && <Item label="Reserved until" value={formatDate(p.reservedUntil)} />}
          {p.completedAt && <Item label="Completed" value={formatDate(p.completedAt)} />}
        </dl>
        {p.status === "CANCELLED" && (
          <p className="mt-4 text-[14px] text-ink-2">
            Cancelled{p.cancelledAt && ` on ${formatDate(p.cancelledAt)}`}: {p.cancelReason} Anything held in escrow is refunded to the buyer.
          </p>
        )}
        {p.status === "COMPLETED" && <p className="mt-4 text-[14px] text-ink-2">Every stage has been paid to the seller and the property is marked sold.</p>}
      </Card>

      <section className="mt-6" aria-labelledby="stages-heading">
        <h2 id="stages-heading" className="mb-3 text-lg font-semibold text-ink">
          Payment stages
        </h2>
        <ol className="grid gap-3">
          {p.milestones.map((m, index) => {
            const firstUnpaid = p.milestones.findIndex((item) => item.status === "PENDING") === index;
            const depositWaits = m.kind === "RESERVATION_DEPOSIT" && p.milestones.some((other) => other.id !== m.id && other.status !== "RELEASED");
            return (
              <li key={m.id}>
                <Card>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="font-semibold text-ink">
                        {m.sequence}. {m.label}
                      </p>
                      <p className="tnum text-[15px] text-ink">{formatCurrency(m.amount)}</p>
                      <p className="text-[13px] text-muted">
                        {m.releasedAt
                          ? `Paid to the seller ${formatDate(m.releasedAt)}`
                          : m.refundedAt
                            ? `Refunded ${formatDate(m.refundedAt)}`
                            : m.fundedAt
                              ? `In escrow since ${formatDate(m.fundedAt)}`
                              : `Due by ${formatDate(m.dueAt)}`}
                      </p>
                    </div>
                    <StatusPill kind="purchaseMilestone" status={m.status} />
                  </div>
                  {live && (
                    <div className="mt-3 flex flex-wrap items-center gap-2 empty:hidden">
                      {isBuyer && m.status === "PENDING" && firstUnpaid && (m.kind === "RESERVATION_DEPOSIT" || p.status !== "AWAITING_RESERVATION") && (
                        p.simulated ? (
                          <Button size="sm" variant="accent" isLoading={action.isPending} onClick={() => action.mutate({ kind: "simulate-funding", milestoneId: m.id })}>
                            Pay into escrow (simulated)
                          </Button>
                        ) : (
                          <p className="text-[13px] text-ink-2">Pay this into the escrow account using the instructions the escrow partner sent you.</p>
                        )
                      )}
                      {isSeller && m.status === "FUNDED" && (
                        depositWaits ? (
                          <p className="text-[13px] text-muted">The reservation deposit is released last, with the final stage.</p>
                        ) : (
                          <Button size="sm" variant="secondary" isLoading={action.isPending} onClick={() => action.mutate({ kind: "request-release", milestoneId: m.id })}>
                            Ask the buyer to release this
                          </Button>
                        )
                      )}
                      {isBuyer && m.status === "RELEASE_REQUESTED" && (
                        <Button size="sm" variant="accent" onClick={() => setApprove(m)}>
                          Approve release to the seller
                        </Button>
                      )}
                      {isSeller && m.status === "RELEASE_REQUESTED" && <p className="text-[13px] text-muted">Waiting for the buyer to approve.</p>}
                    </div>
                  )}
                </Card>
              </li>
            );
          })}
        </ol>
      </section>

      {p.financing === "MORTGAGE" && (
        <Card className="mt-6">
          <h2 className="text-lg font-semibold text-ink">Mortgage</h2>
          <p className="mt-1 text-[14px] text-ink-2">
            {p.mortgageStatus === "NOT_STARTED"
              ? "You said you'll pay with a mortgage. Check pre-qualification with a partner lender before you pay the balance."
              : `Status with ${p.mortgageProvider ?? "the lender"}: ${p.mortgageStatus.toLowerCase().replace("_", " ")}${p.mortgageRef ? ` (${p.mortgageRef})` : ""}.`}
          </p>
          {isBuyer && live && p.mortgageStatus === "NOT_STARTED" && (
            <Button size="sm" variant="secondary" className="mt-3" isLoading={action.isPending} onClick={() => action.mutate({ kind: "prequalify" })}>
              Check pre-qualification
            </Button>
          )}
        </Card>
      )}

      {p.events.length > 0 && (
        <section className="mt-6" aria-labelledby="history-heading">
          <h2 id="history-heading" className="mb-2 text-lg font-semibold text-ink">
            From the escrow partner
          </h2>
          <ul className="grid gap-1 text-[14px] text-ink-2">
            {p.events.map((event, index) => (
              <li key={`${event.type}-${index}`}>
                {EVENT_LABELS[event.type] ?? event.type} · <span className="text-muted">{formatRelativeDate(event.createdAt)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {canCancel && (
        <div className="mt-6">
          <Button variant="ghost" onClick={() => setCancelling(true)}>
            Cancel this purchase
          </Button>
        </div>
      )}
      {live && (isBuyer || isSeller) && anyReleased && (
        <p className="mt-6 text-[13px] text-muted">Money has been paid to the seller, so this purchase can only be stopped by Lettr. Contact support.</p>
      )}

      <p className="mt-6 text-[12px] leading-relaxed text-muted">{p.disclaimer}</p>

      <ConfirmDialog
        open={Boolean(approve)}
        onOpenChange={(value) => !value && setApprove(null)}
        title="Release this payment to the seller?"
        description={
          approve
            ? `${formatCurrency(approve.amount)} (${approve.label}) leaves escrow and goes to the seller. This can't be undone. Only approve once you're satisfied with the documents and the property.`
            : ""
        }
        confirmLabel="Release the payment"
        isLoading={action.isPending}
        onConfirm={() => approve && action.mutate({ kind: "approve-release", milestoneId: approve.id }, { onSuccess: () => setApprove(null) })}
      />

      <Dialog
        open={cancelling}
        onOpenChange={setCancelling}
        title="Cancel this purchase"
        description="The property goes back on the market. Anything held in escrow is refunded to the buyer."
        footer={
          <>
            <Button variant="ghost" onClick={() => setCancelling(false)}>
              Keep it
            </Button>
            <Button
              variant="danger"
              disabled={reason.trim().length < 10}
              isLoading={action.isPending}
              onClick={() => action.mutate({ kind: "cancel", reason: reason.trim() }, { onSuccess: () => setCancelling(false) })}
            >
              Cancel the purchase
            </Button>
          </>
        }
      >
        <Field label="Why are you cancelling?" hint="At least 10 characters. The other party sees this.">
          <Textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} rows={3} />
        </Field>
      </Dialog>
    </div>
  );
}

function Item({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-muted">{label}</dt>
      <dd className="text-ink">{value}</dd>
    </div>
  );
}
