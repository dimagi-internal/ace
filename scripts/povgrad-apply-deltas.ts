#!/usr/bin/env npx tsx
/**
 * Make the "latest" program configurations: a baseline program (as imported) plus Sophie
 * Feintuch's net changes since it, from apps/povgrad-library/source/sophie-latest/deltas-*.json
 * (reconstructed from her emails, sessions and Drive on 10 Dec 2026; latest ruling wins).
 *
 *   npx tsx scripts/povgrad-apply-deltas.ts      # print what would be applied (the import runs it)
 *
 * How a delta lands (never inventing wording; every change carries its delta id so the UI and
 * the generated PDD show "what changed since v0.6"):
 *  - replace: the baseline wording is struck (~~…~~) and a "**Changed since v0.6 [id]:** <her words>"
 *    paragraph follows the paragraph it was in;
 *  - add: "**Added since v0.6 [id]:** <her words>" after the anchor's paragraph, or at the end of the target;
 *  - remove: the wording is struck, with a "**Removed since v0.6 [id]:**" note;
 *  - a delta that sets a setting sets the program's typed choice value;
 *  - text the library holds program-wide (Standards, shared sections, lessons) becomes a block
 *    revision the latest program picks (`programs.block_revisions`); program wording becomes a
 *    program override, as the baseline's own program-specific wording already is.
 * Content no readable source holds (the 22 Nov H1–H8 library tabs, approved text that lives only
 * in the live apps) is reconstructed from her email wording or the approval documents and marked
 * `reconstructed — confirm with Sophie`; where even that is impossible the delta is skipped with a reason.
 */
import { isMain } from '../lib/is-main.js';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type Lib, type Rec, SOURCE_DIR, loadGenerator } from './povgrad/lib.js';
import { withExplain } from './povgrad/choice-explain.js';

const gen = loadGenerator();
export const LATEST_DIR = join(SOURCE_DIR, 'sophie-latest');
export const RECONSTRUCTED = 'reconstructed — confirm with Sophie';
export const DELTAS_AS_OF = '2026-12-10';

export interface Delta {
  id: string; target: Record<string, string>; change: 'replace' | 'add' | 'remove';
  before: string | string[] | null; after: string; source: string; live_status: string; note?: string;
}
export interface LatestSpec {
  file: string; base: string; key: string; version: string; generated: string; replaces: string; family: 'smallholder' | 'kaduna';
}

export const LATEST: LatestSpec[] = [
  { file: 'deltas-smallholder.json', base: 'smallholder-seasonal', key: 'smallholder-seasonal-v07', version: 'v0.7',
    generated: '10 December 2026', replaces: 'Smallholder Seasonal v0.6', family: 'smallholder' },
  { file: 'deltas-kaduna.json', base: 'kaduna-adjacent', key: 'kaduna-adjacent-v05', version: 'v0.5',
    generated: '10 December 2026', replaces: 'Kaduna-adjacent v0.4', family: 'kaduna' },
];

// ---- where a delta lands -------------------------------------------------------------------------
type Loc =
  | { kind: 'option'; variant: string; seg?: string }
  | { kind: 'doc'; key: string }
  | { kind: 'block'; family: string }
  | { kind: 'script'; script: string }
  | { kind: 'criterion'; number: number };

type Plan =
  | { skip: string }
  | { at?: Loc[]; choice?: { key: string; text: (cur: string, d: Delta) => string; value?: unknown }; newChoices?: Rec[];
      specifics?: string; endOfForm?: 'smallholder' | 'kaduna'; newBlock?: 'H8'; append?: boolean; reconstructed?: string };

const opt = (variant: string, seg?: string): Loc => ({ kind: 'option', variant, seg });
const blk = (family: string): Loc => ({ kind: 'block', family });

