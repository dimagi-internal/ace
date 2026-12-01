/**
 * Contract pin for dimagi-internal/ace#3336.
 *
 * Observed on smallholder-seasonal/20261028-1636: the Phase 3 Deliver smoke
 * recipe (`journey-deliver.yaml`) typed `ACE Test Community` into the
 * Community walk. The form's closing note echoed it ("Done. ACE Test
 * Community will now appear under Find households ..."), and that frame was
 * cited by the coach guide and training-deck slide 38, so a partner-facing
 * training artifact carried an internal ACE string. The record also stayed in
 * the project space where real coaches list households.
 *
 * The recipe values are composed per run by the model following
 * `skills/app-test-cases` ("a plausible sample value"), so the literal is
 * absent from the repo while the behaviour was still open: nothing told the
 * author what a training-safe value is. This pins the rule, and refuses an
 * ACE/Test literal in any `inputText` example the skill itself shows, since
 * the examples are what an author copies.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const skill = readFileSync(
  fileURLToPath(new URL('../../skills/app-test-cases/SKILL.md', import.meta.url)),
  'utf8',
);

/** The rule's section body, from its heading to the next bold/heading block. */
function ruleSection(): string {
  const start = skill.indexOf('#### Typed values are training content');
  expect(start, 'the § Typed values are training content section is gone').toBeGreaterThan(-1);
  const end = skill.indexOf('**Groups are field-lists', start);
  return skill.slice(start, end > start ? end : undefined);
}

/** Every literal value an `inputText` example in the skill types (scalar or mapping form). */
function typedLiterals(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/inputText:\s*"([^"]*)"/g)) out.push(m[1]);
  for (const m of text.matchAll(/inputText:\s*\n\s*text:\s*"([^"]*)"/g)) out.push(m[1]);
  return out;
}

const FORBIDDEN = /\b(ACE|Test|QA|Dummy)\b/;

describe('journey typed values are training-safe (ace#3336)', () => {
  it('states that typed values are captured onto training frames', () => {
    const s = ruleSection();
    expect(s).toMatch(/training/i);
    expect(s).toMatch(/app-screenshot-capture/);
    expect(s).toContain('ace#3336');
  });

  it('forbids ACE / Test / internal names in typed values', () => {
    const s = ruleSection();
    expect(s).toMatch(/\*\*Never\*\*/);
    for (const word of ['`ACE`', '`Test`', 'run id', 'opp slug']) expect(s).toContain(word);
  });

  it('names the neutral place/group placeholder and the created-record note', () => {
    const s = ruleSection();
    expect(s).toContain('Practice Community');
    expect(s).toMatch(/# creates:/);
  });

  it('item 4 (text/decimal required fields) points at the rule', () => {
    expect(skill).toMatch(/plausible sample value before advance — realistic and neutral/);
  });

  it('no inputText example in the skill types an ACE/Test literal', () => {
    const literals = typedLiterals(skill);
    expect(literals.length, 'no inputText examples found; re-point this pin').toBeGreaterThan(0);
    const bad = literals.filter((v) => FORBIDDEN.test(v));
    expect(bad).toEqual([]);
  });

  it('negative control: the detector catches the observed value in both forms', () => {
    const scalar = '- inputText: "ACE Test Community"';
    const mapping = '- inputText:\n    text: "ACE Test Community"';
    expect(typedLiterals(scalar).filter((v) => FORBIDDEN.test(v))).toEqual(['ACE Test Community']);
    expect(typedLiterals(mapping).filter((v) => FORBIDDEN.test(v))).toEqual(['ACE Test Community']);
    expect(typedLiterals('- inputText: "Practice Community"').filter((v) => FORBIDDEN.test(v))).toEqual([]);
  });
});
