/**
 * Session-based commcare_* atoms on a non-Connect HQ cluster (EU) —
 * dimagi-internal/ace#3299 and #3313.
 *
 * Before: every non-shared cluster got an `ApiKeyHqSession`, HQ's session-only
 * views (release, make_build, form source/patch, copy_app, multimedia,
 * api_keys) 302'd it to login, and the error read "Connect session expired and
 * ACE_HQ_USERNAME/ACE_HQ_PASSWORD are not set" — false, with EU creds set.
 *
 * After (`mcp/connect/hq-backends.ts`): a cluster with ACE_HQ_<C>_USERNAME +
 * _PASSWORD signs in to its own HQ (`PasswordHqSession`, own cookie file,
 * same re-login on expiry); one with only an API key fails a session-only
 * view with an error naming the missing key. The US path is unchanged.
 *
 * HTTP is faked: the login seam returns a request context that records every
 * URL and carries cookies for its own host.
 */
import { describe, it, expect, vi } from 'vitest';
import * as os from 'os';
import * as path from 'path';
import * as fs from 'fs';
import { buildHqClusterRegistry } from '../../../../mcp/connect/hq-clusters.js';
import { buildCommCareRegistry } from '../../../../mcp/connect/hq-backends.js';
import { PasswordHqSession } from '../../../../mcp/connect/backends/password-hq-session.js';
import { ApiKeyHqSession } from '../../../../mcp/connect/backends/apikey-hq-session.js';
import { SessionExpiredError } from '../../../../mcp/connect/errors.js';

const RELEASE = { domain: 'connect-demo', app_id: 'app1', build_id: 'build1' };

/** A fake APIRequestContext. `postStatuses` is consumed one per POST (302 = login redirect). */
function fakeRequest(host: string, postStatuses: number[] = [200]) {
  const urls: string[] = [];
  const csrfSent: string[] = [];
  const request = {
    get: vi.fn(async (url: string) => {
      urls.push(url);
      return { status: () => 200, text: async () => '', headers: () => ({}) };
    }),
    post: vi.fn(async (url: string, opts: { headers?: Record<string, string> }) => {
      urls.push(url);
      csrfSent.push(opts.headers?.['X-CSRFToken'] ?? '');
      const status = postStatuses.length > 1 ? postStatuses.shift()! : postStatuses[0];
      return {
        status: () => status,
        text: async () => JSON.stringify({ is_released: true, latest_released_version: 7 }),
        headers: () => (status === 302 ? { location: '/accounts/login/?next=/a/connect-demo/' } : {}),
      };
    }),
    storageState: vi.fn(async () => ({
      cookies: [{ name: 'csrftoken', value: `csrf-${host}`, domain: host }],
    })),
  };
  return { request, urls, csrfSent };
}

function env(extra: Record<string, string> = {}) {
  return {
    ACE_HQ_BASE_URL: 'https://www.commcarehq.org',
    ACE_HQ_USERNAME: 'ace-us@example.org',
    ACE_HQ_PASSWORD: 'us-pass',
    ACE_HQ_API_KEY: 'us-key',
    ...extra,
  };
}

const EU_CREDS = {
  ACE_HQ_EU_USERNAME: 'ace-eu@example.org',
  ACE_HQ_EU_PASSWORD: 'eu-pass',
  ACE_HQ_EU_API_KEY: 'eu-key',
};

function usShared() {
  const us = fakeRequest('www.commcarehq.org');
  const sharedSession = { getContext: async () => ({ request: us.request as never }), invalidate: async () => {} };
  return { us, sharedSession };
}

