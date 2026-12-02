/**
 * Does a registry LABEL say what it measures? A heuristic lint (ace#3619).
 *
 * `lib/registry-display-text.ts` (ace#2748) catches registry text written in
 * internal shorthand — PDD section numbers, metric codes, `≥`, column names.
 * It cannot catch a label that is plain English and still unreadable.
 * bednet-check-2-visit/20261202-1251 shipped two, and its QA passed 14/14:
 *
 *   - `display.case_fields[consent_confirmed].label: "Still agrees"` — a yes/no
 *     consent flag whose label names neither consent nor what is true. canopy's
 *     DDD judge read it as "said and seen agree" and scored the scene clarity 2
 *     (finding `s3.clarity.1`: "[REGISTRY] relabel 'Still agrees' as 'Consent
 *     given'").
 *   - `indicator BN_GAP meta.label: "Gap under 3 days"` — a threshold phrase
 *     that never says which two events the gap is between (finding
 *     `s1.clarity.3`: "[REGISTRY] rename the indicator to name both events").
 *
 * Both findings were open from iteration 0 and the loop stopped
 * `stopped_prediction_failed` (ace#3615). Fixture:
 * `test/fixtures/cascade/bednet-check-2-visit-20261202-1251-registry.json`.
 *
 * Every rule here is a heuristic, so `checkRegistryAuthoring` reports its
 * findings as `warn` under `display-text`: they surface in the QA result, they
 * do not fail the gate. The author rule they back is
 * `skills/semantic-registry-author` § 3 "Labels".
 *
 * Pure: no I/O.
 */

export type LabelRule = 'bare-threshold' | 'gap-without-events' | 'flag-off-subject' | 'label-off-source';

export interface LabelFinding {
  /** Where in the registry, e.g. `display.case_fields[1].label`, `indicator BN_GAP meta.label`. */
  path: string;
  rule: LabelRule;
  label: string;
  /** The field or column the label names, when it has one. */
  field?: string;
}

/** What to write instead, per rule. Grounded in the bednet-check-2-visit labels. */
export const LABEL_FIX: Record<LabelRule, string> = {
  'bare-threshold':
    'the label opens on a comparison with no subject ("Over target", "Under 3 days") — name the thing measured first and move the threshold into `plain`',
  'gap-without-events':
    'name both events and the unit — "Days from registration to follow-up", not "Gap"',
  'flag-off-subject':
    'a yes/no label says what is true about its subject, in the field\'s own words — "Consent confirmed", not "Still agrees"',
  'label-off-source':
    'the label shares no word with its field or its description — name the thing measured in the reader\'s terms',
};

interface LabelSite {
  path: string;
  label: string;
  /** Source column / property name. */
  field?: string;
  /** Author-facing description the label summarises (`means`, `plain`, `description`). */
  description?: string;
  /** A yes/no field: its label must read as a statement about the field's subject. */
  flag: boolean;
  /** A date: its label names the event ("Spot-checked on"), not the column. */
  date: boolean;
}

const STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'into', 'per', 'its', 'not', 'yes', 'was', 'were', 'are', 'has', 'had',
  'this', 'that', 'than', 'under', 'over', 'since', 'after', 'before', 'still', 'any', 'all', 'one', 'out',
]);

/** Content words of a label or a snake_case field name: alphabetic, ≥ 3 letters, not a stopword. */
export function contentWords(text: string): string[] {
  return (text.toLowerCase().match(/[a-z]+/g) ?? []).filter((w) => w.length >= 3 && !STOPWORDS.has(w));
}

/** Two words are the same word when they agree on their first four letters ("consent" ~ "consented", "withdrew" ~ "withdrawn"). */
function sameWord(a: string, b: string): boolean {
  const n = Math.min(4, a.length, b.length);
  return n >= 3 && a.slice(0, n) === b.slice(0, n);
}

function sharesWord(a: readonly string[], b: readonly string[]): boolean {
  return a.some((x) => b.some((y) => sameWord(x, y)));
}

/** A field name a reader's words can be matched against: every part alphabetic, ≥ 3 letters (not `bn_sm1`, not `gps_m`). */
function isClearFieldName(field: string): boolean {
  const parts = field.toLowerCase().split('_').filter(Boolean);
  return parts.length > 0 && parts.every((p) => /^[a-z]{3,}$/.test(p));
}

// A label that OPENS on a comparison bound to a number or a target has no
// subject: "Over target", "Under 3 days", "Above 70%". A comparison after a
// subject ("Tests at or above 0.2 mg/L", chlorine) names what it counts and is
// not matched; a duration subject ("Gap under 3 days") is the gap rule's.
const THRESHOLD_RE =
  /^\s*(?:under|over|below|above|less than|more than|fewer than|at least|at most|at or (?:above|below)|within|exceed(?:s|ing)?|beyond)\s+(?:the\s+)?(?:\d|target|threshold|limit|goal|cut-?off)/i;
// A duration noun...
const GAP_RE = /\b(?:gap|interval|delay|lag|turnaround|wait(?:ing)?\s+time)\b/i;
// ...that names its events: "from X to Y", "between X and Y", "since X", "X versus Y".
const EVENTS_RE = /\b(?:from|between|since|after|before|until|to|versus|vs\.?)\b/i;

