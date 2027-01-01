/**
 * Board cards that wait for a run. A finished run tells nobody, so a card that says "when run X is
 * done" in words waits until somebody happens to read it. Here the wait is data, and
 * `bin/ace-waiting-cards` compares it with the run's own record in every turn.
 *
 * The wait is kept in a field the board already has: `waiting_on` of the card's link to the run page,
 * as `run <workspace>/<opp>/<run-id> phase <n>` (without a phase: the whole run, Phases 1 to 8).
 * A card that only names a run in words is listed, never changed.
 *
 * Everything that decides is here, with the I/O passed in; `scripts/waiting-cards.ts` supplies Drive
 * and the board.
 */
import { parse } from 'yaml';

import { PHASE_DEFS, normalizePhaseKey } from './artifact-manifest.js';
import { FINISHED, HALTED, currentPause, ended, isFinished, phasesOf, type RunRecord } from './stopped-runs.js';
import type { FindRuns } from './stopped-runs-read.js';

type Obj = Record<string, any>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

export interface RunWait {
  /** `<workspace>/<opp>/<run-id>`. */
  run: string;
  /** 1 to 8. Without it: the whole run. */
  phase?: number;
}

/** canopy-web's limits for the two fields written here. */
const WAITING_ON_MAX = 120;
const NEXT_ACTION_MAX = 300;
const RUN_ID = String.raw`\d{8}-\d{4}`;
const WAIT = new RegExp(String.raw`^run ([\w.-]+/[\w.-]+/${RUN_ID})(?: phase ([1-8]))?$`);
const RUN = new RegExp(String.raw`^[\w.-]+/[\w.-]+/${RUN_ID}$`);

export const formatWait = (w: RunWait) => `run ${w.run}${w.phase ? ` phase ${w.phase}` : ''}`;

/** Null when the text is no run wait, e.g. a person's name on a decision link. */
export function parseWait(text: unknown): RunWait | null {
  const m = WAIT.exec(String(text ?? '').trim());
  return m && { run: m[1], ...(m[2] ? { phase: Number(m[2]) } : {}) };
}

/** `7`, `synthetic-data-and-workflows` or the phase's short key. */
export function phaseNumber(text: string): number | null {
  const key = normalizePhaseKey(text);
  const n = key ? PHASE_DEFS.find((p) => p.key === key)!.ordinal : /^\d+$/.test(text) ? Number(text) : 0;
  return n >= 1 && n <= 8 ? n : null;
}

export interface Judged {
  /** `over`: what it waits for is there. `stuck`: it will not come by itself. */
  state: 'over' | 'stuck' | 'running';
  /** e.g. `Phase 7 (synthetic-data-and-workflows) is done`. */
  why: string;
}

/** What a run's record says about a wait for it. */
export function judgeWait(state: Obj, phase: number | undefined, now: number): Judged {
  const all = phasesOf(state);
  const say = (p: (typeof all)[number]) => `Phase ${p.ordinal} (${p.agentName}) is ${p.status}`;
  const wanted = all.find((p) => p.ordinal === phase);
  // Read even when the rest of the outcome is malformed: a run that was given up never counts as finished.
  const end = isObj(state.outcome) ? state.outcome.state : state.outcome;
  const givenUp = end === 'abandoned' || end === 'superseded';
  if (wanted?.status === 'skipped') return { state: 'stuck', why: `Phase ${wanted.ordinal} (${wanted.agentName}) was skipped` };
  if (wanted ? FINISHED.has(wanted.status) : !givenUp && isFinished(state)) {
    return { state: 'over', why: wanted ? say(wanted) : 'The run has finished' };
  }
  const next = all.find((p) => !FINISHED.has(p.status))!;
  if (givenUp || ended(state)) {
    const open = wanted ?? next;
    return { state: 'stuck', why: `The run ended (${end})${open ? ` before that: ${say(open)}` : ', so it does not count as finished'}` };
  }
  const { paused } = currentPause(state, now);
  if (paused) return { state: 'stuck', why: `The run is paused${paused.by ? ` by ${paused.by}` : ''}: ${say(next)}` };
  if (HALTED.has(next.status) && next.ordinal <= (phase ?? 8)) return { state: 'stuck', why: say(next) };
  return { state: 'running', why: say(next) };
}

