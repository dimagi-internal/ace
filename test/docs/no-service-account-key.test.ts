import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * ACE has NO Google service-account key (ace#3310): ace-gdrive, ace-decisions
 * and every script sign in as ace@ with the token `canopy cred google-token
 * --agent ace` keeps (`lib/ace-google-auth.ts`, `AceGoogleAuth`). ace#3310
 * switched the MCP servers, but ~20 scripts kept looking for
 * `gws-sa-key.json`, so on any machine set up since they failed with
 * "no Drive service-account key (gws-sa-key.json) — run /ace:setup" — observed
 * 2026-12-01 on a cloud runner running `scripts/gdoc-tab.ts` for an
 * eoi-round-review (ace#3535). clone-run, clone-asset-rewrite,
 * clone-drive-readback and release-readiness sat on the release path.
 *
 * This ratchet fails on any NON-comment line in ACE's code that looks up the
 * retired key (`gws-sa-key`, `GOOGLE_APPLICATION_CREDENTIALS`) or loads a
 * service-account key (`keyFile:`, `new google.auth.GoogleAuth(…)`, `JWT`,
 * `fromJSON`). Comments may still describe the retirement. In skill/command
 * prose, a line naming the key must also say it is retired (cite ace#3310).
 *
 * Negative controls: the detector is run against code captured verbatim from
 * origin/main before the fix (test/fixtures/sa-key-lookup/).
 */

const repoRoot = new URL('../..', import.meta.url).pathname;

const CODE_DIRS = ['scripts', 'lib', 'bin', 'mcp', 'hooks'];
const PROSE_DIRS = ['skills', 'commands'];
const CODE_EXT = /\.(?:ts|mts|mjs|cjs|js|sh|py)$/;

const SA_KEY_USE: { name: string; re: RegExp }[] = [
  { name: 'gws-sa-key lookup', re: /gws-sa-key/ },
  { name: 'GOOGLE_APPLICATION_CREDENTIALS', re: /GOOGLE_APPLICATION_CREDENTIALS/ },
  { name: 'keyFile: option', re: /\bkeyFile\s*:/ },
  { name: 'GoogleAuth construction', re: /\bnew\s+(?:google\.auth\.)?GoogleAuth\s*\(/ },
  { name: 'JWT client', re: /\b(?:google\.auth\.JWT|new\s+JWT)\s*\(/ },
  { name: 'credentials fromJSON', re: /\bfromJSON\s*\(/ },
];

/** Strip comment-only lines and trailing ` // …` / ` # …` comments. */
function codeOnly(line: string): string {
  const t = line.trim();
  if (t.startsWith('//') || t.startsWith('*') || t.startsWith('/*') || t.startsWith('#')) return '';
  return line.replace(/\s\/\/\s.*$/, '').replace(/\s#\s.*$/, '');
}

/** Every `file:line [kind]` in `source` that uses a service-account key. */
export function findServiceAccountKeyUses(file: string, source: string): string[] {
  const hits: string[] = [];
  source.split('\n').forEach((line, i) => {
    const code = codeOnly(line);
    if (!code) return;
    for (const { name, re } of SA_KEY_USE) {
      if (re.test(code)) hits.push(`${file}:${i + 1} [${name}] ${line.trim()}`);
    }
  });
  return hits;
}

function filesUnder(dir: string, keep: (name: string, full: string) => boolean): string[] {
  const out: string[] = [];
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (entry === 'node_modules' || entry === 'test' || entry === '__tests__') continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...filesUnder(full, keep));
    else if (keep(entry, full) && !/\.test\.[a-z]+$/.test(entry)) out.push(full);
  }
  return out;
}

const rel = (abs: string) => abs.slice(repoRoot.length).replace(/^\//, '');

describe('no service-account key (ace#3310, ace#3535)', () => {
  it('the detector catches the pre-fix lookups captured from origin/main', () => {
    const fixtures = join(repoRoot, 'test/fixtures/sa-key-lookup');
    for (const name of ['release-readiness.ts.txt', 'clone-run.ts.txt', 'gdoc-tab-key-override.ts.txt']) {
      const hits = findServiceAccountKeyUses(name, readFileSync(join(fixtures, name), 'utf8'));
      expect(hits.length, name).toBeGreaterThan(0);
    }
    const rr = findServiceAccountKeyUses('rr', readFileSync(join(fixtures, 'release-readiness.ts.txt'), 'utf8'));
    expect(rr.some((h) => h.includes('[gws-sa-key lookup]'))).toBe(true);
    expect(rr.some((h) => h.includes('[keyFile: option]'))).toBe(true);
    // The gdoc-tab override was the GoogleAuth({ keyFile }) shape, no gws-sa-key string.
    const gt = findServiceAccountKeyUses('gt', readFileSync(join(fixtures, 'gdoc-tab-key-override.ts.txt'), 'utf8'));
    expect(gt.some((h) => h.includes('[GoogleAuth construction]'))).toBe(true);
  });

  it('comments describing the retirement are allowed', () => {
    const src = [
      ' * This replaces the old service-account key (`gws-sa-key.json`):',
      '// GOOGLE_APPLICATION_CREDENTIALS is gone',
      '  /-key\\.json$/i,                 // gws-sa-key.json',
      '# no service-account key (ace#3310)',
      'const auth = new AceGoogleAuth();',
    ].join('\n');
    expect(findServiceAccountKeyUses('x', src)).toEqual([]);
  });

  it('no ACE code looks up or loads a service-account key', () => {
    const hits: string[] = [];
    for (const dir of CODE_DIRS) {
      const files = filesUnder(join(repoRoot, dir), (name, full) =>
        CODE_EXT.test(name) || (dir === 'bin' && !name.includes('.') && statSync(full).isFile()),
      );
      for (const f of files) hits.push(...findServiceAccountKeyUses(rel(f), readFileSync(f, 'utf8')));
    }
    expect(
      hits.join('\n'),
      'ACE has no service-account key (ace#3310). Sign in with `new AceGoogleAuth()` from lib/ace-google-auth.ts.',
    ).toBe('');
  });

  it('skill and command prose names the key only to say it is retired', () => {
    const hits: string[] = [];
    for (const dir of PROSE_DIRS) {
      for (const f of filesUnder(join(repoRoot, dir), (name) => name.endsWith('.md'))) {
        readFileSync(f, 'utf8')
          .split('\n')
          .forEach((line, i) => {
            if (/gws-sa-key|GOOGLE_APPLICATION_CREDENTIALS/.test(line) && !/retire|ace#3310|ace#3535/i.test(line)) {
              hits.push(`${rel(f)}:${i + 1} ${line.trim()}`);
            }
          });
      }
    }
    expect(hits.join('\n'), 'Point readers at ace@ token auth (lib/ace-google-auth.ts) instead.').toBe('');
  });
});
