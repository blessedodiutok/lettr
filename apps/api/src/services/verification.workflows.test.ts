// Stage C rules that need no database: a partner's report must match its package,
// and its findings must agree with the outcome.
import { VERIFICATION_RULES } from "@lettr/utils";
import { describe, expect, it, vi } from "vitest";

vi.mock("../lib/prisma.js", () => ({ prisma: {} }));
vi.mock("./notify.js", () => ({ notify: vi.fn() }));
vi.mock("./marketplacePayments.service.js", () => ({ checkout: vi.fn(), refundPayment: vi.fn() }));
vi.mock("../lib/storage.js", () => ({ storePrivateFile: vi.fn(), deleteStoredFile: vi.fn(), privateFileAccess: vi.fn() }));
vi.mock("../config/env.js", () => ({ env: { NODE_ENV: "test" }, isProduction: false, isDemo: false, isPaystackSimulated: true }));

const { assertReportMatchesPackage } = await import("./verificationRequests.service.js");

const finding = (kind: string, result = "CONFIRMED") => ({ kind, result, note: "Checked against the registry." }) as never;

describe("verification reports", () => {
  it("needs one finding for each check in the package", () => {
    const clear = { outcome: "CLEAR" as const, summary: "All good on every check." };
    expect(() => assertReportMatchesPackage("TITLE_SEARCH", { ...clear, findings: [finding("TITLE_DOCUMENT"), finding("REGISTRY_SEARCH")] })).not.toThrow();
    expect(() => assertReportMatchesPackage("TITLE_SEARCH", { ...clear, findings: [finding("TITLE_DOCUMENT")] })).toThrow(/one finding for each check/);
    expect(() => assertReportMatchesPackage("SURVEY_CHECK", { ...clear, findings: [finding("LAND_SURVEY"), finding("LAND_SURVEY")] })).toThrow(/one finding/);
    const full = VERIFICATION_RULES.packages.FULL_LAND_VERIFICATION.checks.map((kind) => finding(kind));
    expect(() => assertReportMatchesPackage("FULL_LAND_VERIFICATION", { ...clear, findings: full })).not.toThrow();
  });

  it("keeps the outcome consistent with the findings", () => {
    const survey = (result: string) => [finding("LAND_SURVEY", result)];
    const summary = "Summary of the survey work.";
    expect(() => assertReportMatchesPackage("SURVEY_CHECK", { outcome: "CLEAR", summary, findings: survey("PROBLEM") })).toThrow(/every check confirmed/);
    expect(() => assertReportMatchesPackage("SURVEY_CHECK", { outcome: "ISSUES_FOUND", summary, findings: survey("CONFIRMED") })).toThrow(/which check/);
    expect(() => assertReportMatchesPackage("SURVEY_CHECK", { outcome: "ISSUES_FOUND", summary, findings: survey("PROBLEM") })).not.toThrow();
    expect(() => assertReportMatchesPackage("SURVEY_CHECK", { outcome: "UNABLE_TO_VERIFY", summary, findings: survey("CONFIRMED") })).toThrow(/not checked/);
    expect(() => assertReportMatchesPackage("SURVEY_CHECK", { outcome: "UNABLE_TO_VERIFY", summary, findings: survey("NOT_CHECKED") })).not.toThrow();
  });

  it("never pays a partner more than the requester pays", () => {
    for (const rule of Object.values(VERIFICATION_RULES.packages)) {
      expect(rule.partnerFee).toBeLessThanOrEqual(rule.price);
      expect(rule.partnerKinds.length).toBeGreaterThan(0);
    }
  });
});
