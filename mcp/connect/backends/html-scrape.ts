/**
 * HTML-scrape helpers for the Connect Playwright backend.
 *
 * Each helper is a pure function with a unit test against a fixture in
 * test/fixtures/connect-html/. When Connect changes a template upstream,
 * the corresponding regex test fails first — integration tests don't have to.
 *
 * All regex anchors below are confirmed against fixtures captured 2026-04-28
 * from /a/<org>/program/ (and friends).
 */

import type { DeliveryType, ProgramListRow, Opportunity, Invite, DeliverUnit, PaymentUnit, WorkerLearnRow, WorkerDeliverRow } from '../types.js';
import { extractHtmlCsrfToken } from '../../../lib/html-csrf.js';

/**
 * Extract Connect's CSRF token from a rendered HTML page.
 *
 * Connect runs Django with `CSRF_USE_SESSIONS=True` (no `Set-Cookie:
 * csrftoken=...` header), so the token must come from the body. Two
 * shapes have shipped, in order of recency:
 *
 *   1. **`hx-headers` on `<body>`** (current, verified 2026-05-06): every
 *      HTMX request inherits a `X-CSRFToken` header from a body-level
 *      attribute. Connect's templates moved here at some point between
 *      0.13.24 (when this function shipped) and 0.13.30. This is the
 *      canonical path now: any authed page renders `<body
 *      hx-headers='{"X-CSRFToken": "..."}'>` and the token is good for
 *      every form on that page and for the `X-CSRFToken` header that
 *      ACE's REST backend sends.
 *
 *   2. **`<input type="hidden" name="csrfmiddlewaretoken">`** (legacy):
 *      Django's `{% csrf_token %}` template tag's default rendering.
 *      Some fixture-era pages still match this; kept as a fallback so
 *      pre-template-migration fixtures continue to verify.
 *
 * Returns the first match, hx-headers preferred. Surfaced 2026-05-06
 * via `csrfmiddlewaretoken not found in Connect HTML after auth` on a
 * clean machine — the 0.13.24 single-pattern match didn't see the new
 * shape.
 */
export function extractFormCsrfToken(html: string): string | undefined {
  // hx-headers first, then the hidden input in either attribute order — the
  // shared extractor (lib/html-csrf.ts).
  return extractHtmlCsrfToken(html, { preferHxHeaders: true });
}

/**
 * The organization slugs offered by Connect's `/users/select_organization/`
 * page (`<select name="organization">` options, the empty placeholder
 * dropped). Since 2026-12 an authenticated `/accounts/login/` lands there,
 * and that page carries no CSRF token (ace#3702).
 */
