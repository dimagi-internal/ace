/**
 * clone-setup-checklist — the operator setup that opens every
 * `/ace:clone-to-new-workspace` (operator decision, Jon 2026-10-02), and the
 * checks ACE runs once the operator says "done". All wording and URLs live in
 * `lib/clone-setup-checklist.ts`; this script only does I/O.
 *
 *   npx tsx scripts/clone-setup-checklist.ts [print] --workspace <ws> \
 *       --hq-domain <slug> [--pm-org <slug>] [--nm-org <slug>] [--skip-connect]
 *     Print the checklist to send the operator, verbatim (markdown). It asks
 *     only for what ace@ cannot do (ace#3014): HQ demo mode, and Program
 *     manager on the program org's edit page. ACE creates the HQ space
 *     first (`commcare_create_domain`, hr_name `connect-ace-<ws>`) and passes
 *     the slug HQ returned as --hq-domain, which is therefore required.
 *
 *   npx tsx scripts/clone-setup-checklist.ts create-orgs --workspace <ws> [--pm-org <slug>] [--nm-org <slug>]
 *     ACE creates the two Connect orgs itself (ace@ holds all_org_profile_edit_access
 *     since dimagi/commcare-connect#1580): `<ws>-pm-test` and `<ws>-nm-test` unless
 *     flags say otherwise. Idempotent: an org ace@ already administers is skipped;
 *     a slug owned by someone else, or a create Connect suffixed, fails loudly.
 *     Prints JSON `{ok, orgs[]}`; exit 1 on any failure.
 *
 *   npx tsx scripts/clone-setup-checklist.ts verify --workspace <ws> [slugs…] [--live]
 *     Without --live: list every read-only check ACE runs (session GETs + MCP calls).
 *     With --live: run the session checks (HQ my_role, Connect org home + program
 *     init) and print JSON `{ok, results[]}`; exit 1 when any fails. The MCP
 *     checks (commcare_get_subscription, commcare_list_apps,
 *     connect_list_programs, connect_list_opportunities) are the skill's to run.
 *
 *   npx tsx scripts/clone-setup-checklist.ts accept-invites --hq-domain <slug> \
 *       [--pm-org <slug>] [--nm-org <slug>] [--days 30] [--hq-cluster us|eu]
 *     Then runs the live checks. Normally there is nothing to accept: ACE
 *     created the HQ space and both orgs, so it is already their Admin and the
 *     script looks for no invitation. Only for a space or org someone else
 *     created and invited ace@ to (one passed by flag) does it find the
 *     invitation in ace@'s mailbox (gog, identity from config/agent.json) and
 *     accept it with ACE's own HQ / Connect session. A missing invitation is
 *     reported, never guessed around; an already-accepted one is fine (the
 *     read-back is the authority).
 *     HQ is multi-cluster (ace#3297): the search covers every cluster's
 *     noreply sender (`HQ_INVITE_SENDERS`), and the invitation is accepted and
 *     read back on the cluster its link points at — US through the Connect
 *     session, any other cluster (EU) through its own sign-in with
 *     `ACE_HQ_<SERVER>_USERNAME/PASSWORD` (`mcp/connect/hq-clusters.ts`).
 *     `--hq-cluster eu` pins the cluster (also for `verify --live`).
 *
 * Auth is reused, never reimplemented: HQ and Connect both go through the
 * Connect `PlaywrightSession` (its OAuth-via-HQ flow leaves valid HQ cookies in
 * the same jar). HTTP only — no click-driving — except the one sign-in form a
 * non-US HQ cluster needs (`HqClusters.request`), which fills the same fields
 * `hqOAuthLogin` does.
 */
import { spawnSync } from 'node:child_process';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, type APIRequestContext, type Browser } from 'playwright';
import { PlaywrightSession } from '../mcp/connect/auth/playwright-session.js';
import { loadPluginEnv } from '../lib/load-plugin-env.js';
import { resolveGogIdentity } from '../lib/gog-identity.js';
import { csrfFromHtml } from '../lib/hq-web-users-page.js';
import {
  CONNECT_BASE_URL,
  classifyConnectProbe,
  classifyHqMyRole,
  classifyOrgCreate,
  classifyOrgPreflight,
  connectOrgHomeUrl,
  connectOrgMembersUrl,
  connectProgramInitUrl,
  extractConnectInviteUrl,
  extractHqInvite,
  hqInviteSearchQuery,
  HQ_INVITE_SENDERS,
  hqMyRoleUrl,
  renderCloneSetupChecklist,
  renderVerifyChecks,
  withDefaultOrgs,
  type CloneSetupSlugs,
  type OrgCreateResult,
  type ProbeResult,
} from '../lib/clone-setup-checklist.js';
import { HQ_BASE_URL } from '../lib/hq-enterprise-flip.js';
import { buildHqClusterRegistry, inferServerFromBaseUrl, type HqServer } from '../mcp/connect/hq-clusters.js';
import { safeErrorReport } from '../lib/safe-error.js';

