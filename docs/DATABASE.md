# Database

PostgreSQL, accessed through Prisma 7 with the `pg` driver adapter. The schema is `apps/api/prisma/schema.prisma`, and the migrations are in `apps/api/prisma/migrations/`.

## Commands

| Command | Where it's used | What it does |
| --- | --- | --- |
| `pnpm db:migrate` | Development | `prisma migrate dev`: applies migrations, and creates one if the schema changed |
| `pnpm --filter @lettr/api exec prisma migrate deploy` | CI, Vercel, any shared database | Applies pending migrations only. Never resets |
| `pnpm db:seed` | Development | ⚠ Truncates every table, then loads the sample data. Refuses to run with `NODE_ENV=production` |
| `pnpm --filter @lettr/api run demo:seed-if-empty` | Vercel build | Loads the sample data only if there are no users yet |
| `pnpm db:studio` | Development | Browse the data |

## Model overview

| Area | Tables |
| --- | --- |
| Accounts | `users`, `landlord_profiles` (also agents and developers), `tenant_profiles`, `verification_documents` |
| Listings | `properties`, `property_photos`, `amenities`, `land_details`, `listings`, `saved_listings` |
| Renting | `inquiries` (conversation and offer), `messages`, `inspection_bookings`, `tenancy_agreements`, `payments` (rent escrow), `payment_disputes`, `receipts`, `reviews`, `maintenance_requests` |
| Marketplace | `marketplace_payments`, `promotions`, `listing_reports`, `verification_checks` |
| Operations | `notifications`, `admin_actions` (the audit log), `KeyValueEntry` (demo only: replaces Redis) |

A **property** describes the place, and a **listing** is the offer to rent it or sell it. A property has at most one listing.

## Stage B migration: `20261209120000_marketplace_stage_b`

The migration only adds things, with one exception: the rent columns become optional. Existing rows are valid before and after it runs, and every existing listing becomes a rental.

### New enums

`DealType` (`RENT`, `SALE`), `ListerType`, `TitleType`, `LandUse`, `LandTerrain`, `PaymentPurpose`, `MarketplacePaymentStatus`, `PromotionPlan`, `PromotionStatus`, `ReportReason`, `ReportStatus`, `VerificationKind`, `VerificationCheckStatus`.

The migration also adds values to existing enums: `ListingStatus` gains `PENDING_REVIEW` and `EXPIRED`, and `PropertyType` gains `LAND`.

### Changed tables

| Table | Change | For existing rows |
| --- | --- | --- |
| `landlord_profiles` | Adds `listerType` (default `OWNER`), `cacNumber`, `professionalLicence`, `officeAddress` | Every landlord becomes an owner |
| `properties` | Adds `titleType` and `titleReference`, both optional | Empty |
| `listings` | Adds `dealType` (default `RENT`) and `price` | `dealType` becomes `RENT`; `price` is backfilled from `annualRent`, then made required |
| `listings` | Adds `isPriceNegotiable`, `expiresAt`, `promotedUntil`, `moderationFlags`, `authorityConfirmedAt` | Defaults: false, null, null, empty array, null |
| `listings` | `annualRent` and `cautionFee` become optional | A CHECK constraint keeps them required for rentals |

### Constraints that protect rentals

```sql
CHECK ("dealType" <> 'RENT' OR ("annualRent" IS NOT NULL AND "cautionFee" IS NOT NULL AND "price" = "annualRent"))
CHECK ("price" > 0)
CHECK (num_nonnulls("userId", "propertyId") = 1)   -- verification_checks: exactly one subject
```

Every rental code path reads `annualRent` and `cautionFee`, so the database refuses a rental without them. `price` always equals the annual rent for a rental, which lets search sort and filter rentals and sales on one column. The API sets it in `listingColumns()` in `listings.service.ts`.

### New tables

| Table | Purpose | Key points |
| --- | --- | --- |
| `land_details` | Land use, plots, terrain, fencing and road access | One per property (unique `propertyId`); deleted with the property |
| `marketplace_payments` | Ledger of what listers pay Lettr: listing fees and promotions | Unique `reference` (`LTR-MP-…`). Status `PENDING` → `SUCCEEDED`, or `FAILED`, `REFUNDED`, `CANCELLED`. Keeps the Paystack response |
| `promotions` | A paid featured period | `PENDING_PAYMENT` → `ACTIVE` → `EXPIRED`. One per payment. `listings.promotedUntil` holds the current end date, for fast search |
| `listing_reports` | Reports from users | `OPEN` → `ACTIONED` or `DISMISSED`, with the resolver and the reason. One open report per person per listing (enforced in `reports.service.ts`) |
| `verification_checks` | Checks on a property or a person | Kind, status, provider, summary, findings, report URL, who performed it |

