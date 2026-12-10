// Shared pieces for verification requests: labels, the progress line and a report's findings.

import { formatCurrency, formatDate } from "@lettr/utils";
import { CircleAlert, CircleCheck, CircleMinus } from "lucide-react";
import type { FindingKind, FindingResult, VerificationFinding, VerificationSummary } from "../../lib/types";
import { StatusPill } from "../ui/display";

export const PACKAGE_LABELS: Record<string, string> = {
  TITLE_SEARCH: "Title search",
  SURVEY_CHECK: "Survey check",
  FULL_LAND_VERIFICATION: "Full land verification",
};

export const FINDING_LABELS: Record<FindingKind, string> = {
  TITLE_DOCUMENT: "Title document",
  REGISTRY_SEARCH: "Land registry search",
  LAND_SURVEY: "Survey plan charting",
  PHYSICAL_INSPECTION: "Site inspection",
};

export const PARTNER_KIND_LABELS: Record<string, string> = {
  LAWYER: "Law firm",
  SURVEYOR: "Surveyor",
  INSPECTOR: "Inspector",
  REGISTRY_AGENT: "Registry agent",
};

const RESULT: Record<FindingResult, { label: string; icon: typeof CircleCheck; className: string }> = {
  CONFIRMED: { label: "Confirmed", icon: CircleCheck, className: "text-ok" },
  PROBLEM: { label: "Problem found", icon: CircleAlert, className: "text-bad" },
  NOT_CHECKED: { label: "Not checked", icon: CircleMinus, className: "text-muted" },
};

export function Findings({ findings }: { findings: VerificationFinding[] }) {
  return (
    <ul className="grid gap-3">
      {findings.map((finding) => {
        const result = RESULT[finding.result];
        const Icon = result.icon;
        return (
          <li key={finding.kind} className="rounded-control border border-line p-4">
            <p className="flex items-center gap-2 font-semibold text-ink">
              <Icon className={`size-4 ${result.className}`} aria-hidden />
              {FINDING_LABELS[finding.kind]} <span className={`text-[13px] font-medium ${result.className}`}>· {result.label}</span>
            </p>
            <p className="mt-1 whitespace-pre-line text-[14px] text-ink-2">{finding.note}</p>
            {finding.reference && <p className="mt-1 text-[13px] text-muted">Reference {finding.reference}</p>}
          </li>
        );
      })}
    </ul>
  );
}

/** One request as a line in a list. */
export function RequestLine({ request }: { request: VerificationSummary }) {
  const property = request.listing.property;
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <p className="font-semibold text-ink">
          {PACKAGE_LABELS[request.package]} <span className="font-normal text-muted">· {request.reference}</span>
        </p>
        <p className="truncate text-[14px] text-ink-2">{property.title}</p>
        <p className="text-[13px] text-muted">
          {property.lga}, {property.state}
          {request.partner && ` · ${request.partner.name}`}
          {request.dueAt && !request.completedAt && request.status !== "CANCELLED" && ` · due ${formatDate(request.dueAt)}`}
          {request.completedAt && ` · completed ${formatDate(request.completedAt)}`}
        </p>
      </div>
      <div className="flex flex-col items-end gap-1">
        <StatusPill kind="verificationRequest" status={request.status} />
        {request.outcome && request.status === "COMPLETED" && <StatusPill kind="verificationOutcome" status={request.outcome} />}
        <span className="tnum text-[13px] text-muted">{formatCurrency(Number(request.price))}</span>
      </div>
    </div>
  );
}

const STEPS = [
  { status: "PAID", label: "Paid" },
  { status: "ASSIGNED", label: "Partner assigned" },
  { status: "IN_PROGRESS", label: "Work under way" },
  { status: "REPORT_SUBMITTED", label: "Report in review" },
  { status: "COMPLETED", label: "Report ready" },
];

export function Progress({ status }: { status: string }) {
  const reached = STEPS.findIndex((step) => step.status === status);
  if (status === "CANCELLED" || reached < 0) return null;
  return (
    <ol className="flex flex-wrap gap-x-4 gap-y-2" aria-label="Progress">
      {STEPS.map((step, index) => (
        <li key={step.status} className={`flex items-center gap-1.5 text-[13px] ${index <= reached ? "font-semibold text-ink" : "text-muted"}`} aria-current={index === reached ? "step" : undefined}>
          <span className={`size-2 rounded-full ${index <= reached ? "bg-ok" : "bg-line-strong"}`} aria-hidden />
          {step.label}
        </li>
      ))}
    </ol>
  );
}
