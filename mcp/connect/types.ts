// Connect domain types. Field names mirror the Connect REST API
// (`/api/programs/`, `/api/opportunities/`, …) introduced in commcare-connect
// PR #1135 (2026-04-30): the automation endpoints that replaced the previous
// HTML-form-driven authoring flow.

import type { DashboardReadStatus } from './backends/html-scrape.js';

export interface Program {
  id: string;                          // UUID (Connect's `program_id`)
  int_id?: number;                     // ConnectProd legacy integer id, IF a response ever carries `id`.
                                       // In practice it is always absent (ace#3213): Connect's
                                       // ProgramResponseSerializer emits no `id`, the HTML form and every
                                       // program page key on the UUID, and only the OAuth `export` API
                                       // (labs' token, not ACE's session) emits the integer. Resolve it via
                                       // labs `labs_context` (connect-program-setup Step 6a). Same Program
                                       // row as the UUID — NOT a labs-minted id. Recorded as `connect_int_id`.
  name: string;
  slug?: string;
  description: string;
  delivery_type: number | string;      // slug or int FK; the API accepts either
  budget: number;
  currency: string;                    // ISO 4217 code
  country: string;
  start_date: string;                  // YYYY-MM-DD
  end_date: string;                    // YYYY-MM-DD
  organization_slug?: string;
  /** Connect's Σ(total_budget) over the program's opportunities (PM home "Allocated Budget"); only with include_allocated_budget. Undefined = unknown. */
  allocated_budget?: number;
}

/**
 * A row returned by `connect_list_programs`. Connect's program LIST page
 * only renders name + description; the six config fields below do not
 * appear in that HTML at all. Unhydrated rows therefore carry `null` —
 * never a typed zero that a caller could mistake for a real value
 * (jjackson/ace#1089: `budget: 0` read as "no headroom"). Rows that
 * matched a `name` filter ARE hydrated via a per-row `getProgram` and
 * carry real values.
 */
export interface ProgramListRow extends Omit<
  Program,
  'delivery_type' | 'budget' | 'currency' | 'country' | 'start_date' | 'end_date'
> {
  delivery_type: number | string | null;
  budget: number | null;
  currency: string | null;
  country: string | null;
  start_date: string | null;
  end_date: string | null;
}

export interface Opportunity {
  id: string;                          // UUID (`opportunity_id`)
  int_id?: number;                     // ConnectProd legacy integer id (`id` in the API response).
                                       // Same Opportunity row as the UUID — ConnectProd predates UUIDs
                                       // and still exposes both. This is the integer the labs/synthetic
                                       // surfaces and the `/a/<org>/opportunity/<int>/` Playwright URLs use;
                                       // it is NOT a labs-minted id. Recorded as `connect_int_id` in run_state.
  program_id?: string;
  // The program's NAME, scraped off the opportunity dashboard (ace#1550) —
  // the only program key any opportunity READ surface carries. `program_id`
  // is set on the create path only; no read path can populate it, so a caller
  // scoping a sum to one program matches on this and must treat a non-unique
  // program name as unknown.
  program_name?: string;
  /**
   * Whether the DASHBOARD half of a `get_opportunity` read produced an answer
   * (ace#1637). `total_budget`, `start_date`, `program_name` and the app-wire
   * ids come only from that page, and each degrades to `undefined` when its
   * card is absent — which made "not in a program / no budget stated"
   * indistinguishable from "could not read the page". Only `'ok'` licenses
   * reading those fields' absence as a fact about the opportunity. Set by
   * `get_opportunity` (and therefore on every hydrated `list_opportunities`
   * row); undefined on an unhydrated list row, where nothing was attempted.
   * See `classifyDashboardRead` in `mcp/connect/backends/html-scrape.ts`.
   */
  dashboard_read?: DashboardReadStatus;
  name: string;
  short_description?: string;          // undefined when the read surface does not carry it (ace#3585)
  description: string;
  organization_slug?: string;          // LLO org executing the opp (`organization` in API)
  // Display NAME of the holding org, from a program-manager org's list page
  // (ace#2506). Only unhydrated `list_opportunities` rows read at a PM org
  // carry it; there `organization_slug` is the listing org, not the holder.
  holding_organization_name?: string;
  // `managed` / `active` are OPTIONAL because the opportunity LIST page does
  // not carry them. `list_opportunities` leaves them undefined rather than
  // fabricating `true` / `false`, which is what made the single-active-opp
  // WARN structurally unable to fire (ace#1022). `get_opportunity` parses
  // both for real; pass `hydrate: true` to list to get them.
  managed?: boolean;
  start_date?: string;
  end_date?: string;
  /** Set by `update_opportunity` when it moved `end_date`: what still ends earlier (end-date-check.ts). */
  end_date_warnings?: string[];
  total_budget?: number;
  is_test?: boolean;
  active?: boolean;
  currency?: string;
  country?: string;
  // App snapshots — populated by `create_opportunity` / `get_opportunity`.
  // Empty `learn_modules` / `deliver_units` arrays mean the HQ sync hasn't
  // run yet (or was rolled back).
  learn_app?: AppSnapshot;
  deliver_app?: AppSnapshot;
}

