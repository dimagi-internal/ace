import * as fs from 'node:fs';
import { createHash } from 'node:crypto';
import type { APIRequestContext, APIResponse } from 'playwright';
import { unzipSync, strFromU8 } from 'fflate';
import { PlaywrightSession } from '../auth/playwright-session.js';
import { SessionExpiredError, summarizeServerErrorBody } from '../errors.js';
import { AtomArgUsageError, prepareWritePath } from '../../../lib/atom-payload-resolver.js';
import {
  DEFAULT_HQ_ROLE,
  classifyHqInviteState,
  csrfFromHtml,
  findPendingInvite,
  findWebUser,
  formContaining,
  formFields,
  initialPageData,
  reconcileRoleReadback,
  resolveRoleValue,
  selectOptions,
  selectedOptionLabel,
} from '../../../lib/hq-web-users-page.js';
// parseFormErrors's core `<ul class="errorlist">` regex is standard Django
// forms rendering (BoundField → ErrorList), not something specific to
// Connect's crispy-tailwind templates despite living in html-scrape.ts —
// reused here so "form re-render" failures surface the ACTUAL validation
// message instead of the first N chars of raw page HTML (which is usually
// just the <title>). Added 2026-08-18 after commcare_create_connection's
// truncated error hid a real validation failure during Connect Interviews
// live testing.
import { parseFormErrors } from './html-scrape.js';
import { withTransientRetry } from '../../../lib/transient-retry.js';
import {
  apiParentCode,
  buildLocationAssignment,
  classifyLevelReadback,
  planLevelsPayload,
  type ApiLevel,
  type LevelsPlan,
  type PageLevel,
  type WantedLevel,
} from '../../../lib/hq-location-types.js';
import { resolveHqKeyRef } from '../../../lib/hq-api-key-store.js';
import {
  buildCaseV2Create,
  parseTestSeedPlan,
  planSeedWaves,
  type CaseV2CreateItem,
  type SeedCase,
} from '../../../lib/test-seed-plan.js';

/**
 * CommCare HQ atoms — release apps that Nova uploaded as drafts.
 *
 * These talk to www.commcarehq.org (NOT connect.dimagi.com) but share the
 * Playwright session with the Connect backend: the OAuth-via-CCHQ login
 * flow that authenticates Connect leaves valid CCHQ cookies in the same
 * BrowserContext, so a single APIRequestContext drives both services.
 *
 * **Auth lifecycle (added 0.13.8).** CCHQ cookies expire on a separate
 * clock from connect.dimagi.com cookies, so this backend takes a
 * `PlaywrightSession` reference (not a bare APIRequestContext) and pulls
 * a fresh `request` from it on every call. Each mutating call is wrapped
 * in `runWithSessionRetry`: if the response is a 302 to `/login/`, the
 * session is invalidated (drops cached context + on-disk state), a fresh
 * `getContext()` triggers full hqOAuthLogin, and the call is retried
 * once. Without this, mid-session expiry surfaces as an opaque "302" to
 * the operator with no recovery path (turmeric-20260505-1024).
 *
 * Endpoint contracts verified live 2026-04-29 + 2026-04-30 against
 * connect-ace-prod (see scripts/probe-cchq-release.ts and
 * skills/app-release/SKILL.md § Endpoints).
 */

/**
 * The narrow session surface `CommCareBackend` actually needs — just enough to
 * pull a request handle and force a re-auth on mid-session expiry. Both the
 * Connect-shared `PlaywrightSession` (structurally) and the session-less
 * `ApiKeyHqSession` (used for non-default HQ clusters — see `hq-clusters.ts`)
 * satisfy this, so the same backend class drives every server.
 */
export interface CommCareSession {
  getContext(): Promise<{ request: APIRequestContext }>;
  invalidate(): Promise<void>;
  /**
   * When a re-login cannot help (an API-key-only cluster has no web session
   * to sign in to), the error to throw on a login redirect INSTEAD of
   * retrying. Undefined → retry as usual (ace#3313).
   */
  webSessionUnavailable?(): Error | undefined;
  /** The error to throw if the retry after re-login still hit the login page. */
  loginRedirectAfterRetry?(): Error;
}

export interface CommCareBackendOptions {
  baseUrl: string;
  session: CommCareSession;
  /**
   * HQ username + API key for endpoints that require `Authorization: ApiKey`
   * auth (Tastypie resources without `allow_session_auth=True` — e.g.
   * `lookup_table`, `lookup_table_item`, `user`). Optional; atoms that
   * need it throw a typed error if these are missing at call time.
   * Read from .env (ACE_HQ_USERNAME / ACE_HQ_API_KEY) by the server bootstrap.
   */
  hqUsername?: string;
  hqApiKey?: string;
}

export interface CreateDomainArgs {
  /**
   * Human-readable project name. CCHQ's DomainRegistrationForm caps this
   * at 25 chars (`max_name_length` in
   * corehq/apps/registration/forms.py). The slug is auto-derived by HQ
   * from this value (lowercase + sanitize), so for predictable results
   * pass an already-slug-shaped string (lowercase, hyphens, no spaces).
   */
  hr_name: string;
  /** Optional organization id; passed as the hidden `org` form field. */
  org?: string;
}

export interface CreateDomainResult {
  /** The final URL slug HQ chose for the domain (e.g. `ace-interviews-test`). */
  domain: string;
}

export interface GetSubscriptionArgs {
  domain: string;
}

/**
 * A project space's current HQ subscription, read from the `plan`
 * initial_page_data on `/a/<domain>/settings/project/subscription/`
 * (DomainSubscriptionView). `edition` is HQ's SoftwarePlanEdition label —
 * `Free`, `Standard`, `Pro`, `Advanced`, `Enterprise`, … — and is what decides
 * which privileges (REST API access, linked spaces, data forwarding) the
 * space has.
 */
export interface SubscriptionInfo {
  domain: string;
  edition: string;
  name: string;
  do_not_invoice: boolean;
  is_trial: boolean;
  is_paused: boolean;
  date_start: string | null;
  date_end: string | null;
  /** HQ says the plan has no end date. `date_end: null` without this means HQ gave no date. */
  no_end_date: boolean;
  days_left: number | null;
  is_auto_renew: boolean;
  /** What follows this plan; null when HQ did not say. HQ also queues a paused plan here. */
  next_subscription: { exists: boolean; is_paused: boolean | null; date_start: string | null; name: string | null } | null;
  /** `edition` is not Free/Community and the plan is not paused. */
  is_paid_edition: boolean;
}

/**
 * Parse HQ's DomainSubscriptionView page into a SubscriptionInfo. Pure, so the
 * markup contract is unit-tested against real page excerpts. Returns null when
 * the `plan` page-data div is absent (not the subscription page) or does not
 * say whether the plan is paused.
 */
