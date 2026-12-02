//
// Output preview CAPTURE — the deterministic half of `skills/output-preview-capture`.
//
// Rule (ace-web `docs/specs/2026-09-29-output-previews-design.md`, addendum
// 2026-09-30): every output ace-web lists is either a file its in-page viewer
// draws, or has one or more GOOD screenshots. ace-web computes which outputs
// are neither — `GET /api/w/{ws}/opps/{slug}/runs/{run}/preview-gaps` — and
// this module turns one gap into a capture plan: which session opens it, which
// page(s) to photograph, what makes the frame good or bad, and where the frames
// go. The browser work lives in `scripts/output-preview-capture.ts`; the Drive
// writes and the final LOOK at every frame live in the skill.
//
// What this module never does: re-derive ace-web's product walk. A gap's
// `output_key` is exactly the key the index must name, and `phase` is the
// run_state phase that owns the output — both are used verbatim.
//
// Reuses `lib/output-previews.ts` for the contract itself (slug, folder, file
// name, index) — one writer of the rules, many callers.

import { parse as parseYaml } from 'yaml';
import { normalizePhaseKey, phaseFolder, PHASE_DEFS, type Phase } from './artifact-manifest.js';
import { isLegacyOcsStartUrl } from './ocs-public-chat-url.js';
import { normalizeDriveExport } from './drive-export.js';
import {
  buildPreviewsIndex,
  previewFileName,
  previewsFolderPath,
  type PreviewFrameInput,
  type PreviewsIndex,
} from './output-previews.js';

/** `captured_by` on every index this skill writes. */
export const CAPTURED_BY = 'output-preview-capture';

/**
 * The chat box on an OCS public chat page, legacy or current. The legacy
 * `/a/<team>/chatbots/<public_id>/start/` page is a server-rendered form
 * (`[name=message]`); the "Public link" page ACE now hands out
 * (`/c/<widget_token>/`, OCS #4792, ace#3046) renders `<open-chat-studio-widget>`,
 * whose box is a `textarea.message-textarea` inside an OPEN shadow root —
 * Playwright CSS pierces it, so one selector covers both. Observed live
 * 2026-10-16 on `/c/wi2488M38JpSOQNIG41Ed1uLzbGerHnR/` (noora-health clone):
 * the legacy selector alone matched nothing and a working chat probed "blank".
 */
export const CHAT_INPUT_SELECTOR = 'input[name=message], textarea[name=message], textarea.message-textarea';
/** A bot reply on either page: legacy `.chat-message-system`, widget `.message-bubble-assistant` (same observation). */
export const CHAT_BOT_REPLY_SELECTOR = '#message-list .chat-message-system, .message-bubble-assistant';

export type PreviewAuth = 'connect' | 'labs' | 'hq' | 'ocs' | 'google' | 'public' | 'canopy';

export type GapReason = 'no-preview' | 'not-viewable-file';

export interface PreviewGap {
  id: string;
  /** run_state phase key that owns the output (`connect-setup`, …). */
  phase: string;
  /** Dotted key under `phases.<phase>.products` — the index names exactly this. */
  output_key: string;
  kind: string;
  title: string;
  url: string | null;
  file_id: string | null;
  reason: GapReason;
  auth: PreviewAuth;
  /**
   * The anonymous page for the output, when ace-web knows one (ace-web#831:
   * the chatbot's public chat, the solicitation's page). Absent on older
   * ace-web — the run_state fallback covers that.
   */
  public_url?: string | null;
}

export interface PreviewGapList {
  run_id: string | null;
  outputs: PreviewGap[];
  covered: number;
}

// ---------------------------------------------------------------------------
// The gap list
// ---------------------------------------------------------------------------

/**
 * `GET` URL for a run's gap list. `base` is `ACE_WEB_BASE_URL` (…/ace).
 * `refresh` sends `?refresh=true` (ace-web#832): ace-web drops its cached
 * snapshot and rebuilds from Drive. The re-fetch AFTER writing previews must
 * use it — the cached snapshot can predate the new `previews/` folders, and
 * then every gap just filled still reads as open.
 */
export function previewGapsUrl(base: string, workspace: string, opp: string, runId: string, refresh = false): string {
  for (const [name, v] of [['base', base], ['workspace', workspace], ['opp', opp], ['runId', runId]] as const) {
    if (!v || !String(v).trim()) throw new Error(`previewGapsUrl: ${name} is required`);
  }
  const enc = encodeURIComponent;
  const url = `${base.replace(/\/+$/, '')}/api/w/${enc(workspace)}/opps/${enc(opp)}/runs/${enc(runId)}/preview-gaps`;
  return refresh ? `${url}?refresh=true` : url;
}

/**
 * Validate ace-web's response. Throws on a shape this skill cannot act on —
 * a silent `[]` would read as "every output is covered".
 */
