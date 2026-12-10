# Architecture

Lettr is a pnpm and Turborepo monorepo with three apps and three shared packages.

```
apps/
  api/      Express 5 + Prisma 7 (PostgreSQL). Every business rule lives here
  web/      Next.js 16 (App Router). Public site, tenant, lister and admin dashboards
  mobile/   Expo (expo-router). Tenant and landlord app; sale browsing is web-only
packages/
  types/        Shared TypeScript types and reference data (states, LGAs, amenities)
  utils/        Rules and formatting: RENTAL_RULES, MARKETPLACE_RULES, pricing, status labels, moderation
  zod-schemas/  Request validation, used by the API and by the web forms
  config/       ESLint and TypeScript presets
```

The shared packages build to `dist` for typechecking. At runtime, the API and the tests read their TypeScript source through the `lettr-source` export condition.

## Request flow

```
Browser ──► Next.js (web, :3000) ──/api/*──► Express API (:4000) ──► PostgreSQL
                                                  │
                                                  ├─► Redis (sessions, codes, rate limits, scheduler lock)
                                                  ├─► Paystack (rent escrow, listing fees, promotions)
                                                  ├─► Cloudinary (photos, ID documents)
                                                  ├─► Resend or SMTP (email), Firebase/Expo (push)
                                                  └─► Scheduler, every 5 minutes (in-process)
Paystack ──webhook──► /api/payments/webhook
```

- The browser always calls `/api` on the web origin. `next.config.ts` forwards it to `API_INTERNAL_URL`, which keeps the refresh cookie first-party.
- `apps/web/src/proxy.ts` guards pages by role before they render. The API enforces roles again on every route.
- The mobile app calls the API directly (`EXPO_PUBLIC_API_URL`).

### Inside the API

```
routes/        URL → middleware (auth, role, rate limit, Zod validation) → controller
controllers/   HTTP in and out only
services/      Workflows and rules. Most use Prisma directly, inside transactions
repositories/  Query builders for the simpler reads (listings search, auth)
domain/        Pure rules with no I/O: inquiry state machine, agreement text
jobs/          The scheduler
lib/           Integrations: Paystack, storage, mail, sessions, Redis or Postgres store
demo/          Demo mode: sample data, nightly reset, guards
```

## Rentals and sales side by side

Stage B added sales by extending the rental model, not by building a second system:

- **One `listings` table** with a `dealType`. `price` is the headline amount for both kinds of listing, and mirrors `annualRent` for a rental (enforced by a database CHECK). Search, sorting and the map work on one column.
- **Defaults keep old behaviour.** `dealType` defaults to `RENT` in the database, the search schema, the create schema and the inquiry rules. A client that knows nothing of sales sees exactly what it saw before.
- **Listers are landlords.** Agents and developers have the `LANDLORD` role, with a `listerType` on their profile. Every guard, dashboard and verification step applies to them unchanged.
- **Sales are enquiry-only.** `domain/inquiryRules.ts` marks the offer actions as `RENTAL_ONLY`, so a sale conversation can't reach escrow. Rent payment refuses sale listings (`RENTALS_ONLY`).
- **Two payment ledgers, one webhook.** Rent goes through `payments` and escrow. Listing fees and promotions go through `marketplace_payments`. The webhook checks the signature once, then routes by reference prefix (`LTR-MP-`) and the `purpose` in the metadata. A rent event with no `purpose`, from before Stage B, still reaches the rent handler.

### Marketplace payment flow

```
Lister ─► POST /api/marketplace/payments ─► marketplace_payments (PENDING) ─► Paystack checkout
Paystack ─► webhook ─┐
Lister ─► /checkout/result ─► POST …/verify ─┴─► processMarketplaceCharge()
                       claim PENDING → SUCCEEDED once (conditional update)
                       ├─ LISTING_FEE → publish, or extend expiresAt by 60 days
                       ├─ PROMOTION   → promotion ACTIVE, promotedUntil stacked after any current one
                       └─ any failure → full refund, notify lister and admins
```

The webhook and the verify call can race, and Paystack retries webhooks. The conditional status update means only one of them applies the payment.

