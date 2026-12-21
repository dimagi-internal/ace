#!/usr/bin/env npx tsx
/**
 * RUTF Manager Dashboard (synthetic copy, workflow 14628 on opportunity 10243): give the synthetic
 * visits what its "RUTF stock planning" and "Screening map" tabs read, which the generator does not
 * emit (Beth, 21 Dec 2026):
 *
 *   stock   form.var.stock_available / form.var.new_stock_balance on every Screening and Visit Form:
 *           each worker opens with OPENING sachets, every visit takes off what it hands out (sachets
 *           dispensed + appetite test + screening deduction, as the visit already records), and a
 *           restock of RESTOCK lands before any visit the balance could not cover. Two workers have a
 *           couple of unexplained drops between visits, the case the tab asks a supervisor to check.
 *   order   form.meta.timeEnd (the stock ledger orders by it) and form.meta.instanceID.
 *   map     GPS on every Screening (form.visit_metadata.gps_block) and Visit Form (form.gps_block):
 *           one point per child, near the community its worker is in (synRoster in
 *           rutf-manager-dashboard.jsx: worker number mod 4).
 *
 *   npx tsx scripts/edesia-demo/rutf-stock-gps.ts --dry-run   # print the plan's totals
 *   npx tsx scripts/edesia-demo/rutf-stock-gps.ts             # apply (synthetic_visits_patch, 500 visits a call)
 *
 * Only adds fields: the showcase children's values (rutf-showcase.ts) are untouched. A regeneration of
 * program 10242 drops it: run `rutf-publish.ts patch`, then this.
 */
import { createHash } from 'node:crypto';
import { LabsClient } from './clients.js';

export const OPPORTUNITY = 10243;
export const OPENING = 300;
export const RESTOCK = 300;
const COMMUNITIES: Record<string, [number, number]> = {
  Bulabulin: [11.8436, 13.1689],
  Dala: [11.8619, 13.1286],
  Gwange_1: [11.8268, 13.1718],
  Maimusari: [11.805, 13.118],
};
const ORDER = ['Bulabulin', 'Dala', 'Gwange_1', 'Maimusari']; // synRoster's order
const DROPS: Record<string, number> = { flw_007: 2, flw_018: 2 }; // unexplained drops of 14 sachets

export type Row = { visit_id: string; username: string; visit_date: string; entity_id: string | null; form: string | null; d1: string | null; d2: string | null; app: string | null; scr: string | null };

