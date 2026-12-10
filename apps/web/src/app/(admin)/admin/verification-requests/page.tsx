"use client";

// Paid verification requests: assign a partner, chase overdue work, review reports.

import Link from "next/link";
import { useState } from "react";
import { type AdminFilters, AdminTable } from "../../../../components/admin/AdminTable";
import { PageHeader } from "../../../../components/ui/display";
import { RequestLine } from "../../../../components/verification/Report";
import { useAdminList } from "../../../../hooks/useAdmin";
import type { VerificationSummary } from "../../../../lib/types";

type Row = VerificationSummary & { requestedBy: { firstName: string; lastName: string; email: string } };

const STATUSES = [
  { value: "", label: "All paid requests" },
  { value: "PAID", label: "To assign" },
  { value: "ASSIGNED", label: "Assigned" },
  { value: "IN_PROGRESS", label: "In progress" },
  { value: "REPORT_SUBMITTED", label: "Report to review" },
  { value: "COMPLETED", label: "Completed" },
  { value: "CANCELLED", label: "Cancelled" },
];

export default function AdminVerificationRequestsPage() {
  const [filters, setFilters] = useState<AdminFilters>({ page: 1, status: "PAID" });
  const query = useAdminList<Row>("verification-requests", filters);
  return (
    <>
      <PageHeader
        title="Land verification"
        description="Title searches, survey checks and site visits buyers and listers have paid for. Assign each to a licensed partner, then approve the report before it's released."
      />
      <AdminTable
        query={query}
        statuses={STATUSES}
        filters={filters}
        setFilters={setFilters}
        columns={["Request", "Ordered by", ""]}
        rowKey={(r) => r.id}
        row={(r) => {
          const overdue = r.dueAt && new Date(r.dueAt) < new Date() && (r.status === "ASSIGNED" || r.status === "IN_PROGRESS");
          return (
            <>
              <td className="px-4 py-3">
                <RequestLine request={r} />
                {overdue && <p className="mt-1 text-[13px] font-semibold text-bad">Overdue</p>}
              </td>
              <td className="px-4 py-3 text-ink-2">
                {r.requestedBy.firstName} {r.requestedBy.lastName}
                <span className="block text-xs text-muted">{r.requesterIsLister ? "The lister" : "A buyer"}</span>
              </td>
              <td className="px-4 py-3 text-right">
                <Link href={`/admin/verification-requests/${r.id}`} className="font-semibold text-navy hover:underline">
                  Open
                </Link>
              </td>
            </>
          );
        }}
      />
    </>
  );
}
