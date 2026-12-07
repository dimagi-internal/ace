/**
 * dimagi-internal/ace#3339 — Learn can never be passed when the assessment's
 * `user_score` is a raw count and Connect's `passing_score` is a percentage.
 *
 * Connect (`form_receiver/processor.py process_assessments`) sets
 * `passed = int(user_score) >= app.passing_score`. The Kangaroo Care Get
 * Certified form sent `user_score = /data/post_test_score` (a 0–10 count)
 * against `passing_score 80`, so a worker who scored 10/10 was recorded
 * `failed`. ACE's percentage rule only bound apps ACE built; nothing compared
 * an adapted app's reachable maximum against the gate it is paired with.
 */
import { describe, it, expect } from 'vitest';
import {
  maxUserScore,
  checkUserScoreScale,
  formatUserScoreScaleReport,
} from '../../lib/user-score-scale.js';
import { assertChecked, assertUnable } from '../../lib/check-outcome.js';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * A REAL HQ Learn quiz form (captured for run-form-walk, see
 * test/scripts/run-form-walk.test.ts): `assessment/user_score =
 * /data/total_score`, a raw sum of three 0/1 items. The same raw-count shape
 * as the Kangaroo Care Get Certified form, at max 3 instead of 10.
 */
const CAPTURED_RAW_COUNT = readFileSync(
  resolve(__dirname, '../fixtures/cchq/leep-quiz-form-empty-user-score.xml'),
  'utf8',
);

const wrap = (binds: string) => `<?xml version="1.0"?>
<h:html xmlns:h="http://www.w3.org/1999/xhtml" xmlns="http://www.w3.org/2002/xforms">
  <h:head><model>
    <instance><data xmlns="http://openrosa.org/formdesigner/x">
      <user_assesment_id><assessment xmlns="http://commcareconnect.com/data/v1/learn" id="a1">
        <user_score/></assessment></user_assesment_id>
    </data></instance>
${binds}
  </model></h:head><h:body/></h:html>`;

const items = (n: number) =>
  Array.from(
    { length: n },
    (_, i) => `    <bind nodeset="/data/q${i + 1}_score" calculate="if(/data/q${i + 1} = 'a', 1, 0)"/>`,
  ).join('\n');
const sum = (n: number) =>
  Array.from({ length: n }, (_, i) => `/data/q${i + 1}_score`).join(' + ');

/** The KMC Get Certified shape: user_score = a raw 0–10 count. */
const RAW_COUNT = wrap(`${items(10)}
    <bind nodeset="/data/post_test_score" calculate="${sum(10)}"/>
    <bind nodeset="/data/correct_answers_percentage" calculate="int((/data/generate_total_answers_postlearn div /data/maximum_random_question_count_tobeshown) * 100)"/>
    <bind nodeset="/data/user_assesment_id/assessment/user_score" calculate="/data/post_test_score"/>`);

/** The unblock: user_score = the percentage the form already computes. */
const PERCENT_VIA_REF = wrap(`
    <bind nodeset="/data/correct_answers_percentage" calculate="int((/data/generate_total_answers_postlearn div /data/maximum_random_question_count_tobeshown) * 100)"/>
    <bind nodeset="/data/user_assesment_id/assessment/user_score" calculate="/data/correct_answers_percentage"/>`);

/** ACE's own build shape: `(sum) * 100 div N`. */
const ACE_PERCENT = wrap(`${items(5)}
    <bind nodeset="/data/user_assesment_id/assessment/user_score" calculate="(${sum(5)}) * 100 div 5"/>`);

/** A score whose maximum nothing in the form bounds. */
const UNKNOWN = wrap(`
    <bind nodeset="/data/user_assesment_id/assessment/user_score" calculate="count(/data/answers/item[correct = 'yes'])"/>`);

describe('maxUserScore', () => {
  it('derives a raw count’s max by following the ref to its item sum', () => {
    expect(maxUserScore(RAW_COUNT)).toMatchObject({ max: 10, basis: 'derived' });
  });

  it('reads a percentage expression as 100, even through an opaque ratio', () => {
    expect(maxUserScore(PERCENT_VIA_REF)).toMatchObject({ max: 100 });
  });

  it('derives ACE’s `* 100 div N` form as exactly 100', () => {
    expect(maxUserScore(ACE_PERCENT)).toMatchObject({ max: 100, basis: 'derived' });
  });

  it('returns null rather than guessing when the max is not derivable', () => {
    expect(maxUserScore(UNKNOWN)).toBeNull();
  });

  it('returns null when the form has no user_score at all', () => {
    expect(maxUserScore(wrap(items(3)))).toBeNull();
  });
});

