"use client";

// Where Paystack sends someone back after paying Lettr: a listing fee, a promotion or a verification.

import { formatCurrency, formatDate } from "@lettr/utils";
import { CircleCheck, CircleX, Loader2 } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { Button } from "../../../../components/ui/button";
import { Card, ErrorState, Skeleton } from "../../../../components/ui/display";
import { useMarketplacePayment } from "../../../../hooks/useListings";
import { errorMessage } from "../../../../lib/api";

function Result() {
  const reference = useSearchParams().get("reference") ?? "";
  // Asks Paystack directly too, in case the webhook hasn't arrived yet.
  const payment = useMarketplacePayment(reference, { verify: true });
  if (payment.isPending) return <Skeleton className="h-56 w-full" />;
  if (payment.isError) return <ErrorState message={errorMessage(payment.error, "We couldn't find this payment.")} />;
  const p = payment.data;

  const done = p.status === "SUCCEEDED";
  const waiting = p.status === "PENDING";
  return (
    <Card>
      {done ? (
        <CircleCheck className="size-8 text-ok" aria-hidden />
      ) : waiting ? (
        <Loader2 className="size-8 animate-spin text-muted" aria-hidden />
      ) : (
        <CircleX className="size-8 text-bad" aria-hidden />
      )}
      <h1 className="mt-3 font-display text-2xl font-medium text-ink">
        {done ? "Payment received" : waiting ? "Confirming your payment…" : p.status === "REFUNDED" ? "Payment refunded" : "Payment not completed"}
      </h1>
      <p className="mt-2 text-[15px] text-ink-2">
        {p.description} · <span className="tnum">{formatCurrency(p.amount)}</span>
      </p>
      {done && p.purpose === "PROMOTION" && p.promotion?.endsAt && (
        <p className="mt-2 text-[15px] text-ink-2">Your listing is featured until {formatDate(p.promotion.endsAt)}.</p>
      )}
      {done && p.purpose === "LISTING_FEE" && (
        <p className="mt-2 text-[15px] text-ink-2">Your listing is live, or will be as soon as Lettr has checked it. We&apos;ll let you know.</p>
      )}
      {done && p.purpose === "VERIFICATION_REPORT" && p.verificationRequest && (
        <p className="mt-2 text-[15px] text-ink-2">
          Verification {p.verificationRequest.reference} is ordered. We&apos;ll assign a licensed partner and tell you when the report is ready.
        </p>
      )}
      {p.status === "REFUNDED" && <p className="mt-2 text-[15px] text-ink-2">We couldn&apos;t apply this payment, so it has been refunded in full.</p>}
      {waiting && <p className="mt-2 text-sm text-muted">This usually takes a few seconds. You can leave this page; we&apos;ll notify you.</p>}
      <p className="mt-4 text-xs text-muted">Reference {p.reference}</p>
      <div className="mt-6">
        {p.purpose === "VERIFICATION_REPORT" && p.verificationRequest ? (
          <Button asChild>
            <Link href={`/verifications/${p.verificationRequest.id}`}>Follow your verification</Link>
          </Button>
        ) : (
          <Button asChild>
            <Link href="/landlord/listings">Back to your listings</Link>
          </Button>
        )}
      </div>
    </Card>
  );
}

export default function MarketplaceResultPage() {
  return (
    <div className="mx-auto max-w-xl py-6">
      <Suspense>
        <Result />
      </Suspense>
    </div>
  );
}