export function extractOrganizationSlugs(html: string): string[] {
  const select = /<select\b[^>]*\bname=["']organization["'][^>]*>([\s\S]*?)<\/select>/i.exec(html);
  if (!select) return [];
  const out: string[] = [];
  for (const m of select[1].matchAll(/<option\b[^>]*\bvalue=["']([^"']*)["']/gi)) {
    const v = m[1].trim();
    if (v && /^[A-Za-z0-9_-]+$/.test(v) && !out.includes(v)) out.push(v);
  }
  return out;
}

/**
 * The entity set Django's `escape()` emits, mapped back to the character it
 * escaped. Deliberately EXACTLY that set (plus `&#39;`, the apostrophe form
 * Django emitted before 3.0) — decoding anything wider would start rewriting
 * text a user genuinely stored, since Django renders every other character
 * literally.
 */
const DJANGO_ESCAPE_ENTITIES: Record<string, string> = {
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#x27;': "'",
  '&#39;': "'",
  '&amp;': '&',
};

/** One alternation over every entity above; see {@link decodeHtmlEntities}. */
const DJANGO_ESCAPE_ENTITY_RE = /&(?:lt|gt|quot|amp|#x27|#39);/g;

/**
 * Reverse Django's autoescape by EXACTLY ONE LEVEL.
 *
 * Connect renders every form field through Django's autoescape, so a stored
 * `Spark's M&E` comes back down the wire as `Spark&#x27;s M&amp;E`. Any
 * scraper that reads those fields without decoding returns the escaped text
 * verbatim (a lossy read) — and, worse, the read-modify-write update paths in
 * `playwright.ts` re-POST the un-changed fields straight from that read, so
 * Django stores the escaped form and escapes it AGAIN on the next render.
 * Each update then adds a level: `&#x27;` → `&amp;#x27;` → `&amp;amp;#x27;`.
 * Confirmed live on three `ai-demo-space` programs (dimagi-internal/ace#1140).
 *
 * **Single-pass, never fixed-point — this is load-bearing.** Decoding to a
 * fixed point would turn a legitimately-stored `&#x27;` (rendered
 * `&amp;#x27;`) into an apostrophe, silently corrupting data in the other
 * direction. One pass is the exact inverse of one `escape()`.
 *
 * The single-alternation regex is what makes that structural rather than
 * order-dependent: `String.prototype.replace` scans left-to-right and never
 * re-scans what it substituted, so `&amp;#x27;` matches `&amp;` at index 0,
 * emits `&`, and resumes at `#x27;` — which has no leading `&` to match.
 * Result: `&#x27;`, one level decoded. (The sequential-`.replace()` form this
 * grew out of got the same answer only because `&amp;` was applied LAST;
 * hoisting it first would have decoded two levels in one pass. The
 * alternation removes that footgun entirely.)
 */
export function decodeHtmlEntities(s: string): string {
  return s.replace(DJANGO_ESCAPE_ENTITY_RE, (m) => DJANGO_ESCAPE_ENTITIES[m]);
}

/** Extract a UUID from a redirect Location like `/a/<org>/program/<uuid>/...`. */
export function extractUuidFromPath(loc: string, segment: string): string | undefined {
  const m = loc.match(new RegExp(`/${segment}/([a-f0-9-]{36})(?:/|$)`));
  return m?.[1];
}

/**
 * Normalise a delivery-type LABEL for local matching: lowercase,
 * non-alphanumerics → single hyphens, trimmed.
 *
 * **This is a matcher, not a value you may send to Connect.** It exists so
 * ACE can line a human-written string ("Turmeric Market Study", or a PDD's
 * `connect_delivery_type: turmeric-market-study`) up against the labels the
 * programme-create form renders. The result is ACE's own normalisation of
 * ACE's own text — it is NOT `ProgramDeliveryType.slug`, which lives in
 * Connect's database and is editable independently of the display name.
 *
 * jjackson/ace#835 closed COMPLETED by shipping this derivation AS the slug
 * on every `connect_list_delivery_types` row. It was indistinguishable from
 * a working fix for the 18 delivery types whose real slug happened to equal
 * `slugify(label)`, and produced no working `delivery_type` value at all for
 * the 19th (dimagi-internal/ace#2865, "Turmeric Market Study", observed
 * 2026-10-12 on turmeric-market-study-ghana/20261012-1749). The form page
 * carries no slug anywhere — a `grep -c slug` over the captured
 * programme-init fixture returns `0`, pinned by
 * `test/mcp/connect/unit/delivery-type-resolution.test.ts` — so there is
 * nothing here to read one from, and a derivation cannot stand in.
 */
export function normalizeDeliveryTypeLabel(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * Parse Connect's `<select name="delivery_type">` options into a typed list.
 * Skips the placeholder option (value="").
 *
 * Each row carries exactly what the page actually states: the int FK
 * (`<option value>`) and the display name. **No `slug`** — see
 * `normalizeDeliveryTypeLabel` above for why a derived one was worse than
 * none. The int FK is the value the HTML create form accepts, and since
 * dimagi-internal/ace#2865 it is the value `connect_create_program` routes on.
 */
export function parseDeliveryTypeOptions(html: string): DeliveryType[] {
  const selectMatch = html.match(/<select[^>]*name="delivery_type"[^>]*>([\s\S]*?)<\/select>/);
  if (!selectMatch) return [];
  const out: DeliveryType[] = [];
  for (const m of selectMatch[1].matchAll(/<option\s+value="(\d+)"[^>]*>\s*([^<]+?)\s*<\/option>/g)) {
    const id = Number(m[1]);
    const name = m[2].replace(/\s+/g, ' ').trim();
    if (Number.isFinite(id) && name && name !== '---------') {
      out.push({ id, name });
    }
  }
  return out;
}

/**
 * Parse Connect's program list page into Program records. Each row is a card:
 *
 *   <p class="card_title">NAME</p>
 *   <p class="card_description ...">DESCRIPTION</p>
 *   <button hx-get="/a/<org>/program/<uuid>/edit" ...>
 *
 * We anchor on the edit-button URL for the UUID (it always exists for
 * admin-side rows), then walk back to find the card_title in the same card
 * container. The pure-string approach: scan card containers, then within
 * each one extract uuid + name + description.
 */
export function parseProgramsList(html: string): ProgramListRow[] {
  const out: ProgramListRow[] = [];
  // Match each program card. The row container has `x-data="{showOpp: ...}"`
  // and contains card_title, card_description, and an edit button URL.
  const cardRegex = /<div[^>]*x-data="{showOpp[^"]*"[^>]*>([\s\S]*?)(?=<div[^>]*x-data="{showOpp|<\/div>\s*<\/div>\s*<\/div>)/g;
  for (const card of html.matchAll(cardRegex)) {
    const body = card[1];
    const titleMatch = body.match(/<p class="card_title"[^>]*>([\s\S]*?)<\/p>/);
    const descMatch = body.match(/<p class="card_description[^"]*"[^>]*>([\s\S]*?)<\/p>/);
    const uuidMatch = body.match(/\/program\/([a-f0-9-]{36})\/edit/);
    if (titleMatch && uuidMatch) {
      out.push({
        id: uuidMatch[1],
        // Entity-decoded for the same reason the edit-form scrape is
        // (dimagi-internal/ace#1140): the card body is autoescaped, so a
        // program literally named `Spark's …` renders as `Spark&#x27;s …`.
        // `listPrograms(name)` substring-matches against THIS value, and
        // connect-program-setup reads a miss as "no program exists" and mints
        // a duplicate — the read-side sibling of the update-path ratchet.
        name: decodeHtmlEntities(titleMatch[1].replace(/<[^>]+>/g, '').trim()),
        description: decodeHtmlEntities(descMatch?.[1].replace(/<[^>]+>/g, '').trim() ?? ''),
        // Fields not displayed on the list view are `null`, NOT typed zeros:
        // a caller cannot distinguish `budget: 0` from "unhydrated"
        // (jjackson/ace#1089). Hydrate via getProgram() when real values
        // are needed; listPrograms() does this for name-filtered rows.
        delivery_type: null,
        budget: null,
        currency: null,
        country: null,
        start_date: null,
        end_date: null,
      });
    }
  }
  return out;
}

/** One row of Connect's opportunity list page — only what that page carries. */
export interface OpportunityListRow {
  id: string;
  name: string;
  /**
   * The HOLDING organization's display NAME (not slug). Rendered only by the
   * program-manager table (`record.organization.name`); absent on the non-PM
   * table, where the viewing org is the holder. This is the value the old
   * parser mislabelled `short_description` (dimagi-internal/ace#2506) — the
   * list page never carries the short description.
   */
  holding_organization_name?: string;
  /** The Program column (`program_name`), when the page has one. */
  program_name?: string;
}

/**
 * Thrown when the opportunity list page has data rows but its `<thead>` has
 * no "Opportunity" column. Same class-level preventer as
 * {@link PaymentUnitTableSchemaError}: name the drift, never guess a position.
 */
export class OpportunityListSchemaError extends Error {
  constructor(public readonly seen_headers: string[]) {
    super(
      `opportunity list table has rows but no "Opportunity" header. ` +
        `Headers seen: [${seen_headers.map((h) => `"${h}"`).join(', ')}]. ` +
        `Update parseOpportunitiesList (mcp/connect/backends/html-scrape.ts) against the live ` +
        `/a/<org>/opportunity/ HTML (dimagi-internal/ace#2506).`,
    );
    this.name = 'OpportunityListSchemaError';
  }
}

/** The detail-page anchor for an opportunity: `/a/<org>/opportunity/<uuid>/` and nothing after. */
const OPP_DETAIL_ANCHOR =
  /<a\s+[^>]*href=["']?\/a\/[^/"'\s>]+\/opportunity\/([a-f0-9-]{36})\/?(?=["'\s>])[^>]*>([\s\S]*?)<\/a>/;

function oppListText(raw: string): string {
  return decodeHtmlEntities(raw.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim());
}

/** Parse one opportunity-column cell (either table variant) into a row. */
function parseOpportunityCell(cell: string): Omit<OpportunityListRow, 'program_name'> | undefined {
  const a = cell.match(OPP_DETAIL_ANCHOR);
  if (!a) return undefined;
  const ps = [...a[2].matchAll(/<p[^>]*>([\s\S]*?)<\/p>/g)].map((p) => oppListText(p[1]));
  const name = ps.length > 0 ? ps[0] : oppListText(a[2]);
  if (!name) return undefined;
  return { id: a[1], name, ...(ps[1] ? { holding_organization_name: ps[1] } : {}) };
}

/**
 * Parse Connect's opportunity list page (`/a/<org>/opportunity/`).
 *
 * **Two table layouts, chosen by the VIEWING org** (`OpportunityList.get_table_class`,
 * commcare_connect/opportunity/views.py): `ProgramManagerOpportunityTable` for a
 * program-manager org, `OpportunityTable` otherwise. Their opportunity cells
 * differ (commcare_connect/opportunity/tables.py):
 *
 *   PM:     <a href=/a/<org>/opportunity/<uuid>/ class="flex flex-col …">
 *             <p class="text-sm …">NAME</p><p class="text-xs …">HOLDING ORG NAME</p></a>
 *   non-PM: <div class="flex …"><a href="/a/<org>/opportunity/<uuid>/">NAME</a></div>
 *
 * Until dimagi-internal/ace#2506 this anchored on `flex flex-col`, so the
 * non-PM page (e.g. a network-manager org holding an opportunity in another
 * org's program) parsed to ZERO rows, and on the PM page the holding org's
 * name came back as `short_description`. Live fixtures of both:
 * `test/fixtures/connect-html/ace-{pm,nm}-org-opp-list-held-by-nm.html`.
 *
 * The opportunity column is resolved by `<thead>` LABEL, not by class or
 * position; within it the row is the detail-page anchor. The row-actions menu
 * repeats that anchor ("View Opportunity"), which is why a whole-page anchor
 * scan is not used when a table is present. With no `<thead>` at all (the
 * bare-anchor shape older tests use) it falls back to scanning detail anchors.
 */
export function parseOpportunitiesList(html: string): OpportunityListRow[] {
  const out: OpportunityListRow[] = [];
  const theadMatch = html.match(/<thead[^>]*>([\s\S]*?)<\/thead>/);
  if (theadMatch) {
    const headers = [...theadMatch[1].matchAll(/<th[^>]*>([\s\S]*?)<\/th>/g)].map((h) =>
      normalizeHeaderLabel(h[1]),
    );
    const body = html.slice(theadMatch.index! + theadMatch[0].length);
    const rows = [...body.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)]
      .map((r) => [...r[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((c) => c[1]))
      // The empty-state row is a single colspan cell ("No Opportunities created yet.").
      .filter((cells) => cells.length > 1);
    if (rows.length === 0) return [];
    const oppIdx = headers.indexOf('opportunity');
    if (oppIdx < 0) throw new OpportunityListSchemaError(headers);
    const programIdx = headers.indexOf('program');
    for (const cells of rows) {
      const row = parseOpportunityCell(cells[oppIdx] ?? '');
      if (!row) continue;
      const program = programIdx >= 0 && cells[programIdx] !== undefined ? oppListText(cells[programIdx]) : '';
      out.push({ ...row, ...(program && program !== '--' ? { program_name: program } : {}) });
    }
  } else {
    for (const m of html.matchAll(new RegExp(OPP_DETAIL_ANCHOR.source, 'g'))) {
      const row = parseOpportunityCell(m[0]);
      if (row) out.push(row);
    }
  }
  const seen = new Set<string>();
  return out.filter((o) => (seen.has(o.id) ? false : (seen.add(o.id), true)));
}

/**
 * Parse Connect's per-program invites list (legacy HTML table; the REST
 * `GET /api/programs/{id}/applications/` endpoint hasn't shipped yet).
 *
 * The row carries the program-application UUID in `data-invite-id` /
 * `data-membership-id`, the LLO org slug in a `data-org` cell, and a
 * status badge. Status values map to `ProgramApplicationStatus`.
 */
/**
 * Scope `html` (the PM org's `/a/<org>/program/` page) to ONE programme's card.
 *
 * Card layout, read off the live page 2026-10-15:
 *   title → description → invite <form> → status counters → application rows
 * so a card runs from its OWN invite-form action forward to the NEXT card's.
 * (Slicing the other way — previous form to this one — is off by one and
 * attributes each card's rows to its neighbour, which is how the reissued
 * programme first read as `Accepted 1`.)
 *
 * Returns null when the programme has no card on this page.
 */
export function sliceProgramCard(html: string, programId: string): string | null {
  const anchors = [...html.matchAll(/action="\/a\/[^"]+\/program\/([0-9a-f-]{36})\/invite"/g)]
    .map((m) => ({ id: m[1], at: m.index as number }))
    .sort((a, b) => a.at - b.at);
  const i = anchors.findIndex((a) => a.id === programId);
  if (i === -1) return null;
  return html.slice(anchors[i].at, i + 1 < anchors.length ? anchors[i + 1].at : html.length);
}

/**
 * The `Invited → Applied → Accepted` funnel counters on a programme card.
 * Absent keys mean the card did not render that counter.
 */
export function parseProgramApplicationCounters(
  html: string,
  programId: string,
): Partial<Record<'invited' | 'applied' | 'accepted', number>> {
  const card = sliceProgramCard(html, programId);
  const out: Partial<Record<'invited' | 'applied' | 'accepted', number>> = {};
  if (!card) return out;
  for (const m of card.matchAll(/<h6>(Invited|Applied|Accepted)<\/h6>\s*<p>(\d+)<\/p>/g)) {
    out[m[1].toLowerCase() as 'invited'] = Number(m[2]);
  }
  return out;
}

/**
 * The programme card's invite `<select name="organization">` on the PM home:
 * `{% for org in organizations %}<option value="{{ org.slug }}">{{ org.name }}</option>{% endfor %}`
 * over `Organization.objects.exclude(pk=org.pk)` — every Connect org except
 * the page org (dimagi/commcare-connect `program_manager_home`). Names are
 * entity-decoded. `[]` when the card or the selector is absent (the selector
 * renders only for a programme admin). Observed 2026-12-05 on
 * a live PM org's `/a/<org>/program/`: 337 options, the page org absent, display
 * names NOT unique (e.g. `test` x2) — ace#3638.
 */
export function parseProgramInviteOrgOptions(html: string, programId: string): Array<{ slug: string; name: string }> {
  const card = sliceProgramCard(html, programId);
  if (!card) return [];
  const sel = card.match(/<select[^>]*name="organization"[^>]*>([\s\S]*?)<\/select>/);
  if (!sel) return [];
  const out: Array<{ slug: string; name: string }> = [];
  for (const m of sel[1].matchAll(/<option\s+value="([^"]+)"[^>]*>([^<]*)<\/option>/g)) {
    const slug = decodeHtmlEntities(m[1]).trim();
    if (slug) out.push({ slug, name: decodeHtmlEntities(m[2]).trim() });
  }
  return out;
}

/**
 * An org's own display name from its Organization Home form
 * (`/a/<org>/organization/`, `OrganizationChangeForm`, `<input name="name" value="…">`).
 * Entity-decoded; null when absent. Observed live 2026-12-05:
 * `<input type="text" name="name" value="AI Demo Space" …>` (ace#3638).
 */
export function parseOrganizationHomeName(html: string): string | null {
  for (const m of html.matchAll(/<input\b[^>]*>/g)) {
    if (!/\bname="name"/.test(m[0])) continue;
    const v = m[0].match(/\bvalue="([^"]*)"/);
    if (v) return decodeHtmlEntities(v[1]).trim() || null;
  }
  return null;
}

export function parseInvitesList(html: string, programId: string): Invite[] {
  // ── Live markup (2026-10-15) ──────────────────────────────────────
  // The rows carry NO `data-invite-id` and NO org slug. Each is an org
  // display name in `<p class="card_title">` paired with a status badge, and
  // — only while the application is actionable — Reject/Accept buttons whose
  // `hx-post` carries the application's INTEGER id:
  //   <p class="card_title">Tekzal</p> … <span class="badge …">Applied</span>
  //   <button … hx-post="/a/<org>/program/application/488/accept">Accept</button>
  // The pre-2026-10 regex below matched ZERO rows against this page, which is
  // why `connect_list_invites` returned [] for every programme — including
  // ones with a live, accepted application (ace#2954).
  const card = sliceProgramCard(html, programId);
  if (card) {
    const live: Invite[] = [];
    // `card_title` is reused for the NEXT programme's title, so pair each
    // title with the badge that follows it inside a bounded window and keep
    // only rows that actually carry a status.
    const rowRe =
      /<p class="card_title">\s*([^<]+?)\s*<\/p>([\s\S]{0,1200}?)<span class="badge[^"]*">\s*([^<]+?)\s*<\/span>/g;
    for (const m of card.matchAll(rowRe)) {
      const raw = m[3].trim().toLowerCase();
      if (!(['invited', 'applied', 'accepted', 'declined'] as const).includes(raw as 'invited')) continue;
      // The Reject/Accept controls follow the badge and carry the application's
      // integer id — present only while the application is still actionable.
      const at = (m.index as number) + m[0].length;
      const idMatch = (m[2] + card.slice(at, at + 1200)).match(
        /\/program\/application\/(\d+)\/(?:accept|reject)/,
      );
      live.push({
        id: idMatch?.[1] ?? '',
        program_id: programId,
        organization: m[1].trim(),
        status: raw as Invite['status'],
      });
    }
    if (live.length) return live;
  }

  // ── Legacy / synthetic markup ─────────────────────────────────────
  const out: Invite[] = [];
  const rowRegex = /<tr[^>]*data-(?:invite|membership)-id="([a-f0-9-]{36})"[^>]*>([\s\S]*?)<\/tr>/g;
  for (const m of html.matchAll(rowRegex)) {
    const id = m[1];
    const row = m[2];
    const orgMatch = row.match(/<td[^>]*data-org[^>]*>([\s\S]*?)<\/td>|class="org-name"[^>]*>([\s\S]*?)</);
    const statusMatch = row.match(/data-status="([^"]+)"|class="badge[^"]*"[^>]*>([\s\S]*?)</);
    const rawStatus = (statusMatch?.[1] ?? statusMatch?.[2] ?? 'invited')
      .replace(/<[^>]+>/g, '')
      .trim()
      .toLowerCase();
    const status = (['invited', 'applied', 'accepted', 'declined'] as const).includes(
      rawStatus as 'invited' | 'applied' | 'accepted' | 'declined',
    )
      ? (rawStatus as Invite['status'])
      : 'invited';
    out.push({
      id,
      program_id: programId,
      organization: (orgMatch?.[1] ?? orgMatch?.[2] ?? '').replace(/<[^>]+>/g, '').trim(),
      status,
    });
  }
  return out;
}

