#!/usr/bin/env npx tsx
/**
 * Import Sophie Feintuch's PovGrad option spec library (its six generated documents, exported
 * as text into apps/povgrad-library/source/) into the PovGrad library app's COMPONENT CATALOGUE:
 * one JSON file per collection under apps/povgrad-library/data/ (see apps/povgrad-library/DATA.md).
 *
 *   npx tsx scripts/povgrad-import.ts [--source <dir>] [--out <dir>]
 *
 * 1. parseSources: the documents → document-shaped records (modules, options, settings, …).
 * 2. buildCatalogue: those → phases, components, variants, typed choices, building blocks, and
 *    the two baseline programs as saved configurations (scripts/povgrad/catalogue-meta.ts holds
 *    the hand-written layer: phases, purposes, descriptions, choice types).
 * 3. applyLatest (scripts/povgrad-apply-deltas.ts): Smallholder Seasonal v0.7 and Kaduna-adjacent
 *    v0.5 = the baselines plus Sophie's net changes from source/sophie-latest/.
 * 4. Open questions from source/sophie-latest/sophie-open-questions.md.
 *
 * It keeps the source wording and never guesses: wherever the two programs' documents say a
 * shared thing differently, the library keeps one wording and the program keeps its own
 * (program_overrides), and an `import_flags` row says so. Anything it cannot place is flagged too.
 */
import { isMain } from '../lib/is-main.js';
import { existsSync, mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  CHOICE_TYPES, COMPONENTS, FORM_SECTIONS, INSTRUMENTS, LESSON_TAGS, OPEN_QUESTION_LINKS, PHASES, VARIANTS, type ChoiceKind,
} from './povgrad/catalogue-meta.js';
import { LATEST, LATEST_DIR, applyLatest } from './povgrad-apply-deltas.js';
import { withExplain } from './povgrad/choice-explain.js';
import { DATED_STATUS, promoteComponents, promoteRules } from './povgrad/promote.js';
import {
  type Block, type Lib, type Rec, DATA_DIR, SOURCE_DIR, commonHeading, curriculumHeading, learnHeading,
  loadGenerator, pddHeading, readSource, textToBlocks,
} from './povgrad/lib.js';

const gen = loadGenerator();

// ---- helpers -----------------------------------------------------------------------------------
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
const md = (blocks: Block[]) => blocks.map((b) => (b.type === 'table' ? gen.pgTable(b.rows)
  : b.type === 'heading' ? `${'#'.repeat(b.level)} ${b.text}` : b.text)).join('\n\n');

type Tokens = Record<string, string>;
const TEMPLATE_TOKENS = ['program', 'display_name', 'short', 'version', 'generated', 'replaces', 'prior_version', 'prior_apps'];

/** Replace a program's own values with {{tokens}}, longest value first. */
function templatize(text: string, tokens: Tokens, only = TEMPLATE_TOKENS): string {
  const pairs = only.map((k) => [k, tokens[k]] as const).filter(([, v]) => v && v.length >= 4)
    .sort((a, b) => b[1].length - a[1].length);
  let out = text;
  for (const [k, v] of pairs) out = out.split(v).join(`{{${k}}}`);
  return out;
}

/** "18 November 2026" → "2026-11-18" ('' when it does not read as a date). */
export function isoDate(words: string): string {
  const m = String(words).match(/(\d{1,2}) (January|February|March|April|May|June|July|August|September|October|November|December) (\d{4})/);
  if (!m) return '';
  const month = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'].indexOf(m[2]) + 1;
  return `${m[3]}-${String(month).padStart(2, '0')}-${m[1].padStart(2, '0')}`;
}

export interface ParseResult { lib: Lib; flags: Rec[] }

/**
 * Read the six source documents into the document-shaped records (modules, options, setting_defs,
 * library_texts, …) the generator was first written against. `buildCatalogue` turns these into
 * the component catalogue; `pgDocLib` (generator.js) turns the catalogue back into this shape.
 */
