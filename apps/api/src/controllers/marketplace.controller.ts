// HTTP handlers for /api/marketplace, listing reports, and the admin marketplace tools.

import type { Request, Response } from "express";
import * as marketplace from "../services/marketplacePayments.service.js";
import * as reports from "../services/reports.service.js";
import * as checks from "../services/verificationChecks.service.js";

const ok = (res: Response, data: unknown, status = 200) => res.status(status).json({ success: true, data });
const param = (req: Request, name: string) => String(req.params[name]);
type ListQuery = { status?: string; page: number; limit: number };

export function pricing(_req: Request, res: Response) {
  ok(res, marketplace.getPricing());
}

export async function initiatePayment(req: Request, res: Response) {
  ok(res, await marketplace.initiate(req.body, req.user!.id), 201);
}

export async function myPayments(req: Request, res: Response) {
  ok(res, await marketplace.getMine(req.user!.id));
}

export async function getPayment(req: Request, res: Response) {
  ok(res, await marketplace.getByReference(param(req, "reference"), req.user!.id, req.user!.role));
}

export async function verifyPayment(req: Request, res: Response) {
  ok(res, await marketplace.verify(param(req, "reference"), req.user!.id, req.user!.role));
}

export async function simulateSuccess(req: Request, res: Response) {
  ok(res, await marketplace.simulateSuccess(param(req, "reference"), req.user!.id));
}

export async function reportListing(req: Request, res: Response) {
  ok(res, await reports.reportListing(param(req, "id"), req.user!.id, req.body), 201);
}

// ── Admin ──────────────────────────────────────────────────────────────────

export async function listReports(req: Request, res: Response) {
  ok(res, await reports.listReports(req.query as unknown as ListQuery));
}

export async function resolveReport(req: Request, res: Response) {
  ok(res, await reports.resolveReport(param(req, "id"), req.user!.id, req.body));
}

export async function listChecks(req: Request, res: Response) {
  ok(res, await checks.listChecks(req.query as unknown as ListQuery));
}

export async function createCheck(req: Request, res: Response) {
  ok(res, await checks.createCheck(req.user!.id, req.body), 201);
}

export async function updateCheck(req: Request, res: Response) {
  ok(res, await checks.updateCheck(param(req, "id"), req.user!.id, req.body));
}

export async function markRefunded(req: Request, res: Response) {
  ok(res, await marketplace.markRefunded(param(req, "id"), req.user!.id, req.body.note));
}