/** Deltas that need an explicit landing (no anchor in the baseline, a setting, or new content). The rest are found by their anchor. */
export const PLANS: Record<string, Plan> = {
  'C-S11-one-menu': { at: [blk('standard.S11')] },
  'C-H2-location': { at: [blk('shared.H2')] },
  'C-H7-urgency-status': { at: [blk('shared.H7')] },
  'C-H8-wording': { newBlock: 'H8' },
  'C-S12-menu-names': { at: [{ kind: 'doc', key: 'common.platform_facts' }] },
  'C-S5-photo-permission': { at: [blk('standard.S5')] },
  'SH-menus': { specifics: 'Deliver app menus' },
  'KA-menus': { specifics: 'Deliver app menus' },
  'SH-3.1-walk-list': { at: [opt('community-entry.walk', 'form_content')] },
  'SH-3.2-person-answering': { at: [opt('household-id.enumeration', 'form_content')], append: true },
  'SH-3.2-disability': { at: [opt('household-id.enumeration', 'form_content')], append: true },
  'SH-3.5-man-path': { at: [opt('enrollment.visit', 'form_content')] },
  'SH-3.9-farm-private': { at: [opt('livelihood.costed-menu', 'form_content')] },
  'SH-3.11-payment-word': { at: [opt('asset-transfer.cash-grant', 'form_content')], append: true },
  'SH-3.12-phone-checkin': { choice: { key: 'coaching.home-visit#0/phone-check-in-in-insecure-areas', text: (cur, d) => `${cur}; ${d.after} [${d.id}]` } },
  'SH-3.12-guides-notes': { at: [opt('sessions.group', 'form_content')] },
  'SH-3.14-hdds': { at: [opt('outcomes.survey', 'form_content')], newChoices: [] },
  'SH-3.14-midline': { at: [opt('outcomes.survey', 'form_content')] },
  'SH-3.14-spending': { at: [opt('outcomes.survey', 'form_content')] },
  'SH-3.14-ppi-notes': { at: [opt('outcomes.survey', 'form_content')], append: true },
  'SH-3.14-mobile-money': { at: [opt('outcomes.survey', 'form_content')] },
  'SH-3.14-stock-value': { at: [opt('outcomes.survey', 'form_content')] },
  'SH-3.14-status-sync': { at: [opt('outcomes.survey', 'form_content')] },
  'SH-3.15-compute-by-round': { at: [opt('graduation.extension', 'form_content')] },
  'SH-2.1.6-end-of-form': { endOfForm: 'smallholder' },
  'SH-2.1.13-plainwords': { skip: 'Needs text that no readable source holds: the approved plain-words wording for criteria 4 and 5 and the two readiness questions exists only in the built Coach apps (open question Q21).' },
  'SH-concern-blocker': { skip: 'Already in the baseline: H7 keeps concern records at the coach\'s place and lists the pre-launch blocker (open question Q8).' },
  'KA-3.3-eligibility': { at: [opt('eligibility.scorecard', 'form_content_2')] },
  'KA-3.9-business-group-no': { at: [opt('business-groups.formation', 'form_content')] },
  'KA-3.11-sessions': { at: [opt('sessions.group', 'form_content')] },
  'KA-3.12-grant-followup': { at: [opt('asset-transfer.cash-grant', 'form_content')] },
  'KA-3.13-monitoring-quarterly': { choice: { key: 'coaching.home-visit#0/food-check', value: 'quarterly', text: (_c, d) => `quarterly [${d.id}]` } },
  'KA-3.13-home-visit': { at: [opt('coaching.home-visit', 'form_content')] },
  'KA-3.15-survey-fixes': { at: [opt('outcomes.survey', 'form_content')] },
  'KA-3.15-hdds-staples': { at: [opt('outcomes.survey', 'form_content')], newChoices: [] },
  'KA-2.1.14-end-of-form': { endOfForm: 'kaduna' },
  'KA-H7-concern-in-forms': { skip: 'A conformance fix to the Kaduna build: H7 already requires concerns to be recorded inside the visit forms; its new wording (the F44 urgency options and the "Update a concern" limit) lands through C-H7-urgency-status.' },
  'KA-learn-screens': { skip: 'Already in the baseline: the 22 Nov Learn lesson text names the two screens by their titles (listed in the deltas for traceability only).' },
};

// The HDDS local-food settings ACE added to both builds (23 Nov), awaiting Sophie (open question Q4).
const HDDS_CHOICES = (d: Delta): Rec[] => [
  { key: 'outcomes.survey#0/hdds-local-foods', label: 'HDDS group A: local staple foods', value: 'tuwo, masa, pap (koko or ogi)' },
  { key: 'outcomes.survey#0/hdds-local-grain', label: 'HDDS group A: local grain', value: 'acha' },
].map((c, k) => ({ ...c, order: 100 + k, delta: d.id }));

