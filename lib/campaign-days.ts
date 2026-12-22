/**
 * A simulated campaign, day by day: the numbers each day's saved run shows
 * (scripts/simulation-campaign-days.ts; skills/simulate-existing-programme step 10).
 *
 * Coverage is measured, never assumed: each visit's GPS is matched to the nearest planned work
 * area, and a planned visit counts as made once. Extra visits in an area do not raise coverage.
 */
import type { SimState, Tone } from './simulation-state.js';

export interface WorkArea { key: string; lat: number; lon: number; expected: number }
export interface Visit { date: string; status: string; lat: number; lon: number; child: string }
export interface DayStock { issued: number; used: number; left: number; none: number }
export interface Partner {
  label: string;
  areas: WorkArea[];
  visits: Visit[];
  /** Stock with workers at the end of each day, by date. */
  stock?: Record<string, DayStock>;
}
export type AreaCoverage = 'covered' | 'partly' | 'not_reached';

/** Further than this from every work area's centre and a visit is outside the plan. */
export const MAX_METRES = 100;
const CELL = 0.001; // degrees; about 110 m, so the 3x3 cells around a point hold every area in range

function metres(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const k = 111_000;
  return Math.hypot((aLat - bLat) * k, (aLon - bLon) * k * Math.cos((aLat * Math.PI) / 180));
}

/** Each visit's nearest work area (null when it is outside the plan). */
export function matchVisits(areas: WorkArea[], visits: Visit[]): (string | null)[] {
  const grid = new Map<string, WorkArea[]>();
  const cell = (lat: number, lon: number) => [Math.floor(lat / CELL), Math.floor(lon / CELL)] as const;
  for (const a of areas) {
    const k = cell(a.lat, a.lon).join(':');
    grid.set(k, [...(grid.get(k) ?? []), a]);
  }
  return visits.map((v) => {
    const [i, j] = cell(v.lat, v.lon);
    let best: string | null = null;
    let least = MAX_METRES;
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
      for (const a of grid.get(`${i + di}:${j + dj}`) ?? []) {
        const m = metres(v.lat, v.lon, a.lat, a.lon);
        if (m <= least) [best, least] = [a.key, m];
      }
    }
    return best;
  });
}

export interface PartnerDay { children: number; rejected: number; met: number; planned: number }

/** A partner's running totals at the end of each day, and each area's coverage at the end. */
export function partnerDays(p: Partner, dates: string[]): { days: Record<string, PartnerDay>; areas: Record<string, AreaCoverage>; outside: number } {
  const at = matchVisits(p.areas, p.visits);
  const planned = p.areas.reduce((n, a) => n + a.expected, 0);
  const seen = new Map<string, number>();
  const days: Record<string, PartnerDay> = {};
  const children = new Set<string>();
  let rejected = 0;
  for (const d of dates) {
    p.visits.forEach((v, i) => {
      if (v.date !== d) return;
      children.add(v.child);
      if (v.status === 'rejected') rejected++;
      const k = at[i];
      if (k) seen.set(k, (seen.get(k) ?? 0) + 1);
    });
    const met = p.areas.reduce((n, a) => n + Math.min(seen.get(a.key) ?? 0, a.expected), 0);
    days[d] = { children: children.size, rejected, met, planned };
  }
  const areas = Object.fromEntries(p.areas.map((a) => {
    const n = seen.get(a.key) ?? 0;
    return [a.key, n >= a.expected ? 'covered' : n ? 'partly' : 'not_reached'] as const;
  }));
  return { days, areas, outside: at.filter((k) => k === null).length };
}

/**
 * Every area's coverage at the end of each day visits were made, for the map layer's
 * `coverage_by_day`. Read from the same visits as the day's report, so the map and the report agree.
 * An area with no visit yet is left out until the last day: the map draws it as not started, and
 * only the last day may call it not reached.
 */
