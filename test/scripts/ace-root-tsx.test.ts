/**
 * `bin/ace-root` / `bin/ace-tsx` — the one plugin-root resolver skills, commands
 * and agents call instead of the inline one-liner
 *
 *   ACE_ROOT="${CLAUDE_PLUGIN_ROOT:-$(python3 -c "…['ace@ace'][0]['installPath']")}"
 *
 * that used to be pasted ~72 times. That line hardcoded the `ace@ace` registry
 * key (ACE also installs as `ace@canopy-agents`, canopy#895) and the first array
 * entry. Controls below cover each resolution tier, the other-marketplace key,
 * a canopy CLAUDE_PLUGIN_ROOT being ignored, and ace-tsx's exec line (node +
 * cli.mjs, cwd untouched). A ratchet keeps the one-liner from coming back.
 *
 * CLASSIFICATION: unit-test truth — path resolution over a fixture filesystem.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { orchestratorDocs, REPO_ROOT } from '../helpers/repo';

const ACE_ROOT_BIN = join(REPO_ROOT, 'bin', 'ace-root');
const ACE_TSX_BIN = join(REPO_ROOT, 'bin', 'ace-tsx');

let dir: string;

function makeAceRoot(at: string, version: string, name = 'ace'): string {
  mkdirSync(join(at, '.claude-plugin'), { recursive: true });
  mkdirSync(join(at, 'scripts'), { recursive: true });
  mkdirSync(join(at, 'node_modules', 'tsx', 'dist'), { recursive: true });
  writeFileSync(join(at, '.claude-plugin', 'plugin.json'), JSON.stringify({ name, version }, null, 2));
  writeFileSync(join(at, 'scripts', 'hello.ts'), `// ${version}\n`);
  writeFileSync(
    join(at, 'node_modules', 'tsx', 'dist', 'cli.mjs'),
    'console.log(JSON.stringify({ tsx: import.meta.url, argv: process.argv.slice(2), cwd: process.cwd() }));\n',
  );
  return at;
}

function makeRegistry(entries: Record<string, string>): string {
  const p = join(dir, 'installed_plugins.json');
  const plugins = Object.fromEntries(
    Object.entries(entries).map(([k, installPath]) => [k, [{ scope: 'user', installPath, version: '0.13.9999' }]]),
  );
  writeFileSync(p, JSON.stringify({ version: 2, plugins }, null, 2));
  return p;
}

function env(opts: { registry?: string; pluginRoot?: string; home?: string } = {}): NodeJS.ProcessEnv {
  const e: NodeJS.ProcessEnv = {
    ...process.env,
    HOME: opts.home ?? join(dir, 'empty-home'),
    ACE_PLUGIN_REGISTRY: opts.registry ?? join(dir, 'no-such-registry.json'),
  };
  if (opts.pluginRoot) e.CLAUDE_PLUGIN_ROOT = opts.pluginRoot;
  else delete e.CLAUDE_PLUGIN_ROOT;
  return e;
}

function root(opts: Parameters<typeof env>[0] = {}) {
  const r = spawnSync('bash', [ACE_ROOT_BIN, '--source'], { env: env(opts), encoding: 'utf8' });
  return { status: r.status, out: r.stdout.trim(), source: r.stderr.trim().replace(/^ace-root: /, '') };
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ace-root-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('bin/ace-root', () => {
  it('prefers an ACE CLAUDE_PLUGIN_ROOT', () => {
    const a = makeAceRoot(join(dir, 'cpr'), '1.0.0');
    const b = makeAceRoot(join(dir, 'reg'), '2.0.0');
    expect(root({ pluginRoot: a, registry: makeRegistry({ 'ace@ace': b }) })).toEqual({
      status: 0, out: a, source: 'CLAUDE_PLUGIN_ROOT',
    });
  });

  it("ignores a CLAUDE_PLUGIN_ROOT that is another plugin's (canopy's)", () => {
    const canopy = makeAceRoot(join(dir, 'canopy'), '0.2.1', 'canopy');
    const b = makeAceRoot(join(dir, 'reg'), '2.0.0');
    expect(root({ pluginRoot: canopy, registry: makeRegistry({ 'ace@ace': b }) }).out).toBe(b);
  });

  it('reads the registry installPath for ace@ace', () => {
    const b = makeAceRoot(join(dir, 'reg'), '2.0.0');
    expect(root({ registry: makeRegistry({ 'ace@ace': b }) })).toEqual({
      status: 0, out: b, source: 'installed_plugins.json',
    });
  });

  it('reads an ace@<other marketplace> key — the case the inline one-liner could not', () => {
    const b = makeAceRoot(join(dir, 'agents'), '2.0.0');
    expect(root({ registry: makeRegistry({ 'canopy@canopy': join(dir, 'x'), 'ace@canopy-agents': b }) }).out).toBe(b);
  });

  it('falls back to the newest plugin cache dir when the registry is missing', () => {
    const home = join(dir, 'home');
    makeAceRoot(join(home, '.claude', 'plugins', 'cache', 'ace', 'ace', '0.13.9'), '0.13.9');
    const newest = makeAceRoot(join(home, '.claude', 'plugins', 'cache', 'ace', 'ace', '0.13.10'), '0.13.10');
    expect(root({ home })).toEqual({ status: 0, out: newest, source: 'plugin-cache-newest' });
  });

  it("falls back to its own checkout last (a dev worktree with no install)", () => {
    expect(root()).toEqual({ status: 0, out: REPO_ROOT, source: 'script-self-dir' });
  });
});

describe('bin/ace-tsx', () => {
  it('execs node <root>/node_modules/tsx/dist/cli.mjs <root>/<script> without changing cwd', () => {
    const b = makeAceRoot(join(dir, 'reg'), '2.0.0');
    const cwd = mkdtempSync(join(dir, 'cwd-'));
    const r = spawnSync('bash', [ACE_TSX_BIN, 'scripts/hello.ts', '--flag', 'rel/file'], {
      env: env({ registry: makeRegistry({ 'ace@ace': b }) }),
      encoding: 'utf8',
      cwd,
    });
    expect(r.status, r.stderr).toBe(0);
    const got = JSON.parse(r.stdout);
    expect(got.tsx).toBe(`file://${join(b, 'node_modules', 'tsx', 'dist', 'cli.mjs')}`);
    expect(got.argv).toEqual([join(b, 'scripts', 'hello.ts'), '--flag', 'rel/file']);
    expect(got.cwd).toBe(cwd);
  });

  it('says which copy it ran when started in another ACE checkout', () => {
    const installed = makeAceRoot(join(dir, 'reg'), '2.0.0');
    const clone = makeAceRoot(join(dir, 'clone'), '3.0.0');
    const go = (script: string, cwd: string) => spawnSync('bash', [ACE_TSX_BIN, script], {
      env: env({ registry: makeRegistry({ 'ace@ace': installed }) }), encoding: 'utf8', cwd,
    });
    const r = go('scripts/hello.ts', clone);
    expect(JSON.parse(r.stdout).argv).toEqual([join(installed, 'scripts', 'hello.ts')]);
    expect(r.stderr).toContain(`running the installed copy, ${join(installed, 'scripts', 'hello.ts')}`);
    expect(r.stderr).toContain(`ace-tsx ${join(clone, 'scripts', 'hello.ts')}`);
    // Nothing to say when there is only one copy it could mean.
    expect(go(join(clone, 'scripts', 'hello.ts'), clone).stderr).toBe('');
    expect(go('scripts/hello.ts', installed).stderr).toBe('');
    expect(go('scripts/hello.ts', dir).stderr).toBe('');
  });

  it('fails loud on a script missing from the root', () => {
    const b = makeAceRoot(join(dir, 'reg'), '2.0.0');
    const r = spawnSync('bash', [ACE_TSX_BIN, 'scripts/nope.ts'], {
      env: env({ registry: makeRegistry({ 'ace@ace': b }) }),
      encoding: 'utf8',
    });
    expect(r.status).toBe(2);
    expect(r.stderr).toMatch(/not found under the ACE root/);
  });
});

describe('the inline one-liner stays gone from skills/, commands/, agents/ and the orchestrator docs', () => {
  // Every hand-written registry lookup pinned to `ace@ace` + the first entry:
  //   python3 … d['plugins']['ace@ace'][0]['installPath']
  //   node -e … d.plugins['ace@ace'][0].installPath  (or .version)
  const ONE_LINER = /\['ace@ace'\]\[0\]/;
  // Executing the plugin cache's dereferenced .bin/tsx copy (ace#2252).
  const BIN_TSX = /^\s*"?\$\{?\w+\}?\/node_modules\/\.bin\/tsx"?\s/;
  function* md(d: string): Generator<string> {
    for (const e of readdirSync(d)) {
      const p = join(d, e);
      if (statSync(p).isDirectory()) yield* md(p);
      else if (e.endsWith('.md')) yield p;
    }
  }
  // The render-reset command canopy's recorder runs via `sh -c` from another
  // repo, where plugin bin/ is NOT on PATH — it must stay self-resolving and
  // mirrors lib/labs-run-state-reset.ts ACE_INSTALLED_ROOT_SHELL_EXPR (ace#2351).
  // commands/update.md IS the updater: it rewrites the `ace@ace` registry entry
  // it reads back, so a resolver would be the wrong tool there.
  const ALLOWED = new Set([
    'skills/demo-data-setup/SKILL.md',
    'skills/demo-data-setup-qa/SKILL.md',
    'commands/update.md',
  ]);
  const files = (): string[] => [
    ...['skills', 'commands', 'agents', 'playbook'].flatMap((d) => [...md(join(REPO_ROOT, d))]),
    ...orchestratorDocs().map((r) => join(REPO_ROOT, r)),
  ];
  it('the pattern catches both shapes that shipped (positive controls)', () => {
    expect(`python3 -c "…print(d['plugins']['ace@ace'][0]['installPath'])"`).toMatch(ONE_LINER);
    expect(`node -e "…console.log(d.plugins['ace@ace'][0].version)"`).toMatch(ONE_LINER);
    expect(`"$ACE_ROOT/node_modules/.bin/tsx" -e "`).toMatch(BIN_TSX);
    expect(`node "$ACE_ROOT/node_modules/tsx/dist/cli.mjs" -e "`).not.toMatch(BIN_TSX);
    expect(files().some((f) => f.endsWith('docs/orchestrator-reference.md'))).toBe(true);
  });
  it('no markdown resolves the root by hand — call `ace-root` / `ace-tsx`', () => {
    const hits: string[] = [];
    for (const f of files()) {
      if (/CHANGELOG\.md$|\/_changelogs\//.test(f)) continue; // history quotes the old line
      if (ALLOWED.has(f.slice(REPO_ROOT.length + 1))) continue;
      readFileSync(f, 'utf8').split('\n').forEach((l, i) => {
        if (ONE_LINER.test(l) || BIN_TSX.test(l)) hits.push(`${f.slice(REPO_ROOT.length + 1)}:${i + 1}`);
      });
    }
    expect(hits, hits.join('\n')).toEqual([]);
  });
});

describe('the live-MCP `$PPID` check', () => {
  // Cache path is plugins/cache/<marketplace>/ace/<version>/ — `ace@ace` and
  // `ace@canopy-agents` both. The old `ace/ace/0\.…` grep printed nothing for
  // the second. CLAUDE.md and the orchestrator carry the same line; keep them so.
  const line = (rel: string) =>
    readFileSync(join(REPO_ROOT, rel), 'utf8').split('\n').find((l) => l.startsWith('ps -eo ppid,command'));
  it('is identical in CLAUDE.md and agents/ace-orchestrator.md and matches any marketplace', () => {
    const a = line('CLAUDE.md');
    const b = line('agents/ace-orchestrator.md');
    expect(a).toBeTruthy();
    expect(b).toBe(a);
    const pat = /grep -o "([^"]+)"/.exec(a!)![1];
    const re = new RegExp(pat);
    for (const mp of ['ace', 'canopy-agents']) {
      const cmd = `node /home/u/.claude/plugins/cache/${mp}/ace/0.13.2509/mcp/connect-server.ts`;
      expect(cmd.match(re)?.[0]).toBe(`cache/${mp}/ace/0.13.2509`);
    }
    expect('node /home/u/.claude/plugins/cache/canopy/canopy/0.2.9/x.ts').not.toMatch(re);
  });
});
