/**
 * The same failing whole-app upload is sent at most twice without a written cause.
 *
 * ## Why this exists
 *
 * One large app's upload failed for about 12 hours while a background script
 * re-sent it every few minutes; three smaller apps had uploaded in minutes, and
 * the cause (a slow change in Nova) was found in one pass once somebody
 * compared them. `lib/nova-whole-app-stall.ts` (ace#3717) caps the retries
 * INSIDE one call, so a loop around it, or a script of its own, starts from
 * zero each time. This module keeps the count between processes, and
 * `novaRpc` asks it before every `upload_app_to_hq`, so the limit is part of
 * the call.
 *
 * ## The rule
 *
 * One record per identical call (app, space and every other argument), in
 * `~/.ace/nova-upload-ledger/`. A third try is refused once ONE kind of failure
 * has happened twice. What opens it again:
 *
 *   - a tested cause (`--cause` + `--compared` on `scripts/nova-whole-app-call.ts`):
 *     one more try, and the same cause cannot be given twice;
 *   - a success, or a save of the app after its last failure;
 *   - 24 hours.
 *
 * Not counted: Nova or HQ saying it is down for maintenance, or a rate limit:
 * there the service has given the cause itself. A record that cannot be
 * written never blocks an upload.
 */
import { createHash, randomUUID } from 'node:crypto';
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import { homedir, hostname } from 'node:os';
import { join } from 'node:path';
import { classifyNovaFailure, NOVA_UPLOAD_REPEAT_REFUSED } from './nova-whole-app-stall.js';

export const GUARDED_UPLOAD_TOOL = 'upload_app_to_hq';
/** Failures of one kind before a cause is asked for. */
export const MAX_SAME_FAILURES = 2;
const WINDOW_MS = 24 * 3_600_000;
/** A call without an answer after this long is over, whatever its pid says (pids are reused). */
const ABANDONED_AFTER_MS = 60 * 60_000;
const MIN_REASON_CHARS = 20;
/** Causes the service itself has given; see the header. */
const SELF_EXPLAINED = new Set(['maintenance', 'rate_limited']);

type Args = Record<string, unknown>;
type Line =
  | { t: 'start'; id: string; at: number; pid?: number; host?: string }
  | { t: 'end'; id: string; at: number; ok: true }
  | { t: 'end'; id: string; at: number; ok: false; kind: string; ms: number; error: string }
  | ({ t: 'cause' } & UploadCause);

export interface UploadFailure {
  at: number;
  kind: string;
  ms?: number;
  error: string;
}
export interface UploadCause {
  at: number;
  cause: string;
  compared: string;
  run?: string;
  /** The kinds it explains: each has one more try. */
  kinds: string[];
}
export interface UploadLedger {
  failures: UploadFailure[];
  causes: UploadCause[];
  /** Failure kinds that refuse the next try. */
  blocked: string[];
}

function canonical(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(canonical);
  if (v && typeof v === 'object') {
    return Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, canonical(x)]));
  }
  return v;
}

export function uploadLedgerPath(args: Args): string {
  const dir = process.env.ACE_NOVA_UPLOAD_LEDGER_DIR || join(homedir(), '.ace', 'nova-upload-ledger');
  const key = createHash('sha256').update(JSON.stringify(canonical(args))).digest('hex').slice(0, 16);
  return join(dir, `${key}.jsonl`);
}

/** One append per line: two runs writing at once cannot lose each other's. */
function append(args: Args, line: Line): void {
  const path = uploadLedgerPath(args);
  try {
    mkdirSync(join(path, '..'), { recursive: true, mode: 0o700 });
    appendFileSync(path, `${JSON.stringify(line)}\n`, { mode: 0o600 });
  } catch (e) {
    process.stderr.write(`nova-upload-ledger: not recorded (${(e as Error).message})\n`);
  }
}

function readLines(args: Args): Line[] {
  let text: string;
  try {
    text = readFileSync(uploadLedgerPath(args), 'utf8');
  } catch {
    return [];
  }
  return text.split('\n').flatMap((l) => {
    try {
      return l ? [JSON.parse(l) as Line] : [];
    } catch {
      return []; // a torn line
    }
  });
}

