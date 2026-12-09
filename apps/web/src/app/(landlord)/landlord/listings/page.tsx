"use client";

import { formatDate, formatListingPrice, formatRelativeDate, MODERATION_FLAG_LABELS } from "@lettr/utils";
import { Building2, Eye, MessageSquare, MoreHorizontal, Plus } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { DropdownMenu } from "radix-ui";
import { useState } from "react";
import { ListingFeeDialog, PromoteDialog } from "../../../../components/landlord/MarketplaceDialogs";
import { Button } from "../../../../components/ui/button";
import { ConfirmDialog } from "../../../../components/ui/dialog";
import { EmptyState, ErrorState, PageHeader, Skeleton, StatusPill } from "../../../../components/ui/display";
import { useListingStatusAction, useMyListings } from "../../../../hooks/useListings";
import { errorCode } from "../../../../lib/api";
import { isFeatured, isSale } from "../../../../lib/marketplace";
import type { Listing } from "../../../../lib/types";

function Actions({ listing }: { listing: Listing }) {
  const action = useListingStatusAction();
  const [confirm, setConfirm] = useState<null | "archive" | "delete" | "sold">(null);
  const [dialog, setDialog] = useState<null | "fee" | "promote">(null);
  const sale = isSale(listing);
  // A sale that needs paying for opens checkout instead of failing.
  const publish = () => {
    if (listing.listingFeeRequired) return setDialog("fee");
    action.mutate({ id: listing.id, action: "publish" }, { onError: (error) => errorCode(error) === "LISTING_FEE_REQUIRED" && setDialog("fee") });
  };
  const item = "flex cursor-pointer items-center rounded-[6px] px-2.5 py-2 text-sm text-ink outline-none data-[highlighted]:bg-surface-2";
  return (
    <>
      <DropdownMenu.Root>
        <DropdownMenu.Trigger className="grid size-9 place-items-center rounded-control text-muted hover:bg-surface-2" aria-label={`Actions for ${listing.property.title}`}>
          <MoreHorizontal className="size-5" />
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content align="end" sideOffset={4} className="z-50 w-52 rounded-card border border-line bg-surface p-1.5 shadow-3">
            <DropdownMenu.Item asChild className={item}>
              <Link href={`/landlord/listings/${listing.id}/edit`}>Edit details and photos</Link>
            </DropdownMenu.Item>
            <DropdownMenu.Item asChild className={item}>
              <Link href={`/listings/${listing.id}`}>Preview as {sale ? "a buyer" : "a tenant"}</Link>
            </DropdownMenu.Item>
            {listing.status === "ACTIVE" && (
              <DropdownMenu.Item className={item} onSelect={() => setDialog("promote")}>
                Feature this listing
              </DropdownMenu.Item>
            )}
            {sale && listing.status === "ACTIVE" && (
              <DropdownMenu.Item className={item} onSelect={() => setDialog("fee")}>
                Extend for another period
              </DropdownMenu.Item>
            )}
            {sale && ["ACTIVE", "ARCHIVED", "EXPIRED"].includes(listing.status) && (
              <DropdownMenu.Item className={item} onSelect={() => setConfirm("sold")}>
                Mark as sold
              </DropdownMenu.Item>
            )}
            {listing.status === "ACTIVE" && (
              <DropdownMenu.Item className={item} onSelect={() => setConfirm("archive")}>
                Take off the market
              </DropdownMenu.Item>
            )}
            {(listing.status === "ARCHIVED" || listing.status === "EXPIRED") && (
              <DropdownMenu.Item className={item} onSelect={publish}>
                {listing.listingFeeRequired ? "Renew and publish" : "Publish again"}
              </DropdownMenu.Item>
            )}
            {listing.status === "DRAFT" && (
              <DropdownMenu.Item className={`${item} text-bad`} onSelect={() => setConfirm("delete")}>
                Delete draft
              </DropdownMenu.Item>
            )}
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
      {confirm && (
        <ConfirmDialog
          open
          onOpenChange={(v) => !v && setConfirm(null)}
          title={confirm === "archive" ? "Take this listing off the market?" : confirm === "sold" ? "Mark this as sold?" : "Delete this draft?"}
          description={
            confirm === "archive"
              ? "It disappears from search and open conversations are closed. You can publish it again later."
              : confirm === "sold"
                ? "Buyers will see it as sold and open conversations are closed. This can't be undone."
                : "The draft and its photos will be deleted."
          }
          confirmLabel={confirm === "archive" ? "Take off market" : confirm === "sold" ? "Mark as sold" : "Delete draft"}
          tone={confirm === "sold" ? "primary" : "danger"}
          isLoading={action.isPending}
          onConfirm={() => action.mutate({ id: listing.id, action: confirm }, { onSettled: () => setConfirm(null) })}
        />
      )}
      <ListingFeeDialog listing={listing} open={dialog === "fee"} onOpenChange={(v) => setDialog(v ? "fee" : null)} />
      <PromoteDialog listing={listing} open={dialog === "promote"} onOpenChange={(v) => setDialog(v ? "promote" : null)} />
    </>
  );
}

