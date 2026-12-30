/**
 * `bin/ace-hq-plan-ends` with the real HQ, Connect, Drive and board. What counts as ending, and the
 * card: `lib/hq-plan-ends.ts`. Which spaces: `lib/hq-plan-ends-read.ts`. Only GETs go to HQ and Connect.
 */
import { canopyExe } from '../lib/ace-canopy-pat.js';
import { AceGoogleAuth } from '../lib/ace-google-auth.js';
import { aceControlledOrgs } from '../lib/connect-orgs.js';
import { google } from '../lib/google-shim.js';
import { canopyPlanBoard, main } from '../lib/hq-plan-ends.js';
import { liveSpaces, spacesInRun, spacesOfOpportunities, type UsedSpaces } from '../lib/hq-plan-ends-read.js';
import { loadPluginEnv } from '../lib/load-plugin-env.js';
import { driveRuns } from '../lib/stopped-runs-read.js';
import { PlaywrightSession } from '../mcp/connect/auth/playwright-session.js';
import { PlaywrightBackend } from '../mcp/connect/backends/playwright.js';
import { buildCommCareRegistry } from '../mcp/connect/hq-backends.js';
import { buildHqClusterRegistry, KNOWN_HQ_BASE_URLS } from '../mcp/connect/hq-clusters.js';

loadPluginEnv(import.meta.url);
const CONNECT = process.env.CONNECT_BASE_URL || 'https://connect.dimagi.com';
/** A run nobody wrote to for longer is not live work; what it made shows as an active opportunity. */
const RUN_DAYS = 30;

const clusters = buildHqClusterRegistry(process.env);
const session = new PlaywrightSession({
  baseUrl: CONNECT,
  cchqBaseUrl: KNOWN_HQ_BASE_URLS.us,
  hqUsername: process.env.ACE_HQ_USERNAME,
  hqPassword: process.env.ACE_HQ_PASSWORD,
});
const { registry, sessions } = buildCommCareRegistry({
  // Connect signs in through the US server, so that one shares its session.
  clusters, sharedServer: 'us', sharedSession: session, sharedBaseUrl: KNOWN_HQ_BASE_URLS.us,
});

async function memberSpaces(server: string): Promise<string[]> {
  const { baseUrl, username, apiKey } = clusters.get(server);
  if (!username || !apiKey) throw new Error(`no user name and API key for the ${server} server`);
  const names: string[] = [];
  for (;;) {
    const res = await fetch(`${baseUrl}/api/user_domains/v1/?limit=100&offset=${names.length}`, {
      headers: { Authorization: `ApiKey ${username}:${apiKey}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = (await res.json()) as { meta?: { total_count?: number }; objects?: { domain_name?: string }[] };
    const page = (body.objects ?? []).map((o) => o.domain_name).filter((d): d is string => Boolean(d) && !names.includes(d!));
    names.push(...page);
    const total = body.meta?.total_count;
    if (total === undefined) throw new Error('HQ did not say how many there are');
    if (names.length >= total) return names;
    if (!page.length) throw new Error(`HQ listed ${names.length} of ${total}`);
  }
}

async function opportunitySpaces(): Promise<UsedSpaces> {
  const { request } = await session.getContext();
  const connect = new PlaywrightBackend({ baseUrl: CONNECT, csrfToken: session.getCsrfToken(), request, session });
  return spacesOfOpportunities(aceControlledOrgs(process.env), connect);
}

async function runSpaces(): Promise<UsedSpaces> {
  const { records, complete } = await driveRuns(google.drive({ version: 'v3', auth: new AceGoogleAuth() })).runs(new Date(Date.now() - RUN_DAYS * 86_400_000));
  const problems = complete ? [] : ['Drive searched only part of the shared drives, so a run and its space may be missing here.'];
  const spaces = records.flatMap((r) => {
    try {
      return spacesInRun(r.text).map((s) => ({ ...s, usedBy: `run ${r.opp}/${r.runId}` }));
    } catch (e) {
      problems.push(`The record of run ${r.opp}/${r.runId} could not be read, so its project space is not known: ${(e as Error).message.split('\n')[0]}`);
      return [];
    }
  });
  return { spaces, problems };
}

/** One read per server goes first: a server with its own login would else sign in once for every space. */
const first = new Map<string, Promise<unknown>>();
let code = 2;
try {
  code = await main(process.argv.slice(2), {
    now: Date.now(),
    spaces: () => liveSpaces({ servers: [...clusters.clusters.values()], memberSpaces, opportunitySpaces, runSpaces }),
    readPlan: async (space) => {
      const hq = registry.get(space.server);
      if (!hq) throw new Error(`ACE has no login for the ${space.server} server`);
      const read = () => hq.getSubscription({ domain: space.domain });
      const before = first.get(space.server);
      if (before) return before.then(read);
      const mine = read();
      first.set(space.server, mine.catch(() => undefined));
      return mine;
    },
    board: canopyPlanBoard(canopyExe() ?? 'canopy'),
    print: (line) => console.log(line),
  });
} finally {
  const closed = Promise.allSettled([session.close(), ...sessions.map((s) => s.close())]);
  await Promise.race([closed, new Promise((done) => setTimeout(done, 10_000))]);
}
// The sessions leave handles open, and a turn that waits for this script would hang (measured: 4 minutes).
process.exit(code);
