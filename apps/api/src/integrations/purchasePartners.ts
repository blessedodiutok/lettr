// Integration points for purchase workflows (Stage D, research only).
//
// Lettr never holds purchase money. A licensed escrow partner opens an account for each
// purchase, takes the buyer's payments, and releases them to the seller or refunds the
// buyer when both sides (or a trustee) instruct it. Lettr only records what the partner
// reports. A trustee partner can hold title documents and confirm completion, and a
// mortgage partner can pre-qualify and finance buyers.
//
// No partner is signed, so only the simulated implementations exist. They keep state in
// memory of the call and move no money. A real partner is added by implementing the
// interface below, reading its credentials from environment variables inside the
// implementation, adding its name to the provider enums in config/env.ts, and returning
// it from the factory functions. Its webhook events go to POST /api/purchases/escrow/webhook
// and are applied through the same code path as the simulation. See docs/stages/STAGE_D.md.

import crypto from "node:crypto";
import { env } from "../config/env.js";

export interface EscrowAccountInput {
  transactionReference: string;
  agreedPrice: number;
  buyer: { id: string; email: string; name: string };
  seller: { id: string; email: string; name: string };
}

/** "DONE": the partner has acted already. "PENDING": its webhook will confirm later. */
export interface EscrowInstructionResult {
  status: "DONE" | "PENDING";
  providerRef: string;
}

export interface EscrowFundingInstructions {
  /** Where the buyer pays: the partner's hosted page, or bank details for a transfer. */
  kind: "hosted" | "bank_transfer" | "simulated";
  url?: string;
  bank?: { bankName: string; accountNumber: string; accountName: string; narration: string };
  amount: number;
  providerRef: string;
}

export interface EscrowProvider {
  readonly name: string;
  readonly simulated: boolean;
  openAccount(input: EscrowAccountInput): Promise<{ accountRef: string }>;
  fundingInstructions(input: { accountRef: string; milestoneId: string; amount: number; label: string }): Promise<EscrowFundingInstructions>;
  release(input: { accountRef: string; milestoneId: string; amount: number }): Promise<EscrowInstructionResult>;
  refund(input: { accountRef: string; milestoneId: string; amount: number; reason: string }): Promise<EscrowInstructionResult>;
  /** Checks an incoming webhook's signature against the raw body. */
  verifyWebhook(rawBody: Buffer, signature: string): boolean;
}

export interface TrusteeProvider {
  readonly name: string;
  appoint(input: { transactionReference: string; propertyTitle: string }): Promise<{ trusteeRef: string }>;
}

export interface MortgageProvider {
  readonly name: string;
  prequalify(input: { buyerId: string; amount: number; transactionReference: string }): Promise<{ applicationRef: string; status: "PREQUALIFIED" | "DECLINED"; maxAmount?: number }>;
}

const simulatedRef = (prefix: string) => `${prefix}-SIM-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;

/** Records intent only. Funding is confirmed by the "simulate funding" action, which posts an event like a partner would. */
export const simulatedEscrow: EscrowProvider = {
  name: "simulated-escrow",
  simulated: true,
  async openAccount() {
    return { accountRef: simulatedRef("ESC") };
  },
  async fundingInstructions({ milestoneId, amount }) {
    return { kind: "simulated", amount, providerRef: `${simulatedRef("FUND")}-${milestoneId.slice(-6)}` };
  },
  async release() {
    return { status: "DONE", providerRef: simulatedRef("REL") };
  },
  async refund() {
    return { status: "DONE", providerRef: simulatedRef("RFD") };
  },
  verifyWebhook(rawBody, signature) {
    const secret = env.ESCROW_WEBHOOK_SECRET;
    if (!secret || !signature) return false;
    const expected = Buffer.from(crypto.createHmac("sha512", secret).update(rawBody).digest("hex"));
    const given = Buffer.from(signature);
    return expected.length === given.length && crypto.timingSafeEqual(expected, given);
  },
};

export const simulatedTrustee: TrusteeProvider = {
  name: "simulated-trustee",
  async appoint() {
    return { trusteeRef: simulatedRef("TRU") };
  },
};

export const simulatedMortgage: MortgageProvider = {
  name: "simulated-mortgage",
  async prequalify({ amount }) {
    // Pre-qualifies up to ₦150m so the declined path can be tried too.
    return amount <= 150_000_000
      ? { applicationRef: simulatedRef("MTG"), status: "PREQUALIFIED", maxAmount: amount }
      : { applicationRef: simulatedRef("MTG"), status: "DECLINED" };
  },
};

export function escrowProvider(): EscrowProvider | null {
  return env.ESCROW_PROVIDER === "simulated" ? simulatedEscrow : null;
}

export function trusteeProvider(): TrusteeProvider | null {
  return env.TRUSTEE_PROVIDER === "simulated" ? simulatedTrustee : null;
}

export function mortgageProvider(): MortgageProvider | null {
  return env.MORTGAGE_PROVIDER === "simulated" ? simulatedMortgage : null;
}