Extending a sale period and stacking a promotion are each one SQL statement (`GREATEST(current end, now) + interval`), so two payments applied at the same moment both count. If Paystack refuses a refund, the payment keeps its `SUCCEEDED` status with `metadata.refundNeeded`, admins are notified, and **Admin → Marketplace → Mark refunded** records the manual refund.

### Paid verification (Stage C)

```
Buyer or lister ─► POST /api/verification/requests ─► request AWAITING_PAYMENT + VERIFICATION_REPORT checkout
processMarketplaceCharge() ─► request PAID (conditional; a duplicate open request is refunded)
Admin ─► assign a partner firm (kind and state must fit) ─► ASSIGNED, firm emailed
Partner ─► start ─► upload signed report ─► findings, one per check ─► REPORT_SUBMITTED
Admin ─► approve ─► COMPLETED + verification_checks (public only for the lister's confirmed findings)
      └► return with a note ─► IN_PROGRESS            Admin ─► cancel ─► CANCELLED + full refund
```

- **Status changes:** every one is a conditional update on the current status. Two people acting at once can't both succeed.
- **Who can read a report:**
  - the requester, once it's approved
  - the assigned firm
  - admins.
- **Partners don't see the requester.** Lettr arranges site access.
- **Registry searches:** `src/integrations/landRecords.ts` defines a `LandRecordsAdapter` for electronic land-registry searches. None is registered yet. Until one is, the portal shows manual-search guidance and the registry-search endpoint returns 501.

### Moderation

Publishing runs `moderationFlagsFor()`, which looks for scam phrases, contact details and duplicate addresses. For sale listings, a hold flag sends the listing to `PENDING_REVIEW`. Three open reports from different people do the same. Rentals record the flags but publish as before. Admin decisions go through `admin.service.ts` and `reports.service.ts`, and are written to `admin_actions`.

### Scheduled jobs

`jobs/scheduler.ts` runs every 5 minutes, holding a Redis lock:

- lapse expired offers and unpaid acceptances;
- release due escrow;
- send inspection reminders;
- expire stale conversations;
- **new:** expire sale listings past `expiresAt`;
- **new:** end promotions and cancel checkouts left unpaid for a day.

Search also checks `expiresAt` and `promotedUntil` against the current time. A late or missing scheduler run (as in the Vercel demo, which has no scheduler) therefore never shows an expired listing or a lapsed promotion.

## Configuration

`apps/api/src/config/env.ts` validates every variable at start-up with Zod. Outside production, a missing service key switches that service to a local fallback (see the README). In production, the API refuses to start without Redis, Paystack, Cloudinary and an email provider.

Paystack is configured only through environment variables, never in code:

- **`PAYSTACK_SECRET_KEY`** is used for API calls, and for checking webhook signatures. Paystack signs each webhook with it.
- **`PAYSTACK_TRANSFER_ENABLED`** turns on payouts.
- **`PAYSTACK_WEBHOOK_SECRET`** is ignored. It is still accepted so older configurations start, with a warning.
- **`PAYSTACK_PUBLIC_KEY`** is accepted but unused. Checkout uses Paystack's hosted page, so no public key reaches the browser.

Purchase workflows (Stage D, research branch only) are switched on with `PURCHASE_WORKFLOWS_ENABLED`, and their partners are chosen with `ESCROW_PROVIDER`, `TRUSTEE_PROVIDER` and `MORTGAGE_PROVIDER`. The API refuses to start with them on in a production deployment that isn't the demo. See [stages/STAGE_D.md](stages/STAGE_D.md).

## Demo mode

On Vercel, `DEMO_MODE=true`:

- the API is bundled into a Next.js route handler;
- Redis is replaced by a PostgreSQL table;
- Paystack, email and uploads are simulated;
- sign-up is off;
- the data is reset nightly.

See [VERCEL.md](VERCEL.md#how-it-works).

## Further reading

- [MARKETPLACE.md](MARKETPLACE.md): the sale and land product rules.
- [DATABASE.md](DATABASE.md): tables, the Stage B migration and constraints.
- [API.md](API.md): endpoints.
- [LOCAL_DEVELOPMENT.md](LOCAL_DEVELOPMENT.md): running and testing it.
- [VERCEL.md](VERCEL.md): deployment.
