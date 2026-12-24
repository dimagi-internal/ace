// skills/eoi-round-review/scoring_prep.py + scoring_finish.py — lean scoring:
// code computes what the form's fixed fields decide (a computed criterion, the
// Recommended conditions, the outcome by the round's rules) so scorer agents
// read less and judge only the criteria that need reading.
//
// Python (stdlib only), driven from vitest like check_claims.py.

import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { repoPath } from '../helpers/repo';

const DIR = repoPath('skills/eoi-round-review');

// An invented round and applicants: no real organisation, person or place.
const config = {
  round: 'example-round',
  scorer_questions: ['name', 'founded', 'registered', 'budget', 'used_tools', 'tools_how', 'where', 'programmes', 'story'],
  computed_criteria: {
    footing: {
      rule: 'registration_budget_tools',
      fields: { registered: ['registered'], founded: ['founded'], budget: ['budget'], used_commcare: ['used_tools'], commcare_how: ['tools_how'] },
      budget_bands: [['under'], ['25k to'], ['100k to'], ['500k to'], ['over']],
      band_labels: ['under 25k', '25k-100k', '100k-500k', '500k-1m', 'over 1m'],
      young_from_year: 2025,
    },
  },
  eligibility: {
    priority_countries: ['Alphaland'],
    country_aliases: { alphalande: 'Alphaland' },
    programme_questions: ['programmes'],
    programme_labels: { '(hv)': 'HV' },
    fitting_programmes: ['HV'],
    top_n: 3,
  },
  outcome_rules: { pick_min: 60, waitlist_min: 45, pass_if_all_one: ['evidence'], pick_requires_no_criterion_at_1: true, pick_requires_priority_country: true, pick_requires_fitting_programme: true },
};

const answers = (o: Record<string, string>) => [
  { question_id: 'name', question: 'Name', answer: o.name },
  { question_id: 'founded', question: 'Founded', answer: o.founded },
  { question_id: 'registered', question: 'Registered?', answer: o.registered },
  { question_id: 'budget', question: 'Budget', answer: o.budget },
  { question_id: 'used_tools', question: 'Used CommCare?', answer: o.used },
  { question_id: 'tools_how', question: 'How?', answer: o.how },
  { question_id: 'where', question: 'Where?', answer: 'Two named districts in the north.' },
  { question_id: 'programmes', question: 'Which programmes? [Home visits (HV)]', answer: o.rank },
  { question_id: 'programmes__2', question: 'Which programmes? [Other work]', answer: '1st choice' },
  { question_id: 'ai_use', question: 'How do you use AI?', answer: 'A long answer the criteria never read.' },
];

const responses = [
  { response_id: 1, org_name: 'Example Health Trust', org_slug: 'example-health-trust', country: 'Alphalande', form: 'en',
    answers: answers({ name: 'Example Health Trust', founded: '2010', registered: 'Yes, registered', budget: '$100k to $500k', used: 'Yes', how: 'We ran CommCare for home visits', rank: '2nd choice' }) },
  { response_id: 2, org_name: 'Example Youth Group', org_slug: 'example-youth-group', country: 'Betaland', form: 'en',
    answers: answers({ name: 'Example Youth Group', founded: '2025', registered: 'No, and we do not currently have a fiscal sponsor', budget: 'Under $25k', used: 'No', how: '', rank: '' }) },
  // an earlier submission by organisation 1: not an applicant
  { response_id: 3, org_name: 'Example Health Trust', org_slug: 'example-health-trust', country: 'Alphalande', form: 'en',
    answers: answers({ name: 'Example Health Trust', founded: '2010', registered: 'Yes, registered', budget: '$100k to $500k', used: 'Yes', how: 'CommCare', rank: '1st choice' }) },
];

const scores = {
  version: 'v1',
  criteria: [{ id: 'evidence', name: 'Evidence', weight: 70 }, { id: 'footing', name: 'Footing', weight: 30 }],
  outcome_rules: 'as configured',
  applicants: [{ response_id: 1, has_ai: false }, { response_id: 2, has_ai: false }],
};

const claim = (id: string, about: string, text: string, question: string, quote: string) =>
  ({ id, about, text, basis: 'quoted', cites: [{ question, quote }] });

const scorerOut = [
  { response_id: 1, criteria_scores: { evidence: 7 }, flags: [], ask_next: 'How many households?',
    claims: [
      claim('c1', 'criterion:evidence', 'Anchor 7: names districts.', 'where', 'two named districts'),
      claim('c2', 'strength', 'Names districts.', 'where', 'two named districts'),
      claim('c3', 'concern', 'No numbers.', 'where', 'in the north'),
    ] },
  { response_id: 2, criteria_scores: { evidence: 1 }, flags: [], ask_next: 'What have you delivered?',
    claims: [
      claim('c1', 'criterion:evidence', 'Anchor 1: nothing delivered.', 'where', 'two named districts'),
      claim('c2', 'concern', 'Nothing delivered.', 'where', 'in the north'),
    ] },
];