describe('EU commcare_* atoms sign in to EU HQ with the EU creds (ace#3299, #3313)', () => {
  it('a session-only atom on server eu hits eu.commcarehq.org with the EU cookie session', async () => {
    const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hq-eu-'));
    const logins: Array<{ baseUrl: string; username: string; password: string; statePath: string }> = [];
    const eu = fakeRequest('eu.commcarehq.org');
    const { us, sharedSession } = usShared();

    const { registry, sessions } = buildCommCareRegistry(
      {
        clusters: buildHqClusterRegistry(env(EU_CREDS)),
        sharedServer: 'us',
        sharedSession,
        sharedBaseUrl: 'https://www.commcarehq.org',
      },
      {
        makePasswordSession: (cfg) => new PasswordHqSession({
          server: cfg.server, baseUrl: cfg.baseUrl, username: cfg.username, password: cfg.password, stateDir,
          login: async (o) => { logins.push(o); return { request: eu.request as never, close: async () => {} }; },
        }),
      },
    );

    expect(sessions[0]).toBeInstanceOf(PasswordHqSession);
    const res = await registry.get('eu')!.releaseBuild(RELEASE);
    expect(res.is_released).toBe(true);

    expect(logins).toHaveLength(1);
    expect(logins[0]).toMatchObject({ baseUrl: 'https://eu.commcarehq.org', username: 'ace-eu@example.org', password: 'eu-pass' });
    expect(logins[0].statePath).toBe(path.join(stateDir, 'hq-session-eu.json'));
    expect(eu.urls.length).toBeGreaterThan(0);
    expect(eu.urls.every((u) => u.startsWith('https://eu.commcarehq.org/'))).toBe(true);
    expect(eu.csrfSent).toEqual(['csrf-eu.commcarehq.org']);
    expect(us.urls).toEqual([]); // the US/Connect jar is never touched
  });

  it('re-logs in once on a login redirect, like US', async () => {
    const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hq-eu-'));
    const statePath = path.join(stateDir, 'hq-session-eu.json');
    fs.writeFileSync(statePath, '{"cookies":[]}');
    const first = fakeRequest('eu.commcarehq.org', [302]);
    const second = fakeRequest('eu.commcarehq.org', [200]);
    const contexts = [first, second];
    let logins = 0;
    const session = new PasswordHqSession({
      server: 'eu', baseUrl: 'https://eu.commcarehq.org', username: 'u', password: 'p', stateDir,
      login: async () => { const c = contexts[logins++]; return { request: c.request as never, close: async () => {} }; },
    });
    const { registry } = buildCommCareRegistry(
      { clusters: buildHqClusterRegistry(env(EU_CREDS)), sharedServer: 'us', sharedSession: usShared().sharedSession, sharedBaseUrl: 'https://www.commcarehq.org' },
      { makePasswordSession: () => session },
    );
    const res = await registry.get('eu')!.releaseBuild(RELEASE);
    expect(res.is_released).toBe(true);
    expect(logins).toBe(2);
    expect(fs.existsSync(statePath)).toBe(false); // invalidate dropped the stale EU cookies
  });

  it('a second login page after re-login names the EU keys, never "ACE_HQ_USERNAME/ACE_HQ_PASSWORD are not set"', async () => {
    const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hq-eu-'));
    const session = new PasswordHqSession({
      server: 'eu', baseUrl: 'https://eu.commcarehq.org', username: 'ace-eu@example.org', password: 'p', stateDir,
      login: async () => ({ request: fakeRequest('eu.commcarehq.org', [302]).request as never, close: async () => {} }),
    });
    const { registry } = buildCommCareRegistry(
      { clusters: buildHqClusterRegistry(env(EU_CREDS)), sharedServer: 'us', sharedSession: usShared().sharedSession, sharedBaseUrl: 'https://www.commcarehq.org' },
      { makePasswordSession: () => session },
    );
    const err = await registry.get('eu')!.releaseBuild(RELEASE).then(() => new Error("expected a rejection"), (e) => e as Error);
    expect(err).toBeInstanceOf(Error);
    expect(err.message).toContain('ACE_HQ_EU_USERNAME / ACE_HQ_EU_PASSWORD are set');
    expect(err.message).not.toContain('are not set');
  });

  it('missing EU password → the API-key session fails a session-only view naming ACE_HQ_EU_PASSWORD, without retrying', async () => {
    const eu = fakeRequest('eu.commcarehq.org', [302]);
    let contexts = 0;
    const { registry } = buildCommCareRegistry(
      {
        clusters: buildHqClusterRegistry(env({ ACE_HQ_EU_USERNAME: 'ace-eu@example.org', ACE_HQ_EU_API_KEY: 'eu-key' })),
        sharedServer: 'us',
        sharedSession: usShared().sharedSession,
        sharedBaseUrl: 'https://www.commcarehq.org',
      },
      {
        makeApiKeySession: (cfg, missing) => {
          const s = new ApiKeyHqSession({ baseUrl: cfg.baseUrl, username: cfg.username, apiKey: cfg.apiKey, server: cfg.server, missingForWebSession: missing });
          s.getContext = async () => { contexts++; return { request: eu.request as never }; };
          return s;
        },
      },
    );
    const err = await registry.get('eu')!.releaseBuild(RELEASE).then(() => new Error("expected a rejection"), (e) => e as Error);
    expect(err).not.toBeInstanceOf(SessionExpiredError);
    expect(err.message).toContain('server "eu"');
    expect(err.message).toContain('ACE_HQ_EU_PASSWORD is not set');
    expect(err.message).toContain('ACE_HQ_EU_USERNAME / ACE_HQ_EU_PASSWORD');
    expect(err.message).not.toContain('ACE_HQ_USERNAME/ACE_HQ_PASSWORD');
    expect(contexts).toBe(1);
  });

  it('the US path is unchanged: server us uses the shared Connect session on www', async () => {
    const { us, sharedSession } = usShared();
    const makePasswordSession = vi.fn();
    const { registry } = buildCommCareRegistry(
      { clusters: buildHqClusterRegistry(env()), sharedServer: 'us', sharedSession, sharedBaseUrl: 'https://www.commcarehq.org' },
      { makePasswordSession },
    );
    expect([...registry.keys()]).toEqual(['us']);
    await registry.get('us')!.releaseBuild(RELEASE);
    expect(makePasswordSession).not.toHaveBeenCalled(); // US never gets a direct-login session
    expect(us.urls.every((u) => u.startsWith('https://www.commcarehq.org/'))).toBe(true);
    expect(us.csrfSent).toEqual(['csrf-www.commcarehq.org']);
  });

  it('the US shared-session error is still SessionExpiredError (retry contract unchanged)', async () => {
    const us = fakeRequest('www.commcarehq.org', [302]);
    let invalidations = 0;
    const sharedSession = { getContext: async () => ({ request: us.request as never }), invalidate: async () => { invalidations++; } };
    const { registry } = buildCommCareRegistry(
      { clusters: buildHqClusterRegistry(env()), sharedServer: 'us', sharedSession, sharedBaseUrl: 'https://www.commcarehq.org' },
    );
    const err = await registry.get('us')!.releaseBuild(RELEASE).then(() => new Error("expected a rejection"), (e) => e as Error);
    expect(err).toBeInstanceOf(SessionExpiredError);
    expect(invalidations).toBe(1);
  });
});
