/**
 * A Connect-ready HQ space is three checks, not one (dimagi-internal/ace#3315):
 * the commcare_connect flag, the DATA_FORWARDING privilege, and a Connect form
 * forwarder (a connection to https://connect.dimagi.com/api/receiver/ used by
 * Data Forwarding). Observed on EU `connect-demo`, opportunity
 * 73985c73-08b9-40e8-a2b7-3f2e550ca2f1: first the flag was off ("Failed to
 * start learning"); after it was turned on, Start worked but no form reached
 * Connect, because the space had no forwarder.
 *
 * HQ responses below are the shapes recorded in the issue: the flag-off 400
 * body, the flag-on "Profile with id … not found" 400, list_connections' 404
 * message on connect-demo, and connection 9985 on connect-ace-prod (EU).
 */
import { describe, it, expect, vi } from 'vitest';
import {
  assessConnectReadySpace,
  isConnectReceiverUrl,
  CONNECT_RECEIVER_URL,
} from '../../../../lib/connect-ready-space.js';
import { preflightConnectReadySpace } from '../../../../mcp/connect/backends/commcare-preflight.js';
import { AtomArgUsageError } from '../../../../lib/atom-payload-resolver.js';

const FLAG_OFF_BODY = '{"error": "You don\'t have permission to use connect_username field"}';
const FLAG_ON_BODY = '{"error": "Profile with id ace-flag-probe-no-such-profile not found"}';
const NO_DF_ERROR =
  'commcare_list_connections: 404 — domain connect-demo does not have DATA_FORWARDING privilege (Pro Edition required).';
const CONNECT_CONN = {
  id: 9985,
  name: 'Connect',
  url: 'https://connect.dimagi.com/api/receiver/',
  used_by: 'Data Forwarding',
};

function flagFetch(status: number, body: string): typeof fetch {
  return vi.fn(async () => ({ status, text: async () => body }) as unknown as Response) as unknown as typeof fetch;
}

const base = {
  domain: 'connect-demo',
  server: 'eu',
  base_url: 'https://eu.commcarehq.org',
  hq_username: 'ace@dimagi-ai.com',
  api_key: 'k',
};

describe('assessConnectReadySpace', () => {
  it('ready only when flag on, Data Forwarding present, and a Connect forwarder exists', () => {
    const r = assessConnectReadySpace({
      domain: 'connect-ace-prod',
      server: 'eu',
      connect_flag: 'on',
      connections: { connections: [CONNECT_CONN] },
    });
    expect(r.ready).toBe(true);
    expect(r.not_ready).toEqual([]);
    expect(r.blocker).toBe('');
    expect(r.checks.connect_forwarder.connection_id).toBe(9985);
  });

  it('connect-demo before the fix: flag off and no DATA_FORWARDING → all three named', () => {
    const r = assessConnectReadySpace({
      domain: 'connect-demo',
      server: 'eu',
      connect_flag: 'off',
      connections: { error: NO_DF_ERROR },
    });
    expect(r.ready).toBe(false);
    expect(r.not_ready).toEqual(['connect_flag', 'data_forwarding', 'connect_forwarder']);
    expect(r.blocker).toMatch(/EU HQ space "connect-demo" is not Connect-ready/);
    expect(r.blocker).toMatch(/Failed to start learning/);
    expect(r.blocker).toMatch(/Forward Form Metadata to Commcare Connect/);
  });

  it('connect-demo after the flag: flag on but no forwarder still halts (the second silent failure)', () => {
    const r = assessConnectReadySpace({
      domain: 'connect-demo',
      connect_flag: 'on',
      connections: { connections: [] },
    });
    expect(r.ready).toBe(false);
    expect(r.not_ready).toEqual(['connect_forwarder']);
    expect(r.checks.data_forwarding.state).toBe('ok');
    expect(r.blocker).toContain(CONNECT_RECEIVER_URL);
  });

  it('a Connect connection that no Data Forwarding uses is not a forwarder', () => {
    const r = assessConnectReadySpace({
      domain: 'd',
      connect_flag: 'on',
      connections: { connections: [{ ...CONNECT_CONN, used_by: '' }] },
    });
    expect(r.checks.connect_forwarder.state).toBe('missing');
    expect(r.checks.connect_forwarder.connection_id).toBe(9985);
  });

  it('a forwarder to some other URL does not count', () => {
    const r = assessConnectReadySpace({
      domain: 'd',
      connect_flag: 'on',
      connections: { connections: [{ ...CONNECT_CONN, url: 'https://example.org/receiver/' }] },
    });
    expect(r.not_ready).toEqual(['connect_forwarder']);
  });

  it('unknown is never ready: unrecognised flag answer and an unexplained list error', () => {
    const r = assessConnectReadySpace({
      domain: 'd',
      connect_flag: 'unknown',
      connections: { error: 'commcare_list_connections POST /a/d/motech/conn/ returned 500: boom' },
    });
    expect(r.ready).toBe(false);
    expect(r.checks.connect_flag.state).toBe('unknown');
    expect(r.checks.data_forwarding.state).toBe('unknown');
    expect(r.checks.connect_forwarder.state).toBe('unknown');
  });

  it('receiver URL match tolerates case and a missing trailing slash only', () => {
    expect(isConnectReceiverUrl('HTTPS://connect.dimagi.com/api/receiver')).toBe(true);
    expect(isConnectReceiverUrl('https://connect.dimagi.com/api/receiver/x/')).toBe(false);
  });
});

describe('preflightConnectReadySpace', () => {
  it('reads the flag from HQ and the connections from the backend, then assesses', async () => {
    const listConnections = vi.fn(async () => ({ connections: [CONNECT_CONN] }));
    const r = await preflightConnectReadySpace({ ...base, listConnections }, flagFetch(400, FLAG_ON_BODY));
    expect(r.ready).toBe(true);
    expect(listConnections).toHaveBeenCalledOnce();
  });

  it('flag off + list_connections 404 → not ready, names the flag and Data Forwarding', async () => {
    const listConnections = vi.fn(async () => {
      throw new Error(NO_DF_ERROR);
    });
    const r = await preflightConnectReadySpace({ ...base, listConnections }, flagFetch(400, FLAG_OFF_BODY));
    expect(r.ready).toBe(false);
    expect(r.checks.connect_flag.state).toBe('missing');
    expect(r.checks.data_forwarding.state).toBe('missing');
  });

  it('a probe that CREATED a user is reported, not read as ready', async () => {
    const listConnections = vi.fn(async () => ({ connections: [CONNECT_CONN] }));
    const r = await preflightConnectReadySpace({ ...base, listConnections }, flagFetch(201, '{}'));
    expect(r.ready).toBe(false);
    expect(r.checks.connect_flag.state).toBe('unknown');
    expect(r.checks.connect_flag.evidence).toMatch(/CREATED/);
  });

  it('refuses a non-commcarehq base URL before any request', async () => {
    const f = flagFetch(400, FLAG_ON_BODY);
    await expect(
      preflightConnectReadySpace({ ...base, base_url: 'https://evil.example', listConnections: async () => ({ connections: [] }) }, f),
    ).rejects.toBeInstanceOf(AtomArgUsageError);
    expect(f).not.toHaveBeenCalled();
  });
});
