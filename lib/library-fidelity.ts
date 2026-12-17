/**
 * Library fidelity: does what ACE built match what was picked in the PovGrad content library?
 *
 * A run whose inputs carry a library `program.json` (`format: povgrad-program/…`, written by
 * `apps/povgrad-library/src/generator.js` `buildProgramJson`) states, per component, whether it is
 * on, which option (variant) it uses and every typed choice; plus its graduation criteria, its
 * Learn lessons, its curriculum, the display names and the Standards. This module turns that into
 * a flat list of EXPECTATIONS and checks a built artifact against them:
 *
 *   - `checkPddFidelity`  the library inputs vs the PDD Phase 1 produced;
 *   - `checkAppFidelity`  the library inputs vs the apps Phase 3 built (a normalised snapshot of
 *                          the Nova / HQ app plus the payment units).
 *
 * Everything here is deterministic (no clock, no network, no model). A finding the text alone
 * cannot settle carries `judge: true`; `library-fidelity-eval` reads those with an LLM. The
 * skills `library-fidelity-qa` and `library-fidelity-eval` are the callers.
 *
 * Statuses (one per expectation):
 *   carried     the built artifact states the library's value
 *   delegated   the built artifact does not restate it but names the library section that
 *               governs it and says the library wins (a pointer PDD); faithful by reference
 *   missing     neither stated nor delegated
 *   conflict    the built artifact states something about the same subject that does not match
 *               (a candidate; the eval confirms or clears it)
 *   leaked      something the library marks not used shows up as built
 *   pending     the part of the build this needs does not exist yet (e.g. Phase 3 still running)
 */

export const LIBRARY_PROGRAM_FORMAT_PREFIX = 'povgrad-program/';
export const LIBRARY_SOURCE = 'povgrad-library';

// ---- The input: program.json (generator.js buildProgramJson) ----------------------------------------

export interface LibraryChoice {
  key: string;
  label: string;
  kind: string;
  unit?: string;
  value: unknown;
  text: string;
  set: boolean;
}
export interface LibraryVariantAdds {
  forms?: string[];
  roles?: string[];
  payments?: string[];
  lessons?: string[];
}
export interface LibraryComponent {
  key: string;
  name: string;
  phase?: string;
  enabled: boolean;
  variant: { key: string; name: string; adds?: LibraryVariantAdds } | null;
  choices: LibraryChoice[];
  /** Added in library 2.3.0: the component's other options, which the program does not use. */
  options_not_used?: Array<{ key: string; name: string; forms?: string[] }>;
  /** Added in library 2.4.0: false for a module with no PDD module of its own (Escalation and referral, Learn). */
  pdd_module?: boolean;
}
export interface LibraryProgramJson {
  format: string;
  source?: string;
  library_version?: string;
  program: {
    key: string;
    name: string;
    version?: string;
    coach_role?: string;
    savings_group_name?: string;
    block_revisions?: Record<string, string>;
  };
  components: LibraryComponent[];
  blocks?: string[];
  criteria?: Array<{ number: number; criterion: string; required?: boolean; alone_only?: boolean }>;
  undecided?: Array<{ kind: string; key: string; title: string }>;
  /** Added in library 2.3.0. */
  lessons?: Array<{ role: string; order: number; title: string; lesson?: string }>;
  curriculum?: { title: string; sessions: Array<{ kind: string; number: number; title: string }> };
  standards?: Array<{ code: string; title: string; locked: boolean; decided?: boolean }>;
  shared_sections?: Array<{ code: string; title: string }>;
  brace_words?: Array<{ word: string; source: string | null }>;
}

/** True for a library program.json (the detector `library-fidelity-qa` runs on a run's inputs). */
export function isLibraryProgramJson(x: unknown): x is LibraryProgramJson {
  if (!x || typeof x !== 'object') return false;
  const o = x as Record<string, unknown>;
  const fmt = typeof o.format === 'string' ? o.format : '';
  return (fmt.startsWith(LIBRARY_PROGRAM_FORMAT_PREFIX) || o.source === LIBRARY_SOURCE) && Array.isArray(o.components);
}

/** The companion documents of the same start-run pack (each optional; more of them, more checks). */
export interface LibraryDocs {
  /** The library-generated PDD (kind `pdd`). */
  pdd?: string;
  /** The library curriculum (kind `curriculum`). */
  curriculum?: string;
  /** The common build document (kind `common`). */
  common?: string;
}

// ---- Text normalisation ------------------------------------------------------------------------------

const STOP = new Set(
  ('a an and are as at be by for from her his in into is it its of on or per she the their this to was ' +
    'with your you our we when what who how which one each every any all no not').split(' '),
);

/** Lower-case, numbers without thousands separators, punctuation and markdown to spaces. */
export function norm(s: string): string {
  return ` ${String(s ?? '')
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/(\d),(\d{3})\b/g, '$1$2')
    .replace(/(\d),(\d{3})\b/g, '$1$2')
    .replace(/₦/g, ' ')
    .replace(/[^a-z0-9.]+/g, ' ')
    .replace(/\.(?!\d)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()} `;
}

/** Significant words: no stopwords, no 1-letter words. */
export function sigWords(s: string): string[] {
  return norm(s)
    .trim()
    .split(' ')
    .filter((w) => w.length > 1 && !STOP.has(w));
}

/** A crude stem: the first five letters of a long word ("extended" and "extension" agree). */
function stem(w: string): string {
  return w.length >= 6 ? w.slice(0, 5) : w.replace(/s$/, '');
}

/** Words too common in a graduation PDD to tie a number to one component. */
const GENERIC = new Set(['visit', 'visits', 'form', 'forms', 'record', 'records', 'option', 'program', 'support', 'within', 'due', 'days', 'month', 'months']);
function specific(s: string): string {
  return sigWords(s).filter((w) => !GENERIC.has(w)).join(' ');
}

/** True when every significant word of `phrase` (stemmed) appears in `text`. */
export function containsAllWords(text: string, phrase: string): boolean {
  const have = new Set(sigWords(text).map(stem));
  const want = sigWords(phrase).map(stem);
  return want.length > 0 && want.every((w) => have.has(w));
}

/** Share of `phrase`'s significant words present in `text`. */
export function wordCoverage(text: string, phrase: string): number {
  const have = new Set(sigWords(text).map(stem));
  const want = [...new Set(sigWords(phrase).map(stem))];
  if (!want.length) return 0;
  return want.filter((w) => have.has(w)).length / want.length;
}

/** Two names for the same thing: one contains the other's words, or they overlap ≥ 0.6 (Jaccard). */
export function sameName(a: string, b: string): boolean {
  const A = [...new Set(sigWords(a).map(stem))];
  const B = [...new Set(sigWords(b).map(stem))];
  if (!A.length || !B.length) return false;
  const inter = A.filter((w) => B.includes(w)).length;
  if (inter === A.length || inter === B.length) return true;
  return inter / new Set([...A, ...B]).size >= 0.6;
}

