/**
 * Mark in Labs every saved run a simulation or its deck links to as in use, so a cleanup cannot
 * delete it (`workflow_run_keep`). Cleanups deleted runs a published deck linked to on 23 Dec 2026,
 * and nothing noticed.
 */
import fs from 'node:fs';
import path from 'node:path';

import { makeLabsCall, type LabsCall } from './labs-rpc.js';
import { safeErrorText } from './safe-error.js';

export interface LinkedRun {
  run_id: number;
  scope: { program_id: number } | { opportunity_id: number };
}

export interface KeptRuns {
  kept: number[];
  /** Linked, and gone from Labs: the link is dead. */
  gone: number[];
  /** Not marked, and why. */
  not_kept?: string;
}

const RUN_URL = /https:\/\/labs\.connect\.dimagi\.com\/labs\/workflow\/\d+\/run\/\?[^\s"'<>)\]]+/g;

/** The saved runs linked anywhere in some text (YAML, HTML). A link that names no programme or
 *  opportunity cannot be looked up in Labs and is returned in `unscoped`. */
export function linkedRuns(text: string): { runs: LinkedRun[]; unscoped: number[] } {
  const runs = new Map<number, LinkedRun>();
  const unscoped = new Set<number>();
  for (const [raw] of text.matchAll(RUN_URL)) {
    const params = new URL(raw.replaceAll('&amp;', '&')).searchParams;
    const [run_id, program_id, opportunity_id] = ['run_id', 'program_id', 'opportunity_id'].map((k) => Number(params.get(k)));
    if (!run_id) continue;
    if (program_id) runs.set(run_id, { run_id, scope: { program_id } });
    else if (opportunity_id) runs.set(run_id, { run_id, scope: { opportunity_id } });
    else unscoped.add(run_id);
  }
  return { runs: [...runs.values()], unscoped: [...unscoped].filter((id) => !runs.has(id)) };
}

/** Every `.yaml` and `.html` under `dir`, as one text. */
export function textOf(dir: string): string {
  return fs
    .readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && /\.(ya?ml|html)$/.test(e.name))
    .map((e) => fs.readFileSync(path.join(e.parentPath, e.name), 'utf8'))
    .join('\n');
}

/** Never throws: the simulation or deck is already published when this runs, and says what is left to do. */
export async function keepRuns(text: string, used_by: string, url: string | undefined, call: LabsCall = makeLabsCall()): Promise<KeptRuns> {
  const { runs, unscoped } = linkedRuns(text);
  const out: KeptRuns = { kept: [], gone: [] };
  const problems = unscoped.map((id) => `run ${id}: its link names no program_id or opportunity_id`);
  const scopes = new Map<string, LinkedRun[]>();
  for (const r of runs) {
    const key = JSON.stringify(r.scope);
    scopes.set(key, [...(scopes.get(key) ?? []), r]);
  }
  for (const group of scopes.values()) {
    try {
      const r = await call('workflow_run_keep', { ...group[0].scope, run_ids: group.map((g) => g.run_id), used_by, ...(url ? { url } : {}) });
      out.kept.push(...r.kept);
      out.gone.push(...r.not_found);
    } catch (e) {
      problems.push(safeErrorText(e));
    }
  }
  if (problems.length) out.not_kept = problems.join('; ');
  return out;
}
