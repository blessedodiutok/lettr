// Base: /api/partner — the partner portal. Staff of a verification partner firm see and
// work on the requests assigned to their firm, and nothing else.

import { SubmitVerificationReportSchema, VerificationRequestQuerySchema } from "@lettr/zod-schemas";
import { Router } from "express";
import * as controller from "../controllers/verification.controller.js";
import { authenticate } from "../middleware/auth.js";
import { requireRole } from "../middleware/roles.js";
import { uploadDocument } from "../middleware/upload.js";
import { validate } from "../middleware/validate.js";

const router: Router = Router();
router.use(authenticate, requireRole("PARTNER"));

router.get("/requests", validate({ query: VerificationRequestQuerySchema }), controller.partnerQueue);
router.get("/requests/:id", controller.partnerGet);
router.post("/requests/:id/start", controller.partnerStart);
router.post("/requests/:id/registry-search", controller.partnerRegistrySearch);
router.post("/requests/:id/report-file", uploadDocument.single("file"), controller.partnerUploadFile);
router.get("/requests/:id/report-file", controller.reportFile);
router.post("/requests/:id/report", validate({ body: SubmitVerificationReportSchema }), controller.partnerSubmit);

export default router;
