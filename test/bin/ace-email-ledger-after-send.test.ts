/**
 * `bin/ace-email` logs a send to the pending-sends ledger only after canopy completes it
 * (ace#3624, ace#3648).
 *
 * The shim used to write the ledger row just before `exec`, so an attempt canopy refused (a
 * missing review receipt, a canopy-side rail) was logged as a send. On 2026-12-21 a daily turn
 * found two rows with the same body 10 s apart on thread 1a23dde8fa2d049b, which holds exactly
 * one delivered ACE message, and had to reconcile eight rows by hand.
 *
 * A fake `canopy` on PATH stands in for the engine: exit 0 is a completed send, exit 1 a refusal.
 */
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { repoPath } from '../helpers/repo';

const SHIM = repoPath('bin/ace-email');

function run(canopyExit: number): { ledger: string; status: number | null } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ace-email-ledger-'));
  const bin = path.join(dir, 'bin');
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'canopy'), `#!/bin/sh\nexit ${canopyExit}\n`, { mode: 0o755 });
  const body = path.join(dir, 'body.txt');
  fs.writeFileSync(body, 'Hello, no links here.\n');
  const ledger = path.join(dir, 'pending-sends.jsonl');
  const res = spawnSync(
    'python3',
    [SHIM, '--to', 'someone@example.org', '--subject', 'x', '--body-file', body],
    {
      encoding: 'utf8',
      env: {
        ...process.env,
        ACE_SEND_LEDGER: ledger,
        HOME: dir,
        PATH: `${bin}:${path.dirname(process.execPath)}:/usr/bin:/bin`,
      },
      timeout: 20_000,
    },
  );
  return { ledger: fs.existsSync(ledger) ? fs.readFileSync(ledger, 'utf8') : '', status: res.status };
}

describe('ace-email records a send only when canopy completes it', () => {
  it('canopy exits 0: the send is logged', () => {
    const { ledger, status } = run(0);
    expect(status).toBe(0);
    expect(ledger).toContain('someone@example.org');
  });

  it('canopy refuses (exit 1): nothing is logged and the exit code passes through', () => {
    const { ledger, status } = run(1);
    expect(status).toBe(1);
    expect(ledger).toBe('');
  });
});
