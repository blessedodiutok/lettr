// Base: /api/admin — every route requires an ADMIN account.

import {
  AdminListingQuerySchema,
  AdminListQuerySchema,
  ModerateListingSchema,
  ModerateUserSchema,
  ResolveDisputeSchema,
  MarkRefundedSchema,
  ResolveReportSchema,
  ReviewVerificationSchema,
  UpdateVerificationCheckSchema,
  VerificationCheckSchema,
} from "@lettr/zod-schemas";
import { Router } from "express";
import * as controller from "../controllers/admin.controller.js";
import * as marketplace from "../controllers/marketplace.controller.js";
import { authenticate } from "../middleware/auth.js";
import { requireRole } from "../middleware/roles.js";
import { validate } from "../middleware/validate.js";

const router: Router = Router();
router.use(authenticate, requireRole("ADMIN"));
const list = validate({ query: AdminListQuerySchema });

router.get("/overview", controller.overview);
router.get("/verifications", controller.verificationQueue);
router.get("/verifications/:id/document", controller.verificationDocument);
router.patch("/verifications/:id", validate({ body: ReviewVerificationSchema }), controller.reviewVerification);
router.get("/users", list, controller.users);
router.patch("/users/:id", validate({ body: ModerateUserSchema }), controller.moderateUser);
router.get("/listings", validate({ query: AdminListingQuerySchema }), controller.listings);
router.patch("/listings/:id", validate({ body: ModerateListingSchema }), controller.moderateListing);
router.get("/disputes", controller.disputes);
router.patch("/disputes/:id", validate({ body: ResolveDisputeSchema }), controller.resolveDispute);
router.get("/payments", list, controller.payments);
router.get("/audit-log", list, controller.auditLog);

// Marketplace (Stage B)
router.get("/reports", list, marketplace.listReports);
router.patch("/reports/:id", validate({ body: ResolveReportSchema }), marketplace.resolveReport);
router.get("/marketplace-payments", list, controller.marketplacePayments);
router.patch("/marketplace-payments/:id/refunded", validate({ body: MarkRefundedSchema }), marketplace.markRefunded);
router.get("/checks", list, marketplace.listChecks);
router.post("/checks", validate({ body: VerificationCheckSchema }), marketplace.createCheck);
router.patch("/checks/:id", validate({ body: UpdateVerificationCheckSchema }), marketplace.updateCheck);

export default router;
