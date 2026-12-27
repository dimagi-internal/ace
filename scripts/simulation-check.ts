#!/usr/bin/env -S ace-tsx
/**
 * Check a built simulation folder (skills/simulation-build step 4). simulation-upload.ts runs the same
 * checks and refuses to upload on any error.
 *
 *   ace-tsx scripts/simulation-check.ts --dir <local sim folder>
 *
 * Runs lib/simulation-check.ts over simulation.yaml and every frames/<dir>/frame.yaml: steps in
 * order and not after today, every screen saying where and when it was captured, no browser page
 * captioned as a phone, every real step naming who played whom, every capture file present, no
 * dead link anywhere in it, no picture shown twice and no other programme's page unless the plan
 * says why (`same_picture`, `other_programme`). Prints
 * {ok, errors, warnings}; exits 1 on any error.
 */
import { checkFolder } from '../lib/simulation-folder.js';

function main() {
  const i = process.argv.indexOf('--dir');
  const dir = i >= 0 ? process.argv[i + 1] : undefined;
  if (!dir) {
    console.error('usage: simulation-check.ts --dir <local sim folder>');
    process.exit(2);
  }
  const r = checkFolder(dir);
  console.log(JSON.stringify(r, null, 2));
  process.exit(r.ok ? 0 : 1);
}

if (import.meta.url === `file://${process.argv[1]}`) main();
