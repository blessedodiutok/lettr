"use client";

import { formatCurrency, formatDate } from "@lettr/utils";
import Link from "next/link";
import { useState } from "react";
import { type AdminFilters, AdminTable } from "../../../../components/admin/AdminTable";
import { PageHeader, StatusPill } from "../../../../components/ui/display";
import { useAdminList } from "../../../../hooks/useAdmin";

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
  return (
    <>
      <PageHeader
        title="Marketplace payments"
        description="What listers pay Lettr: sale listing fees and promotions. Separate from rent, which stays in escrow. Mismatched or unusable charges are refunded automatically."
      />
      <AdminTable
        query={query}
        statuses={STATUSES}
        filters={filters}
        setFilters={setFilters}
        columns={["Payment", "Lister", "Amount", "Status", "Reference"]}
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
            </td>
            <td className="px-4 py-3 font-mono text-xs text-muted">{r.reference}</td>
          </>
        )}
      />
    </>
  );
}
