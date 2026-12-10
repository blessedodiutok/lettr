"use client";

import { formatCurrency, formatDate } from "@lettr/utils";
import Link from "next/link";
import { useState } from "react";
import { type AdminFilters, AdminTable } from "../../../../components/admin/AdminTable";
import { ReasonDialog } from "../../../../components/admin/ReasonDialog";
import { Button } from "../../../../components/ui/button";
import { PageHeader, StatusPill } from "../../../../components/ui/display";
import { useAdminList, useAdminMutation } from "../../../../hooks/useAdmin";

interface Row {
  id: string;
  purpose: string;
  status: string;
  amount: number;
  description: string;
  reference: string;
  listingId: string | null;
  paidAt: string | null;
  refundedAt: string | null;
  createdAt: string;
  user: { id: string; firstName: string; lastName: string; email: string };
  promotion: { plan: string; status: string; endsAt: string | null } | null;
  metadata: { refundNeeded?: { amount: number; reason: string; error: string } } | null;
}

const STATUSES = [
  { value: "", label: "All" },
  { value: "SUCCEEDED", label: "Paid" },
  { value: "PENDING", label: "Awaiting payment" },
  { value: "REFUNDED", label: "Refunded" },
  { value: "FAILED", label: "Failed" },
  { value: "CANCELLED", label: "Abandoned" },
];

const PURPOSE: Record<string, string> = { LISTING_FEE: "Listing fee", PROMOTION: "Promotion" };

export default function AdminMarketplacePaymentsPage() {
  const [filters, setFilters] = useState<AdminFilters>({ page: 1 });
  const query = useAdminList<Row>("marketplace-payments", filters);
  const markRefunded = useAdminMutation("Recorded as refunded");
  const [target, setTarget] = useState<Row | null>(null);
  return (
    <>
      <PageHeader
        title="Marketplace payments"
        description="What listers pay Lettr: sale listing fees and promotions. Separate from rent, which stays in escrow. Mismatched or unusable charges are refunded automatically. If Paystack refuses a refund, the payment is marked Refund needed."
      />
      <AdminTable
        query={query}
        statuses={STATUSES}
        filters={filters}
        setFilters={setFilters}
        columns={["Payment", "Lister", "Amount", "Status", "Reference", ""]}
        rowKey={(r) => r.id}
        row={(r) => (
          <>
            <td className="px-4 py-3">
              <p className="font-semibold text-ink">{PURPOSE[r.purpose] ?? r.purpose}</p>
              <p className="text-xs text-muted">
                {r.listingId ? (
                  <Link href={`/listings/${r.listingId}`} className="hover:text-navy">
                    {r.description}
                  </Link>
                ) : (
                  r.description
                )}
              </p>
              {r.promotion?.endsAt && <p className="text-xs text-muted">Featured until {formatDate(r.promotion.endsAt)}</p>}
            </td>
            <td className="px-4 py-3 text-ink-2">
              {r.user.firstName} {r.user.lastName}
              <span className="block text-xs text-muted">{r.user.email}</span>
            </td>
            <td className="tnum px-4 py-3 text-ink">{formatCurrency(r.amount)}</td>
            <td className="px-4 py-3">
              <StatusPill kind="marketplacePayment" status={r.status} />
              <span className="mt-1 block text-xs text-muted">{formatDate(r.paidAt ?? r.createdAt)}</span>
              {r.metadata?.refundNeeded && r.status === "SUCCEEDED" && (
                <span className="mt-1 block max-w-56 text-xs font-semibold text-bad">
                  Refund needed: {formatCurrency(r.metadata.refundNeeded.amount)}. {r.metadata.refundNeeded.reason}
                </span>
              )}
            </td>
            <td className="px-4 py-3 font-mono text-xs text-muted">{r.reference}</td>
            <td className="px-4 py-3 text-right">
              {r.metadata?.refundNeeded && r.status === "SUCCEEDED" && (
                <Button variant="secondary" size="sm" onClick={() => setTarget(r)}>
                  Mark refunded
                </Button>
              )}
            </td>
          </>
        )}
      />
      <ReasonDialog
        open={Boolean(target)}
        onOpenChange={(v) => !v && setTarget(null)}
        title="Record a refund made in Paystack"
        description={`Refund ${target ? formatCurrency(target.metadata?.refundNeeded?.amount ?? target.amount) : ""} to the lister in the Paystack dashboard first, then note the Paystack refund reference here.`}
        confirmLabel="Mark refunded"
        minLength={5}
        isLoading={markRefunded.isPending}
        onConfirm={(note) =>
          target &&
          markRefunded.mutate({ method: "patch", path: `/api/admin/marketplace-payments/${target.id}/refunded`, body: { note } }, { onSuccess: () => setTarget(null) })
        }
      />
    </>
  );
}
