// ace#3631 — a connect-web driver holds its OWN handled checkout (connect-labs#3469);
// labs takes the canopy lease for it, and refuses a worker held or reserved elsewhere.
import { describe, it, expect, vi } from 'vitest';
import {
  ConnectWebCheckout,
  ConnectWebCheckoutError,
  ConnectWebCheckoutLost,
  isLost,
} from '../../lib/connect-web-checkout.js';
/** A fake labs MCP: handled checkouts, one holder per worker, CHECKOUT_LOST on an ended handle. */
class FakeLabs {
  open = new Map<string, number>(); // handle → worker_id
  calls: Array<{ tool: string; args: Record<string, unknown> }> = [];
  seq = 0;
  noHandles = false;
  refuse: string | null = null;
  call = async (tool: string, args: Record<string, unknown>): Promise<any> => {
    this.calls.push({ tool, args });
    if (tool === 'connect_web_checkout') {
      if (this.noHandles) return { checked_out: `W${args.worker}`, worker_id: args.worker };
      if (this.refuse) throw new Error(`connect_web_checkout failed: {"error_code":"WORKER_HELD","message":"${this.refuse}"}`);
      const handle = (args.checkout as string) ?? `h${++this.seq}`;
      if (args.checkout && !this.open.has(handle)) throw lost();
      this.open.set(handle, Number(args.worker));
      return {
        checked_out: `W${args.worker}`, worker_id: args.worker, checkout: handle, holder: args.holder,
        canopy: { slot: `worker-${args.worker}`, lease_id: `L${args.worker}`, reservation: args.reservation ?? null },
      };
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

describe('ConnectWebCheckout', () => {
  it('takes a handled checkout (labs takes the canopy lease) and passes the handle on every call', async () => {
    const labs = new FakeLabs();
    const co = new ConnectWebCheckout(labs.call, { use: 'test', holder: 'ace test A' });
    await co.checkout({ worker_id: 2, name: 'ACE Test 2', state: 'available' });
    expect(labs.calls[0]).toEqual({ tool: 'connect_web_checkout', args: { worker: 2, holder: 'ace test A', take_over: false } });
    expect(await co.run('connect_web_opportunities')).toEqual({ worker: 'W2' });
    expect(labs.calls[1].args).toEqual({ checkout: 'h1' });
    await co.release();
    expect(labs.open.size).toBe(0);
  });

  it('sends connect_web_surface_set without a handle, checked out or not (labs refuses one)', async () => {
    const labs = new FakeLabs();
    const call = labs.call;
    labs.call = async (tool, args) => (tool === 'connect_web_surface_set' ? (labs.calls.push({ tool, args }), { surface: 'aiki' }) : call(tool, args));
    const co = new ConnectWebCheckout(labs.call, { use: 'edesia-demo', holder: 'B' });
    await co.run('connect_web_surface_set', { surface: 'aiki', opportunity_id: 2556 });
    await co.checkout({ worker_id: 5, name: 'ACE Test 5' } as any);
    await co.run('connect_web_surface_set', { surface: 'aiki', opportunity_id: 2556 });
    const sets = labs.calls.filter((c) => c.tool === 'connect_web_surface_set');
    expect(sets).toHaveLength(2);
    for (const c of sets) expect(c.args).toEqual({ surface: 'aiki', opportunity_id: 2556 });
  });

  it('acts for a canopy-web reservation only when told to', async () => {
    const labs = new FakeLabs();
    const co = new ConnectWebCheckout(labs.call, { use: 'edesia-demo', holder: 'A', reservation: 'edesia-demo' });
    await co.checkout({ worker_id: 5, name: 'ACE Test 5', state: 'available' });
    expect(labs.calls[0].args).toMatchObject({ reservation: 'edesia-demo' });
    const plain = new ConnectWebCheckout(labs.call, { use: 'edesia-demo', holder: 'B' });
    await plain.checkout({ worker_id: 6, name: 'ACE Test 6', state: 'available' });
    expect(labs.calls[1].args).not.toHaveProperty('reservation');
  });

  it('two drivers of one labs user hold two workers at once', async () => {
    const labs = new FakeLabs();
    const a = new ConnectWebCheckout(labs.call, { use: 'test', holder: 'A', });
    const b = new ConnectWebCheckout(labs.call, { use: 'test', holder: 'B', });
    await a.checkout({ worker_id: 5, name: 'ACE Test 5', state: 'available' });
    await b.checkout({ worker_id: 6, name: 'ACE Test 6', state: 'available' });
    expect(await a.run('connect_web_opportunities')).toEqual({ worker: 'W5' });
    expect(await b.run('connect_web_opportunities')).toEqual({ worker: 'W6' });
  });

  it('a lost checkout throws ConnectWebCheckoutLost and never acts as another worker', async () => {
    const labs = new FakeLabs();
    const co = new ConnectWebCheckout(labs.call, { use: 'test', holder: 'A', });
    await co.checkout({ worker_id: 5, name: 'ACE Test 5', state: 'available' });
    labs.open.clear(); // taken over by another session
    await expect(co.run('connect_web_form_submit', { session_id: 's' })).rejects.toBeInstanceOf(ConnectWebCheckoutLost);
    expect(co.checkoutHandle).toBeNull();
    await expect(co.run('connect_web_opportunities')).rejects.toMatchObject({ code: 'NO_CHECKOUT' });
  });

  it('moving to the next worker keeps the handle', async () => {
    const labs = new FakeLabs();
    const co = new ConnectWebCheckout(labs.call, { use: 'test', holder: 'A' });
    await co.checkout({ worker_id: 1, name: 'ACE Test', state: 'available' });
    await co.checkout({ worker_id: 2, name: 'ACE Test 2', state: 'available' });
    expect(labs.calls[1].args.checkout).toBe('h1');
    await co.release();
  });

  it('a worker canopy-web says is held on a device is refused by labs, naming the holder', async () => {
    const labs = new FakeLabs();
    labs.refuse = 'worker-3 is held by host=x pid=1 (ace@dimagi-ai.com)';
    const co = new ConnectWebCheckout(labs.call, { use: 'test', holder: 'A' });
    const err = await co.checkout({ worker_id: 3, name: 'ACE Test 3', state: 'available' }).catch((e) => e);
    expect(String(err.message)).toContain('held by host=x');
    expect(co.checkoutHandle).toBeNull();
  });

  it('refuses a labs that hands out no checkout handle (the shared slot)', async () => {
    const labs = new FakeLabs();
    labs.noHandles = true;
    const co = new ConnectWebCheckout(labs.call, { use: 'test', holder: 'A', });
    const err = await co.checkout({ worker_id: 5, name: 'ACE Test 5', state: 'available' }).catch((e) => e);
    expect(err).toBeInstanceOf(ConnectWebCheckoutError);
    expect(err.code).toBe('NO_CHECKOUT_HANDLE');
  });

  it('isLost reads the labs error line', () => {
    expect(isLost(lost())).toBe(true);
    expect(isLost(new Error('CONFLICT: ACE Test 5 is checked out by colleague'))).toBe(false);
  });
});
