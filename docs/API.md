# API reference

The API is Express 5, served under `/api`. Locally that's `http://localhost:4000/api`. The web app calls `/api` on its own origin, and Next.js forwards the call, so the refresh cookie stays first-party. In the Vercel demo, the API runs inside Next.js.

- **Requests:** JSON bodies, validated with the Zod schemas in `packages/zod-schemas`. A request that fails validation gets `400` with `code: "VALIDATION_FAILED"` and `details: [{ field, message }]`.
- **Responses:** `{ "success": true, "data": … }`, or `{ "success": false, "error": "…", "code": "…", "data"?: … }` on failure. Money is a number in Naira.
- **Auth:** send `Authorization: Bearer <access token>`. Refresh with `POST /auth/refresh`, which reads the httpOnly cookie. **Roles:** `TENANT`, `LANDLORD` (owners, agents and developers) and `ADMIN`.

**Stage B is backward compatible.** An existing client that sends no `dealType` gets rentals only, with the same fields as before. Fields were added, never removed or renamed. `annualRent`, `cautionFee` and `moveInCost` are `null` on sale listings, which old clients never receive unless they ask for sales.

## Listings: `/api/listings`

| Method and path | Who | Notes |
| --- | --- | --- |
| `GET /` | Anyone | Search. See the query parameters below. Page 1 also returns `featured` |
| `GET /map` | Anyone | Same filters; compact points with `price` and `dealType` |
| `GET /:id` | Anyone | Listing detail. Adds `checks`: passed checks on the property that haven't expired. `titleReference` is never returned |
| `POST /` | Landlord | Create a draft. Body: `property` and `listing` (see below) |
| `PUT /:id` | Owner of the listing | Update. Can't switch between home and land (`CATEGORY_LOCKED`) or change `dealType` |
| `PATCH /:id/publish` | Owner | Publish. May answer `402 LISTING_FEE_REQUIRED` (`data.amount`), `AUTHORITY_REQUIRED`, or put the listing in `PENDING_REVIEW` |
| `PATCH /:id/archive` | Owner | Take it off the market |
| `PATCH /:id/sold` | Owner | **New.** Sale listings only: status `TAKEN`, closes open conversations |
| `POST /:id/report` | Signed in | **New.** `{ reason, details? }`. You can't report your own listing. One open report per person |
| `DELETE /:id` | Owner | Delete a draft |
| `GET /landlord/mine`, `GET /landlord/mine/:id` | Landlord | Includes `listingFeeRequired`, `expiresAt`, `promotedUntil`, `moderationFlags` |
| `GET /tenant/saved`, `POST`/`DELETE /:id/save` | Tenant | Unchanged |

### Search parameters

| Parameter | Values | Default |
| --- | --- | --- |
| `dealType` | `RENT`, `SALE` | `RENT` |
| `category` | `homes`, `land` | Both |
| `minPrice`, `maxPrice` | Naira | `minRent` and `maxRent` still work as aliases |
| `minSize`, `maxSize` | Square metres | |
| `titleType` | `CERTIFICATE_OF_OCCUPANCY`, `GOVERNORS_CONSENT`, … | |
| `landUse` | `RESIDENTIAL`, `COMMERCIAL`, `MIXED_USE`, `AGRICULTURAL`, `INDUSTRIAL` | |
| `listerType` | `OWNER`, `AGENT`, `DEVELOPER` | |
| `verifiedOnly` | `true` | |
| `state`, `lga`, `area`, `propertyType`, `bedrooms`, `furnishing`, `amenities`, `q`, `sort`, `page`, `limit` | Unchanged | |

Search returns only `ACTIVE` listings whose sale period (`expiresAt`) hasn't ended. Rentals have no end date.

### Create body (additions)

```jsonc
{
  "property": {
    "propertyType": "LAND",                 // new value
    "sizeInSqm": 600,                       // required for land, at least 50
    "titleType": "GOVERNORS_CONSENT",       // optional
    "titleReference": "…",                  // optional, private
    "landDetails": { "landUse": "RESIDENTIAL", "plots": 1, "terrain": "DRY", "isFenced": true, "hasRoadAccess": true }
    // …existing fields. Bedrooms, bathrooms and toilets may be 0 for land
  },
  "listing": {
    "dealType": "SALE",                     // default RENT
    "price": 18000000,                      // required for SALE, at least 500,000
    "isPriceNegotiable": true,
    "authorityConfirmed": true              // must be true to publish a SALE
    // Rentals still send annualRent, cautionFee and availableFrom; price is set to annualRent
  }
}
```

## Marketplace payments: `/api/marketplace` (new)

Listing fees and promotions. Rent is not paid here.

| Method and path | Who | Notes |
| --- | --- | --- |
| `GET /pricing` | Anyone | Listing fee, free allowance, period, promotion plans |
| `POST /payments` | Landlord | `{ purpose: "LISTING_FEE" \| "PROMOTION", listingId, plan? }`. Returns `{ reference, authorizationUrl, simulated, … }` |
| `GET /payments` | Signed in | Your marketplace payments |
| `GET /payments/:reference` | The payer or an admin | One payment |
| `POST /payments/:reference/verify` | The payer | Asks Paystack, and applies the payment if it succeeded. Safe to repeat |
| `POST /payments/:reference/simulate-success` | Landlord | Simulated mode only (no secret key, or demo) |

Refusals:

