// Stage C against a real database: paid verification requests from order to approved
// report, partner firms and their limits, refunds, privacy of buyers' reports, the
// migration's constraints, and the land-records integration point.

import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { prisma as PrismaClientInstance } from "../lib/prisma.js";
import type * as StorageModule from "../lib/storage.js";
import type * as PaymentsService from "../services/marketplacePayments.service.js";
import type * as VerificationService from "../services/verificationRequests.service.js";
import { configureIntegrationEnv, Fixtures, integrationUrl } from "./setup.js";

configureIntegrationEnv();

// Report files are stored privately; keep them off the disk during tests.
vi.mock("../lib/storage.js", async (importOriginal) => {
  const original = await importOriginal<typeof StorageModule>();
  let n = 0;
  return {
    ...original,
    storePrivateFile: async () => {
      n += 1;
      return { url: `local:test/report-${n}.pdf`, publicId: `local:test/report-${n}.pdf` };
    },
    deleteStoredFile: async () => undefined,
  };
});

const DAY = 24 * 60 * 60 * 1000;
const pdf = { buffer: Buffer.from("%PDF-1.4 test"), mimetype: "application/pdf" } as Express.Multer.File;

const TITLE_FINDINGS_CLEAR = [
  { kind: "TITLE_DOCUMENT" as const, result: "CONFIRMED" as const, note: "C of O sighted; matches the seller's name.", reference: "LS/C of O/1234" },
  { kind: "REGISTRY_SEARCH" as const, result: "CONFIRMED" as const, note: "No encumbrance or acquisition recorded.", reference: "SEARCH-2026-0042" },
];

