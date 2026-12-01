#!/usr/bin/env npx tsx
/**
 * release-readiness — the evidence-gathering, verdict and release-plan half of
 * `skills/validate-release-readiness`, and
 * the gate + plan reader `skills/release-run` (`/ace:release`) uses.
 *
 *   run --workspace W --opp O --run R $FLAGS --out-dir <dir> [--run-folder <id>]
 *       [--looks <looks.json>] [--decision-overrides <yaml>] [--read-only]
 *       [--confidentiality <yaml> | --no-confidentiality]  (default: read from Drive)
 *       ONE readiness pass: every deterministic step below, in parallel where
 *       independent. Without --looks it stops after the inventory and prints
 *       `agent_work` — the gates to re-grade (content really changed, or never
 *       ran) and the preview frames to LOOK at — exit 10. With --looks it runs
 *       the single validation and writes the verdict + report under
 *       <dir>/out — exit 0 READY, 1 NOT READY.
 *
 * Reviewer/flag arguments shared by `memberships`, `assess` and `gate`:
 *   --reviewers "a@x.org[:viewer|editor],…"   (required for READY)
 *   [--cc "staff@dimagi.com,…"]   Dimagi staff copied on every release email,
 *                                  granted nothing (ace#2706); any other domain is refused
 *   [--waive "<blocker-id>=<reason>"]…  (assess + gate; repeatable) release past an
 *                                  eval-quality blocker; recorded with the git user.email (ace#2707)
 *   [--forward-source] [--allow-cross-workspace-forward] [--allow-shared connect]
 *
 *   inventory --run-folder <drive id> --out <inventory.json>
 *       Walk the run folder with the Drive service account: every file's path +
 *       modifiedTime, and the TEXT of every QA result, eval verdict and chatbot
 *       transcript (the files the verdict reads).
 *
 *   links --workspace W --opp O --run R --out <links.json>
 *       Read the run's outputs from ace-web (`GET …/opps/<opp>?run_id=<run>`),
 *       then load each one headlessly with the session its host needs
 *       (`scripts/browser-sessions.ts`) — anonymously for anything the summary
 *       presents as public (the run summary page, the chatbot's public chat) —
 *       and judge the landing with `screenPage` (login page, 404, maintenance,
 *       blank). Drive documents are left to run-surface-audit, which probes the
 *       summary's own links anonymously.
 *
 *   memberships --run-state <yaml> --reviewers … [--allow-shared connect] [--current <json>] --out <json>
 *       The memberships each reviewer WILL hold once the release plan has run
 *       (lib/release-plan.ts projectedMemberships) — passed to
 *       audit-run-surface.ts --memberships for the per-reviewer audit.
 *
 *   drive-access --surface <audit json> --out <json>
 *       For every Drive document the review page links to, read its sharing
 *       with the service account (permissions.list): open to anyone with the
 *       link, or not. Feeds the plan's `drive_share` actions.
 *
 *   assess --workspace W --opp O --run R --inventory <json> --run-state <yaml>
 *          --reviewers … [flags] [--tenancy <json>] [--drive-access <json>]
 *          [--gaps <json>] [--postcondition <json>] [--links <json>]
 *          [--surface <audit json>] [--claims <json>] [--looks <json>]
 *          [--hq-plan <commcare_get_subscription json for the run's HQ space>]
 *          [--overlay <json {"<run path>": "<local file>"}>]
 *          [--ace-web-membership <json {members, pending_invites}>]
 *          [--confidentiality <inputs/confidentiality.yaml> | --no-confidentiality]
 *          [--read-only] --out-dir <dir>
 *       Turn the evidence into findings (lib/release-readiness.ts), build the
 *       release plan (lib/release-plan.ts), and write
 *       `release-readiness_verdict.yaml` + `release-readiness_report.md` in
 *       <dir>. Missing evidence is a BLOCKER of its own ("not checked"), never
 *       a pass. The tenancy is read from ace-web when --tenancy is absent, and
 *       so is the workspace's membership (members + pending invites, ace#2770)
 *       when --ace-web-membership is absent. Confidentiality (ace#3512): with
 *       --confidentiality the opp is confidential and a private Drive doc is
 *       planned only as per-person shares to the release reviewers its
 *       `reviewers:` names (`drive_share_person`), never anyone-with-link;
 *       --no-confidentiality = read, the opp has no such file; neither = not
 *       read, a blocker on any private-doc share. `run` reads the file from the
 *       opp's Drive inputs/ itself and passes it here and to audit-run-surface.
 *
 *   plan-show --verdict <yaml>        the grant table + every email, for approval
 *   plan-actions --verdict <yaml>     the plan's actions as JSON, in order
 *   email-body --verdict <yaml> --to <email> (--accept-link <url> | --already-member <role>) --out <body.txt> --subject-out <subj.txt>
 *       The planned email with the ace-web accept link filled in — the only
 *       substitution a release makes. `--already-member <role>` (ace#2770): the
 *       reviewer is already an ace-web member (the plan said so, or the invite
 *       answered 409 "already a <role>") — the existing-member email, no link;
 *       refused for a role below editor.
 *
 *   postcondition --run-state <yaml> --opportunity <json> --payment-units <json> --invites <json> --out <json>
 *       Package connect_get_opportunity / connect_list_payment_units /
 *       connect_list_flw_invites (saved JSON) with what Phase 4 decided
 *       (`decidedFromRunState`) for `assess --postcondition`.
 *
 *   gate --workspace W --opp O --run R --verdict <yaml> --inventory <json> --run-state <yaml> --reviewers … [flags]
 *       `/ace:release`'s gate: exit 0 iff the latest verdict is a READY
 *       release-readiness verdict, for this run, not read-only, newer than
 *       every write in the run folder, over the same run_state, with an
 *       untampered plan for exactly these reviewers and flags.
 *
 *   thread-recipients --participants "<addr>,<addr>,…"
 *       `--from-thread`: split the requesting thread's participants (every
 *       From/To/Cc address) into reviewers (Dimagi staff — ace#2720) and
 *       excluded (ACE itself, anyone else — shown, never invited or copied;
 *       a partner is named explicitly in --reviewers). Prints JSON with
 *       the ready-to-pass `--reviewers` value. Never derives `--cc` (an
 *       explicit operator opt-in only). Read-only.
 *
 *   hq-flip-steps (--domain D | --run-state <yaml>)
 *       Print the HQ superuser step (set the space to "Test or Demo Project")
 *       for the run's HQ space — the exact URL and clicks the operator does in
 *       /ace:release Step 0.4. Same text as the `hq-plan-free` blocker's fix.
 */
