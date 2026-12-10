// Stage D's gates without a database: the feature is invisible when switched off, it can't
// be switched on without an escrow partner, and a real production deployment refuses it.
import { splitPrice } from "@lettr/utils";
import { describe, expect, it, vi } from "vitest";
import type * as EnvModule from "../config/env.js";

// CI has no .env: give the real env module what it needs to load.
vi.hoisted(() => {
  process.env.DATABASE_URL ??= "postgresql://localhost/unused";
  process.env.JWT_ACCESS_SECRET ??= "unit-test-access-secret-at-least-32-chars";
  process.env.JWT_REFRESH_SECRET ??= "unit-test-refresh-secret-at-least-32-chars";
});
vi.mock("../config/env.js", async (importOriginal) => ({ ...(await importOriginal<typeof EnvModule>()), purchasesEnabled: false }));
vi.mock("../services/purchases.service.js", () => ({}));

const base = { DATABASE_URL: "postgresql://x", JWT_ACCESS_SECRET: "a".repeat(32), JWT_REFRESH_SECRET: "b".repeat(32) };

describe("purchase workflow gates", () => {
  it("answers 404 for every purchase route when switched off", async () => {
    const { requireEnabled } = await import("../controllers/purchases.controller.js");
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
    const next = vi.fn();
    requireEnabled({} as never, res as never, next);
    expect(res.status).toHaveBeenCalledWith(404);
    expect(next).not.toHaveBeenCalled();
  });

  it("can't be switched on without an escrow partner, or in real production at all", async () => {
    const { envSchema } = await import("../config/env.js");
    expect(envSchema.safeParse({ ...base, PURCHASE_WORKFLOWS_ENABLED: "true" }).success).toBe(false);
    expect(envSchema.safeParse({ ...base, PURCHASE_WORKFLOWS_ENABLED: "true", ESCROW_PROVIDER: "simulated" }).success).toBe(true);
    const production = { ...base, NODE_ENV: "production", REDIS_URL: "redis://x", PAYSTACK_SECRET_KEY: "sk", CLOUDINARY_CLOUD_NAME: "c", CLOUDINARY_API_KEY: "k", CLOUDINARY_API_SECRET: "s", RESEND_API_KEY: "r" };
    expect(envSchema.safeParse(production).success).toBe(true);
    const refused = envSchema.safeParse({ ...production, PURCHASE_WORKFLOWS_ENABLED: "true", ESCROW_PROVIDER: "simulated" });
    expect(refused.success).toBe(false);
    expect(JSON.stringify(refused.error?.issues)).toContain("STAGE_D.md");
    // The portfolio demo may show the simulation.
    expect(envSchema.safeParse({ ...production, DEMO_MODE: "true", PURCHASE_WORKFLOWS_ENABLED: "true", ESCROW_PROVIDER: "simulated" }).success).toBe(true);
  });

  it("splits a price into stages that add up exactly", () => {
    expect(splitPrice(38_500_000, [0.05, 0.95])).toEqual([1_925_000, 36_575_000]);
    const odd = splitPrice(10_000_001, [0.05, 0.45, 0.5]);
    expect(odd.reduce((a, b) => a + b, 0)).toBe(10_000_001);
    expect(odd.every((amount) => Number.isInteger(amount) && amount > 0)).toBe(true);
  });
});
