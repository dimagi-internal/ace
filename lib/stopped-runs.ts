/**
 * Runs whose session died: somebody asked for the run, a phase is unfinished, nothing has been
 * written for hours, and nobody stopped it on purpose (dimagi-internal/ace#3829).
 *
 * A dead session cannot report its own death, so `bin/ace-stopped-runs` looks for it from outside.
 * Everything that decides is here, with the I/O passed in; `scripts/stopped-runs.ts` supplies Drive
 * and canopy-web.
 */
import { createHash } from 'node:crypto';
import { parse } from 'yaml';

import { aceBoardCli } from './ace-board-cli.js';
import { PHASE_DEFS, normalizePhaseKey } from './artifact-manifest.js';
import { parseOutcome } from './run-record.js';

/**
 * Silence that counts as stopped. A working run writes at every step, and the longest step measured
 * is about 80 minutes (`lib/phase-dispatch-claim.ts`, which calls a dispatch dead after 3 hours).
 * Twelve hours also outlasts a usage limit, and still lets the next daily turn find the run.
 */
export const IDLE_HOURS = 12;
/** Older stops are never listed or written about (owner, 2026-12-29). Can be lowered, not raised. */
export const MAX_AGE_DAYS = 30;

const HOUR = 3_600_000;
/** `/ace:run` ends at the Phase 8→9 boundary, so Phases 9 and 10 stay `pending` on a finished run. */
const RUN_PHASES = PHASE_DEFS.filter((p) => p.ordinal <= 8);
/** Phases after which `review` mode waits for a person (docs/orchestrator-reference.md, pause points). */
const REVIEW_CHECKPOINTS = new Set([1, 3, 5, 8]);
export const FINISHED = new Set(['done', 'complete', 'completed', 'partial', 'skipped', 'dry-run-success']);
/** The run halted and said so; it did not die. */
export const HALTED = new Set(['error', 'blocked', 'aborted', 'cancelled', 'paused', 'halted']);

const STEP_SETTLED = new Set([...FINISHED, 'incomplete', 'deferred']);
/** Phase 8 steps somebody runs by hand after the run has ended (agents/solicitation-management.md). */
const AFTER_THE_RUN = new Set(['solicitation-monitor', 'solicitation-review', 'solicitation-review-eval']);
/** The spellings a halt has been recorded under (lib/run-record.ts), besides `blockers`. */
const HALT_KEYS = ['halt_reason', 'halt_class', 'session_halt', 'blocker', 'blocker_class', 'blocker_detail'];
const HALT_TIMES = ['run_halted_at', 'halted_at', 'blocked_at'];
/** A halt is written over several minutes; what the same halt writes last is not a resume. */
const HALT_GRACE = 15 * 60_000;
export const NO_REQUESTER = 'requester not recorded';

const askedBy = (run: { requester: string }) => (run.requester === NO_REQUESTER ? NO_REQUESTER : `asked for by ${run.requester}`);

export interface RunRecord {
  /** Drive id of the run folder. */
  folderId: string;
  runId: string;
  opp: string;
  /** When `run_state.yaml` was last modified. */
  modifiedAt: string;
  /** Text of `run_state.yaml`. */
  text: string;
}

/** The fields used from canopy-web's session list. */
export interface SessionRow {
  id: string;
  session_key?: string;
  title?: string;
  opening?: string;
  running?: boolean;
  turn_in_flight?: boolean;
  runner_online?: boolean;
  /** canopy-web files it under the run's opportunity. */
  aboutOpp?: boolean;
}

export interface StoppedRun {
  /** `<workspace>/<opp>/<run-id>`, as `/ace:run` takes it. */
  run: string;
  folderId: string;
  requester: string;
  threadId?: string;
  /** e.g. `Phase 5 (ocs-setup) is pending`. */
  where: string;
  /** The run's own newest recorded time. */
  stoppedAt: string;
  lastWrite: string;
  idleHours: number;
  summaryUrl?: string;
  /** Session ids that claimed a phase of this run. */
  claimedBy: string[];
  /** Changes when a phase or step moves on or starts again, and not when only `last_actor_at` does. */
  progress: string;
  /** Why a session may still be on it, although none names it. */
  cautions: string[];
  /** It was paused on purpose, and the record does not say whether that still holds. */
  pauseUnclear?: boolean;
  /** Set when somebody paused the run on purpose: listed apart, never as one to resume. */
  paused?: OwnerPause;
}

export interface OwnerPause {
  /** When, as far as it is recorded. */
  at?: string;
  by?: string;
  reason?: string;
}

/** The run's record is there, but does not say enough to judge it. */
export class UnreadableRecord extends Error {}

type Obj = Record<string, any>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);

const time = (v: unknown) => (typeof v === 'string' ? Date.parse(v) : NaN);

/** What an older phase block holds beside its steps. Step names have no underscore. */
const NOT_A_STEP = new Set(['status', 'verdict', 'mode', 'notes', 'note', 'reason', 'summary', 'outcome', 'dispatch', 'products', 'steps', 'blocker', 'blockers', 'error']);

/** `[step, status]` of a phase block: under `steps`, or in the older shape where the block is the map. */
function stepsOf(block: Obj): [string, string][] {
  const nested = isObj(block.steps);
  return Object.entries(nested ? block.steps : block)
    .filter(([name]) => nested || !(NOT_A_STEP.has(name) || name.includes('_')))
    .map(([name, v]) => [name, text(isObj(v) ? v.status : v) ?? 'unrecorded']);
}

const newestOf = (...values: unknown[]) => Math.max(0, ...values.map(time).filter((t) => t > 0));
const openBlockers = (o: unknown): unknown[] =>
  isObj(o) && Array.isArray(o.blockers) ? o.blockers.filter((b) => b && !(isObj(b) && b.state && b.state !== 'open')) : [];

