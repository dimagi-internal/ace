#!/usr/bin/env node
/**
 * Native `headersHelper` for the connect-labs HTTP MCP server.
 *
 * Claude Code runs this command at connection time and merges the JSON object
 * it prints to stdout into the outbound request headers (docs: "Dynamic headers
 * for custom authentication"). It must print a JSON object of string->string
 * and exit 0.
 *
 * This replaced the old stdio->HTTP proxy (since removed) whose only jobs were
 * forwarding JSON-RPC frames and injecting the Bearer token. With a native
 * `type: "http"` entry, Claude Code handles the transport; this helper only has
 * to produce the auth header.
 *
 * Self-contained on purpose. The helper runs in an unspecified shell + CWD with
 * no guaranteed env-block propagation, so:
 *   - Runtime dep is `node` only (no tsx, no node_modules resolution). That's
 *     why this is `.mjs` with a `#!/usr/bin/env node` shebang rather than a
 *     `tsx` script importing lib/plugin-data-dir.ts.
 *   - We self-derive the plugin DATA dir from this file's own location instead
 *     of trusting `$CLAUDE_PLUGIN_DATA`, which Claude Code does NOT expand in
 *     plugin MCP configs (anthropics/claude-code#9427, still open on 2.1.153).
 *     `${CLAUDE_PLUGIN_ROOT}` IS expanded, so plugin.json points `headersHelper`
 *     at `${CLAUDE_PLUGIN_ROOT}/scripts/labs-auth-headers.mjs`.
 *
 * The derivation mirrors lib/plugin-data-dir.ts::derivePluginDataDir; the test
 * (test/mcp/connect-labs/headers-helper.test.ts) cross-checks the two so they
 * can't drift.
 */

