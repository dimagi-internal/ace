#!/usr/bin/env npx tsx
/**
 * Generate the PovGrad documents offline from apps/povgrad-library/data/*.json, with the same
 * generator the app's pages run (apps/povgrad-library/src/generator.js).
 *
 *   npx tsx scripts/povgrad-generate.ts            # write every program's build input pack to generated/<program>/
 *   npx tsx scripts/povgrad-generate.ts --diff     # also compare the baseline programs' documents with the originals
 *
 * A pack (buildInputPack) is summary.md, pdd.md, common.md, learn.md, curriculum.md, program.json
 * and undecided.json: what the start-run payload carries, and what ACE needs to build the program.
 *
 * The originals are converted with the same heading and table rules the importer reads them
 * with, so the diff measures what the library loses or changes, not formatting.
 */
import { isMain } from '../lib/is-main.js';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  APP_DIR, type Generator, type HeadingRule, type Lib, commonHeading, curriculumHeading, learnHeading,
  loadGenerator, loadLib, pddHeading, readSource, sourceToMarkdown, SOURCES,
} from './povgrad/lib.js';

export interface DocPair { name: string; generated: string; original: string }

export const BASELINE_PROGRAMS = ['smallholder-seasonal', 'kaduna-adjacent'];

/** The baseline programs' documents, named as their originals (the round-trip the --diff and the tests check). */
export function generateAll(lib: Lib, gen: Generator): Record<string, string> {
  return {
    'smallholder-seasonal-pdd': gen.generatePdd(lib, 'smallholder-seasonal'),
    'kaduna-adjacent-pdd': gen.generatePdd(lib, 'kaduna-adjacent'),
    'common-build': gen.generateCommon(lib),
    'learn-lesson-text': gen.generateLearn(lib),
    'smallholder-seasonal-curriculum': gen.generateCurriculum(lib, 'smallholder-seasonal'),
    'kaduna-adjacent-curriculum': gen.generateCurriculum(lib, 'kaduna-adjacent'),
  };
}

/** Every program's build input pack, as files: {"<program>/<file>": text}. */
export function generatePacks(lib: Lib, gen: Generator, libraryVersion = ''): Record<string, string> {
  const out: Record<string, string> = {};
  for (const p of lib.programs || []) {
    const k = String(p.key);
    const pack = gen.buildInputPack(lib, k, { libraryVersion }) as Record<string, unknown>;
    out[`${k}/summary.md`] = String(pack.program_summary);
    out[`${k}/pdd.md`] = String(pack.pdd);
    out[`${k}/common.md`] = String(pack.common);
    out[`${k}/learn.md`] = String(pack.learn);
    out[`${k}/curriculum.md`] = String(pack.curriculum);
    out[`${k}/program.json`] = `${JSON.stringify(pack.program_json, null, 2)}\n`;
    out[`${k}/undecided.json`] = `${JSON.stringify(pack.undecided, null, 2)}\n`;
  }
  return out;
}

const ORIGINALS: [string, keyof typeof SOURCES, HeadingRule][] = [
  ['smallholder-seasonal-pdd', 'smallholder', pddHeading],
  ['kaduna-adjacent-pdd', 'kaduna', pddHeading],
  ['common-build', 'common', commonHeading],
  ['learn-lesson-text', 'learn', learnHeading],
  ['smallholder-seasonal-curriculum', 'curriculumSmallholder', curriculumHeading],
  ['kaduna-adjacent-curriculum', 'curriculumKaduna', curriculumHeading],
];

export function originalsAsMarkdown(gen: Generator): Record<string, string> {
  return Object.fromEntries(ORIGINALS.map(([name, src, rule]) => [name, sourceToMarkdown(readSource(src), rule, gen)]));
}

/** Lines only in a, lines only in b (a multiset diff of lines; order is checked by headings). */
export function lineDiff(a: string, b: string): { removed: string[]; added: string[] } {
  const count = (s: string) => { const m = new Map<string, number>(); for (const l of s.split('\n')) if (l.trim()) m.set(l, (m.get(l) || 0) + 1); return m; };
  const ca = count(a); const cb = count(b);
  const removed: string[] = []; const added: string[] = [];
  for (const [l, n] of ca) for (let k = (cb.get(l) || 0); k < n; k++) removed.push(l);
  for (const [l, n] of cb) for (let k = (ca.get(l) || 0); k < n; k++) added.push(l);
  return { removed, added };
}

export const headings = (s: string) => s.split('\n').filter((l) => /^#{1,6} /.test(l));

function main() {
  const gen = loadGenerator();
  const lib = loadLib();
  const outDir = join(APP_DIR, 'generated');
  mkdirSync(outDir, { recursive: true });
  const packs = generatePacks(lib, gen, 'v3');
  for (const [name, text] of Object.entries(packs)) { mkdirSync(dirname(join(outDir, name)), { recursive: true }); writeFileSync(join(outDir, name), text); }
  console.log(`wrote ${Object.keys(packs).length} files (${(lib.programs || []).length} programs' packs) to ${outDir}`);
  if (!process.argv.includes('--diff')) return;
  const docs = generateAll(lib, gen);
  const origDir = join(outDir, 'original');
  mkdirSync(origDir, { recursive: true });
  const originals = originalsAsMarkdown(gen);
  for (const [name, text] of Object.entries(originals)) {
    writeFileSync(join(origDir, `${name}.md`), text);
    const g = docs[name];
    const { removed, added } = lineDiff(text, g);
    const total = text.split('\n').filter((l) => l.trim()).length;
    const sameHeads = headings(text).join('\n') === headings(g).join('\n');
    console.log(`${name}: ${total} lines; ${removed.length} only in the original, ${added.length} only in the generated; `
      + `headings ${sameHeads ? 'identical, same order' : 'DIFFER'}; byte-identical: ${text === g}`);
    for (const l of removed.slice(0, 5)) console.log(`   - ${l.slice(0, 160)}`);
    for (const l of added.slice(0, 5)) console.log(`   + ${l.slice(0, 160)}`);
  }
}

if (isMain(import.meta.url)) main();
