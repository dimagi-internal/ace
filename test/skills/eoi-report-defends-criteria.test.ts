import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// ace#3539 — Jonathan, 2026-12-01 (chp-rfi-2026): the internal report must explain and
// defend its judging criteria, not only list them. Pin the parts so a later
// edit cannot quietly drop the defence or its honesty about weaknesses.
const skill = readFileSync('skills/eoi-round-review/SKILL.md', 'utf8');

describe('eoi-round-review internal report defends its criteria', () => {
  it('Review details carries a criteria defence section', () => {
    expect(skill).toContain('**The criteria, explained and defended**');
  });

  it.each([
    'What it measures',
    'Why this call needs it',
    'Why its weight',
    'Evidence it worked on this pool',
    'Its weaknesses',
    'What we considered and did not use',
    'Where these criteria could be wrong',
  ])('the defence covers: %s', (part) => {
    expect(skill).toContain(part);
  });

  it('the defence must not hide weaknesses the numbers show', () => {
    expect(skill).toMatch(/Never omit a weakness the numbers show/);
  });

  it('the Overview gains a plain-language How we judged section', () => {
    expect(skill).toContain('**How we judged**');
  });
});
