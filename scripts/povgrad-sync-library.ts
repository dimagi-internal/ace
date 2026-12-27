#!/usr/bin/env npx tsx
/**
 * Bring an installed PovGrad library app's LIBRARY records up to apps/povgrad-library/data/*.json, by natural
 * key, without touching any program's own records (programs, program_components, program_overrides, criteria,
 * script_uses, program_lessons, specifics, program_changes): a live app keeps every program its editors made.
 *
 *   npx tsx scripts/povgrad-sync-library.ts --workspace connect                 # dry run: what would change
 *   npx tsx scripts/povgrad-sync-library.ts --workspace connect --apply [--base https://canopy.dimagi.com]
 *
 * A record whose key the app lacks is created; one whose fields differ is updated (only the fields that differ);
 * nothing is deleted. import_flags have no key: a flag is matched by where and what it says.
 * Auth: CANOPY_TOKEN (an editor's PAT), else the headers `canopy mcp-headers` prints (this session's identity).
 */
import { execFileSync } from 'node:child_process';
import { COLLECTIONS } from './povgrad/manifest-spec.js';
import { loadLib, type Rec } from './povgrad/lib.js';
// @ts-expect-error plain JS module
import { CREATE_MANY_LIMIT } from '../apps/povgrad-library/web/src/logic.js';

export const LIBRARY = ['phases', 'components', 'variants', 'choices', 'blocks', 'doc_texts', 'open_questions', 'library_rules', 'import_flags'];
const keyOf = (c: string, r: Rec) => (c === 'import_flags' ? `${r.source}|${r.location}|${r.issue}` : String(r.key));

/** JSON with its object keys sorted (canopy stores json fields with its own key order). */
const canon = (v: unknown): unknown => (Array.isArray(v) ? v.map(canon) : v && typeof v === 'object'
  ? Object.fromEntries(Object.keys(v as Rec).sort().map((k) => [k, canon((v as Rec)[k])])) : v);

/** A field as a comparable value: absent and empty are the same; JSON compared by content. */
function norm(type: string, v: unknown): string {
  if (v === undefined || v === null || v === '') return type === 'bool' ? 'false' : '';
  if (type === 'json') { let x = v; if (typeof v === 'string') { try { x = JSON.parse(v); } catch { return v; } } return JSON.stringify(canon(x)); }
  if (type === 'bool') return String(!!v);
  if (type === 'number') return String(Number(v));
  return typeof v === 'object' ? JSON.stringify(v) : String(v);
}

/** The writes that make the live rows of one collection match the repo's: [{action, record?, input, key}]. */
export function planSync(collection: string, repo: Rec[], live: Rec[]): { action: string; record?: unknown; input: Rec; key: string }[] {
  const fields = COLLECTIONS[collection].fields as Record<string, { type: string }>;
  const byKey = new Map(live.map((r) => [keyOf(collection, r), r]));
  const out: { action: string; record?: unknown; input: Rec; key: string }[] = [];
  for (const r of repo) {
    const k = keyOf(collection, r);
    const cur = byKey.get(k);
    if (!cur) { out.push({ action: `create_${collection}`, input: Object.fromEntries(Object.keys(fields).filter((f) => r[f] !== undefined).map((f) => [f, r[f]])), key: k }); continue; }
    const diff: Rec = {};
    for (const [f, spec] of Object.entries(fields)) if (r[f] !== undefined && norm(spec.type, r[f]) !== norm(spec.type, cur[f])) diff[f] = r[f];
    if (Object.keys(diff).length) out.push({ action: `update_${collection}`, record: cur.id, input: diff, key: k });
  }
  return out;
}

async function main() {
  const args = process.argv.slice(2);
  const opt = (n: string, d = '') => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
  const ws = opt('--workspace');
  if (!ws) throw new Error('--workspace is required');
  const base = opt('--base', 'https://canopy.dimagi.com').replace(/\/$/, '');
  const apply = args.includes('--apply');
  const headers: Record<string, string> = process.env.CANOPY_TOKEN
    ? { Authorization: `Bearer ${process.env.CANOPY_TOKEN}` }
    : JSON.parse(execFileSync('canopy', ['mcp-headers'], { encoding: 'utf8' }));
  const api = async (path: string, init: RequestInit = {}) => {
    const res = await fetch(`${base}/api/workspace-apps/${ws}/povgrad-library/${path}`, { ...init, headers: { ...headers, 'Content-Type': 'application/json' } });
    if (!res.ok) throw new Error(`${init.method || 'GET'} ${path} failed (${res.status}): ${(await res.text()).slice(0, 300)}`);
    return res.json();
  };
  const lib = loadLib();
  let total = 0;
  for (const c of LIBRARY) {
    let live: Rec[] = [];
    // a collection the installed version does not have yet reads as empty (publish the new version first to write it)
    try { const body = await api(`query?collection=${c}&limit=2000`); live = Array.isArray(body) ? body : (body.records ?? []); } catch (e) {
      if (!/no collection/.test(String(e))) throw e;
      if (apply) throw new Error(`the app has no "${c}" collection: publish the new version first`);
    }
    if (live.length >= 2000) throw new Error(`${c}: 2,000 rows or more live; read it in parts before syncing`);
    const steps = planSync(c, lib[c] || [], live);
    total += steps.length;
    const n = (a: string) => steps.filter((s) => s.action.startsWith(a)).length;
    console.log(`${c}: ${lib[c]?.length ?? 0} in the repo, ${live.length} live → ${n('create')} to create, ${n('update')} to update`);
    for (const s of steps.filter((x) => x.action.startsWith('update'))) console.log(`  update ${s.key}: ${Object.keys(s.input).join(', ')}`);
    if (!apply) continue;
    const creates = steps.filter((s) => s.record == null).map((s) => s.input);
    for (let i = 0; i < creates.length; i += CREATE_MANY_LIMIT) {
      await api(`actions/create_${c}/create-many`, { method: 'POST', body: JSON.stringify({ inputs: creates.slice(i, i + CREATE_MANY_LIMIT) }) });
    }
    for (const s of steps.filter((x) => x.record != null)) await api(`actions/${s.action}`, { method: 'POST', body: JSON.stringify({ record: s.record, input: s.input }) });
  }
  console.log(`${apply ? 'wrote' : 'would write'} ${total} records; no program's records touched`);
}

if (import.meta.url === `file://${process.argv[1]}`) main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
