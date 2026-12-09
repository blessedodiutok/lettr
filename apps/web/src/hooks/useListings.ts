"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, errorCode, errorMessage } from "../lib/api";
import { demoPlaceholderFile, IS_DEMO } from "../lib/demo";
import type { Listing, MarketplaceCheckout, MarketplacePayment, MarketplacePricing, Paginated, Photo } from "../lib/types";
import { useAuthStore } from "../stores/authStore";
import { toast } from "../stores/toastStore";

export interface ListingFilters {
  /** RENT (default) or SALE. */
  dealType?: string;
  /** homes or land. */
  category?: string;
  minPrice?: string;
  maxPrice?: string;
  minSize?: string;
  maxSize?: string;
  titleType?: string;
  landUse?: string;
  listerType?: string;
  verifiedOnly?: string;
  q?: string;
  state?: string;
  propertyType?: string;
  minRent?: string;
  maxRent?: string;
  bedrooms?: string;
  isFurnished?: string;
  isServiced?: string;
  sortBy?: string;
  page?: string;
}

export const FILTER_KEYS: Array<keyof ListingFilters> = [
  "dealType",
  "category",
  "q",
  "state",
  "propertyType",
  "minRent",
  "maxRent",
  "minPrice",
  "maxPrice",
  "minSize",
  "maxSize",
  "bedrooms",
  "isFurnished",
  "isServiced",
  "titleType",
  "landUse",
  "listerType",
  "verifiedOnly",
  "sortBy",
  "page",
];

export function toQueryString(filters: ListingFilters, extra: Record<string, string> = {}) {
  const params = new URLSearchParams();
  for (const key of FILTER_KEYS) {
    const value = filters[key];
    if (value) params.set(key, value);
  }
  for (const [key, value] of Object.entries(extra)) params.set(key, value);
  return params.toString();
}

export function useListingSearch(filters: ListingFilters, limit = 18) {
  const ready = useAuthStore((s) => s.status !== "loading");
  return useQuery({
    queryKey: ["listings", filters, limit],
    queryFn: () => api<Paginated<Listing> & { listings: Listing[] }>("get", `/api/listings?${toQueryString(filters, { limit: String(limit) })}`),
    placeholderData: keepPreviousData,
    // Wait for the session so saved hearts are correct on first paint.
    enabled: ready,
  });
}

export function useListing(id: string, initialData?: Listing) {
  const status = useAuthStore((s) => s.status);
  return useQuery({
    queryKey: ["listing", id],
    queryFn: () => api<Listing>("get", `/api/listings/${id}`),
    initialData,
    // Server-rendered data has no session (saved state), so refetch once signed in.
    initialDataUpdatedAt: 0,
    enabled: Boolean(id) && status !== "loading",
  });
}

export function useSavedListings() {
  return useQuery({
    queryKey: ["saved-listings"],
    queryFn: () => api<Array<{ savedAt: string; listing: Listing }>>("get", "/api/listings/tenant/saved"),
  });
}

export function useToggleSave() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ listingId, saved }: { listingId: string; saved: boolean }) =>
      api(saved ? "delete" : "post", `/api/listings/${listingId}/save`),
    onSuccess: (_data, { saved }) => {
      toast.success(saved ? "Removed from saved homes" : "Saved — find it under Saved homes");
      queryClient.invalidateQueries({ queryKey: ["listings"] });
      queryClient.invalidateQueries({ queryKey: ["listing"] });
      queryClient.invalidateQueries({ queryKey: ["saved-listings"] });
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
}

// ── Landlord ───────────────────────────────────────────────────────────────

export function useMyListings() {
  return useQuery({ queryKey: ["my-listings"], queryFn: () => api<Listing[]>("get", "/api/listings/landlord/mine") });
}

export function useMyListing(id: string) {
  return useQuery({ queryKey: ["my-listing", id], queryFn: () => api<Listing>("get", `/api/listings/landlord/mine/${id}`), enabled: Boolean(id) });
}

function useInvalidateMine() {
  const queryClient = useQueryClient();
  return () => {
    queryClient.invalidateQueries({ queryKey: ["my-listings"] });
    queryClient.invalidateQueries({ queryKey: ["my-listing"] });
    queryClient.invalidateQueries({ queryKey: ["listing"] });
  };
}

export function useCreateListing() {
  const invalidate = useInvalidateMine();
  return useMutation({
    mutationFn: (body: unknown) => api<Listing>("post", "/api/listings", body),
    onSuccess: invalidate,
  });
}

export function useUpdateListing(id: string) {
  const invalidate = useInvalidateMine();
  return useMutation({
    mutationFn: (body: unknown) => api<Listing>("put", `/api/listings/${id}`, body),
    onSuccess: invalidate,
  });
}

