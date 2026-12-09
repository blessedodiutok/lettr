# Development checkpoint: Stage B, marketplace

| | |
| --- | --- |
| **Date** | 9 December 2026 |
| **Branch** | `stage-b-marketplace`, merged into `main` by pull request |
| **Earlier checkpoints** | Tags `phase-1-baseline`, `checkpoint-phase-2`, `archive/vercel-portfolio` |
| **Checks at this point** | `pnpm check` passes in every package (97 API unit tests pass, 7 need `TEST_DATABASE_URL`). Playwright: 6 pass; the 7 demo tests run only in the CI demo job |
| **Live demo** | <https://lettr-ashy.vercel.app>, deployed from `main` |

## Current milestone

**Stage B of the marketplace roadmap is complete:**

- homes for sale and land for sale;
- owner, agent and developer accounts;
- Rent, Buy and Land search;
- sale listing fees and promotions through Paystack;
- reports and a moderation queue;
- the groundwork for verification checks.

Rentals work exactly as before. [MARKETPLACE.md](MARKETPLACE.md) describes the product.

Sales are enquiry-only. Lettr takes no purchase money, deposits or escrow for sales. That would be Stage D, through a licensed partner, after legal advice.

The product is still **not ready for real customers or real money**. See [Before real customers](#before-real-customers).

## Branches

| Branch or tag | State |
| --- | --- |
| `main` | Current code. Every push deploys the Vercel demo |
| `stage-b-marketplace` | Stage B development. Merged into `main` |
| `phase-2`, `vercel-portfolio` | Merged into `main` earlier and deleted. Preserved as the tags `checkpoint-phase-2` and `archive/vercel-portfolio` |

Start new work on a branch from `main`.

## What Stage B changed

| Commit | Scope |
| --- | --- |
| `9b08bd4` | Data model: deal type, lister type, land details, title documents, marketplace payments, promotions, reports, checks. One additive migration |
| `f3ca3cd` | API: sale and land listings, search filters, listing fees, promotions, reports, checks, moderation holds, scheduled expiry |
| `36a2467` | Mobile and API: sale prices, and null rent fields handled |
| `0477aef` | Web: Rent/Buy/Land browsing, sale and land listing pages, lister tools, checkout, admin reports, marketplace and checks |
| Docs | Architecture, database, API, local development and marketplace guides; README, Vercel and this checkpoint updated; CI pushes trigger on `main` only |

[DATABASE.md](DATABASE.md#stage-b-migration-20261209120000_marketplace_stage_b) covers the database changes. In short, every existing listing becomes a rental, and a CHECK constraint keeps rentals' rent terms required.

## Before real customers

- [ ] Legal review: privacy policy, terms, the tenancy agreement, sale listings and the seller's authority declaration. Also holding rent in escrow, and any future reservation deposit.
- [ ] Company and payments: CAC registration, a SCUML certificate if Paystack requires one for property businesses, live Paystack keys tested in staging (rent, a listing fee, a refund).
- [ ] Run the mobile app on Android and iOS devices, including push notifications.
- [ ] Test with live keys in staging: Cloudinary, Resend, Redis, Firebase.
- [ ] Replace the sample marketing content and the placeholder phone number, then set `IS_SAMPLE_CONTENT` to `false`.
- [ ] Error tracking and structured logs.
- [ ] Decide on automatic payouts (`PAYSTACK_TRANSFER_ENABLED`).
- [ ] Rotate any real keys that were ever in this OneDrive-synced folder.

## Known limits of Stage B

- Buyers use a `TENANT` account. It works, but the name is wrong for buyers. A later change could rename the role, or add a buyer label in the interface.
- Agents' and developers' CAC numbers and licences are self-declared and not checked.
- Fees and promotion prices are in code (`MARKETPLACE_RULES`). Changing them needs a deploy.
- A recorded title check is entered by an admin. It is not a land registry search, and the listing page says so.
- Sale browsing and listing are web-only. The mobile app shows sale prices correctly where they appear.
- The sample land listings reuse house photos.
- `PAYSTACK_WEBHOOK_SECRET` is redundant: Paystack signs webhooks with the secret key. Leave it empty.

## Next stages (each needs the owner's go-ahead)

1. **Stage A, launch rentals in Lagos:** everything under [Before real customers](#before-real-customers).
2. **Stage C, verified land:** partner surveyors and lawyers fill in `verification_checks`. Paid verification reports and agent subscriptions build on the `marketplace_payments` purposes that already exist.
3. **Stage D, purchase completion:** only through a licensed escrow partner, and only after legal advice. Lettr never holds purchase money itself.

## Relevant files

| Area | Where |
| --- | --- |
| Rental and marketplace rules, prices | `packages/utils/src/index.ts` (`RENTAL_RULES`, `MARKETPLACE_RULES`) |
| Validation | `packages/zod-schemas/src/index.ts` |
| Listings, search, moderation | `apps/api/src/services/listings.service.ts`, `apps/api/src/repositories/listings.repository.ts` |
| Rent escrow | `apps/api/src/services/payments.service.ts`, `apps/api/src/lib/paystack.ts` |
| Listing fees and promotions | `apps/api/src/services/marketplacePayments.service.ts` |
| Reports and checks | `apps/api/src/services/reports.service.ts`, `verificationChecks.service.ts` |
| Inquiry rules | `apps/api/src/domain/inquiryRules.ts` |
| Background jobs | `apps/api/src/jobs/scheduler.ts` |
| Database | `apps/api/prisma/schema.prisma`, `apps/api/src/demo/sampleData.ts` |
| Web | `apps/web/src/app/` (by role), `apps/web/src/components/` |
| Tests | `apps/api/src/**/*.test.ts`, `apps/web/e2e/` |
| CI | `.github/workflows/ci.yml` |