/** When a phase that is not finished last ended or halted, and last began, as far as it is recorded. */
function endAndStart(state: Obj, block: unknown): { ended: number; started: number } {
  const b = isObj(block) ? block : {};
  const dispatch = isObj(b.dispatch) ? b.dispatch : {};
  return {
    ended: newestOf(b.completed_at, dispatch.finished_at, ...[b, state].flatMap((o) => [
      ...HALT_TIMES.map((k) => o[k]), ...openBlockers(o).map((x) => isObj(x) && x.as_of),
    ])),
    started: newestOf(b.started_at, dispatch.started_at),
  };
}

/** When the run came to be. It cannot have stopped before that, whatever times it inherited. */
const createdAt = (state: Obj, now: number) => newestOf(...[state.created, state.forked_at].filter((t) => time(t) <= now));

function phaseStatus(block: unknown): string {
  if (typeof block === 'string') return block;
  if (!isObj(block)) return 'pending';
  const own = text(block.status);
  // Begun, whatever the status still says.
  if (own === 'pending' && (block.started_at || isObj(block.dispatch))) return 'in_progress';
  if (own) return own;
  const steps = stepsOf(block).filter(([name]) => !AFTER_THE_RUN.has(name)).map(([, status]) => status);
  if (steps.every((s) => s === 'pending')) return 'pending';
  // A status nobody knows (`failed`) is not a finished one.
  return steps.find((s) => HALTED.has(s)) ?? (steps.every((s) => STEP_SETTLED.has(s)) ? 'done' : 'in_progress');
}

/** Times that say when a run was asked for or begun, not how long it went on. */
const NOT_A_STOP_TIME = new Set(['requested_at', 'created_at', 'start_notice_sent_at', 'forked_at', 'resolved_at']);

