"use client";

// Partner portal: one assigned verification. Start it, search the registry where a
// connection exists, upload the signed report, record each finding, and submit.

import { formatDate } from "@lettr/utils";
import { FileDown, FileUp } from "lucide-react";
import { useParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Button } from "../../../../../components/ui/button";
import { Card, ErrorState, PageHeader, Skeleton, StatusPill } from "../../../../../components/ui/display";
import { Field, Input, Select, Textarea } from "../../../../../components/ui/field";
import { Findings, PACKAGE_LABELS, Progress } from "../../../../../components/verification/Report";
import { openReportFile, usePartnerAction, usePartnerRequest, useUploadReportFile } from "../../../../../hooks/useVerification";
import { errorMessage } from "../../../../../lib/api";
import { titleTypeLabel } from "../../../../../lib/marketplace";
import type { FindingKind, FindingResult, PartnerRequestDetail, VerificationFinding, VerificationOutcome } from "../../../../../lib/types";

function ReportForm({ request }: { request: PartnerRequestDetail }) {
  const submit = usePartnerAction(request.id, "Report submitted to Lettr");
  const upload = useUploadReportFile(request.id);
  const fileInput = useRef<HTMLInputElement>(null);
  const [outcome, setOutcome] = useState<VerificationOutcome>(request.outcome ?? "CLEAR");
  const [summary, setSummary] = useState(request.summary ?? "");
  const [inspectedAt, setInspectedAt] = useState(request.inspectedAt?.slice(0, 10) ?? "");
  const [findings, setFindings] = useState<VerificationFinding[]>(
    request.checks.map((check) => request.findings?.find((f) => f.kind === check.kind) ?? { kind: check.kind, result: "CONFIRMED", note: "", reference: "" }),
  );
  useEffect(() => {
    if (findings.every((f) => f.result === "CONFIRMED")) setOutcome("CLEAR");
    else if (findings.some((f) => f.result === "PROBLEM")) setOutcome("ISSUES_FOUND");
    else setOutcome("UNABLE_TO_VERIFY");
  }, [findings]);
  const set = (kind: FindingKind, patch: Partial<VerificationFinding>) => setFindings((all) => all.map((f) => (f.kind === kind ? { ...f, ...patch } : f)));
  const needsInspection = request.checks.some((c) => c.kind === "PHYSICAL_INSPECTION");

  return (
    <Card className="mt-6">
      <h2 className="text-lg font-semibold text-ink">Your report</h2>
      <div className="mt-4 rounded-control border border-line p-4">
        <p className="font-semibold text-ink">1. Signed report</p>
        <p className="mt-1 text-[13px] text-muted">Upload the signed and stamped report as a PDF (or a clear photo), up to 5 MB.</p>
        <input
          ref={fileInput}
          type="file"
          accept="application/pdf,image/jpeg,image/png,image/webp"
          className="sr-only"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) upload.mutate(file);
            e.target.value = "";
          }}
        />
        <div className="mt-3 flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" isLoading={upload.isPending} onClick={() => fileInput.current?.click()}>
            <FileUp className="size-4" aria-hidden /> {request.hasFile ? "Replace the file" : "Upload the file"}
          </Button>
          {request.hasFile && (
            <Button variant="ghost" size="sm" onClick={() => openReportFile(`/api/partner/requests/${request.id}/report-file`)}>
              <FileDown className="size-4" aria-hidden /> View uploaded file
            </Button>
          )}
        </div>
      </div>

      <div className="mt-4 grid gap-4">
        <p className="font-semibold text-ink">2. Findings</p>
        {findings.map((finding) => (
          <fieldset key={finding.kind} className="rounded-control border border-line p-4">
            <legend className="px-1 font-semibold text-ink">{request.checks.find((c) => c.kind === finding.kind)?.label}</legend>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Result">
                <Select value={finding.result} onChange={(e) => set(finding.kind, { result: e.target.value as FindingResult })}>
                  <option value="CONFIRMED">Confirmed</option>
                  <option value="PROBLEM">Problem found</option>
                  <option value="NOT_CHECKED">Couldn&apos;t check</option>
                </Select>
              </Field>
              <Field label="Search or plan reference" optional>
                <Input value={finding.reference ?? ""} onChange={(e) => set(finding.kind, { reference: e.target.value })} maxLength={120} />
              </Field>
            </div>
            <Field label="What you found" className="mt-3" hint="Private to the requester and Lettr. Never shown on the listing.">
              <Textarea value={finding.note} onChange={(e) => set(finding.kind, { note: e.target.value })} rows={3} maxLength={2000} />
            </Field>
          </fieldset>
        ))}
      </div>

      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <Field label="Overall result" hint="Set from your findings.">
          <Input value={{ CLEAR: "Clear", ISSUES_FOUND: "Problems found", UNABLE_TO_VERIFY: "Couldn't verify" }[outcome]} readOnly />
        </Field>
        {needsInspection && (
          <Field label="Date of site visit">
            <Input type="date" value={inspectedAt} onChange={(e) => setInspectedAt(e.target.value)} />
          </Field>
        )}
      </div>
      <Field label="One-line summary" className="mt-4" hint="Shown to the requester at the top of the report.">
        <Input value={summary} onChange={(e) => setSummary(e.target.value)} maxLength={300} />
      </Field>
      <Button
        className="mt-5"
        variant="accent"
        isLoading={submit.isPending}
        disabled={!request.hasFile}
        onClick={() =>
          submit.mutate({
            action: "report",
            body: {
              outcome,
              summary: summary.trim(),
              inspectedAt: inspectedAt || undefined,
              findings: findings.map((f) => ({ ...f, note: f.note.trim(), reference: f.reference?.trim() || undefined })),
            },
          })
        }
      >
        Submit to Lettr for review
      </Button>
      {!request.hasFile && <p className="mt-2 text-[13px] text-muted">Upload the signed report first.</p>}
    </Card>
  );
}

