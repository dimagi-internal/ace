/**
 * The same failing whole-app upload is sent at most twice without a written
 * cause, whoever sends it: the limit is inside `novaRpc`, so a loop around the
 * helper, or a script of its own that imports `novaCall`, meets it too.
 */
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { spawn } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { novaCall } from '../../lib/nova-rpc.js';
import { callNovaWholeApp, isConnectionCutOff, NovaWholeAppStallError } from '../../lib/nova-whole-app-stall.js';
import {
  failureKind,
  NovaUploadRepeatRefusedError,
  readUploadLedger,
  recordUploadCause,
  recordUploadFailure,
  uploadLedgerPath,
} from '../../lib/nova-upload-ledger.js';
import { TSX } from '../helpers/tsx';
import { REPO_ROOT } from '../helpers/repo';

const root = mkdtempSync(join(tmpdir(), 'nova-ledger-'));
const savedDir = process.env.ACE_NOVA_UPLOAD_LEDGER_DIR;
let n = 0;
let dir = '';
beforeEach(() => {
  dir = join(root, String(n++));
  process.env.ACE_NOVA_UPLOAD_LEDGER_DIR = dir;
});
afterAll(() => {
  if (savedDir === undefined) delete process.env.ACE_NOVA_UPLOAD_LEDGER_DIR;
  else process.env.ACE_NOVA_UPLOAD_LEDGER_DIR = savedDir;
  rmSync(root, { recursive: true, force: true });
});

const ARGS = { app_id: 'app-big', domain: 'space' };
const CAUSE = 'Nova deploy made whole-app analysis slow on linked cases; fix is deployed';
const COMPARED = 'small app answered in 2 s while this one was cut off; now 8 s';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const rejected = (text: string) => json({ result: { isError: true, content: [{ text }] } });
const ok = () => json({ result: { content: [{ text: '{"hq_app_id":"h1"}' }] } });

/** A fake Nova. `upload` answers uploads in order (last repeats); `updatedAt` is the app's saved time. */
function nova(upload: Array<() => Response>, updatedAt?: () => string) {
  const uploads: unknown[] = [];
  const fetchImpl = (async (_u: string, init: RequestInit) => {
    const { params } = JSON.parse(init.body as string);
    if (params.name === 'upload_app_to_hq') {
      uploads.push(params.arguments);
      return upload[Math.min(uploads.length, upload.length) - 1]();
    }
    if (params.name === 'get_app') return json({ result: { content: [{ text: '{"app":{"name":"Big"}}' }] } });
    if (params.name === 'search_apps' && updatedAt) {
      const apps = [{ app_id: 'app-big', updated_at: updatedAt() }];
      return json({ result: { content: [{ text: JSON.stringify({ apps }) }] } });
    }
    return json({}, 500);
  }) as unknown as typeof fetch;
  const send = (args: Record<string, unknown> = ARGS) =>
    novaCall('upload_app_to_hq', args, { apiKey: 'k', fetchImpl }).then(
      (v) => v,
      (e: Error) => e,
    );
  return { uploads, send, fetchImpl };
}
const down = () => json({}, 500);

describe('the limit is inside the call', () => {
  it('refuses the third identical try without reaching Nova, and says what to compare', async () => {
    const s = nova([down]);
    await s.send();
    await s.send();
    const e = (await s.send()) as NovaUploadRepeatRefusedError;
    await s.send();
    expect(s.uploads).toHaveLength(2);
    expect(e).toBeInstanceOf(NovaUploadRepeatRefusedError);
    expect(e.message).toMatch(/http_500/);
    expect(e.message).toMatch(/--cause/);
    expect(e.message).toMatch(/check_project_space_compatibility/);
    // ACE's retry wrappers must not read the refusal as a transient.
    expect(isConnectionCutOff(e)).toBe(false);
    expect(e.message).not.toMatch(/HTTP 5\d\d/);
  });

  it('a tested cause opens ONE try; the same failure then needs a new cause', async () => {
    const s = nova([down]);
    await s.send();
    await s.send();
    recordUploadCause(ARGS, { cause: CAUSE, compared: COMPARED });
    await s.send();
    expect(s.uploads).toHaveLength(3);
    expect(await s.send()).toBeInstanceOf(NovaUploadRepeatRefusedError);
    expect(s.uploads).toHaveLength(3);
    // A loop with the cause typed into it (or numbered) does not open the call again.
    expect(() => recordUploadCause(ARGS, { cause: `${CAUSE} (try 4)`, compared: COMPARED })).not.toThrow();
    await s.send();
    expect(() => recordUploadCause(ARGS, { cause: `${CAUSE} (try 5)`, compared: COMPARED })).toThrow(/already given/);
  });

  it('refuses an empty cause, and does not bank one given before it is needed', async () => {
    const s = nova([down]);
    expect(recordUploadCause(ARGS, { cause: CAUSE, compared: COMPARED }).recorded).toBe(false);
    await s.send();
    await s.send();
    expect(() => recordUploadCause(ARGS, { cause: 'overload', compared: COMPARED })).toThrow(/cause/);
    expect(() => recordUploadCause(ARGS, { cause: CAUSE, compared: '' })).toThrow(/compared/);
    expect(await s.send()).toBeInstanceOf(NovaUploadRepeatRefusedError);
  });

  it('a success clears the record', async () => {
    const s = nova([down, ok, down]);
    for (let i = 0; i < 4; i++) await s.send();
    expect(s.uploads).toHaveLength(4);
    expect(await s.send()).toBeInstanceOf(NovaUploadRepeatRefusedError);
  });
});

