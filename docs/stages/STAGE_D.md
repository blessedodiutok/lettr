# Stage D: purchase workflows (research and development)

**Branch:** `stage-d-purchase-workflows` · **Verdict:** Not ready for merge (gated) · **Updated:** 10 December 2026

Stage D explores completing a purchase through Lettr:

- offers and counter-offers
- reservations
- escrow through a licensed partner
- trustee and mortgage partners
- staged payments.

It is research and development only. It lives on its own branch with its own preview and database. **It must not be merged into `development` or `main`** until every gate below is met.

## Gates before any merge

1. **Legal:** a Nigerian property lawyer's written opinion on reservations, deposits and staged payments, and on Lettr's role in them.
2. **Regulatory:**
   - Confirm which licences apply (escrow, trustee, payment service), with Paystack and with the regulators.
   - Confirm that Lettr itself never holds purchase money.
3. **Escrow and trustee:** a signed agreement with a licensed escrow or trustee partner, and their API or process documented.
4. **Business approval:** an explicit decision from the business to launch purchase workflows.

Until then the purchase features stay behind a flag that is off by default. The code also enforces the gate itself: a production deployment that isn't the demo refuses to start with the flag on (see [Safeguards](#safeguards)). Separately, the Stage B marketplace checkout still refuses reservation deposits (`PURPOSE_NOT_PERMITTED`). Purchase money never goes through Paystack or Lettr's ledger.

## Features

| Area | What it does |
| --- | --- |
| Offers | On a home or plot for sale, a buyer (tenant or landlord account, not the lister) makes an offer, says whether they'll pay cash or with a mortgage, and can add a message. Offers below 50% of the asking price are refused. One open offer per buyer per property. An offer lapses after 7 days. |
| Responses | The seller accepts, declines or counters. The buyer can accept a counter-offer or withdraw. A counter-offer gets a fresh 7 days. |
| Agreeing a price | Whoever accepts picks a payment plan: a 5% reservation deposit then the balance, or a deposit, a 45% instalment and the balance. Accepting creates the purchase (`PT-XXXXXX`) and its payment stages, opens an escrow account with the escrow partner and appoints a trustee. If the partner can't open the account, the purchase is cancelled and the caller sees an error (502). |
| Reservation | The buyer has 48 hours to pay the deposit into escrow. Once the escrow partner confirms it, the purchase is **Reserved** for 14 days and the listing shows as under offer. An unpaid reservation lapses automatically. |
| Staged payments | Stages are paid in order, each into the escrow partner's account. Lettr records only what the partner confirms by webhook. |
| Releases | The seller asks for a funded stage to be released and the buyer approves it. The escrow partner then pays the seller. The deposit is released last, with the final stage. When every stage is released, the purchase is **Completed**, the listing is marked sold, its promotions end and other open offers lapse. |
| Cancelling | Buyer or seller can cancel until any money has been released; after that only an admin can, which is recorded in the audit log. Cancelling refunds everything still held, cancels unpaid stages and puts the listing back on the market. A payment that arrives after cancellation is recorded and refunded. |
| Mortgage | For a mortgage purchase, the buyer can check pre-qualification with the mortgage partner. The result and the lender's reference are stored on the purchase. |
| Admin | `/admin/purchases` lists purchases by status. Admins can open any purchase and cancel it. |
| Web | "Make an offer" on sale listings, `/purchases` (offers and purchases), `/purchases/:id` (stages and actions) and the admin list. All are hidden unless `NEXT_PUBLIC_PURCHASE_WORKFLOWS=true`. Every screen is labelled "Research preview" and shows the disclaimer. |

## Architecture

- **Lettr never holds purchase money.**
  - Money moves only between the buyer, the escrow partner and the seller.
  - Lettr stores the state of each stage and sends the partner instructions (open an account, release, refund).
  - Nothing in Stage D uses Paystack or the marketplace ledger.
- **Partner integration points.** These are in `apps/api/src/integrations/purchasePartners.ts`:
  - `EscrowProvider`: `openAccount`, `fundingInstructions`, `release`, `refund`, `verifyWebhook`.
  - `TrusteeProvider`: `appoint`.
  - `MortgageProvider`: `prequalify`.
  - Each provider is chosen by an environment variable (`ESCROW_PROVIDER`, `TRUSTEE_PROVIDER`, `MORTGAGE_PROVIDER`). The only implementations today are `simulated` ones, for previews and tests.
  - Adding a real partner means implementing the interface, reading its credentials from environment variables inside the provider, and adding it to the factory. The service and the routes don't change.
- **Webhooks.**
  - `POST /api/purchases/escrow/webhook` receives the raw body.
  - The provider checks the signature. The simulated one uses HMAC-SHA512 with `ESCROW_WEBHOOK_SECRET`, and refuses everything if no secret is set.
  - Events are idempotent: each is stored in `purchase_events`, unique per provider and event id, so a retried webhook is applied once.
