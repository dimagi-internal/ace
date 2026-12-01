#!/usr/bin/env node
// merge-package-json.mjs — 3-way merge of a conflicted package.json (ace#3548).
//
// Usage: node scripts/merge-package-json.mjs <base> <ours> <theirs> <out>
//   <base>   merge-base copy (may be an empty file: added on both sides)
//   <ours>   the side being rebased ONTO (origin/main during a rebase)
//   <theirs> the side being replayed (the PR's commit)
//
// Called by `version-bump.sh --rebase-first`. It used to resolve package.json
// with `git checkout --ours` wholesale, which is right for the version line and
// wrong for everything else: a dependency the PR added was silently dropped
// (PR #3542 lost `sharp` twice, three merge-queue runs red).
//
// Rules, applied key by key and recursively into objects:
//   - top-level "version": take ours (sync-version.sh rewrites it right after)
//   - only one side changed a key relative to base: take that side
//   - both changed it to the same value: take it
//   - both changed it differently: CONFLICT — exit 3, listing the key paths
// Dependency maps are written back sorted, the order npm itself keeps.
//
// Exit 0 + prints "changed" on stdout when the result differs from ours outside
// "version" (the lockfile then needs regenerating), "unchanged" otherwise.

import fs from 'node:fs';

const [basePath, oursPath, theirsPath, outPath] = process.argv.slice(2);
if (!outPath) {
  console.error('usage: merge-package-json.mjs <base> <ours> <theirs> <out>');
  process.exit(2);
}

function load(p) {
  const raw = fs.readFileSync(p, 'utf8');
  return raw.trim() === '' ? {} : JSON.parse(raw);
}

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

function canon(v) {
  if (v === undefined) return 'undefined';
  if (Array.isArray(v)) return `[${v.map(canon).join(',')}]`;
  if (isObj(v)) {
    return `{${Object.keys(v)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canon(v[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(v);
}
const eq = (a, b) => canon(a) === canon(b);

const DEP_MAPS = new Set([
  'dependencies',
  'devDependencies',
  'peerDependencies',
  'optionalDependencies',
]);

function merge(b, o, t, path, conflicts) {
  if (eq(o, t)) return o;
  if (eq(b, o)) return t;
  if (eq(b, t)) return o;
  if (isObj(o) && isObj(t)) {
    const bb = isObj(b) ? b : {};
    const keys = [...Object.keys(o), ...Object.keys(t).filter((k) => !(k in o))];
    const out = {};
    for (const k of keys) {
      const r = merge(bb[k], o[k], t[k], path ? `${path}.${k}` : k, conflicts);
      if (r !== undefined) out[k] = r;
    }
    return out;
  }
  conflicts.push(path || '(root)');
  return o;
}

const base = load(basePath);
const ours = load(oursPath);
const theirs = load(theirsPath);

const conflicts = [];
const merged = merge(
  { ...base, version: ours.version },
  ours,
  { ...theirs, version: ours.version },
  '',
  conflicts,
);

if (conflicts.length) {
  console.error('package.json: both sides changed the same key(s) differently:');
  for (const c of conflicts) console.error(`  ${c}`);
  process.exit(3);
}

for (const k of Object.keys(merged)) {
  if (DEP_MAPS.has(k) && isObj(merged[k])) {
    merged[k] = Object.fromEntries(
      Object.keys(merged[k])
        .sort()
        .map((d) => [d, merged[k][d]]),
    );
  }
}

fs.writeFileSync(outPath, JSON.stringify(merged, null, 2) + '\n');
console.log(eq({ ...merged, version: null }, { ...ours, version: null }) ? 'unchanged' : 'changed');
