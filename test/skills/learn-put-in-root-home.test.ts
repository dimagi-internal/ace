/**
 * Contract pin for dimagi-internal/ace#3332.
 *
 * On smallholder-seasonal/20261028-1636 (Phase 6, lease, APK 2.64.0) every
 * Learn module was put in root, and the generated journey-learn.yaml claimed
 * "with put-in-root the finalize lands on the suite root". It composed
 * `content-form-finish-to-suite.yaml` plus the guarded
 * `learn-suite-reentry-from-module.yaml`. Module 1 finalized to the Learn
 * HOME grid instead, so the 14 `-to-suite` slots burned and the terminal
 * assert failed. The home pair (`content-form-finish.yaml` +
 * `learn-suite-reentry.yaml`) walked all 15 modules to learn_complete.
 *
 * `put_in_root` is not in the Nova blueprint and no ACE atom sets it, so the
 * choice cannot be read from a palette file; it is prose the composer
 * follows. This pins that prose: the 2x2 carries a put-in-root row mapping to
 * the home pair, and the section names the refuted header claim.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const skill = readFileSync(
  fileURLToPath(new URL('../../skills/app-test-cases/SKILL.md', import.meta.url)),
  'utf8',
);

describe('put-in-root Learn modules finalize to the HOME grid (ace#3332)', () => {
  it('the finalize/re-entry table maps put-in-root to the home pair', () => {
    const row = skill
      .split('\n')
      .find((l) => l.startsWith('|') && /put in root/i.test(l) && l.includes('put_in_root'));
    expect(row, 'no put-in-root row in the finalize/re-entry table').toBeDefined();
    expect(row).toContain('`content-form-finish.yaml`');
    expect(row).toContain('`learn-suite-reentry.yaml`');
    expect(row).not.toContain('content-form-finish-to-suite');
    expect(row).not.toContain('learn-suite-reentry-from-module');
  });

  it('a dedicated section states the override and the observed run', () => {
    const start = skill.indexOf('##### Put-in-root modules finalize to the Learn HOME');
    expect(start).toBeGreaterThan(-1);
    const section = skill.slice(start, skill.indexOf('\n##### ', start + 10));
    expect(section).toMatch(/overrides the\s+`post_submit` row/);
    expect(section).toContain('smallholder-seasonal/20261028-1636');
    // The refuted header claim is named so a composer does not re-emit it.
    expect(section).toContain('with put-in-root the finalize lands on the suite root');
    expect(section).toMatch(/Never write/);
  });
});
