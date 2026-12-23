#!/usr/bin/env -S ace-tsx
/**
 * Freeze a simulation step's numbers as a Labs saved run (skills/simulation-build).
 *
 *   # once per program: the generic simulation report workflow
 *   ace-tsx scripts/simulation-freeze.ts create --program <id> --opp <opportunity id> --name "<title>"
 *
 *   # per step: one saved run holding that step's state
 *   ace-tsx scripts/simulation-freeze.ts freeze --program <id> --workflow <id> --state <step.json> \
 *     --name "Day 34: Code Round 1" [--period <YYYY-MM-DD>]
 *
 *   # bring an existing workflow's render up to the current template
 *   ace-tsx scripts/simulation-freeze.ts render --program <id> --workflow <id> --version <current version>
 *
 * `create` makes a program-owned workflow whose render is templates/labs/simulation-state.jsx and
 * whose runs are completable from state alone (snapshot_inputs state_keys ["sim"]). Labs refuses
 * to complete a run of a workflow with no opportunity ("run has no opportunity", 10 Dec 2026), so
 * `--opp` is required: any opportunity of the program, e.g. its demo opp.
 *
 * `freeze` checks the state (lib/simulation-state.ts), creates a run with `{sim: <state>}`, and
 * completes it as a snapshot. It prints the saved run's page, with the `program_id` it needs to
 * open: give that URL to the step's panel as `url:` and `snapshot:`.
 */
import { isMain } from '../lib/is-main.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { loadPluginEnv } from '../lib/load-plugin-env.js';
import { makeLabsCall } from '../lib/labs-rpc.js';
import { assertSimState, savedRunUrl } from '../lib/simulation-state.js';

loadPluginEnv(import.meta.url);

export const TEMPLATE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'templates', 'labs', 'simulation-state.jsx');

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function num(name: string): number {
  const v = Number(arg(name));
  if (!Number.isInteger(v) || v <= 0) throw new Error(`--${name} <id> is required`);
  return v;
}

/** The arguments that create the generic simulation report workflow on a program. */
export function createArgs(programId: number, oppId: number, name: string, renderCode: string): Record<string, unknown> {
  return {
    program_id: programId,
    name,
    description: 'ACE simulation report: one saved run per simulation step (skills/simulation-build).',
    opportunity_ids: [oppId],
    render_code: renderCode,
    snapshot_inputs: { pipelines: [], workers: false, state_keys: ['sim'] },
  };
}

async function main() {
  const cmd = process.argv[2];
  const call = makeLabsCall();
  const programId = num('program');
  if (cmd === 'create') {
    const name = arg('name');
    if (!name) throw new Error('--name "<title>" is required');
    const r = await call('workflow_create', createArgs(programId, num('opp'), name, fs.readFileSync(TEMPLATE, 'utf8')));
    console.log(JSON.stringify({ workflow_id: r.workflow_id, render_code_version: r.render_code_version,
      url: `https://labs.connect.dimagi.com/labs/workflow/${r.workflow_id}/?program_id=${programId}` }, null, 2));
    return;
  }
  if (cmd === 'render') {
    const r = await call('workflow_update_render_code', {
      workflow_id: num('workflow'), program_id: programId, expected_version: num('version'),
      component_code: fs.readFileSync(TEMPLATE, 'utf8'),
    });
    console.log(JSON.stringify(r, null, 2));
    return;
  }
  if (cmd === 'freeze') {
    const workflowId = num('workflow');
    const name = arg('name');
    const statePath = arg('state');
    if (!name || !statePath) throw new Error('--name "<step label>" and --state <step.json> are required');
    const state = assertSimState(JSON.parse(fs.readFileSync(statePath, 'utf8')));
    const period = arg('period');
    const run = await call('workflow_create_run', {
      definition_id: workflowId, program_id: programId, initial_state: { sim: state },
      ...(period ? { period_start: period, period_end: period } : {}),
    });
    const runId = Number(run.run_id ?? run.id);
    if (!runId) throw new Error(`workflow_create_run returned no run id: ${JSON.stringify(run).slice(0, 300)}`);
    await call('workflow_save_snapshot', { run_id: runId, program_id: programId, snapshot_name: name, captured_at: new Date().toISOString() });
    console.log(JSON.stringify({ run_id: runId, url: savedRunUrl(workflowId, runId, programId) }, null, 2));
    return;
  }
  console.error('usage: simulation-freeze.ts create|freeze|render --program <id> … (see the header)');
  process.exit(2);
}

if (isMain(import.meta.url)) {
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
