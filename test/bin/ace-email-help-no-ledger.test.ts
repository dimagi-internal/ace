/**
 * `bin/ace-email --help` must not log a send attempt (ace#3503).
 *
 * The shim records every send to the pending-sends ledger just before it hands off to canopy,
 * and a help request passes every rail (it has no body and no links), so `--help` logged an empty
 * "send". `bin/ace-pending-sends --check` then failed every turn's close-out on mail that was never
 * sent. 19 such entries built up on the cloud runner between 2026-11-23 and 2026-11-30.
 *
 * Help is answered by canopy, which may be absent here, so this test asserts only on the ledger.
 * PATH and HOME are emptied of canopy so nothing can be sent. The positive control (a completed
 * send IS logged) lives in ace-email-ledger-after-send.test.ts, since a row now needs canopy's exit 0.
 */
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { repoPath } from '../helpers/repo';

const SHIM = repoPath('bin/ace-email');

function ledgerAfter(args: string[]): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ace-email-help-'));
  const ledger = path.join(dir, 'pending-sends.jsonl');
  spawnSync('python3', [SHIM, ...args], {
    encoding: 'utf8',
    // No canopy on PATH and an empty HOME (so the uv fallback finds no installed canopy plugin):
    // nothing can be sent, whatever the argv.
    env: {
      ...process.env,
      ACE_SEND_LEDGER: ledger,
      HOME: dir,
      PATH: path.dirname(process.execPath) + ':/usr/bin:/bin',
    },
    timeout: 20_000,
  });
  return fs.existsSync(ledger) ? fs.readFileSync(ledger, 'utf8') : '';
}

describe('ace-email help requests do not touch the send ledger', () => {
  it.each([['--help'], ['-h'], ['forward', '--help'], []])('argv %j logs nothing', (...args) => {
    expect(ledgerAfter(args as string[])).toBe('');
  });
});
