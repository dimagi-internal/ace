/**
 * Load the plugin-data `.env` into `process.env` for a script invoked from a
 * Bash tool call.
 *
 * ## Why this exists
 *
 * Each MCP server calls `dotenvConfig()` at module top level, so an MCP
 * *subprocess* has ACE's secrets. Nothing does that for the parent shell —
 * CLAUDE.md § Gotchas states it plainly: "values are loaded into MCP
 * subprocesses, not the parent shell, so `$ACE_*` in your shell will normally
 * be empty." A skill that runs `npx tsx scripts/<x>.ts` therefore starts with
 * none of them, and any script on that path has to load the file itself.
 *
 * `scripts/run-form-walk.ts` learned this the hard way (ace#993) and carries
 * the loader inline; `scripts/run-content-generator.ts` did not, so
 * `app-media-coverage` step 6 failed with "Set CONTENT_GENERATOR_URL and
 * CONTENT_GENERATOR_API_KEY in the env." on a machine where both were
 * provisioned (ace#1957). The remediation the skill documented,
 * `source ~/.ace/env.sh`, exports exactly one variable (`NOVA_API_KEY`), so
 * an operator who followed it still could not run the script.
 *
 * The gap is per-script, which is why it stayed invisible: the sibling worked.
 * This helper is the shared form so the next script gets it in one line
 * instead of a copied five, and so `loadPluginEnv(import.meta.url)` is a
 * single greppable marker for "this script is Bash-reachable and needs
 * secrets".
 *
 * ## Usage
 *
 *   import { loadPluginEnv } from '../lib/load-plugin-env.js';
 *   loadPluginEnv(import.meta.url);
 *
 * Call it in the module body BEFORE the first `process.env.<SECRET>` read.
 * ESM evaluates every `import` before any module body, so a module you import
 * that reads a secret at ITS top level is still too early — pass the value in
 * rather than reading it there.
 *
 * Existing `process.env` values always win: dotenv never overwrites a key that
 * is already present, so an explicit `export` in the shell still overrides the
 * file, and a deliberately-scrubbed var stays scrubbed.
 *
 * ## Why the banner is ours, and why it is on stderr (ace#2095)
 *
 * dotenv v17 prints `◇ injected env (N) from .env // tip: …` on **stdout**,
 * via `console.log`, unless it is passed `quiet: true`. There is no option to
 * route it to stderr — `lib/main.js` has exactly one sink for it. So a shared
 * helper that leaves it on writes to the stream its callers use for DATA.
 *
 * That is not hypothetical here; ACE has paid for it four times:
 *
 *   - `scripts/plan-avd-pool.ts --json` emitted the banner ahead of its JSON,
 *     so `jq .base` returned `parse error: Invalid numeric literal at line 1,
 *     column 4` (exit 5). Five of dotenv's eight rotating tips contain a `{`,
 *     so the obvious workaround — slice at the first brace — lands INSIDE the
 *     banner rather than at the JSON. That is ace#2095.
 *   - `scripts/doctor-ocs-generation.ts` splices its stdout verbatim into the
 *     orchestrator's `--preflight` YAML; one banner line stopped the snapshot
 *     parsing, with no human in the loop. It now hand-rolls a silent reader,
 *     gated by a test that bans the dotenv import outright.
 *   - `scripts/doctor-nova-scopes.ts` and `scripts/doctor-nova-header.ts`
 *     carry the same hand-rolled parser for the same stated reason.
 *
 * Three scripts paying a per-script tax to route around a shared helper is the
 * tell. So the helper takes the tax once: dotenv is silenced with
 * `quiet: true`, and this module emits its OWN line on **stderr**, which is
 * the stream that exists for exactly this — still visible to a human at a
 * terminal, absent from a pipe.
 *
 * The replacement line is not merely relocated, it answers the question the
 * dotenv one could not. dotenv prints a path relative to `process.cwd()`,
 * which for a plugin-data `.env` is an unreadable `../../../Library/…`; and
 * its `(N)` counts keys newly injected, so a fully-exported shell reports `0`
 * from a file with 40 keys and reads as "nothing loaded". Ours names the
 * absolute path, says whether it came from plugin data or the cwd fallback,
 * and says whether the file was actually there — which is precisely what
 * ace#1957's operator needed and did not get.
 *
 * Suppressing it per-script under `--json` was the rejected alternative: it is
 * per-script, so the next script to grow a `--json` flag re-introduces the
 * bug, and it inverts the normal stream convention.
 *
 * *Enforced:* `test/lib/load-plugin-env-streams.test.ts`.
 */

import { config as dotenvConfig } from 'dotenv';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { installedPluginDataDir, resolvePluginDataDir, logPluginDataDirDiag } from './plugin-data-dir.js';

export interface LoadedPluginEnv {
  /** The `.env` path dotenv was pointed at. */
  path: string;
  /** True when that path is in the installed plugin's DATA dir. */
  fromPluginData: boolean;
  /** True when the file existed and parsed. */
  loaded: boolean;
  /**
   * How many keys the file declared. NOT how many reached `process.env` —
   * dotenv skips a key that is already set, so an exported shell yields a
   * positive count here and zero new injections, which is correct and is the
   * distinction dotenv's own `(N)` blurred.
   */
  keys: number;
}

/**
 * Load `<plugin-data>/.env`. A caller running from a clone rather than the installed
 * plugin cache reads `<cwd>/.env` when there is one, else the installed plugin's: a
 * script run by full path used to find no settings on a machine that had them. When that
 * file is not there, reads the turn's env file, as the MCP servers do: a cloud runner that
 * keeps secrets off disk has no other. Returns
 * where it looked so a caller can name that path in its own error message —
 * "missing" is only actionable if the operator knows which file to look in.
 */
