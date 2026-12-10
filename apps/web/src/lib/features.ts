// Features switched on per deployment. Stage D (purchases) is a research preview: it is
// only ever on in the stage-d-purchase-workflows preview, never in production.
// The API enforces the same switch (PURCHASE_WORKFLOWS_ENABLED); this only hides the UI.

export const PURCHASES_ENABLED = process.env.NEXT_PUBLIC_PURCHASE_WORKFLOWS === "true";
