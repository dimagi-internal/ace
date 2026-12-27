// The PovGrad library app's UI logic (apps/povgrad-library/web/src/logic.js): editing a choice keeps
// its words in step with its typed value, the start-run payload's shape, reading collections past
// canopy's 2,000-row query cap, new programs, and the debounced saver.
import { describe, it, expect, vi } from 'vitest';
import { loadGenerator, loadLib, type Rec } from '../../../scripts/povgrad/lib.js';
// @ts-expect-error plain JS module
import * as L from '../../../apps/povgrad-library/web/src/logic.js';

const G = loadGenerator();
const records = loadLib();
const lib = G.pgLibrary(records) as any;
const choice = (k: string) => (records.choices as Rec[]).find((c) => c.key === k)! as any;
const firstOfKind = (kind: string, extra: (c: any) => boolean = () => true) => (records.choices as any[]).find((c) => c.kind === kind && extra(c));

describe('choice editing', () => {
  it('a typed value sets the words the PDD prints (text = pgFormatValue), for every kind', () => {
    const cases: [any, unknown][] = [
      [firstOfKind('single_select'), firstOfKind('single_select').options[1].value],
      [firstOfKind('yes_no'), false],
      [firstOfKind('multi_select'), firstOfKind('multi_select').options.slice(0, 2).map((o: any) => o.value)],
      [firstOfKind('number', (c) => !c.range), 7],
      [firstOfKind('number', (c) => c.range), { min: 10, max: 20 }],
      [firstOfKind('money'), { amount: 15000, currency: 'NGN' }],
      [firstOfKind('text'), 'a free description'],
    ];
    for (const [c, v] of cases) {
      const out = L.setChoiceValue(G, { other: { value: 1, text: '1' } }, c, v);
      expect(out[c.key], c.key).toEqual({ value: v, text: G.pgFormatValue(c, v) });
      expect(out.other).toEqual({ value: 1, text: '1' });
    }
    expect(L.setChoiceValue(G, {}, firstOfKind('money'), { amount: 15000, currency: 'NGN' })[firstOfKind('money').key].text).toBe('₦15,000');
    expect(L.setChoiceValue(G, {}, firstOfKind('number', (c) => c.range), { min: 10, max: 20 })[firstOfKind('number', (c) => c.range).key].text).toBe('10 to 20');
  });

  it('an empty value unsets the choice; editing only the words keeps the typed value', () => {
    const c = firstOfKind('multi_select');
    const set = L.setChoiceValue(G, {}, c, [c.options[0].value]);
    expect(L.setChoiceValue(G, set, c, [])).toEqual({});
    expect(L.setChoiceValue(G, set, c, null)).toEqual({});
    const worded = L.setChoiceText(set, c, 'as the program words it');
    expect(worded[c.key]).toEqual({ value: [c.options[0].value], text: 'as the program words it' });
  });

  it('the generator prints the new words in the program\'s PDD', () => {
    const c = choice('savings.vsla#0/group-size');
    const pc = (records.program_components as any[]).find((r) => r.program === 'smallholder-seasonal-v07' && r.component === 'savings');
    const next = { ...pc, values: L.setChoiceValue(G, pc.values, c, { min: 12, max: 18 }) };
    const r2 = L.replaceProgramComponent(records, next);
    expect(G.generatePdd(r2, 'smallholder-seasonal-v07')).toContain('12 to 18');
    expect(r2.program_components).toHaveLength((records.program_components as Rec[]).length);
  });

  it('switching a component off keeps its variant and values; a required one cannot be switched off', () => {
    const comp = lib.byKey.components['savings'];
    const pc = lib.byKey.programs['smallholder-seasonal-v07'].components['savings'];
    const off = L.toggleComponent(pc, false, comp);
    expect(off.enabled).toBe(false);
    expect(off.variant).toBe(pc.variant);
    expect(off.values).toEqual(pc.values);
    const req = lib.components.find((c: any) => c.required);
    const reqPc = lib.byKey.programs['smallholder-seasonal-v07'].components[req.key];
    expect(L.toggleComponent(reqPc, false, req)).toBe(reqPc);
  });

  it('picking a variant drops the other variant\'s values', () => {
    const pc = { variant: 'household-id.enumeration', values: { 'household-id.enumeration#0/x': { value: 1, text: '1' }, 'household-id.registry#0/y': { value: 2, text: '2' } } };
    expect(Object.keys(L.selectVariant(pc, 'household-id.registry').values)).toEqual(['household-id.registry#0/y']);
  });
});

