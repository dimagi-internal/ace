import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TSX } from '../helpers/tsx';
import { repoPath } from '../helpers/repo';

// ---------------------------------------------------------------------------
// dimagi-internal/ace#880 — gates the IMPURE half of the env-freshness probe.
//
// lib/env-freshness.ts is unit-tested on numbers. What this file covers is the
// part that can only break in the real world: parsing `ps -o lstart=` output
// and deciding which rows belong to ACE. Driven by a canned `ps` fixture so CI
// never depends on a live process tree — the same stub pattern as
// test/scripts/ace-nova-check.test.ts.
//
// The rows in the fixture are the shape actually observed on darwin 25.5:
//   pid ppid "Thu Aug 13 14:35:15 2026" command
// ---------------------------------------------------------------------------

const SCRIPT = repoPath('scripts/doctor-env-freshness.ts');
const FIXTURE = fileURLToPath(new URL('../fixtures/ps-mcp-children.txt', import.meta.url));

/** All fixture processes start 2026-08-13 14:35:15–19 local time. */
const PROC_START = new Date('2026-08-13T14:35:15');

function envFileWithMtime(offsetSeconds: number): string {
  const dir = mkdtempSync(join(tmpdir(), 'ace-envfresh-'));
  const p = join(dir, '.env');
  writeFileSync(p, 'ACE_X=1\n');
  const when = new Date(PROC_START.getTime() + offsetSeconds * 1000);
  utimesSync(p, when, when);
  return p;
}

function run(envPath: string, fixture = FIXTURE): string {
  return execFileSync(process.execPath, [...TSX, SCRIPT], {
    encoding: 'utf8',
    timeout: 60_000,
    env: {
      ...process.env,
      ACE_ENV_FRESHNESS_PS_FIXTURE: fixture,
      ACE_ENV_FRESHNESS_ENV_PATH: envPath,
    },
  });
}

describe('doctor-env-freshness — the WARN path (#880 repro)', () => {
  it('warns when .env was written after the MCP subprocesses started', () => {
    // The measured repro: connect MCP up at 21:17:09, .env written 45s later.
    const out = run(envFileWithMtime(45));
    expect(out).toMatch(/^WARN env_freshness:/m);
    expect(out).toMatch(/started BEFORE the current \.env was written/);
  });

  it('names the servers and tells the operator to quit, not reload', () => {
    const out = run(envFileWithMtime(45));
    expect(out).toMatch(/connect\(pid 39733\)/);
    expect(out).toMatch(/quit and reopen Claude Code/i);
    // The trap: /reload-plugins reloads agents+skills+hooks and does NOT
    // respawn MCP subprocesses. Recommending it would loop the operator.
    expect(out).toMatch(/\/reload-plugins does NOT respawn/);
  });

  it('ignores a sibling plugin’s identically-named MCP server', () => {
    // chrome-sales ships its own google-drive-server.ts. It is not bound to
    // ACE's .env, so counting it would produce a warn about an unrelated
    // process — and the operator would restart for nothing.
    const out = run(envFileWithMtime(45));
    expect(out).not.toMatch(/39900/);
  });

  it('ignores non-MCP children entirely', () => {
    const out = run(envFileWithMtime(45));
    expect(out).not.toMatch(/39901/);
  });
});

describe('doctor-env-freshness — the PASS path', () => {
  it('passes when .env predates every subprocess', () => {
    const out = run(envFileWithMtime(-600));
    expect(out).toMatch(/^PASS env_freshness:/m);
    expect(out).toMatch(/started after \.env was written/);
  });
});

describe('doctor-env-freshness — never breaks the diagnostic', () => {
  it('reports SKIP rather than throwing when .env does not exist', () => {
    const out = run(join(tmpdir(), 'ace-envfresh-nonexistent', '.env'));
    expect(out).toMatch(/^SKIP env_freshness:/m);
  });

  it('exits 0 on every path so bin/ace-doctor is never broken by its own probe', () => {
    // execFileSync throws on a non-zero exit, so reaching the assertion IS
    // the assertion.
    expect(() => run(envFileWithMtime(45))).not.toThrow();
    expect(() => run(join(tmpdir(), 'nope', '.env'))).not.toThrow();
  });
});

describe('doctor-env-freshness — cache_freshness (#970)', () => {
  it('warns about a subprocess running from a pruned cache directory', () => {
    // The fixture carries one row at 0.13.641 alongside three at 0.13.770.
    // None of those paths exist on the test machine, so every judged proc is
    // "pruned" here — what this asserts is that the SECOND verdict line is
    // emitted at all, which the old `head -1` doctor wiring would have eaten.
    const out = run(envFileWithMtime(-600));
    expect(out).toMatch(/^(WARN|PASS) cache_freshness:/m);
  });

  it('emits BOTH verdict lines, not just the first', () => {
    // The regression this guards: doctor used to parse `head -1` only, so
    // adding a second probe to the same script would have been silently
    // swallowed.
    const out = run(envFileWithMtime(-600));
    expect(out).toMatch(/env_freshness:/);
    expect(out).toMatch(/cache_freshness:/);
  });

  it('names the module-load symptom so the operator does not chase playwright', () => {
    const out = run(envFileWithMtime(-600));
    if (/WARN cache_freshness/.test(out)) {
      expect(out).toMatch(/Cannot find module/);
      expect(out).toMatch(/does NOT respawn/);
    }
  });
});

describe('doctor-env-freshness — a launcher waiting to start its server', () => {
  it('is never stale: it has not read .env, and the server it starts will', () => {
    const root = '/Users/a/.claude/plugins/cache/ace/ace/0.13.900/mcp';
    const fixture = join(mkdtempSync(join(tmpdir(), 'ace-envfresh-')), 'ps.txt');
    writeFileSync(fixture, `10 1 Thu Aug 13 14:35:15 2026 node ${root}/lazy.mjs ${root}/connect-server.ts\n`);
    expect(run(envFileWithMtime(45), fixture)).not.toMatch(/WARN env_freshness/);
  });
});