import { fetchOppTenancy } from '../lib/run-workspace.js';
import { loadPluginEnv } from '../lib/load-plugin-env.js';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { google } from '../lib/google-shim.js';
import { resolvePluginDataDir } from '../lib/plugin-data-dir.js';
import { authForUrl, CHAT_INPUT_SELECTOR, screenPage, withLabsProgramContext, type PreviewAuth } from '../lib/preview-capture.js';
import {
  assessApps,
  INVENTORY_TEXT_WANTED,
  assessHqPlan,
  assessChatbot,
  assessDecisionsPlainLanguage,
  assessRequiredBeforeAsks,
  assessGates,
  assessLinks,
  assessPostcondition,
  assessPreviewIndexes,
  assessPreviews,
  assessSurfaceAudit,
  buildReleaseVerdict,
  decidedFromRunState,
  releaseGate,
  renderReleaseReport,
  RELEASE_REPORT_NAME,
  RELEASE_VERDICT_NAME,
  assessPlan,
  parseWaivers,
  stalenessTextWanted,
  readinessAgentWork,
  type LinkProbe,
  type ReleaseFinding,
  type ReleaseVerdict,
  type RunFile,
} from '../lib/release-readiness.js';
import {
  buildReleasePlan,
  plannedDriveIds,
  emailBody,
  memberEmailBody,
  parseCc,
  parseReviewers,
  partitionThreadParticipants,
  projectedMemberships,
  renderPlan,
  runStateHash,
  type AceWebMembership,
  type DriveDocAccess,
  type ReleaseOptions,
  type Tenancy,
} from '../lib/release-plan.js';
import { driveFileId } from '../lib/preview-capture.js';
import { parseDecisionOverridesYaml } from '../lib/decision-overrides.js';
import { DELIVERABLE_HOSTS } from '../lib/run-surface-audit.js';
import { hqDomainFromRunState, hqEnterpriseFlipSteps } from '../lib/hq-enterprise-flip.js';
import { Sessions } from './browser-sessions.js';
import { execFileSync, spawn } from 'node:child_process';
import { runConnectOrgs } from '../lib/connect-orgs.js';

