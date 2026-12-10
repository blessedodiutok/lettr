# Local development

How to get Lettr running on your own computer, load sample data, run the tests, and try the rental, sale and land journeys in a browser.

Commands are for Git Bash or another POSIX shell, run from the repository root unless a step says otherwise. On Windows PowerShell, set variables with `$env:NAME = "value"` instead of `export`.

## 1. Prerequisites

| Tool | Version | Check |
| --- | --- | --- |
| Node.js | 24 (see `.nvmrc`) | `node -v` |
| pnpm | 11.3 or newer (`corepack enable`) | `pnpm -v` |
| PostgreSQL | 15 or newer, or Docker | `psql --version` or `docker -v` |
| Redis | Optional in development | |

## 2. Clone and install

```bash
git clone https://github.com/blessedodiutok/lettr.git
cd lettr
pnpm install
```

**Check:** the install finishes without errors and `apps/api/node_modules/.prisma` exists. The Prisma client is generated on install. If it isn't, run `pnpm db:generate`.

## 3. Start the database

```bash
docker compose up -d        # PostgreSQL 17 on :5432 (lettr_user / lettr_dev_password / lettr_db) and Redis on :6379
```

Or use your own PostgreSQL and create an empty database.

**Check:** `docker compose ps` shows both containers as healthy.

## 4. Environment variables

```bash
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env.local
cp apps/mobile/.env.example apps/mobile/.env
```

In `apps/api/.env`, set at least:

| Variable | Value |
| --- | --- |
| `DATABASE_URL` | `postgresql://lettr_user:lettr_dev_password@localhost:5432/lettr_db?schema=public` |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` | Two different random strings. Generate each with `node -e "console.log(require('crypto').randomBytes(64).toString('hex'))"` |
| `WEB_URL`, `CORS_ORIGINS` | `http://localhost:3000` |