const COMMON_FAMILY = /^(S\d{1,2}|H\d)\b/;
const verb = { replace: 'Changed', add: 'Added', remove: 'Removed' } as const;

// ---- text with {{tokens}}: match on the filled text, edit the template -----------------------------
function fillWithMap(template: string, tokens: Record<string, string>) {
  let filled = ''; const start: number[] = []; const end: number[] = [];
  const re = /\{\{([a-z_]+)\}\}/g; let last = 0; let m: RegExpExecArray | null;
  const lit = (a: number, b: number) => { for (let i = a; i < b; i++) { filled += template[i]; start.push(i); end.push(i + 1); } };
  while ((m = re.exec(template))) {
    lit(last, m.index);
    const v = Object.prototype.hasOwnProperty.call(tokens, m[1]) ? String(tokens[m[1]]) : m[0];
    for (const ch of v) { filled += ch; start.push(m.index); end.push(m.index + m[0].length); }
    last = m.index + m[0].length;
  }
  lit(last, template.length);
  return { filled, start, end };
}
const norm = (s: string) => s.replace(/[“”]/g, '"').replace(/[‘’]/g, '\'').replace(/\\\|/g, '|');
/** Find `needle` (whitespace-normalized) in `template` as filled with `tokens`: the template range it covers. */
export function findAnchor(template: string, tokens: Record<string, string>, needle: string): [number, number] | null {
  const { filled, start, end } = fillWithMap(template, tokens);
  let n = ''; const idx: number[] = [];
  const f = norm(filled);
  for (let i = 0; i < f.length; i++) {
    if (/\s/.test(f[i])) { if (n.endsWith(' ') || !n.length) continue; n += ' '; idx.push(i); } else { n += f[i]; idx.push(i); }
  }
  const want = norm(needle).replace(/\s+/g, ' ').trim();
  const at = n.indexOf(want);
  if (at < 0) return null;
  return [start[idx[at]], end[idx[at + want.length - 1]]];
}
/** Strike a template range, line by line (markdown strikethrough cannot cross lines or table cells). */
function strike(t: string, [a, b]: [number, number]): string {
  const piece = t.slice(a, b);
  const struck = piece.split(/(\n+|\s*\|\s*)/).map((p) => (/^(\n+|\s*\|\s*)$/.test(p) || !p.trim() ? p
    : p.replace(/^(\s*)(.*?)(\s*)$/, (_m, l, mid, r) => `${l}~~${mid}~~${r}`))).join('');
  return t.slice(0, a) + struck + t.slice(b);
}
/** Insert a paragraph after the paragraph (or table) holding position `pos`. */
function noteAfter(t: string, pos: number, note: string): string {
  const k = t.indexOf('\n\n', pos);
  return k < 0 ? `${t}\n\n${note}` : `${t.slice(0, k)}\n\n${note}${t.slice(k)}`;
}

