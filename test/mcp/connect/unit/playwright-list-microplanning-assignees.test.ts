/**
 * Contract tests for connect_list_microplanning_assignees (CON-597,
 * connect-labs#3561): the OpportunityAccess id ↔ username map that Connect's
 * token `work_areas/bulk_update/` needs, read from the `assignees-data`
 * json_script on `/a/<org>/microplanning/<opp>/?assignment_mode=1`.
 *
 * Fixture: the block captured LIVE on 2026-12-10 from opp 2554
 * (test/fixtures/connect-html/microplanning-assignment-mode-assignees.html).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';
import type { APIRequestContext, APIResponse } from 'playwright';
import { PlaywrightBackend } from '../../../../mcp/connect/backends/playwright.js';
import { CompositeBackend } from '../../../../mcp/connect/backends/composite.js';
import { HttpError } from '../../../../mcp/connect/errors.js';
import { CAPABILITY_MAP } from '../../../../mcp/connect/capability-map.js';
import {
  parseMicroplanningAssignees,
  MicroplanningAssigneesMissingError,
} from '../../../../lib/connect-microplanning-assignees.js';

const FIXTURE = readFileSync(
  join(__dirname, '..', '..', '..', 'fixtures', 'connect-html', 'microplanning-assignment-mode-assignees.html'),
  'utf8',
);
const ORG = 'ai-demo-space';
const OPP = 'ca669e5b-3159-4006-b82b-152819aa5535';

function makeRequest(status: number, body: string, captured: string[]): APIRequestContext {
  const forbidden = (m: string) => async (url: string) => {
    captured.push(`${m} ${url}`);
    throw new Error(`listMicroplanningAssignees must never ${m}`);
  };
  return {
    get: async (url: string) => {
      captured.push(`GET ${url}`);
      return { status: () => status, headers: () => ({}), text: async () => body } as unknown as APIResponse;
    },
    post: forbidden('POST'),
    put: forbidden('PUT'),
    patch: forbidden('PATCH'),
    delete: forbidden('DELETE'),
    fetch: forbidden('FETCH'),
  } as unknown as APIRequestContext;
}

describe('parseMicroplanningAssignees', () => {
  it('reads the live-captured block into access_id/username/name/user_id', () => {
    expect(parseMicroplanningAssignees(FIXTURE)).toEqual([
      {
        access_id: 16036,
        username: '1277adbd0ceea89e367d',
        name: 'ACE Test',
        user_id: '8c5c926b-19d0-44f1-9eaf-269ac9440ddd',
      },
    ]);
  });

  it('decodes json_script escapes (Django escapes <, >, & as \\u003C…)', () => {
    const html = `<script id="assignees-data" type="application/json">[{"id": 7, "user__name": "A \\u0026 B \\u003Cx\\u003E", "user__username": "u7", "user__user_id": null}]</script>`;
    expect(parseMicroplanningAssignees(html)).toEqual([{ access_id: 7, username: 'u7', name: 'A & B <x>', user_id: null }]);
  });

  it('an empty list is a real answer (no accepted workers)', () => {
    expect(parseMicroplanningAssignees('<script id="assignees-data" type="application/json">[]</script>')).toEqual([]);
  });

  it('a page without the block (not assignment mode) fails loud, never reads as no workers', () => {
    expect(() => parseMicroplanningAssignees('<html><body>map</body></html>')).toThrow(MicroplanningAssigneesMissingError);
  });

  it('a row without an integer id or username fails loud', () => {
    expect(() =>
      parseMicroplanningAssignees('<script id="assignees-data" type="application/json">[{"id": "x", "user__username": "u"}]</script>'),
    ).toThrow(/row 0/);
  });
});

describe('PlaywrightBackend.listMicroplanningAssignees', () => {
  it('GETs the page in assignment mode only, and returns the map', async () => {
    const captured: string[] = [];
    const be = new PlaywrightBackend({ baseUrl: 'https://connect.dimagi.com', csrfToken: 'c', request: makeRequest(200, FIXTURE, captured) });
    const res = await be.listMicroplanningAssignees({ organization_slug: ORG, opportunity_id: OPP });
    expect(captured).toEqual([`GET /a/${ORG}/microplanning/${OPP}/?assignment_mode=1`]);
    expect(res).toEqual({
      organization_slug: ORG,
      opportunity_id: OPP,
      assignees: [{ access_id: 16036, username: '1277adbd0ceea89e367d', name: 'ACE Test', user_id: '8c5c926b-19d0-44f1-9eaf-269ac9440ddd' }],
    });
  });

  it('a non-200 (flag off / not an opportunity admin) raises HttpError', async () => {
    const captured: string[] = [];
    const be = new PlaywrightBackend({ baseUrl: 'https://connect.dimagi.com', csrfToken: 'c', request: makeRequest(404, 'nope', captured) });
    await expect(be.listMicroplanningAssignees({ organization_slug: ORG, opportunity_id: OPP })).rejects.toBeInstanceOf(HttpError);
  });

  it('CompositeBackend routes it to Playwright, and the capability map declares it', async () => {
    const captured: string[] = [];
    const playwright = new PlaywrightBackend({ baseUrl: 'https://connect.dimagi.com', csrfToken: 'c', request: makeRequest(200, FIXTURE, captured) });
    const composite = new CompositeBackend({ rest: playwright as never, playwright });
    const res = await composite.listMicroplanningAssignees({ organization_slug: ORG, opportunity_id: OPP });
    expect(res.assignees).toHaveLength(1);
    expect(CAPABILITY_MAP.list_microplanning_assignees.backend).toBe('PLAYWRIGHT');
  });
});
