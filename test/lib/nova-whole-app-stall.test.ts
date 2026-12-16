/**
 * dimagi-internal/ace#3717 — a whole-app Nova call cut off after minutes is a
 * stall (an upstream regression until shown otherwise), not a transient. ACE
 * retried one for ~12 h while voidcraft-labs/commcare-nova#1010 was live.
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT } from '../helpers/repo';
import {
  callNovaWholeApp,
  classifyNovaFailure,
  isConnectionCutOff,
  latencyVerdict,
  NovaWholeAppStallError,
  NOVA_WHOLE_APP_STALL_MIN_MS,
} from '../../lib/nova-whole-app-stall.js';

/** The exact shape undici throws when Nova's front end drops the socket. */
function undiciTerminated(): Error {
  const cause = Object.assign(new Error('other side closed'), { code: 'UND_ERR_SOCKET', name: 'SocketError' });
  return Object.assign(new TypeError('terminated'), { cause });
}

/** A fake clock the fake `call` advances by however long each call "took". */
function clock() {
  let t = 0;
  return { now: () => t, advance: (ms: number) => (t += ms) };
}

describe('isConnectionCutOff', () => {
  it('matches undici terminated / other side closed', () => {
    expect(isConnectionCutOff(undiciTerminated())).toBe(true);
  });
  it('matches header timeouts and gateway errors', () => {
    expect(isConnectionCutOff(Object.assign(new TypeError('fetch failed'), { cause: { code: 'UND_ERR_HEADERS_TIMEOUT' } }))).toBe(true);
    expect(isConnectionCutOff(new Error('Nova tools/call → HTTP 504 Gateway Timeout'))).toBe(true);
  });
  it('does not match a tool rejection, a 4xx or a rate limit', () => {
    expect(isConnectionCutOff(new Error('Nova upload_app_to_hq rejected the call: socket closed while publishing'))).toBe(false);
    expect(isConnectionCutOff(new Error('Nova tools/call → HTTP 401 Unauthorized'))).toBe(false);
    expect(isConnectionCutOff(new Error('Nova tools/call → HTTP 429 Too Many Requests'))).toBe(false);
  });
});

describe('classifyNovaFailure', () => {
  it('a whole-app tool cut off after ≥ 4 minutes is a stall (the 411–618 s incident)', () => {
    for (const ms of [411_000, 618_000, NOVA_WHOLE_APP_STALL_MIN_MS]) {
      for (const tool of ['upload_app_to_hq', 'check_project_space_compatibility', 'compile_app']) {
        expect(classifyNovaFailure({ tool, error: undiciTerminated(), elapsedMs: ms })).toEqual({ kind: 'whole_app_stall', stall: true });
      }
    }
  });
  it('a quick cut-off is an ordinary transient', () => {
    expect(classifyNovaFailure({ tool: 'upload_app_to_hq', error: undiciTerminated(), elapsedMs: 3_000 }).kind).toBe('cut_off_fast');
  });
  it('a slow cut-off on a non-whole-app tool is not a whole-app stall', () => {
    expect(classifyNovaFailure({ tool: 'get_form', error: undiciTerminated(), elapsedMs: 500_000 }).kind).toBe('cut_off_fast');
  });
  it('a rejection after minutes is not a stall', () => {
    const e = new Error('Nova upload_app_to_hq rejected the call: hq_upload_failed');
    expect(classifyNovaFailure({ tool: 'upload_app_to_hq', error: e, elapsedMs: 500_000 }).kind).toBe('other');
  });
});

