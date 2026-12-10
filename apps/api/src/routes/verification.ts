// Base: /api/verification — buyers and listers order paid title, survey and site checks
// on homes and land for sale, and read the reports. Payment goes through /api/marketplace.

import { CreateVerificationRequestSchema } from "@lettr/zod-schemas";
import { Router } from "express";
import * as controller from "../controllers/verification.controller.js";
import { authenticate } from "../middleware/auth.js";
import { requireRole } from "../middleware/roles.js";
import { validate } from "../middleware/validate.js";

const router: Router = Router();
router.use(authenticate, requireRole("TENANT", "LANDLORD"));

router.get("/listings/:listingId/options", controller.options);
router.post("/requests", validate({ body: CreateVerificationRequestSchema }), controller.create);
router.get("/requests", controller.mine);
router.get("/requests/:id", controller.getMine);
router.get("/requests/:id/report-file", controller.reportFile);

export default router;
