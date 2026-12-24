/**
 * Phase 6 seeds the Deliver smoke's cases and checks them BEFORE it boots a
 * device (ace#3386).
 *
 * Observed on kaduna-graduation/20261105-1840: `app-test-cases` wrote
 * `3-commcare/test-seed-plan.md` ("Nothing in this plan has been run"),
 * nothing loaded it, and Phase 6 booted a device, passed Learn, then failed
 * the Deliver leg on `No visible element found: "Kaduna graduation v0.2 TEST
 * HH 1A-5"`. The pins below keep the pre-boot step in place, keep it ahead of
 * the boot, and keep the atoms it names real.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT as ROOT } from '../helpers/repo';

const capture = readFileSync(join(ROOT, 'skills/app-screenshot-capture/SKILL.md'), 'utf8');
const testCases = readFileSync(join(ROOT, 'skills/app-test-cases/SKILL.md'), 'utf8');
const atoms = readFileSync(join(ROOT, 'docs/atom-schemas.md'), 'utf8');

describe('app-screenshot-capture § Step 2.9 seed pre-boot check', () => {
  const start = capture.indexOf('### Step 2.9:');
  const boot = capture.indexOf('### Step 3: Boot AVD');
  const step = capture.slice(start, boot);

  it('exists and sits before the device boot', () => {
    expect(start).toBeGreaterThan(0);
    expect(boot).toBeGreaterThan(start);
  });

  it('seeds, then verifies, then halts typed `seed-missing` instead of booting', () => {
    expect(step).toContain('test-seed-plan.md');
    expect(step).toContain('commcare_seed_cases');
    expect(step).toContain('commcare_find_cases_by_external_id');
    expect(step).toContain('resolveSeedPresence');
    expect(step).toMatch(/halt before Step 3's boot/);
    expect(step).toContain('`seed-missing`');
    expect(step.indexOf('commcare_seed_cases')).toBeLessThan(step.indexOf('commcare_find_cases_by_external_id'));
  });

  it('names atoms that are registered', () => {
    for (const atom of ['commcare_seed_cases', 'commcare_find_cases_by_external_id', 'mobile_stop_avd', 'drive_read_file']) {
      expect(atoms, atom).toContain(`### \`${atom}\``);
    }
  });
});

describe('app-test-cases writes a plan Phase 6 can read', () => {
  it('states the machine-readable shape and the no-prose-parents rule', () => {
    expect(testCases).toContain('3-commcare/test-seed-plan.md');
    expect(testCases).toContain('external_id,name,owner_id');
    expect(testCases).toMatch(/never as prose/);
  });
});
