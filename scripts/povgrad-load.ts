#!/usr/bin/env npx tsx
/**
 * Load apps/povgrad-library/data/*.json into an installed PovGrad library app, one `create_<collection>`
 * action per record (the app's only way to write; a bulk action cannot create).
 *
 *   npx tsx scripts/povgrad-load.ts --workspace connect                 # dry run: what it would create
 *   CANOPY_TOKEN=<pat> npx tsx scripts/povgrad-load.ts --workspace connect --apply [--base https://canopy.dimagi.com] [--draft <id>]
 *
 * The token is a canopy-web PAT of someone holding the app's `editor` role. References are
 * natural keys, so order does not matter for correctness; library records go first so a page
 * opened mid-load reads something whole. It does not skip records that already exist: load
 * into a fresh install (or a draft's test copy with --draft).
 */
import { COLLECTIONS } from './povgrad/manifest-spec.js';
import { loadLib } from './povgrad/lib.js';

const ORDER = ['standards', 'shared_sections', 'library_texts', 'modules', 'options', 'setting_defs', 'scripts', 'lessons',
  'programs', 'program_choices', 'program_settings', 'program_texts', 'script_uses', 'criteria', 'program_lessons',
  'sessions', 'specifics', 'import_flags'];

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
  let total = 0;
  for (const c of ORDER) {
    const rows = lib[c] || [];
    total += rows.length;
    console.log(`${c}: ${rows.length}`);
    if (!apply) continue;
    for (const r of rows) {
      const url = `${base}/api/workspace-apps/${ws}/povgrad-library/actions/create_${c}${draft ? `?draft=${draft}` : ''}`;
      const res = await fetch(url, {
        method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ input: r }),
      });
      if (!res.ok) throw new Error(`create_${c} failed (${res.status}): ${(await res.text()).slice(0, 300)}`);
    }
  }
  console.log(`${apply ? 'created' : 'would create'} ${total} records`);
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
