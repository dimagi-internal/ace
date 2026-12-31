/**
 * `safeErrorText` against a REAL Playwright request failure, so a change in
 * Playwright's message format fails here instead of printing a session.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import { request } from 'playwright';
import { safeErrorFrames, safeErrorText } from '../../lib/safe-error.js';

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

describe('safeErrorText', () => {
  it('drops the headers Playwright puts in message and stack', () => {
    // The premise: printing the message alone is NOT safe. (On a cloud machine canopy's Node preload
    // has already put [hidden] where the value was.)
    const value = (globalThis as { __canopyHideHeader?: unknown }).__canopyHideHeader ? '[hidden]' : SECRET;
    expect(hangUp.message).toContain(`sessionid=${value}`);
    expect(hangUp.stack).toContain(`sessionid=${value}`);

    const out = `${safeErrorText(hangUp)}\n${safeErrorFrames(hangUp)}`;
    expect(out).not.toContain(SECRET);
    expect(out).not.toMatch(/cookie|authorization|user-agent/i);
    expect(safeErrorText(hangUp)).toMatch(/socket hang up/);
    expect(safeErrorFrames(hangUp)).toMatch(/^\s+at /);
  });

  it('removes header lines and cookie values outside a call log', () => {
    const out = safeErrorText(
      new Error(`failed\n  Set-Cookie: other=${SECRET}\nurl had csrftoken=${SECRET}; done`),
    );
    expect(out).not.toContain(SECRET);
    expect(out).toMatch(/^failed\n/);
    expect(out).toMatch(/done$/);
  });

  it('leaves an ordinary message alone and accepts a non-Error', () => {
    expect(safeErrorText(new Error('raw-token element empty'))).toBe('raw-token element empty');
    expect(safeErrorText('plain')).toBe('plain');
    expect(safeErrorFrames('plain')).toBe('');
  });
});
