"use client";

// Paid verification (Stage C): ordering and reading reports, the partner portal, and
// opening private report files (fetched with the signed-in user's token, not linked).

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, errorMessage, http } from "../lib/api";
import type { PartnerRequestDetail, VerificationCheckout, VerificationDetail, VerificationOptions, VerificationPackage, VerificationSummary } from "../lib/types";
import { toast } from "../stores/toastStore";

export function useVerificationOptions(listingId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: ["verification", "options", listingId],
    queryFn: () => api<VerificationOptions>("get", `/api/verification/listings/${listingId}/options`),
    enabled: Boolean(listingId) && enabled,
  });
}

/** Creates the request and sends the browser to Paystack (or the local simulator). */
export function useOrderVerification() {
  return useMutation({
    mutationFn: (body: { listingId: string; package: VerificationPackage; notes?: string }) => api<VerificationCheckout>("post", "/api/verification/requests", body),
    onSuccess: (checkout) => {
      window.location.href = checkout.authorizationUrl;
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
}

export function useMyVerifications() {
  return useQuery({ queryKey: ["verification", "mine"], queryFn: () => api<VerificationSummary[]>("get", "/api/verification/requests") });
}

export function useMyVerification(id: string) {
  return useQuery({ queryKey: ["verification", "mine", id], queryFn: () => api<VerificationDetail>("get", `/api/verification/requests/${id}`), enabled: Boolean(id) });
}

export async function openReportFile(path: string) {
  const viewer = window.open("", "_blank");
  try {
    const response = await http.get(path, { responseType: "blob" });
    const url = URL.createObjectURL(response.data as Blob);
    if (viewer) viewer.location.href = url;
    else window.location.href = url;
  } catch (error) {
    viewer?.close();
    toast.error(errorMessage(error, "We couldn't open the report."));
  }
}

// ── Partner portal ─────────────────────────────────────────────────────────

export function usePartnerQueue(status?: string) {
  return useQuery({
    queryKey: ["partner", "queue", status ?? "all"],
    queryFn: () =>
      api<{ partner: { id: string; name: string }; items: VerificationSummary[] }>("get", `/api/partner/requests${status ? `?status=${status}` : ""}`),
  });
}

export function usePartnerRequest(id: string) {
  return useQuery({ queryKey: ["partner", "request", id], queryFn: () => api<PartnerRequestDetail>("get", `/api/partner/requests/${id}`), enabled: Boolean(id) });
}

export function usePartnerAction(id: string, done: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ action, body }: { action: "start" | "report" | "registry-search"; body?: unknown }) => api<unknown>("post", `/api/partner/requests/${id}/${action}`, body ?? {}),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["partner"] });
      toast.success(done);
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
}

export function useUploadReportFile(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (file: File) => {
      const form = new FormData();
      form.append("file", file);
      return api<{ hasFile: boolean }>("post", `/api/partner/requests/${id}/report-file`, form);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["partner", "request", id] });
      toast.success("Report file uploaded");
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
}