/**
 * Narrow `html` to the single `<form>` element that owns a control named
 * `fieldName`. Returns the whole document unchanged when there is no such
 * form, so callers degrade to today's behaviour rather than to an empty map.
 *
 * ## Why this exists (dimagi-internal/ace#1449)
 *
 * {@link extractFormFieldValues} scans the whole DOCUMENT and is LAST-WINS on
 * a repeated name. A browser never behaves that way: it submits ONE form, and
 * controls in a sibling form are not part of that submission.
 *
 * Connect's program-scoped opportunity init-edit page renders TWO forms — the
 * real one, and a small htmx sub-form that reloads the API-key picker. Both
 * contain a `<select name="hq_server">`:
 *
 * ```
 * form[0]  14498..48276  16 fields  <select name="hq_server" id="id_hq_server" …>
 *                                     <option value="1" selected>   ← the real value
 * form[1]  48822..50867   4 fields  <select name="hq_server" id="api_key_form_id_for_hq_server" …>
 *                                     (no option selected)          ← clobbers it
 * ```
 *
 * So an unscoped read of that page resolves `hq_server` to `''`. The
 * read-modify-write repair paths then POST that empty string back and Django
 * answers `hq_server: This field is required` — an error that reads like a
 * missing argument and is actually a second form bleeding into the first.
 *
 * The failure is STATE-DEPENDENT, which is what made it hard to see: once
 * Connect Workers have joined, the *first* `hq_server` renders `disabled`, so
 * `extractDisabledFormFieldNames` puts the name in the drop-set and the empty
 * value is never posted at all. The bug is therefore invisible on a
 * worker-joined opportunity and fires on a fresh one — the opposite of the
 * usual "works until someone joins" shape, and the reason a live A/B on an
 * opportunity that already had workers came back clean (HTTP 302).
 *
 * Note the two extractors disagreed about WHICH element they were describing:
 * the disabled-set membership came from form[0] while the value came from
 * form[1]. Scoping both to the same form is what makes them consistent.
 *
 * Verified against the live form for
 * `bednet-check-2-visit/20260814-2019` on 2026-08-15.
 */
export function scopeToFormContaining(html: string, fieldName: string): string {
  const needle = new RegExp(`\\bname="${fieldName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`);
  for (const m of html.matchAll(/<form\b[\s\S]*?<\/form>/g)) {
    if (needle.test(m[0])) return m[0];
  }
  return html;
}

/**
 * Is a boolean checkbox CHECKED, given an extracted field map plus the HTML it
 * came from?
 *
 * ## Why this exists (dimagi-internal/ace#1491)
 *
 * Django renders a boolean checkbox as `<input type="checkbox" name="is_test"
 * … checked>` — **no `value` attribute**. {@link extractFormFieldValues} reads
 * `value="…"`, so both a checked and an unchecked box extract to `''` and the
 * map alone cannot tell them apart. `checked` lives only in the raw HTML.
 *
 * Reading the map alone therefore silently mis-answers every boolean on
 * Connect's opportunity edit form, and it did, in both directions:
 *
 * - `is_test` was `v['is_test'] === 'on' || v['is_test'] === 'true'` → always
 *   **false**, so `connect_get_opportunity` / `connect_list_opportunities`
 *   reported every opportunity as non-test and `connect-opp-setup`'s mandated
 *   verify-after-create `is_test` comparison could never pass.
 * - `active` carried a compensating `|| v['active'] === ''` clause → always
 *   **true**, which is the same bug with the opposite sign.
 *
 * The WRITE path had the correct predicate inline all along (preserve-current
 * state on update). This helper is that predicate, named once, so a read and a
 * write of the same checkbox cannot disagree again.
 *
 * Pass the same HTML the values were extracted from — ideally already narrowed
 * with {@link scopeToFormContaining}, since `checked` is matched by name across
 * whatever string it is given.
 */
export function isCheckboxChecked(
  values: Record<string, string>,
  html: string,
  name: string,
): boolean {
  const v = values[name];
  // An explicit submitted value wins: 'on' is what a browser sends, and some
  // surfaces render value="true".
  if (v === 'on' || v === 'true') return true;
  if (v !== '' && v !== undefined) return false;
  // Valueless checkbox: the state is only in the raw tag.
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`name="${escaped}"[^>]*\\bchecked\\b`).test(html);
}

/**
 * The values a BROWSER would submit for every named control in a Django form,
 * as a list per name, in document order. This is the authoritative read;
 * {@link extractFormFieldValues} is a single-value view over it.
 *
 * Submission semantics, not attribute scraping (dimagi-internal/ace#2863):
 *
 * - `<input type="checkbox">` / `<input type="radio">` contribute ONLY when
 *   `checked`, and a checked box with no `value` attribute submits `'on'`
 *   (what a browser sends). An unchecked box contributes nothing — its name is
 *   absent unless another control of that name submitted.
 * - A checkbox GROUP (one name, many boxes) yields every checked value.
 * - `<select>` yields its `selected` option(s); a select with nothing selected
 *   yields `['']` (kept for the read-modify-write callers, see ace#1449).
 * - `<input>` of any other type yields its `value` (or `''`).
 * - `<textarea>` yields its body.
 *
 * Why it matters: Connect renders a verification rule's `deliver_unit` as a
 * checkbox group — one `<input type="checkbox" name="form_json-N-deliver_unit">`
 * per deliver unit, the chosen one `checked="checked"`. A value-attribute
 * scrape answered with the LAST box on the page for every row, and
 * `connect_set_verification_flags` re-posted that, moving every existing
 * payment rule onto one deliver unit on any second call.
 *
 * **Every value is passed through {@link decodeHtmlEntities}.** Django
 * autoescapes on render, and the read-modify-write update paths
 * (`updateProgram`, `postEditForm`) re-POST every field they weren't asked to
 * change, so an un-decoded read gets STORED and re-escaped on the next render
 * — one extra level of escaping per update, forever (dimagi-internal/ace#1140).
 */
export function extractFormFieldValueLists(html: string): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  const push = (name: string, value: string) => {
    (out[name] ??= []).push(decodeHtmlEntities(value));
  };

  // <input> — name, type and value can appear in any order
  for (const m of html.matchAll(/<input\b([^>]*)>/g)) {
    const attrs = m[1];
    const name = attrs.match(/\bname="([^"]+)"/)?.[1];
    if (!name) continue;
    const type = (attrs.match(/\btype="([^"]*)"/)?.[1] ?? 'text').toLowerCase();
    const value = attrs.match(/\bvalue="([^"]*)"/)?.[1];
    if (type === 'checkbox' || type === 'radio') {
      if (hasBareAttribute(attrs, 'checked')) push(name, value ?? 'on');
      continue;
    }
    push(name, value ?? '');
  }

  // <textarea>...content...</textarea>
  for (const m of html.matchAll(/<textarea\b([^>]*)>([\s\S]*?)<\/textarea>/g)) {
    const name = m[1].match(/\bname="([^"]+)"/)?.[1];
    if (name) push(name, m[2].trim());
  }

  // <select>: the value(s) of its `selected` <option>(s)
  for (const m of html.matchAll(/<select\b([^>]*)>([\s\S]*?)<\/select>/g)) {
    const name = m[1].match(/\bname="([^"]+)"/)?.[1];
    if (!name) continue;
    const selected: string[] = [];
    for (const o of m[2].matchAll(/<option\b([^>]*)>/g)) {
      if (!hasBareAttribute(o[1], 'selected')) continue;
      selected.push(o[1].match(/\bvalue="([^"]*)"/)?.[1] ?? '');
    }
    if (selected.length === 0) selected.push('');
    // A select REPLACES an earlier same-named control (last-wins, as before).
    // The two-form page in ace#1449 is handled by callers scoping to one form,
    // not by merging across forms here.
    out[name] = selected.map(decodeHtmlEntities);
  }

  return out;
}

/**
 * Single-value view of {@link extractFormFieldValueLists}: name -> the value a
 * browser would submit. Unchecked checkboxes/radios are ABSENT; a checked
 * valueless checkbox reads `'on'`.
 *
 * A name that submits SEVERAL values (a checkbox group with more than one box
 * checked, a multi-select) reads as its last value here — a caller that can
 * meet such a group must use the list form, as `setVerificationFlags` does
 * (dimagi-internal/ace#2863).
 */
export function extractFormFieldValues(html: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, values] of Object.entries(extractFormFieldValueLists(html))) {
    out[name] = values[values.length - 1];
  }
  return out;
}

/**
 * Is a bare boolean attribute (`checked`, `selected`) present on a tag's
 * attribute string? Quoted values are blanked first so a NAME or VALUE that
 * merely contains the word (`name="unchecked_items"`) cannot match, while
 * `checked`, `checked=""` and `checked="checked"` all do.
 */
function hasBareAttribute(attrs: string, attr: string): boolean {
  const names = attrs.replace(/="[^"]*"/g, '=""').replace(/='[^']*'/g, "=''");
  return new RegExp(`(?:^|\\s)${attr}(?:\\s|=|/|$)`).test(names);
}

/** One `form_json` verification rule as Connect has it PERSISTED. */
export interface PersistedFormFieldRule {
  /** Row index on the rendered page (`form_json-<index>-*`). */
  index: number;
  /** Connect's row PK; `''` for an unsaved row. */
  id: string;
  name: string;
  question_path: string;
  question_value: string;
  /** Every CHECKED deliver-unit PK for this rule (normally exactly one). */
  deliver_unit_ids: string[];
}

/**
 * Parse the persisted `form_json` rules off a `verification_flags_config` page,
 * reading each rule's deliver unit from the CHECKED box(es) of its checkbox
 * group (dimagi-internal/ace#2863). The Django `__prefix__` template row and
 * blank "add another" rows are skipped.
 */
export function parseFormJsonRules(html: string): PersistedFormFieldRule[] {
  const lists = extractFormFieldValueLists(html);
  const one = (k: string) => {
    const v = lists[k];
    return v && v.length ? v[v.length - 1] : '';
  };
  const indices = new Set<number>();
  for (const k of Object.keys(lists)) {
    const m = k.match(/^form_json-(\d+)-/);
    if (m) indices.add(Number(m[1]));
  }
  const rules: PersistedFormFieldRule[] = [];
  for (const i of [...indices].sort((a, b) => a - b)) {
    const rule: PersistedFormFieldRule = {
      index: i,
      id: one(`form_json-${i}-id`),
      name: one(`form_json-${i}-name`),
      question_path: one(`form_json-${i}-question_path`),
      question_value: one(`form_json-${i}-question_value`),
      deliver_unit_ids: (lists[`form_json-${i}-deliver_unit`] ?? []).filter((v) => v !== ''),
    };
    if (rule.question_path || rule.id) rules.push(rule);
  }
  return rules;
}

