import "dotenv/config";
import { z } from "zod";

/** Parses "true"/"false"/"1"/"0" strictly — z.coerce.boolean() treats "false" as true. */
const booleanFlag = z
  .enum(["true", "false", "1", "0", ""])
  .default("false")
  .transform((value) => value === "true" || value === "1");

/** Optional secret; empty values and template placeholders ("your_…", "replace…") count as unset. */
const secret = z
  .string()
  .optional()
  .transform((value) => {
    const trimmed = value?.trim();
    if (!trimmed || /your[_-]|replace[_-]|^re_your|\.\.\./i.test(trimmed)) return undefined;
    return trimmed;
  });

export const envSchema = z
  .object({
    NODE_ENV: z
      .enum(["development", "production", "test"])
      .default("development"),
    PORT: z.coerce.number().int().positive().default(4000),
    API_URL: z.string().url().default("http://localhost:4000"),
    WEB_URL: z.string().url().default(process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "http://localhost:3000"),
    // Public portfolio demo: sample data only, and no real payments, email, push or file storage.
    // See apps/api/src/demo/ and docs/VERCEL.md.
    DEMO_MODE: booleanFlag,
    // Authorises the nightly demo reset. Vercel Cron sends it as a bearer token.
    CRON_SECRET: secret,
    CORS_ORIGINS: z.string().default("http://localhost:3000"),
    // Number of reverse proxies in front of the API (Next.js rewrites, a load balancer).
    TRUST_PROXY: z.coerce.number().int().min(0).default(1),
    DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
    // Optional outside production: an in-memory store is used when unset.
    REDIS_URL: secret,
    JWT_ACCESS_SECRET: z
      .string()
      .min(32, "JWT_ACCESS_SECRET must be at least 32 characters"),
    JWT_REFRESH_SECRET: z
      .string()
      .min(32, "JWT_REFRESH_SECRET must be at least 32 characters"),
    JWT_ACCESS_EXPIRES_IN: z.string().default("15m"),
    JWT_REFRESH_EXPIRES_IN: z.string().default("30d"),
    OTP_EXPIRY_SECONDS: z.coerce.number().int().positive().default(600),
    COOKIE_DOMAIN: secret,
    CLOUDINARY_CLOUD_NAME: secret,
    CLOUDINARY_API_KEY: secret,
    CLOUDINARY_API_SECRET: secret,
    CLOUDINARY_UPLOAD_FOLDER: z.string().default("lettr"),
    FIREBASE_SERVICE_ACCOUNT_JSON: secret,
    RESEND_API_KEY: secret,
    EMAIL_FROM: z.string().email().default("hello@lettr.ng"),
    SMTP_HOST: secret,
    SMTP_PORT: z.coerce.number().int().positive().default(587),
    SMTP_USER: secret,
    SMTP_PASS: secret,
    PAYSTACK_SECRET_KEY: secret,
    PAYSTACK_PUBLIC_KEY: secret,
    /** Ignored: Paystack signs webhooks with the secret key. Accepted so older configurations still start. */
    PAYSTACK_WEBHOOK_SECRET: secret,
    PAYSTACK_TRANSFER_ENABLED: booleanFlag,
    // Stage D, research only (docs/stages/STAGE_D.md): offers, reservations and staged purchase
    // payments held by a licensed escrow partner. Off unless the legal and business gates are met.
    PURCHASE_WORKFLOWS_ENABLED: booleanFlag,
    // "none" until an escrow or trustee partner is signed. "simulated" records state only; no money moves.
    ESCROW_PROVIDER: z.enum(["none", "simulated"]).default("none"),
    ESCROW_API_KEY: secret,
    ESCROW_WEBHOOK_SECRET: secret,
    TRUSTEE_PROVIDER: z.enum(["none", "simulated"]).default("none"),
    MORTGAGE_PROVIDER: z.enum(["none", "simulated"]).default("none"),
    // Background sweeps (offer expiry, auto-release). Disable to run them elsewhere.
    SCHEDULER_ENABLED: booleanFlag.default(true),
  })
  .superRefine((value, ctx) => {
    // Purchase workflows need a real, licensed escrow partner. None is integrated, so a real
    // production deployment can't turn them on; previews and the demo can, with the simulation.
    if (value.PURCHASE_WORKFLOWS_ENABLED && value.ESCROW_PROVIDER === "none") {
      ctx.addIssue({ code: "custom", path: ["ESCROW_PROVIDER"], message: "PURCHASE_WORKFLOWS_ENABLED needs an escrow provider" });
    }
    if (value.NODE_ENV !== "production" || value.DEMO_MODE) return;
    if (value.PURCHASE_WORKFLOWS_ENABLED) {
      ctx.addIssue({
        code: "custom",
        path: ["PURCHASE_WORKFLOWS_ENABLED"],
        message: "Purchase workflows can't run in production until a licensed escrow partner is integrated and the legal gates in docs/stages/STAGE_D.md are met",
      });
    }
    if (!value.REDIS_URL) {
      ctx.addIssue({ code: "custom", path: ["REDIS_URL"], message: "REDIS_URL is required in production" });
    }
    if (!value.PAYSTACK_SECRET_KEY) {
      ctx.addIssue({ code: "custom", path: ["PAYSTACK_SECRET_KEY"], message: "PAYSTACK_SECRET_KEY is required in production" });
    }
    if (!value.CLOUDINARY_CLOUD_NAME || !value.CLOUDINARY_API_KEY || !value.CLOUDINARY_API_SECRET) {
      ctx.addIssue({ code: "custom", path: ["CLOUDINARY_CLOUD_NAME"], message: "Cloudinary credentials are required in production" });
    }
    if (!value.RESEND_API_KEY && !value.SMTP_HOST) {
      ctx.addIssue({ code: "custom", path: ["RESEND_API_KEY"], message: "An email provider (RESEND_API_KEY or SMTP_HOST) is required in production" });
    }
  });

export const env = envSchema.parse(process.env);

export const isProduction = env.NODE_ENV === "production";

export const isDemo = env.DEMO_MODE;

/** Paystack is "simulated" locally when no secret key is configured, and always in the demo. */
/** Stage D purchase workflows. Routes answer 404 when this is false. */
export const purchasesEnabled = env.PURCHASE_WORKFLOWS_ENABLED;

export const isPaystackSimulated = isDemo || (!env.PAYSTACK_SECRET_KEY && !isProduction);

if (env.PAYSTACK_WEBHOOK_SECRET && env.PAYSTACK_WEBHOOK_SECRET !== env.PAYSTACK_SECRET_KEY) {
  console.warn("PAYSTACK_WEBHOOK_SECRET is set but ignored: Paystack signs webhooks with PAYSTACK_SECRET_KEY. Remove it to silence this warning.");
}