export function parseSubscriptionPage(html: string, domain: string): SubscriptionInfo | null {
  const m = html.match(/<div data-name=["']plan["'] data-value=["']([^"']*)["']/);
  if (!m) return null;
  const decoded = m[1]
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
  let plan: Record<string, unknown>;
  try { plan = JSON.parse(decoded) as Record<string, unknown>; } catch { return null; }
  if (typeof plan?.is_paused !== 'boolean') return null;
  const edition = String(plan.edition ?? '');
  const isPaused = plan.is_paused;
  const str = (v: unknown) => (v == null || v === '--' ? null : String(v));
  const next = plan.next_subscription as Record<string, unknown> | null | undefined;
  return {
    domain,
    edition,
    name: String(plan.name ?? ''),
    do_not_invoice: !!plan.do_not_invoice,
    is_trial: !!plan.is_trial,
    is_paused: isPaused,
    date_start: str(plan.date_start),
    date_end: str(plan.date_end),
    no_end_date: plan.date_end === '--',
    days_left: typeof plan.days_left === 'number' ? plan.days_left : null,
    is_auto_renew: plan.is_auto_renew === true,
    next_subscription: typeof next?.exists === 'boolean'
      ? {
          exists: next.exists,
          is_paused: typeof next.is_paused === 'boolean' ? next.is_paused : null,
          date_start: str(next.date_start),
          name: str(next.name),
        }
      : null,
    is_paid_edition: !!edition && !/^(free|community|paused)$/i.test(edition) && !isPaused,
  };
}

/** HQ's `CASEBLOCK_CHUNKSIZE` — the Case API v2 refuses a longer bulk list. */
export const CASE_API_V2_MAX_ITEMS = 100;

export interface FoundCase {
  external_id: string;
  case_id: string;
  case_type: string;
  case_name: string;
  owner_id: string;
  closed: boolean;
}

export interface SeedCasesResult {
  created: Array<{ external_id: string; case_id: string }>;
  existing: Array<{ external_id: string; case_id: string }>;
  blocked: Array<{ external_id: string; reason: string }>;
  form_ids: string[];
  /** Update-only blocks in the plan; ACE does not apply them. */
  update_blocks_not_applied: Array<{ section: string; rows: number }>;
  dry_run: boolean;
}

export interface CreateApiKeyArgs {
  /** Project space the key is restricted to (HQ `HQApiKey.domain`). */
  domain: string;
  /** Key name — unique per HQ user. */
  name: string;
  /** Optional IPv4 allowlist. */
  ip_allowlist?: string[];
  /**
   * HQ never shows an existing key's plaintext again, so a key with this name
   * that already exists cannot be reused. true = delete it and mint a new one
   * (rotation — only safe when nothing uses the old key yet).
   */
  replace_existing?: boolean;
}

export interface CreateApiKeyResult {
  id: number;
  name: string;
  domain: string;
  /** Plaintext key — the MCP layer stores it and never returns it. */
  key: string;
  rotated: boolean;
}

interface ApiKeyRow {
  id: number;
  name: string;
  domain: string;
}

/**
 * The plaintext key from HQ's create response. `ApiKeyView._to_json(redacted=False)`
 * sets `key` to a 1-tuple `("<key>(Copy this in a secure place…)",)` — a JSON
 * list — unless the user's SSO provider makes keys viewable, in which case
 * `key` is the bare key and `full_key` is set. Accept all three shapes.
 */
export function extractPlaintextApiKey(itemData: Record<string, unknown>): string {
  const raw =
    typeof itemData.full_key === 'string'
      ? itemData.full_key
      : Array.isArray(itemData.key)
        ? String(itemData.key[0] ?? '')
        : String(itemData.key ?? '');
  const m = /^([A-Za-z0-9]{20,})/.exec(raw.trim());
  if (!m) throw new Error('commcare_create_api_key: HQ response did not carry a readable key');
  return m[1];
}

export interface LinkDomainsArgs {
  /** Slug of the upstream/master domain. Caller must have access here. */
  upstream_domain: string;
  /** Slug of the downstream domain to attach. Caller must have access here too. */
  downstream_domain: string;
}

export interface LinkDomainsResult {
  upstream_domain: string;
  downstream_domain: string;
  /** Server-reported view-model of the new link (id, last_update, etc.). Shape is HQ-internal. */
  domain_link?: Record<string, unknown>;
}

export interface MakeBuildArgs {
  domain: string;
  app_id: string;
  comment?: string;
}

export interface LookupTableField {
  /** Column name (e.g. "cohort_id", "next_interview"). */
  field_name: string;
  /** Sub-property names. Empty list [] for plain string columns. */
  properties?: string[];
}

export interface LookupTable {
  /** UUID hex (no dashes). */
  id: string;
  /** "Name" the team uses (e.g. "interview_schedule"). */
  tag: string;
  is_global: boolean;
  fields: LookupTableField[];
  item_attributes: string[];
}

export interface CommCareCase {
  case_id: string;
  case_type: string;
  case_name: string;
  date_opened: string;
  date_modified: string;
  closed: boolean;
  /** All non-system case properties (the dynamic property bag). */
  properties: Record<string, unknown>;
  user_id?: string;
  owner_id?: string;
}

export interface GetCaseArgs {
  domain: string;
  case_id: string;
}

export interface Connection {
  id: number;
  name: string;
  url: string;
  notify_addresses: string;
  used_by: string;
  edit_url: string;
}

export interface ListConnectionsArgs {
  domain: string;
  limit?: number;
}

/**
 * Auth type for a CommCare HQ Connection. Maps to corehq/motech/auth.py:
 *   - 'none'        — no auth
 *   - 'basic'       — basic auth (username + password)
 *   - 'digest'      — digest auth
 *   - 'bearer'      — bearer token
 *   - 'oauth1'      — OAuth1
 *   - 'oauth2_pwd'  — OAuth2 password grant
 *   - 'oauth2_client'— OAuth2 client-credentials
 *   - 'api_key'     — API key in header (the common one for Connect Interviews → Connect / OCS)
 */
export type ConnectionAuthType =
  | 'none' | 'basic' | 'digest' | 'bearer'
  | 'oauth1' | 'oauth2_pwd' | 'oauth2_client' | 'api_key';

export type RepeaterType =
  | 'FormRepeater'             // forwards every form submission
  | 'CaseRepeater'             // forwards every case action
  | 'FormExpressionRepeater'   // UCR-filtered form forward (Connect Interviews uses this)
  | 'CaseExpressionRepeater'   // UCR-filtered case forward
  | 'ConnectFormRepeater';     // forwards form to Connect platform

export interface CreateRepeaterArgs {
  domain: string;
  repeater_type: RepeaterType;
  /** FK to a Connection (see commcare_list_connections / commcare_create_connection). */
  connection_settings_id: number;
  /** Optional name (defaults to connection's name). */
  name?: string;
  /** Default 'POST'. */
  request_method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  /** Payload format (e.g. 'form_json', 'form_xml'). Optional — HQ picks a default per repeater type. */
  format?: string;

  // Expression-repeater extras (only for FormExpressionRepeater /
  // CaseExpressionRepeater):
  /** UCR filter spec as a JSON object. Required for the *ExpressionRepeater types. */
  configured_filter?: Record<string, unknown>;
  /** UCR expression spec for the request payload. Required for POST/PUT *ExpressionRepeater. */
  configured_expression?: Record<string, unknown>;
  /** Path suffix to append to the connection's base URL (optional). */
  url_template?: string;
}

export interface Repeater {
  id: string;
  name: string;
  url: string;
  repeater_type: string;
}

export interface InboundApi {
  id: number;
  name: string;
  description: string;
  api_url: string;
  edit_url: string;
}

export type UcrExpressionType = 'named_expression' | 'named_filter';

export interface UcrExpression {
  id: number;
  name: string;
  expression_type: UcrExpressionType;
  description: string;
  /** JSON-encoded definition (parsed). */
  definition: Record<string, unknown> | null;
}

export interface ListUcrExpressionsArgs {
  domain: string;
  limit?: number;
}

export interface CreateUcrExpressionArgs {
  domain: string;
  name: string;
  expression_type: UcrExpressionType;
  /** The UCR spec (a JSON object — passed as JSON-encoded string to the form). */
  definition: Record<string, unknown>;
  description?: string;
}

export interface CreateLinkedAppCopyArgs {
  /** Domain the source app currently lives in (upstream/master). */
  upstream_domain: string;
  /** The source app's id, to be copied. */
  upstream_app_id: string;
  /** Domain to copy the app into (downstream). */
  downstream_domain: string;
  /** Name for the new copy (should include the cohort id per the Connect Interviews naming convention). */
  name: string;
  /**
   * Whether the copy stays connected to upstream as a live linked app
   * (eligible for future pulls) vs. a disconnected one-off copy.
   * Default true — the Connect Interviews flow always wants a linked copy.
   */
  linked?: boolean;
  /** Specific build/version of the source app to copy. Omit for latest saved version. */
  build_id?: string;
}

/** Custom user data field definition (per HQ's CustomDataFieldsForm field schema). */
export interface CustomUserField {
  slug: string;
  label?: string;
  is_required?: boolean;
  /** Empty list for free-text fields; populated for dropdown-choice fields. */
  choices?: string[];
  regex?: string;
  regex_msg?: string;
  /** Required for which user types — subset of ["web_user", "commcare_user"]. */
  required_for?: string[];
  /** When the field was pulled from an upstream master domain via Linked Domain. */
  upstream_id?: string | null;
}

export interface ListUserFieldsArgs {
  domain: string;
}

export interface ConditionalAlert {
  id: number;
  name: string;
  case_type: string;
  /** Whether the rule's *schedule* is active (not the rule itself — see ConditionalAlertListView docstring). */
  active: boolean;
  /** Whether the alert can be edited from the UI (false for SMS-survey-using alerts on subscriptions without inbound SMS). */
  editable: boolean;
  locked_for_editing: boolean;
  progress_pct: number;
}

export interface ListConditionalAlertsArgs {
  domain: string;
  /** Server-side substring filter on rule name. */
  query?: string;
  limit?: number;
}

export interface SetUserFieldsArgs {
  domain: string;
  /**
   * Full list of fields to put on the domain. DESTRUCTIVE: this replaces
   * the existing definition. Callers wanting incremental update should
   * first call `listUserFields` and merge.
   */
  fields: CustomUserField[];
  /** Pre-existing profiles to preserve. Defaults to []. */
  profiles?: Array<Record<string, unknown>>;
  /** Whether to purge user_data on existing users for fields no longer in the list. Default false (safer). */
  purge_existing?: boolean;
}

export interface ListInboundApisArgs {
  domain: string;
  limit?: number;
}

export interface CreateInboundApiArgs {
  domain: string;
  name: string;
  description?: string;
  /** UCR expression FK (integer id from a UCRExpression that's been pushed via linked_domain). */
  filter_expression_id: number;
  /** Optional transform-expression FK. */
  transform_expression_id?: number;
  /** ApiBackendOptions slug — default 'json' (the common case). */
  backend?: 'json' | 'form_data';
}

export interface CreateConnectionArgs {
  domain: string;
  name: string;
  /** Base URL of the target system (e.g. "https://connect.dimagi.com/"). */
  url: string;
  /** Default 'none'. */
  auth_type?: ConnectionAuthType;
  username?: string;
  plaintext_password?: string;
  client_id?: string;
  plaintext_client_secret?: string;
  token_url?: string;
  /** Comma-separated email addresses for failure notifications. */
  notify_addresses_str?: string;
  /** Default false. */
  skip_cert_verify?: boolean;
  /** JSON object string of custom headers (e.g. '{"Authorization": "Token ..."}'). */
  plaintext_custom_headers?: string;
}

export interface GetLookupTableArgs {
  domain: string;
  /** Lookup table name (e.g. "interview_schedule"). */
  tag: string;
}

export interface CreateLookupTableArgs {
  domain: string;
  tag: string;
  fields: LookupTableField[];
  /** Default false. */
  is_global?: boolean;
  /** Default []. */
  item_attributes?: string[];
}

export interface InviteWebUserArgs {
  server?: string;
  domain: string;
  email: string;
  /** Role LABEL as HQ renders it. Defaults to `App Editor` — see ace#905. */
  role?: string;
}

export interface InviteWebUserResult {
  status: 'invited' | 'already-member' | 'invite-pending' | 'role-reconciled';
  role: string;
  detail: string;
}

export interface CommCareUser {
  id: string;
  /** Full username with @domain.commcarehq.org suffix. */
  username: string;
  /** Just the local part of username. */
  first_name?: string;
  last_name?: string;
  email?: string;
  phone_numbers?: string[];
  groups?: string[];
  user_data: Record<string, unknown>;
}

export interface ListUsersArgs {
  domain: string;
  /** Tastypie list pagination — defaults to HQ's max-per-page (usually 20). */
  limit?: number;
  offset?: number;
  /** Filter by group_id. */
  group?: string;
}

export interface GetUserArgs {
  domain: string;
  /** User couch id (the `id` field in list responses). */
  user_id: string;
}

export interface ListLocationTypesArgs {
  domain: string;
}

/** One Organization Level, parent resolved to a code. */
export interface HqLocationTypeRow {
  id: string;
  name: string;
  code: string;
  parent_code: string | null;
  shares_cases: boolean;
  view_descendants: boolean;
  administrative: boolean;
}

export interface SetLocationTypesArgs {
  domain: string;
  levels: WantedLevel[];
  /** Plan only: read the page, return what would be created/amended/preserved, post nothing. */
  dry_run?: boolean;
}

export interface SetLocationTypesResult {
  dry_run: boolean;
  created: string[];
  updated: string[];
  unchanged: string[];
  preserved: string[];
  /** Mismatches found by the post-save REST read; empty = proven. Always empty on a dry run. */
  problems: string[];
}

function summarisePlan(plan: LevelsPlan) {
  return { created: plan.created, updated: plan.updated, unchanged: plan.unchanged, preserved: plan.preserved };
}

export interface ListLocationsArgs {
  domain: string;
  location_type_code?: string;
  parent_location_id?: string;
}

export interface HqLocationRow {
  location_id: string;
  name: string;
  site_code: string;
  location_type_code: string;
  parent_location_id: string | null;
}

export interface AssignUserLocationsArgs {
  domain: string;
  user_id: string;
  /** HQ location_id of the worker's primary place (the one commcare_primary_case_sharing_id comes from). */
  primary_location_id: string;
  /** Every place the worker is assigned to; the primary is added if missing. */
  location_ids?: string[];
}

export interface UpdateUserFieldArgs {
  domain: string;
  user_id: string;
  /** Field slug to set (e.g. "cohort_id"). */
  field_slug: string;
  /** Value to set; pass null to clear the field. */
  value: string | null;
}

/** A single row in a lookup table. Flat-string values per column. */
export interface LookupTableRow {
  id: string;
  data_type_id: string;
  /** Flat map: field_name → string value. (Extracts the first field_list entry's field_value per column.) */
  fields: Record<string, string>;
  item_attributes: Record<string, string>;
}

export interface GetLookupTableRowsArgs {
  domain: string;
  /** Either the table UUID (data_type_id) or the table tag (name) — atom looks up by tag if no UUID syntax. */
  table_id_or_tag: string;
}

export interface AppendLookupTableRowsArgs {
  domain: string;
  /** Either the table UUID (data_type_id) or the table tag (name). */
  table_id_or_tag: string;
  /**
   * Rows to append. Each row is `field_name → string value` (one value
   * per column, no sub-properties). HQ auto-assigns sort_key.
   */
  rows: Array<Record<string, string>>;
  /** Optional per-row item_attributes (string-only map). */
  item_attributes?: Record<string, string>;
}

export interface MakeBuildResult {
  build_id: string;
  version: number | null;
  built_on: string | null;
}

export interface ReleaseBuildArgs {
  domain: string;
  app_id: string;
  build_id: string;
}

export interface ReleaseBuildResult {
  build_id: string;
  is_released: boolean;
  latest_released_version: number | null;
}

export interface DownloadCczArgs {
  domain: string;
  app_id: string;
  /** Optional explicit build id; if omitted, downloads `latest=release`. */
  build_id?: string;
  /**
   * If true, append `?include_multimedia=true` so CCHQ returns the full,
   * self-contained CCZ with multimedia binaries inlined under
   * `commcare/multimedia/...` (live shape: `commcare/image/<filename>`,
   * `commcare/audio/<filename>`, etc.). Default `false` returns the lite
   * manifest-only response — faster, but multimedia entries are NOT
   * inlined; the Android client lazy-fetches them from the remote
   * `/hq/multimedia/file/...` URL. The `app-multimedia-coverage` SKILL's
   * verify step (10) needs `true` to confirm a freshly-uploaded asset
   * is bundled in the released CCZ; without it the verify silently
   * false-negatives every successful upload.
   */
  include_multimedia?: boolean;
  /**
   * If set, write the downloaded CCZ bytes to this local filesystem path
   * and return `ccz_written_to` INSTEAD of `ccz_base64` — keeping the
   * (potentially multi-MB) base64 blob out of the caller's model context.
   * The structured `connect_markers` + `projected_connect_state` projection
   * is still computed and returned (that's the useful signal callers gate
   * on). Mirror of `commcare_validate_ccz`'s `ccz_path` input so the
   * download → install-sim chain (`app-release-qa`) never round-trips
   * base64: `download_ccz(write_to_path=X)` → `validate_ccz(ccz_path=X)`.
   * The 25 MB base64 cap does not apply when this is set (disk writes
   * don't bloat the response).
   */
  write_to_path?: string;
}

export interface DownloadCczResult {
  status: number;
  size_bytes: number;
  /**
   * Base64-encoded CCZ bytes. Capped at 25 MB; larger CCZs return
   * size_bytes only. Omitted when `write_to_path` was supplied (see
   * `ccz_written_to`).
   */
  ccz_base64?: string;
  /**
   * Absolute/relative path the CCZ bytes were written to, when the caller
   * passed `write_to_path`. Mutually exclusive with `ccz_base64`.
   */
  ccz_written_to?: string;
  /** Per-namespace marker counts grepped from the inflated CCZ (when fetched). */
  connect_markers?: {
    deliver: number;
    module: number;
    task: number;
    assessment: number;
  };
  /**
   * Deterministic projection of what Connect's HQ→Connect sync will create
   * after this CCZ is released. Direct port of `commcare-connect`'s
   * `commcare_connect/opportunity/{app_xml,tasks}.py` extract + sync logic:
   * iterate every form's `<learn:deliver>`/`<learn:module>`/`<learn:task>`/
   * `<learn:assessment>` blocks, dedup via `get_or_create(app, slug)`
   * (DeliverUnit/Task/Assessment) or `update_or_create(app, slug)`
   * (LearnModule). First-seen `name` wins on dedup collisions.
   *
   * If `collision_count > 0`, that's exactly the number of slug groups
   * where two or more forms emit the same `id`. The dropped forms'
   * markers are silently discarded by Connect — DeliverUnit collisions
   * mean those forms cannot be wired to a payment_unit and submissions
   * against them go unpaid in production. Hard-gate this at the
   * producing-skill boundary (`pdd-to-deliver-app` Step 4a) and at the
   * release-time boundary (`app-release` Step 6).
   *
   * Reference: see jjackson/ace's `feedback_connect_deliver_unit_per_module`
   * memory and the upstream Nova compile_app slug-emission bug
   * (Nova reuses the module slug as `<learn:deliver id>` for every form
   * in a multi-form module — workaround on the ACE side is one form per
   * module).
   */
  projected_connect_state?: ConnectSyncProjection;
}

/** A single record Connect's sync will create. */
export interface ProjectedRecord {
  /** `id` attribute on the `<learn:*>` element — Connect's `slug`. */
  slug: string;
  /** `<learn:name>` text. First-seen value wins on slug collision. */
  name?: string;
  /** Form path (`modules-N/forms-M.xml`) where this record was first seen. */
  first_seen_in: string;
  /** `<learn:description>` text (modules + tasks only). */
  description?: string;
  /** `<learn:time_estimate>` value (modules only). */
  time_estimate?: number;
}

/** A slug group where ≥ 2 forms emit the same `id` for a given block type. */
export interface ProjectedCollision {
  slug: string;
  kept: { name?: string; form: string };
  dropped: { name?: string; form: string }[];
  /** All forms (kept + dropped), in extraction order. */
  forms: string[];
}

export interface ConnectSyncProjection {
  /** What Connect WILL create — one record per distinct slug per type. */
  deliver_units: ProjectedRecord[];
  learn_modules: ProjectedRecord[];
  task_units: ProjectedRecord[];
  assessments: ProjectedRecord[];
  /** Slug-collision groups per block type. Empty arrays when clean. */
  collisions: {
    deliver_units: ProjectedCollision[];
    learn_modules: ProjectedCollision[];
    task_units: ProjectedCollision[];
    assessments: ProjectedCollision[];
  };
  /** Sum of all collision-group counts across types. 0 = clean projection. */
  collision_count: number;
  /**
   * Connect's `LearnModule.slug` and `DeliverUnit.slug` columns are
   * `SlugField()` with the Django default `max_length=50`. The slug values
   * are derived server-side inside `extract_modules` / `extract_deliver_units`
   * from the CCZ's `<learn:module id="…">` / `<learn:deliver id="…">`
   * attributes — Nova slugifies the module name to produce them. If a
   * slug exceeds 50 chars, the subsequent `LearnModule.objects.get_or_create`
   * / `DeliverUnit.objects.get_or_create` INSERT raises Postgres
   * `DataError: value too long for type character varying(50)`, which falls
   * through the narrow `except (CommCareHQAPIException, AppNoBuildException,
   * httpx.*)` clause in `commcare_connect/program/api/views.py:102` and
   * surfaces as HTTP 500 with an empty body. Same shape as the 2026-05-12
   * `short_description` 50-char trap; same generalized boundary-probe
   * pattern. See `docs/learnings/2026-05-12-boundary-probe-registry.md`.
   *
   * `slug_length_limit` is a constant (50) so callers self-document the gate.
   * `max_slug_length` is the longest slug seen across all extracted records.
   * `oversized_slugs` lists every record whose slug exceeds the limit, per
   * type, so the producer-side gate (`app-release` Step 6) can name each
   * offender precisely in the [BLOCKER] verdict.
   */
  slug_length_limit: number;
  max_slug_length: number;
  oversized_slugs: {
    deliver_units: ProjectedRecord[];
    learn_modules: ProjectedRecord[];
    task_units: ProjectedRecord[];
    assessments: ProjectedRecord[];
  };
}

export interface PatchXformArgs {
  domain: string;
  app_id: string;
  /**
   * CCHQ `unique_id` of the form (NOT the `m/f` index). **32-hex (uuid4) or
   * 40-hex (SHA-1)** — HQ hands back a 40-hex form uid after a Nova
   * `upload_app_to_hq`, and accepts it on this endpoint (observed on
   * hh-poverty-targeting/20260824-1404, ace#1644). See `lib/hq-unique-id.ts`.
   */
  form_unique_id: string;
  /** Full replacement XForm XML. */
  new_xform_xml: string;
  /**
   * Optional. The sha1 of the form XML the caller believes it is editing.
   * If supplied AND CCHQ has a different sha1 (concurrent edit), the patch
   * is rejected with `XformConflictError` and the live sha1 is included so
   * the caller can re-fetch + retry.
   */
  sha1?: string;
}

export interface UploadMultimediaArgs {
  domain: string;
  app_id: string;
  /** jr://file/commcare/<image|audio|video|text>/<filename>.<ext> */
  media_path: string;
  /** Raw file bytes — image/audio/video/text payload. */
  file_bytes: Buffer;
  /** Standard MIME type — `image/png`, `image/jpeg`, `audio/mpeg`, … */
  content_type: string;
}

export interface UploadMultimediaResult {
  /** CouchDB doc `_id` (CCHQ's `ref.m_id`) of the multimedia document. */
  multimedia_id: string;
  /**
   * MD5 hex of the file bytes (CCHQ's `ref.uid`). Named `file_hash_md5`
   * deliberately — CCHQ's `CommCareMultimedia.file_hash` field is md5,
   * NOT sha1 (verified live 2026-05-05; see scripts/probe-multimedia-upload.ts).
   * CCHQ dedupes uploads on this hash.
   */
  file_hash_md5: string;
}

export interface PatchXformResult {
  /** HTTP status from `edit_form_attr/.../xform/`. */
  status: number;
  /**
   * CCHQ's app-version counter after the patch. Bumps by 1 per save;
   * downstream callers use this to confirm the save took (vs a no-op
   * 200 that didn't actually bump the app).
   *
   * NOTE: CCHQ's `edit_form_attr` xform handler does NOT return a sha1
   * in its response body — verified live 2026-05-03 against
   * connect-ace-prod (response body shape `{"corrections":{}, "update":{"app-version":N}}`).
   * Operators who need sha1 for re-fetch / conflict checks must read
   * it from a follow-up GET on the form's source page.
   */
  app_version: number;
  /**
   * Per-form-element corrections that CCHQ's validator made on the
   * way in (rare; usually empty). Surfaced verbatim so the caller can
   * decide whether the corrections are acceptable or warrant a re-patch.
   */
  corrections?: Record<string, unknown>;
}

export interface GetFormSourceArgs {
  domain: string;
  app_id: string;
  /**
   * CCHQ `unique_id` of the form (NOT the `m/f` index). **32-hex (uuid4) or
   * 40-hex (SHA-1)** — HQ hands back a 40-hex form uid after a Nova
   * `upload_app_to_hq`, and accepts it on this endpoint (observed on
   * hh-poverty-targeting/20260824-1404, ace#1644). See `lib/hq-unique-id.ts`.
   */
  form_unique_id: string;
  /**
   * If set, write the form's XForm XML bytes to this absolute local path and
   * return `xform_xml_written_to` INSTEAD of `xform_xml` — keeping the source
   * out of the caller's model context entirely. `sha1` and `total_length` are
   * still returned inline (they are the useful signals: the concurrency token
   * and the size).
   *
   * This is the read-side mirror of `patchXform`'s `new_xform_xml_path`
   * (ace#1795). Without it a one-attribute edit costs the WHOLE form twice —
   * ~30 KB in on the read, ~30 KB back out on the write — and makes the model
   * the transport for bytes it must reproduce verbatim, so a single
   * mis-transcribed character corrupts a live form. With it the round trip is
   * path-to-path and costs zero context:
   *
   *   getFormSource({ write_to_path: X }) -> patch X on disk -> patchXform({ new_xform_xml_path: X })
   *
   * Same spelling as `commcare_download_ccz`'s / `connect_list_programs`'s
   * `write_to_path` (and the snake_case form of `drive_read_file`'s
   * `writeToPath`) — deliberately not a third name for one idea.
   */
  write_to_path?: string;
}

/**
 * Maximum characters `getFormSource` will return INLINE. Above this the read is
 * refused with a typed `oversized_form_source` error naming `write_to_path`,
 * mirroring `drive_read_file`'s `oversized_document` cap at the same 40,000
 * characters. Without the refusal the expensive path stays silently available
 * and the atom keeps getting used the costly way by habit (ace#1795).
 */
export const MAX_INLINE_FORM_SOURCE_CHARS = 40_000;

export interface GetFormSourceResult {
  /**
   * The form's current XForm XML, verbatim, as returned by CCHQ. Omitted when
   * the caller passed `write_to_path` (see `xform_xml_written_to`).
   */
  xform_xml?: string;
  /**
   * Absolute path the XForm XML bytes were written to, when the caller passed
   * `write_to_path`. Mutually exclusive with `xform_xml`.
   */
  xform_xml_written_to?: string;
  /** Byte length of the XForm source CCHQ returned. Always present. */
  total_length: number;
  /**
   * Hex SHA-1 of the returned XForm source bytes. This is the SAME token
   * `patchXform`'s optional `sha1` concurrency arg expects: CCHQ's
   * `edit_form_attr` conflict check compares the caller's `sha1` against
   * `hashlib.sha1(form.source.encode('utf-8')).hexdigest()` on the live
   * form source (see `corehq/apps/app_manager/views/forms.py` — the
   * `get_form_source` view returns exactly that `form.source`, and
   * `edit_form_attr` hashes the same string). Hashing the bytes of THIS
   * GET therefore yields the token to pass straight back into `patchXform`.
   *
   * CAVEAT (unverified live): the derivation is confirmed by reading CCHQ
   * source, not by a round-trip probe. If a future patch is unexpectedly
   * rejected with XformConflictError despite no concurrent edit, re-check
   * whether CCHQ hashes the raw response bytes vs a re-serialized/normalized
   * form source (encoding or trailing-whitespace differences would shift
   * the digest).
   */
  sha1: string;
}

export interface SetMenuDisplayArgs {
  domain: string;
  app_id: string;
  /**
   * CCHQ `unique_id` of the module (a.k.a. menu). **32-hex (uuid4) or 40-hex
   * (SHA-1)**; HQ modules are typically 40-hex. See `lib/hq-unique-id.ts`
   * (ace#1644).
   */
  module_unique_id: string;
  /**
   * Menu display style. CCHQ's `edit_module_attr` `display_style` attr
   * accepts `list` (default CCHQ behavior) or `grid`. Defaults to `grid`.
   */
  display_style?: string;
}

export interface SetMenuDisplayResult {
  /** HTTP status from `edit_module_attr/.../display_style/`. */
  status: number;
  /**
   * CCHQ's app-version counter after the edit, when the response reports
   * one. `edit_module_attr` mirrors `edit_form_attr`'s response shape
   * (`{"..." , "update": {"app-version": N}}`); the bump confirms the
   * save took. Omitted when the response body carries no app-version.
   */
  app_version?: number;
}

export interface SetAppMenuDisplayArgs {
  domain: string;
  app_id: string;
  /**
   * App-root "Modules Menu Display": `true` renders the top-level menu of
   * modules as a grid. Maps to `Application.use_grid_menus`
   * (BooleanProperty, default false). Defaults to `true` here.
   */
  use_grid_menus?: boolean;
  /**
   * App-level "Forms Menu Display": `Application.grid_form_menus`
   * (StringProperty, default 'none', choices none|all|some). Load-bearing:
   * the suite generator only honors a module's `display_style: 'grid'`
   * when this is `'some'` (or overrides every module when `'all'`) — at
   * the default `'none'`, per-module grid settings are INERT. Defaults to
   * `'some'` here, which is what makes `setMenuDisplay`'s per-module
   * writes actually take effect.
   */
  grid_form_menus?: 'none' | 'all' | 'some';
}

export interface SetAppMenuDisplayResult {
  /** HTTP status from `edit_app_attr/<app_id>/all/`. */
  status: number;
  /** Echo of the flags that were posted. */
  use_grid_menus: boolean;
  grid_form_menus: 'none' | 'all' | 'some';
  /** CCHQ's app-version counter after the edit, when the response reports one. */
  app_version?: number;
}

/**
 * CCHQ rejected an `edit_form_attr/.../xform/` POST because the caller's
 * `sha1` arg disagreed with the live form sha1 (concurrent edit, or stale
 * CCZ). Non-retryable in the same form-state — the caller should re-fetch
 * the live xform, re-derive the patch, and POST again with the new sha1.
 */
export class XformConflictError extends Error {
  constructor(public liveSha1: string, public attemptedSha1: string) {
    super(
      `CCHQ refused xform patch: sha1 mismatch (attempted ${attemptedSha1.slice(0, 8)}, live ${liveSha1.slice(0, 8)}). ` +
        'Re-download the form and re-derive the patch before retrying.',
    );
    this.name = 'XformConflictError';
  }
}

/**
 * CCHQ rejected a `commcare_make_build` because the app's emitted XForm
 * XML failed CCHQ-side parsing (XForm well-formedness, missing
 * multimedia, invalid XPath, etc.). The endpoint returns 200 with
 * `{saved_app: null, error_html: "..."}` rather than a 4xx; without a
 * typed error, callers see "no build _id in saved_app" with the raw
 * JSON inlined and have to peek at CCHQ's UI to read the actual
 * rejection reason.
 *
 * `errorText` is the structured human-readable rejection (form name +
 * menu + line/col + parser message) extracted from `error_html`. The
 * `errorHtml` field preserves the raw HTML for callers that want to
 * re-parse for additional context.
 *
 * Non-retryable in the same app-state — the caller must edit the
 * offending form (typically via the Nova architect or the CCHQ form
 * designer) and re-upload before retrying. `app-release` Step 2.7
 * surfaces this; a future loop in `app-release` is expected to catch
 * it and dispatch a Nova edit-and-retry round.
 */
export class BuildRejectedError extends Error {
  retryable = false;
  constructor(
    public app_id: string,
    public errorText: string,
    public errorHtml: string,
  ) {
    super(
      `CCHQ rejected commcare_make_build for app ${app_id}: ${errorText}`,
    );
    this.name = 'BuildRejectedError';
  }

  /** Structured payload for MCP responses (mirrors ConnectValidationError.toJSON). */
  toJSON(): {
    error: 'build_rejected';
    message: string;
    app_id: string;
    error_text: string;
    error_html: string;
    retryable: false;
  } {
    return {
      error: 'build_rejected',
      message: this.message,
      app_id: this.app_id,
      error_text: this.errorText,
      error_html: this.errorHtml,
      retryable: false,
    };
  }
}

/**
 * The new app's id from HQ copy_app's redirect, or null when the redirect is
 * not a successful copy INTO `downstreamDomain`. HQ redirects an unlinked copy
 * to `/a/<downstream>/apps/view/<new id>/` (`back_to_main`), but a failed
 * LINKED copy redirects to the SOURCE app's settings
 * (`/a/<upstream>/apps/view/<source id>/settings/`) — also a 302 — so the
 * domain and id are both checked, never just the shape (ace#2551).
 */
export function newAppIdFromCopyRedirect(
  location: string,
  downstreamDomain: string,
  upstreamAppId: string,
): string | null {
  const m = location.match(/\/a\/([^/]+)\/apps\/view\/([0-9a-f]{32})\b/);
  if (!m) return null;
  const [, domain, id] = m;
  if (decodeURIComponent(domain) !== downstreamDomain) return null;
  if (id === upstreamAppId) return null;
  return id;
}

/**
 * Drop HQ's own `commcare_*` system keys (commcare_profile, commcare_project,
 * commcare_location_id(s), commcare_primary_case_sharing_id, ...) from a
 * user_data dict before PUTting it back. HQ manages them itself and refuses
 * an echoed `commcare_profile: ""` with a 500 (ace#3035).
 */
export function stripHqSystemUserData(userData: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(userData).filter(([k]) => !k.startsWith('commcare_')));
}

export class CommCareBackend {
  constructor(private opts: CommCareBackendOptions) {}

  /**
   * Run an MCP atom with one-shot recovery on session expiry. If the inner
   * function throws SessionExpiredError (raised by `assertNotLoginRedirect`
   * when CCHQ 302s to `/login/`), invalidate the cached session, force a
   * fresh `hqOAuthLogin`, and retry once. Subsequent failures bubble to the
   * caller unchanged.
   */
  /** Per-request bound for `listApps` (ace#3131). The brief view answers in well under 1s. */
  static readonly LIST_APPS_TIMEOUT_MS = 60_000;

  private async runWithSessionRetry<T>(
    fn: (request: APIRequestContext) => Promise<T>,
  ): Promise<T> {
    const ctx = await this.opts.session.getContext();
    try {
      return await fn(ctx.request);
    } catch (err) {
      if (!(err instanceof SessionExpiredError)) throw err;
      const unavailable = this.opts.session.webSessionUnavailable?.();
      if (unavailable) throw unavailable;
      await this.opts.session.invalidate();
      const ctx2 = await this.opts.session.getContext();
      try {
        return await fn(ctx2.request);
      } catch (err2) {
        if (err2 instanceof SessionExpiredError && this.opts.session.loginRedirectAfterRetry) {
          throw this.opts.session.loginRedirectAfterRetry();
        }
        throw err2;
      }
    }
  }

  /**
   * Throw `SessionExpiredError` if a Playwright `APIResponse` is a 302
   * redirect whose `Location` points at a CCHQ login URL. This is the
   * mid-session-expiry signal — CCHQ won't return a fresh login form on
   * an authenticated POST, only a redirect. Caller wraps the throw in
   * `runWithSessionRetry` to recover transparently.
   */
  private static assertNotLoginRedirect(res: APIResponse, label: string): void {
    if (res.status() !== 302) return;
    const location = res.headers()['location'] || '';
    if (/\/login\/?(\?|$)/.test(location)) {
      throw new SessionExpiredError();
    }
    // Non-login 302: surface generically, caller decides how to handle.
    throw new Error(`${label} returned 302 to ${location || '<no location header>'}`);
  }

  /**
   * Like `assertNotLoginRedirect`, but a 302 whose Location PATH is one of
   * `successPaths` is accepted (returns true) instead of thrown. For HQ Django
   * form views whose success response is a redirect — the caller must still
   * prove the write with a read-back, because a 302 is not proof.
   *
   * Deliberately per-call, not a loosening of `assertNotLoginRedirect`: every
   * other caller relies on a non-login 302 being an error. ace#2769 — the web
   * user invite POST 302s to `/a/<domain>/settings/users/web/` on SUCCESS, and
   * the generic check threw on it before the read-back could run.
   */
  private static assertRedirectIsSuccess(
    res: APIResponse,
    label: string,
    baseUrl: string,
    successPaths: string[],
  ): boolean {
    if (res.status() !== 302) return false;
    const location = res.headers()['location'] || '';
    if (/\/login\/?(\?|$)/.test(location)) throw new SessionExpiredError();
    const norm = (p: string) => (p.endsWith('/') ? p : `${p}/`);
    let path = '';
    try {
      path = norm(new URL(location, baseUrl).pathname);
    } catch {
      path = '';
    }
    if (location && successPaths.some((p) => norm(p) === path)) return true;
    throw new Error(`${label} returned 302 to ${location || '<no location header>'}`);
  }

  /**
   * Create a new CommCare HQ project space (domain).
   *
   * POST /register/domain/ via the DomainRegistrationForm CSRF-protected
   * web view in corehq/apps/registration/views.py (RegisterDomainView).
   * No REST API exists for domain creation; this is a Django form view.
   *
   * For an existing (non-new) user — which ACE's `ace@dimagi-ai.com`
   * always is, since it already owns connect-ace-prod — the success path
   * is a 302 redirect to `/a/<slug>/dashboard/` (reverse of
   * `domain_homepage`). The slug is auto-derived from `hr_name` by HQ.
   *
   * Auth: `@login_required` plus standard CSRF. ACE's PlaywrightSession
   * cookies satisfy both. No superuser requirement on
   * connect.dimagi.com (settings.RESTRICT_DOMAIN_CREATION is unset).
   */
  /**
   * Mint a CommCare HQ API key restricted to one project space.
   *
   * HQ has no REST endpoint for this: `ApiKeyView` (corehq/apps/settings/
   * views.py, `/account/api_keys/`) is a CRUD form view — POST
   * `action=create|paginate|delete` form-encoded with CSRF, as the logged-in
   * key owner (ACE's session user). `HQApiKeyForm.domain` must be one of the
   * user's domains; a domain-restricted key is rejected (401) on any other
   * domain by `HQApiKeyAuthentication`. The plaintext appears ONLY in the
   * create response (`extractPlaintextApiKey`).
   */
  async createApiKey(args: CreateApiKeyArgs): Promise<CreateApiKeyResult> {
    return this.runWithSessionRetry(async (request) => {
      const path = '/account/api_keys/';
      const url = `${this.opts.baseUrl}${path}`;
      const refresh = await request.get(url, { maxRedirects: 0 });
      if (refresh.status() === 302) {
        CommCareBackend.assertNotLoginRedirect(refresh, `commcare_create_api_key GET ${path}`);
      }
      if (refresh.status() !== 200) {
        throw new Error(`commcare_create_api_key GET ${path} returned ${refresh.status()}`);
      }
      const csrf = (await this.csrfFromCookies(request)) ?? '';
      const post = async (fields: Record<string, string>): Promise<Record<string, unknown>> => {
        const body = Object.entries({ csrfmiddlewaretoken: csrf, ...fields })
          .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
          .join('&');
        const res = await request.post(url, {
          data: body,
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            'X-CSRFToken': csrf,
            Referer: url,
          },
          maxRedirects: 0,
        });
        if (res.status() === 302) {
          CommCareBackend.assertNotLoginRedirect(res, `commcare_create_api_key POST ${path}`);
        }
        if (res.status() !== 200) {
          throw new Error(
            `commcare_create_api_key POST ${path} (${fields.action}) returned ${res.status()}: ${(await res.text()).slice(0, 300)}`,
          );
        }
        return JSON.parse(await res.text()) as Record<string, unknown>;
      };

      // Find an existing key with this name (names are unique per user).
      const existing: ApiKeyRow[] = [];
      for (let page = 1; page <= 20; page++) {
        const listed = await post({ action: 'paginate', page: String(page), limit: '50' });
        const rows = (listed.paginatedList as Array<{ itemData: ApiKeyRow }> | undefined) ?? [];
        existing.push(...rows.map((r) => r.itemData));
        if (rows.length < 50 || existing.length >= Number(listed.total ?? 0)) break;
      }
      const same = existing.find((r) => r.name === args.name);
      let rotated = false;
      if (same) {
        if (!args.replace_existing) {
          throw new Error(
            `commcare_create_api_key: a key named "${args.name}" already exists (id ${same.id}, ` +
              `project ${same.domain}). HQ never shows an existing key again; pass ` +
              `replace_existing: true to delete and re-mint it — only when nothing uses it yet.`,
          );
        }
        await post({ action: 'delete', itemId: String(same.id) });
        rotated = true;
      }

      const created = await post({
        action: 'create',
        name: args.name,
        domain: args.domain,
        ip_allowlist: (args.ip_allowlist ?? []).join(','),
      });
      const item = created.newItem as { itemData?: Record<string, unknown>; error?: string } | null;
      if (!item) {
        const errors = parseFormErrors(String(created.form ?? ''));
        throw new Error(
          `commcare_create_api_key: HQ rejected the form${errors.length ? `: ${errors.join(' | ')}` : ''}. ` +
            `The domain must be a project space ace@ belongs to.`,
        );
      }
      if (item.error) throw new Error(`commcare_create_api_key: ${item.error}`);
      const data = item.itemData ?? {};
      return {
        id: Number(data.id),
        name: String(data.name ?? args.name),
        domain: String(data.domain ?? args.domain),
        key: extractPlaintextApiKey(data),
        rotated,
      };
    });
  }

  /**
   * Read a project space's current subscription (edition, plan name,
   * do-not-invoice) from DomainSubscriptionView — session auth, so it answers
   * on a Free-plan space whose REST API is closed. The authoritative read-back
   * after an HQ superuser converts a new space to a "Test or Demo Project"
   * (Enterprise) via internal subscription management (ace#2552).
   */
  async getSubscription(args: GetSubscriptionArgs): Promise<SubscriptionInfo> {
    return this.runWithSessionRetry(async (request) => {
      const path = `/a/${encodeURIComponent(args.domain)}/settings/project/subscription/`;
      const res = await request.get(`${this.opts.baseUrl}${path}`, { maxRedirects: 0 });
      if (res.status() === 302) {
        const location = res.headers()['location'] || '';
        if (/\/login\/?(\?|$)/.test(location)) throw new SessionExpiredError();
        throw new Error(
          `commcare_get_subscription GET ${path} redirected to ${location} — ace@ is not an admin of ${args.domain}.`,
        );
      }
      if (res.status() === 403) {
        throw new Error(
          `commcare_get_subscription GET ${path} returned 403 — ace@ may not see the plan of ${args.domain} (HQ shows it to the space's admins).`,
        );
      }
      if (res.status() === 404) {
        throw new Error(
          `commcare_get_subscription GET ${path} returned ${res.status()} — ${args.domain} does not exist or ace@ is not a member.`,
        );
      }
      if (res.status() !== 200) {
        throw new Error(`commcare_get_subscription GET ${path} returned ${res.status()}`);
      }
      const info = parseSubscriptionPage(await res.text(), args.domain);
      if (!info) {
        throw new Error(`commcare_get_subscription GET ${path}: no "plan" page data — HQ page shape changed.`);
      }
      return info;
    });
  }

  async createDomain(args: CreateDomainArgs): Promise<CreateDomainResult> {
    return this.runWithSessionRetry(async (request) => {
      if (args.hr_name.length > 25) {
        throw new Error(
          `commcare_create_domain: hr_name "${args.hr_name}" is ${args.hr_name.length} chars; HQ DomainRegistrationForm.max_name_length is 25.`,
        );
      }
      const path = '/register/domain/';
      // GET the registration page first so the cookie/csrf is fresh
      // (same pattern as makeBuild). A 302 here means session expired
      // mid-call — let runWithSessionRetry handle it.
      const refreshRes = await request.get(`${this.opts.baseUrl}${path}`, {
        maxRedirects: 0,
      });
      if (refreshRes.status() === 302) {
        CommCareBackend.assertNotLoginRedirect(refreshRes, `commcare_create_domain GET ${path}`);
      }
      if (refreshRes.status() !== 200) {
        throw new Error(
          `commcare_create_domain GET ${path} returned ${refreshRes.status()}: ${(await refreshRes.text()).slice(0, 300)}`,
        );
      }
      const csrf = await this.csrfFromCookies(request);
      const body =
        `csrfmiddlewaretoken=${encodeURIComponent(csrf ?? '')}` +
        `&hr_name=${encodeURIComponent(args.hr_name)}` +
        `&org=${encodeURIComponent(args.org ?? '')}`;
      const res = await request.post(`${this.opts.baseUrl}${path}`, {
        data: body,
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'X-CSRFToken': csrf ?? '',
          Referer: `${this.opts.baseUrl}${path}`,
        },
        maxRedirects: 0,
      });
      if (res.status() === 302) {
        const location = res.headers()['location'] || '';
        if (/\/login\/?(\?|$)/.test(location)) {
          throw new SessionExpiredError();
        }
        // Success: HQ redirects to /a/<slug>/dashboard/ (or another
        // `domain_homepage` reverse). Extract the slug from `/a/<slug>/`.
        const m = location.match(/^\/a\/([^/]+)\//);
        if (!m) {
          throw new Error(
            `commcare_create_domain POST ${path} returned 302 to unexpected Location: ${location}`,
          );
        }
        return { domain: m[1] };
      }
      if (res.status() === 200) {
        // Form re-render — validation failed. Sniff for known error
        // strings from the RegisterDomainView post() method so callers
        // see a meaningful error instead of raw HTML.
        const html = await res.text();
        if (/Project name already taken/i.test(html)) {
          throw new Error(
            `commcare_create_domain: project name "${args.hr_name}" is already taken on HQ.`,
          );
        }
        if (/exceeds limit/i.test(html)) {
          throw new Error(
            'commcare_create_domain: HQ-wide daily domain creation limit exceeded. Try again later or contact Dimagi.',
          );
        }
        if (/project creation be restricted/i.test(html)) {
          throw new Error(
            'commcare_create_domain: RESTRICT_DOMAIN_CREATION is set on this HQ instance and the user is not a superuser.',
          );
        }
        {
          const errors = parseFormErrors(html);
          throw new Error(
            errors.length
              ? `commcare_create_domain POST ${path}: form re-render — validation failed: ${errors.join(' | ')}`
              : `commcare_create_domain POST ${path} returned 200 (form re-render — validation failed, no errorlist found). First 400 chars: ${html.slice(0, 400)}`,
          );
        }
      }
      throw new Error(
        `commcare_create_domain POST ${path} returned ${res.status()}: ${(await res.text()).slice(0, 300)}`,
      );
    });
  }

  /**
   * Establish a linked-project-spaces relationship: upstream (master) →
   * downstream. Required before linked-app push / linked content sync
   * (see linked_domain skill docs and the LITE_RELEASE_MANAGEMENT
   * privilege on Pro Edition).
   *
   * Endpoint: POST /a/<upstream>/remote_link/service/
   *   (the linked_domain app is mounted at `^remote_link/` inside
   *   domain_specific in commcare-hq/urls.py — the URL name suggests
   *   "linked_domain" but the actual mount point is "remote_link/")
   * Auth: standard session + CSRF. Caller must have access in BOTH domains.
   * Protocol: jQuery-RMI (corehq/util/jqueryrmi.py) — requires headers
   *   `X-Requested-With: XMLHttpRequest`  (AJAX detection)
   *   `Djng-Remote-Method: create_domain_link`
   * Body: JSON `{"downstream_domain": "<slug>"}`.
   *
   * Response: 200 JSON `{success: true, domain_link: {...}}` on success,
   * or `{success: false, message: "..."}` on collision (already linked /
   * domain does not exist / no access). The latter is surfaced as an
   * Error so the caller can branch.
   */
  async linkDomains(args: LinkDomainsArgs): Promise<LinkDomainsResult> {
    return this.runWithSessionRetry(async (request) => {
      const upstream = args.upstream_domain;
      const downstream = args.downstream_domain;
      const path = `/a/${upstream}/remote_link/service/`;
      // Refresh CSRF by GETting any page in the upstream domain.
      const refreshPath = `/a/${upstream}/dashboard/`;
      const refreshRes = await request.get(`${this.opts.baseUrl}${refreshPath}`, {
        maxRedirects: 0,
      });
      if (refreshRes.status() === 302) {
        CommCareBackend.assertNotLoginRedirect(refreshRes, `commcare_link_domains GET ${refreshPath}`);
      }
      const csrf = await this.csrfFromCookies(request);
      const res = await request.post(`${this.opts.baseUrl}${path}`, {
        data: JSON.stringify({ downstream_domain: downstream }),
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
          'Djng-Remote-Method': 'create_domain_link',
          'X-CSRFToken': csrf ?? '',
          Referer: `${this.opts.baseUrl}${refreshPath}`,
        },
        maxRedirects: 0,
      });
      if (res.status() === 302) {
        CommCareBackend.assertNotLoginRedirect(res, `commcare_link_domains POST ${path}`);
      }
      if (res.status() !== 200) {
        throw new Error(
          `commcare_link_domains POST ${path} returned ${res.status()}: ${(await res.text()).slice(0, 400)}`,
        );
      }
      const body = await res.text();
      let parsed: any;
      try {
        parsed = JSON.parse(body);
      } catch {
        throw new Error(
          `commcare_link_domains POST ${path} returned 200 but body was not JSON. First 400 chars: ${body.slice(0, 400)}`,
        );
      }
      if (!parsed?.success) {
        throw new Error(
          `commcare_link_domains: HQ refused to create link ${upstream} → ${downstream}: ${parsed?.message ?? '<no message>'}`,
        );
      }
      return {
        upstream_domain: upstream,
        downstream_domain: downstream,
        domain_link: parsed.domain_link,
      };
    });
  }

  /**
   * Fetch a lookup table by tag (name). HQ's Tastypie LookupTableResource
   * supports list-with-filters but not directly by tag, so this atom
   * lists all tables in the domain and finds the one whose `tag` matches.
   *
   * Endpoint: GET /a/<domain>/api/v0.5/lookup_table/
   * Auth: session via RequirePermissionAuthentication(edit_apps,
   *   allow_session_auth=True) per corehq/apps/fixtures/resources/v0_1.py.
   * Returns null if no table with that tag exists.
   *
   * Verified against /tmp/ace-refs/hq/corehq/apps/fixtures/resources/v0_1.py:111-244.
   */
  async getLookupTable(args: GetLookupTableArgs): Promise<{ table: LookupTable | null }> {
    return this.runWithSessionRetry(async (request) => {
      const path = `/a/${encodeURIComponent(args.domain)}/api/v0.5/lookup_table/`;
      const objects = await this.listAllTastypie<{
        id?: string; tag?: string; is_global?: boolean; fields?: any[]; item_attributes?: string[];
      }>(request, path, 'commcare_get_lookup_table');
      const match = objects.find((t) => t.tag === args.tag);
      if (!match || !match.id) {
        return { table: null };
      }
      return {
        table: {
          id: match.id,
          tag: match.tag ?? args.tag,
          is_global: match.is_global ?? false,
          fields: (match.fields ?? []).map((f) => ({
            field_name: f.field_name ?? f.name,
            properties: f.properties ?? [],
          })),
          item_attributes: match.item_attributes ?? [],
        },
      };
    });
  }

  /**
   * Create a new lookup table.
   * POST /a/<domain>/api/v0.5/lookup_table/ with body
   *   {tag, is_global, fields: [{field_name, properties}], item_attributes}
   * Returns the new table's UUID (hex, no dashes).
   *
   * Raises if the tag is already taken (HQ's obj_create rejects with 400
   * via `LookupTable.objects.domain_tag_exists`).
   *
   * Verified against
   * /tmp/ace-refs/hq/corehq/apps/fixtures/resources/v0_1.py:192-204.
   */
  async createLookupTable(args: CreateLookupTableArgs): Promise<{ id: string; tag: string }> {
    return this.runWithSessionRetry(async (request) => {
      const path = `/a/${encodeURIComponent(args.domain)}/api/v0.5/lookup_table/`;
      const authHeader = this.apiKeyAuthHeader('commcare_create_lookup_table');
      const body = {
        tag: args.tag,
        is_global: args.is_global ?? false,
        fields: args.fields.map((f) => ({
          field_name: f.field_name,
          properties: f.properties ?? [],
        })),
        item_attributes: args.item_attributes ?? [],
      };
      // API-key-authenticated Tastypie endpoints don't need CSRF — the
      // CsrfViewMiddleware skips Authorization-header requests.
      const res = await request.post(`${this.opts.baseUrl}${path}`, {
        data: JSON.stringify(body),
        headers: {
          'Content-Type': 'application/json',
          Authorization: authHeader,
        },
        maxRedirects: 0,
      });
      if (res.status() === 302) {
        CommCareBackend.assertNotLoginRedirect(res, `commcare_create_lookup_table POST ${path}`);
      }
      if (res.status() !== 201 && res.status() !== 200) {
        const text = await res.text();
        // HQ's obj_create raises BadRequest("A lookup table with name <tag> already exists")
        if (/already exists/i.test(text)) {
          throw new Error(
            `commcare_create_lookup_table: a lookup table with tag "${args.tag}" already exists in domain ${args.domain}.`,
          );
        }
        throw new Error(
          `commcare_create_lookup_table POST ${path} returned ${res.status()}: ${text.slice(0, 400)}`,
        );
      }
      // Observed live 2026-10-13 (ace#2853): HQ answers 201 with an EMPTY
      // Location header and an empty body for this resource, so in practice
      // the id comes from the list read-back below. Location/body are kept
      // for an HQ that starts returning them. A 2xx alone is never success:
      // with no id from any source this throws.
      const location = res.headers()['location'] || '';
      const idFromLocation = location.match(/\/lookup_table\/([0-9a-f]+)\/?$/i)?.[1];
      if (idFromLocation) {
        return { id: idFromLocation, tag: args.tag };
      }
      // Fallback: parse response body
      try {
        const parsed = JSON.parse(await res.text());
        if (parsed?.id) return { id: parsed.id, tag: args.tag };
      } catch { /* fall through */ }
      // Worst case: re-list and find by tag
      const got = await this.getLookupTable({ domain: args.domain, tag: args.tag });
      if (got.table) return { id: got.table.id, tag: args.tag };
      throw new Error(
        `commcare_create_lookup_table POST ${path} returned ${res.status()} but neither Location header nor body nor list-readback exposed the new table's id.`,
      );
    });
  }

  /**
   * GET every object of a Tastypie list endpoint, following `meta.next`.
   *
   * HQ's fixture resources (`lookup_table`, `lookup_table_item`) set no
   * `limit` in their Meta, so a bare GET returns Tastypie's default page of
   * 20 — the rest of the domain is silently beyond `meta.next`. Reading only
   * page one is what made rows appended to a new table look absent
   * (ace#2853: 119 rows in connect-ace-prod, the bare GET returned 20, none
   * of them the new tables'). `limit=0` asks for Tastypie's max page (1000).
   */
  private async listAllTastypie<T>(
    request: APIRequestContext,
    path: string,
    label: string,
    extraQuery = '',
  ): Promise<T[]> {
    const all: T[] = [];
    let offset = 0;
    for (let page = 0; page < 1000; page++) {
      const url = `${this.opts.baseUrl}${path}?limit=0&offset=${offset}${extraQuery ? `&${extraQuery}` : ''}`;
      const res = await request.get(url, {
        maxRedirects: 0,
        headers: { Authorization: this.apiKeyAuthHeader(label) },
      });
      if (res.status() === 302) {
        CommCareBackend.assertNotLoginRedirect(res, `${label} GET ${path}`);
      }
      if (res.status() !== 200) {
        throw new Error(`${label} GET ${path} returned ${res.status()}: ${(await res.text()).slice(0, 300)}`);
      }
      const parsed = JSON.parse(await res.text()) as {
        meta?: { next?: string | null; total_count?: number };
        objects?: T[];
      };
      const objects = parsed.objects ?? [];
      all.push(...objects);
      offset += objects.length;
      const total = parsed.meta?.total_count;
      if (!parsed.meta?.next || objects.length === 0) break;
      if (typeof total === 'number' && all.length >= total) break;
    }
    return all;
  }

  /**
   * Resolve a table UUID from either a UUID hex or a tag (name).
   * UUIDs are 32 hex chars; anything else is treated as a tag.
   */
  private async resolveTableId(domain: string, idOrTag: string): Promise<string> {
    if (/^[0-9a-f]{32}$/i.test(idOrTag)) return idOrTag;
    const got = await this.getLookupTable({ domain, tag: idOrTag });
    if (!got.table) {
      throw new Error(
        `Lookup table tag "${idOrTag}" not found in domain ${domain}. Create it first via commcare_create_lookup_table.`,
      );
    }
    return got.table.id;
  }

  /**
   * List mobile workers (CommCareUser) in a domain.
   * GET /a/<domain>/api/v0.5/user/  with API-key auth.
   */
  /**
   * Invite (or role-reconcile) a WEB user on an HQ domain — the atom half of
   * `skills/share-run-access` (dimagi-internal/ace#905).
   *
   * Lifted from the live-verified `scripts/grant-review-access.ts § grantHq`
   * (connect-ace-prod, 2026-07-23); all parsing and decision logic lives in the
   * pure `lib/hq-web-users-page.ts` so the script and this atom share one
   * surface — the same split `lib/ocs-team-page.ts` made for OCS in ace#906.
   *
   * Three behaviours are load-bearing and must not be "simplified":
   *
   * 1. **The default role is `App Editor`, not Read Only.** HQ's stock Read
   *    Only preset has no `view_apps`, so every app link ACE shares 403s while
   *    the releases page still renders — access that looks like it mostly
   *    works. See lib/hq-web-users-page.ts for the full citation.
   * 2. **A member on the wrong role is reconciled, never skipped.** The invite
   *    POST cannot fix it (HQ rejects a duplicate), so we go through the edit
   *    page — re-posting the WHOLE live form so the project's custom-data
   *    fields are not silently dropped.
   * 3. **The role select is read from the LIVE form and never guessed.** Its
   *    values are `role.get_qualified_id()` (`admin` / `user-role:<uuid>`), and
   *    which roles exist is per-domain. An unknown label fails loud with the
   *    live option list.
   */
  async inviteWebUser(args: InviteWebUserArgs): Promise<InviteWebUserResult> {
    const wantedRole = args.role ?? DEFAULT_HQ_ROLE;
    const base = this.opts.baseUrl;
    const usersBase = `/a/${args.domain}/settings/users/web`;

    return this.runWithSessionRetry(async (request) => {
      const readback = async () => {
        const jsonUrl =
          `${base}${usersBase}/json/?limit=100&page=1&showActiveUsers=true` +
          `&query=${encodeURIComponent(args.email)}`;
        const jr = await request.get(jsonUrl, { maxRedirects: 0 });
        CommCareBackend.assertNotLoginRedirect(jr, 'commcare_invite_web_user');
        const webUser =
          jr.status() === 200 ? findWebUser(await jr.json(), args.email) : undefined;

        const lr = await request.get(`${base}${usersBase}/`, { maxRedirects: 0 });
        CommCareBackend.assertNotLoginRedirect(lr, 'commcare_invite_web_user');
        const listHtml = lr.status() === 200 ? await lr.text() : '';
        const pendingInvite = listHtml
          ? findPendingInvite(initialPageData(listHtml, 'invitations'), args.email)
          : undefined;

        return { webUser, pendingInvite };
      };

      const before = await readback();
      const state = classifyHqInviteState({ ...before, wantedRole });

      if (state.action === 'already-member' || state.action === 'invite-pending') {
        return { status: state.action, role: state.currentRole ?? wantedRole, detail: state.reason };
      }

      if (state.action === 'reconcile-role') {
        const editPath = state.editUrl;
        if (!editPath) {
          throw new Error(
            `commcare_invite_web_user: ${args.email} is a web user on ` +
              `"${state.currentRole ?? 'unknown'}" but HQ rendered no editUrl, so the role ` +
              `cannot be reconciled. Fix by hand via ${base}${usersBase}/.`,
          );
        }
        const editUrl = editPath.startsWith('http') ? editPath : `${base}${editPath}`;
        const gr = await request.get(editUrl, { maxRedirects: 0 });
        CommCareBackend.assertNotLoginRedirect(gr, 'commcare_invite_web_user');
        const editHtml = await gr.text();

        const options = selectOptions(editHtml, 'role');
        const roleValue = resolveRoleValue(options, wantedRole);
        if (!roleValue) {
          throw new Error(
            `commcare_invite_web_user: role "${wantedRole}" is not offered on ${args.domain}. ` +
              `Available: ${options.map((o) => o.label).join(', ') || '(none parsed)'}`,
          );
        }

        // Re-post the WHOLE live form, so per-project custom-data fields survive.
        const form = formContaining(editHtml, 'name="role"');
        if (!form) throw new Error('commcare_invite_web_user: could not locate the update-user form');
        const params = new URLSearchParams();
        for (const [k, v] of formFields(form)) params.set(k, v);
        params.set('form_type', 'update-user');
        params.set('role', roleValue);
        const csrf = csrfFromHtml(editHtml) ?? (await this.csrfFromCookies(request)) ?? '';
        params.set('csrfmiddlewaretoken', csrf);

        const pr = await request.post(editUrl, {
          data: params.toString(),
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            'X-CSRFToken': csrf,
            Referer: editUrl,
          },
          maxRedirects: 0,
        });
        // HQ may answer a saved edit with a redirect back to the edit page or
        // the users list; either falls through to the read-back below (#2769).
        CommCareBackend.assertRedirectIsSuccess(pr, 'commcare_invite_web_user', base, [
          new URL(editUrl, base).pathname,
          `${usersBase}/`,
        ]);

        // A 302 is NOT proof. Re-read the edit page (Couch-backed, authoritative)
        // and treat any web/json/ disagreement as ES index lag, never a veto.
        const vr = await request.get(editUrl, { maxRedirects: 0 });
        const editPageRole = selectedOptionLabel(await vr.text(), 'role');
        const after = await readback();
        const verdict = reconcileRoleReadback({
          editPageRole,
          listJsonRole: after.webUser?.role,
          wantedRole,
        });
        if (!verdict.ok) {
          throw new Error(`commcare_invite_web_user: role change not confirmed — ${verdict.detail}`);
        }
        return { status: 'role-reconciled' as const, role: wantedRole, detail: verdict.detail };
      }

      // action === 'invite'
      const inviteUrl = `${base}${usersBase}/invite/`;
      const ir = await request.get(inviteUrl, { maxRedirects: 0 });
      CommCareBackend.assertNotLoginRedirect(ir, 'commcare_invite_web_user');
      const inviteHtml = await ir.text();

      const options = selectOptions(inviteHtml, 'role');
      const roleValue = resolveRoleValue(options, wantedRole);
      if (!roleValue) {
        throw new Error(
          `commcare_invite_web_user: role "${wantedRole}" is not offered on ${args.domain}. ` +
            `Available: ${options.map((o) => o.label).join(', ') || '(none parsed)'}`,
        );
      }

      const form = formContaining(inviteHtml, 'name="email"');
      if (!form) throw new Error('commcare_invite_web_user: could not locate the invite form');
      const params = new URLSearchParams();
      for (const [k, v] of formFields(form)) params.set(k, v);
      params.set('email', args.email);
      params.set('role', roleValue);
      const csrf = csrfFromHtml(inviteHtml) ?? (await this.csrfFromCookies(request)) ?? '';
      params.set('csrfmiddlewaretoken', csrf);

      const res = await request.post(inviteUrl, {
        data: params.toString(),
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'X-CSRFToken': csrf,
          Referer: inviteUrl,
        },
        maxRedirects: 0,
      });
      // HQ's SUCCESS answer is a 302 to this domain's users list (ace#2769);
      // accept exactly that and let the read-back below prove the write.
      CommCareBackend.assertRedirectIsSuccess(res, 'commcare_invite_web_user', base, [
        `${usersBase}/`,
      ]);

      if (res.status() === 200) {
        // The form re-rendered. HQ's validator rejects an email that is already
        // a web user or already invited — that error IS the idempotency signal
        // (attempt the transition, treat the conflict as the skip).
        const html = await res.text();
        if (/already (a member|in this project)|already been invited|already has a pending/i.test(html)) {
          return {
            status: 'already-member' as const,
            role: wantedRole,
            detail: 'HQ rejected the invite as a duplicate — already a member or already invited',
          };
        }
        throw new Error(
          `commcare_invite_web_user: invite form re-rendered without redirect (not saved). ` +
            `First 300 chars: ${html.slice(0, 300)}`,
        );
      }

      // Prove it rather than trusting the 302.
      const after = await readback();
      if (!after.pendingInvite && !after.webUser) {
        throw new Error(
          `commcare_invite_web_user: POST returned ${res.status()} but neither a pending ` +
            `invitation nor an accepted membership for ${args.email} is readable back on ${args.domain}.`,
        );
      }
      return {
        status: 'invited' as const,
        role: wantedRole,
        detail: after.pendingInvite ? 'pending invitation confirmed' : 'accepted membership confirmed',
      };
    });
  }

  async listUsers(args: ListUsersArgs): Promise<{ users: CommCareUser[]; total: number }> {
    return this.runWithSessionRetry(async (request) => {
      const params = new URLSearchParams();
      if (args.limit !== undefined) params.set('limit', String(args.limit));
      if (args.offset !== undefined) params.set('offset', String(args.offset));
      if (args.group) params.set('group', args.group);
      const qs = params.toString() ? `?${params.toString()}` : '';
      const path = `/a/${encodeURIComponent(args.domain)}/api/v0.5/user/${qs}`;
      const res = await request.get(`${this.opts.baseUrl}${path}`, {
        maxRedirects: 0,
        headers: { Authorization: this.apiKeyAuthHeader('commcare_list_users') },
      });
      if (res.status() !== 200) {
        throw new Error(`commcare_list_users GET ${path} returned ${res.status()}: ${(await res.text()).slice(0, 300)}`);
      }
      const parsed = JSON.parse(await res.text()) as { objects?: any[]; meta?: { total_count?: number } };
      const users = (parsed.objects ?? []).map((u) => ({
        id: u.id ?? u._id ?? '',
        username: u.username ?? '',
        first_name: u.first_name,
        last_name: u.last_name,
        email: u.email,
        phone_numbers: u.phone_numbers,
        groups: u.groups,
        user_data: u.user_data ?? {},
      }));
      return { users, total: parsed.meta?.total_count ?? users.length };
    });
  }

  /**
   * Fetch one mobile worker by id. GET /a/<domain>/api/v0.5/user/<id>/.
   */
  async getUser(args: GetUserArgs): Promise<{ user: CommCareUser }> {
    return this.runWithSessionRetry(async (request) => {
      const path = `/a/${encodeURIComponent(args.domain)}/api/v0.5/user/${encodeURIComponent(args.user_id)}/`;
      const res = await request.get(`${this.opts.baseUrl}${path}`, {
        maxRedirects: 0,
        headers: { Authorization: this.apiKeyAuthHeader('commcare_get_user') },
      });
      if (res.status() !== 200) {
        throw new Error(`commcare_get_user GET ${path} returned ${res.status()}: ${(await res.text()).slice(0, 300)}`);
      }
      const u = JSON.parse(await res.text()) as any;
      return {
        user: {
          id: u.id ?? u._id ?? args.user_id,
          username: u.username ?? '',
          first_name: u.first_name,
          last_name: u.last_name,
          email: u.email,
          phone_numbers: u.phone_numbers,
          groups: u.groups,
          user_data: u.user_data ?? {},
        },
      };
    });
  }

  /**
   * Set a single user_data field on a mobile worker via PUT
   * /a/<domain>/api/v0.5/user/<id>/ (v0_5 CommCareUserResource has PUT but
   * not PATCH). To clear a field, pass value=null.
   *
   * SET sends ONLY `{user_data: {[field_slug]: value}}`. HQ merges a partial
   * user_data and keeps every other key, and it 500s when the whole dict is
   * echoed back, because a Connect-provisioned worker carries
   * `commcare_profile: ""` (ace#3035, live probe on connect-ace-prod
   * 2026-10-16: full echo -> 500, echo minus commcare_profile -> 200,
   * minimal partial -> 200 with every other key still present on GET).
   *
   * CLEAR still has to send the dict without the key (a partial PUT cannot
   * express a removal), so it GETs, strips HQ's `commcare_*` system keys
   * (`stripHqSystemUserData`) and drops the field. Whether HQ's merge lets
   * that removal land is NOT verified live, which is exactly why both paths
   * re-GET and throw unless the field reads back as intended.
   */
  async updateUserField(args: UpdateUserFieldArgs): Promise<{ user_id: string; field_slug: string; value: string | null }> {
    return this.runWithSessionRetry(async (request) => {
      const path = `/a/${encodeURIComponent(args.domain)}/api/v0.5/user/${encodeURIComponent(args.user_id)}/`;
      let userData: Record<string, unknown>;
      if (args.value === null) {
        const { user } = await this.getUser({ domain: args.domain, user_id: args.user_id });
        userData = stripHqSystemUserData(user.user_data ?? {});
        delete userData[args.field_slug];
      } else {
        userData = { [args.field_slug]: args.value };
      }
      const res = await request.fetch(`${this.opts.baseUrl}${path}`, {
        method: 'PUT',
        data: JSON.stringify({ user_data: userData }),
        headers: {
          'Content-Type': 'application/json',
          Authorization: this.apiKeyAuthHeader('commcare_update_user_field'),
        },
        maxRedirects: 0,
      });
      if (res.status() !== 200 && res.status() !== 202 && res.status() !== 204) {
        throw new Error(
          `commcare_update_user_field PUT ${path} returned ${res.status()}: ${(await res.text()).slice(0, 300)}`,
        );
      }
      const { user: after } = await this.getUser({ domain: args.domain, user_id: args.user_id });
      const got = (after.user_data ?? {})[args.field_slug];
      const cleared = got === undefined || got === null || got === '';
      if (args.value === null ? !cleared : got !== args.value) {
        throw new Error(
          `commcare_update_user_field: read-back disagrees: wanted ${args.field_slug}=${args.value === null ? '(cleared)' : JSON.stringify(args.value)}, ` +
            `HQ reports ${got === undefined ? '(absent)' : JSON.stringify(got)}. The PUT returned ${res.status()}.` +
            (args.value === null ? ' HQ may merge user_data on PUT, so a removal by omission may not land (ace#3035).' : ''),
        );
      }
      return { user_id: args.user_id, field_slug: args.field_slug, value: args.value };
    });
  }

  /**
   * Read the project space's Organization Levels (LocationType).
   * GET /a/<domain>/api/v0.5/location_type/ — the only API HQ offers for levels,
   * and read-only. Needs the space's LOCATIONS + API_ACCESS privileges and the
   * key owner's Edit Locations + Access APIs permissions; two of those four give
   * an identical bodyless 403, so the error names all of them.
   */
  async listLocationTypes(args: ListLocationTypesArgs): Promise<{ levels: HqLocationTypeRow[]; total: number }> {
    return this.runWithSessionRetry(async (request) => {
      const path = `/a/${encodeURIComponent(args.domain)}/api/v0.5/location_type/`;
      const objects = await this.listAllTastypie<any>(request, path, 'commcare_list_location_types').catch((e: Error) => {
        if (/returned 40[13]/.test(e.message)) {
          throw new Error(
            `${e.message} — HQ answers levels with a bare 401/403 for ANY of: the space lacks the LOCATIONS privilege, ` +
              `lacks API_ACCESS, or the API key's owner lacks Edit Locations or Access APIs. They cannot be told apart from the answer.`,
          );
        }
        throw e;
      });
      const rows: ApiLevel[] = objects.map((o) => ({
        id: o.id,
        name: o.name,
        code: o.code,
        parent: o.parent || null,
        shares_cases: o.shares_cases === true,
        view_descendants: o.view_descendants === true,
      }));
      const levels = rows.map((r) => ({
        id: String(r.id),
        name: r.name,
        code: r.code,
        parent_code: apiParentCode(r, rows),
        shares_cases: r.shares_cases,
        view_descendants: r.view_descendants,
        administrative: objects.find((o) => o.id === r.id)?.administrative === true,
      }));
      return { levels, total: levels.length };
    });
  }

  /**
   * Create / amend Organization Levels by posting the page's own form.
   *
   * HQ's POST (`LocationTypesView.post`) is a FULL REPLACE: a level missing
   * from the payload is deleted. So this reads the levels the page currently
   * renders, lets `planLevelsPayload` add/amend by `code` while round-tripping
   * every other level verbatim, posts that, and then PROVES the result with a
   * fresh REST read (a 200 is the form re-rendering with an error banner; a 302
   * is only "no exception"). Needs domain-admin on the space.
   *
   * Live-validated: NOT YET (2026-10-14) — contract read from HQ source
   * (`locations/views.py::LocationTypesView`, `static/locations/js/location_types.js`).
   * The read-back is what makes an unvalidated first run safe: a wrong payload
   * is reported, not assumed to have worked.
   */
  async setLocationTypes(args: SetLocationTypesArgs): Promise<SetLocationTypesResult> {
    return this.runWithSessionRetry(async (request) => {
      const path = `/a/${encodeURIComponent(args.domain)}/settings/locations/location_types/`;
      const getRes = await request.get(`${this.opts.baseUrl}${path}`, { maxRedirects: 0 });
      if (getRes.status() === 302) {
        const location = getRes.headers()['location'] || '';
        if (/\/login\/?(\?|$)/.test(location)) throw new SessionExpiredError();
        throw new Error(
          `commcare_set_location_types: ${path} redirected to ${location} — ace@ needs domain-admin on ${args.domain}, and the space needs the LOCATIONS privilege.`,
        );
      }
      if (getRes.status() !== 200) {
        throw new Error(`commcare_set_location_types GET ${path} returned ${getRes.status()}: ${(await getRes.text()).slice(0, 300)}`);
      }
      const html = await getRes.text();
      const existing = initialPageData(html, 'location_types');
      if (!Array.isArray(existing)) {
        throw new Error(
          'commcare_set_location_types: could not read `location_types` from the Organization Levels page — refusing to post a replace without knowing what exists.',
        );
      }
      const plan = planLevelsPayload(existing as PageLevel[], args.levels);
      if (args.dry_run) {
        return { dry_run: true as const, ...summarisePlan(plan), problems: [] as string[] };
      }
      const csrf = csrfFromHtml(html) ?? (await this.csrfFromCookies(request));
      const params = new URLSearchParams();
      params.set('csrfmiddlewaretoken', csrf ?? '');
      params.set('json', JSON.stringify(plan.payload));
      const post = await request.post(`${this.opts.baseUrl}${path}`, {
        data: params.toString(),
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'X-CSRFToken': csrf ?? '',
          Referer: `${this.opts.baseUrl}${path}`,
        },
        maxRedirects: 0,
      });
      if (post.status() === 302) {
        const location = post.headers()['location'] || '';
        if (/\/login\/?(\?|$)/.test(location)) throw new SessionExpiredError();
      } else if (post.status() === 200) {
        const body = await post.text();
        const banner = [...body.matchAll(/alert[^>]*>\s*(?:<[^>]+>\s*)*([^<]{8,300})</g)].map((m) => m[1].trim()).slice(0, 3);
        throw new Error(
          `commcare_set_location_types: HQ re-rendered the levels page instead of saving` +
            (banner.length ? ` — ${banner.join(' | ')}` : ' (no banner found)') +
            `. Nothing was changed that the form's own check refused; run commcare_list_location_types to see the current state.`,
        );
      } else {
        throw new Error(`commcare_set_location_types POST ${path} returned ${post.status()}: ${(await post.text()).slice(0, 300)}`);
      }
      const { levels } = await this.listLocationTypes({ domain: args.domain });
      const problems = classifyLevelReadback(
        args.levels,
        levels.map((l) => ({
          id: l.id,
          name: l.name,
          code: l.code,
          parent: l.parent_code ? `/${levels.find((x) => x.code === l.parent_code)?.id}/` : null,
          shares_cases: l.shares_cases,
          view_descendants: l.view_descendants,
        })),
      );
      return { dry_run: false as const, ...summarisePlan(plan), problems };
    });
  }

  /**
   * Read places on the space. GET /a/<domain>/api/v0.6/location/ (active only —
   * archived places are invisible here, which matters for site-code reuse).
   * Optional filters: location_type_code, parent_location_id.
   */
  async listLocations(args: ListLocationsArgs): Promise<{ locations: HqLocationRow[]; total: number }> {
    return this.runWithSessionRetry(async (request) => {
      const path = `/a/${encodeURIComponent(args.domain)}/api/v0.6/location/`;
      const qs = new URLSearchParams();
      if (args.location_type_code) qs.set('location_type_code', args.location_type_code);
      if (args.parent_location_id) qs.set('parent_location_id', args.parent_location_id);
      const objects = await this.listAllTastypie<any>(request, path, 'commcare_list_locations', qs.toString());
      const locations = objects.map((o) => ({
        location_id: o.location_id,
        name: o.name,
        site_code: o.site_code,
        location_type_code: o.location_type_code,
        parent_location_id: o.parent_location_id || null,
      }));
      return { locations, total: locations.length };
    });
  }

  /**
   * Assign a mobile worker to places. PUT /a/<domain>/api/v0.5/user/<id>/ with
   * `primary_location` + `locations` TOGETHER (HQ refuses one without the other;
   * `locations` must contain the primary). Proves the write with a fresh GET.
   * The existing commcare_update_user_field leaves these untouched — HQ treats
   * an omitted pair as a no-op — so the two compose.
   */
  async assignUserLocations(args: AssignUserLocationsArgs): Promise<{ user_id: string; primary_location: string; locations: string[] }> {
    return this.runWithSessionRetry(async (request) => {
      const want = buildLocationAssignment(args.primary_location_id, args.location_ids);
      const path = `/a/${encodeURIComponent(args.domain)}/api/v0.5/user/${encodeURIComponent(args.user_id)}/`;
      const res = await request.fetch(`${this.opts.baseUrl}${path}`, {
        method: 'PUT',
        data: JSON.stringify(want),
        headers: {
          'Content-Type': 'application/json',
          Authorization: this.apiKeyAuthHeader('commcare_assign_user_locations'),
        },
        maxRedirects: 0,
      });
      if (res.status() !== 200 && res.status() !== 202 && res.status() !== 204) {
        throw new Error(
          `commcare_assign_user_locations PUT ${path} returned ${res.status()}: ${(await res.text()).slice(0, 300)}`,
        );
      }
      const back = await request.get(`${this.opts.baseUrl}${path}`, {
        maxRedirects: 0,
        headers: { Authorization: this.apiKeyAuthHeader('commcare_assign_user_locations') },
      });
      const u = JSON.parse(await back.text()) as { primary_location?: string; locations?: string[] };
      const gotPrimary = u.primary_location ?? '';
      const gotAll = [...(u.locations ?? [])].sort();
      if (gotPrimary !== want.primary_location || JSON.stringify(gotAll) !== JSON.stringify([...want.locations].sort())) {
        throw new Error(
          `commcare_assign_user_locations: read-back disagrees — wanted primary ${want.primary_location} + [${want.locations.join(', ')}], ` +
            `HQ reports primary ${gotPrimary || 'none'} + [${gotAll.join(', ')}]. The PUT returned ${res.status()}.`,
        );
      }
      return { user_id: args.user_id, primary_location: gotPrimary, locations: gotAll };
    });
  }

  /**
   * List domain Connection settings (motech). POST
   * /a/<domain>/motech/conn/ with `action=paginate&page=N&limit=Y` —
   * the CRUD paginated view returns JSON with `paginatedList: [{itemData}]`.
   *
   * Gated by privileges.DATA_FORWARDING (Pro Edition). 404s if not enabled.
   *
   * Verified against /tmp/ace-refs/hq/corehq/motech/views.py:185-269
   * (ConnectionSettingsListView + CRUDPaginatedViewMixin).
   */
  async listConnections(args: ListConnectionsArgs): Promise<{ connections: Connection[]; total: number }> {
    return this.runWithSessionRetry(async (request) => {
      const path = `/a/${encodeURIComponent(args.domain)}/motech/conn/`;
      const csrf = await this.csrfFromCookies(request);
      const params = new URLSearchParams({
        action: 'paginate',
        page: '1',
        limit: String(args.limit ?? 100),
      });
      const res = await request.post(`${this.opts.baseUrl}${path}`, {
        data: params.toString(),
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'X-CSRFToken': csrf ?? '',
          'X-Requested-With': 'XMLHttpRequest',
          Referer: `${this.opts.baseUrl}${path}`,
        },
        maxRedirects: 0,
      });
      if (res.status() === 404) {
        throw new Error(
          `commcare_list_connections: 404 — domain ${args.domain} does not have DATA_FORWARDING privilege (Pro Edition required).`,
        );
      }
      if (res.status() === 302) {
        CommCareBackend.assertNotLoginRedirect(res, `commcare_list_connections POST ${path}`);
      }
      if (res.status() !== 200) {
        throw new Error(`commcare_list_connections POST ${path} returned ${res.status()}: ${(await res.text()).slice(0, 300)}`);
      }
      const body = JSON.parse(await res.text()) as { paginatedList?: Array<{ itemData?: any }>; total?: number };
      const connections = (body.paginatedList ?? []).map((row) => {
        const d = row.itemData ?? {};
        return {
          id: Number(d.id),
          name: String(d.name ?? ''),
          url: String(d.url ?? ''),
          notify_addresses: String(d.notifyAddresses ?? ''),
          used_by: String(d.usedBy ?? ''),
          edit_url: String(d.editUrl ?? ''),
        };
      });
      return { connections, total: body.total ?? connections.length };
    });
  }

  /**
   * Create a Connection (outbound motech connection settings). POSTs the
   * ConnectionSettingsForm to /a/<domain>/motech/conn/add/.
   * Success redirects to the list view (no new id in Location), so this
   * atom re-lists by name to recover the new id.
   *
   * Same Pro/DATA_FORWARDING gating as list_connections.
   *
   * Verified against /tmp/ace-refs/hq/corehq/motech/views.py:262-301
   * (ConnectionSettingsDetailView) + /tmp/ace-refs/hq/corehq/motech/forms.py:28
   * (ConnectionSettingsForm.Meta.fields).
   */
  async createConnection(args: CreateConnectionArgs): Promise<{ id: number; name: string }> {
    return this.runWithSessionRetry(async (request) => {
      const addPath = `/a/${encodeURIComponent(args.domain)}/motech/conn/add/`;
      // Seed CSRF
      const refreshRes = await request.get(`${this.opts.baseUrl}${addPath}`, { maxRedirects: 0 });
      if (refreshRes.status() === 404) {
        throw new Error(`commcare_create_connection: 404 — domain ${args.domain} does not have DATA_FORWARDING privilege.`);
      }
      if (refreshRes.status() === 302) {
        CommCareBackend.assertNotLoginRedirect(refreshRes, `commcare_create_connection GET ${addPath}`);
      }
      const csrf = await this.csrfFromCookies(request);
      const params = new URLSearchParams();
      params.set('csrfmiddlewaretoken', csrf ?? '');
      params.set('name', args.name);
      params.set('url', args.url);
      params.set('auth_type', args.auth_type ?? 'none');
      if (args.username) params.set('username', args.username);
      if (args.plaintext_password) params.set('plaintext_password', args.plaintext_password);
      if (args.client_id) params.set('client_id', args.client_id);
      if (args.plaintext_client_secret) params.set('plaintext_client_secret', args.plaintext_client_secret);
      if (args.token_url) params.set('token_url', args.token_url);
      params.set('notify_addresses_str', args.notify_addresses_str ?? '');
      if (args.skip_cert_verify) params.set('skip_cert_verify', 'on');
      params.set('plaintext_custom_headers', args.plaintext_custom_headers ?? '{}');
      const res = await request.post(`${this.opts.baseUrl}${addPath}`, {
        data: params.toString(),
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'X-CSRFToken': csrf ?? '',
          Referer: `${this.opts.baseUrl}${addPath}`,
        },
        maxRedirects: 0,
      });
      if (res.status() === 302) {
        // Could be login redirect or success (success → list view)
        const location = res.headers()['location'] || '';
        if (/\/login\/?(\?|$)/.test(location)) {
          throw new SessionExpiredError();
        }
        // Success — look up the new connection by name to find its id.
      } else if (res.status() === 200) {
        // Form re-render = validation failed
        const html = await res.text();
        const errors = parseFormErrors(html);
        throw new Error(
          errors.length
            ? `commcare_create_connection: form re-render — validation failed: ${errors.join(' | ')}`
            : `commcare_create_connection: form re-render — validation failed (no errorlist found). First 400 chars: ${html.slice(0, 400)}`,
        );
      } else {
        throw new Error(`commcare_create_connection POST ${addPath} returned ${res.status()}: ${(await res.text()).slice(0, 300)}`);
      }
      // Re-list to find the new connection's id by name.
      const list = await this.listConnections({ domain: args.domain });
      const match = list.connections.filter((c) => c.name === args.name);
      if (match.length === 0) {
        throw new Error(
          `commcare_create_connection: created connection but could not find it by name "${args.name}" on subsequent list. Names visible: ${list.connections.map((c) => c.name).join(', ')}`,
        );
      }
      // Take the highest id if multiple match (newest)
      const newest = match.sort((a, b) => b.id - a.id)[0];
      return { id: newest.id, name: newest.name };
    });
  }

  /**
   * List named UCR expressions / filters on a domain. POST
   * /a/<domain>/data/ucr_expressions/ with `action=paginate` via the
   * CRUDPaginatedView (same pattern as Connections + Inbound APIs).
   * Returns each expression's id, name, expression_type, description,
   * and parsed definition JSON.
   *
   * Auth: session via BaseProjectDataView (domain admin / edit_apps).
   *
   * Verified against
   * /tmp/ace-refs/hq/corehq/apps/userreports/views.py:1882-1965 +
   * /tmp/ace-refs/hq/corehq/apps/data_interfaces/urls.py:68.
   */
  async listUcrExpressions(args: ListUcrExpressionsArgs): Promise<{ expressions: UcrExpression[]; total: number }> {
    return this.runWithSessionRetry(async (request) => {
      const path = `/a/${encodeURIComponent(args.domain)}/data/ucr_expressions/`;
      const csrf = await this.csrfFromCookies(request);
      const params = new URLSearchParams({ action: 'paginate', page: '1', limit: String(args.limit ?? 100) });
      const res = await request.post(`${this.opts.baseUrl}${path}`, {
        data: params.toString(),
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'X-CSRFToken': csrf ?? '',
          'X-Requested-With': 'XMLHttpRequest',
          Referer: `${this.opts.baseUrl}${path}`,
        },
        maxRedirects: 0,
      });
      if (res.status() !== 200) {
        throw new Error(`commcare_list_ucr_expressions POST ${path} returned ${res.status()}: ${(await res.text()).slice(0, 300)}`);
      }
      const body = JSON.parse(await res.text()) as { paginatedList?: Array<{ itemData?: any }>; total?: number };
      const expressions = (body.paginatedList ?? []).map((row) => {
        const d = row.itemData ?? {};
        let parsedDef: Record<string, unknown> | null = null;
        try {
          parsedDef = d.definition ? JSON.parse(d.definition) : null;
        } catch { /* malformed JSON; leave null */ }
        return {
          id: Number(d.id),
          name: String(d.name ?? ''),
          expression_type: (d.type ?? 'named_expression') as UcrExpressionType,
          description: String(d.description ?? ''),
          definition: parsedDef,
        };
      });
      return { expressions, total: body.total ?? expressions.length };
    });
  }

  /**
   * Create a named UCR expression / filter on a domain. POSTs the
   * UCRExpressionForm to /a/<domain>/data/ucr_expressions/ via
   * `action=create`. Returns the new expression's id.
   *
   * Required fields per
   * /tmp/ace-refs/hq/corehq/apps/userreports/forms.py:11 :
   *   - name (CharField)
   *   - expression_type ("named_expression" | "named_filter")
   *   - definition (JSONField — serialized as JSON-encoded string)
   *
   * IntegrityError on duplicate name in domain surfaces as an explicit error.
   */
  async createUcrExpression(args: CreateUcrExpressionArgs): Promise<{ id: number; name: string }> {
    return this.runWithSessionRetry(async (request) => {
      const path = `/a/${encodeURIComponent(args.domain)}/data/ucr_expressions/`;
      const csrf = await this.csrfFromCookies(request);
      const params = new URLSearchParams();
      params.set('action', 'create');
      params.set('csrfmiddlewaretoken', csrf ?? '');
      params.set('name', args.name);
      params.set('expression_type', args.expression_type);
      params.set('description', args.description ?? '');
      params.set('definition', JSON.stringify(args.definition));
      const res = await request.post(`${this.opts.baseUrl}${path}`, {
        data: params.toString(),
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'X-CSRFToken': csrf ?? '',
          'X-Requested-With': 'XMLHttpRequest',
          Referer: `${this.opts.baseUrl}${path}`,
        },
        maxRedirects: 0,
      });
      if (res.status() !== 200) {
        throw new Error(`commcare_create_ucr_expression POST ${path} returned ${res.status()}: ${(await res.text()).slice(0, 300)}`);
      }
      // CRUDPaginatedViewMixin wraps the create response as
      //   {newItem: {itemData: {...}, template: ...}}
      // (See `paginate_crud_response` in corehq.apps.hqwebapp.views.)
      const body = JSON.parse(await res.text()) as {
        newItem?: { itemData?: any; error?: string };
        itemData?: any;
        error?: string;
        form?: any;
      };
      const itemData = body.newItem?.itemData ?? body.itemData;
      const errorMsg = body.newItem?.error ?? body.error;
      if (errorMsg) {
        // get_create_item_data returns {error: "..."} on IntegrityError
        throw new Error(`commcare_create_ucr_expression: ${errorMsg}`);
      }
      if (itemData?.id) {
        return { id: Number(itemData.id), name: String(itemData.name ?? args.name) };
      }
      if (body.form) {
        throw new Error(
          `commcare_create_ucr_expression: form validation failed. Server response: ${JSON.stringify(body).slice(0, 400)}`,
        );
      }
      // Fallback: list and find
      const list = await this.listUcrExpressions({ domain: args.domain });
      const match = list.expressions.find((e) => e.name === args.name);
      if (!match) {
        throw new Error(
          `commcare_create_ucr_expression: created but could not find "${args.name}" on subsequent list. Names visible: ${list.expressions.map((e) => e.name).join(', ')}`,
        );
      }
      return { id: match.id, name: match.name };
    });
  }

  /**
   * Pull a linked copy of an app from an upstream domain into a downstream
   * domain. POSTs the CopyApplicationForm to /a/<upstream_domain>/apps/copy_app/
   * (view: corehq.apps.app_manager.views.apps.copy_app). Reverse-engineered
   * from CommCare HQ's own source (dimagi/commcare-hq) since this was a
   * documented atom gap — MODEL_APP is deliberately NOT handled by the
   * generic linked_domain update_linked_model RMI (confirmed by reading
   * corehq/apps/linked_domain/updates.py's update_fn dispatch table), so
   * app-copying uses this separate, dedicated app_manager mechanism instead.
   *
   * Form fields: `app` (source app_id), `domain` (target domain), `name`,
   * `linked` (checkbox — 'on' for a live linked copy), `build_id` (optional,
   * specific source version). Response is an HttpResponseRedirect on success
   * (not JSON) — same convention as createConnection: treat any non-login
   * 302 as success and re-list the target domain's apps by name to recover
   * the new app's id, since the redirect Location isn't a reliably parseable
   * contract across HQ versions.
   *
   * LIVE-VALIDATED 2026-09-01 on `connect-ace-prod` for the SAME-DOMAIN,
   * `linked: false` case: two copies (a Learn and a Deliver app), both then
   * built and released. That configuration is HQ's plain "Copy Application"
   * and is the non-destructive way to mint a fresh `cc_app_id` — see the atom
   * description in mcp/connect-server.ts for why it is preferred over
   * delete + re-upload. The `linked: true` cross-domain path (Connect
   * Interviews) is still unproven; probe that separately.
   *
   * If the request shape is ever wrong, expect either a 200 (form re-render,
   * surfaced as an error with the HTML) or a redirect to an error page that
   * won't contain the new app.
   *
   * TIMEOUT SEMANTICS, learned the hard way: the `listApps` recovery below is
   * a SECOND request; on the old v0.4 resource it regularly exceeded the 30s
   * Playwright timeout (it is a brief view since ace#3131, but any failure
   * there still lands AFTER the copy). The caller then sees a timeout for a
   * copy that ALREADY SUCCEEDED. A blind retry creates a second app with the
   * same name and breaks the name-based id recovery for both. Callers must
   * re-list before retrying.
   */
  async createLinkedAppCopy(args: CreateLinkedAppCopyArgs): Promise<{ id: string; name: string }> {
    return this.runWithSessionRetry(async (request) => {
      const path = `/a/${encodeURIComponent(args.upstream_domain)}/apps/copy_app/`;
      const csrf = await this.csrfFromCookies(request);
      const params = new URLSearchParams();
      params.set('csrfmiddlewaretoken', csrf ?? '');
      params.set('app', args.upstream_app_id);
      params.set('domain', args.downstream_domain);
      params.set('name', args.name);
      if (args.linked !== false) params.set('linked', 'on');
      if (args.build_id) params.set('build_id', args.build_id);
      const res = await request.post(`${this.opts.baseUrl}${path}`, {
        data: params.toString(),
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'X-CSRFToken': csrf ?? '',
          Referer: `${this.opts.baseUrl}${path}`,
        },
        maxRedirects: 0,
      });
      let fromRedirect: string | null = null;
      if (res.status() === 302) {
        const location = res.headers()['location'] || '';
        if (/\/login\/?(\?|$)/.test(location)) {
          throw new SessionExpiredError();
        }
        fromRedirect = newAppIdFromCopyRedirect(location, args.downstream_domain, args.upstream_app_id);
      } else if (res.status() === 200) {
        const html = await res.text();
        const errors = parseFormErrors(html);
        throw new Error(
          errors.length
            ? `commcare_linked_app_copy: form re-render — validation failed: ${errors.join(' | ')}`
            : `commcare_linked_app_copy: form re-render — validation failed (no errorlist found). First 400 chars: ${html.slice(0, 400)}`,
        );
      } else {
        throw new Error(
          `commcare_linked_app_copy POST ${path} returned ${res.status()}: ${(await res.text()).slice(0, 300)}`,
        );
      }
      // The redirect names the new app (HQ `_copy_app_helper` →
      // `back_to_main(app_copy.domain, app_copy._id)`). Prefer it: the re-list
      // below goes through HQ's REST API, which a project space without an
      // API-enabled plan answers with 401 — every space clone-to-new-workspace
      // creates is one, so the old path reported failure after every
      // successful copy (ace#2551).
      if (fromRedirect) return { id: fromRedirect, name: args.name };
      // Re-list the downstream domain's apps to find the new one by name.
      const list = await this.listApps({ domain: args.downstream_domain });
      const match = list.apps.filter((a) => a.name === args.name);
      if (match.length === 0) {
        throw new Error(
          `commcare_linked_app_copy: created but could not find app named "${args.name}" in ${args.downstream_domain}. Names visible: ${list.apps.map((a) => a.name).join(', ')}`,
        );
      }
      const newest = match[match.length - 1];
      return { id: newest.id, name: newest.name };
    });
  }

  /**
   * List Conditional Alerts on a domain. GET
   * /a/<domain>/messaging/conditional/?action=list_conditional_alerts&page=N&limit=Y.
   *
   * The ConditionalAlertListView has a dedicated AJAX list endpoint
   * (verified against /tmp/ace-refs/hq/corehq/messaging/scheduling/views.py
   * :653-665 `get_conditional_alerts_ajax_response`) that returns JSON
   * `{rules: [{id, name, case_type, active, editable, ...}], total: N}`.
   *
   * Gated by REMINDERS_FRAMEWORK (Standard+ subscription).
   *
   * NB: `active` here is the rule's schedule's active flag (not the
   * rule.active flag). The list view's docstring explains:
   *   "Therefore rule processing occurs unconditionally every time a
   *    rule is saved." For verifier purposes treat any rule whose
   *    schedule is active as "live."
   *
   * The CREATE counterpart is deferred — see notes in
   * docs/connect-interviews/v1-acceptance.md.
   */
  async listConditionalAlerts(args: ListConditionalAlertsArgs): Promise<{ alerts: ConditionalAlert[]; total: number }> {
    return this.runWithSessionRetry(async (request) => {
      const params = new URLSearchParams({
        action: 'list_conditional_alerts',
        page: '1',
        limit: String(args.limit ?? 100),
      });
      if (args.query) params.set('query', args.query);
      const path = `/a/${encodeURIComponent(args.domain)}/messaging/conditional/?${params.toString()}`;
      const res = await request.get(`${this.opts.baseUrl}${path}`, {
        maxRedirects: 0,
        headers: {
          'X-Requested-With': 'XMLHttpRequest',
          Accept: 'application/json',
        },
      });
      if (res.status() === 302) {
        CommCareBackend.assertNotLoginRedirect(res, `commcare_list_conditional_alerts GET ${path}`);
      }
      if (res.status() === 404) {
        throw new Error(
          `commcare_list_conditional_alerts: 404 — domain ${args.domain} lacks REMINDERS_FRAMEWORK privilege (Standard+).`,
        );
      }
      if (res.status() !== 200) {
        throw new Error(`commcare_list_conditional_alerts GET ${path} returned ${res.status()}: ${(await res.text()).slice(0, 300)}`);
      }
      const body = JSON.parse(await res.text()) as { rules?: any[]; total?: number };
      const alerts = (body.rules ?? []).map((r) => ({
        id: Number(r.id),
        name: String(r.name ?? ''),
        case_type: String(r.case_type ?? ''),
        active: !!r.active,
        editable: !!r.editable,
        locked_for_editing: !!r.locked_for_editing,
        progress_pct: Number(r.progress_pct ?? 0),
      }));
      return { alerts, total: body.total ?? alerts.length };
    });
  }

  /**
   * Read the current custom-user-data field definition for a domain.
   * GETs /a/<domain>/users/user_data/ and parses the
   * `<div data-name="custom_fields" data-value="<json>">` initial_page_data
   * div — this is HQ's standard "Django → JS" bootstrap mechanism (template
   * tag `initial_page_data` in corehq/apps/hqwebapp/templatetags/
   * hq_shared_tags.py:650).
   *
   * Requires `can_edit_commcare_users` permission (302s to settings/users/
   * without it). Surfaces that as a typed error so callers can pivot.
   *
   * Verified template path: corehq/apps/custom_data_fields/templates/
   * custom_data_fields/custom_data_fields.html lines 21-22.
   */
  async listUserFields(args: ListUserFieldsArgs): Promise<{ fields: CustomUserField[]; profiles: Array<Record<string, unknown>> }> {
    return this.runWithSessionRetry(async (request) => {
      const path = `/a/${encodeURIComponent(args.domain)}/settings/users/user_data/`;
      const res = await request.get(`${this.opts.baseUrl}${path}`, { maxRedirects: 0 });
      if (res.status() === 302) {
        const location = res.headers()['location'] || '';
        if (/\/login\/?(\?|$)/.test(location)) throw new SessionExpiredError();
        if (location.includes('/settings/users/')) {
          throw new Error(
            `commcare_list_user_fields: session redirected to ${location} — the user lacks ` +
              `can_edit_commcare_users permission on ${args.domain}. ` +
              `Verify ace@dimagi-ai.com has admin or "Edit Mobile Workers" role on this domain.`,
          );
        }
        throw new Error(`commcare_list_user_fields GET ${path} redirected to ${location}`);
      }
      if (res.status() !== 200) {
        throw new Error(`commcare_list_user_fields GET ${path} returned ${res.status()}`);
      }
      const html = await res.text();
      const parseInitialPageData = (name: string): unknown => {
        const re = new RegExp(`<div data-name=["']${name}["'] data-value=["']([^"']*)["']`);
        const m = html.match(re);
        if (!m) return null;
        const decoded = m[1]
          .replace(/&quot;/g, '"')
          .replace(/&#x27;/g, "'")
          .replace(/&amp;/g, '&')
          .replace(/&lt;/g, '<')
          .replace(/&gt;/g, '>');
        try { return JSON.parse(decoded); } catch { return null; }
      };
      const fieldsRaw = (parseInitialPageData('custom_fields') ?? []) as any[];
      const profilesRaw = (parseInitialPageData('custom_fields_profiles') ?? []) as any[];
      const fields: CustomUserField[] = fieldsRaw.map((f) => ({
        slug: String(f.slug ?? ''),
        label: f.label,
        is_required: !!f.is_required,
        choices: Array.isArray(f.choices) ? f.choices : [],
        regex: f.regex ?? undefined,
        regex_msg: f.regex_msg ?? undefined,
        required_for: Array.isArray(f.required_for) ? f.required_for : undefined,
        upstream_id: f.upstream_id ?? null,
      }));
      return { fields, profiles: profilesRaw };
    });
  }

  /**
   * Write the full custom-user-data field definition on a domain
   * (DESTRUCTIVE — replaces the existing list). POSTs to
   * /a/<domain>/users/user_data/ via the CustomDataFieldsForm. The form
   * has three hidden inputs that take JSON-encoded payloads:
   *   - data_fields  — the field list (slug, label, is_required, choices, ...)
   *   - profiles     — the profile list (preserved verbatim)
   *   - require_profile — comma-separated user types (we send empty by default)
   * Plus optional `purge_existing` boolean.
   *
   * Auth: same as listUserFields. The form is otherwise JS-rendered, but
   * a direct form POST bypasses the React/Knockout UI — verified by
   * reading apps/custom_data_fields/edit_model.py:491 (post handler
   * calls form.is_valid() then save_custom_fields() without UI involvement).
   *
   * Safety: callers SHOULD `listUserFields` first, merge their additions,
   * then call this with the merged list. Pure-replace semantics are
   * destructive on shared / production domains.
   */
  async setUserFields(args: SetUserFieldsArgs): Promise<{ ok: true; count: number }> {
    return this.runWithSessionRetry(async (request) => {
      const path = `/a/${encodeURIComponent(args.domain)}/settings/users/user_data/`;
      // Seed CSRF + verify permission via GET
      const refreshRes = await request.get(`${this.opts.baseUrl}${path}`, { maxRedirects: 0 });
      if (refreshRes.status() === 302) {
        const location = refreshRes.headers()['location'] || '';
        if (/\/login\/?(\?|$)/.test(location)) throw new SessionExpiredError();
        if (location.includes('/settings/users/')) {
          throw new Error(
            `commcare_set_user_fields: redirected to ${location} — user lacks can_edit_commcare_users on ${args.domain}.`,
          );
        }
      }
      const csrf = await this.csrfFromCookies(request);
      const dataFieldsJson = JSON.stringify(args.fields.map((f) => ({
        slug: f.slug,
        label: f.label ?? f.slug,
        is_required: f.is_required ?? false,
        choices: f.choices ?? [],
        regex: f.regex ?? '',
        regex_msg: f.regex_msg ?? '',
        required_for: f.required_for ?? [],
        upstream_id: f.upstream_id ?? null,
      })));
      const profilesJson = JSON.stringify(args.profiles ?? []);
      const params = new URLSearchParams();
      params.set('csrfmiddlewaretoken', csrf ?? '');
      params.set('data_fields', dataFieldsJson);
      params.set('profiles', profilesJson);
      params.set('require_profile', '');
      if (args.purge_existing) params.set('purge_existing', 'on');
      const res = await request.post(`${this.opts.baseUrl}${path}`, {
        data: params.toString(),
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'X-CSRFToken': csrf ?? '',
          Referer: `${this.opts.baseUrl}${path}`,
        },
        maxRedirects: 0,
      });
      if (res.status() === 302) {
        const location = res.headers()['location'] || '';
        if (/\/login\/?(\?|$)/.test(location)) throw new SessionExpiredError();
        return { ok: true as const, count: args.fields.length };
      }
      if (res.status() === 200) {
        // The post() handler in edit_model.py calls self.get() at the end (success or fail).
        // Distinguish success from validation failure by sniffing for the messages.success.
        const html = await res.text();
        if (/fields saved successfully/i.test(html)) {
          return { ok: true as const, count: args.fields.length };
        }
        if (/Unable to save/i.test(html)) {
          const errors = parseFormErrors(html);
          throw new Error(
            errors.length
              ? `commcare_set_user_fields: form validation failed: ${errors.join(' | ')}`
              : `commcare_set_user_fields: form validation failed (no errorlist found). First 400 chars: ${html.slice(0, 400)}`,
          );
        }
        // Inconclusive — assume success.
        return { ok: true as const, count: args.fields.length };
      }
      throw new Error(`commcare_set_user_fields POST ${path} returned ${res.status()}: ${(await res.text()).slice(0, 300)}`);
    });
  }

  /**
   * List Inbound API configurations on a domain. POST /a/<domain>/motech/
   * inbound/ with `action=paginate` via the CRUDPaginatedView (same
   * pattern as connections). Returns each API's id, name, description,
   * api_url.
   *
   * Pro/DATA_FORWARDING gated.
   * Verified against /tmp/ace-refs/hq/corehq/motech/generic_inbound/views.py:52-110.
   */
  async listInboundApis(args: ListInboundApisArgs): Promise<{ apis: InboundApi[]; total: number }> {
    return this.runWithSessionRetry(async (request) => {
      const path = `/a/${encodeURIComponent(args.domain)}/motech/inbound/`;
      const csrf = await this.csrfFromCookies(request);
      const params = new URLSearchParams({ action: 'paginate', page: '1', limit: String(args.limit ?? 100) });
      const res = await request.post(`${this.opts.baseUrl}${path}`, {
        data: params.toString(),
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'X-CSRFToken': csrf ?? '',
          'X-Requested-With': 'XMLHttpRequest',
          Referer: `${this.opts.baseUrl}${path}`,
        },
        maxRedirects: 0,
      });
      if (res.status() === 404) {
        throw new Error(`commcare_list_inbound_apis: 404 — domain ${args.domain} lacks DATA_FORWARDING privilege.`);
      }
      if (res.status() !== 200) {
        throw new Error(`commcare_list_inbound_apis POST ${path} returned ${res.status()}: ${(await res.text()).slice(0, 300)}`);
      }
      const body = JSON.parse(await res.text()) as { paginatedList?: Array<{ itemData?: any }>; total?: number };
      const apis = (body.paginatedList ?? []).map((row) => {
        const d = row.itemData ?? {};
        return {
          id: Number(d.id),
          name: String(d.name ?? ''),
          description: String(d.description ?? ''),
          api_url: String(d.api_url ?? ''),
          edit_url: String(d.edit_url ?? ''),
        };
      });
      return { apis, total: body.total ?? apis.length };
    });
  }

  /**
   * Create a new Inbound API. POSTs the ConfigurableAPICreateForm to
   * /a/<domain>/motech/inbound/ via CRUDPaginatedViewMixin's `action=create`.
   *
   * Requires `filter_expression` and (optionally) `transform_expression`
   * to refer to existing UCRExpression FKs on the domain — these are
   * pushed via linked_domain from the master domain in the
   * Connect Interviews flow.
   *
   * Returns the new API's id (re-lists by name).
   *
   * Verified against /tmp/ace-refs/hq/corehq/motech/generic_inbound/
   * forms.py:17-50 + views.py:52-110.
   */
  async createInboundApi(args: CreateInboundApiArgs): Promise<{ id: number; name: string }> {
    return this.runWithSessionRetry(async (request) => {
      const path = `/a/${encodeURIComponent(args.domain)}/motech/inbound/`;
      const csrf = await this.csrfFromCookies(request);
      const params = new URLSearchParams();
      params.set('action', 'create');
      params.set('csrfmiddlewaretoken', csrf ?? '');
      params.set('name', args.name);
      params.set('description', args.description ?? '');
      params.set('filter_expression', String(args.filter_expression_id));
      if (args.transform_expression_id) {
        params.set('transform_expression', String(args.transform_expression_id));
      }
      params.set('backend', args.backend ?? 'json');
      const res = await request.post(`${this.opts.baseUrl}${path}`, {
        data: params.toString(),
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'X-CSRFToken': csrf ?? '',
          'X-Requested-With': 'XMLHttpRequest',
          Referer: `${this.opts.baseUrl}${path}`,
        },
        maxRedirects: 0,
      });
      if (res.status() !== 200) {
        throw new Error(
          `commcare_create_inbound_api POST ${path} returned ${res.status()}: ${(await res.text()).slice(0, 400)}`,
        );
      }
      // CRUDPaginatedViewMixin wraps the create response as
      //   {newItem: {itemData: {...}, template: ...}}.
      const body = JSON.parse(await res.text()) as {
        newItem?: { itemData?: any; error?: string };
        itemData?: any;
        form?: any;
        errors?: any;
      };
      const itemData = body.newItem?.itemData ?? body.itemData;
      const errorMsg = body.newItem?.error;
      if (errorMsg) {
        throw new Error(`commcare_create_inbound_api: ${errorMsg}`);
      }
      if (itemData?.id) {
        return { id: Number(itemData.id), name: String(itemData.name ?? args.name) };
      }
      // Validation error case
      if (body.errors || body.form) {
        throw new Error(
          `commcare_create_inbound_api: form validation failed. Server response: ${JSON.stringify(body).slice(0, 400)}`,
        );
      }
      // Fall back to list-and-find
      const list = await this.listInboundApis({ domain: args.domain });
      const match = list.apis.find((a) => a.name === args.name);
      if (!match) {
        throw new Error(
          `commcare_create_inbound_api: created but could not find "${args.name}" by name. Names visible: ${list.apis.map((a) => a.name).join(', ')}`,
        );
      }
      return { id: match.id, name: match.name };
    });
  }

  /**
   * Create a Data-Forwarding Repeater on a domain. POST the GenericRepeaterForm
   * (or BaseExpressionRepeaterForm for *ExpressionRepeater types) to
   * /a/<domain>/motech/forwarding/new/<repeater_type>/.
   *
   * Plain FormRepeater forwards every submission. FormExpressionRepeater
   * applies a UCR filter (`configured_filter`) and emits a UCR-derived
   * payload (`configured_expression`) — the Connect Interviews
   * "OCS User Registration" and "Trigger Bot" repeaters use this variant.
   *
   * Success: 302 to /a/<domain>/motech/forwarding/. Atom does not return
   * the repeater id (the redirect doesn't expose it); caller can list
   * by scraping the forwarding page if needed.
   *
   * Verified against /tmp/ace-refs/hq/corehq/motech/repeaters/views/
   * repeaters.py:99-180 (BaseRepeaterView) + forms.py:21-105 (Generic) +
   * expression/forms.py:20-92 (BaseExpressionRepeaterForm).
   */
  async createRepeater(args: CreateRepeaterArgs): Promise<{ ok: true; name: string }> {
    return this.runWithSessionRetry(async (request) => {
      const addPath = `/a/${encodeURIComponent(args.domain)}/motech/forwarding/new/${args.repeater_type}/`;
      // Seed CSRF
      const refreshRes = await request.get(`${this.opts.baseUrl}${addPath}`, { maxRedirects: 0 });
      if (refreshRes.status() === 404) {
        throw new Error(
          `commcare_create_repeater: 404 — domain ${args.domain} does not have DATA_FORWARDING privilege or repeater_type "${args.repeater_type}" is unknown.`,
        );
      }
      if (refreshRes.status() === 302) {
        CommCareBackend.assertNotLoginRedirect(refreshRes, `commcare_create_repeater GET ${addPath}`);
      }
      const csrf = await this.csrfFromCookies(request);
      const params = new URLSearchParams();
      params.set('csrfmiddlewaretoken', csrf ?? '');
      params.set('connection_settings_id', String(args.connection_settings_id));
      params.set('name', args.name ?? '');
      params.set('request_method', args.request_method ?? 'POST');
      if (args.format) params.set('format', args.format);
      const isExpression = args.repeater_type.endsWith('ExpressionRepeater');
      if (isExpression) {
        // BaseExpressionRepeaterForm fields. configured_filter is required.
        if (!args.configured_filter) {
          throw new Error(
            `commcare_create_repeater: repeater_type ${args.repeater_type} requires configured_filter (UCR filter spec as JSON object).`,
          );
        }
        params.set('configured_filter', JSON.stringify(args.configured_filter));
        if (args.configured_expression) {
          params.set('configured_expression', JSON.stringify(args.configured_expression));
        }
        if (args.url_template) params.set('url_template', args.url_template);
      }
      const res = await request.post(`${this.opts.baseUrl}${addPath}`, {
        data: params.toString(),
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'X-CSRFToken': csrf ?? '',
          Referer: `${this.opts.baseUrl}${addPath}`,
        },
        maxRedirects: 0,
      });
      if (res.status() === 302) {
        const location = res.headers()['location'] || '';
        if (/\/login\/?(\?|$)/.test(location)) throw new SessionExpiredError();
        // Success — redirect to forwarding list
        return { ok: true as const, name: args.name ?? '' };
      }
      if (res.status() === 200) {
        const html = await res.text();
        const errors = parseFormErrors(html);
        throw new Error(
          errors.length
            ? `commcare_create_repeater: form re-render — validation failed: ${errors.join(' | ')}`
            : `commcare_create_repeater: form re-render — validation failed (no errorlist found). First 400 chars: ${html.slice(0, 400)}`,
        );
      }
      throw new Error(`commcare_create_repeater POST ${addPath} returned ${res.status()}: ${(await res.text()).slice(0, 300)}`);
    });
  }

  /**
   * Fetch a single case by id. GET /a/<domain>/api/v0.5/case/<case_id>/?format=json.
   * Auth: API key (RequirePermissionAuthentication(edit_data)).
   *
   * Used by verifier to read commcare-user case state — the
   * session_completion / last_bot_interaction_date / interaction_validation
   * properties get set by OCS-to-HQ custom action posts.
   */
  async getCase(args: GetCaseArgs): Promise<{ case: CommCareCase }> {
    return this.runWithSessionRetry(async (request) => {
      const path = `/a/${encodeURIComponent(args.domain)}/api/v0.5/case/${encodeURIComponent(args.case_id)}/?format=json`;
      const res = await request.get(`${this.opts.baseUrl}${path}`, {
        maxRedirects: 0,
        headers: { Authorization: this.apiKeyAuthHeader('commcare_get_case') },
      });
      if (res.status() === 404) {
        throw new Error(`commcare_get_case: case ${args.case_id} not found in domain ${args.domain}.`);
      }
      if (res.status() !== 200) {
        throw new Error(`commcare_get_case GET ${path} returned ${res.status()}: ${(await res.text()).slice(0, 300)}`);
      }
      const c = JSON.parse(await res.text()) as any;
      return {
        case: {
          case_id: c.case_id ?? c.id ?? args.case_id,
          case_type: c.case_type ?? c.properties?.case_type ?? '',
          case_name: c.case_name ?? c.properties?.case_name ?? '',
          date_opened: c.date_opened ?? c.properties?.date_opened ?? '',
          date_modified: c.date_modified ?? '',
          closed: !!c.closed,
          properties: (c.properties ?? {}) as Record<string, unknown>,
          user_id: c.user_id,
          owner_id: c.owner_id ?? c.properties?.owner_id,
        },
      };
    });
  }

  /**
   * `Authorization` for the Case API v2 atoms: a caller-supplied key (an
   * `hq-key:<name>` reference from commcare_create_api_key, owned by ACE's HQ
   * user) when given, else ACE's configured key.
   */
  private caseApiAuthHeader(label: string, apiKey?: string): string {
    if (!apiKey) return this.apiKeyAuthHeader(label);
    const u = this.opts.hqUsername;
    if (!u) throw new Error(`${label}: ACE_HQ_USERNAME is not set — an HQ key is sent as <username>:<key>.`);
    return `ApiKey ${u}:${resolveHqKeyRef(apiKey)}`;
  }

  /**
   * Look cases up by external_id. GET /a/<domain>/api/case/v2/ext/<external_id>/
   * once per id — the one Case API v2 read backed by the case DB
   * (`CommCareCase.objects.get_case_by_external_id`, dimagi/commcare-hq
   * corehq/apps/hqcase/views.py `_handle_ext_get`), so it does not lag a
   * write the way the list / bulk-fetch reads (Elasticsearch) do (ace#3386).
   * 404 → missing; anything else non-200 throws.
   */
  async findCasesByExternalId(args: { domain: string; external_ids: string[]; api_key?: string }): Promise<{
    found: FoundCase[];
    missing: string[];
  }> {
    const label = 'commcare_find_cases_by_external_id';
    const auth = this.caseApiAuthHeader(label, args.api_key);
    return this.runWithSessionRetry(async (request) => {
      const found: FoundCase[] = [];
      const missing: string[] = [];
      for (const ext of [...new Set(args.external_ids)]) {
        const path = `/a/${encodeURIComponent(args.domain)}/api/case/v2/ext/${encodeURIComponent(ext)}/`;
        const res = await request.get(`${this.opts.baseUrl}${path}`, { maxRedirects: 0, headers: { Authorization: auth } });
        if (res.status() === 404) {
          missing.push(ext);
          continue;
        }
        if (res.status() !== 200) {
          throw new Error(`${label} GET ${path} returned ${res.status()}: ${(await res.text()).slice(0, 300)}`);
        }
        const c = JSON.parse(await res.text()) as Record<string, unknown>;
        found.push({
          external_id: String(c.external_id ?? ext),
          case_id: String(c.case_id ?? ''),
          case_type: String(c.case_type ?? ''),
          case_name: String(c.case_name ?? ''),
          owner_id: String(c.owner_id ?? ''),
          closed: !!c.closed,
        });
      }
      return { found, missing };
    });
  }

  /**
   * Close cases by case_id over HQ's Case API v2: `POST /a/<domain>/api/case/v2/`
   * with a JSON list of `{create: false, case_id, close: true}` (at most 100 per
   * request; dimagi/commcare-hq corehq/apps/hqcase/api/updates.py
   * `_get_bulk_updates` → `JsonCaseUpdate`, whose `close` becomes the case
   * block's close). HQ refuses the WHOLE request when one id is not a case in
   * the domain ("No case found with ID"), so nothing is half-closed. Closing an
   * already-closed case is a no-op update. Returns the ids HQ reported back.
   */
  async closeCases(args: { domain: string; case_ids: string[]; api_key?: string }): Promise<{
    closed: string[];
    form_ids: string[];
  }> {
    const label = 'commcare_close_cases';
    const ids = [...new Set(args.case_ids.filter(Boolean))];
    if (ids.length === 0) return { closed: [], form_ids: [] };
    const auth = this.caseApiAuthHeader(label, args.api_key);
    const path = `/a/${encodeURIComponent(args.domain)}/api/case/v2/`;
    const closed: string[] = [];
    const form_ids: string[] = [];
    for (let i = 0; i < ids.length; i += CASE_API_V2_MAX_ITEMS) {
      const chunk = ids.slice(i, i + CASE_API_V2_MAX_ITEMS).map((case_id) => ({ create: false, case_id, close: true }));
      const reply = await this.runWithSessionRetry(async (request) => {
        const res = await request.post(`${this.opts.baseUrl}${path}`, {
          data: JSON.stringify(chunk),
          headers: { 'Content-Type': 'application/json', Authorization: auth },
          maxRedirects: 0,
        });
        if (res.status() !== 200 && res.status() !== 201) {
          throw new Error(`${label} POST ${path} returned ${res.status()}: ${(await res.text()).slice(0, 400)}`);
        }
        return JSON.parse(await res.text()) as { form_id?: string; cases?: Array<{ case_id?: string; closed?: boolean }> };
      });
      if (reply.form_id) form_ids.push(reply.form_id);
      const back = new Map((reply.cases ?? []).map((c) => [String(c.case_id ?? ''), c]));
      for (const it of chunk) {
        const c = back.get(it.case_id);
        if (!c || c.closed === false) {
          throw new Error(`${label}: HQ accepted the update but did not report case ${it.case_id} closed — refusing to report it closed.`);
        }
        closed.push(it.case_id);
      }
    }
    return { closed, form_ids };
  }

  /**
   * Seed cases over HQ's Case API v2 (ace#3386). Idempotent by external_id:
   * every case already in HQ is left untouched and reported `existing`; the
   * rest are created with `POST /a/<domain>/api/case/v2/` (a JSON list of
   * `{create: true, case_type, case_name, owner_id, external_id, properties,
   * indices}`, at most 100 per request), parents first so a child's index
   * carries its parent's real case_id. A child whose parent is neither in HQ
   * nor created by this call is `blocked`, never sent.
   */
  async seedCases(args: {
    domain: string;
    cases?: Array<Omit<SeedCase, 'section' | 'properties'> & { section?: string; properties?: Record<string, string> }>;
    seed_plan_path?: string;
    api_key?: string;
    dry_run?: boolean;
  }): Promise<SeedCasesResult> {
    const label = 'commcare_seed_cases';
    if (!!args.cases === !!args.seed_plan_path) {
      throw new Error(`${label}: pass exactly one of \`cases\` or \`seed_plan_path\`.`);
    }
    const plan = args.seed_plan_path
      ? parseTestSeedPlan(fs.readFileSync(args.seed_plan_path, 'utf8'))
      : {
          cases: args.cases!.map((c) => ({ ...c, properties: c.properties ?? {}, section: c.section ?? 'cases' })),
          update_blocks: [],
        };
    if (plan.cases.length === 0) throw new Error(`${label}: the plan has no cases to seed.`);
    const waves = planSeedWaves(plan.cases);
    const inPlan = new Set(plan.cases.map((c) => c.external_id));
    const outsideParents = plan.cases
      .map((c) => c.parent_external_id)
      .filter((p): p is string => !!p && !inPlan.has(p));

    const lookup = await this.findCasesByExternalId({
      domain: args.domain,
      external_ids: [...plan.cases.map((c) => c.external_id), ...outsideParents],
      api_key: args.api_key,
    });
    const known = new Map(lookup.found.map((f) => [f.external_id, { case_id: f.case_id, case_type: f.case_type }]));
    const existing = plan.cases
      .filter((c) => known.has(c.external_id))
      .map((c) => ({ external_id: c.external_id, case_id: known.get(c.external_id)!.case_id }));
    const created: Array<{ external_id: string; case_id: string }> = [];
    const blocked: Array<{ external_id: string; reason: string }> = [];
    const form_ids: string[] = [];
    const blockedIds = new Set<string>();
    const auth = this.caseApiAuthHeader(label, args.api_key);
    const path = `/a/${encodeURIComponent(args.domain)}/api/case/v2/`;

    for (const wave of waves) {
      const items: CaseV2CreateItem[] = [];
      for (const c of wave) {
        if (known.has(c.external_id)) continue;
        if (c.parent_external_id) {
          const parent = known.get(c.parent_external_id);
          if (!parent) {
            blocked.push({
              external_id: c.external_id,
              reason: blockedIds.has(c.parent_external_id)
                ? `parent ${c.parent_external_id} is itself blocked`
                : `parent ${c.parent_external_id} is not in HQ and is not a creation row in the plan`,
            });
            blockedIds.add(c.external_id);
            continue;
          }
          items.push(buildCaseV2Create(c, parent));
        } else items.push(buildCaseV2Create(c));
      }
      if (args.dry_run) {
        // Treat the wave as landed so its children are planned, not blocked.
        for (const it of items) {
          known.set(it.external_id, { case_id: `(dry-run:${it.external_id})`, case_type: it.case_type });
          created.push({ external_id: it.external_id, case_id: `(dry-run:${it.external_id})` });
        }
        continue;
      }
      for (let i = 0; i < items.length; i += CASE_API_V2_MAX_ITEMS) {
        const chunk = items.slice(i, i + CASE_API_V2_MAX_ITEMS);
        const reply = await this.runWithSessionRetry(async (request) => {
          const res = await request.post(`${this.opts.baseUrl}${path}`, {
            data: JSON.stringify(chunk),
            headers: { 'Content-Type': 'application/json', Authorization: auth },
            maxRedirects: 0,
          });
          if (res.status() !== 200 && res.status() !== 201) {
            const already = created.length
              ? ` (created earlier in this call: ${created.map((c) => c.external_id).join(', ')} — a re-run is safe, they will read as existing)`
              : '';
            throw new Error(`${label} POST ${path} returned ${res.status()}: ${(await res.text()).slice(0, 400)}${already}`);
          }
          return JSON.parse(await res.text()) as {
            form_id?: string;
            cases?: Array<{ case_id?: string; external_id?: string }>;
          };
        });
        if (reply.form_id) form_ids.push(reply.form_id);
        const back = new Map((reply.cases ?? []).map((c) => [String(c.external_id ?? ''), c]));
        for (const it of chunk) {
          const c = back.get(it.external_id);
          if (!c?.case_id) {
            throw new Error(`${label}: HQ accepted the create but returned no case for ${it.external_id} — refusing to report it created.`);
          }
          known.set(it.external_id, { case_id: c.case_id, case_type: it.case_type });
          created.push({ external_id: it.external_id, case_id: c.case_id });
        }
      }
    }
    return {
      created,
      existing,
      blocked,
      form_ids,
      update_blocks_not_applied: plan.update_blocks.map(({ section, rows }) => ({ section, rows })),
      dry_run: !!args.dry_run,
    };
  }

  /**
   * Get rows of a lookup table. Tastypie LookupTableItemResource returns
   * every row in the domain (no table filter), so this atom reads ALL pages
   * and client-side filters by `data_type_id`. It must page: the resource
   * has no Meta `limit`, so a bare GET returns only the first 20 rows of the
   * whole domain — a new table's rows land beyond that and read back as
   * `[]` while they are stored (ace#2853).
   *
   * Each row's `fields` is flattened: `{column_name: first_field_value}`
   * (the team's Connect Interviews lookup tables don't use sub-properties
   * or multi-value field_lists).
   *
   * Endpoint: GET /a/<domain>/api/v0.5/lookup_table_item/?limit=0&offset=N
   * Auth: API key (Tastypie default for this resource).
   */
  async getLookupTableRows(args: GetLookupTableRowsArgs): Promise<{ rows: LookupTableRow[] }> {
    return this.runWithSessionRetry(async (request) => {
      const tableId = await this.resolveTableId(args.domain, args.table_id_or_tag);
      return { rows: await this.listTableRows(request, args.domain, tableId, 'commcare_get_lookup_table_rows') };
    });
  }

  private async listTableRows(
    request: APIRequestContext,
    domain: string,
    tableId: string,
    label: string,
  ): Promise<LookupTableRow[]> {
    const path = `/a/${encodeURIComponent(domain)}/api/v0.5/lookup_table_item/`;
    const objects = await this.listAllTastypie<{
      id?: string; data_type_id?: string; fields?: any; item_attributes?: any;
    }>(request, path, label);
    return objects
      .filter((r) => r.data_type_id === tableId)
      .map((r) => {
        const flatFields: Record<string, string> = {};
        for (const [col, container] of Object.entries(r.fields ?? {})) {
          const list = (container as any)?.field_list ?? [];
          flatFields[col] = list[0]?.field_value ?? list[0]?.value ?? '';
        }
        return {
          id: r.id ?? '',
          data_type_id: r.data_type_id ?? tableId,
          fields: flatFields,
          item_attributes: (r.item_attributes ?? {}) as Record<string, string>,
        };
      });
  }

  /**
   * Append rows to a lookup table, one POST per row (the resource has no
   * list POST), then prove every row landed.
   *
   * Endpoint: POST /a/<domain>/api/lookup_table_item/v2/ — the v2 resource
   * (`fixtures/resources/v0_6.py`) is v0.5's with `always_return_data =
   * True`, so the 201 body carries the new row's `id`. The v0.5 URL this
   * atom used to POST to answers 201 with an EMPTY Location header and an
   * EMPTY body (observed live 2026-10-13, ace#2853): the row IS stored but
   * its id is unrecoverable, which is how `row_ids: []` came back as
   * "success". Same body shape on both versions.
   *
   * Fail-loud contract: a 2xx with no id in the body throws, and after the
   * loop the table is re-read (all pages) and every returned id must be in
   * it — so `row_ids.length === rows.length` on every success. Errors name
   * the ids already written, because a blind retry would duplicate them.
   *
   * For Connect Interviews `interview_schedule`, each row is a flat
   * `{cohort_id, previous_interview, next_interview, frequency_days}`
   * map. Empty string values are passed as-is (HQ stores them).
   */
  async appendLookupTableRows(args: AppendLookupTableRowsArgs): Promise<{ row_ids: string[] }> {
    return this.runWithSessionRetry(async (request) => {
      const label = 'commcare_lookup_table_append_rows';
      const tableId = await this.resolveTableId(args.domain, args.table_id_or_tag);
      const path = `/a/${encodeURIComponent(args.domain)}/api/lookup_table_item/v2/`;
      const authHeader = this.apiKeyAuthHeader(label);
      const ids: string[] = [];
      const written = () => (ids.length ? ` Rows already written (do not re-append them): ${JSON.stringify(ids)}.` : '');
      for (const flatRow of args.rows) {
        const fields: Record<string, { field_list: Array<{ field_value: string; properties: Record<string, string> }> }> = {};
        for (const [col, val] of Object.entries(flatRow)) {
          fields[col] = { field_list: [{ field_value: String(val), properties: {} }] };
        }
        const body = {
          data_type_id: tableId,
          fields,
          item_attributes: args.item_attributes ?? {},
        };
        const res = await request.post(`${this.opts.baseUrl}${path}`, {
          data: JSON.stringify(body),
          headers: { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: authHeader },
          maxRedirects: 0,
        });
        if (res.status() === 302) {
          CommCareBackend.assertNotLoginRedirect(res, `${label} POST ${path}`);
        }
        const text = await res.text();
        if (res.status() !== 201 && res.status() !== 200) {
          throw new Error(
            `${label} POST ${path} for row ${JSON.stringify(flatRow)} returned ${res.status()}: ${text.slice(0, 300)}.${written()}`,
          );
        }
        let id: string | undefined;
        try {
          const parsed = JSON.parse(text);
          if (typeof parsed?.id === 'string' && parsed.id) id = parsed.id;
        } catch { /* handled below */ }
        if (!id) {
          throw new Error(
            `${label} POST ${path} for row ${JSON.stringify(flatRow)} returned ${res.status()} but no row id ` +
            `(body: ${JSON.stringify(text.slice(0, 200))}). A 2xx without an id is not proof the row was stored.${written()}`,
          );
        }
        ids.push(id);
      }
      // Read-back: every id HQ handed us must be in the table now.
      const stored = new Set(
        (await this.listTableRows(request, args.domain, tableId, label)).map((r) => r.id),
      );
      const missing = ids.filter((id) => !stored.has(id));
      if (missing.length) {
        throw new Error(
          `${label}: HQ returned ids for ${ids.length} row(s) but ${missing.length} are absent from table ` +
          `${args.table_id_or_tag} (${tableId}) on read-back: ${JSON.stringify(missing)}.${written()}`,
        );
      }
      return { row_ids: ids };
    });
  }

  /**
   * POST /a/<domain>/apps/save/<app_id>/ with an empty body — CCHQ creates
   * a new versioned build doc and returns its `_id`. The CSRF token is read
   * from the cookie jar (ctx.request inherits cookies from the BrowserContext).
   */
  async makeBuild(args: MakeBuildArgs): Promise<MakeBuildResult> {
    return this.runWithSessionRetry(async (request) => {
      const path = `/a/${args.domain}/apps/save/${args.app_id}/`;
      // GET the releases page first so the cookie/csrf is fresh. Use
      // maxRedirects:0 here too — a 302 here means the session expired
      // mid-call and we want the retry path, not a silently-followed
      // redirect to a login page that pollutes the csrftoken cookie.
      const refreshPath = `/a/${args.domain}/apps/view/${args.app_id}/releases/`;
      const refreshRes = await request.get(`${this.opts.baseUrl}${refreshPath}`, {
        maxRedirects: 0,
      });
      if (refreshRes.status() === 302) {
        CommCareBackend.assertNotLoginRedirect(refreshRes, `commcare_make_build GET ${refreshPath}`);
      }
      const csrf = await this.csrfFromCookies(request);
      const res = await request.post(`${this.opts.baseUrl}${path}`, {
        data: args.comment ? `comment=${encodeURIComponent(args.comment)}` : '',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'X-CSRFToken': csrf ?? '',
          Referer: `${this.opts.baseUrl}${refreshPath}`,
        },
        maxRedirects: 0,
      });
      if (res.status() === 302) {
        CommCareBackend.assertNotLoginRedirect(res, `commcare_make_build POST ${path}`);
      }
      if (res.status() !== 200) {
        throw new Error(
          `commcare_make_build POST ${path} returned ${res.status()}: ` +
            (await res.text()).slice(0, 300),
        );
      }
      let parsed: any;
      try {
        parsed = JSON.parse(await res.text());
      } catch {
        throw new Error(
          `commcare_make_build POST ${path} returned 200 but body was not JSON. ` +
            `Empty-body POST is the supported invocation; if CCHQ now requires a full app-state JSON, ` +
            `re-discover the endpoint via skills/app-release/SKILL.md § Probe procedure.`,
        );
      }
      const build = parsed?.saved_app ?? parsed;
      const build_id = build?._id ?? build?.id;
      if (!build_id) {
        // CCHQ's documented "build rejected" shape: 200 with
        // `{saved_app: null, error_html: "<html string>"}`. The
        // error_html names the affected form / menu / line:col and is
        // what the CCHQ UI shows the user. Surface it as a typed error
        // so callers can catch it (and so the operator sees the actual
        // diagnostic instead of raw JSON).
        const errorHtml = typeof parsed?.error_html === 'string' ? parsed.error_html : null;
        if (errorHtml) {
          throw new BuildRejectedError(
            args.app_id,
            summarizeServerErrorBody(errorHtml, 'text/html'),
            errorHtml,
          );
        }
        throw new Error(
          `commcare_make_build POST ${path} returned 200 but no build _id in saved_app and no error_html. ` +
            `Unrecognized response shape — body: ${JSON.stringify(parsed).slice(0, 400)}`,
        );
      }
      return {
        build_id: String(build_id),
        version: typeof build.version === 'number' ? build.version : null,
        built_on: typeof build.built_on === 'string' ? build.built_on : null,
      };
    });
  }

  /**
   * POST /a/<domain>/apps/view/<app_id>/releases/release/<build_id>/
   * Body: ajax=true&is_released=true
   */
  async releaseBuild(args: ReleaseBuildArgs): Promise<ReleaseBuildResult> {
    return this.runWithSessionRetry(async (request) => {
      const path = `/a/${args.domain}/apps/view/${args.app_id}/releases/release/${args.build_id}/`;
      const refreshPath = `/a/${args.domain}/apps/view/${args.app_id}/releases/`;
      const refreshRes = await request.get(`${this.opts.baseUrl}${refreshPath}`, {
        maxRedirects: 0,
      });
      if (refreshRes.status() === 302) {
        CommCareBackend.assertNotLoginRedirect(refreshRes, `commcare_release_build GET ${refreshPath}`);
      }
      const csrf = await this.csrfFromCookies(request);
      const res = await request.post(`${this.opts.baseUrl}${path}`, {
        data: 'ajax=true&is_released=true',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'X-CSRFToken': csrf ?? '',
          Referer: `${this.opts.baseUrl}${refreshPath}`,
        },
        maxRedirects: 0,
      });
      if (res.status() === 302) {
        CommCareBackend.assertNotLoginRedirect(res, `commcare_release_build POST ${path}`);
      }
      if (res.status() !== 200) {
        throw new Error(
          `commcare_release_build POST ${path} returned ${res.status()}: ` +
            (await res.text()).slice(0, 300),
        );
      }
      let parsed: any;
      try {
        parsed = JSON.parse(await res.text());
      } catch {
        // Some CCHQ versions return 200+HTML on success; treat absence of error as success
        parsed = { is_released: true };
      }
      return {
        build_id: args.build_id,
        is_released: parsed.is_released === true,
        latest_released_version:
          typeof parsed.latest_released_version === 'number'
            ? parsed.latest_released_version
            : null,
      };
    });
  }

  /**
   * GET /a/<domain>/apps/api/download_ccz/?app_id=<id>&latest=release
   * (or with explicit build_id). Returns the raw CCZ + a marker count
   * grepped from inflated form XML. Uses CCHQ HQ API auth fallback if
   * cookie auth fails — the `?api_key` query-string variant works
   * regardless of session staleness.
   */
  async downloadCcz(args: DownloadCczArgs): Promise<DownloadCczResult> {
    return this.runWithSessionRetry(async (request) => {
      const qs = new URLSearchParams({ app_id: args.app_id });
      if (args.build_id) {
        qs.set('app_id', args.build_id); // download_ccz takes either app_id or build_id
      } else {
        qs.set('latest', 'release');
      }
      if (args.include_multimedia === true) {
        qs.set('include_multimedia', 'true');
      }
      const path = `/a/${args.domain}/apps/api/download_ccz/?${qs.toString()}`;
      const res = await request.get(`${this.opts.baseUrl}${path}`, { maxRedirects: 0 });
      if (res.status() === 302) {
        CommCareBackend.assertNotLoginRedirect(res, `commcare_download_ccz GET ${path}`);
      }
      const status = res.status();
      if (status !== 200) {
        return { status, size_bytes: 0 };
      }
      const buf = await res.body();
      const size = buf.byteLength;
      // When the caller asked for a disk write, persist the bytes and return
      // the path instead of base64 — keeps multi-MB base64 out of the model
      // context. The projection below is still computed (it's the useful
      // signal callers gate on), and the 25 MB cap does NOT apply here since
      // a disk write doesn't bloat the response.
      if (args.write_to_path) {
        // prepareWritePath: absolute-path guard + parent-dir creation, matching
        // drive_read_file's writeToPath (ace#1247 — a fresh scratch dir is the
        // NORMAL case on the app-release-qa chain, so ENOENT here was routine).
        fs.writeFileSync(prepareWritePath(args.write_to_path), buf);
        return {
          status,
          size_bytes: size,
          ccz_written_to: args.write_to_path,
          connect_markers: computeConnectMarkers(buf),
          projected_connect_state: simulateConnectSync(buf),
        };
      }
      // Skip base64 round-trip + marker grep on > 25 MB CCZs to keep MCP
      // responses small. If the operator needs the bytes for a larger app,
      // they should pass `write_to_path` (or download via curl directly).
      if (size > 25 * 1024 * 1024) {
        return { status, size_bytes: size };
      }
      // CCZ is a ZIP whose entries are typically DEFLATE-compressed; the
      // form XML is NOT readable from the raw zip bytes. Inflate in memory
      // (fflate.unzipSync, no temp files) and grep the decompressed XML.
      // Pre-0.10.56 this scanned the raw zip bytes and silently returned
      // {deliver:0,module:0,task:0,assessment:0} for every released app —
      // see commcare-setup-summary for the leep-paint-collection 2026-05-01
      // failure mode and the manual-decode triangulation.
      const connect_markers = computeConnectMarkers(buf);
      // `projected_connect_state` is the deterministic projection of
      // what Connect's HQ→Connect sync will create from this CCZ.
      // `connect_markers` is the legacy count-only output retained for
      // one release; PR-2 gates `app-release` Step 6 + `pdd-to-deliver-app`
      // Step 4a on `projected_connect_state.collision_count === 0`. See
      // `DownloadCczResult` for full mechanism.
      const projected_connect_state = simulateConnectSync(buf);
      return {
        status,
        size_bytes: size,
        ccz_base64: buf.toString('base64'),
        connect_markers,
        projected_connect_state,
      };
    });
  }

  /**
   * POST /a/<domain>/apps/edit_form_attr/<app_id>/<form_unique_id>/xform/
   *
   * CCHQ surgical form-XML patch endpoint (handler:
   * `corehq/apps/app_manager/views/forms.py::_edit_form_attr`, mounted on
   * `corehq/apps/app_manager/urls.py`). Form data:
   *
   *   `xform`  — full replacement XForm XML (urlencoded as a form field).
   *   `sha1`   — optional concurrency token. CCHQ accepts the field; if
   *              the live form's sha1 differs, the handler may reject
   *              with 409 (response shape includes `sha1` + `message`).
   *              Verified live 2026-05-03 that the success response does
   *              NOT echo the new sha1 — the field exists for input-side
   *              validation only.
   *
   * Auth: `@login_or_digest` accepts session cookies (the only path we test
   * here — same Playwright APIRequestContext as `commcare_make_build`).
   * The CSRF token is read from `csrftoken` cookie on `commcarehq.org`,
   * mirroring `makeBuild` / `releaseBuild` exactly.
   *
   * Response (verified live 2026-05-03 against connect-ace-prod):
   *   200 application/json
   *   {"corrections": {}, "update": {"app-version": <int>}}
   *
   * Note: this just patches the **draft**; you MUST follow with
   * `commcare_make_build` + `commcare_release_build` to make the patched
   * form discoverable downstream (Connect, FLW devices).
   */
  async patchXform(args: PatchXformArgs): Promise<PatchXformResult> {
    return this.runWithSessionRetry(async (request) => {
      const path = `/a/${args.domain}/apps/edit_form_attr/${args.app_id}/${args.form_unique_id}/xform/`;
      // Refresh CSRF + cookie via the form's edit page (mirrors makeBuild's
      // refresh-the-releases-page-first pattern). The view URL also exercises
      // the same `@login_or_digest` auth so a 302 here surfaces an expired
      // session up front rather than waiting for the POST to return HTML.
      const refreshPath = `/a/${args.domain}/apps/view/${args.app_id}/`;
      const refreshRes = await request.get(`${this.opts.baseUrl}${refreshPath}`, {
        maxRedirects: 0,
      });
      if (refreshRes.status() === 302) {
        CommCareBackend.assertNotLoginRedirect(refreshRes, `commcare_patch_xform GET ${refreshPath}`);
      }
      const csrf = await this.csrfFromCookies(request);

      // Build the form-encoded body. Using URLSearchParams ensures the XForm
      // XML's `&`, `<`, `>`, `+`, `=`, and `#` are all percent-escaped.
      const form = new URLSearchParams();
      form.set('xform', args.new_xform_xml);
      if (args.sha1) form.set('sha1', args.sha1);

      const res = await request.post(`${this.opts.baseUrl}${path}`, {
        data: form.toString(),
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'X-CSRFToken': csrf ?? '',
          Referer: `${this.opts.baseUrl}${refreshPath}`,
        },
        maxRedirects: 0,
      });
      if (res.status() === 302) {
        CommCareBackend.assertNotLoginRedirect(res, `commcare_patch_xform POST ${path}`);
      }
      const status = res.status();
      const body = await res.text();

      // sha1 mismatch — when the caller passed a sha1 and CCHQ rejects
      // with the standard JSON-body conflict shape, surface as typed err.
      if ((status === 409 || status === 422) && args.sha1) {
        let parsed: { message?: string; sha1?: string } = {};
        try {
          parsed = JSON.parse(body);
        } catch {
          /* fall through to generic error */
        }
        if (parsed.sha1) {
          throw new XformConflictError(parsed.sha1, args.sha1);
        }
      }

      if (status !== 200) {
        throw new Error(
          `commcare_patch_xform POST ${path} returned ${status}: ${body.slice(0, 300)}`,
        );
      }

      let parsed: {
        corrections?: Record<string, unknown>;
        update?: { 'app-version'?: number };
      } = {};
      try {
        parsed = JSON.parse(body);
      } catch {
        throw new Error(
          `commcare_patch_xform POST ${path} returned 200 but body was not JSON. ` +
            'Endpoint likely changed; re-probe via dimagi/commcare-hq forms.py.',
        );
      }
      const appVersion = parsed.update?.['app-version'];
      if (typeof appVersion !== 'number') {
        throw new Error(
          `commcare_patch_xform POST ${path} returned 200 but JSON body had no update.app-version: ${body.slice(0, 300)}`,
        );
      }
      return {
        status,
        app_version: appVersion,
        ...(parsed.corrections && Object.keys(parsed.corrections).length > 0
          ? { corrections: parsed.corrections }
          : {}),
      };
    });
  }

  /**
   * GET /a/<domain>/apps/browse/<app_id>/<form_unique_id>/source/
   *
   * Fetch a form's current XForm XML from CCHQ (handler:
   * `corehq/apps/app_manager/views/forms.py::get_form_source`, reversed as
   * `get_xform_source`). Returns the raw `form.source` string.
   *
   * Auth: web-session cookies (same `@login_or_digest` GET side as
   * `patchXform`'s refresh GET). This is a plain read — no CSRF, no POST —
   * so it does NOT go through `csrfFromCookies`.
   *
   * The returned `sha1` is the hex SHA-1 of the response bytes. This is the
   * concurrency token `patchXform`'s optional `sha1` arg expects: CCHQ's
   * `edit_form_attr` compares the caller's `sha1` to a fresh sha1 of the
   * live `form.source`, and `get_form_source` returns exactly that source
   * (see `GetFormSourceResult.sha1` for the derivation + caveat). So the
   * canonical read-then-patch flow is:
   *   1. getFormSource(...) → { xform_xml, sha1 }
   *   2. mutate xform_xml
   *   3. patchXform({ ..., new_xform_xml, sha1 })  // sha1 = the token from step 1
   *
   * PREFERRED for anything you intend to hand straight back to `patchXform`
   * (ace#1795) — the path-to-path form, which never puts the source in the
   * model's context and so cannot mis-transcribe it:
   *
   *   1. getFormSource({ ..., write_to_path: X }) → { xform_xml_written_to: X, total_length, sha1 }
   *   2. mutate the file at X on disk
   *   3. patchXform({ ..., new_xform_xml_path: X, sha1 })
   */
  async getFormSource(args: GetFormSourceArgs): Promise<GetFormSourceResult> {
    return this.runWithSessionRetry(async (request) => {
      const path = `/a/${args.domain}/apps/browse/${args.app_id}/${args.form_unique_id}/source/`;
      const res = await request.get(`${this.opts.baseUrl}${path}`, {
        maxRedirects: 0,
      });
      if (res.status() === 302) {
        CommCareBackend.assertNotLoginRedirect(res, `commcare_get_form_source GET ${path}`);
      }
      const status = res.status();
      if (status !== 200) {
        const body = await res.text();
        throw new Error(
          `commcare_get_form_source GET ${path} returned ${status}: ${body.slice(0, 300)}`,
        );
      }
      // Hash the raw bytes (not a re-encoded string) so the digest matches
      // CCHQ's own sha1 of the byte-identical form source.
      const buf = await res.body();
      const sha1 = createHash('sha1').update(buf).digest('hex');
      const total_length = buf.byteLength;
      // Disk-handle mode (ace#1795): persist the bytes, return the path. The
      // inline cap deliberately does NOT apply here — a disk write cannot
      // bloat the response.
      if (args.write_to_path) {
        // prepareWritePath: absolute-path guard + parent-dir creation, same
        // helper commcare_download_ccz's write_to_path uses. app-hq-settings
        // writes into a fresh `mktemp -d` scratch dir, so creating missing
        // parents is the NORMAL case, not an edge one.
        fs.writeFileSync(prepareWritePath(args.write_to_path, 'commcare_get_form_source'), buf);
        return {
          xform_xml_written_to: args.write_to_path,
          total_length,
          sha1,
        };
      }
      const xform_xml = buf.toString('utf8');
      if (xform_xml.length > MAX_INLINE_FORM_SOURCE_CHARS) {
        throw new AtomArgUsageError(
          `oversized_form_source: commcare_get_form_source cannot return ${xform_xml.length} ` +
            `characters inline (cap ${MAX_INLINE_FORM_SOURCE_CHARS}). Pass ` +
            `write_to_path="/absolute/path.xml" to write the source to disk and get back ` +
            `{xform_xml_written_to, total_length, sha1} with no content — then patch the file ` +
            `and hand the SAME path to commcare_patch_xform's new_xform_xml_path, so the whole ` +
            `round trip costs zero context.`,
        );
      }
      return {
        xform_xml,
        total_length,
        sha1,
      };
    });
  }

  /**
   * POST /a/<domain>/apps/edit_module_attr/<app_id>/<module_unique_id>/display_style/
   *
   * Set a module's (menu's) list-vs-grid display style (handler:
   * `corehq/apps/app_manager/views/modules.py::edit_module_attr`, mounted on
   * `corehq/apps/app_manager/urls.py`). Form data:
   *
   *   `display_style` — `list` | `grid` (defaults to `grid` here).
   *
   * Auth + CSRF: identical to `patchXform`'s POST side — session cookies
   * plus `X-CSRFToken` read from the `csrftoken` cookie after a refresh GET
   * to `/apps/view/<app_id>/`.
   *
   * SCOPE (resolved by dimagi-internal/ace#1082): this sets ONE MODULE's
   * `display_style`, which the suite generator only honors when the
   * app-level `grid_form_menus == 'some'` — and the app-ROOT menu is a
   * separate `use_grid_menus` boolean. Both app-level flags are set by
   * `setAppMenuDisplay` (below); callers wanting the full
   * grid-menu-display component must call BOTH atoms.
   *
   * Response: `edit_module_attr` returns JSON in the same family as
   * `edit_form_attr` — an `update["app-version"]` bump on success. The
   * exact body was not re-probed live for `display_style`; the handler is
   * tolerant of missing app-version, so `app_version` is surfaced only when
   * present.
   */
  async setMenuDisplay(args: SetMenuDisplayArgs): Promise<SetMenuDisplayResult> {
    return this.runWithSessionRetry(async (request) => {
      const path = `/a/${args.domain}/apps/edit_module_attr/${args.app_id}/${args.module_unique_id}/display_style/`;
      // Refresh CSRF + cookie via the app view page (mirrors patchXform).
      const refreshPath = `/a/${args.domain}/apps/view/${args.app_id}/`;
      const refreshRes = await request.get(`${this.opts.baseUrl}${refreshPath}`, {
        maxRedirects: 0,
      });
      if (refreshRes.status() === 302) {
        CommCareBackend.assertNotLoginRedirect(refreshRes, `commcare_set_menu_display GET ${refreshPath}`);
      }
      const csrf = await this.csrfFromCookies(request);

      const displayStyle = args.display_style ?? 'grid';
      const form = new URLSearchParams();
      form.set('display_style', displayStyle);

      const res = await request.post(`${this.opts.baseUrl}${path}`, {
        data: form.toString(),
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'X-CSRFToken': csrf ?? '',
          Referer: `${this.opts.baseUrl}${refreshPath}`,
        },
        maxRedirects: 0,
      });
      if (res.status() === 302) {
        CommCareBackend.assertNotLoginRedirect(res, `commcare_set_menu_display POST ${path}`);
      }
      const status = res.status();
      const body = await res.text();

      if (status !== 200) {
        throw new Error(
          `commcare_set_menu_display POST ${path} returned ${status}: ${body.slice(0, 300)}`,
        );
      }

      // Best-effort app-version extraction — mirror patchXform's shape but
      // tolerate a body that carries no update.app-version (display_style is
      // a lightweight attr edit; not every CCHQ version echoes the bump).
      let appVersion: number | undefined;
      try {
        const parsed = JSON.parse(body) as { update?: { 'app-version'?: number } };
        if (typeof parsed.update?.['app-version'] === 'number') {
          appVersion = parsed.update['app-version'];
        }
      } catch {
        /* non-JSON body — leave app_version undefined */
      }
      return {
        status,
        ...(appVersion !== undefined ? { app_version: appVersion } : {}),
      };
    });
  }

  /**
   * POST /a/<domain>/apps/edit_app_attr/<app_id>/all/
   *
   * Set the APP-level grid-menu flags (`use_grid_menus` +
   * `grid_form_menus`) that `setMenuDisplay` (a per-MODULE edit)
   * structurally cannot reach — the half of the `grid-menu-display`
   * component that was missing until dimagi-internal/ace#1082.
   *
   * Contract truth (dimagi/commcare-hq @ master, 2026-07-30):
   *
   * - Handler: `corehq/apps/app_manager/views/apps.py::edit_app_attr`
   *   (def at line 747), mounted at
   *   `edit_app_attr/(?P<app_id>[\w-]+)/(?P<attr>[\w-]+)/`
   *   (`corehq/apps/app_manager/urls.py` lines 238–239).
   * - `use_grid_menus` is NOT in the view's `attributes` allowlist (line
   *   762), so `edit_app_attr/<app_id>/use_grid_menus/` returns 400. It IS
   *   in `easy_attrs` (line 810; `grid_form_menus` at 811), and
   *   `should_edit()` (line 783) admits an easy_attr when `attr == 'all'`
   *   AND the attribute is a key of the posted `hq` settings. So the ONLY
   *   route is `attr='all'` with the flags in the payload.
   * - Payload: the view tries `json.loads(request.body)['hq']` first
   *   (line 756), falling back to `request.POST`. We send the JSON form —
   *   `{"hq": {"use_grid_menus": true, "grid_form_menus": "some"}}` — so
   *   the values arrive as native JSON types (the app doc's
   *   `use_grid_menus` is a BooleanProperty; a form-encoded "true" string
   *   would be stored as a string). Only the keys present in `hq` are
   *   edited; every other app setting is untouched.
   * - Suite semantics (`corehq/apps/app_manager/suite_xml/sections/
   *   menus.py` lines 86–92): the ROOT menu gets `style="grid"` iff
   *   `app.use_grid_menus`; non-root menus get it when
   *   `grid_form_menus == 'all'`, or when `'some'` AND the module's
   *   `display_style == 'grid'`. At the default `grid_form_menus='none'`
   *   the per-module `display_style` is INERT — which is why this method
   *   defaults `grid_form_menus` to `'some'` rather than only setting
   *   `use_grid_menus`.
   *
   * Auth + CSRF: identical to `setMenuDisplay` — session cookies plus
   * `X-CSRFToken` from the `csrftoken` cookie after a refresh GET to
   * `/apps/view/<app_id>/`. (`GET /apps/source/<app_id>/`, the read-back
   * surface, likewise needs the session cookie jar — ApiKey auth 401s.)
   *
   * Mutates the DRAFT app doc only; `make_build` + `release_build` ship it.
   */
  async setAppMenuDisplay(args: SetAppMenuDisplayArgs): Promise<SetAppMenuDisplayResult> {
    return this.runWithSessionRetry(async (request) => {
      const path = `/a/${args.domain}/apps/edit_app_attr/${args.app_id}/all/`;
      const refreshPath = `/a/${args.domain}/apps/view/${args.app_id}/`;
      const refreshRes = await request.get(`${this.opts.baseUrl}${refreshPath}`, {
        maxRedirects: 0,
      });
      if (refreshRes.status() === 302) {
        CommCareBackend.assertNotLoginRedirect(refreshRes, `commcare_set_app_menu_display GET ${refreshPath}`);
      }
      const csrf = await this.csrfFromCookies(request);

      const useGridMenus = args.use_grid_menus ?? true;
      const gridFormMenus = args.grid_form_menus ?? 'some';
      const payload = {
        hq: {
          use_grid_menus: useGridMenus,
          grid_form_menus: gridFormMenus,
        },
      };

      const res = await request.post(`${this.opts.baseUrl}${path}`, {
        data: JSON.stringify(payload),
        headers: {
          'Content-Type': 'application/json',
          'X-CSRFToken': csrf ?? '',
          Referer: `${this.opts.baseUrl}${refreshPath}`,
        },
        maxRedirects: 0,
      });
      if (res.status() === 302) {
        CommCareBackend.assertNotLoginRedirect(res, `commcare_set_app_menu_display POST ${path}`);
      }
      const status = res.status();
      const body = await res.text();

      if (status !== 200) {
        throw new Error(
          `commcare_set_app_menu_display POST ${path} returned ${status}: ${body.slice(0, 300)}`,
        );
      }

      // Best-effort app-version extraction — same tolerant parse as
      // setMenuDisplay (`edit_app_attr` responds `{"update": {...}}` and
      // `app.save(resp)` stamps `update["app-version"]` on success).
      let appVersion: number | undefined;
      try {
        const parsed = JSON.parse(body) as { update?: { 'app-version'?: number } };
        if (typeof parsed.update?.['app-version'] === 'number') {
          appVersion = parsed.update['app-version'];
        }
      } catch {
        /* non-JSON body — leave app_version undefined */
      }
      return {
        status,
        use_grid_menus: useGridMenus,
        grid_form_menus: gridFormMenus,
        ...(appVersion !== undefined ? { app_version: appVersion } : {}),
      };
    });
  }

  /**
   * POST /a/<domain>/apps/<app_id>/multimedia/uploaded/<media_type>/
   *
   * Upload binary multimedia (PNG, JPEG, MP3, …) into the app's
   * `multimedia_map` so subsequent `make_build` bundles it into the
   * generated CCZ. Endpoint mounted on
   * `corehq/apps/hqmedia/views.py::ProcessImageFileUploadView` (and sibling
   * audio/video/text variants); see `corehq/apps/hqmedia/urls.py`.
   *
   * Required form fields:
   *   `Filedata` — file bytes (field name fixed by
   *                BaseProcessUploadedView.upload_filename = 'Filedata').
   *   `path`     — `jr://file/commcare/<media_type>/<filename>.<ext>`.
   *                File extension MUST match the uploaded payload, else
   *                `validate_file` raises BadMediaFileException → 400.
   *
   * Auth: `@require_permission(HqPermissions.edit_apps)` — accepts the
   * same Playwright session-cookie auth as `patchXform`. CSRF read from
   * the cookie jar after a refresh GET to `/apps/view/<app_id>/`.
   *
   * Response (verified live 2026-05-05 against connect-ace-prod):
   *   200 OK with `Content-Type: text/html` (CCHQ uses `HttpResponse(json.dumps(...))`
   *   which defaults the type to text/html — the body IS valid JSON).
   *   `{ "ref": { "path", "uid"<md5>, "m_id"<couch _id>, "url", "updated", "media_type" }, "errors": [] }`
   *
   * **Important orphan-pruning gotcha (skill-side, NOT this atom).** CCHQ's
   * `clean_paths()` strips multimedia entries that no form references on
   * the next `make_build`. The skill must patch the form XML to reference
   * `jr://...` BEFORE calling this atom and `make_build`. The atom only
   * owns the upload step.
   */
  async uploadMultimedia(args: UploadMultimediaArgs): Promise<UploadMultimediaResult> {
    return this.runWithSessionRetry(async (request) => {
      const mediaType = mediaTypeFromContentType(args.content_type);
      const path = `/a/${args.domain}/apps/${args.app_id}/multimedia/uploaded/${mediaType}/`;
      const refreshPath = `/a/${args.domain}/apps/view/${args.app_id}/`;

      // Refresh CSRF + session via the app view page (mirrors patchXform).
      const refreshRes = await request.get(`${this.opts.baseUrl}${refreshPath}`, {
        maxRedirects: 0,
      });
      if (refreshRes.status() === 302) {
        CommCareBackend.assertNotLoginRedirect(
          refreshRes,
          `commcare_upload_multimedia GET ${refreshPath}`,
        );
      }
      const csrf = await this.csrfFromCookies(request);

      // Derive filename from media_path (last URI segment).
      const filename = args.media_path.split('/').pop() ?? 'unnamed';

      const res = await request.post(`${this.opts.baseUrl}${path}`, {
        multipart: {
          Filedata: {
            name: filename,
            mimeType: args.content_type,
            buffer: args.file_bytes,
          },
          path: args.media_path,
        },
        headers: {
          'X-CSRFToken': csrf ?? '',
          Referer: `${this.opts.baseUrl}${refreshPath}`,
        },
        maxRedirects: 0,
      });
      if (res.status() === 302) {
        CommCareBackend.assertNotLoginRedirect(
          res,
          `commcare_upload_multimedia POST ${path}`,
        );
      }
      const status = res.status();
      const body = await res.text();

      if (status !== 200) {
        // Try to surface CCHQ's `errors[]` array first; fall back to body slice.
        let errs: string[] = [];
        try {
          const j = JSON.parse(body) as { errors?: string[] };
          if (Array.isArray(j?.errors)) errs = j.errors;
        } catch {
          /* fall through to body slice */
        }
        const errMsg = errs.length ? errs.join('; ') : body.slice(0, 300);
        throw new Error(
          `commcare_upload_multimedia POST ${path} returned ${status}: ${errMsg}`,
        );
      }

      // 200 path. Body is JSON despite the text/html content-type CCHQ sends.
      let parsed: { ref?: { m_id?: string; uid?: string }; errors?: string[] } = {};
      try {
        parsed = JSON.parse(body);
      } catch {
        throw new Error(
          `commcare_upload_multimedia POST ${path} returned 200 but body was not JSON: ${body.slice(0, 200)}`,
        );
      }
      if (parsed.errors && parsed.errors.length > 0) {
        throw new Error(
          `commcare_upload_multimedia errors: ${parsed.errors.join('; ')}`,
        );
      }
      if (!parsed.ref?.m_id || !parsed.ref?.uid) {
        throw new Error(
          `commcare_upload_multimedia response missing ref.m_id / ref.uid: ${body.slice(0, 200)}`,
        );
      }
      return {
        multimedia_id: parsed.ref.m_id,
        file_hash_md5: parsed.ref.uid,
      };
    });
  }

  private async csrfFromCookies(request: APIRequestContext): Promise<string | undefined> {
    const state = await request.storageState();
    const cookie = state.cookies.find((c) => c.name === 'csrftoken' && c.domain.includes('commcarehq'));
    return cookie?.value;
  }

  /**
   * Build the `Authorization: ApiKey <username>:<key>` header value used by
   * Tastypie endpoints that require API key auth (LookupTableResource,
   * LookupTableItemResource, and most CommCareUserResource calls).
   * Throws a typed error if the credentials aren't configured.
   */
  private apiKeyAuthHeader(atomLabel: string): string {
    const u = this.opts.hqUsername;
    const k = this.opts.hqApiKey;
    if (!u || !k) {
      throw new Error(
        `${atomLabel}: HQ API-key credentials not configured. ` +
          `ACE_HQ_USERNAME + ACE_HQ_API_KEY must be set in the plugin .env. ` +
          `Run /ace:doctor to verify.`,
      );
    }
    return `ApiKey ${u}:${k}`;
  }

  /**
   * List CommCare HQ applications in a domain.
   *
   * Uses HQ's brief `list_apps` view at GET /a/<domain>/apps/api/list_apps/
   * (corehq/apps/app_manager/views/cli.py; `@api_auth()`, so the existing
   * PlaywrightSession cookie jar authenticates — no API key needed). It
   * returns `{status: 'success', applications: [{name, version, app_id,
   * download_url}]}` built from `get_brief_apps_in_domain`.
   *
   * NOT the v0.4 REST resource (/a/<domain>/api/v0.4/application/), which
   * this used until ace#3131: that one dehydrates every app's modules,
   * forms, questions and build history, and cannot be paged
   * (`paginator_class = DoesNothingPaginatorCompat` — `limit`/`offset` are
   * ignored). On connect-ace-prod it grew to 15 MB / 277 apps and then
   * 28 MB in 90s, past Playwright's 30s default, so `/ace:sweep hq` could
   * not list inventory. The brief view returned the same 201 ids + names
   * in 48 KB / 0.23s (measured 2026-12-01, API key and session cookies).
   *
   * Returns `{id, name}` per app. `doc_type` stays in the type for
   * compatibility but is never set: the v0.4 resource never exposed it
   * either (no such field without `?extras=true`), and soft-deleted apps
   * are excluded by HQ in both views.
   *
   * Used by `/ace:sweep hq` to enumerate the universe of apps in the
   * ACE-owned domain before diffing against the live-set.
   */
  async listApps(args: { domain: string }): Promise<{ apps: Array<{ id: string; name: string; doc_type?: string }> }> {
    return this.runWithSessionRetry(async (request) => {
      const path = `/a/${encodeURIComponent(args.domain)}/apps/api/list_apps/`;
      // Idempotent read: retry transient network failures/timeouts, with an
      // explicit bound rather than Playwright's implicit 30s (ace#3131).
      const res = await withTransientRetry(
        () => request.get(`${this.opts.baseUrl}${path}`, { maxRedirects: 0, timeout: CommCareBackend.LIST_APPS_TIMEOUT_MS }),
        { maxAttempts: 2 },
      );
      if (res.status() === 302) {
        CommCareBackend.assertNotLoginRedirect(res, `commcare_list_apps GET ${path}`);
      }
      if (res.status() !== 200) {
        const body = (await res.text()).slice(0, 300);
        if (res.status() === 401 && /subscription does not have access/i.test(body)) {
          // HQ gives this SAME answer for a space whose plan has no API access
          // AND for a space that does not exist, so it proves neither
          // (ace#2551, ace#2552). Say so instead of letting a caller read it
          // as "not found".
          throw new Error(
            `HQ_API_NOT_IN_PLAN: commcare_list_apps GET ${path} returned 401 ${body}. HQ answers this for a ` +
              `project space whose subscription has no API access AND for one that does not exist — it is not ` +
              `a "not found". Web views (app copy, build, release) still work on such a space.`,
          );
        }
        throw new Error(`commcare_list_apps GET ${path} returned ${res.status()}: ` + body);
      }
      const parsed = JSON.parse(await res.text()) as {
        status?: string;
        message?: string;
        applications?: Array<{ app_id?: string; name?: string }>;
      };
      if (parsed.status !== 'success' || !Array.isArray(parsed.applications)) {
        throw new Error(
          `commcare_list_apps GET ${path} returned 200 without a success listing: ` +
            JSON.stringify(parsed).slice(0, 300),
        );
      }
      const apps: Array<{ id: string; name: string; doc_type?: string }> = parsed.applications
        .map((o) => ({ id: o.app_id ?? '', name: o.name ?? '' }))
        .filter((a) => a.id);
      return { apps };
    });
  }

  /**
   * Soft-delete a CommCare HQ application.
   *
   * Routes through CCHQ's web view at POST /a/<domain>/apps/delete_app/<app_id>/
   * (no REST API equivalent — the view soft-deletes by mutating doc_type to
   * `<original>-Deleted` and creating a `DeleteApplicationRecord` for undo).
   * Decorators: `@no_conflict_require_POST` + `@require_can_edit_apps`.
   *
   * CSRF token must come from the cookie jar (Django middleware requirement);
   * the existing csrfFromCookies helper handles this. Response is a 302
   * redirect to the domain dashboard.
   *
   * Restoration is possible via `undo_delete_app/<record_id>/` but this atom
   * doesn't return the record id (the redirect doesn't expose it). To recover
   * a deleted app, use the HQ admin UI's "deleted applications" list.
   */
  async deleteApp(args: { domain: string; app_id: string }): Promise<{ deleted: true }> {
    return this.runWithSessionRetry(async (request) => {
      const path = `/a/${args.domain}/apps/delete_app/${args.app_id}/`;
      // Refresh CSRF by GETting the apps listing — same pattern as makeBuild.
      const refreshPath = `/a/${args.domain}/apps/`;
      const refreshRes = await request.get(`${this.opts.baseUrl}${refreshPath}`, {
        maxRedirects: 0,
      });
      if (refreshRes.status() === 302) {
        CommCareBackend.assertNotLoginRedirect(refreshRes, `commcare_delete_app GET ${refreshPath}`);
      }
      const csrf = await this.csrfFromCookies(request);
      const res = await request.post(`${this.opts.baseUrl}${path}`, {
        data: '',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'X-CSRFToken': csrf ?? '',
          Referer: `${this.opts.baseUrl}${refreshPath}`,
        },
        maxRedirects: 0,
      });
      if (res.status() === 302) {
        // Success is a 302 to the domain dashboard. Session-expired-redirect
        // would point at /login/ — assertNotLoginRedirect throws SessionExpired
        // in that case so runWithSessionRetry recovers automatically.
        const location = res.headers()['location'] || '';
        if (/\/login\/?(\?|$)/.test(location)) {
          throw new SessionExpiredError();
        }
        return { deleted: true as const };
      }
      throw new Error(
        `commcare_delete_app POST ${path} returned ${res.status()}: ` +
          (await res.text()).slice(0, 300),
      );
    });
  }
}

