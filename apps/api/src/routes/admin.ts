// Base: /api/admin — every route requires an ADMIN account.

import {
  AddPartnerMemberSchema,
  AssignVerificationSchema,
  CancelVerificationSchema,
  CreatePartnerSchema,
  PurchaseQuerySchema,
  ReviewVerificationReportSchema,
  UpdatePartnerSchema,
  VerificationRequestQuerySchema,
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
import * as verification from "../controllers/verification.controller.js";
import * as purchases from "../controllers/purchases.controller.js";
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

// Paid verification requests and partner firms (Stage C)
router.get("/verification-requests", validate({ query: VerificationRequestQuerySchema }), verification.adminList);
router.get("/verification-requests/:id", verification.adminGet);
router.get("/verification-requests/:id/report-file", verification.reportFile);
router.patch("/verification-requests/:id/assign", validate({ body: AssignVerificationSchema }), verification.assign);
router.patch("/verification-requests/:id/review", validate({ body: ReviewVerificationReportSchema }), verification.review);
router.patch("/verification-requests/:id/cancel", validate({ body: CancelVerificationSchema }), verification.cancel);
router.get("/partners", verification.listPartners);
router.post("/partners", validate({ body: CreatePartnerSchema }), verification.createPartner);
router.patch("/partners/:id", validate({ body: UpdatePartnerSchema }), verification.updatePartner);
router.post("/partners/:id/members", validate({ body: AddPartnerMemberSchema }), verification.addMember);
router.post("/partners/:id/members/:userId/invite", verification.resendInvite);
router.patch("/partners/:id/members/:userId/deactivate", verification.deactivateMember);

// Purchase workflows (Stage D, research only; 404 unless enabled). Cancelling uses POST /api/purchases/:id/cancel.
router.get("/purchases", purchases.requireEnabled, validate({ query: PurchaseQuerySchema }), purchases.adminList);

export default router;