import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Walk an absolute file path looking for `plugins/cache/<mp>/<plugin>/<ver>/`
 * and compose the sibling `plugins/data/<plugin>-<mp>` dir (plugin FIRST, Claude
 * Code's naming; see lib/plugin-data-dir.ts). Returns null when
 * the path isn't inside an installed plugin (e.g. a dev checkout). Mirrors
 * lib/plugin-data-dir.ts::derivePluginDataDir, but takes an already-resolved
 * filesystem path rather than an import.meta.url.
 */
export function derivePluginDataDir(callerPath) {
  const parts = callerPath.split(path.sep);
  for (let i = 0; i < parts.length - 4; i++) {
    if (parts[i] === 'plugins' && parts[i + 1] === 'cache') {
      const marketplace = parts[i + 2];
      const plugin = parts[i + 3];
      const version = parts[i + 4];
      if (!marketplace || !plugin || !version) continue;
      const pluginsRoot = parts.slice(0, i + 1).join(path.sep);
      return path.join(pluginsRoot, 'data', `${plugin}-${marketplace}`);
    }
  }
  return null;
}

/** Extract a single key's value from `.env` file text. Mirrors the proxy's
 * parseEnvFile: skips blanks + `#` comments, splits on the first `=`, strips
 * surrounding quotes. Returns null when the key is absent. */
export function extractTokenFromEnv(envText, key = 'LABS_MCP_TOKEN') {
  for (const line of envText.split('\n')) {
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    if (line.slice(0, eq).trim() !== key) continue;
    return line.slice(eq + 1).trim().replace(/^['"]|['"]$/g, '');
  }
  return null;
}

/** Build the headers object Claude Code merges into the labs request. Empty
 * object when there's no token — never emit a `Bearer undefined`. */
export function buildAuthHeaders(token) {
  if (!token) return {};
  return { Authorization: `Bearer ${token}` };
}

/**
 * Resolve the labs token. Order, matching the retired proxy's loadToken():
 *   1. `LABS_MCP_TOKEN` already in the environment (lets operators override).
 *   1b. `$CANOPY_AGENT_ENV_FILE`, a canopy runner's per-turn env file. A cloud
 *      runner keeps agent secrets off disk, so a unit's home has no `.env` of
 *      ACE's at all, and Claude Code does not pass the secret itself to this
 *      helper. Without it the helper emitted {} and every turn saw connect-labs
 *      as "needs authorization" (cloud-ec2-2, 2026-10-25).
 *   2. `<plugin-data-dir>/.env`, where the data dir is taken from
 *      `$CLAUDE_PLUGIN_DATA` if it's a real path, else self-derived from
 *      `callerPath`.
 *   3. A repo-root `.env` relative to this script (dev-checkout fallback).
 *   4. The canonical installed default `~/.claude/plugins/data/ace-ace/.env`
 *      (worktree-safe last resort). When this helper runs from a *worktree*
 *      checkout, `${CLAUDE_PLUGIN_ROOT}` resolves to the worktree path, so
 *      `derivePluginDataDir` finds no `plugins/cache/<mp>/<plugin>/<ver>`
 *      segment (returns null) AND the dev-root `.env` doesn't exist (the real
 *      env lives under ~/.claude). Without this candidate the helper emits {}
 *      headers, Claude Code connects to labs unauthenticated, the server 406s,
 *      and ZERO connect-labs atoms bind into the session (jjackson/ace#620).
 *      This mirrors bin/ace-doctor's DATA_DIR fallback so the helper's
 *      resolution order is never narrower than doctor's.
 * Steps 2 to 4 are ACE's own files, so they are skipped when the session belongs to
 * another agent (`isAnotherAgentsSession`): this plugin is installed beside every agent,
 * and one with no token of its own must not reach labs as ACE.
 * Returns null when no token is found anywhere.
 */
export function resolveToken(callerPath, env = process.env) {
  if (env.LABS_MCP_TOKEN) return env.LABS_MCP_TOKEN;

  const ownFilesOnly = isAnotherAgentsSession(env);
  const candidates = [];
  if (env.CANOPY_AGENT_ENV_FILE) candidates.push(env.CANOPY_AGENT_ENV_FILE);
  if (!ownFilesOnly) candidates.push(...acesEnvFiles(callerPath, env));

  for (const candidate of candidates) {
    try {
      if (existsSync(candidate)) {
        const tok = extractTokenFromEnv(readFileSync(candidate, 'utf8'));
        if (tok) return tok;
      }
    } catch {
      // Unreadable candidate — keep trying the rest.
    }
  }
  return null;
}

/** The `.env` files that hold ACE's own token (steps 2 to 4 of `resolveToken`). */
function acesEnvFiles(callerPath, env) {
  const candidates = [];
  if (env.CLAUDE_PLUGIN_DATA && env.CLAUDE_PLUGIN_DATA !== '${CLAUDE_PLUGIN_DATA}') {
    candidates.push(path.join(env.CLAUDE_PLUGIN_DATA, '.env'));
  }
  const derived = derivePluginDataDir(callerPath);
  if (derived) candidates.push(path.join(derived, '.env'));
  candidates.push(path.join(path.dirname(callerPath), '..', '.env'));
  const home = env.HOME || homedir();
  if (home) {
    candidates.push(path.join(home, '.claude', 'plugins', 'data', 'ace-ace', '.env'));
  }
  return candidates;
}

/**
 * Is this the session of an agent other than ACE? Canopy names a session's agent in
 * `CANOPY_AGENT` (its slug) and `CANOPY_AGENT_REPO` (`owner/name`, or a checkout path);
 * an instance of ACE under another slug is still ACE, by its repo. With no
 * `CANOPY_AGENT` (a person's own Claude Code) the answer is no.
 */
export function isAnotherAgentsSession(env = process.env) {
  const slug = (env.CANOPY_AGENT || '').trim();
  if (!slug || slug === 'ace') return false;
  const repo = (env.CANOPY_AGENT_REPO || '').trim().replace(/[\\/]+$/, '');
  return repo.split(/[\\/]/).pop() !== 'ace';
}

/** The host-site name canopy-web knows connect-labs by. */
export const LABS_SITE = 'connect-labs';

/**
 * Is this session a canopy turn held on a connect-labs PAGE? There ACE reaches labs
 * only as the person who sent — canopy's `site_tools` / `site_call`, under the
 * act-as-you permission they granted from the page — whoever they are, ACE's owner
 * included. Its own labs login (ace@dimagi-ai.com) must not authenticate this
 * session's native connect-labs MCP, even when a token is on disk.
 *
 *   - cloud runner: `CANOPY_PAGE_SITE=connect-labs` in the turn's environment (the
 *     runner also leaves LABS_MCP_TOKEN out of it);
 *   - laptop runner: emdash starts the session, so the runner leaves
 *     `~/.canopy/page/task/<EMDASH_TASK_NAME>.json` ({site, withheld}).
 */
export function isLabsPageTurn(env = process.env) {
  const site = (env.CANOPY_PAGE_SITE || '').trim();
  if (site) return site === LABS_SITE;
  const task = (env.EMDASH_TASK_NAME || '').trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,200}$/.test(task)) return false;
  const home = env.HOME || homedir();
  try {
    const marker = JSON.parse(
      readFileSync(path.join(home, '.canopy', 'page', 'task', `${task}.json`), 'utf8'),
    );
    const withheld = Array.isArray(marker?.withheld) ? marker.withheld : [];
    return marker?.site === LABS_SITE || withheld.includes('LABS_MCP_TOKEN');
  } catch {
    return false;
  }
}

/** The headers this helper prints: none on a labs page turn, else the session's own token. */
export function headersFor(callerPath, env = process.env) {
  if (isLabsPageTurn(env)) return {};
  return buildAuthHeaders(resolveToken(callerPath, env));
}

function main() {
  const callerPath = fileURLToPath(import.meta.url);
  if (isLabsPageTurn()) {
    process.stderr.write(
      '[labs-auth-headers] a turn on a connect-labs page: labs is reached only as the person ' +
        '(canopy site_tools / site_call); emitting empty headers\n',
    );
    process.stdout.write('{}');
    return;
  }
  const headers = headersFor(callerPath);
  if (!headers.Authorization) {
    process.stderr.write(
      isAnotherAgentsSession()
        ? `[labs-auth-headers] ${process.env.CANOPY_AGENT} has no LABS_MCP_TOKEN of its own, and ` +
            "ACE's is not lent: ask ACE (canopy agent ask --slug ace); emitting empty headers\n"
        : '[labs-auth-headers] LABS_MCP_TOKEN not found in env or .env; emitting empty headers\n',
    );
  }
  process.stdout.write(JSON.stringify(headers));
}

// Compare filesystem paths, not URLs: on Windows import.meta.url is file:///C:/...
// while argv[1] is C:\..., so a `file://${argv[1]}` comparison never matches there
// and the helper exits without printing any headers.
function invokedDirectly() {
  if (!process.argv[1]) return false;
  let argvPath = path.resolve(process.argv[1]);
  try {
    argvPath = realpathSync(argvPath);
  } catch {
    // keep the resolved path
  }
  return fileURLToPath(import.meta.url) === argvPath;
}

if (invokedDirectly()) {
  main();
}