describe('framed by an opportunity (ace-web\'s Program design tab)', () => {
  it('link-program: the program by key, name and version, only through a host that frames the page', async () => {
    const emit = vi.fn(async () => null);
    const p = { key: 'smallholder-seasonal-v07', name: 'Smallholder Seasonal', version: 'v0.7' };
    await expect(L.linkProgram({ host: { available: false, emit } }, p)).rejects.toThrow(/not framed/);
    expect(emit).not.toHaveBeenCalled();
    expect(await L.linkProgram({ host: { available: true, emit } }, p)).toEqual({ program_id: p.key, program_name: p.name, program_version: p.version });
    expect(emit).toHaveBeenCalledWith('link-program', { program_id: p.key, program_name: p.name, program_version: p.version });
    expect(L.isFramed({ host: { available: true } })).toBe(true);
    expect(L.isFramed({ page: { setParams() {} } })).toBe(false);
  });

  it('Review and Build says what is still to decide: settings left open, open questions, wording to confirm', async () => {
    const { buildFromScratch } = await import('./build-from-scratch');
    const bare = buildFromScratch(records, { values: false });
    const json: any = G.buildProgramJson(bare.records, bare.key, {});
    const left = L.toDecide(json);
    const open = json.components.filter((c: any) => c.enabled && c.pdd_module !== false).flatMap((c: any) => c.choices.filter((ch: any) => !ch.set));
    expect(open.length).toBeGreaterThan(70);
    expect(left.total).toBe(open.length + json.undecided.length);
    expect(left.words).toMatch(new RegExp('^' + open.length + ' settings left open, \\d+ open questions in the library'));
    expect(left.settings.find((g: any) => g.component === 'Household identification').labels).toContain('Paid surveys per coach per day');
    // v0.7 sets every choice: only its open questions and wording to confirm are left
    const v07 = L.toDecide(G.buildProgramJson(records, 'smallholder-seasonal-v07', {}));
    expect(v07.settings).toEqual([]);
    expect(v07.words).not.toMatch(/settings? left open/);
  });
});

