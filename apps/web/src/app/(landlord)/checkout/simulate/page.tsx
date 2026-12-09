"use client";

// Stand-in for Paystack's checkout for listing fees and promotions, used in the
// demo and in local development. The API only accepts simulated payments when
// it has no Paystack key outside production.

import { formatCurrency } from "@lettr/utils";
import { FlaskConical } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { Button } from "../../../../components/ui/button";
import { Card, ErrorState, Skeleton } from "../../../../components/ui/display";
import { useMarketplacePayment, useSimulateMarketplacePayment } from "../../../../hooks/useListings";
import { errorMessage } from "../../../../lib/api";

function Simulator() {
  const reference = useSearchParams().get("reference") ?? "";
  const router = useRouter();
  const payment = useMarketplacePayment(reference);
  const simulate = useSimulateMarketplacePayment(reference);
  const result = `/checkout/result?reference=${encodeURIComponent(reference)}`;
  if (payment.isPending) return <Skeleton className="h-56 w-full" />;
  if (payment.isError) return <ErrorState message={errorMessage(payment.error, "This checkout wasn't found.")} />;
  return (
    <Card>
      <FlaskConical className="size-8 text-warn" aria-hidden />
      <h1 className="mt-3 font-display text-2xl font-medium text-ink">Test payment</h1>
      <p className="mt-2 text-[15px] text-ink-2">Paystack isn&apos;t configured on this server, so this page stands in for the checkout. No money moves.</p>
      <p className="mt-4 rounded-control bg-surface-2 px-3 py-2.5 text-sm text-ink-2">
        {payment.data.description} · <b className="tnum text-ink">{formatCurrency(payment.data.amount)}</b>
      </p>
      {simulate.isError && (
        <div className="mt-4">
          <ErrorState message={errorMessage(simulate.error)} />
        </div>
      )}
      <div className="mt-6 flex flex-wrap gap-2">
        <Button variant="accent" isLoading={simulate.isPending} onClick={() => simulate.mutate(undefined, { onSuccess: () => router.replace(result) })}>
          Simulate a successful payment
        </Button>
        <Button variant="secondary" onClick={() => router.replace("/landlord/listings")}>
          Cancel
        </Button>
      </div>
    </Card>
  );
}

export default function MarketplaceSimulatePage() {
  return (
    <div className="mx-auto max-w-xl py-6">
      <Suspense>
        <Simulator />
      </Suspense>
    </div>
  );
}
