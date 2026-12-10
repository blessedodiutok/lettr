// Base: /api/purchases — offers, reservations and staged payments held by an escrow
// partner (Stage D, research only). Every route is 404 unless PURCHASE_WORKFLOWS_ENABLED.
// The escrow partner's webhook is mounted in app.ts, before the JSON parser.

import { CancelPurchaseSchema, CreatePurchaseOfferSchema, RespondPurchaseOfferSchema } from "@lettr/zod-schemas";
import { Router } from "express";
import * as controller from "../controllers/purchases.controller.js";
import { authenticate } from "../middleware/auth.js";
import { requireRole } from "../middleware/roles.js";
import { validate } from "../middleware/validate.js";

const router: Router = Router();
router.use(controller.requireEnabled, authenticate, requireRole("TENANT", "LANDLORD", "ADMIN"));

router.get("/", controller.mine);
router.post("/offers", validate({ body: CreatePurchaseOfferSchema }), controller.makeOffer);
router.patch("/offers/:id", validate({ body: RespondPurchaseOfferSchema }), controller.respond);
router.get("/:id", controller.get);
router.post("/:id/cancel", validate({ body: CancelPurchaseSchema }), controller.cancel);
router.post("/:id/mortgage/prequalify", controller.prequalify);
router.get("/:id/milestones/:milestoneId/funding", controller.funding);
router.post("/:id/milestones/:milestoneId/simulate-funding", controller.simulateFunding);
router.post("/:id/milestones/:milestoneId/request-release", controller.requestRelease);
router.post("/:id/milestones/:milestoneId/approve-release", controller.approveRelease);

export default router;
