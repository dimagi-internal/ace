/**
 * `run-media-prepare.ts` must leave the prepared file in `--out-dir` on EVERY
 * success path, including `pass_through` (ace#3358).
 *
 * `skills/app-media-coverage` step 7 uploads "the prepared file" from
 * `$WORK/prepared`. The resize path wrote there; the pass_through path (a file
 * already within budget) wrote nothing and reported the source path, so a
 * caller reading `--out-dir` found no file and uploaded `undefined`
 * (smallholder-seasonal/20261030-2104).
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

let dir: string;

function prepare(input: string, outDir: string): Record<string, unknown> {
  const out = execFileSync(
    'npx',
    ['tsx', join(REPO, 'scripts', 'run-media-prepare.ts'), input, '--out-dir', outDir],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], cwd: REPO },
  );
  return JSON.parse(out);
}

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'ace-media-pass-'));
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('run-media-prepare pass_through', () => {
  it('copies a within-budget file into --out-dir and reports that path', () => {
    const src = join(dir, 'src', 'small.png');
    mkdirSync(dirname(src), { recursive: true });
    const bytes = Buffer.from('not-really-a-png-but-within-budget');
    writeFileSync(src, bytes);
    const outDir = join(dir, 'prepared');

    const result = prepare(src, outDir);

    expect(result.action).toBe('pass_through');
    expect(result.path).toBe(join(outDir, 'small.png'));
    expect(existsSync(result.path as string)).toBe(true);
    expect(readFileSync(result.path as string).equals(bytes)).toBe(true);
    expect(result.bytes).toBe(bytes.length);
    // The source is left untouched.
    expect(existsSync(src)).toBe(true);
  });

  it('does not copy onto itself when the source already sits in --out-dir', () => {
    const outDir = join(dir, 'already');
    mkdirSync(outDir, { recursive: true });
    const src = join(outDir, 'here.png');
    writeFileSync(src, Buffer.from('already-prepared'));

    const result = prepare(src, outDir);

    expect(result.action).toBe('pass_through');
    expect(resolve(result.path as string)).toBe(resolve(src));
    expect(readFileSync(src, 'utf8')).toBe('already-prepared');
  });
});
