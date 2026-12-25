/**
 * How a simulation step's screens are captured and labelled (skills/simulation-build).
 *
 * The capture itself is canopy's still-capture command (`python -m scripts.walkthrough.still`),
 * the same guards canopy's DDD recorder uses: a sign-in bounce (by path segment), an HTTP error,
 * a blank page or blank embedded frame, a picture that did not load, text that must or must not be on the page. One capture
 * primitive for DDD and simulations, so a guard fixed once is fixed for both. This module builds
 * that command's shot list and reads its report; it holds no browser code.
 *
 * It also owns what a reader is told about each screen (ace-web shows it under the image):
 *   shown_on      device | browser — the Connect app on a phone, or a web page in a browser
 *                 (Connect Web at phone width is a BROWSER, never "the worker's phone")
 *   screen        what it is, in words ("Connect Web", "Labs report")
 *   signed_in_as  whose session it is ("ACE Test 5 (test worker)")
 *   played_by     who played which side of a real exchange ("ACE played the worker")
 *   captured_at   when it was captured — real time, never the simulated day
 * (10 Dec 2026: a reviewer read Connect Web screens captioned "Maryam's phone", captured that day
 * and shown under Day 1/16/30, as phone screens from those days.)
 */
import os from 'node:os';
import path from 'node:path';

/** Text that means the capture is NOT the page it was meant to be, on Labs and Connect. A shot
 *  of a Labs saved run without `program_id` lands on the first one (9 Dec 2026) and was saved as
 *  a step. Checked on every capture of these hosts unless the panel overrides `forbid_text`. */
export const EMPTY_STATE_TEXT: Record<string, string[]> = {
  'labs.connect.dimagi.com': [
    'Please select an opportunity from the labs context',
    'Page not found',
    'Resolver404',
    'Server Error (500)',
    'This run has no simulation state yet',
  ],
  'connect.dimagi.com': ['Page not found', 'Server Error (500)'],
};

/** The host's empty states, plus, on a Labs workflow page, the exact "not found" sentences Labs
 *  answers with HTTP 200 for the workflow and run the URL names (11 Dec 2026: "Workflow definition
 *  99999999 not found under program 380.", "Workflow run 999999999 not found."). */
export function defaultForbidText(url: string): string[] {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return [];
  }
  const out = [...(EMPTY_STATE_TEXT[u.host] ?? [])];
  const wf = /^\/labs\/workflow\/(\d+)\//.exec(u.pathname);
  if (u.host === 'labs.connect.dimagi.com' && wf) {
    out.push(`Workflow definition ${wf[1]} not found`);
    const run = u.searchParams.get('run_id');
    if (run) out.push(`Workflow run ${run} not found`);
  }
  return out;
}

const LABS_WORKFLOW = /^https:\/\/labs\.connect\.dimagi\.com\/labs\/workflow\/\d+\//;

/** A Labs workflow page opens on the right program only with `program_id` in its URL; without it
 *  the page asks to "select an opportunity". Adds it when the plan knows the program. */
export function withProgram(url: string, programId?: number | string): string {
  if (programId === undefined || programId === null || programId === '' || !LABS_WORKFLOW.test(url)) return url;
  const u = new URL(url);
  if (!u.searchParams.has('program_id') && !u.searchParams.has('opportunity_id')) {
    u.searchParams.set('program_id', String(programId));
  }
  return u.toString();
}

export type ShownOn = 'device' | 'browser';

export interface ScreenLabel {
  shown_on?: ShownOn;
  screen?: string;
  signed_in_as?: string;
  played_by?: string;
  captured_at?: string;
}

/** The reader-facing label of one panel. A panel captured by URL is a browser page captured now;
 *  a panel copied from a file (`image:`/`phone_image:`) must say where and when it was captured,
 *  because nothing else can: `shown_on` and `captured_on` are required there. */
export function screenLabel(
  p: { url?: string; image?: string; phone_image?: string; shown_on?: unknown; screen?: unknown;
       signed_in_as?: unknown; played_by?: unknown; captured_on?: unknown },
  where: string,
  capturedNow: string,
): ScreenLabel {
  const out: ScreenLabel = {};
  if (p.shown_on !== undefined) {
    if (p.shown_on !== 'device' && p.shown_on !== 'browser') {
      throw new Error(`${where}: shown_on is device (the Connect app on a phone) or browser (a web page, Connect Web included), got ${JSON.stringify(p.shown_on)}`);
    }
    out.shown_on = p.shown_on;
  }
  for (const k of ['screen', 'signed_in_as', 'played_by'] as const) {
    const v = p[k];
    if (v === undefined) continue;
    if (typeof v !== 'string' || !v.trim()) throw new Error(`${where}: ${k} must be text`);
    out[k] = v.trim();
  }
  const fromFile = !p.url && Boolean(p.image || p.phone_image);
  if (fromFile) {
    if (!out.shown_on) {
      throw new Error(`${where}: a panel copied from a file must say shown_on: device | browser (a Connect Web capture at phone width is browser)`);
    }
    if (typeof p.captured_on !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(p.captured_on)) {
      throw new Error(`${where}: a panel copied from a file must say captured_on: <YYYY-MM-DD> (when it was really captured, not the simulated day)`);
    }
    out.captured_at = new Date(p.captured_on).toISOString();
  } else {
    out.shown_on ??= 'browser';
    out.captured_at = capturedNow;
  }
  return out;
}

