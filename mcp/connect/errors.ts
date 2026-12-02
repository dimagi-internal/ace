import { AtomError } from '../lib/errors.js';

/** Base of every Connect / HQ backend error (shared shape: `mcp/lib/errors.ts`). */
export class ConnectError extends AtomError {}

/**
 * The ORDER in which a human is asked for help on a Connect auth failure.
 *
 * ACE authenticates to Connect as a service identity (`ACE_HQ_USERNAME` /
 * `ACE_HQ_PASSWORD`, from ACE's Canopy vault) through a HEADLESS
 * OAuth-via-CCHQ flow. Every ingredient for self-remediation is therefore
 * already on the machine, and the agent can run it unattended.
 *
 * `/ace:connect-login` is the opposite: it opens a HEADED Playwright browser
 * so a PERSON can sign in. It is a real last resort for an account that
 * genuinely requires interactive auth — but it was previously offered as a
 * co-equal first-line option ("Verify ... in the vault, or run
 * /ace:connect-login"), and a co-equal option is one a reader picks. The ask
 * then lands on a human for a failure the agent could have fixed itself.
 *
 *   Jon, on receiving exactly that ask: "wait now I'm lost, there is never a
 *   rason you should need me to login to connect."
 *
 * So the string is ordered, not merely worded: self-remediate, retry, and only
 * then escalate — and the escalation asks for the CREDENTIAL to be repaired,
 * never for a person to authenticate on ACE's behalf. dimagi-internal/ace#2172.
 *
 * Note `/ace:setup --force-env`, never a hand-rewritten `.env` — only setup
 * preserves local-only keys (CLAUDE.md § Auth model). And a `.env` rewrite needs a full
 * Claude Code restart before a running MCP subprocess sees it, which is why
 * the restart is named here rather than left to be rediscovered.
 */
export const REMEDIATION_ORDER =
  'Self-remediate first, in this order: (1) re-fill the HQ credentials from ' +
  "ACE's Canopy vault with `/ace:setup --force-env` (which keeps " +
  'local-only keys), then fully restart Claude Code so the MCP subprocess picks ' +
  'up the new .env; (2) retry the call, which re-runs the headless ' +
  'OAuth-via-CCHQ login. Only if that still fails, escalate — and escalate to ' +
  'get the CREDENTIAL fixed (wrong/rotated/locked account in ' +
  'ACE\'s Canopy vault). Do NOT ask a human to log in to Connect on ACE\'s behalf: ACE ' +
  'authenticates as a service identity and the headless flow needs no person. ' +
  '`/ace:connect-login` opens a browser for a human to sign in and is the last ' +
  'resort for an account that truly requires interactive SSO/MFA — not a ' +
  'first-line alternative to fixing the credential.';

export class SessionExpiredError extends ConnectError {
  constructor() {
    super(
      'Connect session expired and ACE_HQ_USERNAME/ACE_HQ_PASSWORD are not set. ' +
        REMEDIATION_ORDER,
    );
  }
}

/**
 * Connect answered a request with its sign-in page: a 3xx whose `Location` is
 * `/accounts/login/`, or a followed redirect that ended there. The session
 * expired mid-use (the boot-time probe in `PlaywrightSession.getContext()`
 * only runs once per context).
 *
 * A subclass of `SessionExpiredError` so anything that already classifies
 * auth failures keeps doing so, with its own message: the credentials may be
 * fine — the cookie simply aged out. `PlaywrightBackend` read atoms catch it,
 * invalidate the session, log in again and retry ONCE; a second sign-in page
 * surfaces as this error. It must never be parsed as a page with zero rows —
 * a list that reads empty on an expired session made `connect_list_programs`
 * report 0 programs where there were 9 (dimagi-internal/ace#3312).
 *
 * `retried` is set once a retry wrapper has already re-logged-in for this
 * failure, so an enclosing wrapper does not log in a second time.
 */
export class ConnectLoginRedirectError extends SessionExpiredError {
  retried = false;
  constructor(public readonly where: string) {
    super();
    this.message =
      `Connect answered ${where} with its sign-in page (/accounts/login/): the ` +
      'session expired mid-use. Read atoms re-login and retry once automatically; ' +
      'seeing this means the retry also landed on the sign-in page. ' +
      REMEDIATION_ORDER;
  }
}

