/**
 * The pure half of the Edesia demo reset: which opportunities are the demo's,
 * what budget to ask for, the answers each form gets, which photo goes on which
 * question, and the checklist it prints. No I/O here; `test/scripts/edesia-demo.test.ts`
 * pins it.
 */
import { planOpportunityBudget } from '../../lib/opportunity-seats.js';
import { choiceByLabel, type AnswerRule, type Question } from './forms.js';
import { CONNECT, HOSPITAL, type Baby, type Family, type Visit } from './config.js';

// ---------------------------------------------------------------- opportunities

export interface OppRow {
  id: string;
  name: string;
  active?: boolean;
  program_name?: string;
}

const STAMPED_NAME = new RegExp(`^\\d{8}-\\d{4} · ${escapeRe(CONNECT.oppDisplayName)}$`, 'u');

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * An opportunity an earlier reset made: renamed to the demo name, or still
 * carrying the run-id name Connect needs at create (a reset that died before
 * the rename). Never the live opportunity, whatever its name.
 */
export function isDemoOpportunity(row: OppRow): boolean {
  if (row.id === CONNECT.liveOpportunityId) return false;
  if (row.program_name && row.program_name !== CONNECT.programName) return false;
  return row.name === CONNECT.oppName || STAMPED_NAME.test(row.name);
}

