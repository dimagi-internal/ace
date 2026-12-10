#!/usr/bin/env npx tsx
/**
 * Import Sophie Feintuch's PovGrad option spec library (its six generated documents, exported
 * as text into apps/povgrad-library/source/) into the PovGrad library app's records:
 * one JSON file per collection under apps/povgrad-library/data/.
 *
 *   npx tsx scripts/povgrad-import.ts [--source <dir>] [--out <dir>]
 *
 * It keeps the source wording and never guesses: wherever the two programs' documents say a
 * shared thing differently, the library keeps one wording and the program keeps its own
 * (program_texts), and an `import_flags` row says so. Anything it cannot place is flagged too.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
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

export interface ImportResult { lib: Lib; flags: Rec[] }

export function runImport(sourceDir = SOURCE_DIR): ImportResult {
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

function main() {
  const args = process.argv.slice(2);
  const opt = (name: string, d: string) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : d; };
  const out = opt('--out', DATA_DIR);
  const { lib, flags } = runImport(opt('--source', SOURCE_DIR));
  mkdirSync(out, { recursive: true });
  for (const [name, rows] of Object.entries(lib)) writeFileSync(join(out, `${name}.json`), `${JSON.stringify(rows, null, 1)}\n`);
  const counts = Object.fromEntries(Object.entries(lib).map(([k, v]) => [k, v.length]));
  console.log(JSON.stringify(counts, null, 1));
  console.log(`${flags.length} flags written to ${join(out, 'import_flags.json')}`);
}

if (import.meta.url === `file://${process.argv[1]}`) main();
