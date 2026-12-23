/**
 * The ONE tool-error boundary for every ACE stdio MCP server.
 *
 * Born in ace-mobile (dimagi-internal/ace#2223) and lifted here so all five
 * servers share it. The problem it solves: a tool callback that THROWS is
 * caught by the MCP SDK's `McpServer`, which answers with
 * `createToolError(error.message)` — the message and nothing else. Every
 * typed field the throw site authored (`code`, `remediation`, `retryable`,
 * `diagnostics`, a `toJSON()` envelope) is dropped silently. Before this
 * module only ace-mobile was guarded; ace-ocs let `OcsError.retryable` fall
 * through to the SDK, ace-connect's `runAtom` handled three error classes and
 * rethrew the rest, and ace-gdrive / ace-decisions reported their own handled
 * failures WITHOUT `isError: true`, so a failed call read as a success to any
 * client that branches on the flag.
 *
 * Three pieces:
 *
 *   - `ok(data)` / `fail(msg)` — the result helpers. `fail` always sets
 *     `isError: true` and keeps the historical `Error: <msg>` text prefix so
 *     prose that matched it still matches.
 *   - `serializeToolError(e, extras?, opts?)` — a thrown value as a structured
 *     `isError` result. An error with its own `toJSON()` is serialized as that
 *     authored envelope; anything else as `{status:'error', message, code?,
 *     retryable?, remediation?, diagnostics?}`. Includes the stale-plugin-cache
 *     diagnosis (ace#970) when the caller passes its server module URL.
 *   - `installToolErrorGuard(server, opts?)` — interposes on the SERVER's
 *     registration functions so every atom, including ones written later, is
 *     covered. *Enforced:* `test/mcp/tool-error-guard-wiring.test.ts` (all
 *     five servers install it before their first registration) and
 *     `test/mcp/mobile/tool-error-remediation.test.ts` (the behaviour).
 *
 * What the throw site said is kept, with ONE exception: a session. A failed
 * Playwright request puts every request header, the cookie included, in its
 * message, and these results land in a transcript. So every string leaving here
 * goes through `lib/safe-error.ts` (ace#3778). *Enforced:*
 * `test/mcp/tool-error-never-carries-session.test.ts`.
 */
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  isStaleCacheModuleError,
  pluginRootFromCommand,
} from '../../lib/plugin-cache-freshness.js';
import { redactText, redactedJson } from '../../lib/safe-error.js';

/** The MCP `CallToolResult` shape this module emits. Structurally typed so it
 *  satisfies the SDK's callback return type without importing its internals. */
export interface ToolErrorResult {
  // The SDK's `CallToolResult` carries an open index signature; without a
  // matching one here, returning this straight out of a handler fails to
  // typecheck against the SDK's registration callback type.
  [k: string]: unknown;
  content: { type: 'text'; text: string }[];
  isError: true;
}

export interface ToolOkResult {
  [k: string]: unknown;
  content: { type: 'text'; text: string }[];
}

/** A successful result: `data` pretty-printed as JSON in one text block. */
export function ok(data: unknown): ToolOkResult {
  return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
}

/**
 * A handled failure. Keeps the `Error: ` text prefix every gdrive/decisions
 * error has always carried, and — the point — sets `isError: true`, which they
 * never did.
 */
export function fail(msg: string): ToolErrorResult {
  return { content: [{ type: 'text', text: `Error: ${redactText(msg)}` }], isError: true };
}

export interface SerializeOptions {
  /**
   * `import.meta.url` of the calling `mcp/<name>-server.ts`. When set, a
   * module-not-found failure from a subprocess whose plugin-cache directory has
   * since been pruned is retyped as `stale_plugin_cache` (ace#970). Both halves
   * are required: the message alone would mislabel an ordinary missing
   * dependency; the missing directory alone would mislabel any unrelated
   * failure after a prune.
   */
  serverModuleUrl?: string;
}

function staleCacheEnvelope(msg: string, serverModuleUrl: string): Record<string, unknown> | null {
  if (!isStaleCacheModuleError(msg)) return null;
  let parsed: { root: string; version: string } | null = null;
  try {
    parsed = pluginRootFromCommand(fileURLToPath(serverModuleUrl));
  } catch {
    return null;
  }
  if (!parsed || existsSync(parsed.root)) return null;
  return {
    error: 'stale_plugin_cache',
    bound_version: parsed.version,
    bound_root: parsed.root,
    detail: msg,
    remedy:
      'This MCP subprocess is running from a plugin-cache directory that no longer ' +
      'exists (a newer ACE version pruned it). Quit and reopen Claude Code (Cmd-Q) — ' +
      '/reload-plugins does NOT respawn MCP subprocesses. /ace:doctor reports this as ' +
      'cache_freshness.',
  };
}

