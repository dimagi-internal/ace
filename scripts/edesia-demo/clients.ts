/**
 * The two systems the Edesia demo reset talks to, reached through ACE's own
 * surfaces (never re-implemented here):
 *
 * - **ace-connect** (Connect + CommCare HQ atoms): the real MCP server
 *   (`mcp/connect-server.ts`) spawned over stdio, so every guard the atoms
 *   carry (name prefix, existing-name refusal, budget checks) applies.
 * - **connect-labs** (connect_web_* worker actions, messaging_*): the labs MCP
 *   over HTTP JSON-RPC, using `scripts/labs-call.ts`'s request/response helpers.
 */
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { loadPluginEnv } from '../../lib/load-plugin-env.js';
import { buildRequest, parseRpcBody } from '../labs-call.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

export class ToolError extends Error {
  constructor(public tool: string, public payload: unknown) {
    super(`${tool} failed: ${typeof payload === 'string' ? payload : JSON.stringify(payload).slice(0, 1200)}`);
  }
}

/** Unwrap an MCP tools/call result: structuredContent, else the JSON in the first text block. */
export function unwrapToolResult(tool: string, result: any): any {
  if (result?.isError) {
    const text = result?.content?.[0]?.text;
    let payload: unknown = text;
    try { payload = JSON.parse(text); } catch { /* keep text */ }
    throw new ToolError(tool, payload);
  }
  if (result?.structuredContent !== undefined) return result.structuredContent;
  const text = result?.content?.[0]?.text;
  if (typeof text !== 'string') return result;
  try {
    const parsed = JSON.parse(text);
    // labs sometimes double-wraps: a text block holding [{type:'text',text:'<json>'}]
    if (Array.isArray(parsed) && parsed[0]?.type === 'text' && typeof parsed[0].text === 'string') {
      try { return JSON.parse(parsed[0].text); } catch { return parsed[0].text; }
    }
    return parsed;
  } catch {
    return text;
  }
}

export class LabsClient {
  private token: string;
  constructor(private url = process.env.LABS_MCP_URL ?? 'https://labs.connect.dimagi.com/mcp/') {
    loadPluginEnv(import.meta.url);
    const t = process.env.LABS_MCP_TOKEN;
    if (!t) throw new Error('no LABS_MCP_TOKEN in the plugin-data .env — mint one with /ace:labs-token-mint');
    this.token = t;
  }

  async call<T = any>(tool: string, args: Record<string, unknown> = {}, attempts = 3): Promise<T> {
    let lastErr: unknown;
    for (let i = 0; i < attempts; i++) {
      try {
        const res = await fetch(this.url, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${this.token}`,
            'Content-Type': 'application/json',
            Accept: 'application/json, text/event-stream',
          },
          body: buildRequest(tool, args),
        });
        const text = await res.text();
        if (res.status >= 500 || res.status === 429) throw new Error(`labs HTTP ${res.status}: ${text.slice(0, 300)}`);
        if (!res.ok) throw new ToolError(tool, `labs HTTP ${res.status}: ${text.slice(0, 600)}`);
        const parsed: any = parseRpcBody(text);
        if (parsed.error) throw new ToolError(tool, parsed.error);
        return unwrapToolResult(tool, parsed.result) as T;
      } catch (e) {
        if (e instanceof ToolError) throw e;
        lastErr = e;
        await new Promise((r) => setTimeout(r, 2000 * (i + 1)));
      }
    }
    throw lastErr;
  }
}

export class AceConnectClient {
  private client?: Client;

  async start(): Promise<void> {
    if (this.client) return;
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [path.join(ROOT, 'node_modules', 'tsx', 'dist', 'cli.mjs'), path.join(ROOT, 'mcp', 'connect-server.ts')],
      cwd: ROOT,
      env: { ...(process.env as Record<string, string>) },
      stderr: 'ignore',
    });
    this.client = new Client({ name: 'edesia-demo-reset', version: '1.0.0' });
    await this.client.connect(transport);
  }

  async call<T = any>(tool: string, args: Record<string, unknown>): Promise<T> {
    await this.start();
    const result = await this.client!.callTool({ name: tool, arguments: args }, undefined, { timeout: 600_000 });
    return unwrapToolResult(tool, result) as T;
  }

  async close(): Promise<void> {
    await this.client?.close().catch(() => {});
    this.client = undefined;
  }
}
