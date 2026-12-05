// ace#3631 — a connect-web driver holds its OWN handled checkout (connect-labs#3469)
// plus the canopy lease on the worker's slot, and fails loud when either is lost.
import { describe, it, expect, vi } from 'vitest';
import {
  ConnectWebCheckout,
  ConnectWebCheckoutError,
  ConnectWebCheckoutLost,
  isLost,
} from '../../lib/connect-web-checkout.js';
import { TestWorkerCheckout } from '../../lib/test-worker-lease.js';
import { FakeCanopyPool, fakeOpener, legacyEnv } from '../fixtures/fake-canopy-pool.js';

/** A fake labs MCP: handled checkouts, one holder per worker, CHECKOUT_LOST on an ended handle. */
class FakeLabs {
  open = new Map<string, number>(); // handle → worker_id
  calls: Array<{ tool: string; args: Record<string, unknown> }> = [];
  seq = 0;
  noHandles = false;
  call = async (tool: string, args: Record<string, unknown>): Promise<any> => {
    this.calls.push({ tool, args });
    if (tool === 'connect_web_checkout') {
      if (this.noHandles) return { checked_out: `W${args.worker}`, worker_id: args.worker };
      const handle = (args.checkout as string) ?? `h${++this.seq}`;
      if (args.checkout && !this.open.has(handle)) throw lost();
      this.open.set(handle, Number(args.worker));
      return { checked_out: `W${args.worker}`, worker_id: args.worker, checkout: handle, holder: args.holder };
    }
    if (tool === 'connect_web_release') {
      this.open.delete(String(args.checkout));
      return { released: 'x' };
    }
    if (!this.open.has(String(args.checkout))) throw lost();
    return { worker: `W${this.open.get(String(args.checkout))}` };
  };
}
const lost = () =>
  new Error('connect_web_opportunities failed: {"code":"CONFLICT","error_code":"CHECKOUT_LOST","message":"held by colleague (session B)"}');

const pool = new FakeCanopyPool();
const name = (slot: string) => String(pool.slotData.get(slot)!.public.name);
function workers() {
  return new TestWorkerCheckout({
    baseUrl: 'https://canopy.test',
    token: 'pat',
    fetchImpl: pool.fetch,
    env: legacyEnv(),
    backgroundHeartbeat: false,
    releaseOnExit: false,
    ledgerPath: null,
    openSlotDataImpl: fakeOpener,
    warn: vi.fn(),
    retry: { retries: 0, sleepImpl: async () => {} },
    reservations: [],
  });
}

