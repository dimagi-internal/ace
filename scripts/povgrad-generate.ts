#!/usr/bin/env npx tsx
/**
 * Generate the PovGrad documents offline from apps/povgrad-library/data/*.json, with the same
 * generator the app's pages run (apps/povgrad-library/src/generator.js).
 *
 *   npx tsx scripts/povgrad-generate.ts            # write generated/*.md
 *   npx tsx scripts/povgrad-generate.ts --diff     # also write each original as markdown and report the diff
 *
 * The originals are converted with the same heading and table rules the importer reads them
 * with, so the diff measures what the library loses or changes, not formatting.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  APP_DIR, type Generator, type HeadingRule, type Lib, commonHeading, curriculumHeading, learnHeading,
  loadGenerator, loadLib, pddHeading, readSource, sourceToMarkdown, SOURCES,
} from './povgrad/lib.js';

export interface DocPair { name: string; generated: string; original: string }

export function generateAll(lib: Lib, gen: Generator): Record<string, string> {
  return {
    'smallholder-seasonal-pdd': gen.generatePdd(lib, 'smallholder-seasonal'),
    'kaduna-adjacent-pdd': gen.generatePdd(lib, 'kaduna-adjacent'),
    'common-build': gen.generateCommon(lib),
    'learn-lesson-text': gen.generateLearn(lib),
    'smallholder-seasonal-curriculum': gen.generateCurriculum(lib, 'smallholder-seasonal'),
    'kaduna-adjacent-curriculum': gen.generateCurriculum(lib, 'kaduna-adjacent'),
    'smallholder-seasonal-summary': gen.generateSummary(lib, 'smallholder-seasonal'),
    'kaduna-adjacent-summary': gen.generateSummary(lib, 'kaduna-adjacent'),
  };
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
  const docs = generateAll(lib, gen);
  for (const [name, text] of Object.entries(docs)) writeFileSync(join(outDir, `${name}.md`), text);
  console.log(`wrote ${Object.keys(docs).length} documents to ${outDir}`);
  if (!process.argv.includes('--diff')) return;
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

if (import.meta.url === `file://${process.argv[1]}`) main();
