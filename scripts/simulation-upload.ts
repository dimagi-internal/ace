#!/usr/bin/env -S ace-tsx
/**
 * Mirror a locally built simulation folder into Drive, where ace-web's
 * simulation viewer reads it (`ACE/<opp>/simulations/<sim-id>/`).
 *
 *   ace-tsx scripts/simulation-upload.ts --opp <opp-slug> --dir <local sim folder>
 *     [--workspace <ws>] [--prune] [--no-sync] [--dry-run]
 *
 * `--prune` removes Drive files and folders the local copy no longer has (a dropped frame, a
 * renamed capture); without it they stay and ace-web keeps showing them. Dotfiles (the capture's
 * working files) and page text (`.txt`) never leave the machine.
 *
 * Everything that could stop it is checked before anything is written: the simulation itself
 * (scripts/simulation-check.ts), that every link has been opened, that somebody has read each step's
 * pictures against its words since they last changed (`simulation-check.ts --reads`), and that ace-web accepts the key
 * for the workspace. `--dry-run` makes the same checks.
 *
 * After the Drive mirror it asks ace-web to copy the simulation into its own
 * storage (`POST /api/w/<ws>/simulations/<sim>/sync`; ace-web
 * docs/specs/2026-12-09-simulation-first-class-storage.md). The viewer reads
 * that copy, never Drive, so an upload that skips the sync shows the OLD
 * simulation. `--workspace` defaults to ACE_WEB_WORKSPACE.
 *
 * Then every Labs saved run the simulation links to is marked as in use (lib/simulation-kept.ts), so
 * a cleanup cannot delete it; `saved_runs.gone` lists links that are already dead.
 *
 * The local folder's name is the simulation id. It holds `simulation.yaml`
 * and `frames/<NN>-<slug>/{frame.yaml, <surface>.png, <surface>.phone.png,
 * <surface>.json}` (skills/simulation-build). Folders are find-or-create;
 * a same-name file is REPLACED in place (its id survives) when the type
 * matches, else binned and recreated. YAML lands as text/yaml, never as a
 * Google Doc: the viewer parses the bytes.
 *
 * Writes as ace@ (lib/ace-google-auth.ts). The parent must be on a Shared Drive.
 */
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';

import { drive as driveApi, type drive_v3 } from '@googleapis/drive';

import { ensureAceWebSignIn } from '../lib/ace-web-sign-in.js';
import { AceGoogleAuth } from '../lib/ace-google-auth.js';
import { loadPluginEnv } from '../lib/load-plugin-env.js';
import { checkFolder, programmeNote, toRead } from '../lib/simulation-folder.js';
import { keepRuns, textOf } from '../lib/simulation-kept.js';

loadPluginEnv(import.meta.url);

const FOLDER = 'application/vnd.google-apps.folder';
const MIME: Record<string, string> = {
  '.png': 'image/png',
  // A simulation's slide deck keeps its published files beside it (skills/simulation-to-slides).
  '.html': 'text/html',
  '.css': 'text/css',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.json': 'application/json',
  '.yaml': 'text/yaml',
  '.yml': 'text/yaml',
  '.md': 'text/markdown',
  '.mp4': 'video/mp4',
};