describe('start-run payload', () => {
  it('carries the spec\'s fields and the six document kinds, program.json as JSON text', () => {
    const p = L.startRunPayload(G, records, 'smallholder-seasonal-v07', { libraryVersion: 'v2+test' });
    expect(Object.keys(p).sort()).toEqual(['documents', 'library_version', 'program_id', 'program_name', 'program_version', 'source_files']);
    expect(p).toMatchObject({ program_id: 'smallholder-seasonal-v07', program_name: 'Smallholder Seasonal', program_version: 'v0.7', library_version: 'v2+test' });
    expect(p.documents.map((d: any) => d.kind)).toEqual(['pdd', 'common', 'summary', 'learn', 'curriculum', 'program-json']);
    for (const d of p.documents) { expect(typeof d.title).toBe('string'); expect(d.markdown.length).toBeGreaterThan(100); }
    const json = JSON.parse(p.documents.find((d: any) => d.kind === 'program-json').markdown);
    expect(json.format).toBe('povgrad-program/1');
    expect(json.library_version).toBe('v2+test');
    expect(Buffer.byteLength(JSON.stringify(p))).toBeLessThan(1024 * 1024);
  });

  it('names the published file behind each instrument the program uses, so ace-web copies it into inputs/', () => {
    // pdd-to-deliver-app Step 4k halts a build whose [FIXED] instrument has no source file in inputs/
    // (run trickleup-povgrad/20261217-0038 halted on the Nigeria 2018 PPI)
    const p = L.startRunPayload(G, records, 'smallholder-seasonal-v07', {});
    expect(p.source_files).toEqual([{
      block: 'instrument.ppi', title: 'Poverty Probability Index (PPI), Nigeria 2018', drive_file_id: '1UMdGQm4yj2dR0IMBU0XJK-Iahwk3qc9F',
      name: 'Nigeria 2018 PPI Scorecards and Look-up Tables (IPA, from povertyindex.org).xlsx',
    }]);
    const json = JSON.parse(p.documents.find((d: any) => d.kind === 'program-json').markdown);
    expect(json.source_files.map((f: any) => f.block)).toEqual(['instrument.ppi']);
    expect(json.source_files[0].mime_type).toMatch(/spreadsheetml/);
    // an instrument with no published file named carries nothing (never a guessed file)
    const bare = { ...records, blocks: (records.blocks as any[]).map((b) => (b.key === 'instrument.ppi' ? { ...b, meta: {} } : b)) };
    expect(L.startRunPayload(G, bare, 'smallholder-seasonal-v07', {}).source_files).toEqual([]);
  });

  it('emits through the host only when one frames the page', async () => {
    const emit = vi.fn(async () => null);
    expect(await L.startBuildRun(G, { host: { available: false, emit } }, records, 'kaduna-adjacent-v05', {})).toEqual({ emitted: false, reason: 'no-host' });
    expect(await L.startBuildRun(G, {}, records, 'kaduna-adjacent-v05', {})).toEqual({ emitted: false, reason: 'no-host' });
    expect(emit).not.toHaveBeenCalled();
    const r = await L.startBuildRun(G, { host: { available: true, emit } }, records, 'kaduna-adjacent-v05', { libraryVersion: 'v' });
    expect(r.emitted).toBe(true);
    expect(emit).toHaveBeenCalledWith('start-run', r.payload);
    expect(r.payload.program_version).toBe('v0.5');
  });

  it('names the downloads by program and kind', () => {
    const pack = G.buildInputPack(records, 'kaduna-adjacent-v05', {}) as any;
    const files = L.packFiles(pack, { name: 'Kaduna-adjacent', version: 'v0.5' });
    expect(files.map((f: any) => f.name)).toContain('kaduna-adjacent-v0-5-pdd.md');
    expect(files.find((f: any) => f.kind === 'program-json')).toMatchObject({ name: 'kaduna-adjacent-v0-5-program.json', mime: 'application/json' });
  });
});

describe('reading collections past the 2,000-row cap', () => {
  const fakeApp = (rows: Record<string, Rec[]>, cap: number) => {
    const calls: any[] = [];
    return {
      calls,
      query: async (collection: string, opts: any) => {
        calls.push({ collection, ...opts });
        let r = (rows[collection] || []).filter((x) => Object.entries(opts.where || {}).every(([k, v]) => x[k] === v));
        r = r.slice().sort((a: any, b: any) => (opts.order?.startsWith('-') ? b.id - a.id : a.id - b.id));
        return r.slice(0, Math.min(opts.limit, cap));
      },
    };
  };
  const make = (n: number, f: (i: number) => Rec = () => ({})) => Array.from({ length: n }, (_, i) => ({ id: i + 1, created_at: String(i).padStart(6, '0'), ...f(i) }));

  it('one query when a collection fits', async () => {
    const app = fakeApp({ c: make(30) }, 2000);
    expect(await L.queryAll(app, 'c')).toHaveLength(30);
    expect(app.calls).toHaveLength(1);
    expect(app.calls[0].limit).toBe(2000);
  });

  it('splits a full page by the split field', async () => {
    const app = fakeApp({ c: make(25, (i) => ({ program: 'p' + (i % 3) })) }, 10);
    const out = await L.queryAll(app, 'c', { limit: 10, splitBy: { field: 'program', values: ['p0', 'p1', 'p2'] } });
    expect(out).toHaveLength(25);
    expect(new Set(out.map((r: Rec) => r.id)).size).toBe(25);
  });

  it('reads from both ends when there is no split, and refuses to truncate silently', async () => {
    const app = fakeApp({ c: make(15) }, 10);
    expect(await L.queryAll(app, 'c', { limit: 10 })).toHaveLength(15);
    const big = fakeApp({ c: make(25) }, 10);
    await expect(L.queryAll(big, 'c', { limit: 10 })).rejects.toThrow(/more than 20 records/);
  });

  it('loads the whole catalogue, program records split by program', async () => {
    const withIds: Record<string, Rec[]> = {};
    let id = 1;
    for (const [k, rows] of Object.entries(records)) withIds[k] = rows.map((r) => ({ id: id++, ...r }));
    const app = fakeApp(withIds, 50);
    const loaded = await L.loadRecords(app, undefined, 50);
    for (const c of [...L.LIBRARY_COLLECTIONS, ...L.PROGRAM_COLLECTIONS]) expect(loaded[c], c).toHaveLength(records[c].length);
  });
});

