/**
 * ace#3565 — `pdd-to-learn-app` prescribed `user_score` as a bare
 * `(sum) * 100 div N`. For any N that does not divide 100 every non-perfect
 * attempt is fractional (6 of 7 = 85.71), and Nova refused the submit with
 * "The assessment score needs a whole number" — a failing worker could not
 * even submit (bednet-check-2-visit/20261202-1251, Nova app 48bf0a3a-…).
 *
 * The brief must wrap the percentage in `floor(...)`. `floor`, not `round`:
 * for an integer threshold T, floor(x) >= T exactly when x >= T, so the gate
 * is unchanged; `round` would pass 35/44 = 79.55 at an 80 gate.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const SKILL = readFileSync(resolve(__dirname, '../../skills/pdd-to-learn-app/SKILL.md'), 'utf8');

/** Every backticked expression in the skill that computes `* 100 div <N|digits>`. */
const percentExprs = [...SKILL.matchAll(/`([^`]*\*\s*100\s+div\s+(?:N|\d+)[^`]*)`/g)].map((m) => m[1]);

describe('pdd-to-learn-app user_score formula is a whole number (ace#3565)', () => {
  it('prescribes the general formula and a worked example', () => {
    expect(percentExprs.length).toBeGreaterThanOrEqual(2);
  });

  it('wraps every prescribed `* 100 div N` in floor(...)', () => {
    for (const e of percentExprs) expect(e.trim()).toMatch(/^floor\(.*\)$/);
  });

  it('says why floor and not round', () => {
    expect(SKILL).toMatch(/Use `floor`, not `round`/);
  });
});
