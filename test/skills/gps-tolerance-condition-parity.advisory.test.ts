import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT as REPO } from '../helpers/repo';

// Contract pin for ace#3562 (observed: bednet-check-2-visit/20261202-1251).
//
// The GPS accuracy-observability contract is graded twice: on the journeys
// (pdd-to-app-journeys-eval, deployability_fitness anchor (b)) and on the
// build (pdd-to-deliver-app-eval, Capture fitness (a)). The deliver rubric
// made the tolerance-in-hint + tolerance-keyed advisory CONDITIONAL on the
// PDD specifying a radius/tolerance; the journeys rubric demanded it
// unconditionally, so a PDD that deliberately sets no tolerance had its
// journeys marked down (6.5, twice, blind) for not inventing one. Both
// rubrics must carry the same condition, and the journeys rubric must say
// the no-tolerance case is not a deduction.

const CONDITION = "where the pdd's evidence model specifies an arrival/location radius or accuracy tolerance";
const DEMAND = 'the tolerance stated in the question hint';

function read(skill: string): string {
  return readFileSync(join(REPO, 'skills', skill, 'SKILL.md'), 'utf8');
}

/** The rubric row text for one dimension (the table line starting with its bold name). */
function rubricRow(source: string, dimension: string): string {
  const row = source.split('\n').find((l) => l.trimStart().startsWith(`| **${dimension}**`));
  if (!row) throw new Error(`rubric row not found: ${dimension}`);
  return row;
}

describe('GPS tolerance condition parity (ace#3562)', () => {
  const journeys = rubricRow(read('pdd-to-app-journeys-eval'), 'Deployability fitness');
  const deliver = rubricRow(read('pdd-to-deliver-app-eval'), 'Capture fitness');

  it('both rubrics gate the tolerance demand on the same PDD condition, ahead of the demand', () => {
    for (const row of [deliver, journeys]) {
      const lower = row.toLowerCase();
      const cond = lower.indexOf(CONDITION);
      const demand = lower.indexOf(DEMAND);
      expect(cond).toBeGreaterThan(-1);
      expect(demand).toBeGreaterThan(cond);
    }
  });

  it('the journeys rubric does not deduct when the PDD deliberately sets no tolerance', () => {
    expect(journeys).toMatch(/Where the PDD deliberately sets NO tolerance/);
    expect(journeys).toMatch(/do NOT deduct for journeys that demand no tolerance/);
    expect(journeys).toMatch(/PDD-level `\[INFO\]` finding/);
  });

  it('the journeys rubric still requires accuracy visible + submitted in every case', () => {
    expect(journeys).toContain('`gps_accuracy_m` value SUBMITTED on every visit');
    expect(journeys).toMatch(/accuracy reading visible to the FLW/);
  });
});