export function mimeFor(name: string): string | null {
  return MIME[path.extname(name).toLowerCase()] ?? null;
}

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const q = (s: string) => s.replace(/\\/g, '\\\\').replace(/'/g, "\\'");

async function children(drive: drive_v3.Drive, parent: string) {
  const out: drive_v3.Schema$File[] = [];
  let pageToken: string | undefined;
  do {
    const r = await drive.files.list({
      q: `'${parent}' in parents and trashed = false`,
      fields: 'nextPageToken, files(id, name, mimeType)',
      pageSize: 1000,
      pageToken,
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
    });
    out.push(...(r.data.files ?? []));
    pageToken = r.data.nextPageToken ?? undefined;
  } while (pageToken);
  return out;
}

async function folder(drive: drive_v3.Drive, parent: string, name: string, dry: boolean) {
  const hit = (await children(drive, parent)).find((f) => f.name === name && f.mimeType === FOLDER);
  if (hit?.id) return hit.id;
  if (dry) return `dry:${name}`;
  const r = await drive.files.create({
    requestBody: { name, mimeType: FOLDER, parents: [parent] },
    fields: 'id',
    supportsAllDrives: true,
  });
  return r.data.id!;
}

/** The local entries that go to Drive: dotfiles (the capture's `.shots.json` working files) and
 *  types ace-web does not read (a capture's page text, `.txt`) stay local. */
export function uploadable(entries: { name: string; isDirectory(): boolean }[]): { name: string; isDirectory(): boolean }[] {
  return entries.filter((e) => !e.name.startsWith('.') && (e.isDirectory() || mimeFor(e.name)));
}

/** Drive entries in a simulation folder that the local copy no longer has (a dropped frame, a
 *  renamed capture). Without `--prune` they stay and ace-web keeps showing them. */
export function staleEntries<T extends { name?: string | null }>(existing: T[], localNames: Set<string>): T[] {
  return existing.filter((f) => f.name && !localNames.has(f.name));
}

async function mirror(drive: drive_v3.Drive, local: string, parent: string, dry: boolean, log: string[], prune = false) {
  const existing = parent.startsWith('dry:') ? [] : await children(drive, parent);
  const entries = uploadable(fs.readdirSync(local, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name));
  if (prune) {
    for (const f of staleEntries(existing, new Set(entries.map((e) => e.name)))) {
      log.push(`${dry ? 'would remove' : 'removed'} ${path.join(local, f.name!)} (not in the local copy)`);
      if (!dry && f.id) await drive.files.update({ fileId: f.id, requestBody: { trashed: true }, supportsAllDrives: true });
    }
  }
  for (const entry of entries) {
    const p = path.join(local, entry.name);
    if (entry.isDirectory()) {
      const id = parent.startsWith('dry:') ? `dry:${entry.name}` : await folder(drive, parent, entry.name, dry);
      await mirror(drive, p, id, dry, log, prune);
      continue;
    }
    const mimeType = mimeFor(entry.name)!;
    const same = existing.find((f) => f.name === entry.name && f.mimeType !== FOLDER);
    if (dry) {
      log.push(`${same ? 'replace' : 'create'} ${p}`);
      continue;
    }
    const media = { mimeType, body: Readable.from(fs.readFileSync(p)) };
    if (same?.id && same.mimeType === mimeType) {
      await drive.files.update({ fileId: same.id, media, supportsAllDrives: true });
      log.push(`replaced ${p}`);
      continue;
    }
    if (same?.id) {
      await drive.files.update({ fileId: same.id, requestBody: { trashed: true }, supportsAllDrives: true });
    }
    await drive.files.create({
      requestBody: { name: entry.name, parents: [parent], mimeType },
      media,
      fields: 'id',
      supportsAllDrives: true,
    });
    log.push(`created ${p}`);
  }
}

/** The ace-web call that copies a simulation from Drive into ace-web's storage. */
export function syncUrl(baseUrl: string, workspace: string, simId: string, opp: string): string {
  return `${baseUrl.replace(/\/+$/, '')}/api/w/${encodeURIComponent(workspace)}/simulations/${encodeURIComponent(simId)}/sync?opp=${encodeURIComponent(opp)}`;
}

interface Preflight {
  sync: boolean;
  workspace?: string;
  env?: NodeJS.ProcessEnv;
  /** Asks ace-web whether the key opens the workspace. */
  probe?: (url: string, token: string) => Promise<{ ok: boolean; status: number }>;
  /** Signs ACE in when this machine has no working ace-web token; returns why it could not. */
  signIn?: (env: NodeJS.ProcessEnv, refused: boolean) => string | null;
}

/** Everything that would stop the upload or publish a bad simulation, found before Drive changes. */
export async function preflight(
  dir: string,
  { sync, workspace, env = process.env, probe = (url, token) => fetch(url, { headers: { Authorization: `Bearer ${token}` } }),
    signIn = (e, refused) => ensureAceWebSignIn(e, { refused }) }: Preflight,
): Promise<{ problems: string[]; warnings: string[] }> {
  const { errors, warnings } = checkFolder(dir);
  const problems = [...errors, ...warnings.filter((w) => w.includes('was never checked'))];
  if (!errors.length) {
    const unread = toRead(dir);
    if (unread.length) problems.push(`open the pictures of these steps and record what each shows (simulation-check.ts --reads): ${unread.map((s) => `${s.step} (${s.why})`).join(', ')}`);
  }
  if (sync) {
    if (!workspace) problems.push('no --workspace and no ACE_WEB_WORKSPACE: cannot sync to ace-web (or pass --no-sync)');
    // Last, and only for a folder that can go up: the sign-in may take minutes.
    if (!problems.length) {
      let failed = signIn(env, false);
      const ask = () => probe(`${env.ACE_WEB_BASE_URL!.replace(/\/+$/, '')}/api/workspaces/${encodeURIComponent(workspace!)}`, env.ACE_WEB_PAT_TOKEN!);
      let r = failed ? null : await ask();
      if (r?.status === 401) {
        failed = signIn(env, true);
        if (!failed) r = await ask();
      }
      if (failed) problems.push(`${failed} (or pass --no-sync)`);
      else if (!r!.ok) problems.push(`ace-web refused ACE's sign-in for workspace ${workspace}: HTTP ${r!.status}`);
    }
  }
  return { problems, warnings: warnings.filter((w) => !problems.includes(w)) };
}

async function syncToAceWeb(workspace: string, simId: string, opp: string): Promise<unknown> {
  const res = await fetch(syncUrl(process.env.ACE_WEB_BASE_URL!, workspace, simId, opp), {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.ACE_WEB_PAT_TOKEN}` },
  });
  const body = await res.text();
  if (!res.ok) throw new Error(`ace-web sync failed: HTTP ${res.status} ${body.slice(0, 400)}`);
  return JSON.parse(body);
}

async function main() {
  const opp = arg('opp');
  const dir = arg('dir');
  const dry = process.argv.includes('--dry-run');
  const prune = process.argv.includes('--prune');
  const root = arg('ace-root') ?? process.env.ACE_DRIVE_ROOT_FOLDER_ID;
  if (!opp || !dir || !root) {
    console.error('usage: simulation-upload.ts --opp <slug> --dir <sim folder> [--workspace <ws>] [--ace-root <id>] [--prune] [--no-sync] [--dry-run]');
    process.exit(2);
  }
  const local = path.resolve(dir);
  if (!fs.existsSync(path.join(local, 'simulation.yaml'))) {
    console.error(`${local} has no simulation.yaml`);
    process.exit(2);
  }
  const sync = !process.argv.includes('--no-sync');
  const workspace = arg('workspace') ?? process.env.ACE_WEB_WORKSPACE;
  const { problems, warnings } = await preflight(local, { sync, workspace });
  if (problems.length) {
    console.error(`nothing was uploaded:\n  ${problems.join('\n  ')}`);
    process.exit(1);
  }
  const drive = driveApi({ version: 'v3', auth: new AceGoogleAuth() });
  const oppFolder = (await children(drive, root)).find((f) => f.name === opp && f.mimeType === FOLDER);
  if (!oppFolder?.id) {
    console.error(`no ACE/${opp} folder under ${root}`);
    process.exit(1);
  }
  const sims = await folder(drive, oppFolder.id, 'simulations', dry);
  const simId = path.basename(local);
  const target = sims.startsWith('dry:') ? `dry:${simId}` : await folder(drive, sims, simId, dry);
  const log: string[] = [];
  await mirror(drive, local, target, dry, log, prune);
  const synced = sync && !dry ? await syncToAceWeb(workspace!, simId, opp) : null;
  const programme = await programmeNote(local);
  // Last: the simulation is published, so its saved runs are now in use.
  const page = workspace && process.env.ACE_WEB_BASE_URL ? `${process.env.ACE_WEB_BASE_URL.replace(/\/+$/, '')}/w/${workspace}/opps/${opp}/simulations/${simId}` : undefined;
  const saved_runs = dry ? null : await keepRuns(textOf(local), `simulation ${simId}`, page);
  console.log(JSON.stringify({ opp, sim_id: simId, programme, saved_runs, folder_id: target, files: log.length, synced, warnings, log }, null, 2));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
