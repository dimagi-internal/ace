/**
 * connect_sync_deliver_units: press an opportunity's `Sync Deliver Units` after an app release.
 * Listing deliver units syncs only when none is offered, so a live opportunity never picked up a
 * new form, and ACE scripted Connect's page by hand. Route and messages:
 * dimagi/commcare-connect commcare_connect/opportunity/views/__init__.py `sync_deliver_units`.
 */
import { describe, it, expect } from 'vitest';
import type { APIRequestContext, APIResponse } from 'playwright';
import { PlaywrightBackend } from '../../../../mcp/connect/backends/playwright.js';
import { CompositeBackend } from '../../../../mcp/connect/backends/composite.js';
import { ConnectValidationError, HttpError } from '../../../../mcp/connect/errors.js';
import { readRepo } from '../../../helpers/repo';

const ORG = 'my-pm-org';
const OPP = 'dbff56e1-c3e9-4fd6-8e32-6d794663626b';
const PAGE = `<body hx-headers='{"X-CSRFToken": "tok-from-page"}'></body>`;

type Call = { method: string; url: string; opts?: { headers?: Record<string, string> } };

function backend(status: number, calls: Call[] = [], said = 'Delivery unit sync completed.'): PlaywrightBackend {
  const answer = (s: number, body: string) =>
    ({ status: () => s, headers: () => ({}), url: () => '', text: async () => body }) as unknown as APIResponse;
  const request = {
    get: async (url: string) => (calls.push({ method: 'GET', url }), answer(200, PAGE)),
    post: async (url: string, opts: Call['opts']) => (calls.push({ method: 'POST', url, opts }), answer(status, said)),
  } as unknown as APIRequestContext;
  const b = new PlaywrightBackend({ baseUrl: 'https://connect.dimagi.com', csrfToken: 'stale', request });
  b.listDeliverUnits = async () => (calls.push({ method: 'LIST', url: '' }), { deliver_units: [{ id: 2, server_id: 5112, name: 'Follow-up' }] });
  return b;
}

describe('PlaywrightBackend.syncDeliverUnits', () => {
  it('posts the sync with the page\'s CSRF token, then lists the units Connect now holds', async () => {
    const calls: Call[] = [];
    const res = await backend(200, calls).syncDeliverUnits({ organization_slug: ORG, opportunity_id: OPP });
    expect(calls.map((c) => `${c.method} ${c.url}`.trim())).toEqual([
      `GET /a/${ORG}/opportunity/${OPP}/`,
      `POST /a/${ORG}/opportunity/${OPP}/sync_deliver_units/`,
      'LIST',
    ]);
    expect(calls[1].opts?.headers).toMatchObject({ 'X-CSRFToken': 'tok-from-page', Origin: 'https://connect.dimagi.com' });
    expect(res).toEqual({ organization_slug: ORG, opportunity_id: OPP, deliver_units: [{ id: 2, server_id: 5112, name: 'Follow-up' }] });
  });

  // 400: the app has no build. 502: CommCare HQ did not answer.
  it.each([400, 502, 404])('an HTTP %i is an error, never an empty success', async (status) => {
    await expect(backend(status).syncDeliverUnits({ organization_slug: ORG, opportunity_id: OPP })).rejects.toBeInstanceOf(HttpError);
  });

  it('a web page in answer (Connect sent us to sign in, or home) is not a sync', async () => {
    await expect(backend(200, [], '<!doctype html><html><form action="/accounts/login/">').syncDeliverUnits({ organization_slug: ORG, opportunity_id: OPP }))
      .rejects.toBeInstanceOf(ConnectValidationError);
  });

  it('the composite backend routes it, and the tenancy guard covers it', async () => {
    const playwright = backend(200);
    const composite = new CompositeBackend({ rest: playwright as never, playwright });
    expect((await composite.syncDeliverUnits({ organization_slug: ORG, opportunity_id: OPP })).deliver_units).toHaveLength(1);
    const target = JSON.parse(readRepo('config/tenancy-targets.json')).rules.find((t: { name: string }) => t.name === 'connect-org-writes');
    expect(new RegExp(target.tool_pattern).test('mcp__plugin_ace_ace-connect__connect_sync_deliver_units')).toBe(true);
  });
});
