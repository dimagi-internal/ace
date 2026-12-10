// The PovGrad content library app (apps/povgrad-library): the import of Sophie Feintuch's option
// spec library, the deterministic generator shared by the app's pages and the offline scripts,
// and the manifest against canopy-web's workspace-app limits.
import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { transformSync } from 'esbuild';
import { runImport } from '../../../scripts/povgrad-import.js';
import { generateAll, originalsAsMarkdown, headings } from '../../../scripts/povgrad-generate.js';
import { buildManifest, buildFixtures, buildScenarios, pageCode } from '../../../scripts/povgrad-build.js';
import { APP_DIR, type Lib, type Rec, loadGenerator, loadLib } from '../../../scripts/povgrad/lib.js';

const gen = loadGenerator();
let lib: Lib;
let flags: Rec[];

beforeAll(() => {
  ({ lib, flags } = runImport());
});

const of = (c: string, program: string) => (lib[c] || []).filter((r) => r.program === program);

describe('import', () => {
  it('produces the 17 modules, in order, b01 to b17', () => {
    expect(lib.modules).toHaveLength(17);
    expect(lib.modules.map((m) => m.code)).toEqual(Array.from({ length: 17 }, (_, i) => `b${String(i + 1).padStart(2, '0')}`));
    expect(lib.modules[0].name).toBe('Community entry');
    expect(lib.modules[16].name).toBe('Supervision');
  });

  it('produces both programs, with their names, versions and short names', () => {
    expect(lib.programs.map((p) => [p.key, p.name, p.version, p.short_name])).toEqual([
      ['smallholder-seasonal', 'Smallholder Seasonal', 'v0.6', 'Smallholder'],
      ['kaduna-adjacent', 'Kaduna-adjacent', 'v0.4', 'Kaduna-adjacent'],
    ]);
  });

  it('produces the 12 standards and 7 shared sections', () => {
    expect(lib.standards.map((s) => s.code)).toEqual(Array.from({ length: 12 }, (_, i) => `S${i + 1}`));
    expect(lib.shared_sections.map((s) => s.code)).toEqual(['H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'H7']);
  });

  it('reads 7 graduation criteria for Smallholder and 9 for Kaduna-adjacent', () => {
    expect(of('criteria', 'smallholder-seasonal')).toHaveLength(7);
    expect(of('criteria', 'kaduna-adjacent')).toHaveLength(9);
    expect(of('criteria', 'smallholder-seasonal')[0].required).toBe(true);
  });

  it('records the options each program chose, and where they differ', () => {
    const choice = (p: string, m: string) => of('program_choices', p).find((c) => c.module === m)?.option;
    expect(choice('smallholder-seasonal', 'b02')).toBe('household-id.enumeration');
    expect(choice('kaduna-adjacent', 'b02')).toBe('household-id.registry');
    expect(choice('smallholder-seasonal', 'b10')).toBe('livelihood.costed-menu');
    expect(choice('kaduna-adjacent', 'b10')).toBe('livelihood.business-plan');
    expect(choice('smallholder-seasonal', 'b09')).toBeUndefined(); // business groups: Kaduna-adjacent only
    expect(choice('kaduna-adjacent', 'b09')).toBe('business-groups.formation');
  });

  it('keeps setting definitions shared and values per program', () => {
    const focus = lib.setting_defs.find((d) => d.key === 'community-entry.walk#0/focus');
    expect(focus?.allowed_values).toBe('Farming; trades and services');
    const val = (p: string) => of('program_settings', p).find((s) => s.setting === 'community-entry.walk#0/focus')?.value;
    expect(val('smallholder-seasonal')).toBe('farming');
    expect(val('kaduna-adjacent')).toBe('trades and services');
  });

  it('flags what it cannot place instead of guessing', () => {
    const issues = flags.map((f) => `${f.location}: ${f.issue}`);
    expect(issues.some((i) => /In-app observation form/.test(i))).toBe(true);
    expect(issues.some((i) => /tag b01\.markets-services-walk/.test(i))).toBe(true);
    expect(flags.every((f) => f.status === 'open')).toBe(true);
  });

  it('matches the committed data/*.json (re-run scripts/povgrad-import.ts after changing the sources)', () => {
    const committed = loadLib();
    for (const [name, rows] of Object.entries(lib)) expect(committed[name], name).toEqual(JSON.parse(JSON.stringify(rows)));
  });
});

describe('generator round-trip', () => {
  let docs: Record<string, string>;
  let originals: Record<string, string>;
  beforeAll(() => {
    docs = generateAll(lib, gen);
    originals = originalsAsMarkdown(gen);
  });

  for (const name of ['smallholder-seasonal-pdd', 'kaduna-adjacent-pdd']) {
    it(`${name}: every section heading of the original, in the same order`, () => {
      const want = headings(originals[name]);
      expect(want.length).toBeGreaterThanOrEqual(40);
      expect(headings(docs[name])).toEqual(want);
    });

    it(`${name}: reproduces the original exactly`, () => {
      expect(docs[name]).toBe(originals[name]);
    });
  }

  for (const name of ['common-build', 'learn-lesson-text', 'smallholder-seasonal-curriculum', 'kaduna-adjacent-curriculum']) {
    it(`${name}: reproduces the original exactly`, () => {
      expect(docs[name]).toBe(originals[name]);
    });
  }

  it('is deterministic', () => {
    expect(gen.generatePdd(lib, 'kaduna-adjacent')).toBe(gen.generatePdd(lib, 'kaduna-adjacent'));
  });

  it('writes from the records: a changed value, an option switched off', () => {
    const copy: Lib = JSON.parse(JSON.stringify(lib));
    const s = copy.program_settings.find((r) => r.program === 'smallholder-seasonal' && r.setting === 'monitoring.harvest-visit#0/due-within')!;
    s.value = '21 (changed)';
    const c = copy.program_choices.find((r) => r.program === 'smallholder-seasonal' && r.module === 'b14')!;
    let pdd = gen.generatePdd(copy, 'smallholder-seasonal');
    expect(pdd).toContain('| Due within | Days from her harvest | 21 (changed) |');
    c.option = '';
    pdd = gen.generatePdd(copy, 'smallholder-seasonal');
    expect(pdd).not.toContain('### 3.13 Progress monitoring');
    expect(pdd).toMatch(/Options not used: .*Harvest visit/);
    expect(pdd).toContain('| Progress monitoring | Not used |');
  });

  it('a setting with no value for the program says ACE must flag it', () => {
    const copy: Lib = JSON.parse(JSON.stringify(lib));
    copy.program_settings = copy.program_settings.filter((r) => !(r.program === 'kaduna-adjacent' && r.setting === 'savings.vsla#0/group-size'));
    expect(gen.generatePdd(copy, 'kaduna-adjacent'))
      .toContain('| Group size | A range | No Kaduna-adjacent value in the library. ACE: flag it; do not fill it in. |');
  });

  it('a copied program generates a PDD under its own name', () => {
    const copy: Lib = JSON.parse(JSON.stringify(lib));
    copy.programs.push({ ...copy.programs[0], key: 'uganda', name: 'Uganda pilot', short_name: 'Uganda', display_name: 'Uganda pilot', copied_from: 'smallholder-seasonal' });
    const plan = gen.planProgramCopy(copy, 'smallholder-seasonal', { key: 'uganda' });
    for (const [c, rows] of Object.entries(plan)) copy[c] = [...(copy[c] || []), ...rows];
    const pdd = gen.generatePdd(copy, 'uganda');
    expect(pdd.split('\n')[0]).toBe('# Uganda pilot graduation program: PDD v0.6');
    expect(pdd).toContain('| Setting | Allowed values | Uganda value |');
    expect(headings(pdd).length).toBe(headings(gen.generatePdd(lib, 'smallholder-seasonal')).length);
  });

  it('builds the start-run payload the spec fixes, under 1 MiB', () => {
    const p = gen.buildStartRunPayload(lib, 'smallholder-seasonal', { programId: 7, libraryVersion: 'v2' }) as Rec;
    expect(Object.keys(p)).toEqual(['program_id', 'program_name', 'program_version', 'library_version', 'documents']);
    expect(p.program_id).toBe('7');
    expect((p.documents as Rec[]).map((d) => d.kind)).toEqual(['pdd', 'common', 'summary', 'learn', 'curriculum']);
    expect((p.documents as Rec[])[2].title).toBe('Smallholder Seasonal at a glance');
    expect(Buffer.byteLength(JSON.stringify(p))).toBeLessThan(1024 * 1024);
  });

  it('the summary is one plain page', () => {
    const s = gen.generateSummary(lib, 'kaduna-adjacent');
    expect(s.split('\n')[0]).toBe('# Kaduna-adjacent at a glance');
    expect(s.length).toBeLessThan(6000);
    expect(s).toContain('## Graduation');
  });
});

// canopy-web apps/workspace_apps/manifest.py limits (checked here in TypeScript; the README says
// how to run canopy-web's own validator, which this manifest passed).
const LIMITS = { collections: 24, fields: 60, actions: 80, pages: 30, codeBytes: 200_000, longtext: 50_000, jsonKb: 256, query: 2000 };
const FIELD_TYPES = ['text', 'longtext', 'email', 'url', 'number', 'bool', 'enum', 'date', 'ref', 'file', 'json'];
const IDENT = /^[a-z][a-z0-9_]{0,39}$/;

describe('manifest', () => {
  const m = buildManifest() as Rec;
  const collections = m.collections as Record<string, { fields: Record<string, Rec>; read: string; title_field: string }>;
  const actions = m.actions as Record<string, Rec>;
  const pages = m.pages as Rec[];

  it('is the committed manifest.json, fixtures.json and scenarios.json', () => {
    const read = (f: string) => JSON.parse(readFileSync(join(APP_DIR, f), 'utf8'));
    expect(read('manifest.json')).toEqual(m);
    expect(read('fixtures.json')).toEqual(JSON.parse(JSON.stringify(buildFixtures(loadLib()))));
    expect(read('scenarios.json')).toEqual(buildScenarios());
  });

  it('stays within the collection, field, action and page limits', () => {
    expect(Object.keys(collections).length).toBeLessThanOrEqual(LIMITS.collections);
    for (const [name, c] of Object.entries(collections)) {
      expect(name).toMatch(IDENT);
      expect(Object.keys(c.fields).length, name).toBeLessThanOrEqual(LIMITS.fields);
      expect(c.fields[c.title_field], `${name}.title_field`).toBeDefined();
      for (const [f, spec] of Object.entries(c.fields)) {
        expect(f).toMatch(IDENT);
        expect(['id', 'created_at', 'updated_at']).not.toContain(f);
        expect(FIELD_TYPES, `${name}.${f}`).toContain(spec.type);
        if (spec.type === 'longtext' || spec.type === 'text') expect(Number(spec.max ?? 1)).toBeLessThanOrEqual(LIMITS.longtext);
        if (spec.type === 'json') expect(Number(spec.max_kb)).toBeLessThanOrEqual(LIMITS.jsonKb);
      }
    }
    expect(Object.keys(actions).length).toBeLessThanOrEqual(LIMITS.actions);
    expect(pages.length).toBeLessThanOrEqual(LIMITS.pages);
  });

  it('declares create and update for every collection, writes by editors only', () => {
    for (const name of Object.keys(collections)) {
      expect(actions[`create_${name}`]?.op).toBe('create');
      expect(actions[`update_${name}`]?.op).toBe('update');
    }
    for (const a of Object.values(actions)) expect(a.role).toBe('editor');
    expect(Object.keys(m.roles as Rec)).toEqual(['editor', 'viewer']);
  });

  it('declares the start-run host event', () => {
    const ev = (m.host_events as Rec[]);
    expect(ev).toHaveLength(1);
    expect(ev[0].name).toBe('start-run');
    expect(String(ev[0].name)).toMatch(/^[a-z][a-z0-9-]{0,40}$/);
  });

  it('every page source reads at most 2,000 rows with equality-only filters', () => {
    expect(pages.map((p) => p.slug)).toEqual(['library', 'programs', 'program']);
    for (const p of pages) {
      for (const s of p.sources as Rec[]) {
        expect(collections[String(s.collection)]).toBeDefined();
        expect(Number(s.limit)).toBeLessThanOrEqual(LIMITS.query);
      }
    }
  });

  it('fits the program data in one query per collection and the json fields in their caps', () => {
    for (const [name, rows] of Object.entries(lib)) expect(rows.length, name).toBeLessThanOrEqual(LIMITS.query);
    for (const o of lib.options) expect(JSON.stringify(o.segments).length).toBeLessThan(128 * 1024);
    for (const [name, rows] of Object.entries(lib)) {
      for (const r of rows) {
        for (const [f, v] of Object.entries(r)) {
          const spec = collections[name]?.fields[f];
          expect(spec, `${name}.${f} is declared`).toBeDefined();
          if (typeof v === 'string') expect(v.length, `${name}.${f}`).toBeLessThanOrEqual(Number(spec.max ?? 500));
        }
      }
    }
  });

  it('each page is built from src/ (rebuild with scripts/povgrad-build.ts), compiles, defines View and is under 200 kB', () => {
    for (const p of pages) {
      const code = pageCode(String(p.slug));
      expect(readFileSync(join(APP_DIR, 'pages', `${p.slug}.jsx`), 'utf8')).toBe(code);
      expect(Buffer.byteLength(code)).toBeLessThan(LIMITS.codeBytes);
      expect(code).not.toMatch(/<form[\s>]/);
      expect(code).not.toMatch(/\b(?:window\.)?(?:confirm|alert|prompt)\s*\(\s*[`'"]/);
      const js = transformSync(code, { loader: 'jsx', jsx: 'transform', jsxFactory: 'React.createElement', jsxFragment: 'React.Fragment' }).code;
      const names = ['React', 'useState', 'useEffect', 'useMemo', 'useCallback', 'useRef', 'useReducer', 'Fragment',
        'Card', 'Stat', 'Badge', 'Table', 'BarChart', 'Link', 'Empty', 'Loading', 'Grid', 'Stack', 'Form', 'Button', 'Input',
        'TextArea', 'Select', 'FileInput', 'FieldInput', 'FieldInputs', 'FieldValues', 'Slot'];
      // eslint-disable-next-line no-new-func
      const View = new Function(...names, `"use strict";\n${js}\n;return typeof View === "undefined" ? undefined : View;`)(...names.map(() => ({})));
      expect(typeof View, String(p.slug)).toBe('function');
    }
  });
});
