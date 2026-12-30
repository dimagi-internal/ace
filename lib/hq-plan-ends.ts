/**
 * CommCare HQ plans that are about to end (dimagi-internal/ace#3835).
 *
 * When a plan ends with nothing queued, HQ pauses the space: its project pages stop opening, and ACE
 * can no longer build or release there. `bin/ace-hq-plan-ends` reads the plan of every space ACE's
 * live work uses and files one board card for each that ends soon. It only reads HQ.
 *
 * Everything that decides is here, with the I/O passed in; `lib/hq-plan-ends-read.ts` finds the spaces.
 */
import { createHash } from 'node:crypto';

import type { SubscriptionInfo } from '../mcp/connect/backends/commcare.js';
import { aceBoardCli } from './ace-board-cli.js';

export const WARN_DAYS = 14;
const DAY = 86_400_000;

export interface Space {
  domain: string;
  /** HQ server: the same name can be a different space on another one. */
  server: string;
  baseUrl: string;
  usedBy: string[];
}
export interface SpaceList {
  spaces: Space[];
  /** Spaces live work uses that ACE does not belong to, so their plan cannot be read. */
  unreachable: { space: string; why: string }[];
  /** What kept this list from being complete. */
  problems: string[];
}

/** Waits so long and no longer: a server that never answers must not take the whole answer with it. */
export async function within<T>(ms: number, work: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(`no answer within ${Math.round(ms / 1000)}s`)), ms); });
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}

/** What a plan's page says. `end` is a UTC day in ms. */
export type PlanVerdict =
  | { kind: 'open' }
  | { kind: 'later' | 'renewed' | 'paused'; end: number; next?: string }
  | { kind: 'ending'; end: number; days: number; note?: string; over?: boolean };

