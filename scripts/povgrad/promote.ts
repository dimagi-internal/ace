/**
 * The library's RULES: what a program started from scratch gets without rows of its own.
 *
 * Every program-scoped row the latest programs (Smallholder Seasonal v0.7, Kaduna-adjacent v0.5) carry is
 * either the same in both (it becomes a library rule for everyone) or keyed to something a program chooses:
 * a variant (a lesson is "included because the program uses" one; a script is used in a form; criteria
 * belong to a graduation option) or the program's focus (the walk's `focus` choice: farming reads
 * Smallholder's wording, trades and services Kaduna's, where the two genuinely differ). `promoteRules`
 * writes those as `library_rules` records; the generator (`pgResolve`) applies them to a program that is
 * not an imported original and has no rows of its own. Nothing here is invented: every rule's text is a
 * latest program's own row, with "since v0.6/v0.4" (lineage a new program does not have) reworded as
 * "Sophie's 10 Dec change, not yet confirmed by her".
 *
 * It also renames the components to Sophie's 15 Dec module list (keys unchanged; the PDD keeps the
 * imported module names in `pdd_name`) and adds the two modules of that list the library can honestly
 * back with content it already has: Escalation and referral (shared section H7, the lesson "When
 * something is wrong") and Learn (Standard S11 and the Learn lessons). Neither prints a PDD module.
 */
import type { Lib, Rec } from './lib.js';

/** Sophie's 15 Dec module list (her 20 tiles), by component key; the rest keep the PDD's name. */
export const DISPLAY_NAMES: Record<string, string> = {
  sessions: 'Group sessions',
  coaching: 'Individual coaching',
  monitoring: 'Livelihood check',
  outcomes: 'Outcome surveys',
  'asset-transfer': 'Productive asset transfer',
};

/** The program family whose wording each focus reads, newest first (scripts resolve along it). */
export const FAMILIES: Record<string, { latest: string; base: string; name: string }> = {
  farming: { latest: 'smallholder-seasonal-v07', base: 'smallholder-seasonal', name: 'Smallholder Seasonal' },
  'trades-and-services': { latest: 'kaduna-adjacent-v05', base: 'kaduna-adjacent', name: 'Kaduna-adjacent' },
};
const FOCUS_CHOICE = 'community-entry.walk#0/focus';

export const DATED_STATUS = 'Sophie\'s 10 Dec change — not yet confirmed by her';