describe('programs', () => {
  it('stats for the rail come from the variants switched on', () => {
    const s = L.programStats(G, lib, records, 'smallholder-seasonal-v07');
    expect(s.componentsTotal).toBe(19);
    expect(s.componentsOn).toBe(L.enabledComponents(lib, 'smallholder-seasonal-v07').length);
    expect(s.forms.length).toBeGreaterThan(5);
    expect(s.undecided.length).toBe(G.pgUndecided(records, 'smallholder-seasonal-v07').length);
  });

  it('places each change since the baseline on its component (or the whole program)', () => {
    const ch = L.changesByComponent(lib, records, 'smallholder-seasonal-v07');
    const total = (records.program_changes as Rec[]).filter((c) => c.program === 'smallholder-seasonal-v07').length;
    const placed = new Set([...ch.general, ...Object.values(ch.byComponent).flat()].map((c: any) => c.delta_id));
    expect(placed.size).toBe(total);
    expect(ch.byComponent['household-id'].length).toBeGreaterThan(0);
  });

  it('plans a new program from another (a copy of its records) or from scratch (always-on components on)', () => {
    const copy = L.planNewProgram(G, records, lib, { name: 'Uganda pilot', version: 'v0.1', fromKey: 'smallholder-seasonal-v07' });
    expect(copy.key).toBe('uganda-pilot');
    expect(copy.steps[0]).toMatchObject({ action: 'create_programs', input: { key: 'uganda-pilot', copied_from: 'smallholder-seasonal-v07', based_on: 'smallholder-seasonal', status: 'draft' } });
    expect(copy.steps.filter((s: any) => s.action === 'create_program_components')).toHaveLength(17);
    for (const s of copy.steps.slice(1)) { expect(s.input.program).toBe('uganda-pilot'); expect(s.input.id).toBeUndefined(); }
    const scratch = L.planNewProgram(G, records, lib, { name: 'Smallholder Seasonal' });
    expect(scratch.key).toBe('smallholder-seasonal-2');
    const pcs = scratch.steps.filter((s: any) => s.action === 'create_program_components').map((s: any) => s.input);
    expect(pcs).toHaveLength(19);
    expect(pcs.filter((p: any) => p.enabled).map((p: any) => p.component)).toEqual(lib.components.filter((c: any) => c.required).map((c: any) => c.key));
    // and the generator writes its documents
    const r2: any = { ...records, programs: [...records.programs, scratch.steps[0].input], program_components: [...records.program_components, ...pcs] };
    expect(G.generateSummary(r2, 'smallholder-seasonal-2')).toContain('Smallholder Seasonal');
  });
});

