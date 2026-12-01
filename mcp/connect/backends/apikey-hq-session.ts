import { request as pwRequest, type APIRequestContext } from 'playwright';
import type { CommCareSession } from './commcare.js';
import { HqWebSessionUnavailableError } from '../errors.js';

/**
 * A session-less CommCare HQ "session" authenticated purely by an API key.
 *
 * This is how the ace-connect MCP talks to NON-default HQ clusters (e.g. EU
 * while US stays the shared-session default) without standing up a second
 * browser + OAuth flow. Every request carries `Authorization: ApiKey
 * <username>:<key>`, which CCHQ's Tastypie resources accept and which makes
 * Django's `CsrfViewMiddleware` skip CSRF entirely (no cookie/token dance).
 *
 * It implements the narrow {@link CommCareSession} surface `CommCareBackend`
 * uses (`getContext()` → `{ request }`, `invalidate()`), so the same backend
 * class drives it unchanged. `invalidate()` disposes and lazily rebuilds the
 * request context (harmless for key auth — keys don't expire on a session
 * clock — but keeps the runWithSessionRetry contract intact).
 *
 * Scope note: this covers the REST/Tastypie atoms (reads, lookup tables, users,
 * cases, CCZ download, etc.) which accept API-key auth. HTML-form web views
 * that REQUIRE a logged-in browser session + CSRF (e.g. `commcare_create_domain`,
 * `commcare_delete_app`, multimedia upload) are not reachable this way; those
 * on a non-default cluster need a CCHQ-direct cookie session: a cluster whose
 * `ACE_HQ_<SERVER>_USERNAME/_PASSWORD` are set gets a `PasswordHqSession`
 * instead (`hq-backends.ts`, ace#3299/#3313). This class is only used for a
 * cluster with no password, and a login redirect from it raises
 * `HqWebSessionUnavailableError` naming the missing keys rather than the
 * US-only "ACE_HQ_USERNAME/ACE_HQ_PASSWORD are not set".
 */
export class ApiKeyHqSession implements CommCareSession {
  private ctx?: APIRequestContext;

  constructor(
    private readonly opts: {
      baseUrl: string;
      username: string;
      apiKey: string;
      /** Cluster short-name, for the error a session-only view raises. */
      server?: string;
      /** Env keys that would enable a web session, e.g. ['ACE_HQ_EU_PASSWORD']. */
      missingForWebSession?: string[];
    },
  ) {}

  /** No web session exists to re-login to, so a login redirect is final. */
  webSessionUnavailable(): Error | undefined {
    if (!this.opts.server) return undefined;
    return new HqWebSessionUnavailableError(this.opts.server, this.opts.missingForWebSession ?? []);
  }

  private authHeader(): string {
    return `ApiKey ${this.opts.username}:${this.opts.apiKey}`;
  }

  async getContext(): Promise<{ request: APIRequestContext }> {
    if (!this.ctx) {
      this.ctx = await pwRequest.newContext({
        baseURL: this.opts.baseUrl,
        extraHTTPHeaders: { Authorization: this.authHeader() },
      });
    }
    return { request: this.ctx };
  }

  async invalidate(): Promise<void> {
    try { await this.ctx?.dispose(); } catch { /* ignore */ }
    this.ctx = undefined;
  }

  async close(): Promise<void> {
    try { await this.ctx?.dispose(); } catch { /* ignore */ }
    this.ctx = undefined;
  }
}
