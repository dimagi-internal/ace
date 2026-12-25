#!/usr/bin/env -S ace-tsx
/**
 * Say whether a simulation, and the deck made from it, still match their programme in Labs
 * (skills/simulation-build, skills/simulation-to-slides).
 *
 *   ace-tsx scripts/simulation-programme.ts --dir <local sim folder> [--record]
 *
 * Compares what each step recorded when it was captured with what Labs holds now
 * (lib/simulation-programme.ts). Prints {state, changes, older_steps, unrecorded_steps, deck}; exits 1
 * unless `state` is `current`. `--record` writes today's counts on the steps that have none: only for a
 * simulation made before captures recorded them, after checking its figures against Labs.
 */
import fs from 'node:fs';
import path from 'node:path';

import { parseDocument } from 'yaml';

import { compareWithLabs } from '../lib/simulation-folder.js';
import { loadPluginEnv } from '../lib/load-plugin-env.js';
import { safeErrorText } from '../lib/safe-error.js';

loadPluginEnv(import.meta.url);

async function main() {
  const i = process.argv.indexOf('--dir');
  const dir = i >= 0 ? process.argv[i + 1] : undefined;
  if (!dir) {
    console.error('usage: simulation-programme.ts --dir <local sim folder> [--record]');
    process.exit(2);
  }
  let { now, ...drift } = await compareWithLabs(dir);
  if (process.argv.includes('--record')) {
    for (const step of drift.unrecorded_steps) {
      const file = path.join(dir, 'frames', step, 'frame.yaml');
      const doc = parseDocument(fs.readFileSync(file, 'utf8'));
      doc.set('programme', now);
      fs.writeFileSync(file, doc.toString());
    }
    ({ now, ...drift } = await compareWithLabs(dir));
  }
  const lock = path.join(dir, 'deck', 'deck.lock.json');
  const deck = fs.existsSync(lock) ? (JSON.parse(fs.readFileSync(lock, 'utf8')).artifact?.url ?? 'not published') : null;
  console.log(JSON.stringify({ ...drift, deck }, null, 2));
  process.exit(drift.state === 'current' ? 0 : 1);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => {
    console.error(safeErrorText(e));
    process.exit(2);
  });
}