/**
 * Map a standard MIME type to the CCHQ media-type URL segment used by
 * `/a/<domain>/apps/<app_id>/multimedia/uploaded/<media_type>/`. CCHQ's
 * `corehq/apps/hqmedia/urls.py` mounts four sibling views (image, audio,
 * video, text) on the same `BaseProcessFileUploadView` shape — only the
 * URL segment + the `media_class` differ.
 *
 * Exported for unit tests + future skill-side validation.
 */
export function mediaTypeFromContentType(ct: string): 'image' | 'audio' | 'video' | 'text' {
  if (ct.startsWith('image/')) return 'image';
  if (ct.startsWith('audio/')) return 'audio';
  if (ct.startsWith('video/')) return 'video';
  if (ct.startsWith('text/')) return 'text';
  throw new Error(`commcare_upload_multimedia: unsupported content_type ${ct}`);
}

/**
 * Count Connect-namespace marker elements inside a CCZ buffer.
 *
 * Scans every `*.xml` entry in the zip after inflating it in memory and
 * matches both the default-namespace shape (Nova's autobuild output —
 * `<deliver xmlns="http://commcareconnect.com/data/v1/learn">`) and the
 * legacy `learn:`-prefixed shape. Files that don't decompress (corrupt
 * entries, unsupported compression methods) are skipped silently rather
 * than failing the whole call — a partial count is more useful than no
 * count, and the per-form re-fetch in `app-connect-coverage` Step 4 is
 * the actual gate.
 *
 * Exported for unit tests.
 */
