"use client";

import { REPORT_REASON_LABELS } from "@lettr/types";
import { formatDate, MODERATION_FLAG_LABELS } from "@lettr/utils";
import Link from "next/link";
import { useState } from "react";
import { type AdminFilters, AdminTable } from "../../../../components/admin/AdminTable";
import { ReasonDialog } from "../../../../components/admin/ReasonDialog";
import { Button } from "../../../../components/ui/button";
import { PageHeader, StatusPill } from "../../../../components/ui/display";
import { useAdminList, useAdminMutation } from "../../../../hooks/useAdmin";

interface Row {
  id: string;
  reason: string;
  details: string | null;
  status: string;
  resolution: string | null;
  createdAt: string;
  reporter: { id: string; firstName: string; lastName: string; email: string };
  resolvedBy: { firstName: string; lastName: string } | null;
  listing: {
    id: string;
    status: string;
    dealType: string;
    moderationFlags: string[];
    landlord: { id: string; firstName: string; lastName: string; email: string };
    property: { title: string; neighbourhood: string; state: string };
    _count: { reports: number };
  };
}

const STATUSES = [
  { value: "OPEN", label: "Open" },
  { value: "ACTIONED", label: "Actioned" },
  { value: "DISMISSED", label: "Dismissed" },
];

export default function AdminReportsPage() {
  const [filters, setFilters] = useState<AdminFilters>({ status: "OPEN", page: 1 });
  const query = useAdminList<Row>("reports", filters);
  const resolve = useAdminMutation("Report resolved");
  const [target, setTarget] = useState<{ row: Row; action: "DISMISS" | "SUSPEND_LISTING" } | null>(null);

  return (
    <>
      <PageHeader
        title="Listing reports"
        description="What people have reported. Three open reports on a sale take it off the market until you decide. Suspending a listing closes all its open reports."
      />
      <AdminTable
        query={query}
        statuses={STATUSES}
        filters={filters}
        setFilters={setFilters}
        columns={["Listing", "Report", "From", "Status", ""]}
        rowKey={(r) => r.id}
        row={(r) => (
          <>
            <td className="px-4 py-3">
              <Link href={`/listings/${r.listing.id}`} className="font-semibold text-ink hover:text-navy">
                {r.listing.property.title}
              </Link>
              <p className="text-xs text-muted">
                {r.listing.dealType === "SALE" ? "For sale" : "To rent"} · {r.listing.landlord.firstName} {r.listing.landlord.lastName} ·{" "}
                <StatusPill kind="listing" status={r.listing.status} dealType={r.listing.dealType} className="align-middle" />
              </p>
              {r.listing.moderationFlags.length > 0 && (
                <p className="mt-1 text-xs text-warn">{r.listing.moderationFlags.map((flag) => MODERATION_FLAG_LABELS[flag] ?? flag).join(" · ")}</p>
              )}
            </td>
            <td className="max-w-80 px-4 py-3 text-ink-2">
              <p className="font-semibold text-ink">{REPORT_REASON_LABELS[r.reason as keyof typeof REPORT_REASON_LABELS] ?? r.reason}</p>
              {r.details && <p className="text-xs">{r.details}</p>}
              {r.resolution && (
                <p className="mt-1 text-xs text-muted">
                  {r.resolvedBy ? `${r.resolvedBy.firstName}: ` : ""}
                  {r.resolution}
                </p>
              )}
            </td>
            <td className="px-4 py-3 text-xs text-muted">
              {r.reporter.firstName} {r.reporter.lastName}
              <span className="block">{formatDate(r.createdAt)}</span>
              {r.listing._count.reports > 1 && <span className="block font-semibold text-bad">{r.listing._count.reports} open on this listing</span>}
            </td>
            <td className="px-4 py-3">
              <StatusPill kind="report" status={r.status} />
            </td>
            <td className="space-x-2 whitespace-nowrap px-4 py-3 text-right">
              {r.status === "OPEN" && (
                <>
                  <Button variant="secondary" size="sm" onClick={() => setTarget({ row: r, action: "DISMISS" })}>
                    Dismiss
                  </Button>
                  <Button variant="danger" size="sm" onClick={() => setTarget({ row: r, action: "SUSPEND_LISTING" })}>
                    Suspend listing
                  </Button>
                </>
              )}
            </td>
          </>
        )}
      />
      <ReasonDialog
        open={Boolean(target)}
        onOpenChange={(v) => !v && setTarget(null)}
        title={target?.action === "DISMISS" ? "Dismiss this report" : "Suspend the listing"}
        description={
          target?.action === "DISMISS"
            ? "Record what you checked. The reporter isn't notified."
            : "The lister receives this reason by email, and every open report on the listing is closed."
        }
        confirmLabel={target?.action === "DISMISS" ? "Dismiss" : "Suspend"}
        tone={target?.action === "DISMISS" ? "primary" : "danger"}
        isLoading={resolve.isPending}
        onConfirm={(resolution) =>
          target &&
          resolve.mutate({ method: "patch", path: `/api/admin/reports/${target.row.id}`, body: { action: target.action, resolution } }, { onSuccess: () => setTarget(null) })
        }
      />
    </>
  );
}
