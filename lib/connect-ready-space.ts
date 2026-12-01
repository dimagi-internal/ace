/**
 * Is a CommCare HQ project space ready to carry a Connect opportunity's apps?
 * (dimagi-internal/ace#3315)
 *
 * A space is Connect-ready only when THREE things hold. Missing any one of them
 * fails silently, on the phone or nowhere at all, while every ACE read-back of
 * the opportunity is green:
 *
 *   1. HQ's `commcare_connect` feature flag. Without it HQ refuses the
 *      `connect_username` field Connect sends when a worker taps Start, so the
 *      worker sees only "Failed to start learning" (observed 2026-10-27 on EU
 *      `connect-demo`, opportunity 73985c73-08b9-40e8-a2b7-3f2e550ca2f1).
 *   2. The DATA_FORWARDING privilege (Pro / Advanced / Enterprise edition).
 *      HQ registers no repeat records without it (`domain_can_forward`,
 *      corehq/motech/repeaters/models.py), so a Free space forwards nothing even
 *      with a forwarder configured.
 *   3. A Connect form forwarder: a `ConnectFormRepeater` on a connection to
 *      `https://connect.dimagi.com/api/receiver/`. HQ only sends forms to
 *      Connect through it, and nothing in HQ creates one (observed 2026-10-28 on
 *      `connect-demo`: the flag was on and Start worked, but
 *      `connect_get_learn_progress` stayed at 0% because the forwarding page
 *      said "You haven't configured any services to forward to yet").
 *
 * The flag answer comes from `probeConnectFlag`
 * (`mcp/connect/backends/commcare-preflight.ts`, ace#3040); 2 and 3 come from
 * `commcare_list_connections`, which 404s with "does not have DATA_FORWARDING
 * privilege" on a space without the privilege, and otherwise lists each
 * connection's `url` and `used_by`.
 *
 * **Residual (named, not guessed):** no ACE atom reads a domain's repeaters, so
 * check 3 accepts a connection to the Connect receiver whose `used_by` includes
 * "Data Forwarding" — the same evidence `skills/app-deploy` uses to confirm
 * Nova's `connect-forwarder` item (ace#3164). It proves SOME forwarder uses the
 * Connect connection, not that it is a `ConnectFormRepeater` rather than a plain
 * form forwarder pointed at the same URL.
 */

/** Connect's form receiver — the URL a Connect forwarder's connection must point at. */
export const CONNECT_RECEIVER_URL = 'https://connect.dimagi.com/api/receiver/';

/** One row of `commcare_list_connections`. */
export interface ListedConnection {
  id: number;
  name: string;
  url: string;
  used_by: string;
}

/** What the caller observed; each half is either a result or the error HQ gave. */
export interface ConnectReadySpaceObservation {
  domain: string;
  /** HQ cluster short name (`us`, `eu`, …), echoed into the result. */
  server?: string;
  /** `probeConnectFlag(...).state`, or `unknown` when it could not run. */
  connect_flag: 'on' | 'off' | 'unknown';
  /** Evidence line for the flag (HQ's status + message). */
  connect_flag_evidence?: string;
  /** `commcare_list_connections` result, or the message it threw. */
  connections: { connections: ListedConnection[] } | { error: string };
}

export type ReadinessState = 'ok' | 'missing' | 'unknown';

export interface ReadinessItem {
  state: ReadinessState;
  evidence: string;
}

export interface ConnectReadySpaceResult {
  domain: string;
  server?: string;
  /** True only when all three checks are `ok`. `unknown` is never ready. */
  ready: boolean;
  checks: {
    connect_flag: ReadinessItem;
    data_forwarding: ReadinessItem;
    connect_forwarder: ReadinessItem & { connection_id?: number };
  };
  /** Names of the checks that are not `ok`, in check order. */
  not_ready: Array<'connect_flag' | 'data_forwarding' | 'connect_forwarder'>;
  /** The halt message naming every missing piece and its fix; empty when ready. */
  blocker: string;
}

function normaliseUrl(url: string): string {
  const u = url.trim().toLowerCase();
  return u.endsWith('/') ? u : `${u}/`;
}

/** True when `url` is Connect's form receiver (trailing slash and case tolerant). */
export function isConnectReceiverUrl(url: string): boolean {
  return normaliseUrl(url) === CONNECT_RECEIVER_URL;
}

const DATA_FORWARDING_DENIED = /DATA_FORWARDING privilege/i;

