"use client";

// Verifications the signed-in buyer or lister has paid for.

import { FileSearch } from "lucide-react";
import Link from "next/link";
import { Button } from "../../../components/ui/button";
import { Card, EmptyState, ErrorState, PageHeader, Skeleton } from "../../../components/ui/display";
import { RequestLine } from "../../../components/verification/Report";
import { useMyVerifications } from "../../../hooks/useVerification";
import { errorMessage } from "../../../lib/api";

export default function MyVerificationsPage() {
  const query = useMyVerifications();
  return (
    <>
      <PageHeader
        title="Verifications"
        description="Title searches, survey checks and site visits you've ordered from licensed partners. Order one from any home or land for sale."
      />
      {query.isPending ? (
        <Skeleton className="h-40 w-full" />
      ) : query.isError ? (
        <ErrorState message={errorMessage(query.error)} onRetry={() => query.refetch()} />
      ) : query.data.length === 0 ? (
        <EmptyState
          icon={<FileSearch className="size-5" aria-hidden />}
          title="No verifications yet"
          description="On a listing for sale, choose “Get this property verified” to have a lawyer or surveyor check it before you pay anything."
          action={
            <Button asChild variant="secondary">
              <Link href="/listings?dealType=SALE">Browse homes for sale</Link>
            </Button>
          }
        />
      ) : (
        <ul className="grid gap-3">
          {query.data.map((request) => (
            <li key={request.id}>
              <Link href={`/verifications/${request.id}`} className="block">
                <Card className="transition-colors hover:border-line-strong">
                  <RequestLine request={request} />
                </Card>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
