/**
 * One way to pause a run and one way to resume it. `pause_run` and `resume_run` (`ace-gdrive`) keep a
 * single `paused` block in `run_state.yaml`: `{by, reason, since, lifted}`. A pause used to be written
 * in free form (`run_status`, the status of an `owner_change`), and `bin/ace-stopped-runs` had to guess:
 * a wording it did not know got a card asking to resume a run paused on purpose.
 *
 * Pure: no I/O. How a pause is read, old spellings included, is `lib/stopped-runs.ts`.
 */
import { SINCE_UNKNOWN, currentPause, isFinished, pauseBlock, type PauseBlock } from './stopped-runs.js';

type Obj = Record<string, any>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

export const HOW_TO_PAUSE =
  'To pause a run, call pause_run(fileId, by, reason); to lift a pause, call resume_run(fileId, by).';

/** What a command does to the block. `changed: false`: `paused` is what is there already, and nothing is written. */
export interface PauseChange {
  changed: boolean;
  paused?: PauseBlock;
  message: string;
}

/** On one line: a Google Doc doubles blank lines at every write. */
function need(value: string, what: string): string {
  const said = String(value ?? '').replace(/\s+/g, ' ').trim();
  if (!said) throw new Error(`${what} is missing. Nothing was written.`);
  return said;
}

export function pauseRun(state: Obj, who: { by: string; reason: string }, now: number): PauseChange {
  const by = need(who.by, '`by` (who paused the run)');
  const reason = need(who.reason, '`reason` (why the run is paused)');
  if (isFinished(state)) throw new Error('This run is finished, so there is nothing to pause. Nothing was written.');
  const there = pauseBlock(state.paused);
  if (there && !there.lifted && currentPause(state, now).paused) {
    return { changed: false, paused: there, message: `Already paused since ${there.since} by ${there.by}: ${there.reason}. Nothing was written.` };
  }
  return {
    changed: true,
    paused: { by, reason, since: new Date(now).toISOString(), lifted: null },
    message: 'Paused. Dispatch nothing more for this run until resume_run lifts it.',
  };
}

export function resumeRun(state: Obj, who: { by: string }, now: number): PauseChange {
  const by = need(who.by, '`by` (who said to resume the run)');
  const there = pauseBlock(state.paused) ?? undefined;
  const { paused, doubt } = currentPause(state, now);
  const held = there && !there.lifted ? { ...there, at: there.since } : (paused ?? doubt);
  if (!held) return { changed: false, paused: there, message: 'This run is not paused. Nothing was written.' };
  return {
    changed: true,
    paused: {
      by: held.by ?? 'not recorded',
      reason: held.reason ? need(held.reason, 'reason') : 'not recorded',
      since: held.at && Date.parse(held.at) <= now ? held.at : SINCE_UNKNOWN,
      lifted: { at: new Date(now).toISOString(), by },
    },
    message: 'The pause is lifted.',
  };
}

/**
 * A copied run starts unpaused: lift the pause `copy` took over from `source`, whether or not the source
 * was resumed since. A pause put on the copy itself stays.
 */
export function liftCopiedPause(copy: Obj, source: Obj, now: number): void {
  const held = (state: Obj) => {
    const block = pauseBlock(state.paused);
    const read = block ? undefined : currentPause(state, now);
    const pause = block ? { at: block.since, by: block.by, reason: block.reason } : (read?.paused ?? read?.doubt);
    return pause && flat([pause.at, pause.by, pause.reason]);
  };
  if (!held(copy) || held(copy) !== held(source)) return;
  const { changed, paused } = resumeRun(copy, { by: 'clone-run: a copy starts unpaused' }, now);
  if (changed) copy.paused = paused;
}

/**
 * All that the run's status, and the status of an owner's change, may say. A pause can be worded in
 * endless ways, so what is no pause is listed, not what is one. Taken from what this repo writes: phase
 * statuses, `RUN_OUTCOME_STATES`, a feedback item's `declined`, and the owner changes in the tests of
 * `bin/ace-stopped-runs`. `blocked` and `halted` are left out: they may be a pause, and have fields of
 * their own (`blockers`, `outcome`).
 */
export const RUN_STATUS_VALUES = [
  'running', 'in_progress', 'acknowledged', 'applied', 'declined', 'done', 'complete', 'completed', 'partial', 'error', 'shipped', 'superseded', 'abandoned',
];
const allowed = (v: unknown) => typeof v === 'string' && RUN_STATUS_VALUES.includes(v.trim().toLowerCase().replace(/[-\s]+/g, '_'));

