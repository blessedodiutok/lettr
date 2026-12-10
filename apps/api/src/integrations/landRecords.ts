// Integration point for electronic land-records searches (Stage C).
//
// Today no Nigerian state land registry or survey office offers Lettr an API, so every
// title search and survey charting is done by a partner firm in person or through the
// state's own portal, and the partner records the search reference in their report.
//
// When a registry connection becomes available (a state e-GIS API, or a data provider
// with registry access), implement LandRecordsAdapter for it and register it in
// ADAPTERS below. The partner portal then offers an automated search for that state and
// stores the result with the report; nothing else changes. Credentials for an adapter
// come from environment variables only, read inside the adapter, never hardcoded.
// See docs/stages/STAGE_C.md, "Registry integrations".

export interface LandRecordsQuery {
  state: string;
  lga?: string | null;
  titleType?: string | null;
  /** C of O number, registered deed number, or survey plan number. */
  titleReference?: string | null;
  ownerName?: string | null;
}

export interface LandRecordsResult {
  status: "FOUND" | "NOT_FOUND" | "UNAVAILABLE";
  source: string;
  /** The registry's own search or receipt number, for the report. */
  reference?: string;
  registeredOwner?: string;
  encumbrances?: string[];
  underGovernmentAcquisition?: boolean;
  checkedAt: Date;
  /** The provider's raw response, kept with the request for audit. */
  raw?: unknown;
}

export interface LandRecordsAdapter {
  readonly id: string;
  readonly label: string;
  /** States (as in NIGERIAN_STATES) this adapter can search. */
  readonly states: readonly string[];
  /** True when the adapter's credentials are present. */
  isConfigured(): boolean;
  searchTitle(query: LandRecordsQuery): Promise<LandRecordsResult>;
  chartSurvey?(query: LandRecordsQuery): Promise<LandRecordsResult>;
}

/** Registered adapters. Empty until a registry or data provider signs an agreement. */
const ADAPTERS: LandRecordsAdapter[] = [];

/** For tests and for wiring an adapter at start-up. */
export function registerLandRecordsAdapter(adapter: LandRecordsAdapter) {
  const existing = ADAPTERS.findIndex((item) => item.id === adapter.id);
  if (existing >= 0) ADAPTERS.splice(existing, 1, adapter);
  else ADAPTERS.push(adapter);
}

export function clearLandRecordsAdapters() {
  ADAPTERS.length = 0;
}

function manualGuidance(state: string) {
  const office = state === "FCT" ? "Abuja Geographic Information Systems (AGIS)" : `the ${state} State land registry and surveyor-general's office`;
  return `No electronic search is connected for ${state}. Search at ${office}, or through its own online portal, and record the search reference in each finding.`;
}

/** What the partner portal shows for a request's state: an automated search, or how to search by hand. */
export function landRecordsFor(state: string) {
  const adapter = ADAPTERS.find((item) => item.states.includes(state) && item.isConfigured());
  return adapter
    ? { automated: true as const, provider: adapter.label, adapter, guidance: `Automated search available through ${adapter.label}.` }
    : { automated: false as const, provider: null, adapter: null, guidance: manualGuidance(state) };
}