describe('checkUserScoreScale', () => {
  it('BLOCKS a raw 0–10 count against passing_score 80, naming both values', () => {
    const r = checkUserScoreScale(RAW_COUNT, 80);
    assertChecked(r);
    expect(r.ok).toBe(false);
    expect(r.findings[0].kind).toBe('unreachable-passing-score');
    expect(r.findings[0].detail).toMatch(/10/);
    expect(r.findings[0].detail).toMatch(/80/);
    expect(formatUserScoreScaleReport(r)).toMatch(/BLOCKER/);
  });

  it('BLOCKS the captured real raw-count quiz form (max 3) against 80', () => {
    const r = checkUserScoreScale(CAPTURED_RAW_COUNT, 80);
    assertChecked(r);
    expect(r.ok).toBe(false);
    expect(r.userScore.max).toBe(3);
    expect(r.findings[0].detail).toMatch(/at most 3, but Connect's passing_score is 80/);
  });

  it('passes the captured raw-count form when the gate is on its scale (3)', () => {
    const r = checkUserScoreScale(CAPTURED_RAW_COUNT, 3);
    assertChecked(r);
    expect(r.ok).toBe(true);
  });

  it('passes a percentage form against 80', () => {
    const r = checkUserScoreScale(PERCENT_VIA_REF, 80);
    assertChecked(r);
    expect(r.ok).toBe(true);
    const ace = checkUserScoreScale(ACE_PERCENT, 80);
    assertChecked(ace);
    expect(ace.ok).toBe(true);
  });

  it('passes a raw count when the gate is on the same scale (passing_score 8)', () => {
    const r = checkUserScoreScale(RAW_COUNT, 8);
    assertChecked(r);
    expect(r.ok).toBe(true);
  });

  it('an unknown expression is UNABLE, never a false pass', () => {
    const r = checkUserScoreScale(UNKNOWN, 80);
    assertUnable(r);
    expect(r.reason).toMatch(/count\(/);
    expect(formatUserScoreScaleReport(r)).toMatch(/NOT a pass/);
  });
});

describe('a floor()-wrapped 7-item percentage (ace#3565)', () => {
  // 7 does not divide 100, so the bare form is fractional (6/7 = 85.71) and
  // Nova refuses the submit; floor() makes it whole and must still reach 100.
  const FLOORED_7 = wrap(`${items(7)}
    <bind nodeset="/data/user_assesment_id/assessment/user_score" calculate="floor((${sum(7)}) * 100 div 7)"/>`);

  it('still derives a maximum of exactly 100, so a 100 gate stays reachable', () => {
    expect(maxUserScore(FLOORED_7)).toMatchObject({ max: 100, basis: 'derived' });
    const r = checkUserScoreScale(FLOORED_7, 100);
    assertChecked(r);
    expect(r.ok).toBe(true);
  });
});

describe('a fractional user_score (Kaduna Mentor Learn, 2026-12-07)', () => {
  // Connect does int(user_score) on the submitted string, so "81.25" raises
  // "User score must be an integer" and the assessment is never recorded: the
  // worker passes on the phone and Connect still shows "Up next: assessment".
  const BARE_16 = wrap(`${items(16)}
    <bind nodeset="/data/user_assesment_id/assessment/user_score" calculate="(${sum(16)}) * 100 div 16"/>`);
  const FLOORED_16 = wrap(`${items(16)}
    <bind nodeset="/data/user_assesment_id/assessment/user_score" calculate="int((${sum(16)}) * 100 div 16)"/>`);
  const RATIO_7 = wrap(`${items(7)}
    <bind nodeset="/data/pct" calculate="((${sum(7)}) div 7) * 100"/>
    <bind nodeset="/data/user_assesment_id/assessment/user_score" calculate="/data/pct"/>`);

  it('blocks a bare `* 100 div 16` even though 100 is reachable', () => {
    const r = checkUserScoreScale(BARE_16, 80);
    assertChecked(r);
    expect(r.ok).toBe(false);
    expect(r.findings.map((f) => f.kind)).toEqual(['fractional-user-score']);
    expect(r.findings[0].detail).toMatch(/User score must be an integer/);
  });

  it('passes the same form once user_score is int()-wrapped', () => {
    const r = checkUserScoreScale(FLOORED_16, 80);
    assertChecked(r);
    expect(r.ok).toBe(true);
  });

  it('follows a ref to a `(sum div N) * 100` ratio', () => {
    const r = checkUserScoreScale(RATIO_7, 80);
    assertChecked(r);
    expect(r.findings.map((f) => f.kind)).toContain('fractional-user-score');
  });

  it('does not flag N that divides 100 (ACE’s 5-item shape)', () => {
    const r = checkUserScoreScale(ACE_PERCENT, 80);
    assertChecked(r);
    expect(r.ok).toBe(true);
  });
});