/**
 * Connect HQ-OAuth auto-login was attempted with credentials but failed.
 *
 * `stage` distinguishes WHERE in the OAuth dance it broke:
 *   - `hq-creds`: HQ rejected the username/password (still on HQ login form
 *     after submit) — almost always a wrong-creds issue.
 *   - `oauth-consent`: HQ accepted creds and redirected to /oauth/authorize/
 *     but the consent click never returned to Connect — selector drift, or
 *     a new consent screen.
 *   - `unknown`: pre-existing flow break before we could classify it.
 *
 * Distinguished from `SessionExpiredError` so callers can tell "you have no
 * creds configured" from "your creds are wrong" — the fix differs.
 */
export class ConnectLoginFailedError extends ConnectError {
  constructor(
    public username: string,
    public stage: 'hq-creds' | 'oauth-consent' | 'unknown' = 'unknown',
  ) {
    super(
      `Connect HQ-OAuth login failed at stage "${stage}" for ${username}. ` +
        REMEDIATION_ORDER,
    );
  }
}

/**
 * HQ errors for a cluster that is NOT the one Connect's OAuth signs in
 * through (EU today). `SessionExpiredError`'s text names the US keys
 * (`ACE_HQ_USERNAME/ACE_HQ_PASSWORD`) and says they are unset — false on a
 * cluster whose own keys are what matter, and the remedy it gives
 * (`/ace:setup --force-env` + restart) cannot help (dimagi-internal/ace#3313).
 * These name the cluster's own `ACE_HQ_<SERVER>_*` keys instead.
 */
function clusterKeys(server: string): string {
  const p = `ACE_HQ_${server.toUpperCase()}`;
  return `${p}_USERNAME / ${p}_PASSWORD`;
}

/**
 * A session-only HQ view (release, make_build, form source/patch, copy_app,
 * multimedia, api_keys) on a cluster that has only an API key: there is no
 * web session to sign in to, so no retry can help. Not a `SessionExpiredError`
 * on purpose — retry wrappers must not loop on it.
 */
export class HqWebSessionUnavailableError extends ConnectError {
  constructor(
    public readonly server: string,
    public readonly missing: string[],
  ) {
    super(
      `CommCare HQ server "${server}" answered with its sign-in page: this atom drives a ` +
        `session-only HQ view, and server "${server}" has only an API key, which those views ` +
        `refuse. ${missing.join(' and ')} ${missing.length === 1 ? 'is' : 'are'} not set, so ACE ` +
        `cannot sign in to it. Set ${clusterKeys(server)} in ACE's Canopy vault, run ` +
        '`/ace:setup --force-env`, then fully restart Claude Code.',
    );
  }
}

/** A cluster's direct HQ sign-in (`/accounts/login/`) did not leave the login form. */
export class HqClusterLoginFailedError extends ConnectError {
  constructor(
    public readonly server: string,
    public readonly baseUrl: string,
    public readonly username: string,
    detail: string,
  ) {
    super(
      `Sign-in to CommCare HQ server "${server}" (${baseUrl}/accounts/login/) as ${username} ` +
        `failed (${detail}). ${clusterKeys(server)} are set; check that they are current in ` +
        "ACE's Canopy vault (wrong, rotated or locked account), then `/ace:setup --force-env` " +
        'and a full Claude Code restart.',
    );
  }
}

/** A fresh sign-in to a non-Connect cluster still landed on its login page. */
export class HqClusterSessionExpiredError extends ConnectError {
  constructor(
    public readonly server: string,
    public readonly baseUrl: string,
    public readonly username: string,
  ) {
    super(
      `CommCare HQ server "${server}" (${baseUrl}) answered with its sign-in page even after ` +
        `a fresh sign-in as ${username} (${clusterKeys(server)} are set). The account may lack ` +
        'access to this project space, or HQ rejected the session; check the account in ' +
        "ACE's Canopy vault and its role in the space.",
    );
  }
}

export class CsrfTokenMissingError extends ConnectError {
  retryable = true;
  constructor() {
    super('CSRF token missing or stale; refetching.');
  }
}