/** `YYYYMMDD-HHMM` in UTC: the run id Connect's test-opportunity names lead with. */
export function runStamp(now: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${now.getUTCFullYear()}${p(now.getUTCMonth() + 1)}${p(now.getUTCDate())}-${p(now.getUTCHours())}${p(now.getUTCMinutes())}`;
}

export function createName(stamp: string): string {
  return `${stamp} · ${CONNECT.oppDisplayName}`;
}

/** The opportunity's total_budget: every seat's full payment-unit reservation. */
export function opportunityBudget(): number {
  return planOpportunityBudget({ paymentUnits: [...CONNECT.paymentUnits], testLogins: CONNECT.seats }).total_budget;
}

/**
 * The program budget the create needs: Connect refuses an opportunity whose
 * budget does not fit in `program.budget − Σ(other opportunities)`, and every
 * earlier demo opportunity (inactive or not) still counts. Never lowers it.
 */
export function programBudgetNeeded(args: { programBudget: number; sigmaOtherOpps: number; newOppBudget: number }): number | null {
  const need = args.sigmaOtherOpps + args.newOppBudget;
  return need > args.programBudget ? need : null;
}

/** The demo opportunity's start: a month back (so the story's first visits fit), inside the program. */
export function oppStartDate(programStart: string, now: Date): string {
  const back = isoDaysAgo(35, now);
  return back < programStart ? programStart : back;
}

export function isoDaysAgo(days: number, now: Date): string {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - days));
  return d.toISOString().slice(0, 10);
}

// ---------------------------------------------------------------- forms

const pick = (needle: string) => (q: Question) => choiceByLabel(q, needle);

/**
 * The mother's phone for this reset. The Deliver app refuses a baby whose name
 * and mother's phone match a baby already registered — closed cases included —
 * so each reset keeps the persona's prefix and ends the number with the
 * reset's day and time (DDHHMM).
 */
export function resetPhone(base: string, stamp: string): string {
  const ddhhmm = stamp.slice(6, 8) + stamp.slice(9, 13);
  return base.slice(0, base.length - ddhhmm.length) + ddhhmm;
}

/** "Register a New Family". Kano is not on the form's list, so it goes in as "Other". */
export function familyRules(f: Family, stamp: string): AnswerRule[] {
  return [
    { match: "Mother's Name", answer: f.mother },
    { match: "Mother's Phone Number", answer: resetPhone(f.phone, stamp) },
    { match: "Mother's Age", answer: f.age },
    { match: 'Select the country', answer: pick('NIGERIA') },
    { match: 'Select First-level', answer: pick('OTHER') },
    { match: 'other first-level value', answer: 'Kano' },
    { match: 'other second-level value', answer: f.lga },
    { match: 'Enter Village Name', answer: f.village, always: true },
    { match: 'How many babies were born', answer: pick('Single') },
    { match: 'register the baby now', answer: pick('Yes, continue') },
  ];
}

/**
 * "Register a Baby", for a baby born `daysOld` days before `now`, registered
 * `registeredDaysAgo` days before `now` and discharged the day before that.
 */
export function babyRules(b: Baby, now: Date, registeredDaysAgo = 1): AnswerRule[] {
  return [
    { match: 'with the family right now', answer: pick('Yes') },
    { match: 'Is the baby alive', answer: pick('Yes') },
    { match: 'willing to participate', answer: pick('Yes') },
    { match: 'Where is the registration taking place', answer: pick('Home') },
    { match: 'Where did the birth of baby took place', answer: pick('Hospital') },
    { match: 'Hospital from where the baby was discharged', answer: pick(HOSPITAL) },
    { match: 'Hospital discharge date', answer: isoDaysAgo(registeredDaysAgo + 1, now) },
    { match: "Baby's Name", answer: b.name },
    { match: "Baby's Date of Birth", answer: isoDaysAgo(b.daysOld, now) },
    { match: 'last menstrual period (LMP) date known', answer: pick('No') },
    { match: 'Gestational Age', answer: b.gestationWeeks },
    { match: "Baby's weight at birth", answer: b.birthWeight },
    { match: "Baby's weight at registration", answer: b.regWeight },
    { match: "Baby's Gender", answer: pick(b.gender) },
    { match: 'Number of successful feeds', answer: 9, always: true },
    { match: 'immunization', answer: [1], always: true },
    { match: 'dangerous health issue right now', answer: pick('No') },
    { match: 'Kangaroo Care wrap provided', answer: pick('Yes') },
    { match: 'Click on OK button', answer: [1] },
  ];
}

/** "Home Visits": weight, length, positioning, Plumpy'Mum, keep visiting. */
export function visitRules(v: Visit): AnswerRule[] {
  return [
    { match: 'dangerous health issue right now', answer: pick('No'), always: true },
    { match: 'Weight of the baby', answer: v.weight, always: true },
    { match: 'Length of the baby', answer: v.length, always: true },
    { match: 'Baby position', answer: [1, 2, 3, 4, 5], always: true },
    { match: 'sachets did the mother eat', answer: v.eaten ?? 0 },
    { match: "give the mother Plumpy'Mum sachets today", answer: pick(v.given > 0 ? 'Yes' : 'No') },
    { match: 'How many sachets did you give', answer: v.given },
    { match: 'Is Kangaroo Care ending', answer: pick('No, keep visiting') },
  ];
}

// ---------------------------------------------------------------- photos

/** The committed photo (under `photos/`) for an image question, or null to leave it empty. */
export function photoFor(label: string, weight?: number): string | null {
  const l = label.toLowerCase();
  if (l.includes('picture of weight')) return weight ? `scale-${weight}.jpg` : null;
  if (l.includes('wrapper')) return 'plumpy-wrappers.jpg';
  if (l.includes('wrap')) return 'kc-wrap.jpg';
  if (l.includes('sachets')) return 'plumpy-sachets.jpg';
  if (l.includes('consent')) return 'consent-form.jpg';
  if (l.includes('equipment')) return 'equipment.jpg';
  if (l.includes('house')) return 'house.jpg';
  return null;
}

/** Every weight a scale photo is needed for (the committed set must cover them all). */
export function weightsNeedingPhotos(families: Family[]): number[] {
  const out = new Set<number>();
  for (const f of families) {
    out.add(f.baby.regWeight);
    for (const v of f.baby.visits) out.add(v.weight);
  }
  return [...out].sort((a, b) => a - b);
}

/** GPS for a form submit: the house, nudged a few metres per visit so points don't stack. */
export function gpsFor(f: Family, visitIndex: number): string {
  const jitter = (visitIndex % 5) * 0.00003;
  return `${(f.gps[0] + jitter).toFixed(6)} ${(f.gps[1] - jitter).toFixed(6)} 480 8`;
}

// ---------------------------------------------------------------- checklist

export interface WorkerStatus {
  persona: string;
  worker: string;
  expected: string;
  observed: string;
  ok: boolean;
}

export interface Checklist {
  opportunity: { id: string; int_id?: number; name: string; connectUrl: string; holdingUrl: string; active: boolean };
  connectWebUrl: string;
  workers: WorkerStatus[];
  zainab: { familyCaseId?: string; babyCaseId?: string; visits: number; expectedVisits: number; ok: boolean };
  messages: Array<{ worker: string; channel: string; count: number; cards: number; ok: boolean; note?: string }>;
  notes: string[];
}

export function checklistOk(c: Checklist): boolean {
  return c.opportunity.active && c.workers.every((w) => w.ok) && c.zainab.ok && c.messages.every((m) => m.ok);
}

export function formatChecklist(c: Checklist): string {
  const mark = (ok: boolean) => (ok ? '[x]' : '[ ]');
  const lines: string[] = [];
  lines.push(`${mark(c.opportunity.active)} Opportunity ${c.opportunity.int_id ?? ''} ${c.opportunity.id} "${c.opportunity.name}" (${c.opportunity.active ? 'active' : 'NOT active'})`);
  lines.push(`    Halima's view (holding org): ${c.opportunity.holdingUrl}`);
  lines.push(`    Program manager view:        ${c.opportunity.connectUrl}`);
  lines.push(`    connect-web:                 ${c.connectWebUrl}`);
  for (const w of c.workers) lines.push(`${mark(w.ok)} ${w.persona} = ${w.worker}: ${w.observed}${w.ok ? '' : ` (expected ${w.expected})`}`);
  const z = c.zainab;
  lines.push(`${mark(z.ok)} Zainab Musa family case ${z.familyCaseId ?? '?'} · baby Aminu case ${z.babyCaseId ?? '?'} · ${z.visits}/${z.expectedVisits} home visits`);
  for (const m of c.messages) lines.push(`${mark(m.ok)} Messages ${m.worker} · "${m.channel}": ${m.count} message(s), ${m.cards} card(s)${m.note ? ` — ${m.note}` : ''}`);
  for (const n of c.notes) lines.push(`    note: ${n}`);
  lines.push(checklistOk(c) ? 'RESULT: GREEN' : 'RESULT: NOT GREEN');
  return lines.join('\n');
}

