// skills/eoi-criteria-proposal/check_rubric.py — refuses a proposed EOI rubric
// that leaves any part implicit: anchors at 1/3/5/7/10 written as observable
// evidence, a Silent rule, Measures/Separates in each rationale, and the outcome
// rules (their own field, or the basis of an older rubric), with a Recommended backup that meets the Recommended bar. Python (stdlib only) because the skill runs it with nothing
// installed; vitest drives it.

import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { repoPath } from '../helpers/repo';

const SCRIPT = repoPath('skills/eoi-criteria-proposal/check_rubric.py');

// An invented round: no real organisation, person or place.
const guide = (topic: string) =>
  [
    `1: gives no ${topic} at all, or answers N/A`,
    `3: names a ${topic} only in general terms, with nothing checkable`,
    `5: names one ${topic} with some detail but no unit or source`,
    `7: names a ${topic} with a unit and says where it came from`,
    `10: names several ${topic}s by size, each from its own field contact`,
    'Silent: 2 - blank, "No" or "we will find out"; cite the answer with absent: true',
  ].join('\n');

const criterion = (id: string, weight: number) => ({
  id,
  name: id.replace('_', ' '),
  weight,
  scoring_guide: guide(id.replace('_', ' ')),
  rationale: `Measures: whether the applicant shows ${id}.\nSeparates: 9 of 30 give one; 21 do not.`,
});

const basis = [
  'Written after reading 30 invented submissions; approved by the requester.',
  '',
  'Outcome rules:',
  'Score: weighted score = sum(weight x criterion score) / 10, from 10 to 100.',
  'Slots: 2: site A and site B, one partner each.',
  'Recommended: the highest-scoring credible applicant per slot.',
  'Recommended backup: per slot, the next two applicants in score order that meet every condition for Recommended.',
  'Waitlist: credible but not recommended or a backup.',
  'Not recommended: outside every slot, or 1-2 on a criterion the call needs.',
  'Overrides: slot coverage beats score order; a pick may be conditional on rescoping to one site.',
].join('\n');

const goodRubric = () => ({
  criteria: [
    criterion('named_sites', 25),
    criterion('price_data', 25),
    criterion('chain_links', 20),
    criterion('sampling_plan', 15),
    criterion('cost_fit', 15),
  ],
  basis,
});

function run(rubric: unknown) {
  const dir = mkdtempSync(join(tmpdir(), 'eoi-check-rubric-'));
  writeFileSync(join(dir, 'rubric.json'), JSON.stringify(rubric));
  return spawnSync('python3', [SCRIPT, join(dir, 'rubric.json')], { encoding: 'utf8', timeout: 20_000 });
}

