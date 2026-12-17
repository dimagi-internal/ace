/**
 * Shared helpers for the PovGrad library scripts (import, generate, build, load).
 *
 * The generator itself lives in `apps/povgrad-library/src/generator.js`, the same file every
 * app page is built from; `loadGenerator()` evaluates it here so the offline scripts and the
 * pages can never drift apart.
 */
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const APP_DIR = join(REPO, 'apps', 'povgrad-library');
export const DATA_DIR = join(APP_DIR, 'data');
export const SOURCE_DIR = join(APP_DIR, 'source');

export type Rec = Record<string, unknown>;
export type Lib = Record<string, Rec[]>;

export interface Generator {
  generatePdd(lib: Lib, program: string): string;
  generateCommon(lib: Lib, program?: string): string;
  generateLearn(lib: Lib, program?: string): string;
  generateCurriculum(lib: Lib, program: string): string;
  generateSummary(lib: Lib, program: string): string;
  buildStartRunPayload(lib: Lib, program: string, opts?: Rec): Rec;
  planProgramCopy(lib: Lib, from: string, to: Rec): Record<string, Rec[]>;
  pgTable(rows: string[][]): string;
  pgFill(text: string, tokens: Record<string, string>): string;
  pgMarkdownBlocks(md: string): Rec[];
  pgTokens(program: Rec): Record<string, string>;
  pgDocLib(cat: Lib, program?: string): Lib;
  buildInputPack(cat: Lib, program: string, opts?: Rec): Rec;
  buildProgramJson(cat: Lib, program: string, opts?: Rec): Rec;
  pgLibrary(records: Lib): Rec;
  pgFormatValue(choice: Rec, value: unknown): string;
  pgValueText(choice: Rec | null, entry: Rec, program?: Rec): string;
  pgTidyValueText(text: string): string;
  pgUndecided(cat: Lib, program: string): Rec[];
  pgJson(v: unknown, fallback: unknown): unknown;
  pgResolve(cat: Lib, program: string): Lib;
  pgFocus(cat: Lib, program: string): string;
  pgReadable(md: string): string;
  pgPlainWords(md: string): string;
  pgIsBuilderMade(program: Rec | null | undefined): boolean;
}

export const GENERATOR_EXPORTS = [
  'generatePdd', 'generateCommon', 'generateLearn', 'generateCurriculum', 'generateSummary',
  'buildStartRunPayload', 'planProgramCopy', 'pgTable', 'pgFill', 'pgMarkdownBlocks', 'pgTokens', 'pgDocLib',
  'buildInputPack', 'buildProgramJson', 'pgLibrary', 'pgFormatValue', 'pgValueText', 'pgTidyValueText', 'pgUndecided', 'pgJson',
  'pgResolve', 'pgFocus', 'pgReadable', 'pgPlainWords', 'pgIsBuilderMade',
];

export function loadGenerator(path = join(APP_DIR, 'src', 'generator.js')): Generator {
  const src = readFileSync(path, 'utf8');
  // eslint-disable-next-line no-new-func
  return new Function(`${src}\nreturn {${GENERATOR_EXPORTS.join(', ')}};`)() as Generator;
}

export function loadLib(dir = DATA_DIR): Lib {
  const lib: Lib = {};
  if (!existsSync(dir)) return lib;
  for (const f of readdirSync(dir)) {
    if (f.endsWith('.json') && !f.startsWith('_')) lib[f.replace(/\.json$/, '')] = JSON.parse(readFileSync(join(dir, f), 'utf8'));
  }
  return lib;
}

// ---- Source text → blocks --------------------------------------------------------------------
// The sources are Google Docs exported as text: one paragraph per line; a table is a run of rows,
// each row its first cell on one line and every further cell on its own line starting with a tab;
// the header row is followed by a line holding one space; rows are separated by a blank line.

export type Block =
  | { type: 'para'; text: string; line: number }
  | { type: 'table'; rows: string[][]; header: boolean; line: number }
  | { type: 'heading'; level: number; text: string; line: number };

