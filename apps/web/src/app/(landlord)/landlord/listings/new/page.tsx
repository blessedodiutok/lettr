import type { Metadata } from "next";
import { ListingEditor } from "../../../../../components/landlord/ListingEditor";
import { PageHeader } from "../../../../../components/ui/display";

export const metadata: Metadata = { title: "New listing" };

export default async function NewListingPage({ searchParams }: { searchParams: Promise<{ type?: string }> }) {
  const { type } = await searchParams;
  const initialKind = type === "sale" || type === "land" ? type : "rent";
  return (
    <>
      <PageHeader title="New listing" description="Save the details as a draft, add photos, then publish. It takes about ten minutes." />
      <ListingEditor initialKind={initialKind} />
    </>
  );
}