/** "**Changed since v0.6 [id]:**" → "**Changed in Sophie's 10 Dec changes, not yet confirmed by her [id]:**". */
export function unlineage(text: string): string {
  return String(text).replace(/\*\*(Changed|Added|Removed) since v0\.\d+ \[/g, '**$1 in Sophie\'s 10 Dec changes, not yet confirmed by her [');
}
const dated = (text: string) => (/\*\*(Changed|Added|Removed) in Sophie's 10 Dec changes/.test(text) || /~~/.test(text) ? DATED_STATUS : 'library');

/** The generic module texts a program's documents generate rather than copy (see generator `pgResolve`). */
const GENERATED_TEXT = /^(pdd\.(header|learn|title|modules|scripts)|scripts\.order|common\.(title|front|standards_intro|shared_intro)|learn\.)/;

export function promoteRules(cat: Lib): Rec[] {
  const rules: Rec[] = [];
  const add = (r: Rec) => rules.push({
    key: '', kind: '', when: [], match: 'any', focus: '', order: 0, role: '', target: '', label: '', text: '', extra: {},
    status: 'library', source: '', ...r,
  });
  const pcOf = (p: string) => Object.fromEntries((cat.program_components || []).filter((r) => r.program === p).map((r) => [String(r.component), r]));
  const fam = Object.entries(FAMILIES).map(([focus, f]) => ({ focus, ...f, pcs: pcOf(f.latest) }));
  const usesVariant = (f: (typeof fam)[number], v: string) => Object.values(f.pcs).some((pc) => pc.enabled && pc.variant === v);
  const variantOfKey = (key: string) => (key.match(/^option:([^:]+):/) || [])[1] || '';
  const rows = (c: string, p: string) => (cat[c] || []).filter((r) => r.program === p);

  // A value both programs share is the library's; where they differ (or only one has its own, and the
  // other also uses that variant), each focus keeps its own.
  const split = (kind: string, key: string, variant: string, get: (f: (typeof fam)[number]) => string | null, base: Rec) => {
    const vals = fam.map((f) => ({ f, v: get(f) }));
    const users = vals.filter((x) => !variant || usesVariant(x.f, variant));
    const own = users.filter((x) => x.v != null && x.v !== '');
    if (!own.length) return;
    const same = own.length === users.length && own.every((x) => x.v === own[0].v);
    if (same || users.length === 1) { add({ ...base, kind, key: `${kind}:${key}`, text: unlineage(String(own[0].v)), status: dated(String(own[0].v)), source: `${own.map((x) => x.f.latest).join(', ')}` }); return; }
    for (const x of own) add({ ...base, kind, key: `${kind}:${key}@${x.f.focus}`, focus: x.f.focus, text: unlineage(String(x.v)), status: dated(String(x.v)), source: x.f.latest });
  };

  // ---- families and curricula --------------------------------------------------------------------
  for (const f of fam) {
    const p = (cat.programs || []).find((x) => x.key === f.latest) || {};
    add({ kind: 'family', key: `family:${f.focus}`, focus: f.focus, target: f.latest, label: f.name, extra: { programs: [f.latest, f.base] },
      source: `The walk's focus choice (${FOCUS_CHOICE}) picks the wording ${f.name} uses where the two programs differ.` });
    add({ kind: 'curriculum', key: `curriculum:${f.focus}`, focus: f.focus, when: ['sessions.group', 'coaching.home-visit'], target: String(p.curriculum || f.base),
      label: String(p.curriculum_title || ''), source: `${f.latest} (its curriculum and title)` });
  }

  // ---- Standards, shared sections and lessons: the 10 Dec revisions are the current wording ------------
  const revs = (f: (typeof fam)[number]) => ((cat.programs || []).find((x) => x.key === f.latest)?.block_revisions || {}) as Record<string, string>;
  const families = [...new Set(fam.flatMap((f) => Object.keys(revs(f))))].sort();
  for (const b of families) split('block', b, '', (f) => revs(f)[b] || null, { target: b, label: `Current wording of ${b}` });
  for (const r of rules.filter((x) => x.kind === 'block')) { r.status = 'library'; r.target = String(r.key).replace(/^block:/, '').replace(/@.*$/, ''); }

  // ---- variant wording (option sections), module intros, module-table labels, document texts -------------
  const overrideKeys = [...new Set(fam.flatMap((f) => rows('program_overrides', f.latest).map((r) => String(r.key))))].sort();
  for (const k of overrideKeys) {
    if (GENERATED_TEXT.test(k)) continue;
    const v = variantOfKey(k);
    const get = (f: (typeof fam)[number]) => {
      const t = rows('program_overrides', f.latest).find((r) => r.key === k);
      if (!t) return null;
      // the comparison with a prior build is lineage: a new program gets it only when it names one
      if (k === 'pdd.instructions') return String(t.text).replace(/^Before building, compare [^\n]*$/m, '{{compare}}');
      return String(t.text);
    };
    split('wording', k, v, get, { target: k, when: v ? [v] : [], label: k });
  }
  for (const comp of cat.components || []) {
    const ck = String(comp.key);
    const variants = [...new Set(fam.map((f) => f.pcs[ck]).filter((pc) => pc && pc.enabled).map((pc) => String(pc!.variant)))];
    for (const v of variants) {
      split('intro', v, v, (f) => (f.pcs[ck]?.variant === v ? String(f.pcs[ck]?.intro || '') || null : null), { target: v, when: [v] });
      for (const f of fam) {
        const pc = f.pcs[ck];
        if (!pc || pc.variant !== v || !pc.table_label) continue;
        const hh = f.pcs['household-id'];
        add({ kind: 'table_label', key: `table_label:${v}@${hh?.variant}`, when: [v, String(hh?.variant || '')], match: 'all', target: v,
          text: String(pc.table_label), source: f.latest });
      }
    }
  }

  // ---- Learn lessons: one rule per lesson, keyed to the variants it is included for ------------------
  const variants = cat.variants || [];
  const byName = (part: string) => variants.filter((v) => String(v.name).toLowerCase().startsWith(part.trim().toLowerCase())).map((v) => String(v.key));
  const whenFor = (because: string): string[] => {
    if (/^Always/i.test(because)) return [];
    if (/^Any coaching option/i.test(because)) return variants.filter((v) => v.component === 'coaching').map((v) => String(v.key));
    if (/^Either graduation option/i.test(because)) return variants.filter((v) => v.component === 'graduation').map((v) => String(v.key));
    const out = because.split(';').flatMap(byName);
    if (!out.length) throw new Error(`lesson rule: "${because}" names no variant`);
    return out;
  };
  for (const role of ['coach', 'enum']) {
    const seqs = fam.map((f) => rows('program_lessons', f.latest).filter((l) => l.role === role).sort((a, b) => Number(a.order) - Number(b.order)));
    // one order for both programs (they never disagree): each lesson after everything before it in either
    const ids = [...new Set(seqs.flat().map((l) => String(l.lesson)))];
    const before: Record<string, Set<string>> = Object.fromEntries(ids.map((i) => [i, new Set<string>()]));
    for (const s of seqs) s.forEach((l, i) => { for (const p of s.slice(0, i)) before[String(l.lesson)].add(String(p.lesson)); });
    const pos = (id: string) => seqs.map((s) => s.findIndex((l) => l.lesson === id)).filter((i) => i >= 0).reduce((a, b, _, arr) => a + b / arr.length, 0);
    const order: string[] = [];
    while (order.length < ids.length) {
      const ready = ids.filter((i) => !order.includes(i) && [...before[i]].every((p) => order.includes(p))).sort((a, b) => pos(a) - pos(b));
      if (!ready.length) throw new Error(`lesson rule: the ${role} lesson orders conflict`);
      order.push(ready[0]);
    }
    order.forEach((id, n) => {
      const l = seqs.flat().find((x) => x.lesson === id)!;
      add({ kind: 'lesson', key: `lesson:${id}`, role, order: n + 1, target: id, label: String(l.title), text: String(l.included_because),
        when: whenFor(String(l.included_because)), source: [...new Set(fam.filter((f, k) => seqs[k].some((x) => x.lesson === id)).map((f) => f.latest))].join(', ') });
    });
  }

  // ---- scripts and texts Dimagi writes (PDD section 2): keyed to the form (variant) they are used in --------
  for (const f of fam) {
    const modules = (cat.components || []).filter((c) => c.code).sort((a, b) => Number(a.library_order) - Number(b.library_order))
      .filter((c) => f.pcs[String(c.key)]?.enabled && f.pcs[String(c.key)]?.variant);
    const tok = (s: string) => s.replace(/\b3\.(\d+)\b/g, (m, n) => { const c = modules[Number(n) - 1]; return c ? `{{sec:${c.key}}}` : m; });
    const order = JSON.parse(String(rows('program_overrides', f.latest).find((r) => r.key === 'scripts.order')?.text || '[]')) as string[];
    for (const u of rows('script_uses', f.latest).sort((a, b) => Number(a.order) - Number(b.order))) {
      const usedIn = tok(String(u.used_in));
      const first = (usedIn.match(/\{\{sec:([a-z-]+)\}\}/) || [])[1];
      add({ kind: 'script_use', key: `script_use:${f.focus}:${u.order}`, focus: f.focus, order: Number(u.order), target: String(u.script || ''),
        label: String(u.label), text: tok(unlineage(String(u.status))),
        // eligibility is asked inside the household survey (area enumeration) or at an eligibility visit (registry)
        when: first ? [String(f.pcs[first].variant), ...(first === 'eligibility' ? [String(f.pcs['household-id'].variant)] : [])] : [],
        match: first === 'eligibility' ? 'all' : 'any',
        extra: { used_in: usedIn, text_order: u.script ? order.indexOf(String(u.script)) + 1 : 0 }, source: f.latest });
    }
  }

  // ---- graduation criteria: the graduation option's list --------------------------------------------
  for (const f of fam) {
    const grad = f.pcs.graduation;
    if (!grad?.enabled) continue;
    for (const c of rows('criteria', f.latest).sort((a, b) => Number(a.number) - Number(b.number))) {
      add({ kind: 'criterion', key: `criterion:${grad.variant}:${c.number}`, when: [String(grad.variant)], order: Number(c.number), target: String(c.number),
        label: unlineage(String(c.criterion)), text: unlineage(String(c.question)), status: dated(`${c.criterion} ${c.question} ${c.evidence}`),
        extra: { evidence: unlineage(String(c.evidence)), required: !!c.required, alone_only: !!c.alone_only }, source: f.latest });
    }
  }

  // ---- section 5 specifics: the program's display names, else the family's wording (placeholders) -------
  const FROM_PROGRAM: Record<string, string> = { 'Coach role display name': '{{coach}}', 'Savings group display name': '{{group}}', 'Curriculum doc': '{{curriculum_title}}' };
  for (const f of fam) {
    for (const s of rows('specifics', f.latest).sort((a, b) => Number(a.order) - Number(b.order))) {
      const item = String(s.item);
      const text = FROM_PROGRAM[item] || unlineage(String(s.value));
      add({ kind: 'specific', key: `specific:${f.focus}:${s.order}`, focus: f.focus, order: Number(s.order), target: item, label: item, text,
        status: FROM_PROGRAM[item] ? 'from the program' : dated(String(s.value)), source: f.latest });
    }
  }
  rules.forEach((r, i) => { if (!r.order) r.order = i + 1; });
  return rules;
}

/** Sophie's 15 Dec names, the PDD's names kept, and the two modules of her list the library can back. */
export function promoteComponents(cat: Lib): void {
  for (const c of cat.components || []) {
    c.pdd_name = c.name;
    if (DISPLAY_NAMES[String(c.key)]) c.name = DISPLAY_NAMES[String(c.key)];
  }
  const sup = (cat.components || []).find((c) => c.key === 'supervision');
  const max = Math.max(...(cat.components || []).map((c) => Number(c.library_order) || 0));
  const always = 'Always on: it prints no module of its own in the design doc; what it covers is already in every program\'s build.';
  cat.components.push({
    key: 'escalation', code: '', name: 'Escalation and referral', pdd_name: '', phase: 'oversee', order: 0, library_order: max - 0.5, icon: 'triangle-alert',
    purpose: 'Raise a concern, refer her to help, or flag a possible exit, at any visit.',
    description: 'Every visit form carries the concern and referral section (shared section H7): the worker records a concern, refers the woman to a service from the local services list, or flags a possible exit, and the coach follows it up. Coaches learn it in "When something is wrong".',
    required: true, required_confirmed: true,
    required_basis: `${always} Shared section H7 (Concern and referral) is in every visit form, and the coach lesson "When something is wrong" is always included.`,
    intro: '',
  });
  cat.components.push({
    key: 'learn', code: '', name: 'Learn', pdd_name: '', phase: 'oversee', order: 3, library_order: max + 1, icon: 'graduation-cap',
    purpose: 'Teach each role its work before it starts, with an assessment to pass.',
    description: 'Each role has a Learn app: the program\'s own first lesson, "Using the app", the lessons for the options the program uses, in the order the work happens, and pay last. Dimagi writes the lesson text and ACE loads it as written (Standard S11).',
    required: true, required_confirmed: true,
    required_basis: `${always} Standard S11: every role learns its work in a Learn app; the lessons follow from the options the program uses.`,
    intro: '',
  });
  const lessons = (cat.blocks || []).filter((b) => b.type === 'lesson' && !b.revision_of && !b.program).map((b) => String((b.meta as Rec).lesson_id));
  cat.variants.push({
    key: 'escalation.concern-referral', component: 'escalation', name: 'Concern and referral at every visit', order: 1,
    when_to_choose: 'Every program: it is part of every visit form.', summary: 'Shared section H7 in every visit form, and the coach lesson "When something is wrong".',
    adds: { forms: [], roles: ['coach'], payments: [], lessons: ['coach.something-wrong'] }, sections: [], id_note: '', not_used_label: '',
    status: 'covered by shared section H7 (no module of its own in the PDD)',
  });
  cat.variants.push({
    key: 'learn.lessons', component: 'learn', name: 'Learn lessons for each role (S11)', order: 1,
    when_to_choose: 'Every program: each role learns its work before it starts.', summary: 'The lessons each role takes, in order, chosen by the options the program uses.',
    adds: { forms: [], roles: [], payments: [], lessons: lessons.filter((l) => /(using-the-app|consent-privacy|checked-paid)$/.test(l)) }, sections: [], id_note: '', not_used_label: '',
    status: 'covered by Standard S11 and the Learn lessons (no module of its own in the PDD)',
  });
}