function isOver(s: Extract<Line, { t: 'start' }>, now: number): boolean {
  if (now - s.at > ABANDONED_AFTER_MS) return true;
  if (!s.pid || (s.host && s.host !== hostname())) return false;
  try {
    process.kill(s.pid, 0);
    return false;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'ESRCH';
  }
}

/** The record of one identical call. `appSavedAt`: failures before it were of another version of the app. */
export function readUploadLedger(args: Args, opts: { now?: number; appSavedAt?: number } = {}): UploadLedger {
  const now = opts.now ?? Date.now();
  const since = Math.max(now - WINDOW_MS, opts.appSavedAt ?? 0);
  const lines = readLines(args);
  const ended = new Set(lines.flatMap((l) => (l.t === 'end' ? [l.id] : [])));
  let failures: UploadFailure[] = [];
  let causes: UploadCause[] = [];
  let counts = new Map<string, number>();
  const fail = (f: UploadFailure) => {
    if (f.at < since) return;
    failures.push(f);
    if (!SELF_EXPLAINED.has(f.kind)) counts.set(f.kind, (counts.get(f.kind) ?? 0) + 1);
  };
  for (const l of lines) {
    if (l.t === 'cause') {
      if (l.at < since) continue;
      causes.push(l);
      for (const k of l.kinds) counts.set(k, MAX_SAME_FAILURES - 1);
    } else if (l.t === 'end') {
      if (!l.ok) fail(l);
      else {
        failures = [];
        causes = [];
        counts = new Map();
      }
    } else if (!ended.has(l.id) && isOver(l, now)) {
      // Killed before Nova answered, e.g. by the Bash tool's 10-minute limit.
      fail({ at: l.at, kind: 'whole_app_stall', error: 'stopped before Nova answered' });
    }
  }
  return { failures, causes, blocked: [...counts].filter(([, c]) => c >= MAX_SAME_FAILURES).map(([k]) => k) };
}

const MAINTENANCE =
  /\b(?:down|closed|unavailable|offline) (?:for|due to) (?:\w+ ){0,2}maintenance\b|\b(?:under|undergoing) (?:\w+ ){0,2}maintenance\b|\bmaintenance (?:mode|window)\b/i;

/** The kind two failures share when a repeat would be blind. Ids and numbers do not make a new kind. */
export function failureKind(error: unknown, elapsedMs: number): string {
  const msg = (error as Error)?.message ?? String(error);
  const c = classifyNovaFailure({ tool: GUARDED_UPLOAD_TOOL, error, elapsedMs });
  if (c.stall) return c.kind;
  if (MAINTENANCE.test(`${msg} ${(error as { body?: string })?.body ?? ''}`)) return 'maintenance';
  if (/HTTP 429|too many requests/i.test(msg)) return 'rate_limited';
  if (c.kind === 'cut_off_fast') return c.kind;
  const http = /HTTP (\d{3})/.exec(msg);
  if (http) return `http_${http[1]}`;
  const type = /"error_type"\s*:\s*"([\w-]+)"/.exec(msg);
  if (type) return type[1];
  const words = msg.toLowerCase().replace(/\b(?=\w*\d)[\w-]+/g, ' ').replace(/[^a-z]+/g, '_');
  return words.slice(0, 120) || 'unknown';
}

/** Record a failure this process did not make itself, e.g. one of the bound MCP tool. */
export function recordUploadFailure(args: Args, f: { error: string; elapsedMs: number; now?: number }): void {
  const kind = failureKind(new Error(f.error), f.elapsedMs);
  append(args, { t: 'end', id: randomUUID(), at: f.now ?? Date.now(), ok: false, kind, ms: f.elapsedMs, error: f.error.slice(0, 300) });
}

const sameWords = (s: string) => s.toLowerCase().replace(/[^\p{L}]+/gu, ' ').trim();

