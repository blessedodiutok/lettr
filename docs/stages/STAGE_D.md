# Stage D: purchase workflows (research and development)

**Branch:** `stage-d-purchase-workflows` · **Verdict:** Not ready for merge (gated) · **Updated:** 10 December 2026

Stage D explores completing a purchase through Lettr:

- reservations
- escrow through a licensed partner
- trustee and mortgage partners
- staged payments

It is research and development only. It lives on its own branch with its own preview and database. **It must not be merged into `development` or `main`** until every gate below is met.

The full design, the work done and its test results are in this file on the `stage-d-purchase-workflows` branch.

## Gates before any merge

1. **Legal:** a Nigerian property lawyer's written opinion on reservations, deposits and staged payments, and on Lettr's role in them.
2. **Regulatory:**
   - Confirm which licences apply (escrow, trustee, payment service), with Paystack and with the regulators.
   - Confirm that Lettr itself never holds purchase money.
3. **Escrow and trustee:** a signed agreement with a licensed escrow or trustee partner, and their API or process documented.
4. **Business approval:** an explicit decision from the business to launch purchase workflows.

Until then the purchase features stay behind a flag that is off by default, and the API refuses reservation deposits (`PURPOSE_NOT_PERMITTED`).
