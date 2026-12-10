"use client";

// Verification partner firms (lawyers, surveyors, inspectors) and the people at each
// firm who can sign in to the partner portal.

import { NIGERIAN_STATES } from "@lettr/types";
import { formatDate } from "@lettr/utils";
import { Handshake } from "lucide-react";
import { useState } from "react";
import { Button } from "../../../../components/ui/button";
import { Dialog } from "../../../../components/ui/dialog";
import { Card, EmptyState, ErrorState, PageHeader, Pill, Skeleton } from "../../../../components/ui/display";
import { Field, Input, Select, Textarea } from "../../../../components/ui/field";
import { PARTNER_KIND_LABELS } from "../../../../components/verification/Report";
import { useAdminMutation, useAdminQuery } from "../../../../hooks/useAdmin";
import { errorMessage } from "../../../../lib/api";

interface Member {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  isActive: boolean;
  isEmailVerified: boolean;
  lastLoginAt: string | null;
}

interface Partner {
  id: string;
  name: string;
  kind: string;
  licenceNumber: string;
  regulator: string;
  states: string[];
  contactEmail: string;
  contactPhone: string | null;
  isActive: boolean;
  notes: string | null;
  members: Member[];
  _count: { requests: number };
}

const EMPTY = { name: "", kind: "LAWYER", licenceNumber: "", regulator: "", states: [] as string[], contactEmail: "", contactPhone: "", notes: "" };

function NewPartner({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const create = useAdminMutation("Partner added");
  const [form, setForm] = useState(EMPTY);
  const set = (patch: Partial<typeof EMPTY>) => setForm((f) => ({ ...f, ...patch }));
  const toggle = (state: string) => set({ states: form.states.includes(state) ? form.states.filter((s) => s !== state) : [...form.states, state] });
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      size="lg"
      title="Add a partner firm"
      description="Only add firms Lettr has a signed agreement with. Check the licence with the regulator first."
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            isLoading={create.isPending}
            disabled={!form.name.trim() || !form.licenceNumber.trim() || !form.regulator.trim() || !form.contactEmail.trim() || form.states.length === 0}
            onClick={() =>
              create.mutate(
                {
                  method: "post",
                  path: "/api/admin/partners",
                  body: { ...form, contactPhone: form.contactPhone.trim() || undefined, notes: form.notes.trim() || undefined },
                },
                {
                  onSuccess: () => {
                    setForm(EMPTY);
                    onOpenChange(false);
                  },
                },
              )
            }
          >
            Add firm
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Firm name">
          <Input value={form.name} onChange={(e) => set({ name: e.target.value })} />
        </Field>
        <Field label="Kind">
          <Select value={form.kind} onChange={(e) => set({ kind: e.target.value })}>
            {Object.entries(PARTNER_KIND_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Licence or registration number">
          <Input value={form.licenceNumber} onChange={(e) => set({ licenceNumber: e.target.value })} />
        </Field>
        <Field label="Issued by" hint="For example SURCON, NBA, or the state's registration body.">
          <Input value={form.regulator} onChange={(e) => set({ regulator: e.target.value })} />
        </Field>
        <Field label="Contact email">
          <Input type="email" value={form.contactEmail} onChange={(e) => set({ contactEmail: e.target.value })} />
        </Field>
        <Field label="Contact phone" optional>
          <Input value={form.contactPhone} onChange={(e) => set({ contactPhone: e.target.value })} />
        </Field>
      </div>
      <fieldset className="mt-4">
        <legend className="text-sm font-semibold text-ink">States the firm works in</legend>
        <div className="mt-2 grid max-h-48 grid-cols-2 gap-1 overflow-y-auto rounded-control border border-line p-2 sm:grid-cols-3">
          {NIGERIAN_STATES.map((state) => (
            <label key={state} className="flex items-center gap-2 text-[13px] text-ink-2">
              <input type="checkbox" checked={form.states.includes(state)} onChange={() => toggle(state)} /> {state}
            </label>
          ))}
        </div>
      </fieldset>
      <Field label="Private notes" optional className="mt-4" hint="Agreement terms, fees, who to call. Admins only.">
        <Textarea value={form.notes} onChange={(e) => set({ notes: e.target.value })} rows={2} maxLength={1000} />
      </Field>
    </Dialog>
  );
}

function AddMember({ partner, onClose }: { partner: Partner | null; onClose: () => void }) {
  const add = useAdminMutation("Member added. We've emailed them a link to choose a password.");
  const [form, setForm] = useState({ firstName: "", lastName: "", email: "" });
  return (
    <Dialog
      open={Boolean(partner)}
      onOpenChange={(v) => !v && onClose()}
      title={partner ? `Add someone at ${partner.name}` : ""}
      description="They get a partner sign-in and an email link to choose their password. They see only their firm's work."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            isLoading={add.isPending}
            disabled={!form.firstName.trim() || !form.lastName.trim() || !form.email.trim()}
            onClick={() =>
              partner &&
              add.mutate(
                { method: "post", path: `/api/admin/partners/${partner.id}/members`, body: form },
                {
                  onSuccess: () => {
                    setForm({ firstName: "", lastName: "", email: "" });
                    onClose();
                  },
                },
              )
            }
          >
            Add and send invite
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="First name">
          <Input value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} />
        </Field>
        <Field label="Last name">
          <Input value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} />
        </Field>
        <Field label="Work email" className="sm:col-span-2">
          <Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
        </Field>
      </div>
    </Dialog>
  );
}