### New indexes

- `listings (status, dealType, price)`, for search.
- `listings (promotedUntil)` and `listings (expiresAt)`.
- `landlord_profiles (listerType)` and `land_details (landUse)`.
- Lookup indexes on the four new tables.

### Rolling back

There is no down migration. If one were ever needed:

1. Archive every `SALE` listing.
2. Drop the new tables and columns.
3. Make `annualRent` and `cautionFee` required again. The CHECK constraint guarantees that every rental row already has them.

PostgreSQL cannot remove enum values, so `PENDING_REVIEW`, `EXPIRED` and `LAND` would stay. Back up first.

## Stage C migration: `20261210120000_stage_c_verification`

- **Enums:**
  - `PartnerKind`: `LAWYER`, `SURVEYOR`, `INSPECTOR`, `REGISTRY_AGENT`.
  - `VerificationPackage`.
  - `VerificationRequestStatus`: `AWAITING_PAYMENT` → `PAID` → `ASSIGNED` → `IN_PROGRESS` → `REPORT_SUBMITTED` → `COMPLETED`, or `CANCELLED`.
  - `VerificationOutcome`.
  - `UserRole` gains `PARTNER`.
- **`verification_partners`:** firm name, kind, licence number and regulator, the states it works in, contact details, `isActive`, and private notes.
- **`verification_requests`:**
  - The basics: reference (`VR-XXXXXX`), package, status, listing, requester, whether the requester is the lister, price and partner fee.
  - Links: the payment (unique) and the partner.
  - Report fields: outcome, summary, findings (JSON), the private file id, and review and cancellation fields.
  - Timestamps for each step.
- **Changed tables:**
  - `users.partnerId`, which links a `PARTNER` user to their firm.
  - `verification_checks.requestId`.
  - `verification_checks.isPublic`. A buyer's report gives `false`.
- **Constraints:**
  - `chk_verification_request_amounts`: no negative money, and the partner fee is never more than the price.
  - `chk_verification_request_partner`: from `ASSIGNED` onward a request has a partner.
  - `chk_verification_request_report`: a submitted or completed report has an outcome, a summary and findings.
  - Partial unique index `uq_verification_request_open`: one paid, open request per person, listing and package. A second payment fails to apply and is refunded.
- **Rolling back:** drop the two new tables and the three new columns, then the enums. `PARTNER` can't be removed from `UserRole` in Postgres without recreating the type, but it is harmless if unused.

## Stage D migration: `20261211120000_stage_d_purchase_workflows` (research branch only)

Four new tables (`purchase_offers`, `purchase_transactions`, `purchase_milestones`, `purchase_events`) and six enums. It is additive and exists only on `stage-d-purchase-workflows`. Details, constraints and rollback: [stages/STAGE_D.md](stages/STAGE_D.md#database-changes).

## Money

Money columns are `DECIMAL(14,2)` in Naira. The API serialises them as numbers. Rent escrow lives in `payments`, and marketplace charges in `marketplace_payments`. The two never share rows, so escrow reports are unaffected by fees.

## Sample data

`apps/api/src/demo/sampleData.ts` builds the sample data for `pnpm db:seed` and for the Vercel demo:

- 10 rentals at various stages of the rental journey;
- 2 homes and 2 plots for sale (`demo-listing-11` to `demo-listing-14`), one of them featured and one with a passed title check;
- accounts for an admin, two owners, an agent (Bisi, Adeyemi Realty), a developer (Zuma Estates) and three tenants.

Rentals are created by calling the real services, so every state they're in can be reached by the rules. The land samples reuse house photos.

## Test databases

Never run tests or the seed against a database you care about. Use throwaway databases, such as `lettr_e2e` for browser tests and `lettr_demo` for the demo build. Drop them afterwards. The database-backed unit tests run only when `TEST_DATABASE_URL` is set.
