/**
 * One way to pause a run and one way to resume it. `pause_run` and `resume_run` (`ace-gdrive`) keep a
 * single `paused` block in `run_state.yaml`: `{by, reason, since, lifted}`. A pause used to be written
 * in free form (`run_status`, the status of an `owner_change`), and `bin/ace-stopped-runs` had to guess:
 * a wording it did not know got a card asking to resume a run paused on purpose.
 *
 * Pure: no I/O. How a pause is read, old spellings included, is `lib/stopped-runs.ts`.
 */
import { SINCE_UNKNOWN, currentPause, isFinished, pauseBlock, saying, type PauseBlock } from './stopped-runs.js';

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

/** A key that is a pause by its name: `paused_at`, `run_paused`, `on_hold`. */
const PAUSE_KEY = /^(run_|owner_|operator_)?(paus(e|ed|ing)|on_hold|hold|suspended)(_|$)/;
const set = (v: unknown) => v !== undefined && v !== null && v !== false;
/** Docs changes blank lines between a write and the next read, which is not a change. */
const flat = (v: unknown) => JSON.stringify(v ?? null).replace(/(\\n|\s)+/g, ' ');
const statuses = (v: unknown): unknown[] => [v].flat().map((o) => (isObj(o) ? (o.status ?? o.state) : o));

/** The keys of `after` that record a pause of the run outside the block, and did not in `before`. */
function pausesAroundTheBlock(before: Obj, after: Obj): string[] {
  const named = (was: Obj, is: Obj, at: string) =>
    Object.keys(is).filter((k) => PAUSE_KEY.test(k) && `${at}${k}` !== 'paused' && set(is[k]) && flat(is[k]) !== flat(was[k])).map((k) => at + k);
  const phasesOf = (o: Obj): Obj => (isObj(o.phases) ? o.phases : {});
  const worded = Object.keys(after).filter((k) => {
    const owner = /^owner_change/.test(k);
    if (!owner && !/^(run_)?(status|state)$/.test(k)) return false;
    const was = statuses(before[k]).map(flat);
    return statuses(after[k]).some((s) => ['paused', 'both'].includes(saying(s, owner) ?? '') && !was.includes(flat(s)));
  });
  return [
    ...named(before, after, ''),
    ...worded,
    ...Object.entries(phasesOf(after)).flatMap(([p, b]) => (isObj(b) ? named(isObj(phasesOf(before)[p]) ? phasesOf(before)[p] : {}, b, `phases.${p}.`) : [])),
  ];
}

/** Why a write that turns `before` into `after` is refused, or null. A pause already on record passes. */
export function pauseWriteRefusal(before: unknown, after: unknown): string | null {
  const was = isObj(before) ? before : {};
  const is = isObj(after) ? after : {};
  const found = [...(flat(was.paused) === flat(is.paused) ? [] : ['paused']), ...pausesAroundTheBlock(was, is)];
  if (!found.length) return null;
  return (
    `PAUSE_BY_COMMAND_ONLY: ${found.map((k) => `\`${k}\``).join(', ')} records or changes a pause of the run. NO DRIVE WRITE HAPPENED. ` +
    `${HOW_TO_PAUSE} They keep the one \`paused\` block that decides whether anybody is asked to resume the run. ` +
    'If this is no pause of the run, say it in other words; a run that is over gets an `outcome`.'
  );
}

/** What to say of a record whose pause is not in the block, or whose block is not whole. */
export function pauseWarning(state: Obj): string | null {
  if (pauseBlock(state.paused)) return null;
  const found = [...(set(state.paused) ? ['paused'] : []), ...pausesAroundTheBlock({}, state)];
  return found.length ? `${found.join(', ')}: a pause that is not a whole \`paused\` block, so it may be misread. ${HOW_TO_PAUSE}` : null;
}
