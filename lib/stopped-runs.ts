/**
 * Runs whose session died: somebody asked for the run, a phase is unfinished, nothing has been
 * written for hours, and nobody stopped it on purpose (dimagi-internal/ace#3829).
 *
 * A dead session cannot report its own death, so `bin/ace-stopped-runs` looks for it from outside.
 * Everything that decides is here, with the I/O passed in; `scripts/stopped-runs.ts` supplies Drive
 * and canopy-web.
 */
import { execFileSync } from 'node:child_process';
import { parse } from 'yaml';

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
const FINISHED = new Set(['done', 'complete', 'completed', 'partial', 'skipped']);
/** The run halted and said so; it did not die. */
const HALTED = new Set(['error', 'blocked', 'aborted', 'cancelled', 'paused', 'halted']);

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
}

type Obj = Record<string, any>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);

/** A phase's status, also for the older shape where the block is a map of step statuses. */
function phaseStatus(block: unknown): string {
  if (typeof block === 'string') return block;
  if (!isObj(block)) return 'pending';
  if (text(block.status)) return block.status.trim();
  const steps = Object.values(block).filter((v): v is string => typeof v === 'string');
  if (!steps.length || steps.every((s) => s === 'pending')) return 'pending';
  return steps.find((s) => HALTED.has(s)) ?? (steps.every((s) => FINISHED.has(s)) ? 'done' : 'in_progress');
}

/** Newest `*_at` time in the run's record that is not in the future. */
function newestRecorded(state: Obj, now: number): number {
  let newest = 0;
  const see = (key: string, v: unknown) => {
    const t = key.endsWith('_at') && typeof v === 'string' ? Date.parse(v) : NaN;
    if (t > newest && t <= now) newest = t;
  };
  const walk = (o: unknown) => {
    if (typeof o !== 'object' || o === null) return;
    for (const [k, v] of Object.entries(o)) {
      see(k, v);
      walk(v);
    }
  };
  see('created_at', state.created);
  see('last_actor_at', state.last_actor_at);
  walk(state.phases);
  return newest;
}

/** The run as stopped, or null when it is finished, waits on purpose, or nobody asked for it. */
export function unfinishedRun(record: RunRecord, state: Obj, now: number): Omit<StoppedRun, 'lastWrite' | 'idleHours'> | null {
  const asked = isObj(state.triggered_by) ? state.triggered_by : {};
  const threadId = text(asked.thread_id);
  const requester = text(asked.requester) ?? (threadId && `whoever wrote thread ${threadId}`);
  if (!requester) return null;
  if (state.outcome && parseOutcome(state.outcome).ok) return null;

  const blocks = isObj(state.phases) ? state.phases : {};
  const all = RUN_PHASES.map((p) => {
    const block = blocks[p.agentName] ?? blocks[p.key];
    return { ...p, block, status: phaseStatus(block) };
  });
  const at = all.findIndex((p) => !FINISHED.has(p.status));
  if (at < 0 || HALTED.has(all[at].status)) return null;
  const next = all[at];

  if (next.status === 'pending') {
    const last = all.slice(0, at).reverse().find((p) => p.status !== 'skipped');
    const stop = isObj(state.operator_stop_after_phase) ? text(state.operator_stop_after_phase.phase) : undefined;
    // Only while the run still stands there: a run resumed past its stop can die like any other.
    if (last && stop && normalizePhaseKey(stop) === last.key) return null;
    if (last && state.mode === 'review' && REVIEW_CHECKPOINTS.has(last.ordinal)) return null;
  }

  return {
    run: [text(state.workspace), record.opp, record.runId].filter(Boolean).join('/'),
    folderId: record.folderId,
    requester,
    threadId,
    where: `Phase ${next.ordinal} (${next.agentName}) is ${next.status}`,
    stoppedAt: new Date(newestRecorded(state, now)).toISOString(),
    summaryUrl: text(state.ace_web_summary_url),
    claimedBy: all.flatMap((p) => (isObj(p.block) && isObj(p.block.dispatch) && text(p.block.dispatch.session)) || []),
  };
}

