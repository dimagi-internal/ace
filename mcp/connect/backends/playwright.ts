import type { APIRequestContext, APIResponse } from 'playwright';
import type { ConnectClient } from '../client.js';
import type {
  ListingCompleteness,
  Opportunity,
  PaymentUnit,
  Program,
  ProgramApplication,
  VerificationFlags,
} from '../types.js';
import {
  HttpError,
  ConnectValidationError,
  ConnectError,
  UnsupportedVerificationFlagError,
  CrossOrgCreateUnsupportedError,
  VerificationPagePmOnlyError,
  VerificationRuleDeliverUnitChangedError,
  VerificationDurationNotPersistedError,
  OrganizationCreateRejectedError,
  ConnectLoginRedirectError,
} from '../errors.js';
import { assertFundsAtLeastOneUser } from '../opportunity-capacity.js';
import {
  BudgetRaiseRefusedError,
  CanopyBudgetConfirmations,
  confirmationText,
  planBudgetRaise,
  type BudgetConfirmations,
  type BudgetRaisePreview,
} from '../budget-raise.js';
import { parseReceivedInvitations } from '../../../lib/connect-orgs.js';
import { parseProgramAllocatedBudget } from '../../../lib/connect-program-allocated-budget.js';
import type { PlaywrightSession } from '../auth/playwright-session.js';
import { parseOrgMemberTable, parsePendingInviteTable, type OrgMemberRow } from '../../../lib/connect-member-table.js';
import { parseWorkersTable, findInviteByPhone } from '../../../lib/connect-flw-invites.js';
import { parseMicroplanningAssignees } from '../../../lib/connect-microplanning-assignees.js';
import { toConnectQuestionPath } from '../../../lib/connect-question-path.js';
import {
  decodeHtmlEntities,
  extractFormCsrfToken,
  extractFormFieldValues,
  extractFormFieldValueLists,
  parseFormJsonRules,
  type PersistedFormFieldRule,
  parseDeliverUnitChecks,
  type PersistedDeliverUnitCheck,
  isCheckboxChecked,
  parseOpportunityDashboard,
  classifyDashboardRead,
  extractDisabledFormFieldNames,
  scopeToFormContaining,
  extractUuidFromPath,
  parseDeliveryTypeOptions,
  normalizeDeliveryTypeLabel,
  parseProgramsList,
  parseOpportunitiesList,
  parseTablePagination,
  parseInvitesList,
  parseProgramApplicationCounters,
  parseProgramInviteOrgOptions,
  parseOrganizationHomeName,
  parseFormErrors,
  parseFormErrorsByField,
  parseDeliverUnitTable,
  parseDeliverUnitFormCheckboxes,
  parsePaymentUnitTable,
  parseWorkerLearnTable,
  parseWorkerDeliverTable,
  djangoSlugify,
  parseHeaderMemberships,
  parseOrgSlugFromCreateRedirect,
} from './html-scrape.js';
import { endDateWarnings, parseClaimEndDates } from '../end-date-check.js';

/**
 * Page size requested when walking Connect's paginated opportunity list.
 *
 * Upstream honours ONLY `PAGE_SIZE_OPTIONS = [20, 30, 50, 100]`
 * (`commcare_connect/utils/tables.py`); `get_validated_page_size` silently
 * falls back to `DEFAULT_PAGE_SIZE = 20` for any other value, so this must
 * stay one of those four. 100 is the largest, minimising round-trips.
 */
const OPPORTUNITY_LIST_PAGE_SIZE = 100;

/**
 * Serialize a form body for `request.post({ form })`. A plain record when every
 * value is single (the common case, and what the unit-test harnesses capture);
 * a `FormData` with repeated keys when a checkbox group submits several values
 * — a record cannot carry a repeated key, and joining values would post one
 * bogus value instead (dimagi-internal/ace#2863).
 */
export function toPostForm(form: Record<string, string | string[]>): Record<string, string> | FormData {
  if (!Object.values(form).some(Array.isArray)) return form as Record<string, string>;
  const fd = new FormData();
  for (const [k, v] of Object.entries(form)) {
    for (const one of Array.isArray(v) ? v : [v]) fd.append(k, one);
  }
  return fd;
}

/** The `form_json` rows (id + deliver units) a POST body is about to submit. */
export function postedFormJsonRules(
  form: Record<string, string | string[]>,
): Array<{ id: string; name: string; deliver_unit_ids: string[] }> {
  const out: Array<{ id: string; name: string; deliver_unit_ids: string[] }> = [];
  for (const k of Object.keys(form)) {
    const m = k.match(/^form_json-(\d+)-id$/);
    if (!m) continue;
    const i = m[1];
    const du = form[`form_json-${i}-deliver_unit`];
    const name = form[`form_json-${i}-name`];
    out.push({
      id: String(form[k]),
      name: Array.isArray(name) ? name[name.length - 1] : (name ?? ''),
      deliver_unit_ids: du == null ? [] : (Array.isArray(du) ? du : [du]).filter((v) => v !== ''),
    });
  }
  return out;
}

/**
 * Existing rules (matched by row PK) whose deliver-unit set differs between
 * `before` and `after`. Rules absent from `after` are not reported — this
 * guards against MOVING a payment rule, which is silent; a deleted rule is
 * visible in the count.
 */
export function deliverUnitMoves(
  before: Array<{ id: string; name: string; deliver_unit_ids: string[] }>,
  after: Array<{ id: string; name: string; deliver_unit_ids: string[] }>,
): Array<{ id: string; name: string; before: string[]; after: string[] }> {
  const afterById = new Map(after.filter((r) => r.id).map((r) => [r.id, r]));
  const norm = (xs: string[]) => [...xs].sort().join(',');
  const moved: Array<{ id: string; name: string; before: string[]; after: string[] }> = [];
  for (const b of before) {
    if (!b.id) continue;
    const a = afterById.get(b.id);
    if (!a) continue;
    if (norm(a.deliver_unit_ids) !== norm(b.deliver_unit_ids)) {
      moved.push({ id: b.id, name: b.name, before: [...b.deliver_unit_ids], after: [...a.deliver_unit_ids] });
    }
  }
  return moved;
}

/**
 * Hard stop on the page walk so a server that ignores `page` can never spin
 * forever. At 100 rows/page this covers 5,000 opportunities in one org —
 * far beyond any real ACE org — and the loop normally exits much earlier on
 * a short page.
 */
const OPPORTUNITY_LIST_MAX_PAGES = 50;

/** Upstream `DEFAULT_PAGE_SIZE` — the smallest page a NON-final page can be. */
const CONNECT_DEFAULT_PAGE_SIZE = 20;

/**
 * django-tables2 `prefixed_page_field` with the default empty table prefix.
 * Only a fallback: the real name is read off the rendered footer, because a
 * table with a prefix ignores a bare `?page=` entirely.
 */
const OPPORTUNITY_LIST_DEFAULT_PAGE_FIELD = 'page';

/**
 * Max hydrate fetches in flight at once.
 *
 * Hydration is 2 GETs per row, and it used to be bounded by accident: the
 * listing stopped at 20 rows, so `Promise.all` fanned out ~40 requests. Now
 * that the walk is exhaustive, an org like `ai-demo-space` (114 opportunities
 * at ace#938 time) would fan out ~230 in one burst against a single Playwright
 * request context. Correct-and-exhaustive must not mean unbounded.
 */
const OPPORTUNITY_HYDRATE_CONCURRENCY = 8;

/**
 * `Promise.all`-shaped map with a fixed concurrency ceiling. Results keep the
 * input order; the first rejection propagates, as with `Promise.all`.
 */
async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    for (;;) {
      const i = next++;
      if (i >= items.length) return;
      out[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

/**
 * Build a structured ConnectValidationError from a 200-with-errorlist response
 * body. Tries field-keyed parsing first (preferred); falls back to the flat
 * list. If neither finds anything, returns a single-line "rejected" stub so
 * the caller still gets a typed validation error rather than an opaque 500.
 */
function validationErrorFromHtml(html: string, contextLabel: string): ConnectValidationError {
  const fields = parseFormErrorsByField(html);
  const flat = parseFormErrors(html);
  if (Object.keys(fields).length === 0 && flat.length === 0) {
    return new ConnectValidationError([`${contextLabel}; no errorlist found`]);
  }
  const messages = flat.length ? flat : Object.values(fields).flat();
  return new ConnectValidationError(messages, fields);
}

/**
 * Read atoms wrapped in `withSessionRetry` (dimagi-internal/ace#3312, #3405).
 * Writes are deliberately absent: re-running a write flow after a partial
 * POST is not safe to do blindly. A write that meets the sign-in page still
 * throws `ConnectLoginRedirectError` from the guarded request — it just is
 * not retried.
 */
export const SESSION_RETRY_READS = [
  'listPrograms',
  'getProgram',
  'listDeliveryTypes',
  'listOpportunities',
  'getOpportunity',
  'getLearnPassingScore',
  'getVerificationFlags',
  'listDeliverUnits',
  'listPaymentUnits',
  'listInvites',
  'listReceivedInvitations',
  'getProgramApplicationDirectory',
  'listFlwInvites',
  'listOrgMembers',
  'listInvoices',
  'getInvoice',
  'getLearnProgress',
  'getDeliverProgress',
  'listMicroplanningAssignees',
] as const;

/** True when `url` (absolute or relative to `baseUrl`) is Connect's sign-in page. */
export function isConnectSignInUrl(url: string | undefined, baseUrl: string): boolean {
  if (!url) return false;
  try {
    return /^\/accounts\/login\/?$/.test(new URL(url, baseUrl).pathname);
  } catch {
    return false;
  }
}

/**
 * Throw `ConnectLoginRedirectError` when a response is Connect's sign-in page:
 * a 3xx whose `Location` is `/accounts/login/` (`maxRedirects: 0` callers), or
 * a followed redirect whose final URL is it. Never let the sign-in page be
 * parsed as a page with zero rows (dimagi-internal/ace#3312).
 */
export function assertNotSignInPage(res: APIResponse, baseUrl: string, where: string): void {
  const status = res.status();
  if (status >= 300 && status < 400) {
    const location = typeof res.headers === 'function' ? res.headers()['location'] : undefined;
    if (isConnectSignInUrl(location, baseUrl)) throw new ConnectLoginRedirectError(where);
  }
  const finalUrl = typeof res.url === 'function' ? res.url() : undefined;
  if (isConnectSignInUrl(finalUrl, baseUrl)) throw new ConnectLoginRedirectError(where);
}

/**
 * Wrap an `APIRequestContext` so every GET checks its response with
 * `assertNotSignInPage`. One choke point instead of a check per atom: every
 * Playwright-backed page read — the read atoms AND the form GETs that open a
 * write flow — goes through `PlaywrightBackend.request`. POSTs are left to
 * their callers, which already classify their own redirects (e.g.
 * `createOrganization`'s not-an-org-URL check).
 */
export function guardSignInRedirects(request: APIRequestContext, baseUrl: string): APIRequestContext {
  return new Proxy(request, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (prop !== 'get' || typeof value !== 'function') {
        return typeof value === 'function' ? value.bind(target) : value;
      }
      return async (url: unknown, options?: unknown) => {
        const res: APIResponse = await value.call(target, url, options);
        assertNotSignInPage(res, baseUrl, `GET ${typeof url === 'string' ? url : '<request>'}`);
        return res;
      };
    },
  });
}

export interface PlaywrightBackendOptions {
  baseUrl: string;
  csrfToken: string;
  request: APIRequestContext;
  /**
   * Optional session reference. When supplied (the production wiring),
   * the backend resolves `request` lazily from `session.getContext()` on
   * every call so a `RestBackend.reauth()`-driven `session.invalidate()`
   * (which closes the underlying BrowserContext) doesn't leave THIS
   * backend holding a dead `APIRequestContext`. Pre-0.13.17 the
   * constructor-bound `opts.request` went stale on every reauth and
   * subsequent Playwright reads failed with `apiRequestContext.get:
   * Target page, context or browser has been closed`. Tests can omit
   * it; the lazy resolver falls back to the constructor-bound handle.
   */
  session?: PlaywrightSession;
  /** Where a person's yes to a budget raise is asked for and checked. Default: canopy-web. */
  budgetConfirmations?: BudgetConfirmations;
}