export interface AppSnapshot {
  cc_domain: string;                   // HQ project space slug
  hq_host?: string;                    // HQ server the app link points at, when read from Connect's page
  cc_app_id: string;                   // bare HQ app id (32-char hex)
  name: string;                        // human app name (resolved by Connect from HQ)
  learn_modules?: LearnModuleSnapshot[];
  deliver_units?: DeliverUnitSnapshot[];
}

export interface LearnModuleSnapshot {
  id: number;
  slug: string;
  name: string;
  description: string;
  time_estimate: number;
}

export interface DeliverUnitSnapshot {
  id: number;
  slug: string;
  name: string;
}

export type ProgramApplicationStatus = 'invited' | 'applied' | 'accepted' | 'declined';

export interface ProgramApplication {
  program_application_id: string;      // UUID
  program: string;                     // program UUID
  organization: string;                // LLO org slug
  status: ProgramApplicationStatus;
}

/**
 * Verification flags as exposed by the legacy
 * `/opportunity/<id>/verification_flags_config/` HTML form. This page is NOT
 * part of PR #1135's automation API — `setVerificationFlags` still goes
 * through the session-cookie HTML POST. v1 surfaces the top-level toggles
 * only; per-deliver-unit checks and per-form-field rules are best-effort.
 */
export interface VerificationFlags {
  duplicate?: boolean;
  gps?: boolean;
  catchment_areas?: boolean;
  /**
   * GPS radius (in meters) for the catchment-area / location-based
   * verification check. Surfaced through the form's `location` numeric
   * input on `/opportunity/<id>/verification_flags_config/`. Default 10m
   * (the form's pre-filled value); typical PDD specs are 100-500m.
   *
   * 0.13.240: renamed from `location: boolean` (which was misleading —
   * the form field has always been a number, never a boolean). Added
   * to fix the malaria-itn-fgd `gps-verification-radius` Decisions Log
   * row not being settable through the atom.
   */
  gps_radius_meters?: number;
  form_submission_start?: string;        // HH:MM:SS
  form_submission_end?: string;          // HH:MM:SS
  deliver_unit_checks?: DeliverUnitCheck[];
  form_field_rules?: FormFieldRule[];
}

export interface DeliverUnitCheck {
  deliver_unit_id: number;
  check_attachments?: boolean;
  /**
   * Minimum time to complete the form, in MINUTES — the unit the form's own
   * help text states ("Minimum time to complete form (minutes)").
   */
  duration_minutes?: number;
  /**
   * @deprecated Misnomer — REJECTED at the backend (ace#1013). The field is
   * minutes, so a caller honouring this name and converting a 6-minute floor
   * to `360` set a SIX HOUR floor, silently making the gate unfirable. Kept in
   * the shape only so the rejection can fire instead of the value being
   * stripped and no duration written at all.
   */
  duration_seconds?: number;
  id?: number;  // existing row PK; omit for new
}

