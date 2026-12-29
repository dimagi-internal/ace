/**
 * The inbox guide arrives whole. A command's output is cut at 30,000 characters, and
 * `skills/inbox-triage/SKILL.md` had grown to 51,577, so every inbox turn worked from parts or a
 * preview. `SKILL.md` holds every step; a rarer case is in a file beside it, named at its step.
 */
import { describe, expect, it } from 'vitest';
import { basename } from 'node:path';
import { mdSection, readRepo, readSkill, skillGuideFiles } from '../helpers/repo';

/** Under the 30,000 cut, with room for what is read beside it. */
const ONE_READ = 25_000;

const files = skillGuideFiles('inbox-triage');
const side = files.slice(1).map((f) => basename(f));
const core = readSkill('inbox-triage');
const linked = (text: string) => [...new Set([...text.matchAll(/\]\(([\w-]+\.md)\)/g)].map((m) => m[1]))].sort();

describe('the inbox guide fits one read', () => {
  it.each(files)('%s', (rel) => {
    const size = readRepo(rel).length;
    expect(
      size,
      `${rel} is ${size} characters; one read holds ${ONE_READ}. Move the detail of a rare case to a file ` +
        'beside SKILL.md, and name that file at the step where the case applies.',
    ).toBeLessThan(ONE_READ);
  });

  it('the "When | Read" table names every side file, and no missing one', () => {
    const table = core.split('\n').filter((l) => /^\| .* \| \[`/.test(l)).join('\n');
    expect(side.length).toBeGreaterThan(0);
    expect(linked(table)).toEqual([...side].sort());
    expect(linked(core)).toEqual([...side].sort());
  });

  it('each side file a turn may need is named again at its step', () => {
    const steps = core.slice(core.indexOf('## Counterpart tiers'));
    // tiers.md and origins.md are for a doubt about a rule, not for a step.
    for (const f of side.filter((n) => n !== 'tiers.md' && n !== 'origins.md')) expect(steps, f).toContain(`\`${f}\``);
  });

  it('the core keeps the safety rules, whatever moved out', () => {
    expect(mdSection(core, '## The cardinal rule: one thread, one sender, one memory scope')).toMatch(/exactly one email thread at a time/);
    expect(core).toMatch(/never upgrade `unlisted` from the envelope/);
    expect(core).toMatch(/no sender is act tier, and the turn mode is `manual`/);
    expect(core).toMatch(/\*\*Pre-mutation assert \(act tier\):\*\*/);
    expect(core).toMatch(/\*\*Pre-send parked-draft check, both modes:\*\*/);
    expect(core).toMatch(/\*\*Intrinsic gates stay in both modes:\*\*/);
    expect(core).toMatch(/verify recipients from the structured thread read/);
    expect(core).toMatch(/sender with no tier at all gets read-only handling/);
    expect(core).toMatch(/`--no-reply` is never the way past a thread you were blocked on/);
  });
});
