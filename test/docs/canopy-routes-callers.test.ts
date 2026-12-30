import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { REPO_ROOT as ROOT, orchestratorDocs, skillGuideFiles } from '../helpers/repo';

/**
 * Who may steer ACE is canopy-web's decision — never a file in this repo.
 *
 * canopy routes every inbound turn and hands the session a caller envelope;
 * `canopy caller tier` (canopy `src/orchestrator/caller.py`) reads `granted_by`
 * and consults a repo `config/allowlist.txt` ONLY for an agent with no read
 * mode on canopy-web. ACE has one, so the allowlist granted nothing: Sophie
 * Feintuch's 2026-09-11 act-tier grant sat in it while every mail she sent was
 * confined to read mode (ace@ thread 1a10d0eb3419ae9f, 2026-10-07). The confined session
 * then promised "the ACE team will pick this up" — a team that has no queue.
 *
 * Pinned here: the allowlist stays gone, nothing names it as an authority, the
 * triage skill says canopy-web decides, and answer-caller commits nobody.
 *
 * ace#2389 (allowlist had no enforcement); dimagi-internal/canopy-web#1265
 * (member mail from an unaligned domain is silently demoted to contact).
 */

const read = (rel: string) => readFileSync(join(ROOT, rel), 'utf8');
const flat = (s: string) => s.replace(/\s+/g, ' ');

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(join(ROOT, dir))) {
    const rel = join(dir, name);
    if (statSync(join(ROOT, rel)).isDirectory()) walk(rel, out);
    else if (/\.(md|ts|py|sh|json|ya?ml)$/.test(name) || !name.includes('.')) out.push(rel);
  }
  return out;
}

describe('canopy-web decides who may steer ACE', () => {
  it('the repo allowlist stays retired', () => {
    expect(existsSync(join(ROOT, 'config/allowlist.txt'))).toBe(false);
  });

  it('no live doc or code names config/allowlist.txt as an authority', () => {
    const files = [
      'persona.md',
      ...['skills', 'agents', 'commands', 'lib', 'bin', 'hooks'].flatMap((d) => walk(d)),
      ...orchestratorDocs(),
    ];
    const hits = files.filter((f) => read(f).includes('config/allowlist.txt'));
    expect(hits.map((f) => relative(ROOT, join(ROOT, f)))).toEqual([]);
    // CLAUDE.md may name it once, as retired.
    const claude = read('CLAUDE.md');
    for (const line of claude.split('\n').filter((l) => l.includes('config/allowlist.txt'))) {
      expect(line).toMatch(/retired/);
    }
  });

  it('inbox-triage § Counterpart tiers says canopy-web decides and keeps correspond derived', () => {
    const doc = read('skills/inbox-triage/SKILL.md');
    const t = flat(doc.slice(doc.indexOf('## Counterpart tiers'), doc.indexOf('## Noise classification')));
    expect(t).toMatch(/canopy-web decides who may steer ACE/);
    expect(t).toContain('canopy caller tier --caller <path> --repo .');
    // Vocabulary: canopy-web decides in permissions; the granted_by list is obsolete.
    expect(t).toMatch(/\*\*permissions\*\*/);
    expect(t).toContain('`write`');
    expect(t).toMatch(/`profile`/);
    expect(t).toMatch(/`turn_mode`/);
    expect(t).toMatch(/Tier and turn mode are two independent axes/);
    expect(t).toMatch(/Trust the tier/);
    expect(t).toMatch(/`access: refused`[^.]*is never act/);
    expect(t).not.toMatch(/trust the envelope/);
    expect(t).not.toMatch(/full:<rule>/);
    expect(t).not.toMatch(/granted_by` is/);
    expect(t).toMatch(/\*\*Never\*\* run-state mutations/);
    expect(t).toMatch(/correspond-tier sender is \*derived, not maintained\*/);
    expect(t).toMatch(/this_message_grade/);
  });
});

describe('CLAUDE.md speaks the permissions vocabulary', () => {
  it('names permissions, profile, turn_mode and retires granted_by', () => {
    const c = flat(read('CLAUDE.md'));
    const para = c.slice(c.indexOf("Who may steer ACE is canopy-web's decision"), c.indexOf('A member is only recognised'));
    for (const w of ['`read`', '`write`', '`agent_edit`', '`admin`', '`own`', '`permissions`', '`profile`', '`turn_mode`'])
      expect(para, w).toContain(w);
    expect(para).toMatch(/owner > admin > editor > read_write > read_only/);
    expect(para).toMatch(/granted_by` list[^.]*is obsolete/);
    expect(para).not.toMatch(/`full:<rule>`\)\s*\*\*caller/);
    expect(para).toMatch(/trust the tier/);
    expect(para).not.toMatch(/trust the envelope/);
  });
});

describe('an unproven member is fixed at the domain, not hard-coded around', () => {
  // Jonathan, 2026-10-07: the unaligned-DKIM domain was fixed at its DNS; the docs
  // keep the general rule and must not grow per-domain workarounds.
  it('routing docs name no specific domain or signing host', () => {
    for (const f of ['CLAUDE.md', ...skillGuideFiles('inbox-triage'), 'skills/answer-caller/SKILL.md']) {
      expect(read(f), f).not.toMatch(/dimagi-associate\.com|gappssmtp/);
    }
  });
});

describe('answer-caller commits nobody to future work', () => {
  const body = () => read('skills/answer-caller/SKILL.md');

  it('never prescribes handing off to a team', () => {
    expect(body()).not.toMatch(/will pick (this|it) up/i);
    expect(body()).not.toMatch(/ACE team (will|can)/i);
  });

  it('requires a real review, not just the receipt', () => {
    expect(flat(body())).toMatch(/Review the draft yourself first/);
  });

  it('names the unproven-member case', () => {
    expect(flat(body())).toMatch(/already a member who couldn't be proven/);
  });
});
