/**
 * dimagi-internal/ace — `all_required_sections_present` hard-gated on a heading
 * the shipped template no longer renders.
 *
 * Operator ruling 2026-11-25 retired the § 5 week-by-week schedule and renamed
 * the section. Commit 05106091 ("feat(work-order): retire the § 5 week-by-week
 * table") carried the rename through `templates/work-order-template.md`,
 * `skills/pdd-to-work-order/SKILL.md`, `playbook/integrations/work-order-template.md`
 * and `test/skills/work-order-template-token-contract.test.ts` — but NOT through
 * `skills/pdd-to-work-order-qa/checks.ts`, whose `REQUIRED_SECTIONS` kept
 * demanding `Timeline and Milestones`.
 *
 * The two surviving checks then contradicted each other:
 *
 *   - `all_required_sections_present` demanded a heading the template cannot
 *     render, so EVERY correctly-rendered work order failed.
 *   - `rendered_from_template` exists to stop a producer composing the document
 *     by hand instead of copying `WORK_ORDER_TEMPLATE_ID`, which is the only way
 *     that heading could have appeared.
 *
 * So a correctly-rendered work order always failed QA, and a passing one would
 * have had to be wrongly rendered. Observed on `accra-vendor-survey/20261125-1637`,
 * whose Work Order QA halted `incomplete` on this twice.
 *
 * Fix: `REQUIRED_SECTIONS` accepts ALTERNATIVE heading names per slot, and § 5
 * accepts either the new `Deliverables and Deadlines` or the retired
 * `Timeline and Milestones` — so work orders rendered before the ruling stay
 * valid too.
 *
 * The structural floor below is the half that makes the class impossible:
 * tightening `REQUIRED_SECTIONS` to a heading the template cannot produce now
 * fails CI. Exact sibling of
 * `test/skills/idea-to-pdd-qa/required-sections-producible.test.ts` (#1770).
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it, test } from 'vitest';

import {
  REQUIRED_SECTIONS,
  checkAllRequiredSectionsPresent,
} from '../../../skills/pdd-to-work-order-qa/checks';

const TEMPLATE = 'templates/work-order-template.md';

function read(rel: string): string {
  return readFileSync(new URL(`../../../${rel}`, import.meta.url), 'utf-8');
}

const GOOD_WO = read('test/skills/pdd-to-work-order-qa/fixtures/good-work-order.md');

/**
 * The same fixture with § 5 as the SHIPPED template renders it. Only the
 * heading differs from `GOOD_WO` — this is what `docs_copy_template` produces
 * today, and what QA has to accept.
 */
const RENAMED_WO = GOOD_WO.replace(
  '## 5. Timeline and Milestones',
  '## 5. Deliverables and Deadlines',
);

describe('all_required_sections_present accepts the heading the template renders', () => {
  it('the fixture rename actually took (guards the test itself)', () => {
    expect(GOOD_WO).toContain('## 5. Timeline and Milestones');
    expect(RENAMED_WO).toContain('## 5. Deliverables and Deadlines');
    expect(RENAMED_WO).not.toContain('Timeline and Milestones');
  });

  it('a work order carrying § 5 "Deliverables and Deadlines" PASSES', () => {
    const r = checkAllRequiredSectionsPresent(RENAMED_WO);
    expect(
      r.pass,
      `A work order rendered from ${TEMPLATE} as it ships today fails the heading check: ` +
        `${JSON.stringify(r)}. The only way to satisfy it would be to add a heading the ` +
        `template does not carry — which is what rendered_from_template exists to prevent.`,
    ).toBe(true);
  });

  it('a work order carrying the retired § 5 "Timeline and Milestones" STILL passes', () => {
    // Work orders rendered before the 2026-11-25 ruling must not start failing.
    const r = checkAllRequiredSectionsPresent(GOOD_WO);
    expect(r.pass, JSON.stringify(r)).toBe(true);
  });

  it('a work order with NEITHER § 5 heading still fails, naming the current one', () => {
    const r = checkAllRequiredSectionsPresent(
      GOOD_WO.replace('## 5. Timeline and Milestones', '## 5. Schedule'),
    );
    expect(r.pass).toBe(false);
    expect(r.detail).toMatch(/Deliverables and Deadlines/);
  });
});

describe('every REQUIRED_SECTIONS slot is producible from the shipped template', () => {
  const template = read(TEMPLATE);
  // `## 5. Deliverables and Deadlines` / `## Signatures` → the heading text.
  const templateHeadings = [...template.matchAll(/^#{1,4}[ \t]*(?:\d+(?:\.\d+)?\.?[ \t]+)?(.+)$/gm)].map(
    (m) => m[1].trim(),
  );

  it.each(REQUIRED_SECTIONS.map((slot) => [Array.isArray(slot) ? slot[0] : slot, slot]))(
    '`%s` is a heading %s renders',
    (_label, slot) => {
      const accepted = Array.isArray(slot) ? slot : [slot];
      const produced = accepted.some((name) =>
        templateHeadings.some((h) => h.toLowerCase().startsWith(name.toLowerCase())),
      );
      expect(
        produced,
        `pdd-to-work-order-qa hard-gates on § ${accepted.join(' / ')}, but ${TEMPLATE} renders ` +
          `no such heading. The renderer copies the template verbatim, so EVERY work order ` +
          `fails this check and the only "fix" is to hand-edit a heading in — exactly what ` +
          `rendered_from_template forbids. Headings the template renders: ` +
          `${templateHeadings.join(' | ')}`,
      ).toBe(true);
    },
  );
});

describe('§ 5 still tells the reader there is a schedule (ruling 2026-11-25)', () => {
  const template = read(TEMPLATE);
  const section5 = template.slice(
    template.indexOf('## 5. Deliverables and Deadlines'),
    template.indexOf('## 6. Payment Terms'),
  );

  test('the section exists and is non-empty', () => {
    expect(section5.length).toBeGreaterThan(100);
  });

  test('it carries per-deliverable due dates — the schedule a reader sees', () => {
    expect(section5).toMatch(/\{\{deliverable_1_due\}\}/);
    expect(section5).toMatch(/\|[ \t]*Due[ \t]*\|/);
  });

  test('it carries a GENERIC timeline line tying the dates to the Period of Performance', () => {
    expect(
      section5,
      `§ 5 lost its generic timeline sentence. The ruling removed the week-by-week table, ` +
        `not the reader's ability to see a schedule — ${TEMPLATE} must keep one plain line ` +
        `bounding the deliverable dates by the Period of Performance.`,
    ).toMatch(/Period of Performance/i);
  });

  test('it does NOT reintroduce a week-by-week schedule', () => {
    // The ruling's substance. A prose mention of "week-by-week" is the
    // disclaimer; `{{week_N_dates}}` tokens or a `| Week |` column are the
    // thing it rules out.
    expect(section5).not.toMatch(/\{\{week_\d+_(dates|activities)\}\}/);
    expect(section5).not.toMatch(/\|[ \t]*Week[ \t]*\|/);
  });
});
