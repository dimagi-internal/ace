// A program built FROM SCRATCH in the builder ends up with the same build pack, structurally, as Sophie
// Feintuch's latest program, Smallholder Seasonal v0.7: only builder actions (planNewProgram, then the
// logic.js edits the builder screen makes: toggleComponent, selectVariant, setChoiceValue / setChoiceText,
// and the Program Settings dials), and the library's rules for everything else (library_rules).
import { describe, it, expect, beforeAll } from 'vitest';
import { loadGenerator, loadLib, type Rec } from '../../../scripts/povgrad/lib.js';
// @ts-expect-error plain JS module
import * as L from '../../../apps/povgrad-library/web/src/logic.js';

const G = loadGenerator();
const SRC = 'smallholder-seasonal-v07';

/** Build v0.7 from scratch the way the builder does, and return the records. */
export function buildFromScratch(records: any, opts: { values?: boolean } = {}): { records: any; key: string } {
  const lib = G.pgLibrary(records) as any;
  const src = (records.programs as Rec[]).find((p) => p.key === SRC)!;
  // New Program → From scratch (name, version)
  const plan = L.planNewProgram(G, records, lib, { name: String(src.name), version: String(src.version), fromKey: null, today: '2026-12-16' });
  let r: any = { ...records };
  for (const s of plan.steps) r = { ...r, [s.collection]: [...(r[s.collection] || []), { ...s.input }] };
  const key = plan.key;
  const comp = (k: string) => (r.program_components as any[]).find((x) => x.program === key && x.component === k);
  // each component card: switch on or off, pick how it runs, set its settings
  for (const want of (records.program_components as any[]).filter((x) => x.program === SRC)) {
    const c = lib.byKey.components[want.component];
    let pc = { ...comp(want.component), values: { ...(comp(want.component).values || {}) } };
    if (want.enabled !== !!pc.enabled) pc = L.toggleComponent(pc, want.enabled, c);
    if (want.enabled && want.variant !== pc.variant) pc = L.selectVariant(pc, want.variant);
    const values = (opts.values === false ? {} : want.values) as Record<string, any>;
    for (const [k, v] of Object.entries(values)) {
      const choice = lib.byKey.choices[k];
      if (v.value != null) pc = { ...pc, values: L.setChoiceValue(G, pc.values, choice, v.value) };
      if (v.text && L.wordsDiffer(v.text, G.pgFormatValue(choice, v.value))) pc = { ...pc, values: L.setChoiceText(pc.values, choice, v.text) };
    }
    if (opts.values === false && want.component === 'community-entry') {
      pc = { ...pc, values: L.setChoiceValue(G, pc.values, lib.byKey.choices[L.FOCUS_CHOICE], 'farming') };
    }
    r = L.replaceProgramComponent(r, pc);
  }
  // Program Settings: role and group names, the curriculum follows the focus (farming)
  r = L.setProgramFields(r, key, { coach_display_name: String(src.coach_display_name), group_display_name: String(src.group_display_name) });
  r = L.setProgramFields(r, key, L.curriculumFields(r, ''));
  return { records: r, key };
}