export interface FormFieldRule {
  name: string;
  question_path: string;
  question_value: string;
  deliver_unit_id: number;
  id?: number;
}

export interface PaymentUnit {
  /**
   * **HTML-scraped path (`listPaymentUnits`):** display index from
   * the `payment_unit_table` page (1, 2, 3...) — *not* the server
   * integer ID. The server integer ID is not rendered in the
   * listing. The `payment_unit_uuid` field (below) is the only stable
   * identifier scrapable from the table (extracted from the row's
   * `payment_unit/<UUID>/edit` href; verified live 2026-05-06).
   *
   * **REST path:** server integer ID.
   *
   * Issue tracking: jjackson/ace#106 finding 5.
   */
  id: number;
  payment_unit_id?: number;             // legacy display id
  /**
   * UUID extracted from the row's edit link in the `payment_unit_table`
   * HTML (e.g. `aece2d58-bc28-41c0-ba77-5b4155652202`). Populated only
   * by the HTML-scrape path (`listPaymentUnits`). Useful for
   * downstream lookups against `/payment_unit/<uuid>/edit/` and as a
   * stable cross-run identifier when the integer server ID isn't
   * available. Undefined on the REST path.
   */
  payment_unit_uuid?: string;
  name: string;
  description: string;
  /**
   * Per-delivery amount paid to the FLW. Required at create time, but the
   * Connect `payment_unit_table` HTML does NOT display this column — only
   * Total Deliveries and Max Daily are shown. So `listPaymentUnits` cannot
   * round-trip `amount` from the table parse alone; it returns `undefined`
   * for this field. Read-side recovery needs the per-PU edit form (TODO)
   * or a future REST GET endpoint. Producers (REST `createPaymentUnits`,
   * Playwright `postPaymentUnitForm`) preserve `amount` on the returned
   * shape because they have it from the input args.
   */
  amount?: number;
  org_amount?: number;
  /**
   * **Unreliable on the HTML-scraped path (`listPaymentUnits`).** The
   * `payment_unit_table` page renders Total/Daily as a combined cell
   * that the scraper has historically mislabeled; verified live
   * 2026-05-15 against `malaria-itn-fgd/20260514-2352` Phase 4 where
   * `max_total=120, max_daily=30` was returned for a PU created with
   * `max_total=10, max_daily=2`. **Use the create-response equality
   * check** (compare `createPaymentUnit` return value against the input
   * args) rather than `listPaymentUnits` read-back to verify these
   * fields. REST path returns server values verbatim and IS reliable.
   * Issue tracking: jjackson/ace#106 finding 5 / turmeric-20260503-0835.
   */
  max_total?: number;
  /** **Unreliable on the HTML-scraped path.** See `max_total` JSDoc. */
  max_daily?: number;
  start_date?: string;
  end_date?: string;
  /**
   * **Unreliable on the HTML-scraped path (`listPaymentUnits`).** The
   * `payment_unit_table` page does not surface the deliver-unit list
   * — `listPaymentUnits` returns `[]` regardless of the actual
   * required_deliver_units configured. Use the create-response equality
   * check on `createPaymentUnit` (or the per-PU edit form via the
   * `payment_unit_uuid` link) to round-trip this field. REST path
   * returns server values verbatim and IS reliable.
   */
  required_deliver_units: number[];     // DU ids (server snake_case)
  optional_deliver_units: number[];
}