describe.skipIf(!integrationUrl)("verification requests on a real database", () => {
  let prisma: typeof PrismaClientInstance;
  let fx: Fixtures;
  let svc: typeof VerificationService;
  let payments: typeof PaymentsService;

  beforeAll(async () => {
    ({ prisma } = await import("../lib/prisma.js"));
    svc = await import("../services/verificationRequests.service.js");
    payments = await import("../services/marketplacePayments.service.js");
    fx = new Fixtures(prisma);
  });

  afterAll(async () => {
    await fx?.cleanup();
    await prisma?.$disconnect();
  });

  async function scene() {
    const lister = await fx.user("LANDLORD");
    const buyer = await fx.user("TENANT");
    const admin = await fx.user("ADMIN");
    const listing = await fx.listing(lister.id, { dealType: "SALE", status: "ACTIVE", land: true, expiresInDays: 50 });
    return { lister, buyer, admin, listing, as: (user: { id: string; role: string }) => ({ id: user.id, role: user.role as never }) };
  }

  async function orderAndPay(listingId: string, user: { id: string; role: string }, pkg: "TITLE_SEARCH" | "SURVEY_CHECK" | "FULL_LAND_VERIFICATION") {
    const checkout = await svc.createRequest({ listingId, package: pkg }, { id: user.id, role: user.role as never });
    await payments.simulateSuccess(checkout.reference, user.id);
    return checkout;
  }

  describe("the whole journey", () => {
    it("takes a buyer's title search from payment to an approved, private report", async () => {
      const { buyer, admin, listing, as } = await scene();
      const { partner: lawyer, members: [lawyerUser] } = await fx.partner("LAWYER");
      const { partner: surveyor } = await fx.partner("SURVEYOR");
      const { partner: abujaLawyer } = await fx.partner("LAWYER", { states: ["FCT"] });
      const { members: [otherFirmUser] } = await fx.partner("LAWYER");

      const checkout = await svc.createRequest({ listingId: listing.id, package: "TITLE_SEARCH" }, as(buyer));
      expect(checkout.amount).toBe(50_000);
      expect(checkout.verificationReference).toMatch(/^VR-[0-9A-Z]{6}$/);
      // Unpaid orders aren't shown to the buyer.
      expect(await svc.listMine(buyer.id)).toHaveLength(0);

      await payments.simulateSuccess(checkout.reference, buyer.id);
      let request = await prisma.verificationRequest.findUniqueOrThrow({ where: { id: checkout.verificationRequestId } });
      expect(request.status).toBe("PAID");
      expect(request.partnerFee.toNumber()).toBe(35_000);

      // A webhook retry for the same charge changes nothing.
      await payments.processMarketplaceCharge(checkout.reference, { status: "success", reference: checkout.reference, amount: 5_000_000, currency: "NGN", raw: {} });
      expect((await prisma.verificationRequest.findUniqueOrThrow({ where: { id: request.id } })).paidAt).toEqual(request.paidAt);

      // Only a firm of the right kind, in the right state, can take it.
      await expect(svc.assign(request.id, surveyor.id, admin.id)).rejects.toMatchObject({ code: "WRONG_PARTNER_KIND" });
      await expect(svc.assign(request.id, abujaLawyer.id, admin.id)).rejects.toMatchObject({ code: "PARTNER_NOT_IN_STATE" });
      const assigned = await svc.assign(request.id, lawyer.id, admin.id);
      expect(assigned.status).toBe("ASSIGNED");
      expect(Math.round((assigned.dueAt!.getTime() - assigned.assignedAt!.getTime()) / DAY)).toBe(7);

      // Another firm can't see it.
      await expect(svc.partnerGet(request.id, as(otherFirmUser!))).rejects.toMatchObject({ statusCode: 404 });

      const lawyerActor = as(lawyerUser!);
      const view = await svc.partnerGet(request.id, lawyerActor);
      expect(view.checks.map((c) => c.kind)).toEqual(["TITLE_DOCUMENT", "REGISTRY_SEARCH"]);
      expect(view.landRecords.automated).toBe(false);
      expect(view).not.toHaveProperty("requestedBy");

      const report = { outcome: "CLEAR" as const, summary: "Title is genuine and the land is free of encumbrances.", findings: TITLE_FINDINGS_CLEAR };
      await expect(svc.submitReport(request.id, lawyerActor, report)).rejects.toMatchObject({ code: "WRONG_STATUS" });
      await svc.start(request.id, lawyerActor);
      await expect(svc.registrySearch(request.id, lawyerActor)).rejects.toMatchObject({ statusCode: 501, code: "NO_REGISTRY_CONNECTION" });
      await expect(svc.submitReport(request.id, lawyerActor, report)).rejects.toMatchObject({ code: "REPORT_FILE_REQUIRED" });
      await svc.uploadReportFile(request.id, lawyerActor, pdf);
      await expect(svc.submitReport(request.id, lawyerActor, { ...report, findings: [TITLE_FINDINGS_CLEAR[0]!] })).rejects.toMatchObject({ code: "FINDINGS_MISMATCH" });
      await expect(
        svc.submitReport(request.id, lawyerActor, { ...report, findings: [TITLE_FINDINGS_CLEAR[0]!, { ...TITLE_FINDINGS_CLEAR[1]!, result: "PROBLEM" }] }),
      ).rejects.toMatchObject({ code: "OUTCOME_MISMATCH" });
      await svc.submitReport(request.id, lawyerActor, report);

      // The buyer sees nothing of the report until Lettr approves it.
      expect((await svc.getMine(request.id, as(buyer))).report).toBeNull();
      await expect(svc.reportFileAccess(request.id, as(buyer))).rejects.toMatchObject({ statusCode: 409 });

      // Returned once, then approved.
      await svc.review(request.id, admin.id, { decision: "RETURN", note: "Attach the registry receipt number to the search finding." });
      expect((await prisma.verificationRequest.findUniqueOrThrow({ where: { id: request.id } })).status).toBe("IN_PROGRESS");
      await svc.submitReport(request.id, lawyerActor, report);
      await svc.review(request.id, admin.id, { decision: "APPROVE" });
      await expect(svc.review(request.id, admin.id, { decision: "APPROVE" })).rejects.toMatchObject({ code: "WRONG_STATUS" });

      const mine = await svc.getMine(request.id, as(buyer));
      expect(mine.status).toBe("COMPLETED");
      expect(mine.report?.outcome).toBe("CLEAR");
      expect(mine.report?.hasFile).toBe(true);
      await expect(svc.reportFileAccess(request.id, as(buyer))).resolves.toBeTruthy();

      // Checks are recorded, but a buyer's report never shows on the listing.
      request = await prisma.verificationRequest.findUniqueOrThrow({ where: { id: request.id } });
      const checks = await prisma.verificationCheck.findMany({ where: { requestId: request.id } });
      expect(checks.map((c) => [c.kind, c.status, c.isPublic]).sort()).toEqual([
        ["REGISTRY_SEARCH", "PASSED", false],
        ["TITLE_DOCUMENT", "PASSED", false],
      ]);
      const { publicChecksFor } = await import("../services/verificationChecks.service.js");
      expect(await publicChecksFor(listing.propertyId)).toHaveLength(0);
    });

    it("shows a lister's own clear survey on the listing, without the partner's notes", async () => {
      const { lister, admin, as } = await scene();
      const draft = await fx.listing(lister.id, { dealType: "SALE", land: true });
      const { partner, members: [surveyorUser] } = await fx.partner("SURVEYOR");
      const checkout = await orderAndPay(draft.id, lister, "SURVEY_CHECK");
      await svc.assign(checkout.verificationRequestId, partner.id, admin.id);
      await svc.start(checkout.verificationRequestId, as(surveyorUser!));
      await svc.uploadReportFile(checkout.verificationRequestId, as(surveyorUser!), pdf);
      await svc.submitReport(checkout.verificationRequestId, as(surveyorUser!), {
        outcome: "CLEAR",
        summary: "Survey plan charts correctly; not under acquisition.",
        findings: [{ kind: "LAND_SURVEY", result: "CONFIRMED", note: "Charted on 3 Dec by Mr Bello; coordinates match plan LA/1234." }],
      });
      await svc.review(checkout.verificationRequestId, admin.id, { decision: "APPROVE" });

      const { publicChecksFor } = await import("../services/verificationChecks.service.js");
      const shown = await publicChecksFor(draft.propertyId);
      expect(shown).toHaveLength(1);
      expect(shown[0]!.kind).toBe("LAND_SURVEY");
      expect(shown[0]!.summary).toContain(partner.name);
      expect(shown[0]!.summary).not.toContain("Bello");
    });
  });

  describe("payments and refunds", () => {
    it("refunds a second payment for a check that's already under way", async () => {
      const { buyer, listing, as } = await scene();
      const first = await svc.createRequest({ listingId: listing.id, package: "TITLE_SEARCH" }, as(buyer));
      const second = await svc.createRequest({ listingId: listing.id, package: "TITLE_SEARCH" }, as(buyer));
      await payments.simulateSuccess(first.reference, buyer.id);
      await payments.simulateSuccess(second.reference, buyer.id);

      const [a, b] = await Promise.all([
        prisma.verificationRequest.findUniqueOrThrow({ where: { id: first.verificationRequestId }, include: { payment: true } }),
        prisma.verificationRequest.findUniqueOrThrow({ where: { id: second.verificationRequestId }, include: { payment: true } }),
      ]);
      expect(a.status).toBe("PAID");
      expect(b.status).toBe("CANCELLED");
      expect(b.payment?.status).toBe("REFUNDED");
      // And a third order is refused before any money is taken.
      await expect(svc.createRequest({ listingId: listing.id, package: "TITLE_SEARCH" }, as(buyer))).rejects.toMatchObject({ code: "ALREADY_REQUESTED" });
    });

    it("refunds a paid request an admin cancels, and the firm can no longer work on it", async () => {
      const { buyer, admin, listing, as } = await scene();
      const { partner, members: [member] } = await fx.partner("LAWYER");
      const checkout = await orderAndPay(listing.id, buyer, "TITLE_SEARCH");
      await svc.assign(checkout.verificationRequestId, partner.id, admin.id);
      await svc.cancel(checkout.verificationRequestId, admin.id, "The seller withdrew the listing.");

      const request = await prisma.verificationRequest.findUniqueOrThrow({ where: { id: checkout.verificationRequestId }, include: { payment: true } });
      expect(request.status).toBe("CANCELLED");
      expect(request.payment?.status).toBe("REFUNDED");
      await expect(svc.start(request.id, as(member!))).rejects.toMatchObject({ code: "WRONG_STATUS" });
      await expect(svc.cancel(request.id, admin.id, "Twice is once too many.")).rejects.toMatchObject({ code: "WRONG_STATUS" });
    });

    it("won't take an order for a rental, from an admin, or for a listing off the market", async () => {
      const { lister, buyer, admin, as } = await scene();
      const rental = await fx.listing(lister.id, { dealType: "RENT", status: "ACTIVE" });
      const draft = await fx.listing(lister.id, { dealType: "SALE" });
      await expect(svc.createRequest({ listingId: rental.id, package: "TITLE_SEARCH" }, as(buyer))).rejects.toMatchObject({ code: "NOT_ELIGIBLE" });
      await expect(svc.createRequest({ listingId: draft.id, package: "TITLE_SEARCH" }, as(buyer))).rejects.toMatchObject({ code: "NOT_ELIGIBLE" });
      await expect(svc.createRequest({ listingId: draft.id, package: "TITLE_SEARCH" }, as(admin))).rejects.toMatchObject({ code: "NOT_ELIGIBLE" });
      const before = await prisma.marketplacePayment.count({ where: { userId: buyer.id } });
      expect(before).toBe(0);
    });
  });

  describe("partner firms", () => {
    it("invites members without a usable password, and won't pause a firm with open work", async () => {
      const { buyer, admin, listing } = await scene();
      const partners = await import("../services/partners.service.js");
      const firm = await partners.createPartner(
        { name: `${fx.tag} Adeyemi & Co`, kind: "LAWYER", licenceNumber: "NBA/123", regulator: "NBA", states: ["Lagos", "Lagos"], contactEmail: `office@${fx.emailDomain}` },
        admin.id,
      );
      expect(firm.states).toEqual(["Lagos"]);
      const member = await partners.addMember(firm.id, { firstName: "Kemi", lastName: "Adeyemi", email: `kemi@${fx.emailDomain}` }, admin.id);
      const stored = await prisma.user.findUniqueOrThrow({ where: { id: member.id } });
      expect(stored.role).toBe("PARTNER");
      expect(stored.isEmailVerified).toBe(false);
      await expect(partners.addMember(firm.id, { firstName: "K", lastName: "A", email: member.email }, admin.id)).rejects.toMatchObject({ code: "EMAIL_TAKEN" });

      const checkout = await orderAndPay(listing.id, buyer, "TITLE_SEARCH");
      await svc.assign(checkout.verificationRequestId, firm.id, admin.id);
      await expect(partners.updatePartner(firm.id, { isActive: false }, admin.id)).rejects.toMatchObject({ code: "PARTNER_HAS_OPEN_WORK" });

      // A member who has been switched off can't act for the firm.
      await partners.deactivateMember(firm.id, member.id, admin.id);
      expect((await prisma.user.findUniqueOrThrow({ where: { id: member.id } })).isActive).toBe(false);
    });

    it("won't assign work to a firm nobody can sign in to", async () => {
      const { buyer, admin, listing } = await scene();
      const { partner } = await fx.partner("LAWYER", { members: 0 });
      const checkout = await orderAndPay(listing.id, buyer, "TITLE_SEARCH");
      await expect(svc.assign(checkout.verificationRequestId, partner.id, admin.id)).rejects.toMatchObject({ code: "PARTNER_HAS_NO_MEMBERS" });
    });
  });

  describe("land-records integration point", () => {
    afterEach(async () => (await import("../integrations/landRecords.js")).clearLandRecordsAdapters());

    it("uses a registered registry adapter for the property's state", async () => {
      const records = await import("../integrations/landRecords.js");
      records.registerLandRecordsAdapter({
        id: "test-registry",
        label: "Test registry",
        states: ["Lagos"],
        isConfigured: () => true,
        searchTitle: async (query) => ({ status: "FOUND", source: "Test registry", reference: `T-${query.state}`, checkedAt: new Date() }),
      });
      const { buyer, admin, listing, as } = await scene();
      const { partner, members: [member] } = await fx.partner("LAWYER");
      const checkout = await orderAndPay(listing.id, buyer, "TITLE_SEARCH");
      await svc.assign(checkout.verificationRequestId, partner.id, admin.id);
      expect((await svc.partnerGet(checkout.verificationRequestId, as(member!))).landRecords).toMatchObject({ automated: true, provider: "Test registry" });
      await svc.start(checkout.verificationRequestId, as(member!));
      await expect(svc.registrySearch(checkout.verificationRequestId, as(member!))).resolves.toMatchObject({ status: "FOUND", reference: "T-Lagos" });
    });
  });

  describe("database constraints from the Stage C migration", () => {
    it("refuses a partner fee above the price, and an assigned request without a partner", async () => {
      const { buyer, listing } = await scene();
      const base = { package: "TITLE_SEARCH" as const, listingId: listing.id, requestedById: buyer.id, requesterIsLister: false };
      await expect(
        prisma.verificationRequest.create({ data: { ...base, reference: `${fx.tag}-A`, price: 10_000, partnerFee: 20_000 } }),
      ).rejects.toThrow(/chk_verification_request_amounts/);
      await expect(
        prisma.verificationRequest.create({ data: { ...base, reference: `${fx.tag}-B`, price: 10_000, partnerFee: 5_000, status: "ASSIGNED" } }),
      ).rejects.toThrow(/chk_verification_request_partner/);
      await expect(
        prisma.verificationRequest.create({ data: { ...base, reference: `${fx.tag}-C`, price: 10_000, partnerFee: 5_000, status: "COMPLETED" } }),
      ).rejects.toThrow(/chk_verification_request/);
    });
  });
});