export function parseSources(sourceDir = SOURCE_DIR): ParseResult {
  const flags: Rec[] = [];
  const flag = (source: string, location: string, issue: string, text = '') => flags.push({ source, location, issue, text, status: 'open' });
  const lib: Lib = {
    modules: [], options: [], setting_defs: [], programs: [], program_choices: [], program_settings: [],
    program_texts: [], library_texts: [], scripts: [], script_uses: [], criteria: [], lessons: [],
    program_lessons: [], sessions: [], specifics: [], standards: [], shared_sections: [], import_flags: [],
  };
  const libText = (key: string, title: string, text: string) => {
    const existing = lib.library_texts.find((t) => t.key === key);
    if (existing) existing.text = text; else lib.library_texts.push({ key, title, text });
  };
  const progText = (program: string, key: string, text: string) => lib.program_texts.push({ program, key, text });

  // Texts both PDDs carry: the library keeps the first program's wording as a template; a program
  // whose own wording the template does not reproduce keeps it (and the difference is flagged).
  const shared: Record<string, { title: string; only: string[]; byProgram: { program: string; tokens: Tokens; raw: string }[] }> = {};
  const sharedText = (key: string, title: string, program: string, tokens: Tokens, raw: string, only = TEMPLATE_TOKENS) => {
    (shared[key] = shared[key] || { title, only, byProgram: [] }).byProgram.push({ program, tokens, raw });
  };

  // ---- 1. Common build document --------------------------------------------------------------
  {
    const text = readSource('common', sourceDir);
    const [title, ...rest] = text.split('\n');
    libText('common.title', 'Common build document: title', title.trim());
    const blocks = textToBlocks(rest.join('\n'), commonHeading);
    let i = 0;
    const until = (pred: (b: Block) => boolean) => { const out: Block[] = []; while (i < blocks.length && !pred(blocks[i])) out.push(blocks[i++]); return out; };
    const isH = (b: Block) => b.type === 'heading';
    libText('common.front', 'Common build document: front matter', md(until(isH)));
    i++; // 1. Platform facts
    libText('common.platform_facts', '1. Platform facts', md(until(isH)));
    i++; // 2. Standards
    libText('common.standards_intro', '2. Standards: intro', md(until(isH)));
    let order = 0;
    while (i < blocks.length && blocks[i].type === 'heading' && /^S\d/.test((blocks[i] as { text: string }).text)) {
      const h = (blocks[i++] as { text: string }).text;
      const m = h.match(/^(S\d{1,2})\. (.+)$/)!;
      const body = md(until(isH));
      lib.standards.push({ code: m[1], title: m[2], text: body, order: ++order,
        locked: /\[FIXED\]/.test(body), decided: !/(to confirm|proposed)/i.test(m[2]) });
    }
    i++; // 3. Shared sections
    libText('common.shared_intro', '3. Shared sections: intro', md(until(isH)));
    order = 0;
    while (i < blocks.length) {
      const h = (blocks[i++] as { text: string }).text;
      const m = h.match(/^(H\d)\. (.+)$/);
      const bodyBlocks = until(isH);
      if (!m) { flag('common-build', h, 'Heading not recognised as a shared section; text kept under the previous one.'); continue; }
      const paras = bodyBlocks.filter((b) => b.type === 'para').map((b) => (b as { text: string }).text);
      lib.shared_sections.push({
        code: m[1], title: m[2], order: ++order, text: md(bodyBlocks),
        included_in: (paras.find((p) => p.startsWith('Included in:')) || '').replace(/^Included in:\s*/, ''),
        settings_text: (paras.find((p) => p.startsWith('Settings:')) || '').replace(/^Settings:\s*/, ''),
        ace_items: paras.filter((p) => p.startsWith('[ACE]')).join('\n'),
      });
    }
  }

  // ---- 2. Learn lesson text ------------------------------------------------------------------
  {
    const text = readSource('learn', sourceDir);
    const [title, ...rest] = text.split('\n');
    libText('learn.title', 'Learn lesson text: title', title.trim());
    const blocks = textToBlocks(rest.join('\n'), learnHeading);
    const first = blocks.findIndex((b) => b.type === 'heading');
    const groupHeader = (b: Block) => b.type === 'para' && /^(Coach|Enumerator) lessons$/.test(b.text);
    const front = blocks.slice(0, first);
    let preface: Block[] = [];
    while (front.length && groupHeader(front[front.length - 1])) preface.unshift(front.pop()!);
    libText('learn.front', 'Learn lesson text: front matter (how the doc works, settings, lesson index)', md(front));
    let i = first;
    let order = 0;
    let back: Block[] = [];
    const programByName = (n: string) => (n.includes('Smallholder') ? 'smallholder-seasonal' : n.includes('Kaduna') ? 'kaduna-adjacent' : '');
    while (i < blocks.length) {
      const h = blocks[i++] as { text: string };
      const idLine = blocks[i++] as { text: string };
      const m = idLine.text.match(/^((coach|enum)\.[a-z0-9-]+) · ([A-Z][a-z]+) · (.*)$/);
      const body: Block[] = [];
      while (i < blocks.length && blocks[i].type !== 'heading') body.push(blocks[i++]);
      // a lesson ends at its review note; anything after it introduces the next lesson (or ends the doc)
      let next: Block[] = [];
      const r = body.findIndex((b) => b.type === 'para' && b.text.startsWith('Review note:'));
      if (r >= 0) next = body.splice(r + 1);
      while (body.length && groupHeader(body[body.length - 1])) next.unshift(body.pop()!);
      if (i >= blocks.length) { back = next; next = []; }
      if (!m) { flag('learn-lesson-text', h.text, 'Lesson heading without a "<id> · <role> · <tags>" line; kept as text.'); continue; }
      const program = m[1].endsWith('.program') ? programByName(m[4]) : '';
      if (m[1].endsWith('.program') && !program) flag('learn-lesson-text', h.text, 'Program-specific first lesson for a program the library does not hold.');
      lib.lessons.push({ lesson_id: m[1], program, role: m[2], role_label: m[3], title: h.text, tags: m[4], text: md(body),
        preface: md(preface), order: ++order });
      preface = next;
    }
    libText('learn.back', 'Learn lesson text: back matter (program first lessons, translation)', md(back));
  }

  // ---- 3. Curricula --------------------------------------------------------------------------
  const curriculumTitles: Record<string, string> = {};
  for (const [program, name] of [['smallholder-seasonal', 'curriculumSmallholder'], ['kaduna-adjacent', 'curriculumKaduna']] as const) {
    const text = readSource(name, sourceDir);
    const [title, ...rest] = text.split('\n');
    curriculumTitles[program] = title.trim();
    const blocks = textToBlocks(rest.join('\n'), curriculumHeading);
    let i = 0;
    let order = 0;
    const front: Block[] = [];
    while (i < blocks.length && blocks[i].type !== 'heading') front.push(blocks[i++]);
    lib.sessions.push({ program, order: order++, kind: 'front', number: 0, title: '', text: md(front) });
    while (i < blocks.length) {
      const h = (blocks[i++] as { text: string }).text;
      const body: Block[] = [];
      while (i < blocks.length && blocks[i].type !== 'heading') body.push(blocks[i++]);
      const m = h.match(/^(Session|Financial education) (\d+)\./)!;
      lib.sessions.push({ program, order: order++, kind: m[1] === 'Session' ? 'core' : 'financial-education',
        number: Number(m[2]), title: h, text: md(body) });
    }
  }

  // ---- 4. The two PDDs -----------------------------------------------------------------------
  const moduleByName: Record<string, Rec> = {};
  const optionsById: Record<string, Rec> = {};
  const defsByKey: Record<string, Rec> = {};
  const notUsedLists: Record<string, string[]> = {};
  const scriptsByKey: Record<string, Rec[]> = {};

  const LABELS: [string, RegExp][] = [
    ['what_it_does', /^What it does\./], ['who_and_when', /^Who and when\./], ['records', /^Records\./],
    ['gates', /^Gates\./], ['payment', /^Payment and verification\./], ['settings', /^Settings\.?$/],
    ['shared_sections', /^Shared sections included\./], ['form_content', /^Form content\./], ['form', /^Form: /],
    ['off_platform', /^Off-platform\./], ['learn', /^Learn\./], ['indicators', /^Indicators\./],
    ['open_questions', /^Open questions\.?$/], ['what_happens', /^What happens\./], ['setup', /^Setup \(/],
    ['subform', /^[A-Z][a-z]+( [a-z]+){0,3}$/],
  ];

  for (const [program, name] of [['smallholder-seasonal', 'smallholder'], ['kaduna-adjacent', 'kaduna']] as const) {
    const src = `pdd-${name}`;
    const text = readSource(name, sourceDir);
    const [titleLine, ...rest] = text.split('\n');
    const blocks = textToBlocks(rest.join('\n'), pddHeading);
    const sections: { head: Block | null; body: Block[] }[] = [{ head: null, body: [] }];
    for (const b of blocks) {
      if (b.type === 'heading') sections.push({ head: b, body: [] });
      else sections[sections.length - 1].body.push(b);
    }
    const sec = (re: RegExp) => sections.filter((s) => s.head && re.test((s.head as { text: string }).text));
    const paras = (bs: Block[]) => bs.filter((b) => b.type === 'para').map((b) => (b as { text: string }).text);

    // the program record
    const t1 = titleLine.trim().match(/^(.+) graduation program: PDD (v[\d.]+)$/);
    const header = paras(sections[0].body);
    const h2 = header[0].match(/^Program: (.+?)\. Version: (v[\d.]+), generated (.+?) from .+?\. Replaces: (.+)\.$/);
    if (!t1 || !h2) throw new Error(`${src}: header not in the expected shape`);
    const s5 = sec(/^5\. /)[0];
    const short = (s5.head as { text: string }).text.match(/^5\. (.+) specifics and placeholders$/)![1];
    const s43 = sec(/^4\.3 /)[0];
    const priorVersion = (s43.head as { text: string }).text.match(/from the (v[\d.]+) build/)![1];
    const instr = paras(sec(/^1\. /)[0].body).join('\n');
    const priorApps = (instr.match(/build \(([^)]+)\)\. List/) || [])[1] || '';
    const specRows = (s5.body.find((b) => b.type === 'table') as { rows: string[][] }).rows.slice(1);
    const spec = (item: string) => (specRows.find((r) => r[0] === item) || [])[1] || '';
    const p: Rec = {
      key: program, name: t1[1], display_name: h2[1], short_name: short, version: t1[2], generated: h2[3],
      replaces: h2[4], prior_version: priorVersion, prior_apps: priorApps, status: 'published', published: true,
      coach_display_name: spec('Coach role display name'), group_display_name: spec('Savings group display name'),
      curriculum_title: curriculumTitles[program], copied_from: '', notes: '',
    };
    lib.programs.push(p);
    const tokens: Tokens = {
      program: String(p.name), display_name: String(p.display_name), short, version: String(p.version),
      generated: String(p.generated), replaces: String(p.replaces), prior_version: priorVersion, prior_apps: priorApps,
    };
    const tz = (s: string) => templatize(s, tokens);

    sharedText('pdd.title', 'PDD title', program, tokens, titleLine.trim());
    header.forEach((h, k) => sharedText(`pdd.header.${k + 1}`, `PDD header, paragraph ${k + 1}`, program, tokens, h));
    if (header.length !== 5) flag(src, 'header', `Expected 5 header paragraphs, found ${header.length}.`);
    sharedText('pdd.instructions', '1. Instructions to ACE', program, tokens, md(sec(/^1\. /)[0].body));

    // 2. scripts
    const s2 = sec(/^2\. /)[0];
    const s2table = s2.body.find((b) => b.type === 'table') as { rows: string[][] };
    sharedText('pdd.scripts.intro', '2. Scripts: intro', program, tokens, md(s2.body.filter((b) => b.type !== 'table')));
    s2table.rows.slice(1).forEach((r, k) => {
      const key = (r[2].match(/section 2\.1 \((\w+)\)/) || [])[1] || '';
      lib.script_uses.push({ program, order: k + 1, label: r[0], used_in: r[1], status: r[2], script: key });
    });
    sharedText('pdd.scripts.text_intro', '2.1 Script text: intro', program, tokens, md(sec(/^2\.1 /)[0].body));
    const scriptOrder: string[] = [];
    sec(/^2\.1\.\d+ /).forEach((s, k) => {
      const heading = (s.head as { text: string }).text.replace(/^2\.1\.\d+ /, '');
      const keyM = (paras(s.body)[0] || '').match(/Key: (\w+)\./);
      const key = keyM ? keyM[1] : slug(heading);
      if (!keyM) flag(src, `2.1.${k + 1} ${heading}`, 'Script has no "Key:"; keyed by its heading.');
      const body = s.body.map((b) => {
        if (b.type === 'table' && b.rows[0][0] === '#' && /Criterion/.test(b.rows[0][1] || '')) {
          b.rows.slice(1).forEach((r) => lib.criteria.push({
            program, number: Number(r[0]), criterion: r[1], question: r[2], evidence: r[3] || '',
            required: /\(required\)/i.test(r[1]), alone_only: /only alone/i.test(r[1]),
          }));
          return { type: 'para', text: '{{criteria}}', line: b.line } as Block;
        }
        return b;
      });
      const programsM = (paras(s.body)[0] || '').match(/Programs: ([^.]+)\./);
      const rec = { key, program, heading, text: tz(md(body)), programs: programsM ? programsM[1] : '', tokens };
      scriptOrder.push(key);
      (scriptsByKey[key] = scriptsByKey[key] || []).push(rec);
    });

    progText(program, 'scripts.order', JSON.stringify(scriptOrder));

    // 3. modules
    const s3 = sec(/^3\. Modules$/)[0];
    const intro = paras(s3.body)[0];
    const [introHead, notUsed] = intro.split(' Options not used: ');
    sharedText('pdd.modules.intro', '3. Modules: intro (the "Options not used" list is generated)', program, tokens, introHead);
    notUsedLists[program] = (notUsed || '').replace(/\.$/, '').split(', ').filter(Boolean);
    const mtable = (s3.body.find((b) => b.type === 'table') as { rows: string[][] }).rows.slice(1);
    mtable.forEach((r) => {
      if (!moduleByName[r[0]]) {
        const order = Object.keys(moduleByName).length + 1;
        moduleByName[r[0]] = { code: `b${String(order).padStart(2, '0')}`, name: r[0], order, intro: null };
        lib.modules.push(moduleByName[r[0]]);
      }
    });
    if (lib.modules.length !== mtable.length) flag(src, '3. Modules table', 'Module list differs from the other program\'s.');

    for (const s of sec(/^3\.\d+ /)) {
      const modName = (s.head as { text: string }).text.replace(/^3\.\d+ /, '');
      const mod = moduleByName[modName];
      if (!mod) { flag(src, modName, 'Module section not in the module table; skipped.'); continue; }
      const row = mtable.find((r) => r[0] === modName)!;
      const optAt = s.body.findIndex((b) => b.type === 'para' && b.text.startsWith('Option: '));
      const idB = s.body[optAt + 1] as { text: string };
      const optName = (s.body[optAt] as { text: string }).text.replace(/^Option: /, '');
      const idM = idB.text.match(/^ID: ([a-z0-9-]+\.[a-z0-9-]+)(?: (.*))?$/);
      if (optAt < 0 || !idM) { flag(src, modName, 'No "Option:" / "ID:" lines; module skipped.'); continue; }
      const optionId = idM[1];
      const introText = tz(md(s.body.slice(0, optAt)));
      if (mod.intro === null) mod.intro = introText;
      const choice: Rec = { program, module: mod.code, option: optionId,
        table_label: row[1] === optionId ? '' : row[1], intro: introText === mod.intro ? '' : introText };
      if (!row[1].startsWith(optionId)) flag(src, modName, `Module table names "${row[1]}" but the section's option is ${optionId}.`);
      lib.program_choices.push(choice);

      // segments
      const segs: { key: string; label: string; blocks: Block[] }[] = [];
      const counts: Record<string, number> = {};
      for (const b of s.body.slice(optAt + 2)) {
        const hit = b.type === 'para' ? LABELS.find(([, re]) => re.test(b.text)) : undefined;
        if (hit || !segs.length) {
          const k = hit ? hit[0] : 'intro';
          counts[k] = (counts[k] || 0) + 1;
          segs.push({ key: counts[k] > 1 ? `${k}_${counts[k]}` : k, label: hit ? (b as { text: string }).text.split(/(?<=\.) /)[0].slice(0, 60) : '', blocks: [] });
        }
        segs[segs.length - 1].blocks.push(b);
      }
      let form = 0;
      const segOut = segs.map((sg) => {
        const out = sg.blocks.map((b) => {
          if (sg.key.startsWith('settings') && b.type === 'table' && b.rows[0][0] === 'Setting' && b.rows[0][1] === 'Allowed values') {
            const n = form++;
            b.rows.slice(1).forEach((r, k) => {
              const key = `${optionId}#${n}/${slug(r[0])}`;
              const def = defsByKey[key];
              if (!def) {
                defsByKey[key] = { key, option: optionId, form: n, name: r[0], allowed_values: r[1], order: k + 1 };
                lib.setting_defs.push(defsByKey[key]);
                if (optionsById[optionId]) flag(src, `${optionId} / ${r[0]}`, 'Setting appears in this program\'s table only; the other program\'s table has no row for it.');
              } else if (def.allowed_values !== r[1]) {
                flag(src, `${optionId} / ${r[0]}`, 'Allowed values differ between the programs\' tables; the library keeps the first.',
                  `${def.allowed_values} | ${r[1]}`);
              }
              lib.program_settings.push({ program, setting: key, value: r[2] ?? '' });
            });
            if (b.rows[0][2] !== `${short} value`) flag(src, `${optionId} settings`, `Settings table header "${b.rows[0][2]}" is not "${short} value".`);
            return { type: 'para', text: `{{settings:${n}}}`, line: b.line } as Block;
          }
          return b;
        });
        return { key: sg.key, label: sg.label, text: tz(md(out)) };
      });
      const existing = optionsById[optionId];
      if (!existing) {
        optionsById[optionId] = { option_id: optionId, module: mod.code, name: optName, id_note: idM[2] || '',
          not_used_label: '', segments: segOut, order: 0 };
        lib.options.push(optionsById[optionId]);
      } else {
        if (existing.name !== optName) flag(src, optionId, 'Option name differs between the programs.', `${existing.name} | ${optName}`);
        const base = existing.segments as { key: string; text: string }[];
        const sameKeys = base.map((x) => x.key).join() === segOut.map((x) => x.key).join();
        if (!sameKeys) {
          progText(program, `option:${optionId}:__segments`, JSON.stringify(segOut));
          flag(src, optionId, 'The option\'s sections are laid out differently in the two PDDs; this program keeps its own layout.',
            `${base.map((x) => x.key).join(', ')} | ${segOut.map((x) => x.key).join(', ')}`);
        } else {
          segOut.forEach((sg, k) => {
            if (gen.pgFill(base[k].text, tokens) !== gen.pgFill(sg.text, tokens)) {
              progText(program, `option:${optionId}:${sg.key}`, sg.text);
              flag(src, `${optionId} / ${sg.label || sg.key}`, 'Shared option text differs between the two PDDs (program-specific wording in a shared option); this program keeps its own wording.');
            }
          });
        }
      }
    }

    // 4. Learn
    const s4 = sec(/^4\. Learn$/)[0];
    sharedText('pdd.learn.intro', '4. Learn: intro', program, tokens, md(s4.body));
    const h41 = (sec(/^4\.1 /)[0].head as { text: string }).text.replace(/^4\.1 /, '');
    sharedText('pdd.learn.coach_heading', '4.1 heading', program, { ...tokens, coach: String(p.coach_display_name) }, h41, ['coach']);
    for (const [re, role] of [[/^4\.1 /, 'coach'], [/^4\.2 /, 'enum']] as const) {
      const tb = sec(re)[0].body.find((b) => b.type === 'table') as { rows: string[][] };
      tb.rows.slice(1).forEach((r, k) => {
        const lesson = lib.lessons.find((l) => l.role === role && (l.title === r[1]
          || (l.program === program && String(l.lesson_id).endsWith('.program') && /program and your role/i.test(r[1]))));
        if (!lesson) flag(src, `4.${role === 'coach' ? 1 : 2} lesson ${r[0]}`, `No lesson titled "${r[1]}" for the ${role} role in the Learn lesson text.`);
        lib.program_lessons.push({ program, role, order: k + 1, title: r[1], lesson: lesson ? lesson.lesson_id : '',
          included_because: r[2], source: r[3] || '' });
      });
    }
    sharedText('pdd.learn.changes', '4.3 What changes from the prior build', program, tokens, md(s43.body));

    // 5. specifics
    specRows.forEach((r, k) => lib.specifics.push({ program, order: k + 1, item: r[0], value: r[1] || '' }));
  }

  // ---- shared texts: library wording, or each program's own ---------------------------------
  for (const [key, { title, only, byProgram }] of Object.entries(shared)) {
    const [first, ...others] = byProgram;
    const template = templatize(first.raw, first.tokens, only);
    libText(key, title, template);
    const fill = (s: string, tk: Tokens) => gen.pgFill(s, tk);
    const differs = others.filter((o) => fill(template, o.tokens) !== o.raw);
    if (differs.length) {
      for (const o of byProgram) {
        progText(o.program, key, templatize(o.raw, o.tokens, only));
      }
      if (!/^pdd\.header\.[14]$|^pdd\.learn\.changes$/.test(key)) {
        flag('pdd', key, 'The two PDDs word this shared part differently; each program keeps its own wording.');
      }
    }
  }

  // ---- scripts: one record when both programs' text matches, else one per program ------------
  for (const [key, recs] of Object.entries(scriptsByKey)) {
    const [first, ...others] = recs;
    const same = others.every((o) => gen.pgFill(first.text as string, o.tokens as Tokens) === gen.pgFill(o.text as string, o.tokens as Tokens)
      && o.heading === first.heading);
    const strip = (r: Rec) => { const { tokens: _t, ...rest } = r; return rest; };
    if (recs.length > 1 && same) {
      lib.scripts.push({ ...strip(first), program: '' });
    } else {
      for (const r of recs) lib.scripts.push({ ...strip(r), program: recs.length > 1 ? r.program : r.program });
      if (recs.length > 1) flag('pdd', `script ${key}`, 'A script both programs use is worded differently in the two PDDs; each keeps its own text.');
    }
  }

  // ---- options neither PDD specifies, from the "Options not used" lists -----------------------
  const optionByName = (n: string) => lib.options.find((o) => n === o.name || n.startsWith(`${o.name} `));
  for (const [program, names] of Object.entries(notUsedLists)) {
    for (const n of names) {
      const o = optionByName(n);
      if (o) { if (n !== o.name) o.not_used_label = n; continue; }
      if (/observation/i.test(n) && !lib.options.find((x) => x.name === n)) {
        const mod = lib.modules.find((m) => m.name === 'Supervision');
        lib.options.push({ option_id: 'supervision.in-app-observation', module: mod ? mod.code : '', name: n, id_note: '',
          not_used_label: '', segments: [], order: 0 });
        flag(`pdd-${program}`, `Options not used: ${n}`, 'Named only in an "Options not used" list: no PDD specifies it. The import gives it the id supervision.in-app-observation and puts it in Supervision (by its name); both are assumptions to confirm with Sophie, and it has no text.');
      } else if (!lib.options.find((x) => x.name === n)) {
        flag(`pdd-${program}`, `Options not used: ${n}`, 'Named in an "Options not used" list but matches no option; not placed.');
      }
    }
  }
  // order options inside each module by first appearance
  lib.options.forEach((o, k) => { o.order = k + 1; });

  // ---- lesson tags vs option ids ---------------------------------------------------------------
  for (const l of lib.lessons) {
    for (const m of String(l.tags).matchAll(/b(\d{2})\.([a-z0-9-]+)/g)) {
      const mod = lib.modules.find((x) => x.code === `b${m[1]}`);
      const hit = lib.options.find((o) => o.module === mod?.code && String(o.option_id).endsWith(`.${m[2]}`));
      if (!hit) {
        const ids = lib.options.filter((o) => o.module === mod?.code).map((o) => o.option_id).join(', ');
        flag('learn-lesson-text', `${l.lesson_id} tag ${m[0]}`, `Lesson tag does not match an option id in module ${mod ? mod.name : m[1]} (${ids || 'none'}).`);
      }
    }
  }

  // ---- the "Options not used" list the generator will write must equal the source's -----------
  for (const [program, names] of Object.entries(notUsedLists)) {
    const chosen = new Set(lib.program_choices.filter((c) => c.program === program).map((c) => c.option));
    const generated = [...lib.modules].sort((a, b) => Number(a.order) - Number(b.order)).flatMap((m) =>
      lib.options.filter((o) => o.module === m.code && !chosen.has(o.option_id)).map((o) => (o.not_used_label || o.name) as string));
    if (generated.join(', ') !== names.join(', ')) {
      flag(`pdd-${program}`, 'Options not used', 'The generated "Options not used" list differs from the source\'s.', `${names.join(', ')} | ${generated.join(', ')}`);
    }
  }

  for (const m of lib.modules) if (m.intro === null) m.intro = '';
  lib.import_flags = flags;
  return { lib, flags };
}