export function computeConnectMarkers(cczBuf: Buffer): {
  deliver: number;
  module: number;
  task: number;
  assessment: number;
} {
  let combined = '';
  try {
    const entries = unzipSync(new Uint8Array(cczBuf), {
      filter: (file) => file.name.endsWith('.xml'),
    });
    for (const name of Object.keys(entries)) {
      try {
        combined += strFromU8(entries[name]) + '\n';
      } catch {
        // Skip non-UTF8 / binary entries that slipped past the .xml filter.
      }
    }
  } catch {
    // If the buffer isn't a valid zip we return all zeros — the caller
    // already has the size and status, and a non-CCZ payload is the
    // diagnostic on its own.
    return { deliver: 0, module: 0, task: 0, assessment: 0 };
  }
  const count = (re: RegExp) => (combined.match(re) || []).length;
  return {
    deliver: count(/<(?:learn:)?deliver\b[^>]*xmlns="http:\/\/commcareconnect\.com[^"]*"|<learn:deliver\b/g),
    module: count(/<(?:learn:)?module\b[^>]*xmlns="http:\/\/commcareconnect\.com[^"]*"|<learn:module\b/g),
    task: count(/<(?:learn:)?task\b[^>]*xmlns="http:\/\/commcareconnect\.com[^"]*"|<learn:task\b/g),
    assessment: count(/<(?:learn:)?assessment\b[^>]*xmlns="http:\/\/commcareconnect\.com[^"]*"|<learn:assessment\b/g),
  };
}