export interface EndingPlan {
  space: Space;
  /** YYYY-MM-DD, the day HQ stops the plan. */
  ends: string;
  days: number;
  plan: string;
  note?: string;
  /** HQ has paused the space already. */
  over?: boolean;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const iso = (day: number) => new Date(day).toISOString().slice(0, 10);

/** HQ's `USER_DATE_FORMAT`, "Mar 10, 2026". Null for anything else. */
function hqDay(v: string | null): number | null {
  const m = /^([A-Z][a-z]{2}) (\d{1,2}), (\d{4})$/.exec(v ?? '');
  const month = m ? MONTHS.findIndex((name) => name.startsWith(m[1])) : -1;
  if (!m || month < 0) return null;
  const day = Date.UTC(Number(m[3]), month, Number(m[2]));
  return new Date(day).getUTCDate() === Number(m[2]) ? day : null;
}

const EDITIONS = ['free', 'standard', 'pro', 'advanced', 'enterprise'];
/** Where a plan's name puts it in `EDITIONS`; -1 when it names none, or more than one. */
function sizeOf(name: string): number {
  const named = EDITIONS.filter((e) => new RegExp(`\\b${e}\\b(?! bono)`, 'i').test(name));
  return named.length === 1 ? EDITIONS.indexOf(named[0]) : -1;
}

/** Throws when the page does not say enough: that plan is unknown, never fine. */
export function judgePlan(plan: SubscriptionInfo, now: number): PlanVerdict {
  const today = Math.floor(now / DAY) * DAY;
  if (plan.is_paused || /^paused$/i.test(plan.edition)) {
    // HQ starts the pause on the day the plan before it ended.
    const end = hqDay(plan.date_start);
    if (end === null) throw new Error('the space is paused, and HQ does not say since when');
    const days = Math.round((end - today) / DAY);
    return days >= -WARN_DAYS ? { kind: 'ending', end, days, over: true, note: 'HQ has paused the space.' } : { kind: 'paused', end };
  }
  if (plan.no_end_date) return { kind: 'open' };
  const end = hqDay(plan.date_end);
  if (end === null) throw new Error(`HQ gives no end date that can be read (${JSON.stringify(plan.date_end)})`);
  const days = Math.round((end - today) / DAY);
  // One apart is midnight passing between HQ's clock and this one.
  if (plan.days_left !== null && Math.abs(plan.days_left - days) > 1) {
    throw new Error(`HQ's end date ${iso(end)} does not agree with its ${plan.days_left} days left`);
  }
  if (days > WARN_DAYS) return { kind: 'later', end };

  const next = plan.next_subscription;
  if (!next) throw new Error(`it ends ${iso(end)}, and HQ does not say whether another plan follows`);
  if (!next.exists) {
    return { kind: 'ending', end, days, note: plan.is_auto_renew ? 'Auto-renew is on, but HQ has queued no next plan.' : undefined };
  }
  const starts = hqDay(next.date_start);
  if (next.is_paused === null || starts === null) {
    throw new Error(`it ends ${iso(end)}, and HQ does not say enough about the plan that follows`);
  }
  if (next.is_paused) return { kind: 'ending', end, days, note: 'What follows it is a pause.' };
  // HQ carries on only into a plan that starts the same day (accounting/tasks.py `_deactivate_subscription`).
  if (starts !== end) return { kind: 'ending', end, days, note: `The next plan starts ${iso(starts)}, so HQ pauses the space first.` };
  const renewed = { kind: 'renewed', end, next: next.name ?? undefined } as const;
  if (next.name === plan.name) return renewed;
  // HQ gives the next plan's name and not its edition, and a scheduled downgrade is queued here too.
  const [size, had] = [sizeOf(next.name ?? ''), sizeOf(plan.edition)];
  if (size < 0 || had < 0) throw new Error(`it ends ${iso(end)}, and ${JSON.stringify(next.name)} follows, which may be a smaller plan`);
  if (size < had) return { kind: 'ending', end, days, note: `A smaller plan follows it: ${next.name}.` };
  return renewed;
}

const label = (s: Space) => (s.server === 'us' ? s.domain : `${s.domain} (${s.server})`);
const planUrl = (s: Space) => `${s.baseUrl}/a/${encodeURIComponent(s.domain)}/settings/project/subscription/`;

export interface CardState {
  key?: string;
  closed: boolean;
}
export interface PlanBoard {
  /** The card that covers each plan, or undefined. Writes nothing. */
  look(plan: EndingPlan): CardState | undefined;
  /** The same, made when there is none. */
  file(plan: EndingPlan): CardState;
}

const CLOSED = ['done', 'declined'];

/** One card per server, space and end date: canopy keys a card by its ext_id, so a repeat cannot make a second. */
const cardId = ({ space, ends }: EndingPlan) =>
  `hq-plan-${createHash('sha256').update([space.server, space.domain, ends].join('|')).digest('hex').slice(0, 16)}`;

/** Somebody's own open card about this space's plan and this end date. */
function speaksOf(card: Record<string, any>, { space, ends }: EndingPlan): boolean {
  // A closed one is often about the end before this one.
  if (/^hq-plan-[0-9a-f]{16}$/.test(card.ext_id ?? '') || CLOSED.includes(card.status)) return false;
  const title = String(card.title ?? '');
  const name = space.domain.replace(/[^\w-]/g, '\\$&');
  if (!/\b(plans?|subscriptions?)\b/i.test(title) || !/\b(end(s|ed|ing)?|expir\w*|renew\w*)\b/i.test(title)) return false;
  if (!new RegExp(`(^|[^\\w.-])${name}(?![\\w-]|\\.\\w)`, 'i').test(title)) return false;
  const all = JSON.stringify([card.ext_id, title, card.next_action, card.notes, card.links]);
  const hosts = [...all.matchAll(new RegExp(`https?://([\\w.-]+)/a/${name}/`, 'gi'))].map((m) => m[1]);
  // Without a link it is about the server it names, else the main one.
  const named = /\b(eu|india)\b/i.exec(title.replace(new RegExp(name, 'gi'), ''))?.[1].toLowerCase() ?? 'us';
  if (hosts.length ? !hosts.includes(new URL(space.baseUrl).host) : space.server !== named) return false;
  const [y, m, d] = ends.split('-').map(Number);
  const month = `${MONTHS[m - 1].slice(0, 3)}(?:${MONTHS[m - 1].slice(3)})?`;
  // People leave the year out. A year that is there must be this one.
  const year = `(?!\\d|(?:,? (?!${y})\\d{4}))`;
  return new RegExp(`${ends}|${ends.replace(/-/g, '')}|\\b${month} 0?${d}(?:st|nd|rd|th)?${year}|\\b0?${d}(?:st|nd|rd|th)? ${month}\\b${year}`, 'i')
    // Not in its notes: a card about last year's end may well say when the plan ends now.
    .test([card.ext_id, title, card.due].join(' '));
}

export function canopyPlanBoard(canopy: string): PlanBoard {
  const { call, read } = aceBoardCli(canopy);
  const stateOf = (card: Record<string, any>): CardState => ({ key: card.key, closed: CLOSED.includes(card.status) });
  let all: Record<string, any>[] | undefined;
  const find = (plan: EndingPlan) => {
    const own = read(cardId(plan));
    if (own) return own;
    all ??= JSON.parse(call('tasks', '--full')) as Record<string, any>[];
    return all.find((card) => speaksOf(card, plan));
  };
  const look = (plan: EndingPlan) => {
    const card = find(plan);
    return card && stateOf(card);
  };
  return {
    look,
    file(plan) {
      const known = look(plan);
      if (known) return known;
      const { space, ends, over } = plan;
      call('add', '--ext-id', cardId(plan), '--status', 'todo', '--assigned', 'ace', '--due', ends,
        '--title', `HQ plan of ${label(space)} ${over ? 'ended' : 'ends'} ${ends}`.slice(0, 300),
        '--next-action', over
          ? 'HQ has paused this space: get an HQ superuser to put it back on a plan, then read the plan again and close this card.'
          : `Get an HQ superuser to extend this plan or queue the next one before ${ends}, then read the plan again and close this card.`,
        '--links', `Current plan|${planUrl(space)},Superuser page|${planUrl(space).replace('/subscription/', '/internal_subscription_management/')}`,
        '--notes', [
          over
            ? `Project space ${space.domain} on ${space.baseUrl} has been paused since ${ends}, when its plan ended.`
            : `The plan "${plan.plan}" of project space ${space.domain} on ${space.baseUrl} ends ${ends}. ${plan.note ?? 'No next plan is queued.'} HQ stops it early that day.`,
          'A paused space does not open its project pages, and ACE cannot build or release apps there.',
          `Used by: ${space.usedBy.slice(0, 10).join('; ')}${space.usedBy.length > 10 ? `; and ${space.usedBy.length - 10} more` : ''}.`,
          'Filed by bin/ace-hq-plan-ends. ACE cannot change a plan itself.',
        ].join('\n'));
      // Read back, so a card is reported only when the board has it.
      const filed = read(cardId(plan));
      if (!filed) throw new Error('the card is not on the board after it was filed');
      return stateOf(filed);
    },
  };
}

export interface Deps {
  now: number;
  spaces(): Promise<SpaceList>;
  /** Throws when the plan cannot be read. */
  readPlan(space: Space): Promise<SubscriptionInfo>;
  board: PlanBoard;
  /** The longest to wait for one plan, in ms. */
  patience?: number;
  print(line: string): void;
}

const FLAGS = ['--file', '--check', '--json', '--help', '-h'];
export const USAGE = `ace-hq-plan-ends: CommCare HQ plans that end within ${WARN_DAYS} days, in the spaces ACE's live work uses.

  bin/ace-hq-plan-ends           # list them (writes nothing)
  bin/ace-hq-plan-ends --file    # and make one board card for each that has none
  bin/ace-hq-plan-ends --check   # exit 3 while one is ending
  bin/ace-hq-plan-ends --json

Exit 2: a plan, the list of spaces or the board could not be read, so the answer is not complete;
plans listed as ending still are. Any other code but 0 and 3 is a crash: nothing is known.
It changes nothing on HQ and messages nobody.`;

export async function main(args: string[], deps: Deps): Promise<number> {
  const { now, print } = deps;
  const wrong = args.filter((a) => !FLAGS.includes(a));
  if (wrong.length || args.includes('--help') || args.includes('-h')) {
    print(wrong.length ? `Unknown: ${wrong.join(' ')}\n\n${USAGE}` : USAGE);
    return wrong.length ? 2 : 0;
  }
  let list: SpaceList;
  try {
    list = await deps.spaces();
  } catch (e) {
    print(`Could not find out which project spaces are in use, so nothing is known about their plans: ${(e as Error).message}`);
    return 2;
  }
  const problems = [...list.problems];
  if (!list.spaces.length) problems.push('No project space was found to read.');

  const unknown = list.unreachable.map((u) => ({ ...u }));
  const ending: EndingPlan[] = [];
  const others: Record<'later' | 'renewed' | 'paused', { space: string; date: string; next?: string }[]> = { later: [], renewed: [], paused: [] };
  let read = 0;
  await Promise.all(list.spaces.map(async (space) => {
    try {
      const plan = await within(deps.patience ?? 60_000, deps.readPlan(space));
      const verdict = judgePlan(plan, now);
      read += 1;
      if (verdict.kind === 'ending') {
        ending.push({ space, ends: iso(verdict.end), days: verdict.days, plan: plan.name || plan.edition, note: verdict.note, over: verdict.over });
      } else if (verdict.kind !== 'open') {
        others[verdict.kind].push({ space: label(space), date: iso(verdict.end), next: 'next' in verdict ? verdict.next : undefined });
      }
    } catch (e) {
      unknown.push({ space: label(space), why: (e as Error).message.split('\n')[0] });
    }
  }));
  ending.sort((a, b) => a.days - b.days || label(a.space).localeCompare(label(b.space)));
  unknown.sort((a, b) => a.space.localeCompare(b.space));

  const cards = new Map<EndingPlan, CardState | undefined>();
  if (args.includes('--file') || args.includes('--check')) {
    for (const plan of ending) {
      try {
        cards.set(plan, args.includes('--file') ? deps.board.file(plan) : deps.board.look(plan));
      } catch (e) {
        problems.push(`${label(plan.space)}: its board card could not be ${args.includes('--file') ? 'filed' : 'read'}: ${(e as Error).message}`);
      }
    }
  }

  const total = list.spaces.length + list.unreachable.length;
  // Not 1: that is what node answers for any crash.
  const code = problems.length || unknown.length ? 2 : args.includes('--check') && ending.length ? 3 : 0;
  if (args.includes('--json')) {
    print(JSON.stringify({
      spaces: total, read,
      ending: ending.map((p) => ({ space: label(p.space), ends: p.ends, days: p.days, plan: p.plan, note: p.note, card: cards.get(p)?.key })),
      ...others, unknown, problems,
    }, null, 2));
    return code;
  }
  print(`Read ${read} of ${total} project space plans. ${ending.length} ${ending.length === 1 ? 'ends' : 'end'} within ${WARN_DAYS} days; ${unknown.length} unknown.`);
  for (const plan of ending) {
    const card = cards.get(plan);
    print(`  ${label(plan.space)}: ${plan.days < 0 || plan.over ? 'ended' : 'ends'} ${plan.ends} (${plan.plan}). ${plan.note ?? 'No next plan is queued.'}${card ? ` Card ${card.key}${card.closed ? ', closed, but the plan still ends' : ''}.` : ''}`);
  }
  if (unknown.length) print('Could not be read, so unknown whether they are ending:');
  for (const u of unknown) print(`  ${u.space}: ${u.why}`);
  for (const r of others.renewed) print(`${r.space}: renewed, ${r.next} starts ${r.date}.`);
  for (const p of others.paused) print(`${p.space}: paused since ${p.date}.`);
  for (const l of others.later) print(`${l.space}: ends ${l.date}, not soon.`);
  for (const p of problems) print(p);
  return code;
}
