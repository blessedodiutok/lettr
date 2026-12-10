# Branches, previews and merging

`main` is stable and is what runs in production. New work reaches it only through `development`, and only after the checks below pass.

## Branches

| Branch | Purpose | Deploys to | Merges into |
| --- | --- | --- | --- |
| `main` | Stable, production-ready code | Production (<https://lettr-ashy.vercel.app>) | |
| `development` | Integration: stages meet here and are tested together | Its own preview, with its own database | `main`, when a release is approved |
| `stage-b-marketplace` | Stage B: sale and land listings, lister accounts, fees, promotions, moderation | Own preview and database | `development` |
| `stage-c-verification` | Stage C: land and title verification, partners, verification payments | Own preview and database | `development` |
| `stage-d-purchase-workflows` | Stage D: reservations, purchase escrow, trustee and mortgage partners. **Research and development only** | Own preview and database | Nothing until the legal, regulatory and business gates in [stages/STAGE_D.md](stages/STAGE_D.md) are met |

**Tags** record past states: `phase-1-baseline`, `checkpoint-phase-2` and `archive/vercel-portfolio`.

**Dependencies:** Stage C builds on Stage B. Stage D builds on Stage C, because it reuses the partner accounts and the verification results. To keep a stage branch current, merge `development` into it. Don't rebase a branch others may have pulled.

```
stage-b-marketplace ─┐
stage-c-verification ─┼─► development ─► main ─► production
stage-d-purchase-workflows ─╳ (held until approved)
```

## Previews

Every push to a branch gets a Vercel preview. The four long-lived branches each have their own database on the same Neon server: `lettr_preview_development`, `lettr_preview_stage_b`, `lettr_preview_stage_c` and `lettr_preview_stage_d`.

- **Setup:** each branch has branch-specific `DATABASE_URL` and `DATABASE_URL_UNPOOLED` variables on Vercel, marked sensitive.
- **Build:** `scripts/vercel-build.mjs` migrates and seeds a preview only when its database name starts with `lettr_preview_`.
- **Other branches:** previews of any other branch share the production database. They never migrate it or write sample data to it.
- **Fresh data:** a preview database is never reset automatically, because the nightly reset runs on production only. To start a preview again from the sample data, open `/demo` on its URL and click **Reset the demo**.

### Adding a preview database for a new long-lived branch

Run this from the repository root in Git Bash, signed in with `vercel login`:

1. Create the database (`lettr_preview_<slug>`) on the Neon server, with any Postgres client connected to the production `DATABASE_URL_UNPOOLED`. The role Neon creates can create databases.
2. Add the variables, piping each value in so that it never appears on screen:
   ```bash
   <command that prints the URL> | vercel env add DATABASE_URL preview <branch> --sensitive --yes
   ```
   Do the same for `DATABASE_URL_UNPOOLED`. Each URL is the production one with its database name replaced.
3. Push to the branch. The build log should say "This preview has its own database (lettr_preview_<slug>)".

## Before a stage merges into `development`

A finished stage is not automatically ready to merge. Every box must be ticked:

- [ ] `pnpm check` passes: typecheck, lint and unit tests in every package.
- [ ] The integration tests pass against a real database (`TEST_DATABASE_URL`).
- [ ] The browser tests pass, including the rental journey: rentals must still work.
- [ ] Migrations apply to a copy of the current schema, and existing rows stay valid.
- [ ] The rent payment and webhook tests pass, and any new payment purpose has its own tests.
- [ ] The branch preview builds, migrates and passes a manual walk-through.
- [ ] The stage document in `docs/stages/` is complete: features, architecture, database, APIs, risks, dependencies, tests, deployment and merge requirements.
- [ ] No critical issue is open, and the merge-risk assessment in the stage document is acceptable.

The stage document records one of three verdicts: **Not ready for merge**, **Ready for development branch merge** or **Ready for main branch merge**.

## Before `development` merges into `main`

- [ ] Everything above, run on `development` itself.
- [ ] Each stage included has the verdict "Ready for main branch merge".
- [ ] The production database has a backup, or Neon's history covers the migration.
- [ ] After the merge: the production build log shows the migrations applied, `/api/health` is OK, and default search still returns rentals.