/**
 * Serialize any thrown value into an MCP error result, preserving the fields
 * the throw site authored.
 *
 * `extras` is merged last so a caller with richer knowledge of its own failure
 * (`mobile_run_recipe` returns the screenshots a dead dispatch did capture —
 * ace#1822) can add to, and where it genuinely knows better override, the
 * generic envelope.
 */
export function serializeToolError(
  e: unknown,
  extras?: Record<string, unknown>,
  opts: SerializeOptions = {},
): ToolErrorResult {
  const err = e as {
    code?: unknown;
    remediation?: unknown;
    diagnostics?: unknown;
    retryable?: unknown;
    toJSON?: unknown;
  } | null;
  const message = e instanceof Error ? e.message : String(e);

  let payload: Record<string, unknown> | null =
    opts.serverModuleUrl ? staleCacheEnvelope(message, opts.serverModuleUrl) : null;

  if (!payload && err && typeof err === 'object' && typeof err.toJSON === 'function') {
    // An error class that authored its own wire shape (ConnectValidationError,
    // BuildRejectedError, CrossOrgCreateUnsupportedError, …). Its envelope IS
    // the contract; keep its fields.
    const authored = (err.toJSON as () => unknown).call(err);
    if (authored && typeof authored === 'object' && !Array.isArray(authored)) {
      payload = { ...(authored as Record<string, unknown>) };
    }
  }

  if (!payload) {
    payload = { status: 'error', message };
    if (typeof err?.code === 'string') payload.code = err.code;
    if (typeof err?.retryable === 'boolean') payload.retryable = err.retryable;
    // Absent (rather than `undefined`) when the throw carried none, so a caller
    // can distinguish "no remedy was written" from "one was written and lost".
    if (typeof err?.remediation === 'string' && err.remediation.length > 0) {
      payload.remediation = err.remediation;
    }
    if (err?.diagnostics && typeof err.diagnostics === 'object') {
      payload.diagnostics = err.diagnostics;
    }
  }
  if (extras) Object.assign(payload, extras);

  return {
    content: [{ type: 'text', text: redactedJson(payload) }],
    isError: true,
  };
}

type AnyToolCallback = (...args: any[]) => unknown;

/**
 * Wrap an MCP tool callback so a throw is serialized with its typed fields
 * instead of being flattened to a bare message by the SDK. A handler that
 * already returns its own `isError` result is untouched — this only intercepts
 * the THROW path.
 */
export function guardToolHandler<H extends AnyToolCallback>(handler: H, opts: SerializeOptions = {}): H {
  return (async (...args: Parameters<H>) => {
    try {
      return await handler(...args);
    } catch (e) {
      return serializeToolError(e, undefined, opts);
    }
  }) as unknown as H;
}

/** The subset of `McpServer` this guard needs. Structural on purpose: tests
 *  install it on a stub, and nothing here depends on the SDK's internals. */
export interface GuardableServer {
  tool: AnyToolCallback;
  registerTool?: AnyToolCallback;
}

/**
 * Install the guard ONCE, on the server, so EVERY registration is covered —
 * including ones written later by someone who never read this file.
 *
 * Interposing on the registration function (rather than wrapping each callback
 * at its call site) keeps every call site byte-identical, which preserves the
 * SDK's contextual typing of destructured handler args and keeps
 * `lib/atom-schema-parser.ts` / `test/mcp/registration-coverage.test.ts`
 * (both key on the literal registration shape) working unchanged.
 *
 * MUST be called before the first registration; the guard only wraps callbacks
 * passed after it is installed. Install it AFTER the identity gate, so the gate
 * stays the outermost layer.
 */
export function installToolErrorGuard(server: GuardableServer, opts: SerializeOptions = {}): void {
  for (const method of ['tool', 'registerTool'] as const) {
    const original = server[method];
    if (typeof original !== 'function') continue;
    const bound = original.bind(server) as AnyToolCallback;
    // The callback is always the LAST argument, in every registration form the
    // SDK accepts — (name, schema, cb) and (name, description, schema, cb) alike.
    server[method] = ((...args: unknown[]) => {
      const last = args[args.length - 1];
      if (typeof last === 'function') {
        args[args.length - 1] = guardToolHandler(last as AnyToolCallback, opts);
      }
      return bound(...args);
    }) as AnyToolCallback;
  }
}