/** A step that ran for real through a conversation or a device must say who played whom. */
export function assertRealStepNamesActors(
  frame: { ran_for_real?: string; panels: { played_by?: string; signed_in_as?: string }[] },
  where: string,
): void {
  if (!frame.ran_for_real) return;
  if (!frame.panels.some((p) => p.played_by || p.signed_in_as)) {
    throw new Error(`${where}: ran_for_real needs a panel saying signed_in_as or played_by (who was the worker, who was the system)`);
  }
}

/** One shot for canopy's still-capture command. */
export interface Shot {
  id: string;
  url: string;
  out: string;
  storage_state?: string;
  viewport?: { width: number; height: number };
  phone?: boolean;
  phone_only?: boolean;
  phone_out?: string;
  full_page?: boolean;
  wait_for?: string;
  wait_ms?: number;
  click?: string;
  selector?: string;
  clip?: { from_text: string; to_text: string; pad?: number; last?: boolean };
  expect_text?: string[];
  forbid_text?: string[];
  /** Capture even when a picture does not load (canopy refuses the shot otherwise). */
  allow_missing_pictures?: boolean;
}

export interface CaptureOptions {
  url: string;
  phone?: boolean;
  width?: number;
  height?: number;
  full_page?: boolean;
  wait_for?: string;
  wait_ms?: number;
  click?: string;
  selector?: string;
  clip?: { from_text: string; to_text: string; pad?: number; last?: boolean };
  expect_text?: string[];
  forbid_text?: string[];
  allow_missing_pictures?: boolean;
  storage_state?: string;
}

export function expandHome(p: string): string {
  return p.startsWith('~') ? path.join(os.homedir(), p.slice(1)) : p;
}

/** The shot for one panel or gallery page. `forbid_text` defaults to the host's empty states;
 *  a panel's own list is added to them, never replaces them. */
export function buildShot(id: string, opts: CaptureOptions, out: string, phoneOut: string | undefined, storage: string): Shot {
  const width = opts.width ?? 1280;
  const shot: Shot = {
    id,
    url: opts.url,
    out,
    storage_state: expandHome(opts.storage_state ?? storage),
    viewport: { width, height: opts.height ?? 800 },
    full_page: opts.full_page ?? true,
    wait_ms: opts.wait_ms ?? 1500,
    forbid_text: [...new Set([...defaultForbidText(opts.url), ...(opts.forbid_text ?? [])])],
  };
  if (opts.phone && phoneOut) Object.assign(shot, { phone: true, phone_out: phoneOut });
  for (const k of ['wait_for', 'click', 'selector', 'clip', 'allow_missing_pictures'] as const) {
    if (opts[k] !== undefined) (shot as unknown as Record<string, unknown>)[k] = opts[k];
  }
  if (opts.expect_text?.length) shot.expect_text = opts.expect_text;
  return shot;
}

export interface ShotResult {
  id: string;
  ok: boolean;
  url: string;
  landed_url?: string;
  title?: string;
  out?: string;
  phone_out?: string | null;
  captured_at?: string;
  warnings?: string[];
  error?: { kind: string; message: string } | null;
}

/** Reads canopy's still report; throws naming every failed shot (no frame is written then). */
export function assertShotsOk(report: { ok?: boolean; shots?: ShotResult[] }): ShotResult[] {
  const shots = report.shots ?? [];
  const bad = shots.filter((s) => !s.ok);
  if (bad.length || report.ok === false) {
    const lines = bad.map((s) => `  ${s.id}: ${s.error?.kind ?? 'failed'}: ${s.error?.message ?? ''} (${s.url} → ${s.landed_url ?? '?'})`);
    throw new Error(`capture refused ${bad.length} of ${shots.length} shot(s):\n${lines.join('\n')}`);
  }
  return shots;
}

/** The shell command that runs canopy's still-capture from its installed runtime. */
export function canopyStillCommand(shotsFile: string, reportFile: string): string {
  const resolvePlugin =
    `python3 -c "import json,os; d=json.load(open(os.path.expanduser('~/.claude/plugins/installed_plugins.json'))); print(d['plugins']['canopy@canopy'][0]['installPath'])"`;
  return [
    `_CANOPY_PLUGIN="$(${resolvePlugin})"`,
    `CANOPY_RT="$(bash "$_CANOPY_PLUGIN/scripts/canopy-runtime.sh")" || { echo "canopy runtime not found: run /canopy:update" >&2; exit 3; }`,
    `[ -f "$CANOPY_RT/scripts/walkthrough/still.py" ] || { echo "canopy runtime has no scripts/walkthrough/still.py: run /canopy:update" >&2; exit 3; }`,
    `cd "$CANOPY_RT" && uv run --extra browser python -m scripts.walkthrough.still --shots ${JSON.stringify(shotsFile)} --report ${JSON.stringify(reportFile)}`,
  ].join(' && ');
}

/** A frame's `taken_at`: the latest of its screens' capture times, else `fallback`. */
export function frameTakenAt(capturedAt: unknown[], fallback: string): string {
  const times = capturedAt.filter((t): t is string => typeof t === 'string' && !Number.isNaN(Date.parse(t)));
  return times.length ? times.reduce((a, b) => (Date.parse(b) > Date.parse(a) ? b : a)) : fallback;
}