/** One `deliver_unit` formset row as Connect has it PERSISTED. */
export interface PersistedDeliverUnitCheck {
  /** The deliver unit's server PK — the `selected` option of the (disabled) row select. */
  deliver_unit_id: number;
  /** "Minimum time to complete form (minutes)"; a blank input reads as 0, Connect's default. */
  duration_minutes: number;
}

/**
 * Parse the `deliver_unit` formset off a `verification_flags_config` page: one
 * entry per row, the deliver unit from the `selected` `<option>` of
 * `deliver_unit-<i>-deliver_unit` (Connect renders that select `disabled`) and
 * the floor from `deliver_unit-<i>-duration`. Rows with no selected unit, and
 * the Django `__prefix__` template row, are skipped (dimagi-internal/ace#2945).
 */
export function parseDeliverUnitChecks(html: string): PersistedDeliverUnitCheck[] {
  const lists = extractFormFieldValueLists(html);
  const one = (k: string) => {
    const v = lists[k];
    return v && v.length ? v[v.length - 1] : '';
  };
  const indices = new Set<number>();
  for (const k of Object.keys(lists)) {
    const m = k.match(/^deliver_unit-(\d+)-deliver_unit$/);
    if (m) indices.add(Number(m[1]));
  }
  const out: PersistedDeliverUnitCheck[] = [];
  for (const i of [...indices].sort((a, b) => a - b)) {
    const du = one(`deliver_unit-${i}-deliver_unit`).trim();
    if (du === '' || !Number.isFinite(Number(du))) continue;
    const raw = one(`deliver_unit-${i}-duration`).trim();
    const duration = raw === '' ? 0 : Number(raw);
    if (!Number.isFinite(duration)) continue;
    out.push({ deliver_unit_id: Number(du), duration_minutes: duration });
  }
  return out;
}

/**
 * Names of form controls Django rendered as `disabled`.
 *
 * A disabled field's value comes from the form's `initial`, never from POST
 * data — and some Connect forms go further and REJECT a disabled field that
 * shows up in the payload anyway. `OpportunityInitUpdateForm.clean()` does
 * exactly that once Connect Workers have joined the opportunity:
 *
 *   for field_name in self._disabled_fields:
 *       if field_name in self.data:
 *           self.add_error(field_name, "This field cannot be edited after
 *                          Connect Workers have joined the opportunity.")
 *
 * (`commcare_connect/opportunity/forms.py`, disabling `hq_server`, `api_key`,
 * `learn_app_domain`, `learn_app`, `deliver_app_domain`, `deliver_app`.)
 *
 * So a naive read-modify-write of that form — re-post every value the GET
 * rendered — is correct on a fresh opportunity and REJECTED the moment a
 * worker has joined. Callers filter their POST body through this set instead
 * of hardcoding which fields lock, so the rule stays whatever the server says
 * it is rather than whatever ACE last believed.
 */
export function extractDisabledFormFieldNames(html: string): Set<string> {
  const out = new Set<string>();
  for (const m of html.matchAll(/<(?:input|select|textarea)\b([^>]*)>/g)) {
    const attrs = m[1];
    const name = attrs.match(/\bname="([^"]+)"/)?.[1];
    if (!name) continue;
    // Blank out quoted VALUES before looking for the attribute NAME. Connect's
    // templates carry `data-loading-disable`-style hooks and hyphenated field
    // names, so a naive /\bdisabled\b/ over the raw attribute string matches
    // inside `name="…-disabled-…"` and reports a live field as locked — which
    // would silently DROP it from the repair POST and fail the write.
    const attrNames = attrs.replace(/="[^"]*"/g, '=""').replace(/='[^']*'/g, "=''");
    // `disabled`, `disabled=""` and `disabled="disabled"` are all the same
    // thing to a browser; match the bare attribute in any of those shapes.
    if (/(?:^|\s)disabled(?:\s|=|$)/.test(attrNames)) out.add(name);
  }
  return out;
}

/**
 * Parse Connect's deliver_unit_table HTML into typed rows.
 *
 * The page renders a plain `<table>` whose `<tr>` rows have whitespace-padded
 * `<td>` cells in this order: display index, slug, name. Confirmed live
 * 2026-04-28 against march-demo opp dea88661-… and re-verified 2026-05-06
 * against leep-paint-collection opp f14d8c5d-… (fixture
 * `deliver_unit_table-live-2026-05-06.html`).
 *
 * **`id` is the display index (1, 2, 3…), not the server integer ID.**
 * The HTML page does not render server IDs anywhere — no data-* attrs,
 * no hrefs in row cells, no hidden inputs. Skills that need the
 * server integer for `payment_unit.required_deliver_units` MUST use
 * the value returned by `connect_create_payment_unit` at create time,
 * not values from this listing. Tracked at jjackson/ace#106 finding 5
 * (server-side fix needed in commcare-connect to expose IDs).
 */
export function parseDeliverUnitTable(html: string): DeliverUnit[] {
  const out: DeliverUnit[] = [];
  // Anchor on rows inside <tbody> with `class="even"` or `class="odd"` (Connect convention).
  const rowRegex = /<tr class="(?:even|odd)"[^>]*>([\s\S]*?)<\/tr>/g;
  for (const m of html.matchAll(rowRegex)) {
    const cells = [...m[1].matchAll(/<td\s*[^>]*>([\s\S]*?)<\/td>/g)]
      .map((c) => c[1].replace(/<[^>]+>/g, '').trim());
    if (cells.length >= 3) {
      const id = Number(cells[0]);
      if (Number.isFinite(id)) out.push({ id, slug: cells[1], name: cells[2] });
    }
  }
  return out;
}

/**
 * Parse the deliver-unit checkbox map out of the create-payment-unit form
 * HTML (`/a/<org>/opportunity/<uuid>/payment_unit/create`).
 *
 * Connect's create-PU form renders one `<input type="checkbox"
 * name="required_deliver_units" value="<server_pk>">` per available
 * deliver unit, plus a parallel set with `name="optional_deliver_units"`.
 * The checkbox `value` attribute carries the **server-side primary key**
 * (e.g. `5379`) — the one Connect's Postgres uses and the one that
 * `payment_unit.required_deliver_units` accepts. Connect's
 * `/deliver_unit_table/` listing exposes only a per-opp display index
 * (1, 2, 3…), so this form is the only HTML route from which the server
 * PK is observable. The label text immediately following each checkbox
 * (or wrapping the input via `<label>…<input>…name…</label>`) carries
 * the deliver-unit name, which makes a name-based join back to
 * `parseDeliverUnitTable` results possible.
 *
 * Returns a `Map<labelText, server_pk_string>`. The same PK appears in
 * both `required_deliver_units` and `optional_deliver_units` checkbox
 * groups — first-seen wins so the map dedupes correctly.
 *
 * **Issue tracking:** jjackson/ace#106 finding 5. Until commcare-connect
 * ships server PKs in `/deliver_unit_table/` directly (a server-side
 * change), this form-scrape is the bridge. When that lands, this helper
 * stays for back-compat and `parseDeliverUnitTable` gains the same
 * field.
 *
 * Verified 2026-05-06 against the
 * `opportunity-dea88661-…-payment_unit-create.html` fixture: 4 DUs, PKs
 * 3339/3340/3341/3342, names "Optional Delivery", "Optional Delivery 2",
 * "Optional Delivery 3", "optional delivery unit 4".
 */
export function parseDeliverUnitFormCheckboxes(html: string): Map<string, string> {
  const out = new Map<string, string>();
  // Pattern A (current Connect template): label wraps the input;
  // `<label>…<input name="required_deliver_units" value="3339">…name…</label>`.
  for (const m of html.matchAll(
    /<input[^>]*name="(?:required|optional)_deliver_units"[^>]*value="(\d+)"[^>]*>([\s\S]*?)<\/label>/g,
  )) {
    const value = m[1];
    const labelText = m[2].replace(/<[^>]+>/g, '').trim();
    if (labelText && !out.has(labelText)) out.set(labelText, value);
  }
  // Pattern B (legacy / alternate template): label sits BEFORE the input
  // or input + bare text; capture text up to the next tag.
  if (out.size === 0) {
    for (const m of html.matchAll(
      /<input[^>]*name="(?:required|optional)_deliver_units"[^>]*value="(\d+)"[^>]*>\s*([^<]+)/g,
    )) {
      const value = m[1];
      const labelText = m[2].trim();
      if (labelText && !out.has(labelText)) out.set(labelText, value);
    }
  }
  return out;
}

/**
 * Thrown when Connect's `payment_unit_table` HTML has data rows but its
 * `<thead>` cannot be mapped to the columns `parsePaymentUnitTable` needs
 * (or has no `<thead>` at all). Carries the exact missing column labels
 * plus the header labels actually seen, so the failure names the drift
 * instead of shipping silently mis-mapped fields.
 *
 * Deliberately NOT a silent fixed-index fallback: fixed-index reads are
 * the twice-shipped bug class (pre-0.13.2 `cells[4] → amount`; the
 * 2026-07 recurrence, dimagi-internal/ace#822, where Connect inserted two
 * pay columns and `cells[4]/cells[5]` started reading worker/org pay as
 * max_total/max_daily).
 */
export class PaymentUnitTableSchemaError extends Error {
  constructor(
    public readonly missing_columns: string[],
    public readonly seen_headers: string[],
  ) {
    super(
      `payment_unit_table header row is missing expected column(s): ` +
        `${missing_columns.map((c) => `"${c}"`).join(', ')}. ` +
        `Headers seen: [${seen_headers.map((h) => `"${h}"`).join(', ')}]. ` +
        `Refusing to parse by fixed cell index — that is the field-shift bug class ` +
        `(pre-0.13.2 turmeric runs; dimagi-internal/ace#822). ` +
        `Update the header map in parsePaymentUnitTable (mcp/connect/backends/html-scrape.ts) ` +
        `against the live payment_unit_table HTML.`,
    );
    this.name = 'PaymentUnitTableSchemaError';
  }
}

/** Normalize a header/table-cell label for matching: strip tags, collapse whitespace, lowercase. */
function normalizeHeaderLabel(raw: string): string {
  return raw.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
}

/**
 * The columns `parsePaymentUnitTable` knows how to read, keyed by output
 * field. `match` runs against normalized (lowercased, whitespace-collapsed)
 * `<th>` text; matchers tolerate minor label drift (substring/equality on
 * the load-bearing words) but never guess positions.
 */
const PAYMENT_UNIT_COLUMNS: Record<
  'id' | 'name' | 'start_date' | 'end_date' | 'amount' | 'org_amount' | 'max_total' | 'max_daily',
  { label: string; required: boolean; match: (h: string) => boolean }
> = {
  id: { label: '#', required: true, match: (h) => h === '#' || h === 'id' },
  name: {
    label: 'Payment Unit Name',
    required: true,
    match: (h) => h === 'payment unit name' || h === 'name' || h.includes('payment unit name'),
  },
  start_date: { label: 'Start date', required: true, match: (h) => h.includes('start date') },
  end_date: { label: 'End date', required: true, match: (h) => h.includes('end date') },
  // New columns shipped by Connect between 2026-05-05 and 2026-07-02
  // (dimagi-internal/ace#822). Optional so the pre-existing 7-column
  // layout keeps parsing exactly as before (amount/org_amount undefined).
  amount: { label: 'Worker pay per delivery', required: false, match: (h) => h.includes('worker pay') },
  org_amount: { label: 'Org pay per delivery', required: false, match: (h) => h.includes('org pay') },
  max_total: {
    label: 'Total Deliveries',
    required: true,
    match: (h) => h.includes('total deliveries') || h === 'max total' || h.includes('total delivery'),
  },
  max_daily: { label: 'Max daily', required: true, match: (h) => h.includes('max daily') },
};