export class HttpError extends ConnectError {
  constructor(
    public status: number,
    public path: string,
    public body: string,
    public contentType?: string,
  ) {
    const summary =
      status >= 500 ? summarizeServerErrorBody(body, contentType) : body.slice(0, 200);
    super(`HTTP ${status} ${path}: ${summary}`);
    this.retryable = status >= 500 || status === 429;
  }
}

/**
 * Extract a useful summary from a Connect server-error response body.
 *
 * Background: when Connect (Django) returns 5xx, the body is typically a
 * large HTML page — a debug stack trace in dev, a generic "Server Error
 * (500)" page in prod, sometimes a Sentry event id embedded in JS init.
 * Slicing the first 200 chars of that body (the previous behavior of
 * `HttpError`) shows `<!DOCTYPE html><html><head>...` and is useless for
 * triage. This helper digs out the parts a human or agent actually wants
 * to see in the error message.
 *
 * Order of attempts:
 *   1. JSON error body (`detail` / `error` / `message` field)
 *   2. Django DEBUG=True page — `<pre class="exception_value">…</pre>`
 *      plus `Exception Type` cell from the technical-500 template
 *   3. `<title>`, `<h1>`, and Sentry event id from a generic 500 page
 *   4. Plain-text fallback (strip tags, collapse whitespace)
 *
 * Output is capped at ~300 chars so it stays readable in MCP tool errors
 * and surfaces in the agent's transcript without dwarfing the message.
 */