/** Every rule a label breaks. */
export function lintLabel(site: LabelSite): LabelRule[] {
  const out: LabelRule[] = [];
  const { label } = site;
  if (THRESHOLD_RE.test(label)) out.push('bare-threshold');
  if (GAP_RE.test(label) && !EVENTS_RE.test(label)) out.push('gap-without-events');
  const words = contentWords(label);
  if (site.flag && site.field && isClearFieldName(site.field)) {
    if (!sharesWord(words, contentWords(site.field))) out.push('flag-off-subject');
  } else if (!site.flag && !site.date && site.field && site.description && isClearFieldName(site.field)) {
    // Only where the author wrote a description to check against: a bare
    // display column ("Women who spoke" for female_participants) is fine
    // without sharing a word, and judging it from the name alone misfired on
    // 4 of 4 such labels in the chlorine and Spark registries.
    const source = [...contentWords(site.field), ...contentWords(site.description)];
    if (words.length && !sharesWord(words, source)) out.push('label-off-source');
  }
  return out;
}

function asObj(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

function asArr(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}

function str(v: unknown): string | undefined {
  return typeof v === 'string' && v.trim() ? v : undefined;
}

/**
 * The yes/no fields the registry itself treats as flags: any column its SQL
 * compares to `'yes'` / `'no'` (`consent_confirmed = 'yes'`), plus every
 * `type: bool` property. Evidence from the registry, not a guess from the name.
 */
export function yesNoFields(propertiesDoc: unknown): Set<string> {
  const doc = asObj(propertiesDoc);
  const out = new Set<string>();
  const sqls: string[] = [];
  for (const key of ['visit_columns', 'aggregates', 'properties']) {
    for (const c of asArr(doc[key])) {
      const s = str(asObj(c).sql);
      if (s) sqls.push(s);
    }
  }
  for (const s of sqls) {
    for (const m of s.matchAll(/\b([a-z][a-z0-9_]*)\s*=\s*'(?:yes|no)'/gi)) out.add(m[1]);
  }
  for (const p of asArr(doc.properties)) {
    const o = asObj(p);
    if (o.type === 'bool' && str(o.name)) out.add(String(o.name));
  }
  return out;
}

/** Every label a registry renders or names a column with, and what it labels. */
export function registryLabelSites(reg: unknown): LabelSite[] {
  const root = asObj(reg);
  const props = asObj(root.properties_doc);
  const ind = asObj(root.indicators_doc);
  const display = asObj(ind.display);
  const flags = yesNoFields(props);
  const out: LabelSite[] = [];
  const push = (site: Omit<LabelSite, 'label'> & { label: unknown }) => {
    const label = str(site.label);
    if (label) out.push({ ...site, label });
  };
  const isDateSql = (sql: unknown) => /\b(?:MIN|MAX)\s*\(/i.test(String(sql ?? '')) && /date|_at\b|_on\b/i.test(String(sql ?? ''));

  for (const [i, a] of asArr(props.aggregates).entries()) {
    const o = asObj(a);
    push({ path: `properties_doc.aggregates[${i}].label`, label: o.label, field: str(o.name), description: str(o.means), flag: false, date: isDateSql(o.sql) });
  }
  for (const [i, p] of asArr(props.properties).entries()) {
    const o = asObj(p);
    push({ path: `properties_doc.properties[${i}].label`, label: o.label, field: str(o.name), description: str(o.means), flag: o.type === 'bool', date: o.type === 'date' });
  }
  for (const key of ['case_fields', 'visit_fields'] as const) {
    for (const [i, f] of asArr(display[key]).entries()) {
      const o = asObj(f);
      const field = str(o.field);
      push({ path: `display.${key}[${i}].label`, label: o.label, field, flag: !!field && flags.has(field), date: o.format === 'date' || /_date$/.test(field ?? '') });
    }
  }
  for (const [i, f] of asArr(display.visit_flags).entries()) {
    const o = asObj(f);
    push({ path: `display.visit_flags[${i}].label`, label: o.label, field: str(o.column), description: str(o.description), flag: false, date: false });
  }
  const reading = asObj(display.reading);
  push({ path: 'display.reading.label', label: reading.label, field: str(reading.column), flag: false, date: false });
  for (const m of asArr(ind.measures)) {
    const meta = asObj(asObj(m).meta);
    if (!meta.indicator) continue;
    // An indicator's name is a code (`bn_gap`), so only the threshold and gap rules apply.
    push({ path: `indicator ${String(meta.indicator)} meta.label`, label: meta.label, description: str(meta.plain), flag: false, date: false });
  }
  return out;
}

/** Lint every label of an authored registry (`{properties_doc, indicators_doc}`). */
export function lintRegistryLabels(reg: unknown): { checked: number; findings: LabelFinding[] } {
  const sites = registryLabelSites(reg);
  const findings: LabelFinding[] = [];
  for (const site of sites) {
    for (const rule of lintLabel(site)) findings.push({ path: site.path, rule, label: site.label, ...(site.field ? { field: site.field } : {}) });
  }
  return { checked: sites.length, findings };
}
