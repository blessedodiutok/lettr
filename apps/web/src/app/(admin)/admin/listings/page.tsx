"use client";

import { formatCurrency, formatDate, MODERATION_FLAG_LABELS } from "@lettr/utils";
import Link from "next/link";
import { useState } from "react";
import { type AdminFilters, AdminTable } from "../../../../components/admin/AdminTable";
import { ReasonDialog } from "../../../../components/admin/ReasonDialog";
import { Button } from "../../../../components/ui/button";
import { PageHeader, StatusPill } from "../../../../components/ui/display";
import { useAdminList, useAdminMutation } from "../../../../hooks/useAdmin";

interface Row {
  id: string;
  status: string;
  dealType: "RENT" | "SALE";
  price: number;
  annualRent: number | null;
  moderationFlags: string[];
  expiresAt: string | null;
  promotedUntil: string | null;
  viewCount: number;
  createdAt: string;
  property: { title: string; neighbourhood: string; state: string; propertyType: string };
  landlord: { id: string; firstName: string; lastName: string; email: string; landlordProfile: { verificationStatus: string; listerType: string } | null };
  _count: { inquiries: number; reports: number };
}

const STATUSES = [
  { value: "", label: "All listings" },
  { value: "PENDING_REVIEW", label: "Held for review" },
  { value: "ACTIVE", label: "Active" },
  { value: "DRAFT", label: "Draft" },
  { value: "UNDER_OFFER", label: "Under offer" },
  { value: "TAKEN", label: "Let or sold" },
  { value: "EXPIRED", label: "Expired" },
  { value: "SUSPENDED", label: "Suspended" },
  { value: "ARCHIVED", label: "Archived" },
];

export default function AdminListingsPage() {
  const [filters, setFilters] = useState<AdminFilters>({ page: 1 });
  const query = useAdminList<Row>("listings", filters);
  const moderate = useAdminMutation("Listing updated");
  const [target, setTarget] = useState<{ row: Row; status: "ACTIVE" | "SUSPENDED" } | null>(null);

  return (
    <>
      <PageHeader
        title="Listings"
        description="Approve sale listings held by the automatic checks, and suspend listings that are misleading or break the rules. The lister is told why."
      />
      <AdminTable
        query={query}
        statuses={STATUSES}
        filters={filters}
        setFilters={setFilters}
        extraFilters={
          <>
            <label htmlFor="admin-deal" className="sr-only">
              Deal type
            </label>
            <select
              id="admin-deal"
              value={String(filters.dealType ?? "")}
              onChange={(e) => setFilters({ ...filters, dealType: e.target.value || undefined, page: 1 })}
              className="h-10 rounded-control border border-line-strong bg-surface px-3 text-sm"
            >
              <option value="">Rent and sale</option>
              <option value="RENT">Rentals</option>
              <option value="SALE">Sales</option>
            </select>
            <label className="flex h-10 items-center gap-2 rounded-control border border-line-strong bg-surface px-3 text-sm">
              <input type="checkbox" checked={filters.flagged === "true"} onChange={(e) => setFilters({ ...filters, flagged: e.target.checked ? "true" : undefined, page: 1 })} />
              Flagged
            </label>
          </>
        }
        columns={["Listing", "Lister", "Price", "Status", "Activity", ""]}
        rowKey={(r) => r.id}
        row={(r) => (
          <>
            <td className="px-4 py-3">
              <Link href={`/listings/${r.id}`} className="font-semibold text-ink hover:text-navy">
                {r.property.title}
              </Link>
              <p className="text-xs text-muted">
                {r.dealType === "SALE" ? (r.property.propertyType === "LAND" ? "Land for sale" : "For sale") : "To rent"} · {r.property.neighbourhood}, {r.property.state} ·{" "}
                {formatDate(r.createdAt)}
              </p>
              {r.moderationFlags.length > 0 && (
                <p className="mt-1 text-xs text-warn">{r.moderationFlags.map((flag) => MODERATION_FLAG_LABELS[flag] ?? flag).join(" · ")}</p>
              )}
            </td>
            <td className="px-4 py-3 text-ink-2">
              {r.landlord.firstName} {r.landlord.lastName}
              <span className="block text-xs text-muted">
                {[r.landlord.landlordProfile?.listerType?.toLowerCase(), r.landlord.landlordProfile?.verificationStatus.replace("_", " ").toLowerCase()].filter(Boolean).join(" · ")}
              </span>
            </td>
            <td className="tnum px-4 py-3 text-ink">
              {formatCurrency(r.price ?? r.annualRent ?? 0)}
              {r.dealType === "RENT" && <span className="text-xs text-muted">/yr</span>}
            </td>
            <td className="px-4 py-3">
              <StatusPill kind="listing" status={r.status} dealType={r.dealType} />
              {r.expiresAt && r.status === "ACTIVE" && <span className="mt-1 block text-xs text-muted">until {formatDate(r.expiresAt)}</span>}
            </td>
            <td className="tnum px-4 py-3 text-xs text-muted">
              {r.viewCount} views · {r._count.inquiries} inquiries
              {r._count.reports > 0 && <span className="block font-semibold text-bad">{r._count.reports} open reports</span>}
            </td>
            <td className="space-x-2 whitespace-nowrap px-4 py-3 text-right">
              {r.status === "PENDING_REVIEW" && (
                <>
                  <Button size="sm" onClick={() => setTarget({ row: r, status: "ACTIVE" })}>
                    Approve
                  </Button>
                  <Button variant="danger" size="sm" onClick={() => setTarget({ row: r, status: "SUSPENDED" })}>
                    Reject
                  </Button>
                </>
              )}
              {r.status === "ACTIVE" && (
                <Button variant="danger" size="sm" onClick={() => setTarget({ row: r, status: "SUSPENDED" })}>
                  Suspend
                </Button>
              )}
              {r.status === "SUSPENDED" && (
                <Button variant="secondary" size="sm" onClick={() => setTarget({ row: r, status: "ACTIVE" })}>
                  Reinstate
                </Button>
              )}
            </td>
          </>
        )}
      />
      <ReasonDialog
        open={Boolean(target)}
        onOpenChange={(v) => !v && setTarget(null)}
        title={target?.status === "SUSPENDED" ? "Suspend listing" : target?.row.status === "PENDING_REVIEW" ? "Approve listing" : "Reinstate listing"}
        description="The lister receives this reason by email. Approving a held sale gives it a full listing period from today."
        confirmLabel={target?.status === "SUSPENDED" ? "Suspend" : target?.row.status === "PENDING_REVIEW" ? "Approve" : "Reinstate"}
        tone={target?.status === "SUSPENDED" ? "danger" : "primary"}
        isLoading={moderate.isPending}
        onConfirm={(reason) => target && moderate.mutate({ method: "patch", path: `/api/admin/listings/${target.row.id}`, body: { status: target.status, reason } }, { onSuccess: () => setTarget(null) })}
      />
    </>
  );
}