/** Does the text of a record that cannot be used otherwise still show that the run stopped before `oldest`? */
function textIsOld(yaml: string, now: number, oldest: number): boolean {
  const times = [...yaml.matchAll(/(\w+)\s*:\s*["']?(\d{4}-\d{2}-\d{2}[^"'\s,}]*)/g)].map(([, key, at]) => ({ key, at: Date.parse(at) }));
  const newest = (wanted: (key: string) => boolean) => Math.max(0, ...times.filter((t) => wanted(t.key) && t.at <= now).map((t) => t.at));
  const stop = newest((key) => key.endsWith('_at') && !NOT_A_STOP_TIME.has(key));
  return stop > 0 && Math.max(stop, newest((key) => key === 'created' || key === 'forked_at')) < oldest;
}

/** Newest `*_at` time in the run's record that is not in the future. 0 when there is none. */
function newestRecorded(state: Obj, now: number): number {
  let newest = 0;
  const see = (v: unknown) => {
    const t = time(v);
    if (t > newest && t <= now) newest = t;
  };
  const walk = (o: unknown) => {
    if (typeof o !== 'object' || o === null) return;
    for (const [k, v] of Object.entries(o)) {
      if (k.endsWith('_at')) see(v);
      walk(v);
    }
  };
  see(state.last_actor_at);
  HALT_TIMES.forEach((k) => see(state[k]));
  walk(state.phases);
  return newest;
}

/** Each phase and step with its status and its start and end times. */
function progressOf(blocks: { key: string; block: unknown; status: string }[]) {
  const rows = blocks.flatMap(({ key, block, status }) => {
    const b = isObj(block) ? block : {};
    const times = (o: unknown) => (isObj(o) ? [o.started_at, o.completed_at, ...(isObj(o.dispatch) ? [o.dispatch.started_at] : [])] : []);
    const steps = stepsOf(b).map(([name, st]) => [`${key}/${name}`, st, ...times((isObj(b.steps) ? b.steps : b)[name])]);
    // A new dispatch is a new start, even when nothing else in the phase shows it.
    const claim = isObj(b.dispatch) ? [[`${key} dispatch`, String(b.dispatch.id)]] : [];
    return [[key, status, ...times(b)], ...claim, ...steps];
  });
  return {
    id: createHash('sha256').update(JSON.stringify(rows)).digest('hex').slice(0, 12),
    newest: newestOf(...rows.flatMap((row) => row.slice(2))),
    // Each row is [name, status, started, completed, dispatch started].
    newestStart: newestOf(...rows.flatMap((row) => [row[2], row[4]])),
  };
}

type PhaseNow = { key: string; ordinal: number; block: unknown; status: string };
const begun = (p: PhaseNow) => p.status !== 'pending' && p.status !== 'skipped';

/**
 * What the halts and open blockers on record say about a run standing at `next`: a `pause` only when
 * nothing can have come after one, `none` when the run went on past them all, and `doubt` when the
 * record does not tell which came first. Doubt is listed, never hidden.
 */
function haltOnRecord(state: Obj, all: PhaseNow[], next: PhaseNow, progressed: number, lastStart: number): 'none' | 'pause' | 'doubt' {
  const lastActor = time(state.last_actor_at) || 0;
  const undated = all.some((p) => begun(p) && !(isObj(p.block) && time(p.block.completed_at ?? p.block.started_at) > 0));

  /** `phase` is where it bit, when known; it was written between `from` and `to`, when known. */
  const judge = (phase: PhaseNow | undefined, from: number, to: number) => {
    if (phase && all.some((p) => p.ordinal > phase.ordinal && begun(p))) return 'none';
    if (to > 0) {
      if (progressed > to + HALT_GRACE) return 'none';
      if (lastActor > to + HALT_GRACE || (undated && !lastActor)) return 'doubt';
      // Something began after it, or on the same undated day.
      if (lastStart > from) return 'doubt';
      if (progressed <= from + HALT_GRACE) return 'pause';
    }
    // Undated from here on. A fork may have inherited it.
    if (state.forked_from || state.lineage?.forked_from) return 'doubt';
    if (phase === next) {
      const { ended, started } = endAndStart(state, next.block);
      return !begun(next) || (ended > 0 && started <= ended) ? 'pause' : 'doubt';
    }
    return all.some(begun) ? 'doubt' : 'pause';
  };

  const found: string[] = [];
  const look = (o: unknown, phase?: PhaseNow) => {
    if (!isObj(o)) return;
    if ([...HALT_KEYS, ...HALT_TIMES].some((k) => o[k])) {
      const at = Math.max(0, ...HALT_TIMES.map((k) => time(o[k])).filter((t) => t > 0));
      found.push(judge(phase, at, at));
    }
    // The run's own pause is `ownerPause`'s; this is one phase's.
    if (phase && o.paused) {
      const at = time(isObj(o.paused) ? o.paused.at : o.paused) || 0;
      found.push(judge(phase, at, at));
    }
    for (const b of openBlockers(o)) {
      const blocker = isObj(b) ? b : {};
      const key = normalizePhaseKey(String(blocker.at ?? '').split('/')[0]);
      const from = time(blocker.as_of) || 0;
      // A bare date covers its whole day.
      const day = /^\d{4}-\d{2}-\d{2}$/.test(String(blocker.as_of)) ? 24 * HOUR : 0;
      found.push(judge(all.find((p) => p.key === key) ?? phase, from, from && from + day));
    }
  };
  look(state);
  for (const p of all) if (p.status !== 'skipped') look(p.block, p);
  if (isObj(state.outcome) && state.outcome.state === 'halted') {
    const key = normalizePhaseKey(String(state.outcome.stopped_at ?? '').split('/')[0]);
    found.push(judge(all.find((p) => p.key === key), 0, 0));
  }
  return found.includes('pause') ? 'pause' : found.includes('doubt') ? 'doubt' : 'none';
}

const words = (v: unknown) => (text(v) ?? '').replace(/[-_\s]+/g, ' ').toLowerCase();
const RUN = '^((the|run|build|owner|operator|user|was|is|has|been|now|pause) )*';
/** About the run, not about something in it: `cancelled the fresh build` pauses nothing. */
const PAUSED = new RegExp([
  `${RUN}(paused?|on hold|hold|held|suspended|parked)\\b(?! (a|an|old|nova|the (?!run\\b))\\b)`,
  `${RUN}(cancell?ed|called off)( ?([(,.;:]|$)| (by|at|on|per|until|for|after|here|pending)\\b)`,
  '\\brun (is |was |now )?(paused|stopped|on hold)\\b',
  '\\b(paused?|stop(ped)?|halted|held|on hold|suspended|parked|cancell?ed|aborted|called off)( \\w+){0,3} by (the )?(owner|operator|user)\\b',
  '\\b(owner|operator|user) (paused?|stop(ped)?|hold)\\b',
  '^(stop|pause|halt) requested\\b',
  '^(await\\w*|waiting (for|on)) (the )?(owner|operator)\\b',
].join('|'));
/** In an owner's change these are the owner's; in `run_status` they may be what killed it (`halted: nova 503`). */
const STOPPED = new RegExp(`${RUN}(stop(ped)?|halted|aborted)( ?([(,.;:]|$)| (by|at|on|per|until|for|after|here|pending|as|awaiting|requested|acknowledged)\\b)`);
const RESUMED = '(resumed|unpaused|un paused|lifted|cleared|restarted|reopened|continued)';
const LIFTED = new RegExp(`${RUN}(${RESUMED}\\b(?! (the|a|an|old|nova)\\b)|resume$|resume approved|overturned|withdrawn|no longer (paused|stopped)|not (paused|stopped|on hold)|go ahead)`);
const THEN_LIFTED = new RegExp(`(\\b(then|since|now|was|and)( been)?|[;,.]) ?${RESUMED}\\b`);
/** Speaks of a pause, in words the patterns above do not settle. */
const MAY_BE_PAUSED = /\bpaus(e|ed|ing)\b|\bon hold\b|\bdo not (resume|continue|proceed)\b|\b(needs|pending|await\w*|waiting for) (\w+ ){0,2}go ahead\b/;
/** The same, where the owner speaks. */
const MAY_BE_STOPPED = /^(await\w*|waiting)\b|\b(stop(ped|ping)?|halted|frozen)\b(?! (a|an|the|old|nova|phase)\b)/;
/** Speaks of going on, now or soon. */
const GOING = /^(running|in progress|active|live|resuming|proceed\w*|continu(e|ing)|resume)\b/;
const CAUSE_OF_DEATH = /\b(died|dead|expired|crash\w*|time ?out|timed out|error|failed|outage|50\d)\b/;
/** What a status says of the run. `both` when it names a pause and what may be its end, or may name one. */
function saying(v: unknown, ownerSpeaks = false): 'paused' | 'lifted' | 'both' | undefined {
  const said = words(v);
  if (LIFTED.test(said)) return 'lifted';
  if (!PAUSED.test(said) && !(ownerSpeaks && STOPPED.test(said))) return MAY_BE_PAUSED.test(said) || (ownerSpeaks && MAY_BE_STOPPED.test(said)) ? 'both' : undefined;
  return THEN_LIFTED.test(said) || (!ownerSpeaks && CAUSE_OF_DEATH.test(said)) ? 'both' : 'paused';
}
const OUT_OF_QUOTA = /\b(usage|rate|session|token|weekly|hour) limit\b|\blimit reached\b|\bout of credits\b/;

/** From when to when a recorded time can be. One without a clock time, or not quite a time, is that whole day. */
function span(v: unknown): { from: number; to: number } | null {
  const at = time(v);
  if (at > 0 && /\d:\d\d/.test(String(v))) return { from: at, to: at };
  const day = time(/\d{4}-\d{2}-\d{2}/.exec(typeof v === 'string' ? v : '')?.[0]) || at;
  return day > 0 ? { from: day, to: day + 24 * HOUR } : null;
}

const LIFTS = ['resumed', 'resumed_at', 'run_resumed_at', 'unpaused_at', 'lifted', 'lifted_at'];

/** The `paused` block as `pause_run` and `resume_run` write it (`lib/run-pause.ts`). */
export interface PauseBlock {
  by: string;
  reason: string;
  /** ISO time, or `SINCE_UNKNOWN` on a lifted pause whose record never said. */
  since: string;
  lifted: null | { at: string; by: string };
}
export const SINCE_UNKNOWN = 'not recorded';

/** `v` when it is a whole block, else null: a half-written one is read like any old spelling. */
export function pauseBlock(v: unknown): PauseBlock | null {
  if (!isObj(v) || Object.keys(v).sort().join() !== 'by,lifted,reason,since' || !text(v.by) || !text(v.reason)) return null;
  const clock = (t: unknown) => (/T\d\d:\d\d/.test(String(t)) ? time(t) : NaN);
  const since = clock(v.since);
  if (v.lifted === null) return since > 0 ? (v as PauseBlock) : null;
  if (!isObj(v.lifted) || !text(v.lifted.by)) return null;
  const lifted = clock(v.lifted.at);
  return lifted >= since || (lifted > 0 && v.since === SINCE_UNKNOWN) ? (v as PauseBlock) : null;
}

const dispatchOf = (b: Obj): Obj => (isObj(b.dispatch) ? b.dispatch : {});

/** Phase work after `settled`, for a pause that ended up written by `to`. */
function workAfter(all: PhaseNow[], to: number, settled: number) {
  const blocks = all.map((x) => ({ x, b: isObj(x.block) ? x.block : {} }));
  const moved = blocks.map(({ x, b }) => newestOf(dispatchOf(b).heartbeat_at, new Date(progressOf([x]).newest).toISOString())).filter((t) => t > settled);
  const newestStart = newestOf(...blocks.flatMap(({ b }) => [b.started_at, b.resumed_at, dispatchOf(b).started_at]));
  return {
    moved,
    newest: Math.max(newestStart, ...moved),
    // The phase under way may finish after the pause; a second one does not begin.
    wentOn: newestStart > settled || moved.length > 1 || moved.some((t) => t > to + IDLE_HOURS * HOUR),
  };
}

interface PauseVerdict { paused?: OwnerPause; doubt?: OwnerPause; resumedAt?: number }

/** The run's pause. A whole block settles it, whatever is worded beside it; without one, the old spellings are read. */
function ownerPause(state: Obj, all: PhaseNow[], now: number): PauseVerdict {
  const block = pauseBlock(state.paused);
  if (!block) return worded(state, all, now);
  if (block.lifted) {
    const lifted = time(block.lifted.at);
    // Old spellings left beside it are of the pause it lifted, unless they are dated later.
    const other = worded({ ...state, paused: undefined }, all, now);
    return time((other.paused ?? other.doubt)?.at) > lifted ? other : { resumedAt: lifted };
  }
  const since = time(block.since);
  const pause = { at: block.since, by: block.by, reason: block.reason };
  if (createdAt(state, now) > since) {
    // A fork's record begins with what it copied. Any other run cannot be younger than its pause.
    return state.forked_from || state.forked_at || state.lineage?.forked_from ? {} : { doubt: pause };
  }
  return workAfter(all, since, since + HALT_GRACE).wentOn ? { doubt: pause } : { paused: pause };
}

/**
 * The pause in a record from before `pause_run`, or one written around it. One pause is often written in
 * several places (`paused`, `run_status`, the status of an `owner_change_*` entry), and a resume seldom
 * clears them all. So they are read as one, dated by the newest: a run that went on after that is not paused, whatever is left
 * in its record. Only a recorded time ends a pause; wording that hints at an end makes it a `doubt`.
 * `resumedAt` is a resume on record after a pause.
 */
function worded(state: Obj, all: PhaseNow[], now: number): PauseVerdict {
  // `own`: the time is the pause's own.
  const found: { from: number; to: number; own: boolean; by?: string; reason?: string }[] = [];
  let resumedAt = 0;
  let hint = false;
  /** When an owner's change spoke of going on. */
  const went: number[] = [];
  const lift = (v: unknown, later = 0) => {
    const at = span(v);
    if (at && at.from <= now) resumedAt = Math.max(resumedAt, Math.min(at.to + later, now));
  };
  /** Times a block gives for a resume. */
  const liftsIn = (o: Obj, keys: string[]) => keys.flatMap((k) => [o[k], isObj(o[k]) && o[k].at]).filter((v) => span(v));
  const dated = (o: Obj) => {
    const other = Object.keys(o).filter((k) => /(^|_)(at|on|date|since|received)$/.test(k) && !/resum|lift|clear|unpaus|resolv|expire|until/.test(k));
    return ['at', 'paused_at', 'since', ...other].map((k) => o[k]).find((v) => span(v));
  };
  const add = (at: unknown, own: boolean, o: Obj = {}) =>
    found.push({ ...(span(at) ?? { from: 0, to: 0 }), own, by: text(o.by), reason: text(o.reason) ?? text(o.summary) });

  [state, ...Object.values(state)].forEach((o) => isObj(o) && liftsIn(o, LIFTS).forEach((v) => lift(v)));
  for (const [key, o] of Object.entries(state)) if (/^resume(_\d+)?$/.test(key) && isObj(o)) lift(o.at);
  const p = Array.isArray(state.paused) ? state.paused.at(-1) : state.paused;
  if (isObj(p)) {
    const at = dated(p) ?? state.paused_at;
    const ends = [...LIFTS, 'cleared', 'cleared_at', 'resolved_at', 'ended_at', 'released_at'];
    liftsIn(p, ends).forEach((v) => lift(v));
    const said = saying(p.status ?? p.state);
    // An end with no time is still this block's; the same pause may be written elsewhere minutes later.
    if (p.active === false || said === 'lifted' || ends.some((k) => p[k] === true) || (!at && liftsIn(p, ends).length)) lift(at, HALT_GRACE);
    else if (Object.values(p).some((v) => v !== null && v !== '')) add(at, true, p);
    // `lifted` with no time says it may be over, not when.
    hint ||= said === 'both' || Boolean(p.resumed_by) || Boolean(p.lifted && !liftsIn(p, ['lifted']).length);
  } else if (p === false || p === null || /^(no|none|false)$/.test(words(p)) || saying(p) === 'lifted') hint = true;
  else if (p) {
    add(span(p) ? p : state.paused_at, true, { reason: span(p) ? undefined : p });
    hint ||= saying(p) === 'both';
  }
  if (!p && span(state.paused_at)) add(state.paused_at, true, { by: state.paused_by });

  for (const [key, o] of Object.entries(state)) {
    if (!/^owner_change(_|$)/.test(key) || !isObj(o)) continue;
    const said = saying(o.status, true);
    if (said === 'lifted') lift(dated(o));
    if (GOING.test(words(o.status))) went.push(span(dated(o))?.to ?? Infinity);
    if (said !== 'paused' && said !== 'both') continue;
    lift(o.cleared_at);
    const stopped = [o.paused_at, o.stopped_at].find((v) => span(v));
    add(stopped ?? dated(o), Boolean(stopped), o);
    hint ||= said === 'both';
  }
  const current = isObj(state.run_status) ? state.run_status : { status: state.run_status };
  const runStatus = current.status ?? current.state;
  const status = saying(runStatus);
  if (status === 'paused' || status === 'both') {
    add([current.at, state.run_status_at, state.paused_at].find((v) => span(v)), true, { by: current.by, reason: current.reason ?? runStatus });
    // Without the owner named, these may be what killed it.
    hint ||= status === 'both' || (/^(suspended|cancell?ed|held)\b/.test(words(runStatus)) && !/\b(owner|operator|user)\b/.test(words(runStatus)));
  }
  if (!found.length) return p ? { resumedAt } : {};

  const pause = found.reduce((a, b) => (b.from > a.from || (b.from === a.from && !b.own) ? b : a));
  const by = pause.by ?? found.find((f) => f.by)?.by;
  const reason = pause.reason ?? found.find((f) => f.reason)?.reason;
  // Nobody paused it: it ran out, and should have gone on by itself.
  const ranOut = OUT_OF_QUOTA.test(words(reason)) && (!by || /^ace(@\S+)?$/i.test(by));
  if (pause.from && resumedAt >= pause.from) return { resumedAt };
  if (pause.from && createdAt(state, now) > pause.to) return {};

  // An owner's change is dated when it came. Its status is written later, once the work under way has wound down.
  const settled = pause.to + (pause.own ? HALT_GRACE : 3 * HOUR);
  const { moved, newest, wentOn } = workAfter(all, pause.to, settled);
  const said: OwnerPause = { at: pause.from ? new Date(pause.from).toISOString() : undefined, by, reason };
  // A start this close behind the pause may be the session that had not read it yet.
  if (pause.from && wentOn) return pause.own && newest > pause.to + 3 * HOUR ? {} : { doubt: said };

  const lastActor = time(state.last_actor_at) || 0;
  const going = status === 'lifted' || GOING.test(words(runStatus));
  // A date in the wording does not date the pause, but work after that day makes one doubtful.
  const named = span(runStatus);
  const unclear = ranOut || hint || went.some((t) => t >= pause.from) || (pause.from
    ? lastActor > pause.to + (going ? HALT_GRACE : IDLE_HOURS * HOUR)
    // Undated: nothing says whether it came before or after a resume, or was inherited by a fork.
    : going || (named && moved.some((t) => t > named.to)) || all.some((x) => x.status === 'in_progress') || resumedAt || state.forked_from || state.lineage?.forked_from);
  return unclear ? { doubt: said, resumedAt } : { paused: said };
}

/** Phases 1 to 8 with the status each one has on record. */
export function phasesOf(state: Obj): (typeof RUN_PHASES[number] & PhaseNow)[] {
  const blocks = isObj(state.phases) ? state.phases : {};
  return RUN_PHASES.map((p) => {
    const block = blocks[p.agentName] ?? blocks[p.key];
    return { ...p, block, status: phaseStatus(block) };
  });
}

/** The pause on the run now: `paused`, or `doubt` when the record does not say whether it still holds. */
export const currentPause = (state: Obj, now: number) => ownerPause(state, phasesOf(state), now);

/** A recorded end is an end. `halted` is weighed like any other halt. */
export const ended = (state: Obj) => Boolean(state.outcome && parseOutcome(state.outcome).ok && state.outcome.state !== 'halted');
export const isFinished = (state: Obj) => ended(state) || phasesOf(state).every((p) => FINISHED.has(p.status));

/**
 * The run as stopped, or null when it is finished, waits on purpose, stopped before `oldest`, or
 * nobody asked for it. Throws `UnreadableRecord` when its times cannot say how old the stop is.
 */
export function unfinishedRun(record: RunRecord, state: Obj, now: number, oldest: number): Omit<StoppedRun, 'lastWrite' | 'idleHours'> | null {
  if (state.phases !== undefined && !isObj(state.phases)) throw new UnreadableRecord('its phases are not a mapping');
  if (state.triggered_by === undefined || state.triggered_by === null) return null;
  const asked = isObj(state.triggered_by) ? state.triggered_by : {};
  const threadId = text(asked.thread_id);
  // `initiated_by` is whoever's machine started the run; ACE's own address says nothing of who asked.
  const starter = [text(state.initiated_by)].find((who) => who && who !== 'unknown' && !/^ace@/i.test(who));
  const requester = text(asked.requester) ?? (threadId && `whoever wrote thread ${threadId}`) ?? starter ?? NO_REQUESTER;
  if (ended(state)) return null;

  const all = phasesOf(state);
  const { paused, doubt: pauseDoubt, resumedAt = 0 } = ownerPause(state, all, now);
  const progress = progressOf(all);
  /** A resume is on record after the halt that ended at `ended`, and nothing has moved since. */
  const resumedAfter = (ended: number) => resumedAt > 0 && resumedAt >= ended && resumedAt >= progress.newest;
  let at = all.findIndex((p) => !FINISHED.has(p.status));
  let doubt = false;
  if (at >= 0 && HALTED.has(all[at].status)) {
    const wentOn = all.slice(at + 1).some(begun);
    const { ended, started } = endAndStart(state, all[at].block);
    // `started > ended` also when no end is recorded: then nothing says the halt came last.
    if (!wentOn && started <= ended && !resumedAfter(ended)) return null;
    // Later phases began, or the halted one was started again: it may have died since.
    doubt = true;
    if (wentOn) at = all.findIndex((p) => !FINISHED.has(p.status) && !HALTED.has(p.status));
  }
  if (at < 0) return null;
  const next = all[at];
  const created = createdAt(state, now);
  const halt = haltOnRecord(state, all, next, Math.max(progress.newest, created), Math.max(progress.newestStart, created));
  const resumed = resumedAfter(Math.max(0, ...all.map((p) => endAndStart(state, p.status === 'skipped' ? {} : p.block).ended)));
  if (halt === 'pause' && !doubt && !paused && !resumed) return null;

  if (next.status === 'pending') {
    const last = all.slice(0, at).reverse().find((p) => p.status !== 'skipped');
    const stop = isObj(state.operator_stop_after_phase) ? text(state.operator_stop_after_phase.phase) : undefined;
    // Only while the run still stands there: a run resumed past its stop can die like any other.
    if (last && stop && normalizePhaseKey(stop) === last.key) return null;
    if (last && state.mode === 'review' && REVIEW_CHECKPOINTS.has(last.ordinal)) return null;
  }

  // A resume is a sign of life too: the pause before it may have been longer than the limit.
  const recorded = Math.max(newestRecorded(state, now), pauseBlock(state.paused) ? resumedAt : 0);
  const newest = Math.max(recorded, created);
  if (newest < oldest) {
    // Its last time says it stopped before the limit. `created` alone does not say when it stopped.
    if (recorded > 0) return null;
    throw new UnreadableRecord('its recorded times are missing or malformed');
  }
  return {
    run: [text(state.workspace), record.opp, record.runId].filter(Boolean).join('/'),
    folderId: record.folderId,
    requester,
    threadId,
    where: `Phase ${next.ordinal} (${next.agentName}) is ${next.status}`,
    stoppedAt: new Date(newest).toISOString(),
    summaryUrl: text(state.ace_web_summary_url),
    claimedBy: all.flatMap((p) => (isObj(p.block) && isObj(p.block.dispatch) && text(p.block.dispatch.session)) || []),
    progress: progress.id,
    cautions: [
      ...(pauseDoubt ? ['It was paused on purpose, and the record does not say whether that still holds. Do not resume it before finding out.'] : []),
      ...(doubt || halt !== 'none' ? ['Check first: a halt is recorded; it may be paused.'] : []),
    ],
    pauseUnclear: Boolean(pauseDoubt),
    paused,
  };
}

/** One whose machine is gone can read `running` for ever. */
const live = (s: SessionRow) => Boolean(s.running || s.turn_in_flight) && s.runner_online !== false;

/** What the sessions leave open about a run that none of them names. */
function cautionsFor(rows: SessionRow[], run: Pick<StoppedRun, 'run' | 'claimedBy'>): string[] {
  const opp = run.run.split('/').at(-2)!.replace(/[^\w-]/g, '\\$&');
  const names = new RegExp(`(^|[^\\w-])${opp}($|[^\\w-])`, 'i');
  const near = new Set(rows.filter((s) => live(s) && (s.aboutOpp || names.test(`${s.title ?? ''} ${s.opening ?? ''}`))).map((s) => s.id));
  const hidden = new Set(run.claimedBy.filter((id) => !rows.some((s) => s.id === id || s.session_key === id)));
  return [
    ...[...near].map((id) => `A session may still be working on this opportunity: ${id}. Look at it before you resume the run.`),
    ...[...hidden].map((id) => `A phase was claimed by session ${id}, which canopy-web does not show.`),
  ];
}

/** A session at work on this run now. */
export function worksOn(s: SessionRow, run: Pick<StoppedRun, 'run' | 'threadId' | 'claimedBy'>): boolean {
  if (!live(s)) return false;
  if (run.claimedBy.some((id) => id === s.id || id === s.session_key)) return true;
  const said = `${s.title ?? ''} ${s.opening ?? ''}`;
  return said.includes(run.run.split('/').slice(-2).join('/')) || Boolean(run.threadId && said.includes(run.threadId));
}

export interface Board {
  /** Makes or reopens the run's one card. */
  file(run: StoppedRun): CardState;
  /** The card for this stop, without writing. */
  look(run: StoppedRun): CardState;
}
export interface CardState {
  /** `none`: no card yet for this stop. */
  state: 'none' | 'open' | 'closed';
  key?: string;
}

/** ACE's board, through the canopy CLI. */
export function canopyBoard(canopy: string): Board {
  const { call, read: readCard } = aceBoardCli(canopy);
  // One card per run folder: canopy keys a card by its ext_id, so a repeat cannot make a second.
  const id = (run: StoppedRun) => `stopped-run-${run.folderId}`;
  // What tells this stop from a later one of the same run.
  const mark = (run: StoppedRun) => `[stop ${run.progress}]`;
  const stopped = (run: StoppedRun) => [`Stopped ${run.stoppedAt}: ${run.where}. ${mark(run)}`, ...run.cautions].join('\n');
  const read = (run: StoppedRun): Obj | null => readCard(id(run));
  const stateOf = (card: Obj | null, run: StoppedRun): CardState =>
    !card || !String(card.notes).includes(mark(run))
      ? { state: 'none' }
      : { state: ['done', 'declined'].includes(card.status) ? 'closed' : 'open', key: card.key };

  return {
    look: (run) => stateOf(read(run), run),
    file(run) {
      const card = read(run);
      const now = stateOf(card, run);
      if (now.state !== 'none') return now;

      const title = `Stopped run: ${run.run}, ${askedBy(run)}`.slice(0, 300);
      const known = run.requester !== NO_REQUESTER;
      const tell = known ? `tell ${run.requester} it stopped` : `find who asked (${NO_REQUESTER}) and tell them it stopped`;
      const next = (run.pauseUnclear
        ? `Do not resume it yet: find out whether its pause still holds. If it does, close this card. If not, resume it (/ace:run ${run.run}) or ${tell}.`
        : `${run.cautions.length ? 'Read the notes first. ' : ''}Resume it (/ace:run ${run.run}), or ${tell}; then close this card.`
      ).slice(0, 300);
      if (card) {
        call('set', '--task-id', id(run), '--status', 'todo', '--title', title, '--next-action', next, '--append-notes', stopped(run));
      } else {
        const short = run.run.split('/').slice(-2).join('/');
        const others = (JSON.parse(call('tasks', '--open', '--full')) as Obj[])
          .filter((c) => JSON.stringify(c).includes(short))
          .map((c) => c.key);
        const notes = [
          stopped(run),
          `Nothing has been written for ${run.idleHours}h and no session names it. Requester: ${known ? run.requester : 'not recorded'}${run.threadId ? `, thread ${run.threadId}` : ''}.`,
          others.length ? `Open cards that also speak of this run: ${others.join(', ')}. Bring them in line.` : '',
          'Filed by bin/ace-stopped-runs. Closing this card settles this stop.',
        ].filter(Boolean).join('\n');
        call('add', '--ext-id', id(run), '--title', title, '--status', 'todo', '--assigned', 'ace',
          ...(known ? ['--owner', run.requester.slice(0, 120)] : []), '--next-action', next, '--notes', notes,
          ...(run.summaryUrl ? ['--links', `Run page|${run.summaryUrl}`] : []));
      }
      // Read back, so a card is reported only when the board has it.
      const filed = stateOf(read(run), run);
      if (filed.state === 'none') throw new Error(`the card for ${run.run} is not on the board after it was filed`);
      return filed;
    },
  };
}

export interface Deps {
  now: number;
  /** Every run record modified since `since`. `complete` is false when Drive searched only in part. */
  runs(since: Date): Promise<{ records: RunRecord[]; complete: boolean }>;
  /** Newest modification of anything in the run's folder. */
  newestWrite(record: RunRecord): Promise<string>;
  /** canopy-web's sessions that could be working on this run. */
  sessions(run: Pick<StoppedRun, 'run' | 'claimedBy'>): Promise<SessionRow[]>;
  board: Board;
  print(line: string): void;
}

export const USAGE = `ace-stopped-runs: runs somebody asked for whose session died.

  bin/ace-stopped-runs           # list them (writes nothing)
  bin/ace-stopped-runs --file    # and make or reopen one board card for each
  bin/ace-stopped-runs --check   # exit 1 while one has no closed card
  bin/ace-stopped-runs --json    # {stopped, paused, unreadable, problems}
  --hours N  silence that counts as stopped (default ${IDLE_HOURS})
  --days N   how far back to look (default and most: ${MAX_AGE_DAYS})

Exit 2: something could not be read or filed, so the answer is not complete.
A run paused on purpose is listed apart, and gets no card. It never writes to a run and never messages anybody.`;

function number(args: string[], flag: string, fallback: number): number {
  const i = args.indexOf(flag);
  return i < 0 ? fallback : Number(args[i + 1]);
}

export async function main(args: string[], deps: Deps): Promise<number> {
  const { now, print } = deps;
  if (args.includes('--help') || args.includes('-h')) {
    print(USAGE);
    return 0;
  }
  const hours = number(args, '--hours', IDLE_HOURS);
  const days = number(args, '--days', MAX_AGE_DAYS);
  if (!(hours > 0) || !(days > 0 && days <= MAX_AGE_DAYS)) {
    print(`--hours must be above 0, and --days from 1 to ${MAX_AGE_DAYS}: older runs are never listed.`);
    return 2;
  }
  const oldest = now - days * 24 * HOUR;
  const quiet = now - hours * HOUR;
  const problems: string[] = [];

  let found: Awaited<ReturnType<Deps['runs']>>;
  try {
    found = await deps.runs(new Date(oldest));
  } catch (e) {
    print(`Could not read the runs on Drive, so nothing is known about stopped runs: ${(e as Error).message}`);
    return 2;
  }
  if (!found.complete) problems.push('Drive searched only part of the shared drives, so a stopped run may be missing here.');

  const states: { record: RunRecord; state: Obj }[] = [];
  const unreadable: { run: string; why: string }[] = [];
  const cannotRead = (record: RunRecord, why: string) => {
    // It stopped before the limit, so it is never named.
    if (textIsOld(record.text, now, oldest)) return;
    unreadable.push({ run: `${record.opp}/${record.runId}`, why });
  };
  for (const record of found.records) {
    // Its file is older than the limit, so the run is too.
    if (!(Date.parse(record.modifiedAt) >= oldest)) continue;
    try {
      const state = parse(record.text);
      if (!isObj(state)) throw new Error('not a mapping');
      states.push({ record, state });
    } catch (e) {
      cannotRead(record, (e as Error).message.split('\n')[0]);
    }
  }
  const replaced = new Set(
    states.filter((s) => text(s.state.lineage?.supersedes)).map((s) => `${s.record.opp}/${s.state.lineage.supersedes}`),
  );

  const stopped: StoppedRun[] = [];
  const paused: StoppedRun[] = [];
  /** Runs whose sessions could not be read: one may be at work, so they get no card. */
  const unsure = new Set<StoppedRun>();
  for (const { record, state } of states) {
    if (replaced.has(`${record.opp}/${record.runId}`)) continue;
    let run: ReturnType<typeof unfinishedRun>;
    try {
      // The run's own times set its age, so an edit to an old run does not bring it back.
      run = unfinishedRun(record, state, now, oldest);
    } catch (e) {
      if (!(e instanceof UnreadableRecord)) throw e;
      // Written lately: it may be working, and the next turn looks again.
      const wrote = await deps.newestWrite(record).catch(() => record.modifiedAt);
      if (Math.max(Date.parse(record.modifiedAt), Date.parse(wrote)) <= quiet) cannotRead(record, e.message);
      continue;
    }
    if (!run) continue;
    if (Date.parse(run.stoppedAt) > quiet || Date.parse(record.modifiedAt) > quiet) continue;
    let lastWrite: number;
    try {
      lastWrite = Math.max(Date.parse(run.stoppedAt), Date.parse(record.modifiedAt), Date.parse(await deps.newestWrite(record)));
    } catch (e) {
      problems.push(`${run.run}: its folder could not be read, so it may still be working: ${(e as Error).message}`);
      continue;
    }
    if (lastWrite > quiet) continue;
    if (run.paused) {
      paused.push({ ...run, lastWrite: new Date(lastWrite).toISOString(), idleHours: Math.floor((now - lastWrite) / HOUR) });
      continue;
    }
    let cautions = run.cautions;
    let sessionsRead = true;
    try {
      const rows = await deps.sessions(run);
      if (rows.some((s) => worksOn(s, run!))) continue;
      cautions = [...cautions, ...cautionsFor(rows, run)];
    } catch (e) {
      sessionsRead = false;
      problems.push(`${run.run}: its sessions could not be read, so one may be working on it and no card was filed: ${(e as Error).message}`);
    }
    const entry = { ...run, cautions, lastWrite: new Date(lastWrite).toISOString(), idleHours: Math.floor((now - lastWrite) / HOUR) };
    stopped.push(entry);
    if (!sessionsRead) unsure.add(entry);
  }

  const cards = new Map<StoppedRun, CardState>();
  if (args.includes('--file') || args.includes('--check')) {
    for (const run of stopped) {
      try {
        cards.set(run, args.includes('--file') && !unsure.has(run) ? deps.board.file(run) : deps.board.look(run));
      } catch (e) {
        problems.push(`${run.run}: its board card could not be ${args.includes('--file') ? 'filed' : 'read'}: ${(e as Error).message}`);
      }
    }
  }
  const open = stopped.filter((run) => cards.get(run)?.state !== 'closed');

  const code = problems.length || unreadable.length ? 2 : args.includes('--check') && open.length ? 1 : 0;

  if (args.includes('--json')) {
    print(JSON.stringify({ stopped: open.map((run) => ({ ...run, card: cards.get(run)?.key })), paused, unreadable, problems }, null, 2));
    return code;
  }
  if (!open.length && !problems.length && !unreadable.length) print(`No run that somebody asked for has stopped unnoticed (last ${days} days).`);
  for (const run of open) {
    const card = cards.get(run)?.key;
    print(`${run.run}: ${run.where}, nothing written for ${run.idleHours}h`);
    print(`  ${askedBy(run)}${run.threadId ? `  thread ${run.threadId}` : ''}${card ? `  card ${card}` : ''}`);
    for (const c of run.cautions) print(`  ${c}`);
  }
  if (open.length) print('\nIn this turn, for each: resume the run (unless its note says to check first), or tell the person who asked that it stopped. Then close its card.');
  if (paused.length) print('Paused on purpose, so not to be resumed unless whoever paused it says so:');
  for (const { run, paused: p } of paused) {
    const why = p!.reason && p!.reason.replace(/\s+/g, ' ');
    print(`  ${run}: paused${p!.at ? ` ${p!.at}` : ', no time recorded'}${p!.by ? ` by ${p!.by}` : ''}${why ? `: ${why.length > 160 ? `${why.slice(0, 160)}…` : why}` : ''}`);
    if (!p!.at) print('    Nothing says when: check that the pause still holds.');
  }
  if (unreadable.length) print(`Run records that could not be read, so nothing is known about them: ${unreadable.map((u) => `${u.run} (${u.why})`).join(', ')}`);
  for (const p of problems) print(p);
  return code;
}