export function parsePreviewGaps(body: unknown): PreviewGapList {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new Error('preview-gaps: response is not a JSON object');
  }
  const b = body as Record<string, unknown>;
  if (!Array.isArray(b.outputs)) throw new Error('preview-gaps: `outputs` is not a list');
  const outputs: PreviewGap[] = b.outputs.map((raw, i) => {
    const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
    const phase = str(r.phase);
    const key = str(r.output_key);
    if (!phase || !key) throw new Error(`preview-gaps: outputs[${i}] lacks phase or output_key`);
    const url = str(r.url);
    return {
      id: str(r.id) || `${phase}:${key}`,
      phase,
      output_key: key,
      kind: str(r.kind) || 'link',
      title: str(r.title) || key,
      url: url || null,
      file_id: str(r.file_id) || null,
      reason: r.reason === 'not-viewable-file' ? 'not-viewable-file' : 'no-preview',
      auth: isAuth(r.auth) ? r.auth : authForUrl(url),
      public_url: str(r.public_url) || null,
    };
  });
  return {
    run_id: str(b.run_id) || null,
    outputs,
    covered: typeof b.covered === 'number' ? b.covered : 0,
  };
}

/**
 * Which session opens `url` — the same host rules as ace-web's `auth_for`,
 * plus one it gets wrong today: canopy's pages under `labs…/canopy/` sit on
 * the labs HOST but sign in with canopy's own Google login, so a labs session
 * lands on accounts.google.com (observed 2026-09-29 on a DDD package URL).
 */
export function authForUrl(url: string | null | undefined): PreviewAuth {
  let host = '';
  let path = '';
  try {
    const u = new URL(String(url ?? ''));
    host = u.hostname.toLowerCase();
    path = u.pathname;
  } catch {
    return 'public';
  }
  // canopy moved to its own host, canopy.dimagi.com (2026-10-05); the old labs mount
  // still 302s there, so both forms are canopy pages behind canopy's own login.
  if (host === 'canopy.dimagi.com' || host.startsWith('canopy.') || host.startsWith('canopy-')) return 'canopy';
  if (host === 'labs.connect.dimagi.com' && path.startsWith('/canopy/')) return 'canopy';
  if (host === 'connect.dimagi.com') return 'connect';
  if (host === 'labs.connect.dimagi.com') return 'labs';
  if (host.endsWith('commcarehq.org')) return 'hq';
  if (host.endsWith('openchatstudio.com')) return 'ocs';
  if (host === 'drive.google.com' || host === 'docs.google.com') return 'google';
  return 'public';
}

/** The session this skill actually uses for a gap (canopy override applied). */
export function effectiveAuth(gap: PreviewGap): PreviewAuth {
  if (gap.reason === 'not-viewable-file') return 'google';
  return authForUrl(gap.url) === 'canopy' ? 'canopy' : gap.auth;
}

// ---------------------------------------------------------------------------
// Which gaps this invocation handles
// ---------------------------------------------------------------------------

const APP_WALK_PHASE_ORDINAL = 6; // qa-and-training — the emulator walk is the primary app writer

function ordinalOf(phase: string): number | null {
  const key = normalizePhaseKey(phase);
  if (!key) return null;
  return PHASE_DEFS.find((p) => p.key === key)?.ordinal ?? null;
}

export interface GapSelection {
  capture: PreviewGap[];
  deferred: Array<{ gap: PreviewGap; why: string }>;
}

/**
 * Filter the list to what THIS invocation should photograph.
 *
 * - `phaseFilter` (a phase key in either key space) keeps only that phase's
 *   outputs; absent = all phases (the run-end sweep).
 * - A CommCare app is deferred until Phase 6 has had its turn: the emulator
 *   walk (`app-screenshot-capture`) is the app's primary preview writer and the
 *   HQ form summary is only the fallback when it left none. So at the end of
 *   Phase 3 the app gap is reported as deferred, not captured. The run-end
 *   sweep (`runEnd: true`) never defers — whatever is still missing then is
 *   the fallback's to fill, including a run that halted before Phase 6.
 * - `capturedPhase` is a run_state phase key: the phase the capture runs in
 *   (at run end, the last phase that ran). It becomes the index's
 *   `captured_phase`, which is when ace-web's replay reveals the frames.
 */
