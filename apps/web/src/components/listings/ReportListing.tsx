"use client";

import { REPORT_REASON_LABELS } from "@lettr/types";
import { Flag } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { useReportListing } from "../../hooks/useListings";
import type { Listing } from "../../lib/types";
import { useAuthStore } from "../../stores/authStore";
import { Button } from "../ui/button";
import { Dialog } from "../ui/dialog";
import { Field, Select, Textarea } from "../ui/field";

/** "Report this listing": anyone signed in except the lister. */
export function ReportListing({ listing }: { listing: Listing }) {
  const { status, user } = useAuthStore();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [details, setDetails] = useState("");
  const report = useReportListing(listing.id);

  if (user?.id === listing.landlordId || status === "loading") return null;
  const trigger = (
    <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-muted hover:text-bad">
      <Flag className="size-3.5" aria-hidden /> Report this listing
    </span>
  );
  if (status !== "authenticated") {
    return (
      <Link href={`/auth/login?next=${encodeURIComponent(`/listings/${listing.id}`)}`} className="inline-block">
        {trigger}
      </Link>
    );
  }

  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        {trigger}
      </button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title="Report this listing"
        description="Tell Lettr what's wrong. The lister isn't told who reported it."
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              isLoading={report.isPending}
              disabled={!reason}
              onClick={() =>
                report.mutate(
                  { reason, details: details.trim() || undefined },
                  {
                    onSuccess: () => {
                      setOpen(false);
                      setReason("");
                      setDetails("");
                    },
                  },
                )
              }
            >
              Send report
            </Button>
          </>
        }
      >
        <div className="grid gap-4">
          <Field label="What's wrong?">
            <Select value={reason} onChange={(e) => setReason(e.target.value)}>
              <option value="">Choose a reason</option>
              {Object.entries(REPORT_REASON_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Details" optional hint="What happened, what you were asked to pay, or where else you saw it.">
            <Textarea rows={4} maxLength={1000} value={details} onChange={(e) => setDetails(e.target.value)} />
          </Field>
        </div>
      </Dialog>
    </>
  );
}