export function coverageByDay(partners: Partner[], dates: string[]): Record<string, Record<string, AreaCoverage>> {
  const first = partners.flatMap((p) => p.visits.map((v) => v.date)).sort()[0];
  const campaign = dates.filter((d) => first && d >= first).sort();
  const last = campaign[campaign.length - 1];
  return Object.fromEntries(campaign.map((d) => {
    const areas = partners.flatMap((p) => Object.entries(partnerDays(p, campaign.filter((x) => x <= d)).areas));
    return [d, Object.fromEntries(areas.filter(([, c]) => d === last || c !== 'not_reached'))];
  }));
}

const TONES: Tone[] = ['a', 'b', 'c', 'd', 'muted'];
const n0 = (n: number) => Math.round(n).toLocaleString('en-US');
const short = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

export interface DayText { heading: string; body: string }
export interface CampaignText { kicker: string; footer: string; supply?: string }

/** One day's report. `upTo` is every campaign day so far, that day last; empty before visits start. */
export function dayState(partners: Partner[], day: string, upTo: string[], text: DayText, campaign: CampaignText): SimState {
  const run = partners.map((p) => partnerDays(p, upTo).days);
  const none: PartnerDay = { children: 0, rejected: 0, met: 0, planned: 0 };
  const now = run.map((r, i) => r[day] ?? { ...none, planned: partners[i].areas.reduce((n, a) => n + a.expected, 0) });
  const total = (f: (d: PartnerDay) => number) => now.reduce((n, d) => n + f(d), 0);
  const supply = campaign.supply;
  const stock = partners.map((p) => p.stock?.[day]);
  if (supply && stock.some((s) => !s)) throw new Error(`${day}: no stock reading for ${partners.filter((_, i) => !stock[i]).map((p) => p.label).join(', ')}`);
  const pct = (d: PartnerDay) => (d.planned ? (100 * d.met) / d.planned : 0);
  const met = total((d) => d.met);
  const planned = total((d) => d.planned);
  const out = supply ? stock.reduce((n, s) => n + s!.none, 0) : 0;
  const sections: SimState['sections'] = [{ kind: 'text', title: 'What happened', body: text.body }];
  if (upTo.length > 1) {
    const line = (value: (i: number, d: string) => number) =>
      partners.map((p, i) => ({ name: p.label, tone: TONES[i % TONES.length], values: upTo.map((d) => Math.round(10 * value(i, d)) / 10) }));
    sections.push({ kind: 'charts', title: 'By day', x: upTo.map(short), charts: [
      { title: 'Planned visits made (cumulative)', y: { min: 0, max: 100, unit: '%' }, series: line((i, d) => pct(run[i][d])) },
      ...(supply && upTo.every((d) => partners.every((p) => p.stock?.[d]))
        ? [{ title: `${supply} left with workers at day end`, y: { min: 0 }, series: line((i, d) => partners[i].stock![d].left) }] : []),
    ] });
  }
  sections.push({
    kind: 'table', title: 'By partner',
    columns: ['Partner', 'Children visited', 'Planned visits made', 'Visits rejected', ...(supply ? [`${supply} issued`, 'Used', 'Left', 'Workers with none'] : [])],
    align: ['left', 'right', 'right', 'right', ...(supply ? (['right', 'right', 'right', 'right'] as const) : [])],
    rows: partners.map((p, i) => [p.label, n0(now[i].children), `${Math.round(pct(now[i]))}%`, n0(now[i].rejected),
      ...(supply ? [n0(stock[i]!.issued), n0(stock[i]!.used), n0(stock[i]!.left), stock[i]!.none] : [])]),
    ...(supply ? { footnote: 'Use is read by Labs from the visits; a visit that is not accepted does not count as use.' } : {}),
  });
  return {
    kicker: campaign.kicker, heading: `${short(day)}: ${text.heading}`, subtitle: text.body, footer: campaign.footer, sections,
    tiles: [
      { label: 'Children visited so far', value: n0(total((d) => d.children)) },
      { label: 'Planned visits made', value: `${planned ? Math.round((100 * met) / planned) : 0}%`, note: `${n0(met)} of ${n0(planned)}` },
      ...(supply ? [
        { label: `${supply} left with workers`, value: n0(stock.reduce((n, s) => n + s!.left, 0)) },
        { label: `Workers with no ${supply.toLowerCase()}`, value: out, tone: (out ? 'bad' : 'good') as Tone },
      ] : []),
    ],
  };
}
