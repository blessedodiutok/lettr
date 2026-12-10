// HTTP handlers for paid verification (Stage C): /api/verification for buyers and listers,
// /api/partner for partner firms, and the admin queue and partner management.

import type { Request, Response } from "express";
import { DEMO_DOCUMENT_SVG } from "../demo/samplePhotos.js";
import { createError } from "../middleware/errorHandler.js";
import * as partners from "../services/partners.service.js";
import * as verification from "../services/verificationRequests.service.js";

const ok = (res: Response, data: unknown, status = 200) => res.status(status).json({ success: true, data });
const param = (req: Request, name: string) => String(req.params[name]);
const actor = (req: Request) => ({ id: req.user!.id, role: req.user!.role });

async function sendReportFile(req: Request, res: Response) {
  const access = await verification.reportFileAccess(param(req, "id"), actor(req));
  res.setHeader("Cache-Control", "no-store");
  if (access.kind === "url") res.redirect(access.url);
  else if (access.kind === "demo") res.type("image/svg+xml").send(DEMO_DOCUMENT_SVG);
  else res.sendFile(access.filePath);
}

// ── Buyers and listers ─────────────────────────────────────────────────────

export async function options(req: Request, res: Response) {
  ok(res, await verification.optionsFor(param(req, "listingId"), actor(req)));
}

export async function create(req: Request, res: Response) {
  ok(res, await verification.createRequest(req.body, actor(req)), 201);
}

export async function mine(req: Request, res: Response) {
  ok(res, await verification.listMine(req.user!.id));
}

export async function getMine(req: Request, res: Response) {
  ok(res, await verification.getMine(param(req, "id"), actor(req)));
}

export const reportFile = sendReportFile;

// ── Partner portal ─────────────────────────────────────────────────────────

export async function partnerQueue(req: Request, res: Response) {
  ok(res, await verification.partnerQueue(actor(req), req.query as { status?: never }));
}

export async function partnerGet(req: Request, res: Response) {
  ok(res, await verification.partnerGet(param(req, "id"), actor(req)));
}

export async function partnerStart(req: Request, res: Response) {
  ok(res, await verification.start(param(req, "id"), actor(req)));
}

export async function partnerRegistrySearch(req: Request, res: Response) {
  ok(res, await verification.registrySearch(param(req, "id"), actor(req)));
}

export async function partnerUploadFile(req: Request, res: Response) {
  if (!req.file) throw createError("Attach the signed report (PDF or image).", 400);
  ok(res, await verification.uploadReportFile(param(req, "id"), actor(req), req.file));
}

export async function partnerSubmit(req: Request, res: Response) {
  ok(res, await verification.submitReport(param(req, "id"), actor(req), req.body));
}

// ── Admin ──────────────────────────────────────────────────────────────────

export async function adminList(req: Request, res: Response) {
  ok(res, await verification.adminList(req.query as unknown as Parameters<typeof verification.adminList>[0]));
}

export async function adminGet(req: Request, res: Response) {
  ok(res, await verification.adminGet(param(req, "id"), actor(req)));
}

export async function assign(req: Request, res: Response) {
  ok(res, await verification.assign(param(req, "id"), req.body.partnerId, req.user!.id));
}

export async function review(req: Request, res: Response) {
  ok(res, await verification.review(param(req, "id"), req.user!.id, req.body));
}

export async function cancel(req: Request, res: Response) {
  ok(res, await verification.cancel(param(req, "id"), req.user!.id, req.body.reason));
}

export async function listPartners(req: Request, res: Response) {
  ok(res, await partners.listPartners({ kind: req.query.kind as never, activeOnly: req.query.active === "true" }));
}

export async function createPartner(req: Request, res: Response) {
  ok(res, await partners.createPartner(req.body, req.user!.id), 201);
}

export async function updatePartner(req: Request, res: Response) {
  ok(res, await partners.updatePartner(param(req, "id"), req.body, req.user!.id));
}

export async function addMember(req: Request, res: Response) {
  ok(res, await partners.addMember(param(req, "id"), req.body, req.user!.id), 201);
}

export async function resendInvite(req: Request, res: Response) {
  ok(res, await partners.resendInvite(param(req, "id"), param(req, "userId")));
}

export async function deactivateMember(req: Request, res: Response) {
  ok(res, await partners.deactivateMember(param(req, "id"), param(req, "userId"), req.user!.id));
}
