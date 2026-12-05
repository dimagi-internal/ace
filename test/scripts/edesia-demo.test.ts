/**
 * The pure half of scripts/edesia-demo (the Edesia Kangaroo Care demo reset):
 * which opportunities it may retire, the budget it asks for, the answers each
 * form gets, the photos, the playbooks and the checklist.
 */
import { existsSync, readFileSync } from 'node:fs';
import * as path from 'node:path';
import { describe, it, expect, vi } from 'vitest';
import { CONNECT, HQ, LABS, MARYAM, PERSONAS, LIVE_VISIT_WEIGHT } from '../../scripts/edesia-demo/config.js';
import {
  babyRules, checklistOk, createName, familyRules, formatChecklist, gpsFor, isDemoOpportunity, isoDaysAgo,
  opportunityBudget, oppStartDate, photoFor, programBudgetNeeded, resetPhone, runStamp, visitRules, weightsNeedingPhotos,
  type Checklist,
} from '../../scripts/edesia-demo/plan.js';
import { FormSession, choiceByLabel, findItem, matchAnswer, parseScore, plainLabel, type Question } from '../../scripts/edesia-demo/forms.js';
import { demoPlaybooks, SEEDS, PROGRAM_CONTEXT, DEMO_CASE_FACTS } from '../../scripts/edesia-demo/messaging.js';
import { parseArgs } from '../../scripts/edesia-demo/reset.js';
import { isOpening, seedsAlreadyShown, type SeedOnPhone } from '../../scripts/edesia-demo/plan.js';

const NOW = new Date('2026-12-03T13:40:00Z');

describe('which opportunities are the demo\'s', () => {
  it('never the live opportunity, whatever it is called', () => {
    expect(isDemoOpportunity({ id: CONNECT.liveOpportunityId, name: CONNECT.oppName })).toBe(false);
    expect(isDemoOpportunity({ id: CONNECT.liveOpportunityId, name: 'Kangaroo Care Home Visits – Kano' })).toBe(false);
  });
  it('the renamed demo opportunity and a create that died before its rename', () => {
    expect(isDemoOpportunity({ id: 'x', name: CONNECT.oppName })).toBe(true);
    expect(isDemoOpportunity({ id: 'x', name: createName('20261203-1340') })).toBe(true);
  });
  it('nothing else in the org, nor a same-named one in another program', () => {
    expect(isDemoOpportunity({ id: 'x', name: 'Kangaroo Care Home Visits – Kano' })).toBe(false);
    expect(isDemoOpportunity({ id: 'x', name: '20261203-1340 · Bednet Spot-Check' })).toBe(false);
    expect(isDemoOpportunity({ id: 'x', name: CONNECT.oppName, program_name: 'Another program' })).toBe(false);
  });
});

describe('names, dates and budget', () => {
  it('the run stamp leads the create name, as Connect\'s test-opportunity guard requires', () => {
    expect(runStamp(NOW)).toBe('20261203-1340');
    expect(createName('20261203-1340')).toMatch(/^\d{8}-\d{4} · /u);
  });
  it('the budget funds every seat at the payment units\' maxima', () => {
    const perSeat = CONNECT.paymentUnits.reduce((n, pu) => n + pu.max_total * (pu.amount + pu.org_amount), 0);
    expect(opportunityBudget()).toBe(perSeat * CONNECT.seats);
  });
  it('raises the program budget only when the new opportunity would not fit', () => {
    expect(programBudgetNeeded({ programBudget: 3_405_000, sigmaOtherOpps: 3_885_000, newOppBudget: 480_000 })).toBe(4_365_000);
    expect(programBudgetNeeded({ programBudget: 9_000_000, sigmaOtherOpps: 3_885_000, newOppBudget: 480_000 })).toBeNull();
  });
  it('starts the opportunity five weeks back, never before the program', () => {
    expect(oppStartDate('2026-10-27', NOW)).toBe('2026-10-29');
    expect(oppStartDate('2026-11-15', NOW)).toBe('2026-11-15');
    expect(isoDaysAgo(28, NOW)).toBe('2026-11-05');
  });
  it('gives each reset its own mother\'s phone (the app refuses a repeat baby name + phone)', () => {
    expect(resetPhone('8031234567', '20261203-1340')).toBe('8031031340');
    expect(resetPhone('8031234567', '20261204-0915')).not.toBe(resetPhone('8031234567', '20261203-1340'));
    expect(resetPhone('8031234567', '20261203-1340')).toHaveLength(10);
  });
});