// Before any credential read (ACE_WEB_*, ACE_HQ_*, GOOGLE_APPLICATION_CREDENTIALS) — ace#1957.
loadPluginEnv(import.meta.url);

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [, , cmd, ...args] = process.argv;
const arg = (n: string) => {
  const i = args.indexOf(`--${n}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const flag = (n: string) => args.includes(`--${n}`);
/** Every value of a repeatable `--<n> <v>`. */
const argAll = (n: string) => args.flatMap((a, i) => (a === `--${n}` && i + 1 < args.length ? [args[i + 1]] : []));
function need(n: string): string {
  const v = arg(n);
  if (!v) {
    process.stderr.write(`release-readiness: missing --${n}\n`);
    process.exit(2);
  }
  return v as string;
}
const readJson = <T>(p?: string): T | null => (p && fs.existsSync(p) ? (JSON.parse(fs.readFileSync(p, 'utf8')) as T) : null);

/**
 * `--confidentiality <file>` (a local copy of the opp's inputs/confidentiality.yaml)
 * → its text; `--no-confidentiality` (read: the opp has none) → null; neither →
 * undefined = not read, which blocks any private-doc share (ace#3512).
 */
function confidentialityArg(): string | null | undefined {
  const p = arg('confidentiality');
  if (p) return fs.readFileSync(p, 'utf8');
  return flag('no-confidentiality') ? null : undefined;
}

function keyFile(): string {
  const env = process.env.GOOGLE_APPLICATION_CREDENTIALS;
  if (env && fs.existsSync(env)) return env;
  const data = resolvePluginDataDir(import.meta.url);
  const p = data ? path.join(data, 'gws-sa-key.json') : '';
  if (p && fs.existsSync(p)) return p;
  throw new Error('no Drive service-account key (gws-sa-key.json) — run /ace:setup');
}

const TEXT_WANTED = INVENTORY_TEXT_WANTED;

function options(): ReleaseOptions {
  const shared = arg('allow-shared');
  if (shared !== undefined && shared !== 'connect') throw new Error('--allow-shared takes only "connect"');
  return {
    forward_source: flag('forward-source'),
    allow_cross_workspace_forward: flag('allow-cross-workspace-forward'),
    allow_shared_connect: shared === 'connect',
  };
}

async function tenancyFor(ws: string, opp: string): Promise<Tenancy | null> {
  const local = readJson<Tenancy & { tenancy?: Tenancy }>(arg('tenancy'));
  if (local) return local.tenancy ?? local;
  try {
    const body = await fetchOppTenancy({ baseUrl: process.env.ACE_WEB_BASE_URL, token: process.env.ACE_WEB_PAT_TOKEN, workspace: ws, opp });
    return (body.tenancy as Tenancy | null | undefined) ?? null;
  } catch {
    return null; // unread tenancy is reported by the plan as `plan-tenancy-unread`
  }
}

/**
 * The target workspace's ace-web membership (ace#2770): members (any member may
 * list) + pending invites (admin and above; no tokens). Read-only. A failed
 * read comes back with `error` — the plan turns that into a blocker.
 */
async function aceWebMembershipFor(ws: string): Promise<AceWebMembership | null> {
  const local = readJson<AceWebMembership>(arg('ace-web-membership'));
  if (local) return local;
  const base = process.env.ACE_WEB_BASE_URL;
  const token = process.env.ACE_WEB_PAT_TOKEN;
  if (!base || !token) return null;
  const get = async (p: string) => {
    const r = await fetch(`${base.replace(/\/+$/, '')}/api/workspaces/${ws}/${p}`, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } });
    if (!r.ok) throw new Error(`GET /api/workspaces/${ws}/${p} → ${r.status} ${(await r.text()).slice(0, 200)}`);
    return (await r.json()) as unknown[];
  };
  try {
    const members = (await get('members')) as Array<{ user?: { id?: number; email?: string }; role?: string }>;
    const invites = (await get('invites')) as Array<{ email?: string; role?: string }>;
    return {
      members: members.map((m) => ({ email: String(m.user?.email ?? '').toLowerCase(), role: String(m.role ?? ''), user_id: Number(m.user?.id) })),
      pending_invites: invites.map((i) => ({ email: String(i.email ?? '').toLowerCase(), role: String(i.role ?? '') })),
    };
  } catch (e) {
    return { members: [], pending_invites: [], error: (e as Error).message };
  }
}

async function inventory(): Promise<void> {
  const files = await readInventory(need('run-folder'));
  fs.writeFileSync(need('out'), JSON.stringify(files, null, 1));
  process.stdout.write(JSON.stringify({ files: files.length, with_text: files.filter((f) => f.text).length }) + '\n');
}

/**
 * Every file's path + modifiedTime, the text of the files the verdict reads,
 * and — second pass — the text of the files whose CONTENT must overrule their
 * timestamp (`stalenessTextWanted`: touched since a recorded pure rewrite, or
 * graded with `artifact_sha256`). The second pass is empty on a run with no
 * content ledger, so a normal inventory costs what it always did.
 */
async function readInventory(runFolderId: string): Promise<RunFile[]> {
  const auth = new google.auth.GoogleAuth({ keyFile: keyFile(), scopes: ['https://www.googleapis.com/auth/drive.readonly'] });
  const drive = google.drive({ version: 'v3', auth });
  const files: RunFile[] = [];
  const ids = new Map<string, { id: string; mimeType?: string }>();
  const readText = async (id: string, mimeType: string | undefined): Promise<string> => {
    const res =
      mimeType === 'application/vnd.google-apps.document'
        ? await drive.files.export({ fileId: id, mimeType: 'text/plain' }, { responseType: 'text' })
        : await drive.files.get({ fileId: id, alt: 'media', supportsAllDrives: true }, { responseType: 'text' });
    return String(res.data).replace(/^﻿/, '');
  };
  async function walk(folder: string, prefix: string): Promise<void> {
    let pageToken: string | undefined;
    do {
      const r = await drive.files.list({
        q: `'${folder}' in parents and trashed=false`,
        fields: 'nextPageToken, files(id,name,mimeType,modifiedTime)',
        supportsAllDrives: true,
        includeItemsFromAllDrives: true,
        pageSize: 200,
        pageToken,
      });
      for (const f of r.data.files ?? []) {
        const p = prefix ? `${prefix}/${f.name}` : (f.name as string);
        if (f.mimeType === 'application/vnd.google-apps.folder') {
          await walk(f.id as string, p);
          continue;
        }
        const rf: RunFile = { path: p, modifiedTime: f.modifiedTime ?? '', mimeType: f.mimeType ?? undefined };
        ids.set(p, { id: f.id as string, mimeType: f.mimeType ?? undefined });
        if (TEXT_WANTED.test(p)) {
          try {
            rf.text = await readText(f.id as string, f.mimeType ?? undefined);
          } catch (e) {
            process.stderr.write(`inventory: could not read ${p}: ${(e as Error).message}\n`);
          }
        }
        files.push(rf);
      }
      pageToken = r.data.nextPageToken ?? undefined;
    } while (pageToken);
  }
  await walk(runFolderId, '');
  for (const p of stalenessTextWanted(files)) {
    const meta = ids.get(p);
    const rf = files.find((f) => f.path === p);
    if (!meta || !rf || /^(image|video|audio)\//.test(meta.mimeType ?? '')) continue;
    try {
      rf.text = await readText(meta.id, meta.mimeType);
    } catch (e) {
      process.stderr.write(`inventory: could not read ${p} for its content check: ${(e as Error).message}\n`);
    }
  }
  return files;
}

interface Product {
  key?: string;
  phase?: string;
  kind?: string;
  title?: string;
  url?: string | null;
  file_id?: string | null;
  producer?: string | null;
}

async function links(): Promise<void> {
  const base = process.env.ACE_WEB_BASE_URL;
  const token = process.env.ACE_WEB_PAT_TOKEN;
  if (!base || !token) throw new Error('ACE_WEB_BASE_URL and ACE_WEB_PAT_TOKEN are required');
  const ws = need('workspace');
  const opp = need('opp');
  const run = need('run');
  const snapRes = await fetch(`${base.replace(/\/+$/, '')}/api/w/${ws}/opps/${opp}?run_id=${encodeURIComponent(run)}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
  });
  if (!snapRes.ok) throw new Error(`ace-web snapshot HTTP ${snapRes.status}`);
  const snap = (await snapRes.json()) as { current_run?: { run_id?: string; products?: Product[] } };
  if (snap.current_run?.run_id !== run) throw new Error(`ace-web served run ${snap.current_run?.run_id}, not ${run} (it falls back to the latest run for an unknown id)`);

  const runStatePath = arg('run-state');
  const runState = runStatePath ? (parseYaml(fs.readFileSync(runStatePath, 'utf8')) as Record<string, unknown>) : {};
  const probes: Array<Omit<LinkProbe, 'ok' | 'status' | 'final_url' | 'detail' | 'session'> & { auth: PreviewAuth }> = [];
  // The public summary — run_state's pointer, else the URL the orchestrator gives reviewers.
  const summary =
    (runState as { ace_web_summary_url?: string }).ace_web_summary_url ||
    `${base.replace(/\/+$/, '')}/opps/${ws}/${opp}/runs/${run}/summary`;
  if (summary) probes.push({ label: 'public run summary', url: summary, audience: 'public', auth: 'public', owner: 'ace-orchestrator' });
  for (const p of snap.current_run?.products ?? []) {
    if (!p.url || p.kind === 'document' || p.kind === 'deck' || p.kind === 'sheet') continue; // Drive docs → run-surface-audit
    const auth = authForUrl(p.url);
    if (auth === 'google') continue;
    const label = `${p.phase}:${p.key}`;
    const owner = p.producer ?? p.phase ?? 'unknown';
    if (p.kind === 'chatbot') {
      const node = ((runState.phases as Record<string, { products?: { ocs_chatbot?: { public_url?: string } } }> | undefined)?.['ocs-setup']?.products?.ocs_chatbot) ?? {};
      if (node.public_url) probes.push({ label: `${label} (public chat)`, url: node.public_url, audience: 'public', auth: 'public', owner: 'ocs-agent-setup' });
      continue; // the admin console is not for a partner
    }
    const url = p.kind === 'solicitation'
      ? withLabsProgramContext(p.url, ((runState.phases as Record<string, { products?: { solicitation?: Record<string, unknown> } }> | undefined)?.['solicitation-management']?.products?.solicitation) ?? null)
      : p.url;
    probes.push({ label, url, audience: 'member', auth, owner });
  }

  const browser = await chromium.launch({ headless: true });
  const sessions = new Sessions(browser, path.dirname(need('out')));
  const out: LinkProbe[] = [];
  try {
    for (const p of probes) {
      let probe: LinkProbe;
      try {
        const ctx = await sessions.context(p.auth);
        const page = await ctx.newPage();
        const res = await page.goto(p.url, { waitUntil: 'domcontentloaded', timeout: 60_000 });
        await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => {});
        await page.waitForTimeout(1_500);
        const text = ((await page.evaluate(() => document.body?.innerText ?? '').catch(() => '')) as string).replace(/\s+/g, ' ');
        let screen = screenPage({ status: res?.status() ?? 0, finalUrl: page.url(), title: await page.title().catch(() => ''), text });
        // A fresh public chat is short by nature (a greeting); what proves it works is a chat box.
        if (/public chat/.test(p.label)) {
          const hasInput = await page.locator(CHAT_INPUT_SELECTOR).first().waitFor({ timeout: 15_000 }).then(() => true, () => false);
          screen = hasInput ? { ok: true } : { ok: false, reason: 'blank', detail: 'no chat input on the public chat page' };
        }
        probe = { ...p, session: p.auth, ok: screen.ok, status: res?.status() ?? 0, final_url: page.url(), detail: screen.ok ? 'loads' : `${screen.reason}: ${screen.detail}` };
        await page.close();
      } catch (e) {
        probe = { ...p, session: p.auth, ok: false, status: 0, final_url: '', detail: `could not load: ${(e as Error).message.split('\n')[0]}` };
      }
      const { auth: _a, ...rest } = probe as LinkProbe & { auth?: unknown };
      void _a;
      out.push(rest);
      process.stderr.write(`[release-readiness] ${probe.ok ? 'ok  ' : 'FAIL'} ${probe.label} ${probe.detail}\n`);
    }
  } finally {
    await sessions.close();
    await browser.close();
  }
  fs.writeFileSync(need('out'), JSON.stringify(out, null, 1));
  process.stdout.write(JSON.stringify({ probed: out.length, failed: out.filter((p) => !p.ok).length }) + '\n');
}

