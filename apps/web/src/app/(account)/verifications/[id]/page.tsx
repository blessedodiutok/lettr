"use client";

// One verification the signed-in user ordered: progress, then the approved report.

import { formatDate } from "@lettr/utils";
import { FileDown } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Button } from "../../../../components/ui/button";
import { Card, ErrorState, PageHeader, Skeleton, StatusPill } from "../../../../components/ui/display";
import { Findings, PACKAGE_LABELS, Progress } from "../../../../components/verification/Report";
import { openReportFile, useMyVerification } from "../../../../hooks/useVerification";
import { errorMessage } from "../../../../lib/api";

export default function VerificationPage() {
  const { id } = useParams<{ id: string }>();
  const query = useMyVerification(id);
  if (query.isPending) return <Skeleton className="h-72 w-full" />;
  if (query.isError) return <ErrorState message={errorMessage(query.error, "We couldn't find this verification.")} />;
  const v = query.data;
  const property = v.listing.property;

  return (
    <div className="max-w-3xl">
      <PageHeader
        eyebrow={v.reference}
        title={PACKAGE_LABELS[v.package] ?? v.package}
        description={
          <>
            <Link href={`/listings/${v.listing.id}`} className="text-navy hover:underline">
              {property.title}
            </Link>{" "}
            · {property.lga}, {property.state}
          </>
        }
        actions={<StatusPill kind="verificationRequest" status={v.status} />}
      />

      <Card>
        <Progress status={v.status} />
        <dl className="mt-4 grid gap-3 text-[14px] sm:grid-cols-2">
          {v.partner && (
            <div>
              <dt className="text-muted">Partner</dt>
              <dd className="text-ink">
                {v.partner.name} <span className="text-muted">({v.partner.regulator})</span>
              </dd>
            </div>
          )}
          {v.dueAt && v.status !== "COMPLETED" && v.status !== "CANCELLED" && (
            <div>
              <dt className="text-muted">Expected by</dt>
              <dd className="text-ink">{formatDate(v.dueAt)}</dd>
            </div>
          )}
          {v.paidAt && (
            <div>
              <dt className="text-muted">Paid</dt>
              <dd className="text-ink">{formatDate(v.paidAt)}</dd>
            </div>
          )}
          {v.notes && (
            <div className="sm:col-span-2">
              <dt className="text-muted">Your notes for the partner</dt>
              <dd className="whitespace-pre-line text-ink">{v.notes}</dd>
            </div>
          )}
        </dl>
        {v.status === "CANCELLED" && (
          <p className="mt-4 text-[14px] text-ink-2">
            Cancelled{v.cancelledAt && ` on ${formatDate(v.cancelledAt)}`}: {v.cancelReason}. If you paid, the full amount is refunded to your card.
          </p>
        )}
      </Card>

      {v.report ? (
        <Card className="mt-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-semibold text-ink">Report</h2>
            <StatusPill kind="verificationOutcome" status={v.report.outcome} />
          </div>
          <p className="mt-2 text-[15px] text-ink">{v.report.summary}</p>
          <p className="mt-1 text-[13px] text-muted">
            Approved {formatDate(v.report.completedAt)}
            {v.report.inspectedAt && ` · site visited ${formatDate(v.report.inspectedAt)}`}
          </p>
          <div className="mt-4">
            <Findings findings={v.report.findings} />
          </div>
          {v.report.hasFile && (
            <Button variant="secondary" className="mt-4" onClick={() => openReportFile(`/api/verification/requests/${v.id}/report-file`)}>
              <FileDown className="size-4" aria-hidden /> Open the signed report
            </Button>
          )}
          <p className="mt-4 text-[12px] leading-relaxed text-muted">{v.disclaimer}</p>
          {!v.requesterIsLister && <p className="mt-1 text-[12px] text-muted">This report is private to you. The seller and other buyers can&apos;t see it.</p>}
        </Card>
      ) : (
        v.status !== "CANCELLED" && (
          <p className="mt-6 text-[14px] text-muted">The report appears here once Lettr has checked it. We&apos;ll email you when it&apos;s ready.</p>
        )
      )}
    </div>
  );
}