// What "structurally the same" compares: lineage and change marks are left out.
const unmark = (s: string) => s
  .replace(/\*\*(Changed|Added|Removed) (since [^[]+|in Sophie's 10 Dec changes, not yet confirmed by her) \[[^\]]+\]:\*\*\s*/g, '')
  .replace(/\[Removed: ~~[^~]*~~\]/g, '');
const headings = (md: string) => md.split('\n').filter((l) => /^#{1,4} /.test(l)).map((l) => l.replace(/\s+/g, ' ').trim());
const LINEAGE_HEADING = /^### 4\.3 What changes from/;

describe('a program built from scratch in the builder matches Smallholder Seasonal v0.7', () => {
  const records = loadLib();
  let key: string;
  let scratch: any;
  let v07: any;
  let r: any;
  beforeAll(() => {
    ({ records: r, key } = buildFromScratch(records));
    scratch = G.buildInputPack(r, key, { libraryVersion: 'test' });
    v07 = G.buildInputPack(r, SRC, { libraryVersion: 'test' });
  });

  it('has no rows of its own beyond its components: lessons, scripts, criteria and section 5 come from the library\'s rules', () => {
    for (const c of ['program_overrides', 'criteria', 'script_uses', 'program_lessons', 'specifics', 'program_changes']) {
      expect((r[c] as Rec[]).some((x) => x.program === key), c).toBe(false);
    }
    const p = (r.programs as Rec[]).find((x) => x.key === key)!;
    expect(p.block_revisions).toEqual({});
    expect(p.based_on || p.copied_from || p.replaces || p.prior_version).toBeFalsy();
  });

  it('the same components on, with the same variants', () => {
    const on = (j: any) => j.components.filter((c: any) => c.enabled).map((c: any) => `${c.key}=${c.variant.key}`);
    expect(on(scratch.program_json)).toEqual(on(v07.program_json));
  });

  it('the same forms, roles and payment units', () => {
    const adds = (j: any, k: string) => j.components.filter((c: any) => c.enabled).flatMap((c: any) => c.variant.adds[k]);
    for (const k of ['forms', 'roles', 'payments']) expect(adds(scratch.program_json, k), k).toEqual(adds(v07.program_json, k));
  });

  it('the same Learn lessons per role, in the same order', () => {
    const ls = (j: any) => j.lessons.map((l: any) => `${l.role}:${l.lesson}`);
    expect(ls(scratch.program_json)).toEqual(ls(v07.program_json));
  });

  it('the same scripts, in the same order, with the same section numbers', () => {
    const rows = (k: string) => (G.pgResolve(r, k).script_uses as Rec[]).filter((u) => u.program === k)
      .map((u) => `${u.script}|${u.used_in}|${unmark(String(u.status))}`);
    expect(rows(key)).toEqual(rows(SRC));
    const texts = (md: string) => md.split('\n').filter((l) => /^#### 2\.1\./.test(l));
    expect(texts(scratch.pdd)).toEqual(texts(v07.pdd));
    const scriptBlocks = (j: any) => j.blocks.filter((b: string) => b.startsWith('script.'));
    expect(scriptBlocks(scratch.program_json)).toEqual(scriptBlocks(v07.program_json));
  });

  it('the same graduation criteria', () => {
    const cr = (j: any) => j.criteria.map((c: any) => `${c.number}|${unmark(c.criterion)}|${c.required}|${c.alone_only}`);
    expect(cr(scratch.program_json)).toEqual(cr(v07.program_json));
  });

  it('Standards and shared sections at the same revision; the same common build document', () => {
    const std = (j: any) => j.blocks.filter((b: string) => /^(standard|shared)\./.test(b));
    expect(std(scratch.program_json)).toEqual(std(v07.program_json));
    expect(scratch.program_json.standards).toEqual(v07.program_json.standards);
    expect(scratch.program_json.shared_sections).toEqual(v07.program_json.shared_sections);
    // the common build document differs only by the new program's row in the Roles table
    const roles = (md: string) => md.split('\n').filter((l) => !/^\| Smallholder Seasonal \| Coach \|$/.test(l)).join('\n');
    expect(roles(scratch.common)).toBe(roles(v07.common));
  });

  it('a curriculum, with the same sessions', () => {
    expect(scratch.curriculum.length).toBeGreaterThan(30000);
    expect(scratch.program_json.curriculum).toEqual(v07.program_json.curriculum);
    expect(scratch.curriculum).toBe(v07.curriculum);
  });

  it('every heading of v0.7\'s design doc (lineage aside), in the same order', () => {
    expect(headings(scratch.pdd)).toEqual(headings(v07.pdd).filter((h) => !LINEAGE_HEADING.test(h)));
  });

  it('the same variant wording (Sophie\'s 10 Dec changes folded in as the library\'s, marked not yet confirmed)', () => {
    // settings words the builder rewrites from a typed value may differ in case; "the v0.5 survey forms" is lineage
    const modules = (md: string) => unmark(md.slice(md.indexOf('## 3. Modules'), md.indexOf('## 4. Learn'))).toLowerCase()
      .replace(/ v0\.5 /g, ' ').replace(/ {2,}/g, ' ');
    expect(modules(scratch.pdd)).toBe(modules(v07.pdd));
    expect(scratch.pdd).toContain('in Sophie\'s 10 Dec changes, not yet confirmed by her');
    expect(scratch.pdd).not.toMatch(/since v0\.6/);
  });

  it('the same section 5 items, with the program\'s display names', () => {
    const items = (md: string) => md.slice(md.indexOf('## 5.')).split('\n').filter((l) => /^\| /.test(l)).map((l) => unmark(l));
    expect(items(scratch.pdd)).toEqual(items(v07.pdd));
  });

  it('leaves out the change log and lineage', () => {
    expect(scratch.program_json.changes).toEqual([]);
    expect(scratch.pdd).not.toContain('Replaces:');
    expect(scratch.pdd).not.toMatch(/compare this document with the/);
    expect(scratch.program_summary).toContain('Started from scratch');
  });

  it('is roughly v0.7\'s size', () => {
    for (const d of ['pdd', 'common', 'learn', 'curriculum', 'program_summary']) {
      const a = String(scratch[d]).length; const b = String(v07[d]).length;
      expect(Math.abs(a - b) / b, `${d}: ${a} vs ${b}`).toBeLessThan(0.1);
    }
  });

  it('with no settings set (only the focus), the structure is the same and every unset setting is flagged', () => {
    const bare = buildFromScratch(records, { values: false });
    const pack: any = G.buildInputPack(bare.records, bare.key, {});
    expect(headings(pack.pdd)).toEqual(headings(v07.pdd).filter((h) => !LINEAGE_HEADING.test(h)));
    expect(pack.program_json.lessons).toEqual(v07.program_json.lessons);
    expect(pack.pdd).toContain('ACE: flag it; do not fill it in.');
  });

  it('a trades-and-services focus reads Kaduna-adjacent\'s wording, scripts and curriculum', () => {
    let rr = buildFromScratch(records, { values: false });
    const lib = G.pgLibrary(rr.records) as any;
    const walk = (rr.records.program_components as any[]).find((x) => x.program === rr.key && x.component === 'community-entry');
    rr = { ...rr, records: L.replaceProgramComponent(rr.records, { ...walk, values: L.setChoiceValue(G, walk.values, lib.byKey.choices[L.FOCUS_CHOICE], 'trades-and-services') }) };
    const pack: any = G.buildInputPack(rr.records, rr.key, {});
    expect(pack.program_json.curriculum.title).toMatch(/Kaduna-adjacent/);
    expect(pack.pdd).toMatch(/#### 2\.1\.\d+ Grievance script/);
    expect(pack.program_json.blocks).toContain('script.val_selection@kaduna-adjacent');
    expect(pack.program_json.blocks.filter((b: string) => /@smallholder/.test(b) && b.startsWith('script.'))).toEqual([]);
    expect(pack.pdd).not.toContain('Eligibility visit consent'); // its eligibility is inside the household survey (area enumeration)
    expect(pack.program_json.blocks).toContain('standard.S11@2026-12-10-kaduna');
  });
});

describe('the Program Settings dials', () => {
  const records = loadLib();

  it('criteria: the graduation option\'s list; unticking one, making one required and setting a threshold write the program\'s own rows', () => {
    const { records: r, key } = buildFromScratch(records, { values: false });
    const state = L.criteriaState(G, r, key, 'graduation.extension');
    expect(state).toHaveLength(7);
    expect(state.every((c: any) => c.included)).toBe(true);
    const savings = state.findIndex((c: any) => c.thresholds.length);
    const next = state.map((c: any, i: number) => (i === 6 ? { ...c, included: false } : i === savings ? { ...c, values: ['3 months of the lean-season transfer'], requiredNow: true } : c));
    const rows = L.criteriaRows(key, next);
    expect(rows).toHaveLength(6);
    expect(rows[savings].criterion).toContain('3 months of the lean-season transfer');
    expect(rows[savings].required).toBe(true);
    // the writes: six creates (it had none of its own)
    const steps = L.planRowReplace(r, key, 'criteria', rows);
    expect(steps.map((s: any) => s.action)).toEqual(Array(6).fill('create_criteria'));
    const r2 = L.replaceRows(r, key, 'criteria', rows);
    const again = L.criteriaState(G, r2, key, 'graduation.extension');
    expect(again[6].included).toBe(false);
    expect(again[savings].values[0]).toBe('3 months of the lean-season transfer');
    const pack: any = G.buildInputPack(r2, key, {});
    expect(pack.program_json.criteria).toHaveLength(6);
    // re-including it updates the six in place and creates the seventh
    const withIds = { ...r2, criteria: (r2.criteria as any[]).map((c: any, i: number) => (c.program === key && c.id == null ? { ...c, id: 9000 + i } : c)) };
    const back = L.planRowReplace(withIds, key, 'criteria', L.criteriaRows(key, again.map((c: any) => ({ ...c, included: true }))));
    expect(back.map((s: any) => s.action)).toEqual([...Array(6).fill('update_criteria'), 'create_criteria']);
  });

  it('section 5: an item edited keeps the rest as the documents read them, and the display names stay live', () => {
    const { records: r, key } = buildFromScratch(records, { values: false });
    const rows = L.specificsWith(G, r, key, 'Poverty scorecard', 'The Uganda PPI');
    expect(rows.find((s: any) => s.item === 'Poverty scorecard').value).toBe('The Uganda PPI');
    expect(rows.filter(L.isGeneratedSpecific).map((s: any) => s.item)).toEqual(['Coach role display name', 'Savings group display name', 'Curriculum doc']);
    let r2 = L.replaceRows(r, key, 'specifics', rows);
    r2 = L.setProgramFields(r2, key, { coach_display_name: 'Mentor' });
    const pdd = G.generatePdd(r2, key);
    expect(pdd).toContain('| Poverty scorecard | The Uganda PPI |');
    expect(pdd).toContain('| Coach role display name | Mentor |');
    expect(pdd).toContain('shows Mentor instead');
  });

  it('curriculum: follows the focus, names one, or none', () => {
    const { records: r, key } = buildFromScratch(records, { values: false });
    expect(L.curriculumChoices(r).map((c: any) => c.value)).toEqual(['smallholder-seasonal', 'kaduna-adjacent']);
    const kd = L.setProgramFields(r, key, L.curriculumFields(r, 'kaduna-adjacent'));
    expect(G.generateCurriculum(kd, key)).toMatch(/^# Kaduna-adjacent core coaching sessions/);
    const none = L.setProgramFields(r, key, L.curriculumFields(r, 'none'));
    expect((G.buildInputPack(none, key, {}) as any).documents.map((d: any) => d.kind)).not.toContain('curriculum');
  });

  it('switching a variant on brings its lessons and scripts in, off takes them out', () => {
    const { records: r, key } = buildFromScratch(records, { values: false });
    const lib = G.pgLibrary(r) as any;
    const lessons = (rr: any) => (G.buildProgramJson(rr, key, {}) as any).lessons.map((l: any) => l.lesson);
    expect(lessons(r)).toContain('coach.harvest-visits');
    const mon = (r.program_components as any[]).find((x) => x.program === key && x.component === 'monitoring');
    const off = L.replaceProgramComponent(r, L.toggleComponent(mon, false, lib.byKey.components.monitoring));
    expect(lessons(off)).not.toContain('coach.harvest-visits');
    expect(G.generatePdd(off, key)).not.toContain('Harvest visit coaching guide');
    const biz = L.replaceProgramComponent(r, L.selectVariant(mon, 'monitoring.business-visit'));
    expect(lessons(biz)).toContain('enum.business-visits');
  });
});