// ---------------------------------------------------------------- messages already on the phone

export interface ChannelMessage {
  /** `in` = to the worker (program, flow or agent), `out` = the worker wrote it. */
  direction: string;
  text?: string;
}

export interface SeedOnPhone {
  playbook: string;
  /** The playbook's opening; `{program}` stands for the program's name. */
  opening: string;
  /** The worker answers the opening (and the agent answers back). */
  reply?: boolean;
}

/** Does `text` read as this opening (any program name in place of `{program}`)? */
export function isOpening(text: string | undefined, opening: string): boolean {
  if (!text) return false;
  const re = new RegExp(`^${opening.split('{program}').map(escapeRe).join('[\\s\\S]*?')}$`, 'u');
  return re.test(text.trim());
}

/**
 * How many of a worker's seeds (in order) the phone already shows as ONE
 * coherent run, so a reset sends only the rest instead of piling a second copy
 * under the first (PersonalID keeps every message).
 *
 * Reading the channel oldest → newest, each run starts at the latest copy of
 * the first seed. A seed counts once its opening is there in order, and:
 * - with `reply`: the worker answered it and something came back after that;
 * - without: nobody wrote after it (an unanswered offer or notice). A worker
 *   who answered the job offer gets a fresh one rather than a dangling thread.
 * Messages after the run (e.g. the presenter's live question) do not undo it.
 */
export function seedsAlreadyShown(seeds: SeedOnPhone[], messages: ChannelMessage[]): number {
  const opens = (i: number, k: number) => messages[i].direction === 'in' && isOpening(messages[i].text, seeds[k].opening);
  let start = -1;
  for (let i = 0; i < messages.length; i++) if (seeds.length && opens(i, 0)) start = i;
  if (start < 0) return 0;
  let pos = start;
  for (let k = 0; k < seeds.length; k++) {
    let at = -1;
    for (let i = pos; i < messages.length; i++) if (opens(i, k)) { at = i; break; }
    if (at < 0) return k;
    let end = messages.length;
    if (k + 1 < seeds.length) for (let i = at + 1; i < messages.length; i++) if (opens(i, k + 1)) { end = i; break; }
    const after = messages.slice(at + 1, end);
    if (seeds[k].reply) {
      const answered = after.findIndex((m) => m.direction === 'out');
      if (answered < 0 || !after.slice(answered + 1).some((m) => m.direction === 'in')) return k;
    } else if (after.some((m) => m.direction === 'out')) {
      return k;
    }
    pos = at + 1;
  }
  return seeds.length;
}
