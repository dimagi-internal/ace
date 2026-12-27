/**
 * After an opportunity's end date is moved: what still ends before it.
 *
 * Moving the opportunity moves nothing else. A payment unit keeps its own end date,
 * and each worker keeps the one copied when they claimed, so a visit after either is
 * marked over the limit and not paid (playbook/integrations/connect-api.md, "Extend a
 * live opportunity"). This only reads and says so; the dates are a program manager's
 * to move.
 */
import type { PaymentUnit } from './types.js';

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** A date as Connect prints it (`2026-12-31`, `12/31/2026`, `Dec. 31, 2026`) as `YYYY-MM-DD`, or null. */
export function isoDate(raw: string | undefined): string | null {
  const text = (raw ?? '').trim();
  const iso = (y: string, m: number, d: string) =>
    m >= 1 && m <= 12 ? `${y}-${String(m).padStart(2, '0')}-${d.padStart(2, '0')}` : null;
  let m = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return iso(m[1], Number(m[2]), m[3]);
  m = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) return iso(m[3], Number(m[1]), m[2]);
  m = text.match(/^([A-Za-z]{3})[a-z]*\.? (\d{1,2}), (\d{4})$/);
  if (m) return iso(m[3], MONTHS.indexOf(m[1].toLowerCase()) + 1, m[2]);
  return null;
}

/**
 * The end date of each claimed worker, from the opportunity's "Existing Connect Workers"
 * page. `[]` when the page says nobody has claimed; throws when it is not that page.
 */
export function parseClaimEndDates(html: string): string[] {
  const table = [...html.matchAll(/<table[^>]*>([\s\S]*?)<\/table>/g)]
    .map((t) => t[1])
    .find((t) => /name="selected_users"/.test(t));
  if (!table) {
    if (/No Opportunity Claims yet/i.test(html)) return [];
    throw new Error('the worker limits page has no workers table');
  }
  const text = (cell: string) => cell.split(/<[^>]*>/).join('').replace(/\s+/g, ' ').trim();
  const headers = [...table.matchAll(/<th[^>]*>([\s\S]*?)<\/th>/g)].map((h) => text(h[1]).toLowerCase());
  const column = headers.indexOf('end date');
  if (column < 0) throw new Error('the workers table has no "End date" column');
  return [...table.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)]
    .map((row) => [...row[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((c) => text(c[1])))
    .filter((cells) => cells.length > 0)
    .map((cells) => cells[column] ?? '');
}

/** One sentence per thing that ends before `endDate`, or whose date could not be read. */
export function endDateWarnings(
  endDate: string,
  units: Array<Pick<PaymentUnit, 'name' | 'end_date'>>,
  claimEndDates: string[],
): string[] {
  const end = isoDate(endDate);
  if (!end) return [`Could not compare dates: "${endDate}" is not a date this check reads.`];
  const out: string[] = [];
  for (const unit of units) {
    if (!unit.end_date) continue; // no date of its own: it runs as long as the opportunity
    const own = isoDate(unit.end_date);
    if (!own) out.push(`Payment unit "${unit.name}": its end date "${unit.end_date}" could not be read.`);
    else if (own < end) {
      out.push(`Payment unit "${unit.name}" still ends ${own}, before the opportunity's ${end}. Later visits are not paid.`);
    }
  }
  const dates = claimEndDates.map((d) => isoDate(d));
  const early = dates.filter((d): d is string => d !== null && d < end).sort();
  if (early.length > 0) {
    out.push(
      `${early.length} of ${dates.length} workers who have claimed still end before ${end} (the earliest on ${early[0]}). ` +
        'Their later visits are marked over the limit and not paid.',
    );
  }
  const unread = dates.filter((d) => d === null).length;
  if (unread > 0) out.push(`${unread} of ${dates.length} workers' end dates could not be read.`);
  return out;
}