describe('saver', () => {
  it('coalesces rapid edits of one record into one write, and reports errors', async () => {
    vi.useFakeTimers();
    const states: any[] = [];
    const saver = L.createSaver({ delay: 500, onState: (s: any) => states.push(s) });
    const run = vi.fn(async () => null);
    saver.save('a', run); saver.save('a', run); saver.save('a', run);
    const other = vi.fn(async () => { throw new Error('nope') });
    saver.save('b', other);
    await vi.advanceTimersByTimeAsync(600);
    expect(run).toHaveBeenCalledTimes(1);
    expect(other).toHaveBeenCalledTimes(1);
    expect(states.at(-1).error).toBe('nope');
    vi.useRealTimers();
  });
});

describe('round 2: build actions, card chips, the summary lead', () => {
  it('on canopy (no host) the primary action downloads the pack and "How builds start" explains; framed, Start Build Run is primary', () => {
    const off = L.buildActions(false);
    expect(off.primary.id).toBe('download-pack');
    expect(off.primary.label).toBe('Download Build Pack');
    expect(off.secondary.id).toBe('how-builds-start');
    expect(JSON.stringify(off)).not.toContain('Start Build Run');
    const on = L.buildActions(true);
    expect(on.primary).toMatchObject({ id: 'start-run', label: 'Start Build Run' });
    expect(on.secondary.id).toBe('download-pack');
    expect(L.HOW_BUILDS_START).toMatch(/Program Design tab in ace-web/);
    expect(L.HOW_BUILDS_START.split(/(?<=\.)\s/)).toHaveLength(1);
  });

  it('a card\'s chips count its open questions, wording to confirm and changes, and its drawer lists exactly those', () => {
    const f = L.componentFlags(lib, records, 'smallholder-seasonal-v07', 'household-id');
    expect(f.counts).toEqual({ questions: f.questions.length, toConfirm: f.toConfirm.length, changes: f.changes.length });
    const qs = L.questionsByComponent(lib, 'smallholder-seasonal-v07').byComponent['household-id'];
    expect(f.questions.map((q: any) => q.key)).toEqual(qs.map((q: any) => q.key));
    expect(f.counts.questions).toBeGreaterThan(0);
    expect(f.counts.changes).toBe((records.program_changes as any[]).filter((c) => c.program === 'smallholder-seasonal-v07'
      && L.changeComponents(lib, c).includes('household-id')).length);
    for (const b of f.toConfirm) expect(b.status).toMatch(/^reconstructed/);
    // a baseline has no changes and nothing picked to confirm
    const base = L.componentFlags(lib, records, 'smallholder-seasonal', 'household-id');
    expect(base.counts.changes).toBe(0);
    expect(base.counts.toConfirm).toBe(0);
    expect(L.plural(1, 'open question')).toBe('1 open question');
    expect(L.plural(2, 'open question')).toBe('2 open questions');
  });

  it('the one-page summary leads with what the program is; where the version comes from is last, with no change ids', () => {
    const sum = G.generateSummary(records, 'smallholder-seasonal-v07');
    const paras = sum.split('\n\n');
    expect(paras[1]).toMatch(/^Smallholder Seasonal is a graduation program/);
    expect(paras[1]).not.toMatch(/applied|reconstructed/);
    const heads = paras.filter((p) => p.startsWith('## '));
    expect(heads.at(-1)).toBe('## Where this version comes from');
    expect(sum.slice(sum.indexOf('## Where this version comes from'))).toMatch(/48 applied/);
    expect(sum).not.toMatch(/\[[A-Z]-[A-Za-z0-9-]+\]|\bC-S11\b/);
  });
});

