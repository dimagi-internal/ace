// The PovGrad component library app (apps/povgrad-library): the import of Sophie Feintuch's option
// spec library into a component catalogue, the latest programs (her net changes applied), the
// deterministic generator shared by the app's pages and the offline scripts, the build input pack,
// and the manifest against canopy-web's workspace-app limits.
import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { transformSync } from 'esbuild';
import { CATALOGUE_COLLECTIONS, runImport } from '../../../scripts/povgrad-import.js';
import { LATEST, LATEST_DIR, RECONSTRUCTED, type Delta } from '../../../scripts/povgrad-apply-deltas.js';
import { generateAll, originalsAsMarkdown, headings } from '../../../scripts/povgrad-generate.js';
import { buildManifest, buildFixtures, buildScenarios } from '../../../scripts/povgrad-build.js';
import { BUNDLE_DIR, BUNDLE_LIMITS, BUNDLE_PAGES, buildBundleFiles } from '../../../scripts/povgrad/bundle.js';
import { APP_DIR, type Lib, type Rec, loadGenerator, loadLib } from '../../../scripts/povgrad/lib.js';

const gen = loadGenerator();
let lib: Lib;
let flags: Rec[];

beforeAll(() => {
  ({ cat: lib, flags } = runImport());
});

const of = (c: string, program: string) => (lib[c] || []).filter((r) => r.program === program);
const deltasOf = (file: string) => (JSON.parse(readFileSync(join(LATEST_DIR, file), 'utf8')) as { deltas: Delta[] }).deltas;
const pc = (program: string, component: string) => of('program_components', program).find((c) => c.component === component)!;