function catalog(): { qaSkills: Set<string>; evalSkills: Set<string> } {
  const dirs = fs.readdirSync(path.join(ROOT, 'skills'));
  return {
    qaSkills: new Set(dirs.filter((d) => d.endsWith('-qa')).map((d) => d.slice(0, -3))),
    evalSkills: new Set(dirs.filter((d) => d.endsWith('-eval')).map((d) => d.slice(0, -5))),
  };
}

/** The operator's git email — recorded as `waived.by`. */
function operatorEmail(): string {
  try {
    return execFileSync('git', ['config', 'user.email'], { cwd: ROOT, encoding: 'utf8' }).trim();
  } catch {
    return '';
  }
}

async function assess(): Promise<void> {
  const inv = readJson<RunFile[]>(need('inventory')) ?? [];
  const runState = parseYaml(fs.readFileSync(need('run-state'), 'utf8'));
  const now = new Date().toISOString();
  // --overlay {"<run path>": "<local file>"}: gate results re-run in a READ-ONLY
  // pass (written locally, not to Drive) count as if written now.
  const overlay = readJson<Record<string, string>>(arg('overlay')) ?? {};
  const files: RunFile[] = [
    ...inv.filter((f) => !(f.path in overlay)),
    ...Object.entries(overlay).map(([p, local]) => ({ path: p, modifiedTime: now, text: fs.readFileSync(local, 'utf8') })),
  ];
  const findings: ReleaseFinding[] = [];
  findings.push(...assessGates(files, runState, catalog()));
  const pc = readJson<{ read: never; decided: never }>(arg('postcondition'));
  findings.push(...assessPostcondition(pc?.read ?? null, pc?.decided ?? null));
  const gaps = readJson<{ outputs?: unknown[] }>(arg('gaps'));
  findings.push(...assessPreviews(gaps ? ((gaps.outputs ?? []) as never[]) : null, readJson(arg('looks')) ?? []));
  findings.push(...assessPreviewIndexes(files));
  findings.push(...assessLinks(readJson<LinkProbe[]>(arg('links'))));
  // The release plan: who gets what, every Drive share, every email.
  const reviewers = parseReviewers(arg('reviewers'));
  const tenancy = await tenancyFor(need('workspace'), need('opp'));
  const { plan, problems } = buildReleasePlan({
    workspace: need('workspace'),
    opp: need('opp'),
    runId: need('run'),
    reviewers,
    cc: parseCc(arg('cc')),
    runState,
    tenancy,
    driveDocs: readJson<DriveDocAccess[]>(arg('drive-access')),
    options: options(),
    aceWebBase: process.env.ACE_WEB_BASE_URL ?? 'https://labs.connect.dimagi.com/ace',
    aceWebMembership: await aceWebMembershipFor(need('workspace')),
    confidentiality: confidentialityArg(),
  });
  findings.push(...assessPlan(problems));
  findings.push(...assessSurfaceAudit(readJson(arg('surface')), readJson(arg('claims')), { plannedDriveIds: plannedDriveIds(plan) }));
  const transcripts = files.filter((f) => /ocs-chatbot-qa_transcript[^/]*\.md$/.test(f.path)).sort((a, b) => Date.parse(b.modifiedTime) - Date.parse(a.modifiedTime));
  findings.push(...assessChatbot(transcripts[0] ?? null, now));
  findings.push(...assessApps(files, runState));
  findings.push(...assessDecisionsPlainLanguage(files));
  // --decision-overrides <local copy of inputs/decision-overrides.yaml>: a saved
  // ruling answers a required-before ask even if the row predates it.
  const overridesPath = arg('decision-overrides');
  const overrides = overridesPath ? parseDecisionOverridesYaml(fs.readFileSync(overridesPath, 'utf8')).overrides : null;
  findings.push(...assessRequiredBeforeAsks(files, overrides));
  findings.push(...assessHqPlan(hqDomainFromRunState(runState), readJson(arg('hq-plan'))));
  const verdict = buildReleaseVerdict({
    workspace: need('workspace'), opp: need('opp'), runId: need('run'), checkedAt: now, files, findings, readOnly: flag('read-only'),
    reviewers, cc: plan.cc, runStateHash: runStateHash(fs.readFileSync(need('run-state'), 'utf8')), plan,
    waivers: parseWaivers(argAll('waive')), waivedBy: operatorEmail(),
  });
  const dir = need('out-dir');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, RELEASE_VERDICT_NAME), stringifyYaml(verdict, { lineWidth: 0 }));
  fs.writeFileSync(path.join(dir, RELEASE_REPORT_NAME), renderReleaseReport(verdict, verdict.release_plan ? renderPlan(verdict.release_plan) : undefined));
  process.stdout.write(JSON.stringify({ verdict: verdict.verdict, counts: verdict.counts, waivers: verdict.waivers?.map((w) => w.id) ?? [], dir }) + '\n');
}