/**
 * Project the exact set of LearnModule/DeliverUnit/TaskUnit/Assessment
 * records Connect's `sync_learn_modules_and_deliver_units` will create
 * after this CCZ is released, plus the slug-collision groups Connect
 * will silently dedup.
 *
 * Direct port of `commcare-connect`'s logic:
 *   - `commcare_connect/opportunity/app_xml.py:extract_*` walks every
 *     form XML and yields one record per `<learn:deliver>` /
 *     `<learn:module>` / `<learn:task>` / `<learn:assessment>` block.
 *   - `commcare_connect/opportunity/tasks.py:sync_learn_modules_and_deliver_units`
 *     calls `DeliverUnit.objects.get_or_create(app=app, slug=block.id, ...)`
 *     and `LearnModule.objects.update_or_create(app=app, slug=block.id, ...)`.
 *
 * Implication: the `(app, slug)` pair is the unique key. Two forms
 * emitting the same `id` collapse into ONE record on Connect's side,
 * with the first-seen `name` winning. For DeliverUnits this is a
 * billing-correctness bug — every collapsed-but-non-first form's
 * submissions go unpaid because there's no payment_unit pointing at it.
 *
 * Form-XML failures (corrupt entries, unsupported compression methods)
 * are skipped silently — same shape as `computeConnectMarkers`. A
 * partial projection plus structured collision detail is more useful
 * than a hard fail.
 *
 * Exported for unit tests + future skill-side validation.
 */