- `NO_FEE_FOR_RENTALS`: a listing fee for a rental.
- `LISTING_NOT_LIVE`: a promotion for a listing that isn't live.
- `403`: a reservation deposit, which is disabled, or `RENT`.
- `501`: subscriptions and verification reports, which aren't built.

## Payments (rent): `/api/payments`

Unchanged, apart from two points:

- `POST /initiate` refuses a sale listing with `409 RENTALS_ONLY`.
- Rent transactions now carry `purpose: "RENT"` in their Paystack metadata.

`POST /api/payments/webhook` is the single Paystack webhook. It checks the signature, then sends `LTR-MP-` references and non-rent purposes to the marketplace handler. Everything else, including events with no purpose from before Stage B, goes to the rent escrow handler as before.

## Conversations: `/api/inquiries`

Unchanged routes. On a sale listing only `message`, inspection scheduling and `close` are allowed. The offer routes answer `409`. `GET /:id` includes `listing.dealType` and `listing.price`.

## Accounts

- `POST /api/auth/signup` accepts optional `listerType` and `businessName` for landlords.
- `PUT /api/users/me` accepts `landlordProfile.listerType`, `cacNumber`, `professionalLicence` and `officeAddress`.
- `GET /api/users/landlords/:id` returns the lister type and business details.

## Admin: `/api/admin` (admin only)

| Method and path | Notes |
| --- | --- |
| `GET /overview` | Adds `marketplace`: live listings by deal type, held for review, open reports, featured now, open checks, revenue |
| `GET /listings` | New filters `dealType` and `flagged=true`. Rows include `moderationFlags` and `openReports` |
| `PATCH /listings/:id` | Now also approves (`ACTIVE`) or rejects (`SUSPENDED`) a held sale listing |
| `GET /reports`, `PATCH /reports/:id` | **New.** `{ action: "DISMISS" \| "SUSPEND_LISTING", resolution }` |
| `GET /marketplace-payments` | **New.** The fee and promotion ledger |
| `GET /checks`, `POST /checks`, `PATCH /checks/:id` | **New.** Verification checks. Each check covers exactly one of `propertyId` or `userId` |

| `GET /verification-requests`, `GET /verification-requests/:id` | **Stage C.** Paid verification queue, filtered by `status`. The detail includes the firms eligible for the job |
| `PATCH /verification-requests/:id/assign` | `{ partnerId }`. The firm must be active, of the right kind, cover the property's state, and have at least one member |
| `PATCH /verification-requests/:id/review` | `{ decision: "APPROVE" \| "RETURN", note? }`. Approving releases the report and records the checks. Returning needs a note |
| `PATCH /verification-requests/:id/cancel` | `{ reason }`. A paid request is refunded in full |
| `GET /verification-requests/:id/report-file` | The signed report |
| `GET /partners`, `POST /partners`, `PATCH /partners/:id` | Partner firms. A firm with open work can't be paused |
| `POST /partners/:id/members`, `POST …/members/:userId/invite`, `PATCH …/members/:userId/deactivate` | Partner sign-ins. Each member gets an emailed link to set a password |

The other admin routes (verifications, users, disputes, payments, audit log) are unchanged.

## Verification: `/api/verification` (Stage C, tenants and landlords)

| Method and path | Notes |
| --- | --- |
| `GET /listings/:listingId/options` | Packages, prices, what the caller already has under way, and whether they can order |
| `POST /requests` | `{ listingId, package: "TITLE_SEARCH" \| "SURVEY_CHECK" \| "FULL_LAND_VERIFICATION", notes? }`. Creates the request and a `VERIFICATION_REPORT` checkout; responds like `POST /api/marketplace/payments`, plus `verificationRequestId` and `verificationReference`. Errors: `NOT_ELIGIBLE` (409), `ALREADY_REQUESTED` (409) |
| `GET /requests`, `GET /requests/:id` | The caller's paid requests. `report` is null until Lettr approves it |
| `GET /requests/:id/report-file` | The signed report, once released |

## Partner portal: `/api/partner` (PARTNER role)

| Method and path | Notes |
| --- | --- |
| `GET /requests?status=` | The firm's assigned work, soonest due first |
| `GET /requests/:id` | Property and title details, the checks to do, and land-records guidance. No requester details |
| `POST /requests/:id/start` | `ASSIGNED` → `IN_PROGRESS` |
| `POST /requests/:id/registry-search` | Runs the connected registry search for the state. 501 `NO_REGISTRY_CONNECTION` until one is configured |
| `POST /requests/:id/report-file` | Multipart `file`: a PDF or image, up to 5 MB |
| `POST /requests/:id/report` | `{ outcome, summary, findings: [{ kind, result, note, reference? }], inspectedAt? }`. Needs one finding per check in the package, an outcome consistent with the findings, and the file uploaded first |

## Purchases: `/api/purchases` (Stage D, research branch only)

Offers, reservations and staged payments held by an escrow partner. These routes exist only on `stage-d-purchase-workflows` and answer 404 unless `PURCHASE_WORKFLOWS_ENABLED` is on. Full reference: [stages/STAGE_D.md](stages/STAGE_D.md#apis).

## Other routes

These are unchanged by Stage B: `/api/auth` (signup, login, OTP, refresh, logout, password reset), `/api/tenancy`, `/api/uploads`, `/api/reviews`, `/api/notifications`, `/api/users`, `/api/health`, and `/api/demo` (demo mode only). The route files in `apps/api/src/routes/` are the full list.