describe('2.2.1: last changed, printed words', () => {
  it('"Last changed" reads the program\'s own date, not a reload\'s updated_at; baselines are 18 Nov, latest the newest delta date', () => {
    const progs = Object.fromEntries((records.programs as any[]).map((p) => [p.key, p.changed_on]));
    expect(progs).toEqual({ 'smallholder-seasonal': '2026-11-18', 'kaduna-adjacent': '2026-11-18', 'smallholder-seasonal-v07': '2026-11-22', 'kaduna-adjacent-v05': '2026-12-07' });
    const reloaded: any = { ...records, programs: (records.programs as any[]).map((p) => ({ ...p, updated_at: '2026-12-11T09:00:00Z' })) };
    expect(L.lastChanged(reloaded, 'smallholder-seasonal')).toBe('2026-11-18');
    const noDate: any = { ...reloaded, programs: reloaded.programs.map((p: any) => ({ ...p, changed_on: '' })) };
    expect(L.lastChanged(noDate, 'smallholder-seasonal')).toBe('2026-12-11T09:00:00Z');
  });

  it('an editor\'s save moves the date to today, once', () => {
    const withIds: any = { ...records, programs: (records.programs as any[]).map((p, i) => ({ ...p, id: i + 1 })) };
    expect(L.programDateUpdate(withIds, 'kaduna-adjacent-v05', '2026-12-11')).toEqual({ action: 'update_programs', record: 4, input: { changed_on: '2026-12-11' } });
    const done: any = { ...withIds, programs: withIds.programs.map((p: any) => ({ ...p, changed_on: '2026-12-11' })) };
    expect(L.programDateUpdate(done, 'kaduna-adjacent-v05', '2026-12-11')).toBeNull();
    expect(L.today(new Date(2026, 11, 9))).toBe('2026-12-09');
    const plan = L.planNewProgram(G, records, lib, { name: 'Dated', today: '2026-12-11' });
    expect(plan.steps[0].input.changed_on).toBe('2026-12-11');
  });

  it('printed words stay visible only when they say more than the value', () => {
    expect(L.wordsDiffer('farming', 'Farming')).toBe(false);
    expect(L.wordsDiffer('15 to 25 members', '15 to 25 members')).toBe(false);
    expect(L.wordsDiffer('on (feeds the survey coverage count);', 'On')).toBe(true);
  });
});

describe('the first-use journey walk (2.3.1, 2.3.2)', () => {
  const byKey = lib.byKey.programs;
  it('a copy names the program it was started from, not that program\'s baseline', () => {
    const plan = L.planNewProgram(G, records, lib, { name: 'Walk copy', version: 'v0.1', fromKey: 'kaduna-adjacent-v05', today: '2026-12-14' });
    const made = plan.steps[0].input;
    const o = L.programOrigin(made, byKey);
    expect(o.kind).toBe('copy');
    expect(o.label).toBe('Started from Kaduna-adjacent v0.5');
  });
  it('a revision names its baseline, an imported baseline says so, and a new program says it started from scratch', () => {
    expect(L.programOrigin(byKey['smallholder-seasonal-v07'], byKey).label).toBe('Based on Smallholder Seasonal v0.6');
    const baseline = Object.values(byKey).find((p: any) => !p.based_on && p.status === 'published');
    expect(L.programOrigin(baseline, byKey)).toMatchObject({ kind: 'baseline', label: 'Baseline, as imported' });
    const scratch = L.planNewProgram(G, records, lib, { name: 'Empty', version: 'v0.1', fromKey: null, today: '2026-12-14' }).steps[0].input;
    expect(L.programOrigin(scratch, byKey)).toMatchObject({ kind: 'scratch', label: 'Started from scratch' });
  });
  it('framed by a site, the page never writes its params into the host page (that redraws the frame)', () => {
    const page = { setParams: () => Promise.resolve({}) };
    expect(L.writesPageParams({ page })).toBe(true);
    expect(L.writesPageParams({ page, host: { available: false } })).toBe(true);
    expect(L.writesPageParams({ page, host: { available: true } })).toBe(false);
    expect(L.writesPageParams({})).toBe(false);
  });
  it('"How builds start" links to ace-web: the setting when it is an https address, else the default', () => {
    expect(L.aceWebUrl({})).toBe('https://labs.connect.dimagi.com/ace/');
    expect(L.aceWebUrl({ ace_web_url: 'https://example.org/ace/' })).toBe('https://example.org/ace/');
    expect(L.aceWebUrl({ ace_web_url: 'javascript:alert(1)' })).toBe('https://labs.connect.dimagi.com/ace/');
  });
});

