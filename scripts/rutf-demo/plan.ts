/**
 * The pure half of the RUTF demo reset: the answers each RUTF form gets, which
 * drawn photo goes on which photo question, and the final assessment's answer
 * key. No I/O; test/scripts/rutf-demo.test.ts pins it.
 *
 * The labels matched here are the live RUTF app's (copied, unchanged).
 */
import { choiceByLabel, plainLabel, type AnswerRule, type Question } from '../edesia-demo/forms.js';
import { isoDaysAgo } from './setup.js';
import { WEEKLY_SACHETS, type Child, type Family, type Visit } from './config.js';

const pick = (needle: string | RegExp) => (q: Question) => choiceByLabel(q, needle);
const all = (q: Question) => (q.choices ?? []).map((c) => c.value);
const ok = (match: string | RegExp): AnswerRule => ({ match, answer: (q: Question) => q.choices?.[0]?.value });

/** A day `days` after `now`, ISO. Formplayer's clock is today; backdate.ts moves it with the visit. */
export function isoDaysAhead(days: number, now: Date): string {
  return isoDaysAgo(-days, now);
}

/** The family's phone for this reset: 11 digits, ending in the reset's DDHHMM so the duplicate check never fires. */
export function resetPhone(base: string, now: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  const tail = `${p(now.getUTCDate())}${p(now.getUTCHours())}${p(now.getUTCMinutes())}`;
  return base.slice(0, 11 - tail.length) + tail;
}

/** Answer the n-th distinct "First Name"/"Last Name" question seen with the n-th value. */
function inOrder(values: string[]): (q: Question) => string {
  const seen: string[] = [];
  return (q) => {
    let i = seen.indexOf(q.ix);
    if (i < 0) { seen.push(q.ix); i = seen.length - 1; }
    return values[Math.min(i, values.length - 1)];
  };
}

/** The dispensing question must equal the form's own count ("Give *14* RUTF sachets now"). */
export function sachetsShown(q: Question): number {
  const n = /Give\W*(\d+)\W*RUTF sachets/.exec(plainLabel(q.label ?? ''))?.[1];
  return n ? Number(n) : WEEKLY_SACHETS;
}

const SCREEN_OKS = [ok('FLW Working Hours'), ok('IMPORTANT NOTE')];

/** "Register a New Family": head = father, one child aged 6–59 months. */
export function familyRules(f: Family, now: Date): AnswerRule[] {
  const c = f.child;
  const dob = isoDaysAgo(Math.round(c.ageMonths * 30.44) + f.registeredDaysAgo, now);
  return [
    ...SCREEN_OKS,
    { match: 'CAREGIVER / PARENT CONSENT', answer: pick('Yes, I consent') },
    { match: 'hotline number', answer: pick('Confirming that I have shared') },
    { match: "currently at the child's home", answer: pick('Yes') },
    { match: /^First Name$/, answer: inOrder([f.headFirst, f.motherFirst]) },
    { match: /^Last Name$/, answer: inOrder([f.headLast, f.motherLast]) },
    { match: 'same as the name of the head of the family', answer: pick('Yes'), always: true },
    { match: 'more than one wife', answer: pick('No') },
    { match: 'FAMILY PHONE NUMBER', answer: resetPhone(f.phone, now) },
    { match: 'whose phone number', answer: pick('Father / Mother') },
    { match: 'How many children in this family', answer: 1 },
    { match: 'ADD CHILD DETAILS', answer: (q: Question) => q.choices?.[0]?.value, always: true },
    { match: "Child's full name", answer: c.name },
    { match: 'exact date of birth', answer: pick('Yes') },
    { match: "Child's date of birth", answer: dob },
    { match: 'Age verification source', answer: pick('Clinic card') },
    { match: 'Gender of child', answer: pick(c.gender === 'male' ? 'Male' : 'Female') },
    { match: 'CONFIRM CHILD INFORMATION', answer: pick('Yes') },
  ];
}

/** Answers both the screening (visit 1) and the weekly visit share: no danger signs, no illness. */
const WELL_CHILD: AnswerRule[] = [
  { match: /unable to drink or breastfeed/, answer: pick('No') },
  { match: /vomiting everything/, answer: pick('No') },
  { match: /convulsing/, answer: pick('No') },
  { match: /unusually sleepy/, answer: pick('No') },
  { match: /any other issue I have not asked/, answer: pick('No') },
  { match: /chest indrawing/, answer: pick('No') },
  { match: /currently have a cough/, answer: pick('No') },
  { match: /currently have diarrh/, answer: pick('No') },
  { match: /temperature/, answer: 36.8 },
  { match: /fever at any point/, answer: pick('No') },
  { match: /severe skin lesions/, answer: pick('No') },
  { match: /beyond FLW scope/, answer: pick('No') },
  { match: /photo capture instructions/, answer: pick('No') },
  { match: /Bilateral pitting oedema/, answer: pick('None') },
  // Not the dispensing question, whose note mentions "the one used during the appetite test".
  { match: /^(?!.*RUTF sachets (in total|now)).*appetite test/is, answer: pick('Yes') },
  { match: /nurse accompanying/, answer: pick('No') },
  { match: /Counseling topics/, answer: all },
  { match: /Vitamin A today/, answer: pick('Refuse') },
  { match: /eligible to receive Deworming/, answer: pick('Refuse') },
  { match: /received Deworming before/, answer: pick('Yes') },
  { match: /last dose of Deworming|last receive a deworming dose/, answer: pick('Less than 6 months') },
  { match: /presumptive amoxicillin/, answer: pick('No') },
  { match: /Why is the next visit more than 9 days/, answer: pick('Public holiday') },
];