/** Open one more try with a tested cause. Not recorded when no cause is needed. Throws on one that says nothing new. */
export function recordUploadCause(
  args: Args,
  c: { cause: string; compared: string; run?: string; appSavedAt?: number },
): { recorded: boolean } {
  const { blocked, causes } = readUploadLedger(args, { appSavedAt: c.appSavedAt });
  if (blocked.length === 0) return { recorded: false };
  for (const name of ['cause', 'compared'] as const) {
    if (sameWords(c[name] ?? '').length < MIN_REASON_CHARS) {
      throw new Error(`--${name} must say ${name === 'cause' ? 'what made the upload fail and why the next try can succeed' : 'what you compared or ran, and what it showed'}`);
    }
  }
  if (causes.some((x) => sameWords(x.cause) === sameWords(c.cause))) {
    throw new Error('this cause was already given, and the upload failed the same way after it: it is not the cause, or it is not fixed yet');
  }
  append(args, { t: 'cause', at: Date.now(), cause: c.cause, compared: c.compared, run: c.run, kinds: blocked });
  return { recorded: true };
}

export class NovaUploadRepeatRefusedError extends Error {
  readonly code = NOVA_UPLOAD_REPEAT_REFUSED;
  constructor(
    readonly args: Args,
    readonly ledger: UploadLedger,
  ) {
    super(refusalMessage(args, ledger));
    this.name = 'NovaUploadRepeatRefusedError';
  }
}

function refusalMessage(args: Args, l: UploadLedger): string {
  const tries = l.failures.map(
    (f) => `  ${new Date(f.at).toISOString()}  ${f.kind}${f.ms === undefined ? '' : ` after ${Math.round(f.ms / 1000)}s`}`,
  );
  return [
    `${NOVA_UPLOAD_REPEAT_REFUSED}: not sent. This same upload of app ${args.app_id} already failed twice with ${l.blocked.join(', ')}; a repeat will not tell you more.`,
    ...tries,
    ...l.causes.map((c) => `  cause given: ${c.cause}`),
    'Find the cause first. Compare:',
    '  - this app with a small one: time check_project_space_compatibility on both. Small fast, this one slow or cut off: the app, or a change in Nova. Both slow: load.',
    '  - now with the last upload of this app that worked: what changed in the app, and in Nova (skills/upstream-regression-triage)?',
    '  - for an error that names a reason: that reason, in the project space or the app.',
    'Then either fix the app and save it (that alone opens the call), or send it once more with',
    '  scripts/nova-whole-app-call.ts … --run <opp>/<run-id> --cause "<cause, and why it is gone>" --compared "<what you ran: what it showed>"',
    'No cause you can act on: record [BLOCKER] nova-upload-repeat with these lines in the run, and go on with the work that does not need this upload.',
  ].join('\n');
}

/** Send one upload under the rule. `appSavedAt` is asked only when the call would be refused. */
export async function guardUpload<T>(
  args: Args,
  send: () => Promise<T>,
  opts: { appSavedAt: () => Promise<number | undefined>; now?: () => number },
): Promise<T> {
  let ledger = readUploadLedger(args);
  if (ledger.blocked.length > 0) {
    const appSavedAt = await opts.appSavedAt();
    if (appSavedAt !== undefined) ledger = readUploadLedger(args, { appSavedAt });
    if (ledger.blocked.length > 0) throw new NovaUploadRepeatRefusedError(args, ledger);
  }
  const now = opts.now ?? Date.now;
  const id = randomUUID();
  const t0 = now();
  append(args, { t: 'start', id, at: Date.now(), pid: process.pid, host: hostname() });
  try {
    const result = await send();
    const failed = toolFailure(result);
    append(args, failed ? endOf(id, new Error(failed), now() - t0) : { t: 'end', id, at: Date.now(), ok: true });
    return result;
  } catch (e) {
    append(args, endOf(id, e, now() - t0));
    throw e;
  }
}

function endOf(id: string, e: unknown, ms: number): Line {
  return { t: 'end', id, at: Date.now(), ok: false, kind: failureKind(e, ms), ms, error: String((e as Error)?.message ?? e).slice(0, 300) };
}

/** Nova's refusal text when a `tools/call` answered but uploaded nothing. */
function toolFailure(result: unknown): string | null {
  const r = (result ?? {}) as { content?: Array<{ text?: string }>; isError?: boolean };
  const text = (r.content ?? []).map((c) => c.text ?? '').join('');
  if (r.isError) return `rejected the call: ${text}`;
  try {
    return typeof JSON.parse(text)?.error_type === 'string' ? `rejected the call: ${text}` : null;
  } catch {
    return null;
  }
}