export default function PartnerRequestPage() {
  const { id } = useParams<{ id: string }>();
  const query = usePartnerRequest(id);
  const start = usePartnerAction(id, "Marked as started");
  const search = usePartnerAction(id, "Registry search complete");
  if (query.isPending) return <Skeleton className="h-72 w-full" />;
  if (query.isError) return <ErrorState message={errorMessage(query.error, "We couldn't find this request.")} />;
  const r = query.data;
  const p = r.property;

  return (
    <div className="max-w-3xl">
      <PageHeader eyebrow={r.reference} title={PACKAGE_LABELS[r.package] ?? r.package} actions={<StatusPill kind="verificationRequest" status={r.status} />} />
      <Card>
        <Progress status={r.status} />
        <dl className="mt-4 grid gap-3 text-[14px] sm:grid-cols-2">
          <div className="sm:col-span-2">
            <dt className="text-muted">Property</dt>
            <dd className="text-ink">
              {p.title}
              <span className="block text-ink-2">
                {p.address}, {p.neighbourhood}, {p.lga}, {p.state}
              </span>
            </dd>
          </div>
          <div>
            <dt className="text-muted">Title stated by the seller</dt>
            <dd className="text-ink">{titleTypeLabel(p.titleType) ?? "Not stated"}{p.titleReference && ` · ${p.titleReference}`}</dd>
          </div>
          <div>
            <dt className="text-muted">Listed by</dt>
            <dd className="text-ink">
              {p.landlord.firstName} {p.landlord.lastName}
            </dd>
          </div>
          {p.sizeInSqm && (
            <div>
              <dt className="text-muted">Size stated</dt>
              <dd className="text-ink">{p.sizeInSqm.toLocaleString()} m²</dd>
            </div>
          )}
          {p.latitude != null && p.longitude != null && (
            <div>
              <dt className="text-muted">Map pin</dt>
              <dd className="text-ink">
                {p.latitude.toFixed(5)}, {p.longitude.toFixed(5)}
              </dd>
            </div>
          )}
          {r.dueAt && (
            <div>
              <dt className="text-muted">Due</dt>
              <dd className="text-ink">{formatDate(r.dueAt)}</dd>
            </div>
          )}
          <div className="sm:col-span-2">
            <dt className="text-muted">Checks to do</dt>
            <dd className="text-ink">{r.checks.map((c) => c.label).join(" · ")}</dd>
          </div>
          {r.notes && (
            <div className="sm:col-span-2">
              <dt className="text-muted">Notes from the requester</dt>
              <dd className="whitespace-pre-line text-ink">{r.notes}</dd>
            </div>
          )}
        </dl>
        <div className="mt-4 rounded-control bg-surface-2 p-3 text-[13px] text-ink-2">
          <p className="font-semibold text-ink">Land records</p>
          <p className="mt-0.5">{r.landRecords.guidance}</p>
          {r.landRecords.automated && r.status === "IN_PROGRESS" && (
            <Button size="sm" variant="secondary" className="mt-2" isLoading={search.isPending} onClick={() => search.mutate({ action: "registry-search" })}>
              Run the registry search
            </Button>
          )}
        </div>
        {r.reviewNote && r.status === "IN_PROGRESS" && <p className="mt-4 text-[14px] text-bad">Returned by Lettr: {r.reviewNote}</p>}
        {r.status === "ASSIGNED" && (
          <Button className="mt-5" isLoading={start.isPending} onClick={() => start.mutate({ action: "start" })}>
            Start the work
          </Button>
        )}
      </Card>

      {r.status === "IN_PROGRESS" && <ReportForm key={r.reviewNote ?? "first"} request={r} />}

      {(r.status === "REPORT_SUBMITTED" || r.status === "COMPLETED") && r.findings && (
        <Card className="mt-6">
          <h2 className="text-lg font-semibold text-ink">{r.status === "COMPLETED" ? "Approved report" : "Submitted, waiting for Lettr"}</h2>
          {r.summary && <p className="mt-2 text-[15px] text-ink">{r.summary}</p>}
          <div className="mt-4">
            <Findings findings={r.findings} />
          </div>
        </Card>
      )}
      {r.status === "CANCELLED" && <p className="mt-6 text-[14px] text-ink-2">Lettr cancelled this request: {r.cancelReason}. Stop any work on it.</p>}
    </div>
  );
}
