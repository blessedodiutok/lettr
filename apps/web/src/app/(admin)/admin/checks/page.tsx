"use client";

import { VERIFICATION_KIND_LABELS } from "@lettr/types";
import { formatDate } from "@lettr/utils";
import { useState } from "react";
import { type AdminFilters, AdminTable } from "../../../../components/admin/AdminTable";
import { Button } from "../../../../components/ui/button";
import { Dialog } from "../../../../components/ui/dialog";
import { PageHeader, StatusPill } from "../../../../components/ui/display";
import { Field, Input, Select } from "../../../../components/ui/field";
import { useAdminList, useAdminMutation } from "../../../../hooks/useAdmin";

interface Row {
  id: string;
  kind: string;
  status: string;
  provider: string;
  summary: string | null;
  completedAt: string | null;
  createdAt: string;
  user: { id: string; firstName: string; lastName: string; email: string } | null;
  property: { id: string; title: string; propertyType: string; lga: string; state: string; titleType: string | null; titleReference: string | null } | null;
  performedBy: { firstName: string; lastName: string } | null;
}

const STATUSES = [
  { value: "", label: "All checks" },
  { value: "REQUESTED", label: "Requested" },
  { value: "IN_PROGRESS", label: "In progress" },
  { value: "PASSED", label: "Passed" },
  { value: "FAILED", label: "Failed" },
];

function NewCheck({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const create = useAdminMutation("Check recorded");
  const [form, setForm] = useState({ subject: "property", id: "", kind: "TITLE_DOCUMENT", status: "IN_PROGRESS", summary: "" });
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Record a check"
      description="Passed checks show on the listing with their summary. Findings and document numbers stay private."
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            isLoading={create.isPending}
            disabled={!form.id.trim()}
            onClick={() =>
              create.mutate(
                {
                  method: "post",
                  path: "/api/admin/checks",
                  body: {
                    [form.subject === "property" ? "propertyId" : "userId"]: form.id.trim(),
                    kind: form.kind,
                    status: form.status,
                    summary: form.summary.trim() || undefined,
                  },
                },
                { onSuccess: () => onOpenChange(false) },
              )
            }
          >
            Save check
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="About">
            <Select value={form.subject} onChange={(e) => set({ subject: e.target.value })}>
              <option value="property">A property</option>
              <option value="user">A user</option>
            </Select>
          </Field>
          <Field label={form.subject === "property" ? "Property ID" : "User ID"}>
            <Input value={form.id} onChange={(e) => set({ id: e.target.value })} />
          </Field>
          <Field label="Kind of check">
            <Select value={form.kind} onChange={(e) => set({ kind: e.target.value })}>
              {Object.entries(VERIFICATION_KIND_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Status">
            <Select value={form.status} onChange={(e) => set({ status: e.target.value })}>
              {STATUSES.filter((s) => s.value).map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label="Public summary" optional hint="One line, e.g. “C of O sighted; the name matches the seller”.">
          <Input value={form.summary} onChange={(e) => set({ summary: e.target.value })} maxLength={300} />
        </Field>
      </div>
    </Dialog>
  );
}

export default function AdminChecksPage() {
  const [filters, setFilters] = useState<AdminFilters>({ page: 1 });
  const query = useAdminList<Row>("checks", filters);
  const update = useAdminMutation("Check updated");
  const [creating, setCreating] = useState(false);

  return (
    <>
      <PageHeader
        title="Verification checks"
        description="Title, survey and identity checks done by Lettr staff, and later by partner firms. A check is not a legal search."
        actions={<Button onClick={() => setCreating(true)}>Record a check</Button>}
      />
      <AdminTable
        query={query}
        statuses={STATUSES}
        filters={filters}
        setFilters={setFilters}
        columns={["Check", "About", "Status", ""]}
        rowKey={(r) => r.id}
        row={(r) => (
          <>
            <td className="px-4 py-3">
              <p className="font-semibold text-ink">{VERIFICATION_KIND_LABELS[r.kind as keyof typeof VERIFICATION_KIND_LABELS] ?? r.kind}</p>
              {r.summary && <p className="text-xs text-ink-2">{r.summary}</p>}
              <p className="text-xs text-muted">
                {r.provider} · {formatDate(r.completedAt ?? r.createdAt)}
                {r.performedBy && ` · ${r.performedBy.firstName} ${r.performedBy.lastName}`}
              </p>
            </td>
            <td className="px-4 py-3 text-ink-2">
              {r.property ? (
                <>
                  {r.property.title}
                  <span className="block text-xs text-muted">
                    {r.property.lga}, {r.property.state}
                    {r.property.titleReference && ` · ref ${r.property.titleReference}`}
                  </span>
                </>
              ) : r.user ? (
                <>
                  {r.user.firstName} {r.user.lastName}
                  <span className="block text-xs text-muted">{r.user.email}</span>
                </>
              ) : null}
            </td>
            <td className="px-4 py-3">
              <StatusPill kind="check" status={r.status} />
            </td>
            <td className="space-x-2 whitespace-nowrap px-4 py-3 text-right">
              {(r.status === "REQUESTED" || r.status === "IN_PROGRESS") && (
                <>
                  <Button size="sm" onClick={() => update.mutate({ method: "patch", path: `/api/admin/checks/${r.id}`, body: { status: "PASSED" } })}>
                    Passed
                  </Button>
                  <Button variant="danger" size="sm" onClick={() => update.mutate({ method: "patch", path: `/api/admin/checks/${r.id}`, body: { status: "FAILED" } })}>
                    Failed
                  </Button>
                </>
              )}
            </td>
          </>
        )}
      />
      <NewCheck open={creating} onOpenChange={setCreating} />
    </>
  );
}
