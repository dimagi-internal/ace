#!/usr/bin/env -S ace-tsx
/**
 * Check a built simulation folder (skills/simulation-build step 4). simulation-upload.ts runs the same
 * checks and refuses to upload on any error.
 *
 *   ace-tsx scripts/simulation-check.ts --dir <local sim folder> [--reads <file.yaml>]
 *
 * Runs lib/simulation-check.ts over simulation.yaml and every frames/<dir>/frame.yaml: steps in
 * order and not after today, every screen saying where and when it was captured, no browser page
 * captioned as a phone, every real step naming who played whom, every capture file present, no
 * dead link anywhere in it, no picture shown twice and no other programme's page unless the plan
 * says why (`same_picture`, `other_programme`), no page captured later than the same page on a later
 * step (`later_state`), and no typed-in figure passed off as the product's (`figures_from`). Prints
 * {ok, errors, warnings, to_read}; exits 1 on any error.
 *
 * `to_read` lists the steps whose pictures nobody has read since they changed. Open each picture and
 * write what is on it (who, how many, which day) as `<step>: {<surface>: <what it shows>}` in a
 * file, then pass it with `--reads`. The upload refuses while a step is unread.
 */
import fs from 'node:fs';

import { parse as parseYaml } from 'yaml';

import { safeErrorText } from '../lib/safe-error.js';
import { checkFolder, recordReads, toRead } from '../lib/simulation-folder.js';

const arg = (name: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
};

function main() {
  const dir = arg('dir');
  if (!dir) {
    console.error('usage: simulation-check.ts --dir <local sim folder> [--reads <file.yaml>]');
    process.exit(2);
  }
  const reads = arg('reads');
  if (reads) {
    try {
      recordReads(dir, parseYaml(fs.readFileSync(reads, 'utf8')));
    } catch (e) {
      console.error(safeErrorText(e));
      process.exit(1);
    }
  }
  const r = checkFolder(dir);
  console.log(JSON.stringify({ ...r, to_read: toRead(dir) }, null, 2));
  process.exit(r.ok ? 0 : 1);
}

if (import.meta.url === `file://${process.argv[1]}`) main();
