/**
 * Unit tests for `commcare_list_apps` and `commcare_delete_app` — the two
 * HQ atoms added to support `/ace:sweep hq`.
 *
 * Mock pattern mirrors `commcare-make-build.test.ts`: a fake APIRequestContext
 * scripts GET + POST responses; tests assert on URL, body, and headers.
 */
import { describe, it, expect, vi } from 'vitest';
import { CommCareBackend } from '../../../../mcp/connect/backends/commcare.js';
import { SessionExpiredError } from '../../../../mcp/connect/errors.js';

interface FakeResponse {
  status: () => number;
  text: () => Promise<string>;
  headers: () => Record<string, string>;
}

function makeFakeRequest(opts: {
  /** Response scripts for the first GET (refresh path). */
  getStatus?: number;
  getHeaders?: Record<string, string>;
  /** Response scripts for the first POST (delete) or second GET (list). */
  postStatus?: number;
  postBody?: string;
  postHeaders?: Record<string, string>;
  /** CSRF cookie value to surface via storageState. */
  cookieCsrf?: string;
  /** For list: the JSON body to return on GET. */
  listJsonBody?: string;
  listGetStatus?: number;
}) {
  const calls: Array<{ method: 'GET' | 'POST'; url: string; options?: unknown }> = [];
  return {
    calls,
    request: {
      get: vi.fn(async (url: string, options?: unknown) => {
        calls.push({ method: 'GET', url, options });
        // First GET in delete flow returns the listing-page status; in list
        // flow it returns the JSON body directly.
        if (opts.listJsonBody !== undefined) {
          return {
            status: () => opts.listGetStatus ?? 200,
            text: async () => opts.listJsonBody!,
            headers: () => ({}),
          } as FakeResponse;
        }
        return {
          status: () => opts.getStatus ?? 200,
          text: async () => '',
          headers: () => opts.getHeaders ?? {},
        } as FakeResponse;
      }),
      post: vi.fn(async (url: string, options?: unknown) => {
        calls.push({ method: 'POST', url, options });
        return {
          status: () => opts.postStatus ?? 302,
          text: async () => opts.postBody ?? '',
          headers: () => opts.postHeaders ?? { location: '/a/connect-ace-prod/dashboard/' },
        } as FakeResponse;
      }),
      storageState: vi.fn(async () => ({
        cookies: opts.cookieCsrf
          ? [{ name: 'csrftoken', value: opts.cookieCsrf, domain: 'www.commcarehq.org' }]
          : [],
      })),
    },
  };
}

function makeBackend(request: unknown): CommCareBackend {
  const session = {
    getContext: async () => ({ request }),
    invalidate: async () => {},
  };
  return new CommCareBackend({ baseUrl: 'https://www.commcarehq.org', session: session as never });
}

/**
 * ace#3131: the atom used `GET /a/<domain>/api/v0.4/application/`, which
 * dehydrates EVERY app's modules, forms, questions and build history and
 * cannot be paged — HQ's `BaseApplicationResource.Meta` sets
 * `paginator_class = DoesNothingPaginatorCompat`, so `limit`/`offset` are
 * ignored (measured in the issue: `?limit=20` → meta.limit None, all 277 apps,
 * 15.3 MB). On connect-ace-prod 2026-12-01 it was 28 MB in 90.7s for 201 apps,
 * against Playwright's 30s default. HQ's `list_apps` view
 * (`corehq/apps/app_manager/views/cli.py`, url `^api/list_apps/$` under
 * `/a/<domain>/apps/`, `@api_auth()` so session cookies are accepted) returns
 * `get_brief_apps_in_domain` as `{status, applications: [{name, version,
 * app_id, download_url}]}`: the same 201 ids and names, 48 KB in 0.23s,
 * measured the same day with both the API key and the atom's own session
 * cookies.
 */
const LIST_APPS_BODY = JSON.stringify({
  status: 'success',
  applications: [
    { name: 'Turmeric Learn', version: 3, app_id: 'app-1', download_url: 'https://x/ccz?app_id=app-1' },
    { name: 'Turmeric Deliver', version: 1, app_id: 'app-2', download_url: 'https://x/ccz?app_id=app-2' },
  ],
});