// ---- a program's text locations -------------------------------------------------------------------
class ProgramView {
  pending: Record<string, string> = {}; // block family -> revised body
  constructor(public cat: Lib, public key: string, public base: string, public tokens: Record<string, string>) {}
  override(k: string) { return this.cat.program_overrides.find((o) => o.program === this.key && o.key === k); }
  setOverride(k: string, text: string, id: string) {
    const o = this.override(k);
    if (o) { o.text = text; o.source = `${o.source === 'import' ? 'import' : o.source}; ${id}`.replace(/^import; /, 'import + '); } else this.cat.program_overrides.push({ program: this.key, key: k, text, source: id });
  }
  variant(v: string) { return this.cat.variants.find((x) => x.key === v)!; }
  blockBody(k: string) { return String((this.cat.blocks.find((b) => b.key === k) || {}).body || ''); }
  segments(v: string): { key: string; text: string }[] {
    const whole = this.override(`option:${v}:__segments`);
    if (whole) return JSON.parse(String(whole.text));
    return (this.variant(v).sections as Rec[]).map((s) => {
      const o = this.override(`option:${v}:${s.key}`);
      return { key: String(s.key), text: o ? String(o.text) : String(s.text ?? this.blockBody(String(s.block))) };
    });
  }
  get(loc: Loc): { label: string; text: string }[] {
    switch (loc.kind) {
      case 'option': return this.segments(loc.variant).filter((s) => !loc.seg || s.key === loc.seg)
        .map((s) => ({ label: `option:${loc.variant}:${s.key}`, text: s.text }));
      case 'doc': { const o = this.override(loc.key); return [{ label: `doc:${loc.key}`, text: o ? String(o.text) : String((this.cat.doc_texts.find((d) => d.key === loc.key) || {}).text || '') }]; }
      case 'block': return [{ label: `block:${loc.family}`, text: this.pending[loc.family] ?? this.blockBody(loc.family) }];
      case 'script': { const s = this.script(loc.script); return s ? [{ label: `script:${loc.script}`, text: String(s.body) }] : []; }
      case 'criterion': {
        const c = this.cat.criteria.find((r) => r.program === this.key && Number(r.number) === loc.number);
        return c ? ['criterion', 'question', 'evidence'].map((f) => ({ label: `criterion:${loc.number}:${f}`, text: String(c[f] || '') })) : [];
      }
    }
  }
  set(label: string, text: string, id: string) {
    const [kind, ...rest] = label.split(':');
    if (kind === 'option') {
      const [v, seg] = [rest.slice(0, -1).join(':'), rest[rest.length - 1]];
      const whole = this.override(`option:${v}:__segments`);
      if (whole) {
        const segs = JSON.parse(String(whole.text)); segs.find((s: Rec) => s.key === seg).text = text;
        this.setOverride(`option:${v}:__segments`, JSON.stringify(segs), id);
      } else this.setOverride(`option:${v}:${seg}`, text, id);
    } else if (kind === 'doc') this.setOverride(rest.join(':'), text, id);
    else if (kind === 'block') this.pending[rest.join(':')] = text;
    else if (kind === 'script') {
      const k = rest.join(':'); const src = this.script(k)!;
      const mine = `script.${k}@${this.key}`;
      const ex = this.cat.blocks.find((b) => b.key === mine);
      if (ex) { ex.body = text; ex.source = `${ex.source}; ${id}`; } else {
        this.cat.blocks.push({ ...src, key: mine, program: this.key, body: text, status: 'revised', source: `${src.key} + ${id}`, meta: { ...(src.meta as Rec) } });
      }
    } else if (kind === 'criterion') {
      const [n, f] = rest; const c = this.cat.criteria.find((r) => r.program === this.key && Number(r.number) === Number(n))!; c[f] = text;
    }
  }
  script(k: string) {
    const s = this.cat.blocks.filter((b) => b.type === 'script' && (b.meta as Rec).script_key === k);
    return s.find((b) => b.program === this.key) || s.find((b) => !b.program) || s.find((b) => b.program === this.base);
  }
  /** Every text location of the program, for an anchor the target does not name precisely. */
  all(): Loc[] {
    const pcs = this.cat.program_components.filter((c) => c.program === this.key && c.enabled);
    const scripts = [...new Set(this.cat.blocks.filter((b) => b.type === 'script').map((b) => String((b.meta as Rec).script_key)))];
    return [
      ...pcs.map((c) => opt(String(c.variant))),
      ...['pdd.instructions', 'pdd.scripts.intro', 'pdd.modules.intro', 'pdd.learn.intro'].map((key) => ({ kind: 'doc', key }) as Loc),
      ...scripts.filter((s) => this.script(s)).map((script) => ({ kind: 'script', script }) as Loc),
      ...this.cat.criteria.filter((r) => r.program === this.key).map((r) => ({ kind: 'criterion', number: Number(r.number) }) as Loc),
    ];
  }
}

function targetLocs(d: Delta): Loc[] {
  const t = d.target; const out: Loc[] = [];
  if (t.doc === 'common') {
    const m = String(t.section).match(COMMON_FAMILY);
    if (m) out.push(blk(`${m[1].startsWith('S') ? 'standard' : 'shared'}.${m[1]}`));
  }
  if (t.doc === 'learn' && t.lesson_id) for (const l of t.lesson_id.split(/;\s*/)) out.push(blk(`lesson.${l}`));
  if (t.criterion) out.push({ kind: 'criterion', number: Number(t.criterion) });
  if (t.script_key) out.push({ kind: 'script', script: t.script_key === 'on-screen notes' ? 'screen_notes' : t.script_key });
  if (t.option_id) out.push(opt(t.option_id));
  if (/^1\. Instructions/.test(String(t.section))) out.push({ kind: 'doc', key: 'pdd.instructions' });
  return out;
}