- **State changes are conditional** on the current status, so double clicks and concurrent requests can't both act. The same pattern is used in Stage B and C.
- **One live purchase per property**, enforced by a partial unique index. Accepting a second offer on a reserved property fails cleanly.
- **Listing visibility.** A reserved or sold listing is hidden from the public, as rentals under offer are. A buyer who made an offer on it can still open it, so the link from their purchase works. This is the one change to shared code (`listings.service` `canView`), and it applies only when the feature is on.
- **Scheduled sweep.** `expireStalePurchases` lapses unanswered offers and cancels purchases whose deposit wasn't paid in time. It is registered only when the feature is on.
- **Feature flag.**
  - API: `PURCHASE_WORKFLOWS_ENABLED`. When it's off, every `/api/purchases` route and `GET /api/admin/purchases` answers 404, and the sweep isn't scheduled.
  - Web: `NEXT_PUBLIC_PURCHASE_WORKFLOWS` hides the links and pages. The API flag is the one that matters; the web flag only hides the UI.

### Safeguards

The environment check (`apps/api/src/config/env.ts`) refuses to start the API when:

- `PURCHASE_WORKFLOWS_ENABLED` is on with `ESCROW_PROVIDER=none`, or
- `PURCHASE_WORKFLOWS_ENABLED` is on in production outside demo mode. The message points to this file.

A unit test covers both, and that the routes return 404 when the feature is off.

## Database changes

Migration `20261211120000_stage_d_purchase_workflows` is additive. Nothing existing changes.

- **Enums:** `PurchaseOfferStatus`, `PurchaseFinancing`, `PurchaseStatus`, `PurchaseMilestoneKind`, `PurchaseMilestoneStatus`, `MortgageStatus`.
- **Tables:**
  - `purchase_offers`: the offer, the counter-offer, financing, message, status and expiry.
  - `purchase_transactions`: one per accepted offer. Agreed price, plan, status, the escrow account, trustee and mortgage references, reservation deadlines and cancellation fields.
  - `purchase_milestones`: the payment stages, with the partner's reference and a timestamp for each step.
  - `purchase_events`: every partner event applied, for idempotency and history.
- **Constraints:**
  - `chk_purchase_offer_amounts`: amounts are positive, and a countered offer has a counter amount.
  - `chk_purchase_price` and `chk_purchase_milestone_amount`: positive amounts.
  - `uq_purchase_offer_open`: one open offer per buyer per listing.
  - `uq_purchase_live_per_listing`: one live purchase per listing.
  - Foreign keys to users and listings are `RESTRICT`, so purchase history can't be deleted by accident.
- **Rolling back:** drop the four tables, then the six enums.

## APIs

All of these are on this branch only, and answer 404 unless `PURCHASE_WORKFLOWS_ENABLED` is on.

| Method and path | Who | Notes |
| --- | --- | --- |
| `GET /api/purchases` | Tenant, landlord, admin | The caller's open and past offers, their purchases and the disclaimer |
| `POST /api/purchases/offers` | Buyer | `{ listingId, amount, financing: "CASH" \| "MORTGAGE", message? }`. Errors: `NOT_ON_MARKET`, `NOT_FOR_SALE`, `OFFER_OPEN` (409), `OFFER_TOO_LOW` (400) |
| `PATCH /api/purchases/offers/:id` | Buyer or seller | `{ action: "ACCEPT" \| "REJECT" \| "COUNTER" \| "WITHDRAW", counterAmount?, plan? }`. Accepting returns the new purchase. Errors: `WRONG_STATUS`, `OFFER_EXPIRED` (409) |
| `GET /api/purchases/:id` | Buyer, seller, admin | The purchase, its stages, partner events, `simulated` and the disclaimer |
| `GET /api/purchases/:id/milestones/:milestoneId/funding` | Buyer | How to pay this stage, from the escrow partner. Errors: `OUT_OF_ORDER`, `WRONG_STATUS` |
| `POST /api/purchases/:id/milestones/:milestoneId/simulate-funding` | Buyer | Simulated escrow only (404 otherwise). Stands in for the partner confirming payment |
| `POST /api/purchases/:id/milestones/:milestoneId/request-release` | Seller | Error: `DEPOSIT_RELEASED_LAST` (409) |
| `POST /api/purchases/:id/milestones/:milestoneId/approve-release` | Buyer | Instructs the partner to pay the seller |
| `POST /api/purchases/:id/cancel` | Buyer, seller, admin | `{ reason }` (10–500 characters). Error: `ALREADY_RELEASED` (409) for buyer or seller |
| `POST /api/purchases/:id/mortgage/prequalify` | Buyer | Errors: `NOT_MORTGAGE` (409), `NO_MORTGAGE_PARTNER` (501) |
| `POST /api/purchases/escrow/webhook` | Escrow partner | Signed with `x-escrow-signature`. Events: `milestone.funded`, `milestone.released`, `milestone.refunded` |
| `GET /api/admin/purchases?status=&page=` | Admin | Paginated list |

No existing route changed.

## Risks