export function simulateConnectSync(cczBuf: Buffer): ConnectSyncProjection {
  // Per block type: ordered map slug -> first-seen record (mirrors
  // get_or_create semantics — the first form to claim a slug wins).
  const records = {
    deliver: new Map<string, ProjectedRecord>(),
    module: new Map<string, ProjectedRecord>(),
    task: new Map<string, ProjectedRecord>(),
    assessment: new Map<string, ProjectedRecord>(),
  };
  // Per block type: every hit, in extraction order, for collision detection.
  const hits = {
    deliver: [] as { slug: string; name?: string; form: string }[],
    module: [] as { slug: string; name?: string; form: string }[],
    task: [] as { slug: string; name?: string; form: string }[],
    assessment: [] as { slug: string; name?: string; form: string }[],
  };

  let entries: Record<string, Uint8Array> = {};
  try {
    entries = unzipSync(new Uint8Array(cczBuf), {
      filter: (file) => /^modules-\d+\/forms-\d+\.xml$/.test(file.name),
    });
  } catch {
    // Same fallback as computeConnectMarkers — return empty projection.
    return emptyProjection();
  }

  // Walk forms in lexicographic order so first-seen is deterministic
  // across runs (mirrors what Connect's sync sees from CCHQ's CCZ stream).
  const formPaths = Object.keys(entries).sort();

  for (const path of formPaths) {
    let xml: string;
    try {
      xml = strFromU8(entries[path]);
    } catch {
      continue;
    }
    extractBlocks(xml, path, records, hits);
  }

  const collisions = {
    deliver_units: collisionsFor(hits.deliver),
    learn_modules: collisionsFor(hits.module),
    task_units: collisionsFor(hits.task),
    assessments: collisionsFor(hits.assessment),
  };
  const collision_count =
    collisions.deliver_units.length +
    collisions.learn_modules.length +
    collisions.task_units.length +
    collisions.assessments.length;

  const deliver_units = Array.from(records.deliver.values());
  const learn_modules = Array.from(records.module.values());
  const task_units = Array.from(records.task.values());
  const assessments = Array.from(records.assessment.values());

  const oversized_slugs = {
    deliver_units: deliver_units.filter((r) => r.slug.length > SLUG_LENGTH_LIMIT),
    learn_modules: learn_modules.filter((r) => r.slug.length > SLUG_LENGTH_LIMIT),
    task_units: task_units.filter((r) => r.slug.length > SLUG_LENGTH_LIMIT),
    assessments: assessments.filter((r) => r.slug.length > SLUG_LENGTH_LIMIT),
  };
  const max_slug_length = Math.max(
    0,
    ...deliver_units.map((r) => r.slug.length),
    ...learn_modules.map((r) => r.slug.length),
    ...task_units.map((r) => r.slug.length),
    ...assessments.map((r) => r.slug.length),
  );

  return {
    deliver_units,
    learn_modules,
    task_units,
    assessments,
    collisions,
    collision_count,
    slug_length_limit: SLUG_LENGTH_LIMIT,
    max_slug_length,
    oversized_slugs,
  };
}