describe('eoi-criteria-proposal check_rubric.py', () => {
  it('passes an explicit rubric', () => {
    const r = run(goodRubric());
    expect(r.error).toBeUndefined();
    expect(r.stdout.trim()).toBe('OK: rubric is explicit');
    expect(r.status).toBe(0);
  });

  it('reads the round shape labs returns', () => {
    const g = goodRubric();
    const r = run({ round: { evaluation_criteria: g.criteria, criteria_basis: g.basis } });
    expect(r.status).toBe(0);
  });

  it('reads the marketplace_round_scores shape: a round header, the rubric beside it', () => {
    const [, rules] = basis.split('\nOutcome rules:\n');
    const g = goodRubric();
    const r = run({
      round: { slug: 'invented-round', title: 'Invented round', rubric_version: 'v5', summary_url: '' },
      version: 'v5',
      evaluation_criteria: g.criteria,
      // labs puts each criterion's statistics here, with no rationale
      criteria: g.criteria.map(({ id, name, weight, scoring_guide }) => ({ id, name, weight, scoring_guide, mean: 5, gap: 1 })),
      outcome_rules: rules,
    });
    expect(r.stdout.trim()).toBe('OK: rubric is explicit');
    expect(r.status).toBe(0);
  });

  it('refuses the banded 1-3 / 4-6 / 7-8 / 9-10 guide with no anchors or silent rule', () => {
    const g = goodRubric();
    g.criteria[0].scoring_guide =
      '1-3: no site. 4-6: a region only. 7-8: one site with districts. 9-10: one site, districts and the mix.';
    const r = run(g);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/named_sites: scoring_guide has no anchor for 3/);
    expect(r.stdout).toMatch(/named_sites: scoring_guide has no anchor for 10/);
    expect(r.stdout).toMatch(/named_sites: scoring_guide has no 'Silent:' rule/);
  });

  it('refuses an anchor that judges without saying what the answer contains', () => {
    const g = goodRubric();
    g.criteria[1].scoring_guide = g.criteria[1].scoring_guide.replace(
      /^7: .*$/m,
      '7: a good and strong answer',
    );
    g.criteria[2].scoring_guide = g.criteria[2].scoring_guide.replace(/^5: .*$/m, '5: adequate');
    const r = run(g);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/price_data anchor 7: anchor judges the answer without saying what is in it/);
    expect(r.stdout).toMatch(/chain_links anchor 5: anchor is 1 word/);
  });

  it('requires the Silent rule to give a score', () => {
    const g = goodRubric();
    g.criteria[3].scoring_guide = g.criteria[3].scoring_guide.replace(/^Silent: .*$/m, 'Silent: score it low');
    const r = run(g);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/sampling_plan: the Silent rule must start with the score/);
  });

  it('requires Measures and Separates (with a count) in each rationale', () => {
    const g = goodRubric();
    g.criteria[0].rationale = 'It matters a lot.';
    g.criteria[1].rationale = 'Measures: price knowledge.\nSeparates: some do and some do not.';
    const r = run(g);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/named_sites: rationale has no 'Measures:' line/);
    expect(r.stdout).toMatch(/named_sites: rationale has no 'Separates:' line/);
    expect(r.stdout).toMatch(/price_data: 'Separates:' gives no count from the pool/);
  });

  it('requires weights to sum to 100, 5-8 criteria and unique snake_case ids', () => {
    const g = goodRubric();
    g.criteria[4].weight = 20;
    g.criteria[3].id = 'named_sites';
    g.criteria[2].id = 'Chain Links';
    const r = run(g);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/weights sum to 105, not 100/);
    expect(r.stdout).toMatch(/named_sites: id used twice/);
    expect(r.stdout).toMatch(/Chain Links: id must be a snake_case slug/);
    const few = run({ criteria: goodRubric().criteria.slice(0, 3), basis });
    expect(few.stdout).toMatch(/3 criteria; propose 5-8/);
  });

  it('reads outcome rules sent apart from the basis, as labs now keeps them', () => {
    const [derivation, rules] = basis.split('\nOutcome rules:\n');
    const apart = run({ ...goodRubric(), basis: derivation, outcome_rules: rules });
    expect(apart.stdout.trim()).toBe('OK: rubric is explicit');
    const headed = run({ ...goodRubric(), basis: derivation, outcome_rules: `Outcome rules:\n${rules}` });
    expect(headed.status).toBe(0);
    const saved = run({ evaluation_criteria: goodRubric().criteria, criteria_basis: derivation, outcome_rules: rules });
    expect(saved.status).toBe(0);
    const thin = run({ ...goodRubric(), basis: derivation, outcome_rules: rules.replace(/^Slots: .*$/m, '') });
    expect(thin.stdout).toMatch(/outcome rules have no 'Slots:' line/);
  });

  it('requires the outcome rules', () => {
    const none = run({ ...goodRubric(), basis: 'Written after reading the pool.' });
    expect(none.status).toBe(1);
    expect(none.stdout).toMatch(/no outcome rules: send them as outcome_rules/);
    const partial = run({ ...goodRubric(), basis: basis.replace(/^Overrides: .*$/m, '').replace(/^Slots: .*$/m, '') });
    expect(partial.stdout).toMatch(/outcome rules have no 'Slots:' line/);
    expect(partial.stdout).toMatch(/outcome rules have no 'Overrides:' line/);
    const noKeep = run({ ...goodRubric(), basis: basis.replace(/^Waitlist: .*$/m, '') });
    expect(noKeep.stdout).toMatch(/outcome rules have no 'Waitlist:' line/);
  });

  it('requires a Not recommended (pass) rule that says when it applies', () => {
    const missing = run({ ...goodRubric(), basis: basis.replace(/^Not recommended: .*$/m, '') });
    expect(missing.status).toBe(1);
    expect(missing.stdout).toMatch(/outcome rules have no 'Not recommended:' line \(key pass\)/);
    const empty = run({ ...goodRubric(), basis: basis.replace(/^Not recommended: .*$/m, 'Not recommended: none') });
    expect(empty.status).toBe(1);
    expect(empty.stdout).toMatch(/the 'Not recommended:' rule must say when it applies/);
  });

  it('requires the Recommended backup rule to say a backup meets the Recommended bar', () => {
    const withBackup = (rule: string) =>
      run({ ...goodRubric(), basis: basis.replace(/^Recommended backup: .*$/m, `Recommended backup: ${rule}`) });
    // A backup picked on a looser threshold than Recommended sets is refused.
    for (const rule of [
      'the next two per slot, in score order.',
      'the next two in score order that score 5 or more on named_sites.',
      'the next two per slot; they need not meet every condition for Recommended.',
    ]) {
      const r = withBackup(rule);
      expect(r.status).toBe(1);
      expect(r.stdout).toMatch(/the 'Recommended backup:' rule must say a backup meets the Recommended bar/);
    }
    for (const rule of [
      'the next two per slot that meet the Recommended bar.',
      'per slot, anyone after the pick who would qualify as Recommended, in score order.',
    ]) {
      expect(withBackup(rule).stdout.trim()).toBe('OK: rubric is explicit');
    }
    const old = basis.replace('Recommended backup:', 'Backup:').replace('every condition for Recommended', 'every condition');
    expect(run({ ...goodRubric(), basis: old }).stdout).toMatch(/'Recommended backup:' rule must say a backup meets/);
  });

  it('warns, without failing, when a scoring guide docks points for starting before contract', () => {
    const g = goodRubric();
    g.criteria[3].scoring_guide = g.criteria[3].scoring_guide.replace(
      /^3: .*$/m,
      '3: a plan with dates, but it starts work before the contract is signed',
    );
    const r = run(g);
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/warning: sampling_plan: scoring_guide mentions starting before a contract or award/);
    expect(r.stdout).toMatch(/OK: rubric is explicit/);
    expect(run(goodRubric()).stdout).not.toMatch(/warning/);
  });

  it('accepts the stored outcome keys as the outcome lines of an older rubric', () => {
    const old = basis
      .replace('Recommended backup:', 'Backup:')
      .replace('Recommended:', 'Pick:')
      .replace('Not recommended:', 'Pass:');
    const r = run({ ...goodRubric(), basis: old });
    expect(r.stdout.trim()).toBe('OK: rubric is explicit');
  });

  it('accepts the earlier labels Backup and Keep in view', () => {
    const old = basis.replace('Recommended backup:', 'Backup:').replace('Waitlist:', 'Keep in view:');
    const r = run({ ...goodRubric(), basis: old });
    expect(r.stdout.trim()).toBe('OK: rubric is explicit');
  });

  it('exits 2 on a file it cannot read', () => {
    const r = spawnSync('python3', [SCRIPT, '/nonexistent/rubric.json'], { encoding: 'utf8' });
    expect(r.status).toBe(2);
  });
});
