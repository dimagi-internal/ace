import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig } from 'vitest/config';
import base from './vitest.config.ts';

/**
 * The blocking tests that only read the repo's own files: rules over scripts, recipes, workflows and
 * skills. They take seconds, and a pull request breaks them on its own (a new script that prints a raw
 * error, a skill that names a missing atom), so CI runs them on the pull request as well as in the
 * merge queue. The set is read from the tests, so a new one joins by itself: it reads files,
 * imports nothing of the product, and starts no process.
 */
const ALLOWED_IMPORT = /^(vitest|yaml|node:(fs|path|url|os)|(\.{1,2}\/)+(helpers\/)?repo(\.js)?)$/;

export function isScanTest(source: string): boolean {
  const imports = [...source.matchAll(/^(?:import|export) [^;]*?from ['"]([^'"]+)['"]/gm)].map((m) => m[1]);
  return /\bread(FileSync|Repo|Skill|Agent)\(/.test(source) && imports.every((i) => ALLOWED_IMPORT.test(i));
}

function testFiles(dir: string): string[] {
  return readdirSync(join(import.meta.dirname, dir), { recursive: true, encoding: 'utf8' })
    .map((f) => `${dir}/${f}`)
    .filter((f) => f.endsWith('.test.ts') && !f.endsWith('.advisory.test.ts') && !f.startsWith('test/eval/'));
}

export default defineConfig({
  test: {
    ...base.test,
    include: testFiles('test').filter((f) => isScanTest(readFileSync(join(import.meta.dirname, f), 'utf8'))),
  },
});