/**
 * Connect's `LearnModule.slug` / `DeliverUnit.slug` `SlugField()` default
 * max_length. Module slugs that exceed this trigger the Postgres
 * `character varying(50)` `DataError` → uncaught HTTP 500 documented above.
 * When the upstream commcare-connect PR widens these columns, bump this
 * constant in lock-step.
 */
export const SLUG_LENGTH_LIMIT = 50;

function emptyProjection(): ConnectSyncProjection {
  return {
    deliver_units: [],
    learn_modules: [],
    task_units: [],
    assessments: [],
    collisions: {
      deliver_units: [],
      learn_modules: [],
      task_units: [],
      assessments: [],
    },
    collision_count: 0,
    slug_length_limit: SLUG_LENGTH_LIMIT,
    max_slug_length: 0,
    oversized_slugs: {
      deliver_units: [],
      learn_modules: [],
      task_units: [],
      assessments: [],
    },
  };
}

/**
 * Match every `<learn:foo>` or default-namespace `<foo xmlns="...connect...">`
 * element of the four block types. Captures the `id` attribute and the
 * inner content (so we can pull `<learn:name>`, `<learn:description>`,
 * `<learn:time_estimate>` text).
 *
 * Two regex shapes per type — same as `computeConnectMarkers` — to handle
 * Nova's autobuild output (default-namespace) and the legacy `learn:`-
 * prefixed shape simultaneously.
 */
