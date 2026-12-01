/**
 * One live dispatch per (run, phase) — the CLI a phase agent runs over a LOCAL
 * copy of `run_state.yaml` (read with `drive_read_file writeToPath`, which also
 * returns the `revisionVersion` the write must pass as `ifMatchRevisionId`).
 * Pure, no network. Logic + rationale: lib/phase-dispatch-claim.ts (ace#3352).
 *
 *   npx tsx scripts/phase-dispatch-claim.ts <plan|verify|heartbeat|release> \
 *     --run-state <local run_state.yaml> --phase <phase> [--id <dispatch id>] \
 *     [--session <id>] [--supersedes <dispatch id>] [--outcome <done|partial|blocked|halted>] \
 *     [--patch-out <path>] [--now <ISO>]
 *
 * `plan` without `--id` mints one (`<phase>-<UTC stamp>Z-<6 hex>`); every later
 * call passes it back. `--session` defaults to $CLAUDE_CODE_SESSION_ID.
 * Prints one JSON object. Exit 0 = go ahead — if it carries `patch`, it was
 * also written to `--patch-out`: send that file to `update_yaml_file`
 * (`localFilePath`, `merge: "deep"`, `ifMatchRevisionId`). Exit 3 = refused
 * (`DISPATCH_CLAIM_HELD`) or lost (`DISPATCH_CLAIM_LOST`): stop, write nothing.
 * Exit 2 = usage / unreadable file.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import YAML from 'yaml';
import { dispatchClaimCommand, type DispatchClaimCommand } from '../lib/phase-dispatch-claim.js';

function arg(name: string): string | undefined {
  const argv = process.argv.slice(2);
  const i = argv.indexOf(name);
  return i === -1 ? undefined : argv[i + 1];
}

function main(): number {
  try {
    const command = process.argv[2] as DispatchClaimCommand;
    if (!['plan', 'verify', 'heartbeat', 'release'].includes(command)) {
      throw new Error('first argument must be plan | verify | heartbeat | release');
    }
    const path = arg('--run-state');
    const phase = arg('--phase');
    if (!path || !phase) throw new Error('--run-state and --phase are required');
    let id = arg('--id');
    if (!id) {
      if (command !== 'plan') throw new Error(`${command} needs --id (the one plan printed)`);
      const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15);
      id = `${phase}-${stamp}Z-${randomBytes(3).toString('hex')}`;
    }
    const text = readFileSync(path, 'utf8').replace(/\r\n/g, '\n');
    const runState = text.trim() ? YAML.parse(text) : {};
    const nowArg = arg('--now');
    const r = dispatchClaimCommand({
      command,
      runState,
      phase,
      id,
      session: arg('--session') ?? process.env.CLAUDE_CODE_SESSION_ID ?? undefined,
      supersedes: arg('--supersedes'),
      outcome: arg('--outcome'),
      now: nowArg ? new Date(nowArg) : new Date(),
    });
    const patchOut = arg('--patch-out');
    if (r.patch && patchOut) writeFileSync(patchOut, JSON.stringify(r.patch, null, 2));
    process.stdout.write(JSON.stringify({ ...r, patch_file: r.patch ? patchOut ?? null : null }, null, 2) + '\n');
    return r.exitCode;
  } catch (e) {
    process.stdout.write(JSON.stringify({ status: 'fail', message: e instanceof Error ? e.message : String(e) }) + '\n');
    return 2;
  }
}

process.exit(main());