export function summarizeServerErrorBody(body: string, contentType?: string): string {
  if (!body) return '(empty body)';
  const trimmed = body.trim();

  // 1. JSON
  const looksJson =
    contentType?.toLowerCase().includes('application/json') ||
    (trimmed.startsWith('{') && trimmed.endsWith('}'));
  if (looksJson) {
    try {
      const obj = JSON.parse(trimmed) as Record<string, unknown>;
      const detail = obj.detail ?? obj.error ?? obj.message;
      if (typeof detail === 'string' && detail) return detail.slice(0, 300);
      return JSON.stringify(obj).slice(0, 300);
    } catch {
      /* fall through to HTML heuristics */
    }
  }

  // 2. Django DEBUG=True technical-500 page
  const excValue = body.match(
    /<pre[^>]*class=["']exception_value["'][^>]*>([\s\S]*?)<\/pre>/,
  );
  if (excValue) {
    const exc = stripTags(excValue[1]).trim();
    const excType = body.match(
      /<th>\s*Exception Type:\s*<\/th>\s*<td[^>]*>([\s\S]*?)<\/td>/,
    );
    const type = excType ? stripTags(excType[1]).trim() : '';
    return (type ? `${type}: ${exc}` : exc).slice(0, 300);
  }

  // 3. Generic 500 page — title + h1 + sentry id
  const titleMatch = body.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? stripTags(titleMatch[1]).trim() : '';
  const h1Match = body.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  const h1 = h1Match ? stripTags(h1Match[1]).trim() : '';
  const sentryMatch = body.match(
    /sentry[-_]?event[-_]?id["']?\s*[:=]\s*["']?([a-f0-9]{16,})/i,
  );

  const parts: string[] = [];
  if (title) parts.push(title);
  if (h1 && h1 !== title) parts.push(h1);
  if (sentryMatch) parts.push(`sentry=${sentryMatch[1].slice(0, 32)}`);

  if (parts.length > 0) return parts.join(' | ').slice(0, 300);

  // 4. Last-resort plain-text strip
  return stripTags(body).replace(/\s+/g, ' ').trim().slice(0, 200) || '(unparseable body)';
}

function stripTags(s: string): string {
  return s
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

/**
 * Connect rejected a form post with Django form-validation errors.
 *
 * `validationErrors` is the flat list (legacy callers and human messages).
 * `fieldErrors` (when present) is the structured map keyed by Django field name
 * — e.g. `{ api_key: ['Select a valid choice…'], hq_server: ['Required'] }`.
 *
 * Agents and skills should prefer `fieldErrors` so they can react to specific
 * fields (e.g. "api_key wasn't a valid int FK → call connect_register_hq_api_key
 * first") rather than scraping prose out of the joined message.
 */
export class ConnectValidationError extends ConnectError {
  public fieldErrors?: Record<string, string[]>;
  constructor(
    public validationErrors: string[],
    fieldErrors?: Record<string, string[]>,
  ) {
    super(`Connect rejected request: ${validationErrors.join('; ')}`);
    if (fieldErrors && Object.keys(fieldErrors).length > 0) {
      this.fieldErrors = fieldErrors;
    }
  }

  /** Structured payload for MCP responses. */
  toJSON(): {
    error: 'validation_error';
    message: string;
    errors: string[];
    fields?: Record<string, string[]>;
  } {
    return {
      error: 'validation_error',
      message: this.message,
      errors: this.validationErrors,
      ...(this.fieldErrors ? { fields: this.fieldErrors } : {}),
    };
  }
}

/**
 * The server returned a 302 success-redirect for a write, but a follow-up
 * read confirmed the entity was not persisted. Connect's payment_unit/create
 * is the canonical case: a missing-or-malformed required form field
 * (e.g. unmapped `required_deliver_units` checkbox value) yields a 302 to
 * the opp detail page with a Django-messages "Invalid Data" cookie and
 * **no created object**. Retrying with identical args reproduces the
 * silent drop deterministically — there is nothing transient about it.
 *
 * Non-retryable. The agent should surface diagnostics (form fields posted,
 * available checkbox-value mapping) and either fix the args or fall back
 * to the documented Playwright workaround. See
 * `skills/connect-opp-setup/SKILL.md § payment_unit silent drop`.
 *
 * Added 2026-04-30 after the turmeric e2e session retried 3× on this exact
 * shape, blocking Phase 4 for ~5 minutes before the agent gave up.
 */
export class ConnectSilentRejectError extends ConnectError {
  retryable = false;
  constructor(
    public path: string,
    public posted: Record<string, string | string[]>,
    public diagnostics: string,
  ) {
    super(
      `Connect ${path} silently rejected the create: 302 redirect with no persisted entity. ` +
        `This is non-retryable — same args will reproduce. ${diagnostics}`,
    );
  }

  toJSON(): {
    error: 'silent_reject';
    message: string;
    path: string;
    posted: Record<string, string | string[]>;
    retryable: false;
  } {
    return {
      error: 'silent_reject',
      message: this.message,
      path: this.path,
      posted: this.posted,
      retryable: false,
    };
  }
}

/**
 * A requested verification flag has no corresponding input on the LIVE
 * `verification_flags_config/` page, so posting it would enforce nothing
 * (dimagi-internal/ace#1013).
 *
 * Why this is fail-loud rather than a warning: Connect's form silently drops
 * unrecognized POST keys and still redirects 302, so the atom used to return
 * `{ok: true}` for a flag it had not set. Every ACE run from 2026-06-06 to
 * 2026-07-28 reported "verification flags configured" in its Phase 4 summary
 * and its `connect-opp-setup.md`, with `INITIAL_FORMS: 0` on every
 * opportunity — no run had ever persisted one. The artifact was wrong in a
 * way no downstream phase re-checked, and the Work Order promised those
 * checks to a partner.
 *
 * The support test reads the FETCHED PAGE, never a hardcoded list, so the
 * guard relaxes by itself if Connect restores a field — "close the loop to
 * the source of truth" rather than another list to age.
 */
export class UnsupportedVerificationFlagError extends ConnectError {
  retryable = false;
  constructor(
    public path: string,
    public unsupported: { flag: string; expected_input: string }[],
  ) {
    super(
      `Connect's verification form at ${path} has no input for: ` +
        unsupported.map((u) => `${u.flag} (expected input ${u.expected_input})`).join(', ') +
        `. Posting these would be dropped server-side and this atom would still ` +
        `return ok — so they are refused instead. Per ace#1013 only ` +
        `form_field_rules, form_submission_start/end and the per-deliver-unit ` +
        `duration are backed by live fields; form_field_rules is the ONLY ` +
        `surface that enforces a PDD Evidence-Model Layer A predicate ` +
        `server-side. Drop the unsupported flags (or express the intent as a ` +
        `form_field_rules rule) and re-run.`,
    );
  }

  toJSON(): {
    error: 'unsupported_verification_flag';
    message: string;
    path: string;
    unsupported: { flag: string; expected_input: string }[];
    retryable: false;
  } {
    return {
      error: 'unsupported_verification_flag',
      message: this.message,
      path: this.path,
      unsupported: this.unsupported,
      retryable: false,
    };
  }
}

/**
 * `createOpportunity` was asked to put the opportunity in an org OTHER than the
 * acting org, on a path that cannot do that.
 *
 * The HTML `/a/<org>/opportunity/init/` wizard has no holding-org field: it
 * creates the opportunity under the org in its URL. Until 2026-09-26 the
 * Playwright fallback logged a `console.warn` and created the opportunity under
 * the ACTING (PM) org anyway — and a wrong holding org is unrepairable:
 * `target_organization_slug` is create-time only and `connect_update_opportunity`
 * carries no org field. Phase 4 now DEPENDS on the holding org being the
 * configured NM org (ace#2419 — the PM-only verification-rules page serves only
 * when request org != holding org; observed spark-facilitator/20260925-1536), so
 * a silent fallback to the PM org would quietly recreate that defect on every
 * run where the REST path failed. Refuse instead.
 */
export class CrossOrgCreateUnsupportedError extends ConnectError {
  retryable = false;
  constructor(
    public acting_org: string,
    public target_org: string,
  ) {
    super(
      `createOpportunity: target_organization_slug='${target_org}' differs from the acting ` +
        `organization_slug='${acting_org}', and this path (the HTML init wizard) can only create ` +
        `the opportunity under '${acting_org}'. Refusing: an opportunity created under the wrong ` +
        `org can never be reassigned (target_organization_slug is create-time only; ` +
        `connect_update_opportunity has no org field). Create it through the REST automation API ` +
        `(POST /api/programs/<id>/opportunities/), which honours the holding org — see ace#2419.`,
    );
  }

  toJSON() {
    return {
      error: 'cross_org_create_unsupported' as const,
      message: this.message,
      acting_org: this.acting_org,
      target_org: this.target_org,
      retryable: false as const,
    };
  }
}

/**
 * The verification-rules page is PM-ONLY, and the org in this request is the
 * opportunity's HOLDING org.
 *
 * Upstream `verification_flags_config` redirects to `opportunity:detail` unless
 * `request.is_opportunity_pm`, which is
 * `_can_manage_opportunity(...) and request.org.id != opportunity.organization_id`
 * (`commcare_connect/program/utils.py`). So the page serves ONLY at the
 * program-manager org's URL of an opportunity HELD BY A DIFFERENT org.
 *
 * Before this error the atom followed the redirect, parsed the detail page,
 * found no formset inputs, and blamed the payload ("has no input for
 * form_field_rules") — or, with an empty `flags`, POSTed into the redirect and
 * returned `{ok:true}` having written nothing. Observed on
 * spark-facilitator/20260925-1536 (self-managed opp, ace#2419) and reproduced
 * 2026-09-26 at the NM-org URL of an NM-held probe opportunity, where the same
 * rule then SAVED at the PM-org URL (`form_field_rules_saved: 1`).
 */
export class VerificationPagePmOnlyError extends ConnectError {
  retryable = false;
  constructor(
    public path: string,
    public organization_slug: string,
    public location: string | undefined,
  ) {
    super(
      `Connect's verification-rules page ${path} redirected (to ${location ?? 'the opportunity detail page'}) ` +
        `instead of serving: it is PM-only. It serves only when the requesting org manages the ` +
        `program AND is not the org holding the opportunity (is_opportunity_pm: request.org != ` +
        `opportunity.organization). Call this at the PROGRAM-MANAGER org's URL of an opportunity held ` +
        `by a different (network-manager) org. A self-managed opportunity (held by the PM org itself) ` +
        `can never carry verification rules — ace#2419.`,
    );
  }

  toJSON() {
    return {
      error: 'verification_page_pm_only' as const,
      message: this.message,
      path: this.path,
      organization_slug: this.organization_slug,
      location: this.location,
      retryable: false as const,
    };
  }
}

/**
 * A `connect_set_verification_flags` call would move — or did move — an
 * EXISTING `form_json` rule onto a different deliver unit (dimagi-internal/ace#2863).
 *
 * The atom is additive: every call re-posts every persisted rule row. Connect
 * renders a rule's `deliver_unit` as a checkbox group, and the old scrape read
 * the LAST box on the page instead of the CHECKED one, so any second call
 * silently re-pointed every payment rule at one deliver unit — the once-only
 * `paid_slot` stops came off every other unit and repeat visits were paid
 * again, while `form_field_rules_saved` reported the same count.
 *
 * The replay is now checked against an independent read of the persisted rules
 * twice: BEFORE the POST (`phase: 'pre_write'` — nothing was sent) and from a
 * fresh GET AFTER it (`phase: 'post_write'` — the write landed and the listed
 * rules are now wrong; repair them in the Connect UI before any visit is paid).
 */
export class VerificationRuleDeliverUnitChangedError extends ConnectError {
  retryable = false;
  constructor(
    public path: string,
    public phase: 'pre_write' | 'post_write',
    public changed: Array<{ id: string; name: string; before: string[]; after: string[] }>,
  ) {
    super(
      `connect_set_verification_flags ${phase === 'pre_write' ? 'refused to POST: the replay would move' : 'POSTed and the read-back shows it MOVED'} ` +
        `${changed.length} existing verification rule(s) to a different deliver unit on ${path}: ` +
        changed.map((c) => `rule ${c.id} "${c.name}" [${c.before.join(',')}] -> [${c.after.join(',')}]`).join('; ') +
        (phase === 'post_write'
          ? '. The rules above are now attached to the wrong deliver unit — fix them in the Connect UI before any visit is paid. '
          : '. Nothing was written. ') +
        'An existing rule\'s deliver unit must never change on replay (dimagi-internal/ace#2863).',
    );
  }

  toJSON() {
    return {
      error: 'verification_rule_deliver_unit_changed' as const,
      message: this.message,
      path: this.path,
      phase: this.phase,
      changed: this.changed,
      retryable: false as const,
    };
  }
}

/**
 * dimagi-internal/ace#2945 — `connect_set_verification_flags` wrote
 * `deliver_unit_checks[].duration_minutes` and returned `ok: true` with no
 * evidence the floor persisted. The atom now reads the deliver_unit formset
 * back after the POST; a requested duration that does not read back on its
 * deliver unit (a different value, or no row for that unit at all — the write
 * loop only touches rows already on the page) throws this instead of `ok`.
 */
export class VerificationDurationNotPersistedError extends ConnectError {
  retryable = false;
  constructor(
    public path: string,
    public mismatches: Array<{ deliver_unit_id: number; requested_minutes: number; persisted_minutes: number | null }>,
  ) {
    super(
      `connect_set_verification_flags POSTed but the read-back of ${path} does not show ` +
        `${mismatches.length} requested deliver-unit duration(s): ` +
        mismatches
          .map((m) =>
            `deliver unit ${m.deliver_unit_id} requested ${m.requested_minutes} min, read back ` +
            (m.persisted_minutes == null ? 'NO ROW for that unit' : `${m.persisted_minutes} min`),
          )
          .join('; ') +
        '. A duration with no row means the deliver unit is not on this opportunity\'s verification page ' +
        '(check the id against connect_list_deliver_units `server_id`) (dimagi-internal/ace#2945).',
    );
  }

  toJSON() {
    return {
      error: 'verification_duration_not_persisted' as const,
      message: this.message,
      path: this.path,
      mismatches: this.mismatches,
      retryable: false as const,
    };
  }
}

/**
 * Connect re-rendered `/register/organization/` (200) instead of redirecting,
 * i.e. `OrganizationCreateForm` rejected the POST. Nothing was created. The
 * common case is `name`: "An organization with this name already exists." —
 * an org of that name exists that the caller is NOT a member of, since a
 * same-named org the caller belongs to is returned as `created: false` before
 * any POST (dimagi-internal/ace#3170).
 */
export class OrganizationCreateRejectedError extends ConnectError {
  retryable = false;
  constructor(
    public organization_name: string,
    public validationErrors: string[],
    public fieldErrors: Record<string, string[]>,
  ) {
    super(
      `Connect refused to create organization "${organization_name}": ${validationErrors.join('; ') || 'form re-rendered with no parsable error'}. ` +
        'Nothing was created (dimagi-internal/ace#3170).',
    );
  }

  toJSON() {
    return {
      error: 'organization_create_rejected' as const,
      message: this.message,
      organization_name: this.organization_name,
      errors: this.validationErrors,
      fields: this.fieldErrors,
      retryable: false as const,
    };
  }
}