function run(script: string, args: string[]) {
  return spawnSync('python3', [join(DIR, script), ...args], { encoding: 'utf8', cwd: DIR });
}

function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'eoi-lean-'));
  for (const [f, v] of Object.entries({ 'config.json': config, 'responses.json': { responses }, 'scores.json': scores }))
    writeFileSync(join(dir, f), JSON.stringify(v));
  const runDir = join(dir, 'run');
  mkdirSync(runDir);
  const prep = run('scoring_prep.py', ['--config', join(dir, 'config.json'), '--responses', join(dir, 'responses.json'), '--scores', join(dir, 'scores.json'), '--out', runDir]);
  return { dir, runDir, prep };
}

describe('lean scoring', () => {
  it('prep scores applicants only, trims their answers and computes footing and eligibility', () => {
    const { runDir, prep } = setup();
    expect(prep.status, prep.stderr).toBe(0);
    expect(prep.stdout).toContain('1 earlier submissions skipped');
    const batch = JSON.parse(readFileSync(join(runDir, 'batch-1.json'), 'utf8'));
    expect(batch.map((b: { response_id: number }) => b.response_id)).toEqual([1, 2]);
    expect(batch[0].answers.some((a: { question_id: string }) => a.question_id === 'ai_use')).toBe(false);
    const comp = JSON.parse(readFileSync(join(runDir, 'computed.json'), 'utf8')).responses;
    expect(comp['1'].computed.footing.score).toBe(10);
    expect(comp['1'].priority_country).toBe(true);
    expect(comp['1'].programmes_ranked).toEqual(['other work', 'HV']);
    expect(comp['2'].computed.footing.score).toBe(1);
    // scorers see only the judged criteria
    const crit = JSON.parse(readFileSync(join(runDir, 'criteria.json'), 'utf8')).criteria;
    expect(crit.map((c: { id: string }) => c.id)).toEqual(['evidence']);
  });

  it('finish adds the computed criterion, settles outcomes by the rules, and the claims check', () => {
    const { dir, runDir } = setup();
    writeFileSync(join(runDir, 'out-1.json'), JSON.stringify(scorerOut));
    const fin = run('scoring_finish.py', ['--config', join(dir, 'config.json'), '--run', runDir]);
    expect(fin.status, fin.stdout + fin.stderr).toBe(0);
    expect(fin.stdout).toContain('OK: every claim checks');
    const files = readdirSync(runDir).filter((f) => f.startsWith('write-'));
    const reviews = files.flatMap((f) => JSON.parse(readFileSync(join(runDir, f), 'utf8')).reviews);
    const [a, b] = reviews;
    expect(a.criteria_scores).toEqual({ evidence: 7, footing: 10 });
    expect(a.outcome).toBe('pick'); // 7*0.7 + 10*0.3 = 7.9 -> 79
    expect(b.outcome).toBe('pass'); // evidence at 1
    const outcomeClaims = a.claims.filter((c: { about: string }) => c.about === 'outcome');
    expect(outcomeClaims).toHaveLength(1);
    expect(outcomeClaims[0].text).toMatch(/^Recommended: .*\(weighted score 79\)\.$/);
    expect(JSON.parse(readFileSync(join(runDir, files[0]), 'utf8')).round_slug).toBe('example-round');
  });

  it('an outcome override replaces the rules with a stated reason, and is listed to check', () => {
    const { dir, runDir } = setup();
    const out = structuredClone(scorerOut);
    (out[0] as Record<string, unknown>).outcome_override = { outcome: 'waitlist', reason: 'every place it names is outside the priority countries' };
    writeFileSync(join(runDir, 'out-1.json'), JSON.stringify(out));
    const fin = run('scoring_finish.py', ['--config', join(dir, 'config.json'), '--run', runDir]);
    expect(fin.status, fin.stdout + fin.stderr).toBe(0);
    expect(fin.stdout).toContain('Example Health Trust: 79 -> Waitlist (override)');
    const reviews = JSON.parse(readFileSync(join(runDir, 'write-1.json'), 'utf8')).reviews;
    expect(reviews[0].outcome).toBe('waitlist');
  });

  it('a broken quote fails the check and writes nothing', () => {
    const { dir, runDir } = setup();
    const out = structuredClone(scorerOut);
    out[0].claims[1].cites[0].quote = 'words that are not in the answer';
    writeFileSync(join(runDir, 'out-1.json'), JSON.stringify(out));
    const fin = run('scoring_finish.py', ['--config', join(dir, 'config.json'), '--run', runDir]);
    expect(fin.status).toBe(1);
    expect(readdirSync(runDir).some((f) => f.startsWith('write-'))).toBe(false);
  });
});
