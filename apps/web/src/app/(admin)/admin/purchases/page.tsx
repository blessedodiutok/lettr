"use client";

// Purchases in the research preview (Stage D): watch deposits, stalled stages and
// cancellations. Admins can cancel a purchase from its page, which refunds escrow.

import Link from "next/link";
import { useState } from "react";
import { type AdminFilters, AdminTable } from "../../../../components/admin/AdminTable";
import { PurchaseLine, ResearchPreview } from "../../../../components/purchases/PurchaseParts";
import { EmptyState, PageHeader } from "../../../../components/ui/display";
import { useAdminList } from "../../../../hooks/useAdmin";
import { PURCHASES_ENABLED } from "../../../../lib/features";
import type { PurchaseTransaction } from "../../../../lib/types";

const STATUSES = [
  { value: "", label: "All purchases" },
  { value: "AWAITING_RESERVATION", label: "Awaiting deposit" },
  { value: "RESERVED", label: "Reserved" },
  { value: "IN_PROGRESS", label: "In progress" },
  { value: "COMPLETED", label: "Completed" },
  { value: "CANCELLED", label: "Cancelled" },
];

export default function AdminPurchasesPage() {
  const [filters, setFilters] = useState<AdminFilters>({ page: 1, status: "" });
  const query = useAdminList<PurchaseTransaction>("purchases", filters, PURCHASES_ENABLED);
  if (!PURCHASES_ENABLED) return <EmptyState title="Purchases are switched off" description="Set PURCHASE_WORKFLOWS_ENABLED on the API and NEXT_PUBLIC_PURCHASE_WORKFLOWS on the web app (research previews only)." />;
  return (
    <>
      <PageHeader
        title="Purchases"
        actions={<ResearchPreview />}
        description="Offers that became purchases. Money is held by the escrow partner; Lettr only records what the partner confirms."
      />
      <AdminTable
        query={query}
        statuses={STATUSES}
        filters={filters}
        setFilters={setFilters}
        columns={["Purchase", "Seller", ""]}
        rowKey={(r) => r.id}
        row={(r) => (
          <>
            <td className="px-4 py-3">
              <PurchaseLine purchase={r} />
            </td>
            <td className="px-4 py-3 text-ink-2">
              {r.seller.firstName} {r.seller.lastName}
            </td>
            <td className="px-4 py-3 text-right">
              <Link href={`/purchases/${r.id}`} className="font-semibold text-navy hover:underline">
                Open
              </Link>
            </td>
          </>
        )}
      />
    </>
  );
}
