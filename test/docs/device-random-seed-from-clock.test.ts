import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT as REPO } from '../helpers/repo';

// ace#3368 (run smallholder-seasonal/20261101-1504): a Learn assessment seeded
// its answer-order shuffle from `round(random() * 1000000)`. Nova's preview
// varied it on every evaluate_form call; a CommCare 2.64.0 emulator gave the
// SAME order on two consecutive attempts. The clock seed
// `number(format-date(now(), '%H%M%S'))` varied on the third attempt. This
// pins the recorded observation and the working pattern where an app author
// reads them: the Nova playbook and the component library row that recommends
// a seeded random value for per-attempt variation.

const read = (p: string) => readFileSync(join(REPO, p), 'utf8');
const CLOCK_SEED = "number(format-date(now(), '%H%M%S'))";

describe('per-attempt variation on a device is seeded from the clock (ace#3368)', () => {
  it('the Nova playbook records the observation and the clock-seeded pattern', () => {
    const nova = read('playbook/integrations/nova-integration.md');
    expect(nova).toContain('ace#3368');
    expect(nova).toContain('round(random() * 1000000)');
    expect(nova).toContain(CLOCK_SEED);
    expect(nova).toMatch(/Do not rely on `random\(\)` for per-attempt\s+variation on a device/);
  });

  it('the component library row that suggests a seeded random value carries the caveat', () => {
    const lib = read('skills/_app-component-library.md');
    const row = lib
      .split('\n')
      .find((l) => l.includes('A randomized / per-attempt item draw from an assessment bank'));
    expect(row, 'randomization row').toBeTruthy();
    expect(row).toContain(CLOCK_SEED);
    expect(row).toContain('ace#3368');
  });
});