describe('creating a program: its records a collection at a time (canopy createMany)', () => {
  const plan = L.planNewProgram(G, records, lib, { name: 'Batched', version: 'v0.1', fromKey: 'smallholder-seasonal-v07' });

  it('writes the program record first and alone, then every other record once, one call per collection', async () => {
    const calls: { action: string; inputs: Rec[] }[] = [];
    const progress: number[] = [];
    await L.runPlan(plan.steps, async (action: string, inputs: Rec[]) => { calls.push({ action, inputs }); }, { onProgress: (d: number) => progress.push(d) });
    expect(calls[0]).toEqual({ action: 'create_programs', inputs: [plan.steps[0].input] });
    expect(new Set(calls.map((c) => c.action)).size).toBe(calls.length);
    expect(calls.flatMap((c) => c.inputs.map((input) => ({ action: c.action, input })))).toEqual(plan.steps.map((s: Rec) => ({ action: s.action, input: s.input })));
    expect(progress[progress.length - 1]).toBe(plan.steps.length);
  });

  it('never sends more rows than canopy takes in one call', async () => {
    const steps = [{ action: 'create_programs', input: {} }, ...Array.from({ length: 401 }, (_, n) => ({ action: 'create_criteria', input: { number: n } }))];
    const sizes: number[] = [];
    await L.runPlan(steps, async (_a: string, inputs: Rec[]) => { sizes.push(inputs.length); });
    expect(sizes).toEqual([1, 200, 200, 1]);
  });

  it('on a refused call writes nothing more and throws that error', async () => {
    let calls = 0;
    await expect(L.runPlan(plan.steps, async () => { if (++calls === 3) throw new Error('refused'); })).rejects.toThrow('refused');
    expect(calls).toBe(3);
  });

  it('a failure says what stayed, never "nothing was saved" when earlier calls saved', () => {
    const e = new Error('row 2: the title is too long. Nothing was saved');
    expect(L.createFailure(e, false)).toBe('Could not create the program. row 2: the title is too long. Nothing was saved.');
    expect(L.createFailure(e, true)).toBe('Could not create the program. row 2: the title is too long. Records made so far stay; ask an editor to remove them, or try again with another name.');
  });
});

describe('value words in the documents: tidy for programs, verbatim for the imported originals', () => {
  const cc = choice('community-entry.walk#0/compound-count');
  const fl = choice('household-id.registry#0/fields-loaded');
  const prog = (k: string) => (records.programs as any[]).find((p) => p.key === k);

  it('drops the stray ";" a source table cell ended with, except in the original it came from', () => {
    const v = { value: true, text: 'on (feeds the survey coverage count);' };
    expect(L.choiceText(G, cc, v, prog('smallholder-seasonal-v07'))).toBe('on (feeds the survey coverage count)');
    expect(L.choiceText(G, cc, v, prog('smallholder-seasonal'))).toBe('on (feeds the survey coverage count);');
  });

  it('says a placeholder as what to set, and the undecided list still counts it', () => {
    const v = { value: null, text: "placeholder until the register's field list is known" };
    expect(L.choiceText(G, fl, v, prog('kaduna-adjacent-v05'))).toBe("To set before launch: the register's field list");
    expect(L.isPlaceholder(L.choiceText(G, fl, v, prog('kaduna-adjacent-v05')))).toBe(true);
    const und = G.pgUndecided(records, 'kaduna-adjacent-v05') as any[];
    expect(und.find((u) => u.key === 'household-id.registry#0/fields-loaded').title).toBe("Fields loaded: To set before launch: the register's field list");
  });
});
