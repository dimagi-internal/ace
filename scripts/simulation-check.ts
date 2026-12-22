#!/usr/bin/env -S ace-tsx
/**
 * Check a built simulation folder before it is uploaded (skills/simulation-build step 4).
 *
 *   ace-tsx scripts/simulation-check.ts --dir <local sim folder>
 *
 * Runs lib/simulation-check.ts over simulation.yaml and every frames/<dir>/frame.yaml: steps in
 * order and not after today, every screen saying where and when it was captured, no browser page
 * captioned as a phone, every real step naming who played whom, every capture file present, no
 * link on a wrong page, and (warning) the same capture repeated across steps. Prints
 * {ok, errors, warnings}; exits 1 on any error.
 */
import { isMain } from '../lib/is-main.js';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { parse as parseYaml } from 'yaml';

import { checkSimulation, type FrameFacts } from '../lib/simulation-check.js';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function main() {
  const dir = arg('dir');
  if (!dir) {
    console.error('usage: simulation-check.ts --dir <local sim folder>');
    process.exit(2);
  }
  const sim = parseYaml(fs.readFileSync(path.join(dir, 'simulation.yaml'), 'utf8'));
  const frames: FrameFacts[] = [];
  for (const f of (sim.frames ?? []) as { dir: string; as_of: string; label: string }[]) {
    const fdir = path.join(dir, 'frames', f.dir);
    const yml = path.join(fdir, 'frame.yaml');
    if (!fs.existsSync(yml)) {
      frames.push({ dir: f.dir, as_of: f.as_of, label: f.label, panels: [], files: [], hashes: {} });
      continue;
    }
    const doc = parseYaml(fs.readFileSync(yml, 'utf8'));
    const files = fs.readdirSync(fdir);
    const hashes: Record<string, string> = {};
    for (const n of files.filter((x) => x.endsWith('.png'))) {
      hashes[n] = crypto.createHash('sha256').update(fs.readFileSync(path.join(fdir, n))).digest('hex');
    }
    frames.push({ dir: f.dir, as_of: doc.as_of, label: doc.label, ran_for_real: doc.ran_for_real, panels: doc.panels ?? [],
      manage_links: doc.manage_links, files, hashes });
  }
  const missing = frames.filter((f) => !f.files.length).map((f) => `${f.dir}: not captured yet`);
  const r = checkSimulation(sim, frames.filter((f) => f.files.length));
  const out = { ...r, ok: r.ok && !missing.length, errors: [...missing, ...r.errors] };
  console.log(JSON.stringify(out, null, 2));
  process.exit(out.ok ? 0 : 1);
}

if (isMain(import.meta.url)) main();