export function useListingStatusAction() {
  const invalidate = useInvalidateMine();
  return useMutation({
    mutationFn: ({ id, action }: { id: string; action: "publish" | "archive" | "delete" | "sold" }) =>
      action === "delete" ? api("delete", `/api/listings/${id}`) : api<Listing>("patch", `/api/listings/${id}/${action}`),
    onSuccess: (data, { action }) => {
      const held = action === "publish" && (data as Listing | undefined)?.status === "PENDING_REVIEW";
      toast.success(
        held
          ? "Sent for a quick review. We'll let you know when it's live."
          : { publish: "Your listing is live", archive: "Listing taken off the market", delete: "Draft deleted", sold: "Marked as sold" }[action],
      );
      invalidate();
    },
    // A sale that needs the listing fee is handled by the caller, which offers checkout.
    onError: (error) => {
      if (errorCode(error) !== "LISTING_FEE_REQUIRED") toast.error(errorMessage(error));
    },
  });
}

export function useUploadPhotos(propertyId: string) {
  const invalidate = useInvalidateMine();
  return useMutation({
    mutationFn: async ({ files, onProgress }: { files: File[]; onProgress?: (percent: number) => void }) => {
      const form = new FormData();
      files.forEach((file) => form.append("photos", IS_DEMO ? demoPlaceholderFile() : file));
      return api<Photo[]>("post", `/api/uploads/photos/${propertyId}`, form, {
        onUploadProgress: (event) => event.total && onProgress?.(Math.round((event.loaded / event.total) * 100)),
        timeout: 120_000,
      });
    },
    onSuccess: invalidate,
  });
}

export function useReorderPhotos(propertyId: string) {
  const invalidate = useInvalidateMine();
  return useMutation({
    mutationFn: (photoIds: string[]) => api<Photo[]>("put", `/api/uploads/photos/${propertyId}/order`, { photoIds }),
    onSuccess: invalidate,
    onError: (error) => toast.error(errorMessage(error)),
  });
}

export function useDeletePhoto() {
  const invalidate = useInvalidateMine();
  return useMutation({
    mutationFn: (photoId: string) => api<Photo[]>("delete", `/api/uploads/photos/item/${photoId}`),
    onSuccess: invalidate,
    onError: (error) => toast.error(errorMessage(error)),
  });
}

// ── Reports ────────────────────────────────────────────────────────────────

export function useReportListing(listingId: string) {
  return useMutation({
    mutationFn: (body: { reason: string; details?: string }) => api("post", `/api/listings/${listingId}/report`, body),
    onSuccess: () => toast.success("Thanks. Lettr will look into it."),
    onError: (error) => toast.error(errorMessage(error)),
  });
}

// ── Marketplace payments: listing fees and promotions ──────────────────────

export function useMarketplacePricing() {
  return useQuery({ queryKey: ["marketplace-pricing"], queryFn: () => api<MarketplacePricing>("get", "/api/marketplace/pricing"), staleTime: 60 * 60 * 1000 });
}

/** Starts a Paystack checkout (or the local simulation) and sends the browser there. */
export function useStartMarketplaceCheckout() {
  return useMutation({
    mutationFn: (body: { purpose: "LISTING_FEE" | "PROMOTION"; listingId: string; plan?: string }) =>
      api<MarketplaceCheckout>("post", "/api/marketplace/payments", body),
    onSuccess: (checkout) => window.location.assign(checkout.authorizationUrl),
    onError: (error) => toast.error(errorMessage(error)),
  });
}

export function useMarketplacePayment(reference: string, options: { verify?: boolean } = {}) {
  return useQuery({
    queryKey: ["marketplace-payment", reference, options.verify],
    queryFn: () =>
      api<MarketplacePayment>(options.verify ? "post" : "get", `/api/marketplace/payments/${encodeURIComponent(reference)}${options.verify ? "/verify" : ""}`),
    enabled: Boolean(reference),
    // Paystack's webhook can land a moment after the redirect; check again briefly.
    refetchInterval: (query) => (query.state.data?.status === "PENDING" ? 3000 : false),
  });
}

export function useSimulateMarketplacePayment(reference: string) {
  const invalidate = useInvalidateMine();
  return useMutation({
    mutationFn: () => api<MarketplacePayment>("post", `/api/marketplace/payments/${encodeURIComponent(reference)}/simulate-success`),
    onSuccess: invalidate,
    onError: (error) => toast.error(errorMessage(error)),
  });
}

export function useMyMarketplacePayments() {
  return useQuery({ queryKey: ["my-marketplace-payments"], queryFn: () => api<MarketplacePayment[]>("get", "/api/marketplace/payments") });
}
