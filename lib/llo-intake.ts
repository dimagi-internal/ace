/**
 * The pure half of `scripts/llo-directory-intake.ts`: one row of the standing "Connect LLO Network
 * Intake Form" → the LLO Directory rows, and which listed organisation (if any) it belongs to.
 *
 * Same conventions as `lib/eoi-directory-rows.ts` (nothing inferred, join date = the submission),
 * with the differences this form has: it asks for the office address, HQ, sectors and staff, and it
 * does not collect the submitting address, so the contact's email is the one typed into the form.
 */
import { clean, countries, foundingYear, parseStamp, splitContact, usableWebsite } from './eoi-directory-rows.js';
import { fold, websiteKey } from './llo-directory.js';

const PATTERNS = {
  timestamp: /^timestamp$/i,
  orgName: /^organi[sz]ation name/i,
  shortName: /^short name/i,
  founded: /what year was your organi[sz]ation founded/i,
  contact: /^primary contact name/i,
  email: /^primary contact email/i,
  otherEmails: /^other contact email/i,
  website: /^website or social/i,
  office: /^office address/i,
  hq: /^headquarters/i,
  countries: /which countries do you work/i,
  where: /where in each country/i,
  flws: /largest number of frontline/i,
  staff: /how many staff/i,
  sectors: /primary sectors/i,
  usedConnect: /worked with connect or commcare/i,
  budget: /annual budget/i,
  payMethod: /how do you currently pay/i,
  payRate: /typically pay a frontline/i,
} as const;
type Key = keyof typeof PATTERNS;

/** Every column this form is read by, or an error naming the missing one: a renamed question must not become a blank. */
export function locateIntakeColumns(header: string[]): Record<Key, number> {
  const titles = header.map(clean);
  const out = {} as Record<Key, number>;
  for (const [key, re] of Object.entries(PATTERNS) as [Key, RegExp][]) {
    const i = titles.findIndex((t) => re.test(t));
    if (i < 0) throw new Error(`The intake form's response sheet has no column for "${key}"; its questions changed.`);
    out[key] = i;
  }
  return out;
}

/** A person's (or the running agent's) reading of one row, where the form's own text is not enough. */
export interface IntakeDecision {
  /** Exact name of the listed organisation this is, "new", or "skip". */
  match?: string;
  name?: string;
  title?: string;
  /** `<Town>, <Country>`, only when the form's HQ or office address names the town. */
  hqCity?: string;
}

export interface IntakeDraft {
  /** Stable identity of the submission: rows can move, a timestamp and name do not. */
  id: string;
  ts: string;
  sheetRow: number;
  orgName: string;
  submitted: string;
  org: Record<string, string>;
  contact: Record<string, string>;
  dates: Record<string, string>;
}

const emailsIn = (s: string): string[] => s.match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g) ?? [];

/** `<Town>, <Country>` when the answer plainly has that shape; '' otherwise (a state or a bare country is not a town). */
export function hqCityOf(answer: string, workCountries: string): string {
  const parts = clean(answer).split(/\s*,\s*/).filter(Boolean);
  if (parts.length < 2) return '';
  const country = workCountries.split(', ').find((c) => c.toLowerCase() === parts[parts.length - 1].toLowerCase());
  return country && !/\b(state|province|district|region|county)\b/i.test(parts[0]) ? `${parts[0]}, ${country}` : '';
}

