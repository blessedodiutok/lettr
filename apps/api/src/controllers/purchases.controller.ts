// HTTP handlers for purchase workflows (Stage D, research only). Mounted only when
// PURCHASE_WORKFLOWS_ENABLED is true; otherwise every route answers 404.

import type { NextFunction, Request, Response } from "express";
import { purchasesEnabled } from "../config/env.js";
import * as purchases from "../services/purchases.service.js";

const ok = (res: Response, data: unknown, status = 200) => res.status(status).json({ success: true, data });
const param = (req: Request, name: string) => String(req.params[name]);
const actor = (req: Request) => ({ id: req.user!.id, role: req.user!.role });

/** Hides the whole feature when it's switched off. */
export function requireEnabled(_req: Request, res: Response, next: NextFunction) {
  if (!purchasesEnabled) {
    res.status(404).json({ success: false, error: "Not found" });
    return;
  }
  next();
}

export async function makeOffer(req: Request, res: Response) {
  ok(res, await purchases.makeOffer(req.body, actor(req)), 201);
}

export async function respond(req: Request, res: Response) {
  ok(res, await purchases.respondToOffer(param(req, "id"), actor(req), req.body));
}

export async function mine(req: Request, res: Response) {
  ok(res, await purchases.listMine(actor(req)));
}

export async function get(req: Request, res: Response) {
  ok(res, await purchases.getTransaction(param(req, "id"), actor(req)));
}

export async function funding(req: Request, res: Response) {
  ok(res, await purchases.fundingInstructions(param(req, "id"), param(req, "milestoneId"), actor(req)));
}

export async function simulateFunding(req: Request, res: Response) {
  ok(res, await purchases.simulateFunding(param(req, "id"), param(req, "milestoneId"), actor(req)));
}

export async function requestRelease(req: Request, res: Response) {
  ok(res, await purchases.requestRelease(param(req, "id"), param(req, "milestoneId"), actor(req)));
}

export async function approveRelease(req: Request, res: Response) {
  ok(res, await purchases.approveRelease(param(req, "id"), param(req, "milestoneId"), actor(req)));
}

export async function cancel(req: Request, res: Response) {
  ok(res, await purchases.cancel(param(req, "id"), actor(req), req.body.reason));
}

export async function prequalify(req: Request, res: Response) {
  ok(res, await purchases.prequalifyMortgage(param(req, "id"), actor(req)));
}

export async function escrowWebhook(req: Request, res: Response) {
  const signature = String(req.headers["x-escrow-signature"] ?? "");
  ok(res, await purchases.handleEscrowWebhook(req.body as Buffer, signature));
}

export async function adminList(req: Request, res: Response) {
  ok(res, await purchases.adminList(req.query as unknown as Parameters<typeof purchases.adminList>[0]));
}