const BLOCK_PATTERNS: Record<keyof typeof TYPE_KEYS, RegExp> = {
  deliver: makePattern('deliver'),
  module: makePattern('module'),
  task: makePattern('task'),
  assessment: makePattern('assessment'),
};
// Type alias keys; declared after the regex map for readability.
const TYPE_KEYS = { deliver: 1, module: 1, task: 1, assessment: 1 } as const;

function makePattern(name: string): RegExp {
  // Matches either `<learn:NAME ... id="X" ...>...</learn:NAME>` OR
  // `<NAME xmlns="...connect..." ... id="X" ...>...</NAME>`. The `[^>]*?`
  // sequences are deliberately non-greedy so attribute order doesn't
  // matter (id can come before or after xmlns).
  return new RegExp(
    `<(?:learn:)?${name}\\b[^>]*\\bid="([^"]+)"[^>]*xmlns="http:\\/\\/commcareconnect\\.com[^"]*"[^>]*>([\\s\\S]*?)<\\/(?:learn:)?${name}>` +
      `|<learn:${name}\\b[^>]*\\bid="([^"]+)"[^>]*>([\\s\\S]*?)<\\/learn:${name}>` +
      `|<(?:learn:)?${name}\\b[^>]*xmlns="http:\\/\\/commcareconnect\\.com[^"]*"[^>]*\\bid="([^"]+)"[^>]*>([\\s\\S]*?)<\\/(?:learn:)?${name}>`,
    'g',
  );
}

function extractInner(inner: string, tag: string): string | undefined {
  const m = inner.match(
    new RegExp(`<(?:learn:)?${tag}\\b[^>]*>([\\s\\S]*?)<\\/(?:learn:)?${tag}>`),
  );
  return m ? m[1].trim() : undefined;
}

function extractBlocks(
  xml: string,
  formPath: string,
  records: {
    deliver: Map<string, ProjectedRecord>;
    module: Map<string, ProjectedRecord>;
    task: Map<string, ProjectedRecord>;
    assessment: Map<string, ProjectedRecord>;
  },
  hits: {
    deliver: { slug: string; name?: string; form: string }[];
    module: { slug: string; name?: string; form: string }[];
    task: { slug: string; name?: string; form: string }[];
    assessment: { slug: string; name?: string; form: string }[];
  },
): void {
  for (const type of Object.keys(TYPE_KEYS) as (keyof typeof TYPE_KEYS)[]) {
    const re = new RegExp(BLOCK_PATTERNS[type].source, 'g');
    let m: RegExpExecArray | null;
    while ((m = re.exec(xml)) !== null) {
      // The pattern has 3 alternative groups, each yielding (id, inner).
      // Whichever alternative matched, exactly one (id, inner) pair is set.
      const slug = m[1] ?? m[3] ?? m[5];
      const inner = m[2] ?? m[4] ?? m[6] ?? '';
      if (!slug) continue;
      const name = extractInner(inner, 'name');
      const description = extractInner(inner, 'description');
      const timeStr = extractInner(inner, 'time_estimate');
      const time_estimate = timeStr !== undefined && timeStr !== '' ? Number(timeStr) : undefined;

      hits[type].push({ slug, name, form: formPath });
      if (!records[type].has(slug)) {
        // First-seen wins (matches get_or_create / update_or_create semantics).
        const rec: ProjectedRecord = { slug, first_seen_in: formPath };
        if (name !== undefined) rec.name = name;
        if (type === 'module' || type === 'task') {
          if (description !== undefined) rec.description = description;
        }
        if (type === 'module' && time_estimate !== undefined && !Number.isNaN(time_estimate)) {
          rec.time_estimate = time_estimate;
        }
        records[type].set(slug, rec);
      }
    }
  }
}

function collisionsFor(
  hits: { slug: string; name?: string; form: string }[],
): ProjectedCollision[] {
  const bySlug = new Map<string, { slug: string; name?: string; form: string }[]>();
  for (const h of hits) {
    const arr = bySlug.get(h.slug) ?? [];
    arr.push(h);
    bySlug.set(h.slug, arr);
  }
  const out: ProjectedCollision[] = [];
  for (const [slug, hs] of bySlug) {
    if (hs.length < 2) continue;
    const [kept, ...dropped] = hs;
    out.push({
      slug,
      kept: { name: kept.name, form: kept.form },
      dropped: dropped.map((h) => ({ name: h.name, form: h.form })),
      forms: hs.map((h) => h.form),
    });
  }
  return out;
}