describe('ConnectWebCheckout', () => {
  it('takes the canopy slot lease, then a handled checkout, and passes the handle on every call', async () => {
    const labs = new FakeLabs();
    const co = new ConnectWebCheckout(labs.call, { use: 'test', holder: 'ace test A', workers: workers() });
    await co.checkout({ worker_id: 2, name: name('worker-2'), state: 'available' });
    expect(pool.heldSlots()).toContain('worker-2');
    expect(labs.calls[0]).toEqual({ tool: 'connect_web_checkout', args: { worker: 2, holder: 'ace test A', take_over: false } });
    expect(await co.run('connect_web_opportunities')).toEqual({ worker: 'W2' });
    expect(labs.calls[1].args).toEqual({ checkout: 'h1' });
    await co.release();
    expect(pool.heldSlots()).not.toContain('worker-2');
    expect(labs.open.size).toBe(0);
  });

  it('two drivers of one labs user hold two workers at once', async () => {
    const labs = new FakeLabs();
    const a = new ConnectWebCheckout(labs.call, { use: 'test', holder: 'A', workers: null });
    const b = new ConnectWebCheckout(labs.call, { use: 'test', holder: 'B', workers: null });
    await a.checkout({ worker_id: 5, name: 'ACE Test 5', state: 'available' });
    await b.checkout({ worker_id: 6, name: 'ACE Test 6', state: 'available' });
    expect(await a.run('connect_web_opportunities')).toEqual({ worker: 'W5' });
    expect(await b.run('connect_web_opportunities')).toEqual({ worker: 'W6' });
  });

  it('a lost checkout throws ConnectWebCheckoutLost and never acts as another worker', async () => {
    const labs = new FakeLabs();
    const co = new ConnectWebCheckout(labs.call, { use: 'test', holder: 'A', workers: null });
    await co.checkout({ worker_id: 5, name: 'ACE Test 5', state: 'available' });
    labs.open.clear(); // taken over by another session
    await expect(co.run('connect_web_form_submit', { session_id: 's' })).rejects.toBeInstanceOf(ConnectWebCheckoutLost);
    expect(co.checkoutHandle).toBeNull();
    await expect(co.run('connect_web_opportunities')).rejects.toMatchObject({ code: 'NO_CHECKOUT' });
  });

  it('moving to the next worker keeps the handle and releases the previous slot lease', async () => {
    const labs = new FakeLabs();
    const co = new ConnectWebCheckout(labs.call, { use: 'test', holder: 'A', workers: workers() });
    await co.checkout({ worker_id: 1, name: name('worker-1'), state: 'available' });
    await co.checkout({ worker_id: 2, name: name('worker-2'), state: 'available' });
    expect(labs.calls[1].args.checkout).toBe('h1');
    expect(pool.heldSlots()).toContain('worker-2');
    expect(pool.heldSlots()).not.toContain('worker-1');
    await co.release();
  });

  it('a device session holding the slot stops the driver before connect-web is touched', async () => {
    const labs = new FakeLabs();
    pool.holdElsewhere('worker-3', 'session=device');
    const co = new ConnectWebCheckout(labs.call, { use: 'test', holder: 'A', workers: workers() });
    await expect(co.checkout({ worker_id: 3, name: name('worker-3'), state: 'available' })).rejects.toMatchObject({
      code: 'TEST_WORKER_SLOT_HELD',
    });
    expect(labs.calls).toEqual([]);
    pool.releaseElsewhere('worker-3');
  });

  it('refuses a labs that hands out no checkout handle (the shared slot)', async () => {
    const labs = new FakeLabs();
    labs.noHandles = true;
    const co = new ConnectWebCheckout(labs.call, { use: 'test', holder: 'A', workers: null });
    const err = await co.checkout({ worker_id: 5, name: 'ACE Test 5', state: 'available' }).catch((e) => e);
    expect(err).toBeInstanceOf(ConnectWebCheckoutError);
    expect(err.code).toBe('NO_CHECKOUT_HANDLE');
  });

  it('isLost reads the labs error line', () => {
    expect(isLost(lost())).toBe(true);
    expect(isLost(new Error('CONFLICT: ACE Test 5 is checked out by colleague'))).toBe(false);
  });
});

describe('connect-web busy check (device path)', async () => {
  const { busyFromWorkers, connectWebBusyChecker, workersOf } = await import('../../lib/connect-web-busy.js');
  const rows = [
    { name: 'ACE Test 3', state: 'in_use', held_by: 'lolson', can_take_over: false },
    { name: 'ACE Test 9', state: 'in_use', held_by: 'wouter', can_take_over: true },
    { name: 'ACE Test 5', state: 'in_use', held_by: 'ACE', holder: 'ace edesia-demo', can_take_over: false },
    { name: 'ACE Test 1', state: 'available' },
  ];

  it('names active connect-web holders and lets idle ones go', () => {
    expect([...busyFromWorkers(rows)]).toEqual([
      ['ACE Test 3', 'lolson'],
      ['ACE Test 5', 'ACE (ace edesia-demo)'],
    ]);
  });

  it('reads the labs answer, JSON or SSE, and is off with no token', async () => {
    const body = JSON.stringify({ jsonrpc: '2.0', id: 1, result: { structuredContent: { workers: rows } } });
    expect(workersOf(`event: message\ndata: ${body}\n`)).toHaveLength(4);
    expect(connectWebBusyChecker({ token: null })).toBeNull();
    const check = connectWebBusyChecker({ token: 't', fetchImpl: (async () => new Response(body)) as never })!;
    expect((await check()).has('ACE Test 3')).toBe(true);
  });
});