/** The card fields used here. */
export interface Card {
  key: string;
  workspace: string;
  title: string;
  status: string;
  next_action?: string;
  notes?: string;
  snoozed_until?: string | null;
  waiting_on_email?: string;
  ask_open?: boolean;
  links?: { label: string; url: string; kind?: string; waiting_on?: string }[];
}

export const waitsOf = (card: Card): RunWait[] => (card.links ?? []).flatMap((l) => parseWait(l.waiting_on) ?? []);

const CLOSED = ['done', 'declined'];
const sameWaits = (a: Card, b: Card) => waitsOf(a).map(formatWait).join() === waitsOf(b).map(formatWait).join();

/** A person was asked something, or has not accepted the card yet: only they can make it ready. */
const needsAPerson = (card: Card) => Boolean(card.ask_open || card.waiting_on_email) || card.status === 'suggested';

/** The change that ends a card's run waits: one write, so it is ready and no longer waiting, or neither. */
export function endWait(card: Card, why: string[], now: number): Obj {
  const waits = waitsOf(card);
  const patch: Obj = {
    links: (card.links ?? []).map((l) => (parseWait(l.waiting_on) ? { ...l, waiting_on: '' } : l)),
  };
  const notes = [`${new Date(now).toISOString().slice(0, 10)}, bin/ace-waiting-cards: the wait for ${waits.map(formatWait).join(' and ')} is over. ${why.join('. ')}.`];
  if (!needsAPerson(card)) {
    const before = card.next_action ?? '';
    const ready = `READY, ${why.join('; ')}. `;
    patch.status = 'todo';
    patch.next_action = ready.length + before.length <= NEXT_ACTION_MAX
      ? ready + before
      : `${(ready + before).slice(0, NEXT_ACTION_MAX - 20)}… (rest in notes)`;
    notes.push(`Next action before: ${before || 'none'}`);
    if (card.snoozed_until && Date.parse(card.snoozed_until) > now) {
      patch.snoozed_until = null;
      notes.push(`It was snoozed until ${card.snoozed_until}.`);
    }
  }
  patch.notes = [card.notes, notes.join('\n')].filter(Boolean).join('\n\n');
  return patch;
}

/** Run ids in what the card says is next. Its notes are history and name runs it is long done with. */
export const runsInWords = (card: Card): string[] => [
  ...new Set(`${card.title} ${card.next_action ?? ''}`.match(new RegExp(String.raw`(?<![\d-])${RUN_ID}(?![\d-])`, 'g')) ?? []),
];

/** The phase a card names beside its run, when its words leave no doubt: one run, one phase, no range or list. */
export function phaseInWords(card: Card): number | undefined {
  const words = `${card.title} ${card.next_action ?? ''}`;
  if (runsInWords(card).length !== 1 || /\bphases\b|\bphase \d+\s*([-–,/&+]|and|or|to)\s*\d/i.test(words)) return undefined;
  const named = new Set([...words.matchAll(/\bphase (\d+)\b/gi)].map((m) => Number(m[1])));
  const [phase] = named;
  return named.size === 1 && phase >= 1 && phase <= 8 ? phase : undefined;
}

export interface Deps {
  now: number;
  find: FindRuns;
  /** ACE's open cards, whole. */
  cards(): Card[];
  card(ref: string): Card | null;
  patch(card: Card, fields: Obj): Promise<void>;
  /** The run's page in ace-web. */
  page(run: string): string;
  print(line: string): void;
}

export const USAGE = `ace-waiting-cards: board cards that wait for a run.

  bin/ace-waiting-cards                       # list them (writes nothing)
  bin/ace-waiting-cards --ready               # and make a card whose wait is over ready to start (never one in progress)
  bin/ace-waiting-cards --check               # exit 1 when there is a card to start
  bin/ace-waiting-cards wait CON-1 <ws>/<opp>/<run-id> [--phase 7]   # record what a card waits for (replaces an earlier run)
  bin/ace-waiting-cards wait CON-1 --none     # it waits for no run any more

Exit 2: something could not be read or written, so the answer is not complete.
It never writes to a run and never messages anybody.`;

