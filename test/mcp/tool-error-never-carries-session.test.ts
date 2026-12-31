/**
 * An MCP error result lands in the session transcript, so it must not carry the
 * session the failed request was sent with (ace#3778). Driven by a REAL
 * Playwright failure, so a change in its message format fails here.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import { request } from 'playwright';
import { createLoggingProxy, type LogEntry } from '../../mcp/lib/atom-logging.js';
import { fail, guardToolHandler, serializeToolError } from '../../mcp/lib/tool-error.js';
import { ExperimentIdEnrichmentError } from '../../mcp/ocs/errors.js';

const SECRET = 'not-a-real-session-value';
let server: http.Server;
let hangUp: Error;

beforeAll(async () => {
  server = http.createServer((req) => req.socket.destroy());
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const ctx = await request.newContext({
    extraHTTPHeaders: { cookie: `sessionid=${SECRET}`, authorization: `Bearer ${SECRET}` },
  });
  hangUp = await ctx
    .get(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`)
    .then(() => { throw new Error('expected the request to fail'); }, (e: Error) => e);
  await ctx.dispose();
});

afterAll(() => new Promise<void>((r) => server.close(() => r())));

const text = (r: { content: { text: string }[] }) => r.content[0].text;

describe('a tool error never carries the session', () => {
  it('starts from an error that does', () => {
    // On a cloud machine canopy's Node preload has already put [hidden] where the value was.
    const value = (globalThis as { __canopyHideHeader?: unknown }).__canopyHideHeader ? '[hidden]' : SECRET;
    expect(hangUp.message).toContain(`sessionid=${value}`);
  });

  it('cleans a throw caught by the guard and keeps the reason', async () => {
    const out = (await guardToolHandler(async () => { throw hangUp; })()) as unknown as {
      isError: boolean; content: { text: string }[];
    };
    expect(out.isError).toBe(true);
    expect(text(out)).not.toContain(SECRET);
    expect(JSON.parse(text(out)).message).toMatch(/socket hang up$/);
  });

  it('cleans an authored toJSON() envelope, diagnostics and extras at any depth', () => {
    const authored = Object.assign(new Error('x'), {
      toJSON: () => ({ error: 'typed', message: hangUp.message, tries: [{ why: hangUp.message }] }),
    });
    const typed = Object.assign(new Error('x'), {
      code: 'E_TYPED',
      diagnostics: { stack: hangUp.stack, headers: { Cookie: `other=${SECRET}`, authorization: SECRET } },
    });
    const a = text(serializeToolError(authored, { also: [hangUp.message] }));
    const t = text(serializeToolError(typed));
    expect(a + t).not.toContain(SECRET);
    expect(JSON.parse(a).error).toBe('typed');
    expect(JSON.parse(a).tries[0].why).toMatch(/socket hang up$/);
    expect(JSON.parse(t).code).toBe('E_TYPED');
  });

  it('cleans a handled failure', () => {
    const out = text(fail(hangUp.message));
    expect(out).toMatch(/^Error: .*socket hang up$/);
    expect(out).not.toContain(SECRET);
  });

  it('cleans the log file entry', async () => {
    const entries: LogEntry[] = [];
    const client = createLoggingProxy({ list: async () => { throw hangUp; } }, (e) => entries.push(e));
    await expect(client.list()).rejects.toBe(hangUp);
    expect(entries[0].error_message).toMatch(/socket hang up$/);
    expect(JSON.stringify(entries)).not.toContain(SECRET);
  });

  it('keeps the advice an error adds after the failure it quotes', () => {
    const out = text(serializeToolError(new ExperimentIdEnrichmentError('bot', hangUp)));
    expect(out).not.toContain(SECRET);
    expect(out).toContain('run /ace:ocs-login');
  });

  it('leaves an ordinary error exactly as authored', () => {
    const message = '  HQ said no.\n\nSet the key, then retry: a=1; b=2  ';
    expect(JSON.parse(text(serializeToolError(new Error(message))))).toEqual({ status: 'error', message });
  });
});
