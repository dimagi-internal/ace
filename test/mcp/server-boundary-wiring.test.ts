/**
 * Every ACE stdio MCP server shares ONE env bootstrap and ONE tool-error
 * boundary. Both used to be copied per server and had drifted:
 *
 *   - Env: each server carried its own `resolvePluginDataDir` + `dotenvConfig`,
 *     and the cloud-runner fix (`loadTurnEnvFile`, ace turn 478487fe) reached
 *     only ace-ocs. → `bootstrapServerEnv` (lib/load-plugin-env.ts).
 *   - Errors: only ace-mobile serialized a throw with its typed fields; ace-ocs
 *     fell to the SDK's message-only default, ace-connect handled three classes,
 *     and ace-gdrive / ace-decisions returned handled failures WITHOUT
 *     `isError: true`. → `installToolErrorGuard` + `fail()` (mcp/lib/tool-error.ts).
 *
 * Parsed statically: the servers connect stdio at import.
 */
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { z } from 'zod';
import { installToolErrorGuard, fail, serializeToolError } from '../../mcp/lib/tool-error.js';
import { OcsError, HttpError as OcsHttpError, CsrfTokenMissingError } from '../../mcp/ocs/errors.js';
import { ConnectError, ConnectValidationError } from '../../mcp/connect/errors.js';
import { AtomError } from '../../mcp/lib/errors.js';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const SERVERS = fs
  .readdirSync(path.join(REPO, 'mcp'))
  .filter((f) => f.endsWith('-server.ts'))
  .map((f) => `mcp/${f}`);

function src(rel: string): string {
  return fs.readFileSync(path.join(REPO, rel), 'utf8');
}

/** Offset of the first atom registration, ignoring comments. */
function firstRegistration(s: string): number {
  const m = /^\s*server\.(tool|registerTool)\s*\(/m.exec(s);
  return m ? m.index : -1;
}

describe('every mcp/*-server.ts shares the env bootstrap and the error boundary', () => {
  it('finds all five servers (guards the glob)', () => {
    expect(SERVERS.sort()).toEqual([
      'mcp/connect-server.ts',
      'mcp/decisions-server.ts',
      'mcp/google-drive-server.ts',
      'mcp/mobile-server.ts',
      'mcp/ocs-server.ts',
    ]);
  });

  it.each(SERVERS)('%s calls bootstrapServerEnv at top level and no hand-rolled dotenv', (rel) => {
    const s = src(rel);
    expect(s).toMatch(/^(const \w+ = )?bootstrapServerEnv\('ace-[a-z]+', import\.meta\.url\)/m);
    expect(s, `${rel} must not load .env itself — use bootstrapServerEnv`).not.toMatch(/\bdotenvConfig\s*\(/);
  });

  it.each(SERVERS)('%s installs the tool-error guard before its first registration', (rel) => {
    const s = src(rel);
    const install = s.search(/^installToolErrorGuard\(server, \{ serverModuleUrl: import\.meta\.url \}\);/m);
    expect(install, `${rel} never installs installToolErrorGuard(server, …)`).toBeGreaterThan(-1);
    expect(install).toBeGreaterThan(s.indexOf('new McpServer('));
    expect(install).toBeLessThan(firstRegistration(s));
    const gate = s.indexOf('installIdentityGate(server');
    if (gate !== -1) expect(gate, 'the identity gate stays the outermost layer').toBeLessThan(install);
  });

  it.each(SERVERS)('%s defines no local error envelope without isError', (rel) => {
    const s = src(rel);
    expect(s).not.toMatch(/text:\s*`Error: \$\{msg\}`\s*\}\s*\]\s*,?\s*\}/);
  });
});

describe('fail() and the guard', () => {
  it('fail keeps the `Error: ` prefix and sets isError', () => {
    expect(fail('nope')).toEqual({ content: [{ type: 'text', text: 'Error: nope' }], isError: true });
  });

  it('carries retryable from an OcsError and code/remediation generically', () => {
    const p = JSON.parse(serializeToolError(new OcsHttpError(503, '/api/x', 'down')).content[0].text);
    expect(p).toMatchObject({ status: 'error', retryable: true });
    expect(p.message).toMatch(/HTTP 503/);
    const c = JSON.parse(serializeToolError(new CsrfTokenMissingError()).content[0].text);
    expect(c.retryable).toBe(true);
  });

  it('serializes an error that authored toJSON() as that envelope', () => {
    const e = new ConnectValidationError(['name: required'], { name: ['required'] } as never);
    expect(JSON.parse(serializeToolError(e).content[0].text)).toEqual(JSON.parse(JSON.stringify(e.toJSON())));
  });

  it('OcsError and ConnectError share one base and keep instanceof', () => {
    const o = new OcsHttpError(500, '/p', 'b');
    expect(o).toBeInstanceOf(OcsError);
    expect(o).toBeInstanceOf(AtomError);
    expect(o.name).toBe('HttpError');
    expect(new ConnectError('x')).toBeInstanceOf(AtomError);
    expect(new ConnectError('x').retryable).toBe(false);
  });

  it('turns a throw into a structured isError result through a real McpServer', async () => {
    const server = new McpServer({ name: 't', version: '0' });
    installToolErrorGuard(server as never);
    server.tool('ocs_thing', { a: z.string().default('x') }, async () => {
      throw new OcsHttpError(429, '/api/y', 'slow down');
    });
    const [ct, st] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 'c', version: '0' });
    await Promise.all([server.connect(st), client.connect(ct)]);
    try {
      const res = (await client.callTool({ name: 'ocs_thing', arguments: {} })) as {
        isError?: boolean;
        content: { text: string }[];
      };
      expect(res.isError).toBe(true);
      expect(JSON.parse(res.content[0].text)).toMatchObject({ status: 'error', retryable: true });
    } finally {
      await client.close();
      await server.close();
    }
  });
});