loadPluginEnv(import.meta.url);
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
const flag = (name: string) => process.argv.includes(`--${name}`);

function slugs(): CloneSetupSlugs {
  return withDefaultOrgs({
    workspace: arg('workspace') ?? '',
    hqDomain: arg('hq-domain'),
    pmOrg: arg('pm-org'),
    nmOrg: arg('nm-org'),
    skipConnect: flag('skip-connect'),
  });
}

function session(): PlaywrightSession {
  return new PlaywrightSession({
    baseUrl: process.env.CONNECT_BASE_URL || CONNECT_BASE_URL,
    cchqBaseUrl: HQ_BASE_URL,
    hqUsername: process.env.ACE_HQ_USERNAME,
    hqPassword: process.env.ACE_HQ_PASSWORD,
  });
}

/** The cluster the Connect session's OAuth-via-HQ cookies are valid on (US). */
const CONNECT_HQ_SERVER = inferServerFromBaseUrl(HQ_BASE_URL);

/**
 * HQ request contexts, one per cluster (ace#3297). The cluster Connect's OAuth
 * runs through (US) reuses the Connect session's cookie jar; any other cluster
 * gets its own browser, signed in to that HQ directly with its
 * `ACE_HQ_<SERVER>_USERNAME/PASSWORD` from `buildHqClusterRegistry` — the
 * same login form `hqOAuthLogin` fills (auth-username / auth-password / Sign In).
 */
class HqClusters {
  private readonly registry = buildHqClusterRegistry(process.env);
  private readonly others = new Map<HqServer, { browser: Browser; request: APIRequestContext }>();
  constructor(private readonly connect: APIRequestContext) {}

  baseUrl(server: HqServer): string {
    return server === CONNECT_HQ_SERVER ? HQ_BASE_URL : this.registry.get(server).baseUrl;
  }

  async request(server: HqServer): Promise<APIRequestContext> {
    if (server === CONNECT_HQ_SERVER) return this.connect;
    const open = this.others.get(server);
    if (open) return open.request;
    const cfg = this.registry.get(server);
    const key = `ACE_HQ_${server.toUpperCase()}`;
    if (!cfg.username || !cfg.password) throw new Error(`HQ ${server}: ${key}_USERNAME / ${key}_PASSWORD are not set (ACE's Canopy vault, then /ace:setup --force-env)`);
    const browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({ baseURL: cfg.baseUrl });
    const page = await context.newPage();
    try {
      await page.goto(`${cfg.baseUrl}/accounts/login/`);
      await page.fill('input[name="auth-username"]', cfg.username);
      await page.fill('input[name="auth-password"]', cfg.password);
      await Promise.all([
        page.waitForURL((u) => !new URL(u).pathname.startsWith('/accounts/login'), { timeout: 30_000 }),
        page.locator('button:has-text("Sign In"):visible').first().click(),
      ]);
    } catch (e) {
      await browser.close();
      throw new Error(`HQ ${server}: sign-in to ${cfg.baseUrl} as ${cfg.username} failed (${(e as Error).message.split('\n')[0]})`);
    } finally {
      await page.close().catch(() => {});
    }
    this.others.set(server, { browser, request: context.request });
    return context.request;
  }

  async close(): Promise<void> {
    for (const { browser } of this.others.values()) await browser.close().catch(() => {});
  }
}

async function hqMyRole(hq: HqClusters, server: HqServer, domain: string): Promise<ProbeResult> {
  const r = await (await hq.request(server)).get(hqMyRoleUrl(domain, hq.baseUrl(server)), { maxRedirects: 0 });
  const res = classifyHqMyRole(r.status(), await r.text());
  return server === CONNECT_HQ_SERVER ? res : { ...res, detail: `[${server}] ${res.detail}` };
}

async function liveChecks(request: APIRequestContext, s: CloneSetupSlugs, hq: HqClusters, hqServer: HqServer): Promise<ProbeResult[]> {
  const out: ProbeResult[] = [];
  if (s.hqDomain) {
    out.push(await hqMyRole(hq, hqServer, s.hqDomain));
  } else {
    out.push({ id: 'hq-admin', ok: false, detail: 'no --hq-domain: the operator has not sent the HQ space slug yet' });
  }
  if (s.skipConnect) return out;
  const probe = async (id: 'pm-admin' | 'pm-program-manager' | 'nm-admin', url: string) => {
    const r = await request.get(url, { maxRedirects: 0 });
    out.push(classifyConnectProbe(id, r.status()));
  };
  // The member table, not the org home: since #1580 the home answers 200 for any
  // org ace@ can profile-edit (all of them), so it no longer proves Admin.
  await probe('pm-admin', connectOrgMembersUrl(s.pmOrg as string));
  await probe('pm-program-manager', connectProgramInitUrl(s.pmOrg as string));
  await probe('nm-admin', connectOrgMembersUrl(s.nmOrg as string));
  return out;
}