describe('CommCareBackend.listApps', () => {
  it('GETs the brief /a/<domain>/apps/api/list_apps/ view, never the unpageable v0.4 resource', async () => {
    const fake = makeFakeRequest({ listJsonBody: LIST_APPS_BODY });
    const backend = makeBackend(fake.request);
    const out = await backend.listApps({ domain: 'connect-ace-prod' });
    expect(out.apps).toEqual([
      { id: 'app-1', name: 'Turmeric Learn' },
      { id: 'app-2', name: 'Turmeric Deliver' },
    ]);
    expect(fake.calls).toHaveLength(1);
    expect(fake.calls[0].method).toBe('GET');
    expect(fake.calls[0].url).toBe('https://www.commcarehq.org/a/connect-ace-prod/apps/api/list_apps/');
    expect(fake.calls[0].url).not.toContain('v0.4/application');
  });

  it('passes an explicit per-request timeout instead of inheriting the 30s default', async () => {
    const fake = makeFakeRequest({ listJsonBody: LIST_APPS_BODY });
    await makeBackend(fake.request).listApps({ domain: 'd' });
    const opts = fake.calls[0].options as { timeout?: number; maxRedirects?: number };
    expect(opts.maxRedirects).toBe(0);
    expect(typeof opts.timeout).toBe('number');
    expect(opts.timeout!).toBeGreaterThan(30_000);
  });

  it('retries a transient timeout on the idempotent GET, then succeeds', async () => {
    let n = 0;
    const request = {
      get: vi.fn(async () => {
        n += 1;
        if (n === 1) throw new Error('apiRequestContext.get: Timeout 60000ms exceeded.');
        return { status: () => 200, text: async () => LIST_APPS_BODY, headers: () => ({}) };
      }),
      storageState: vi.fn(async () => ({ cookies: [] })),
    };
    const out = await makeBackend(request).listApps({ domain: 'd' });
    expect(out.apps.map((a) => a.id)).toEqual(['app-1', 'app-2']);
    expect(request.get).toHaveBeenCalledTimes(2);
  });

  it('filters out entries missing app_id', async () => {
    const fake = makeFakeRequest({
      listJsonBody: JSON.stringify({
        status: 'success',
        applications: [{ name: 'orphan-no-id' }, { app_id: 'app-4', name: 'ok' }],
      }),
    });
    const out = await makeBackend(fake.request).listApps({ domain: 'd' });
    expect(out.apps).toEqual([{ id: 'app-4', name: 'ok' }]);
  });

  it('throws when HQ answers 200 with a non-success status (json_error shape)', async () => {
    const fake = makeFakeRequest({ listJsonBody: JSON.stringify({ status: 'error', message: 'boom' }) });
    await expect(makeBackend(fake.request).listApps({ domain: 'd' })).rejects.toThrow(/boom/);
  });

  it('throws on non-200 status', async () => {
    const fake = makeFakeRequest({ listJsonBody: 'forbidden', listGetStatus: 403 });
    const backend = makeBackend(fake.request);
    await expect(backend.listApps({ domain: 'd' })).rejects.toThrow(/403/);
  });

  it('throws SessionExpiredError on 302 to /login/', async () => {
    // listJsonBody is set so the GET branch fires; need to override status + headers
    const fake = {
      calls: [] as Array<{ method: 'GET'; url: string }>,
      request: {
        get: vi.fn(async (url: string) => {
          fake.calls.push({ method: 'GET' as const, url });
          return {
            status: () => 302,
            text: async () => '',
            headers: () => ({ location: '/accounts/login/?next=/a/d/' }),
          };
        }),
        storageState: vi.fn(async () => ({ cookies: [] })),
      } as never,
    };
    const session = {
      getContext: async () => ({ request: fake.request }),
      invalidate: vi.fn(async () => {}),
    };
    const backend = new CommCareBackend({
      baseUrl: 'https://www.commcarehq.org',
      session: session as never,
    });
    // SessionExpiredError triggers a retry, which will also 302 → throw on second
    // attempt. So the final error surfaces; assert it was eventually a SessionExpired
    // by checking that invalidate was called once.
    await expect(backend.listApps({ domain: 'd' })).rejects.toBeInstanceOf(SessionExpiredError);
    expect(session.invalidate).toHaveBeenCalledOnce();
  });
});

describe('CommCareBackend.deleteApp', () => {
  it('POSTs to /a/<domain>/apps/delete_app/<app_id>/ with CSRF header and returns {deleted:true} on 302 to dashboard', async () => {
    const fake = makeFakeRequest({
      cookieCsrf: 'csrf-xyz',
      postStatus: 302,
      postHeaders: { location: '/a/connect-ace-prod/dashboard/' },
    });
    const backend = makeBackend(fake.request);
    const out = await backend.deleteApp({ domain: 'connect-ace-prod', app_id: 'app-1' });
    expect(out).toEqual({ deleted: true });

    // First call: refresh GET to /a/<domain>/apps/
    expect(fake.calls[0].method).toBe('GET');
    expect(fake.calls[0].url).toBe('https://www.commcarehq.org/a/connect-ace-prod/apps/');

    // Second call: POST to delete_app
    const postCall = fake.calls.find((c) => c.method === 'POST');
    expect(postCall?.url).toBe('https://www.commcarehq.org/a/connect-ace-prod/apps/delete_app/app-1/');
    const opts = postCall?.options as { headers: Record<string, string> };
    expect(opts.headers['X-CSRFToken']).toBe('csrf-xyz');
    expect(opts.headers['Content-Type']).toBe('application/x-www-form-urlencoded');
  });

  it('throws SessionExpiredError when delete POST returns 302 to /login/', async () => {
    const fake = makeFakeRequest({
      cookieCsrf: 'csrf-xyz',
      postStatus: 302,
      postHeaders: { location: '/accounts/login/?next=/a/connect-ace-prod/' },
    });
    const session = {
      getContext: async () => ({ request: fake.request }),
      invalidate: vi.fn(async () => {}),
    };
    const backend = new CommCareBackend({
      baseUrl: 'https://www.commcarehq.org',
      session: session as never,
    });
    await expect(
      backend.deleteApp({ domain: 'connect-ace-prod', app_id: 'app-1' }),
    ).rejects.toBeInstanceOf(SessionExpiredError);
    expect(session.invalidate).toHaveBeenCalledOnce();
  });

  it('throws on non-302 status (e.g. 403 from permission check)', async () => {
    const fake = makeFakeRequest({
      cookieCsrf: 'csrf-xyz',
      postStatus: 403,
      postBody: 'Forbidden',
    });
    const backend = makeBackend(fake.request);
    await expect(
      backend.deleteApp({ domain: 'connect-ace-prod', app_id: 'app-1' }),
    ).rejects.toThrow(/403/);
  });
});