export function loadPluginEnv(callerMetaUrl: string): LoadedPluginEnv {
  const cwdEnv = path.join(process.cwd(), '.env');
  const dataDir = resolvePluginDataDir(callerMetaUrl) ?? (fs.existsSync(cwdEnv) ? null : installedPluginDataDir());
  const envPath = dataDir ? path.join(dataDir, '.env') : cwdEnv;
  const result = dotenvConfig({ path: envPath, quiet: true });
  const info: LoadedPluginEnv = {
    path: envPath,
    fromPluginData: dataDir !== null,
    loaded: result.error === undefined,
    keys: Object.keys(result.parsed ?? {}).length,
  };
  announce(info);
  // Always, as in bootstrapServerEnv: on a cloud runner the plugin .env may hold only ACE's ace-web token.
  loadTurnEnvFile();
  return info;
}

/**
 * The stderr replacement for dotenv's stdout banner. Separate and exported so
 * the stream contract is testable without spawning a process, and so a caller
 * that has already loaded the file can restate it.
 *
 * `process.stderr.write` rather than `console.error`: no formatting, no
 * inspection of arguments, and nothing that could later be captured by a
 * `console` shim a script installs for its own output.
 */
export function announce(info: LoadedPluginEnv, stream: NodeJS.WritableStream = process.stderr): void {
  const origin = info.fromPluginData ? 'plugin data' : 'cwd fallback';
  const body = info.loaded
    ? `read ${info.keys} key(s) from ${info.path} (${origin})`
    : `no .env at ${info.path} (${origin}) — 0 key(s) read`;
  stream.write(`[ace-env] ${body}\n`);
}

/**
 * Load the env file canopy hands a turn, when there is one: `CANOPY_AGENT_ENV_FILE`
 * (a cloud runner's per-turn tmpfs file, used when secrets stay off disk, so
 * `<plugin-data>/.env` is absent or holds only the ace-web token ACE signed in for) or `AGENT_ENV_FILE`. Existing `process.env`
 * values win, as in `loadPluginEnv`. Returns the path read, or null.
 *
 * Why: ace turn 478487fe on cloud-ec2-live (2026-10-30, canopy-web investigation 18)
 * had an empty OCS_API_TOKEN in the ace-ocs MCP process although the vault held it;
 * the server only ever read `<plugin-data>/.env`. The turn file is the copy canopy
 * writes for readers that cannot see the turn's environment.
 */
export function loadTurnEnvFile(env: NodeJS.ProcessEnv = process.env): string | null {
  const file = (env.CANOPY_AGENT_ENV_FILE || env.AGENT_ENV_FILE || '').trim();
  if (!file) return null;
  const result = dotenvConfig({ path: file, quiet: true, processEnv: env as Record<string, string> });
  const loaded = result.error === undefined;
  process.stderr.write(
    `[ace-env] ${loaded ? `read ${Object.keys(result.parsed ?? {}).length} key(s) from` : 'no env file at'} ${file} (turn env)\n`,
  );
  return loaded ? file : null;
}

export interface ServerEnv {
  /** The plugin DATA dir this server resolved, or null in a dev checkout. */
  pluginDataDir: string | null;
  /** The `.env` path dotenv was pointed at (plugin data, else `<cwd>/.env`). */
  pluginEnvPath: string;
  /** The canopy per-turn env file that was read, or null when there was none. */
  turnEnvFile: string | null;
  /** Every env file this server read, in load order — for error messages. */
  envSources: string[];
}

/**
 * The ONE env bootstrap every `mcp/*-server.ts` calls at module top level.
 *
 * Before this, each of the five servers carried its own copy of
 * `resolvePluginDataDir` + `dotenvConfig`, and the cloud-runner fix
 * (`loadTurnEnvFile`, ace turn 478487fe) reached only ace-ocs — so on a runner
 * with secrets off disk the other four started without the turn's secrets.
 *
 * Order and precedence are exactly what ace-ocs did:
 *   1. `[ace-plugin-data-dir]` diagnostic (stderr).
 *   2. `<plugin-data>/.env` (or `<cwd>/.env` in a dev checkout), `quiet: true`
 *      — stdout IS this process's JSON-RPC transport (ace#2114), and dotenv
 *      v17 prints its banner there unless silenced.
 *   3. The canopy per-turn env file, if `CANOPY_AGENT_ENV_FILE` /
 *      `AGENT_ENV_FILE` names one.
 * dotenv never overwrites a key already set, so: exported process env >
 * plugin `.env` > turn env file.
 *
 * The plugin `.env` is still read exactly once, at subprocess start — the
 * assumption `lib/env-freshness.ts` (doctor `env_freshness`) is built on.
 *
 * *Enforced:* `test/mcp/server-boundary-wiring.test.ts`.
 */
export function bootstrapServerEnv(serverName: string, callerMetaUrl: string): ServerEnv {
  logPluginDataDirDiag(serverName, callerMetaUrl);
  const pluginDataDir = resolvePluginDataDir(callerMetaUrl);
  const pluginEnvPath = pluginDataDir
    ? path.join(pluginDataDir, '.env')
    : path.join(process.cwd(), '.env');
  dotenvConfig({ path: pluginEnvPath, quiet: true });
  const turnEnvFile = loadTurnEnvFile();
  return {
    pluginDataDir,
    pluginEnvPath,
    turnEnvFile,
    envSources: [pluginEnvPath, ...(turnEnvFile ? [turnEnvFile] : [])],
  };
}