export function draftIntake(args: {
  header: string[];
  row: string[];
  sheetRow: number;
  sheetUrl: string;
  today: string;
  approver: string;
  decision?: IntakeDecision;
}): IntakeDraft {
  const { row, sheetRow, sheetUrl, today, approver, decision = {} } = args;
  const col = locateIntakeColumns(args.header);
  const get = (k: Key) => clean(row[col[k]]);

  const shortName = get('shortName');
  let orgName = get('orgName');
  // "… Program ACDP" with ACDP also given as the acronym: the acronym has its own column.
  if (shortName && orgName.endsWith(` ${shortName}`)) orgName = orgName.slice(0, -shortName.length).trim();
  if (!orgName) throw new Error(`row ${sheetRow} has no organisation name`);
  const stamp = parseStamp(get('timestamp'));
  if (!stamp) throw new Error(`row ${sheetRow}: cannot read the submission time ${JSON.stringify(get('timestamp'))}`);

  const year = foundingYear(get('founded'));
  const website = usableWebsite(get('website')) ?? '';
  const work = countries(get('countries'));
  const hqCity = decision.hqCity ?? hqCityOf(get('hq'), work);
  const hqSaid = `the LLO intake form gives the headquarters as "${get('hq')}" and the office address as "${get('office')}"`;

  const facts: [string, string][] = [
    ['Founding year field said', year ? '' : get('founded')],
    ['Website/social field said', website ? '' : get('website')],
    ["Last year's annual budget", get('budget')],
    ['Worked with Connect or CommCare before (self-reported)', get('usedConnect')],
    ['Pays FLWs by', get('payMethod')],
    ['Typical FLW pay', get('payRate')],
  ];
  const notes =
    `Submitted the LLO intake form on ${stamp.date}. ` +
    facts.filter(([, v]) => v).map(([k, v]) => `${k}: ${v.replace(/\.$/, '')}. `).join('') +
    `Added by ACE under ${approver}'s standing approval for intake form responses, ${today}.`;

  const [email = '', ...others] = [...new Set([...emailsIn(get('email')), ...emailsIn(get('otherEmails'))])];
  const phoneIn = (s: string) => s.match(/\+?\d[\d ()-]{7,}\d/)?.[0] ?? '';
  const phone = phoneIn(get('contact')) || (emailsIn(get('email')).length ? '' : phoneIn(get('email')));
  const split = splitContact(clean(get('contact').replace(phoneIn(get('contact')), '')).replace(/[\s,;:/-]+$/, ''));

  return {
    id: `${stamp.date} ${stamp.time} ${fold(orgName)}`,
    ts: `${stamp.date}T${stamp.time.padStart(8, '0')}Z`,
    sheetRow,
    orgName,
    submitted: stamp.date,
    org: strip({
      'Organization Name': orgName,
      'Short Name': shortName,
      'Year of Establishment': year,
      'Org Team Size': get('staff'),
      'No. of FLWs Managed': get('flws'),
      'Countries of Operation': work,
      'Regions/States of Operation': get('where'),
      'Primary Sector(s)': get('sectors'),
      Website: website,
      'Office Address': get('office'),
      'EOIs Applied for (Add Link to EOI)': `LLO intake form (${stamp.date})`,
      'Organization Notes': notes,
      'HQ City': hqCity,
      'HQ Basis': hqCity ? `high: ${hqSaid}.` : `not found: ${hqSaid}, which does not name a town ACE could use.`,
      'HQ Source': hqCity ? `LLO intake form response, ${stamp.date}: ${sheetUrl}` : '',
    }),
    contact: strip({
      'Contact Full Name': decision.name ?? split.name,
      'Organization Name': orgName,
      'Role / Title': decision.title ?? split.title,
      'Main POC?': 'Yes',
      'Email Address': email,
      'Phone Number': phone,
      'Contact Notes (e.g. best way to contact)':
        `Primary contact on the LLO intake form (${stamp.date}).` + (others.length ? ` Other emails given: ${others.join(', ')}.` : ''),
    }),
    dates: {
      'Organization Name': orgName,
      'Joined Connect Network': stamp.date,
      'Joined — basis': 'LLO intake form - exact submission timestamp',
      Notes: `LLO intake form, submitted ${stamp.date} ${stamp.time} (form timestamp). Added by ACE under ${approver}'s standing approval for intake form responses, ${today}.`,
    },
  };
}

const strip = (o: Record<string, string>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== ''));

export interface Listed {
  row: number;
  name: string;
  website: string;
  emails: string[];
}
export type Match = { kind: 'listed'; org: Listed; by: string } | { kind: 'new' } | { kind: 'unsure'; why: string };