/** Turn the three Connect read-backs (saved JSON) + run_state into the post-condition input. */
function postcondition(): void {
  const runState = parseYaml(fs.readFileSync(need('run-state'), 'utf8'));
  const opp = readJson<Record<string, unknown>>(arg('opportunity'));
  const pus = readJson<{ payment_units?: unknown[] } | unknown[]>(arg('payment-units'));
  const inv = readJson<{ match?: unknown }>(arg('invites'));
  const read = {
    opportunity: opp,
    paymentUnits: pus ? (Array.isArray(pus) ? pus : (pus.payment_units ?? null)) : null,
    testUserInvite: inv ? { match: inv.match ?? null } : null,
  };
  fs.writeFileSync(need('out'), JSON.stringify({ read, decided: decidedFromRunState(runState) }, null, 1));
  process.stdout.write(JSON.stringify({ ok: true }) + '\n');
}

function loadVerdict(): Partial<ReleaseVerdict> | null {
  const verdictPath = arg('verdict');
  return verdictPath && fs.existsSync(verdictPath) ? (parseYaml(fs.readFileSync(verdictPath, 'utf8')) as Partial<ReleaseVerdict>) : null;
}

function readyPlan() {
  const v = loadVerdict();
  if (!v?.release_plan || v.verdict !== 'READY') throw new Error('the verdict carries no release plan (not READY) — run /ace:validate-release-readiness');
  return v.release_plan;
}

function memberships(): void {
  const runState = parseYaml(fs.readFileSync(need('run-state'), 'utf8'));
  const out = projectedMemberships(parseReviewers(arg('reviewers')), runState, options().allow_shared_connect, readJson(arg('current')) ?? {});
  fs.writeFileSync(need('out'), JSON.stringify(out, null, 1));
  process.stdout.write(JSON.stringify({ reviewers: Object.keys(out.hq ?? {}).length }) + '\n');
}

async function driveAccess(): Promise<void> {
  const surface = readJson<{ links?: Array<{ url: string; label?: string }> }>(need('surface'));
  const docs = (surface?.links ?? []).filter((l) => {
    try {
      return (DELIVERABLE_HOSTS as readonly string[]).some((h) => new URL(l.url).hostname.endsWith(h));
    } catch {
      return false;
    }
  });
  const auth = new google.auth.GoogleAuth({ keyFile: keyFile(), scopes: ['https://www.googleapis.com/auth/drive.readonly'] });
  const drive = google.drive({ version: 'v3', auth });
  const out: DriveDocAccess[] = [];
  const seen = new Set<string>();
  for (const d of docs) {
    const id = driveFileId(d.url);
    if (!id) {
      out.push({ file_id: d.url, url: d.url, label: d.label, anyone_role: null, error: 'no Drive file id in the URL' });
      continue;
    }
    if (seen.has(id)) continue;
    seen.add(id);
    try {
      const meta = await drive.files.get({ fileId: id, fields: 'name', supportsAllDrives: true });
      const perms = await drive.permissions.list({ fileId: id, fields: 'permissions(type,role)', supportsAllDrives: true });
      const anyone = (perms.data.permissions ?? []).find((p: { type?: string | null }) => p.type === 'anyone');
      out.push({ file_id: id, url: d.url, label: d.label, title: meta.data.name ?? undefined, anyone_role: (anyone?.role as DriveDocAccess['anyone_role']) ?? null });
    } catch (e) {
      out.push({ file_id: id, url: d.url, label: d.label, anyone_role: null, error: (e as Error).message.split('\n')[0] });
    }
  }
  fs.writeFileSync(need('out'), JSON.stringify(out, null, 1));
  process.stdout.write(JSON.stringify({ docs: out.length, open: out.filter((d) => d.anyone_role).length, to_share: out.filter((d) => !d.anyone_role && !d.error).length, unread: out.filter((d) => d.error).length }) + '\n');
}

function gate(): void {
  const verdict = loadVerdict();
  const files = readJson<RunFile[]>(need('inventory')) ?? [];
  const r = releaseGate(verdict, {
    workspace: need('workspace'), opp: need('opp'), runId: need('run'), files,
    runStateHash: runStateHash(fs.readFileSync(need('run-state'), 'utf8')),
    reviewers: parseReviewers(arg('reviewers')),
    cc: parseCc(arg('cc')),
    waivers: parseWaivers(argAll('waive')),
    options: options(),
  });
  process.stdout.write(JSON.stringify(r) + '\n');
  if (!r.ok) process.exit(1);
}

