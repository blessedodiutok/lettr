// Stage D (research only) against a real database, with the simulated escrow, trustee
// and mortgage partners: offers, the purchase state machine, staged release, refunds on
// cancellation and late payment, idempotent and signed partner events, and sweeps.

import crypto from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { prisma as PrismaClientInstance } from "../lib/prisma.js";
import type * as PurchasesService from "../services/purchases.service.js";
import { configureIntegrationEnv, Fixtures, integrationUrl } from "./setup.js";

configureIntegrationEnv();
if (integrationUrl) {
  Object.assign(process.env, {
    PURCHASE_WORKFLOWS_ENABLED: "true",
    ESCROW_PROVIDER: "simulated",
    TRUSTEE_PROVIDER: "simulated",
    MORTGAGE_PROVIDER: "simulated",
    ESCROW_WEBHOOK_SECRET: "integration-escrow-webhook-secret",
  });
}

describe.skipIf(!integrationUrl)("purchase workflows on a real database", () => {
  let prisma: typeof PrismaClientInstance;
  let fx: Fixtures;
  let svc: typeof PurchasesService;

  beforeAll(async () => {
    ({ prisma } = await import("../lib/prisma.js"));
    svc = await import("../services/purchases.service.js");
    fx = new Fixtures(prisma);
  });

  afterAll(async () => {
    await fx?.cleanup();
    await prisma?.$disconnect();
  });

  const as = (user: { id: string; role: string }) => ({ id: user.id, role: user.role as never });

  async function scene(price = 40_000_000) {
    const seller = await fx.user("LANDLORD");
    const buyer = await fx.user("TENANT");
    const listing = await fx.listing(seller.id, { dealType: "SALE", status: "ACTIVE", land: true, price, expiresInDays: 50 });
    return { seller, buyer, listing };
  }

  async function agreed(price = 40_000_000) {
    const s = await scene(price);
    const offer = await svc.makeOffer({ listingId: s.listing.id, amount: price, financing: "CASH" }, as(s.buyer));
    const purchase = await svc.respondToOffer(offer.id, as(s.seller), { action: "ACCEPT" });
    return { ...s, purchase };
  }

  it("takes a purchase from offer to completion, releasing the deposit last", async () => {
    const { seller, buyer, listing } = await scene();
    const rival = await fx.user("TENANT");
    await svc.makeOffer({ listingId: listing.id, amount: 30_000_000, financing: "CASH" }, as(rival));

    const offer = await svc.makeOffer({ listingId: listing.id, amount: 36_000_000, financing: "CASH", message: "Ready to move quickly." }, as(buyer));
    await svc.respondToOffer(offer.id, as(seller), { action: "COUNTER", counterAmount: 38_500_000 });
    await expect(svc.respondToOffer(offer.id, as(seller), { action: "ACCEPT" })).rejects.toMatchObject({ code: "WRONG_STATUS" });
    const purchase = await svc.respondToOffer(offer.id, as(buyer), { action: "ACCEPT", plan: "RESERVE_AND_BALANCE" });

    expect(purchase.status).toBe("AWAITING_RESERVATION");
    expect(Number(purchase.agreedPrice)).toBe(38_500_000);
    expect(purchase.escrowAccountRef).toMatch(/^ESC-SIM-/);
    expect(purchase.milestones.map((m) => [m.kind, Number(m.amount)])).toEqual([
      ["RESERVATION_DEPOSIT", 1_925_000],
      ["BALANCE", 36_575_000],
    ]);
    const [deposit, balance] = purchase.milestones;

    await expect(svc.simulateFunding(purchase.id, balance!.id, as(buyer))).rejects.toMatchObject({ code: "OUT_OF_ORDER" });
    await expect(svc.simulateFunding(purchase.id, deposit!.id, as(seller))).rejects.toMatchObject({ statusCode: 403 });
    const reserved = await svc.simulateFunding(purchase.id, deposit!.id, as(buyer));
    expect(reserved.status).toBe("RESERVED");
    expect((await prisma.listing.findUniqueOrThrow({ where: { id: listing.id } })).status).toBe("UNDER_OFFER");
    // Off the market for everyone else, but the buyer can still open it from their purchase.
    const { getListing } = await import("../services/listings.service.js");
    await expect(getListing(listing.id)).rejects.toMatchObject({ statusCode: 404 });
    await expect(getListing(listing.id, buyer.id, "TENANT")).resolves.toMatchObject({ id: listing.id });

    // The partner retries the same event: nothing changes.
    await expect(svc.applyEscrowEvent("simulated-escrow", { id: `sim-fund-${deposit!.id}`, type: "milestone.funded", milestoneId: deposit!.id })).resolves.toEqual({ duplicate: true });

    await svc.simulateFunding(purchase.id, balance!.id, as(buyer));
    await expect(svc.requestRelease(purchase.id, deposit!.id, as(seller))).rejects.toMatchObject({ code: "DEPOSIT_RELEASED_LAST" });
    await expect(svc.approveRelease(purchase.id, balance!.id, as(buyer))).rejects.toMatchObject({ code: "WRONG_STATUS" });
    await svc.requestRelease(purchase.id, balance!.id, as(seller));
    await svc.approveRelease(purchase.id, balance!.id, as(buyer));
    await svc.requestRelease(purchase.id, deposit!.id, as(seller));
    const done = await svc.approveRelease(purchase.id, deposit!.id, as(buyer));

    expect(done.status).toBe("COMPLETED");
    expect(done.milestones.every((m) => m.status === "RELEASED")).toBe(true);
    expect((await prisma.listing.findUniqueOrThrow({ where: { id: listing.id } })).status).toBe("TAKEN");
    expect((await prisma.purchaseOffer.findFirstOrThrow({ where: { buyerId: rival.id } })).status).toBe("EXPIRED");
    // Partner events are kept for audit.
    expect(await prisma.purchaseEvent.count({ where: { transactionId: purchase.id } })).toBe(4);
  });

  it("allows only one live purchase per property", async () => {
    const { seller, buyer, listing } = await scene();
    const other = await fx.user("TENANT");
    const first = await svc.makeOffer({ listingId: listing.id, amount: 40_000_000, financing: "CASH" }, as(buyer));
    const second = await svc.makeOffer({ listingId: listing.id, amount: 41_000_000, financing: "CASH" }, as(other));
    await svc.respondToOffer(first.id, as(seller), { action: "ACCEPT" });
    await expect(svc.respondToOffer(second.id, as(seller), { action: "ACCEPT" })).rejects.toMatchObject({ code: "PURCHASE_IN_PROGRESS" });
    expect((await prisma.purchaseOffer.findUniqueOrThrow({ where: { id: second.id } })).status).toBe("SUBMITTED");
  });

  it("refunds everything held when a purchase is cancelled, and refunds a payment that arrives late", async () => {
    const { seller, buyer, listing, purchase } = await agreed();
    const [deposit, balance] = purchase.milestones;
    await svc.simulateFunding(purchase.id, deposit!.id, as(buyer));
    const cancelled = await svc.cancel(purchase.id, as(seller), "The survey showed the plot is smaller than listed.");

    expect(cancelled.status).toBe("CANCELLED");
    expect(cancelled.milestones.map((m) => m.status)).toEqual(["REFUNDED", "CANCELLED"]);
    expect((await prisma.listing.findUniqueOrThrow({ where: { id: listing.id } })).status).toBe("ACTIVE");

    // The buyer's bank transfer for the balance lands after the cancellation.
    await svc.applyEscrowEvent("simulated-escrow", { id: `late-${balance!.id}`, type: "milestone.funded", milestoneId: balance!.id });
    expect((await prisma.purchaseMilestone.findUniqueOrThrow({ where: { id: balance!.id } })).status).toBe("REFUNDED");
  });

  it("lets only an admin stop a purchase once money has been released", async () => {
    const { seller, buyer, purchase } = await agreed();
    const admin = await fx.user("ADMIN");
    const [deposit, balance] = purchase.milestones;
    await svc.simulateFunding(purchase.id, deposit!.id, as(buyer));
    await svc.simulateFunding(purchase.id, balance!.id, as(buyer));
    await svc.requestRelease(purchase.id, balance!.id, as(seller));
    await svc.approveRelease(purchase.id, balance!.id, as(buyer));

    await expect(svc.cancel(purchase.id, as(buyer), "I changed my mind about the area.")).rejects.toMatchObject({ code: "ALREADY_RELEASED" });
    const stopped = await svc.cancel(purchase.id, as(admin), "Court order received about the title.");
    expect(stopped.status).toBe("CANCELLED");
    expect(stopped.milestones.map((m) => m.status)).toEqual(["REFUNDED", "RELEASED"]);
    expect(await prisma.adminAction.count({ where: { targetId: purchase.id, action: "PURCHASE_CANCELLED" } })).toBe(1);
  });

  it("refuses offers that aren't real", async () => {
    const { seller, buyer, listing } = await scene(40_000_000);
    const rental = await fx.listing(seller.id, { dealType: "RENT", status: "ACTIVE" });
    await expect(svc.makeOffer({ listingId: listing.id, amount: 40_000_000, financing: "CASH" }, as(seller))).rejects.toMatchObject({ statusCode: 403 });
    await expect(svc.makeOffer({ listingId: listing.id, amount: 10_000_000, financing: "CASH" }, as(buyer))).rejects.toMatchObject({ code: "OFFER_TOO_LOW" });
    await expect(svc.makeOffer({ listingId: rental.id, amount: 3_000_000, financing: "CASH" }, as(buyer))).rejects.toMatchObject({ code: "NOT_FOR_SALE" });
    await svc.makeOffer({ listingId: listing.id, amount: 39_000_000, financing: "CASH" }, as(buyer));
    await expect(svc.makeOffer({ listingId: listing.id, amount: 39_500_000, financing: "CASH" }, as(buyer))).rejects.toMatchObject({ code: "OFFER_OPEN" });
  });

  it("lapses unanswered offers and unpaid reservations", async () => {
    const { seller, buyer, listing } = await scene();
    const offer = await svc.makeOffer({ listingId: listing.id, amount: 40_000_000, financing: "CASH" }, as(buyer));
    const purchase = await svc.respondToOffer(offer.id, as(seller), { action: "ACCEPT" });
    const late = await scene();
    const unanswered = await svc.makeOffer({ listingId: late.listing.id, amount: 40_000_000, financing: "CASH" }, as(late.buyer));

    await svc.expireStale(new Date(Date.now() + 8 * 24 * 60 * 60 * 1000));
    expect((await prisma.purchaseOffer.findUniqueOrThrow({ where: { id: unanswered.id } })).status).toBe("EXPIRED");
    expect((await prisma.purchaseTransaction.findUniqueOrThrow({ where: { id: purchase.id } })).status).toBe("CANCELLED");
  });

  it("accepts partner webhooks only with a valid signature", async () => {
    const { buyer, purchase } = await agreed();
    const body = Buffer.from(JSON.stringify({ id: `wh-${purchase.id}`, type: "milestone.funded", milestoneId: purchase.milestones[0]!.id, providerRef: "BANK-123" }));
    await expect(svc.handleEscrowWebhook(body, "forged")).rejects.toMatchObject({ statusCode: 401 });
    const signature = crypto.createHmac("sha512", "integration-escrow-webhook-secret").update(body).digest("hex");
    await svc.handleEscrowWebhook(body, signature);
    expect((await svc.getTransaction(purchase.id, as(buyer))).status).toBe("RESERVED");
  });

  it("pre-qualifies a mortgage buyer through the mortgage partner", async () => {
    const cash = await agreed();
    await expect(svc.prequalifyMortgage(cash.purchase.id, as(cash.buyer))).rejects.toMatchObject({ code: "NOT_MORTGAGE" });
    const { seller, buyer, listing } = await scene(60_000_000);
    const offer = await svc.makeOffer({ listingId: listing.id, amount: 60_000_000, financing: "MORTGAGE" }, as(buyer));
    const purchase = await svc.respondToOffer(offer.id, as(seller), { action: "ACCEPT", plan: "THREE_STAGES" });
    expect(purchase.milestones).toHaveLength(3);
    expect(purchase.milestones.reduce((sum, m) => sum + Number(m.amount), 0)).toBe(60_000_000);
    const qualified = await svc.prequalifyMortgage(purchase.id, as(buyer));
    expect(qualified.mortgageStatus).toBe("PREQUALIFIED");
    expect(qualified.mortgageRef).toMatch(/^MTG-SIM-/);
  });

  it("enforces the migration's rules", async () => {
    const { seller, buyer, listing } = await scene();
    const base = { listingId: listing.id, buyerId: buyer.id, sellerId: seller.id, expiresAt: new Date() };
    await expect(prisma.purchaseOffer.create({ data: { ...base, amount: 0 } })).rejects.toThrow(/chk_purchase_offer_amounts/);
    await expect(prisma.purchaseOffer.create({ data: { ...base, amount: 100, status: "COUNTERED" } })).rejects.toThrow(/chk_purchase_offer_amounts/);
  });
});
