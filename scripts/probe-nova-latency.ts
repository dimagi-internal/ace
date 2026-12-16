/**
 * `probe-nova-latency` — the `nova_whole_app_latency` canary (dimagi-internal/ace#3717).
 *
 * Times ONE read-only `check_project_space_compatibility` on a reference app
 * that has case selections and child-case links — the shape that made Nova's
 * whole-app analysis quadratic in voidcraft-labs/commcare-nova#1010 (fixed in
 * #1017). Healthy is ~10 s; WARN above 60 s, FAIL above 180 s or on a cut-off.
 * A FAIL means: do not start a Phase 3 upload, and do not retry a stalled one
 * (`lib/nova-whole-app-stall.ts`).
 *
 *   npx tsx scripts/probe-nova-latency.ts [--format=lines|json] [--app <nova_app_id>] [--domain <hq_domain>]
 *
 * Config (per-machine `.env`, never hardcoded):
 *   ACE_NOVA_LATENCY_APP_ID   the reference app (a large Deliver app with case
 *                             selections + child links that ACE can view)
 *   ACE_HQ_DOMAIN             the project space the check is asked about
 * Unset → INFO "not checked" (never a silent PASS).
 *
 * `bin/ace-doctor` runs `--format=lines` (PASS/WARN/FAIL/INFO lines, the
 * same contract as `doctor-nova-scopes.ts`). Exit status is ALWAYS 0 in lines
 * mode so a crash can never take doctor down; `--format=json` exits 0/1/2 for
 * pass/warn/fail so it can run on a schedule.
 */
import { loadPluginEnv } from '../lib/load-plugin-env.js';
import { novaCall } from '../lib/nova-rpc.js';
import { latencyVerdict, NOVA_LATENCY_FAIL_MS, NOVA_LATENCY_WARN_MS } from '../lib/nova-whole-app-stall.js';

function arg(name: string): string | undefined {
  const eq = process.argv.find((a) => a.startsWith(`--${name}=`));
  if (eq) return eq.slice(name.length + 3);
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const SCOPE =
  'one read-only check_project_space_compatibility on the configured reference app, timed from this machine with NOVA_API_KEY';
/** The call is abandoned just past the FAIL line, so the probe costs at most ~3 minutes. */
const HARD_TIMEOUT_MS = NOVA_LATENCY_FAIL_MS + 5_000;

interface Reading {
  status: 'pass' | 'warn' | 'fail' | 'skip';
  appId?: string;
  domain?: string;
  ms?: number;
  error?: string;
  summary: string;
  fix?: string;
}

async function measure(): Promise<Reading> {
  loadPluginEnv(import.meta.url);
  const appId = arg('app') || process.env.ACE_NOVA_LATENCY_APP_ID || '';
  const domain = arg('domain') || process.env.ACE_HQ_DOMAIN || '';
  if (!process.env.NOVA_API_KEY) {
    return { status: 'skip', summary: 'not checked — NOVA_API_KEY not set', fix: 'see nova_env / nova_auth above' };
  }
  if (!appId || !domain) {
    return {
      status: 'skip',
      summary: `not checked — ${!appId ? 'ACE_NOVA_LATENCY_APP_ID' : 'ACE_HQ_DOMAIN'} not set`,
      fix:
        'set ACE_NOVA_LATENCY_APP_ID in the local-only block of the plugin-data .env to a large Nova app with case ' +
        'selections + child links (playbook/integrations/nova-integration.md § Whole-app stall)',
    };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), HARD_TIMEOUT_MS);
  const t0 = Date.now();
  try {
    await novaCall(
      'check_project_space_compatibility',
      { app_id: appId, domain },
      { fetchImpl: (u, init) => fetch(u, { ...init, signal: controller.signal }) },
    );
    const ms = Date.now() - t0;
    const status = latencyVerdict(ms);
    const secs = (ms / 1000).toFixed(1);
    return {
      status,
      appId,
      domain,
      ms,
      summary: `check_project_space_compatibility on ${appId} took ${secs}s (WARN > ${NOVA_LATENCY_WARN_MS / 1000}s, FAIL > ${NOVA_LATENCY_FAIL_MS / 1000}s)`,
      fix:
        status === 'pass'
          ? undefined
          : 'Nova whole-app analysis is slow: do not start or retry uploads; time a small app to tell regression from load, then file upstream (playbook/integrations/nova-integration.md § Whole-app stall)',
    };
  } catch (e) {
    const ms = Date.now() - t0;
    const error = (e as Error)?.message ?? String(e);
    // A tool-level rejection (wrong domain, no access) is a config problem, not latency.
    if (/rejected the call|HTTP 4\d\d/.test(error)) {
      return {
        status: 'warn',
        appId,
        domain,
        ms,
        error,
        summary: `could not time ${appId}: ${error.slice(0, 200)}`,
        fix: 'check ACE_NOVA_LATENCY_APP_ID is an app this NOVA_API_KEY can view and ACE_HQ_DOMAIN is reachable from it',
      };
    }
    return {
      status: latencyVerdict(ms, true),
      appId,
      domain,
      ms,
      error,
      summary: `check_project_space_compatibility on ${appId} failed after ${(ms / 1000).toFixed(1)}s: ${error.slice(0, 200)}`,
      fix: 'NOVA_WHOLE_APP_STALL territory: do not retry uploads; see playbook/integrations/nova-integration.md § Whole-app stall',
    };
  } finally {
    clearTimeout(timer);
  }
}

const format = arg('format') ?? 'lines';
let reading: Reading;
try {
  reading = await measure();
} catch (e) {
  reading = { status: 'warn', summary: `probe crashed: ${(e as Error)?.message ?? e}` };
}
if (format === 'json') {
  process.stdout.write(JSON.stringify(reading) + '\n');
  process.exit(reading.status === 'fail' ? 2 : reading.status === 'warn' ? 1 : 0);
}
const label = reading.status === 'skip' ? 'INFO' : reading.status.toUpperCase();
console.log(`${label} nova_whole_app_latency: ${reading.summary}`);
console.log(`  scope: ${SCOPE}`);
if (reading.fix) console.log(`  fix: ${reading.fix}`);
process.exit(0);