// ── run: one readiness pass ──────────────────────────────────────────
//
// The skill used to walk eleven steps by hand, re-inventorying after each and
// often validating twice (once to find the stale gates, again after
// re-grading them). `run` does every deterministic step itself — inventory,
// run_state, the Connect post-condition, the HQ plan, preview gaps, link
// probes, memberships, the per-reviewer surface audit, Drive sharing, the
// verdict — and leaves the agent only what needs judgement: re-grading gates
// whose content REALLY changed (staleness is by content now, so a clone's id
// rewrite is not one) and looking at preview frames. Repairs first, then ONE
// validation:
//
//   pass 1  `run …`                       → agent_work {regrade, look}; exit 10
//   (agent re-grades the listed gates, looks at the listed frames → looks.json)
//   pass 2  `run … --looks looks.json`    → the verdict; exit 0 READY / 1 NOT READY

const SELF = fileURLToPath(import.meta.url);
const TSX = path.join(ROOT, 'node_modules', 'tsx', 'dist', 'cli.mjs');

function sub(script: string, argv: string[]): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const p = spawn(process.execPath, [TSX, script, ...argv], { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    p.stdout.on('data', (d) => (stdout += d));
    p.stderr.on('data', (d) => (stderr += d));
    p.on('close', (code) => resolve({ code: code ?? 2, stdout, stderr }));
  });
}

/** The reviewer / cc / waiver / option flags, passed through to every sub-step unchanged. */
function sharedFlags(): string[] {
  const out: string[] = [];
  for (const k of ['reviewers', 'cc', 'allow-shared']) if (arg(k) !== undefined) out.push(`--${k}`, arg(k)!);
  for (const w of argAll('waive')) out.push('--waive', w);
  for (const k of ['forward-source', 'allow-cross-workspace-forward']) if (flag(k)) out.push(`--${k}`);
  return out;
}

async function resolveRunFolder(ws: string, opp: string, runId: string): Promise<{ run: string; runState: string; confidentiality: string | null | undefined }> {
  const base = (process.env.ACE_WEB_BASE_URL ?? '').replace(/\/+$/, '');
  const token = process.env.ACE_WEB_PAT_TOKEN;
  if (!base || !token) throw new Error('ACE_WEB_BASE_URL and ACE_WEB_PAT_TOKEN are required (or pass --run-folder)');
  const auth = new google.auth.GoogleAuth({ keyFile: keyFile(), scopes: ['https://www.googleapis.com/auth/drive.readonly'] });
  const drive = google.drive({ version: 'v3', auth });
  const child = async (parent: string, name: string, folder: boolean): Promise<string | null> => {
    const r = await drive.files.list({
      q: `'${parent}' in parents and name='${name.replace(/'/g, "\\'")}' and trashed=false and mimeType${folder ? '=' : '!='}'application/vnd.google-apps.folder'`,
      fields: 'files(id)', supportsAllDrives: true, includeItemsFromAllDrives: true, pageSize: 5,
    });
    return r.data.files?.[0]?.id ?? null;
  };
  let run = arg('run-folder') ?? null;
  if (!run) {
    const w = await fetch(`${base}/api/workspaces/${ws}`, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } });
    if (!w.ok) throw new Error(`ace-web: workspace ${ws} → ${w.status}`);
    const root = ((await w.json()) as { drive_root_folder_id?: string }).drive_root_folder_id;
    const o = root ? await child(root, opp, true) : null;
    const runs = o ? await child(o, 'runs', true) : null;
    run = runs ? await child(runs, runId, true) : null;
    if (!run) throw new Error(`no run folder ${ws}/${opp}/runs/${runId} in Drive`);
  }
  const rs = await child(run, 'run_state.yaml', false);
  if (!rs) throw new Error('the run folder has no run_state.yaml');
  // The opp folder is <opp>/runs/<run>: two parents up. Its inputs/confidentiality.yaml
  // decides how the plan may share private docs (ace#3512).
  const parentOf = async (id: string) => (await drive.files.get({ fileId: id, fields: 'parents', supportsAllDrives: true })).data.parents?.[0] ?? null;
  let confidentiality: string | null | undefined;
  try {
    const runsFolder = await parentOf(run);
    const oppFolder = runsFolder ? await parentOf(runsFolder) : null;
    const inputs = oppFolder ? await child(oppFolder, 'inputs', true) : null;
    if (!oppFolder) throw new Error('no opp folder above the run folder');
    const conf = inputs ? await child(inputs, 'confidentiality.yaml', false) : null;
    confidentiality = conf ? await downloadText(conf) : null;
  } catch (e) {
    process.stderr.write(`[release-readiness] confidentiality not read: ${(e as Error).message.split('\n')[0]}\n`);
    confidentiality = undefined; // assess blocks any private-doc share on it
  }
  return { run, runState: rs, confidentiality };
}

async function downloadText(fileId: string): Promise<string> {
  const auth = new google.auth.GoogleAuth({ keyFile: keyFile(), scopes: ['https://www.googleapis.com/auth/drive.readonly'] });
  const drive = google.drive({ version: 'v3', auth });
  const meta = await drive.files.get({ fileId, fields: 'mimeType', supportsAllDrives: true });
  const res = meta.data.mimeType === 'application/vnd.google-apps.document'
    ? await drive.files.export({ fileId, mimeType: 'text/plain' }, { responseType: 'text' })
    : await drive.files.get({ fileId, alt: 'media', supportsAllDrives: true }, { responseType: 'text' });
  return String(res.data).replace(/^﻿/, '');
}

