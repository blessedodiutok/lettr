"use client";

// One paid verification request: assign or reassign a partner firm, review the
// submitted report (approve and release it, or return it), or cancel and refund.

import { formatCurrency, formatDate } from "@lettr/utils";
import { FileDown } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { ReasonDialog } from "../../../../../components/admin/ReasonDialog";
import { Button } from "../../../../../components/ui/button";
import { Card, ErrorState, PageHeader, Skeleton, StatusPill } from "../../../../../components/ui/display";
import { Field, Select } from "../../../../../components/ui/field";
import { Findings, PACKAGE_LABELS, PARTNER_KIND_LABELS, Progress } from "../../../../../components/verification/Report";
import { useAdminMutation, useAdminQuery } from "../../../../../hooks/useAdmin";
import { openReportFile } from "../../../../../hooks/useVerification";
import { errorMessage } from "../../../../../lib/api";
import type { VerificationFinding, VerificationOutcome, VerificationSummary } from "../../../../../lib/types";

type Detail = VerificationSummary & {
  notes: string | null;
  summary: string | null;
  findings: VerificationFinding[] | null;
  outcome: VerificationOutcome | null;
  inspectedAt: string | null;
  submittedAt: string | null;
  reviewNote: string | null;
  hasFile: boolean;
  requestedBy: { id: string; firstName: string; lastName: string; email: string };
  reviewedBy: { firstName: string; lastName: string } | null;
  payment: { id: string; reference: string; status: string; metadata: { refundNeeded?: unknown } | null } | null;
  checks: Array<{ id: string; kind: string; status: string; isPublic: boolean; summary: string | null }>;
  eligiblePartners: Array<{ id: string; name: string; kind: string; regulator: string; _count: { requests: number } }>;
};

