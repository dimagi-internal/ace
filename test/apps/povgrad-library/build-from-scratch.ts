// Build Smallholder Seasonal v0.7 from scratch the way the PovGrad library builder does: only builder
// actions (planNewProgram, then the logic.js edits the builder screen makes: toggleComponent,
// selectVariant, setChoiceValue / setChoiceText, and the Program Settings dials). Shared by
// scratch-parity.test.ts and test/lib/library-fidelity.test.ts (ace#3720).
import { loadGenerator, type Rec } from '../../../scripts/povgrad/lib.js';
// @ts-expect-error plain JS module
import * as L from '../../../apps/povgrad-library/web/src/logic.js';

const G = loadGenerator();
export const SRC = 'smallholder-seasonal-v07';

/** Build v0.7 from scratch the way the builder does, and return the records. `values: false` sets only the focus. */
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