/**
 * The matching units of a document: table cells and sentences, never whole paragraphs, so a
 * phrase's words must sit together to count as stated.
 */
export function units(doc: string): string[] {
  const out: string[] = [];
  for (const raw of String(doc ?? '').split(/\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const cells = line.startsWith('|') ? line.split(/(?<!\\)\|/).map((c) => c.trim()).filter(Boolean) : [line];
    for (const cell of cells) {
      for (const s of cell.split(/(?<=[.;:!?])\s+(?=[A-Z0-9(*"“])|;\s+/)) {
        const t = s.trim();
        if (t && !/^-+$/.test(t)) out.push(t);
      }
    }
  }
  return out;
}

function numbersIn(line: string): number[] {
  return (norm(line).match(/ \d+(?:\.\d+)? /g) ?? []).map((n) => Number(n.trim()));
}

// ---- Parsing the library documents --------------------------------------------------------------------

/** The PDD's "Options not used: A, B, C." sentence (generatePdd § 3). */
export function parseOptionsNotUsed(libraryPdd: string): string[] {
  const m = String(libraryPdd ?? '').match(/Options not used: ([^\n]+?)\.(?:\s|$)/);
  if (!m) return [];
  return m[1]
    .split(/,\s*/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** The PDD § 4.1 / § 4.2 lesson tables: [{role, order, title}]. */
export function parseLessonTables(libraryPdd: string): Array<{ role: string; order: number; title: string }> {
  const out: Array<{ role: string; order: number; title: string }> = [];
  let role: string | null = null;
  for (const l of String(libraryPdd ?? '').split('\n')) {
    if (/^###\s+4\.1\b/.test(l)) role = 'coach';
    else if (/^###\s+4\.2\b/.test(l)) role = 'enum';
    else if (/^#{1,3}\s/.test(l)) role = null;
    else if (role) {
      const cells = l.split('|').map((c) => c.trim());
      if (cells.length > 3 && /^\d+$/.test(cells[1])) out.push({ role, order: Number(cells[1]), title: cells[2] });
    }
  }
  return out;
}

/** The curriculum's session headings: "### Session N. Title" / "### Financial education N. Title". */
export function parseCurriculum(curriculum: string): { title: string; sessions: Array<{ kind: string; number: number; title: string }> } {
  const doc = String(curriculum ?? '');
  const title = (doc.match(/^#\s+(.+)$/m) || [])[1] || '';
  const sessions: Array<{ kind: string; number: number; title: string }> = [];
  for (const m of doc.matchAll(/^###\s+(Session|Financial education)\s+(\d+)\.\s+(.+)$/gm)) {
    sessions.push({ kind: m[1] === 'Session' ? 'core' : 'financial-education', number: Number(m[2]), title: m[3].trim() });
  }
  return { title, sessions };
}

/** The common build document's Standards and shared sections ("### S1. Title", "### H1. Title"). */
export function parseCommonCodes(common: string): { standards: Array<{ code: string; title: string }>; shared: Array<{ code: string; title: string }> } {
  const standards: Array<{ code: string; title: string }> = [];
  const shared: Array<{ code: string; title: string }> = [];
  for (const m of String(common ?? '').matchAll(/^###\s+([SH])(\d+)\.\s+(.+)$/gm)) {
    (m[1] === 'S' ? standards : shared).push({ code: `${m[1]}${m[2]}`, title: m[3].trim() });
  }
  return { standards, shared };
}

/**
 * Wording the library struck out (`~~…~~`, the latest programs' "Changed/Removed since" deltas),
 * with or without the generator's `[Removed: …]` frame. A build must not carry it as live.
 */
export function parseStruck(libraryPdd: string): string[] {
  const out: string[] = [];
  for (const m of String(libraryPdd ?? '').matchAll(/~~([^~\n]+?)~~/g)) {
    const t = m[1].trim();
    if (sigWords(t).length >= 4) out.push(t);
  }
  return [...new Set(out)];
}

/** Every `{word}` (single braces) the library documents leave for the build to fill. */
export function parseBraceWords(...docs: Array<string | undefined>): string[] {
  const seen = new Set<string>();
  for (const d of docs) {
    for (const m of String(d ?? '').matchAll(/(?<!\{)\{([a-z][a-z \-]{1,40})\}(?!\})/g)) {
      if (m[1] !== 'braces') seen.add(m[1]);
    }
  }
  return [...seen].sort();
}

// ---- Expectations ------------------------------------------------------------------------------------------

export type FidelityCategory =
  | 'module_option'
  | 'option_not_used'
  | 'struck_absent'
  | 'setting_value'
  | 'placeholder_kept'
  | 'setting_unset'
  | 'criterion'
  | 'graduation_rule'
  | 'display_name'
  | 'learn_lesson'
  | 'curriculum'
  | 'standard'
  | 'shared_section'
  | 'script_token'
  | 'form'
  | 'payment_unit';

export interface Expectation {
  id: string;
  category: FidelityCategory;
  /** The component it belongs to, when it belongs to one. */
  component?: string;
  /** What the library says, in words a reviewer reads. */
  expected: string;
  /** Machine detail for the matcher. */
  match: {
    /** Each phrase must be carried (all significant words in one line). Any ONE phrase suffices. */
    phrases?: string[];
    /** For numbers: the values that must appear on a line about the subject. */
    numbers?: number[];
    /** Words that put a line "about the subject". */
    subject?: string;
    /** Words of the component or option: a number on a line about a generic subject ("Due within")
     *  counts only when the line also names the component or option. */
    context?: string;
    /** Words that, on the same line, mark a not-used mention as negated. */
    absentOk?: boolean;
  };
  /** Pointers that delegate this expectation (a variant key, a section ref). */
  delegate?: string[];
  /** True when a miss or a conflict needs an LLM to read the wording. */
  judge: boolean;
  /** Where in the library inputs this came from. */
  source: string;
}

function choiceNumbers(ch: LibraryChoice): number[] | null {
  const v = ch.value as unknown;
  if (typeof v === 'number') return [v];
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    const o = v as Record<string, unknown>;
    const nums = ['min', 'max', 'amount'].map((k) => o[k]).filter((n): n is number => typeof n === 'number');
    return nums.length ? nums : null;
  }
  return null;
}

/** The first clause of a choice's printed words (before `;`, `(` or ` — `). */
function firstClause(text: string): string {
  return String(text ?? '')
    .split(/;|\(| — |\[/)[0]
    .trim();
}

const TRIVIAL_TEXT = /^(on|off|yes|no|none|shown|allowed|two|participant|the coach)$/i;

/**
 * Everything the library inputs state that a faithful build must carry.
 * `docs.pdd` adds the not-used options and the lesson tables (when program.json lacks them),
 * `docs.curriculum` the session titles, `docs.common` the Standards and shared sections.
 */
export function libraryExpectations(pj: LibraryProgramJson, docs: LibraryDocs = {}): Expectation[] {
  const out: Expectation[] = [];
  const pjSrc = `program.json ${pj.program.key} (library ${pj.library_version || '?'})`;

  // Components: the option chosen, each set choice, each placeholder, each setting left unset.
  for (const c of pj.components) {
    if (!c.enabled || !c.variant) continue;
    // a module with no PDD module of its own (library 2.4.0) is covered by the shared sections and lessons it names
    if (c.pdd_module === false) continue;
    const v = c.variant;
    out.push({
      id: `module:${c.key}`,
      category: 'module_option',
      component: c.key,
      expected: `${c.name}: option "${v.name}" (${v.key})`,
      match: { phrases: [v.key, v.name] },
      judge: true,
      source: `${pjSrc} components[${c.key}].variant`,
    });
    for (const ch of c.choices) {
      if (!ch.set) {
        // The library has no value for it and says "ACE: flag it; do not fill it in" (ace#3720).
        out.push({
          id: `unset:${ch.key}`,
          category: 'setting_unset',
          component: c.key,
          expected: `${c.name} / ${ch.label}: not set in the library; the build flags it and does not fill it in`,
          match: { subject: ch.label },
          delegate: [v.key],
          judge: true,
          source: `${pjSrc} ${ch.key} (set: false)`,
        });
        continue;
      }
      const placeholder = /placeholder/i.test(ch.text) || (ch.value == null && /to be set|set before launch/i.test(ch.text));
      if (placeholder) {
        out.push({
          id: `placeholder:${ch.key}`,
          category: 'placeholder_kept',
          component: c.key,
          expected: `${c.name} / ${ch.label}: a placeholder; the build flags it and does not fill it in`,
          match: { subject: ch.label, phrases: [`${ch.label} placeholder`] },
          delegate: [v.key],
          judge: true,
          source: `${pjSrc} ${ch.key}`,
        });
        continue;
      }
      const nums = choiceNumbers(ch);
      if (nums) {
        out.push({
          id: `setting:${ch.key}`,
          category: 'setting_value',
          component: c.key,
          expected: `${c.name} / ${ch.label}: ${ch.text || nums.join(' to ')}`,
          match: { numbers: nums, subject: `${ch.label} ${ch.unit ?? ''}`, context: `${c.name} ${v.name}` },
          delegate: [v.key],
          judge: true,
          source: `${pjSrc} ${ch.key}`,
        });
        continue;
      }
      const clause = firstClause(ch.text);
      if (!clause || TRIVIAL_TEXT.test(clause) || sigWords(clause).length < 1) {
        // A bare on/off/none: only a reader can tell where the build states it.
        out.push({
          id: `setting:${ch.key}`,
          category: 'setting_value',
          component: c.key,
          expected: `${c.name} / ${ch.label}: ${ch.text}`,
          match: { phrases: [`${ch.label} ${clause}`] },
          delegate: [v.key],
          judge: true,
          source: `${pjSrc} ${ch.key}`,
        });
        continue;
      }
      out.push({
        id: `setting:${ch.key}`,
        category: 'setting_value',
        component: c.key,
        expected: `${c.name} / ${ch.label}: ${ch.text}`,
        match: { phrases: [clause] },
        delegate: [v.key],
        judge: true,
        source: `${pjSrc} ${ch.key}`,
      });
    }
  }

  // Options not used: from program.json when it says, else from the PDD's sentence.
  const notUsed = new Map<string, string>();
  for (const c of pj.components) {
    if (!c.enabled) notUsed.set(c.name, `${pjSrc} components[${c.key}].enabled=false`);
    for (const o of c.options_not_used ?? []) notUsed.set(o.name, `${pjSrc} components[${c.key}].options_not_used`);
  }
  for (const n of parseOptionsNotUsed(docs.pdd ?? '')) {
    if (![...notUsed.keys()].some((k) => sameName(k, n))) notUsed.set(n, 'library PDD § 3 "Options not used"');
  }
  for (const [name, source] of notUsed) {
    // "Registry import and its eligibility visit form": the option is "Registry import".
    const short = name.replace(/\s+and its .+$/, '');
    out.push({
      id: `not-used:${name}`,
      category: 'option_not_used',
      expected: `"${name}" is not used: it must not be built`,
      match: { phrases: short === name ? [name] : [short, name], absentOk: true },
      judge: true,
      source,
    });
  }

  // Struck wording: what the library removed must not come back as a live rule.
  for (const t of parseStruck(docs.pdd ?? '')) {
    out.push({
      id: `struck:${sigWords(t).slice(0, 6).join('-')}`,
      category: 'struck_absent',
      expected: `Removed in the library, so not built: "${t.length > 140 ? `${t.slice(0, 137)}...` : t}"`,
      match: { phrases: [t], absentOk: true },
      judge: true,
      source: 'library PDD (struck: ~~…~~)',
    });
  }

  // Graduation criteria and rule.
  for (const cr of pj.criteria ?? []) {
    const words = sigWords(cr.criterion.replace(/\{[^}]+\}|\(.*?\)/g, ' ')).slice(0, 5).join(' ');
    out.push({
      id: `criterion:${cr.number}`,
      category: 'criterion',
      component: 'graduation',
      expected: `Criterion ${cr.number}: ${cr.criterion}${cr.required ? ' (required)' : ''}${cr.alone_only ? ' (alone only)' : ''}`,
      match: { phrases: [words] },
      delegate: ['criteria[]', 'graduation.extension', 'graduation.fixed-point'],
      judge: true,
      source: `${pjSrc} criteria[${cr.number}]`,
    });
  }
  const crit = pj.criteria ?? [];
  if (crit.length) {
    out.push({
      id: 'criteria:count',
      category: 'graduation_rule',
      component: 'graduation',
      expected: `${crit.length} graduation criteria`,
      match: { numbers: [crit.length], subject: 'criteria' },
      judge: false,
      source: `${pjSrc} criteria[]`,
    });
  }

  // Display names.
  if (pj.program.coach_role) {
    out.push({
      id: 'display:coach',
      category: 'display_name',
      expected: `The coach role is shown as "${pj.program.coach_role}"`,
      match: { phrases: [pj.program.coach_role] },
      judge: false,
      source: `${pjSrc} program.coach_role`,
    });
  }
  if (pj.program.savings_group_name) {
    out.push({
      id: 'display:group',
      category: 'display_name',
      expected: `The savings group is shown as "${pj.program.savings_group_name}"`,
      match: { phrases: [pj.program.savings_group_name] },
      judge: false,
      source: `${pjSrc} program.savings_group_name`,
    });
  }

  // Learn lessons (program.json lessons[], else the PDD § 4 tables), in order per role.
  const lessons = pj.lessons?.length ? pj.lessons : parseLessonTables(docs.pdd ?? '');
  for (const l of lessons) {
    out.push({
      id: `lesson:${l.role}:${l.order}`,
      category: 'learn_lesson',
      expected: `${l.role === 'enum' ? 'Enumerator' : 'Coach'} Learn lesson ${l.order}: "${l.title}"`,
      match: { phrases: [l.title] },
      delegate: ['§ 4', 'learn lesson text'],
      judge: false,
      source: pj.lessons?.length ? `${pjSrc} lessons[]` : 'library PDD § 4',
    });
  }

  // Curriculum.
  const cur = pj.curriculum?.sessions?.length ? pj.curriculum : docs.curriculum ? parseCurriculum(docs.curriculum) : null;
  if (cur && cur.sessions.length) {
    const core = cur.sessions.filter((s) => s.kind === 'core');
    out.push({
      id: 'curriculum:title',
      category: 'curriculum',
      expected: `Curriculum "${cur.title}" (${core.length} core sessions${cur.sessions.length > core.length ? `, ${cur.sessions.length - core.length} other` : ''})`,
      match: { phrases: [cur.title, `sessions 1 to ${core.length}`] },
      judge: false,
      source: pj.curriculum?.sessions?.length ? `${pjSrc} curriculum` : 'library curriculum document',
    });
    for (const s of cur.sessions) {
      out.push({
        id: `curriculum:${s.kind}:${s.number}`,
        category: 'curriculum',
        expected: `${s.kind === 'core' ? 'Session' : 'Financial education'} ${s.number}: "${s.title}"`,
        match: { phrases: [s.title] },
        delegate: [cur.title],
        judge: false,
        source: pj.curriculum?.sessions?.length ? `${pjSrc} curriculum.sessions` : 'library curriculum document',
      });
    }
  }

  // Standards (all locked unless program.json says otherwise) and shared sections.
  const common = parseCommonCodes(docs.common ?? '');
  const standards = pj.standards?.length ? pj.standards : common.standards.map((s) => ({ ...s, locked: true }));
  const locked = standards.filter((s) => s.locked);
  if (locked.length) {
    const nums = locked.map((s) => Number(s.code.slice(1))).sort((a, b) => a - b);
    out.push({
      id: 'standards:locked',
      category: 'standard',
      expected: `Locked Standards ${locked.map((s) => s.code).join(', ')} apply to every form`,
      match: { phrases: [`S${nums[0]} to S${nums[nums.length - 1]}`, `standards S${nums[0]} S${nums[nums.length - 1]}`] },
      judge: true,
      source: pj.standards?.length ? `${pjSrc} standards[]` : 'common build document § 2',
    });
  }
  const shared = pj.shared_sections?.length ? pj.shared_sections : common.shared;
  if (shared.length) {
    const nums = shared.map((s) => Number(s.code.slice(1))).sort((a, b) => a - b);
    out.push({
      id: 'shared:range',
      category: 'shared_section',
      expected: `Shared sections H${nums[0]} to H${nums[nums.length - 1]} (${shared.map((s) => s.code).join(', ')})`,
      match: { phrases: [`H${nums[0]} to H${nums[nums.length - 1]}`] },
      judge: false,
      source: pj.shared_sections?.length ? `${pjSrc} shared_sections[]` : 'common build document § 3',
    });
  }

  // Script tokens: every {word} the library leaves to the Settings table.
  const braceWords = pj.brace_words?.length ? pj.brace_words.map((b) => b.word) : parseBraceWords(docs.pdd);
  for (const w of braceWords) {
    out.push({
      id: `token:${w}`,
      category: 'script_token',
      expected: `{${w}} is filled from the Settings table, or listed as still to set`,
      match: { phrases: [w] },
      delegate: ['scripts table', 'settings table', '§ 2.1'],
      judge: true,
      source: pj.brace_words?.length ? `${pjSrc} brace_words` : 'library PDD § 2.1 scripts',
    });
  }
  return out;
}

// ---- Checking a built document --------------------------------------------------------------------------

export type FidelityStatus = 'carried' | 'delegated' | 'missing' | 'conflict' | 'leaked' | 'pending';

export interface Finding {
  id: string;
  category: FidelityCategory;
  component?: string;
  expected: string;
  status: FidelityStatus;
  /** Lines of the built artifact that bear on it (at most 3). */
  evidence: string[];
  judge: boolean;
  source: string;
  note?: string;
}

/** Statements that make a PDD a pointer to the library: the library governs what it does not restate. */
const AUTHORITY = /(the library wins|library is authoritative|design source \(authoritative\)|read from the library section|come from there|machine-readable copy of the same settings)/i;
/**
 * Words that flag a setting as unset: the library's own "No … value in the library. ACE: flag it" (an imported
 * program) or "To decide" (a program made in the builder), or a build's "not set", "TBD", "to confirm".
 */
const UNSET_MARK = /(not set|unset|placeholder|\btbd\b|to be (set|confirmed|decided|agreed)|to (confirm|decide)\b|\bflag|no [^.|]{0,40}value|left blank|open question|not in the library)/i;
const NEGATION = /\b(not used|not built|no |none|never|not in|isn't|is not|are not|out of scope|excluded|dropped|removed|options not used|not part)\b/i;

function findLines(doc: string[], pred: (l: string) => boolean, max = 3): string[] {
  const hits: string[] = [];
  for (const l of doc) {
    if (pred(l)) {
      hits.push(l.length > 300 ? `${l.slice(0, 297)}...` : l);
      if (hits.length >= max) break;
    }
  }
  return hits;
}

/** The part of a long unit around where `phrase` starts, so the evidence shows the words that matched. */
function excerpt(line: string, phrase: string, width = 300): string {
  if (line.length <= width) return line;
  const first = sigWords(phrase).slice(0, 2).join(' ');
  const at = Math.max(line.toLowerCase().indexOf(first.split(' ')[0]), 0);
  const start = Math.max(0, at - 60);
  return `${start ? '...' : ''}${line.slice(start, start + width)}...`;
}

/**
 * The lines of a document that state one setting: a table row with a cell that is the label
 * (a label of three words or more may carry two more), or a line that opens with the label then `:`, `=` or a dash.
 * (a short value after it, or a flag). `rest` is what the line says besides the label.
 */
function settingStatements(lines: string[], label: string): Array<{ line: string; rest: string }> {
  const want = sigWords(label).map(stem);
  if (!want.length) return [];
  // A one- or two-word label ("Amount", "Group size") must be the whole cell; a longer one may carry a gloss.
  const slack = want.length >= 3 ? 2 : 0;
  const isLabel = (cell: string) => {
    const have = sigWords(cell).map(stem);
    return have.length <= want.length + slack && want.every((w) => have.includes(w));
  };
  const out: Array<{ line: string; rest: string }> = [];
  for (const line of lines) {
    if (line.startsWith('|')) {
      const cells = line.split(/(?<!\\)\|/).map((c) => c.trim()).filter(Boolean);
      const at = cells.findIndex(isLabel);
      if (at >= 0) out.push({ line, rest: cells.filter((_, i) => i !== at).join(' | ') });
      continue;
    }
    const bare = line.replace(/^[-*#>\s]*(\d+\.\s+)?/, '').replace(/\*\*|__/g, '');
    const m = bare.match(/^([^:=—–]{1,120}?)\s*(?::|=|—|–|\s-\s)\s*(.*)$/);
    // "Label: <a value>" or "Label: not set …"; "Readiness review: the graduation criteria in plain words, …" is a paragraph lead.
    if (m && isLabel(m[1]) && (sigWords(m[2]).length <= 10 || UNSET_MARK.test(m[2]))) out.push({ line, rest: m[2] });
  }
  return out;
}

/** Check one built document (the Phase 1 PDD) against the expectations. */
export function checkPddFidelity(expectations: Expectation[], builtPdd: string): Finding[] {
  const doc = units(builtPdd);
  const lines = String(builtPdd ?? '').split(/\n/).map((l) => l.trim()).filter(Boolean);
  const whole = norm(builtPdd);
  const authority = AUTHORITY.test(builtPdd);
  const delegated = (e: Expectation) =>
    authority && (e.delegate ?? []).some((d) => whole.includes(norm(d)) || builtPdd.includes(d));

  return expectations.map((e): Finding => {
    const base = { id: e.id, category: e.category, component: e.component, expected: e.expected, judge: e.judge, source: e.source };
    const m = e.match;

    if (e.category === 'option_not_used') {
      // Names match only as written (contiguous words): "registry import" must not match "registration … import".
      const hits = findLines(doc, (l) => (m.phrases ?? []).some((p) => norm(l).includes(norm(p))), 5);
      const unNegated = hits.filter((l) => !NEGATION.test(l));
      if (unNegated.length) return { ...base, status: 'leaked', evidence: unNegated.slice(0, 3), judge: true };
      return { ...base, status: 'carried', evidence: hits.slice(0, 3), note: hits.length ? 'named only as not used' : 'not mentioned' };
    }

    if (e.category === 'struck_absent') {
      const phrase = m.phrases?.[0] ?? '';
      const hits = doc
        .filter((l) => wordCoverage(l, phrase) >= 0.8 && sigWords(l).length <= sigWords(phrase).length * 3 + 12)
        .slice(0, 3)
        .map((l) => excerpt(l, phrase));
      const live = hits.filter((l) => !/~~|removed|struck|dropped|no longer|was cut/i.test(l));
      if (live.length) return { ...base, status: 'leaked', evidence: live, judge: true, note: 'the library struck this wording; the build states it as live' };
      return { ...base, status: 'carried', evidence: hits, note: hits.length ? 'mentioned only as removed' : 'not carried' };
    }

    if (m.numbers?.length) {
      const subject = m.subject ?? '';
      const ctx = m.context ?? '';
      const about = doc.filter(
        (l) => numbersIn(l).length && wordCoverage(l, subject) >= 0.5 && (!ctx || wordCoverage(l, subject) >= 0.99 || wordCoverage(l, specific(ctx)) > 0),
      );
      const match = about.filter((l) => m.numbers!.every((n) => numbersIn(l).includes(n)));
      if (match.length) return { ...base, status: 'carried', evidence: match.slice(0, 3) };
      // A line fully about the subject that states other numbers is a conflict candidate.
      // A range ("15 to 25") contradicts another range on a line about the same thing; a single
      // number only on a line that names the whole subject.
      const isRange = m.numbers.length === 2;
      const strict = about.filter((l) => (isRange ? /\d+\s*(to|-|–)\s*\d+/.test(l) : wordCoverage(l, subject) >= 0.99));
      if (strict.length) return { ...base, status: 'conflict', evidence: strict.slice(0, 3), judge: true, note: `expected ${m.numbers.join(' and ')}` };
      return { ...base, status: delegated(e) ? 'delegated' : 'missing', evidence: [] };
    }

    if (e.category === 'setting_unset') {
      // Only a statement OF the setting counts: a table row with the label as a cell, or a line that
      // opens with the label and a colon or dash. A label such as "Amount" or "Form" appears in
      // plenty of unrelated prose.
      const subject = m.subject ?? '';
      const stated = settingStatements(lines, subject);
      const filled = stated.filter((s) => !UNSET_MARK.test(s.rest) && numbersIn(s.rest).length);
      if (filled.length) return { ...base, status: 'conflict', evidence: filled.slice(0, 3).map((s) => s.line), judge: true, note: 'stated with a value; the library leaves it unset and says to flag it' };
      const flagged = stated.filter((s) => UNSET_MARK.test(s.rest));
      if (flagged.length) return { ...base, status: 'carried', evidence: flagged.slice(0, 3).map((s) => s.line) };
      if (stated.length) return { ...base, status: 'missing', evidence: stated.slice(0, 3).map((s) => s.line), judge: true, note: 'stated without being flagged as unset; the eval reads whether it fills a value in' };
      return { ...base, status: delegated(e) ? 'delegated' : 'missing', evidence: [] };
    }

    const phrases = m.phrases ?? [];
    const hits = findLines(doc, (l) => phrases.some((p) => containsAllWords(l, p) || norm(l).includes(norm(p))));
    if (hits.length) return { ...base, status: 'carried', evidence: hits };
    if (e.category === 'placeholder_kept') {
      // Mentioned with a value but not as a placeholder is a conflict candidate.
      const about = findLines(doc, (l) => containsAllWords(l, m.subject ?? ''));
      if (about.some((l) => /placeholder|to set|tbd|not set|flag/i.test(l))) return { ...base, status: 'carried', evidence: about };
      if (about.some((l) => numbersIn(l).length)) return { ...base, status: 'conflict', evidence: about, judge: true, note: 'stated with a number; the library leaves it a placeholder' };
    }
    return { ...base, status: delegated(e) ? 'delegated' : 'missing', evidence: [] };
  });
}

// ---- Checking the built apps ---------------------------------------------------------------------------

/**
 * The built apps, normalised from Nova (`get_app` / `get_form`) or HQ (`commcare_get_form_source`)
 * by the QA skill. Field `options` are the choice labels of select questions.
 */
export interface AppSnapshot {
  apps: Array<{
    name: string;
    /** `hq`: an app used only on CommCare HQ (staff tools the library keeps out of Connect). */
    kind: 'learn' | 'deliver' | 'hq';
    role?: string;
    /** Still being built (Phase 3 in progress): what is not there yet reads `pending`, not `missing`. */
    building?: boolean;
    modules: Array<{
      name: string;
      /** Learn apps: each lesson is a form (one Learn menu, S11) or a module; both are read. */
      forms: Array<{ name: string; purpose?: string; fields?: Array<AppField> }>;
    }>;
  }>;
  /** The run's recorded residuals (`phases.commcare-setup.residuals`, as text): a form named in one
   *  is a known, recorded gap (`delegated`), not a silent miss. */
  residuals?: string[];
  /** Payment units as configured (Connect), else as planned (run_state program_parameters). */
  payment_units?: Array<{ name: string; role?: string; amount?: number }>;
  /** Apps the run plans but has not built yet (role + kind), so their checks read `pending`. */
  pending?: Array<{ kind: 'learn' | 'deliver'; role: string }>;
}

/** A form question. `lookup`: its options come from a lookup table (Nova `optionsSource.kind: 'query'`);
 *  `options` then holds the table rows' labels, read by the QA skill (ace#3707). */
export interface AppField {
  label: string;
  options?: string[];
  lookup?: { table: string; label_column?: string };
}

/**
 * Forms the library makes a separate HQ-only app (no Learn, no opportunity, no payment): the
 * expected form names a paragraph of the library PDD calls "HQ-only" (struck wording ignored).
 * Smallholder Seasonal v0.7 § 3.9: "A separate small HQ-only app, … Menu builder app: Dimagi staff only."
 */
export function parseHqOnlyForms(libraryPdd: string, formNames: string[]): string[] {
  const paras = String(libraryPdd ?? '')
    .replace(/~~[^~]*~~/g, '')
    .split(/\n\s*\n/)
    .filter((p) => /\bHQ[- ]only\b/i.test(p));
  return [...new Set(formNames.filter((f) => paras.some((p) => norm(p).includes(norm(f)))))];
}

function roleOf(s: string | undefined): 'coach' | 'enum' | 'other' {
  const n = norm(s ?? '');
  if (/ enum/.test(n)) return 'enum';
  if (/ coach| mentor/.test(n)) return 'coach';
  return 'other';
}

/** Forms the program's options add, per role (needs `variant.adds`, library 2.3.0+ or enriched). */
/**
 * Forms the program's options add (needs `variant.adds`, library 2.3.0+ or enriched).
 * `adds.payments` is the first sentence of the option's "Payment and verification", not a per-form
 * list, so `paid` is claimed only for the option's FIRST form and only when that sentence pays
 * ("Forming a group is not paid." does not); the eval reads the rest. `adds.roles` lines up with
 * `adds.forms` only when the two lists are the same length; otherwise each form takes the first role.
 */
export function expectedForms(pj: LibraryProgramJson): Array<{ component: string; form: string; roles: string[]; paid: boolean; section: boolean }> {
  const out: Array<{ component: string; form: string; roles: string[]; paid: boolean; section: boolean }> = [];
  for (const c of pj.components) {
    const adds = c.enabled && c.variant ? c.variant.adds : undefined;
    if (!adds) continue;
    const forms = adds.forms ?? [];
    const roles = adds.roles ?? [];
    const pays = (adds.payments ?? []).some((p) => !/\bnot paid\b|\bunpaid\b/i.test(p));
    forms.forEach((f, i) => {
      out.push({
        component: c.key,
        form: f.replace(/\s*\(a section\)\s*$/, ''),
        roles: roles.length === forms.length ? [roles[i]] : roles.slice(0, 1),
        paid: pays && i === 0,
        section: /\(a section\)/.test(f),
      });
    });
  }
  return out;
}

/**
 * Check the built apps against the expectations and the program's forms and payments.
 * `opts.libraryPdd` lets it read which forms the library makes a separate HQ-only app.
 */
export function checkAppFidelity(
  pj: LibraryProgramJson,
  expectations: Expectation[],
  snap: AppSnapshot,
  opts: { libraryPdd?: string } = {},
): Finding[] {
  const out: Finding[] = [];
  const hqOnly = new Set(opts.libraryPdd ? parseHqOnlyForms(opts.libraryPdd, expectedForms(pj).map((f) => f.form)).map(norm) : []);
  const residualFor = (name: string) => (snap.residuals ?? []).find((r) => norm(r).includes(norm(name)));
  const isPending = (kind: 'learn' | 'deliver', role: string) =>
    (snap.pending ?? []).some((p) => p.kind === kind && roleOf(p.role) === roleOf(role)) ||
    snap.apps.some((a) => a.kind === kind && a.building && roleOf(a.role ?? a.name) === roleOf(role));
  const appsOf = (kind: 'learn' | 'deliver' | 'hq', role?: string) =>
    snap.apps.filter((a) => a.kind === kind && (!role || roleOf(a.role ?? a.name) === roleOf(role)));
  const formsOf = (kind: 'learn' | 'deliver' | 'hq', role?: string) =>
    appsOf(kind, role).flatMap((a) => a.modules.flatMap((m) => m.forms.map((f) => ({ app: a.name, module: m.name, ...f }))));
  const fieldsOf = (kind: 'learn' | 'deliver') => formsOf(kind).flatMap((f) => (f.fields ?? []).map((x) => ({ form: f.name, ...x })));

  // Forms each chosen option adds.
  for (const f of expectedForms(pj)) {
    const role = roleOf(f.roles[0]) === 'enum' ? 'enum' : 'coach';
    const residual = residualFor(f.form);
    if (hqOnly.has(norm(f.form))) {
      // A separate HQ-only app: looked for in any app (by app or form name), never required in a Deliver app.
      const hqBase = {
        id: `form:${f.component}:${f.form}`,
        category: 'form' as const,
        component: f.component,
        expected: `"${f.form}" as a separate HQ-only app (${f.component}; no Learn, opportunity or payment)`,
        source: `program.json components[${f.component}].variant.adds.forms; library PDD (HQ-only)`,
      };
      const hits = snap.apps.flatMap((a) =>
        sameName(a.name, f.form) || norm(a.name).includes(norm(f.form))
          ? [a.name]
          : a.modules.flatMap((m) => m.forms.filter((x) => sameName(x.name, f.form)).map((x) => `${a.name} › ${m.name} › ${x.name}`)),
      );
      if (hits.length) out.push({ ...hqBase, status: 'carried', evidence: hits.slice(0, 3), judge: false });
      else if (residual) out.push({ ...hqBase, status: 'delegated', evidence: [residual], judge: false, note: 'not built; a recorded residual' });
      else
        out.push({
          ...hqBase,
          status: 'missing',
          evidence: [],
          judge: true,
          note: 'not built and not a recorded residual: build the HQ-only app, or record it in phases.commcare-setup.residuals',
        });
      continue;
    }
    const base = {
      id: `form:${f.component}:${f.form}`,
      category: 'form' as const,
      component: f.component,
      expected: `${f.section ? 'Section' : 'Form'} "${f.form}" (${f.component}, ${role === 'enum' ? 'enumerator' : role})`,
      judge: false,
      source: `program.json components[${f.component}].variant.adds.forms`,
    };
    const forms = formsOf('deliver');
    // By name, or by a purpose that names the library form ("Door not completed: one record per
    // dwelling…" on a form a program change renamed "Record a home with no survey").
    const hit = forms.filter(
      (x) =>
        sameName(x.name, f.form) ||
        norm(x.purpose ?? '').includes(norm(f.form)) ||
        (f.section && (x.fields ?? []).some((fl) => sameName(fl.label, f.form))),
    );
    if (hit.length) out.push({ ...base, status: 'carried', evidence: hit.slice(0, 3).map((h) => `${h.app} › ${h.module} › ${h.name}`) });
    else if (isPending('deliver', role)) out.push({ ...base, status: 'pending', evidence: [], note: `the ${role} Deliver app is not built yet` });
    else if (residual) out.push({ ...base, status: 'delegated', evidence: [residual], note: 'not built; a recorded residual' });
    else out.push({ ...base, status: 'missing', evidence: [], judge: true });
  }

  // Not-used options: no form named for them.
  for (const e of expectations.filter((x) => x.category === 'option_not_used')) {
    const name = e.match.phrases?.[0] ?? '';
    const hit = formsOf('deliver').filter((x) => sameName(x.name, name));
    out.push({
      id: e.id,
      category: 'option_not_used',
      expected: e.expected,
      status: hit.length ? 'leaked' : 'carried',
      evidence: hit.slice(0, 3).map((h) => `${h.app} › ${h.module} › ${h.name}`),
      judge: hit.length > 0,
      source: e.source,
    });
  }

  // Payment units vs the options' payments: each paid form has a unit; each unit traces to a form.
  if (snap.payment_units) {
    for (const f of expectedForms(pj).filter((x) => x.paid && !x.section)) {
      const hit = snap.payment_units.filter((u) => sameName(u.name, f.form));
      out.push({
        id: `payment:${f.component}:${f.form}`,
        category: 'payment_unit',
        component: f.component,
        expected: `"${f.form}" is paid (the option's payment says so), so it has a payment unit`,
        status: hit.length ? 'carried' : 'missing',
        evidence: hit.map((u) => `${u.name}${u.amount != null ? ` (${u.amount})` : ''}`),
        judge: !hit.length,
        source: `program.json components[${f.component}].variant.adds.payments`,
      });
    }
    const all = expectedForms(pj).map((x) => x.form);
    for (const u of snap.payment_units) {
      if (all.some((f) => sameName(u.name, f))) continue;
      out.push({
        id: `payment-extra:${u.name}`,
        category: 'payment_unit',
        expected: `Payment unit "${u.name}" traces to a form an option adds`,
        status: 'leaked',
        evidence: [u.name],
        judge: true,
        source: 'payment units',
        note: 'no chosen option adds a form of this name; may be a sub-form the option text names (read it)',
      });
    }
  }

  // Learn modules vs lessons, in order per role.
  for (const role of ['coach', 'enum']) {
    const want = expectations.filter((e) => e.category === 'learn_lesson' && e.id.startsWith(`lesson:${role}:`));
    if (!want.length) continue;
    const apps = appsOf('learn', role);
    // Lessons are forms in one Learn menu (S11) or modules; read whichever holds them.
    const formNames = apps.flatMap((a) => a.modules.flatMap((m) => m.forms.map((f) => f.name)));
    const modNames = apps.flatMap((a) => a.modules.map((m) => m.name));
    const hits = (names: string[]) => want.filter((e) => names.some((n) => sameName(n, e.match.phrases?.[0] ?? ''))).length;
    const mods = hits(formNames) >= hits(modNames) ? formNames : modNames;
    let last = -1;
    for (const e of want) {
      const title = e.match.phrases?.[0] ?? '';
      const base = { id: e.id, category: 'learn_lesson' as const, expected: e.expected, judge: false, source: e.source };
      if (!apps.length) {
        out.push({ ...base, status: isPending('learn', role) ? 'pending' : 'missing', evidence: [], note: `no ${role === 'enum' ? 'enumerator' : 'coach'} Learn app` });
        continue;
      }
      const idx = mods.findIndex((n) => sameName(n, title));
      if (idx < 0) out.push({ ...base, status: 'missing', evidence: [], judge: true });
      else {
        const inOrder = idx > last;
        last = Math.max(last, idx);
        out.push({ ...base, status: inOrder ? 'carried' : 'conflict', evidence: [mods[idx]], note: inOrder ? undefined : 'out of the library order' });
      }
    }
  }

  // Curriculum sessions: some select field offers the session titles.
  const sessions = expectations.filter((e) => e.category === 'curriculum' && e.id.startsWith('curriculum:core:'));
  if (sessions.length) {
    const fields = fieldsOf('deliver');
    const best = fields
      .map((f) => ({ f, n: sessions.filter((s) => (f.options ?? []).some((o) => sameName(o, s.match.phrases?.[0] ?? ''))).length }))
      .sort((a, b) => b.n - a.n)[0];
    const pending = isPending('deliver', 'coach');
    // A select whose options come from a lookup table the snapshot did not resolve cannot be read:
    // the sessions may be its rows (ace#3707), so a miss there is unreadable, never `missing`.
    const unread = fields.filter((f) => f.lookup && !(f.options ?? []).length);
    for (const s of sessions) {
      const title = s.match.phrases?.[0] ?? '';
      const hit = best && (best.f.options ?? []).find((o) => sameName(o, title));
      const unreadable = !hit && !pending && unread.length > 0;
      out.push({
        id: s.id,
        category: 'curriculum',
        expected: s.expected,
        status: hit ? 'carried' : pending || unreadable ? 'pending' : 'missing',
        evidence: hit ? [`${best!.f.form} › ${best!.f.label}${best!.f.lookup ? ` (lookup ${best!.f.lookup.table})` : ''} › ${hit}`] : [],
        judge: !hit && !pending && !unreadable,
        source: s.source,
        ...(unreadable
          ? { note: `options of ${unread.map((f) => `${f.form} › ${f.label}`).join(', ')} come from lookup table ${unread.map((f) => f.lookup!.table).join(', ')}, not read: pass its rows as options` }
          : {}),
      });
    }
  }

  // Display names: the words workers see.
  for (const e of expectations.filter((x) => x.category === 'display_name')) {
    const name = e.match.phrases?.[0] ?? '';
    const texts = snap.apps.flatMap((a) => [a.name, ...a.modules.flatMap((m) => [m.name, ...m.forms.flatMap((f) => [f.name, ...(f.fields ?? []).map((x) => x.label)])])]);
    const hit = texts.filter((t) => norm(t).includes(norm(name)));
    out.push({
      id: e.id,
      category: 'display_name',
      expected: e.expected,
      status: hit.length ? 'carried' : 'missing',
      evidence: hit.slice(0, 3),
      judge: !hit.length,
      source: e.source,
    });
  }
  return out;
}

// ---- Scoring ------------------------------------------------------------------------------------------------

export interface FidelityScore {
  /** 0–10: faithful share, with a drift weighing three times a gap. */
  score: number;
  counts: Record<FidelityStatus, number>;
  by_category: Record<string, { total: number; faithful: number; drift: number; gap: number; pending: number }>;
}

export function scoreFidelity(findings: Finding[]): FidelityScore {
  const counts: Record<FidelityStatus, number> = { carried: 0, delegated: 0, missing: 0, conflict: 0, leaked: 0, pending: 0 };
  const by: FidelityScore['by_category'] = {};
  for (const f of findings) {
    counts[f.status] += 1;
    const b = (by[f.category] ??= { total: 0, faithful: 0, drift: 0, gap: 0, pending: 0 });
    b.total += 1;
    if (f.status === 'carried' || f.status === 'delegated') b.faithful += 1;
    else if (f.status === 'conflict' || f.status === 'leaked') b.drift += 1;
    else if (f.status === 'missing') b.gap += 1;
    else b.pending += 1;
  }
  const faithful = counts.carried + counts.delegated;
  const denom = faithful + counts.missing + 3 * (counts.conflict + counts.leaked);
  return { score: denom ? Math.round((100 * faithful) / denom) / 10 : 0, counts, by_category: by };
}

// ---- Enriching an older program.json from the catalogue ---------------------------------------------------

type Rec = Record<string, unknown>;
function asJson<T>(v: unknown, fallback: T): T {
  if (v == null || v === '') return fallback;
  if (typeof v === 'string') {
    try {
      return JSON.parse(v) as T;
    } catch {
      return fallback;
    }
  }
  return v as T;
}

/**
 * Fill what a pre-2.3.0 program.json does not carry (each option's adds, the options not used)
 * from the library catalogue records (`apps/povgrad-library/data/*.json`). Never overwrites what
 * the program.json states. Returns the enriched copy and which fields came from the catalogue.
 */
export function enrichProgramJson(pj: LibraryProgramJson, catalogue: Record<string, Rec[]>): { pj: LibraryProgramJson; filled: string[] } {
  const filled = new Set<string>();
  const variants = (catalogue.variants ?? []) as Rec[];
  const copy: LibraryProgramJson = JSON.parse(JSON.stringify(pj));
  for (const c of copy.components) {
    const mine = variants.filter((v) => v.component === c.key);
    if (c.variant && !c.variant.adds) {
      const v = mine.find((x) => x.key === c.variant!.key);
      if (v) {
        c.variant.adds = asJson<LibraryVariantAdds>(v.adds, {});
        filled.add('components[].variant.adds');
      }
    }
    if (!c.options_not_used) {
      c.options_not_used = mine
        .filter((v) => !c.variant || v.key !== c.variant.key)
        .map((v) => ({ key: String(v.key), name: String(v.not_used_label || v.name), forms: asJson<LibraryVariantAdds>(v.adds, {}).forms ?? [] }));
      filled.add('components[].options_not_used');
    }
  }
  return { pj: copy, filled: [...filled] };
}

// ---- QA: the binary gate over the findings ----------------------------------------------------------------

/** The `library-fidelity-qa` check table (skills/library-fidelity-qa/SKILL.md § Checks). */
export const FIDELITY_QA_CHECKS = [
  { id: 'chosen_options_carried', applies: 'pdd', categories: ['module_option'], fail: ['missing'], description: 'every chosen option is named in the PDD' },
  { id: 'no_struck_wording_live', applies: 'pdd', categories: ['struck_absent'], fail: ['leaked'], description: 'no wording the library struck is stated as live' },
  { id: 'no_not_used_option_built', applies: 'both', categories: ['option_not_used'], fail: ['leaked'], description: 'no option the program does not use is built' },
  { id: 'unset_settings_flagged', applies: 'pdd', categories: ['setting_unset'], fail: ['missing', 'conflict'], description: 'every setting the library leaves unset is flagged in the PDD, never filled in' },
  { id: 'display_names_carried', applies: 'both', categories: ['display_name'], fail: ['missing'], description: 'the coach and group display names are the program\'s' },
  { id: 'forms_present', applies: 'apps', categories: ['form'], fail: ['missing'], description: 'every form a chosen option adds is in a Deliver app' },
  { id: 'lessons_in_order', applies: 'apps', categories: ['learn_lesson'], fail: ['missing', 'conflict'], description: 'every Learn lesson is in its role\'s Learn app, in the library order' },
] as const;

export interface FidelityQAOutcome {
  check: string;
  type: 'static';
  result?: { pass: boolean; detail?: string; auto_fix_hint?: string };
  not_judged?: string;
}

/** One outcome per applicable check; a check whose findings are all `pending` is not judged. */
export function fidelityQAOutcomes(findings: Finding[], target: 'pdd' | 'apps'): FidelityQAOutcome[] {
  return FIDELITY_QA_CHECKS.filter((c) => c.applies === 'both' || c.applies === target).map((c) => {
    const mine = findings.filter((f) => (c.categories as readonly string[]).includes(f.category));
    const judged = mine.filter((f) => f.status !== 'pending');
    if (!judged.length) {
      return { check: c.id, type: 'static' as const, not_judged: mine.length ? `all ${mine.length} pending: the part of the build they need is not built yet` : 'nothing in the library inputs for this check' };
    }
    const bad = judged.filter((f) => (c.fail as readonly string[]).includes(f.status));
    const pending = mine.length - judged.length;
    return {
      check: c.id,
      type: 'static' as const,
      result: bad.length
        ? {
            pass: false,
            detail: `${c.description}: ${bad.length} of ${judged.length} fail: ${bad.map((f) => `${f.id} (${f.status}${f.evidence[0] ? `: "${f.evidence[0].slice(0, 160)}"` : ''})`).join('; ')}`,
            auto_fix_hint: 'carry the library value from program.json / the library PDD named in each finding; flag a setting the library leaves unset instead of filling it in; never state struck or not-used content as live',
          }
        : { pass: true, detail: `${judged.length} checked${pending ? `, ${pending} pending` : ''}` },
    };
  });
}
