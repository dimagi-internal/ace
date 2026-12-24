import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { repoPath } from '../helpers/repo';
import { TSX } from '../helpers/tsx';

function run(args: string[]) {
  const env = { ...process.env, GITHUB_STEP_SUMMARY: '' };
  return spawnSync(process.execPath, args, { encoding: 'utf8', env });
}

describe('scripts/check-version-files.mjs', () => {
  function repo(over: { plugin?: string; market?: string; pkg?: string; lock?: string; lockRoot?: string } = {}) {
    const dir = mkdtempSync(join(tmpdir(), 'version-files-'));
    mkdirSync(join(dir, '.claude-plugin'));
    const put = (f: string, v: unknown) => writeFileSync(join(dir, f), JSON.stringify(v));
    writeFileSync(join(dir, 'VERSION'), '1.2.3\n');
    put('.claude-plugin/plugin.json', { version: over.plugin ?? '1.2.3' });
    put('.claude-plugin/marketplace.json', { plugins: [{ version: over.market ?? '1.2.3' }] });
    put('package.json', { version: over.pkg ?? '1.2.3' });
    put('package-lock.json', { version: over.lock ?? '1.2.3', packages: { '': { version: over.lockRoot ?? '1.2.3' } } });
    return run([repoPath('scripts/check-version-files.mjs'), dir]);
  }

  it('passes when every file agrees', () => {
    expect(repo().status).toBe(0);
  });

  it.each([
    ['plugin', '.claude-plugin/plugin.json'],
    ['market', '.claude-plugin/marketplace.json'],
    ['pkg', 'package.json'],
    ['lock', 'package-lock.json'],
    ['lockRoot', 'package-lock.json'],
  ])('fails, naming the file, when %s lags behind', (key, file) => {
    const r = repo({ [key]: '1.2.2' });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain(`::error::${file} says`);
  });
});

describe('scripts/ci-advisory-report.ts', () => {
  function report(content?: unknown) {
    const dir = mkdtempSync(join(tmpdir(), 'advisory-'));
    const json = join(dir, 'advisory.json');
    if (content) writeFileSync(json, JSON.stringify(content));
    const md = join(dir, 'advisory.md');
    const r = run([...TSX, repoPath('scripts/ci-advisory-report.ts'), json, '--markdown', md]);
    return { ...r, md: readFileSync(md, 'utf8') };
  }
  const file = (status: string, assertionResults: unknown[], message = '') => ({ name: 'a.test.ts', status, message, assertionResults });

  it('warns on one escaped line and still exits 0', () => {
    const r = report({
      testResults: [
        file('failed', [
          { fullName: 'says so', status: 'failed', failureMessages: ['100% wrong\nsecond line'] },
          { fullName: 'fine', status: 'passed' },
        ]),
      ],
    });
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/^::warning .*says so: 100%25 wrong%0Asecond line$/m);
    expect(r.stdout).toContain('1 advisory check(s) failed.');
    expect(r.md).toContain('says so');
  });

  it('reports a file that did not load, and a run that wrote no report', () => {
    expect(report({ testResults: [file('failed', [], 'Cannot find module')] }).md).toContain('Cannot find module');
    expect(report().md).toContain('did not run');
  });

  it('writes an empty list when every check passes, so the kept issue can close', () => {
    expect(report({ testResults: [file('passed', [{ fullName: 'fine', status: 'passed' }])] }).md).toBe('');
  });
});
