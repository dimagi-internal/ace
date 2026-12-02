/**
 * Skill history lives in a sibling CHANGELOG.md, never in the SKILL.md
 * (skills/README.md § 7).
 *
 * Everything in a SKILL.md is loaded on every invocation. Before this rule the
 * `## Change Log` tables were ~86k words across 157 skills and partials —
 * history read by reviewers, not by the agent running the skill. They now live
 * at `skills/<name>/CHANGELOG.md` (a skill) and `skills/_changelogs/_<name>.md`
 * (a partial). This test keeps them there.
 *
 * Observed: ace#3570.
 *
 * Fence-aware on purpose: a template that SHOWS a skill skeleton inside a code
 * fence is not a section of the file it sits in.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SKILLS = join(ROOT, 'skills');
const HEADING = /^#{1,3}\s+Change\s*log\b/i;
const FENCE = /^\s*(?:(?:\d+\.|[-*])\s+)?(?:```|~~~)/;

/** Line numbers (1-based) of Change Log headings outside code fences. */
export function changeLogHeadings(text: string): number[] {
  let inFence = false;
  const hits: number[] = [];
  text.split('\n').forEach((line, i) => {
    if (FENCE.test(line)) { inFence = !inFence; return; }
    if (!inFence && HEADING.test(line)) hits.push(i + 1);
  });
  return hits;
}

function skillDocs(): string[] {
  const out: string[] = [];
  for (const e of readdirSync(SKILLS)) {
    const p = join(SKILLS, e);
    if (e.startsWith('_') && e.endsWith('.md')) out.push(p);
    else if (statSync(p).isDirectory() && existsSync(join(p, 'SKILL.md'))) out.push(join(p, 'SKILL.md'));
  }
  return out;
}

describe('skill history lives beside the skill, not in it', () => {
  it('the walker sees the skills (guards against a vacuous pass)', () => {
    expect(skillDocs().length).toBeGreaterThan(100);
  });

  it('no SKILL.md or partial carries a Change Log section', () => {
    const bad = skillDocs()
      .map((f) => [f, changeLogHeadings(readFileSync(f, 'utf8'))] as const)
      .filter(([, hits]) => hits.length)
      .map(([f, hits]) => `${f.slice(ROOT.length + 1)}:${hits.join(',')}`);
    expect(
      bad,
      'Move the history to skills/<name>/CHANGELOG.md (a partial: skills/_changelogs/_<name>.md) — skills/README.md § 7.\n' +
        bad.join('\n'),
    ).toEqual([]);
  });

  it('every CHANGELOG.md keeps its `## Change Log` heading (history scanners key on it)', () => {
    const logs = [
      ...readdirSync(SKILLS)
        .map((e) => join(SKILLS, e, 'CHANGELOG.md'))
        .filter((p) => existsSync(p)),
      ...readdirSync(join(SKILLS, '_changelogs')).map((e) => join(SKILLS, '_changelogs', e)),
    ];
    expect(logs.length).toBeGreaterThan(100);
    const bad = logs.filter((f) => changeLogHeadings(readFileSync(f, 'utf8')).length !== 1);
    expect(bad).toEqual([]);
  });

  it('a partial history names a partial that exists', () => {
    for (const e of readdirSync(join(SKILLS, '_changelogs'))) {
      expect(existsSync(join(SKILLS, e)), e).toBe(true);
    }
  });

  it('positive and negative controls for the heading scan', () => {
    expect(changeLogHeadings('# x\n\n## Change Log\n\n| 2026-01-01 | a | b |')).toEqual([3]);
    expect(changeLogHeadings('## Changelog')).toEqual([1]);
    expect(changeLogHeadings('```markdown\n## Change Log\n```')).toEqual([]);
    expect(changeLogHeadings('3. ```bash\n## Change Log\n   ```')).toEqual([]);
  });
});
