/** A built simulation read from disk, for the scripts that check it (check, upload, programme). */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { parse as parseYaml } from 'yaml';

import { safeErrorText } from './safe-error.js';
import { checkSimulation, type CheckResult, type LinkFacts } from './simulation-check.js';
import { makeLabsCall, type LabsCall } from './labs-rpc.js';
import { noteReads, stepsToRead, type ReadableFrame, type Reads, type Shows, type ToRead } from './simulation-read.js';
import { programmeDrift, readProgramme, type ProgrammeDrift, type ProgrammeRecord } from './simulation-programme.js';

export interface SimulationFolder {
  sim: { program_id?: number; calendar?: { day1?: string }; period?: { start?: string }; links?: LinkFacts[] };
  frames: (ReadableFrame & { programme?: ProgrammeRecord })[];
  /** Steps in the index with nothing captured. */
  missing: string[];
}

export function loadSimulation(dir: string): SimulationFolder {
  const sim = parseYaml(fs.readFileSync(path.join(dir, 'simulation.yaml'), 'utf8'));
  const frames: SimulationFolder['frames'] = [];
  const missing: string[] = [];
  for (const f of (sim.frames ?? []) as { dir: string }[]) {
    const fdir = path.join(dir, 'frames', f.dir);
    const yml = path.join(fdir, 'frame.yaml');
    if (!fs.existsSync(yml)) {
      missing.push(f.dir);
      continue;
    }
    const doc = parseYaml(fs.readFileSync(yml, 'utf8'));
    const files = fs.readdirSync(fdir);
    const hashes: Record<string, string> = {};
    for (const n of files.filter((x) => x.endsWith('.png'))) {
      hashes[n] = crypto.createHash('sha256').update(fs.readFileSync(path.join(fdir, n))).digest('hex');
    }
    frames.push({ ...doc, dir: f.dir, panels: doc.panels ?? [], files, hashes });
  }
  return { sim, frames, missing };
}

export function checkFolder(dir: string): CheckResult {
  const { sim, frames, missing } = loadSimulation(dir);
  const r = checkSimulation(sim, frames);
  const errors = [...missing.map((d) => `${d}: not captured yet`), ...r.errors];
  return { ok: !errors.length, errors, warnings: r.warnings };
}

const READS = 'reads.json';
function readsOf(dir: string): Reads {
  const file = path.join(dir, READS);
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
}

/** The steps whose pictures nobody has read since they last changed (lib/simulation-read.ts). */
export function toRead(dir: string): ToRead[] {
  return stepsToRead(loadSimulation(dir).frames, readsOf(dir), (step, surface) => {
    const file = path.join(dir, 'frames', step, `${surface}.png.txt`);
    return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : undefined;
  });
}

/** Records what the author saw on each picture: `{<step>: {<surface>: <what it shows>}}`. */
export function recordReads(dir: string, given: Record<string, Shows>): void {
  const { frames } = loadSimulation(dir);
  const kept = Object.fromEntries(Object.entries(readsOf(dir)).filter(([d]) => frames.some((f) => f.dir === d)));
  fs.writeFileSync(path.join(dir, READS), `${JSON.stringify(noteReads(frames, kept, given, new Date().toISOString()), null, 2)}\n`);
}

/** Whether the simulation in `dir` still matches its programme in Labs. */
export async function compareWithLabs(dir: string, call: LabsCall = makeLabsCall()): Promise<ProgrammeDrift & { now: ProgrammeRecord }> {
  const { sim, frames } = loadSimulation(dir);
  if (!sim.program_id) throw new Error(`${dir}: simulation.yaml names no program_id`);
  const now = await readProgramme(call, sim.program_id);
  return { ...programmeDrift(frames, now), now };
}

/** The same, for a script that has other work to do: what to tell the reader, never a throw. */
export async function programmeNote(dir: string, call?: LabsCall): Promise<Omit<ProgrammeDrift, 'unrecorded_steps'> | { state: 'not checked'; why: string } | null> {
  if (!loadSimulation(dir).sim.program_id) return null;
  try {
    const { state, changes, older_steps } = await compareWithLabs(dir, call);
    return { state, changes, older_steps };
  } catch (e) {
    return { state: 'not checked', why: safeErrorText(e) };
  }
}