describe('false stops', () => {
  it('another app, another space or other arguments have their own count', async () => {
    const s = nova([down]);
    await s.send();
    await s.send();
    await s.send({ ...ARGS, app_id: 'other' });
    await s.send({ ...ARGS, domain: 'other' });
    await s.send({ ...ARGS, confirm_connect_forwarder: true });
    expect(s.uploads).toHaveLength(5);
    // Key order is not a difference.
    expect(await s.send({ domain: 'space', app_id: 'app-big' })).toBeInstanceOf(NovaUploadRepeatRefusedError);
  });

  it('an app saved after its last failure is a different app', async () => {
    let updatedAt = '2020-01-01T00:00:00Z';
    const s = nova([down], () => updatedAt);
    await s.send();
    await s.send();
    expect(await s.send()).toBeInstanceOf(NovaUploadRepeatRefusedError);
    updatedAt = new Date(Date.now() + 5).toISOString();
    await new Promise((r) => setTimeout(r, 20));
    await s.send();
    await s.send();
    expect(s.uploads).toHaveLength(4);
    expect(await s.send()).toBeInstanceOf(NovaUploadRepeatRefusedError);
  });

  it('a different error is counted apart, but a mix cannot go on for ever', async () => {
    const a = () => rejected('{"error_type":"hq_upload_failed","request":"1"}');
    const b = () => rejected('{"error_type":"domain_not_authorized"}');
    const s = nova([a, b, a]);
    for (let i = 0; i < 5; i++) await s.send();
    expect(s.uploads).toHaveLength(3);
  });

  it('a service that says it is down for maintenance, or throttles, gave the cause itself', async () => {
    const s = nova([
      () => new Response('<h1>Nova is down for maintenance</h1>', { status: 503 }),
      () => rejected('Too many requests. Please try again later.'),
    ]);
    for (let i = 0; i < 5; i++) await s.send();
    expect(s.uploads).toHaveLength(5);
  });

  it('an app that is merely ABOUT maintenance is not a maintenance notice', () => {
    expect(failureKind(new Error('Nova upload_app_to_hq rejected the call: form "Pump maintenance" is invalid'), 900)).not.toBe('maintenance');
  });

  it('yesterday’s failures do not stop today’s run', () => {
    const old = Date.now() - 25 * 3_600_000;
    recordUploadFailure(ARGS, { error: 'terminated', elapsedMs: 400_000, now: old });
    recordUploadFailure(ARGS, { error: 'terminated', elapsedMs: 400_000, now: old });
    expect(readUploadLedger(ARGS).blocked).toEqual([]);
  });

  it('two runs at once share the count and lose no line', async () => {
    const s = nova([down]);
    await Promise.all([s.send(), s.send()]);
    expect(readUploadLedger(ARGS).failures).toHaveLength(2);
    expect(await s.send()).toBeInstanceOf(NovaUploadRepeatRefusedError);
  });

  it('a ledger that cannot be written never blocks an upload', async () => {
    writeFileSync(join(root, 'file'), '');
    process.env.ACE_NOVA_UPLOAD_LEDGER_DIR = join(root, 'file', 'x');
    const s = nova([ok]);
    expect(await s.send()).toEqual({ hq_app_id: 'h1' });
  });

  it('leaves every other tool alone', async () => {
    const fetchImpl = (async () => down()) as unknown as typeof fetch;
    for (let i = 0; i < 4; i++) {
      await expect(novaCall('compile_app', ARGS, { apiKey: 'k', fetchImpl })).rejects.toThrow(/HTTP 500/);
    }
  });
});

