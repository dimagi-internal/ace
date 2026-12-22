#!/usr/bin/env -S ace-tsx
/**
 * Read a simulated campaign out of Labs and write one report per day (lib/campaign-days.ts),
 * plus the map's coverage per work area. Reads only: freeze the days with simulation-freeze.ts
 * and put the coverage on the map with `map_view_set`.
 *
 *   ace-tsx scripts/simulation-campaign-days.ts --plan <days.yaml> --out <dir>
 *
 * days.yaml:
 *   program_id: 10264
 *   kicker: Somalia child health campaign (simulated)
 *   footer: Simulated programme in Connect Labs. …
 *   supply: {item_id: 300, label: Co-packs}          # optional
 *   partners:
 *     - {opportunity_id: 10264, label: Bay partner, plan_ids: [14612, 14613]}
 *   days:                                            # every day to show, in order
 *     "2026-12-04": {heading: Hand out the starting stock, body: Every worker collects 30 co-packs.}
 *
 * Writes `<out>/<date>.json` (a SimState each) and `<out>/coverage.json` (`{"<plan>:<work area>":
 * covered | partly | not_reached}`), `<out>/coverage_by_day.json` (the same per date; an area with no visit yet is left out until the last day), and prints each day's headline and how many visits fell
 * outside the plan. Write the headings after reading those numbers, then run it again.
 */
import fs from 'node:fs';
import path from 'node:path';

import { parse as parseYaml } from 'yaml';

import { coverageByDay, dayState, partnerDays, type DayText, type Partner, type Visit } from '../lib/campaign-days.js';
import { makeLabsCall } from '../lib/labs-rpc.js';
import { loadPluginEnv } from '../lib/load-plugin-env.js';
import { assertSimState } from '../lib/simulation-state.js';

loadPluginEnv(import.meta.url);

interface Plan {
  program_id: number;
  kicker: string;
  footer: string;
  supply?: { item_id: number; label: string };
  partners: { opportunity_id: number; label: string; plan_ids: number[] }[];
  days: Record<string, DayText>;
}

const PAGE = 4000;

async function main() {
  const arg = (n: string) => { const i = process.argv.indexOf(`--${n}`); return i >= 0 ? process.argv[i + 1] : undefined; };
  const [planPath, out] = [arg('plan'), arg('out')];
  if (!planPath || !out) throw new Error('usage: simulation-campaign-days.ts --plan <days.yaml> --out <dir>');
  const plan = parseYaml(fs.readFileSync(planPath, 'utf8')) as Plan;
  const dates = Object.keys(plan.days).sort();
  const call = makeLabsCall();
  fs.mkdirSync(out, { recursive: true });

  const partners: Partner[] = [];
  for (const p of plan.partners) {
    const areas = [];
    for (const id of p.plan_ids) {
      const r = await call('microplans_plan_work_areas', { program_id: plan.program_id, plan_id: id });
      for (const w of r.work_areas) areas.push({ key: `${id}:${w.wa_id}`, lat: w.lat, lon: w.lon, expected: Math.max(1, Math.round(w.expected_visit_count ?? 1)) });
    }
    const visits: Visit[] = [];
    for (let offset = 0; ; offset += PAGE) {
      const r = await call('data_query', { opportunity_ids: [p.opportunity_id], max_rows: PAGE + 1, sql:
        `SELECT visit_date::text, status, split_part(location,' ',1)::float, split_part(location,' ',2)::float, entity_id FROM visits WHERE location LIKE '% %' ORDER BY visit_id LIMIT ${PAGE} OFFSET ${offset}` });
      for (const [date, status, lat, lon, child] of r.rows) visits.push({ date, status, lat, lon, child });
      if (r.rows.length < PAGE) break;
    }
    if (!visits.length) throw new Error(`${p.label}: no visits loaded for ${p.opportunity_id}; run data_describe with load_missing first`);
    const stock: Partner['stock'] = {};
    if (plan.supply) for (const d of dates) {
      const r = await call('supply_chain_worker_stock', { program_id: plan.program_id, opportunity_id: p.opportunity_id, item_id: plan.supply.item_id, as_of: d });
      const sum = (k: string) => r.workers.reduce((n: number, w: any) => n + Number(w[k]?.amount ?? 0), 0);
      stock[d] = { issued: sum('issued'), used: sum('dispensed'), left: sum('on_hand'), none: r.workers.filter((w: any) => Number(w.on_hand?.amount ?? 0) <= 0).length };
      if (r.workers.some((w: any) => Number(w.on_hand?.amount ?? 0) < 0)) throw new Error(`${p.label} ${d}: a worker's stock is below zero; fix the handouts before showing this`);
    }
    partners.push({ label: p.label, areas, visits, stock });
  }

  const first = partners.flatMap((p) => p.visits.map((v) => v.date)).sort()[0];
  const campaign = { kicker: plan.kicker, footer: plan.footer, supply: plan.supply?.label };
  for (const d of dates) {
    const state = assertSimState(dayState(partners, d, dates.filter((x) => x >= first && x <= d), plan.days[d], campaign));
    fs.writeFileSync(path.join(out, `${d}.json`), JSON.stringify(state, null, 1));
    console.log(state.heading, '|', state.tiles!.map((t) => `${t.label}: ${t.value}`).join(' | '));
  }
  const ends = partners.map((p) => partnerDays(p, dates));
  fs.writeFileSync(path.join(out, 'coverage.json'), JSON.stringify(Object.assign({}, ...ends.map((e) => e.areas))));
  const byDay = coverageByDay(partners, dates);
  fs.writeFileSync(path.join(out, 'coverage_by_day.json'), JSON.stringify(byDay));
  const total = partners.reduce((n, p) => n + p.areas.length, 0);
  for (const [d, areas] of Object.entries(byDay)) {
    const n = (c: string) => Object.values(areas).filter((x) => x === c).length;
    console.log(`${d}: areas covered ${n('covered')}, partly ${n('partly')}, no visit ${total - n('covered') - n('partly')}`);
  }
  partners.forEach((p, i) => console.log(`${p.label}: ${ends[i].outside} of ${p.visits.length} visits outside the plan`));
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