function h(s: string): Buffer { return createHash('md5').update(s).digest(); }
function uuid(s: string): string { const x = h(s).toString('hex'); return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20, 32)}`; }
export function community(username: string): string { return ORDER[(parseInt(username.replace(/\D/g, ''), 10) || 0) % 4]; }
export function point(username: string, entity: string): [number, number] {
  // Three settlements per community (about 1 km from its centre), each child scattered round one of
  // them (normal, sd about 400 m): loose clusters, not a square of dots.
  const c = community(username);
  const [lat, lon] = COMMUNITIES[c];
  const b = h(entity || username);
  const k = b[2] % 3;
  const a = h(c + ':' + k);
  const clat = lat + ((a[0] / 255) - 0.5) * 0.02;
  const clon = lon + ((a[1] / 255) - 0.5) * 0.02;
  const u1 = (b[0] + 1) / 257, u2 = (b[1] + 1) / 257;
  const r = Math.sqrt(-2 * Math.log(u1)) * 0.0037;
  return [+(clat + r * Math.cos(2 * Math.PI * u2)).toFixed(6), +(clon + r * Math.sin(2 * Math.PI * u2)).toFixed(6)];
}
const n = (v: string | null) => (v == null || v === '' || isNaN(Number(v)) ? 0 : Number(v));

export function plan(rows: Row[]) {
  const by: Record<string, Row[]> = {};
  for (const r of rows) (by[r.username] ??= []).push(r);
  const visits: { visit_id: string; fields: Record<string, unknown> }[] = [];
  const totals = { workers: 0, opening: 0, restocks: 0, given: 0, drops: 0, held: 0, gps: 0 };
  for (const [u, list] of Object.entries(by)) {
    list.sort((a, b) => (a.visit_date < b.visit_date ? -1 : a.visit_date > b.visit_date ? 1 : a.visit_id < b.visit_id ? -1 : 1));
    totals.workers++;
    let bal: number | null = null;
    let day = '';
    let slot = 0;
    const perDay: Record<string, number> = {};
    for (const r of list) perDay[r.visit_date] = (perDay[r.visit_date] || 0) + 1;
    const stockVisits = list.filter((r) => r.form === 'Visit Form' || (r.form || '').trim() === 'Screening');
    const dropAt = new Set<number>();
    for (let k = 1; k <= (DROPS[u] || 0); k++) dropAt.add(Math.floor((stockVisits.length * k) / ((DROPS[u] || 0) + 1)));
    let si = 0;
    for (const r of list) {
      if (r.visit_date !== day) { day = r.visit_date; slot = 0; }
      // The day's visits spread across 07:00-18:00 in order, so the stock ledger (ordered by timeEnd) never wraps past midnight.
      const mins = 7 * 60 + Math.floor((slot++ * 660) / perDay[r.visit_date]);
      const fields: Record<string, unknown> = {
        'form.meta.instanceID': uuid('rutf-synth:' + r.visit_id),
        'form.meta.timeEnd': `${r.visit_date.slice(0, 10)}T${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}:00.000+01:00`,
      };
      const form = (r.form || '').trim();
      if (form === 'Screening' || form === 'Visit Form') {
        const given = n(r.d1) || n(r.d2);
        const take = given + n(r.app) + n(r.scr);
        if (bal === null) { bal = OPENING; totals.opening += OPENING; }
        if (dropAt.has(si) && bal >= 14 + take) { bal -= 14; totals.drops += 14; }
        if (bal < Math.max(take, 28)) { bal += RESTOCK; totals.restocks++; }
        fields['form.var.stock_available'] = bal;
        bal -= take;
        totals.given += take;
        fields['form.var.new_stock_balance'] = bal;
        const [lat, lon] = point(u, r.entity_id || r.visit_id);
        const g = form === 'Screening' ? 'form.visit_metadata.gps_block' : 'form.gps_block';
        fields[g + '.normalized_lat'] = lat;
        fields[g + '.normalized_lon'] = lon;
        totals.gps++;
        si++;
      }
      visits.push({ visit_id: r.visit_id, fields });
    }
    totals.held += bal || 0;
  }
  return { visits, totals };
}

const SQL = (off: number) => `WITH raw AS (SELECT visit_id, username, visit_date, entity_id, form_json -> 'form' AS f FROM visits WHERE opportunity_id = ${OPPORTUNITY} OFFSET 0)
SELECT visit_id, username, visit_date::text AS visit_date, entity_id, f #>> '{@name}' AS form,
 f #>> '{rutf_dispensing,rutf_sachets_dispensed}' AS d1, f #>> '{visit_1,rutf_dispensing,rutf_sachets_dispensed}' AS d2,
 f #>> '{var,appetite_test_stock_deduction}' AS app, f #>> '{screening_outcome,rutf_stock_deduction}' AS scr
FROM raw ORDER BY visit_id LIMIT 5000 OFFSET ${off}`;

async function main() {
  const labs = new LabsClient();
  const rows: Row[] = [];
  for (let off = 0; ; off += 5000) {
    const j: any = await labs.raw('data_query', { opportunity_ids: [OPPORTUNITY], sql: SQL(off), max_rows: 5000 });
    const cols: string[] = j.columns.map((c: any) => c.name || c);
    const got = j.rows.map((r: any) => (Array.isArray(r) ? Object.fromEntries(cols.map((c, i) => [c, r[i]])) : r));
    rows.push(...got);
    if (got.length < 5000) break;
  }
  const { visits, totals } = plan(rows);
  console.log(JSON.stringify({ visits: visits.length, ...totals }));
  if (process.argv.includes('--dry-run')) return;
  for (let i = 0; i < visits.length; i += 500) {
    const out: any = await labs.raw('synthetic_visits_patch', { opportunity_id: OPPORTUNITY, visits: visits.slice(i, i + 500) });
    console.log(i, out.visits_patched, out.fields_set);
  }
}

if (process.argv[1] && process.argv[1].endsWith('rutf-stock-gps.ts')) main().catch((e) => { console.error(e); process.exit(1); });