describe('with the stall policy', () => {
  it('a stall already reported by the bound tool leaves one try, then the timings', async () => {
    recordUploadFailure(ARGS, { error: 'terminated', elapsedMs: 411_000 });
    let t = 0;
    let uploads = 0;
    const fetchImpl = (async (_u: string, init: RequestInit) => {
      if (JSON.parse(init.body as string).params.name !== 'upload_app_to_hq') return ok();
      uploads++;
      t += 500_000;
      throw new TypeError('terminated');
    }) as unknown as typeof fetch;
    const e = await callNovaWholeApp('upload_app_to_hq', ARGS, {
      call: (tool, args) => novaCall(tool, args, { apiKey: 'k', fetchImpl, now: () => t }),
      now: () => t,
    }).catch((x) => x);
    expect(uploads).toBe(1);
    expect(e).toBeInstanceOf(NovaWholeAppStallError);
  });

  it('a call killed before it answered (a Bash timeout) counts as a stall', () => {
    recordUploadFailure(ARGS, { error: 'terminated', elapsedMs: 411_000 });
    const p = uploadLedgerPath(ARGS);
    writeFileSync(p, `${JSON.stringify({ t: 'start', id: 'x', at: Date.now(), pid: 2 ** 30 })}\n`, { flag: 'a' });
    expect(readUploadLedger(ARGS).blocked).toEqual(['whole_app_stall']);
  });
});

describe('a hand-written loop', () => {
  function run(file: string, args: string[], env: Record<string, string>): Promise<{ code: number | null; out: string }> {
    return new Promise((resolve) => {
      const c = spawn(process.execPath, [...TSX, file, ...args], { cwd: REPO_ROOT, env: { ...process.env, ...env } });
      let out = '';
      c.stdout.on('data', (d) => (out += d));
      c.stderr.on('data', (d) => (out += d));
      c.on('close', (code) => resolve({ code, out }));
    });
  }

  it('around the helper, or around its own script, sends the upload twice', async () => {
    let uploads = 0;
    const server = createServer((req, res) => {
      let b = '';
      req.on('data', (d) => (b += d));
      req.on('end', () => {
        if (b.includes('upload_app_to_hq')) uploads++;
        res.writeHead(500).end('{}');
      });
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const env = {
      NOVA_MCP_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`,
      NOVA_API_KEY: 'k',
      ACE_NOVA_UPLOAD_LEDGER_DIR: dir,
    };
    try {
      const helper = join(REPO_ROOT, 'scripts/nova-whole-app-call.ts');
      const args = ['--tool', 'upload_app_to_hq', '--args', JSON.stringify(ARGS)];
      const codes: Array<number | null> = [];
      for (let i = 0; i < 3; i++) codes.push((await run(helper, args, env)).code);
      expect(codes).toEqual([2, 2, 4]);
      expect(uploads).toBe(2);

      const own = join(root, 'own.mts');
      writeFileSync(
        own,
        `import { novaCall } from ${JSON.stringify(pathToFileURL(join(REPO_ROOT, 'lib/nova-rpc.ts')).href)};\n` +
          `await novaCall('upload_app_to_hq', ${JSON.stringify(ARGS)});\n`,
      );
      expect((await run(own, [], env)).out).toMatch(/NOVA_UPLOAD_REPEAT_REFUSED/);
      expect(uploads).toBe(2);

      const withCause = [...args, '--run', 'opp/run-1', '--cause', CAUSE, '--compared', COMPARED];
      expect((await run(helper, withCause, env)).code).toBe(2);
      expect(uploads).toBe(3);
      const again = await run(helper, withCause, env);
      expect(again.code).toBe(4);
      expect(again.out).toMatch(/already given/);
      expect(uploads).toBe(3);
      expect(readdirSync(dir)).toHaveLength(1);
      expect(readUploadLedger(ARGS).causes).toMatchObject([{ cause: CAUSE, compared: COMPARED, run: 'opp/run-1' }]);
    } finally {
      server.close();
    }
  }, 60_000);
});
