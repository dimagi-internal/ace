#!/usr/bin/env node
/**
 * Every file that carries the plugin version must say what VERSION says. `scripts/version-bump.sh`
 * writes them together; this catches a hand edit that moved only some of them. When they disagree,
 * /ace:update reads one version, installs another and reports a broken install (ace#987).
 *
 *     node scripts/check-version-files.mjs [repo-root]
 */
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '..'));
const json = (file) => JSON.parse(readFileSync(join(root, file), 'utf8'));

const version = readFileSync(join(root, 'VERSION'), 'utf8').trim();
const marketplace = json('.claude-plugin/marketplace.json');
const lock = json('package-lock.json');

const carried = {
  '.claude-plugin/plugin.json': [json('.claude-plugin/plugin.json').version],
  '.claude-plugin/marketplace.json': marketplace.version
    ? [marketplace.version]
    : (marketplace.plugins ?? []).map((p) => p.version).filter(Boolean),
  'package.json': [json('package.json').version],
  // Twice in the lockfile, and `npm ci` compares neither to package.json.
  'package-lock.json': [lock.version, lock.packages?.['']?.version],
};

let failed = false;
for (const [file, found] of Object.entries(carried)) {
  if (found.length > 0 && found.every((v) => v === version)) continue;
  failed = true;
  console.error(`::error::${file} says ${JSON.stringify(found)}, VERSION says ${version}.`);
}
if (failed) {
  console.error('Set them together with: scripts/version-bump.sh');
  process.exit(1);
}
console.log(`Every version file says ${version}.`);