async function createOrg(request: APIRequestContext, role: 'pm' | 'nm', name: string): Promise<OrgCreateResult> {
  const members = await request.get(connectOrgMembersUrl(name), { maxRedirects: 0 });
  const home = members.status() === 200 ? members : await request.get(connectOrgHomeUrl(name), { maxRedirects: 0 });
  const pre = classifyOrgPreflight(role, name, members.status(), home.status());
  if (pre) return pre;
  const url = `${CONNECT_BASE_URL}/register/organization/`;
  const g = await request.get(url, { maxRedirects: 0 });
  if (g.status() !== 200) return { role, name, status: 'error', ok: false, detail: `GET ${url} → ${g.status()} ${g.headers()['location'] ?? ''}`.trim() };
  const csrf = csrfFromHtml(await g.text()) ?? '';
  // `name` is the only required field; skip_membership is left unticked so ace@
  // becomes the org's Admin (it must invite, create programs and opportunities).
  const p = await request.post(url, {
    form: { csrfmiddlewaretoken: csrf, name },
    headers: { Referer: url, 'X-CSRFToken': csrf },
    maxRedirects: 0,
  });
  return classifyOrgCreate(role, name, p.status(), p.headers()['location'] ?? '', p.status() === 200 ? await p.text() : '');
}

function gog(args: string[]): string {
  const { account, client } = resolveGogIdentity({ repoRoot: REPO_ROOT });
  const r = spawnSync('gog', [...args, '-a', account, '--client', client], { encoding: 'utf8', timeout: 60_000 });
  if (r.status !== 0) throw new Error(`gog ${args.slice(0, 2).join(' ')} failed: ${(r.stderr || r.stdout || '').slice(0, 300)}`);
  return r.stdout;
}

/** Newest invitation link for `slug` among threads matching `query`, or null. */
function findInvite<T>(query: string, extract: (text: string) => T | null): T | null {
  const found = JSON.parse(gog(['gmail', 'search', query, '--max', '10', '-j'])) as { threads?: Array<{ id: string }> };
  for (const t of found.threads ?? []) {
    const hit = extract(gog(['gmail', 'thread', 'get', t.id, '--full']));
    if (hit) return hit;
  }
  return null;
}

interface AcceptResult {
  system: 'hq' | 'connect';
  slug: string;
  status: 'accepted' | 'already-used' | 'no-invitation' | 'error';
  detail: string;
}

/**
 * Find the HQ invitation for `domain` from any cluster's noreply sender and
 * accept it ON THE CLUSTER ITS LINK POINTS AT (ace#3297: an EU space's
 * invitation comes from commcarehq-noreply-eu@ with an eu.commcarehq.org link).
 * `only` restricts to one cluster (`--hq-cluster`). Returns the cluster used,
 * so the my_role read-back runs there too.
 */
async function acceptHq(hq: HqClusters, domain: string, days: number, only?: HqServer): Promise<AcceptResult & { server?: HqServer }> {
  const invite = findInvite(hqInviteSearchQuery(days), (t) => {
    const i = extractHqInvite(t, domain);
    return i && (!only || i.server === only) ? i : null;
  });
  if (!invite) return { system: 'hq', slug: domain, status: 'no-invitation', detail: `no HQ invitation for ${domain}${only ? ` on ${only}` : ''} in the last ${days} days (senders: ${Object.values(HQ_INVITE_SENDERS).join(', ')}), and ace@ is not its Admin — did ACE create it (commcare_create_domain)?` };
  const { url, server } = invite;
  const request = await hq.request(server);
  // UserInvitationView: GET renders the accept page; an authenticated POST by
  // the invited user accepts. An already-accepted invitation redirects to login,
  // which is fine — the my_role read-back decides.
  const g = await request.get(url, { maxRedirects: 0 });
  if (g.status() !== 200) {
    const loc = g.headers()['location'] ?? '';
    const used = g.status() === 302 && /login|no_permissions/.test(loc);
    return { system: 'hq', slug: domain, server, status: used ? 'already-used' : 'error', detail: `GET ${url} → ${g.status()} ${loc}`.trim() };
  }
  const csrf = csrfFromHtml(await g.text()) ?? '';
  const p = await request.post(url, {
    form: { csrfmiddlewaretoken: csrf },
    headers: { Referer: url, 'X-CSRFToken': csrf },
    maxRedirects: 0,
  });
  return { system: 'hq', slug: domain, server, status: p.status() === 302 ? 'accepted' : 'error', detail: `POST ${url} → ${p.status()}` };
}