describe('callNovaWholeApp — retry cap and discriminator', () => {
  it('allows exactly ONE retry of a stall, then discriminates and halts with NOVA_WHOLE_APP_STALL', async () => {
    const c = clock();
    const calls: string[] = [];
    const call = vi.fn(async (tool: string, args: Record<string, unknown>) => {
      calls.push(`${tool}:${args.app_id ?? ''}`);
      if (tool === 'upload_app_to_hq') {
        c.advance(500_000);
        throw undiciTerminated();
      }
      c.advance(4_000); // the small reference app answers in 4 s
      return { project_space_compatibility: { status: 'ready' } };
    });
    const err: any = await callNovaWholeApp('upload_app_to_hq', { app_id: 'big', domain: 'd' }, {
      call,
      now: c.now,
      smallRefAppId: 'small',
      domain: 'd',
      maxRetries: 50, // clamped to 1
    }).catch((e: any) => e);
    expect(err).toBeInstanceOf(NovaWholeAppStallError);
    expect(err.code).toBe('NOVA_WHOLE_APP_STALL');
    expect(calls).toEqual(['upload_app_to_hq:big', 'upload_app_to_hq:big', 'check_project_space_compatibility:small']);
    expect(err.attemptsMs).toEqual([500_000, 500_000]);
    expect(err.discriminator).toMatchObject({ verdict: 'regression', baseline: 'small_app', baselineMs: 4_000 });
    expect(err.message).toMatch(/slow on this app \(500s vs 4s on a small app \(small\)\): an upstream regression, not load\. Do not retry/);
    expect(err.issueBody()).toMatch(/upload_app_to_hq[\s\S]*500s, 500s[\s\S]*small[\s\S]*4s/);
  });

  it('reports load, not regression, when the small app is slow too', async () => {
    const c = clock();
    const call = async (tool: string) => {
      c.advance(tool === 'compile_app' ? 300_000 : 90_000);
      if (tool === 'compile_app') throw undiciTerminated();
      return {};
    };
    const err: any = await callNovaWholeApp('compile_app', { app_id: 'big', format: 'json' }, { call, now: c.now, smallRefAppId: 's', domain: 'd' }).catch((e: any) => e);
    expect(err.discriminator.verdict).toBe('load');
    expect(err.message).toMatch(/overloaded or down/);
  });

  it('falls back to get_hq_connection when no small reference app is configured', async () => {
    const c = clock();
    const seen: string[] = [];
    const call = async (tool: string) => {
      seen.push(tool);
      c.advance(tool === 'get_hq_connection' ? 200 : 450_000);
      if (tool !== 'get_hq_connection') throw undiciTerminated();
      return {};
    };
    const err: any = await callNovaWholeApp('check_project_space_compatibility', { app_id: 'big', domain: 'd' }, { call, now: c.now }).catch((e: any) => e);
    expect(seen.at(-1)).toBe('get_hq_connection');
    expect(err.discriminator).toMatchObject({ verdict: 'regression', baseline: 'get_hq_connection' });
    expect(err.message).toMatch(/ACE_NOVA_SMALL_REF_APP_ID/);
  });

  it('returns the result when the single retry succeeds', async () => {
    const c = clock();
    let n = 0;
    const call = async () => {
      c.advance(n === 0 ? 400_000 : 10_000);
      if (n++ === 0) throw undiciTerminated();
      return { ok: true };
    };
    await expect(callNovaWholeApp('upload_app_to_hq', { app_id: 'a' }, { call, now: c.now })).resolves.toEqual({ ok: true });
  });

  it('keeps the ordinary short retry for a fast cut-off, and rethrows rejections untouched', async () => {
    const c = clock();
    let n = 0;
    const flaky = async () => {
      c.advance(1_000);
      if (n++ < 2) throw undiciTerminated();
      return 'done';
    };
    await expect(callNovaWholeApp('compile_app', { app_id: 'a' }, { call: flaky, now: c.now, sleep: async () => {} })).resolves.toBe('done');

    const rejected = new Error('Nova upload_app_to_hq rejected the call: project_space_incompatible');
    const call = vi.fn(async () => {
      throw rejected;
    });
    await expect(callNovaWholeApp('upload_app_to_hq', { app_id: 'a' }, { call, now: c.now })).rejects.toBe(rejected);
    expect(call).toHaveBeenCalledTimes(1);
  });
});

describe('latencyVerdict (doctor nova_whole_app_latency)', () => {
  it('PASS ≤ 60 s, WARN above 60 s, FAIL above 180 s or on a cut-off', () => {
    expect(latencyVerdict(10_200)).toBe('pass');
    expect(latencyVerdict(60_000)).toBe('pass');
    expect(latencyVerdict(60_001)).toBe('warn');
    expect(latencyVerdict(180_001)).toBe('fail');
    expect(latencyVerdict(5_000, true)).toBe('fail');
  });
});

describe('wiring', () => {
  const doctor = readFileSync(join(REPO_ROOT, 'bin/ace-doctor'), 'utf8');
  const lint = readFileSync(join(REPO_ROOT, 'scripts/nova-app-lint.ts'), 'utf8');
  const deploy = readFileSync(join(REPO_ROOT, 'skills/app-deploy/SKILL.md'), 'utf8');
  const probe = readFileSync(join(REPO_ROOT, 'scripts/probe-nova-latency.ts'), 'utf8');

  it('the doctor runs the canary as a line probe', () => {
    expect(doctor).toMatch(/run_line_probe scripts\/probe-nova-latency\.ts --format=lines\nemit_line_probe nova_whole_app_latency/);
  });
  it('the canary reads its reference app from config, never a hardcoded id', () => {
    expect(probe).toMatch(/ACE_NOVA_LATENCY_APP_ID/);
    expect(probe).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/);
  });
  it('withNovaRetry never retries a whole-app stall', () => {
    expect(lint).toMatch(/classifyNovaFailure\(\{ tool, error: e, elapsedMs: Date\.now\(\) - t0 \}\)\.stall\) throw e/);
  });
  it('app-deploy routes a stalled upload through the stall policy', () => {
    expect(deploy).toMatch(/NOVA_WHOLE_APP_STALL/);
    expect(deploy).toMatch(/scripts\/nova-whole-app-call\.ts/);
  });
});
