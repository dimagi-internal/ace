#!/usr/bin/env npx tsx
/**
 * Publish the RUTF demo's data-review pieces to labs (synthetic opportunity 10243):
 *
 *   npx tsx scripts/edesia-demo/rutf-publish.ts patch       # apply rutf-showcase.ts's patch (synthetic_visits_patch)
 *   npx tsx scripts/edesia-demo/rutf-publish.ts dashboard   # create/update the RUTF dashboard workflow from rutf-dashboard.jsx
 *   npx tsx scripts/edesia-demo/rutf-publish.ts manager     # update the synthetic RUTF Manager Dashboard (14628) from rutf-manager-dashboard.jsx
 *   npx tsx scripts/edesia-demo/rutf-publish.ts launcher    # update /labs/p/user/ace/demo/ (whole launcher, RUTF section included) from demo-launcher.jsx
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
// The RUTF stops live in the shared Connect demo launcher (Beth, 21 Dec 2026); /rutf-demo/ was retired.
export const MANAGER_WF = 14628; // "RUTF Manager Dashboard (synthetic)"
export const LAUNCHER = { slug: 'demo' };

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
  if (cmd === 'manager') {
    const code = readFileSync(path.join(HERE, 'rutf-manager-dashboard.jsx'), 'utf8');
    const wf = await labs.raw('workflow_get', { workflow_id: MANAGER_WF, opportunity_id: OPPORTUNITY, include_render_code: false });
    const out = await labs.raw('workflow_update_render_code', {
      workflow_id: MANAGER_WF, opportunity_id: OPPORTUNITY, component_code: code, expected_version: wf.render_code_version,
    });
    console.log(JSON.stringify(out));
    return;
  }
  if (cmd === 'launcher') {
    const code = readFileSync(path.join(HERE, 'demo-launcher.jsx'), 'utf8');
    const out = await labs.raw('personal_page_update', { slug: LAUNCHER.slug, render_code: code, note: 'rutf-publish.ts launcher' });
    console.log(JSON.stringify(out).slice(0, 400));
    return;
  }
  console.error('usage: rutf-publish.ts patch|dashboard|manager|launcher');
  process.exit(2);
}

main().catch((e) => { console.error(e); process.exit(1); });
