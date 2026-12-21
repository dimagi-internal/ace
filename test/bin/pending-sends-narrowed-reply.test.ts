/**
 * A narrowed reply (`--reply-to-message-id` without `--reply-all`) must be logged as a reply, and
 * `bin/ace-pending-sends --ack <message-id>` must clear it.
 *
 * canopy accepts `--thread-id` only with `--reply-all`, so a reply to fewer people than the thread
 * (e.g. "take this offline with me") carries just `--reply-to-message-id`. The ledger read only
 * `--thread-id`, so it listed such a reply as `thread (new)` and `--ack <thread-id>` cleared
 * nothing. Seen twice on 2026-12-05, thread 1a24385eed339459.
 */
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';

const SHIM = path.resolve(__dirname, '..', '..', 'bin', 'ace-email');
const TOOL = path.resolve(__dirname, '..', '..', 'bin', 'ace-pending-sends');

describe('send ledger: narrowed replies', () => {
  it('records --reply-to-message-id, lists it as a reply, and acks by that id', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ace-email-narrow-'));
    const ledger = path.join(dir, 'pending-sends.jsonl');
    const body = path.join(dir, 'body.txt');
    fs.writeFileSync(body, 'Hello, no links here.\n');
    // A fake canopy that reports success: the ledger logs only completed sends (ace#3624), and
    // nothing real can be sent.
    const bin = path.join(dir, 'bin');
    fs.mkdirSync(bin);
    fs.writeFileSync(path.join(bin, 'canopy'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
    const env = {
      ...process.env,
      ACE_SEND_LEDGER: ledger,
      HOME: dir,
      PATH: `${bin}:${path.dirname(process.execPath)}:/usr/bin:/bin`,
    };
    spawnSync(
      'python3',
      [SHIM, '--to', 'someone@example.org', '--subject', 'Re: x', '--reply-to-message-id', '1a2438fd092d0e4c', '--narrow', '--body-file', body],
      { encoding: 'utf8', env, timeout: 20_000 },
    );
    const entry = JSON.parse(fs.readFileSync(ledger, 'utf8').trim().split('\n').pop() as string);
    expect(entry.reply_to_message_id).toBe('1a2438fd092d0e4c');

    const listing = spawnSync('python3', [TOOL], { encoding: 'utf8', env });
    expect(listing.stdout).toContain('reply to message 1a2438fd092d0e4c (not a thread id)');
    expect(listing.stdout).not.toContain('thread (new)');

    const ack = spawnSync('python3', [TOOL, '--ack', '1a2438fd092d0e4c'], { encoding: 'utf8', env });
    expect(ack.stdout).toContain('acknowledged 1 send(s)');
    expect(spawnSync('python3', [TOOL, '--check'], { encoding: 'utf8', env }).status).toBe(0);
  });
});