const contains = (a: string, b: string) => ` ${a} `.includes(` ${b} `) && b.split(' ').length >= 2;
function similar(a: string, b: string): boolean {
  const grams = (s: string) => new Set(Array.from({ length: Math.max(0, s.length - 1) }, (_, i) => s.slice(i, i + 2)));
  const [x, y] = [grams(a), grams(b)];
  return (2 * [...x].filter((g) => y.has(g)).length) / (x.size + y.size || 1) >= 0.85;
}

/**
 * Listed = the same name by labs' fold, or a containing name AND the same contact email. Anything that
 * only looks alike (a near name, the same site or email under another name) is a person's call: a wrong
 * match writes one organisation's facts onto another's row, a wrong "new" makes a duplicate.
 */
export function matchListed(d: IntakeDraft, listed: Listed[]): Match {
  const key = fold(d.orgName);
  const exact = listed.filter((o) => fold(o.name) === key);
  if (exact.length === 1) return { kind: 'listed', org: exact[0], by: 'name' };
  if (exact.length > 1) return { kind: 'unsure', why: `listed ${exact.length} times (rows ${exact.map((o) => o.row).join(', ')})` };

  const mine = emailsIn(Object.values(d.contact).join(' ')).map((e) => e.toLowerCase());
  const site = websiteKey(d.org.Website ?? '');
  const reasons: string[] = [];
  const sure: Listed[] = [];
  for (const o of listed) {
    const other = fold(o.name);
    const email = o.emails.some((e) => mine.includes(e.toLowerCase()));
    const inside = contains(key, other) || contains(other, key);
    if (email && inside) sure.push(o);
    else if (email) reasons.push(`${o.name} (row ${o.row}) has the same contact email`);
    else if (site && websiteKey(o.website) === site) reasons.push(`${o.name} (row ${o.row}) has the same website`);
    else if (inside || similar(key, other)) reasons.push(`${o.name} (row ${o.row}) has a similar name`);
  }
  if (sure.length === 1) return { kind: 'listed', org: sure[0], by: 'name and contact email' };
  if (sure.length || reasons.length) return { kind: 'unsure', why: [...sure.map((o) => `${o.name} (row ${o.row}) looks the same`), ...reasons].join('; ') };
  return { kind: 'new' };
}

/** An HQ Basis saying nobody could find a town. */
export const isNotFoundBasis = (basis: string): boolean => /^not found\b/i.test(basis.trim());

/**
 * What to offer `enrich-apply` for a listed org. It only ever fills blanks, but some blanks must stay
 * blank: a source for an HQ the form did not supply, or the wrong person's job title.
 *
 * One exception to "blanks only" (approved 2026-12-30): when the form fills a blank HQ City, a
 * "not found: …" HQ Basis is out of date beside it, so the new basis is offered and the caller replaces
 * that cell. Any other basis is somebody's evidence and is kept.
 */
export function enrichmentFor(d: IntakeDraft, current: (header: string) => string): Record<string, string> {
  const { 'EOIs Applied for (Add Link to EOI)': _eoi, 'HQ Basis': basis, 'HQ Source': source, 'Organization Notes': notes, ...org } = d.org;
  if (!current('Organization Notes')) org['Organization Notes'] = notes.replace('Added by ACE', 'Blank cells on this row filled by ACE');
  if (org['HQ City'] && !current('HQ City')) {
    if (!current('HQ Source')) org['HQ Source'] = source;
    if (!current('HQ Basis') || isNotFoundBasis(current('HQ Basis'))) org['HQ Basis'] = basis;
  }
  return org;
}

/** Whether two spellings of a person's name are plainly the same person (every word of the shorter is in the longer). */
export function samePerson(a: string, b: string): boolean {
  const [x, y] = [fold(a).split(' '), fold(b).split(' ')].sort((p, q) => p.length - q.length);
  return x.length >= 2 && x.every((w) => y.includes(w));
}
