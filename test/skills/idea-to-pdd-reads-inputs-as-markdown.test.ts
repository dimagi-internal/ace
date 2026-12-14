// ace#3691: idea-to-pdd read Google Doc inputs as text/plain, which drops strikethrough, so a rule the
// input struck out (the PovGrad library's removed "Door not completed within 15 m" refusal) came back
// as live in run trickleup-povgrad/20261214-1730's PDD. Google Doc inputs are read as markdown, and struck text is removed.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const skill = readFileSync(join(__dirname, '..', '..', 'skills', 'idea-to-pdd', 'SKILL.md'), 'utf8');

describe('idea-to-pdd reads Google Doc inputs so struck wording survives', () => {
  it('reads Google Docs with exportAs text/markdown', () => {
    const bullet = skill.split('\n').findIndex((l) => /\*\*Google Docs\*\* \(`application\/vnd\.google-apps\.document`\)/.test(l));
    expect(bullet).toBeGreaterThan(0);
    const block = skill.split('\n').slice(bullet, bullet + 4).join(' ');
    expect(block).toContain("exportAs: 'text/markdown'");
  });

  it('says struck wording is removed, never a requirement', () => {
    expect(skill).toMatch(/Read `~~…~~`[^.]*as removed/);
  });

  it('no longer routes Google Docs to the default text/plain read', () => {
    const textBullet = skill.split('\n').findIndex((l) => l.includes('**Text-extractable**'));
    expect(skill.split('\n').slice(textBullet, textBullet + 2).join(' ')).not.toContain('google-apps.document');
  });
});