/** Parse a numeric table cell, tolerating currency symbols / thousands separators. */
function parseNumericCell(raw: string | undefined): number | undefined {
  if (raw === undefined) return undefined;
  const cleaned = raw.replace(/[$€£,]/g, '').trim();
  if (cleaned === '') return undefined;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : undefined;
}

/** Parse a date table cell; Connect renders "—" (em-dash) for unset dates. */
function parseDateCell(raw: string | undefined): string | undefined {
  const v = raw?.trim();
  if (!v || v === '—' || v === '-') return undefined;
  return v;
}

/**
 * Parse Connect's payment_unit_table HTML.
 *
 * **Columns are resolved by `<thead>` header LABEL, never by fixed cell
 * index.** Connect has reshaped this table at least once (2026-07,
 * dimagi-internal/ace#822: two new pay columns inserted mid-table), and a
 * fixed-index read silently shifts every field to its right. Both shipped
 * layouts are supported:
 *
 *   OLD (live 2026-05-05, `payment_unit_table-live-2026-05-05.html`):
 *     # | Payment Unit Name | Start date | End date | Total Deliveries |
 *     Max daily | Delivery Units
 *
 *   NEW (live, confirmed 2026-07-02, dimagi-internal/ace#822; fixture
 *   `payment_unit_table-live-2026-05-06.html` already carries it):
 *     # | Payment Unit Name | Start date | End date |
 *     Worker pay per delivery | Org pay per delivery | Total Deliveries |
 *     Max daily | Delivery Units
 *
 * On the NEW layout `amount` (worker pay) and `org_amount` are populated;
 * on the OLD layout they stay `undefined` (the table didn't render them).
 * `description` and the `required_deliver_units` / `optional_deliver_units`
 * server IDs are still not parseable from this listing: the Delivery Units
 * cell renders only a count plus DU display NAMES in an Alpine.js detail
 * template — no server integer IDs — so those fields stay `''`/`[]` and
 * callers needing them must read the per-PU edit form
 * (`/payment_unit/<uuid>/edit`) or the REST endpoint once shipped.
 *
 * Failure mode: if the page has data rows but the header row is absent or
 * missing a required column, throw {@link PaymentUnitTableSchemaError}
 * naming the missing header(s). NEVER silently fall back to fixed indices.
 *
 * Bug history (the reason this comment is so explicit):
 *
 *   Pre-0.13.2 the code read `cells[4] → amount`, `cells[5] → max_total`
 *   by fixed index. That was WRONG for the then-live layout and blocked
 *   turmeric-20260429-2330, turmeric-20260503-0835, and
 *   turmeric-20260504-2304 at Phase 4 verify-after-create. The 0.13.2 fix
 *   corrected the indices but kept them FIXED — so when Connect inserted
 *   the two pay columns, `cells[4] → max_total` started reading worker
 *   pay and `cells[5] → max_daily` read org pay (a PU with
 *   max_total=10/max_daily=10/amount=1/org_amount=0 came back as
 *   max_total=1/max_daily=0), re-breaking Phase 4 verify-after-create
 *   with a false BLOCKER (dimagi-internal/ace#822). Header-name mapping
 *   is the class-level preventer.
 */
export function parsePaymentUnitTable(html: string): PaymentUnit[] {
  const rowRegex = /<tr class="(?:even|odd)"[^>]*>([\s\S]*?)<\/tr>/g;
  const rows = [...html.matchAll(rowRegex)];
  if (rows.length === 0) return [];

  // Resolve column positions from the <thead> header labels.
  const theadMatch = html.match(/<thead[^>]*>([\s\S]*?)<\/thead>/);
  const headers = theadMatch
    ? [...theadMatch[1].matchAll(/<th[^>]*>([\s\S]*?)<\/th>/g)].map((h) => normalizeHeaderLabel(h[1]))
    : [];
  const col: Partial<Record<keyof typeof PAYMENT_UNIT_COLUMNS, number>> = {};
  const missing: string[] = [];
  for (const [field, spec] of Object.entries(PAYMENT_UNIT_COLUMNS) as Array<
    [keyof typeof PAYMENT_UNIT_COLUMNS, (typeof PAYMENT_UNIT_COLUMNS)[keyof typeof PAYMENT_UNIT_COLUMNS]]
  >) {
    const idx = headers.findIndex(spec.match);
    if (idx >= 0) col[field] = idx;
    else if (spec.required) missing.push(spec.label);
  }
  if (missing.length > 0) {
    throw new PaymentUnitTableSchemaError(missing, headers);
  }

  const out: PaymentUnit[] = [];
  for (const m of rows) {
    const rowHtml = m[1];
    const cells = [...rowHtml.matchAll(/<td\s*[^>]*>([\s\S]*?)<\/td>/g)]
      .map((c) => c[1].replace(/<[^>]+>/g, '').trim());
    const id = Number(cells[col.id!]);
    if (!Number.isFinite(id)) continue;
    // Extract the payment-unit UUID from the edit link, when present.
    // Live HTML on 2026-05-06 (leep-paint-collection) has each row
    // containing `<a href="…/payment_unit/<UUID>/edit">…`. This is the
    // only stable identifier scrapable from this listing — the id column
    // is the display index, not the server integer ID.
    // Issue tracking: jjackson/ace#106 finding 5.
    const editMatch = rowHtml.match(/payment_unit\/([0-9a-f-]{36})\/edit/);
    out.push({
      id,
      payment_unit_uuid: editMatch ? editMatch[1] : undefined,
      name: cells[col.name!] ?? '',
      description: '',                 // not rendered in this table
      amount: col.amount !== undefined ? parseNumericCell(cells[col.amount]) : undefined,
      org_amount: col.org_amount !== undefined ? parseNumericCell(cells[col.org_amount]) : undefined,
      max_total: parseNumericCell(cells[col.max_total!]),
      max_daily: parseNumericCell(cells[col.max_daily!]),
      start_date: parseDateCell(cells[col.start_date!]),
      end_date: parseDateCell(cells[col.end_date!]),
      required_deliver_units: [],      // DU cell renders names only, no server IDs
      optional_deliver_units: [],
    });
  }
  return out;
}

/**
 * Thrown when Connect's `WorkerLearnView` fragment has data rows but its
 * `<thead>` cannot be mapped to the columns `parseWorkerLearnTable` needs.
 * Same class-level preventer as {@link PaymentUnitTableSchemaError}: this
 * table has a leading "Status" column (the invite-accepted icon) that the
 * per-worker learn API description omits, so a fixed-index read silently
 * shifts every field one column right. We resolve columns by header LABEL
 * and fail loud (naming the missing header) rather than guessing positions.
 */
export class WorkerLearnTableSchemaError extends Error {
  constructor(
    public readonly missing_columns: string[],
    public readonly seen_headers: string[],
  ) {
    super(
      `worker learn table header row is missing expected column(s): ` +
        `${missing_columns.map((c) => `"${c}"`).join(', ')}. ` +
        `Headers seen: [${seen_headers.map((h) => `"${h}"`).join(', ')}]. ` +
        `Refusing to parse by fixed cell index — this table has a leading ` +
        `Status column the API description omits, so fixed indices shift every ` +
        `field. Update the header map in parseWorkerLearnTable ` +
        `(mcp/connect/backends/html-scrape.ts) against the live WorkerLearnView HTML.`,
    );
    this.name = 'WorkerLearnTableSchemaError';
  }
}

/**
 * The columns `parseWorkerLearnTable` reads, keyed by output field. `match`
 * runs against the normalized (lowercased, whitespace-collapsed) `<th>` text.
 */
const WORKER_LEARN_COLUMNS: Record<
  'name' | 'modules_completed' | 'completed_learning' | 'assessment',
  { label: string; match: (h: string) => boolean }
> = {
  name: { label: 'Name', match: (h) => h === 'name' },
  // "modules completed" must NOT swallow "completed learning" — order the
  // matchers so the more specific completed_learning wins, and exclude the
  // learning-suffix here.
  modules_completed: {
    label: 'Modules completed',
    match: (h) => h.includes('modules completed'),
  },
  completed_learning: {
    label: 'Completed Learning',
    match: (h) => h.includes('completed learning'),
  },
  assessment: { label: 'Assessment', match: (h) => h.includes('assessment') },
};

/**
 * Parse Connect's `WorkerLearnView` HTML fragment
 * (`GET /a/<domain>/opportunity/<opportunity_id>/workers/learn/`, sent with
 * `HX-Request: true`) into one {@link WorkerLearnRow} per accepted worker.
 *
 * The fragment renders a `WorkerLearnTable`. Confirmed live 2026-07-22 against
 * opp `cb24ac17-…` (domain `ai-demo-space`) — columns in order:
 *
 *   # | Status | Name | Last active | Started Learning | Modules completed |
 *   Completed Learning | Assessment | Attempts | Learning hours | (action)
 *
 * Note the leading **Status** column (an invite-accepted icon) that the
 * underlying `helpers.py::get_worker_learn_table_data` field list omits —
 * which is exactly why columns are resolved by `<thead>` header LABEL, never
 * by fixed index (the {@link PaymentUnitTableSchemaError} lesson).
 *
 * Per-field extraction:
 *   - **name**: the first `<p>` inside the Name cell's link (the worker's
 *     display name; the second `<p>` is an internal username id, ignored).
 *   - **modules_completed_pct**: prefer the progress-fill `style="width: N%"`;
 *     fall back to the trailing `N%` span text. This is Connect's
 *     `OpportunityAccess.learn_progress`.
 *   - **completed_learning_date** / **learn_complete**: the Completed-Learning
 *     cell is a date when Learn hit 100% (`completed_learn_date` set) or `—`
 *     otherwise. `learn_complete` is `pct ≥ 100 OR a date is present`.
 *   - **assessment_status**: "Passed" → `passed`, "Failed" → `failed`,
 *     `—`/blank → `null`.
 *
 * Returns `{ workers: [] }` for an empty roster (no data rows).
 */