/** The one run record a wait names. Throws the reason when there is not exactly one. */
async function stateOfRun(run: string, find: FindRuns): Promise<Obj> {
  const [workspace, opp, runId] = run.split('/');
  const { records, complete } = await find(runId);
  const found = records.filter((r) => r.opp === opp).map((r) => readState(r));
  // A record from before runs named their workspace says nothing against it.
  const here = found.filter((s) => !s.workspace || s.workspace === workspace);
  if (here.length === 1) return here[0];
  if (here.length) throw new Error(`${here.length} runs have that name`);
  throw new Error(complete ? 'there is no such run on Drive' : 'Drive searched only in part and did not find it');
}

function readState(record: RunRecord): Obj {
  const state = parse(record.text);
  if (!isObj(state) || (state.phases !== undefined && !isObj(state.phases))) throw new Error('its run_state.yaml is not readable');
  return state;
}

const reason = (e: unknown) => (e as Error).message.split('\n')[0];

async function record(args: string[], deps: Deps): Promise<number> {
  const { print } = deps;
  const phaseAt = args.indexOf('--phase');
  const phaseText = phaseAt < 0 ? undefined : args[phaseAt + 1];
  const [ref, run, ...rest] = args.filter((a, i) => phaseAt < 0 || (i !== phaseAt && i !== phaseAt + 1));
  const none = run === '--none';
  const phase = phaseText === undefined ? undefined : phaseNumber(phaseText);
  if (!ref || ref.startsWith('-') || !run || rest.length || (none ? phaseAt >= 0 : !RUN.test(run)) || (phaseAt >= 0 && !phase)) {
    print('Usage: bin/ace-waiting-cards wait <card> <workspace>/<opp>/<run-id> [--phase 1..8], or wait <card> --none');
    return 2;
  }
  const wait: RunWait = { run, ...(phase ? { phase } : {}) };
  const text = formatWait(wait);
  try {
    // The card is read after the run, which takes a while: its links are written back whole.
    const now = none ? null : judgeWait(await stateOfRun(run, deps.find), wait.phase, deps.now);
    const card = deps.card(ref);
    if (!card) throw new Error(`no card ${ref} on ACE's board`);
    if (CLOSED.includes(card.status)) throw new Error(`${ref} is ${card.status}`);
    const rest = (card.links ?? []).map((l) => (parseWait(l.waiting_on) ? { ...l, waiting_on: '' } : l));
    if (!now) {
      await deps.patch(card, { links: rest });
      print(`${card.key} waits for no run.`);
      return 0;
    }
    if (text.length > WAITING_ON_MAX) throw new Error(`"${text}" is longer than the board takes (${WAITING_ON_MAX})`);
    if (now.state === 'over') {
      print(`Nothing to wait for: ${now.why}. ${card.key} was not changed; start it.`);
      return 1;
    }
    const url = deps.page(run);
    const at = rest.findIndex((l) => l.url.includes(`/${run.split('/').slice(1).join('/runs/')}`) && !l.waiting_on && l.kind !== 'decision');
    if (at >= 0) rest[at] = { ...rest[at], waiting_on: text };
    else rest.push({ label: 'Waits for this run', url, kind: '', waiting_on: text });
    await deps.patch(card, { links: rest });
    const back = deps.card(ref);
    if (!back || !waitsOf(back).some((w) => formatWait(w) === text)) throw new Error('the wait is not on the card after it was written');
    print(`${card.key} waits for ${text}. Now: ${now.why}.`);
    if (now.state === 'stuck') print('That will not come by itself: see to the run first.');
    if (back.status === 'in_progress') print(`${card.key} is in progress, so it will be listed but not made ready. If nobody works on it, set it to todo or backlog.`);
    return 0;
  } catch (e) {
    print(`Nothing was recorded for ${ref}: ${reason(e)}`);
    return 2;
  }
}