describe('catalogue: phases and components', () => {
  it('groups the 17 PDD modules (b01 to b17) and the two of Sophie\'s 15 Dec list with no PDD module into four plain phases', () => {
    expect(lib.phases.map((p) => p.name)).toEqual(['Find and enroll households', 'Support households', 'Track and graduate', 'Oversee']);
    expect(lib.components).toHaveLength(19);
    expect(lib.components.map((c) => c.code).filter(Boolean)).toEqual(Array.from({ length: 17 }, (_, i) => `b${String(i + 1).padStart(2, '0')}`));
    expect(lib.components.filter((c) => !c.code).map((c) => c.key)).toEqual(['escalation', 'learn']);
    const byPhase = (k: string) => lib.components.filter((c) => c.phase === k).sort((a, b) => Number(a.library_order) - Number(b.library_order)).map((c) => c.key);
    expect(byPhase('find')).toEqual(['community-entry', 'household-id', 'eligibility', 'validation', 'enrollment', 'onboarding']);
    expect(byPhase('support')).toEqual(['consumption', 'savings', 'business-groups', 'livelihood', 'sessions', 'asset-transfer', 'coaching']);
    expect(byPhase('track')).toEqual(['monitoring', 'outcomes', 'graduation']);
    expect(byPhase('oversee')).toEqual(['escalation', 'supervision', 'learn']);
  });

  it('names the components as Sophie\'s 15 Dec module list does; the PDD keeps its module names', () => {
    const c = (k: string) => lib.components.find((x) => x.key === k)!;
    expect(c('sessions').name).toBe('Group sessions');
    expect(c('sessions').pdd_name).toBe('Training and coaching sessions');
    expect(c('coaching').name).toBe('Individual coaching');
    expect(c('monitoring').name).toBe('Livelihood check');
    expect(c('outcomes').name).toBe('Outcome surveys');
    expect(c('asset-transfer').name).toBe('Productive asset transfer');
    expect(c('escalation').required && c('learn').required).toBe(true);
    expect(lib.components.some((x) => x.key === 'market-assessment')).toBe(false); // off-platform in the library; nothing to back it
    expect(gen.generatePdd(lib, 'smallholder-seasonal-v07')).toContain('### 3.10 Training and coaching sessions');
  });

  it('gives every component a phase, a one-line purpose, a 2–3 sentence description, an icon and an on/off answer with its basis', () => {
    const phases = new Set(lib.phases.map((p) => p.key));
    for (const c of lib.components) {
      expect(phases.has(c.phase), String(c.key)).toBe(true);
      expect(String(c.purpose).length, `${c.key}.purpose`).toBeGreaterThan(20);
      expect(String(c.purpose), `${c.key}.purpose is one line`).not.toMatch(/\n/);
      const sentences = String(c.description).split(/(?<=[.!?]["”]?)\s+(?=[A-Z])/).length;
      expect(sentences, `${c.key}.description sentences`).toBeGreaterThanOrEqual(2);
      expect(sentences, `${c.key}.description sentences`).toBeLessThanOrEqual(3);
      expect(c.icon, String(c.key)).toBeTruthy();
      expect(typeof c.required).toBe('boolean');
      expect(String(c.required_basis).length, `${c.key}.required_basis`).toBeGreaterThan(10);
    }
  });

  it('derives "can it be switched off" from the sources, and flags every component it could not settle', () => {
    const c = (k: string) => lib.components.find((x) => x.key === k)!;
    expect(c('community-entry').required).toBe(true); // "used by every program"
    expect(c('business-groups').required).toBe(false); // Smallholder does not use it
    expect(c('coaching').required).toBe(false); // "A model with no coaching leaves this module out."
    const unclear = lib.components.filter((x) => !x.required_confirmed);
    for (const u of unclear) expect(flags.some((f) => f.location === `component ${u.key}`), String(u.key)).toBe(true);
  });

  it('keeps the 22 variants (and one each for the two modules with no PDD module), each with when-to-choose and what it adds; form sections point at form blocks', () => {
    expect(lib.variants).toHaveLength(24);
    const blockKeys = new Set(lib.blocks.map((b) => b.key));
    for (const v of lib.variants) {
      expect(String(v.when_to_choose).length, String(v.key)).toBeGreaterThan(10);
      expect(Object.keys(v.adds as Rec)).toEqual(['forms', 'roles', 'payments', 'lessons']);
      expect(lib.components.some((c) => c.key === v.component)).toBe(true);
      for (const s of v.sections as Rec[]) if (s.block) expect(blockKeys.has(String(s.block)), String(s.block)).toBe(true);
    }
  });
});

describe('catalogue: typed choices', () => {
  const base = () => lib.choices.filter((c) => !c.only_if_set);

  it('classifies all 96 settings, at least 90% of them typed (not free text)', () => {
    expect(base()).toHaveLength(96);
    const kinds = ['single_select', 'multi_select', 'number', 'yes_no', 'text', 'money'];
    for (const c of base()) expect(kinds, String(c.key)).toContain(c.kind);
    const text = base().filter((c) => c.kind === 'text');
    expect(text).toHaveLength(9); // 87 of 96 typed (90.6%)
    expect((96 - text.length) / 96).toBeGreaterThanOrEqual(0.9);
    for (const c of text) expect(String(c.typing_note).length, `${c.key} says why it is free text`).toBeGreaterThan(10);
  });

  it('keeps the raw allowed values, a label and help, and options for the select kinds', () => {
    for (const c of base()) {
      expect(c.allowed_values, String(c.key)).toBeTruthy();
      expect(c.label).toBeTruthy();
      expect(String(c.help)).toContain(String(c.allowed_values));
      if (['single_select', 'multi_select', 'yes_no'].includes(String(c.kind))) expect((c.options as Rec[]).length, String(c.key)).toBeGreaterThanOrEqual(2);
      expect(lib.variants.some((v) => v.key === c.variant)).toBe(true);
    }
  });

  it('types values: on/off, a number with its unit, a range, money, a select', () => {
    const ch = (k: string) => lib.choices.find((c) => c.key === k)!;
    expect(ch('community-entry.walk#0/compound-count').kind).toBe('yes_no');
    expect(ch('household-id.enumeration#0/come-back-attempts')).toMatchObject({ kind: 'number', unit: 'tries' });
    expect(ch('savings.vsla#0/group-size')).toMatchObject({ kind: 'number', range: true });
    expect(ch('consumption.flat-transfer#0/amount').kind).toBe('money');
    const val = (p: string, comp: string, k: string) => (pc(p, comp).values as Record<string, Rec>)[k];
    expect(val('smallholder-seasonal', 'savings', 'savings.vsla#0/group-size').value).toEqual({ min: 15, max: 25 });
    expect(val('kaduna-adjacent', 'consumption', 'consumption.flat-transfer#0/amount').value).toEqual({ amount: 10000, currency: 'NGN' });
    expect(val('kaduna-adjacent', 'business-groups', 'business-groups.formation#0/size').value).toBe('two-or-three');
    expect(val('smallholder-seasonal', 'community-entry', 'community-entry.walk#0/compound-count').value).toBe(true);
    expect(val('smallholder-seasonal', 'community-entry', 'community-entry.walk#0/focus')).toEqual({ value: 'farming', text: 'farming' });
  });

  it('formats a typed value back into words when a program has none', () => {
    const groupSize = lib.choices.find((c) => c.key === 'savings.vsla#0/group-size')!;
    expect(gen.pgFormatValue(groupSize, { min: 10, max: 20 })).toBe('10 to 20');
    const focus = lib.choices.find((c) => c.key === 'community-entry.walk#0/focus')!;
    expect(gen.pgFormatValue(focus, 'trades-and-services')).toBe('Trades and services');
  });
});

describe('catalogue: building blocks and programs', () => {
  it('holds forms, lessons, scripts, coaching sessions, instruments, Standards and shared sections, each with a title, summary, body and users', () => {
    const count = (t: string) => lib.blocks.filter((b) => b.type === t && !b.revision_of).length;
    expect(count('standard')).toBe(12);
    expect(count('shared_section')).toBe(7);
    expect(count('form')).toBe(22);
    expect(count('lesson')).toBe(30);
    expect(count('coaching_session')).toBe(30);
    expect(lib.blocks.filter((b) => b.type === 'instrument').map((b) => b.key)).toEqual(['instrument.ppi', 'instrument.fies', 'instrument.hdds', 'instrument.washington-group']);
    for (const b of lib.blocks) {
      expect(b.title, String(b.key)).toBeTruthy();
      expect(typeof b.summary).toBe('string');
      expect(Array.isArray(b.used_by), String(b.key)).toBe(true);
    }
    expect(new Set(lib.blocks.map((b) => b.key)).size).toBe(lib.blocks.length);
  });

  it('keeps the two baselines as imported: every component configured, choices as in the PDDs', () => {
    expect(lib.programs.map((p) => [p.key, p.version])).toEqual([
      ['smallholder-seasonal', 'v0.6'], ['kaduna-adjacent', 'v0.4'], ['smallholder-seasonal-v07', 'v0.7'], ['kaduna-adjacent-v05', 'v0.5']]);
    for (const p of lib.programs) expect(of('program_components', String(p.key))).toHaveLength(17);
    expect(pc('smallholder-seasonal', 'household-id').variant).toBe('household-id.enumeration');
    expect(pc('kaduna-adjacent', 'household-id').variant).toBe('household-id.registry');
    expect(pc('smallholder-seasonal', 'business-groups').enabled).toBe(false);
    expect(pc('kaduna-adjacent', 'livelihood').variant).toBe('livelihood.business-plan');
    expect(of('criteria', 'smallholder-seasonal')).toHaveLength(7);
    expect(of('criteria', 'kaduna-adjacent')).toHaveLength(9);
  });

  it('imports the 24 open questions, linked to components and blocks', () => {
    expect(lib.open_questions.map((q) => q.key)).toEqual(Array.from({ length: 24 }, (_, i) => `Q${i + 1}`));
    const comps = new Set(lib.components.map((c) => c.key));
    for (const q of lib.open_questions) {
      expect(String(q.body).length, String(q.key)).toBeGreaterThan(0);
      for (const c of q.components as string[]) expect(comps.has(c), `${q.key} → ${c}`).toBe(true);
      expect((q.programs as string[]).length).toBeGreaterThan(0);
    }
    expect(lib.open_questions[1].title).toMatch(/two or three/);
  });

  it('matches the committed data/*.json, and data/ holds exactly the catalogue (re-run scripts/povgrad-import.ts after changing the sources)', () => {
    const committed = loadLib();
    expect(Object.keys(committed).sort()).toEqual([...CATALOGUE_COLLECTIONS].sort());
    for (const name of CATALOGUE_COLLECTIONS) expect(committed[name], name).toEqual(JSON.parse(JSON.stringify(lib[name])));
  });
});

describe('generator: the baselines reproduce Sophie\'s documents byte for byte', () => {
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
  }
  for (const name of ['smallholder-seasonal-pdd', 'kaduna-adjacent-pdd', 'common-build', 'learn-lesson-text', 'smallholder-seasonal-curriculum', 'kaduna-adjacent-curriculum']) {
    it(`${name}: reproduces the original exactly`, () => {
      expect(docs[name]).toBe(originals[name]);
    });
  }
  it('each baseline\'s own common build document and Learn text are the originals too', () => {
    for (const p of ['smallholder-seasonal', 'kaduna-adjacent']) {
      expect(gen.generateCommon(lib, p)).toBe(originals['common-build']);
      expect(gen.generateLearn(lib, p)).toBe(originals['learn-lesson-text']);
    }
  });

  it('is deterministic', () => {
    expect(gen.generatePdd(lib, 'kaduna-adjacent-v05')).toBe(gen.generatePdd(lib, 'kaduna-adjacent-v05'));
    expect(JSON.stringify(gen.buildInputPack(lib, 'smallholder-seasonal-v07'))).toBe(JSON.stringify(gen.buildInputPack(lib, 'smallholder-seasonal-v07')));
  });

  it('writes from the configuration: a changed value, a component switched off', () => {
    const copy: Lib = JSON.parse(JSON.stringify(lib));
    const mon = copy.program_components.find((r) => r.program === 'smallholder-seasonal' && r.component === 'monitoring')!;
    (mon.values as Record<string, Rec>)['monitoring.harvest-visit#0/due-within'] = { value: 21, text: '21 (changed)' };
    let pdd = gen.generatePdd(copy, 'smallholder-seasonal');
    expect(pdd).toContain('| Due within | Days from her harvest | 21 (changed) |');
    mon.enabled = false;
    pdd = gen.generatePdd(copy, 'smallholder-seasonal');
    expect(pdd).not.toContain('### 3.13 Progress monitoring');
    expect(pdd).toMatch(/Options not used: .*Harvest visit/);
    expect(pdd).toContain('| Progress monitoring | Not used |');
  });

  it('a typed value with no words is printed from the value; a missing value says ACE must flag it', () => {
    const copy: Lib = JSON.parse(JSON.stringify(lib));
    const sav = copy.program_components.find((r) => r.program === 'kaduna-adjacent' && r.component === 'savings')!;
    (sav.values as Record<string, Rec>)['savings.vsla#0/group-size'] = { value: { min: 10, max: 20 }, text: '' };
    expect(gen.generatePdd(copy, 'kaduna-adjacent')).toContain('| Group size | A range | 10 to 20 |');
    delete (sav.values as Record<string, Rec>)['savings.vsla#0/group-size'];
    expect(gen.generatePdd(copy, 'kaduna-adjacent'))
      .toContain('| Group size | A range | No Kaduna-adjacent value in the library. ACE: flag it; do not fill it in. |');
  });

  it('a copied program generates under its own name, with the scripts it inherits', () => {
    const copy: Lib = JSON.parse(JSON.stringify(lib));
    const src = copy.programs.find((p) => p.key === 'smallholder-seasonal-v07')!;
    copy.programs.push({ ...src, key: 'uganda', name: 'Uganda pilot', short_name: 'Uganda', display_name: 'Uganda pilot', copied_from: 'smallholder-seasonal-v07' });
    const plan = gen.planProgramCopy(copy, 'smallholder-seasonal-v07', { key: 'uganda' });
    for (const [c, rows] of Object.entries(plan)) copy[c] = [...(copy[c] || []), ...rows];
    const pdd = gen.generatePdd(copy, 'uganda');
    expect(pdd.split('\n')[0]).toBe('# Uganda pilot graduation program: PDD v0.7');
    expect(pdd).toContain('| Setting | Allowed values | Uganda value |');
    expect(headings(pdd).slice(1, -1)).toEqual(headings(gen.generatePdd(lib, 'smallholder-seasonal-v07')).slice(1, -1));
  });
});

describe('latest programs: Smallholder Seasonal v0.7 and Kaduna-adjacent v0.5', () => {
  for (const spec of LATEST) {
    describe(spec.key, () => {
      const deltas = () => deltasOf(spec.file);
      const mine = () => of('program_changes', spec.key);

      it('records every delta of the deltas file once, with its source; skips are few and say why', () => {
        expect(mine().map((c) => c.delta_id)).toEqual(deltas().map((d) => d.id));
        for (const c of mine()) {
          expect(c.source, String(c.delta_id)).toBeTruthy();
          if (c.result === 'skipped') expect(String(c.reason).length, String(c.delta_id)).toBeGreaterThan(30);
          else expect(c.location, String(c.delta_id)).toBeTruthy();
        }
        expect(mine().filter((c) => c.result === 'skipped')).toHaveLength(2);
      });

      it('differs from its baseline exactly by the applied changes: every applied id is in the documents, no skipped one is', () => {
        const pack = gen.buildInputPack(lib, spec.key) as Rec;
        const all = ['pdd', 'common', 'learn', 'curriculum'].map((k) => String(pack[k])).join('\n');
        const applied = mine().filter((c) => c.result !== 'skipped').map((c) => String(c.delta_id));
        expect(applied).toHaveLength(deltas().length - 2);
        for (const id of applied) expect(all.includes(`[${id}]`), id).toBe(true);
        for (const c of mine().filter((x) => x.result === 'skipped')) expect(all.includes(`[${c.delta_id}]`), String(c.delta_id)).toBe(false);
      });

      const tidiedRows = (hunk: string[]) => {
        const rm = hunk.filter((l) => l.startsWith('(removed) ')).map((l) => l.slice(10));
        const add = hunk.filter((l) => !l.startsWith('(removed) ') && l !== '');
        const tidyRow = (l: string) => l.replace(/\| ([^|]*) \|$/, (_m, v: string) => `| ${gen.pgTidyValueText(v)} |`);
        return rm.length > 0 && rm.length === add.length && rm.every((l, i) => l !== add[i] && tidyRow(l) === add[i]);
      };

      it('every line that differs from the baseline belongs to a change (or is the version line)', () => {
        const base = gen.buildInputPack(lib, spec.base) as Rec;
        const latest = gen.buildInputPack(lib, spec.key) as Rec;
        const ids = mine().filter((c) => c.result !== 'skipped').map((c) => `[${c.delta_id}]`);
        for (const doc of ['pdd', 'common', 'learn', 'curriculum']) {
          for (const hunk of diffHunks(String(base[doc]), String(latest[doc]))) {
            const text = hunk.join('\n');
            const versionLine = hunk.every((l) => /^(\(removed\) )?(# .*PDD v\d|Program: .*Version: v\d|$)/.test(l));
            const marked = ids.some((id) => text.includes(id)) || /~~/.test(text) || /RECONSTRUCTED/.test(text) || /^### H8\. /.test(text) || /^- \d+\. /m.test(text)
              // the PDD header names the shared-section range the program uses (H1 to H8 once H8 is in)
              || /shared sections H1 to H\d+/.test(text)
              // a settings row whose value words the generator tidied for a non-original program
              || tidiedRows(hunk);
            expect(versionLine || marked, `${doc}: unexplained change:\n${text.slice(0, 400)}`).toBe(true);
          }
        }
        expect(String(latest.curriculum)).toBe(String(base.curriculum));
      });

      it('sets the typed choices the changes name', () => {
        if (spec.family === 'kaduna') {
          const food = (pc(spec.key, 'coaching').values as Record<string, Rec>)['coaching.home-visit#0/food-check'];
          expect(food.value).toBe('quarterly');
          expect((pc(spec.base, 'coaching').values as Record<string, Rec>)['coaching.home-visit#0/food-check'].value).toBe('each-visit');
        } else {
          const ph = (pc(spec.key, 'coaching').values as Record<string, Rec>)['coaching.home-visit#0/phone-check-in-in-insecure-areas'];
          expect(String(ph.text)).toContain('[SH-3.12-phone-checkin]');
        }
        const hdds = (pc(spec.key, 'outcomes').values as Record<string, Rec>)['outcomes.survey#0/hdds-local-foods'];
        expect(hdds.value).toBe('tuwo, masa, pap (koko or ogi)');
        expect((pc(spec.base, 'outcomes').values as Record<string, Rec>)['outcomes.survey#0/hdds-local-foods']).toBeUndefined();
      });

      it('marks what it had to reconstruct (H1–H3, H5–H8, end-of-form lines) and never leaves it unflagged', () => {
        const p = lib.programs.find((x) => x.key === spec.key)!;
        const revs = p.block_revisions as Record<string, string>;
        for (const h of ['H1', 'H2', 'H3', 'H5', 'H6', 'H7', 'H8']) {
          const b = lib.blocks.find((x) => x.key === revs[`shared.${h}`])!;
          expect(b.status, h).toBe(RECONSTRUCTED);
          expect(b.source, h).toMatch(/C-H/);
        }
        const eof = lib.blocks.find((b) => b.key === `script.screen_notes@${spec.key}`)!;
        expect(eof.status).toBe(RECONSTRUCTED);
        const common = gen.generateCommon(lib, spec.key);
        expect(common).toContain('### H8. Wording on screen');
        expect(common).toContain('"Who decides" questions use the same answers everywhere');
        const und = (gen.buildInputPack(lib, spec.key) as Rec).undecided as Rec[];
        expect(und.filter((u) => u.kind === 'reconstructed').map((u) => u.key)).toContain('shared.H8@2026-12-10');
      });

      it('leaves its baseline untouched', () => {
        expect(gen.generateCommon(lib, spec.base)).not.toContain('H8. Wording on screen');
        expect(gen.generatePdd(lib, spec.base)).not.toMatch(/since v0\.\d \[/);
      });
    });
  }
});

describe('build input pack and start-run payload', () => {
  for (const key of ['smallholder-seasonal', 'kaduna-adjacent', 'smallholder-seasonal-v07', 'kaduna-adjacent-v05']) {
    it(`${key}: non-empty documents and a valid program.json`, () => {
      const pack = gen.buildInputPack(lib, key, { libraryVersion: 'test' }) as Rec;
      for (const d of ['program_summary', 'pdd', 'common', 'learn', 'curriculum']) expect(String(pack[d]).length, d).toBeGreaterThan(1000);
      const j = pack.program_json as Rec;
      expect(j.format).toBe('povgrad-program/1');
      expect((j.program as Rec).key).toBe(key);
      expect(j.library_version).toBe('test');
      const comps = j.components as Rec[];
      expect(comps).toHaveLength(19);
      const blockKeys = new Set(lib.blocks.map((b) => b.key));
      for (const b of j.blocks as string[]) expect(blockKeys.has(b), b).toBe(true);
      expect((j.blocks as string[]).length).toBeGreaterThan(60);
      for (const c of comps) {
        if (!c.enabled) { expect(c.variant).toBeNull(); continue; }
        const vk = (c.variant as Rec).key;
        expect(lib.variants.some((v) => v.key === vk && v.component === c.key), String(c.key)).toBe(true);
        for (const ch of c.choices as Rec[]) {
          const def = lib.choices.find((x) => x.key === ch.key)!;
          expect(def.variant).toBe(vk);
          expect(ch.kind).toBe(def.kind);
          if (ch.set) expect(String(ch.text).length, String(ch.key)).toBeGreaterThan(0);
        }
      }
      expect(JSON.parse(JSON.stringify(j))).toEqual(j);
      expect(Array.isArray(pack.undecided)).toBe(true);
      expect((pack.undecided as Rec[]).length).toBeGreaterThan(0);
      expect(String(pack.program_summary).length).toBeLessThan(6500);
    });
  }

  it('the start-run payload carries the pack, program.json included, under 1 MiB', () => {
    const p = gen.buildStartRunPayload(lib, 'smallholder-seasonal-v07', { programId: 7, libraryVersion: 'v2+2026-12-10' }) as Rec;
    expect(Object.keys(p)).toEqual(['program_id', 'program_name', 'program_version', 'library_version', 'documents', 'source_files']);
    expect(p.program_id).toBe('7');
    expect(p.program_version).toBe('v0.7');
    const docs = p.documents as Rec[];
    expect(docs.map((d) => d.kind)).toEqual(['pdd', 'common', 'summary', 'learn', 'curriculum', 'program-json']);
    expect(JSON.parse(String(docs[5].markdown)).program.key).toBe('smallholder-seasonal-v07');
    expect(Buffer.byteLength(JSON.stringify(p))).toBeLessThan(1024 * 1024);
  });

  it('pgLibrary nests the catalogue for the UI', () => {
    const L = gen.pgLibrary(lib) as Rec;
    const by = L.byKey as Record<string, Record<string, Rec>>;
    expect((by.phases.find.components as string[])).toEqual(['community-entry', 'household-id', 'eligibility', 'validation', 'enrollment', 'onboarding']);
    expect(by.components['household-id'].variants).toEqual(['household-id.enumeration', 'household-id.registry']);
    expect((by.variants['savings.vsla'].choices as string[]).length).toBeGreaterThan(3);
    expect(Object.keys(by.programs['kaduna-adjacent-v05'].components as Rec)).toHaveLength(19); // the two always-on modules it never saved read as on
    expect((by.programs['kaduna-adjacent-v05'].components as Record<string, Rec>).learn.enabled).toBe(true);
    expect((L.openQuestions as Rec[])).toHaveLength(24);
  });
});

/** Changed regions of b against a (LCS over lines): the lines of b in each region. */
function diffHunks(a: string, b: string): string[][] {
  const A = a.split('\n'); const B = b.split('\n');
  const n = A.length; const m = B.length;
  const L: Uint16Array[] = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const hunks: string[][] = []; let cur: string[] | null = null; let i = 0; let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && A[i] === B[j]) { if (cur) { hunks.push(cur); cur = null; } i++; j++; continue; }
    cur = cur || [];
    if (j < m && (i >= n || L[i][j + 1] >= L[i + 1][j])) { cur.push(B[j]); j++; } else { cur.push(`(removed) ${A[i]}`); i++; }
  }
  if (cur) hunks.push(cur);
  return hunks;
}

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

  it('declares exactly the catalogue\'s collections, within the collection, field, action and page limits', () => {
    expect(Object.keys(collections).sort()).toEqual([...CATALOGUE_COLLECTIONS].sort());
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

  it('declares the start-run and link-program host events', () => {
    const ev = (m.host_events as Rec[]);
    expect(ev.map((e) => e.name)).toEqual(['start-run', 'link-program']);
    for (const e of ev) expect(String(e.name)).toMatch(/^[a-z][a-z0-9-]{0,40}$/);
    expect(JSON.stringify(ev[0].payload_schema)).toContain('program-json');
    expect(JSON.stringify(ev[0].payload_schema)).toContain('source_files');
    expect((ev[1].payload_schema as Rec).required).toEqual(['program_id', 'program_name', 'program_version']);
  });

  it('declares the three bundle pages (no code, no sources: they read through app.query), the builder off the menu', () => {
    expect(pages.map((p) => p.slug)).toEqual(['programs', 'program', 'library']);
    for (const p of pages) {
      expect(p.kind).toBe('bundle');
      expect(p.audience).toBe('member');
      expect(String(p.entry)).toMatch(/^[a-z]+\.html$/);
      expect(p.code).toBeUndefined();
      expect(p.sources).toBeUndefined();
    }
    expect((m.menu as Rec).primary).toEqual(['programs', 'library']);
    expect(pages.find((p) => p.slug === 'program')!.nav).toBe(false);
  });

  it('fits the data in one query per collection, every field declared, texts and json in their caps', () => {
    for (const [name, rows] of Object.entries(lib)) expect(rows.length, name).toBeLessThanOrEqual(LIMITS.query);
    for (const [name, rows] of Object.entries(lib)) {
      for (const r of rows) {
        for (const [f, v] of Object.entries(r)) {
          const spec = collections[name]?.fields[f];
          expect(spec, `${name}.${f} is declared`).toBeDefined();
          if (typeof v === 'string') expect(v.length, `${name}.${f}`).toBeLessThanOrEqual(Number(spec.max ?? 500));
          if (spec.type === 'json') expect(JSON.stringify(v).length, `${name}.${f}`).toBeLessThan(Number(spec.max_kb) * 1024);
        }
      }
    }
  });

  it('the bundle is built from web/src (rebuild with scripts/povgrad-build.ts), within canopy\'s bundle limits, with every entry', () => {
    const files = buildBundleFiles();
    const paths = files.map((f) => f.path);
    for (const p of BUNDLE_PAGES) expect(paths).toContain(p.entry);
    for (const f of files) {
      expect(readFileSync(join(BUNDLE_DIR, f.path)).equals(f.bytes), `${f.path} is current`).toBe(true);
      expect(f.bytes.length).toBeLessThan(BUNDLE_LIMITS.fileBytes);
      expect(f.path).toMatch(/^[A-Za-z0-9_@+\-][A-Za-z0-9_.@+\-/]*\.(html|js|css|woff2|txt)$/);
    }
    expect(files.reduce((n, f) => n + f.bytes.length, 0)).toBeLessThan(BUNDLE_LIMITS.totalBytes);
    expect(files.length).toBeLessThan(BUNDLE_LIMITS.files);
  });

  it('app.js keeps line breaks, so an error canopy counts by line can be found', () => {
    const lines = buildBundleFiles().find((f) => f.path === 'app.js')!.bytes.toString('utf8').split('\n');
    expect(lines.length).toBeGreaterThan(500);
    expect(Math.max(...lines.map((l) => l.length))).toBeLessThan(2000);
  });

  it('the bundle needs no outside host (canopy\'s CSP allows none) and has no inline script', () => {
    for (const f of buildBundleFiles()) {
      if (!/\.(html|css)$/.test(f.path)) continue;
      const text = f.bytes.toString('utf8');
      expect(text, f.path).not.toMatch(/(src|href)=["']?(https?:)?\/\//i);
      expect(text, f.path).not.toMatch(/url\(\s*['"]?(https?:)?\/\//i);
      expect(text, f.path).not.toMatch(/@import/);
      if (f.path.endsWith('.html')) {
        expect(text.match(/<script\b[^>]*>/g), f.path).toEqual(['<script src="app.js">']);
        expect(text, f.path).not.toMatch(/\son[a-z]+=/i);
      }
    }
    const js = buildBundleFiles().find((f) => f.path === 'app.js')!.bytes.toString('utf8');
    expect(js).not.toMatch(/\b(localStorage|sessionStorage|indexedDB)\b/);
    expect(js).not.toMatch(/\b(?:window\.)?(?:alert|confirm|prompt)\(\s*[`'"]/);
    expect(js).not.toMatch(/\beval\(|new Function\(/);
  });

});

// ACE checks a build against the library (lib/library-fidelity.ts, skills/library-fidelity-qa). These
// pin what the generator owes that check: documents no plain-text read can misread, and a program.json
// that says everything the build must carry.
describe('build fidelity: what the generator owes ACE', () => {
  it('frames every struck passage in words, so a plain-text read (which drops strikethrough) cannot take it for live (ace#3691)', () => {
    const pack = gen.buildInputPack(lib, 'smallholder-seasonal-v07') as Rec;
    for (const doc of ['pdd', 'common', 'learn', 'curriculum', 'program_summary']) {
      const md = String(pack[doc]);
      const struck = md.match(/~~[^~\n]+?~~/g) ?? [];
      const framed = md.match(/\[Removed: ~~[^~\n]+?~~\]/g) ?? [];
      expect(framed.length, doc).toBe(struck.length);
    }
    const pdd = String(pack.pdd);
    expect(pdd).toContain('[Removed: ~~a Door not completed saved within 15 m of a survey saved the same day is refused~~]');
    // as Google's text/plain export reads it: the strikethrough is gone, the words still say removed
    expect(pdd.replace(/~~/g, '')).toContain('[Removed: a Door not completed saved within 15 m');
    // idempotent, and the baselines carry no struck text at all
    expect(gen.generatePdd(lib, 'smallholder-seasonal-v07')).not.toContain('[Removed: [Removed:');
    for (const base of ['smallholder-seasonal', 'kaduna-adjacent']) expect(gen.generatePdd(lib, base)).not.toContain('~~');
  });

  it('names the shared-section range the program uses in the PDD header (H8 is new in the latest programs)', () => {
    expect(gen.generatePdd(lib, 'smallholder-seasonal-v07')).toContain('shared sections H1 to H8');
    expect(gen.generatePdd(lib, 'kaduna-adjacent-v05')).toContain('shared sections H1 to H8');
    expect(gen.generatePdd(lib, 'smallholder-seasonal')).toContain('shared sections H1 to H7');
  });

  it('program.json says what each option adds, which options are not used, and the lessons, curriculum, Standards and shared sections', () => {
    const j = gen.buildProgramJson(lib, 'smallholder-seasonal-v07', { libraryVersion: 't' }) as Rec;
    expect(j.source).toBe('povgrad-library');
    const comps = j.components as Rec[];
    const hh = comps.find((c) => c.key === 'household-id') as Rec;
    expect((hh.variant as Rec).adds).toMatchObject({ forms: ['Household survey', 'Door not completed'] });
    expect(hh.options_not_used).toEqual([{ key: 'household-id.registry', name: 'Registry import and its eligibility visit form', forms: expect.any(Array) }]);
    const off = comps.find((c) => c.key === 'business-groups') as Rec;
    expect(off.enabled).toBe(false);
    expect((off.options_not_used as Rec[]).length).toBeGreaterThan(0);
    const lessons = j.lessons as Rec[];
    expect(lessons.filter((l) => l.role === 'coach')).toHaveLength(19);
    expect(lessons.filter((l) => l.role === 'enum').map((l) => l.title)).toEqual(['The program and your role', 'Using the app', 'Consent and privacy', 'Doing a survey round', 'The graduation assessment', 'How your work is checked and paid']);
    const cur = j.curriculum as { title: string; sessions: Rec[] };
    expect(cur.title).toBe('Smallholder Seasonal core coaching sessions 1 to 12 (draft)');
    expect(cur.sessions.filter((s) => s.kind === 'core').map((s) => s.title).slice(0, 2)).toEqual(['Getting started', 'Coaching agreement']);
    expect(cur.sessions.filter((s) => s.kind === 'core')).toHaveLength(12);
    expect((j.standards as Rec[]).map((s) => s.code)).toEqual(['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7', 'S8', 'S9', 'S10', 'S11', 'S12']);
    expect((j.standards as Rec[]).every((s) => s.locked === true)).toBe(true);
    expect((j.shared_sections as Rec[]).map((s) => s.code)).toEqual(['H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'H7', 'H8']);
  });

  it('binds each {brace word} only on literal evidence, and leaves the rest null (flag, never fill)', () => {
    const j = gen.buildProgramJson(lib, 'smallholder-seasonal-v07') as Rec;
    const bw = Object.fromEntries((j.brace_words as Array<{ word: string; source: string | null }>).map((b) => [b.word, b.source]));
    expect(bw.coach).toBe('program.coach_display_name');
    expect(bw['savings group']).toBe('program.group_display_name');
    expect(bw['grant ceiling']).toBe('choice:livelihood.costed-menu#0/grant-ceiling-per-participant');
    expect(bw['off-menu deadline']).toBe('choice:livelihood.costed-menu#0/off-menu-proposal-deadline');
    expect(bw['organization name']).toMatch(/^specifics:/);
    // the library has no record for these: ACE must list them, not invent values
    for (const w of ['criterion savings', 'criterion assets', 'transfer amount', 'program months']) expect(bw[w], w).toBeNull();
  });
});