/** A session at work on this run now. One whose machine is gone can read `running` for ever. */
export function worksOn(s: SessionRow, run: Pick<StoppedRun, 'run' | 'threadId' | 'claimedBy'>): boolean {
  if (!(s.running || s.turn_in_flight) || s.runner_online === false) return false;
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
  const call = (...args: string[]): string => {
    try {
      return execFileSync(canopy, ['agent', ...args, '--slug', 'ace'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 60_000 });
    } catch (e) {
      const why = String((e as { stderr?: string }).stderr || (e as Error).message).trim();
      throw new Error(why.split('\n').pop());
    }
  };
  // One card per run folder: canopy keys a card by its ext_id, so a repeat cannot make a second.
  const id = (run: StoppedRun) => `stopped-run-${run.folderId}`;
  // What tells this stop from a later one of the same run.
  const mark = (run: StoppedRun) => `Stopped ${run.stoppedAt}: ${run.where}.`;
  const read = (run: StoppedRun): Obj | null => {
    try {
      return JSON.parse(call('task', id(run), '--full'));
    } catch (e) {
      if (/no task '/.test((e as Error).message)) return null;
      throw e;
    }
  };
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

      const title = `Stopped run: ${run.run}, asked for by ${run.requester}`.slice(0, 300);
      const next = `Resume it (/ace:run ${run.run}), or tell ${run.requester} it stopped; then close this card.`.slice(0, 300);
      if (card) {
        call('set', '--task-id', id(run), '--status', 'todo', '--title', title, '--next-action', next, '--append-notes', mark(run));
      } else {
        const short = run.run.split('/').slice(-2).join('/');
        const others = (JSON.parse(call('tasks', '--open', '--full')) as Obj[])
          .filter((c) => JSON.stringify(c).includes(short))
          .map((c) => c.key);
        const notes = [
          mark(run),
          `Its session is gone and nobody was told. Asked for by ${run.requester}${run.threadId ? `, thread ${run.threadId}` : ''}.`,
          others.length ? `Open cards that also speak of this run: ${others.join(', ')}. Bring them in line.` : '',
          'Filed by bin/ace-stopped-runs. Closing this card settles this stop.',
        ].filter(Boolean).join('\n');
        call('add', '--ext-id', id(run), '--title', title, '--status', 'todo', '--assigned', 'ace',
          '--owner', run.requester.slice(0, 120), '--next-action', next, '--notes', notes,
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
  bin/ace-stopped-runs --json
  --hours N  silence that counts as stopped (default ${IDLE_HOURS})
  --days N   how far back to look (default and most: ${MAX_AGE_DAYS})

Exit 2: something could not be read or filed, so the answer is not complete.
It never writes to a run and never messages anybody.`;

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
  const unreadable: string[] = [];
  for (const record of found.records) {
    try {
      const state = parse(record.text);
      if (!isObj(state)) throw new Error('not a mapping');
      states.push({ record, state });
    } catch {
      unreadable.push(`${record.opp}/${record.runId}`);
    }
  }
  const replaced = new Set(
    states.filter((s) => text(s.state.lineage?.supersedes)).map((s) => `${s.record.opp}/${s.state.lineage.supersedes}`),
  );

  const stopped: StoppedRun[] = [];
  for (const { record, state } of states) {
    const run = unfinishedRun(record, state, now);
    if (!run || replaced.has(`${record.opp}/${record.runId}`)) continue;
    // The run's own times set its age, so an edit to an old run does not bring it back.
    if (Date.parse(run.stoppedAt) < oldest || Date.parse(run.stoppedAt) > quiet || Date.parse(record.modifiedAt) > quiet) continue;
    let lastWrite: number;
    try {
      lastWrite = Math.max(Date.parse(run.stoppedAt), Date.parse(record.modifiedAt), Date.parse(await deps.newestWrite(record)));
    } catch (e) {
      problems.push(`${run.run}: its folder could not be read, so it may still be working: ${(e as Error).message}`);
      continue;
    }
    if (lastWrite > quiet) continue;
    try {
      if ((await deps.sessions(run)).some((s) => worksOn(s, run))) continue;
    } catch (e) {
      problems.push(`${run.run}: its sessions could not be checked: ${(e as Error).message}. Look for a live one before you resume it.`);
    }
    stopped.push({ ...run, lastWrite: new Date(lastWrite).toISOString(), idleHours: Math.floor((now - lastWrite) / HOUR) });
  }

  const cards = new Map<StoppedRun, CardState>();
  if (args.includes('--file') || args.includes('--check')) {
    for (const run of stopped) {
      try {
        cards.set(run, args.includes('--file') ? deps.board.file(run) : deps.board.look(run));
      } catch (e) {
        problems.push(`${run.run}: its board card could not be ${args.includes('--file') ? 'filed' : 'read'}: ${(e as Error).message}`);
      }
    }
  }
  const open = stopped.filter((run) => cards.get(run)?.state !== 'closed');

  if (args.includes('--json')) {
    print(JSON.stringify(open.map((run) => ({ ...run, card: cards.get(run)?.key })), null, 2));
    // stdout stays JSON; the exit code says the answer is not complete.
    return problems.length ? 2 : args.includes('--check') && open.length ? 1 : 0;
  }
  if (!open.length && !problems.length) print(`No run that somebody asked for has stopped unnoticed (last ${days} days).`);
  for (const run of open) {
    const card = cards.get(run)?.key;
    print(`${run.run}: ${run.where}, nothing written for ${run.idleHours}h`);
    print(`  asked for by ${run.requester}${run.threadId ? `  thread ${run.threadId}` : ''}${card ? `  card ${card}` : ''}`);
  }
  if (open.length) print('\nIn this turn, for each: resume the run, or tell the person who asked that it stopped. Then close its card.');
  if (unreadable.length) print(`Run records that could not be read: ${unreadable.join(', ')}`);
  for (const p of problems) print(p);
  return problems.length ? 2 : args.includes('--check') && open.length ? 1 : 0;
}