// =================================================================================================
// The component catalogue
// =================================================================================================

export const CATALOGUE_COLLECTIONS = [
  'phases', 'components', 'variants', 'choices', 'blocks', 'doc_texts', 'programs', 'program_components',
  'program_overrides', 'criteria', 'script_uses', 'program_lessons', 'specifics', 'program_changes',
  'open_questions', 'import_flags', 'library_rules',
] as const;

const firstSentence = (text: string, max: number | null = 300) => {
  const s = String(text || '').replace(/^\[FIXED\]\s*/, '').replace(/^(What it does|Form content|Who and when)\.\s*/, '')
    .replace(/^\[FIXED\]\s*/, '').split('\n').find((l) => l.trim() && !l.startsWith('|')) || '';
  const m = s.match(/^(.+?[.!?])(\s|$)/);
  const first = (m ? m[1] : s).trim();
  // A card summary is clipped at a word with an ellipsis, never mid-word; a payment summary is never
  // clipped (it is what the fidelity check and the builder read as the payment unit).
  if (max == null || first.length <= max) return first;
  return first.slice(0, max).replace(/\s+\S*$/, '').replace(/[,;:]$/, '') + '…';
};
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Split an allowed-values text on top-level semicolons (not inside parentheses). */
export function splitTop(text: string, sep = ';'): string[] {
  const out: string[] = []; let depth = 0; let cur = '';
  for (const ch of text) {
    if (ch === '(') depth++;
    if (ch === ')') depth = Math.max(0, depth - 1);
    if (ch === sep && depth === 0) { out.push(cur.trim()); cur = ''; continue; }
    cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

const WORD_NUM: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };

export interface TypedChoice {
  kind: ChoiceKind; options: { value: string | boolean; label: string }[]; unit: string; min: number | null;
  max: number | null; range: boolean; currency: string; why_text: string;
}

/** Type one setting from its allowed values (rules first, then CHOICE_TYPES). */
export function typeChoice(key: string, allowed: string, programValues: string[]): TypedChoice {
  const slugKey = key.split('/').pop() || key;
  const o = CHOICE_TYPES[key] || CHOICE_TYPES[slugKey];
  const base: TypedChoice = { kind: 'text', options: [], unit: '', min: null, max: null, range: false, currency: '', why_text: '' };
  const listOptions = (parts: string[]) => parts.map((p) => ({ value: slug(p.replace(/\s*\(.*$/, '').replace(/,.*$/, '')) || slug(p), label: capital(p) }));
  let parts = splitTop(allowed.replace(/^Any of:\s*/, ''));
  const onOff = (ps: string[]) => ps.length === 2 && ps.every((p) => /^(on|off|yes|no)\b/i.test(p))
    && new Set(ps.map((p) => p.toLowerCase().match(/^(on|off|yes|no)/)![1])).size === 2;
  if (o) {
    const t: TypedChoice = { ...base, kind: o.kind, unit: o.unit || '', min: o.min ?? null, range: !!o.range, why_text: o.why_text || '' };
    if (o.kind === 'multi_select') {
      if (/^Any of:/.test(allowed) || parts.length > 1) t.options = listOptions(parts);
      else if (/,/.test(allowed)) t.options = listOptions(allowed.split(/,\s*/));
      else {
        // a free list ("A list"): the options are the ones the programs' values name
        const seen = new Set<string>();
        for (const v of programValues) for (const p of splitTop(v)) if (!seen.has(p.toLowerCase())) { seen.add(p.toLowerCase()); parts = [p]; t.options.push(...listOptions([p])); }
      }
    } else if (o.kind === 'single_select') t.options = listOptions(parts);
    else if (o.kind === 'yes_no') t.options = [{ value: true, label: capital(parts[0]) }, { value: false, label: 'Off' }];
    else if (o.kind === 'money') t.currency = programValues.some((v) => v.includes('₦')) ? 'NGN' : '';
    return t;
  }
  if (/^Any of:/.test(allowed)) return { ...base, kind: 'multi_select', options: listOptions(parts) };
  if (onOff(parts)) {
    const on = parts.find((p) => /^(on|yes)/i.test(p))!; const off = parts.find((p) => /^(off|no)/i.test(p))!;
    return { ...base, kind: 'yes_no', options: [{ value: true, label: capital(on) }, { value: false, label: capital(off) }] };
  }
  if (/^A number$/i.test(allowed)) return { ...base, kind: 'number', min: 0 };
  if (parts.length >= 2) return { ...base, kind: 'single_select', options: listOptions(parts) };
  return { ...base, why_text: 'Not typed: the allowed values name no options, number or amount.' };
}

/** A program's typed value for a choice, read from the value text the PDD prints. `null` when it cannot be read. */
export function typedValue(t: TypedChoice, text: string): unknown {
  const v = text.trim(); const lv = v.toLowerCase();
  if (!v || /^placeholders?\b/i.test(v)) return null;
  switch (t.kind) {
    case 'yes_no':
      if (/^(on|yes|given|allowed|shown)\b/i.test(v)) return true;
      if (/^(off|no|not|none)\b/i.test(v)) return false;
      return null;
    case 'single_select': {
      // the exact option, else the longest option the words start with, else an option that starts with the words
      const ls = (op: { label: string }) => op.label.toLowerCase();
      const byLen = [...t.options].sort((a, b) => ls(b).length - ls(a).length);
      const hit = t.options.find((op) => ls(op) === lv)
        || byLen.find((op) => lv.startsWith(ls(op)) || lv.startsWith(ls(op).split(/[,(:]/)[0].trim()))
        || t.options.find((op) => ls(op).startsWith(lv));
      return hit ? hit.value : null;
    }
    case 'multi_select': {
      if (/^all\b/i.test(v)) return null;
      const hits = t.options.filter((op) => lv.includes(op.label.toLowerCase().replace(/,.*$/, '').replace(/\s*\(.*$/, '')));
      return hits.length ? hits.map((h) => h.value) : null;
    }
    case 'number': {
      if (t.range) {
        const r = v.match(/(\d+)\s*to\s*(\d+)/); if (r) return { min: Number(r[1]), max: Number(r[2]) };
        const u = v.match(/up to (\d+)/i); if (u) return { min: null, max: Number(u[1]) };
        return null;
      }
      const d = v.match(/\b(\d+)\b/); if (d) return Number(d[1]);
      const w = lv.match(/\b(one|two|three|four|five|six|seven|eight|nine|ten)\b/); if (w) return WORD_NUM[w[1]];
      return null;
    }
    case 'money': {
      const m = v.match(/([₦$])\s?([\d,]+)/); if (!m) return null;
      return { amount: Number(m[2].replace(/,/g, '')), currency: m[1] === '₦' ? 'NGN' : 'USD' };
    }
    default: return v;
  }
}

export interface Catalogue extends Lib {}

/** Build the component catalogue from the parsed sources. */
export function buildCatalogue(src: Lib, flags: Rec[]): Catalogue {
  const flag = (source: string, location: string, issue: string, text = '') => flags.push({ source, location, issue, text, status: 'open' });
  const cat: Catalogue = Object.fromEntries(CATALOGUE_COLLECTIONS.map((c) => [c, [] as Rec[]]));
  const compByCode: Record<string, (typeof COMPONENTS)[number]> = Object.fromEntries(COMPONENTS.map((c) => [c.code, c]));

  // ---- phases and components ----------------------------------------------------------------
  cat.phases = PHASES.map((p) => ({ ...p }));
  for (const m of src.modules) {
    const meta = compByCode[String(m.code)];
    if (!meta) throw new Error(`no component meta for ${m.code}`);
    const inPhase = COMPONENTS.filter((c) => c.phase === meta.phase);
    cat.components.push({
      key: meta.key, code: m.code, name: m.name, phase: meta.phase, order: inPhase.indexOf(meta) + 1, library_order: m.order,
      icon: meta.icon, purpose: meta.purpose, description: meta.description, required: meta.required,
      required_basis: meta.required_basis, required_confirmed: meta.required_confirmed, intro: m.intro,
    });
    if (!meta.required_confirmed) flag('catalogue', `component ${meta.key}`, `Can a program switch off "${m.name}"? ${meta.required_basis}`);
  }

  // ---- variants, and their form sections as building blocks ----------------------------------
  const forms: Rec[] = [];
  for (const o of src.options) {
    const comp = compByCode[String(o.module)];
    const id = String(o.option_id);
    const vm = VARIANTS[id];
    if (!vm) throw new Error(`no variant meta for ${id}`);
    const segs = o.segments as { key: string; label: string; text: string }[];
    const formSecs = FORM_SECTIONS[id] || [];
    const sections = segs.map((sg) => {
      const f = formSecs.find(([k]) => k === sg.key);
      if (!f) return sg;
      const n = formSecs.indexOf(f) + 1;
      const what = segs.find((x) => x.key === (n === 1 ? 'what_it_does' : `what_it_does_${n}`));
      const key = `form.${id}${formSecs.length > 1 ? `.${n}` : ''}`;
      forms.push({ key, type: 'form', title: f[1], summary: firstSentence(what ? what.text : sg.text), body: sg.text,
        used_by: [id], program: '', revision_of: '', status: 'baseline', source: `PDD option ${id}, section ${sg.key}`,
        order: forms.length + 1, meta: { variant: id, section: sg.key } });
      return { key: sg.key, label: sg.label, block: key };
    });
    const pay = segs.find((x) => x.key === 'payment');
    cat.variants.push({
      key: id, component: comp.key, name: o.name, order: o.order, when_to_choose: vm.when_to_choose,
      summary: firstSentence((segs.find((x) => x.key === 'what_it_does') || { text: '' }).text),
      adds: { forms: vm.forms, roles: vm.roles, payments: pay ? [firstSentence(pay.text.replace(/^Payment and verification\.\s*/, ''), null)] : [], lessons: [] as string[] },
      sections, id_note: o.id_note, not_used_label: o.not_used_label,
      status: segs.length ? 'specified' : 'named only (no PDD specifies it)',
    });
  }

  // ---- choices (typed settings) ----------------------------------------------------------------
  const valuesByKey: Record<string, string[]> = {};
  for (const s of src.program_settings) (valuesByKey[String(s.setting)] = valuesByKey[String(s.setting)] || []).push(String(s.value));
  const typed: Record<string, TypedChoice> = {};
  for (const d of src.setting_defs) {
    const key = String(d.key);
    const t = typeChoice(key, String(d.allowed_values), valuesByKey[key] || []);
    typed[key] = t;
    cat.choices.push(withExplain({
      key, variant: d.option, table: d.form, order: d.order, label: d.name, kind: t.kind, options: t.options,
      unit: t.unit, min: t.min, max: t.max, range: t.range, currency: t.currency, default: null,
      help: `Allowed values: ${d.allowed_values}${t.unit ? ` (${t.unit})` : ''}`, allowed_values: d.allowed_values,
      typing_note: t.why_text, only_if_set: false,
    }));
  }

  // ---- blocks --------------------------------------------------------------------------------
  const allVariantText = (v: Rec) => (v.sections as Rec[]).map((s) => String(s.text || (forms.find((f) => f.key === s.block) || {}).body || '')).join('\n');
  const variantsMentioning = (re: RegExp) => cat.variants.filter((v) => re.test(allVariantText(v))).map((v) => String(v.key));
  for (const s of src.standards) {
    cat.blocks.push({ key: `standard.${s.code}`, type: 'standard', title: `${s.code}. ${s.title}`, summary: firstSentence(String(s.text)),
      body: s.text, used_by: variantsMentioning(new RegExp(`\\b${s.code}\\b`)), program: '', revision_of: '', status: 'baseline',
      source: 'Common build document (17 Nov 2026), section 2', order: s.order, meta: { code: s.code, title: s.title, locked: s.locked, decided: s.decided } });
  }
  for (const h of src.shared_sections) {
    const fixed = String(h.text).split('\n\n').find((p) => p.startsWith('[FIXED]')) || String(h.text);
    cat.blocks.push({ key: `shared.${h.code}`, type: 'shared_section', title: `${h.code}. ${h.title}`, summary: firstSentence(fixed),
      body: h.text, used_by: variantsMentioning(new RegExp(`\\b${h.code}\\b`)), program: '', revision_of: '', status: 'baseline',
      source: 'Common build document (17 Nov 2026), section 3', order: h.order,
      meta: { code: h.code, title: h.title, included_in: h.included_in, settings_text: h.settings_text, ace_items: h.ace_items } });
  }
  const componentsNamed = (text: string) => cat.components.filter((c) => text.includes(String(c.name))).map((c) => String(c.key));
  src.scripts.forEach((s, k) => {
    const uses = src.script_uses.filter((u) => u.script === s.key).map((u) => String(u.used_in)).join(' ');
    cat.blocks.push({ key: `script.${s.key}${s.program ? `@${s.program}` : ''}`, type: 'script', title: s.heading,
      summary: firstSentence(String(s.text).replace(/^Key: \w+\.\s*(Programs: [^.]+\.\s*)?/, '')),
      body: s.text, used_by: componentsNamed(uses), program: s.program, revision_of: '', status: 'baseline',
      source: `PDD section 2.1 (${s.program || 'both programs'})`, order: k + 1, meta: { script_key: s.key, programs: s.programs } });
  });
  for (const l of src.lessons) {
    const tags = [...String(l.tags).matchAll(/b\d{2}\.[a-z0-9-]+/g)].map((m) => m[0]);
    const used = tags.map((t) => LESSON_TAGS[t]).filter(Boolean);
    for (const t of tags) if (!LESSON_TAGS[t]) flag('catalogue', `lesson ${l.lesson_id}`, `Lesson tag ${t} maps to no option.`);
    cat.blocks.push({ key: `lesson.${l.lesson_id}${l.program ? `@${l.program}` : ''}`, type: 'lesson', title: l.title,
      summary: firstSentence(String(l.text)), body: l.text, used_by: used, program: l.program, revision_of: '', status: 'baseline',
      source: 'Learn lesson text (22 Nov 2026)', order: l.order,
      meta: { lesson_id: l.lesson_id, role: l.role, role_label: l.role_label, tags: l.tags, preface: l.preface } });
    for (const v of used) { const vr = cat.variants.find((x) => x.key === v); if (vr) (vr.adds as { lessons: string[] }).lessons.push(String(l.lesson_id)); }
  }
  for (const s of src.sessions) {
    cat.blocks.push({ key: `session.${s.program}.${String(s.order).padStart(2, '0')}`, type: s.kind === 'front' ? 'curriculum_intro' : 'coaching_session',
      title: s.title || 'Curriculum: introduction', summary: firstSentence(String(s.text)), body: s.text, used_by: ['sessions.group', 'coaching.home-visit'],
      program: '', revision_of: '', status: 'baseline', source: `Curriculum (${s.program})`, order: s.order,
      meta: { curriculum: s.program, kind: s.kind, number: s.number } });
  }
  cat.blocks.push(...forms);
  // instruments: a reference card quoting every PDD paragraph that names it (library wording)
  INSTRUMENTS.forEach((ins, k) => {
    const quotes: string[] = [];
    for (const v of cat.variants) {
      for (const sec of v.sections as Rec[]) {
        const text = String(sec.text || (forms.find((f) => f.key === sec.block) || {}).body || '');
        for (const para of text.split('\n\n')) if (ins.match.test(para) && !para.startsWith('|')) quotes.push(`- (${v.name}) ${para.replace(/\n/g, ' ')}`);
      }
    }
    cat.blocks.push({ key: `instrument.${ins.key}`, type: 'instrument', title: ins.title, summary: ins.summary,
      body: `What the library says about it, quoted from the options that use it:\n\n${quotes.join('\n')}`, used_by: ins.used_by,
      program: '', revision_of: '', status: 'baseline', source: 'Quoted from the PDD option sections', order: k + 1, meta: ins.source_file ? { source_file: ins.source_file } : {} });
  });

  // ---- document skeleton texts ----------------------------------------------------------------
  cat.doc_texts = src.library_texts.map((t) => ({ ...t }));

  // ---- programs as saved configurations -------------------------------------------------------
  for (const p of src.programs) {
    cat.programs.push({ ...p, based_on: '', curriculum: p.key, block_revisions: {}, changed_on: isoDate(String(p.generated)),
      summary: `${p.name} ${p.version}, imported from Sophie Feintuch's option spec library v2 as generated on ${p.generated}.` });
    const choices = src.program_choices.filter((c) => c.program === p.key);
    for (const comp of cat.components) {
      const ch = choices.find((c) => c.module === comp.code);
      const variant = ch ? String(ch.option || '') : '';
      const values: Record<string, Rec> = {};
      for (const s of src.program_settings.filter((x) => x.program === p.key)) {
        const def = src.setting_defs.find((d) => d.key === s.setting)!;
        const v = cat.variants.find((x) => x.key === def.option)!;
        if (v.component !== comp.key) continue;
        values[String(s.setting)] = { value: typedValue(typed[String(s.setting)], String(s.value)), text: s.value };
      }
      cat.program_components.push({ program: p.key, component: comp.key, enabled: !!variant, variant,
        values, table_label: ch ? ch.table_label : '', intro: ch ? ch.intro : '', note: '' });
    }
  }
  cat.program_overrides = src.program_texts.map((t) => ({ ...t, source: 'import' }));
  for (const c of ['criteria', 'script_uses', 'program_lessons', 'specifics'] as const) cat[c] = src[c].map((r) => ({ ...r }));
  return cat;
}

// ---- open questions ------------------------------------------------------------------------------
export function parseOpenQuestions(md: string): Rec[] {
  const out: Rec[] = [];
  let group = '';
  let cur: Rec | null = null;
  for (const line of md.split('\n')) {
    const g = line.match(/^## (.+)$/);
    if (g) { group = g[1]; cur = null; continue; }
    const q = line.match(/^\*\*(Q\d+)\. (.+?)\*\*\s*(.*)$/);
    if (q) {
      const link = OPEN_QUESTION_LINKS[q[1]] || { components: [], blocks: [], programs: ['both'] };
      cur = { key: q[1], title: q[2], group, body: '', order: Number(q[1].slice(1)), components: link.components, blocks: link.blocks,
        programs: link.programs, status: 'open', source: 'sophie-latest/sophie-open-questions.md (10 Dec 2026)' };
      if (q[3].trim()) cur.body = `${q[3].trim()}\n`;
      out.push(cur); continue;
    }
    if (cur && !/^# /.test(line)) cur.body = `${cur.body}${line}\n`;
  }
  for (const q of out) q.body = String(q.body).trim();
  return out;
}

// ---- the whole import ------------------------------------------------------------------------------
export interface ImportResult { cat: Lib; flags: Rec[] }

export function runImport(sourceDir = SOURCE_DIR, latestDir = LATEST_DIR): ImportResult {
  const { lib: src, flags } = parseSources(sourceDir);
  const cat = buildCatalogue(src, flags);
  cat.program_changes = applyLatest(cat, latestDir);
  // which programs an open question concerns: its family's programs ("both" = every program)
  const keysOf = (fam: string) => cat.programs.filter((p) => fam === 'both' || String(p.based_on || p.key).startsWith(fam)).map((p) => String(p.key));
  cat.open_questions = parseOpenQuestions(readFileSync(join(latestDir, 'sophie-open-questions.md'), 'utf8'))
    .map((q) => ({ ...q, programs: [...new Set((q.programs as string[]).flatMap(keysOf))] }));
  for (const spec of LATEST) {
    flags.push({ source: 'catalogue', location: `${spec.key} section 1`, status: 'open', text: '',
      issue: `Instruction 1 of ${spec.key} still tells ACE to compare with the build its baseline replaced (and that build's app versions), word for word: the live ${spec.base} apps it really replaces are not versioned in any input. Confirm the comparison build before a run.` });
    for (const c of cat.program_changes.filter((x) => x.program === spec.key && x.result === 'skipped')) {
      flags.push({ source: `sophie-latest/${spec.file}`, location: String(c.delta_id), issue: `Not applied to ${spec.key}: ${c.reason}`, text: String(c.after), status: 'open' });
    }
  }
  // the library's rules (what a program started from scratch gets) and Sophie's 15 Dec module names
  promoteComponents(cat);
  cat.library_rules = promoteRules(cat);
  flags.push({ source: 'catalogue', location: 'library_rules', status: 'open', text: '',
    issue: `A program started from scratch gets the latest programs' wording as the library's: Sophie's 10 Dec changes (Standards S5, S11, S12, shared sections H1 to H8, and ${cat.library_rules.filter((r) => r.status === DATED_STATUS).length} rules of form wording, criteria and section 5) are not yet confirmed by her; where Smallholder and Kaduna-adjacent differ, the walk's focus choice picks which. Escalation and referral and Learn are modules of her 15 Dec list with no PDD module of their own; Market assessment is left out (the library says the program's market assessment is done off-platform and specifies none).` });
  cat.import_flags = flags;
  return { cat, flags };
}

function main() {
  const args = process.argv.slice(2);
  const opt = (name: string, d: string) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : d; };
  const out = opt('--out', DATA_DIR);
  const { cat, flags } = runImport(opt('--source', SOURCE_DIR));
  mkdirSync(out, { recursive: true });
  // the data directory holds exactly the catalogue's collections
  if (existsSync(out)) for (const f of readdirSync(out)) if (f.endsWith('.json') && !(CATALOGUE_COLLECTIONS as readonly string[]).includes(f.replace(/\.json$/, ''))) unlinkSync(join(out, f));
  for (const name of CATALOGUE_COLLECTIONS) writeFileSync(join(out, `${name}.json`), `${JSON.stringify(cat[name] || [], null, 1)}\n`);
  console.log(JSON.stringify(Object.fromEntries(CATALOGUE_COLLECTIONS.map((c) => [c, (cat[c] || []).length])), null, 1));
  console.log(`${flags.length} flags written to ${join(out, 'import_flags.json')}`);
}

if (isMain(import.meta.url)) main();
