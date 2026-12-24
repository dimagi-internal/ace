/**
 * Phase 3 records each Nova architect's usage (ace#3078).
 *
 * The ace#3078 experiment needs per-build architect turns, peak context,
 * wall-clock and auto-compaction count. bednet-check-2-visit/20261202-1251's
 * commcare-setup_summary.md recorded none of them. The dispatcher is the only
 * party that sees the `Agent` result, so the procedure has to tell it to
 * capture the result trailer, run the helper, and write both places. This pins
 * that wiring; the helper itself is tested in test/lib/architect-usage.test.ts.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ARCHITECT_USAGE_HEADING } from '../../lib/architect-usage';
import { REPO_ROOT as ROOT } from '../helpers/repo';

const read = (p: string) => readFileSync(join(ROOT, p), 'utf8');

describe('Phase 3 records architect usage (ace#3078)', () => {
  const agent = read('agents/commcare-setup.md');

  it('commcare-setup runs the helper after each dispatch and writes run_state + summary', () => {
    expect(agent).toContain('#### Record architect usage (ace#3078)');
    expect(agent).toContain('ace-tsx scripts/architect-usage.ts --app');
    expect(agent).toContain('phases.commcare-setup.products.apps.<app>.architect_usage');
    expect(agent).toContain(ARCHITECT_USAGE_HEADING);
    expect(agent).toMatch(/never fill a null by\s+hand/);
  });

  it.each(['skills/pdd-to-learn-app/SKILL.md', 'skills/pdd-to-deliver-app/SKILL.md'])(
    '%s captures the Agent result usage trailer',
    (p) => {
      const s = read(p);
      expect(s).toContain('`<usage>…</usage>` block');
      expect(s).toContain('Record architect usage');
    },
  );

  it('the script and the products schema exist for what the procedure names', () => {
    expect(read('scripts/architect-usage.ts')).toContain("from '../lib/architect-usage.js'");
    expect(read('lib/phase-products-schema.ts')).toContain('architect_usage:');
  });
});
