import type { Metadata } from "next";
import { Suspense } from "react";
import { ListingsBrowser } from "../../../components/listings/ListingsBrowser";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const COPY = {
  rent: {
    title: "Homes to rent",
    intro: "Talk to the landlord directly. Pay into escrow only when you've accepted an offer.",
    description: "Browse homes to rent directly from landlords across Nigeria. Every price shows the full amount to move in — no agent fee.",
  },
  buy: {
    title: "Homes for sale",
    intro: "Contact owners, agents and developers directly. Lettr never takes money for a sale: use your own lawyer.",
    description: "Houses and flats for sale across Nigeria, listed by owners, agents and developers.",
  },
  land: {
    title: "Land for sale",
    intro: "Plots listed with their title document. Have a lawyer search the title and a surveyor chart the plan before you pay.",
    description: "Residential and commercial plots for sale across Nigeria, with title documents stated.",
  },
} as const;

async function modeFrom(searchParams: SearchParams) {
  const params = await searchParams;
  if (params.dealType !== "SALE") return "rent" as const;
  return params.category === "land" ? ("land" as const) : ("buy" as const);
}

export async function generateMetadata({ searchParams }: { searchParams: SearchParams }): Promise<Metadata> {
  const copy = COPY[await modeFrom(searchParams)];
  return { title: copy.title, description: copy.description };
}

export default async function ListingsPage({ searchParams }: { searchParams: SearchParams }) {
  const copy = COPY[await modeFrom(searchParams)];
  return (
    <div className="page py-8 sm:py-10">
      <header className="mb-6">
        <h1 className="font-display text-[32px] font-medium leading-tight text-ink sm:text-4xl">{copy.title}</h1>
        <p className="mt-1.5 text-[15px] text-muted">{copy.intro}</p>
      </header>
      <Suspense>
        <ListingsBrowser />
      </Suspense>
    </div>
  );
}
