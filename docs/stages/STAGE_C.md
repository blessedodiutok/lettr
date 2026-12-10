# Stage C: land verification

**Branch:** `stage-c-verification` · **Verdict:** see [Merge requirements](#merge-requirements) · **Updated:** 10 December 2026

Stage C lets a buyer, or the seller, pay for an independent check of a home or plot for sale:

- a title search at the state land registry
- survey plan charting
- a site visit.

A licensed partner firm does the work and files a signed report. Lettr reviews the report before releasing it. Lettr sells the report; it never guarantees title and never touches the purchase money.

## Features

| Area | What it does |
| --- | --- |
| Packages | Title search (₦50,000, about 7 days), survey check (₦60,000, about 10 days), full land verification (₦120,000, about 14 days). Each package lists its checks. Prices, partner fees and turnaround are in `VERIFICATION_RULES` (`@lettr/utils`). They are placeholders until partner agreements are signed. |
| Ordering | "Get this property verified" on every sale listing. Buyers can order on live listings; the lister can order on their own listing, even before it is published. Payment goes through the existing marketplace checkout (`VERIFICATION_REPORT`). Admins and partners can't order. |
| Partner firms | Admins add firms with their kind (lawyer, surveyor, inspector, registry agent), licence, regulator and the states they cover. They then add staff, who get a `PARTNER` sign-in and an email link to choose a password. A firm can be paused unless it has open work, and one person's access can be turned off. |
| Assignment | Admins assign a paid request to an active firm of the right kind that covers the property's state and has at least one member. The due date follows from the package. Work can be reassigned before it starts. |
| Partner portal | `/partner` lists the firm's assigned work, soonest due first. A request shows the property, the stated title and its reference, the map pin and the checks to do, plus land-records guidance. It never shows who ordered it. The partner starts the work, uploads the signed report and records one finding per check: confirmed, problem found, or couldn't check. |
| Review | Admins approve or return a report. Approving releases it to the requester and records a verification check for each finding. Returning sends a note to the partner, who can resubmit. |
| Privacy | A buyer's report is private to that buyer. The listing only shows a lister's own confirmed findings, as one line naming the firm and its regulator, never the partner's notes. |
| Cancelling | An admin can cancel at any point before completion. A paid request is refunded in full through the Stage B refund path, including the "refund needed" fallback if Paystack refuses. |
| Problems found | If a report finds problems, admins are notified so they can review the listing. |
| Demo | Two sample firms, a partner persona (Folake), and requests at three stages: to assign, in progress and completed. |

## Architecture

- **Payments reuse Stage B.**
  - `verificationRequests.service` creates the request (`AWAITING_PAYMENT`), then calls `marketplacePayments.checkout()`.
  - When Paystack confirms the charge, `processMarketplaceCharge()` moves the request to `PAID` with a conditional update.
  - A refund for any reason cancels the request unless it is already completed.
- **Every status change is conditional** on the current status, so double clicks and concurrent admins can't both act.
- **Duplicates are refunded.** A partial unique index allows one paid, open request per person, listing and package. If a second payment arrives for the same check, applying it fails and it is refunded automatically. A third order is refused before any money is taken.
- **Reports stay private.**
  - Report files are stored like ID documents: in private storage, served through the API to the requester (once released), the assigned firm and admins.
  - Partners never see the requester. Lettr arranges site access.
- **Registry integration point.**
  - `src/integrations/landRecords.ts` defines `LandRecordsAdapter`, with `searchTitle` and an optional `chartSurvey`. Adapters are registered per state.
  - None is registered today: no state registry offers Lettr an API yet.
  - Until one is, the portal shows how to search by hand (for example AGIS for the FCT), and `POST /api/partner/requests/:id/registry-search` returns 501 `NO_REGISTRY_CONNECTION`.
  - Adding a provider means implementing the interface, reading its credentials from environment variables inside the adapter, and registering it. Nothing else changes.
- **Roles.**
  - `PARTNER` is a new role. The web route guard (`proxy.ts`) sends partners to `/partner` and keeps them out of the other roles' areas.
  - `/checkout` is now open to every signed-in role, because buyers pay too.
- **Demo safety.** In demo mode, creating or changing partner firms and their members is blocked, because the shared admin account would collect visitors' contact details.

## Database changes

Migration `20261210120000_stage_c_verification` is additive: two new tables, three new columns and a new role. See [DATABASE.md](../DATABASE.md#stage-c-migration-20261210120000_stage_c_verification) for the full list, constraints and rollback.

## APIs

- **New:**
  - `/api/verification`, for buyers and listers.
  - `/api/partner`, for partner firms.
  - Admin routes under `/api/admin/verification-requests` and `/api/admin/partners`.
- **Changed:**
  - `GET /api/marketplace/pricing` now includes `verificationPackages`.
  - `POST /api/marketplace/payments/:reference/simulate-success` is open to any signed-in payer; the service still checks the payment is theirs.
  - `POST /api/marketplace/payments` with `VERIFICATION_REPORT` returns 400 `USE_VERIFICATION_REQUESTS`.
  - `GET /api/admin/overview` adds verification counts.

Full reference: [API.md](../API.md).

## Risks

- **Partners and pricing are not real yet.**
  - Prices and partner fees are placeholders.
  - Before launch: signed agreements with licensed firms (surveyors registered with SURCON, lawyers called to the bar), confirmed fees and turnaround, and each firm's licence checked with its regulator.
- **Liability.**
  - The disclaimer says a report records what a partner found on a date and is not a guarantee of title.
  - A lawyer should approve that wording, and the partner agreement should cover professional indemnity.
- **Personal data.**
  - Reports can name owners and contain document numbers. They are private, but the retention period and NDPA (Nigeria Data Protection Act) obligations need a policy before launch.
- **Partner invite email.** This needs working email in the environment. The demo blocks invites, and local development prints emails to the log.
- **Turnaround** is counted in calendar days.
- **Overdue work** is shown to admins, but nobody is notified automatically yet.
- **Mobile:**
  - The app shows public checks on sale listings, but ordering and reading reports is web-only.
  - The partner portal is web-only by design.

## Dependencies

- Stage B: the marketplace ledger, checkout, refunds and sale listings.
- Paystack test keys in previews (simulated without keys). Live keys only after the Stage B legal gate.
- Private file storage: Cloudinary authenticated uploads, or local disk in development.
- Email (Resend or SMTP) for partner invites and report-ready emails.
- No new npm dependencies.

## Test results (10 December 2026)

| Suite | Result |
| --- | --- |
| Typecheck and lint, all 7 packages | Pass |
| API unit tests | 104 passed, 30 skipped (the skipped ones need a database). Also passes with no `.env`, as in CI. New: findings must match the package and agree with the outcome; partner fees never exceed prices; demo guard cases. |
| Web unit tests | Route guard: partner area, checkout open to buyers, verifications |
| Integration tests against Postgres | 23 passed (14 Stage B, 9 Stage C). The Stage C tests cover the whole journey (order → pay → webhook retry → assign rules → partner isolation → report validation → return → approve → private checks); a lister's report going public without the partner's notes; a duplicate payment refunded; a cancellation refunded; ineligible orders; partner invites, pausing and access; the registry adapter; and the migration's constraints. The database was confirmed empty afterwards. |
| Demo end-to-end (Playwright, production build in demo mode) | 8 of 8 passed locally, including the new journey: the partner uploads and submits, the admin approves and assigns, the buyer reads the private report, then orders and pays for another check |
| Demo seed and reset | Run twice on a throwaway database: 2 firms, 2 partner users, and requests in `PAID`, `IN_PROGRESS` and `COMPLETED` |
| Web production build | Pass |
| CI | Green on `6715721` (run 48574162134) and on `e2e5c2a` (run 48577937545): typecheck, lint, unit tests, build, end-to-end with integration tests, and the portfolio demo |

## Deployment

- The preview uses its own database, `lettr_preview_stage_c`. Builds migrate it.
- Its sample data was reset on 10 December so that it includes the Stage C samples. `seed-if-empty` doesn't add new samples to a database that already has data.
- To try it, sign in from `/demo` as **Verification partner**, **Admin** or **Tenant** and follow [LOCAL_DEVELOPMENT.md → Verify land](../LOCAL_DEVELOPMENT.md#verify-land-stage-c).
- **Production:** merging needs no manual step beyond the migration, which the build runs. Existing production data gets the new tables empty. The sample firms appear after the next nightly reset.

## Merge requirements

The [BRANCHING.md](../BRANCHING.md) checklist:

- [x] Builds, typechecks, lints; unit, integration and end-to-end tests pass
- [x] Migration applies cleanly to a fresh database, a seeded database and the preview database
- [x] Rentals and Stage B unchanged: their tests all pass on this branch
- [x] Paystack only through environment variables. Verification payments use the same checkout, webhook and refunds.
- [x] Documented: this file, plus the API, database, architecture, marketplace and local-development guides
- [x] CI green on the branch head and the preview smoke-checked. The preview for `e2e5c2a` reported healthy (database and store); demo sign-in as the partner worked; the partner queue showed VR-DEMO02 in progress; pricing listed the three packages; and `/api/purchases` returned 404, so no Stage D code is present.

**Verdict: Ready for development branch merge.**

It is **not yet ready for main**. These business items need to be done first:

- signed agreements with at least one licensed firm per launch state
- confirmed prices and partner fees
- a lawyer's approval of the disclaimer and report wording
- a data-retention policy for reports.

The code needs no change for those, apart from updating `VERIFICATION_RULES`.