describe('the story the data tells', () => {
  it('Aminu: 1,350 g at birth, three verified visits rising to 2,100 g, live visit at 2,285 g', () => {
    const aminu = MARYAM.families[0].baby;
    expect(MARYAM.families[0].mother).toBe('Zainab Musa');
    expect(aminu.name).toBe('Aminu');
    expect(aminu.birthWeight).toBe(1350);
    expect(aminu.visits.map((v) => v.weight)).toEqual([1650, 1870, 2100]);
    expect(aminu.visits.every((v) => v.given > 0)).toBe(true);
    expect(LIVE_VISIT_WEIGHT).toBe(2285);
  });
  it('personas use pool workers 5–8 only, each once', () => {
    const ids = PERSONAS.map((p) => p.workerId);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.every((id) => id >= 5 && id <= 8)).toBe(true);
    expect(PERSONAS.find((p) => p.stage === 'invited')?.workerId).toBe(6);
  });
  it('draws the demo on connect-web\'s Aiki surface, set on each new opportunity by the reset', () => {
    expect(LABS.surface).toBe('aiki');
    const reset = readFileSync(path.join(__dirname, '../../scripts/edesia-demo/reset.ts'), 'utf8');
    expect(reset).toMatch(/connect_web_surface_set', \{ surface: LABS\.surface, opportunity_id: oppIntId \}/);
  });
  it('copies the streamlined apps, never the "(original backup)" ones', () => {
    expect(HQ.learnAppId).toBe('00a9aad49f1b4dbfb8d3cb56299ef2b7');
    expect(HQ.deliverAppId).toBe('39ad19848bb6465997ec13fc11d980af');
    expect(HQ.learnCopyName).not.toMatch(/backup/i);
  });
});

const q = (label: string, type = 'select', choices: string[] = []): Question => ({
  ix: '1', label, type, required: true, choices: choices.map((c, i) => ({ value: i + 1, label: c })),
});
const answerFor = (rules: ReturnType<typeof visitRules>, question: Question) => {
  const r = matchAnswer(question, rules);
  return typeof r?.answer === 'function' ? (r.answer as (x: Question) => unknown)(question) : r?.answer;
};

describe('form answers', () => {
  it('family: Kano goes in as Other, the reset phone, a single birth', () => {
    const rules = familyRules(MARYAM.families[0], '20261203-1340');
    expect(answerFor(rules, q('Select First-level Administrative divisions', 'select', ['JIGAWA', 'OTHER']))).toBe(2);
    expect(answerFor(rules, q('Please enter the other first-level value here', 'text'))).toBe('Kano');
    expect(answerFor(rules, q("Mother's Phone Number", 'phone'))).toBe('8031031340');
    expect(answerFor(rules, q('How many babies were born?', 'select', ['Single', 'Twins']))).toBe(1);
  });
  it('baby: born 28 days ago at the hospital, LMP not known, gestational age and weights', () => {
    const rules = babyRules(MARYAM.families[0].baby, NOW);
    expect(answerFor(rules, q("Baby's Date of Birth", 'date'))).toBe('2026-11-05');
    expect(answerFor(rules, q("Is the mother's last menstrual period (LMP) date known?", 'select', ['Yes', 'No / not sure']))).toBe(2);
    expect(answerFor(rules, q('Enter Gestational Age (by Preemie Test) in weeks', 'int'))).toBe(33);
    expect(answerFor(rules, q("Baby's weight at birth (in grams)", 'decimal'))).toBe(1350);
    expect(answerFor(rules, q('Please select the Hospital from where the baby was discharged', 'select', ['Muhammad Abdullahi Wase Teaching Hospital', 'Murtala Muhammad Specialist Hospital']))).toBe(2);
  });
  it('visit: weight, sachets eaten and given, keep visiting', () => {
    const rules = visitRules(MARYAM.families[0].baby.visits[1]);
    expect(answerFor(rules, q('**Weight of the baby (grams) :**', 'int'))).toBe(1870);
    expect(answerFor(rules, q('How many sachets did the mother eat since your last visit?', 'int'))).toBe(7);
    expect(answerFor(rules, q("Did you give the mother Plumpy'Mum sachets today?", 'select', ['Yes', 'No']))).toBe(1);
    expect(answerFor(rules, q('Is Kangaroo Care ending for this baby?', 'select', ['No, keep visiting', 'Yes, the family has decided to stop']))).toBe(1);
  });
  it('GPS is near the house and moves a little per visit', () => {
    const f = MARYAM.families[0];
    expect(gpsFor(f, 0)).toBe('11.992100 8.493800 480 8');
    expect(gpsFor(f, 1)).not.toBe(gpsFor(f, 0));
  });
});

