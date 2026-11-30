/**
 * PlaywrightBackend reads on an EXPIRED Connect session (dimagi-internal/ace#3312,
 * with closed #3405's extras).
 *
 * Observed: in a long-lived session `connect_list_programs` returned
 * `{programs: [], count: 0}` while a fresh subprocess saw 9 — the scraped GET
 * followed a 302 to `/accounts/login/` and the sign-in page parsed as zero
 * rows. `connect_list_flw_invites` threw a misleading schema error on the same
 * page. A list that reads empty is worse than a failure (`connect-program-setup`
 * would mint a duplicate program).
 *
 * Contract pinned here: a read whose response is the sign-in page either
 * re-logs-in once and returns the real rows, or throws an auth-classed error.
 * It never returns [].
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, it, expect } from 'vitest';
import type { APIRequestContext, APIResponse } from 'playwright';
import {
  PlaywrightBackend,
  SESSION_RETRY_READS,
  assertNotSignInPage,
} from '../../../../mcp/connect/backends/playwright.js';
import type { PlaywrightSession } from '../../../../mcp/connect/auth/playwright-session.js';
import { ConnectLoginRedirectError, SessionExpiredError } from '../../../../mcp/connect/errors.js';
import {
  parseWorkersTable,
  WorkersTableSchemaError,
} from '../../../../lib/connect-flw-invites.js';

const BASE = 'https://connect.dimagi.com';
const ORG = 'ace-pm-org';
const UUID = 'a115e4f2-6af6-401b-8add-8b97af80f43c';

const LIST_HTML = `<html><body><div class="page"><div class="list">
  <div class="flex flex-col p-6" x-data="{showOpp: false, showInviteModal: false}">
    <div class="w-full">
      <p class="card_title">Spark FCAP Facilitation</p>
      <p class="card_description w-full">CBF facilitation program</p>
    </div>
    <button class="button-icon" hx-get="/a/${ORG}/program/${UUID}/edit"></button>
  </div>
</div></div></body></html>`;

// What Connect serves at /accounts/login/ to an anonymous browser: the
// "Login with CommCareHQ" OAuth link, and no app content.
const SIGN_IN_HTML = `<html><head><title>Login</title></head><body>
  <form method="post" action="/accounts/login/"><input name="csrfmiddlewaretoken" value="x"></form>
  <a href="/accounts/commcarehq/login/?process=login">Login with CommCareHQ</a>
</body></html>`;

const WORKERS_HTML = fs.readFileSync(
  path.resolve(import.meta.dirname, '../../../fixtures/connect/workers-table-linked.html'),
  'utf8',
);

type Reply = { kind: 'page'; html: string } | { kind: 'signin-followed' } | { kind: 'signin-302' };

/** Fake request context: replies by path, `signin` paths answer with the sign-in page. */
function fakeRequest(reply: (p: string) => Reply, hits: string[]): APIRequestContext {
  const get = async (p: string) => {
    hits.push(p);
    const r = reply(p);
    if (r.kind === 'signin-302') {
      return {
        status: () => 302,
        url: () => `${BASE}${p}`,
        headers: () => ({ location: `/accounts/login/?next=${p}` }),
        text: async () => '',
      } as unknown as APIResponse;
    }
    if (r.kind === 'signin-followed') {
      // Playwright followed the 302: status 200, final URL is the login page.
      return {
        status: () => 200,
        url: () => `${BASE}/accounts/login/?next=${encodeURIComponent(p)}`,
        headers: () => ({ 'content-type': 'text/html' }),
        text: async () => SIGN_IN_HTML,
      } as unknown as APIResponse;
    }
    return {
      status: () => 200,
      url: () => `${BASE}${p}`,
      headers: () => ({ 'content-type': 'text/html' }),
      text: async () => r.html,
    } as unknown as APIResponse;
  };
  return { get } as unknown as APIRequestContext;
}

/**
 * Fake session: the first context's cookies are expired (every GET lands on the
 * sign-in page); `invalidate()` + `getContext()` yields `fresh`.
 */
function sessionWith(expired: APIRequestContext, fresh: APIRequestContext) {
  let current: APIRequestContext | undefined = expired;
  const calls = { invalidate: 0, getContext: 0 };
  const session = {
    peekRequest: () => current,
    invalidate: async () => {
      calls.invalidate += 1;
      current = undefined;
    },
    getContext: async () => {
      calls.getContext += 1;
      if (!current) current = fresh;
      return { request: current };
    },
  } as unknown as PlaywrightSession;
  return { session, calls };
}

function backend(session: PlaywrightSession | undefined, bare: APIRequestContext) {
  return new PlaywrightBackend({ baseUrl: BASE, csrfToken: 'csrf', request: bare, session });
}