// ---- end-of-form lines (approved 19 Nov) ------------------------------------------------------------
export function endOfFormLines(family: 'smallholder' | 'kaduna', dir = LATEST_DIR): string[] {
  const text = readFileSync(join(dir, 'end-of-form-lines.txt'), 'utf8');
  const part = family === 'kaduna' ? text.split(/^Kaduna-adjacent .*$/m)[1].split(/^Smallholder Seasonal .*$/m)[0] : text.split(/^Smallholder Seasonal .*$/m)[1];
  return part.split('\n').map((l) => l.trim()).filter((l) => /^\d+\. /.test(l));
}

// ---- H8 from her email item 10 ---------------------------------------------------------------------
export function h8Text(dir = LATEST_DIR): string {
  const mail = readFileSync(join(dir, 'email-2026-11-22-sophie-review.txt'), 'utf8');
  const m = mail.match(/\n10\. (Wording \(H8\)[\s\S]*?)\n11\. /);
  if (!m) throw new Error('item 10 not found in the 22 Nov email');
  return m[1].replace(/\s*\n\s*/g, ' ').trim();
}

export interface ChangeRecord extends Rec { program: string; delta_id: string; result: 'applied' | 'reconstructed' | 'skipped' }

/** The newest date a program's deltas cite in their sources ("22 Nov", "7 Dec"), as YYYY-MM-DD in DELTAS_AS_OF's year. */
export function newestDeltaDate(deltas: Delta[]): string {
  const months: Record<string, number> = { Jan: 1, Feb: 2, Mar: 3, Apr: 4, May: 5, Jun: 6, Jul: 7, Aug: 8, Sep: 9, Oct: 10, Nov: 11, Dec: 12 };
  let best = '';
  for (const d of deltas) {
    for (const m of JSON.stringify((d as unknown as Rec).source ?? '').matchAll(/\b(\d{1,2}) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\b/g)) {
      const iso = `${DELTAS_AS_OF.slice(0, 4)}-${String(months[m[2]]).padStart(2, '0')}-${m[1].padStart(2, '0')}`;
      if (iso <= DELTAS_AS_OF && iso > best) best = iso;
    }
  }
  return best;
}

