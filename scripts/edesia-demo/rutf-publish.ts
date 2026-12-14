#!/usr/bin/env npx tsx
/**
 * Publish the RUTF demo's data-review pieces to labs (synthetic opportunity 10243):
 *
 *   npx tsx scripts/edesia-demo/rutf-publish.ts patch       # apply rutf-showcase.ts's patch (synthetic_visits_patch)
 *   npx tsx scripts/edesia-demo/rutf-publish.ts dashboard   # create/update the RUTF dashboard workflow from rutf-dashboard.jsx
 *   npx tsx scripts/edesia-demo/rutf-publish.ts launcher    # create/update /labs/p/user/ace/rutf-demo/ from rutf-launcher.jsx
 *
 * `dashboard` keeps one workflow (DASHBOARD_WF, once created) and replaces its render.
 */
import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LabsClient } from './clients.js';
import { CHILDREN, OPPORTUNITY, patchPayload } from './rutf-showcase.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const PIPELINE = 14085; // "RUTF visits (sachets, weight, MUAC, photos)" on opportunity 10243
export const DASHBOARD_WF: number | null = Number(process.env.RUTF_DASHBOARD_WF || 14086) || null;
export const LAUNCHER = { slug: 'rutf-demo', people: ['egeoffroy@dimagi.com', 'jjackson@dimagi.com'], scopes: ['dimagi'] };

async function main() {
  const labs = new LabsClient();
  const cmd = process.argv[2];
  if (cmd === 'patch') {
    const out = await labs.raw('synthetic_visits_patch', patchPayload());
    console.log(JSON.stringify(out));
    return;
  }
  if (cmd === 'dashboard') {
    const code = readFileSync(path.join(HERE, 'rutf-dashboard.jsx'), 'utf8');
    const showcase = Object.fromEntries(CHILDREN.map((c) => [c.entity, c.title]));
    const config = { showFilters: false, showSummaryCards: false, renderWhileLoading: true, noPipelineStream: false, showcase };
    if (!DASHBOARD_WF) {
      const out = await labs.raw('workflow_create', {
        opportunity_id: OPPORTUNITY,
        opportunity_ids: [OPPORTUNITY],
        name: 'RUTF Programme (demo)',
        description:
          'RUTF programme on synthetic data: programme, partner, worker and child, phone or desktop (layout=phone|desk). ' +
          'Child view is a visit review with each drawn photo (sachets handed over, empties returned, scale, MUAC) beside the number it records.',
        statuses: [{ id: 'active', label: 'Active', color: 'green' }],
        config,
        pipeline_sources: [{ pipeline_id: PIPELINE, alias: 'visits' }],
        render_code: code,
      });
      console.log(JSON.stringify(out));
      return;
    }
    const wf = await labs.raw('workflow_get', { workflow_id: DASHBOARD_WF, opportunity_id: OPPORTUNITY, include_render_code: false });
    await labs.raw('workflow_update_definition', { workflow_id: DASHBOARD_WF, opportunity_id: OPPORTUNITY, expected_version: wf.version ?? 1, patch: { config } }).catch((e) => console.warn('config:', String(e).slice(0, 300)));
    const out = await labs.raw('workflow_update_render_code', {
      workflow_id: DASHBOARD_WF, opportunity_id: OPPORTUNITY, component_code: code, expected_version: wf.render_code_version,
    });
    console.log(JSON.stringify(out));
    return;
  }
  if (cmd === 'launcher') {
    const code = readFileSync(path.join(HERE, 'rutf-launcher.jsx'), 'utf8');
    const meta = { name: 'RUTF demo', description: 'Launcher for the RUTF demo: data review on a phone and a desktop, the supply chain, and the live phone walkthrough.' };
    const existing = await labs.raw('personal_page_get', { slug: LAUNCHER.slug }).catch(() => null);
    const out = existing
      ? await labs.raw('personal_page_update', { slug: LAUNCHER.slug, ...meta, render_code: code })
      : await labs.raw('personal_page_create', { slug: LAUNCHER.slug, ...meta, render_code: code, people: LAUNCHER.people, scopes: LAUNCHER.scopes });
    console.log(JSON.stringify(out).slice(0, 400));
    return;
  }
  console.error('usage: rutf-publish.ts patch|dashboard|launcher');
  process.exit(2);
}

main().catch((e) => { console.error(e); process.exit(1); });