export type HeadingRule = (line: string, next: string | undefined) => number;

export function textToBlocks(text: string, heading: HeadingRule = () => 0): Block[] {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const blocks: Block[] = [];
  let i = 0;
  const startsRow = (k: number) => k + 1 < lines.length && lines[k] !== undefined && lines[k].trim() !== ''
    && lines[k + 1].startsWith('\t');
  while (i < lines.length) {
    const l = lines[i];
    if (startsRow(i)) {
      const rows: string[][] = [];
      let header = false;
      const line = i + 1;
      while (i < lines.length && startsRow(i)) {
        const row = [lines[i].trim()];
        i++;
        while (i < lines.length && lines[i].startsWith('\t')) { row.push(lines[i].slice(1).trim()); i++; }
        rows.push(row);
        if (i < lines.length && lines[i] === ' ') { if (rows.length === 1) header = true; i++; }
        // a blank line separates rows; the table goes on only if a row follows it
        let j = i;
        while (j < lines.length && lines[j].trim() === '') j++;
        if (j > i && startsRow(j)) { i = j; continue; }
        if (j > i) i = j;
        break;
      }
      blocks.push({ type: 'table', rows, header, line });
      continue;
    }
    if (l.trim() === '') { i++; continue; }
    const level = heading(l, lines[i + 1]);
    if (level) blocks.push({ type: 'heading', level, text: l.trim(), line: i + 1 });
    else blocks.push({ type: 'para', text: l.trim(), line: i + 1 });
    i++;
  }
  return blocks;
}

export function blocksToMarkdown(blocks: Block[], gen: Generator): string {
  return blocks.map((b) => {
    if (b.type === 'heading') return `${'#'.repeat(b.level)} ${b.text}`;
    if (b.type === 'table') return gen.pgTable(b.rows);
    return b.text;
  }).join('\n\n');
}

// Heading rules per document, shared by the importer and the original-to-markdown converter
// so the two sides of the round-trip diff are written the same way.
const PDD_TOP = /^[1-5]\. (Instructions to ACE|Scripts Dimagi writes \(S12\): status|Modules|Learn|.+ specifics and placeholders)$/;
export const pddHeading: HeadingRule = (l) => {
  if (PDD_TOP.test(l)) return 2;
  if (/^[2-4]\.\d{1,2}\.\d{1,2} \S/.test(l)) return 4;
  if (/^[2-4]\.\d{1,2} [A-Z]/.test(l)) return 3;
  return 0;
};
export const commonHeading: HeadingRule = (l) => {
  if (/^[1-3]\. (Platform facts|Standards|Shared sections)$/.test(l)) return 2;
  if (/^(S\d{1,2}|H\d)\. \S/.test(l)) return 3;
  return 0;
};
export const learnHeading: HeadingRule = (l, next) => (next && /^(coach|enum)\.[a-z0-9-]+ · /.test(next) ? 3 : 0);
export const curriculumHeading: HeadingRule = (l) => (/^(Session \d{1,2}|Financial education \d)\. \S/.test(l) ? 3 : 0);

/** A source document as markdown: its first line the title, the rest by its heading rule. */
export function sourceToMarkdown(text: string, rule: HeadingRule, gen: Generator): string {
  const [first, ...rest] = text.replace(/\r\n/g, '\n').split('\n');
  return `# ${first.trim()}\n\n${blocksToMarkdown(textToBlocks(rest.join('\n'), rule), gen)}\n`;
}

export const SOURCES = {
  smallholder: 'pdd-smallholder-v06.txt',
  kaduna: 'pdd-kaduna-v04.txt',
  common: 'common-build.txt',
  learn: 'learn-lesson-text.txt',
  curriculumSmallholder: 'curriculum-smallholder.txt',
  curriculumKaduna: 'curriculum-kaduna.txt',
} as const;

export function readSource(name: keyof typeof SOURCES, dir = SOURCE_DIR): string {
  return readFileSync(join(dir, SOURCES[name]), 'utf8');
}
