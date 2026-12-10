# Stage B: homes and land for sale

**Branch:** `stage-b-marketplace` · **Verdict:** Ready for main branch merge (see [Merge requirements](#merge-requirements)) · **Updated:** 10 December 2026

Stage B adds homes and land for sale next to rentals. Lettr lists the property and connects buyer and seller. It never takes or holds money for a sale. Lettr earns from sale-listing fees and paid promotions, both through Paystack.

The first version reached `main` through PR #1. This branch adds hardening on top: payment safety fixes, mobile Buy and Land, local fonts, and integration tests against a real database.

## Features

| Area | What it does |
| --- | --- |
| Deal types | Every listing is `RENT` or `SALE`. Rentals stay the default everywhere, so existing clients and links behave as before. |
| Land | A `LAND` property type with land details: use, plots, terrain, fencing, road access. Sizes are in square metres. |
| Lister accounts | `listerType`: owner, agent or developer. Agents and developers add a business name, CAC number and licence. These are self-declared, and admins can verify them with checks. |
| Selling | Asking price, "negotiable", title document type (C of O, Governor's Consent, deed and so on), and a declaration that the lister may sell. |
| Search | Web and mobile have Rent, Buy and Land modes with their own filters, budgets and wording. Expired sale listings are hidden. |
| Listing fees | One free sale listing per account. After that, ₦10,000 buys 60 days, and renewing adds 60 days to the current end. Rentals stay free. |
| Promotions | Featured for 7 days (₦7,500) or 30 days (₦25,000). Buying again extends the run. A promotion that would outlast the sale period is refused. |
| Moderation | Scam phrases, contact details and duplicates hold a listing for review. Three reports from different people take a sale off the market until an admin decides. Rentals are never taken down by reports. |
| Buyer safety | Every sale page warns against paying before viewing or outside the owner's account. Mobile and web can report a listing. |
| Admin | Sale listings, reports, marketplace payments (with "Mark refunded"), and manual verification checks. |

## Architecture

- **Separate ledger.** Fees and promotions are stored in `MarketplacePayment`. Rent stays in `Payment`, with its escrow rules. The two never mix: a rent charge's reference and purpose keep it on the rent path.
- **Applied exactly once.** The webhook, manual verification and the local simulation all call `processMarketplaceCharge`. It claims the payment row with a conditional update, so a retried webhook does nothing.
- **Atomic periods.** A sale-period extension or a promotion is one SQL statement that adds days to `GREATEST(current end, now)`. Two payments applied at the same moment both count.
- **Refunds that can fail.** When a charge doesn't match the price, or can't be honoured (the listing was suspended or sold), it is refunded. If Paystack refuses the refund, the payment is flagged with `metadata.refundNeeded` and admins are notified. It stays visible until an admin refunds it in Paystack and records that with **Mark refunded**.
- **Webhook signatures** are checked with `PAYSTACK_SECRET_KEY`, as Paystack documents. `PAYSTACK_WEBHOOK_SECRET` is ignored, with a start-up warning if it is set.
- **Promotions follow the listing.** Suspending, selling or taking down a listing cancels its active promotions.
- **Fonts are self-hosted** (`next/font/local`), so builds no longer depend on fetching Google Fonts.

Details: [ARCHITECTURE.md](../ARCHITECTURE.md), [MARKETPLACE.md](../MARKETPLACE.md).

## Database changes

All schema changes are in migration `20261209120000_marketplace_stage_b`, which shipped with PR #1. The hardening adds no migration.

- New enums: `DealType`, `ListerType`, `TitleType`, `LandUse`, `LandTerrain`, `PaymentPurpose`, `MarketplacePaymentStatus`, `PromotionPlan`, `PromotionStatus`, `ReportReason`, `ReportStatus`, `VerificationKind`, `VerificationCheckStatus`.
- New tables: `land_details`, `marketplace_payments`, `promotions`, `listing_reports`, `verification_checks`.
- New columns on listings (`dealType`, `price`, `isPriceNegotiable`, `expiresAt`, `promotedUntil`, `authorityConfirmedAt`), properties (`titleType`, `titleReference`) and landlord profiles (`listerType`, `businessName`, licence fields).
- Check constraints:
  - A rental has its rent terms.
  - A rental's price equals its annual rent.
  - A verification check is about exactly one subject.

Existing rows default to `RENT`, so the migration is backward compatible. See [DATABASE.md](../DATABASE.md).

## APIs

| Endpoint | Who | Purpose |
| --- | --- | --- |
| `GET /api/listings?dealType=SALE&category=homes\|land` | Anyone | Sale search. Without `dealType`, only rentals are returned. |
| `GET /api/marketplace/pricing` | Anyone | Fees and plans, from `MARKETPLACE_RULES` |
| `POST /api/marketplace/payments` | Lister | Start a listing-fee or promotion checkout |
| `GET /api/marketplace/payments[/:reference]`, `POST …/verify` | Payer, admin | Payment status, and checking with Paystack |
| `POST /api/listings/:id/report` | Signed in | Report a listing |
| `GET/PATCH /api/admin/reports…` | Admin | Resolve reports |
| `GET /api/admin/marketplace-payments`, `PATCH …/:id/refunded` | Admin | Ledger, and recording a manual refund |
| `GET/POST/PATCH /api/admin/checks…` | Admin | Manual verification checks |

Reservation deposits return 403 (`PURPOSE_NOT_PERMITTED`), and subscriptions return 501. Full reference: [API.md](../API.md).

## Risks and accepted limits

- **Legal.** Before taking real money for sales, Lettr needs CAC registration, a SCUML certificate if Paystack asks for one, live Paystack keys, and a lawyer's view of sale listings ([MARKETPLACE.md](../MARKETPLACE.md#before-taking-real-money-for-sales)). The demo runs with simulated Paystack.
- **Prices live in code** (`MARKETPLACE_RULES`). Changing them needs a deploy.
- **Agent and developer details are self-declared** until an admin records a check.
- **Accepted minor edge cases:**
  - Two listings published at exactly the same moment could both use the one free sale listing.
  - Paid featured time keeps running while a listing is held for review.
  - An admin reactivating an expired sale listing doesn't extend `expiresAt`.
- **Buyers use the `TENANT` role.** There is no separate buyer account.

## Dependencies

- Paystack: test keys for previews. Live keys only after the legal gate.
- Neon Postgres, with a separate preview database per branch ([BRANCHING.md](../BRANCHING.md)).
- No new npm dependencies.

## Test results (10 December 2026)

| Suite | Result |
| --- | --- |
| Typecheck and lint, all 7 packages | Pass |
| API unit tests | 98 passed (21 skipped: they need a database) |
| Integration tests against Postgres (`src/integration`) | 14 passed. Covers constraints, search, fees (paid once, concurrent renewals), promotion stacking and limits, failed refunds, and report holds. The database was confirmed empty afterwards. |
| Web build | Pass |
| CI run 48567949144 on `3aa1a2a` | Checks, end-to-end (rental journey, marketplace, responsive) and the portfolio demo all passed |

## Deployment

- **Preview:** https://lettr-e9c7ju5rb-hobbitses.vercel.app (`3aa1a2a`). It is behind Vercel Authentication, so use `vercel curl` or sign in to Vercel.
- The preview uses its own database, `lettr_preview_stage_b`. Every build migrates and seeds it.
- **Smoke check:** `/api/health` reports the database and store healthy. Land search returns the two sample plots. A sale page renders "Before you pay anything" and "Documents and checks".
- Production at https://lettr-ashy.vercel.app already has PR #1. Merging this branch adds the hardening, and there is no migration to run.

## Merge requirements

The [BRANCHING.md](../BRANCHING.md) checklist:

- [x] CI green on the branch head
- [x] Migrations apply cleanly on a fresh database and on the preview database
- [x] Rentals unchanged: the rental end-to-end journey and the integration tests pass
- [x] Paystack only through environment variables. Simulated without keys, and webhooks verified with the secret key.
- [x] Preview deployed and smoke-checked
- [x] This document

**Verdict: Ready for main branch merge.** Merge into `development` first. Then merge `development` into `main` through a pull request once the user approves the production deploy. Live sale payments remain off until the legal gate above is met.
