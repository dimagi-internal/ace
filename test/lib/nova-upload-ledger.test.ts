/**
 * The same failing whole-app upload is sent at most twice without a written
 * cause, whoever sends it: the limit is inside `novaRpc`, so a loop around the
 * helper, or a script of its own that imports `novaCall`, meets it too.
 */
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { spawn } from 'node:child_process';
import { appendFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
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
/** The same refusal every time: no service error, so it does not reopen by itself. */
const down = () => rejected('{"error_type":"hq_upload_failed"}');
const http503 = () => json({}, 503);
const MIN = 60_000;

describe('the limit is inside the call', () => {
  it('refuses the third identical try without reaching Nova, and says what to compare', async () => {
    const s = nova([down]);
    await s.send();
    await s.send();
    const e = (await s.send()) as NovaUploadRepeatRefusedError;
    await s.send();
    expect(s.uploads).toHaveLength(2);
    expect(e).toBeInstanceOf(NovaUploadRepeatRefusedError);
    expect(e.message).toMatch(/hq_upload_failed/);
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
    for (const again of [CAUSE, `${CAUSE} 4`]) {
      expect(() => recordUploadCause(ARGS, { cause: again, compared: COMPARED })).toThrow(/already given/);
    }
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

  it('an app saved since its last failure is a different app, whatever the clock of this box says', async () => {
    let updatedAt = '2020-01-01T00:00:00Z';
    const s = nova([down], () => updatedAt);
    await s.send();
    await s.send();
    expect(await s.send()).toBeInstanceOf(NovaUploadRepeatRefusedError);
    updatedAt = '2020-01-01T00:00:01Z'; // years "before" the failures
    await s.send();
    await s.send();
    expect(s.uploads).toHaveLength(4);
    expect(await s.send()).toBeInstanceOf(NovaUploadRepeatRefusedError);
  });

  it('a save is seen from the first refusal on when no failure could note the saved value', async () => {
    let updatedAt = 'v1';
    const s = nova([down], () => updatedAt);
    for (let i = 0; i < 2; i++) recordUploadFailure(ARGS, { error: 'terminated', elapsedMs: 400_000 });
    expect(await s.send()).toBeInstanceOf(NovaUploadRepeatRefusedError);
    updatedAt = 'v2';
    await s.send();
    expect(s.uploads).toHaveLength(1);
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
      await expect(novaCall('compile_app', ARGS, { apiKey: 'k', fetchImpl })).rejects.toThrow(/hq_upload_failed/);
    }
  });
});

describe('quick service errors reopen by themselves', () => {
  const fail = (at: number, runId: string, error = 'Nova tools/call → HTTP 503 ') =>
    recordUploadFailure(ARGS, { error, elapsedMs: 900, now: at, proc: runId });
  const blockedAt = (now: number) => readUploadLedger(ARGS, { now }).blocked.length > 0;

  it('failures of one helper run seconds apart count as one', async () => {
    const s = nova([http503, http503, http503, ok]);
    const e: any = await callNovaWholeApp('upload_app_to_hq', ARGS, {
      call: (tool, args) => novaCall(tool, args, { apiKey: 'k', fetchImpl: s.fetchImpl }),
      sleep: async () => {},
    }).catch((x) => x);
    expect(e.message).toMatch(/HTTP 503/);
    expect(s.uploads).toHaveLength(3);
    expect(await s.send()).toEqual({ hq_app_id: 'h1' });
  });

  it('but a loop inside one process cannot use that to go on', async () => {
    const s = nova([http503]);
    for (let i = 0; i < 20; i++) await s.send();
    expect(s.uploads).toHaveLength(4);
  });

  it('opens after 20 minutes, then twice as long each time it fails again, at most a day', () => {
    let at = Date.now() - 20 * 24 * 60 * MIN;
    fail(at, 'r0');
    at += 5 * MIN;
    fail(at, 'r1', 'Error POSTing to endpoint: 503 Service Unavailable');
    for (const wait of [20, 40, 80, 160, 320, 640, 1280, 1440, 1440]) {
      expect(blockedAt(at + (wait - 1) * MIN), `${wait} min: closed`).toBe(true);
      expect(blockedAt(at + (wait + 1) * MIN), `${wait} min: open`).toBe(false);
      at += (wait + 1) * MIN;
      fail(at, `r${wait}-${at}`, wait % 160 ? 'Nova tools/call → HTTP 500 ' : 'fetch failed');
    }
  });

  it('says when it opens, and a stall keeps its own rule', () => {
    const now = Date.now();
    fail(now - 2 * MIN, 'a');
    fail(now - MIN, 'b');
    const e = new NovaUploadRepeatRefusedError(ARGS, readUploadLedger(ARGS));
    expect(e.message).toContain(new Date(now + 19 * MIN).toISOString().slice(0, 16));
    for (const h of [3, 2]) recordUploadFailure(ARGS, { error: 'terminated', elapsedMs: 411_000, now: now - h * 60 * MIN });
    expect(readUploadLedger(ARGS, { now: now + 60 * MIN }).blocked).toEqual(['whole_app_stall']);
  });
});

describe('the record', () => {
  it('skips lines of an odd shape and times in the future, and never crashes', async () => {
    mkdirSync(dir, { recursive: true });
    const now = Date.now();
    const odd = [
      'null', '7', '"x"', '[]', '{}', '{"t":"end"', '{"t":"cause"}', '{"t":"start","id":5,"at":1}',
      `{"t":"cause","at":${now - 1},"cause":"c","compared":"d"}`,
      `{"t":"cause","at":${now - 1},"cause":"c","compared":"d","kinds":"x"}`,
      `{"t":"cause","at":${now - 1},"cause":null,"compared":"d","kinds":[]}`,
      `{"t":"end","id":"a","at":${now - 1},"ok":false}`,
      `{"t":"end","id":"b","at":"${now}","ok":false,"kind":"k","error":"e"}`,
      `{"t":"end","id":"c","at":${now - 1},"ok":false,"kind":{},"error":"e"}`,
      '{"t":"end","id":"d","at":1e300,"ok":false,"kind":"k","error":"e"}',
      '{"t":"saved","at":1}',
      ...['e', 'f'].map((id) => `{"t":"end","id":"${id}","at":${now + 3_600_000},"ok":false,"kind":"k","error":"e"}`),
    ];
    writeFileSync(uploadLedgerPath(ARGS), odd.join('\n') + '\n');
    expect(readUploadLedger(ARGS)).toMatchObject({ failures: [], causes: [], blocked: [] });
    const s = nova([down]);
    for (let i = 0; i < 3; i++) await s.send();
    expect(s.uploads).toHaveLength(2);
  });
});

describe('two causes in a day', () => {
  it('after two that failed, no third opens the call at once: record the blocker and go on', async () => {
    const s = nova([down]);
    await s.send();
    for (const cause of [CAUSE, 'the project space had lost a feature, now switched on']) {
      await s.send();
      expect(recordUploadCause(ARGS, { cause, compared: COMPARED }).recorded).toBe(true);
    }
    const third = { cause: 'something entirely different was wrong with it', compared: COMPARED };
    expect(recordUploadCause(ARGS, third).recorded).toBe(false); // the second still has its try
    await s.send();
    expect(() => recordUploadCause(ARGS, third)).toThrow(/two causes/i);
    const e = (await s.send()) as Error;
    expect(e.message).toMatch(/BLOCKER/);
    expect(e.message).toMatch(/go on with/);
    expect(e.message).not.toMatch(/--cause/);
    expect(s.uploads).toHaveLength(4);
  });

  it('an hour after the last failure a further, different cause opens it, and the refusal says when', () => {
    const now = Date.now();
    const failAt = (at: number) => recordUploadFailure(ARGS, { error: 'terminated', elapsedMs: 411_000, now: at });
    const give = (cause: string, at: number) => recordUploadCause(ARGS, { cause, compared: COMPARED, now: at }).recorded;
    failAt(now - 200 * MIN);
    failAt(now - 190 * MIN);
    expect(give(CAUSE, now - 180 * MIN)).toBe(true);
    failAt(now - 170 * MIN);
    expect(give('the project space had lost a feature, now switched on', now - 160 * MIN)).toBe(true);
    failAt(now - 150 * MIN);
    const third = 'a lookup table was missing in the space, now uploaded';
    const opens = new Date(now - 90 * MIN).toISOString();
    const early = new NovaUploadRepeatRefusedError(ARGS, readUploadLedger(ARGS, { now: now - 91 * MIN }));
    expect(early.message).toContain(opens);
    expect(() => give(third, now - 91 * MIN)).toThrow(opens);
    expect(new NovaUploadRepeatRefusedError(ARGS, readUploadLedger(ARGS, { now: now - 89 * MIN })).message).toMatch(/--cause/);
    expect(() => give(CAUSE, now - 89 * MIN)).toThrow(/already given/);
    expect(give(third, now - 89 * MIN)).toBe(true);
    expect(readUploadLedger(ARGS, { now: now - 88 * MIN }).blocked).toEqual([]);
    failAt(now - 80 * MIN); // one try per cause, and an hour's pause again
    expect(() => give('yet another reason that was found by comparing', now - 21 * MIN)).toThrow(/\d{4}-/);
    expect(give('yet another reason that was found by comparing', now - 19 * MIN)).toBe(true);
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

  it('two dead starts of another run do not block a first try', async () => {
    const p = uploadLedgerPath(ARGS);
    recordUploadFailure(ARGS, { error: 'x', elapsedMs: 1, now: Date.now() - 48 * 60 * MIN }); // makes the folder
    for (const id of ['a', 'b']) appendFileSync(p, `${JSON.stringify({ t: 'start', id, at: Date.now() - 1000, pid: 2 ** 30 })}\n`);
    expect(readUploadLedger(ARGS).blocked).toEqual([]);
    const s = nova([ok]);
    await s.send();
    expect(s.uploads).toHaveLength(1);
  });

  it('a call killed before it answered (a Bash timeout) counts as a stall', () => {
    recordUploadFailure(ARGS, { error: 'terminated', elapsedMs: 411_000 });
    const p = uploadLedgerPath(ARGS);
    writeFileSync(p, `${JSON.stringify({ t: 'start', id: 'x', at: Date.now(), pid: 2 ** 30 })}\n`, { flag: 'a' });
    expect(readUploadLedger(ARGS).blocked).toEqual(['whole_app_stall']);
  });
});

describe('a loop whose calls are killed before Nova answers', () => {
  it.each([
    ['one session', { CLAUDE_CODE_SESSION_ID: 'run-a' }],
    ['no session id, one process chain', { CLAUDE_CODE_SESSION_ID: '' }],
  ])('stops at two (%s), and does not block another run', async (_name, session) => {
    let uploads = 0;
    const server = createServer((req) => {
      let b = '';
      req.on('data', (d) => (b += d));
      // Answers nothing; the caller is killed as soon as the upload has arrived.
      req.on('end', () => {
        if (b.includes('upload_app_to_hq')) uploads++;
        process.kill(JSON.parse(b).params.arguments.pid, 'SIGKILL');
      });
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    // The pid is put into the request only, so the recorded call stays the same.
    const own = join(root, `killed-${process.pid}.mts`);
    writeFileSync(
      own,
      `import { novaCall } from ${JSON.stringify(pathToFileURL(join(REPO_ROOT, 'lib/nova-rpc.ts')).href)};
const fetchImpl = (u, init) => {
  const b = JSON.parse(init.body);
  if (b.params.name !== 'upload_app_to_hq') return Promise.reject(new Error('fetch failed'));
  b.params.arguments = { pid: process.pid };
  return fetch(u, { ...init, body: JSON.stringify(b) });
};
await novaCall('upload_app_to_hq', ${JSON.stringify(ARGS)}, { fetchImpl });
`,
    );
    const env = {
      ...process.env,
      ...session,
      NOVA_MCP_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`,
      NOVA_API_KEY: 'k',
    };
    // `detached`: a process session of its own, as every Bash tool call has.
    const loop = (tries: number, extra: Record<string, string> = {}) =>
      new Promise((resolve) => {
        const script = `for i in $(seq ${tries}); do "$0" "$@"; done; true`;
        spawn('bash', ['-c', script, process.execPath, ...TSX, own], {
          cwd: REPO_ROOT, env: { ...env, ...extra }, detached: true, stdio: 'ignore',
        }).on('close', resolve);
      });
    try {
      await loop(4);
      expect(uploads).toBe(2);
      await loop(1, session.CLAUDE_CODE_SESSION_ID ? { CLAUDE_CODE_SESSION_ID: 'run-b' } : {});
      expect(uploads).toBe(3);
    } finally {
      server.closeAllConnections();
      server.close();
    }
  }, 60_000);

  it('a dead start of another run does not add to a known stall either', () => {
    recordUploadFailure(ARGS, { error: 'terminated', elapsedMs: 411_000 });
    appendFileSync(uploadLedgerPath(ARGS), `${JSON.stringify({ t: 'start', id: 'x', at: Date.now(), pid: 2 ** 30, run: 'another' })}\n`);
    expect(readUploadLedger(ARGS).blocked).toEqual([]);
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