export interface DeliverUnit {
  /**
   * **HTML-scraped path (`listDeliverUnits`):** display index from
   * the `deliver_unit_table` page (1, 2, 3...) — *not* the server
   * integer ID. Connect's HTML for this listing does not expose the
   * server ID anywhere on the page (verified live 2026-05-06 against
   * leep-paint-collection opp `f14d8c5d-…` — no data-* attrs, no
   * hrefs, no hidden inputs).
   *
   * **REST path:** server integer ID (when this type is populated by
   * a future REST endpoint).
   *
   * For passing into `payment_unit.required_deliver_units`, prefer
   * `server_id` (which `listDeliverUnits` populates by reading the
   * create-payment-unit form's checkbox values). Issue tracking:
   * jjackson/ace#106 finding 5 (server-side fix needed to expose IDs
   * in the listing directly).
   */
  id: number;
  /**
   * Server-side primary key suitable for
   * `payment_unit.required_deliver_units` and `optional_deliver_units`.
   *
   * **HTML-scraped path:** populated opportunistically by
   * `listDeliverUnits` via a second fetch of the create-payment-unit
   * form (where Connect renders the PK as the `value` attribute on
   * each deliver-unit checkbox). When the second fetch fails (auth, 5xx,
   * sync-deliver-units precondition not satisfied), the field stays
   * `undefined` and callers fall back to the `id`+name mapping that
   * `createPaymentUnit` does internally.
   *
   * **REST path:** identical to `id` (REST returns the server PK as
   * the canonical identifier).
   *
   * Added 0.13.126. Before this, callers had to recover the server PK
   * from the create-time response of `connect_create_payment_unit` —
   * a chicken-and-egg gap that produced ad-hoc form-scrape probes per
   * Phase 4 run (see jjackson/ace#106 finding 5).
   */
  server_id?: number;
  name: string;
  slug?: string;
  app_form_xmlns?: string;
}

export interface Invite {
  id: string;
  program_id: string;
  organization: string;                 // LLO org slug
  status: ProgramApplicationStatus;
  sent_at?: string;
}

export interface Invoice {
  id: string;
  opportunity_id: string;
  organization_name: string;
  amount: number;
  currency: string;
  status: 'draft' | 'pending' | 'paid' | 'cancelled';
  period_start?: string;
  period_end?: string;
  created_at?: string;
}

/**
 * A row of Connect's `<select name="delivery_type">`. Deliberately has NO
 * `slug`: the only source ACE can read (the programme-create form) renders
 * `value` + label and nothing else, and a slug derived from the label is a
 * guess about a value Connect owns (dimagi-internal/ace#2865 — the guess was
 * right for 18 delivery types and wrong for the 19th). Pass `id` to
 * `connect_create_program`.
 */
export interface DeliveryType {
  id: number;
  name: string;
}

/**
 * A single accepted worker's authoritative Learn progression, scraped from
 * Connect's `WorkerLearnView` fragment
 * (`GET /a/<domain>/opportunity/<opportunity_id>/workers/learn/`).
 *
 * `modules_completed_pct` is Connect's `OpportunityAccess.learn_progress`
 * (`unique_completed_modules / LearnModule.count × 100`) — the value that
 * gates Deliver. Deliver unlocks ONLY at 100% (`completed_learn_date` is set
 * only then); the assessment passing is orthogonal. So `learn_complete` is
 * the field a Phase-6 QA check must assert, NOT `assessment_status`.
 */
export interface WorkerLearnRow {
  name: string;
  /** OpportunityAccess.learn_progress, 0–100 (e.g. 80.0 for 4/5 modules). */
  modules_completed_pct: number;
  /** True iff pct ≥ 100 OR Connect rendered a Completed-Learning date. */
  learn_complete: boolean;
  /** Connect's `completed_learn_date`; null when < 100% (rendered "—"). */
  completed_learning_date: string | null;
  /** Assessment outcome; null when Connect renders "—" (not yet taken). */
  assessment_status: 'passed' | 'failed' | null;
}