export async function main(args: string[], deps: Deps): Promise<number> {
  const { now, print } = deps;
  if (args.includes('--help') || args.includes('-h')) {
    print(USAGE);
    return 0;
  }
  if (args[0] === 'wait') return record(args.slice(1), deps);
  const unknown = args.filter((a) => a !== '--ready' && a !== '--check');
  if (unknown.length) {
    print(`Unknown: ${unknown.join(' ')}\n\n${USAGE}`);
    return 2;
  }

  let cards: Card[];
  try {
    cards = deps.cards().filter((c) => !CLOSED.includes(c.status));
  } catch (e) {
    print(`Could not read ACE's board, so nothing is known about waiting cards: ${reason(e)}`);
    return 2;
  }

  const problems: string[] = [];
  const over: string[] = [];
  const held: string[] = [];
  const started: string[] = [];
  const changed: string[] = [];
  const waiting: string[] = [];
  const stuck: string[] = [];
  const worded: string[] = [];
  const line = (c: Card, what: string) => `  ${c.key} ${c.title.slice(0, 90)}\n    ${what}`;

  for (const card of cards) {
    const waits = waitsOf(card);
    if (waits.length) {
      try {
        const judged: Judged[] = [];
        for (const w of waits) {
          judged.push(judgeWait(await stateOfRun(w.run, deps.find).catch((e) => { throw new Error(`${w.run}: ${reason(e)}`); }), w.phase, now));
        }
        const what = waits.map((w, i) => `${formatWait(w)}: ${judged[i].why}`).join('; ');
        if (judged.every((j) => j.state === 'over')) {
          // Read again: the run records took a while to read, and somebody may have taken the card.
          const fresh = args.includes('--ready') ? deps.card(card.key) : card;
          if (!fresh || CLOSED.includes(fresh.status) || !sameWaits(fresh, card)) {
            changed.push(line(card, what));
            continue;
          }
          if (fresh.status === 'in_progress') {
            started.push(line(fresh, what));
            continue;
          }
          if (args.includes('--ready')) await deps.patch(fresh, endWait(fresh, judged.map((j) => j.why), now));
          (needsAPerson(fresh) ? held : over).push(line(fresh, what));
        } else (judged.some((j) => j.state === 'stuck') ? stuck : waiting).push(line(card, what));
      } catch (e) {
        problems.push(`${card.key}: ${reason(e)}`);
      }
      continue;
    }
    // Somebody was asked: the card waits for them, whatever run it names.
    if (card.ask_open) continue;
    for (const runId of runsInWords(card)) {
      let said = 'its run was not found';
      try {
        const { records } = await deps.find(runId);
        if (records.length === 1) {
          const state = readState(records[0]);
          const run = [state.workspace, records[0].opp, runId].filter(Boolean).join('/');
          const phase = phaseInWords(card);
          const named = phase && judgeWait(state, phase, now);
          said = named && named.state === 'over'
            ? `${run}: the phase its words name is there: ${named.why}`
            : `${run}: ${judgeWait(state, undefined, now).why}`;
        } else if (records.length) said = `${records.length} runs are called ${runId}`;
      } catch (e) {
        said = `its run could not be read: ${reason(e)}`;
      }
      worded.push(line(card, said));
    }
  }

  const show = (title: string, lines: string[]) => lines.length && print([title, ...lines].join('\n'));
  show(args.includes('--ready') ? 'Ready now, because what they waited for is there. Start them in this turn:' : 'Their wait is over (--ready makes them ready):', over);
  show('Their run is there, but they still wait for a person:', held);
  show('Already started, so left as they are. Their run is there; whoever has the card can go on (wait <card> --none ends the wait):', started);
  show('Closed or changed by somebody else during this check, so left as they are:', changed);
  show('Their run will not get there by itself. See to the run, or change what the card waits for:', stuck);
  show('Still waiting:', waiting);
  show('Name a run only in words, so nothing watches them. If one waits for its run, record it (bin/ace-waiting-cards wait):', worded);
  if (problems.length) print(['Could not be checked, so nothing is known about them:', ...problems.map((p) => `  ${p}`)].join('\n'));
  if (![over, held, started, changed, stuck, waiting, worded, problems].some((l) => l.length)) print('No card waits for a run.');
  return problems.length ? 2 : args.includes('--check') && over.length ? 1 : 0;
}