describe('PlaywrightBackend read on an expired session (ace#3312)', () => {
  it('a login redirect on listPrograms re-logs-in once and returns the real rows', async () => {
    const hits: string[] = [];
    const expired = fakeRequest(() => ({ kind: 'signin-followed' }), hits);
    const fresh = fakeRequest((p) => (p === `/a/${ORG}/program/` ? { kind: 'page', html: LIST_HTML } : { kind: 'page', html: '' }), hits);
    const { session, calls } = sessionWith(expired, fresh);

    const out = await backend(session, expired).listPrograms({ organization_slug: ORG });

    expect(out.programs.map((p) => p.id)).toEqual([UUID]);
    expect(calls.invalidate).toBe(1);
  });

  it('a 302-with-Location login (maxRedirects: 0) is detected the same way', async () => {
    const hits: string[] = [];
    const expired = fakeRequest(() => ({ kind: 'signin-302' }), hits);
    const fresh = fakeRequest(() => ({ kind: 'page', html: LIST_HTML }), hits);
    const { session, calls } = sessionWith(expired, fresh);

    const out = await backend(session, expired).listPrograms({ organization_slug: ORG });
    expect(out.programs).toHaveLength(1);
    expect(calls.invalidate).toBe(1);
  });

  it('a sign-in page that persists after re-login THROWS — never []', async () => {
    const hits: string[] = [];
    const expired = fakeRequest(() => ({ kind: 'signin-followed' }), hits);
    const stillExpired = fakeRequest(() => ({ kind: 'signin-followed' }), hits);
    const { session, calls } = sessionWith(expired, stillExpired);

    const err = await backend(session, expired)
      .listPrograms({ organization_slug: ORG })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ConnectLoginRedirectError);
    expect(err).toBeInstanceOf(SessionExpiredError);
    expect(calls.invalidate).toBe(1); // exactly one re-login, no loop
  });

  it('with no session to re-login through, the sign-in page throws', async () => {
    const hits: string[] = [];
    const expired = fakeRequest(() => ({ kind: 'signin-followed' }), hits);
    await expect(
      backend(undefined, expired).listDeliveryTypes({ organization_slug: ORG }),
    ).rejects.toBeInstanceOf(ConnectLoginRedirectError);
  });

  it('listFlwInvites retries past the sign-in page and returns the workers rows (#3405)', async () => {
    const hits: string[] = [];
    const expired = fakeRequest(() => ({ kind: 'signin-followed' }), hits);
    const fresh = fakeRequest(() => ({ kind: 'page', html: WORKERS_HTML }), hits);
    const { session } = sessionWith(expired, fresh);

    const out = await backend(session, expired).listFlwInvites({
      organization_slug: ORG,
      opportunity_id: '123',
    });
    expect(out.invites.length).toBeGreaterThan(0);
  });

  it('concurrent reads on one expired cookie share ONE re-login', async () => {
    const hits: string[] = [];
    const expired = fakeRequest(() => ({ kind: 'signin-followed' }), hits);
    const fresh = fakeRequest(() => ({ kind: 'page', html: LIST_HTML }), hits);
    const { session, calls } = sessionWith(expired, fresh);
    const b = backend(session, expired);

    const outs = await Promise.all([
      b.listPrograms({ organization_slug: ORG }),
      b.listPrograms({ organization_slug: ORG }),
      b.listPrograms({ organization_slug: ORG }),
    ]);
    expect(outs.every((o) => o.programs.length === 1)).toBe(true);
    expect(calls.invalidate).toBe(1);
  });

  it('every list*/get* read atom is routed through the retry wrapper', () => {
    const b = backend(undefined, fakeRequest(() => ({ kind: 'page', html: '' }), []));
    const reads = Object.keys(b).filter((k) => /^(list|get)[A-Z]/.test(k)).sort();
    expect(reads.length).toBeGreaterThan(10);
    expect([...SESSION_RETRY_READS].sort()).toEqual(reads);
  });
});

describe('assertNotSignInPage', () => {
  const res = (status: number, url: string, location?: string) =>
    ({
      status: () => status,
      url: () => url,
      headers: () => (location ? { location } : {}),
    }) as unknown as APIResponse;

  it('ignores a non-login redirect (e.g. the payment-units wizard, ace#1637)', () => {
    expect(() =>
      assertNotSignInPage(res(302, `${BASE}/a/o/opportunity/1/`, '/a/o/opportunity/1/payment_units/create'), BASE, 'GET x'),
    ).not.toThrow();
  });

  it('ignores an ordinary 200 page', () => {
    expect(() => assertNotSignInPage(res(200, `${BASE}/a/o/program/`), BASE, 'GET x')).not.toThrow();
  });

  it('throws on an absolute Location to the sign-in page', () => {
    expect(() =>
      assertNotSignInPage(res(302, `${BASE}/a/o/program/`, `${BASE}/accounts/login/?next=/a/o/program/`), BASE, 'GET x'),
    ).toThrow(ConnectLoginRedirectError);
  });
});

describe('parseWorkersTable on the sign-in page (#3405)', () => {
  it('throws an auth-classed error, not a schema error', () => {
    let err: unknown;
    try {
      parseWorkersTable(SIGN_IN_HTML);
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(ConnectLoginRedirectError);
    expect(err).not.toBeInstanceOf(WorkersTableSchemaError);
  });

  it('still throws the schema error for a non-sign-in page with no table', () => {
    expect(() => parseWorkersTable('<div>something else</div>')).toThrow(WorkersTableSchemaError);
  });
});