/** Add the latest programs to a catalogue (mutates it) and return the change records. */
export function applyLatest(cat: Lib, dir = LATEST_DIR): ChangeRecord[] {
  const changes: ChangeRecord[] = [];
  const views: ProgramView[] = [];
  for (const spec of LATEST) {
    const file = JSON.parse(readFileSync(join(dir, spec.file), 'utf8')) as { deltas: Delta[] };
    const base = cat.programs.find((p) => p.key === spec.base)!;
    const P = spec.key;
    // copy the baseline configuration
    cat.programs.push({ ...base, key: P, version: spec.version, generated: spec.generated, replaces: spec.replaces, changed_on: newestDeltaDate(file.deltas),
      status: 'draft', published: false, copied_from: spec.base, based_on: spec.base, curriculum: base.curriculum, block_revisions: {},
      summary: `${base.name} ${base.version} plus Sophie Feintuch's net changes to ${DELTAS_AS_OF} (source/sophie-latest/${spec.file}); not yet confirmed by her.` });
    for (const c of ['program_components', 'program_overrides', 'criteria', 'script_uses', 'program_lessons', 'specifics'] as const) {
      cat[c].push(...cat[c].filter((r) => r.program === spec.base).map((r) => ({ ...JSON.parse(JSON.stringify(r)), program: P })));
    }
    const p = cat.programs.find((x) => x.key === P)!;
    const tokens = gen.pgTokens ? gen.pgTokens(p) : {};
    const view = new ProgramView(cat, P, spec.base, tokens as Record<string, string>);
    views.push(view);
    const since = `since ${base.version}`;
    // Instruction 1 compares with the build the baseline replaced ({{replaces}} + its app versions).
    // The latest program replaces the baseline, but its app versions are not in any input: keep the
    // baseline's comparison point word for word, and say so (import flag).
    const instr = view.get({ kind: 'doc', key: 'pdd.instructions' })[0];
    if (instr.text.includes('{{replaces}}')) view.set(instr.label, instr.text.split('{{replaces}}').join(String(base.replaces)), 'kept the baseline\'s comparison build');

    file.deltas.forEach((d, order) => {
      const rec: ChangeRecord = { program: P, delta_id: d.id, order: order + 1, doc: d.target.doc, target: d.target.section,
        change: d.change, before: d.before == null ? '' : Array.isArray(d.before) ? d.before.join(' … ') : d.before, after: d.after,
        source: d.source, live_status: d.live_status, note: d.note || '', result: 'applied', applied_as: '', location: '', reason: '' };
      changes.push(rec);
      const plan = PLANS[d.id] || {};
      if ('skip' in plan) { rec.result = 'skipped'; rec.reason = plan.skip; return; }
      const isCommon = d.target.doc === 'common' || d.target.doc === 'learn';
      const label = `**${verb[d.change]} ${isCommon && d.target.doc === 'common' ? 'since the 17 Nov common build document' : d.target.doc === 'learn' ? 'since the 22 Nov Learn lesson text' : since} [${d.id}]:**`;
      const note = `${label} ${d.after}`;
      const locs: string[] = [];

      if (plan.choice) {
        const pc = cat.program_components.find((c) => c.program === P && (c.values as Rec)[plan.choice!.key])!;
        const v = (pc.values as Record<string, Rec>)[plan.choice.key];
        v.text = plan.choice.text(String(v.text), d);
        if (plan.choice.value !== undefined) v.value = plan.choice.value;
        rec.applied_as = 'setting value'; rec.location = `choice:${plan.choice.key}`;
        if (d.id === 'KA-3.13-monitoring-quarterly') {
          // the second quoted fragment (the quarterly questions) gets her ruling as a note
          const hit = view.get(opt('coaching.home-visit')).find((x) => findAnchor(x.text, tokens as Record<string, string>, (d.before as string[])[1]));
          if (hit) { const r = findAnchor(hit.text, tokens as Record<string, string>, (d.before as string[])[1])!; view.set(hit.label, noteAfter(hit.text, r[1], note), d.id); rec.location += `; ${hit.label}`; }
        }
        return;
      }
      if (plan.specifics) {
        const rows = cat.specifics.filter((s) => s.program === P);
        cat.specifics.push({ program: P, order: rows.length + 1, item: plan.specifics, value: `${d.after} [${d.id}]` });
        rec.applied_as = 'new section 5 row'; rec.location = `specifics:${plan.specifics}`; return;
      }
      if (plan.newBlock === 'H8') {
        view.pending['shared.H8'] = [
          `[${RECONSTRUCTED.toUpperCase()}] Sophie added H8 to the option spec library on 22 Nov; its text was never readable (a Claude artifact). This is her own wording of it, item 10 (B10) of her 22 Nov review email, verbatim.`,
          `**Added since the 17 Nov common build document [${d.id}]:** ${h8Text(dir)}`,
        ].join('\n\n');
        rec.result = 'reconstructed'; rec.applied_as = 'new shared section H8'; rec.location = 'block:shared.H8'; return;
      }
      if (plan.endOfForm) {
        const lines = endOfFormLines(plan.endOfForm, dir);
        const fixed = plan.endOfForm === 'smallholder' ? lines.map((l) => l
          .replace(/^7\. Onboarding checklist: .*$/, '7. Onboarding checklist: "Saved. Her setup steps are recorded. Next: the next woman on this list."')
          .replace(/^25\. Report a concern, enumerator: .*$/, '25. Report a concern, enumerator: "Saved. The concern is saved and goes to her coach. Next: tell your supervisor if it is urgent."')) : lines;
        const script = view.get({ kind: 'script', script: 'screen_notes' })[0];
        const r = findAnchor(script.text, tokens as Record<string, string>, d.before as string)!;
        const block = `${note}\n\n[${RECONSTRUCTED.toUpperCase()}] The approved end-of-form lines, from the approval document of 18 Nov (approved 19 Nov; doc 1ilbQ2HNE2bLaHJ31y8l71ri00_pqsb08WSujbPS-wDw)${plan.endOfForm === 'smallholder' ? ', with her two changes of 19 Nov (lines 7 and 25)' : ''}:\n\n${fixed.map((l) => `- ${l}`).join('\n')}`;
        view.set(script.label, noteAfter(strike(script.text, r), r[1] + 4, block), d.id);
        rec.result = 'reconstructed'; rec.applied_as = 'struck the pattern line; added the approved lines'; rec.location = script.label; return;
      }
      if (plan.newChoices) {
        // HDDS local foods: new settings (shown only where a program sets them) + her ruling as a note
        for (const c of HDDS_CHOICES(d)) {
          if (!cat.choices.find((x) => x.key === c.key)) {
            cat.choices.push(withExplain({ key: c.key, variant: 'outcomes.survey', table: 0, order: c.order, label: c.label, kind: 'text', options: [],
              unit: '', min: null, max: null, range: false, currency: '', default: null,
              help: 'Local staple names shown in the HDDS food group A. Added in the builds on 23 Nov; ACE\'s proposal, awaiting Sophie (Q4).',
              allowed_values: 'Local food names', typing_note: 'Free text by definition: local food names.', only_if_set: true }));
          }
          const pc = cat.program_components.find((x) => x.program === P && x.component === 'outcomes')!;
          (pc.values as Record<string, Rec>)[String(c.key)] = { value: c.value, text: `${c.value} (ACE's proposal, not yet confirmed by Sophie) [${d.id}]` };
        }
        locs.push('choice:outcomes.survey#0/hdds-local-foods', 'choice:outcomes.survey#0/hdds-local-grain');
      }

      // text deltas: find the anchor in the target, else anywhere in the program
      const anchors = d.before == null ? [] : Array.isArray(d.before) ? d.before : [d.before];
      const tried = [...(plan.at || []), ...targetLocs(d)];
      const search = (loclist: Loc[], needle: string) => {
        for (const loc of loclist) for (const x of view.get(loc)) { const r = findAnchor(x.text, tokens as Record<string, string>, needle); if (r) return { x, r }; }
        return null;
      };
      if (anchors.length && !plan.append) {
        const hits = anchors.map((a) => search(tried, a) || search(view.all(), a));
        if (hits.some((h) => !h)) { rec.result = 'skipped'; rec.reason = `The quoted baseline wording was not found: "${anchors[hits.findIndex((h) => !h)]}".`; return; }
        // strike (replace/remove) and add the note after the first anchor's paragraph, per location
        const byLabel = new Map<string, [number, number][]>();
        for (const h of hits) byLabel.set(h!.x.label, [...(byLabel.get(h!.x.label) || []), h!.r]);
        const firstLabel = hits[0]!.x.label;
        for (const [lbl, ranges] of byLabel) {
          let text = view.get(locFromLabel(lbl)).find((x) => x.label === lbl)!.text;
          const firstR = ranges.reduce((a, b) => (b[0] < a[0] ? b : a));
          let added = 0;
          if (d.change !== 'add') {
            for (const r of [...ranges].sort((a, b) => b[0] - a[0])) {
              const before = text.length; text = strike(text, r); if (r === firstR) added = text.length - before;
            }
          }
          if (lbl === firstLabel) text = lbl.startsWith('criterion:') ? `${text} ${note}` : noteAfter(text, firstR[1] + added, note);
          view.set(lbl, text, d.id);
          locs.push(lbl);
        }
        rec.applied_as = d.change === 'add' ? 'note after the quoted wording' : d.change === 'remove' ? 'struck the quoted wording, with a note' : 'struck the quoted wording; her ruling follows it';
      } else {
        const loc = (plan.at || targetLocs(d))[0];
        if (!loc) { rec.result = 'skipped'; rec.reason = 'No place in the library to put it.'; return; }
        const all = view.get(loc);
        const x = loc.kind === 'option' && !loc.seg ? (all.find((y) => y.label.endsWith(':form_content')) || all[all.length - 1]) : all[0];
        if (!x) { rec.result = 'skipped'; rec.reason = `The target ${JSON.stringify(loc)} does not exist in this program.`; return; }
        view.set(x.label, `${x.text}\n\n${note}`, d.id);
        locs.push(x.label);
        rec.applied_as = anchors.length ? 'note at the end (the quoted wording is the rule\'s subject, not replaced)' : 'note at the end of the section (the baseline has no wording to replace)';
      }
      rec.location = locs.join('; ');
      if (plan.reconstructed) rec.result = 'reconstructed';
    });
  }

  // ---- library block revisions: one per family and distinct text ------------------------------------
  const families = new Set(views.flatMap((v) => Object.keys(v.pending)));
  for (const fam of families) {
    const groups = new Map<string, ProgramView[]>();
    for (const v of views) if (v.pending[fam] != null) groups.set(v.pending[fam], [...(groups.get(v.pending[fam]) || []), v]);
    const base = cat.blocks.find((b) => b.key === fam);
    for (const [text, vs] of groups) {
      const suffix = groups.size > 1 || vs.length < views.length ? `-${vs.map((v) => v.key.split('-')[0]).join('-')}` : '';
      const key = `${fam}@${DELTAS_AS_OF}${suffix}`;
      const ids = changes.filter((c) => vs.some((v) => v.key === c.program) && String(c.location).split('; ').includes(`block:${fam}`)).map((c) => c.delta_id);
      const reconstructed = /^shared\.H[1235678]$/.test(fam);
      const blockRec: Rec = base ? { ...base, meta: { ...(base.meta as Rec) } } : {
        key: fam, type: 'shared_section', title: 'H8. Wording on screen', summary: 'Questions read aloud say "you"; instructions to the worker say "she"; "Who decides" questions use the same answers everywhere.',
        used_by: [], program: '', order: 8, meta: { code: 'H8', title: 'Wording on screen', included_in: '', settings_text: '', ace_items: '' } };
      cat.blocks.push({ ...blockRec, key, body: text, revision_of: fam, status: reconstructed ? RECONSTRUCTED : 'revised',
        source: `${[...new Set(ids)].join(', ')} (source/sophie-latest)${reconstructed ? '; the 22 Nov library tab text was never readable, so this is rebuilt from her email wording' : ''}` });
      for (const v of vs) (cat.programs.find((p) => p.key === v.key)!.block_revisions as Rec)[fam] = key;
      if (reconstructed) for (const c of changes) if (vs.some((v) => v.key === c.program) && String(c.location).split('; ').includes(`block:${fam}`)) c.result = 'reconstructed';
    }
  }
  // program-specific scripts rewritten with reconstructed content keep that status
  for (const b of cat.blocks) if (b.type === 'script' && b.program && /end-of-form/.test(String(b.source))) b.status = RECONSTRUCTED;
  for (const b of cat.blocks) if (b.type === 'script' && b.program && changes.some((c) => c.result === 'reconstructed' && c.program === b.program && c.location === `script:${(b.meta as Rec).script_key}`)) b.status = RECONSTRUCTED;
  return changes;
}

