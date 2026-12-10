"use client";

// Shared pieces of the purchase screens (Stage D, research preview).

import { PURCHASE_RULES, formatCurrency, formatDate, splitPrice } from "@lettr/utils";
import { Pill, StatusPill } from "../ui/display";
import type { PurchasePlanKey, PurchaseTransaction } from "../../lib/types";

export const PLAN_KEYS = Object.keys(PURCHASE_RULES.plans) as PurchasePlanKey[];

export function ResearchPreview() {
  return (
    <Pill tone="warn" className="uppercase tracking-wide">
      Research preview
    </Pill>
  );
}

/** What each stage of a plan would cost at this price. */
export function PlanBreakdown({ plan, price }: { plan: PurchasePlanKey; price: number }) {
  const stages = PURCHASE_RULES.plans[plan].stages;
  const amounts = splitPrice(price, stages.map((stage) => stage.share));
  return (
    <ul className="mt-1 grid gap-0.5 text-[13px] text-ink-2">
      {stages.map((stage, index) => (
        <li key={stage.kind} className="flex justify-between gap-3">
          <span>{stage.label}</span>
          <span className="tnum">{formatCurrency(amounts[index] ?? 0)}</span>
        </li>
      ))}
    </ul>
  );
}

export function PurchaseLine({ purchase, viewerId }: { purchase: PurchaseTransaction; viewerId?: string }) {
  const paid = purchase.milestones.filter((m) => m.status === "RELEASED" || m.status === "FUNDED" || m.status === "RELEASE_REQUESTED").reduce((sum, m) => sum + m.amount, 0);
  const role = viewerId === purchase.buyerId ? "You're buying" : viewerId === purchase.sellerId ? "You're selling" : `${purchase.buyer.firstName} ${purchase.buyer.lastName} buying`;
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <p className="text-[13px] font-semibold text-muted">{purchase.reference}</p>
        <p className="truncate font-semibold text-ink">{purchase.listing.property.title}</p>
        <p className="text-[13px] text-ink-2">
          {role} · {formatCurrency(purchase.agreedPrice)} · {purchase.financing === "MORTGAGE" ? "mortgage" : "cash"}
        </p>
        <p className="text-[13px] text-muted">
          {formatCurrency(paid)} paid into escrow · started {formatDate(purchase.createdAt)}
        </p>
      </div>
      <StatusPill kind="purchase" status={purchase.status} />
    </div>
  );
}
