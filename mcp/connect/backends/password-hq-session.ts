import * as fs from 'fs';
import * as path from 'path';
import { chromium, type APIRequestContext, type Browser, type BrowserContext } from 'playwright';
import type { CommCareSession } from './commcare.js';
import { HqClusterLoginFailedError, HqClusterSessionExpiredError } from '../errors.js';
import { defaultStateDir, persistStorageState, resolveSavedStorageState } from '../../lib/playwright-session.js';

/**
 * A CCHQ-direct cookie session for an HQ cluster that is NOT the one Connect's
 * OAuth signs in through (EU today; dimagi-internal/ace#3299, #3313).
 *
 * Connect's login bounces through `www.commcarehq.org` only, so the shared
 * `PlaywrightSession` can never hold EU cookies, and an `ApiKeyHqSession`
 * cannot drive HQ's session-only Django views (release, make_build, form
 * source/patch, copy_app, multimedia upload, api_keys) — they 302 to login.
 * This session signs in to `<baseUrl>/accounts/login/` with that cluster's
 * `ACE_HQ_<SERVER>_USERNAME / _PASSWORD` from `buildHqClusterRegistry`,
 * filling the same form `hqOAuthLogin` fills and the same one
 * `scripts/clone-setup-checklist.ts` (`HqClusters`, ace#3297) fills.
 *
 * Its cookies persist per cluster (`~/.ace/hq-session-<server>.json`), never
 * in `connect-session.json`, so the US/Connect jar is untouched. `invalidate()`
 * drops the context and the file, so `CommCareBackend.runWithSessionRetry`
 * re-logs in exactly as it does for US.
 */

export interface PasswordHqSessionOptions {
  server: string;
  baseUrl: string;
  username: string;
  password: string;
  stateDir?: string;
  /**
   * Test seam: sign in and return an authenticated request context. Defaults
   * to a headless Chromium login (`browserLogin`).
   */
  login?: (opts: {
    server: string;
    baseUrl: string;
    username: string;
    password: string;
    statePath: string;
  }) => Promise<{ request: APIRequestContext; close: () => Promise<void> }>;
}

/** The env keys a cluster's web session is read from, e.g. `ACE_HQ_EU_USERNAME`. */
export function hqClusterCredKeys(server: string): { username: string; password: string } {
  const p = `ACE_HQ_${server.toUpperCase()}`;
  return { username: `${p}_USERNAME`, password: `${p}_PASSWORD` };
}

/** Per-cluster cookie file, distinct from Connect's `connect-session.json`. */
export function hqClusterStateFile(server: string, stateDir = defaultStateDir()): string {
  return path.join(stateDir, `hq-session-${server.toLowerCase()}.json`);
}

async function browserLogin(o: {
  server: string;
  baseUrl: string;
  username: string;
  password: string;
  statePath: string;
}): Promise<{ request: APIRequestContext; close: () => Promise<void> }> {
  const browser: Browser = await chromium.launch({ headless: true });
  let context: BrowserContext | undefined;
  try {
    context = await browser.newContext({
      storageState: resolveSavedStorageState(o.statePath),
      baseURL: o.baseUrl,
    });
    // HQ redirects /accounts/login/ away when the saved cookies are live.
    const probe = await context.request.get(`${o.baseUrl}/accounts/login/`, { maxRedirects: 0 });
    if (probe.status() !== 302) {
      const page = await context.newPage();
      try {
        await page.goto(`${o.baseUrl}/accounts/login/`);
        await page.fill('input[name="auth-username"]', o.username);
        await page.fill('input[name="auth-password"]', o.password);
        await Promise.all([
          page.waitForURL((u) => !new URL(u).pathname.startsWith('/accounts/login'), { timeout: 30_000 }),
          page.locator('button:has-text("Sign In"):visible').first().click(),
        ]);
      } catch (e) {
        throw new HqClusterLoginFailedError(o.server, o.baseUrl, o.username, (e as Error).message.split('\n')[0]);
      } finally {
        await page.close().catch(() => {});
      }
      await persistStorageState(context, o.statePath);
    }
  } catch (e) {
    await browser.close().catch(() => {});
    throw e;
  }
  const ctx = context;
  return { request: ctx.request, close: () => browser.close().catch(() => {}) };
}

export class PasswordHqSession implements CommCareSession {
  private live?: { request: APIRequestContext; close: () => Promise<void> };

  constructor(private readonly opts: PasswordHqSessionOptions) {}

  get server(): string {
    return this.opts.server;
  }

  private statePath(): string {
    return hqClusterStateFile(this.opts.server, this.opts.stateDir);
  }

  async getContext(): Promise<{ request: APIRequestContext }> {
    if (!this.live) {
      const login = this.opts.login ?? browserLogin;
      this.live = await login({
        server: this.opts.server,
        baseUrl: this.opts.baseUrl,
        username: this.opts.username,
        password: this.opts.password,
        statePath: this.statePath(),
      });
    }
    return { request: this.live.request };
  }

  async invalidate(): Promise<void> {
    await this.close();
    try { fs.rmSync(this.statePath(), { force: true }); } catch { /* ignore */ }
  }

  /** A fresh sign-in still landed on HQ's login page. */
  loginRedirectAfterRetry(): Error {
    return new HqClusterSessionExpiredError(this.opts.server, this.opts.baseUrl, this.opts.username);
  }

  async close(): Promise<void> {
    const live = this.live;
    this.live = undefined;
    try { await live?.close(); } catch { /* ignore */ }
  }
}