export function selectGaps(
  gaps: readonly PreviewGap[],
  opts: { phaseFilter?: string; capturedPhase: string; runEnd?: boolean },
): GapSelection {
  const filterKey = opts.phaseFilter ? normalizePhaseKey(opts.phaseFilter) : undefined;
  if (opts.phaseFilter && !filterKey) throw new Error(`unknown phase filter ${opts.phaseFilter}`);
  const capOrdinal = opts.runEnd ? Infinity : ordinalOf(opts.capturedPhase) ?? Infinity;
  const out: GapSelection = { capture: [], deferred: [] };
  for (const gap of gaps) {
    if (filterKey && normalizePhaseKey(gap.phase) !== filterKey) continue;
    if (gap.kind === 'commcare_app' && capOrdinal < APP_WALK_PHASE_ORDINAL) {
      out.deferred.push({ gap, why: 'app previews come from the Phase 6 emulator walk; the HQ fallback runs after it' });
      continue;
    }
    out.capture.push(gap);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Where the frames go
// ---------------------------------------------------------------------------

/** `<N>-<phase>` for the phase that BUILT the output (from PHASE_DEFS). */
export function phaseFolderForGap(gap: Pick<PreviewGap, 'phase'>): string {
  const key = normalizePhaseKey(gap.phase);
  if (!key) throw new Error(`gap phase ${JSON.stringify(gap.phase)} is not a known phase`);
  return phaseFolder(key as Phase);
}

/** `<N>-<phase>/previews/<slug>` relative to the run folder. */
export function captureFolderPath(gap: PreviewGap): string {
  return previewsFolderPath(phaseFolderForGap(gap), gap.output_key);
}

// ---------------------------------------------------------------------------
// The product node, read from the run's own run_state
// ---------------------------------------------------------------------------

/**
 * `phases.<phase>.products.<output_key>` from a parsed run_state — for fields
 * the gap does not carry (a chatbot's `public_url`, a solicitation's
 * `labs_program_id`, a program's `name`). Numeric segments index lists.
 */
export function productNodeAt(runState: unknown, phase: string, outputKey: string): Record<string, unknown> | null {
  const phases = rec(rec(runState).phases);
  let node: unknown = rec(phases[phase]).products;
  for (const seg of outputKey.split('.')) {
    if (Array.isArray(node) && /^\d+$/.test(seg)) node = node[Number(seg)];
    else node = rec(node)[seg];
    if (node === undefined || node === null) return null;
  }
  return node && typeof node === 'object' && !Array.isArray(node) ? (node as Record<string, unknown>) : null;
}

// ---------------------------------------------------------------------------
// The shot plan — what makes a GOOD screenshot for each kind
// ---------------------------------------------------------------------------

export type ShotMode =
  /** The top of the page at 1440×900 after the page settles. */
  | 'viewport'
  /** Scroll the first element containing `text` to the top, then the viewport. */
  | 'scroll-to-text'
  /**
   * The card that holds the output: found by an element whose attribute
   * contains `href` (a program's `/program/<uuid>/` — its edit / invite /
   * new-opportunity controls carry it), else by EXACT `text`. No confident
   * match → no frame; the first card on the page is never a fallback.
   */
  | 'card';

export interface Shot {
  step: string;
  mode: ShotMode;
  text?: string;
  /** card mode: a substring an attribute of an element INSIDE the card carries. */
  href?: string;
  caption: string;
  /**
   * card mode: once the card is found, re-caption the frame from the card's own
   * heading via `cardCaption` — the name run_state did not record.
   */
  captionFromCardHeading?: 'connect_program';
  /**
   * card mode: before the shot, clamp the card's elements matching `selector`
   * to `lines` lines and let them use the card's full width. A long free-text
   * field would otherwise turn the card into a tall, unreadable strip.
   */
  clamp?: { selector: string; lines: number };
}

export type CaptureStrategy = 'page' | 'ocs-chat' | 'drive-file';

export interface CapturePlan {
  gap: PreviewGap;
  auth: PreviewAuth;
  strategy: CaptureStrategy;
  /** Page to open (null for drive-file). */
  url: string | null;
  shots: Shot[];
  /** ocs-chat only — the one real question to ask. */
  question?: string;
  /** Set when there is nothing that CAN be captured; the reason is reported. */
  skip?: string;
  folder: string;
}

export interface PlanContext {
  /** `productNodeAt(runState, gap.phase, gap.output_key)`. */
  product?: Record<string, unknown> | null;
  /** From `pickChatQuestion(test prompts)` — required for a chatbot. */
  chatQuestion?: string | null;
  /**
   * The two orgs the run recorded — `runConnectOrgs(productNodeAt(runState,
   * gap.phase, 'connect'))`. Under `pm-nm` the opportunity is HELD by the NM
   * org, which ace@ is not a member of, so the gap's holder-facing url 404s;
   * the PM org reads the same opportunity (ace#2893).
   */
  connectOrgs?: { pm_org_slug: string | null; holding_org_slug: string | null } | null;
}

/**
 * The per-kind shot plan. Mirrors the spec's table:
 *
 * | Kind | Screenshot(s) |
 * |---|---|
 * | Connect program | its card on the org's Programs page, found by UUID or exact name, else skipped (Connect has no program detail route — the recorded `/program/<uuid>/` 404s) |
 * | Connect opportunity | top of its page; then its "Payments to Connect Workers" section |
 * | Chatbot | the PUBLIC chat with one real Phase 2 question answered — never the admin page |
 * | Any other output on a session the script has no login for (`auth: ocs`, e.g. `ocs_coach`) | the bot's public chat from `public_url` / `team_slug` + `public_id`, else skipped with the reason — never a login page |
 * | Solicitation | its labs page, opened in the solicitation's own program context |
 * | Labs dashboard / report | the rendered report with data loaded (top of page) |
 * | Demo-walkthrough package | the canopy package page, at its walkthrough's first scene |
 * | CommCare app (fallback) | the HQ app's Form Summary |
 * | Drive file the viewer cannot draw | Drive's thumbnail, or a render of the file |
 */
export function planCapture(gap: PreviewGap, ctx: PlanContext = {}): CapturePlan {
  const folder = captureFolderPath(gap);
  const auth = effectiveAuth(gap);
  const product = ctx.product ?? null;
  const t = gap.title;
  const base = { gap, auth, folder };

  if (gap.reason === 'not-viewable-file' || auth === 'google') {
    const fileId = gap.file_id ?? driveFileId(gap.url);
    if (!fileId) return { ...base, strategy: 'drive-file', url: null, shots: [], skip: 'no Drive file id on the gap' };
    return {
      ...base,
      strategy: 'drive-file',
      url: null,
      shots: [{ step: 'first-page', mode: 'viewport', caption: `${t} — first page` }],
    };
  }

  if (!gap.url) return { ...base, strategy: 'page', url: null, shots: [], skip: 'the gap has no url' };

  // A non-chatbot gap whose session the capture script cannot open (ace#2887).
  // A page shot would land on that system's login page every time, and the
  // retry would repeat it. OCS has an anonymous page for a bot — its public
  // chat — so use that when the product names one; otherwise skip, named.
  if (gap.kind !== 'chatbot' && !PAGE_SESSIONS.has(auth)) {
    if (auth === 'ocs') {
      return planPublicChat(
        base,
        gap,
        product,
        ctx,
        (q) => `${t} answering: "${truncate(q, 120)}"`,
        `the capture script has no OCS login (the admin page only shows the login), and ${NO_PUBLIC_LINK_REASON}`,
      );
    }
    return { ...base, strategy: 'page', url: gap.url, shots: [], skip: `the capture script has no ${auth} session to open ${gap.url}` };
  }

  switch (gap.kind) {
    case 'connect_program': {
      const listUrl = connectProgramListUrl(gap.url);
      if (!listUrl) return { ...base, strategy: 'page', url: gap.url, shots: [], skip: `not a Connect program url: ${gap.url}` };
      // Identify THIS program's card — by its UUID first, by its recorded name
      // second. Never by the gap title: "Connect program" is ace-web's default
      // label, and matching it (or nothing) photographed the first card on the
      // page — a probe program — on spark-facilitator/20260926-1800.
      const id = connectProgramId(gap.url) ?? (UUID.test(str(product?.id)) ? str(product?.id) : '');
      const name = str(product?.name) || str(product?.title);
      if (!id && !name) {
        return { ...base, strategy: 'page', url: listUrl, shots: [], skip: "could not identify the program's card (no program id in the url and no name in run_state)" };
      }
      return {
        ...base,
        strategy: 'page',
        url: listUrl,
        shots: [
          {
            step: 'program-card',
            mode: 'card',
            ...(id ? { href: `/program/${id}/` } : {}),
            ...(name ? { text: name } : {}),
            caption: programCardCaption(name),
            // Connect renders the program description in a half-width column
            // (`.card_description … max-w-1/2`). A PDD-length description made
            // the frame a 891×1570 strip of tiny text with the name, dates,
            // budget and invite funnel squeezed at the ends (spark-facilitator
            // /20260926-1800). Three full-width lines keep it a landscape card.
            clamp: { selector: '.card_description', lines: 3 },
            ...(name ? {} : { captionFromCardHeading: 'connect_program' as const }),
          },
        ],
      };
    }
    case 'connect_opportunity':
      return {
        ...base,
        strategy: 'page',
        url: connectOpportunityReadUrl(gap.url, ctx.connectOrgs),
        shots: [
          { step: 'overview', mode: 'viewport', caption: `Connect opportunity "${t}" — apps, payment units, dates and budget` },
          // The dashboard renders no "Verification" heading; "Payments to Connect
          // Workers" is the section below the tiles (ace#3588, bednet-check-2-visit/20261202-1251).
          { step: 'payments', mode: 'scroll-to-text', text: 'Payments to Connect Workers', caption: `Connect opportunity "${t}" — payments to Connect Workers` },
        ],
      };
    case 'chatbot':
      return planPublicChat(base, gap, product, ctx, (q) => `Support chatbot answering: "${truncate(q, 120)}"`, NO_PUBLIC_LINK_REASON);
    case 'solicitation':
      return {
        ...base,
        strategy: 'page',
        url: withLabsProgramContext(str(gap.public_url) || gap.url, product),
        shots: [{ step: 'solicitation', mode: 'viewport', caption: `Solicitation "${t}" as a candidate organisation sees it on labs` }],
      };
    case 'commcare_app': {
      const summary = hqFormSummaryUrl(gap.url);
      return {
        ...base,
        strategy: 'page',
        url: summary ?? gap.url,
        shots: [{ step: 'form-summary', mode: 'viewport', caption: `${t} — HQ form summary: modules and forms` }],
      };
    }
    case 'walkthrough':
      return {
        ...base,
        strategy: 'page',
        url: gap.url,
        // Not the top of the page: its hero is an H.264 video, which headless
        // Chromium cannot decode, so it paints as a white box (observed
        // 2026-09-29). The slideshow's first scene shows the narrative over the
        // live dashboard. Anchored on the section's own label — the sidebar
        // also says "Walkthrough slides".
        shots: [
          { step: 'first-scene', mode: 'scroll-to-text', text: 'canopy:walkthrough slideshow', caption: `${t} — the canopy demo package: the walkthrough's first scene over the live dashboard` },
        ],
      };
    default:
      // dashboard, a labs report recorded as a plain link, anything else with a url
      return {
        ...base,
        strategy: 'page',
        url: gap.url,
        shots: [{ step: auth === 'labs' ? 'report' : 'page', mode: 'viewport', caption: `${t} — ${auth === 'labs' ? 'the rendered report with its data' : 'top of the page'}` }],
      };
  }
}

/**
 * Sessions the capture script can open a PAGE with (`scripts/browser-sessions.ts`):
 * connect/hq log in, labs restores its session, canopy sends ACE's PAT, public
 * needs nothing. `ocs` is deliberately absent — that context is anonymous, so it
 * only ever opens a bot's PUBLIC chat; `google` never reaches a page shot.
 */
export const PAGE_SESSIONS: ReadonlySet<PreviewAuth> = new Set<PreviewAuth>(['connect', 'hq', 'labs', 'canopy', 'public']);

/** The `ocs-chat` plan on a bot's public chat — shared by `chatbot` and any `auth: ocs` output (ace#2887). */
function planPublicChat(
  base: Pick<CapturePlan, 'gap' | 'auth' | 'folder'>,
  gap: PreviewGap,
  product: Record<string, unknown> | null,
  ctx: PlanContext,
  caption: (question: string) => string,
  noUrlReason: string,
): CapturePlan {
  const gapUrl = str(gap.public_url);
  const publicUrl = (gapUrl && !isLegacyOcsStartUrl(gapUrl) ? gapUrl : null) || ocsPublicUrl(product);
  if (!publicUrl) return { ...base, strategy: 'ocs-chat', url: null, shots: [], skip: noUrlReason };
  const q = (ctx.chatQuestion ?? '').trim();
  if (!q) return { ...base, strategy: 'ocs-chat', url: publicUrl, shots: [], skip: 'no Phase 2 test question to ask (2-scenarios/pdd-to-test-prompts.md)' };
  return { ...base, strategy: 'ocs-chat', url: publicUrl, question: q, shots: [{ step: 'answer', mode: 'viewport', caption: caption(q) }] };
}

const PROGRAM_CARD_DETAIL = 'its card on the Programs page: delivery type, dates, budget and invite funnel';

/**
 * Caption for a Connect program's card. With a name: `<name> — its card …`.
 * Without one: `Connect program — its card …`. Never a placeholder standing in
 * for a name ("Connect program this program — …" shipped once, 0.13.1613).
 */
export function programCardCaption(name?: string | null): string {
  const n = str(name);
  return n ? `${n} — ${PROGRAM_CARD_DETAIL}` : `Connect program — ${PROGRAM_CARD_DETAIL}`;
}

/**
 * The caption for a card frame once the card's heading has been read: the
 * heading names the output when run_state did not. Blank heading → the plan's
 * own (name-free) caption.
 */
export function cardCaption(shot: Pick<Shot, 'caption' | 'captionFromCardHeading'>, heading: string | null | undefined): string {
  const h = str(heading).replace(/\s+/g, ' ');
  if (shot.captionFromCardHeading === 'connect_program' && h) return programCardCaption(h);
  return shot.caption;
}

/** File name for the Nth accepted frame of a plan. */
export function captureFileName(ordinal: number, shot: Pick<Shot, 'step'>): string {
  return previewFileName(ordinal, shot.step);
}

// ---------------------------------------------------------------------------
// URL helpers
// ---------------------------------------------------------------------------

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The program UUID in `…/a/<org>/program/<uuid>/…`, or null. */
export function connectProgramId(url: string | null | undefined): string | null {
  const m = /\/program\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:\/|$|\?)/i.exec(String(url ?? ''));
  return m ? m[1].toLowerCase() : null;
}

/**
 * `…/a/<org>/program/<uuid>/` → `…/a/<org>/program/`. Connect serves no program
 * detail page (checked 2026-09-29: `/program/<uuid>/`, `/view/`, `/edit/` and
 * `/opportunity/` under it all 404 `Resolver404`), so the org's Programs list
 * — where each program is a card — is the page that shows it.
 */
export function connectProgramListUrl(url: string): string | null {
  const m = /^(https?:\/\/[^/]+\/a\/[^/]+\/program\/)/.exec(url);
  return m ? m[1] : null;
}

/**
 * The url ACE's own session can open for a Connect opportunity (ace#2893).
 * The gap carries the HOLDER's deep link (`/a/<holding_org>/opportunity/…`) —
 * right for the holder, but under `pm-nm` ace@ is not a member of the holding
 * org and that page 404s by design. The PM org reads the same opportunity, so
 * swap the org segment to the PM org when the run recorded two different
 * orgs. Self-managed (or nothing recorded) → the url is returned unchanged.
 */
export function connectOpportunityReadUrl(
  url: string,
  orgs: { pm_org_slug: string | null; holding_org_slug: string | null } | null | undefined,
): string {
  const pm = orgs?.pm_org_slug;
  const holder = orgs?.holding_org_slug;
  if (!pm || !holder || pm === holder) return url;
  const m = /^(https?:\/\/[^/]+\/a\/)([^/]+)(\/opportunity\/.*)$/.exec(url);
  if (!m || m[2] !== holder) return url;
  return `${m[1]}${pm}${m[3]}`;
}

/** HQ app url → its Form Summary (`…/apps/view/<id>/summary/`). */
export function hqFormSummaryUrl(url: string): string | null {
  const m = /^(https?:\/\/[^/]*commcarehq\.org\/a\/[^/]+\/apps\/view\/[0-9a-f]+\/)/i.exec(url);
  return m ? `${m[1]}summary/` : null;
}

/**
 * Labs keeps a STICKY context (last program/opportunity viewed) and a
 * solicitation outside it reads "Solicitation not found" (404) for a user who
 * can see it — observed 2026-09-29, solicitation 22869 under a leftover
 * `opportunity_id=10065` context → 404; `?program_id=309` → 200. So a
 * solicitation is opened in its own program's context.
 */
export function withLabsProgramContext(url: string, product: Record<string, unknown> | null | undefined): string {
  const programId = str(product?.labs_program_id) || str(product?.program_id);
  if (!programId) return url;
  try {
    const u = new URL(url);
    if (u.searchParams.has('program_id') || u.searchParams.has('opportunity_id')) return url;
    u.searchParams.set('program_id', programId);
    return u.toString();
  } catch {
    return url;
  }
}

/**
 * The anonymous chat URL: the recorded `public_url` (the `/c/<token>/` link
 * `ocs_ensure_public_link` returned), or null. NEVER built (ace#3524): the
 * `/a/<team>/chatbots/<public_id>/start/` page ACE used to assemble from
 * `team_slug` + `public_id` is sunset by OCS on 2026-12-07 (#4777) and answers
 * 410 Gone once enforced, so a recorded legacy `/start/` URL is refused too.
 */
export function ocsPublicUrl(product: Record<string, unknown> | null | undefined): string | null {
  const recorded = str(product?.public_url);
  return recorded && !isLegacyOcsStartUrl(recorded) ? recorded : null;
}

/** The skip reason when an OCS output has no usable public link (ace#3524). */
export const NO_PUBLIC_LINK_REASON =
  'no public link recorded (products.<bot>.public_url must be the /c/<token>/ URL ocs_ensure_public_link returns; a legacy /start/ URL is not used — OCS sunsets it 2026-12-07, #4777)';

export function driveFileId(url: string | null | undefined): string | null {
  if (!url) return null;
  const m = /\/d\/([A-Za-z0-9_-]{10,})/.exec(url) ?? /[?&]id=([A-Za-z0-9_-]{10,})/.exec(url);
  return m ? m[1] : null;
}

// ---------------------------------------------------------------------------
// The chat question
// ---------------------------------------------------------------------------

const ADVERSARIAL = new Set([
  'should-refuse',
  'out-of-scope',
  'hallucination-probe',
  'leading-question',
  'negative-frame',
  'safety-critical',
  'ambiguous-intent',
]);

/**
 * One REAL question from Phase 2's `pdd-to-test-prompts.md` for the chatbot
 * picture. Eligible: not adversarial, expects no escalation, not the generic
 * "what is this opportunity about" opener. Among those, the one whose EXPECTED
 * ANSWER is shortest — the frame has to hold the question and the whole answer,
 * and a long answer pushes the question off the top (the first real run's
 * frame showed only the tail of an answer). Falls back to the first
 * non-adversarial prompt. Tolerates a `text/markdown` export's escapes.
 */
export function pickChatQuestion(markdown: string): string | null {
  const doc = normalizeDriveExport(String(markdown ?? ''));
  const heads = [...doc.matchAll(/^##\s+Prompt\s+\d+[^\n]*$/gim)];
  const prompts = heads.map((m, i) => {
    const start = (m.index ?? 0) + m[0].length;
    const end = i + 1 < heads.length ? heads[i + 1].index ?? doc.length : doc.length;
    const body = doc.slice(start, end);
    const field = (name: string) => {
      const r = new RegExp(`\\*\\*${name}:?\\*\\*:?\\s*([^\\n]+)`, 'i').exec(body);
      return r ? r[1].trim() : '';
    };
    // The summary may wrap onto following lines, up to the next **Field:**.
    const summary = /\*\*Expected answer summary:?\*\*:?\s*([\s\S]*?)(?=\n\s*\*\*|$)/i.exec(body)?.[1].trim() ?? '';
    return { category: field('Category').toLowerCase(), question: field('Question'), escalation: field('Expected escalation').toLowerCase(), summary };
  });
  const usable = prompts.filter((p) => p.question && !ADVERSARIAL.has(p.category));
  const specific = usable.filter(
    (p) => (p.escalation === '' || p.escalation.startsWith('none')) && !/what is this (opportunity|programme|program) about/i.test(p.question),
  );
  const withSummary = specific.filter((p) => p.summary);
  const shortest = withSummary.length
    ? withSummary.reduce((a, b) => (b.summary.length < a.summary.length ? b : a))
    : specific[0];
  return (shortest ?? usable[0])?.question ?? null;
}

// ---------------------------------------------------------------------------
// Screening a captured page — the deterministic pre-check before the LOOK
// ---------------------------------------------------------------------------

export interface PageSignals {
  status: number;
  finalUrl: string;
  title: string;
  /** `document.body.innerText`, whitespace-collapsed. */
  text: string;
}

export interface ScreenResult {
  ok: boolean;
  reason?: 'login' | 'error' | 'not-found' | 'maintenance' | 'blank' | 'loading' | 'duplicate';
  detail?: string;
}

/**
 * Catch the frames that are certainly bad before anyone looks at them: a login
 * page, an HTTP error, a 404 body, OCS's maintenance page, a near-empty page, a
 * page still loading. Every frame that PASSES is still viewed by the skill —
 * this rejects the obvious, it does not certify the rest.
 */
export function screenPage(s: PageSignals): ScreenResult {
  const url = s.finalUrl.toLowerCase();
  const text = s.text.replace(/\s+/g, ' ').trim();
  const lower = text.toLowerCase();
  if (
    /accounts\.google\.com|\/accounts\/login|\/labs\/login|\/oauth\/authorize|\/login\/?(\?|$)/.test(url) ||
    /^sign in\b|sign in - google accounts/i.test(s.title)
  ) {
    return { ok: false, reason: 'login', detail: `landed on a login page: ${s.finalUrl}` };
  }
  if (s.status === 503 || /temporarily unavailable|under maintenance/.test(lower)) {
    return { ok: false, reason: 'maintenance', detail: `maintenance / unavailable page (HTTP ${s.status})` };
  }
  if (s.status === 404 || /page not found|resolver404|solicitation not found|\bnot found\b.{0,20}$/i.test(text.slice(0, 400))) {
    return { ok: false, reason: 'not-found', detail: `not found (HTTP ${s.status})` };
  }
  if (s.status >= 400) return { ok: false, reason: 'error', detail: `HTTP ${s.status}` };
  if (/server error|traceback|something went wrong/.test(lower.slice(0, 600))) {
    return { ok: false, reason: 'error', detail: 'error text on the page' };
  }
  if (text.length < 80) return { ok: false, reason: 'blank', detail: `only ${text.length} characters of text` };
  if (text.length < 400 && /\bloading\b|please wait/.test(lower)) {
    return { ok: false, reason: 'loading', detail: 'the page is still loading' };
  }
  return { ok: true };
}

/**
 * A frame byte-identical to an earlier frame of the SAME output shows nothing
 * the earlier one did not, so its caption is a claim the image cannot back
 * (ace#3588: a Connect opportunity's `02-verification` scroll-to-text shot
 * landed on the unscrolled page, came out the same bytes as `01-overview`, and
 * passed with `ok: true`). `hash` is the frame file's content hash; `earlier`
 * maps each already-accepted frame's hash to its file name.
 */
export function screenDuplicateFrame(hash: string, earlier: ReadonlyMap<string, string>): ScreenResult {
  const same = earlier.get(hash);
  if (same === undefined) return { ok: true };
  return { ok: false, reason: 'duplicate', detail: `byte-identical to ${same}; the shot never moved off the earlier view` };
}

/** dHash grid: 17 columns x 16 rows of greyscale, giving 16 x 16 = 256 bits. */
export const DHASH_WIDTH = 17;
export const DHASH_HEIGHT = 16;

/**
 * Two frames whose difference hashes are this close show the same view: a
 * re-encode, an anti-aliasing flicker or a blinking caret moves a handful of
 * 256 bits, a scroll to another section moves dozens. Not calibrated against
 * a live near-duplicate pair (ace#3588 residual); the byte screen above stays
 * the exact check.
 */
export const PERCEPTUAL_DUPLICATE_MAX_BITS = 6;

/**
 * Difference hash of a `DHASH_WIDTH` x `DHASH_HEIGHT` greyscale grid (row-major,
 * one byte per pixel): bit = pixel brighter than its right neighbour. Hex string.
 */
export function differenceHash(grey: Uint8Array): string {
  if (grey.length !== DHASH_WIDTH * DHASH_HEIGHT) {
    throw new Error(`differenceHash wants a ${DHASH_WIDTH}x${DHASH_HEIGHT} greyscale grid, got ${grey.length} bytes`);
  }
  let hex = '';
  let nibble = 0;
  let bits = 0;
  for (let y = 0; y < DHASH_HEIGHT; y++) {
    for (let x = 0; x < DHASH_WIDTH - 1; x++) {
      nibble = (nibble << 1) | (grey[y * DHASH_WIDTH + x] > grey[y * DHASH_WIDTH + x + 1] ? 1 : 0);
      if (++bits === 4) {
        hex += nibble.toString(16);
        nibble = 0;
        bits = 0;
      }
    }
  }
  return hex;
}

/** Number of differing bits between two equal-length hex hashes. */
export function hammingDistance(a: string, b: string): number {
  if (a.length !== b.length) return Number.POSITIVE_INFINITY;
  let d = 0;
  for (let i = 0; i < a.length; i++) {
    let v = parseInt(a[i], 16) ^ parseInt(b[i], 16);
    while (v) {
      d += v & 1;
      v >>= 1;
    }
  }
  return d;
}

/**
 * The perceptual sibling of `screenDuplicateFrame`: a frame that LOOKS like an
 * earlier frame of the same output (difference hash within
 * `PERCEPTUAL_DUPLICATE_MAX_BITS`) is a no-op scroll even when a stray pixel
 * kept its bytes from matching (ace#3588). `earlier` maps each accepted frame's
 * difference hash to its file name.
 */
export function screenLookalikeFrame(
  dhash: string,
  earlier: ReadonlyMap<string, string>,
  maxBits: number = PERCEPTUAL_DUPLICATE_MAX_BITS,
): ScreenResult {
  for (const [h, name] of earlier) {
    const d = hammingDistance(dhash, h);
    if (d <= maxBits) {
      return { ok: false, reason: 'duplicate', detail: `looks the same as ${name} (${d} of 256 difference-hash bits differ); the shot never moved off the earlier view` };
    }
  }
  return { ok: true };
}

// ---------------------------------------------------------------------------
// The index
// ---------------------------------------------------------------------------

export interface AcceptedFrame {
  file_id: string;
  name: string;
  caption: string;
}

/** `_previews.yaml` for one gap, stamped `captured_by: output-preview-capture`. */
export function buildCaptureIndex(
  gap: PreviewGap,
  capturedPhase: string,
  capturedAt: string,
  frames: readonly AcceptedFrame[],
): PreviewsIndex {
  const inputs: PreviewFrameInput[] = frames.map((f) => ({ file_id: f.file_id, name: f.name, caption: f.caption }));
  return buildPreviewsIndex({
    phase: gap.phase,
    outputKey: gap.output_key,
    capturedBy: CAPTURED_BY,
    capturedPhase,
    capturedAt,
    frames: inputs,
  });
}

/**
 * Uploaded frames that did NOT come back anyone-with-link (ace#3234).
 *
 * Every accepted frame is uploaded with `shareAnyoneWithLink: true` (the
 * Products section), and `drive_upload_binary` answers with
 * `sharing: 'anyone-with-link' | 'sa-only'`. The `index` step refuses to write
 * an index over a frame whose recorded `sharing` is anything else, missing
 * included, because a reader that is not the service account cannot open it:
 * on connect-fi/20261018-1440 the two SA-only Phase 4 `connect-opportunity`
 * frames made `scripts/embed-doc-screenshots.ts` fail in the LLO guide with
 * Docs' generic "problem retrieving the image". The remedy is
 * `drive_set_anyone_with_link` on that id, which scopes the grant to exactly the
 * frames this skill already shares, and nothing else.
 */
export function unsharedUploads(
  uploaded: ReadonlyArray<{ name: string; file_id: string; sharing?: unknown }>,
): Array<{ name: string; file_id: string; sharing: string }> {
  return uploaded
    .filter((u) => u.sharing !== 'anyone-with-link')
    .map((u) => ({ name: u.name, file_id: u.file_id, sharing: u.sharing == null ? 'not recorded' : String(u.sharing) }));
}

// ---------------------------------------------------------------------------
// Clearing a previews folder before a re-capture (ace#3044)
// ---------------------------------------------------------------------------
//
// A re-capture replaces the folder's previous PREVIEWS — but a folder can also
// hold files that are not ours to remove. On kaduna-graduation/20261015-1411 a
// Learn leg walked on the device, failed the Connect gate, and left 198 real
// frames in `3-commcare/previews/apps-learn/` under an `items: []` index. The
// capture manifest, the FLW guide and the deck cited every one by file_id; a
// "trash every child" clear put all 198 in the bin.
//
// The rule, in one place: a child whose Drive id appears in ANY citing artifact
// is evidence, not a stale preview — it is KEPT, in place (not moved, so both
// its file_id and every recorded drive_path stay valid). The index is
// authoritative (ace-web output-previews spec: "a reader shows exactly
// `items`"), so a kept frame the new index does not list is shown to no one.

export interface FolderChild {
  id: string;
  name: string;
  mimeType?: string;
}

/** An artifact that may cite Drive ids — its run-relative path and its text. */
export interface CitingArtifact {
  path: string;
  text: string;
}

export interface FolderClearInput {
  /** `drive_list_folder` of the slug folder. */
  children: readonly FolderChild[];
  /** Text of the folder's existing `_previews.yaml`, if it has one. */
  indexText?: string | null;
  /** Every artifact that may cite a child by id. At least one is required. */
  citers: readonly CitingArtifact[];
}

export interface FolderClearPlan {
  /** false → another skill owns this output's previews; write NOTHING. */
  write: boolean;
  reason?: string;
  /** The ONLY children the skill may `drive_trash_file`. */
  trash: FolderChild[];
  /** Cited children — never trashed, never moved. */
  keep: Array<FolderChild & { cited_by: string[] }>;
}

function citesId(text: string, id: string): boolean {
  if (!id) return false;
  let from = 0;
  for (;;) {
    const i = text.indexOf(id, from);
    if (i < 0) return false;
    const before = i > 0 ? text[i - 1] : '';
    const after = text[i + id.length] ?? '';
    if (!/[A-Za-z0-9_-]/.test(before) && !/[A-Za-z0-9_-]/.test(after)) return true;
    from = i + 1;
  }
}

/**
 * Decide what a re-capture may remove from a previews folder. Refuses (throws)
 * with no citing artifact: a clear that has not checked what cites the folder
 * is exactly the clear that trashed 198 cited frames.
 */
export function planPreviewFolderClear(input: FolderClearInput): FolderClearPlan {
  if (!input.citers || input.citers.length === 0) {
    throw new Error(
      'planPreviewFolderClear: no citing artifact given — pass at least run_state.yaml and, when it exists, ' +
        '6-qa-and-training/app-screenshot-capture_manifest.yaml (ace#3044)',
    );
  }
  if (input.indexText && input.indexText.trim()) {
    let idx: unknown = null;
    try {
      idx = parseYaml(normalizeDriveExport(input.indexText));
    } catch {
      idx = null;
    }
    const by = str(rec(idx).captured_by);
    const items = rec(idx).items;
    if (by && by !== CAPTURED_BY && Array.isArray(items) && items.length > 0) {
      return { write: false, reason: `previews owned by ${by} (${items.length} item(s)); the gap list is stale`, trash: [], keep: [] };
    }
  }
  const trash: FolderChild[] = [];
  const keep: Array<FolderChild & { cited_by: string[] }> = [];
  for (const c of input.children) {
    const citedBy = input.citers.filter((a) => citesId(a.text ?? '', c.id)).map((a) => a.path);
    if (citedBy.length > 0) keep.push({ ...c, cited_by: citedBy });
    else trash.push(c);
  }
  return { write: true, trash, keep };
}

// ---------------------------------------------------------------------------

function rec(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

function str(v: unknown): string {
  if (typeof v === 'string') return v.trim();
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  return '';
}

function isAuth(v: unknown): v is PreviewAuth {
  return typeof v === 'string' && ['connect', 'labs', 'hq', 'ocs', 'google', 'public', 'canopy'].includes(v);
}

function truncate(s: string, n: number): string {
  return s.length <= n ? s : `${s.slice(0, n - 1).trimEnd()}…`;
}
