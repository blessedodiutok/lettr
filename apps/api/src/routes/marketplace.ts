// Base: /api/marketplace — what listers pay Lettr: listing fees and promotions.
// Rent is separate (/api/payments) and stays in escrow.

import { InitiateMarketplacePaymentSchema } from "@lettr/zod-schemas";
import { Router } from "express";
import * as controller from "../controllers/marketplace.controller.js";
import { authenticate } from "../middleware/auth.js";
import { requireRole } from "../middleware/roles.js";
import { validate } from "../middleware/validate.js";

const router: Router = Router();

router.get("/pricing", controller.pricing);

router.use(authenticate);
router.post("/payments", requireRole("LANDLORD"), validate({ body: InitiateMarketplacePaymentSchema }), controller.initiatePayment);
router.get("/payments", controller.myPayments);
router.get("/payments/:reference", controller.getPayment);
router.post("/payments/:reference/verify", controller.verifyPayment);
// Any signed-in payer: buyers pay for verification reports. The service checks the payment is theirs.
router.post("/payments/:reference/simulate-success", controller.simulateSuccess);

export default router;