function locFromLabel(label: string): Loc {
  const [kind, ...rest] = label.split(':');
  if (kind === 'option') return opt(rest.slice(0, -1).join(':'), rest[rest.length - 1]);
  if (kind === 'doc') return { kind: 'doc', key: rest.join(':') };
  if (kind === 'block') return blk(rest.join(':'));
  if (kind === 'script') return { kind: 'script', script: rest.join(':') };
  return { kind: 'criterion', number: Number(rest[0]) };
}

function main() {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  import('./povgrad-import.js').then(({ runImport }) => {
    const { cat } = runImport();
    const ch = cat.program_changes;
    for (const spec of LATEST) {
      const mine = ch.filter((c) => c.program === spec.key);
      const n = (r: string) => mine.filter((c) => c.result === r).length;
      console.log(`${spec.key}: ${mine.length} deltas; applied ${n('applied')}, reconstructed ${n('reconstructed')}, skipped ${n('skipped')}`);
      for (const c of mine.filter((x) => x.result === 'skipped')) console.log(`   skipped ${c.delta_id}: ${c.reason}`);
    }
    console.log('reconstructed blocks:', cat.blocks.filter((b) => b.status === RECONSTRUCTED).map((b) => b.key).join(', '));
  });
}

if (isMain(import.meta.url)) main();
