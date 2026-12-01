// ace#3344 — a lease whose registration fails part-way is DISCARDED, not retried.
//
// Observed smallholder-seasonal/20261029-1243 (Phase 6 repair, lease
// 9a0312ec-…, cc-2.64.0): `LEASE_CLI_REGISTER_PART_B_FAILED` left the machine on
// an Android PIN lock screen, and every later `mobile_ensure_avd_running` reused
// that machine, so PART_A ("str_setup_message is visible") failed forever. A
// fresh lease registered cleanly in 192 s. Per CLAUDE.md "restore, don't
// adapt", the funnel releases the dirty machine and acquires a fresh one for
// the retry (bounded), and releases every machine it gives up on.
//
// This is control flow downstream of the device's response (which error code
// came back → release / re-acquire), so a mocked lease is the right proof; no
// device run is needed.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { MobileClient } from '../../../mcp/mobile/client.js';
import { MobileError } from '../../../mcp/mobile/errors.js';
import { TEST_PHONE, TEST_PHONE_LOCAL } from '../../fixtures/test-phone.js';
import { fakeLeaseForHeal } from '../../fixtures/lease-screens.js';

const ENV_TEST_USER = {
  phone: TEST_PHONE,
  phoneLocal: TEST_PHONE_LOCAL,
  countryCode: '+7',
  pin: '1234',
  backupCode: '123456789012',
  name: 'ACE Test',
};

function leaseInfo(n: number) {
  return {
    name: 'cc-2.64.0',
    serial: `lease:i-${n}`,
    status: 'booted',
    lease: {
      lease_id: `lease-${n}`, instance_id: `i-${n}`, expires_at: null, idle_release_s: 900, state: 'cc-2.64.0',
      selector_map_version: '2.64.0', reused: false, cli_version: '1.1.0',
      image_baseline_fingerprint: null, expected_baseline_fingerprint: 'x', baseline_parity: 'match', long_poll: 'unknown',
    },
  };
}

const partB = () =>
  new MobileError(
    'LEASE_CLI_REGISTER_PART_B_FAILED',
    'ace-mobile register-test-user: Failed to install apk /tmp/maestro-app.apk: Broken pipe (32)',
  );
const partA = () =>
  new MobileError(
    'LEASE_CLI_REGISTER_PART_A_FAILED',
    'ace-mobile register-test-user: Assert that id: org.commcare.dalvik:id/str_setup_message is visible... FAILED',
  );

/** A lease whose Nth acquire hands out machine `lease-N`, recording acquires and releases in order. */
function sequencedLease() {
  const lease = fakeLeaseForHeal();
  let current = 0;
  const events: string[] = [];
  lease.ensureAvdRunning = vi.fn(async () => {
    current += 1;
    events.push(`acquire:lease-${current}`);
    return leaseInfo(current) as any;
  });
  lease.stopAvd = vi.fn(async () => {
    events.push(`release:lease-${current}`);
  });
  const registerOn: string[] = [];
  return { lease, events, registerOn, machine: () => `lease-${current}` };
}

function makeClient(lease: unknown) {
  const avd: any = { ensureAvdRunning: vi.fn(), setLocation: vi.fn(), diagnose: vi.fn() };
  return new MobileClient({
    avd,
    lease: lease as any,
    bootstrapConfig: { apkVersion: '2.64.0', testUser: ENV_TEST_USER } as any,
  });
}

describe('lease registration failure discards the machine (ace#3344)', () => {
  let prev: string | undefined;
  beforeEach(() => {
    prev = process.env.ACE_MOBILE_BACKEND;
    process.env.ACE_MOBILE_BACKEND = 'lease';
  });
  afterEach(() => {
    if (prev === undefined) delete process.env.ACE_MOBILE_BACKEND;
    else process.env.ACE_MOBILE_BACKEND = prev;
  });

  it('PART_B failure → release lease 1, acquire again, retry registers on lease 2', async () => {
    const s = sequencedLease();
    s.lease.registerTestUser = vi
      .fn()
      .mockImplementationOnce(async () => {
        s.registerOn.push(s.machine());
        throw partB();
      })
      .mockImplementationOnce(async () => {
        s.registerOn.push(s.machine());
        return { alreadyRegistered: false, phone: '+7426' };
      });
    const client = makeClient(s.lease);

    const info = await client.ensureAvdRunning('cc-2.64.0');

    expect(s.events).toEqual(['acquire:lease-1', 'release:lease-1', 'acquire:lease-2']);
    expect(s.registerOn).toEqual(['lease-1', 'lease-2']);
    expect(info.lease?.lease_id).toBe('lease-2');
    expect(info.heal?.deviceUserState).toMatchObject({ verified_as: 'ready', healed_via: 'lease-bootstrap' });
    // The dirty machine is never offered `pm clear` + re-register (the old path).
    expect(s.lease.clearAppData).not.toHaveBeenCalled();
  });

  it('repeated registration failure → typed error after the bound, every lease released', async () => {
    const s = sequencedLease();
    s.lease.registerTestUser = vi.fn(async () => {
      s.registerOn.push(s.machine());
      throw s.registerOn.length === 1 ? partB() : partA();
    });
    const client = makeClient(s.lease);

    const err = await client.ensureAvdRunning('cc-2.64.0').catch((e) => e);

    expect(err).toBeInstanceOf(MobileError);
    expect(err.code).toBe('LEASE_REGISTRATION_EXHAUSTED');
    expect(err.diagnostics).toMatchObject({
      attempts: 2,
      lease_ids: ['lease-1', 'lease-2'],
      last_code: 'LEASE_CLI_REGISTER_PART_A_FAILED',
    });
    expect(err.message).toContain('str_setup_message');
    expect(s.registerOn).toEqual(['lease-1', 'lease-2']);
    // Each machine released after its failure — none is left for the next call to reuse.
    expect(s.events).toEqual(['acquire:lease-1', 'release:lease-1', 'acquire:lease-2', 'release:lease-2']);
  });

  it('a non-registration failure is not retried on a new machine', async () => {
    const s = sequencedLease();
    s.lease.registerTestUser = vi.fn(async () => {
      throw new MobileError('LEASE_CLI_RECIPE_MISSING', 'recipe missing');
    });
    const client = makeClient(s.lease);

    const err = await client.ensureAvdRunning('cc-2.64.0').catch((e) => e);

    expect(err.code).toBe('LEASE_CLI_RECIPE_MISSING');
    expect(s.events).toEqual(['acquire:lease-1']);
  });
});
