"use client";

// Purchases (Stage D, research preview): offers, then staged payments held by an escrow
// partner. Lettr never holds purchase money; every call here is to the API, which
// instructs the escrow partner.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, errorMessage } from "../lib/api";
import type { MyPurchases, PurchaseDetail, PurchaseFinancing, PurchaseOffer, PurchasePlanKey, PurchaseTransaction } from "../lib/types";
import { toast } from "../stores/toastStore";

export function useMyPurchases(enabled = true) {
  return useQuery({ queryKey: ["purchases", "mine"], queryFn: () => api<MyPurchases>("get", "/api/purchases"), enabled });
}

export function usePurchase(id: string) {
  return useQuery({ queryKey: ["purchases", id], queryFn: () => api<PurchaseDetail>("get", `/api/purchases/${id}`), enabled: Boolean(id) });
}

export function useMakeOffer() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: { listingId: string; amount: number; financing: PurchaseFinancing; message?: string }) => api<PurchaseOffer>("post", "/api/purchases/offers", body),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["purchases"] });
      toast.success("Offer sent to the seller");
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
}

export type OfferResponse = { action: "ACCEPT" | "REJECT" | "COUNTER" | "WITHDRAW"; counterAmount?: number; plan?: PurchasePlanKey };

export function useRespondToOffer() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: OfferResponse & { id: string }) => api<PurchaseOffer | PurchaseTransaction>("patch", `/api/purchases/offers/${id}`, body),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["purchases"] }),
    onError: (error) => toast.error(errorMessage(error)),
  });
}

type PurchaseAction =
  | { kind: "simulate-funding" | "request-release" | "approve-release"; milestoneId: string }
  | { kind: "cancel"; reason: string }
  | { kind: "prequalify" };

const DONE: Record<PurchaseAction["kind"], string> = {
  "simulate-funding": "Payment confirmed by the escrow partner (simulated)",
  "request-release": "Release requested. The buyer has been asked to approve it.",
  "approve-release": "Release approved. The escrow partner pays the seller.",
  cancel: "Purchase cancelled. Anything held in escrow goes back to the buyer.",
  prequalify: "Mortgage pre-qualification checked",
};

export function usePurchaseAction(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (action: PurchaseAction) => {
      if (action.kind === "cancel") return api<PurchaseDetail>("post", `/api/purchases/${id}/cancel`, { reason: action.reason });
      if (action.kind === "prequalify") return api<PurchaseDetail>("post", `/api/purchases/${id}/mortgage/prequalify`, {});
      return api<PurchaseDetail>("post", `/api/purchases/${id}/milestones/${action.milestoneId}/${action.kind}`, {});
    },
    onSuccess: (detail, action) => {
      queryClient.setQueryData(["purchases", id], detail);
      queryClient.invalidateQueries({ queryKey: ["purchases", "mine"] });
      toast.success(DONE[action.kind]);
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
}