export function parseWorkerLearnTable(html: string): { workers: WorkerLearnRow[] } {
  // Data rows: <tr class="group even"...> / <tr ... odd ...>. The class attr
  // is not a bare "even"/"odd" here (Connect renders `class="group even"`),
  // so match any tr whose class list CONTAINS the even/odd word-boundary
  // token — and skip header rows (which have no even/odd class).
  const rowRegex = /<tr\b[^>]*class="[^"]*\b(?:even|odd)\b[^"]*"[^>]*>([\s\S]*?)<\/tr>/g;
  const rows = [...html.matchAll(rowRegex)];
  if (rows.length === 0) return { workers: [] };

  // Resolve column positions from the <thead> header labels.
  const theadMatch = html.match(/<thead[^>]*>([\s\S]*?)<\/thead>/);
  const headers = theadMatch
    ? [...theadMatch[1].matchAll(/<th[^>]*>([\s\S]*?)<\/th>/g)].map((h) => normalizeHeaderLabel(h[1]))
    : [];
  const col: Partial<Record<keyof typeof WORKER_LEARN_COLUMNS, number>> = {};
  const missing: string[] = [];
  for (const [field, spec] of Object.entries(WORKER_LEARN_COLUMNS) as Array<
    [keyof typeof WORKER_LEARN_COLUMNS, (typeof WORKER_LEARN_COLUMNS)[keyof typeof WORKER_LEARN_COLUMNS]]
  >) {
    const idx = headers.findIndex(spec.match);
    if (idx >= 0) col[field] = idx;
    else missing.push(spec.label);
  }
  if (missing.length > 0) {
    throw new WorkerLearnTableSchemaError(missing, headers);
  }

  const workers: WorkerLearnRow[] = [];
  for (const m of rows) {
    const rowHtml = m[1];
    // Keep the RAW per-cell HTML — the modules cell needs the width/span
    // markup — plus a tag-stripped variant for plain-text cells.
    const rawCells = [...rowHtml.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g)].map((c) => c[1]);
    const textCells = rawCells.map((c) => c.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim());

    // Name: first <p> inside the name cell's link.
    const nameCellRaw = rawCells[col.name!] ?? '';
    const firstP = nameCellRaw.match(/<p[^>]*>([\s\S]*?)<\/p>/);
    const name = (firstP ? firstP[1] : nameCellRaw).replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

    // Percentage: prefer the progress-fill width, else the trailing % span.
    const modCellRaw = rawCells[col.modules_completed!] ?? '';
    const widthMatch = modCellRaw.match(/width:\s*([\d.]+)%/);
    const pctTextMatch = modCellRaw.replace(/<[^>]+>/g, ' ').match(/([\d.]+)\s*%/);
    const pctStr = widthMatch?.[1] ?? pctTextMatch?.[1];
    const modules_completed_pct = pctStr !== undefined && Number.isFinite(Number(pctStr))
      ? Number(pctStr)
      : 0;

    // Completed-Learning cell: a date, or "—" when < 100%.
    const completedRaw = textCells[col.completed_learning!] ?? '';
    const completed_learning_date =
      completedRaw && completedRaw !== '—' && completedRaw !== '-' ? completedRaw : null;

    const learn_complete = modules_completed_pct >= 100 || completed_learning_date !== null;

    // Assessment cell: Passed / Failed / —.
    const assessmentRaw = (textCells[col.assessment!] ?? '').toLowerCase();
    const assessment_status: WorkerLearnRow['assessment_status'] = assessmentRaw.includes('passed')
      ? 'passed'
      : assessmentRaw.includes('failed')
        ? 'failed'
        : null;

    workers.push({
      name,
      modules_completed_pct,
      learn_complete,
      completed_learning_date,
      assessment_status,
    });
  }
  return { workers };
}

/**
 * Parse Django form errors into a flat list. Returns [] if no errors.
 *
 * Supports both the legacy Django `<ul class="errorlist">` markup AND the
 * crispy-tailwind `<p id="error_N_id_FIELD" class="text-red-500…">…</p>`
 * markup that Connect's modern templates emit. Some forms in Connect
 * render only one or the other depending on the crispy template pack
 * the view uses.
 */
