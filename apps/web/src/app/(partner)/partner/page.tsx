"use client";

// Partner portal: the verification work assigned to this person's firm.

import { ClipboardList } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Card, EmptyState, ErrorState, PageHeader, Skeleton } from "../../../components/ui/display";
import { Select } from "../../../components/ui/field";
import { RequestLine } from "../../../components/verification/Report";
import { usePartnerQueue } from "../../../hooks/useVerification";
import { errorMessage } from "../../../lib/api";

const FILTERS = [
  { value: "", label: "All open and recent work" },
  { value: "ASSIGNED", label: "New: not started" },
  { value: "IN_PROGRESS", label: "In progress" },
  { value: "REPORT_SUBMITTED", label: "With Lettr for review" },
  { value: "COMPLETED", label: "Completed" },
];

export default function PartnerQueuePage() {
  const [status, setStatus] = useState("");
  const query = usePartnerQueue(status || undefined);
  return (
    <>
      <PageHeader
        eyebrow={query.data?.partner.name}
        title="Assigned work"
        description="Verifications Lettr has assigned to your firm, soonest due first. Buyers' details are never shared; Lettr arranges site access."
        actions={
          <Select aria-label="Show" value={status} onChange={(e) => setStatus(e.target.value)}>
            {FILTERS.map((f) => (
              <option key={f.value} value={f.value}>
                {f.label}
              </option>
            ))}
          </Select>
        }
      />
      {query.isPending ? (
        <Skeleton className="h-40 w-full" />
      ) : query.isError ? (
        <ErrorState message={errorMessage(query.error)} onRetry={() => query.refetch()} />
      ) : query.data.items.length === 0 ? (
        <EmptyState icon={<ClipboardList className="size-5" aria-hidden />} title="Nothing here" description="New work appears here, and we email you when it's assigned." />
      ) : (
        <ul className="grid gap-3">
          {query.data.items.map((request) => (
            <li key={request.id}>
              <Link href={`/partner/requests/${request.id}`} className="block">
                <Card className="transition-colors hover:border-line-strong">
                  <RequestLine request={request} />
                  {request.status === "IN_PROGRESS" && request.reviewNote && <p className="mt-2 text-[13px] text-bad">Returned by Lettr: {request.reviewNote}</p>}
                </Card>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