/**
 * Turn the observations into the three-check verdict and a halt message.
 * Pure — the live reads happen in `preflightConnectReadySpace`.
 */
export function assessConnectReadySpace(obs: ConnectReadySpaceObservation): ConnectReadySpaceResult {
  const space = obs.server ? `${obs.server.toUpperCase()} HQ space "${obs.domain}"` : `HQ space "${obs.domain}"`;
  const flagEvidence = obs.connect_flag_evidence ?? '';

  const connect_flag: ReadinessItem =
    obs.connect_flag === 'on'
      ? { state: 'ok', evidence: `commcare_connect flag ON. ${flagEvidence}`.trim() }
      : obs.connect_flag === 'off'
        ? { state: 'missing', evidence: `commcare_connect flag OFF. ${flagEvidence}`.trim() }
        : { state: 'unknown', evidence: `commcare_connect flag answer unrecognised. ${flagEvidence}`.trim() };

  let data_forwarding: ReadinessItem;
  let connect_forwarder: ReadinessItem & { connection_id?: number };

  if ('error' in obs.connections) {
    const err = obs.connections.error;
    if (DATA_FORWARDING_DENIED.test(err)) {
      data_forwarding = { state: 'missing', evidence: `commcare_list_connections: ${err}` };
      connect_forwarder = {
        state: 'missing',
        evidence: 'No Data Forwarding on this space, so it cannot have a Connect forwarder.',
      };
    } else {
      data_forwarding = { state: 'unknown', evidence: `commcare_list_connections failed: ${err}` };
      connect_forwarder = { state: 'unknown', evidence: 'Connections could not be read.' };
    }
  } else {
    const conns = obs.connections.connections;
    data_forwarding = {
      state: 'ok',
      evidence: `commcare_list_connections answered (${conns.length} connection(s)), so the space has DATA_FORWARDING.`,
    };
    const toReceiver = conns.filter((c) => isConnectReceiverUrl(c.url));
    const forwarding = toReceiver.find((c) => /data forwarding/i.test(c.used_by));
    if (forwarding) {
      connect_forwarder = {
        state: 'ok',
        connection_id: forwarding.id,
        evidence: `Connection ${forwarding.id} ("${forwarding.name}") → ${forwarding.url}, used by ${forwarding.used_by}.`,
      };
    } else if (toReceiver.length > 0) {
      const c = toReceiver[0];
      connect_forwarder = {
        state: 'missing',
        connection_id: c.id,
        evidence: `Connection ${c.id} ("${c.name}") points at ${c.url} but no Data Forwarding uses it (used_by: "${c.used_by}").`,
      };
    } else {
      connect_forwarder = {
        state: 'missing',
        evidence: `No connection points at ${CONNECT_RECEIVER_URL}.`,
      };
    }
  }

  const checks = { connect_flag, data_forwarding, connect_forwarder };
  const not_ready = (Object.keys(checks) as Array<keyof typeof checks>).filter((k) => checks[k].state !== 'ok');

  const fixes: Record<keyof typeof checks, string> = {
    connect_flag:
      `commcare_connect flag (${connect_flag.state}): an HQ superuser adds "${obs.domain}" to the ` +
      'commcare_connect feature flag (HQ → Feature flags → commcare_connect). Without it every worker who taps ' +
      'Start sees "Failed to start learning".',
    data_forwarding:
      `Data Forwarding privilege (${data_forwarding.state}): the space needs a Pro, Advanced or Enterprise ` +
      'subscription (a Dimagi HQ admin sets it, e.g. "Test or Demo Project"). Without it HQ forwards no forms.',
    connect_forwarder:
      `Connect forwarder (${connect_forwarder.state}): an HQ admin of the space adds Connection Settings for ` +
      `${CONNECT_RECEIVER_URL} with that HQ server's Connect OAuth2 client, then Data Forwarding → ` +
      '"Forward Form Metadata to Commcare Connect" (ConnectFormRepeater) on it. Without it no Learn or Deliver ' +
      'form reaches Connect; forms submitted before it exists are never forwarded.',
  };

  const blocker =
    not_ready.length === 0
      ? ''
      : `${space} is not Connect-ready — ${not_ready.length} of 3 checks not passed:\n` +
        not_ready.map((k) => `- ${fixes[k]} Evidence: ${checks[k].evidence}`).join('\n');

  return { domain: obs.domain, server: obs.server, ready: not_ready.length === 0, checks, not_ready, blocker };
}
