/**
 * Contract tests for connect_set_microplanning (CON-597): the per-opportunity
 * microplanning setting Connect shipped on 2026-12-16
 * (dimagi/commcare-connect#1943). Observed live 2026-12-23 on opps 2586/2587:
 * PUT {"enabled": true} answered 200 {"enabled": true}.
 */
import { describe, it, expect } from 'vitest';
import type { APIRequestContext, APIResponse } from 'playwright';
import { PlaywrightBackend } from '../../../../mcp/connect/backends/playwright.js';
import { CompositeBackend } from '../../../../mcp/connect/backends/composite.js';
import { ConnectValidationError, HttpError } from '../../../../mcp/connect/errors.js';
import { CAPABILITY_MAP } from '../../../../mcp/connect/capability-map.js';

const ORG = 'my-pm-org';
const OPP = 'dbff56e1-c3e9-4fd6-8e32-6d794663626b';
const PAGE = `<body hx-headers='{"X-CSRFToken": "tok-from-page"}'></body>`;

type Call = { method: string; url: string; opts?: { data?: unknown; headers?: Record<string, string> } };

function backend(putStatus: number, putBody: string, calls: Call[]): PlaywrightBackend {
  const answer = (status: number, body: string) =>
    ({ status: () => status, headers: () => ({}), url: () => '', text: async () => body }) as unknown as APIResponse;
  const request = {
    get: async (url: string) => (calls.push({ method: 'GET', url }), answer(200, PAGE)),
    put: async (url: string, opts: Call['opts']) => (calls.push({ method: 'PUT', url, opts }), answer(putStatus, putBody)),
  } as unknown as APIRequestContext;
  return new PlaywrightBackend({ baseUrl: 'https://connect.dimagi.com', csrfToken: 'stale', request });
}

describe('PlaywrightBackend.setMicroplanning', () => {
  it('PUTs a JSON boolean with the CSRF token from the page, and returns what Connect reports', async () => {
    const calls: Call[] = [];
    const res = await backend(200, '{"enabled": true}', calls).setMicroplanning({ organization_slug: ORG, opportunity_id: OPP, enabled: true });
    expect(res).toEqual({ organization_slug: ORG, opportunity_id: OPP, enabled: true });
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      `GET /a/${ORG}/opportunity/${OPP}/`,
      `PUT /api/opportunities/${OPP}/microplanning/`,
    ]);
    expect(calls[1].opts?.data).toEqual({ enabled: true });
    expect(calls[1].opts?.headers).toMatchObject({
      'X-CSRFToken': 'tok-from-page',
      Origin: 'https://connect.dimagi.com',
      Referer: `https://connect.dimagi.com/a/${ORG}/opportunity/${OPP}/`,
    });
  });

  it('a 404 (not an admin of a managing org) raises HttpError', async () => {
    await expect(
      backend(404, '{"detail": "Not found."}', []).setMicroplanning({ organization_slug: ORG, opportunity_id: OPP, enabled: true }),
    ).rejects.toBeInstanceOf(HttpError);
  });

  it('turning it off while the program still has the flag fails loud, not as success', async () => {
    await expect(
      backend(200, '{"enabled": true}', []).setMicroplanning({ organization_slug: ORG, opportunity_id: OPP, enabled: false }),
    ).rejects.toBeInstanceOf(ConnectValidationError);
  });

  it('CompositeBackend routes it to Playwright', async () => {
    const playwright = backend(200, '{"enabled": true}', []);
    const composite = new CompositeBackend({ rest: playwright as never, playwright });
    expect((await composite.setMicroplanning({ organization_slug: ORG, opportunity_id: OPP, enabled: true })).enabled).toBe(true);
    expect(CAPABILITY_MAP.set_microplanning.backend).toBe('PLAYWRIGHT');
  });
});
