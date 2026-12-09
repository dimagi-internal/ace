/**
 * Simulated time for ACE's time-based simulations (skills/simulation-build).
 *
 * A simulation runs on its own calendar: "W0 D1" is day 1, "W2 D5" day 19
 * (week*7 + day). The calendar is anchored to a real date (`day1`) only so the
 * dated simulation steps it drives (simulated visits `until`, batch issues and
 * back-check draws `at`) have real dates. A viewer always shows the simulated label, never the anchor date.
 * Same parse rule as ace-web's apps/opps/simulations.py `sim_day`.
 */

export const PROVENANCES = ['real', 'synthetic', 'simulated'] as const;
export type Provenance = (typeof PROVENANCES)[number];

const SIM_TIME = /^\s*W(?:eek)?\s*(\d+)\s*(?:,?\s*D(?:ay)?\s*(\d+))?\s*$/i;

const SIM_DAY = /^\s*Day\s*(\d+)\s*$/i;

/** Day index of a simulated-time label ("Day 8", or "W1 D1"), or null for anything else. */
export function simDay(at: string): number | null {
  const d = SIM_DAY.exec(at);
  if (d) return Number(d[1]);
  const m = SIM_TIME.exec(at);
  if (!m) return null;
  return Number(m[1]) * 7 + (m[2] === undefined ? 0 : Number(m[2]));
}

/** The anchor-calendar date (YYYY-MM-DD) of a simulated time, given day 1's date. */
export function simDate(at: string, day1: string): string {
  const day = simDay(at);
  if (day === null) throw new Error(`not a simulated time (want "Day <n>" or "W<n> D<n>"): ${JSON.stringify(at)}`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day1)) throw new Error(`day1 must be YYYY-MM-DD, got ${JSON.stringify(day1)}`);
  const d = new Date(`${day1}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + (day - 1));
  return d.toISOString().slice(0, 10);
}

/** Fill `{date}` (the frame's anchor date) and `{name}` placeholders in a URL template. */
export function fillTemplate(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (whole, key: string) => {
    if (!(key in vars)) throw new Error(`no value for {${key}} in ${template}`);
    return String(vars[key]);
  });
}

/** A panel must say where its content came from; there is no default. */
export function assertProvenance(value: unknown, where: string): Provenance {
  if (typeof value === 'string' && (PROVENANCES as readonly string[]).includes(value)) {
    return value as Provenance;
  }
  throw new Error(`${where}: provenance must be one of ${PROVENANCES.join(' / ')}, got ${JSON.stringify(value)}`);
}