/** The CSV Connect's payment import reads (header names from visit_import.py PAYMENT_COLS, lowercase-matched). */
export function buildPaymentsCsv(rows: Array<{ username: string; amount: number; payment_date?: string; payment_method?: string; payment_operator?: string }>): string {
  const cell = (v: unknown) => {
    const t = v == null ? '' : String(v);
    return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  const head = ['Username', 'Payment Amount', 'Payment Date (YYYY-MM-DD)', 'Payment Method', 'Payment Operator'];
  for (const r of rows) {
    if (!r.username) throw new ConnectValidationError(['every payment row needs a username']);
    if (!Number.isFinite(r.amount) || r.amount < 0) throw new ConnectValidationError([`payment amount for ${r.username} must be a non-negative number`]);
    if (r.payment_date && !/^\d{4}-\d{2}-\d{2}$/.test(r.payment_date)) throw new ConnectValidationError([`payment date for ${r.username} must be YYYY-MM-DD`]);
  }
  const lines = rows.map((r) => [r.username, r.amount, r.payment_date ?? '', r.payment_method ?? '', r.payment_operator ?? ''].map(cell).join(','));
  return [head.join(','), ...lines].join('\n') + '\n';
}

/** The payment-import status modal: still running (it polls itself), or finished with these row errors. */
export function parsePaymentImportModal(html: string): { finished: boolean; errors: string[] } {
  const running = /hx-trigger="every/.test(html);
  const errors = [...html.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/g)]
    .map((m) => m[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  return { finished: !running, errors };
}

async function httpErrorFor(res: APIResponse, urlPath: string, method: string = 'GET'): Promise<HttpError> {
  let body = '';
  try { body = await res.text(); } catch { /* swallow */ }
  const contentType = res.headers()['content-type'];
  return new HttpError(res.status(), `${method} ${urlPath}`, body, contentType);
}

/**
 * Parse all <option> elements out of a select/HTMX-fragment HTML blob.
 * Used for hq_server resolution, api_key dropdown, and learn/deliver app
 * dropdowns where the value attribute is the actual form payload.
 */
/**
 * The one page that renders `learn_app_passing_score`.
 *
 * It is the PROGRAM-scoped init-edit form (`OpportunityInitUpdateForm`), NOT
 * the `/a/<org>/opportunity/<id>/edit` form `updateOpportunity` posts and NOT
 * the read-only detail page `getOpportunity` scrapes — neither of those
 * renders the field at all. Shared by the getter and the setter so a URL
 * change cannot leave one reading a page the other does not.
 */
function learnPassingScoreEditPath(
  organizationSlug: string, programId: string, opportunityId: string,
): string {
  return `/a/${organizationSlug}/program/${programId}/opportunity/${opportunityId}/init/edit/`;
}

function parseSelectOptions(html: string): Array<{ value: string; text: string }> {
  const opts: Array<{ value: string; text: string }> = [];
  for (const m of html.matchAll(/<option[^>]*value=["']([^"']*)["'][^>]*>([^<]*)<\/option>/g)) {
    opts.push({ value: m[1], text: m[2].trim() });
  }
  return opts;
}

/**
 * Extract the opp's integer FK from a form HTML's HTMX `Sync Deliver Units`
 * button. Connect's UI uses two id namespaces for the same opportunity:
 * a UUID exposed in REST URLs and the JSON-API responses, and an integer
 * primary key embedded in HTMX hx-* attributes. This helper finds the
 * int id from the create-PU form's sync button without needing a separate
 * lookup atom.
 *
 * Looks for the canonical pattern:
 *   <button ... hx-post="/a/<org>/opportunity/<int_id>/sync_deliver_units/">
 *
 * Returns null if the button isn't present (Connect UI changed, or this
 * isn't a create-PU form). Callers should treat null as a soft signal —
 * skip the sync precondition rather than halting.
 */
function extractOppIntIdFromForm(html: string): number | null {
  const m = html.match(/hx-post="\/a\/[^"\/]+\/opportunity\/(\d+)\/sync_deliver_units\//);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/**
 * Resolve a caller-friendly hq_server label or URL ("prod" / "india" / "eu" /
 * full URL) against Connect's <select name="hq_server"> options on the
 * create-opportunity form. Returns the int FK as string (e.g. "1") or
 * undefined if no match.
 *
 * Connect's Knockout-driven form select looks like:
 *   <option value="1">CommCareHQ (https://www.commcarehq.org)</option>
 *   <option value="2">India (https://india.commcarehq.org)</option>
 *   <option value="3">CommCareHQ EU (https://eu.commcarehq.org)</option>
 *
 * We parse it from the form HTML rather than hardcoding so this tracks
 * any Connect-side server-list changes without code edits.
 */
function resolveHqServer(formHtml: string, label: string): string | undefined {
  const sel = formHtml.match(/<select[^>]*name=["']hq_server["'][^>]*>([\s\S]*?)<\/select>/);
  if (!sel) return undefined;
  const opts = parseSelectOptions(sel[1]);
  const lc = label.toLowerCase();
  // Strip protocol + trailing slash to make URL inputs match the URL fragment
  // Connect renders inside the option text (e.g. "https://www.commcarehq.org"
  // → "www.commcarehq.org").
  const lcHost = lc.replace(/^https?:\/\//, '').replace(/\/$/, '');
  for (const o of opts) {
    if (!o.value || o.value === '' || o.value === 'None') continue;
    // direct int match
    if (o.value === label) return o.value;
    // URL or hostname appears in option text
    if (o.text.toLowerCase().includes(lcHost)) return o.value;
    // shorthand mapping
    if (lc === 'prod' && /www\.commcarehq\.org/i.test(o.text)) return o.value;
    if (lc === 'india' && /india\.commcarehq\.org/i.test(o.text)) return o.value;
    if (lc === 'eu' && /eu\.commcarehq\.org/i.test(o.text)) return o.value;
  }
  return undefined;
}

/**
 * Build the truncated label Connect uses to display an HQ API key in the
 * api_key dropdown: first 4 + "..." + last 4 hex chars.
 */
function truncatedKeyLabel(rawKey: string): string {
  return `${rawKey.slice(0, 4)}...${rawKey.slice(-4)}`;
}

// Pre-0.10.47: this file kept `NotImplementedError` + a `stub()` helper for
// the eight write atoms (`createProgram`, `createOpportunity`, etc.) that
// the REST backend handled. Since 0.10.55 we ship real HTML-form fallbacks
// for those atoms so the composite can recover when REST returns 404 (PR
// #1135 not yet deployed to prod).
//
// 0.10.82 rewired `createOpportunity` against a live HTMX probe of
// connect.dimagi.com (the prior 0.10.81 implementation 500'd because it
// sent a `program` field the form doesn't accept and tried to drive a
// `/finalize/` step that requires payment units which don't exist yet at
// create time). The current implementation is single-step:
//   1. Register the HQ API key with Connect (HTMX add_api_key/) → int FK
//   2. Resolve learn/deliver app ids via GET /hq/applications/...
//   3. POST /a/<org>/opportunity/init/ with the resolved values; capture
//      the new opp UUID from the 302 redirect (target is the wizard's
//      next step `/payment_units/create`).
// `registerHqApiKey` lives as a private helper. Payment-unit creation,
// dates / budget, and activation are handled by separate atoms that the
// orchestrator runs after this one.

/**
 * Playwright HTTP-only Connect backend — handles atoms that don't yet have
 * REST endpoints in commcare-connect (reads, edits, verification flags,
 * invoices, deliver/payment-unit listings).
 *
 * For mutations: GET the form page → extract CSRF + prefilled values → POST
 * the merged set. Connect's edit and config pages use Knockout/Alpine for
 * presentation but post normal Django form data.
 *
 * For reads: GET the list/detail/table page → parse with helpers from
 * html-scrape.ts.
 *
 * Concurrency: this class assumes the caller serializes calls (the MCP
 * server uses a promise-chain serializer) so CSRF rotation can't race.
 *
 * History: pre-0.10.47, this backend also handled the eight write atoms
 * that PR #1135 covered (createProgram, createOpportunity, etc.). Those
 * moved to `rest.ts` once the automation API shipped — saving ~600 lines
 * of HTML-form scraping.
 */
/**
 * Which requested verification flags have NO backing input on the live
 * `verification_flags_config/` page (dimagi-internal/ace#1013).
 *
 * Pure over the fetched HTML, deliberately: the page IS the authority on what
 * Connect can enforce today, so the guard cannot go stale the way a hardcoded
 * denylist of the five removed fields would — if Connect restores `gps`, this
 * stops firing with no code change.
 *
 * Only TRUTHY requests are checked. `duplicate: false` against a page with no
 * `duplicate` input is a no-op that already matches the caller's intent, so
 * flagging it would be a false positive on callers that pass explicit falses.
 */
export function findUnsupportedVerificationFlags(
  html: string,
  flags: VerificationFlags,
): { flag: string; expected_input: string }[] {
  const has = (re: RegExp) => re.test(html);
  const exact = (name: string) => new RegExp(`name=["']${name}["']`);
  const out: { flag: string; expected_input: string }[] = [];

  const simple: [keyof VerificationFlags, string][] = [
    ['duplicate', 'duplicate'],
    ['gps', 'gps'],
    ['catchment_areas', 'catchment_areas'],
  ];
  for (const [flag, input] of simple) {
    if (flags[flag] && !has(exact(input))) out.push({ flag, expected_input: input });
  }
  // `gps_radius_meters` writes the form's numeric `location` input.
  if (flags.gps_radius_meters != null && !has(exact('location'))) {
    out.push({ flag: 'gps_radius_meters', expected_input: 'location' });
  }
  // Time-window fields (these DO still exist — the probe is general, so it
  // would catch their removal too rather than silently no-op'ing).
  if (flags.form_submission_start && !has(exact('form_submission_start'))) {
    out.push({ flag: 'form_submission_start', expected_input: 'form_submission_start' });
  }
  if (flags.form_submission_end && !has(exact('form_submission_end'))) {
    out.push({ flag: 'form_submission_end', expected_input: 'form_submission_end' });
  }
  for (const c of flags.deliver_unit_checks ?? []) {
    if (c.check_attachments && !has(/name=["'][^"']*check_attachments["']/)) {
      out.push({ flag: 'deliver_unit_checks[].check_attachments', expected_input: 'deliver_unit-<i>-check_attachments' });
      break;
    }
  }
  for (const c of flags.deliver_unit_checks ?? []) {
    if (c.duration_minutes != null && !has(/name=["']deliver_unit-\d+-duration["']/)) {
      out.push({ flag: 'deliver_unit_checks[].duration_minutes', expected_input: 'deliver_unit-<i>-duration' });
      break;
    }
  }
  if (flags.form_field_rules?.length && !has(/name=["']form_json-/)) {
    out.push({ flag: 'form_field_rules', expected_input: 'form_json-<i>-*' });
  }
  return out;
}

/**
 * Requested `deliver_unit_checks[].duration_minutes` that do NOT read back on
 * their deliver unit (dimagi-internal/ace#2945). `persisted_minutes: null`
 * means no row for that unit was on the page at all.
 */
export function durationMismatches(
  requested: Array<{ deliver_unit_id: number; duration_minutes?: number }>,
  persisted: PersistedDeliverUnitCheck[],
): Array<{ deliver_unit_id: number; requested_minutes: number; persisted_minutes: number | null }> {
  const out: Array<{ deliver_unit_id: number; requested_minutes: number; persisted_minutes: number | null }> = [];
  for (const c of requested) {
    if (c.duration_minutes == null) continue;
    const row = persisted.find((p) => p.deliver_unit_id === Number(c.deliver_unit_id));
    const got = row ? row.duration_minutes : null;
    if (got !== Number(c.duration_minutes)) {
      out.push({
        deliver_unit_id: Number(c.deliver_unit_id),
        requested_minutes: Number(c.duration_minutes),
        persisted_minutes: got,
      });
    }
  }
  return out;
}

export class PlaywrightBackend implements ConnectClient {
  constructor(private opts: PlaywrightBackendOptions) {
    // Route every read atom through the one invalidate-and-retry wrapper.
    // The list is pinned against the ConnectClient read surface by
    // test/mcp/connect/unit/playwright-session-expiry.test.ts.
    const self = this as unknown as Record<string, (args: unknown) => Promise<unknown>>;
    for (const name of SESSION_RETRY_READS) {
      const inner = self[name];
      self[name] = (args: unknown) => this.withSessionRetry(() => inner(args));
    }
  }

  /**
   * Lazily resolved `APIRequestContext`. When wired to a session
   * (production), returns the session's current request handle so that
   * `RestBackend.reauth()` (which closes the underlying BrowserContext
   * via `session.invalidate()` and then rebuilds via
   * `session.getContext()`) doesn't strand THIS backend on a dead
   * handle. Pre-0.13.17 the constructor cached `opts.request` as a
   * private field, and any reauth path silently broke every subsequent
   * Playwright read with `apiRequestContext.get: Target page, context
   * or browser has been closed`. Falls back to the constructor-bound
   * handle when no session was supplied (the test path).
   */
  private get request(): APIRequestContext {
    const live = this.opts.session?.peekRequest();
    return guardSignInRedirects(live ?? this.opts.request, this.opts.baseUrl);
  }

  /** In-flight re-login shared by concurrent reads (see `withSessionRetry`). */
  private relogin?: Promise<void>;

  /**
   * Run a READ with one-shot recovery from a mid-session expiry
   * (dimagi-internal/ace#3312). The guarded `request` throws
   * `ConnectLoginRedirectError` when Connect answers with its sign-in page;
   * here we invalidate the session, log in again via `session.getContext()`
   * and run the read once more. A second sign-in page throws — a read never
   * returns rows parsed from the sign-in page.
   *
   * Concurrency: reads fan out (`listOpportunities` hydrates 8 at a time), so
   * several can hit the same expired cookie together. They share one re-login
   * promise, and a read whose failing context has already been replaced skips
   * straight to the retry instead of invalidating the fresh one. Nested reads
   * (`listPrograms` -> `getProgram`) mark the error `retried` so the enclosing
   * wrapper does not log in a second time for the same failure.
   *
   * Same pattern as `CommCareBackend.runWithSessionRetry`. Without a session
   * (unit tests wiring a bare request) there is nothing to re-login with, so
   * the error propagates.
   */
  private async withSessionRetry<T>(fn: () => Promise<T>): Promise<T> {
    const session = this.opts.session;
    const before = session?.peekRequest();
    try {
      return await fn();
    } catch (err) {
      if (!(err instanceof ConnectLoginRedirectError) || err.retried || !session) throw err;
      await this.reloginOnce(before);
      try {
        return await fn();
      } catch (err2) {
        if (err2 instanceof ConnectLoginRedirectError) err2.retried = true;
        throw err2;
      }
    }
  }

  private async reloginOnce(stale: APIRequestContext | undefined): Promise<void> {
    const session = this.opts.session!;
    if (!this.relogin) {
      const current = session.peekRequest();
      if (current && current !== stale) return; // another read already re-logged in
      this.relogin = (async () => {
        await session.invalidate();
        await session.getContext();
      })().finally(() => {
        this.relogin = undefined;
      });
    }
    await this.relogin;
  }

  // ── Programs ─────────────────────────────────────────────────────

  listPrograms: ConnectClient['listPrograms'] = async ({ organization_slug, name }) => {
    const path = `/a/${organization_slug}/program/`;
    const res = await this.request.get(path);
    if (res.status() !== 200) throw await httpErrorFor(res, path);
    let programs = parseProgramsList(await res.text()).map((p) => ({ ...p, organization_slug }));
    if (name) {
      // Case-insensitive SUBSTRING match, applied client-side — the list
      // page has no server-side filter at all. Exact-match here returned a
      // silent [] for a real prefix of a real program name, which callers
      // (connect-program-setup reuse-vs-create) read as "no program
      // exists" and minted duplicates (jjackson/ace#1089).
      const needle = name.trim().toLowerCase();
      programs = programs.filter((p) => p.name.toLowerCase().includes(needle));
      // The list page does not render delivery_type / budget / currency /
      // country / dates. Hydrate the (few) filtered matches via getProgram
      // so reuse decisions see real values instead of nulls.
      programs = await Promise.all(
        programs.map(async (row) => ({
          ...row,
          ...(await this.getProgram({ organization_slug, program_id: row.id })),
        })),
      );
    }
    return { programs };
  };

  getProgram: ConnectClient['getProgram'] = async ({ organization_slug, program_id, include_allocated_budget }) => {
    const editPath = `/a/${organization_slug}/program/${program_id}/edit`;
    const editRes = await this.request.get(editPath);
    if (editRes.status() === 404) throw new HttpError(404, editPath, 'program not found');
    // ace#1461 — deliberately NO viewer-tier fallback here, unlike
    // getOpportunity. There is nowhere to fall back TO: every program route
    // (`init/`, `<pk>/edit`, `<pk>/view`) is guarded by upstream's
    // `ProgramManagerMixin`, which requires org-membership `is_admin` AND
    // `org.program_manager` — stricter than the opportunity edit form's
    // `org_member_required`, and with no read-only detail view anywhere in
    // `program/urls.py`. Program metadata is simply not exposed below that
    // tier, so a fallback parser would have to invent its source. What we can
    // do is stop reporting a bare 403 and name the actual requirement.
    if (editRes.status() === 403) {
      throw new HttpError(
        403,
        editPath,
        `needs ADMIN + program-manager on org "${organization_slug}"; no degraded read ` +
          `exists (ace#1461). Fix: grant admin, or read the opportunities individually. ` +
          `Every program route is behind ProgramManagerMixin — Connect exposes no ` +
          `viewer-tier program page, unlike connect_get_opportunity.`,
      );
    }
    if (editRes.status() !== 200) throw await httpErrorFor(editRes, editPath);
    const v = extractFormFieldValues(await editRes.text());
    let allocated: number | undefined;
    if (include_allocated_budget) {
      const homePath = `/a/${organization_slug}/program/`;
      const homeRes = await this.request.get(homePath);
      if (homeRes.status() !== 200) throw await httpErrorFor(homeRes, homePath);
      allocated = parseProgramAllocatedBudget(await homeRes.text(), program_id).allocated_budget;
    }
    return {
      ...(allocated !== undefined ? { allocated_budget: allocated } : {}),
      id: program_id,
      name: v['name'] ?? '',
      description: v['description'] ?? '',
      delivery_type: Number(v['delivery_type'] ?? 0),
      budget: Number(v['budget'] ?? 0),
      currency: v['currency'] ?? '',
      country: v['country'] ?? '',
      start_date: v['start_date'] ?? '',
      end_date: v['end_date'] ?? '',
      organization_slug,
    };
  };

  listDeliveryTypes: ConnectClient['listDeliveryTypes'] = async ({ organization_slug }) => {
    const path = `/a/${organization_slug}/program/init/`;
    const res = await this.request.get(path);
    if (res.status() !== 200) throw await httpErrorFor(res, path);
    return { delivery_types: parseDeliveryTypeOptions(await res.text()) };
  };

  updateProgram: ConnectClient['updateProgram'] = async (args) => {
    const editPath = `/a/${args.organization_slug}/program/${args.program_id}/edit`;
    const editRes = await this.request.get(editPath);
    if (editRes.status() !== 200) throw await httpErrorFor(editRes, editPath);
    const editHtml = await editRes.text();
    const csrf = extractFormCsrfToken(editHtml) ?? this.opts.csrfToken;
    const current = extractFormFieldValues(editHtml);

    const postRes = await this.request.post(editPath, {
      form: {
        csrfmiddlewaretoken: csrf,
        name: args.name ?? current['name'] ?? '',
        description: args.description ?? current['description'] ?? '',
        delivery_type: current['delivery_type'] ?? '',
        budget: args.budget != null ? String(args.budget) : (current['budget'] ?? ''),
        currency: current['currency'] ?? '',
        country: current['country'] ?? '',
        start_date: args.start_date ?? current['start_date'] ?? '',
        end_date: args.end_date ?? current['end_date'] ?? '',
      },
      maxRedirects: 0,
      headers: {
        Referer: `${this.opts.baseUrl}/a/${args.organization_slug}/program/`,
        'X-CSRFToken': csrf,
      },
    });
    if (postRes.status() === 302) {
      return await this.getProgram({ organization_slug: args.organization_slug, program_id: args.program_id });
    }
    if (postRes.status() === 200) {
      throw validationErrorFromHtml(await postRes.text(), 'program edit rejected');
    }
    throw await httpErrorFor(postRes, editPath, 'POST');
  };

  // ── Opportunities ─────────────────────────────────────────────────

  /**
   * List an org's opportunities from the list page.
   *
   * ## What this atom can and cannot answer (dimagi-internal/ace#1022)
   *
   * The list page carries an opportunity's id, name and short description —
   * and nothing else. Until #1022 this method papered over that by
   * hardcoding `managed: true, active: false` and silently DROPPING the
   * `program_id` filter it accepts, so:
   *
   * - `connect-program-setup § Step 4a` (program-budget headroom, ace#588)
   *   needs `Σ(total_budget)` over a PROGRAM's opps. The filter was ignored
   *   AND `total_budget` was never returned, so the headroom check silently
   *   no-opped and surfaced later as an un-actionable "Budget exceeds the
   *   program budget" rejection — precisely the failure #588 was filed to
   *   prevent. Both inputs now exist on the HYDRATED row only:
   *   `getOpportunity` reads `total_budget` and `program_name` off the
   *   opportunity dashboard (ace#1550). The list page still carries neither,
   *   so `hydrate: true` is not optional for that sum.
   * - `connect-opp-setup § Step 4` (single-active-opp invariant, #106
   *   finding 11) warns "for each opp where `active=true`". With `active`
   *   hardcoded `false` that WARN could NEVER fire, so the silent
   *   deactivation it was written to catch was undetectable by it.
   *
   * Live on spark-facilitator/20260728-1338: called with a program created
   * seconds earlier holding ZERO opportunities, it returned 20 belonging to
   * other programs, every one `managed: true, active: false`.
   *
   * So now: `program_id` is REFUSED loudly (a wrong result set is worse than
   * an error), and fields the page does not carry are left `undefined`
   * rather than fabricated. Pass `hydrate: true` to fetch each opp through
   * `getOpportunity`, which parses the real `active` toggle off the edit
   * form — the same hydrate-the-filtered-rows pattern `listPrograms` uses.
   */
  listOpportunities: ConnectClient['listOpportunities'] = async ({
    organization_slug,
    name,
    program_id,
    hydrate,
  }) => {
    if (program_id) {
      throw new Error(
        `unsupported_filter: the opportunity list page carries no program ID (only a program NAME column), so ` +
          `program_id cannot be filtered here and silently ignoring it returns the whole org ` +
          `(dimagi-internal/ace#1022). Either hydrate and filter yourself — ` +
          `listOpportunities({organization_slug, hydrate: true}) then get_opportunity per row — ` +
          `or read the opportunities off the program page.`,
      );
    }
    // WALK EVERY PAGE (dimagi-internal/ace#1590). Connect's `OpportunityList`
    // is a paginated `SingleTableView` whose page size is
    // `get_validated_page_size(request)` — `DEFAULT_PAGE_SIZE = 20`, and only
    // `PAGE_SIZE_OPTIONS = [20, 30, 50, 100]` are honoured (anything else
    // silently falls back to 20). A single unparameterised GET therefore
    // returns the 20 most-recent opportunities with NO signal that more exist,
    // and the caller cannot tell a complete org listing from page 1 of N.
    //
    // That silence is load-bearing: `connect-program-setup § Step 4a` sums
    // `total_budget` over a program's opps to size the budget headroom, and it
    // treats a truncated page as a fully-known Σ — too small, so the raise
    // never fires and the next create rejects with "Budget exceeds the program
    // budget", the exact failure the step exists to prevent. The `name` filter
    // below is applied CLIENT-SIDE too, so it returned zero for an opportunity
    // that existed on page 2+.
    const stubs: ReturnType<typeof parseOpportunitiesList> = [];
    const seenIds = new Set<string>();
    let pageField = OPPORTUNITY_LIST_DEFAULT_PAGE_FIELD;
    let declaredPages: number | undefined;
    let pagesFetched = 0;
    let pageSizeHonored = false;
    let truncatedReason: string | undefined;
    for (let page = 1; page <= OPPORTUNITY_LIST_MAX_PAGES; page++) {
      // `filtered=1` turns off the list view's DEFAULT filters (status=Active,
      // is_test=No). Without it every ACE opportunity (all `is_test: true`) is
      // hidden and the walk reports a COMPLETE empty listing (ace#3211).
      const path =
        `/a/${organization_slug}/opportunity/` +
        `?filtered=1&page_size=${OPPORTUNITY_LIST_PAGE_SIZE}&${pageField}=${page}`;
      const res = await this.request.get(path);
      // An out-of-range page is NOT an error on this surface: django-tables2
      // configures the table with `RequestConfig(..., silent=True)`, which maps
      // `EmptyPage` to `paginator.page(paginator.num_pages)` -- the LAST page,
      // HTTP 200 (`django_tables2/config.py`). The stop conditions below are
      // what actually terminate the walk. This branch stays as a defensive
      // floor for a surface that behaves differently; on page 1 a non-200 is a
      // real error and must still surface.
      if (res.status() !== 200) {
        if (page === 1) throw await httpErrorFor(res, path);
        truncatedReason = `page ${page} of /a/${organization_slug}/opportunity/ answered HTTP ${res.status()}`;
        break;
      }
      const html = await res.text();
      pagesFetched++;
      if (page === 1) {
        // The footer carries BOTH the paginator page count and the name of the
        // page parameter (`table.prefixed_page_field`), so neither is guessed.
        const pagination = parseTablePagination(html);
        pageField = pagination.page_field ?? pageField;
        declaredPages = pagination.num_pages;
      }
      const pageStubs = parseOpportunitiesList(html);
      if (page === 1) {
        // Did the server actually honour `page_size`? Only conclude "short
        // page means last page" against the size it really used. A response
        // pinned at DEFAULT_PAGE_SIZE would otherwise look short on page 1 and
        // stop the walk at 20 rows -- the exact shape ace#1590 reported live.
        pageSizeHonored = pageStubs.length > CONNECT_DEFAULT_PAGE_SIZE;
      }
      const fresh = pageStubs.filter((s) => !seenIds.has(s.id));
      for (const s of fresh) seenIds.add(s.id);
      stubs.push(...fresh);
      // Stop where the paginator says it ends; failing that, on a short page
      // (the last one) or when a page adds nothing new -- the latter also makes
      // this terminate against a server that ignores the page parameter and
      // re-serves the same rows.
      const shortPageAt = pageSizeHonored ? OPPORTUNITY_LIST_PAGE_SIZE : CONNECT_DEFAULT_PAGE_SIZE;
      if (declaredPages !== undefined) {
        if (page >= declaredPages) break;
      } else if (pageStubs.length < shortPageAt || fresh.length === 0) {
        break;
      }
      if (page === OPPORTUNITY_LIST_MAX_PAGES) {
        truncatedReason =
          `walked ${OPPORTUNITY_LIST_MAX_PAGES} pages of ${OPPORTUNITY_LIST_PAGE_SIZE} without ` +
          `reaching the end of /a/${organization_slug}/opportunity/` +
          (declaredPages !== undefined ? ` (page declares ${declaredPages} pages)` : '');
      }
    }
    // Say whether the walk actually finished. Without this a caller cannot
    // distinguish a complete listing from a capped one, which is the half of
    // ace#1590 that makes a silently-wrong Sigma possible in the first place.
    const listing: ListingCompleteness = {
      complete: truncatedReason === undefined,
      total_count: stubs.length,
      pages_fetched: pagesFetched,
      page_size: OPPORTUNITY_LIST_PAGE_SIZE,
      ...(declaredPages !== undefined ? { declared_pages: declaredPages } : {}),
      ...(truncatedReason !== undefined ? { truncated_reason: truncatedReason } : {}),
    };
    // `managed`, `active` and `total_budget` are deliberately ABSENT: the
    // list page does not carry them, and a fabricated value is worse than a
    // missing one because a caller cannot tell it apart from a real one.
    //
    // `short_description` is absent for the same reason (ace#2506): the list
    // page never renders it. The subtitle the PM table shows under the name is
    // the HOLDING org's name, reported as `holding_organization_name`.
    // `organization_slug` is the org whose list was read (the URL scope that
    // `getOpportunity` needs) — on a PM org's page that is the program org,
    // not necessarily the holder.
    let opportunities = stubs.map((s) => ({
      id: s.id,
      name: s.name,
      description: '',
      organization_slug,
      ...(s.holding_organization_name !== undefined ? { holding_organization_name: s.holding_organization_name } : {}),
      ...(s.program_name !== undefined ? { program_name: s.program_name } : {}),
    })) as unknown as Opportunity[];
    if (name) {
      // Case-insensitive SUBSTRING match, applied client-side — same contract
      // as listPrograms above, deliberately. Exact-match here returned a
      // silent [] for a real prefix of a real opportunity name while
      // `listing.complete` stayed true, which reads as an authoritative "it
      // does not exist". Every ACE opp is named `<run_id> · <display name>`,
      // so the run id is the natural key and `name: "<run_id>"` is how a
      // caller asks "did my create land?" after an ambiguous response. On a
      // create that returned HTTP 504 but had in fact succeeded, that false
      // negative invites a retry — and a duplicate opportunity is
      // unrepairable: `target_organization_slug` is create-time only, and a
      // second opp against the same released Deliver app permanently burns
      // the shared DeliverUnit.payment_unit binding (jjackson/ace#573), so
      // the duplicate cannot create payment units at all. ace#2891; the
      // sibling fix on listPrograms is jjackson/ace#1089.
      const needle = name.trim().toLowerCase();
      opportunities = opportunities.filter((o) => o.name.toLowerCase().includes(needle));
    }
    if (hydrate) {
      opportunities = await mapWithConcurrency(
        opportunities,
        OPPORTUNITY_HYDRATE_CONCURRENCY,
        async (o) => ({
          ...o,
          ...(await this.getOpportunity({ organization_slug, opportunity_id: o.id })),
        }),
      );
    }
    return { opportunities, listing };
  };

  getOpportunity: ConnectClient['getOpportunity'] = async ({ organization_slug, opportunity_id }) => {
    // Hydrate from BOTH the edit form (metadata + active toggle) AND the
    // detail page (app-wire fields). The edit form does NOT expose
    // `learn_app` / `deliver_app` — those fields only appear on the
    // /init/ create form and the read-only detail page.
    const editPath = `/a/${organization_slug}/opportunity/${opportunity_id}/edit`;
    const detailPath = `/a/${organization_slug}/opportunity/${opportunity_id}/`;
    // `maxRedirects: 0` on the DETAIL fetch is load-bearing, not tidiness
    // (ace#1637). Connect answers an unfinalized opportunity's dashboard with
    // `302 -> .../payment_units/create`; following it silently substituted the
    // payment-unit wizard for the dashboard, and the wizard parses as a
    // dashboard-shaped page with no infocards. The read then reported
    // `no_cards` — a parse shortfall — for what is actually Connect declining
    // to render a dashboard at all.
    const [editRes, detailRes] = await Promise.all([
      this.request.get(editPath),
      this.request.get(detailPath, { maxRedirects: 0 }),
    ]);

    // ace#1461 — a pure READ must not require write tier. Upstream guards the
    // edit form with `org_member_required` and its decorator raises Http404
    // (not 403), so a VIEWER-tier account that can open the opportunity in a
    // browser used to get `404 .../edit` for the whole call. The detail page
    // is `org_viewer_required` and carries most of the same fields, so on an
    // edit-page permission failure we degrade to it instead of throwing.
    //
    // Only 403/404 degrade. A 500 or a redirect-to-login is NOT a permission
    // answer and must still surface — silently returning a thin object for a
    // broken session would be worse than the original bug.
    const editDenied = editRes.status() === 403 || editRes.status() === 404;
    if (editRes.status() !== 200 && !editDenied) throw await httpErrorFor(editRes, editPath);

    const detailHtmlText = detailRes.status() === 200 ? await detailRes.text() : '';

    if (editDenied && !detailHtmlText) {
      // Neither surface is readable — that is a real failure, not a degrade.
      throw await httpErrorFor(editRes, editPath);
    }

    const editFormHtml = editDenied ? '' : await editRes.text();
    const v = editDenied ? {} : extractFormFieldValues(editFormHtml);
    // Parse the dashboard WHENEVER it is readable, not only on the viewer-tier
    // degrade (ace#1550): it is the only read surface that carries
    // `total_budget`, `start_date` and the opportunity's program. `dash` keeps
    // its old meaning — the degrade-path merge, empty when the edit form won —
    // so edit-form precedence is untouched.
    const detail = detailHtmlText ? parseOpportunityDashboard(detailHtmlText) : {};
    // ace#1637 - say whether the dashboard half ANSWERED, so a caller stops
    // inferring "not in a program / no budget" from "could not read the
    // page". 16 of 81 hydrated ai-demo-space rows came back with the
    // list-page key set only; Step 4a read that as absent and inflated a
    // live LLO-facing program ceiling by EXPECTED_OPP_BUDGET x 10 every run.
    //
    // The WHY, left open by the original fix and settled 2026-09-06: every one
    // of those rows is an opportunity whose setup was never finished, and
    // Connect redirects its dashboard to the payment-unit wizard rather than
    // rendering it (`OpportunityDashboard.get` -> `is_setup_complete`). They
    // now report `setup_incomplete`, which is a fact about the opportunity
    // rather than a shortfall of this read.
    const dashboardRead = classifyDashboardRead(detailHtmlText, {
      status: detailRes.status(),
      location: detailRes.headers()['location'],
    });
    const dash = editDenied ? detail : {};

    // The edit form's `active` checkbox is authoritative when we have it; the
    // dashboard's is derived from a three-way badge and is lossy on Inactive
    // (see parseOpportunityDashboard). Prefer the form, fall back to the badge.
    const isActive = editDenied
      ? (dash.active ?? false)
      : isCheckboxChecked(v, editFormHtml, 'active');

    let learnAppDomain = '';
    let learnAppId = '';
    let deliverAppDomain = '';
    let deliverAppId = '';
    let learnHost: string | undefined;
    let deliverHost: string | undefined;
    if (detailHtmlText) {
      const detailHtml = detailHtmlText;
      const matches = [...detailHtml.matchAll(/(?:https?:\/\/([\w.-]+))?\/a\/([a-z0-9_-]+)\/apps\/(?:view\/)?([a-f0-9]{32})/g)];
      const seen = new Set<string>();
      const uniq: Array<{ domain: string; appId: string; host?: string }> = [];
      for (const m of matches) {
        const key = `${m[2]}/${m[3]}`;
        if (!seen.has(key)) { seen.add(key); uniq.push({ domain: m[2], appId: m[3], host: m[1] }); }
      }
      if (uniq[0]) { learnAppId = uniq[0].appId; learnAppDomain = uniq[0].domain; learnHost = uniq[0].host; }
      if (uniq[1]) { deliverAppId = uniq[1].appId; deliverAppDomain = uniq[1].domain; deliverHost = uniq[1].host; }
    }

    return {
      id: opportunity_id,
      name: v['name'] ?? dash.name ?? '',
      // NOT on the dashboard — UNDEFINED on the degraded path (viewer tier, or
      // the holding NM org of a cross-org opp, where the edit form 404s), never
      // `''` and never inferred from `description`. An empty string read as a
      // real (blank) value to callers (dimagi-internal/ace#3585).
      short_description: v['short_description'],
      description: v['description'] ?? dash.description ?? '',
      organization_slug,
      managed: true,
      active: isActive,
      currency: v['currency'] ?? dash.currency ?? '',
      // NOT on the dashboard either — same rule.
      country: v['country'],
      end_date: v['end_date'] ?? dash.end_date ?? '',
      // ace#1448. Field names verified LIVE against the real edit form on
      // 2026-08-15 (ai-demo-space / 34703fdb-…), which carries exactly:
      //   active, country, csrfmiddlewaretoken, currency, delivery_level,
      //   delivery_type, description, enable_credentials, end_date, is_test,
      //   learn_level, name, short_description, submit, users
      // `total_budget` and `start_date` are on NEITHER this form nor the
      // program init/edit form (which carries learn_app_passing_score, not
      // passing_score) — see the three dashboard-sourced fields below for
      // where they DO come from (ace#1550).
      is_test: editDenied ? (dash.is_test ?? false) : isCheckboxChecked(v, editFormHtml, 'is_test'),
      // ace#1550 — the three fields the EDIT form cannot answer, read off the
      // DASHBOARD this method already fetches for the app-wire ids. Upstream
      // source, not a live capture: `OpportunityDashboard.get_context_data`
      // renders the "Max Budget" infocard as
      // f"{object.currency_code} {intcomma(object.total_budget)}" and a
      // "Start Date" card (commcare_connect/opportunity/views.py), and
      // templates/opportunity/dashboard.html renders the program as
      // <h3 class="… text-brand-sky …">{{ object.program.name }}</h3>.
      //
      // `total_budget` is the field Connect's own program-budget validation
      // sums —
      //   Opportunity.objects.filter(program=program).aggregate(Sum("total_budget"))
      // in program/api/serializers.py, the check that raises "Budget exceeds
      // the program budget" — so this is the exact input
      // connect-program-setup § Step 4a needs, and until now had no way to get.
      //
      // Each degrades to `undefined` when its card is absent. UNDEFINED MEANS
      // UNKNOWN, NEVER ZERO: a caller summing budgets must treat a missing
      // value as an unknown Σ, because a partial sum silently understates the
      // ceiling in exactly the direction that lets a create fail later.
      total_budget:
        detail.total_budget != null && Number.isFinite(Number(detail.total_budget))
          ? Number(detail.total_budget)
          : undefined,
      start_date: detail.start_date,
      // A program NAME, not the program UUID — no opportunity read surface
      // carries the id (`program_id` stays undefined here, and the list page
      // has no program column at all, which is why `list_opportunities`
      // REFUSES a program_id filter — ace#1022). A caller scoping a sum to one
      // program matches on this name and must treat a name that is not unique
      // in the org as unknown rather than guessing.
      program_name: detail.program_name,
      dashboard_read: dashboardRead,
      learn_app: learnAppId
        ? { cc_domain: learnAppDomain, cc_app_id: learnAppId, name: '', ...(learnHost ? { hq_host: learnHost } : {}) }
        : undefined,
      deliver_app: deliverAppId
        ? { cc_domain: deliverAppDomain, cc_app_id: deliverAppId, name: '', ...(deliverHost ? { hq_host: deliverHost } : {}) }
        : undefined,
    };
  };

  updateOpportunity: ConnectClient['updateOpportunity'] = async (args) => {
    const updated = await this.postEditForm(args.organization_slug, args.opportunity_id, {
      name: args.name,
      short_description: args.short_description,
      description: args.description,
      end_date: args.end_date,
      active: args.active,
      is_test: args.is_test,
    });
    if (args.end_date === undefined) return updated;
    const warnings = await this.checkEndDates(args.organization_slug, args.opportunity_id, args.end_date);
    return warnings.length > 0 ? { ...updated, end_date_warnings: warnings } : updated;
  };

  /**
   * What still ends before the opportunity's new end date (end-date-check.ts). Reads only,
   * and never throws: the date is already saved, so a page that cannot be read is a
   * warning saying so, not a failed update.
   */
  private async checkEndDates(
    organization_slug: string,
    opportunity_id: string,
    end_date: string,
  ): Promise<string[]> {
    const unread: string[] = [];
    const read = async <T>(what: string, get: () => Promise<T[]>): Promise<T[]> => {
      try {
        return await get();
      } catch (e: any) {
        unread.push(`Could not check ${what} against the new end date: ${e?.message ?? e}`);
        return [];
      }
    };
    const units = await read('the payment units', async () =>
      (await this.listPaymentUnits({ organization_slug, opportunity_id })).payment_units);
    const claims = await read('the workers who have claimed', async () => {
      const path = `/a/${organization_slug}/opportunity/${opportunity_id}/add_budget_existing_users`;
      const res = await this.request.get(path);
      if (res.status() !== 200) throw await httpErrorFor(res, path);
      return parseClaimEndDates(await res.text());
    });
    return [...endDateWarnings(end_date, units, claims), ...unread];
  }

  /** Internal: re-POST the opportunity edit form with a partial override. */
  private async postEditForm(
    organization_slug: string,
    opportunity_id: string,
    overrides: {
      name?: string; short_description?: string; description?: string;
      end_date?: string; active?: boolean; is_test?: boolean;
    },
  ): Promise<Opportunity> {
    const editPath = `/a/${organization_slug}/opportunity/${opportunity_id}/edit`;
    const editRes = await this.request.get(editPath);
    if (editRes.status() !== 200) throw await httpErrorFor(editRes, editPath);
    const editHtml = await editRes.text();
    const csrf = extractFormCsrfToken(editHtml) ?? this.opts.csrfToken;
    const current = extractFormFieldValues(editHtml);

    const form: Record<string, string> = {
      csrfmiddlewaretoken: csrf,
      name: overrides.name ?? current['name'] ?? '',
      short_description: overrides.short_description ?? current['short_description'] ?? '',
      description: overrides.description ?? current['description'] ?? '',
      delivery_type: current['delivery_type'] ?? '',
      end_date: overrides.end_date ?? current['end_date'] ?? '',
      currency: current['currency'] ?? '',
      country: current['country'] ?? '',
    };
    if (current['users'] != null) form['users'] = current['users'];
    if (current['learn_level'] != null) form['learn_level'] = current['learn_level'];
    if (current['delivery_level'] != null) form['delivery_level'] = current['delivery_level'];

    // Checkboxes: `active` and `is_test`. To toggle ON, set `=on`. To toggle
    // OFF, OMIT the field. We preserve current state if not overridden.
    const wantActive = overrides.active ?? isCheckboxChecked(current, editHtml, 'active');
    const wantTest = overrides.is_test ?? isCheckboxChecked(current, editHtml, 'is_test');
    if (wantActive) form['active'] = 'on';
    if (wantTest) form['is_test'] = 'on';

    const postRes = await this.request.post(editPath, {
      form,
      maxRedirects: 0,
      headers: {
        Referer: `${this.opts.baseUrl}/a/${organization_slug}/opportunity/`,
        'X-CSRFToken': csrf,
      },
    });
    if (postRes.status() === 302) {
      return await this.getOpportunity({ organization_slug, opportunity_id });
    }
    if (postRes.status() === 200) {
      throw validationErrorFromHtml(await postRes.text(), 'opportunity edit rejected');
    }
    throw await httpErrorFor(postRes, editPath, 'POST');
  }

  /**
   * Set the Learn-app passing score on an existing opportunity.
   *
   * Read-modify-write against the program-scoped INIT form. It is the FULL
   * init form, not a partial: posting only `learn_app_passing_score` fails
   * validation on every other required field, so the whole rendered body has
   * to go back with exactly one value changed.
   *
   * Three server behaviours this has to respect, all read out of
   * `commcare_connect/opportunity/forms.py` rather than guessed:
   *
   *  1. `OpportunityInitUpdateForm` is where the field lives — NOT the
   *     `/opportunity/<id>/edit` form `updateOpportunity` posts.
   *  2. Once workers have joined, six app fields are Django-`disabled` AND
   *     `clean()` errors if any of them appears in the payload. We drop every
   *     field the server rendered `disabled` (see
   *     `extractDisabledFormFieldNames`) instead of hardcoding that list.
   *  3. `save()` → `_build_commcare_app(update_existing=True)` assigns
   *     `app.passing_score` and saves with an explicit `update_fields`, so the
   *     write persists. On the CREATE path `update_existing` is `false` and
   *     `get_or_create`'s `defaults` are ignored for an existing row — which
   *     is exactly why a repair path is needed at all.
   *
   * `CommCareApp` is keyed `(cc_app_id, cc_domain, organization, hq_server)`,
   * NOT by opportunity — so this score is shared by every opportunity in the
   * org wired to the same HQ Learn app. Callers changing it on a reused app
   * are changing it for all of them; the returned `previous_passing_score`
   * makes that visible rather than silent.
   */
  setLearnPassingScore: ConnectClient['setLearnPassingScore'] = async ({
    organization_slug, program_id, opportunity_id, passing_score,
  }) => {
    const editPath = learnPassingScoreEditPath(
      organization_slug, program_id, opportunity_id,
    );

    const getRes = await this.request.get(editPath);
    if (getRes.status() !== 200) throw await httpErrorFor(getRes, editPath);
    // Scope to the form that OWNS the score before reading anything off it.
    // The page also renders an htmx api-key sub-form carrying a duplicate,
    // unselected `hq_server`, and the whole-document read is last-wins — so
    // unscoped, `hq_server` resolves to '' and gets POSTed back as empty,
    // which Django rejects as "This field is required" (ace#1449).
    const html = scopeToFormContaining(await getRes.text(), 'learn_app_passing_score');

    const current = extractFormFieldValues(html);
    if (!('learn_app_passing_score' in current)) {
      // Fail loud rather than posting a body the form will silently drop.
      // Connect 302s on unrecognized POST keys (the ace#1013 class), so a
      // missing input must be caught HERE or the call reports success for a
      // write that never happened.
      throw new ConnectValidationError([
        `learn_app_passing_score is not rendered on ${editPath} — the init-edit form shape changed. ` +
        'Re-read commcare_connect/opportunity/forms.py before sending a repair.',
      ]);
    }
    const previousRaw = current['learn_app_passing_score'];
    const previous = previousRaw === '' ? null : Number(previousRaw);

    const csrf = extractFormCsrfToken(html) ?? this.opts.csrfToken;
    const disabled = extractDisabledFormFieldNames(html);

    const form: Record<string, string> = { csrfmiddlewaretoken: csrf };
    for (const [name, value] of Object.entries(current)) {
      if (name === 'csrfmiddlewaretoken') continue;
      if (disabled.has(name)) continue;   // see (2) above
      form[name] = value;
    }
    form['learn_app_passing_score'] = String(passing_score);

    const postRes = await this.request.post(editPath, {
      form,
      maxRedirects: 0,
      headers: {
        Referer: `${this.opts.baseUrl}${editPath}`,
        'X-CSRFToken': csrf,
      },
    });
    if (postRes.status() === 200) {
      throw validationErrorFromHtml(await postRes.text(), 'passing_score edit rejected');
    }
    if (postRes.status() !== 302) throw await httpErrorFor(postRes, editPath, 'POST');

    // Verify after write. A 302 only says the form validated; it does not say
    // this field persisted, and `passing_score` is the one value whose being
    // wrong is completely silent downstream — the app still builds, the worker
    // still sees a result screen, only the gate differs.
    const afterRes = await this.request.get(editPath);
    if (afterRes.status() !== 200) throw await httpErrorFor(afterRes, editPath);
    const after = extractFormFieldValues(
      scopeToFormContaining(await afterRes.text(), 'learn_app_passing_score'),
    );
    const verified = Number(after['learn_app_passing_score']);
    if (verified !== passing_score) {
      throw new ConnectValidationError([
        `passing_score read-back mismatch on ${opportunity_id}: sent ${passing_score}, ` +
        `form now renders ${after['learn_app_passing_score'] || '(empty)'}. The opportunity is in an ` +
        'unknown state — inspect it in the Connect UI before relying on the gate.',
      ]);
    }

    return {
      ok: true as const,
      opportunity_id,
      passing_score,
      verified_passing_score: verified,
      previous_passing_score: Number.isNaN(previous as number) ? null : previous,
    };
  };

  /**
   * Read the Learn-app passing score. GET-only — no form is posted.
   *
   * This is the first half of `setLearnPassingScore` lifted into its own
   * capability, and it shares that method's page and field via
   * `learnPassingScoreEditPath` so the two cannot drift on the URL.
   *
   * The write path is the fragile one (it has to re-post the whole init form,
   * respecting Django-`disabled` fields), and it has been observed failing on
   * an unrelated required field — which previously took the READ down with it,
   * because the read only existed inside the write. Separating them means a
   * broken repair path no longer costs the ability to verify the gate.
   */
  getLearnPassingScore: ConnectClient['getLearnPassingScore'] = async ({
    organization_slug, program_id, opportunity_id,
  }) => {
    const sourcePath = learnPassingScoreEditPath(
      organization_slug, program_id, opportunity_id,
    );

    const res = await this.request.get(sourcePath);
    if (res.status() !== 200) throw await httpErrorFor(res, sourcePath);

    // Same form-scoping as the setter — see ace#1449. The score itself is not
    // duplicated across the two forms on this page, but reading it through the
    // identical path is what keeps getter and setter describing one form.
    const fields = extractFormFieldValues(
      scopeToFormContaining(await res.text(), 'learn_app_passing_score'),
    );
    if (!('learn_app_passing_score' in fields)) {
      // Same fail-loud contract as the setter: a missing input means the form
      // shape changed, and returning a default here would report a gate value
      // ACE invented as one Connect stored.
      throw new ConnectValidationError([
        `learn_app_passing_score is not rendered on ${sourcePath} — the init-edit form shape changed. ` +
        'Re-read commcare_connect/opportunity/forms.py before trusting any gate value.',
      ]);
    }

    const rendered = fields['learn_app_passing_score'] ?? '';
    // An empty input is UNSET, which is not 0 — 0 would mean "every worker
    // passes", the opposite of an unconfigured gate. Report null and let the
    // caller decide.
    const parsed = rendered.trim() === '' ? null : Number(rendered);

    return {
      opportunity_id,
      passing_score: parsed !== null && Number.isFinite(parsed) ? parsed : null,
      rendered,
      source_path: sourcePath,
    };
  };

  // ── Verification flags ────────────────────────────────────────────

  /**
   * Set the top-level verification toggles. v1 supports the simple flags
   * (duplicate, gps, catchment_areas, location, form_submission_*); the
   * formset-driven per-deliver-unit checks and form-field rules are sent
   * if provided but we re-post existing formset rows verbatim if not.
   *
   * No REST endpoint for this yet; PR #1135 didn't ship verification flags.
   */
  setVerificationFlags: ConnectClient['setVerificationFlags'] = async ({ organization_slug, opportunity_id, flags }) => {
    const path = `/a/${organization_slug}/opportunity/${opportunity_id}/verification_flags_config/`;
    // `maxRedirects: 0` (ace#2419): the page is PM-only and 302s to the
    // opportunity detail page at the HOLDING org's URL. Following that redirect
    // parsed the detail page and blamed the payload ("no input for
    // form_field_rules") — or, with empty flags, POSTed into it and returned
    // ok having written nothing. Same mechanism as ace#1637's dashboard read.
    const getRes = await this.request.get(path, { maxRedirects: 0 });
    if (getRes.status() >= 300 && getRes.status() < 400) {
      throw new VerificationPagePmOnlyError(path, organization_slug, getRes.headers()['location']);
    }
    if (getRes.status() !== 200) throw await httpErrorFor(getRes, path);
    const html = await getRes.text();

    // Refuse BEFORE writing anything (ace#1013). Connect drops unrecognized
    // POST keys and still 302s, so posting a flag whose input no longer exists
    // returned `{ok:true}` for a control that was never set — the shape that
    // let every run from 2026-06-06 to 2026-07-28 claim "verification flags
    // configured" with INITIAL_FORMS: 0 on every opportunity.
    const unsupported = findUnsupportedVerificationFlags(html, flags);
    if (unsupported.length) throw new UnsupportedVerificationFlagError(path, unsupported);

    // `duration_seconds` was a 60x misnomer: the form's help text reads
    // "Minimum time to complete form (minutes)", so a caller converting a
    // 6-minute floor to 360 set a six-hour floor and made the gate unfirable.
    // Reject rather than reinterpret — silently treating 360 as minutes would
    // be a different wrong answer.
    for (const c of flags.deliver_unit_checks ?? []) {
      if (c.duration_seconds != null) {
        throw new ConnectError(
          `deliver_unit_checks[].duration_seconds is not a supported parameter: Connect's ` +
            `field is MINUTES ("Minimum time to complete form (minutes)"), so a ` +
            `seconds-converted value sets a 60x-too-long floor. Pass duration_minutes ` +
            `instead (dimagi-internal/ace#1013).`,
        );
      }
    }

    const csrf = extractFormCsrfToken(html) ?? this.opts.csrfToken;
    const current = extractFormFieldValues(html);
    // Submission-semantics read of every control (checked boxes only, every
    // box of a checkbox group) and the persisted rules parsed from it. The
    // formset replay MUST come from these: a rule's `deliver_unit` is a
    // checkbox group, and replaying a value-attribute scrape of it re-pointed
    // every existing rule at the last deliver unit on the page
    // (dimagi-internal/ace#2863).
    const currentLists = extractFormFieldValueLists(html);
    const persistedBefore = parseFormJsonRules(html);

    // `location` is the form's numeric "GPS radius (meters)" field — NOT
    // a boolean toggle. Surfaced through `flags.gps_radius_meters` since
    // 0.13.240; preserve the form's current value (default 10m) if not
    // explicitly set. Renamed from the historic boolean-shaped
    // `flags.location` which never worked anyway.
    const radiusFromArg = flags.gps_radius_meters != null ? String(flags.gps_radius_meters) : undefined;
    const form: Record<string, string | string[]> = {
      csrfmiddlewaretoken: csrf,
      location: radiusFromArg ?? current['location'] ?? '10',
      form_submission_start: flags.form_submission_start ?? current['form_submission_start'] ?? '',
      form_submission_end: flags.form_submission_end ?? current['form_submission_end'] ?? '',
    };

    const wasChecked = (name: string) => new RegExp(`name="${name}"[^>]*checked`).test(html);
    const want = (key: 'duplicate' | 'gps' | 'catchment_areas') =>
      flags[key] !== undefined ? !!flags[key] : wasChecked(key);
    if (want('duplicate')) form['duplicate'] = 'on';
    if (want('gps')) form['gps'] = 'on';
    if (want('catchment_areas')) form['catchment_areas'] = 'on';

    // Formset management: preserve every existing formset row by replaying
    // their values. The TOTAL_FORMS / INITIAL_FORMS / MIN_NUM_FORMS / MAX_NUM_FORMS
    // hidden fields are essential for Django formset processing.
    for (const k of [
      'deliver_unit-TOTAL_FORMS', 'deliver_unit-INITIAL_FORMS',
      'deliver_unit-MIN_NUM_FORMS', 'deliver_unit-MAX_NUM_FORMS',
      'form_json-TOTAL_FORMS', 'form_json-INITIAL_FORMS',
      'form_json-MIN_NUM_FORMS', 'form_json-MAX_NUM_FORMS',
    ]) {
      if (current[k] != null) form[k] = current[k];
    }
    // Replay what a browser would submit: checked boxes only, and EVERY checked
    // box of a group (ace#2863).
    for (const [k, vs] of Object.entries(currentLists)) {
      if (/^(deliver_unit|form_json)-\d+-/.test(k)) form[k] = vs.length === 1 ? vs[0] : [...vs];
    }
    if (flags.deliver_unit_checks) {
      for (const c of flags.deliver_unit_checks) {
        for (const [k, v] of Object.entries(current)) {
          if (/^deliver_unit-\d+-deliver_unit$/.test(k) && Number(v) === c.deliver_unit_id) {
            const idx = k.match(/^deliver_unit-(\d+)-/)![1];
            if (c.check_attachments) form[`deliver_unit-${idx}-check_attachments`] = 'on';
            else delete form[`deliver_unit-${idx}-check_attachments`];
            if (c.duration_minutes != null) form[`deliver_unit-${idx}-duration`] = String(c.duration_minutes);
          }
        }
      }
    }

    // `form_json` formset — the per-deliver-unit form-field-value rules
    // ("flag unless <question_path> == <question_value>"). Until 0.13.x this
    // was accepted by the Zod schema, typed in VerificationFlags, and then
    // silently dropped: nothing between here and the POST ever read
    // `flags.form_field_rules`, so the atom returned `{ok:true}` having
    // written nothing (dimagi-internal/ace#1011).
    //
    // This matters more than the other flags: per ace#1013, `duplicate` /
    // `gps` / `catchment_areas` / `location` / `check_attachments` no longer
    // exist on Connect's verification form at all, which leaves `form_json`
    // as the ONLY surviving surface on which a PDD's Evidence-Model Layer A
    // predicate can actually be enforced server-side.
    //
    // Semantics: additive and idempotent. Existing rows (replayed verbatim
    // above) are preserved; each requested rule is appended only when no
    // existing row already carries the same (question_path, question_value,
    // deliver_unit) triple, so re-running Phase 4 on the same opportunity
    // does not accumulate duplicates.
    //
    // Every `question_path` — incoming AND replayed — goes through
    // `toConnectQuestionPath`, because Connect reads this field as a JSONPath
    // into the whole HQ form-JSON doc and an XForm XPath makes its parse raise
    // an uncaught JsonPathParserError, i.e. HTTP 500 on the HQ->Connect
    // forward and a payable visit that never reaches Connect
    // (dimagi-internal/ace#1301 — see lib/connect-question-path.ts for the
    // motech-log evidence and the reproducer). Normalising the REPLAYED rows
    // too is deliberate: it repairs an opportunity a previous run poisoned,
    // rather than faithfully re-posting the value that breaks it.
    if (flags.form_field_rules?.length) {
      // Existing rows come from `parseFormJsonRules`, which reads each rule's
      // deliver unit from the CHECKED box(es) of its group — never from the
      // last box on the page (ace#2863). Blank "add another" rows and the
      // `__prefix__` template are already skipped there.
      type JsonRow = { name: string; question_path: string; question_value: string; deliver_unit: string[]; id: string };
      const rows: JsonRow[] = persistedBefore.map((r) => ({
        name: r.name,
        question_path: toConnectQuestionPath(r.question_path),
        question_value: r.question_value,
        deliver_unit: [...r.deliver_unit_ids],
        id: r.id,
      }));

      const keyOf = (r: { question_path: string; question_value: string; deliver_unit: string[] }) =>
        `${r.question_path}\u0000${r.question_value}\u0000${[...r.deliver_unit].sort().join(',')}`;
      const seen = new Set(rows.map(keyOf));
      for (const r of flags.form_field_rules) {
        const row: JsonRow = {
          name: r.name,
          question_path: toConnectQuestionPath(r.question_path),
          question_value: r.question_value,
          deliver_unit: [String(r.deliver_unit_id)],
          id: r.id != null ? String(r.id) : '',
        };
        if (seen.has(keyOf(row))) continue;
        seen.add(keyOf(row));
        rows.push(row);
      }

      // Rewrite the formset from `rows` (the replayed keys are a subset of it).
      for (const k of Object.keys(form)) {
        if (/^form_json-\d+-/.test(k)) delete form[k];
      }
      rows.forEach((row, i) => {
        form[`form_json-${i}-name`] = row.name;
        form[`form_json-${i}-question_path`] = row.question_path;
        form[`form_json-${i}-question_value`] = row.question_value;
        // A browser omits a group with nothing checked; one value posts as a
        // string, several as repeated keys (see `toPostForm`).
        if (row.deliver_unit.length === 1) form[`form_json-${i}-deliver_unit`] = row.deliver_unit[0];
        else if (row.deliver_unit.length > 1) form[`form_json-${i}-deliver_unit`] = [...row.deliver_unit];
        form[`form_json-${i}-id`] = row.id;
      });
      form['form_json-TOTAL_FORMS'] = String(rows.length);
      form['form_json-INITIAL_FORMS'] = current['form_json-INITIAL_FORMS'] ?? '0';
      if (form['form_json-MIN_NUM_FORMS'] == null) form['form_json-MIN_NUM_FORMS'] = '0';
      if (form['form_json-MAX_NUM_FORMS'] == null) form['form_json-MAX_NUM_FORMS'] = '1000';
    }

    // Fail loud BEFORE the write if the replay would move any existing rule
    // onto a different deliver unit. The comparison is against the rules as
    // parsed off the page we just fetched, keyed by row PK, so a future change
    // to the replay/rebuild above cannot silently re-point payment rules again
    // (dimagi-internal/ace#2863).
    const preWriteMoves = deliverUnitMoves(persistedBefore, postedFormJsonRules(form));
    if (preWriteMoves.length) {
      throw new VerificationRuleDeliverUnitChangedError(path, 'pre_write', preWriteMoves);
    }

    const postRes = await this.request.post(path, {
      form: toPostForm(form),
      maxRedirects: 0,
      headers: {
        Referer: `${this.opts.baseUrl}/a/${organization_slug}/opportunity/${opportunity_id}/`,
        'X-CSRFToken': csrf,
      },
    });
    if (postRes.status() === 302 || postRes.status() === 200) {
      if (postRes.status() === 200) {
        const respHtml = await postRes.text();
        if (parseFormErrors(respHtml).length) {
          throw validationErrorFromHtml(respHtml, 'verification flags rejected');
        }
      }
      // Read-back so callers get evidence, not just an HTTP outcome. A bare
      // `{ok:true}` is what let ace#1011/#1013 persist unnoticed across every
      // ACE run: Phase 4 reported "verification flags configured" while
      // `form_json-INITIAL_FORMS` stayed 0 on every opportunity ever created.
      // INITIAL_FORMS counts rows Django loaded from the DB, so re-reading it
      // after the POST is a direct measure of what was actually persisted.
      let form_field_rules_saved: number | undefined;
      let persistedAfter: PersistedFormFieldRule[] | undefined;
      let deliverUnitChecksAfter: PersistedDeliverUnitCheck[] | undefined;
      try {
        const afterRes = await this.request.get(path);
        if (afterRes.status() === 200) {
          const afterHtml = await afterRes.text();
          const after = extractFormFieldValues(afterHtml);
          const initial = Number(after['form_json-INITIAL_FORMS']);
          if (Number.isFinite(initial)) form_field_rules_saved = initial;
          persistedAfter = parseFormJsonRules(afterHtml);
          deliverUnitChecksAfter = parseDeliverUnitChecks(afterHtml);
        }
      } catch {
        // A read-back that cannot RUN is diagnostic only — never fail a
        // successful write on a network blip.
      }
      // A read-back that DID run and shows an existing rule on a different
      // deliver unit is not diagnostic: the payment rules are now wrong.
      if (persistedAfter) {
        const moved = deliverUnitMoves(persistedBefore, persistedAfter);
        if (moved.length) throw new VerificationRuleDeliverUnitChangedError(path, 'post_write', moved);
      }
      // Same for a requested duration floor (ace#2945): a read-back that ran
      // and does not show it on its deliver unit is a failed write, not ok.
      if (deliverUnitChecksAfter) {
        const mismatches = durationMismatches(flags.deliver_unit_checks ?? [], deliverUnitChecksAfter);
        if (mismatches.length) throw new VerificationDurationNotPersistedError(path, mismatches);
      }
      return {
        ok: true,
        form_field_rules_saved,
        form_field_rules: persistedAfter,
        deliver_unit_checks: deliverUnitChecksAfter,
      };
    }
    throw await httpErrorFor(postRes, path, 'POST');
  };

  /**
   * Read-only twin of setVerificationFlags (dimagi-internal/ace#3161). Same
   * GET, same `maxRedirects: 0` PM-only guard (ace#2419), same parsers — and
   * no POST, ever. Modify flows need a before-read of a live opportunity, and
   * calling the setter to read is a write path.
   */
  getVerificationFlags: ConnectClient['getVerificationFlags'] = async ({ organization_slug, opportunity_id }) => {
    const path = `/a/${organization_slug}/opportunity/${opportunity_id}/verification_flags_config/`;
    const res = await this.request.get(path, { maxRedirects: 0 });
    if (res.status() >= 300 && res.status() < 400) {
      throw new VerificationPagePmOnlyError(path, organization_slug, res.headers()['location']);
    }
    if (res.status() !== 200) throw await httpErrorFor(res, path);
    const html = await res.text();
    const current = extractFormFieldValues(html);
    // A 200 that carries neither formset is not the verification page (a
    // login or error page rendered with 200). Returning empty lists for it
    // would read as "this opportunity has no rules", which is exactly the
    // silent shape ace#1011 / ace#1013 hid behind.
    if (current['form_json-TOTAL_FORMS'] == null && current['deliver_unit-TOTAL_FORMS'] == null) {
      throw new ConnectError(
        `GET ${path} returned 200 but carries no form_json / deliver_unit formset; ` +
          `this is not the verification_flags_config page (dimagi-internal/ace#3161).`,
      );
    }
    const initial = Number(current['form_json-INITIAL_FORMS']);
    return {
      opportunity_id,
      organization_slug,
      form_field_rules_saved: Number.isFinite(initial) ? initial : undefined,
      form_field_rules: parseFormJsonRules(html),
      deliver_unit_checks: parseDeliverUnitChecks(html),
      form_submission_start: current['form_submission_start'] ?? '',
      form_submission_end: current['form_submission_end'] ?? '',
      source_path: path,
    };
  };

  listDeliverUnits: ConnectClient['listDeliverUnits'] = async ({ organization_slug, opportunity_id }) => {
    const path = `/a/${organization_slug}/opportunity/${opportunity_id}/deliver_unit_table`;
    const res = await this.request.get(path);
    if (res.status() !== 200) throw await httpErrorFor(res, path);
    const deliver_units = parseDeliverUnitTable(await res.text());
    // Server-PK enrichment (added 0.13.126 — closes jjackson/ace#106 finding 5).
    //
    // The `deliver_unit_table` page above renders display indices (1, 2, 3…)
    // but not the server-side primary keys that
    // `payment_unit.required_deliver_units` accepts. Connect leaks those PKs
    // on the create-payment-unit form's checkbox `value` attributes — the
    // ONLY HTML route on which they're observable today. Fetch that form,
    // sync deliver-units if needed, parse the checkboxes, and join by name
    // back to each DU. On any error we log and proceed with `server_id`
    // undefined (back-compat with pre-0.13.126 callers; createPaymentUnit
    // still has its inline name-mapping fallback).
    if (deliver_units.length > 0) {
      try {
        const formPath = `/a/${organization_slug}/opportunity/${opportunity_id}/payment_unit/create`;
        let formRes = await this.request.get(formPath);
        if (formRes.status() === 200) {
          let formHtml = await formRes.text();
          let nameToPk = parseDeliverUnitFormCheckboxes(formHtml);
          // Sync precondition — the form's checkbox list is empty until
          // the HTMX `Sync Deliver Units` button has fired (the deliver_units
          // table cache and the create-PU checkbox cache are separate).
          if (nameToPk.size === 0) {
            const oppIntId = extractOppIntIdFromForm(formHtml);
            const csrf = extractFormCsrfToken(formHtml) ?? this.opts.csrfToken;
            if (oppIntId !== null) {
              const syncPath = `/a/${organization_slug}/opportunity/${oppIntId}/sync_deliver_units/`;
              const syncRes = await this.request.post(syncPath, {
                headers: {
                  'X-CSRFToken': csrf,
                  'HX-Request': 'true',
                  Referer: `${this.opts.baseUrl}${formPath}`,
                },
              });
              const syncStatus = syncRes.status();
              if (syncStatus === 200 || syncStatus === 204 || syncStatus === 302) {
                formRes = await this.request.get(formPath);
                if (formRes.status() === 200) {
                  formHtml = await formRes.text();
                  nameToPk = parseDeliverUnitFormCheckboxes(formHtml);
                }
              }
            }
          }
          for (const du of deliver_units) {
            const pk = nameToPk.get(du.name);
            if (pk !== undefined) {
              const n = Number(pk);
              if (Number.isInteger(n) && n > 0) du.server_id = n;
            }
          }
        }
      } catch {
        // Server-PK enrichment is best-effort — never fail listDeliverUnits
        // over it. Callers that genuinely need server_id will see undefined
        // and surface a typed error at use-site (e.g. createPaymentUnit's
        // existing checkbox-mapping diagnostic).
      }
    }
    return { deliver_units };
  };

  syncDeliverUnits: ConnectClient['syncDeliverUnits'] = async ({ organization_slug, opportunity_id }) => {
    const pagePath = `/a/${organization_slug}/opportunity/${opportunity_id}/`;
    const page = await this.request.get(pagePath);
    if (page.status() !== 200) throw await httpErrorFor(page, pagePath);
    const csrf = extractFormCsrfToken(await page.text()) ?? this.opts.csrfToken;
    const path = `${pagePath}sync_deliver_units/`;
    const res = await this.request.post(path, {
      headers: { Referer: `${this.opts.baseUrl}${pagePath}`, Origin: this.opts.baseUrl, 'X-CSRFToken': csrf, 'HX-Request': 'true' },
    });
    // Connect answers one plain sentence: 200, 400 (no build) or 502 (CommCare HQ did not answer).
    if (res.status() !== 200) throw await httpErrorFor(res, path, 'POST');
    if (/<(?:!doctype|html|form)\b/i.test(await res.text())) {
      throw new ConnectValidationError([`POST ${path} answered with a web page, not the sync's result: check the session and that ${organization_slug} may edit this opportunity.`]);
    }
    return { organization_slug, opportunity_id, ...(await this.listDeliverUnits({ organization_slug, opportunity_id })) };
  };

  // ── Raising an opportunity's total budget ─────────────────────────
  //
  // Connect's "Add Budget" > "New Connect Workers" form (dimagi/commcare-connect@1473854
  // opportunity/views `add_budget_new_users`, forms `AddBudgetNewUsersForm`). It takes the new total,
  // and takes a LOWER one too, so refusing that is ours to do. Success is a 200 with `HX-Redirect`;
  // a refusal is a 200 with the form again.

  private budgetFormPath = (org: string, opp: string) => `/a/${org}/opportunity/${opp}/add_budget_new_users`;

  /** The total Connect holds now, off the form's own field (the database value, never rounded). */
  private async readBudgetForm(org: string, opp: string): Promise<{ total: number; csrf: string }> {
    const path = this.budgetFormPath(org, opp);
    const res = await this.withSessionRetry(() => this.request.get(path));
    if (res.status() !== 200) throw await httpErrorFor(res, path);
    const html = await res.text();
    const raw = extractFormFieldValues(html)['total_budget'] ?? '';
    if (!/^\d+$/.test(raw)) {
      throw new BudgetRaiseRefusedError('current_total_unknown', `Connect's budget form at ${path} shows no current total. Pass the program-manager org and the opportunity UUID.`);
    }
    return { total: Number(raw), csrf: extractFormCsrfToken(html) ?? this.opts.csrfToken };
  }

  /** The program's budget and what it has given out; undefined when they cannot be read for certain. */
  private async readProgramHeadroom(org: string, programName: string | undefined) {
    if (!programName) return undefined;
    try {
      const same = (await this.listPrograms({ organization_slug: org })).programs.filter((p) => p.name === programName);
      if (same.length !== 1) return undefined;
      const p = await this.getProgram({ organization_slug: org, program_id: same[0].id, include_allocated_budget: true });
      return p.budget > 0 && p.allocated_budget !== undefined
        ? { name: programName, budget: p.budget, allocated_budget: p.allocated_budget }
        : undefined;
    } catch {
      return undefined; // Connect makes the same check when the raise is posted
    }
  }

  private async planRaise(args: {
    organization_slug: string; opportunity_id: string; new_total_budget?: number; increase?: number;
  }): Promise<{ preview: BudgetRaisePreview; csrf: string }> {
    const { organization_slug, opportunity_id } = args;
    const form = await this.readBudgetForm(organization_slug, opportunity_id);
    const opp = await this.getOpportunity({ organization_slug, opportunity_id });
    const { payment_units } = await this.listPaymentUnits({ organization_slug, opportunity_id });
    const preview = planBudgetRaise(
      {
        opportunity_id,
        name: opp.name,
        currency: opp.currency ?? '',
        current_total: form.total,
        payment_units,
        program: await this.readProgramHeadroom(organization_slug, opp.program_name),
      },
      args,
    );
    return { preview, csrf: form.csrf };
  }

  private get budgetConfirmations(): BudgetConfirmations {
    return this.opts.budgetConfirmations ?? new CanopyBudgetConfirmations();
  }

  requestBudgetRaise: ConnectClient['requestBudgetRaise'] = async (args) => {
    const { preview } = await this.planRaise(args);
    const asked = confirmationText(preview);
    return { ...preview, asked, ...(await this.budgetConfirmations.request(asked)) };
  };

  raiseOpportunityBudget: ConnectClient['raiseOpportunityBudget'] = async ({ confirmation_id, ...args }) => {
    const { organization_slug, opportunity_id } = args;
    const { preview, csrf } = await this.planRaise(args);
    // Nothing below this line runs without a person's yes to exactly this raise.
    const approval = await this.budgetConfirmations.spend(confirmation_id, confirmationText(preview));

    const path = this.budgetFormPath(organization_slug, opportunity_id);
    let failure: Error | undefined;
    try {
      const res = await this.request.post(path, {
        headers: { Referer: `${this.opts.baseUrl}${path}`, Origin: this.opts.baseUrl, 'X-CSRFToken': csrf, 'HX-Request': 'true' },
        form: { csrfmiddlewaretoken: csrf, add_users: '', total_budget: String(preview.new_total_budget) },
        maxRedirects: 0,
      });
      if (res.status() !== 200) failure = await httpErrorFor(res, path, 'POST');
      else if (!res.headers()['hx-redirect']) failure = validationErrorFromHtml(await res.text(), 'Connect did not take the new total');
    } catch (e) {
      failure = e as Error; // it may have landed all the same, so the read below decides
    }

    let read_back: number | null = null;
    let unread = '';
    try {
      read_back = (await this.readBudgetForm(organization_slug, opportunity_id)).total;
    } catch (e) {
      unread = (e as Error).message;
    }
    const cur = preview.currency;
    const now = read_back === null ? `the total could not be read back (${unread}); check it in Connect` : `Connect now says ${read_back} ${cur}`;
    if (failure && read_back !== preview.new_total_budget) {
      failure.message = `${failure.message}. After the attempt, ${now}. The confirmation is used up: another try needs a new one.`;
      throw failure;
    }
    const matches = read_back === preview.new_total_budget;
    return {
      ...preview,
      ...approval,
      read_back_total_budget: read_back,
      matches,
      message: matches
        ? `Raised from ${preview.current_total_budget} to ${read_back} ${cur}, read back from Connect.`
        : `Connect accepted ${preview.new_total_budget} ${cur}, but ${now}.`,
    };
  };

  listPaymentUnits: ConnectClient['listPaymentUnits'] = async ({ organization_slug, opportunity_id }) => {
    const path = `/a/${organization_slug}/opportunity/${opportunity_id}/payment_unit_table/`;
    const res = await this.request.get(path);
    if (res.status() !== 200) throw await httpErrorFor(res, path);
    return { payment_units: parsePaymentUnitTable(await res.text()) };
  };

  // ── Invites (read-only listing; create/accept moved to REST) ──────

  listInvites: ConnectClient['listInvites'] = async ({ organization_slug, program_id }) => {
    const listRes = await this.request.get(`/a/${organization_slug}/program/`);
    if (listRes.status() !== 200) throw await httpErrorFor(listRes, `/a/${organization_slug}/program/`);
    return { invites: parseInvitesList(await listRes.text(), program_id) };
  };

  /**
   * Invitations addressed TO this org, from its OWN programme page. Connect's
   * `network_manager_home` lists only programmes with an application whose
   * organization is this org, and renders the application id (in the Apply
   * url) for INVITED rows. Non-blind, unlike `listInvites` — see
   * `parseReceivedInvitations` and ace#3009.
   */
  listReceivedInvitations: ConnectClient['listReceivedInvitations'] = async ({ organization_slug }) => {
    const path = `/a/${organization_slug}/program/`;
    const res = await this.request.get(path);
    if (res.status() !== 200) throw await httpErrorFor(res, path);
    return { invitations: parseReceivedInvitations(await res.text(), organization_slug) };
  };

  /**
   * The programme's rows + org directory from the PROGRAMME org's own PM home
   * and Organization Home (ace#3638). Read-only; any non-200 throws, which the
   * accept gate counts as unverified (fails closed).
   */
  getProgramApplicationDirectory: ConnectClient['getProgramApplicationDirectory'] = async ({
    organization_slug,
    program_id,
  }) => {
    const path = `/a/${organization_slug}/program/`;
    const res = await this.request.get(path);
    if (res.status() !== 200) throw await httpErrorFor(res, path);
    const html = await res.text();
    const homePath = `/a/${organization_slug}/organization/`;
    const home = await this.request.get(homePath);
    if (home.status() !== 200) throw await httpErrorFor(home, homePath);
    return {
      rows: parseInvitesList(html, program_id).map((r) => ({
        organization: decodeHtmlEntities(r.organization),
        status: r.status,
        ...(r.id ? { id: r.id } : {}),
      })),
      total_applications: parseProgramApplicationCounters(html, program_id).invited ?? null,
      page_org: { slug: organization_slug, name: parseOrganizationHomeName(await home.text()) },
      other_orgs: parseProgramInviteOrgOptions(html, program_id),
    };
  };

  // ── Organization membership ───────────────────────────────────────

  /**
   * The GET/parse half shared by addOrgMember, removeOrgMember and
   * listOrgMembers: the member table, then the pending-invite table, in that
   * order. GETs only. `page_size=100` is Connect's max page size
   * (PAGE_SIZE_OPTIONS = [20,30,50,100]); pending invites sort by
   * -date_modified, so a fresh invite is on page 1. A failed read fails LOUD —
   * never read as "absent", because absence is what drives the add/remove
   * branches (and would make a verification read report "not a member").
   */
  private readOrgTables = async (organization_slug: string) => {
    const readTable = async <R>(path: string, parse: (html: string) => R[]): Promise<R[]> => {
      const res = await this.request.get(path);
      if (res.status() !== 200) throw await httpErrorFor(res, path);
      return parse(await res.text());
    };
    const members = await readTable(
      `/a/${organization_slug}/organization/member_table?page_size=100`,
      parseOrgMemberTable,
    );
    const pending_invites = await readTable(
      `/a/${organization_slug}/organization/pending_invites_table?page_size=100`,
      parsePendingInviteTable,
    );
    return { members, pending_invites };
  };

  /** Read-only member + pending-invite tables — contract on `ConnectClient.listOrgMembers` (ace#2986). */
  listOrgMembers: ConnectClient['listOrgMembers'] = async ({ organization_slug }) => ({
    organization_slug,
    ...(await this.readOrgTables(organization_slug)),
  });

  /**
   * Create an organization via `/register/organization/` — contract on
   * `ConnectClient.createOrganization` (dimagi-internal/ace#3170). Endpoint
   * read from dimagi/commcare-connect `organization/views.py::organization_create`
   * + `forms.py::OrganizationCreateForm`: only `name` is required; every
   * profile field is optional (model `blank=True`), and omitting a checkbox /
   * multi-select posts it empty, exactly as a browser does.
   */
  createOrganization: ConnectClient['createOrganization'] = async ({
    name,
    short_name,
    contact_emails,
    notes,
    dry_run,
  }) => {
    const wanted = name.trim();
    if (!wanted) throw new ConnectValidationError(['name is required']);
    const slug_predicted = djangoSlugify(wanted);
    const formPath = '/register/organization/';

    // 1. GET the form: CSRF token + the header's membership list.
    const getRes = await this.request.get(formPath, { maxRedirects: 0 });
    if (getRes.status() !== 200) throw await httpErrorFor(getRes, formPath);
    const formHtml = await getRes.text();
    const csrf = extractFormCsrfToken(formHtml) ?? this.opts.csrfToken;
    let match: { slug: string } | undefined = parseHeaderMemberships(formHtml).find(
      (m) => m.name.toLowerCase() === wanted.toLowerCase(),
    );
    // The selector omits the CURRENT org (`request.org`), which Connect's
    // middleware sets from the last org visited — measured 2026-10-18: the
    // form page rendered with request.org = the caller's personal org. So also
    // probe the predicted slug's admin-only member table: a 200 means the
    // caller already administers an org at exactly that slug.
    if (!match && slug_predicted) {
      const probe = await this.request.get(`/a/${slug_predicted}/organization/member_table?page_size=100`, {
        maxRedirects: 0,
      });
      if (probe.status() === 200) match = { slug: slug_predicted };
    }

    const readBack = async (slug: string) => {
      const { members } = await this.readOrgTables(slug);
      const rows = members.map((m) => ({ email: m.email, role: m.role }));
      return { members: rows, admin_verified: rows.some((m) => m.role === 'admin') };
    };

    // Refuse-before-write: an org of this name the caller already belongs to
    // is the answer, not a reason to POST. There is no delete.
    if (match) {
      return {
        name: wanted,
        created: false,
        dry_run: Boolean(dry_run),
        existing: true,
        slug: match.slug,
        slug_predicted,
        ...(dry_run ? {} : await readBack(match.slug)),
      };
    }
    if (dry_run) {
      return { name: wanted, created: false, dry_run: true, existing: false, slug_predicted };
    }

    // 2. POST the form; never follow the redirect — its Location is the slug.
    const form: Record<string, string> = { csrfmiddlewaretoken: csrf, name: wanted };
    if (short_name) form.short_name = short_name;
    if (contact_emails?.length) form.contact_emails = contact_emails.join('\n');
    if (notes) form.notes = notes;
    const postRes = await this.request.post(formPath, {
      form,
      maxRedirects: 0,
      headers: { Referer: `${this.opts.baseUrl}${formPath}`, 'X-CSRFToken': csrf },
    });
    if (postRes.status() === 200) {
      const html = await postRes.text();
      const fields = parseFormErrorsByField(html);
      const flat = parseFormErrors(html);
      throw new OrganizationCreateRejectedError(wanted, flat.length ? flat : Object.values(fields).flat(), fields);
    }
    if (postRes.status() < 300 || postRes.status() >= 400) throw await httpErrorFor(postRes, formPath, 'POST');
    const location = postRes.headers()['location'];
    const slug = parseOrgSlugFromCreateRedirect(location);
    if (!slug) {
      throw new ConnectError(
        `POST ${formPath} redirected to ${location ?? '(no Location)'}, which is not an organization URL; ` +
          'the org may or may not exist — check the Connect org selector before retrying (dimagi-internal/ace#3170).',
      );
    }

    // 3. Read back: the creator must be the new org's admin.
    return { name: wanted, created: true, dry_run: false, existing: false, slug, slug_predicted, ...(await readBack(slug)) };
  };

  /**
   * Invite a human user to a Connect workspace (organization) by email.
   * Full contract + the two clean_email rules are documented on
   * `ConnectClient.addOrgMember`. Endpoint probed against commcare-connect
   * `organization/views.py::add_members_form` + `forms.py::OrganizationInviteForm`
   * (the source of truth — POST `/a/<org>/organization/member`, form
   * fields `email` + `role`).
   *
   * The view is `@api_view(["POST"]) @org_admin_required` and ALWAYS
   * 302-redirects to `?active_tab=members` — including on validation
   * failure, which it does NOT echo. So the POST status can't distinguish
   * success from rejection; we verify by reading back BOTH tables.
   *
   * ace#2503: the view now calls `OrganizationInvite.send_invite`, so a
   * successful add is a PENDING INVITE (`pending_invites_table`), not a row
   * in `org_member_table` — the membership only appears once the invitee
   * accepts. Reading the member table alone reported every successful invite
   * as a failure.
   */
  addOrgMember: ConnectClient['addOrgMember'] = async ({ organization_slug, email, role }) => {
    const wantRole = role ?? 'member';
    const findRow = <R extends OrgMemberRow>(rows: R[]): R | null =>
      rows.find((r) => r.email.toLowerCase() === email.toLowerCase()) ?? null;
    const readBoth = async () => {
      const t = await this.readOrgTables(organization_slug);
      return { member: findRow(t.members), pending: findRow(t.pending_invites) };
    };

    // 0. PRE-read both tables. Connect's OrganizationInviteForm.clean_email
    //    REJECTS existing members (and addresses in the reinvite cooldown), so
    //    for those the POST is a silent no-op — same 302 as success. Without
    //    the before-state we cannot tell "added" from "was already there", and
    //    we would report a role that was never applied. (ace#911, ace#2503)
    const pre = await readBoth();
    const before = pre.member;
    // 1. GET the org home page — it renders the add-member modal whose
    //    form carries the {% csrf_token %} we need.
    const homePath = `/a/${organization_slug}/organization/`;
    const homeRes = await this.request.get(homePath);
    if (homeRes.status() !== 200) throw await httpErrorFor(homeRes, homePath);
    const csrf = extractFormCsrfToken(await homeRes.text()) ?? this.opts.csrfToken;

    // 2. POST the membership form.
    const postPath = `/a/${organization_slug}/organization/member`;
    const postRes = await this.request.post(postPath, {
      form: { csrfmiddlewaretoken: csrf, email, role: wantRole },
      maxRedirects: 0,
      headers: {
        Referer: `${this.opts.baseUrl}${homePath}`,
        'X-CSRFToken': csrf,
      },
    });
    // 302 (redirect to the members tab) is the normal outcome for BOTH
    // success and validation failure; only a non-redirect/non-200 is a
    // hard transport/permission error (e.g. 403 if the ACE session user
    // isn't an org admin — @org_admin_required).
    if (postRes.status() !== 302 && postRes.status() !== 200) {
      throw await httpErrorFor(postRes, postPath, 'POST');
    }

    // 3. POST-read. `page_size=100` is Connect's max page size
    //    (PAGE_SIZE_OPTIONS = [20,30,50,100]); a fresh membership sorts to
    //    the end of the queryset, so the large page keeps it on the single
    //    page for any realistic workspace (<100 members).
    const post = await readBoth();
    const after = post.member ?? before;

    if (!after) {
      const pending = post.pending;
      if (pending) {
        const base = {
          organization_slug,
          email,
          // The role Connect STORED on the invite, read back — never the ask.
          role: pending.role,
          requested_role: wantRole,
          invited_on: pending.invited_on,
          expires_on: pending.expires_on,
        };
        if (!pre.pending) {
          // Absent from both tables before, pending invite after: this call
          // created the invite (and Connect emailed it). Membership follows
          // when the invitee accepts — they do NOT need an account first.
          return { ...base, status: 'invited-pending' as const };
        }
        // Already pending before. Connect's send_invite REFRESHES a pending
        // invite (new role, new token, re-sent) unless it is inside the
        // reinvite cooldown, in which case the POST was a no-op. Either way
        // the read-back role is the truth; flag a requested role that didn't land.
        const result = { ...base, status: 'already-invited' as const };
        if (pending.role?.toLowerCase() !== wantRole.toLowerCase()) {
          return {
            ...result,
            role_unchanged: {
              requested: wantRole,
              actual: pending.role,
              note:
                `'${email}' already had a pending invite with role '${pending.role ?? 'unknown'}' and the requested ` +
                `role '${wantRole}' was NOT applied — most likely Connect's reinvite cooldown rejected the POST ` +
                `("An invite was just sent to this address"). Retry after a few minutes, or change it in the Connect UI.`,
            },
          };
        }
        return result;
      }
      // In NEITHER table after the POST → Connect genuinely recorded nothing.
      // The 302 does not echo the reason. OrganizationInviteForm rejects an
      // invalid email, an existing member (excluded by the pre-read), or an
      // address inside the reinvite cooldown whose invite is no longer pending
      // (e.g. just revoked or accepted). A missing Connect account is NOT a
      // cause any more: Connect invites unknown addresses and the invitee signs
      // up from the invite link (ace#2503).
      throw new ConnectValidationError(
        [
          `Connect recorded neither a membership nor a pending invite for '${email}' in workspace '${organization_slug}' ` +
            `after the add-member POST (it 302s on rejection without echoing the reason). They were not a member or ` +
            `pending invitee beforehand. Likely causes: an invalid email address, or Connect's reinvite cooldown on an ` +
            `invite that was just revoked/accepted. Check the workspace's Members tab in the Connect UI.`,
        ],
        { email: ['Connect did not record a membership or pending invite for this email'] },
      );
    }

    if (before) {
      // They were already a member: clean_email rejected the form, so NOTHING
      // changed — least of all the role. Report the stored role, not the ask.
      const result = {
        organization_slug,
        email,
        role: after.role,
        requested_role: wantRole,
        status: 'already-member' as const,
      };
      if (after.role?.toLowerCase() !== wantRole.toLowerCase()) {
        return {
          ...result,
          role_unchanged: {
            requested: wantRole,
            actual: after.role,
            note:
              `'${email}' was already a member with role '${after.role ?? 'unknown'}'. Connect's add-member form ` +
              `excludes existing members (OrganizationInviteForm.clean_email), so the requested role '${wantRole}' was NOT ` +
              `applied and no membership was modified. Change an existing member's role in the Connect UI.`,
          },
        };
      }
      return result;
    }

    return {
      organization_slug,
      email,
      role: after.role,
      requested_role: wantRole,
      status: 'invited' as const,
    };
  };

  /**
   * Inverse of addOrgMember — full contract on `ConnectClient.removeOrgMember`.
   * Probed against commcare-connect `organization/views.py`:
   *   remove_members: POST /a/<org>/organization/member/remove, form
   *     `membership_ids` (UserOrganizationMembership pk, the member table's
   *     `row_checkbox_<pk>`); refuses the caller's own membership; 302.
   *   revoke_invite: POST /a/<org>/organization/invite/<pk>/revoke (htmx; the
   *     pending table's Revoke button); 200 with the re-rendered table.
   * Neither echoes the outcome reliably, so both tables are read after.
   */
  removeOrgMember: ConnectClient['removeOrgMember'] = async ({ organization_slug, email }) => {
    const findRow = <R extends OrgMemberRow>(rows: R[]): R | null =>
      rows.find((r) => r.email.toLowerCase() === email.toLowerCase()) ?? null;
    const readBoth = async () => {
      const t = await this.readOrgTables(organization_slug);
      return { member: findRow(t.members), pending: findRow(t.pending_invites) };
    };

    const pre = await readBoth();
    if (!pre.member && !pre.pending) {
      return { organization_slug, email, status: 'not-present' as const };
    }
    const target = pre.member ?? pre.pending!;
    if (!target.id) {
      throw new ConnectValidationError(
        [
          `Found '${email}' in workspace '${organization_slug}' but its row carries no id ` +
            `(no row_checkbox_<pk> / invite revoke link) — Connect's table markup changed. Remove it in the Connect UI.`,
        ],
        { email: ['row id not found'] },
      );
    }

    const homePath = `/a/${organization_slug}/organization/`;
    const homeRes = await this.request.get(homePath);
    if (homeRes.status() !== 200) throw await httpErrorFor(homeRes, homePath);
    const csrf = extractFormCsrfToken(await homeRes.text()) ?? this.opts.csrfToken;
    const headers = { Referer: `${this.opts.baseUrl}${homePath}`, 'X-CSRFToken': csrf };

    const postPath = pre.member
      ? `/a/${organization_slug}/organization/member/remove`
      : `/a/${organization_slug}/organization/invite/${target.id}/revoke`;
    const form: Record<string, string> = { csrfmiddlewaretoken: csrf };
    if (pre.member) form.membership_ids = target.id;
    const postRes = await this.request.post(postPath, {
      form,
      maxRedirects: 0,
      headers: pre.member ? headers : { ...headers, 'HX-Request': 'true' },
    });
    if (postRes.status() !== 302 && postRes.status() !== 200) {
      throw await httpErrorFor(postRes, postPath, 'POST');
    }

    const post = await readBoth();
    const stillThere = pre.member ? post.member : post.pending;
    if (stillThere) {
      throw new ConnectValidationError(
        [
          `'${email}' is still ${pre.member ? 'a member of' : 'invited to'} workspace '${organization_slug}' after the ` +
            `${pre.member ? 'remove-members' : 'revoke-invite'} POST. Connect does not echo why (it refuses to remove ` +
            `the caller's own membership). Check the workspace's Members tab in the Connect UI.`,
        ],
        { email: ['still present after removal'] },
      );
    }
    return {
      organization_slug,
      email,
      status: pre.member ? ('removed' as const) : ('invite-revoked' as const),
      role: target.role,
    };
  };

  // ── Learn progression (authoritative Deliver-gate read) ──────────

  getLearnProgress: ConnectClient['getLearnProgress'] = async ({ domain, opportunity_id }) => {
    // WorkerLearnView renders an htmx fragment; the `HX-Request` header is
    // what returns the table fragment rather than the full page chrome.
    const path = `/a/${domain}/opportunity/${opportunity_id}/workers/learn/`;
    const res = await this.request.get(path, { headers: { 'HX-Request': 'true' } });
    if (res.status() !== 200) throw await httpErrorFor(res, path);
    const { workers } = parseWorkerLearnTable(await res.text());
    return { domain, opportunity_id, workers };
  };

  getDeliverProgress: ConnectClient['getDeliverProgress'] = async ({ domain, opportunity_id }) => {
    // WorkerDeliverView is the Deliver sibling of WorkerLearnView; same
    // htmx contract — `HX-Request` returns the table fragment, not the
    // full page chrome. Probed live 2026-07-30 (dimagi-internal/ace#1066).
    const path = `/a/${domain}/opportunity/${opportunity_id}/workers/deliver/`;
    const res = await this.request.get(path, { headers: { 'HX-Request': 'true' } });
    if (res.status() !== 200) throw await httpErrorFor(res, path);
    const { workers } = parseWorkerDeliverTable(await res.text());
    return { domain, opportunity_id, workers };
  };

  /**
   * Worker → OpportunityAccess id map from the microplanning page in
   * assignment mode — contract on `ConnectClient.listMicroplanningAssignees`.
   * GET only; `assignment_mode=1` is what makes Connect render the block.
   */
  listMicroplanningAssignees: ConnectClient['listMicroplanningAssignees'] = async ({
    organization_slug,
    opportunity_id,
  }) => {
    const path = `/a/${organization_slug}/microplanning/${opportunity_id}/?assignment_mode=1`;
    const res = await this.request.get(path);
    if (res.status() !== 200) throw await httpErrorFor(res, path);
    return {
      organization_slug,
      opportunity_id,
      assignees: parseMicroplanningAssignees(await res.text(), `GET ${path}`),
    };
  };

  /**
   * Microplanning on/off for one opportunity — contract on
   * `ConnectClient.setMicroplanning`. Connect sets no `csrftoken` cookie for
   * ACE's session, so the token comes from the opportunity page's `hx-headers`.
   */
  setMicroplanning: ConnectClient['setMicroplanning'] = async ({ organization_slug, opportunity_id, enabled }) => {
    const pagePath = `/a/${organization_slug}/opportunity/${opportunity_id}/`;
    const page = await this.request.get(pagePath);
    if (page.status() !== 200) throw await httpErrorFor(page, pagePath);
    const csrf = extractFormCsrfToken(await page.text()) ?? this.opts.csrfToken;
    const path = `/api/opportunities/${opportunity_id}/microplanning/`;
    const res = await this.request.put(path, {
      data: { enabled },
      headers: { Referer: `${this.opts.baseUrl}${pagePath}`, Origin: this.opts.baseUrl, 'X-CSRFToken': csrf },
    });
    if (res.status() !== 200) throw await httpErrorFor(res, path, 'PUT');
    const now = (JSON.parse(await res.text()) as { enabled?: unknown }).enabled;
    if (now !== enabled) {
      throw new ConnectValidationError(
        [
          `Asked Connect to set microplanning to ${enabled} on ${opportunity_id}; it answered enabled=${String(now)}. ` +
            `A program-wide or global flag keeps it on: turn it off there, on Connect's Toggles page.`,
        ],
        { enabled: [`is ${String(now)}`] },
      );
    }
    return { organization_slug, opportunity_id, enabled };
  };

  // ── Invoices (stub — page shape not yet probed) ───────────────────

  listInvoices: ConnectClient['listInvoices'] = async ({ organization_slug, opportunity_id }) => {
    const path = `/a/${organization_slug}/opportunity/${opportunity_id}/invoices/`;
    const res = await this.request.get(path);
    if (res.status() !== 200) return { invoices: [] };
    return { invoices: [] };
  };

  getInvoice: ConnectClient['getInvoice'] = async ({ organization_slug, invoice_id }) => {
    const path = `/a/${organization_slug}/invoice/${invoice_id}/`;
    const res = await this.request.get(path);
    if (res.status() !== 200) throw await httpErrorFor(res, path);
    return {
      id: invoice_id,
      opportunity_id: '',
      organization_name: '',
      amount: 0,
      currency: '',
      status: 'draft',
    };
  };

  // ── HTML-form fallbacks for the eight write atoms ─────────────────
  //
  // These exist because commcare-connect PR #1135 (the REST automation API)
  // is merged but not deployed to connect.dimagi.com prod (verified
  // 2026-05-01: `POST /api/programs/` returns 404). The composite tries
  // REST first; only when REST 404s does it fall back here. Once Connect
  // ships PR #1135 to prod, these methods stop firing — no flag flip
  // required.
  //
  // Coverage:
  //   - createProgram         simple form, single POST → list & match by name
  //   - sendLloInvite         simple form, single POST to /program/<uuid>/invite
  //   - sendFlwInvite         simple form, single POST to /opportunity/<uuid>/user_invite/
  //   - activateOpportunity   reuse postEditForm with active=true
  //   - createPaymentUnit/s   single-PU form per item (server has no batch
  //                           endpoint here); plural loops the singular
  //   - createOpportunity     HTMX init-form fallback rewired in 0.10.82:
  //                           register HQ key → resolve learn/deliver app
  //                           values → POST /opportunity/init/ → return
  //                           the new opp UUID. Does NOT drive the
  //                           wizard's payment-units or finalize steps —
  //                           those are separate atoms. The pre-0.10.81
  //                           code attempted to POST /finalize/ inline,
  //                           which 500s because the form doesn't accept
  //                           a `program` field and finalize requires PUs
  //                           that don't yet exist at create time.
  //   - acceptProgramApplication  Connect's PM-side UI has no accept button;
  //                           accept happens on the LLO side via
  //                           /a/<llo>/program/<id>/application/<app>/accept/.
  //                           If the caller can supply the LLO org slug we
  //                           POST it; otherwise we throw.

  // Map ISO 4217 currency human names → codes the form accepts. The form
  // value is always the ISO code (e.g. "USD"); the REST API also accepts
  // the same code, so usually we pass the input through verbatim. This
  // helper just guards a subset of common human-name inputs we've seen
  // skills emit by accident.
  private static normalizeCurrency(input: string): string {
    if (!input) return '';
    const s = input.trim().toUpperCase();
    if (/^[A-Z]{3}$/.test(s)) return s; // already ISO
    const aliases: Record<string, string> = {
      'US DOLLAR': 'USD',
      'EURO': 'EUR',
      'POUND STERLING': 'GBP',
    };
    return aliases[s] ?? input;
  }

  // The HTML country select uses ISO 3166-1 alpha-3 codes (e.g. "USA"),
  // while the REST API accepts the human name (e.g. "United States of
  // America"). We need to translate input → ISO-3 by reading the country
  // <select> on a freshly-fetched form page. Cached per-request would be
  // nicer, but skill calls are one-at-a-time so we fetch on demand.
  private async resolveCountryCode(html: string, input: string): Promise<string> {
    const s = (input ?? '').trim();
    if (!s) return '';
    if (/^[A-Z]{3}$/.test(s)) return s; // already ISO-3
    const selectMatch = html.match(/<select[^>]*name="country"[^>]*>([\s\S]*?)<\/select>/);
    if (!selectMatch) return s;
    const opts = [...selectMatch[1].matchAll(/<option\s+value="([A-Z]{3})"[^>]*>\s*([^<]+?)\s*<\/option>/g)];
    const lc = s.toLowerCase();
    const exact = opts.find((m) => m[2].trim().toLowerCase() === lc);
    if (exact) return exact[1];
    // Fallback: contains-match for inputs like "United States" → "USA"
    const partial = opts.find((m) => m[2].trim().toLowerCase().includes(lc));
    return partial?.[1] ?? s;
  }

  // Resolve a delivery_type input (slug-shaped string, display name, or int
  // FK) → the int FK the form's <select> accepts.
  //
  // Two things this used to get wrong (dimagi-internal/ace#2865):
  //
  //  1. It compared the input against `t.name` ONLY. A hyphenated,
  //     slug-shaped string — which is exactly what a PDD's
  //     `connect_delivery_type` holds, and what the old
  //     `connect_list_delivery_types` handed back as `slug` — never matched:
  //     `"turmeric-market-study"` is neither `=== "turmeric market study"`
  //     nor `.includes()`-d by it. Both sides are now normalised through
  //     `normalizeDeliveryTypeLabel`, so the two spellings meet.
  //  2. On a miss it returned `''`, and the caller posted an EMPTY
  //     `delivery_type` — a wrong value dressed as a resolution. Now it
  //     throws, naming every `{id, name}` the live form offers, because a
  //     create-time-only field posted blank is not something a downstream
  //     error message can ever explain.
  private resolveDeliveryTypeId(html: string, input: number | string): string {
    if (typeof input === 'number') return String(input);
    if (/^\d+$/.test(input)) return input;
    const types = parseDeliveryTypeOptions(html);
    const want = normalizeDeliveryTypeLabel(input);
    const hit =
      types.find((t) => normalizeDeliveryTypeLabel(t.name) === want) ??
      types.find((t) => normalizeDeliveryTypeLabel(t.name).includes(want));
    if (!hit) {
      const offered = types.map((t) => `${t.id}=${t.name}`).join(', ') || '(none parsed)';
      const msg =
        `delivery_type: no delivery type on this organization matches ` +
        `${JSON.stringify(input)}. Connect's programme-create form offers: ${offered}. ` +
        `Pass the int id from connect_list_delivery_types — the form keys on the int FK, ` +
        `and the page exposes no slug to match a slug-shaped string against ` +
        `(dimagi-internal/ace#2865).`;
      throw new ConnectValidationError([msg], { delivery_type: [msg] });
    }
    return String(hit.id);
  }

  // ── Programs ──────────────────────────────────────────────────────

  /**
   * POSTs `/a/<org>/program/init/` with the same form fields the live HTMX
   * page exposes (`name`, `description`, `delivery_type` (int FK),
   * `budget`, `currency` (ISO), `country` (ISO-3), `start_date`,
   * `end_date`). On success Connect responds with a 200 HTML body — there
   * is no Location header — so we identify the new program by listing
   * programs and matching by name.
   *
   * The form's create-side validation will reject missing fields with
   * `<p id="error_N_id_<field>" class="text-red-500…">…</p>` markers;
   * `parseFormErrorsByField` extracts those and we surface them as a
   * `ConnectValidationError`.
   */
  createProgram: ConnectClient['createProgram'] = async (args) => {
    const orgSlug = args.organization_slug;
    const formPath = `/a/${orgSlug}/program/init/`;
    const formRes = await this.request.get(formPath);
    if (formRes.status() !== 200) throw await httpErrorFor(formRes, formPath);
    const formHtml = await formRes.text();
    const csrf = extractFormCsrfToken(formHtml) ?? this.opts.csrfToken;

    const form: Record<string, string> = {
      csrfmiddlewaretoken: csrf,
      name: args.name,
      description: args.description,
      delivery_type: this.resolveDeliveryTypeId(formHtml, args.delivery_type),
      budget: String(args.budget),
      currency: PlaywrightBackend.normalizeCurrency(args.currency),
      country: await this.resolveCountryCode(formHtml, args.country),
      start_date: args.start_date,
      end_date: args.end_date,
    };

    const postRes = await this.request.post(formPath, {
      form,
      maxRedirects: 0,
      headers: {
        Referer: `${this.opts.baseUrl}/a/${orgSlug}/program/`,
        'X-CSRFToken': csrf,
      },
    });

    // The HTMX form responds 200 in BOTH the success and the field-error
    // case — the difference is whether the response body re-renders the
    // form with errorlists embedded. So we try error-parsing first; if
    // none found, we treat it as success and look up the new program by
    // name in the list page.
    if (postRes.status() === 200) {
      const respHtml = await postRes.text();
      const errs = parseFormErrors(respHtml);
      if (errs.length) throw validationErrorFromHtml(respHtml, 'program create rejected');
      // Success path: list & match by name. This is awkward but the HTMX
      // response gives us no UUID — Connect's template returns the swapped
      // form fragment, not a redirect or JSON.
      const created = await this.findProgramByName(orgSlug, args.name);
      if (!created) {
        throw new ConnectError(
          `program create succeeded HTTP 200 but no program named "${args.name}" was found in /a/${orgSlug}/program/. ` +
            'Either Connect rejected the create silently or the listing is stale.',
        );
      }
      return created;
    }
    if (postRes.status() === 302) {
      // Some templates emit a redirect — handle it just in case.
      const loc = postRes.headers()['location'] ?? '';
      const m = loc.match(/\/program\/([a-f0-9-]{36})/);
      if (m) return await this.getProgram({ organization_slug: orgSlug, program_id: m[1] });
      const created = await this.findProgramByName(orgSlug, args.name);
      if (created) return created;
    }
    throw await httpErrorFor(postRes, formPath, 'POST');
  };

  /** Internal: list programs for an org, return the most recent match by name. */
  private async findProgramByName(orgSlug: string, name: string): Promise<Program | undefined> {
    const { programs } = await this.listPrograms({ organization_slug: orgSlug, name });
    if (!programs.length) return undefined;
    // Name-filtered rows come back hydrated to full Program shape —
    // listPrograms runs getProgram per match (jjackson/ace#1089) — so no
    // second hydration fetch is needed here.
    return programs[0] as Program;
  }

  // ── Opportunities (HTMX init-form fallback, rewired 0.10.82) ──

  /**
   * Drive Connect's HTML opportunity-creation form. Live-probed against
   * connect.dimagi.com 2026-05-02; the prior 0.10.81 implementation
   * 500-failed because it sent a `program` field the form doesn't accept
   * AND tried to drive a `/finalize/` step inside this atom that the
   * server can only accept once payment units exist.
   *
   * What the live wizard actually looks like (probed 2026-05-02):
   *
   *   1. The /opportunity/init/ form is the ONLY create endpoint on
   *      connect.dimagi.com. It produces standalone (un-managed)
   *      opportunities — there is NO `program` field on the HTML form.
   *      Sending one is silently ignored. Program binding for downstream
   *      EOI / multi-LLO routing happens via the REST automation API
   *      ([commcare-connect#1135](https://github.com/dimagi/commcare-connect/pull/1135));
   *      this fallback only fires when REST 404s, so the resulting opp
   *      is necessarily standalone.
   *
   *   2. The form is HTMX-cascaded. Endpoints (no `/a/<org>/` prefix —
   *      they hang off the global `/users/...` and `/hq/...` routes):
   *        - `GET /users/api_keys/?hq_server=<int_fk>`
   *            → `<select>` of registered HQ API keys (truncated label →
   *               int FK as value)
   *        - `GET /hq/domains/?hq_server=<id>&api_key=<id>`
   *            → `<select>` of HQ project-spaces the key has access to
   *        - `GET /hq/applications/?hq_server=<id>&<learn|deliver>_app_domain=<d>&api_key=<id>`
   *            → `<select>` whose `value` attribute is a JSON string
   *               `{"id":"<32hex>","name":"<status> - <app name>"}`. The
   *               status prefix in `name` is informational only — Connect
   *               currently labels everything as "Unreleased" regardless
   *               of HQ-side release state. Sending the JSON verbatim
   *               (including the prefix) is what the form expects.
   *
   *   3. `POST /a/<org>/opportunity/add_api_key/` registers a new HQ key
   *      against an `hq_server`; the key shows up in subsequent
   *      `/users/api_keys/` lookups by truncated label.
   *
   *   4. `POST /a/<org>/opportunity/init/` with the assembled form body
   *      302-redirects to `/a/<org>/opportunity/<uuid>/payment_units/create`
   *      on success. Validation errors return 200 with crispy-tailwind
   *      `<p id="error_N_id_<field>">` markers.
   *
   * What the wizard does NOT do here:
   *   - The init step does NOT take dates or budget. Those are wizard
   *     step 3 (`/finalize/`), which requires payment units to exist
   *     first. PUs are a separate atom (`createPaymentUnit(s)`) and the
   *     orchestrator runs them after this atom returns. The opportunity
   *     becomes runnable when a separate `activateOpportunity` call
   *     toggles `active=on` on the edit form (server-side guards reject
   *     activation if PUs / dates / budget are missing — that's the
   *     correct surfaced error).
   *   - There is no `target_organization_slug` field on the HTML form —
   *     standalone opps live under the calling org. A cross-org create
   *     is REST-only, so this fallback THROWS
   *     `CrossOrgCreateUnsupportedError` when the target differs.
   *   - The `program` field is NOT sent (form doesn't accept it).
   *
   * The shared learn/deliver `hq_server_url` + `api_key` invariant still
   * holds — Connect's form has a single picker for each.
   */
  createOpportunity: ConnectClient['createOpportunity'] = async (args) => {
    if (
      args.target_organization_slug &&
      args.target_organization_slug !== args.organization_slug
    ) {
      // The HTML form creates under the org in its URL. There is no field for
      // `target_organization_slug` — that's REST-only. This used to WARN and
      // create under the acting (PM) org anyway, which is unrepairable (the
      // holding org is create-time only) and, since Phase 4 now requires an
      // NM-held opportunity (ace#2419), silently recreated the self-managed
      // defect. Refuse before any network call.
      throw new CrossOrgCreateUnsupportedError(args.organization_slug, args.target_organization_slug);
    }

    if (args.learn_app.hq_server_url !== args.deliver_app.hq_server_url) {
      throw new ConnectValidationError([
        `Playwright fallback requires learn_app.hq_server_url and deliver_app.hq_server_url to match (Connect's HTML form has a single hq_server picker). Got '${args.learn_app.hq_server_url}' vs '${args.deliver_app.hq_server_url}'.`,
      ]);
    }
    // Connect's HTML form similarly has a single api_key picker shared
    // across learn + deliver. We expect both nested objects to use the
    // same key for the fallback path.
    if (args.learn_app.api_key !== args.deliver_app.api_key) {
      throw new ConnectValidationError([
        `Playwright fallback requires learn_app.api_key and deliver_app.api_key to match (Connect's HTML form has a single api_key picker).`,
      ]);
    }

    const orgSlug = args.organization_slug;
    const formPath = `/a/${orgSlug}/opportunity/init/`;

    // 1. GET the init form → CSRF + hq_server option list.
    const formRes = await this.request.get(formPath);
    if (formRes.status() !== 200) throw await httpErrorFor(formRes, formPath, 'GET');
    const formHtml = await formRes.text();
    const csrf = extractFormCsrfToken(formHtml) ?? this.opts.csrfToken;

    const hqServerId = resolveHqServer(formHtml, args.learn_app.hq_server_url);
    if (!hqServerId) {
      throw new ConnectValidationError(
        [
          `hq_server_url '${args.learn_app.hq_server_url}' did not match any Connect-known server. ` +
            `Use 'prod', 'india', 'eu', a server URL like 'https://www.commcarehq.org', or the int FK directly.`,
        ],
        { hq_server: ['Unknown server'] },
      );
    }

    // 2. Register the raw HQ API key with Connect (idempotent) → int FK.
    const apiKeyId = await this.ensureHqApiKeyRegistered({
      organization_slug: orgSlug,
      hq_server_id: hqServerId,
      api_key: args.learn_app.api_key,
      csrf,
    });

    // 3. Resolve learn/deliver app ids → JSON-encoded form values.
    const learnAppValue = await this.resolveHqAppValue({
      hq_server_id: hqServerId,
      domain: args.learn_app.cc_domain,
      api_key_id: apiKeyId,
      app_id: args.learn_app.cc_app_id,
      domainField: 'learn_app_domain',
    });
    const deliverAppValue = await this.resolveHqAppValue({
      hq_server_id: hqServerId,
      domain: args.deliver_app.cc_domain,
      api_key_id: apiKeyId,
      app_id: args.deliver_app.cc_app_id,
      domainField: 'deliver_app_domain',
    });

    // 4. Refetch CSRF — Django one-shot tokens may have rotated after
    //    the add_api_key POST. The HTML init form requires currency +
    //    country (it does NOT have a `program` field, so it can't
    //    inherit them server-side the way the REST API does). We still
    //    look up the parent program to source those two values, even
    //    though we never POST a `program=<uuid>` field.
    const formRes2 = await this.request.get(formPath);
    if (formRes2.status() !== 200) throw await httpErrorFor(formRes2, formPath, 'GET');
    const formHtml2 = await formRes2.text();
    const csrf2 = extractFormCsrfToken(formHtml2) ?? this.opts.csrfToken;
    const program = await this.getProgram({
      organization_slug: orgSlug,
      program_id: args.program_id,
    });
    // Resolve country from the form's <select> options (the form expects
    // ISO-3 codes; the program may store the human-readable name).
    const resolvedCountry = await this.resolveCountryCode(formHtml2, program.country ?? 'USA');

    const initBody: Record<string, string> = {
      csrfmiddlewaretoken: csrf2,
      name: args.name,
      short_description: args.short_description,
      description: args.description,
      currency: PlaywrightBackend.normalizeCurrency(program.currency ?? 'USD'),
      country: resolvedCountry || 'USA',
      hq_server: hqServerId,
      api_key: apiKeyId,
      learn_app_domain: args.learn_app.cc_domain,
      learn_app: learnAppValue,
      learn_app_passing_score: String(args.learn_app.passing_score),
      learn_app_description: args.learn_app.description ?? '',
      deliver_app_domain: args.deliver_app.cc_domain,
      deliver_app: deliverAppValue,
    };

    const initRes = await this.request.post(formPath, {
      form: initBody,
      maxRedirects: 0,
      headers: {
        Referer: `${this.opts.baseUrl}/a/${orgSlug}/opportunity/init/`,
        'X-CSRFToken': csrf2,
      },
    });

    let createdOppId: string | undefined;
    if (initRes.status() === 302) {
      const loc = initRes.headers()['location'] ?? '';
      // Live success redirects to /a/<org>/opportunity/<uuid>/payment_units/create
      // (the wizard's step-2 page). Earlier templates may redirect to
      // /opportunity/<uuid>/init/edit/ — both forms include the UUID we want.
      const m = loc.match(/\/opportunity\/([a-f0-9-]{36})\b/);
      createdOppId = m?.[1];
      if (!createdOppId) {
        // extractUuidFromPath looks for `/<keyword>/<uuid>/` shape.
        createdOppId = extractUuidFromPath(loc, 'opportunity');
      }
      if (!createdOppId) {
        // Last resort: list opps and match by name (most recent wins).
        const list = await this.listOpportunities({ organization_slug: orgSlug, name: args.name });
        if (!list.opportunities[0]) {
          throw new HttpError(
            500,
            `POST ${formPath}`,
            `opportunity create succeeded (302) but "${args.name}" not found in list and Location='${loc}' contained no opp UUID`,
          );
        }
        createdOppId = list.opportunities[0].id;
      }
    } else if (initRes.status() === 200) {
      throw validationErrorFromHtml(await initRes.text(), 'opportunity init rejected');
    } else {
      throw await httpErrorFor(initRes, formPath, 'POST');
    }

    // 5. Hydrate. The opp won't have start/end/budget/active set yet —
    //    those are configured via separate atoms (createPaymentUnit(s),
    //    then activateOpportunity which toggles `active=on` on the edit
    //    form, which itself triggers Connect's payment-unit / dates /
    //    budget guards).
    return await this.getOpportunity({
      organization_slug: orgSlug,
      opportunity_id: createdOppId,
    });
  };

  /**
   * Private helper (was a public atom before 0.10.47): register an HQ
   * API key with Connect via the HTMX `/opportunity/add_api_key/` endpoint
   * and return its Connect-side int FK as string. Idempotent: if the key
   * is already registered for this hq_server, look up and return the
   * existing id without re-POSTing.
   *
   * Background: Connect's create-opportunity form takes `api_key` as an
   * int FK to a Connect-internal `HQApiKey` record, NOT the raw 40-char
   * HQ API key. PR #1135's REST API does this server-side via
   * `get_or_create`; the HTML form expects the user to register the key
   * via the "+" / "Add API Key" modal first. We do that for the agent here.
   */
  private async ensureHqApiKeyRegistered(args: {
    organization_slug: string;
    hq_server_id: string;
    api_key: string;
    csrf: string;
  }): Promise<string> {
    const truncated = truncatedKeyLabel(args.api_key);
    const listPath = `/users/api_keys/?hq_server=${args.hq_server_id}`;

    // First check: is this key already registered? Connect shows it in
    // the dropdown by truncated label.
    let listRes = await this.request.get(listPath, { headers: { 'HX-Request': 'true' } });
    if (listRes.status() === 200) {
      const opts = parseSelectOptions(await listRes.text());
      const found = opts.find((o) => o.text === truncated && /^\d+$/.test(o.value));
      if (found) return found.value;
    }

    // Not registered — POST /add_api_key/. Connect's HTMX endpoint returns
    // 200 with a re-rendered form fragment regardless of new vs duplicate.
    const addPath = `/a/${args.organization_slug}/opportunity/add_api_key/`;
    const addRes = await this.request.post(addPath, {
      form: {
        csrfmiddlewaretoken: args.csrf,
        hq_server: args.hq_server_id,
        api_key: args.api_key,
      },
      headers: {
        Referer: `${this.opts.baseUrl}/a/${args.organization_slug}/opportunity/init/`,
        'X-CSRFToken': args.csrf,
        'HX-Request': 'true',
      },
    });
    if (addRes.status() !== 200) throw await httpErrorFor(addRes, addPath, 'POST');

    // Re-query the dropdown to pick up the freshly-registered key.
    listRes = await this.request.get(listPath, { headers: { 'HX-Request': 'true' } });
    if (listRes.status() !== 200) throw await httpErrorFor(listRes, listPath, 'GET');
    const opts = parseSelectOptions(await listRes.text());
    const found = opts.find((o) => o.text === truncated && /^\d+$/.test(o.value));
    if (!found) {
      throw new HttpError(
        500,
        addPath,
        `add_api_key returned 200 but ${truncated} did not appear in /users/api_keys/?hq_server=${args.hq_server_id}`,
      );
    }
    return found.value;
  }

  /**
   * Private helper: resolve a bare HQ app id (e.g.
   * `76fd5f0e2834454bb946bdf9ae9bff71`) to the JSON-encoded form value
   * Connect's create-opportunity form expects:
   *   `{"id": "<id>", "name": "<full app name>"}`
   *
   * Connect populates the learn_app/deliver_app dropdowns via an HTMX GET
   * to `/hq/applications/?hq_server=<id>&<field>=<domain>&api_key=<id>`.
   * The `value` attribute of each <option> is the full JSON string the
   * form expects. We GET that fragment, parse the options, and find the
   * one whose JSON `id` matches the caller's app id.
   */
  private async resolveHqAppValue(args: {
    hq_server_id: string;
    domain: string;
    api_key_id: string;
    app_id: string;
    domainField: 'learn_app_domain' | 'deliver_app_domain';
  }): Promise<string> {
    const path = `/hq/applications/?hq_server=${encodeURIComponent(args.hq_server_id)}&${args.domainField}=${encodeURIComponent(args.domain)}&api_key=${encodeURIComponent(args.api_key_id)}`;
    const res = await this.request.get(path, { headers: { 'HX-Request': 'true' } });
    if (res.status() !== 200) throw await httpErrorFor(res, path, 'GET');
    const opts = parseSelectOptions(await res.text());
    const real: Array<{ value: string; text: string; id: string }> = [];
    for (const o of opts) {
      if (!o.value || o.value === 'None' || o.value === '') continue;
      try {
        // Connect's apps endpoint embeds JSON in option `value`s and
        // HTML-encodes the quotes; decodeHtmlEntities is the shared inverse
        // of Django's escape() (was a local htmlDecodeAttr copy pre-#1140).
        const decoded = decodeHtmlEntities(o.value);
        const parsed = JSON.parse(decoded);
        if (parsed?.id) real.push({ value: decoded, text: o.text, id: parsed.id });
      } catch {
        /* not JSON, skip */
      }
    }
    const match = real.find((o) => o.id === args.app_id);
    if (!match) {
      const available = real.length
        ? real.map((o) => `${o.id} (${o.text})`).join(', ')
        : '(none — domain may have no apps, or HQ key may not have access)';
      throw new ConnectValidationError([
        `app id '${args.app_id}' not found in Connect's options for ${args.domainField}='${args.domain}'. Available: ${available}`,
      ]);
    }
    return match.value;
  }

  // ── Payment units ─────────────────────────────────────────────────

  /**
   * POSTs `/a/<org>/opportunity/<uuid>/payment_unit/create` with the live
   * form fields. Note Connect's HTML form is single-PU only — there is no
   * batch endpoint here. The page accepts the opportunity UUID directly
   * in the URL (the int_id route also works but UUID is preferred).
   *
   * For managed opportunities, the form should expose an `org_amount`
   * field. We send it whenever `args.org_amount` is provided and let the
   * server reject it if the field isn't accepted.
   *
   * After a successful POST, Connect redirects (302) back to the
   * `payment_unit_table/` view; we then list payment units and return
   * the most recent matching by name.
   */
  createPaymentUnit: ConnectClient['createPaymentUnit'] = async (args) => {
    if (args.total_budget !== undefined) {
      assertFundsAtLeastOneUser(args.total_budget, [args]);
    }
    return await this.postPaymentUnitForm(args);
  };

  createPaymentUnits: ConnectClient['createPaymentUnits'] = async (args) => {
    // Funds-≥1-FLW guard (jjackson/ace#729) — backend-independent; mirrors the
    // REST backend so the HTML fallback path enforces the same invariant.
    if (args.total_budget !== undefined) {
      assertFundsAtLeastOneUser(args.total_budget, args.payment_units);
    }
    const out: PaymentUnit[] = [];
    for (const pu of args.payment_units) {
      const created = await this.postPaymentUnitForm({
        organization_slug: args.organization_slug,
        opportunity_id: args.opportunity_id,
        ...pu,
      });
      out.push(created);
    }
    return { payment_units: out };
  };

  /** Internal: drive a single payment_unit/create POST. */
  private async postPaymentUnitForm(args: {
    organization_slug: string;
    opportunity_id: string;
    name: string;
    description?: string;
    amount: number;
    org_amount?: number;
    max_total: number;
    max_daily: number;
    start_date?: string;
    end_date?: string;
    required_deliver_units?: number[];
    optional_deliver_units?: number[];
  }): Promise<PaymentUnit> {
    const path = `/a/${args.organization_slug}/opportunity/${args.opportunity_id}/payment_unit/create`;
    let formRes = await this.request.get(path);
    if (formRes.status() !== 200) throw await httpErrorFor(formRes, path);
    let formHtml = await formRes.text();
    let csrf = extractFormCsrfToken(formHtml) ?? this.opts.csrfToken;

    // Sync-deliver-units precondition (added 0.11.12).
    //
    // Connect's create-PU form leaves the deliver-unit checkbox list
    // empty until an HTMX-driven `Sync Deliver Units` button is fired,
    // even when `connect_create_opportunity` already synced the DUs
    // into the opp's `deliver_units` table on the server side. The two
    // caches are separate — `connect_list_deliver_units` reads the
    // table directly (returns the DUs cleanly), but the create-PU
    // form's checkbox list reads a UI-level cache that's only
    // populated by clicking the sync button. Without this precondition,
    // the regex below scrapes zero DU options and any
    // `required_deliver_units` arg fails to map.
    //
    // Diagnosed `turmeric-20260503-0835` Phase 4 by reading the live
    // form HTML on 2026-05-04: the form structurally has
    // `<div id="div_id_required_deliver_units">` but no
    // `<input name="required_deliver_units">` checkboxes; the form
    // also embeds `<button id="sync-button" hx-post=".../sync_deliver_units/">`.
    //
    // Failure mode: if the sync POST fails (auth, 5xx, etc), log and
    // proceed with the original form — the existing checkbox-mapping
    // error below surfaces a clean diagnostic, which is better than
    // halting on a precondition that wasn't there before.
    const needsDuSync =
      (args.required_deliver_units?.length ?? 0) > 0 ||
      (args.optional_deliver_units?.length ?? 0) > 0;
    if (needsDuSync) {
      const oppIntId = extractOppIntIdFromForm(formHtml);
      if (oppIntId !== null) {
        const syncPath = `/a/${args.organization_slug}/opportunity/${oppIntId}/sync_deliver_units/`;
        const syncRes = await this.request.post(syncPath, {
          headers: {
            'X-CSRFToken': csrf,
            'HX-Request': 'true',
            Referer: `${this.opts.baseUrl}${path}`,
          },
        });
        const syncStatus = syncRes.status();
        if (syncStatus === 200 || syncStatus === 204 || syncStatus === 302) {
          // Re-fetch the form so the DU checkboxes are populated.
          formRes = await this.request.get(path);
          if (formRes.status() !== 200) throw await httpErrorFor(formRes, path);
          formHtml = await formRes.text();
          csrf = extractFormCsrfToken(formHtml) ?? csrf;
        } else {
          // Log and continue with the original form — the mapping
          // error below will surface a clean diagnostic.
          // eslint-disable-next-line no-console
          console.warn(
            `[connect] sync_deliver_units precondition POST returned ${syncStatus} for opp_int_id=${oppIntId}; proceeding without DU sync.`,
          );
        }
      } else {
        // eslint-disable-next-line no-console
        console.warn(
          `[connect] could not extract opp int_id from create-PU form HTML; skipping sync_deliver_units precondition. Connect UI may have changed; check the hx-post URL on the Sync Deliver Units button.`,
        );
      }
    }

    // The deliver-unit checkboxes use a different id namespace than
    // `connect_list_deliver_units` returns. The list returns a small
    // per-opp display id (1, 2, 3...); the form-checkbox `value` is the
    // global Connect-side DB primary key (e.g. 5112). Connect's view
    // reads the PK form-value, NOT the display id. If we POST the
    // display id directly, Connect 302-redirects with a Django messages
    // cookie of "Invalid Data" — silently dropping the create. (The
    // 0.10.64 fallback omitted this mapping; the pre-0.10.47 code had
    // it; restored 0.10.68.)
    //
    // Mitigation: parse this form's `<input name="required_deliver_units"
    // value="5112">Vendor visit</label>` checkboxes, then map the
    // caller's input ids → form values by matching against the deliver-
    // unit table's name. If the input id is ALREADY a form-value PK
    // (e.g. came from REST createOpportunity), pass it through.
    // Shared with `listDeliverUnits` server_id enrichment (0.13.126).
    // The same name→PK extraction underpins both surfaces; if you change
    // it here, change `parseDeliverUnitFormCheckboxes` in html-scrape.ts
    // and re-run its unit test.
    const checkboxValueByName = parseDeliverUnitFormCheckboxes(formHtml);
    const allCheckboxValues = new Set<string>(checkboxValueByName.values());

    // Pre-fetch deliver_units list once (used for display-id → name → form-value mapping).
    let idToFormValue = new Map<number, string>();
    const needsMapping = (args.required_deliver_units ?? []).some(
      (id) => !allCheckboxValues.has(String(id)),
    ) ||
      (args.optional_deliver_units ?? []).some(
        (id) => !allCheckboxValues.has(String(id)),
      );
    if (needsMapping && (args.required_deliver_units?.length || args.optional_deliver_units?.length)) {
      // Use the bare deliver_unit_table fetch here, NOT the enriched
      // public `listDeliverUnits` — we don't need `server_id` (the
      // already-parsed `checkboxValueByName` map IS the server-PK
      // source) and the public path's secondary form-fetch would be
      // duplicate work since we already have `formHtml` in scope.
      const tablePath = `/a/${args.organization_slug}/opportunity/${args.opportunity_id}/deliver_unit_table`;
      const tableRes = await this.request.get(tablePath);
      if (tableRes.status() === 200) {
        const tableHtml = await tableRes.text();
        for (const du of parseDeliverUnitTable(tableHtml)) {
          const v = checkboxValueByName.get(du.name);
          if (v) idToFormValue.set(du.id, v);
        }
      }
    }
    const mapId = (id: number): string => {
      const idStr = String(id);
      // If the input is already a known checkbox value, accept it.
      if (allCheckboxValues.has(idStr)) return idStr;
      const v = idToFormValue.get(id);
      if (v) return v;
      throw new ConnectValidationError([
        `deliver_unit_id ${id} did not resolve to any form-value in the create-payment_unit form. ` +
          `Available form values: [${[...allCheckboxValues].join(', ')}]; ` +
          `display→form mapping built from listDeliverUnits: ` +
          `${[...idToFormValue.entries()].map(([k, v]) => `${k}→${v}`).join(', ') || '(empty)'}`,
      ]);
    };

    // Build a URLSearchParams body so we can send multi-valued checkbox
    // fields (`required_deliver_units`, `optional_deliver_units`).
    // Playwright's `form:` option only accepts scalar values; for repeating
    // names we have to pass `data:` as a raw urlencoded body.
    const params = new URLSearchParams();
    params.append('csrfmiddlewaretoken', csrf);
    params.append('name', args.name);
    params.append('description', args.description ?? '');
    params.append('amount', String(args.amount));
    params.append('max_total', String(args.max_total));
    params.append('max_daily', String(args.max_daily));
    if (args.org_amount !== undefined) params.append('org_amount', String(args.org_amount));
    if (args.start_date) params.append('start_date', args.start_date);
    if (args.end_date) params.append('end_date', args.end_date);
    for (const id of args.required_deliver_units ?? []) {
      params.append('required_deliver_units', mapId(id));
    }
    for (const id of args.optional_deliver_units ?? []) {
      params.append('optional_deliver_units', mapId(id));
    }
    params.append('submit', 'Submit');

    const postRes = await this.request.post(path, {
      data: params.toString(),
      maxRedirects: 0,
      headers: {
        Referer: `${this.opts.baseUrl}${path}`,
        'X-CSRFToken': csrf,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
    });

    if (postRes.status() === 302 || postRes.status() === 200) {
      // 200 may be a re-render with field errors; check before claiming success.
      if (postRes.status() === 200) {
        const respHtml = await postRes.text();
        if (parseFormErrors(respHtml).length) {
          throw validationErrorFromHtml(respHtml, 'payment_unit create rejected');
        }
      }
      // Success — match the new PU by name from the table.
      const { payment_units } = await this.listPaymentUnits({
        organization_slug: args.organization_slug,
        opportunity_id: args.opportunity_id,
      });
      const found = payment_units.find((pu) => pu.name === args.name);
      if (found) {
        return {
          ...found,
          // listPaymentUnits parses the payment_unit_table HTML, which
          // does not render `amount`, `description`, `org_amount`, or the
          // per-PU `required_deliver_units` ids. Echo what we posted so
          // the returned shape matches the REST `createPaymentUnits`
          // response. `max_total` and `max_daily` ARE in the table and
          // come back populated from `found`.
          amount: args.amount,
          description: args.description ?? found.description,
          org_amount: args.org_amount ?? found.org_amount,
          required_deliver_units: args.required_deliver_units ?? found.required_deliver_units,
          optional_deliver_units: args.optional_deliver_units ?? found.optional_deliver_units,
        };
      }
      throw new ConnectError(
        `payment_unit create succeeded but new PU "${args.name}" not found in payment_unit_table after POST. ` +
          'See ConnectSilentRejectError docs in errors.ts.',
      );
    }
    throw await httpErrorFor(postRes, path, 'POST');
  }

  // ── Lifecycle ─────────────────────────────────────────────────────

  /**
   * Connect's HTML side has no `/activate/` URL — activation is a checkbox
   * toggle on the opportunity edit form. We re-POST the edit form with
   * `active=on`. Server-side guards (e.g. "must have a payment unit before
   * activating") are surfaced as `ConnectValidationError` via the existing
   * postEditForm path.
   */
  activateOpportunity: ConnectClient['activateOpportunity'] = async (args) => {
    const opp = await this.postEditForm(args.organization_slug, args.opportunity_id, {
      active: true,
    });
    // REST returns `{ id: int, opportunity_id: uuid, name, active: true }`.
    // The HTML edit form gives us back the full Opportunity but no int id;
    // we set `id: 0` as a sentinel since downstream code only uses the
    // opportunity_id (UUID) for subsequent calls. If int-id consumers
    // surface, parse it out of the deliver_unit_table or related route.
    return {
      id: 0,
      opportunity_id: opp.id,
      name: opp.name,
      active: true as const,
    };
  };

  // ── Program applications (LLO invite + accept) ────────────────────

  /**
   * POSTs `/a/<pm_org>/program/<program_uuid>/invite` with `organization=
   * <llo_slug>`. Connect emails the LLO admins via `send_program_invite_email`.
   * The form 302 redirects back to the program list; we then list invites
   * to find the new application UUID.
   *
   * Note the URL is `invite` (no trailing slash) — verified live against
   * connect.dimagi.com 2026-05-01. The form action attribute confirms.
   */
  sendLloInvite: ConnectClient['sendLloInvite'] = async (args) => {
    const path = `/a/${args.organization_slug}/program/${args.program_id}/invite`;
    const formRes = await this.request.get(`/a/${args.organization_slug}/program/`);
    if (formRes.status() !== 200) throw await httpErrorFor(formRes, `/a/${args.organization_slug}/program/`);
    const csrf = extractFormCsrfToken(await formRes.text()) ?? this.opts.csrfToken;

    const postRes = await this.request.post(path, {
      form: {
        csrfmiddlewaretoken: csrf,
        organization: args.organization,
      },
      maxRedirects: 0,
      headers: {
        Referer: `${this.opts.baseUrl}/a/${args.organization_slug}/program/`,
        'X-CSRFToken': csrf,
      },
    });

    if (postRes.status() === 302 || postRes.status() === 200) {
      if (postRes.status() === 200) {
        const respHtml = await postRes.text();
        if (parseFormErrors(respHtml).length) {
          throw validationErrorFromHtml(respHtml, 'sendLloInvite rejected');
        }
      }
      // Look up the application_id by listing invites for this program.
      const { invites } = await this.listInvites({
        organization_slug: args.organization_slug,
        program_id: args.program_id,
      });
      const hit = invites.find((i) => i.organization === args.organization);
      const application_id = hit?.id ?? '';
      const status: ProgramApplication['status'] = (hit?.status as ProgramApplication['status']) ?? 'invited';
      return {
        program_application_id: application_id,
        program: args.program_id,
        organization: args.organization,
        status,
      };
    }
    throw await httpErrorFor(postRes, path, 'POST');
  };

  /**
   * RETIRED — always throws, sends nothing (ace#2954, ace#3011).
   *
   * This fallback resolved an LLO slug and POSTed to
   * `/a/<llo>/program/<program>/application/<app>/accept/` with the LLO's own
   * page as Referer: the invited organisation's action, performed for them.
   * It was also a no-op that reported success: upstream routes that url to
   * `apply_or_decline_application`, whose `action_map` has only `apply` and
   * `decline`, so `accept` returns 200 with no save and this path returned
   * `status: 'accepted'` for an application still INVITED (ace#3011).
   *
   * The PM-side accept in the web UI is `manage_application` at
   * `/a/<pm>/program/application/<int id>/accept`; the REST route
   * (`POST /api/programs/{id}/applications/{id}/accept/`) is the PM's own,
   * and the atom in connect-server.ts carries the accept gate before it.
   * Failing loud here is strictly better than a fallback that acts as
   * someone else or reports a write that never happened.
   */
  acceptProgramApplication: ConnectClient['acceptProgramApplication'] = async (args) => {
    void args;
    throw new ConnectError(
      'acceptProgramApplication is not available on the Playwright backend (ace#2954, ace#3011). ' +
        "It previously POSTed at the invited organisation's own URL — performing their action for them — " +
        "and that URL has no 'accept' action upstream, so it reported 'accepted' for a write that never " +
        "happened. Use the REST path, which is the programme manager's own route and is gated in " +
        'connect-server.ts. If REST is failing, fix that rather than falling back.',
    );
  };

  // ── FLW invites ───────────────────────────────────────────────────

  /**
   * POSTs `/a/<org>/opportunity/<uuid>/user_invite/` with `users=<phones
   * joined by \n>`. The form is documented as: "Enter the phone numbers
   * of the users you want to add to this opportunity with the country
   * code, one on each line."
   *
   * REST requires the opportunity to be `active`; the HTML form does the
   * same check and surfaces "Opportunity must be active" as an errorlist.
   */
  sendFlwInvite: ConnectClient['sendFlwInvite'] = async (args) => {
    const path = `/a/${args.organization_slug}/opportunity/${args.opportunity_id}/user_invite/`;
    const formRes = await this.request.get(path);
    if (formRes.status() !== 200) throw await httpErrorFor(formRes, path);
    const csrf = extractFormCsrfToken(await formRes.text()) ?? this.opts.csrfToken;

    const postRes = await this.request.post(path, {
      form: {
        csrfmiddlewaretoken: csrf,
        users: args.phone_numbers.join('\n'),
        submit: 'Submit',
      },
      maxRedirects: 0,
      headers: {
        Referer: `${this.opts.baseUrl}${path}`,
        'X-CSRFToken': csrf,
      },
    });

    if (postRes.status() === 302 || postRes.status() === 200) {
      if (postRes.status() === 200) {
        const respHtml = await postRes.text();
        if (parseFormErrors(respHtml).length) {
          throw validationErrorFromHtml(respHtml, 'sendFlwInvite rejected');
        }
      }
      return {
        opportunity_id: args.opportunity_id,
        phone_numbers: args.phone_numbers,
        invited_count: args.phone_numbers.length,
        status: 'queued' as const,
      };
    }
    throw await httpErrorFor(postRes, path, 'POST');
  };

  /**
   * Delete unaccepted FLW invites by their integer ids. The Django view at
   * `/a/<org>/opportunity/<opp_id>/delete_invites/` is `@csrf_exempt` so we
   * skip the GET-form-to-scrape-CSRF dance the other write atoms do.
   *
   * The view expects the same form key (`user_invite_ids`) repeated once
   * per id — Playwright's `request.post({ form })` flattens an object into
   * non-repeating keys, so we build the URL-encoded body manually.
   *
   * Server-side filter is `id__in=invite_ids` AND `opportunity=request.opportunity`
   * AND `exclude(status=accepted)` — accepted invites are silently skipped,
   * so a caller passing an accepted invite's id gets no error (it just
   * doesn't get deleted). The view returns 200 with an `HX-Redirect`
   * header to the worker list; 400 if the list is empty.
   */
  deleteUnacceptedFlwInvites: ConnectClient['deleteUnacceptedFlwInvites'] = async (args) => {
    if (args.user_invite_ids.length === 0) {
      return { requested: 0 };
    }
    const path = `/a/${args.organization_slug}/opportunity/${args.opportunity_id}/delete_invites/`;
    const body = args.user_invite_ids
      .map((id) => `user_invite_ids=${encodeURIComponent(String(id))}`)
      .join('&');
    const res = await this.request.post(path, {
      data: body,
      maxRedirects: 0,
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Referer: `${this.opts.baseUrl}${path}`,
      },
    });
    if (res.status() === 200 || res.status() === 302) {
      return { requested: args.user_invite_ids.length };
    }
    throw await httpErrorFor(res, path, 'POST');
  };

  /**
   * Worker payments import (connect_import_payments). Connect's view
   * (`payment_import`, @opp_standard_access_required) takes a multipart CSV
   * under the field `payments` and queues `bulk_update_payments_task`, then
   * 302s to the worker-payments tab with `?payment_import_task_id=<id>`. The
   * status view answers `HX-Refresh: true` once the import finished with no
   * row errors, else renders the modal (a spinner while running, the row
   * errors once finished — and then NOTHING was written: the import is
   * all-or-nothing, commcare_connect/opportunity/visit_import.py).
   */
  importPayments: ConnectClient['importPayments'] = async (args) => {
    if (args.payments.length === 0) throw new ConnectValidationError(['import_payments needs at least one payment row']);
    const tabPath = `/a/${args.organization_slug}/opportunity/${args.opportunity_id}/workers/payments/`;
    const tab = await this.request.get(tabPath);
    if (tab.status() !== 200) throw await httpErrorFor(tab, tabPath);
    const csrf = extractFormCsrfToken(await tab.text()) ?? this.opts.csrfToken;
    const csv = buildPaymentsCsv(args.payments);
    const postPath = `/a/${args.organization_slug}/opportunity/${args.opportunity_id}/payment_import/`;
    const res = await this.request.post(postPath, {
      multipart: {
        csrfmiddlewaretoken: csrf,
        payments: { name: 'payments.csv', mimeType: 'text/csv', buffer: Buffer.from(csv, 'utf8') },
      },
      maxRedirects: 0,
      headers: { Referer: `${this.opts.baseUrl}${tabPath}`, 'X-CSRFToken': csrf },
    });
    if (res.status() !== 302) throw await httpErrorFor(res, postPath, 'POST');
    const location = res.headers()['location'] ?? '';
    const taskId = /payment_import_task_id=([^&]+)/.exec(location)?.[1] ?? null;
    if (!taskId) {
      // Refused before queueing (bad format, another import running): Connect
      // redirects with a messages-framework error and no task id.
      return { task_id: null, rows: args.payments.length, status: 'errors', errors: [`Connect queued no import (redirected to ${location || 'nowhere'})`] };
    }
    const statusPath = `/a/${args.organization_slug}/opportunity/payment_import_status/${taskId}`;
    for (let i = 0; i < 20; i++) {
      const st = await this.request.get(statusPath, { headers: { 'HX-Request': 'true', Referer: `${this.opts.baseUrl}${tabPath}` } });
      if (st.status() !== 200) throw await httpErrorFor(st, statusPath);
      if ((st.headers()['hx-refresh'] ?? '') === 'true') return { task_id: taskId, rows: args.payments.length, status: 'done', errors: [] };
      const parsed = parsePaymentImportModal(await st.text());
      if (parsed.finished) return { task_id: taskId, rows: args.payments.length, status: 'errors', errors: parsed.errors };
      await new Promise((r) => setTimeout(r, 3000));
    }
    return { task_id: taskId, rows: args.payments.length, status: 'pending', errors: [] };
  };

  /**
   * Read-back of the opportunity's workers table — the authoritative answer to
   * "did that invite actually land?" (dimagi-internal/ace#824 / #855).
   *
   * The workers table is an **htmx fragment**: without `HX-Request: true`
   * Connect returns the page shell with no `<tr>` rows, which would read as
   * "no invites" and be exactly the kind of confidently-wrong answer this
   * atom exists to prevent. The header is therefore mandatory here.
   *
   * Parsing lives in `lib/connect-flw-invites.ts` and resolves columns by
   * header label, so a Connect template reshape throws instead of silently
   * shifting fields.
   */
  listFlwInvites: ConnectClient['listFlwInvites'] = async (args) => {
    const path = `/a/${args.organization_slug}/opportunity/${args.opportunity_id}/workers/`;
    const res = await this.request.get(path, {
      headers: { 'HX-Request': 'true', Referer: `${this.opts.baseUrl}${path}` },
    });
    if (res.status() !== 200) throw await httpErrorFor(res, path, 'GET');
    const invites = parseWorkersTable(await res.text());
    return {
      opportunity_id: args.opportunity_id,
      invites,
      ...(args.phone !== undefined ? { match: findInviteByPhone(invites, args.phone) } : {}),
    };
  };
}