export default function LandlordListingsPage() {
  const { data, isPending, isError, refetch } = useMyListings();
  return (
    <>
      <PageHeader
        title="Listings"
        description="Everything you've listed for rent or sale, in every status."
        actions={
          <Button asChild>
            <Link href="/landlord/listings/new">
              <Plus className="size-4" aria-hidden /> New listing
            </Link>
          </Button>
        }
      />
      {isPending ? (
        <Skeleton className="h-64 w-full" />
      ) : isError ? (
        <ErrorState message="We couldn't load your listings." onRetry={() => refetch()} />
      ) : data.length === 0 ? (
        <EmptyState
          icon={<Building2 className="size-5" />}
          title="No listings yet"
          description="Rentals are free to list, and so is your first sale. Tenants and buyers message you directly."
          action={
            <Button asChild>
              <Link href="/landlord/listings/new">Create a listing</Link>
            </Button>
          }
        />
      ) : (
        <ul className="grid gap-3">
          {data.map((l) => {
            const cover = l.property.photos.find((p) => p.isCover) ?? l.property.photos[0];
            return (
              <li key={l.id} className="flex items-center gap-4 rounded-card border border-line bg-surface p-3 sm:p-4">
                <Link href={`/landlord/listings/${l.id}/edit`} className="relative h-16 w-24 shrink-0 overflow-hidden rounded-control bg-surface-2 sm:h-20 sm:w-28">
                  {cover && <Image src={cover.url} alt="" fill sizes="112px" className="object-cover" />}
                </Link>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link href={`/landlord/listings/${l.id}/edit`} className="truncate font-semibold text-ink hover:text-navy">
                      {l.property.title}
                    </Link>
                    <StatusPill kind="listing" status={l.status} dealType={l.dealType} />
                    {isSale(l) && <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[11px] font-semibold text-muted">For sale</span>}
                    {isFeatured(l) && <span className="rounded-full bg-brass px-2 py-0.5 text-[11px] font-semibold text-on-brass">Featured</span>}
                  </div>
                  <p className="text-[13px] text-muted">
                    {l.property.neighbourhood}, {l.property.state} · updated {formatRelativeDate(l.updatedAt)}
                  </p>
                  <p className="mt-1 flex flex-wrap gap-x-4 text-[13px] text-ink-2">
                    <span className="tnum font-semibold text-ink">{formatListingPrice(l)}</span>
                    <span className="inline-flex items-center gap-1">
                      <Eye className="size-3.5" aria-hidden /> {l.viewCount} views
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <MessageSquare className="size-3.5" aria-hidden /> {l.openInquiries ?? 0} open
                    </span>
                    {isSale(l) && l.expiresAt && l.status === "ACTIVE" && <span>Live until {formatDate(l.expiresAt)}</span>}
                    {isFeatured(l) && l.promotedUntil && <span>Featured until {formatDate(l.promotedUntil)}</span>}
                  </p>
                  {l.status === "PENDING_REVIEW" && (
                    <p className="mt-1 text-[13px] text-warn">
                      Lettr is checking this listing
                      {l.moderationFlags.length > 0 && `: ${l.moderationFlags.map((flag) => MODERATION_FLAG_LABELS[flag] ?? flag).join(", ").toLowerCase()}`}. We&apos;ll
                      let you know when it&apos;s live.
                    </p>
                  )}
                  {l.listingFeeRequired && ["DRAFT", "ARCHIVED", "EXPIRED"].includes(l.status) && (
                    <p className="mt-1 text-[13px] text-muted">Publishing needs the sale listing fee.</p>
                  )}
                </div>
                <Actions listing={l} />
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
