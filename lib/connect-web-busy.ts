/**
 * Which pool workers are checked out in connect-web right now — the device
 * path's view of the OTHER lock (docs/superpowers/specs/2026-12-05-test-worker-lease-unification.md).
 *
 * A device sign-in is a PersonalID recovery: it moves the account to the
 * emulator, and connect-web then re-signs-in with the backup code, which signs
 * the device out again (connect-labs#3458). So an auto-pick must not choose a
 * worker someone is actively using in connect-web. This reads the labs MCP
 * `connect_web_workers` (as ACE's labs user) and returns name → holder for
 * every worker in use and NOT idle (`can_take_over` false); an idle checkout
 * may be taken, by connect-web's own rule.
 *
 * Null when there is no LABS_MCP_TOKEN (the check is then skipped). Any
 * failure throws; the caller (TestWorkerCheckout) logs it and picks without it.
 */
export interface ConnectWebBusyOpts {
  url?: string;
  token?: string | null;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export function connectWebBusyChecker(
  opts: ConnectWebBusyOpts = {},
  env: NodeJS.ProcessEnv = process.env,
): (() => Promise<Map<string, string>>) | null {
  const token = opts.token === undefined ? env.LABS_MCP_TOKEN : opts.token;
  if (!token) return null;
  const url = opts.url ?? env.LABS_MCP_URL ?? 'https://labs.connect.dimagi.com/mcp/';
  const fetchImpl = opts.fetchImpl ?? fetch;
  const timeoutMs = opts.timeoutMs ?? 8_000;
  return async () => {
    const res = await fetchImpl(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'connect_web_workers', arguments: {} },
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`connect_web_workers: labs HTTP ${res.status}`);
    return busyFromWorkers(workersOf(text));
  };
}

/** The `connect_web_workers` rows from a JSON or SSE JSON-RPC body. */
export function workersOf(body: string): Array<Record<string, unknown>> {
  const t = body.trim();
  const json = t.startsWith('{')
    ? t
    : t
        .split('\n')
        .filter((l) => l.startsWith('data:'))
        .map((l) => l.slice(5).trim())
        .pop() ?? '{}';
  const rpc = JSON.parse(json) as { result?: { structuredContent?: { workers?: unknown }; isError?: boolean }; error?: unknown };
  if (rpc.error || rpc.result?.isError) throw new Error(`connect_web_workers failed: ${JSON.stringify(rpc.error ?? rpc.result).slice(0, 300)}`);
  const workers = rpc.result?.structuredContent?.workers;
  if (!Array.isArray(workers)) throw new Error('connect_web_workers: no workers in the answer');
  return workers as Array<Record<string, unknown>>;
}

/** name → "held_by (holder)" for every worker in use and not idle. */
export function busyFromWorkers(rows: Array<Record<string, unknown>>): Map<string, string> {
  const out = new Map<string, string>();
  for (const r of rows) {
    if (r.state !== 'in_use' || r.can_take_over === true || typeof r.name !== 'string') continue;
    const who = String(r.held_by ?? 'someone');
    out.set(r.name, r.holder ? `${who} (${r.holder})` : who);
  }
  return out;
}
