// The one-lock model (docs/superpowers/specs/2026-12-05-test-worker-lease-unification.md):
// named reservations, connect-web-aware auto-pick, and claimSlot for connect-web drivers.
import { describe, it, expect, vi } from 'vitest';
import { TestWorkerCheckout, type TestWorkerCheckoutOpts } from '../../lib/test-worker-lease.js';
import {
  loadReservations,
  mayTake,
  parseReservations,
  slotsReservedAgainst,
  type Reservations,
} from '../../lib/test-worker-reservations.js';
import { MobileError } from '../../mcp/mobile/errors.js';
import { FakeCanopyPool, fakeOpener, legacyEnv } from '../fixtures/fake-canopy-pool.js';

const RES: Reservations = parseReservations({
  reservations: {
    'edesia-demo': { slots: ['worker-3', 'worker-4'], why: 'demo personas', owner: 'jj' },
  },
});

function make(pool: FakeCanopyPool, opts: TestWorkerCheckoutOpts = {}) {
  let clock = 0;
  const warn = vi.fn();
  const co = new TestWorkerCheckout({
    baseUrl: 'https://canopy.test',
    token: 'pat',
    fetchImpl: pool.fetch,
    env: legacyEnv(),
    pollIntervalMs: 1_000,
    waitMs: 5_000,
    now: () => clock,
    sleepImpl: async (ms) => {
      clock += ms;
    },
    warn,
    syncReleaseImpl: vi.fn(),
    backgroundHeartbeat: false,
    releaseOnExit: false,
    ledgerPath: null,
    openSlotDataImpl: fakeOpener,
    retry: { retries: 0, sleepImpl: async () => {} },
    reservations: RES,
    reservation: null,
    ...opts,
  });
  return { co, warn };
}

async function rejection(p: Promise<unknown>): Promise<MobileError> {
  try {
    await p;
  } catch (e) {
    return e as MobileError;
  }
  throw new Error('expected a rejection');
}

describe('reservations file', () => {
  it('the shipped file parses, and reserves the demo personas', () => {
    const shipped = loadReservations();
    const slots = shipped.flatMap((r) => r.slots);
    expect(new Set(slots).size).toBe(slots.length);
    expect(mayTake('worker-5', null, shipped)).toBe(false);
    expect(mayTake('worker-5', 'edesia-demo', shipped)).toBe(true);
  });

  it('refuses a slot in two reservations, and a non-slot', () => {
    expect(() => parseReservations({ reservations: { a: { slots: ['worker-1'] }, b: { slots: ['worker-1'] } } })).toThrow(/both/);
    expect(() => parseReservations({ reservations: { a: { slots: ['ACE Test 1'] } } })).toThrow(/worker-N/);
  });

  it('a reservation skips only the others', () => {
    expect(slotsReservedAgainst(null, RES)).toEqual(['worker-3', 'worker-4']);
    expect(slotsReservedAgainst('edesia-demo', RES)).toEqual([]);
  });
});

describe('auto-pick: an ordinary device checkout', () => {
  it('skips reserved slots and asks for an unreserved one by name', async () => {
    const pool = new FakeCanopyPool();
    const { co } = make(pool);
    const held = await co.ensure(2);
    expect(held.map((h) => h.slot)).toEqual(['worker-1', 'worker-2']);
    expect(pool.acquires.map((a) => (a.params as { slot?: string })?.slot)).toEqual(['worker-1', 'worker-2']);
  });

  it('fails loud, naming the reservations, rather than take a reserved slot', async () => {
    const pool = new FakeCanopyPool();
    const { co } = make(pool);
    const err = await rejection(co.ensure(3));
    expect(err.code).toBe('TEST_WORKER_POOL_EXHAUSTED');
    expect(err.message).toMatch(/worker-3 reserved for "edesia-demo"/);
    expect(pool.heldSlots()).toEqual([]); // released what it took
  });

  it('a checkout acting for the reservation may take its slots', async () => {
    const pool = new FakeCanopyPool();
    const { co } = make(pool, { reservation: 'edesia-demo' });
    expect((await co.ensure(4)).map((h) => h.slot)).toEqual(['worker-1', 'worker-2', 'worker-3', 'worker-4']);
  });

  it('skips a worker checked out in connect-web, matched by name', async () => {
    const pool = new FakeCanopyPool();
    const busy = new Map([[String(pool.slotData.get('worker-1')!.public.name), 'wouter']]);
    const { co } = make(pool, { reservations: [], busyElsewhere: async () => busy });
    expect((await co.ensure(1))[0].slot).toBe('worker-2');
  });

  it('a slot taken between the list and the acquire is let go and the next tried', async () => {
    const pool = new FakeCanopyPool();
    const { co } = make(pool, { reservations: [] , busyElsewhere: async () => {
      if (!pool.heldSlots().includes('worker-1')) pool.holdElsewhere('worker-1'); // a racer wins worker-1
      return new Map();
    } });
    // The list (taken before the race) still shows worker-1 free on the first round.
    expect((await co.ensure(1))[0].slot).toBe('worker-2');
    expect([...pool.leases.values()].filter((l) => l.status === 'queued')).toEqual([]);
  });
});

describe('claimSlot: a connect-web driver holds a named worker', () => {
  it('holds the slot with no credentials opened, and device sessions then skip it', async () => {
    const pool = new FakeCanopyPool();
    const { co } = make(pool, { reservation: 'edesia-demo' });
    const claim = await co.claimSlot('worker-3');
    expect(claim).toMatchObject({ slot: 'worker-3', mode: 'locked', warning: null });
    expect(pool.heldSlots()).toEqual(['worker-3']);
    expect(co.heldWorkers()[0].worker.pin).toBe('');
    const other = make(pool, { reservation: 'edesia-demo' }).co;
    expect((await other.ensure(1))[0].slot).toBe('worker-1');
    expect(await co.release(['worker-3'])).toEqual(['worker-3']);
  });

  it('refuses a slot reserved for another use, naming it', async () => {
    const { co } = make(new FakeCanopyPool());
    const err = await rejection(co.claimSlot('worker-4'));
    expect(err.code).toBe('TEST_WORKER_SLOT_RESERVED');
    expect(err.message).toMatch(/edesia-demo/);
  });

  it('fails fast naming the holder when the slot is held, and leaves no queued lease', async () => {
    const pool = new FakeCanopyPool();
    pool.holdElsewhere('worker-1', 'session=device-run');
    const { co } = make(pool);
    const err = await rejection(co.claimSlot('worker-1'));
    expect(err.code).toBe('TEST_WORKER_SLOT_HELD');
    expect(err.message).toMatch(/device-run/);
    expect([...pool.leases.values()].filter((l) => l.status === 'queued')).toEqual([]);
  });

  it('maps a connect-web worker name to its slot', async () => {
    const pool = new FakeCanopyPool();
    const { co } = make(pool);
    const name = String(pool.slotData.get('worker-2')!.public.name);
    expect(await co.slotForWorkerName(` ${name.toUpperCase()} `)).toBe('worker-2');
    expect(await co.slotForWorkerName('Nobody')).toBeNull();
  });

  it('with no pool lock live it proceeds unlocked, warning', async () => {
    const pool = new FakeCanopyPool();
    pool.mode = 'undeclared';
    const { co, warn } = make(pool);
    const claim = await co.claimSlot('worker-1');
    expect(claim.mode).toBe('unlocked-fallback');
    expect(warn).toHaveBeenCalled();
  });
});