describe('photos', () => {
  it('maps each image question to a committed photo; the scale shows the recorded weight', () => {
    expect(photoFor('Upload picture of weight', 1650)).toBe('scale-1650.jpg');
    expect(photoFor('Take a photo of the empty Plumpy\'Mum wrappers')).toBe('plumpy-wrappers.jpg');
    expect(photoFor('Please capture and upload an image of the Kangaroo Care wrap provided')).toBe('kc-wrap.jpg');
    expect(photoFor('Take a photo of the sachets you are giving.')).toBe('plumpy-sachets.jpg');
    expect(photoFor('Upload a photo of the mother\'s signed consent form')).toBe('consent-form.jpg');
    expect(photoFor('Something else')).toBeNull();
  });
  it('every photo the reset can upload is committed', () => {
    const dir = path.resolve(__dirname, '../../scripts/edesia-demo/photos');
    const names = new Set<string>(['plumpy-wrappers.jpg', 'kc-wrap.jpg', 'plumpy-sachets.jpg', 'consent-form.jpg', 'equipment.jpg', 'house.jpg']);
    for (const w of weightsNeedingPhotos(PERSONAS.flatMap((p) => p.families))) names.add(`scale-${w}.jpg`);
    names.add(`scale-${LIVE_VISIT_WEIGHT}.jpg`);
    for (const n of names) expect(existsSync(path.join(dir, n)), n).toBe(true);
  });
});

describe('form driver', () => {
  it('reads labels and scores', () => {
    expect(plainLabel('**Check:**  When _should_ it start?')).toBe('Check: When should it start?');
    expect(parseScore('You have scored 7 /10. To pass…')).toEqual({ score: 7, total: 10 });
    expect(parseScore('**Congratulations,** you have successfully completed Get Certified and scored 8 /10.')).toEqual({ score: 8, total: 10 });
    expect(parseScore('Please click FINISH')).toBeNull();
    expect(choiceByLabel(q('x', 'select', ['Yes', 'No / not sure']), 'not sure')).toBe(2);
    expect(() => choiceByLabel(q('x', 'select', ['Yes']), 'Maybe')).toThrow(/no choice matching/);
    expect(findItem({ screen: 'menu', items: [{ select: '1', label: 'Get Certified' }] }, 'certified').select).toBe('1');
  });

  it('works through a Learn check by trying choices until the constraint accepts one', async () => {
    const calls: unknown[] = [];
    const labs = {
      call: vi.fn(async (_tool: string, args: any) => {
        calls.push(args.answer);
        if (args.answer === 2) return { accepted: true, question: { ix: '1,0', label: 'Check', type: 'select', answer: 2 }, required_unanswered: [] };
        return { accepted: false, error: 'Not quite', required_unanswered: ['1,0'] };
      }),
    };
    const s = new FormSession(labs as never, 'sess', {
      screen: 'form',
      questions: [{ ix: '1,0', label: '**Check:** When?', type: 'select', required: true, choices: [{ value: 1, label: 'a' }, { value: 2, label: 'b' }, { value: 3, label: 'c' }] }],
      required_unanswered: ['1,0'],
    });
    await s.fill([]);
    expect(calls).toEqual([1, 2]);
  });

  it('keeps the assessment choice that raises the form\'s own score, and drops a gone score label', async () => {
    let score = 0;
    const labs = {
      call: vi.fn(async (_tool: string, args: any) => {
        const right = args.answer === 2;
        if (right) score++;
        const passed = score >= 2;
        return {
          accepted: true,
          question: { ix: args.ix, label: 'Q', type: 'select', answer: args.answer },
          ...(right ? (passed
            ? { appeared: [{ ix: '8', label: `Congratulations, you scored ${score} /2.`, type: 'label' }], gone: ['9'] }
            : { changed: [{ ix: '9', label: `You have scored ${score} /2.`, type: 'label' }] }) : {}),
          required_unanswered: [],
        };
      }),
    };
    const choices = [{ value: 1, label: 'wrong' }, { value: 2, label: 'right' }];
    const s = new FormSession(labs as never, 'sess', {
      screen: 'form',
      questions: [
        { ix: '7_0,0', label: 'Q1', type: 'select', required: true, choices },
        { ix: '7_1,0', label: 'Q2', type: 'select', required: true, choices },
        { ix: '9', label: 'You have scored 0 /2.', type: 'label' },
      ],
      required_unanswered: ['7_0,0', '7_1,0'],
    });
    expect(await s.fillMaximizingScore()).toEqual({ score: 2, total: 2 });
  });
});