/** Connect post-condition + HQ plan, read with the backends the MCP atoms use (read-only). */
async function liveReads(runState: Record<string, unknown>, dir: string): Promise<{ postcondition: string | null; hqPlan: string | null; errors: string[] }> {
  const errors: string[] = [];
  const CONNECT_BASE = process.env.CONNECT_BASE_URL ?? 'https://connect.dimagi.com';
  const HQ_BASE = process.env.ACE_HQ_BASE_URL ?? 'https://www.commcarehq.org';
  const { PlaywrightSession } = await import('../mcp/connect/auth/playwright-session.js');
  const { RestBackend } = await import('../mcp/connect/backends/rest.js');
  const { PlaywrightBackend } = await import('../mcp/connect/backends/playwright.js');
  const { CompositeBackend } = await import('../mcp/connect/backends/composite.js');
  const { CommCareBackend } = await import('../mcp/connect/backends/commcare.js');
  const session = new PlaywrightSession({ baseUrl: CONNECT_BASE, cchqBaseUrl: HQ_BASE, hqUsername: process.env.ACE_HQ_USERNAME, hqPassword: process.env.ACE_HQ_PASSWORD });
  let postcondition: string | null = null;
  let hqPlan: string | null = null;
  try {
    const ctx = await session.getContext();
    const csrfToken = session.getCsrfToken();
    const connect: any = new CompositeBackend({
      rest: new RestBackend({ baseUrl: CONNECT_BASE, csrfToken, request: ctx.request, session } as any),
      playwright: new PlaywrightBackend({ baseUrl: CONNECT_BASE, csrfToken, request: ctx.request, session } as any),
    } as any);
    const c = ((runState.phases as any)?.['connect-setup']?.products?.connect ?? {}) as Record<string, any>;
    const org = runConnectOrgs(c).holding_org_slug;
    const oppId = c.opportunity?.id ? String(c.opportunity.id) : null;
    if (org && oppId) {
      try {
        const [opportunity, pus, invites] = await Promise.all([
          connect.getOpportunity({ organization_slug: org, opportunity_id: oppId }),
          connect.listPaymentUnits({ organization_slug: org, opportunity_id: oppId }),
          connect.listFlwInvites({ organization_slug: org, opportunity_id: oppId, ...(process.env.ACE_E2E_PHONE ? { phone: process.env.ACE_E2E_PHONE } : {}) }),
        ]);
        const read = {
          opportunity,
          paymentUnits: Array.isArray(pus) ? pus : ((pus as any)?.payment_units ?? null),
          testUserInvite: { match: (invites as any)?.match ?? null },
        };
        postcondition = path.join(dir, 'postcondition.json');
        fs.writeFileSync(postcondition, JSON.stringify({ read, decided: decidedFromRunState(runState) }, null, 1));
      } catch (e) {
        errors.push(`connect post-condition: ${(e as Error).message.split('\n')[0]}`);
      }
    } else errors.push('connect post-condition: run_state records no holding org / opportunity id');
    const domain = hqDomainFromRunState(runState);
    if (domain) {
      try {
        const hq: any = new CommCareBackend({ baseUrl: HQ_BASE, session, hqUsername: process.env.ACE_HQ_USERNAME, hqApiKey: process.env.ACE_HQ_API_KEY } as any);
        hqPlan = path.join(dir, 'hq-plan.json');
        fs.writeFileSync(hqPlan, JSON.stringify(await hq.getSubscription({ domain }), null, 1));
      } catch (e) {
        hqPlan = null;
        errors.push(`hq plan: ${(e as Error).message.split('\n')[0]}`);
      }
    }
  } catch (e) {
    errors.push(`connect/HQ session: ${(e as Error).message.split('\n')[0]}`);
  } finally {
    await (session as any).close?.().catch(() => {});
  }
  return { postcondition, hqPlan, errors };
}