/** "Screening" that enrols a child with SAM: MUAC, weight, appetite test, 14 sachets for the week. */
export function screeningRules(c: Child, now: Date, daysAgo: number): AnswerRule[] {
  return [
    ...SCREEN_OKS,
    { match: 'Is this a CHC visit', answer: pick('No') },
    { match: /healthy today/, answer: pick('Yes') },
    { match: "currently at the child's home", answer: pick('Yes') },
    { match: /enrolled in another OTP/, answer: pick('No') },
    ...WELL_CHILD,
    { match: /MUAC \(cm\)/, answer: c.enrol.muac.toFixed(1) },
    { match: /weight in kg/, answer: c.enrol.kg.toFixed(1) },
    { match: /hand 4 ORS sachets/, answer: all },
    { match: /CHILD ENROLLED/, answer: (q: Question) => q.choices?.[0]?.value },
    { match: /Schedule the next visit|Visit must be between/, answer: isoDaysAhead(7, now) },
    { match: /RUTF sachets in total|RUTF sachets now/, answer: sachetsShown },
    { match: /last receive the deworming medicine/, answer: isoDaysAgo(daysAgo + 60, now) },
    ...['instructions on how to deliver zinc', 'instructions to deliver ORS'].map((m) => ({ match: m, answer: pick('No') })),
  ];
}

/** A weekly "Visit Form": child present and better, every sachet accounted for, 14 more given. */
export function visitRules(v: Visit, now: Date, daysAgo: number): AnswerRule[] {
  const empties = v.empties ?? WEEKLY_SACHETS;
  return [
    ...SCREEN_OKS,
    { match: /Who did you find at the home/, answer: pick('Child present with family') },
    { match: /specify the caregivers present/, answer: (q: Question) => [choiceByLabel(q, 'Mother')] },
    { match: /How is .* doing/, answer: pick('Better') },
    { match: /How has the child been since the last visit/, answer: (q: Question) => [choiceByLabel(q, 'No problems')] },
    ...WELL_CHILD,
    { match: /We are giving Deworming/, answer: all },
    { match: /last receive the deworming medicine/, answer: isoDaysAgo(daysAgo + 60, now) },
    { match: /MUAC \(cm\)/, answer: v.muac.toFixed(1) },
    { match: /record the weight \(kg\)/, answer: v.kg },
    { match: /shared, sold, lost, spoiled/, answer: (q: Question) => [choiceByLabel(q, 'None of the above')] },
    { match: /consume the last RUTF sachet/, answer: pick('Yesterday') },
    { match: /problems using RUTF/, answer: (q: Question) => [choiceByLabel(q, 'None of the above')], always: true },
    { match: /Vomiting RUTF can happen/, answer: (q: Question) => q.choices?.[0]?.value },
    { match: /full RUTF sachets remaining/, answer: pick('No') },
    { match: /How many empty sachets/, answer: empties },
    { match: /missing or unaccounted/, answer: WEEKLY_SACHETS - empties },
    { match: /Schedule the next visit/, answer: isoDaysAhead(7, now) },
    { match: /special treatment food/, answer: (q: Question) => q.choices?.[0]?.value },
    { match: /RUTF sachets now|RUTF sachets in total/, answer: sachetsShown },
  ];
}

/** "Stock Management": sachets received from the supervisor today (moved back with the form). */
export function stockRules(sachets: number, now: Date, _daysAgo: number): AnswerRule[] {
  return [
    { match: /sachets received from supervisor/, answer: sachets },
    { match: /Date received/, answer: isoDaysAgo(0, now) },
    { match: /Confirm the RUTF count/, answer: pick('Yes, I confirm') },
  ];
}

// ---------------------------------------------------------------- final assessment

export interface AssessRow {
  question_id: string;
  question_text: string;
  answer: string;
  answer_status: string;
  question_category?: string;
}