export default function AdminVerificationRequestPage() {
  const { id } = useParams<{ id: string }>();
  const query = useAdminQuery<Detail>(`verification-request-${id}`, `/api/admin/verification-requests/${id}`);
  const assign = useAdminMutation("Partner assigned");
  const review = useAdminMutation("Review saved");
  const cancel = useAdminMutation("Verification cancelled");
  const [partnerId, setPartnerId] = useState("");
  const [dialog, setDialog] = useState<"return" | "cancel" | null>(null);

  if (query.isPending) return <Skeleton className="h-72 w-full" />;
  if (query.isError) return <ErrorState message={errorMessage(query.error)} />;
  const r = query.data;
  const p = r.listing.property;
  const base = `/api/admin/verification-requests/${r.id}`;
  const canAssign = r.status === "PAID" || r.status === "ASSIGNED";
  const open = r.status !== "COMPLETED" && r.status !== "CANCELLED";

  return (
    <div className="max-w-4xl">
      <PageHeader
        eyebrow={r.reference}
        title={PACKAGE_LABELS[r.package] ?? r.package}
        description={
          <>
            <Link href={`/listings/${r.listing.id}`} className="text-navy hover:underline">
              {p.title}
            </Link>{" "}
            · {p.lga}, {p.state}
          </>
        }
        actions={
          <>
            <StatusPill kind="verificationRequest" status={r.status} />
            {open && (
              <Button variant="ghost" size="sm" onClick={() => setDialog("cancel")}>
                Cancel and refund
              </Button>
            )}
          </>
        }
      />

      <Card>
        <Progress status={r.status} />
        <dl className="mt-4 grid gap-3 text-[14px] sm:grid-cols-3">
          <div>
            <dt className="text-muted">Ordered by</dt>
            <dd className="text-ink">
              {r.requestedBy.firstName} {r.requestedBy.lastName} ({r.requesterIsLister ? "the lister" : "a buyer"})
              <span className="block text-xs text-muted">{r.requestedBy.email}</span>
            </dd>
          </div>
          <div>
            <dt className="text-muted">Paid</dt>
            <dd className="text-ink">
              {formatCurrency(Number(r.price))}
              {r.paidAt && ` on ${formatDate(r.paidAt)}`}
              {r.payment && <span className="block text-xs text-muted">{r.payment.reference} · {r.payment.status}</span>}
            </dd>
          </div>
          <div>
            <dt className="text-muted">Partner</dt>
            <dd className="text-ink">
              {r.partner ? `${r.partner.name} (${PARTNER_KIND_LABELS[r.partner.kind]})` : "Not assigned"}
              {r.dueAt && open && <span className="block text-xs text-muted">Due {formatDate(r.dueAt)}</span>}
            </dd>
          </div>
          {r.notes && (
            <div className="sm:col-span-3">
              <dt className="text-muted">Requester&apos;s notes</dt>
              <dd className="whitespace-pre-line text-ink">{r.notes}</dd>
            </div>
          )}
          {r.status === "CANCELLED" && (
            <div className="sm:col-span-3">
              <dt className="text-muted">Cancelled</dt>
              <dd className="text-ink">{r.cancelReason}</dd>
            </div>
          )}
        </dl>
      </Card>

      {canAssign && (
        <Card className="mt-6">
          <h2 className="text-lg font-semibold text-ink">{r.partner ? "Reassign" : "Assign a partner"}</h2>
          {r.eligiblePartners.length === 0 ? (
            <p className="mt-2 text-[14px] text-ink-2">
              No active firm of the right kind works in {p.state}.{" "}
              <Link href="/admin/partners" className="font-semibold text-navy hover:underline">
                Add a partner
              </Link>{" "}
              or cancel and refund this request.
            </p>
          ) : (
            <div className="mt-3 flex flex-wrap items-end gap-3">
              <Field label="Firm" className="min-w-64 flex-1">
                <Select value={partnerId} onChange={(e) => setPartnerId(e.target.value)}>
                  <option value="">Choose a firm</option>
                  {r.eligiblePartners.map((partner) => (
                    <option key={partner.id} value={partner.id} disabled={partner.id === r.partner?.id}>
                      {partner.name} · {PARTNER_KIND_LABELS[partner.kind]} · {partner._count.requests} open
                    </option>
                  ))}
                </Select>
              </Field>
              <Button disabled={!partnerId} isLoading={assign.isPending} onClick={() => assign.mutate({ method: "patch", path: `${base}/assign`, body: { partnerId } })}>
                Assign
              </Button>
            </div>
          )}
        </Card>
      )}

      {r.findings && r.summary && (
        <Card className="mt-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-semibold text-ink">{r.status === "REPORT_SUBMITTED" ? "Report to review" : "Report"}</h2>
            {r.outcome && <StatusPill kind="verificationOutcome" status={r.outcome} />}
          </div>
          <p className="mt-2 text-[15px] text-ink">{r.summary}</p>
          <p className="mt-1 text-[13px] text-muted">
            {r.submittedAt && `Submitted ${formatDate(r.submittedAt)}`}
            {r.inspectedAt && ` · site visited ${formatDate(r.inspectedAt)}`}
            {r.reviewedBy && ` · reviewed by ${r.reviewedBy.firstName} ${r.reviewedBy.lastName}`}
          </p>
          <div className="mt-4">
            <Findings findings={r.findings} />
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            {r.hasFile && (
              <Button variant="secondary" onClick={() => openReportFile(`${base}/report-file`)}>
                <FileDown className="size-4" aria-hidden /> Open the signed report
              </Button>
            )}
            {r.status === "REPORT_SUBMITTED" && (
              <>
                <Button variant="accent" isLoading={review.isPending} onClick={() => review.mutate({ method: "patch", path: `${base}/review`, body: { decision: "APPROVE" } })}>
                  Approve and release
                </Button>
                <Button variant="ghost" onClick={() => setDialog("return")}>
                  Return to partner
                </Button>
              </>
            )}
          </div>
          {r.status === "REPORT_SUBMITTED" && (
            <p className="mt-3 text-[13px] text-muted">
              Approving releases the report to the requester and records each finding as a check.
              {r.requesterIsLister ? " Confirmed findings will show on the listing as a one-line summary." : " A buyer's report is never shown on the listing."}
            </p>
          )}
          {r.checks.length > 0 && (
            <ul className="mt-4 grid gap-1 text-[13px] text-ink-2">
              {r.checks.map((check) => (
                <li key={check.id}>
                  {check.summary} · {check.status.toLowerCase()} · {check.isPublic ? "shown on listing" : "private"}
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}

      <ReasonDialog
        open={dialog === "return"}
        onOpenChange={(v) => !v && setDialog(null)}
        title="Return the report"
        description="Tell the partner what to fix. They'll see this note and can resubmit."
        confirmLabel="Return to partner"
        isLoading={review.isPending}
        onConfirm={(note) => review.mutate({ method: "patch", path: `${base}/review`, body: { decision: "RETURN", note } }, { onSuccess: () => setDialog(null) })}
      />
      <ReasonDialog
        open={dialog === "cancel"}
        onOpenChange={(v) => !v && setDialog(null)}
        title="Cancel and refund"
        description="The requester is refunded in full and told why. The partner is told to stop."
        confirmLabel="Cancel verification"
        tone="danger"
        isLoading={cancel.isPending}
        onConfirm={(reason) => cancel.mutate({ method: "patch", path: `${base}/cancel`, body: { reason } }, { onSuccess: () => setDialog(null) })}
      />
    </div>
  );
}