async function acceptConnect(request: APIRequestContext, org: string, days: number, item: string): Promise<AcceptResult> {
  const url = findInvite(
    `from:connect-devops@dimagi.com subject:"invited you to join" newer_than:${days}d`,
    (t) => extractConnectInviteUrl(t, org),
  );
  if (!url) return { system: 'connect', slug: org, status: 'no-invitation', detail: `no Connect invitation for ${org} in the last ${days} days (checklist item ${item})` };
  // accept_invite: an authenticated GET by the invited email accepts, then
  // redirects to the org's opportunity list.
  // An invitation already accepted / revoked / expired redirects to login instead.
  const g = await request.get(url, { maxRedirects: 0 });
  const loc = g.headers()['location'] ?? '';
  const status = g.status() !== 302 ? 'error' : loc.includes(`/a/${org}/opportunity`) ? 'accepted' : /login/.test(loc) ? 'already-used' : 'error';
  return { system: 'connect', slug: org, status, detail: `GET ${url} → ${g.status()} ${loc}`.trim() };
}

async function main(): Promise<void> {
  const cmd = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : 'print';
  const s = slugs();

  if (cmd === 'print') {
    if (!s.workspace) throw new Error('print: --workspace is required');
    process.stdout.write(renderCloneSetupChecklist(s) + '\n');
    return;
  }

  if (cmd === 'create-orgs') {
    if (!s.workspace || s.skipConnect) throw new Error('create-orgs: --workspace is required, and --skip-connect has no orgs to create');
    const sess = session();
    try {
      const request = (await sess.getContext()).request;
      const orgs = [await createOrg(request, 'pm', s.pmOrg as string), await createOrg(request, 'nm', s.nmOrg as string)];
      const ok = orgs.every((o) => o.ok);
      process.stdout.write(JSON.stringify({ ok, orgs }, null, 2) + '\n');
      if (!ok) process.exitCode = 1;
    } finally {
      await sess.close();
    }
    return;
  }

  if (cmd === 'verify' && !flag('live')) {
    process.stdout.write(renderVerifyChecks(s) + '\n');
    return;
  }

  if (cmd === 'verify' || cmd === 'accept-invites') {
    const sess = session();
    let hq: HqClusters | undefined;
    // --hq-cluster names the cluster the space is on (default: US, or the
    // cluster an accepted invitation's link points at).
    const pinned = arg('hq-cluster')?.toLowerCase();
    let hqServer: HqServer = pinned ?? CONNECT_HQ_SERVER;
    try {
      const request = (await sess.getContext()).request;
      hq = new HqClusters(request);
      let accepted: AcceptResult[] = [];
      if (cmd === 'accept-invites') {
        const days = Number(arg('days') ?? 30);
        // A space ACE created (commcare_create_domain, the normal path since
        // ace#3014) has no invitation: ace@ is its Admin already. Look for one
        // only when the my_role read-back says ace@ is not.
        if (s.hqDomain && !(await hqMyRole(hq, hqServer, s.hqDomain)).ok) {
          const a = await acceptHq(hq, s.hqDomain, days, pinned);
          if (a.server) hqServer = a.server;
          accepted.push(a);
        }
        // Connect orgs are ACE's own since #1580 (create-orgs): there is no invitation
        // to accept for them. One the operator created by hand and invited ace@ to
        // (an explicit --pm-org/--nm-org) is still accepted here.
        const hasInvite = async (org: string) => (await request.get(connectOrgMembersUrl(org), { maxRedirects: 0 })).status() !== 200;
        if (!s.skipConnect && (await hasInvite(s.pmOrg as string))) accepted.push(await acceptConnect(request, s.pmOrg as string, days, 'create-orgs'));
        if (!s.skipConnect && (await hasInvite(s.nmOrg as string))) accepted.push(await acceptConnect(request, s.nmOrg as string, days, 'create-orgs'));
      }
      const results = await liveChecks(request, s, hq, hqServer);
      const ok = results.every((r) => r.ok);
      process.stdout.write(JSON.stringify({ ok, ...(cmd === 'accept-invites' ? { accepted } : {}), results }, null, 2) + '\n');
      if (!ok) process.exitCode = 1;
    } finally {
      await hq?.close();
      await sess.close();
    }
    return;
  }

  process.stderr.write('usage: clone-setup-checklist.ts [print|create-orgs|verify [--live]|accept-invites] --workspace <ws> [--hq-domain d] [--pm-org o] [--nm-org o] [--skip-connect] [--hq-cluster us|eu]\n');
  process.exit(2);
}

main().catch((e) => {
  process.stderr.write(`clone-setup-checklist: ${safeErrorReport(e)}\n`);
  process.exit(1);
});