/** The right choice for a final-assessment question, from the app's own answer key (`rutf_assess`). */
export function assessmentAnswer(q: Question, key: AssessRow[]): unknown {
  const label = plainLabel(q.label ?? '').toLowerCase();
  const right = key.filter((r) => r.answer_status === '1');
  const forThis = right.filter((r) => label.includes(plainLabel(r.question_text).toLowerCase().slice(0, 60)));
  const pool = (forThis.length ? forThis : right).map((r) => plainLabel(r.answer).toLowerCase());
  const c = (q.choices ?? []).find((ch) => pool.includes(plainLabel(ch.label).toLowerCase()));
  if (!c) throw new Error(`no right answer in the key for "${plainLabel(q.label).slice(0, 120)}"`);
  return c.value;
}

// ---------------------------------------------------------------- photos

/** Photo names, under scripts/edesia-demo/photos/ (the shared uploader's folder). */
export const photoNames = {
  muac: (cm: number) => `rutf-live/muac-${Math.round(cm * 10)}.jpg`,
  scale: (kg: number) => `rutf-live/scale-${Math.round(kg * 100)}.jpg`,
  empty: (n: number) => `rutf-live/empty-${n}.jpg`,
  full: (n: number) => `rutf-live/full-${n}.jpg`,
  ors: 'rutf-live/ors.jpg',
};

/** The drawn photo (under `photos/`) for a photo question, or null to leave it empty. */
export function photoFor(label: string, v?: Visit, given = WEEKLY_SACHETS): string | null {
  const l = label.toLowerCase();
  if (l.includes('muac') && v) return photoNames.muac(v.muac);
  if (l.includes('weight photo') && v) return photoNames.scale(v.kg);
  if (l.includes('empty sachets') && v) return photoNames.empty(v.empties ?? WEEKLY_SACHETS);
  if (l.includes('rutf sachets')) return photoNames.full(given);
  if (l.includes('ors')) return photoNames.ors;
  return null;
}

/** Every photo the personas' story needs (make-photos.ts draws exactly these). */
export function photosNeeded(families: Family[], live: Visit): string[] {
  const out = new Set<string>([photoNames.full(WEEKLY_SACHETS), photoNames.ors]);
  const visits = families.flatMap((f) => [f.child.enrol, ...f.child.followUps]).concat(live);
  for (const v of visits) {
    out.add(photoNames.muac(v.muac));
    out.add(photoNames.scale(v.kg));
    if (v.empties !== undefined) out.add(photoNames.empty(v.empties));
  }
  return [...out].sort();
}

/** GPS for a form submit: the house, nudged a few metres per visit. */
export function gpsFor(f: Family, visitIndex: number): string {
  const j = (visitIndex % 5) * 0.00003;
  return `${(f.gps[0] + j).toFixed(6)} ${(f.gps[1] - j).toFixed(6)} 610 8`;
}

const xmlEscape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * Settle a finished final-assessment instance on the right answers.
 *
 * The assessment draws its questions with random(), and Formplayer re-draws
 * them on every answer (seen 2026-12-20: each answer changed every shown
 * question), so a form filled through connect-web lands on whatever questions
 * the last recompute drew, and its score is chance. A worker on a phone sees one
 * draw. The reset submits Learn backdated anyway (its own instance to HQ), so it
 * answers each drawn question (`selected_question_id`) with the key's right
 * answer (the itemset's value is the answer text) and records the score the
 * form's own arithmetic gives that: 100%.
 */
export function settleAssessment(xml: string, key: AssessRow[]): { xml: string; questions: number } {
  let n = 0;
  const out = xml.replace(/<question2>([\s\S]*?)<\/question2>/g, (_block, inner: string) => {
    const id = /<selected_question_id>([^<]*)<\/selected_question_id>/.exec(inner)?.[1];
    const right = key.find((r) => r.question_id === id && r.answer_status === '1');
    if (!right) throw new Error(`the answer key has no right answer for drawn question ${id}`);
    n++;
    const body = inner
      .replace(/<question1\s*\/>|<question1>[^<]*<\/question1>/, `<question1>${xmlEscape(right.answer)}</question1>`)
      .replace(/<generate_answer\s*\/>|<generate_answer>[^<]*<\/generate_answer>/, '<generate_answer>1</generate_answer>');
    return `<question2>${body}</question2>`;
  });
  if (!n) throw new Error('the assessment instance holds no drawn questions');
  // Connect's own blocks carry a namespace prefix (`<n1:user_score>`).
  const set = (x: string, tag: string, v: string) =>
    x.replace(new RegExp(`<((?:\\w+:)?${tag})\\s*/>|<((?:\\w+:)?${tag})>[^<]*</\\2>`), (_m, a?: string, b?: string) => `<${a ?? b}>${v}</${a ?? b}>`);
  let r = set(out, 'generate_total_answers', String(n));
  r = set(r, 'score', '100');
  r = set(r, 'pass_status', 'pass');
  r = set(r, 'user_score', '100');
  return { xml: r, questions: n };
}
