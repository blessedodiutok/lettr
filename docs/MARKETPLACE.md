# Marketplace: homes for sale and land (Stage B)

Lettr started as a rental platform. Stage B adds homes for sale and land for sale, listed by owners, agents and developers. Rentals work exactly as before.

**Sales are enquiry-only.** Buyers and sellers meet on Lettr and complete the purchase themselves, with their own lawyers. Lettr never holds, moves or promises to protect purchase money. It earns from listers instead, through listing fees and promotions.

| | Rentals | Homes for sale | Land for sale |
| --- | --- | --- | --- |
| `dealType` | `RENT` | `SALE` | `SALE` |
| `propertyType` | Any home type | Any home type | `LAND` |
| Headline price | Annual rent (`price` mirrors `annualRent`) | Asking price (`price`) | Asking price (`price`) |
| Money through Lettr | Rent, held in escrow until move-in | None | None |
| Conversation actions | Message, inspection, offer, accept, decline, close | Message, inspection, close | Message, inspection, close |
| Listing fee | Free | First one free, then ₦10,000 for 60 days | Same as homes for sale |
| Stays live | Until archived or let | 60 days, then `EXPIRED` until renewed | Same |

## Who lists

Every lister has the `LANDLORD` role, so the existing permissions, ID verification and dashboards apply unchanged. Their landlord profile now records what kind of lister they are:

| `listerType` | Meaning | Extra profile fields |
| --- | --- | --- |
| `OWNER` (default) | Lists their own property. Every existing landlord is an owner | |
| `AGENT` | Lists for clients | Business name, CAC number, professional licence, office address |
| `DEVELOPER` | Sells their own developments | Same as agents |

Sign-up asks for the lister type and an optional business name. The rest is in **Settings → Lister profile**. Buyers see the type on cards, on the listing page ("Message Bisi (agent)") and on the public profile.

The details are self-declared. Lettr doesn't yet check a CAC number or licence. The `AGENT_REGISTRATION` verification check exists for when it does.

## Listing a property for sale

1. **New listing.** The editor asks what is being listed: a home to rent, a home for sale, or land. `/landlord/listings/new?type=sale` and `?type=land` preselect it.
2. **Details.** Homes need bedrooms, bathrooms and toilets. Land needs a size of at least 50 sqm and a land use, and can record plots, terrain, fencing and road access. Land can't be rented.
3. **Price and documents.** An asking price of at least ₦500,000, whether it's negotiable, and the title document type (C of O, Governor's Consent and so on). The title reference number is stored but never shown publicly.
4. **Authority.** The lister must tick that they own the property or have the owner's written authority to sell it. Without this the API refuses to publish (`AUTHORITY_REQUIRED`).
5. **Publish.** Photos and ID verification are required, as for rentals. A lister's first sale listing is free. After that, publishing returns `402 LISTING_FEE_REQUIRED` and the web app opens the listing-fee checkout.
6. **Automatic checks.** Before going live, the listing is checked for scam phrases, contact details in the text, and the same address listed by someone else. A sale listing that matches goes to `PENDING_REVIEW` until an admin approves it. A rental that matches still publishes, as before, and the flags are recorded for admins.

A live sale listing shows "Live until …". The lister can **Feature** it, **Extend** it (pay for another 60 days on top), **Mark as sold** (status `TAKEN`, open conversations are closed) or archive it. When the period ends, the scheduler sets it to `EXPIRED`, and **Renew and publish** puts it back for a new fee.

## Buying

- `/listings` has three modes: **Rent** (default, unchanged), **Buy** (`?dealType=SALE&category=homes`) and **Land** (`?dealType=SALE&category=land`). The header and footer link to all three.
- Buy and Land filters: price range, size, title document, land use, lister type, and verified listers only.
- Featured listings appear in a separate section above the first page of results, marked as paid.
- A sale page replaces the rent breakdown with the asking price. It also shows a **Before you pay anything** notice: inspect in person, use your own lawyer, search the title at the land registry, and never pay a deposit to secure a viewing.
- **Documents and checks** lists the title document type and any check Lettr has recorded as passed, such as a title document check. It says plainly that these are not a legal search.
- Signed-in users can **Report this listing** (scam, misleading, already sold, duplicate, wrong price, offensive, other), on the web or in the app.

## Fees and promotions

Prices live in `MARKETPLACE_RULES` in `packages/utils/src/index.ts`. They're served to the apps from `GET /api/marketplace/pricing`.

| What | Price | Notes |
| --- | --- | --- |
| Rental listing | Free | `rentalListingFee: 0` |
| First sale or land listing | Free | `freeSaleListings: 1`, counted per lister |
| Each later sale or land listing | ₦10,000 for 60 days | Also the price to renew or extend |
| Featured for 7 days | ₦7,500 | Active listings only, rentals included |
| Featured for 30 days | ₦25,000 | A second promotion starts when the first ends. A sale listing can't be featured past the end of its sale period: extend it first |

Payment goes through Paystack as a separate charge from rent:

1. `POST /api/marketplace/payments` creates a `marketplace_payments` row (status `PENDING`) and a Paystack transaction with a `LTR-MP-` reference. Its metadata carries `purpose`, which is `LISTING_FEE` or `PROMOTION`.
2. The lister pays on Paystack and returns to `/checkout/result?reference=…`. That page verifies the payment and shows the outcome.
3. The webhook, or the verify call, whichever comes first, marks the payment `SUCCEEDED` exactly once and applies it. A listing fee publishes the listing or extends its period. A promotion sets `promotedUntil`.
4. If the payment can't be applied (wrong amount or currency, or the listing was suspended), it is refunded in full, and the lister and admins are notified. If Paystack refuses the refund, the payment is marked **Refund needed** in **Admin → Marketplace** until an admin refunds it in Paystack and clicks **Mark refunded**.

Without a Paystack secret key outside production, or in demo mode, the checkout opens `/checkout/simulate` instead. A checkout left unpaid for a day is cancelled by the scheduler.

The ledger also has purposes that aren't built:

| Purpose | Today |
| --- | --- |
| `AGENT_SUBSCRIPTION`, `DEVELOPER_SUBSCRIPTION`, `VERIFICATION_REPORT` | `501 Not built yet` |
| `RESERVATION_DEPOSIT` | `403`. Disabled until a lawyer confirms Lettr may take one |
| `RENT` | `403` on this endpoint. Rent goes through `/api/payments` and escrow, unchanged |

## Moderation

| Trigger | Sale listing | Rental |
| --- | --- | --- |
| Scam phrase, contact details, or the same address from another lister | Held in `PENDING_REVIEW` | Publishes; flags recorded |
| Same address listed again by the same lister | Publishes with a `DUPLICATE_OWN` flag | Same |
| Reports from 3 different people | Taken off the market (`PENDING_REVIEW`, flag `REPORTED`) | Admins notified |

Admins work from four places:

- **Listings:** filter by rent or sale and by "flagged", see the flags and open reports, and **Approve** or **Reject** held listings. Approving a held sale listing starts a fresh 60-day period.
- **Reports:** dismiss a report (a listing held only by reports goes back on the market), or suspend the listing. Suspending closes every open report on it and ends any promotion.
- **Marketplace:** every listing fee and promotion payment, with status and reference.
- **Checks:** record a verification check against a property or a person, and update its status. A `PASSED` property check appears on the public listing.

Every admin decision is written to the audit log.

## Verification checks

`verification_checks` records a check on a property or a person. The kinds are `IDENTITY`, `OWNERSHIP`, `TITLE_DOCUMENT`, `LAND_SURVEY`, `REGISTRY_SEARCH`, `PHYSICAL_INSPECTION` and `AGENT_REGISTRATION`. Each check has a status, a provider (default `LETTR`), a summary and optional findings.

Admins can enter checks by hand. Since Stage C, checks are also created when a paid verification report is approved:

- Buyers and listers order a title search, a survey check or a full land verification on any sale listing.
- A licensed partner firm does the work and files the report.
- Lettr reviews the report before releasing it.

A buyer's report stays private to them. A lister's confirmed findings show on the listing as one line. See [stages/STAGE_C.md](stages/STAGE_C.md).

**A recorded check is not a legal search or a guarantee of title.** The listing page says so.

## What Stage B doesn't do

- Take or hold any purchase money, deposit or escrow for a sale.
- Agent or developer subscriptions. The data model has room for them. Paid verification reports arrived in Stage C.
- Check CAC numbers, licences or title documents automatically.
- Listing a property for sale from the mobile app. The app browses Rent, Buy and Land, shows sale details and the buyer safety notice, and lets buyers report a listing; listers use the website.

## Where it lives

| Area | Files |
| --- | --- |
| Rules, prices, labels | `packages/utils/src/index.ts` (`MARKETPLACE_RULES`, `HOLD_FLAGS`, `formatListingPrice`) |
| Validation | `packages/zod-schemas/src/index.ts` (`listingIssues`, `ListingSearchSchema`, `InitiateMarketplacePaymentSchema`) |
| Listings, publishing, moderation | `apps/api/src/services/listings.service.ts`, `apps/api/src/repositories/listings.repository.ts` |
| Fees and promotions | `apps/api/src/services/marketplacePayments.service.ts`, routed from the webhook in `payments.service.ts` |
| Reports and checks | `apps/api/src/services/reports.service.ts`, `verificationChecks.service.ts` |
| Expiry and promotion end | `apps/api/src/jobs/scheduler.ts` (`expireSaleListings`, `endPromotions`) |
| Sale rules in conversations | `apps/api/src/domain/inquiryRules.ts` (`RENTAL_ONLY`) |
| Web | `apps/web/src/components/listings/`, `components/landlord/MarketplaceDialogs.tsx`, `app/(landlord)/checkout/`, `app/(admin)/admin/{reports,marketplace,checks}/`, `lib/marketplace.ts` |
| Tests | `apps/api/src/domain/marketplace.test.ts`, `apps/api/src/services/marketplace.workflows.test.ts`, `apps/web/e2e/marketplace.spec.ts` |

## Before taking real money for sales

- A lawyer's opinion on listing property for sale, on the authority declaration, and on any future reservation deposit.
- CAC registration, plus a SCUML certificate if Paystack requires one for this business category.
- Live Paystack keys, tested in staging with a real listing fee and a real refund.
- Decide whether "Tenant" is still the right name for an account that buys.