describe('messaging', () => {
  it('has the demo\'s playbooks, every agent one grants worker tools and carries the program context', () => {
    const books = demoPlaybooks();
    expect(books.map((b) => b.key)).toEqual(['job-offer', 'certificate', 'visit-verified', 'payment-notice', 'stock-low', 'kc-assistant']);
    for (const b of books.filter((x) => (x.playbook.handler as any).kind === 'agent')) {
      expect((b.playbook.tools as string[]).length, b.key).toBeGreaterThan(0);
      expect((b.playbook.context as any).program).toContain('Danger signs');
      expect(String((b.playbook.context as any).program).length, b.key).toBeLessThanOrEqual(4096);
    }
  });
  it('person-started only: no automatic trigger without a named approver', () => {
    for (const b of demoPlaybooks().filter((x) => x.playbook.direction === 'outbound')) {
      expect((b.playbook.trigger as any).type, b.key).toBe('person');
    }
  });
  it('openings name no worker and never say the retired platform name', () => {
    for (const b of demoPlaybooks()) {
      const opening = String(b.playbook.opening ?? '');
      expect(opening).not.toMatch(/\{first_name\}|\{name\}/);
      expect(opening).not.toMatch(/CommCare Connect/);
    }
    expect(`${PROGRAM_CONTEXT}${DEMO_CASE_FACTS}`).not.toMatch(/CommCare Connect/);
  });
  it('every seed names a persona and a playbook that exist; cards come from agent playbooks only', () => {
    const keys = new Map(demoPlaybooks().map((b) => [b.key, (b.playbook.handler as any).kind]));
    for (const s of SEEDS) {
      expect(PERSONAS.some((p) => p.key === s.workerKey), s.workerKey).toBe(true);
      expect(keys.has(s.playbook), s.playbook).toBe(true);
      if (s.reply) expect(keys.get(s.playbook), s.playbook).toBe('agent');
    }
  });
});

describe('checklist', () => {
  const base: Checklist = {
    opportunity: { id: 'u', int_id: 1, name: 'n', active: true, connectUrl: 'c', holdingUrl: 'h' },
    connectWebUrl: 'w',
    workers: [{ persona: 'Maryam', worker: 'ACE Test 5', expected: 'delivering', observed: 'ok', ok: true }],
    zainab: { familyCaseId: 'f', babyCaseId: 'b', visits: 3, expectedVisits: 3, ok: true },
    messages: [{ worker: 'ACE Test 5', channel: 'c', count: 3, cards: 1, ok: true }],
    notes: [],
  };
  it('is green only when every row is', () => {
    expect(checklistOk(base)).toBe(true);
    expect(formatChecklist(base)).toMatch(/RESULT: GREEN$/);
    const bad = { ...base, zainab: { ...base.zainab, visits: 2, ok: false } };
    expect(checklistOk(bad)).toBe(false);
    expect(formatChecklist(bad)).toMatch(/\[ \] Zainab Musa .* 2\/3 home visits/);
  });
});

