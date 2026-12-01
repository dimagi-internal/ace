import { CommCareBackend, type CommCareSession } from './backends/commcare.js';
import { ApiKeyHqSession } from './backends/apikey-hq-session.js';
import { PasswordHqSession, hqClusterCredKeys } from './backends/password-hq-session.js';
import type { HqClusterConfig, HqClusterRegistry, HqServer } from './hq-clusters.js';

/**
 * Build one `CommCareBackend` per configured HQ cluster (dimagi-internal/ace#3299, #3313).
 *
 * - The cluster Connect's OAuth signs in through (`sharedServer`, US today)
 *   keeps the shared Connect `PlaywrightSession` — unchanged.
 * - Any other cluster with `ACE_HQ_<SERVER>_USERNAME` + `_PASSWORD` gets a
 *   `PasswordHqSession`: a direct sign-in to that HQ with its own cookie file,
 *   so session-only views (release, make_build, form source/patch, copy_app,
 *   multimedia, api_keys) work there, with the same re-login-on-expiry as US.
 *   Its API key (if set) still goes to the backend for Tastypie reads that
 *   require `Authorization: ApiKey`.
 * - A cluster with a username + API key but no password keeps the API-key
 *   session; a session-only view on it fails with an error naming the
 *   missing `ACE_HQ_<SERVER>_*` keys.
 */
export interface CommCareRegistryDeps {
  makePasswordSession?: (cfg: HqClusterConfig & { username: string; password: string }) => CommCareSession & { close(): Promise<void> };
  makeApiKeySession?: (
    cfg: HqClusterConfig & { username: string; apiKey: string },
    missingForWebSession: string[],
  ) => CommCareSession & { close(): Promise<void> };
}

export interface CommCareRegistryInput {
  clusters: HqClusterRegistry;
  sharedServer: HqServer;
  sharedSession: CommCareSession;
  /** Fallbacks for the shared cluster when it has no registry block. */
  sharedBaseUrl: string;
  sharedUsername?: string;
  sharedApiKey?: string;
}

export interface CommCareRegistry {
  registry: Map<HqServer, CommCareBackend>;
  /** Sessions this builder opened (not the shared one); close on shutdown. */
  sessions: Array<{ close(): Promise<void> }>;
}

export function buildCommCareRegistry(input: CommCareRegistryInput, deps: CommCareRegistryDeps = {}): CommCareRegistry {
  const makePassword = deps.makePasswordSession ?? ((cfg) => new PasswordHqSession({
    server: cfg.server,
    baseUrl: cfg.baseUrl,
    username: cfg.username,
    password: cfg.password,
  }));
  const makeApiKey = deps.makeApiKeySession ?? ((cfg, missing) => new ApiKeyHqSession({
    baseUrl: cfg.baseUrl,
    username: cfg.username,
    apiKey: cfg.apiKey,
    server: cfg.server,
    missingForWebSession: missing,
  }));

  const registry = new Map<HqServer, CommCareBackend>();
  const sessions: Array<{ close(): Promise<void> }> = [];
  const sharedCfg = input.clusters.clusters.get(input.sharedServer);
  registry.set(input.sharedServer, new CommCareBackend({
    baseUrl: sharedCfg?.baseUrl ?? input.sharedBaseUrl,
    session: input.sharedSession,
    hqUsername: sharedCfg?.username ?? input.sharedUsername,
    hqApiKey: sharedCfg?.apiKey ?? input.sharedApiKey,
  }));

  for (const cfg of input.clusters.clusters.values()) {
    if (cfg.server === input.sharedServer) continue;
    let session: (CommCareSession & { close(): Promise<void> }) | undefined;
    if (cfg.username && cfg.password) {
      session = makePassword({ ...cfg, username: cfg.username, password: cfg.password });
    } else if (cfg.username && cfg.apiKey) {
      const keys = hqClusterCredKeys(cfg.server);
      session = makeApiKey({ ...cfg, username: cfg.username, apiKey: cfg.apiKey }, [keys.password]);
    }
    if (!session) continue; // neither a web login nor an API key — not reachable
    sessions.push(session);
    registry.set(cfg.server, new CommCareBackend({
      baseUrl: cfg.baseUrl,
      session,
      hqUsername: cfg.username,
      hqApiKey: cfg.apiKey,
    }));
  }
  return { registry, sessions };
}
