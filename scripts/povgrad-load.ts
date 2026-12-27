#!/usr/bin/env npx tsx
/**
 * Load apps/povgrad-library/data/*.json into an installed PovGrad library app, up to 200 records of one
 * collection per call (`create_<collection>`, create-many: a call saves all its records or none).
 *
 *   npx tsx scripts/povgrad-load.ts --workspace connect                 # dry run: what it would create
 *   CANOPY_TOKEN=<pat> npx tsx scripts/povgrad-load.ts --workspace connect --apply [--replace] [--base https://canopy.dimagi.com] [--draft <id>]
 *   --replace first removes every record already in the app's collections (an earlier load or version), then loads.
 *
 * The token is a canopy-web PAT of someone holding the app's `editor` role. References are
 * natural keys, so order does not matter for correctness; library records go first so a page
 * opened mid-load reads something whole. It does not skip records that already exist: load
 * into a fresh install (or a draft's test copy with --draft).
 */
import { COLLECTIONS } from './povgrad/manifest-spec.js';
import { loadLib } from './povgrad/lib.js';
// @ts-expect-error plain JS module
import { CREATE_MANY_LIMIT } from '../apps/povgrad-library/web/src/logic.js';

const ORDER = ['phases', 'components', 'variants', 'choices', 'blocks', 'doc_texts', 'open_questions',
  'programs', 'program_components', 'program_overrides', 'script_uses', 'criteria', 'program_lessons',
  'specifics', 'program_changes', 'import_flags', 'library_rules'];

async function main() {
  const args = process.argv.slice(2);
  const opt = (n: string, d = '') => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
  const ws = opt('--workspace');
  if (!ws) throw new Error('--workspace is required');
  const base = opt('--base', 'https://canopy.dimagi.com').replace(/\/$/, '');
  const draft = opt('--draft');
  const apply = args.includes('--apply');
  const token = process.env.CANOPY_TOKEN || '';
  if (apply && !token) throw new Error('CANOPY_TOKEN is required with --apply');
  const lib = loadLib();
  const missing = Object.keys(COLLECTIONS).filter((c) => !ORDER.includes(c));
  if (missing.length) throw new Error(`load order misses: ${missing.join(', ')}`);
  const replace = args.includes('--replace');
  const api = (path: string, init: RequestInit = {}) => fetch(`${base}/api/workspace-apps/${ws}/povgrad-library/${path}`, {
    ...init, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(init.headers || {}) },
  });
  if (replace) {
    for (const c of [...ORDER].reverse()) {
      const res = await api(`query?collection=${c}&limit=2000${draft ? `&draft=${draft}` : ''}`);
      if (!res.ok) throw new Error(`query ${c} failed (${res.status}): ${(await res.text()).slice(0, 300)}`);
      const body = await res.json();
      const rows: { id: number | string }[] = Array.isArray(body) ? body : (body.records ?? body.items ?? []);
      console.log(`${c}: ${apply ? 'removing' : 'would remove'} ${rows.length}`);
      if (!apply) continue;
      for (const r of rows) {
        const del = await api(`actions/delete_${c}${draft ? `?draft=${draft}` : ''}`, { method: 'POST', body: JSON.stringify({ record: r.id, input: {} }) });
        if (!del.ok) throw new Error(`delete_${c} ${r.id} failed (${del.status}): ${(await del.text()).slice(0, 300)}`);
      }
    }
  }
  let total = 0;
  for (const c of ORDER) {
    const rows = lib[c] || [];
    total += rows.length;
    console.log(`${c}: ${rows.length}`);
    if (!apply) continue;
    for (let i = 0; i < rows.length; i += CREATE_MANY_LIMIT) {
      const res = await api(`actions/create_${c}/create-many${draft ? `?draft=${draft}` : ''}`, {
        method: 'POST', body: JSON.stringify({ inputs: rows.slice(i, i + CREATE_MANY_LIMIT) }),
      });
      if (!res.ok) throw new Error(`create_${c} failed (${res.status}): ${(await res.text()).slice(0, 300)}`);
    }
  }
  console.log(`${apply ? 'created' : 'would create'} ${total} records`);
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
