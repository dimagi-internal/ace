/**
 * dimagi-internal/ace#3585 — `connect_get_opportunity` at the HOLDING (NM) org
 * of a cross-org opportunity returned `name: "Connect"` and `''` for
 * `short_description` / `country`.
 *
 * Mechanism (verified against code + upstream):
 *  - Connect's edit view is `opportunity_pm_required`
 *    (`commcare_connect/opportunity/views/__init__.py`, `OpportunityEdit`),
 *    whose gate raises `Http404` for a non-PM org — so at the NM org
 *    `getOpportunity` takes the ace#1461 degrade path and reads the dashboard.
 *  - `parseOpportunityDashboard` took the page's FIRST `<h1>`, which on every
 *    live Connect page is the chrome brand
 *    `<h1 class="text-lg text-brand-deep-purple font-medium">Connect</h1>`
 *    (present in every captured fixture under test/fixtures/connect-html/).
 *  - The degrade path hard-coded `short_description: ''` / `country: ''`.
 *
 * `checkOppPostcondition` then passed `opportunity_readable` on
 * `read back "Connect"`. UNDEFINED MEANS UNKNOWN: a field the read cannot see
 * must come back undefined, and the name must be the dashboard title.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { APIRequestContext, APIResponse } from 'playwright';
import { PlaywrightBackend } from '../../../../mcp/connect/backends/playwright.js';
import { parseOpportunityDashboard } from '../../../../mcp/connect/backends/html-scrape.js';

const fixture = (name: string) =>
  readFileSync(fileURLToPath(new URL(`../../../fixtures/connect-html/${name}`, import.meta.url)), 'utf8');

const NM_DASHBOARD = fixture('ace-nm-org-opp-dashboard-held-by-nm.html');
const OPP_ID = '87873675-e050-41c0-ad9c-f118694d7aa2';
const TITLE = '20261202-1251 · Bednet Use Spot-Check — Two-Visit Household Follow-Up';

describe('parseOpportunityDashboard reads the title, not the chrome brand (ace#3585)', () => {
  it('the fixture really does open with the chrome <h1>Connect</h1>', () => {
    // Premise check: without this the test below would pass vacuously.
    const first = NM_DASHBOARD.match(/<h1[^>]*>([\s\S]*?)<\/h1>/);
    expect(first?.[1]).toBe('Connect');
  });

  it('name is the dashboard title h1, never "Connect"', () => {
    const d = parseOpportunityDashboard(NM_DASHBOARD);
    expect(d.name).toBe(TITLE);
    expect(d.name).not.toBe('Connect');
  });

  it('description is the <p> after the TITLE h1, entity-decoded', () => {
    const d = parseOpportunityDashboard(NM_DASHBOARD);
    expect(d.description).toBe('Field workers register households & return to check bednet use.');
  });

  it('a live captured page with only the chrome h1 yields NO name (unknown), not "Connect"', () => {
    // A real capture: the opportunity LIST page has the chrome <h1>Connect</h1>
    // and no dashboard title.
    const d = parseOpportunityDashboard(fixture('ace-nm-org-opp-list-held-by-nm.html'));
    expect(d.name).toBeUndefined();
  });

  it('still reads the rest of the dashboard', () => {
    const d = parseOpportunityDashboard(NM_DASHBOARD);
    expect(d.program_name).toBe('Bednet Use Spot-Check');
    expect(d.is_test).toBe(true);
    expect(d.end_date).toBe('2027-01-31');
    expect(d.total_budget).toBe('2000');
  });
});

describe('getOpportunity at the holding org (edit form 404) (ace#3585)', () => {
  function backendServing(dashboard: string) {
    const request = {
      get: async (path: string) => {
        const isEdit = path.endsWith('/edit');
        return {
          status: () => (isEdit ? 404 : 200),
          headers: () => ({ 'content-type': 'text/html' }),
          text: async () => (isEdit ? '<html><body>Not found</body></html>' : dashboard),
          url: () => `https://connect.dimagi.com${path}`,
        } as unknown as APIResponse;
      },
    } as unknown as APIRequestContext;
    return new PlaywrightBackend({ baseUrl: 'https://connect.dimagi.com', csrfToken: 'csrf', request });
  }

  it('returns the real name and leaves short_description / country undefined', async () => {
    const opp = await backendServing(NM_DASHBOARD).getOpportunity({
      organization_slug: 'ace-nm-org',
      opportunity_id: OPP_ID,
    });
    expect(opp.name).toBe(TITLE);
    expect(opp.short_description).toBeUndefined();
    expect(opp.country).toBeUndefined();
    expect(opp.is_test).toBe(true);
    expect(opp.dashboard_read).toBe('ok');
  });
});