export interface LearnProgress {
  domain: string;
  opportunity_id: string;
  /** Total Learn modules, when observable; the fragment does not carry it. */
  learn_modules_total?: number;
  workers: WorkerLearnRow[];
}

/**
 * A single accepted worker's authoritative DELIVERY progression, scraped from
 * Connect's `WorkerDeliverView` fragment
 * (`GET /a/<domain>/opportunity/<opportunity_id>/workers/deliver/`).
 *
 * The Deliver counterpart to {@link WorkerLearnRow}, and the answer to
 * dimagi-internal/ace#1066: Phase 6's Deliver smoke could return `pass` while
 * the visit sat unsent in the device's local outbox, because nothing read the
 * server back. `delivered` is that read — it is Connect's count of submitted
 * deliveries for this worker + payment unit, so `delivered >= 1` is the
 * assertion that a delivery actually EXISTS server-side.
 *
 * `approved` is stronger still: a delivery can be submitted and then rejected
 * by verification, so `delivered >= 1` does not prove payability. It is NOT,
 * however, a criterion `app-test-cases.yaml` declares — no `approved` /
 * "one payment unit registers" criterion exists in that artifact (ace#1667).
 * And it is structurally unreachable on any opportunity whose deliver-unit
 * duration floor exceeds a machine-speed Maestro walk, because Connect
 * correctly REJECTS the sub-floor visit. So `delivered >= 1` is the hard
 * assertion, and `approved >= 1` is conditional on the walk being able to
 * clear that floor — see `skills/app-screenshot-capture/SKILL.md` Step 5's
 * `deliver-gate` block for the branch and its measurement.
 *
 * Mirrors jjackson/ace#897's lesson on the Learn side: the device is not
 * authoritative about completion — Connect is.
 */
export interface WorkerDeliverRow {
  name: string;
  /** Payment-unit label this row is scoped to (one row per worker+unit). */
  payment_unit: string | null;
  /** Deliveries submitted to Connect. The `>= 1` gate for "it left the device". */
  delivered: number;
  /** Deliveries that passed verification. The `>= 1` gate for "a unit registered". */
  approved: number;
  /** Deliveries rejected by verification. */
  rejected: number;
  /** Completed count from the progress bar (e.g. 2 of 5). */
  progress_completed: number | null;
  /** Max/target count from the progress bar (e.g. 2 of 5). */
  progress_total: number | null;
  /** Connect's "Last active" cell, verbatim; null when rendered blank. */
  last_active: string | null;
}

export interface DeliverProgress {
  domain: string;
  opportunity_id: string;
  workers: WorkerDeliverRow[];
}

/**
 * Honesty envelope for a list read off a SERVER-PAGINATED Connect page.
 *
 * Connect paginates its list views at `DEFAULT_PAGE_SIZE = 20`
 * (`commcare_connect/utils/tables.py:17`) and a single GET returns page 1 with
 * nothing in the payload saying so. A caller summing a column over that page
 * gets a confident number computed from a fifth of the data — which is exactly
 * how `connect-program-setup` Step 4a could under-count a program budget and
 * skip the raise it exists to perform (dimagi-internal/ace#1590).
 *
 * So every paginated list read reports what it actually saw. `complete: false`
 * means rows exist that are NOT in the returned array; a caller that aggregates
 * must treat its result as UNKNOWN, never as a smaller-but-valid total.
 */
export interface ListingCompleteness {
  /** `true` iff every row the server holds for this listing was read. */
  complete: boolean;
  /** Rows read from the full listing, BEFORE any client-side filter. */
  total_count: number;
  /** How many pages were actually fetched. */
  pages_fetched: number;
  /** The `page_size` requested per page. */
  page_size: number;
  /** `paginator.num_pages` as the page itself declared it, when it did. */
  declared_pages?: number;
  /** Set only when `complete` is false — why the walk stopped short. */
  truncated_reason?: string;
}