export function parseFormErrors(html: string): string[] {
  const out: string[] = [];
  for (const m of html.matchAll(/<ul class="errorlist[^"]*"[^>]*>([\s\S]*?)<\/ul>/g)) {
    for (const li of m[1].matchAll(/<li[^>]*>([\s\S]*?)<\/li>/g)) {
      out.push(li[1].replace(/<[^>]+>/g, '').trim());
    }
  }
  // crispy-tailwind: <p id="error_N_id_FIELD" class="text-red-500…">…</p>
  for (const m of html.matchAll(/<p[^>]+id=["']error_\d+_id_[a-zA-Z0-9_]+["'][^>]*>([\s\S]*?)<\/p>/g)) {
    const txt = m[1].replace(/<[^>]+>/g, '').trim();
    if (txt) out.push(txt);
  }
  return out;
}

/**
 * Parse Django form errors keyed by field name.
 *
 * Connect's crispy-rendered forms wrap each field in a div with id
 * `div_id_<fieldname>` (e.g. `<div id="div_id_api_key" class="mb-3">…`). When
 * the form fails validation Django re-renders the same template with a
 * `<ul class="errorlist">` injected inside the field wrapper. We walk each
 * `div_id_*` block and harvest the errorlist items inside it.
 *
 * Form-level errors (i.e. `<ul class="errorlist">` outside any field wrapper —
 * Django renders these with `class="errorlist nonfield"`) are returned under
 * the special key `__all__`.
 *
 * Returns `{}` when the response has no errorlist at all (i.e. it's not a
 * validation-failure render).
 */
export function parseFormErrorsByField(html: string): Record<string, string[]> {
  const out: Record<string, string[]> = {};

  const errorlistRe = /<ul class="errorlist[^"]*"[^>]*>([\s\S]*?)<\/ul>/g;
  const liRe = /<li[^>]*>([\s\S]*?)<\/li>/g;

  // 1. Scan each div_id_<field> block. We greedily match up to the next
  //    div_id_ opener (or end-of-string) to scope errorlists to a field.
  const fieldBlockRe = /<div\s+id="div_id_([a-zA-Z0-9_]+)"[^>]*>([\s\S]*?)(?=<div\s+id="div_id_[a-zA-Z0-9_]+"|<\/form>|$)/g;
  const consumedRanges: Array<[number, number]> = [];
  for (const m of html.matchAll(fieldBlockRe)) {
    const field = m[1];
    const block = m[2];
    const errs: string[] = [];
    for (const e of block.matchAll(errorlistRe)) {
      for (const li of e[1].matchAll(liRe)) {
        errs.push(li[1].replace(/<[^>]+>/g, '').trim());
      }
    }
    if (errs.length) {
      out[field] = (out[field] ?? []).concat(errs);
    }
    if (m.index != null) consumedRanges.push([m.index, m.index + m[0].length]);
  }

  // 2. Form-level / non-field errors: any errorlist outside the field blocks.
  //    Django marks these `errorlist nonfield` but we accept both for safety
  //    (Connect's templates may not always include the modifier).
  for (const m of html.matchAll(errorlistRe)) {
    const start = m.index ?? -1;
    if (start < 0) continue;
    const inField = consumedRanges.some(([s, e]) => start >= s && start < e);
    if (inField) continue;
    const errs: string[] = [];
    for (const li of m[1].matchAll(liRe)) {
      errs.push(li[1].replace(/<[^>]+>/g, '').trim());
    }
    if (errs.length) {
      out['__all__'] = (out['__all__'] ?? []).concat(errs);
    }
  }

  // 3. crispy-tailwind: <p id="error_N_id_FIELD" class="text-red-500…">…</p>.
  //    The field name lives in the id, so we don't need the surrounding
  //    div_id_<field> wrapper to scope it. (And the wrapper-based scan above
  //    won't catch these because the <p> sits inside the wrapper but doesn't
  //    contain a <ul class="errorlist">.)
  for (const m of html.matchAll(/<p[^>]+id=["']error_\d+_id_([a-zA-Z0-9_]+)["'][^>]*>([\s\S]*?)<\/p>/g)) {
    const field = m[1];
    const text = m[2].replace(/<[^>]+>/g, '').trim();
    if (!text) continue;
    out[field] = (out[field] ?? []).concat([text]);
  }

  return out;
}


/**
 * Thrown when Connect's `WorkerDeliverView` `<thead>` cannot be mapped to the
 * columns {@link parseWorkerDeliverTable} needs. Fail loud on a template
 * reshape rather than silently shifting fields — the
 * {@link PaymentUnitTableSchemaError} lesson.
 */
export class WorkerDeliverTableSchemaError extends Error {
  constructor(missing: string[], seen: string[]) {
    super(
      `Connect's worker-deliver table is missing expected column(s): ${missing.join(', ')}. ` +
        `Saw: ${seen.join(' | ')}. Update the header map in parseWorkerDeliverTable ` +
        `(mcp/connect/backends/html-scrape.ts) to match the live template.`,
    );
    this.name = 'WorkerDeliverTableSchemaError';
  }
}

/** The columns {@link parseWorkerDeliverTable} reads, keyed by output field. */
const WORKER_DELIVER_COLUMNS = {
  name: { label: 'Name', match: (h: string) => h.includes('name') },
  last_active: { label: 'Last active', match: (h: string) => h.includes('last active') },
  payment_unit: { label: 'Payment unit', match: (h: string) => h.includes('payment unit') },
  progress: { label: 'Delivery progress', match: (h: string) => h.includes('delivery progress') },
  delivered: { label: 'Delivered', match: (h: string) => h === 'delivered' || h.includes('delivered') },
  approved: { label: 'Approved', match: (h: string) => h.includes('approved') },
  rejected: { label: 'Rejected', match: (h: string) => h.includes('rejected') },
} as const;

/**
 * Strip HTML tags in a way that survives ATTRIBUTES CONTAINING `<`, `>` and `"`.
 *
 * LOAD-BEARING — do not "simplify" this to `/<[^>]+>/g`. Connect renders the
 * Delivered / Approved / Rejected cells inside an Alpine.js `x-data="{ ... }"`
 * attribute whose JavaScript body contains BOTH angle brackets
 * (`window.innerHeight - rect.bottom < rect.height + ...`) and integers, plus
 * an `hx-get="...?status=approved&payment_unit_id=..."` URL. A naive
 * tag-strip terminates the tag at the first `>` inside that attribute, leaks
 * the remaining script text into the "visible" text, and a first-integer
 * extraction then reads a number OUT OF THE JAVASCRIPT.
 *
 * Measured on the captured live fragment
 * (`test/fixtures/connect-worker-deliver-table.html`): the naive strip yields
 * Approved=1 / Rejected=1, where the true values are 2 and 0. It does not
 * fail — it silently reports wrong counts, which for a #1066 gate means
 * fabricating evidence that a delivery was approved.
 */
export function stripTagsAttributeAware(html: string): string {
  const TAG =
    /<\/?[A-Za-z][\w:-]*(?:\s+[\w:@.\[\]-]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*\s*\/?>/g;
  return html.replace(TAG, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
}

/** First standalone integer in a cell, after attribute-aware tag stripping. */
function firstInt(cellHtml: string): number {
  const m = stripTagsAttributeAware(cellHtml).match(/-?\d+/);
  return m ? Number(m[0]) : 0;
}

/**
 * Parse Connect's `WorkerDeliverView` HTML fragment
 * (`GET /a/<domain>/opportunity/<opportunity_id>/workers/deliver/`, sent with
 * `HX-Request: true`) into one {@link WorkerDeliverRow} per accepted worker.
 *
 * The Deliver counterpart to {@link parseWorkerLearnTable}. Confirmed live
 * 2026-07-30 against opp `1a30f061-…` (domain `ai-demo-space`) — columns in
 * order:
 *
 *   # | Status | Name | Last active | Payment unit | Delivery progress |
 *   Delivered | Approved | Rejected | (action)
 *
 * Columns are resolved by `<thead>` header LABEL, never by fixed index, and a
 * reshape throws {@link WorkerDeliverTableSchemaError} rather than returning
 * wrong answers.
 *
 * Per-field extraction:
 *   - **name**: first `<p>` inside the Name cell (the second is an internal
 *     username id), same shape as the learn table.
 *   - **delivered / approved / rejected**: the leading integer of each cell,
 *     via {@link stripTagsAttributeAware} — see that function for why the
 *     naive tag-strip reads numbers out of Alpine/htmx attributes.
 *   - **progress_completed / progress_total**: the progress bar renders the
 *     completed count in a centred `<div>` and the target in a trailing
 *     `<span>`; both are read as the two integers in the cell, in order.
 *
 * Returns `{ workers: [] }` for an empty roster (no data rows).
 */
export function parseWorkerDeliverTable(html: string): { workers: WorkerDeliverRow[] } {
  const rowRegex = /<tr\b[^>]*class="[^"]*\b(?:even|odd)\b[^"]*"[^>]*>([\s\S]*?)<\/tr>/g;
  const rows = [...html.matchAll(rowRegex)];
  if (rows.length === 0) return { workers: [] };

  const theadMatch = html.match(/<thead[^>]*>([\s\S]*?)<\/thead>/);
  const headers = theadMatch
    ? [...theadMatch[1].matchAll(/<th[^>]*>([\s\S]*?)<\/th>/g)].map((h) => normalizeHeaderLabel(h[1]))
    : [];
  const col: Partial<Record<keyof typeof WORKER_DELIVER_COLUMNS, number>> = {};
  const missing: string[] = [];
  for (const [field, spec] of Object.entries(WORKER_DELIVER_COLUMNS) as Array<
    [keyof typeof WORKER_DELIVER_COLUMNS, (typeof WORKER_DELIVER_COLUMNS)[keyof typeof WORKER_DELIVER_COLUMNS]]
  >) {
    const idx = headers.findIndex(spec.match);
    if (idx >= 0) col[field] = idx;
    else missing.push(spec.label);
  }
  if (missing.length > 0) throw new WorkerDeliverTableSchemaError(missing, headers);

  const workers: WorkerDeliverRow[] = [];
  for (const m of rows) {
    const rawCells = [...m[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g)].map((c) => c[1]);

    const nameCellRaw = rawCells[col.name!] ?? '';
    const firstP = nameCellRaw.match(/<p[^>]*>([\s\S]*?)<\/p>/);
    const name = stripTagsAttributeAware(firstP ? firstP[1] : nameCellRaw);

    const progressRaw = rawCells[col.progress!] ?? '';
    const progressInts = [...stripTagsAttributeAware(progressRaw).matchAll(/\d+/g)].map((x) => Number(x[0]));

    const lastActive = stripTagsAttributeAware(rawCells[col.last_active!] ?? '');
    const paymentUnit = stripTagsAttributeAware(rawCells[col.payment_unit!] ?? '');

    workers.push({
      name,
      payment_unit: paymentUnit || null,
      delivered: firstInt(rawCells[col.delivered!] ?? ''),
      approved: firstInt(rawCells[col.approved!] ?? ''),
      rejected: firstInt(rawCells[col.rejected!] ?? ''),
      progress_completed: progressInts.length > 0 ? progressInts[0] : null,
      progress_total: progressInts.length > 1 ? progressInts[1] : null,
      last_active: lastActive || null,
    });
  }
  return { workers };
}

/**
 * Fields recoverable from the VIEWER-tier opportunity dashboard
 * (`/a/<org>/opportunity/<id>/`), for dimagi-internal/ace#1461.
 *
 * Every field is optional: this is a degraded read, and a field that is not
 * on the page must come back `undefined` rather than be fabricated. Callers
 * merge it under the edit-form read, never over it.
 */
export interface OpportunityDashboardFields {
  name?: string;
  description?: string;
  program_name?: string;
  is_test?: boolean;
  /** The rendered badge, verbatim. `active` below is DERIVED from it — see the note. */
  status_badge?: 'Active' | 'Ended' | 'Inactive';
  active?: boolean;
  delivery_type?: string;
  start_date?: string;
  end_date?: string;
  max_workers?: number;
  max_deliveries?: number;
  currency?: string;
  total_budget?: string;
}

/**
 * Parse the read-only opportunity dashboard that VIEWER-tier accounts can see.
 *
 * Why this exists: `getOpportunity` hydrated metadata exclusively from the
 * `/edit` form, which is `org_member_required` and raises `Http404` for a
 * viewer — so a pure READ hard-failed with a 404 for accounts that can see the
 * opportunity perfectly well in a browser (ace#1461). The dashboard is
 * `org_viewer_required` and already carries most of the same fields.
 *
 * The parse shape is taken from the Django template and view themselves
 * (`opportunity/dashboard.html`, `OpportunityDashboard.get_context_data`),
 * not from one live page capture. Per CLAUDE.md § "close the loop to the
 * source of truth", the source is the better authority here: a live fetch
 * tells you what one page looked like once, the template tells you what every
 * page always renders.
 *
 * TWO HONEST LIMITS, both deliberate:
 *
 * 1. `active` is DERIVED FROM A THREE-WAY BADGE AND IS LOSSY IN ONE DIRECTION.
 *    The template renders `Active` when `is_active` (= not archived AND active
 *    AND end_date >= today), `Ended` when `active and has_ended`, else
 *    `Inactive`. So `Active` and `Ended` both mean the `active` FIELD is true —
 *    an "Ended" opportunity is still `active: true` in the database. But
 *    `Inactive` is ambiguous: it is produced by `active=False`, *and also* by
 *    an archived opportunity, *and also* by a null `end_date`, all of which
 *    can hold with `active=True`. We map Inactive -> false because that is the
 *    common case, and `status_badge` is returned alongside so a caller that
 *    cares can see the raw signal instead of the lossy boolean.
 *
 * 2. `short_description` and `country` are NOT on this page at all. They stay
 *    `undefined`. Do not infer them from `description`.
 *
 * Three things the dashboard has that the EDIT FORM DOES NOT: `start_date`,
 * `total_budget` and `program_name`. The edit form carries none of them (see
 * the field inventory in `getOpportunity`), which is why `getOpportunity`
 * runs this parse on EVERY read and not only on the viewer-tier degrade —
 * without it, `connect-program-setup` § Step 4a's Σ(total_budget) headroom
 * sum has no obtainable inputs at all and silently no-ops on every run
 * (dimagi-internal/ace#1550).
 */
/**
 * Whether the opportunity DASHBOARD half of a `get_opportunity` read actually
 * produced an answer (dimagi-internal/ace#1637).
 *
 * `total_budget`, `start_date` and `program_name` come ONLY from the dashboard
 * (the edit form carries none of them — see the field inventory in
 * `getOpportunity`). Each degrades to `undefined` when its card is absent. That
 * made two very different facts indistinguishable to a caller:
 *
 *   - "this opportunity is in no program / states no budget"  (absent)
 *   - "we could not read the page that would have told us"    (unread)
 *
 * `connect-program-setup § Step 4a` sums `total_budget` over a program's opps
 * to size the ceiling, and it treated the second case as the first. On
 * `bednet-check-2-visit/20260825-1310`, 16 of 81 hydrated `ai-demo-space` rows
 * came back with the LIST-page key set only — no `program_name`, no
 * `total_budget`, no `start_date`, no app ids — while 65 rows carried all of
 * them. Two of the 16 were prior runs of the very program being sized. Σ went
 * UNKNOWN and the unconditional conservative raise fired, inflating a live
 * LLO-facing ceiling from 19,400 to 64,400 against a known consumption of
 * 4,062 — on every run, forever.
 *
 * WHAT THIS DOES AND DOES NOT CLAIM. It does not claim to know WHY those rows
 * do not render their cards; `active` is correlated but demonstrably not causal
 * (5 inactive rows DO carry the fields). Root-causing that needs the live
 * surface. What it does is make the DISTINCTION decidable from the bytes we
 * already have, so a caller stops inferring absence from silence:
 *
 *   `ok`         — the page rendered as an opportunity dashboard AND its
 *                  infocard block parsed. A field that is still `undefined` is
 *                  genuinely not stated on the page.
 *   `setup_incomplete` — Connect REFUSED to render the dashboard and redirected
 *                  to the payment-unit wizard, because `is_setup_complete` is
 *                  false (no payment units, or no total_budget / start_date /
 *                  end_date). The dashboard-only fields are not merely unread:
 *                  NO Connect read surface states them for this opportunity.
 *                  This is the ace#1637 cohort, root-caused 2026-09-06.
 *   `no_cards`   — the page rendered, but the `<h6>label</h6><p>value</p>`
 *                  infocard block that carries Max Budget / Start Date / End
 *                  Date is absent. The dashboard-only fields are UNREAD, not
 *                  absent.
 *   `not_a_dashboard` — the body is not an opportunity dashboard at all (no
 *                  `<h1>` title). Everything dashboard-sourced is unread.
 *   `not_fetched` — no body: the detail page was not 200. Same conclusion, and
 *                  kept separate because it is a transport fact, not a parse
 *                  one.
 *
 * Only `ok` licenses reading `undefined` as "absent".
 */
export type DashboardReadStatus =
  | 'ok'
  | 'setup_incomplete'
  | 'no_cards'
  | 'not_a_dashboard'
  | 'not_fetched';

/**
 * Connect's own name for the page an unfinalized opportunity's dashboard URL
 * redirects to. Matched as a SUFFIX of the `Location` header so the org slug
 * and opportunity id in the path are irrelevant.
 *
 * `commcare_connect/opportunity/urls.py`:
 *   path("<slug:opp_id>/payment_units/create", view=add_payment_units,
 *        name="add_payment_units")
 */
const ADD_PAYMENT_UNITS_PATH = '/payment_units/create';

/**
 * Classify the dashboard read. `html` is the detail-page body, or `''`/
 * `undefined` when the fetch did not return 200. `response` carries the raw
 * status + `Location` of that fetch, which the caller MUST make with
 * `maxRedirects: 0` — following the redirect is what hid the root cause for
 * two weeks (see the `setup_incomplete` branch below).
 *
 * Otherwise deliberately keyed on the SHAPE the parser depends on, not on any
 * one field being present: a dashboard for an opportunity with no program and
 * no budget is a legitimate `ok`, and must not be reported as unread.
 */
export function classifyDashboardRead(
  html: string | undefined | null,
  response?: { status?: number; location?: string },
): DashboardReadStatus {
  // ace#1637 root cause, settled against the live surface and upstream source
  // on 2026-09-06: an opportunity whose setup is unfinished does not render a
  // dashboard AT ALL. `OpportunityDashboard.get` redirects it:
  //
  //   if not self.object.is_setup_complete:
  //       messages.warning(request, "Please complete the opportunity setup to view it")
  //       return redirect("opportunity:add_payment_units", ...)
  //
  // (`commcare_connect/opportunity/views.py`, and `is_setup_complete` is
  // `paymentunit_set.exists() and total_budget and start_date and end_date`,
  // plus max_total/max_daily on every payment unit.)
  //
  // Measured on `ai-demo-space` the same day: 11 of 11 rows this function used
  // to call `no_cards` returned `302 -> .../payment_units/create`, and 6 of 6
  // `ok` rows returned 200. The classifier only ever saw `no_cards` because
  // the fetch FOLLOWED the redirect and handed it the payment-unit wizard —
  // a page with an <h1> and no infocards. So the answer looked like a parse
  // shortfall on a dashboard when it was Connect declining to render one.
  //
  // This is reported as its own status because it is a FACT about the
  // opportunity, not a failure of the read: no read surface in Connect states
  // `total_budget` for such a row (the edit form has no budget field, and
  // /finalize/ redirects to the same wizard — both verified live).
  if (response?.status != null && response.status >= 300 && response.status < 400) {
    const loc = response.location ?? '';
    if (loc.split('?')[0].replace(/\/$/, '').endsWith(ADD_PAYMENT_UNITS_PATH)) {
      return 'setup_incomplete';
    }
  }
  if (!html) return 'not_fetched';
  // The title is the one element every rendered dashboard has, and the anchor
  // the description parse already depends on.
  if (!/<h1[^>]*>[\s\S]*?<\/h1>/.test(html)) return 'not_a_dashboard';
  // `basic_details` infocards: <h6>Label</h6><p>Value</p>. This block is what
  // carries Max Budget, Start Date, End Date, Delivery Type, Max Connect
  // Workers and Max Service Deliveries. No block, no dashboard-only fields.
  if (!/<h6[^>]*>[\s\S]*?<\/h6>\s*<p[^>]*>[\s\S]*?<\/p>/.test(html)) return 'no_cards';
  return 'ok';
}

/**
 * The dashboard's opportunity-title `<h1>` — `opportunity/dashboard.html`
 * renders it `class="text-2xl font-medium block"`. The site chrome's brand
 * `<h1 class="text-lg text-brand-deep-purple font-medium">Connect</h1>`
 * precedes it on every live page and must never be read as the title
 * (dimagi-internal/ace#3585). Undefined when the page has no title `<h1>`.
 * `(?:^|\s)class=` so the Alpine `:class="…"` binding is not mistaken for it.
 */
function findDashboardTitleH1(html: string): { inner: string; end: number } | undefined {
  for (const m of html.matchAll(/<h1\b([^>]*)>([\s\S]*?)<\/h1>/g)) {
    const cls = m[1].match(/(?:^|\s)class="([^"]*)"/)?.[1] ?? '';
    if (/(?:^|\s)text-2xl(?:\s|$)/.test(cls)) return { inner: m[2], end: m.index! + m[0].length };
  }
  return undefined;
}

export function parseOpportunityDashboard(html: string): OpportunityDashboardFields {
  const out: OpportunityDashboardFields = {};

  // <h1 class="text-2xl font-medium block" ...>{{ object.name }}</h1>
  //
  // NOT the page's first <h1> (dimagi-internal/ace#3585): every live Connect
  // page opens with the chrome's brand <h1>Connect</h1>, so a first-<h1>
  // match read every live dashboard's name as "Connect". At the holding (NM)
  // org the edit form 404s and this parse is the only name source, so
  // `checkOppPostcondition` passed on `read back "Connect"`. No title <h1>
  // means the name is UNKNOWN (undefined), never the chrome's brand.
  const h1 = findDashboardTitleH1(html);
  if (h1) {
    const name = decodeHtmlEntities(stripTagsAttributeAware(h1.inner));
    if (name) out.name = name;
    // The description is the <p> immediately following the title <h1> in the
    // same block. Anchor on it so an unrelated <p> elsewhere can't win.
    const descAfterH1 = html.slice(h1.end).match(/^\s*<p[^>]*>([\s\S]*?)<\/p>/);
    if (descAfterH1) {
      const d = decodeHtmlEntities(stripTagsAttributeAware(descAfterH1[1]));
      if (d) out.description = d;
    }
  }

  // <h3 class="text-sm font-medium text-brand-sky flex-1">{{ object.program.name }}</h3>
  const h3 = html.match(/<h3[^>]*text-brand-sky[^>]*>([\s\S]*?)<\/h3>/);
  if (h3) {
    const p = decodeHtmlEntities(stripTagsAttributeAware(h3[1]));
    if (p) out.program_name = p;
  }

  // x-data="{isTest: true, ...}" — Django renders yesno:'true,false,none'.
  const isTest = html.match(/x-data\s*=\s*"\{\s*isTest:\s*(true|false|none)/);
  if (isTest && isTest[1] !== 'none') out.is_test = isTest[1] === 'true';

  // <span class="badge badge-md positive-dark">Active</span>  (or Ended / Inactive)
  const badge = html.match(/<span[^>]*class="[^"]*badge[^"]*"[^>]*>\s*(Active|Ended|Inactive)\s*<\/span>/);
  if (badge) {
    out.status_badge = badge[1] as OpportunityDashboardFields['status_badge'];
    // See limit (1) above: Ended still means the `active` field is true.
    out.active = badge[1] === 'Active' || badge[1] === 'Ended';
  }

  // basic_details infocards: <h6 ...>Label</h6> <p>Value</p>. Three of the six
  // values are wrapped by header_with_tooltip in a <span x-tooltip>, so the
  // value must be tag-stripped, not read raw.
  const cards = new Map<string, string>();
  for (const m of html.matchAll(/<h6[^>]*>([\s\S]*?)<\/h6>\s*<p[^>]*>([\s\S]*?)<\/p>/g)) {
    const label = decodeHtmlEntities(stripTagsAttributeAware(m[1]));
    const value = decodeHtmlEntities(stripTagsAttributeAware(m[2]));
    if (label) cards.set(label, value);
  }

  // `safe_display` renders a missing value as the literal "---".
  const card = (label: string): string | undefined => {
    const v = cards.get(label);
    return v && v !== '---' ? v : undefined;
  };

  out.delivery_type = card('Delivery Type');
  out.start_date = card('Start Date');
  out.end_date = card('End Date');

  const workers = card('Max Connect Workers');
  if (workers && /^\d+$/.test(workers)) out.max_workers = Number(workers);

  const deliveries = card('Max Service Deliveries');
  if (deliveries && /^\d+$/.test(deliveries)) out.max_deliveries = Number(deliveries);

  // "Max Budget" renders as f"{currency_code} {intcomma(total_budget)}",
  // e.g. "USD 1,250,000". Split rather than regex the number out, so an
  // unexpected shape degrades to undefined instead of a wrong figure.
  const budget = card('Max Budget');
  if (budget) {
    const m = budget.match(/^([A-Za-z]{3})\s+([\d,.]+)$/);
    if (m) {
      out.currency = m[1];
      out.total_budget = m[2].replace(/,/g, '');
    }
  }

  return out;
}

/**
 * What upstream's shared table footer declares about server-side pagination.
 *
 * Every field is optional because the footer is CONDITIONAL: Connect renders
 * it only `{% if table.page and table.paginator.count > DEFAULT_PAGE_SIZE %}`
 * (`commcare_connect/templates/base_table.html`), so a list of 20 rows or
 * fewer carries no footer at all. An absent field therefore means "the page
 * did not say", never "there is one page".
 */
export interface TablePagination {
  /** `table.paginator.num_pages` — the authoritative total page count. */
  num_pages?: number;
  /** `table.page.number` — the page the server actually rendered. */
  current_page?: number;
  /**
   * `table.prefixed_page_field` — the query parameter that selects a page.
   * django-tables2 prefixes it per table, so it is read off the page rather
   * than assumed to be `page`.
   */
  page_field?: string;
}

/**
 * Parse the pagination footer that every Connect list table renders.
 *
 * Source of truth: `commcare_connect/templates/base_table.html`, the project's
 * `DJANGO_TABLES2_TEMPLATE` (`config/settings/base.py:357`). It renders
 *
 *   <input type="number" value="{{ table.page.number }}" min="1"
 *          max="{{ table.paginator.num_pages }}" ...
 *          hx-on:change="goToPage('{{ table.prefixed_page_field }}', this.value)">
 *   <span class="whitespace-nowrap ml-1">of {{ table.paginator.num_pages }}</span>
 *
 * so the total page count AND the name of the page parameter are both on the
 * page. That matters because django-tables2 does NOT 404 an out-of-range page:
 * `RequestConfig.configure` runs with `silent=True` by default and maps
 * `EmptyPage` to `paginator.page(paginator.num_pages)` — the LAST page
 * (django_tables2/config.py). A scraper that walks `&page=N` until it gets an
 * error therefore never terminates; it has to know when to stop.
 */
export function parseTablePagination(html: string): TablePagination {
  const out: TablePagination = {};
  for (const m of html.matchAll(/goToPage\(\s*['"]([A-Za-z0-9_-]+)['"]/g)) {
    if (m[1] !== 'page_size') {
      out.page_field = m[1];
      break;
    }
  }
  for (const m of html.matchAll(/<input\b[^>]*>/gi)) {
    const tag = m[0];
    if (!/type=["']?number/i.test(tag) || !/goToPage/.test(tag)) continue;
    const max = tag.match(/\bmax=["']?(\d+)/);
    if (max) out.num_pages = Number(max[1]);
    const value = tag.match(/\bvalue=["']?(\d+)/);
    if (value) out.current_page = Number(value[1]);
    break;
  }
  if (out.num_pages === undefined) {
    // Fallback to the human-readable "of <n>" the same footer prints, so a
    // restyled input still yields the count.
    const of = html.match(/>\s*of\s+(\d+)\s*</i);
    if (of) out.num_pages = Number(of[1]);
  }
  return out;
}

/**
 * Django's `django.utils.text.slugify`, which Connect's `slugify_uniquely`
 * starts from (`commcare_connect/utils/db.py`, `Organization.save`). Used only
 * to PREDICT an org's slug: `slugify_uniquely` appends `-1`, `-2`… on a
 * collision, so the real slug is the one Connect's redirect names
 * (dimagi-internal/ace#3170).
 */
export function djangoSlugify(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[^\x00-\x7F]/g, '')
    .toLowerCase()
    .replace(/[^\w\s-]/g, '')
    .replace(/[-\s]+/g, '-')
    .replace(/^[-_]+|[-_]+$/g, '');
}

export interface HeaderMembership {
  slug: string;
  name: string;
}

/**
 * The organizations the signed-in user belongs to, read from the header's
 * organization selector (`templates/layouts/header.html`), which renders one
 * `<li><a href="/a/<slug>/opportunity/"><p …>{{ name }}</p>` per membership
 * other than the CURRENT org (`request.org`). On a page with no current org
 * (e.g. `/register/organization/`) that is every membership. Names are
 * returned decoded and trimmed (dimagi-internal/ace#3170).
 */
export function parseHeaderMemberships(html: string): HeaderMembership[] {
  const out: HeaderMembership[] = [];
  const seen = new Set<string>();
  const re = /<a\s+href="\/a\/([A-Za-z0-9_-]+)\/opportunity\/"\s*>\s*<p\b[^>]*>([\s\S]*?)<\/p>/g;
  for (const m of html.matchAll(re)) {
    const slug = m[1];
    if (seen.has(slug)) continue;
    seen.add(slug);
    out.push({ slug, name: decodeHtmlEntities(m[2].replace(/<[^>]+>/g, '')).trim() });
  }
  return out;
}

/**
 * The org slug from the redirect `organization_create` issues on success:
 * `opportunity:list` (`/a/<slug>/opportunity/`) normally, `organization:home`
 * (`/a/<slug>/organization/`) when the creator skipped membership. Accepts an
 * absolute or relative `Location`. Returns null for anything else.
 */
export function parseOrgSlugFromCreateRedirect(location: string | undefined): string | null {
  if (!location) return null;
  const m = location.match(/^(?:https?:\/\/[^/]+)?\/a\/([A-Za-z0-9_-]+)\/(?:opportunity|organization)\/?(?:[?#].*)?$/);
  return m ? m[1] : null;
}
