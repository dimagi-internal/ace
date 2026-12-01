#!/usr/bin/env -S npx tsx
/**
 * Merge one writer's `shows:` lines into the run's shows addendum — LOCAL
 * files only; the Drive read and write stay with the skill's own atoms
 * (ace#3235). See lib/shows-addendum.ts for why a writer never replaces it.
 *
 * Merge (before the write):
 *   npx tsx scripts/merge-shows-addendum.ts \
 *     --existing <addendum as read from Drive; omit or a missing path = absent> \
 *     --add <your entries: shows: [{step, file_id, shows}]> \
 *     --out <merged.yaml>
 *   → prints {kept, added, replaced, total}; exit 0.
 *
 * Verify (after the write, against a fresh read-back):
 *   npx tsx scripts/merge-shows-addendum.ts --verify \
 *     --current <addendum as re-read from Drive> --add <your entries>
 *   → exit 0 when every one of your lines is there; exit 1 and the missing
 *     lines when another writer replaced the file after you (merge again).
 *
 * Exit 2 = usage / unreadable input.
 */
import * as fs from 'node:fs';
import {
  mergeShowsAddendum,
  missingShowsEntries,
  parseShowsAddendumText,
  renderShowsAddendumYaml,
} from '../lib/shows-addendum.js';

const argv = process.argv.slice(2);
const arg = (name: string): string | undefined => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : undefined;
};
const fail = (msg: string): never => {
  process.stderr.write(`merge-shows-addendum: ${msg}\n`);
  process.exit(2);
};
const readOptional = (p: string | undefined): unknown =>
  p && fs.existsSync(p) ? parseShowsAddendumText(fs.readFileSync(p, 'utf8')) : null;

try {
  const add = arg('add') ?? fail('--add <your entries.yaml> is required');
  if (!fs.existsSync(add)) fail(`--add ${add} does not exist`);
  const mine = parseShowsAddendumText(fs.readFileSync(add, 'utf8'));

  if (argv.includes('--verify')) {
    const current = arg('current') ?? fail('--verify needs --current <re-read addendum>');
    const missing = missingShowsEntries(readOptional(current), mine);
    process.stdout.write(JSON.stringify({ ok: missing.length === 0, missing }, null, 2) + '\n');
    process.exit(missing.length === 0 ? 0 : 1);
  }

  const out = arg('out') ?? fail('--out <merged.yaml> is required');
  const r = mergeShowsAddendum(readOptional(arg('existing')), mine);
  fs.writeFileSync(out, renderShowsAddendumYaml(r.merged));
  process.stdout.write(
    JSON.stringify({ out, kept: r.kept, added: r.added, replaced: r.replaced, total: r.merged.shows.length }) + '\n',
  );
} catch (e) {
  fail((e as Error).message);
}