Leave the Paystack, Cloudinary, Resend, SMTP and Firebase variables empty. The API then runs offline (see the README's "Running without third-party keys"):

- payments open a simulated checkout page;
- uploads are saved in `apps/api/.uploads`;
- emails, including sign-up codes, are printed to the API console.

**Paystack keys:** if you want real test-mode payments, put your own **test** secret key in `PAYSTACK_SECRET_KEY` in `apps/api/.env`. That file is git-ignored. Never commit a key, and never paste one into an issue or chat. The public key isn't needed, because checkout uses Paystack's hosted page.

`apps/web/.env.local` needs `API_INTERNAL_URL=http://localhost:4000` and `NEXT_PUBLIC_APP_URL=http://localhost:3000`.

## 5. Migrations and sample data

```bash
pnpm db:migrate             # applies every migration, including 20261209120000_marketplace_stage_b
pnpm db:seed                # ⚠ deletes everything in the database first, then loads sample data
```

**`pnpm db:seed` empties the database.** Run it only on a database you're happy to lose. For a database you want to keep, run `pnpm --filter @lettr/api exec prisma migrate deploy` and skip the seed.

**Check:** the seed ends with a summary that lists 10 rentals, 2 homes for sale and 2 plots of land, plus the accounts below.

Every sample account uses the password `Lettr@2024!`:

| Who | Email | Use it for |
| --- | --- | --- |
| Admin | admin@lettr-test.com | Verifications, listings, reports, marketplace payments, checks |
| Landlord (owner) | emeka@lettr-test.com, amaka@lettr-test.com | Rentals. Amaka also has a home for sale in Gwarinpa |
| Agent | bisi@lettr-test.com (Adeyemi Realty) | A featured duplex for sale in Ajah, a plot in Ibeju-Lekki |
| Developer | zuma@lettr-test.com (Zuma Estates) | A commercial plot in Lugbe with a passed title check |
| Tenant or buyer | tunde@lettr-test.com, ngozi@lettr-test.com, chidi@lettr-test.com | Renting, enquiring about a sale, reporting. Tunde has a title search in progress and a completed survey report; Ngozi has a paid title search waiting to be assigned |
| Verification partner | folake@lettr-test.com (Okafor & Bello Legal, sample), dayo@lettr-test.com (Coastline Surveys, sample) | The partner portal at /partner. Folake has a title search to finish |

## 6. Run the apps

```bash
pnpm dev                    # API on :4000, web on :3000, Expo dev server
```

To run one app: `pnpm --filter @lettr/api dev` or `pnpm --filter @lettr/web dev`.

**Check:**

- <http://localhost:4000/api/health> returns `"database":true`.
- <http://localhost:3000> shows the home page, with **Rent**, **Buy** and **Land** in the header.

## 7. Try the journeys

### Rent a home (unchanged)

1. Open **Rent** and pick a listing. Sign in as **tunde@** and click **Message**.
2. In another browser profile, sign in as **emeka@**. Open the conversation and **Offer the home**.
3. As Tunde, accept the offer and pay. The simulated checkout has a button that confirms the payment.
4. Both sign the agreement. Emeka marks the keys handed over, and Tunde confirms move-in.

**Check:** the payment shows as released in **Admin → Payments**.

### Browse homes and land for sale

1. Click **Buy**. You should see the featured Ajah duplex in a "Featured" section, then both homes.
2. Click **Land**, then the Lugbe plot.

**Check:** the page shows "Asking price ₦45,000,000", a **Before you pay anything** notice, a passed title document check under **Documents and checks**, and no rent breakdown.

### List a home for sale and pay the listing fee

1. Sign in as **bisi@**. Go to **Listings → New listing** and choose **A home for sale**.
2. Fill in the details, set a price of at least ₦500,000, and tick that you have authority to sell.
3. Add a photo, then click **Pay ₦10,000 and publish**. Bisi has already used the free listing.
4. On the simulated checkout, confirm the payment.

**Check:** the result page says the listing is live, it appears under **Buy**, and **Admin → Marketplace** shows the ₦10,000 listing fee.

### Feature, report and moderate

1. As **bisi@**, click **Feature** on a live listing and pay for 7 days. **Check:** it appears in the Featured section.
2. As **tunde@**, open one of Bisi's listings and click **Report this listing**.
3. As **admin@**, open **Reports** and dismiss or act on it. **Check:** the decision appears in the audit log.

### Verify land (Stage C)

1. As **folake@**, open **Assigned work**, then VR-DEMO02. Upload any PDF, fill in both findings and a summary, and submit.
2. As **admin@**, open **Land verification** and filter to *Report to review*. Open VR-DEMO02 and choose **Approve and release**. Then open VR-DEMO01, choose a firm and click **Assign**.
3. As **tunde@**, open **Verifications**, then VR-DEMO02. **Check:** the report shows, and it says it's private.
4. Still as **tunde@**, open a plot for sale, choose **Get this property verified**, order a package and complete the simulated payment. **Check:** the new request says "Finding a partner".

### Buy through escrow (Stage D, research branch only)

On `stage-d-purchase-workflows`, set `PURCHASE_WORKFLOWS_ENABLED=true` and `ESCROW_PROVIDER=simulated` (plus `TRUSTEE_PROVIDER` and `MORTGAGE_PROVIDER`, optionally) for the API, and `NEXT_PUBLIC_PURCHASE_WORKFLOWS=true` for the web app.

1. As **tunde@**, open "3-bedroom terrace house, Gwarinpa" and choose **Make an offer**.
2. As **amaka@**, open **Offers and sales** and accept or counter it. Whoever accepts picks the payment plan.
3. As **tunde@**, open the purchase and pay each stage with **Pay into escrow (simulated)**. **Check:** after the deposit it says "Reserved".
4. As **amaka@**, ask for each stage to be released; as **tunde@**, approve it. **Check:** the deposit can only be released last, and the purchase then says "Completed" and the listing shows as sold.

### Buy-side conversation

As **tunde@**, message Bisi about a home for sale. **Check:** neither side sees **Offer the home**. Sales are enquiry-only.

## 8. Tests

### Unit tests, typecheck and lint

```bash
pnpm check                  # what CI runs: typecheck, lint and unit tests in every package
```

**Check:** every task passes. The API has about 100 tests, including `marketplace.test.ts` and `marketplace.workflows.test.ts`. A few are skipped unless `TEST_DATABASE_URL` is set.

After changing `packages/types` or `packages/utils`, rebuild them before typechecking the apps, because the apps read their `dist` folders:

```bash
pnpm --filter @lettr/types --filter @lettr/utils build && pnpm --filter @lettr/zod-schemas build
```

### Integration tests (services against a real database)

`apps/api/src/integration/` runs the real services against PostgreSQL. The suite covers:

- the migration's constraints and rental-first search;
- listing fees and promotions applied exactly once, including two at the same moment;
- failed refunds and report holds.

They are skipped unless `TEST_DATABASE_URL` is set. Use a throwaway database:

```bash
createdb lettr_integration
cd apps/api
DATABASE_URL="postgresql://lettr_user:lettr_dev_password@localhost:5432/lettr_integration?schema=public" pnpm exec prisma migrate deploy
TEST_DATABASE_URL="postgresql://lettr_user:lettr_dev_password@localhost:5432/lettr_integration?schema=public" pnpm exec vitest run src/integration
```

**Check:** 14 tests pass. Each run creates its own records under a unique tag and deletes them afterwards. CI runs the suite in the end-to-end job.

### Browser tests (Playwright)

Use a **separate, throwaway database**, because the tests create accounts and listings. Blank the service keys, so that nothing reaches Paystack, Cloudinary or a real mailbox.

```bash
createdb lettr_e2e          # or: docker compose exec postgres createdb -U lettr_user lettr_e2e
export E2E_DB="postgresql://lettr_user:lettr_dev_password@localhost:5432/lettr_e2e?schema=public"

cd apps/api
DATABASE_URL="$E2E_DB" pnpm exec prisma migrate deploy
DATABASE_URL="$E2E_DB" pnpm exec tsx --tsconfig prisma/tsconfig.seed.json prisma/seed.ts

# Terminal 1: the API, with every external service switched off
DATABASE_URL="$E2E_DB" PAYSTACK_SECRET_KEY= CLOUDINARY_CLOUD_NAME= CLOUDINARY_API_KEY= CLOUDINARY_API_SECRET= \
  RESEND_API_KEY= SMTP_HOST= SMTP_USER= SMTP_PASS= REDIS_URL= SCHEDULER_ENABLED=false \
  pnpm exec tsx --conditions=lettr-source src/index.ts > ../../api.log 2>&1

# Terminal 2: the web app
cd apps/web && API_INTERNAL_URL=http://localhost:4000 pnpm exec next dev -p 3000

# Terminal 3: the tests
E2E_API_LOG="$PWD/api.log" pnpm test:e2e
```

- Sign-up codes are read from the API log, so the API's output must go to that file.
- **Leave `SMTP_PORT` as it is.** An empty port fails the API's settings check. Blanking `SMTP_HOST` is enough to switch email off.
- The tests need three files in `apps/web/e2e/fixtures`: `flat.jpg`, `room.jpg` and `id.pdf`. CI downloads them; see the "Fetch test fixtures" step in `.github/workflows/ci.yml`.

**Check:** 6 passed and 7 skipped. The 7 skipped tests are the demo tests, which run only with `E2E_DEMO=1` against a demo build (see [VERCEL.md](VERCEL.md#working-on-the-demo-locally)). The 6 that run are:

- `marketplace.spec.ts`: browsing, and an agent's sale with fee, enquiry, report and promotion;
- `rental-journey.spec.ts`: the full rental;
- `responsive.spec.ts`: three layout checks.

Afterwards, drop the database with `dropdb lettr_e2e`.

## Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| Typecheck says an export from `@lettr/utils` doesn't exist | Rebuild the shared packages (see section 8) |
| A browser test times out waiting for a sign-up code | Email went to a real SMTP server. Blank `SMTP_HOST`, `SMTP_USER` and `SMTP_PASS` |
| The API exits with `SMTP_PORT: expected number` | `SMTP_PORT` was set to an empty value. Remove it, or set it to a number |
| `next-env.d.ts` shows as changed | `next dev` rewrote it. Discard the change with `git checkout -- apps/web/next-env.d.ts` |
| Publishing a sale listing returns 402 | Expected after the lister's first free one. Pay the fee through the checkout |