async function runPass(): Promise<void> {
  const ws = need('workspace');
  const opp = need('opp');
  const runId = need('run');
  const dir = need('out-dir');
  fs.mkdirSync(dir, { recursive: true });
  const t0 = Date.now();
  const timings: Record<string, number> = {};
  const timed = async <T>(k: string, fn: () => Promise<T>): Promise<T> => {
    const t = Date.now();
    try {
      return await fn();
    } finally {
      timings[k] = Math.round((Date.now() - t) / 1000);
    }
  };
  const ids = await timed('resolve', () => resolveRunFolder(ws, opp, runId));
  const rsPath = path.join(dir, 'run_state.yaml');
  const invPath = path.join(dir, 'inventory.json');
  const [files, rsText] = await timed('inventory', () => Promise.all([readInventory(ids.run), downloadText(ids.runState)]));
  fs.writeFileSync(invPath, JSON.stringify(files, null, 1));
  fs.writeFileSync(rsPath, rsText);
  const runState = parseYaml(rsText) as Record<string, unknown>;
  const work = readinessAgentWork(files, runState, catalog(), new Date().toISOString(), { workspace: ws, opp, run: runId, root: ROOT });
  fs.writeFileSync(path.join(dir, 'agent-work.json'), JSON.stringify(work, null, 1));
  const looks = arg('looks');
  if (!looks) {
    process.stdout.write(JSON.stringify({
      phase: 'prepare', run_folder: ids.run, agent_work: work, timings,
      next: `${work.repair ? `repair links first (ledgered): ${work.repair}; then ` : ''}re-run each regrade gate's skill (writes to Drive), LOOK at each frame → looks.json [{frame, ok, detail}], then: release-readiness.ts run … --looks looks.json`,
    }, null, 1) + '\n');
    process.exit(10);
  }

  // Pass 2 — the single validation. Independent evidence in parallel.
  const flags = sharedFlags();
  const reviewers = parseReviewers(arg('reviewers')).map((r) => r.email);
  const runFilesPath = path.join(dir, 'run-files.json');
  fs.writeFileSync(runFilesPath, JSON.stringify(files.map((f) => f.path)));
  // The opp's inputs/confidentiality.yaml (ace#3512): an explicit
  // --confidentiality / --no-confidentiality wins, else the copy read from Drive.
  // Passed to the surface audit and to assess; unread → neither flag → a blocker
  // on any private-doc share, never "not confidential".
  const explicitConf = confidentialityArg();
  const conf = explicitConf !== undefined ? explicitConf : ids.confidentiality;
  const confPath = path.join(dir, 'confidentiality.yaml');
  if (typeof conf === 'string') fs.writeFileSync(confPath, conf);
  const confArgs = typeof conf === 'string' ? ['--confidentiality', confPath] : conf === null ? ['--no-confidentiality'] : [];
  const auditConfArgs = typeof conf === 'string' ? ['--confidentiality', confPath] : [];
  const [live, gaps, linkRes, surfaceChain] = await Promise.all([
    timed('connect+hq', () => liveReads(runState, dir)),
    timed('gaps', () => sub(path.join(ROOT, 'scripts', 'output-preview-capture.ts'), ['gaps', '--opp', opp, '--run', runId, '--workspace', ws, '--refresh'])),
    timed('links', () => sub(SELF, ['links', '--workspace', ws, '--opp', opp, '--run', runId, '--run-state', rsPath, '--out', path.join(dir, 'links.json')])),
    timed('surface', async () => {
      const m = await sub(SELF, ['memberships', '--run-state', rsPath, ...flags, '--out', path.join(dir, 'memberships.json')]);
      const a = await sub(path.join(ROOT, 'scripts', 'audit-run-surface.ts'), [
        opp, runId, '--workspace', ws, '--json', '--render', '--run-state', rsPath, '--run-files', runFilesPath,
        ...reviewers.flatMap((r) => ['--reviewer', r]), ...(m.code === 0 ? ['--memberships', path.join(dir, 'memberships.json')] : []),
        ...auditConfArgs,
      ]);
      const surfacePath = path.join(dir, 'surface.json');
      const json = a.stdout.slice(a.stdout.indexOf('{'));
      let ok = false;
      try {
        JSON.parse(json);
        fs.writeFileSync(surfacePath, json);
        ok = true;
      } catch {
        /* no audit JSON → assess blocks "not checked" */
      }
      const d = ok ? await sub(SELF, ['drive-access', '--surface', surfacePath, '--out', path.join(dir, 'drive-access.json')]) : null;
      return { surface: ok ? surfacePath : null, driveAccess: d?.code === 0 ? path.join(dir, 'drive-access.json') : null, stderr: a.stderr.slice(-300) };
    }),
  ]);
  const gapsPath = path.join(dir, 'gaps.json');
  if (gaps.code === 0) fs.writeFileSync(gapsPath, gaps.stdout.slice(gaps.stdout.indexOf('{')));
  const assessArgs = [
    'assess', '--workspace', ws, '--opp', opp, '--run', runId, '--inventory', invPath, '--run-state', rsPath, ...flags,
    '--looks', looks, '--out-dir', path.join(dir, 'out'),
    ...(live.postcondition ? ['--postcondition', live.postcondition] : []),
    ...(live.hqPlan ? ['--hq-plan', live.hqPlan] : []),
    ...(gaps.code === 0 ? ['--gaps', gapsPath] : []),
    ...(linkRes.code === 0 ? ['--links', path.join(dir, 'links.json')] : []),
    ...(surfaceChain.surface ? ['--surface', surfaceChain.surface] : []),
    ...(surfaceChain.driveAccess ? ['--drive-access', surfaceChain.driveAccess] : []),
    ...(arg('decision-overrides') ? ['--decision-overrides', arg('decision-overrides')!] : []),
    ...(flag('read-only') ? ['--read-only'] : []),
    ...confArgs,
  ];
  const a = await timed('assess', () => sub(SELF, assessArgs));
  const result = (() => { try { return JSON.parse(a.stdout.slice(a.stdout.indexOf('{'))); } catch { return null; } })();
  const errors = [
    ...live.errors,
    ...(gaps.code === 0 ? [] : [`gaps: exit ${gaps.code} ${gaps.stderr.slice(-200)}`]),
    ...(linkRes.code === 0 ? [] : [`links: exit ${linkRes.code} ${linkRes.stderr.slice(-200)}`]),
    ...(surfaceChain.surface ? [] : [`surface audit: no JSON (${surfaceChain.stderr})`]),
    ...(a.code === 0 ? [] : [`assess: exit ${a.code} ${a.stderr.slice(-300)}`]),
  ];
  process.stdout.write(JSON.stringify({
    phase: 'validate', verdict: result?.verdict ?? null, counts: result?.counts ?? null,
    out_dir: path.join(dir, 'out'), still_to_regrade: work.regrade.map((r) => r.skill),
    evidence_errors: errors, timings, seconds: Math.round((Date.now() - t0) / 1000),
  }, null, 1) + '\n');
  process.exit(result?.verdict === 'READY' ? 0 : 1);
}

async function threadRecipients(): Promise<void> {
  const parts = need('participants').split(',').map((s) => s.trim()).filter(Boolean);
  const p = partitionThreadParticipants(parts);
  process.stdout.write(JSON.stringify({ ...p, flags: { reviewers: p.reviewers.join(',') } }, null, 1) + '\n');
}

async function main(): Promise<void> {
  if (cmd === 'run') return runPass();
  if (cmd === 'inventory') return inventory();
  if (cmd === 'links') return links();
  if (cmd === 'assess') return assess();
  if (cmd === 'postcondition') return postcondition();
  if (cmd === 'gate') return gate();
  if (cmd === 'memberships') return memberships();
  if (cmd === 'drive-access') return driveAccess();
  if (cmd === 'thread-recipients') return threadRecipients();
  if (cmd === 'plan-show') {
    process.stdout.write(renderPlan(readyPlan()));
    return;
  }
  if (cmd === 'plan-actions') {
    process.stdout.write(JSON.stringify(readyPlan().actions, null, 1) + '\n');
    return;
  }
  if (cmd === 'email-body') {
    const link = arg('accept-link');
    const member = arg('already-member');
    if (!!link === !!member) throw new Error('email-body: pass exactly one of --accept-link <url> or --already-member <role>');
    const { subject, body, cc } = member ? memberEmailBody(readyPlan(), need('to'), member) : emailBody(readyPlan(), need('to'), link!);
    fs.writeFileSync(need('out'), body);
    fs.writeFileSync(need('subject-out'), subject + '\n');
    process.stdout.write(JSON.stringify({ to: need('to'), cc: cc.join(','), subject }) + '\n');
    return;
  }
  if (cmd === 'hq-flip-steps') {
    const domain = arg('domain') ?? hqDomainFromRunState(parseYaml(fs.readFileSync(need('run-state'), 'utf8')));
    if (!domain) throw new Error('hq-flip-steps: no --domain, and run_state records no HQ space for the apps');
    process.stdout.write(hqEnterpriseFlipSteps(domain) + '\n');
    return;
  }
  process.stderr.write('usage: release-readiness.ts run|inventory|links|memberships|drive-access|thread-recipients|assess|postcondition|gate|plan-show|plan-actions|email-body|hq-flip-steps … (see the header)\n');
  process.exit(2);
}

main().catch((e) => {
  process.stderr.write(`release-readiness: ${(e as Error).stack ?? e}\n`);
  process.exit(1);
});
