import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO_ROOT, listSkills, mdSection, readAgent, readRepo, readSkill, repoPath } from './repo';

describe('repo paths', () => {
  it('REPO_ROOT is the repository root, with no trailing slash', () => {
    expect(existsSync(join(REPO_ROOT, 'package.json'))).toBe(true);
    expect(existsSync(join(REPO_ROOT, '.claude-plugin', 'plugin.json'))).toBe(true);
    expect(REPO_ROOT.endsWith('/')).toBe(false);
    expect(repoPath('VERSION')).toBe(join(REPO_ROOT, 'VERSION'));
  });

  it('reads repo files, skills and agents', () => {
    expect(readRepo('VERSION').trim()).toMatch(/^\d+\.\d+\.\d+$/);
    expect(readSkill('shipping')).toMatch(/^---\nname: shipping\b/);
    expect(readAgent('closeout')).toMatch(/^---\n/);
  });

  it('listSkills returns sorted skill directories only — no partials', () => {
    const skills = listSkills();
    expect(skills).toContain('shipping');
    expect(skills.some((s) => s.endsWith('.md'))).toBe(false);
    expect([...skills].sort()).toEqual(skills);
  });
});

describe('mdSection', () => {
  const doc = [
    '# Title',
    'intro',
    '## A',
    'a body',
    '### A.1',
    'nested stays in',
    '```bash',
    '# a shell comment is not a heading',
    '## nor is this',
    '```',
    'after fence',
    '## B',
    'b body',
    '# Top',
    'top body',
  ].join('\n');

  it('returns the body after the heading up to the next same-or-higher heading', () => {
    const a = mdSection(doc, '## A');
    expect(a.split('\n')[0]).toBe('a body');
    expect(a).toContain('### A.1');
    expect(a).toContain('nested stays in');
    expect(a).toContain('after fence');
    expect(a).not.toContain('b body');
  });

  it('ignores heading-shaped lines inside fenced code', () => {
    expect(mdSection(doc, '## A')).toContain('# a shell comment is not a heading');
  });

  it('a lower-level section ends at its parent level too', () => {
    expect(mdSection(doc, '### A.1')).not.toContain('b body');
    expect(mdSection(doc, '## B')).toBe('b body');
  });

  it('runs to the end of the document when nothing follows', () => {
    expect(mdSection(doc, '# Top')).toBe('top body');
  });

  it('matches the whole heading line, not a prefix', () => {
    expect(() => mdSection(doc, '## A.')).toThrow(/heading not found/);
    expect(mdSection('## A  \nx\n## B', '## A')).toBe('x');
  });

  it('throws on a missing heading or a non-heading argument', () => {
    expect(() => mdSection(doc, '## Missing')).toThrow(/heading not found/);
    expect(() => mdSection(doc, 'A')).toThrow(/not a markdown heading/);
  });
});