/** Fields that are a pause by their name. Whole names: `pause_points` is none. */
const PAUSE_FIELDS = new Set([
  'pause', 'paused', 'is_paused', 'run_paused', 'run_pause', 'owner_paused', 'owner_pause', 'operator_paused', 'operator_pause',
  'paused_at', 'paused_by', 'paused_since', 'paused_until', 'paused_reason', 'pause_reason', 'pause_requested',
  'on_hold', 'is_on_hold', 'run_on_hold', 'hold', 'suspended', 'is_suspended', 'run_suspended',
]);
const RUN_STATUS = ['run_status', 'run_state', 'status', 'state'];
const STATUS_FIELDS = ['status', 'state', 'action'];

/** The same for the same content: keys in any order, and any blank lines, which Docs changes between a write and the next read. */
function flat(v: unknown): string {
  const sorted = (_: string, o: unknown) => (isObj(o) ? Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1))) : o);
  return JSON.stringify(v ?? null, sorted).replace(/(\\n|\s)+/g, ' ');
}
const same = (a: unknown, b: unknown) => flat(a) === flat(b);

const pauseFields = (was: Obj, is: Obj, at: string) =>
  Object.keys(is).filter((k) => PAUSE_FIELDS.has(k) && is[k] !== null && is[k] !== false && !same(is[k], was[k])).map((k) => at + k);

/** What is wrong in a status, given bare or as a mapping. */
function statusProblems(was: unknown, is: unknown, at: string, mustSay = false): string[] {
  if (is === undefined || is === null || same(was, is)) return [];
  if (!isObj(is)) return allowed(is) ? [] : [at];
  const before = isObj(was) ? was : {};
  const given = STATUS_FIELDS.filter((k) => is[k] !== undefined && is[k] !== null);
  return [
    ...(mustSay && !given.length ? [at] : []),
    ...given.filter((k) => !same(before[k], is[k]) && !allowed(is[k])).map((k) => `${at}.${k}`),
    ...pauseFields(before, is, `${at}.`),
  ];
}

/** An owner's change, or several in a list or a mapping. */
function entries(v: unknown): unknown[] {
  if (Array.isArray(v)) return v;
  const several = isObj(v) && Object.entries(v).every(([k, e]) => isObj(e) && !STATUS_FIELDS.includes(k) && !PAUSE_FIELDS.has(k));
  return several ? Object.values(v as Obj) : [v];
}

function ownerProblems(was: unknown, is: unknown, key: string): string[] {
  if (!/^owner_changes?(_|$)/.test(key)) return [];
  // `owner_change_note` and `owner_change_at` are no statuses.
  if (typeof is === 'string' && !/^owner_changes?(_\d+)?$/.test(key) && !/_(status|state|action)$/.test(key)) return [];
  const before = entries(was);
  return entries(is).flatMap((e, i) => (before.some((b) => same(b, e)) ? [] : statusProblems(before[i], e, key)));
}

/** The fields of `after`, beside the block, that may record a pause of the run and did not stand so in `before`. */
function aroundTheBlock(before: Obj, after: Obj): string[] {
  const phases = (o: Obj): Obj => (isObj(o.phases) ? o.phases : {});
  const obj = (v: unknown): Obj => (isObj(v) ? v : {});
  return [
    ...pauseFields(before, after, '').filter((k) => k !== 'paused'),
    ...RUN_STATUS.flatMap((k) => statusProblems(before[k], after[k], k, true)),
    ...Object.keys(after).flatMap((k) => ownerProblems(before[k], after[k], k)),
    ...Object.entries(phases(after)).flatMap(([p, b]) => pauseFields(obj(phases(before)[p]), obj(b), `phases.${p}.`)),
  ];
}

const HOW_TO_SAY_IT = `A run's status, and the status of an owner's change, is one of: ${RUN_STATUS_VALUES.join(', ')}. Anything more goes in a \`note\` or \`reason\` beside it.`;
const named = (fields: string[]) => [...new Set(fields)].map((k) => `\`${k}\``).join(', ');

/** Why a write that turns `before` into `after` is refused, or null. What stood there already passes. */
export function pauseWriteRefusal(before: unknown, after: unknown): string | null {
  const was = isObj(before) ? before : {};
  const is = isObj(after) ? after : {};
  const found = [...(same(was.paused, is.paused) ? [] : ['paused']), ...aroundTheBlock(was, is)];
  if (!found.length) return null;
  return (
    `PAUSE_BY_COMMAND_ONLY: ${named(found)} pauses the run, lifts its pause, or may be read as a pause. NO DRIVE WRITE HAPPENED. ` +
    `${HOW_TO_PAUSE} ${HOW_TO_SAY_IT}`
  );
}

/** What to say of a record whose pause is not in the block, or whose block is not whole. */
export function pauseWarning(state: Obj): string | null {
  if (pauseBlock(state.paused)) return null;
  const found = [...(state.paused === undefined || state.paused === null || state.paused === false ? [] : ['paused']), ...aroundTheBlock({}, state)];
  return found.length ? `${named(found)}: this may be a pause that is not a whole \`paused\` block, and may be misread. ${HOW_TO_PAUSE} ${HOW_TO_SAY_IT}` : null;
}