export default function AdminPartnersPage() {
  const query = useAdminQuery<Partner[]>("partners", "/api/admin/partners");
  const update = useAdminMutation("Partner updated");
  const member = useAdminMutation("Done");
  const [creating, setCreating] = useState(false);
  const [adding, setAdding] = useState<Partner | null>(null);

  return (
    <>
      <PageHeader
        title="Verification partners"
        description="Licensed firms that do title searches, survey charting and site visits for Lettr. Work can only be assigned to an active firm that covers the property's state."
        actions={<Button onClick={() => setCreating(true)}>Add a firm</Button>}
      />
      {query.isPending ? (
        <Skeleton className="h-40 w-full" />
      ) : query.isError ? (
        <ErrorState message={errorMessage(query.error)} onRetry={() => query.refetch()} />
      ) : query.data.length === 0 ? (
        <EmptyState icon={<Handshake className="size-5" aria-hidden />} title="No partner firms yet" description="Add the first firm once its agreement is signed." />
      ) : (
        <ul className="grid gap-4">
          {query.data.map((partner) => (
            <li key={partner.id}>
              <Card>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2 font-semibold text-ink">
                      {partner.name}
                      <Pill tone={partner.isActive ? "ok" : "neutral"}>{partner.isActive ? "Active" : "Paused"}</Pill>
                    </p>
                    <p className="text-[13px] text-ink-2">
                      {PARTNER_KIND_LABELS[partner.kind]} · {partner.regulator} {partner.licenceNumber} · {partner.contactEmail}
                      {partner.contactPhone && ` · ${partner.contactPhone}`}
                    </p>
                    <p className="text-[13px] text-muted">
                      {partner.states.join(", ")} · {partner._count.requests} open
                    </p>
                    {partner.notes && <p className="mt-1 whitespace-pre-line text-[13px] text-muted">{partner.notes}</p>}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" variant="secondary" onClick={() => setAdding(partner)}>
                      Add a member
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      isLoading={update.isPending}
                      onClick={() => update.mutate({ method: "patch", path: `/api/admin/partners/${partner.id}`, body: { isActive: !partner.isActive } })}
                    >
                      {partner.isActive ? "Pause" : "Resume"}
                    </Button>
                  </div>
                </div>
                {partner.members.length > 0 && (
                  <ul className="mt-4 divide-y divide-line border-t border-line">
                    {partner.members.map((m) => (
                      <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-[14px]">
                        <span className="text-ink">
                          {m.firstName} {m.lastName} <span className="text-muted">· {m.email}</span>
                          <span className="block text-[12px] text-muted">
                            {!m.isActive ? "Access turned off" : !m.isEmailVerified ? "Invite not accepted yet" : m.lastLoginAt ? `Last signed in ${formatDate(m.lastLoginAt)}` : "Not signed in yet"}
                          </span>
                        </span>
                        {m.isActive && (
                          <span className="flex gap-2">
                            {!m.isEmailVerified && (
                              <Button size="sm" variant="ghost" onClick={() => member.mutate({ method: "post", path: `/api/admin/partners/${partner.id}/members/${m.id}/invite` })}>
                                Resend invite
                              </Button>
                            )}
                            <Button size="sm" variant="ghost" onClick={() => member.mutate({ method: "patch", path: `/api/admin/partners/${partner.id}/members/${m.id}/deactivate` })}>
                              Turn off access
                            </Button>
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            </li>
          ))}
        </ul>
      )}
      <NewPartner open={creating} onOpenChange={setCreating} />
      <AddMember partner={adding} onClose={() => setAdding(null)} />
    </>
  );
}