describe('arguments', () => {
  it('defaults to every step for every persona', () => {
    expect(parseArgs([])).toMatchObject({ dryRun: false, steps: ['create', 'workers', 'messaging', 'verify'], workers: [5, 6, 7, 8] });
  });
  it('resumes in parts on a named opportunity', () => {
    expect(parseArgs(['--steps', 'workers,verify', '--opportunity', 'u', '--workers', '5'])).toMatchObject({ steps: ['workers', 'verify'], opportunity: 'u', workers: [5] });
    expect(() => parseArgs(['--steps', 'workers'])).toThrow(/--opportunity/);
    expect(() => parseArgs(['--opportunity', 'u'])).toThrow(/leave create out/);
    expect(() => parseArgs(['--workers', '9'])).toThrow(/pool ids/);
  });
});

describe('submit retries', () => {
  it('treats an HQ receiver timeout as transient, a form refusal as final', async () => {
    const { isTransientSubmitError } = await import('../../scripts/edesia-demo/forms.js');
    expect(isTransientSubmitError({ message: 'I/O error on POST request for "https://eu.commcarehq.org/a/connect-demo/receiver/secure/x/": timeout' })).toBe(true);
    expect(isTransientSubmitError({ message: 'HTTP 502 Bad Gateway' })).toBe(true);
    expect(isTransientSubmitError({ message: 'Required question "Weight" has no answer' })).toBe(false);
  });
});

describe('messages already on the phone (no pile-up)', () => {
  const offer: SeedOnPhone = { playbook: 'job-offer', opening: 'Hello! {program} has a job for you.' };
  const m = (direction: 'in' | 'out', text: string) => ({ direction, text });
  const maryam: SeedOnPhone[] = [
    { playbook: 'visit-verified', opening: '✅ Visit verified.', reply: true },
    { playbook: 'payment-notice', opening: '💰 NGN 9,000 sent for {program}.', reply: true },
    { playbook: 'stock-low', opening: '📦 Stock low.', reply: true },
  ];

  it('matches an opening whatever the program is called', () => {
    expect(isOpening('Hello! Community Kangaroo Care – Nigeria has a job for you.', offer.opening)).toBe(true);
    expect(isOpening('Hello! X has a different job.', offer.opening)).toBe(false);
  });

  it('an unanswered job offer that is already the latest is not sent again', () => {
    expect(seedsAlreadyShown([offer], [m('in', 'Hello! KC has a job for you.')])).toBe(1);
    expect(seedsAlreadyShown([offer], [])).toBe(0);
  });

  it('a job offer the worker answered gets a fresh one', () => {
    expect(seedsAlreadyShown([offer], [m('in', 'Hello! KC has a job for you.'), m('out', 'ok')])).toBe(0);
  });

  it('a complete earlier run is kept, even with the live question after it', () => {
    const run = [
      m('in', '✅ Visit verified.'), m('out', 'how is Aminu?'), m('in', 'card'),
      m('in', '💰 NGN 9,000 sent for KC.'), m('out', 'earned?'), m('in', 'card'),
      m('in', '📦 Stock low.'), m('out', 'left?'), m('in', 'card'),
      m('out', 'feeding less?'), m('in', 'checklist'),
    ];
    expect(seedsAlreadyShown(maryam, run)).toBe(3);
  });

  it('a run cut short sends only what is missing; the latest run is the one read', () => {
    const cut = [
      m('in', '✅ Visit verified.'), m('out', 'a'), m('in', 'card'), m('in', '💰 NGN 9,000 sent for KC.'), m('out', 'b'), m('in', 'card'), m('in', '📦 Stock low.'), m('out', 'c'), m('in', 'card'),
      m('in', '✅ Visit verified.'), m('out', 'a'), m('in', 'card'), m('in', '💰 NGN 9,000 sent for KC.'),
    ];
    expect(seedsAlreadyShown(maryam, cut)).toBe(1);
  });
});
