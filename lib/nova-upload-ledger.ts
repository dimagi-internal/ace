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
 *     one more try. The same cause cannot be given twice, and after two that
 *     failed the next one waits until an hour after the last failure;
 *   - a success, or a save of the app (its saved value differs from the one
 *     noted after the failure; this machine's clock plays no part);
 *   - 24 hours;
 *   - for a quick service error (5xx, connection refused or dropped): time, as
 *     the service may be back. 20 minutes, then twice as long after each new
 *     failure, at most a day. Failures of one process seconds apart are one.
 *
 * Not counted: Nova or HQ saying it is down for maintenance, or a rate limit:
 * there the service has given the cause itself. A record that cannot be
 * written never blocks an upload.
 */
import { createHash, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import { homedir, hostname } from 'node:os';
import { join } from 'node:path';
import { classifyNovaFailure, NOVA_UPLOAD_REPEAT_REFUSED, NOVA_WHOLE_APP_STALL_MIN_MS } from './nova-whole-app-stall.js';

export const GUARDED_UPLOAD_TOOL = 'upload_app_to_hq';
/** Failures of one kind before a cause is asked for. */
export const MAX_SAME_FAILURES = 2;
/** From this many failed causes on, a further one waits until an hour after the last failure. */
const MAX_CAUSES = 2;
const CAUSE_PAUSE_MS = 3_600_000;
const WINDOW_MS = 24 * 3_600_000;
/** Quick service errors share one kind and one count: a 503 and a refused connection are the same outage. */
const SERVICE_ERROR = 'service_error';
const FIRST_WAIT_MS = 20 * 60_000;
/** One helper run: its first failure and its own quick retries. The cap keeps a loop in one process from hiding here. */
const BURST_MS = 2 * 60_000;
const BURST_MAX = 3;
/** A call without an answer after this long is over, whatever its pid says (pids are reused). */
const ABANDONED_AFTER_MS = 60 * 60_000;
const MIN_REASON_CHARS = 20;
/** Causes the service itself has given; see the header. */
const SELF_EXPLAINED = new Set(['maintenance', 'rate_limited']);

type Args = Record<string, unknown>;
type Line =
  | { t: 'start'; id: string; at: number; pid?: number; host?: string; run?: string }
  | { t: 'end'; id: string; at: number; ok: true }
  | { t: 'end'; id: string; at: number; ok: false; kind: string; ms?: number; error: string; proc?: string }
  /** The app's `updated_at`, read after a failure: the lines before it are about that version. */
  | { t: 'saved'; at: number; value: string }
  | ({ t: 'cause' } & UploadCause);

/** A line of a known shape, or false: the file outlives versions of this code. */
function isLine(l: any): l is Line {
  const str = (...v: unknown[]) => v.every((x) => typeof x === 'string');
  if (!l || typeof l !== 'object' || !Number.isFinite(l.at) || l.at <= 0) return false;
  if (l.t === 'start') return str(l.id);
  if (l.t === 'end') return str(l.id) && (l.ok === true || (l.ok === false && str(l.kind, l.error)));
  if (l.t === 'saved') return str(l.value);
  return l.t === 'cause' && str(l.cause, l.compared) && Array.isArray(l.kinds) && str(...l.kinds);
}

export interface UploadFailure {
  at: number;
  kind: string;
  ms?: number;
  error: string;
  proc?: string;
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
  /** When the call opens by itself, if only quick service errors block it. */
  reopensAt?: number;
  /** When a further cause is taken, if two have failed and the pause is not over. */
  nextCauseAt?: number;
  /** The app's saved value is noted since the last change. */
  savedNoted: boolean;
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

function readLines(args: Args, now: number): Line[] {
  let text: string;
  try {
    text = readFileSync(uploadLedgerPath(args), 'utf8');
  } catch {
    return [];
  }
  return text.split('\n').flatMap((l) => {
    try {
      const line: unknown = JSON.parse(l);
      return isLine(line) && line.at <= now ? [line] : [];
    } catch {
      return []; // blank or torn
    }
  });
}

/**
 * The run this process belongs to: the Claude session, else the process session
 * (one Bash call or terminal, so a loop and all it starts; `timeout` keeps it).
 */
const RUN = process.env.CLAUDE_CODE_SESSION_ID || `${hostname()}:${processSession()}`;

function processSession(): string {
  try {
    // After the command name, which may hold spaces: state, ppid, pgrp, session.
    return readFileSync('/proc/self/stat', 'utf8').split(') ').pop()!.split(' ')[3];
  } catch {
    // No /proc (macOS): the outermost ancestor.
  }
  let pid = process.pid;
  try {
    for (;;) {
      const parent = Number(execFileSync('ps', ['-o', 'ppid=', '-p', String(pid)], { encoding: 'utf8' }));
      if (!(parent > 1)) break;
      pid = parent;
    }
  } catch {
    // Keep the last one found.
  }
  return String(pid);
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

/** The record of one identical call. `appSaved`: the app's saved value now; lines about another version do not count. */
export function readUploadLedger(args: Args, opts: { now?: number; appSaved?: string } = {}): UploadLedger {
  const now = opts.now ?? Date.now();
  const since = now - WINDOW_MS;
  let lines = readLines(args, now);
  const ended = new Set(lines.flatMap((l) => (l.t === 'end' ? [l.id] : [])));
  if (opts.appSaved !== undefined) {
    const other = lines.map((l) => l.t === 'saved' && l.value !== opts.appSaved).lastIndexOf(true);
    lines = lines.slice(other + 1);
  }
  let failures: UploadFailure[] = [];
  let causes: UploadCause[] = [];
  let counts = new Map<string, number>();
  let unnamedDead = 0;
  let service = new ServiceErrors();
  const fail = (f: UploadFailure) => {
    if (f.kind === SERVICE_ERROR) service.add(f);
    if (f.at < since) return;
    failures.push(f);
    if (f.kind !== SERVICE_ERROR && !SELF_EXPLAINED.has(f.kind)) counts.set(f.kind, (counts.get(f.kind) ?? 0) + 1);
  };
  for (const l of lines) {
    if (l.t === 'cause') {
      if (l.at < since) continue;
      causes.push(l);
      unnamedDead = 0;
      for (const k of l.kinds) {
        if (k === SERVICE_ERROR) service.opened = true;
        else counts.set(k, MAX_SAME_FAILURES - 1);
      }
    } else if (l.t === 'end') {
      if (!l.ok) fail(l);
      else {
        failures = [];
        causes = [];
        counts = new Map();
        unnamedDead = 0;
        service = new ServiceErrors();
      }
    } else if (l.t === 'start' && l.at >= since && !ended.has(l.id) && isOver(l, now)) {
      // Killed before Nova answered, e.g. by the Bash tool's 10-minute limit. This run's own count as
      // stalls, or a loop under `timeout` never stops. Another run's say nothing about this one's
      // first try; of those that name no run, one counts.
      const mine = l.run === undefined ? unnamedDead++ === 0 : l.run === RUN;
      if (mine) fail({ at: l.at, kind: 'whole_app_stall', error: 'stopped before Nova answered' });
    }
  }
  const blocked = [...counts].filter(([, c]) => c >= MAX_SAME_FAILURES).map(([k]) => k);
  const opensAt = service.opensAt();
  const reopensAt = blocked.length === 0 && opensAt > now ? opensAt : undefined;
  if (opensAt > now) blocked.push(SERVICE_ERROR);
  const pausedUntil = Math.max(0, ...failures.map((f) => f.at)) + CAUSE_PAUSE_MS;
  const nextCauseAt = causes.length >= MAX_CAUSES && pausedUntil > now ? pausedUntil : undefined;
  return { failures, causes, blocked, reopensAt, nextCauseAt, savedNoted: lines.some((l) => l.t === 'saved') };
}

/** Counts outages, not requests, and says when the next try is due. */
class ServiceErrors {
  private count = 0;
  private burst = { proc: undefined as string | undefined, from: 0, size: 0 };
  private last = 0;
  /** A cause was given after the last failure. */
  opened = false;

  add(f: UploadFailure): void {
    this.opened = false;
    const b = this.burst;
    const sameRun = f.proc !== undefined && f.proc === b.proc && f.at - b.from <= BURST_MS && b.size < BURST_MAX;
    if (sameRun) b.size++;
    else {
      // The longest wait is a day, so two days without a failure end the outage.
      this.count = f.at - this.last > 2 * WINDOW_MS ? 1 : this.count + 1;
      this.burst = { proc: f.proc, from: f.at, size: 1 };
    }
    this.last = f.at;
  }

  opensAt(): number {
    if (this.opened || this.count < MAX_SAME_FAILURES) return 0;
    return this.last + Math.min(FIRST_WAIT_MS * 2 ** (this.count - MAX_SAME_FAILURES), WINDOW_MS);
  }
}

const MAINTENANCE =
  /\b(?:down|closed|unavailable|offline) (?:for|due to) (?:\w+ ){0,2}maintenance\b|\b(?:under|undergoing) (?:\w+ ){0,2}maintenance\b|\bmaintenance (?:mode|window)\b/i;

/** Also as the bound MCP tool words it, which `isConnectionCutOff` does not know. */
const SERVICE_DOWN =
  /HTTP 5\d\d|\b5\d\d (?:Internal Server Error|Bad Gateway|Service Unavailable|Gateway Time-?out)\b|\bE(?:CONNREFUSED|CONNRESET|TIMEDOUT|NOTFOUND|AI_AGAIN)\b/i;

/** The kind two failures share when a repeat would be blind. Ids and numbers do not make a new kind. */
export function failureKind(error: unknown, elapsedMs: number): string {
  const msg = (error as Error)?.message ?? String(error);
  const c = classifyNovaFailure({ tool: GUARDED_UPLOAD_TOOL, error, elapsedMs });
  if (c.stall) return c.kind;
  if (MAINTENANCE.test(`${msg} ${(error as { body?: string })?.body ?? ''}`)) return 'maintenance';
  if (/HTTP 429|too many requests/i.test(msg)) return 'rate_limited';
  const type = /"error_type"\s*:\s*"([\w-]+)"/.exec(msg);
  if (type) return type[1];
  if (c.kind === 'cut_off_fast' || SERVICE_DOWN.test(msg)) {
    return elapsedMs < NOVA_WHOLE_APP_STALL_MIN_MS ? SERVICE_ERROR : 'slow_service_error';
  }
  const http = /HTTP (\d{3})/.exec(msg);
  if (http) return `http_${http[1]}`;
  const words = msg.toLowerCase().replace(/\b(?=\w*\d)[\w-]+/g, ' ').replace(/[^a-z]+/g, '_');
  return words.slice(0, 120) || 'unknown';
}

/** Record a failure this process did not make itself, e.g. one of the bound MCP tool. */
export function recordUploadFailure(
  args: Args,
  f: { error: string; elapsedMs: number; appSaved?: string; now?: number; proc?: string },
): void {
  append(args, { ...endOf(randomUUID(), new Error(f.error), f.elapsedMs), at: f.now ?? Date.now(), proc: f.proc ?? PROC });
  noteAppSaved(args, f.appSaved);
}

function noteAppSaved(args: Args, value: string | undefined): void {
  if (value !== undefined) append(args, { t: 'saved', at: Date.now(), value });
}

const sameWords = (s: string) => s.toLowerCase().replace(/[^\p{L}]+/gu, ' ').trim();

/** Open one more try with a tested cause. Not recorded when no cause is needed. Throws on one that says nothing new. */
export function recordUploadCause(
  args: Args,
  c: { cause: string; compared: string; run?: string; appSaved?: string; now?: number },
): { recorded: boolean } {
  const ledger = readUploadLedger(args, { appSaved: c.appSaved, now: c.now });
  const { blocked, causes } = ledger;
  if (blocked.length === 0) return { recorded: false };
  if (ledger.nextCauseAt) throw new Error(refusalMessage(args, ledger));
  for (const name of ['cause', 'compared'] as const) {
    if (sameWords(c[name] ?? '').length < MIN_REASON_CHARS) {
      throw new Error(`--${name} must say ${name === 'cause' ? 'what made the upload fail and why the next try can succeed' : 'what you compared or ran, and what it showed'}`);
    }
  }
  if (causes.some((x) => sameWords(x.cause) === sameWords(c.cause))) {
    throw new Error('this cause was already given, and the upload failed the same way after it: it is not the cause, or it is not fixed yet');
  }
  append(args, { t: 'cause', at: c.now ?? Date.now(), cause: c.cause, compared: c.compared, run: c.run, kinds: blocked });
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
  const head = [
    `${NOVA_UPLOAD_REPEAT_REFUSED}: not sent. This same upload of app ${args.app_id} keeps failing with ${l.blocked.join(', ')}; a repeat now will not tell you more.`,
    ...tries,
    ...l.causes.map((c) => `  cause given: ${c.cause}`),
    ...(l.reopensAt
      ? [`Nova did not answer. The call opens by itself at ${new Date(l.reopensAt).toISOString()}; until then go on with other work.`]
      : []),
  ];
  if (l.nextCauseAt) {
    return [
      ...head,
      `Two causes were tried and the upload still failed. A further, different cause opens it from ${new Date(l.nextCauseAt).toISOString()} on; a saved fix of the app opens it at once.`,
      'Record [BLOCKER] nova-upload-repeat with these lines in the run, and go on with the work that does not need this upload; come back to it then.',
    ].join('\n');
  }
  return [
    ...head,
    'Find the cause first. Compare:',
    '  - this app with a small one: time check_project_space_compatibility on both. Small fast, this one slow or cut off: the app, or a change in Nova. Both slow: load.',
    '  - now with the last upload of this app that worked: what changed in the app, and in Nova (skills/upstream-regression-triage)?',
    '  - for an error that names a reason: that reason, in the project space or the app.',
    'Then either fix the app and save it (that alone opens the call), or send it once more with',
    '  scripts/nova-whole-app-call.ts … --run <opp>/<run-id> --cause "<cause, and why it is gone>" --compared "<what you ran: what it showed>"',
    'No cause you can act on: record [BLOCKER] nova-upload-repeat with these lines in the run, and go on with the work that does not need this upload.',
  ].join('\n');
}

/** Send one upload under the rule. `appSaved` is asked after a failure and before a refusal, never for an upload that works. */
export async function guardUpload<T>(
  args: Args,
  send: () => Promise<T>,
  opts: { appSaved: () => Promise<string | undefined>; now?: () => number },
): Promise<T> {
  let ledger = readUploadLedger(args);
  if (ledger.blocked.length > 0) {
    const appSaved = await opts.appSaved();
    ledger = readUploadLedger(args, { appSaved });
    if (ledger.blocked.length > 0) {
      if (!ledger.savedNoted) noteAppSaved(args, appSaved);
      throw new NovaUploadRepeatRefusedError(args, ledger);
    }
  }
  const now = opts.now ?? Date.now;
  const id = randomUUID();
  const t0 = now();
  append(args, { t: 'start', id, at: Date.now(), pid: process.pid, host: hostname(), run: RUN });
  const failed = async (e: unknown) => {
    append(args, endOf(id, e, now() - t0));
    noteAppSaved(args, await opts.appSaved());
  };
  let result: T;
  try {
    result = await send();
  } catch (e) {
    await failed(e);
    throw e;
  }
  const refusal = toolFailure(result);
  if (refusal) await failed(new Error(refusal));
  else append(args, { t: 'end', id, at: Date.now(), ok: true });
  return result;
}

const PROC = `${hostname()}:${process.pid}`;

function endOf(id: string, e: unknown, ms: number): Extract<Line, { ok: false }> {
  const error = String((e as Error)?.message ?? e).slice(0, 300);
  return { t: 'end', id, at: Date.now(), ok: false, kind: failureKind(e, ms), ms, error, proc: PROC };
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