- **Regulation and liability are unresolved.** This is the reason for the gates. Taking deposits for property may need an escrow or trustee licence, and a reservation may create legal obligations for the seller. The code assumes a licensed partner holds the money and Lettr only records and instructs. That model has to be confirmed by a lawyer and a regulator.
- **No real partner yet.** The interfaces are guesses at what an escrow, trustee or mortgage partner will offer. A real partner's API may need asynchronous account opening, manual steps, or different release rules. The interfaces are kept small so they can change.
- **Release approval is the buyer's click.** A real transaction needs documents (deed of assignment, Governor's consent, survey) before the final release. Stage C verification and a document checklist should probably gate releases. That is a product decision for after the gates.
- **The listing during a purchase.** The listing is marked under offer while a purchase is reserved. The seller could still archive or edit it; the purchase keeps the agreed price and continues. Locking listing edits during a purchase is a follow-up.
- **Calendar time.** Deadlines (offer validity, 48-hour deposit, 14-day reservation) are calendar time, not business days.
- **Notifications** reuse the existing types (`OFFER_MADE`, `PAYMENT_INITIATED`, `PAYMENT_FAILED`). Purchase-specific notification types and emails would be added before launch.
- **Mobile:** web only.

## Dependencies

- Stage B: sale listings and listing statuses. Stage C is recommended before releases (see Risks).
- A licensed escrow or trustee partner, and optionally a mortgage partner, with an API or an agreed manual process.
- Environment variables only; no credentials in code. `ESCROW_API_KEY` and `ESCROW_WEBHOOK_SECRET` are read by the provider when a real one exists.
- No new npm dependencies.

## Test results (10 December 2026)

| Suite | Result |
| --- | --- |
| Typecheck and lint, all packages | Pass |
| API unit tests | 107 passed, 39 skipped (the skipped ones need a database). Also passes with no `.env`, as in CI. New: the feature answers 404 when off; the environment check refuses an escrow-less or production configuration; price splitting adds up exactly. |
| Web unit tests | 5 passed (route guard) |
| Integration tests against Postgres | 32 passed (14 Stage B, 9 Stage C, 9 Stage D). The Stage D tests cover offer to completion with the deposit released last, and the reserved listing hidden from the public but visible to the buyer; one live purchase per property; cancelling refunds what's held, and a late payment is refunded; only an admin can stop a purchase after a release; unrealistic offers refused; lapsed offers and reservations; webhook signatures; mortgage pre-qualification; and the migration's constraints. The database was confirmed empty afterwards. |
| Demo end-to-end (Playwright, production build in demo mode, purchases on) | 9 of 9 passed locally. The new journey: a buyer offers, the seller (in a second browser) counters, the buyer accepts and pays both stages into simulated escrow, the seller asks for releases with the deposit last, the buyer approves each, the sale completes, and the admin sees it. It is skipped unless `E2E_PURCHASES=1`, because the portfolio demo build in CI keeps purchases off. |
| Web production build | Pass |
| CI | Green on `420a815` (typecheck, lint, unit tests, build; end-to-end with integration tests; portfolio demo) |
| Preview smoke check | On the `420a815` preview, through the API: health ok; the tenant persona offered on the Gwarinpa terrace, the seller accepted a three-stage plan, the deposit was paid into simulated escrow (purchase **Reserved**), mortgage pre-qualification returned **Prequalified**, cancelling refunded the deposit and put the listing back on sale, and an unsigned webhook was refused. This check found that the buyer couldn't open the reserved listing; it was fixed (see Architecture) and covered by an integration test. |

## Deployment

- The preview uses its own database, `lettr_preview_stage_d`. Builds migrate it.
- Purchases are switched on **only for this branch's previews**, with Vercel variables scoped to `stage-d-purchase-workflows`: `PURCHASE_WORKFLOWS_ENABLED`, `ESCROW_PROVIDER`, `TRUSTEE_PROVIDER` and `MORTGAGE_PROVIDER` (`simulated`), and `NEXT_PUBLIC_PURCHASE_WORKFLOWS`. No other environment has them.
- Previews run in demo mode, which the environment check requires before purchases can be on in a production build.
- To try it, sign in from `/demo` as **Tenant**, open "3-bedroom terrace house, Gwarinpa" and make an offer. Sign in as its seller, `amaka@lettr-test.com` (sample password in [LOCAL_DEVELOPMENT.md](../LOCAL_DEVELOPMENT.md)), in another browser to respond.
- **Production:** not to be deployed. If the gates are ever met, the migration is additive and the flag stays off until a real escrow provider is added.

## Merge requirements

- [x] Builds, typechecks, lints; unit, integration and end-to-end tests pass
- [x] Migration applies cleanly to a fresh database and a seeded database
- [x] Rentals, Stage B and Stage C unchanged: their tests all pass on this branch
- [x] No Paystack involvement; partner configuration only through environment variables
- [x] Documented: this file
- [ ] Legal requirements confirmed
- [ ] Regulatory requirements confirmed
- [ ] Escrow and trustee requirements confirmed, with a signed partner
- [ ] Business approval

**Verdict: Not ready for merge.** The code is complete for a research preview, but the four gates are business, legal and regulatory decisions that code can't satisfy.
