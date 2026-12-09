#!/usr/bin/env -S ace-tsx
/**
 * Mirror a locally built simulation folder into Drive, where ace-web's
 * simulation viewer reads it (`ACE/<opp>/simulations/<sim-id>/`).
 *
 *   ace-tsx scripts/simulation-upload.ts --opp <opp-slug> --dir <local sim folder>
 *     [--workspace <ws>] [--no-sync] [--dry-run]
 *
 * After the Drive mirror it asks ace-web to copy the simulation into its own
 * storage (`POST /api/w/<ws>/simulations/<sim>/sync`; ace-web
 * docs/specs/2026-12-09-simulation-first-class-storage.md). The viewer reads
 * that copy, never Drive, so an upload that skips the sync shows the OLD
 * simulation. `--workspace` defaults to ACE_WEB_WORKSPACE.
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

import { AceGoogleAuth } from '../lib/ace-google-auth.js';
import { loadPluginEnv } from '../lib/load-plugin-env.js';

loadPluginEnv(import.meta.url);

const FOLDER = 'application/vnd.google-apps.folder';
const MIME: Record<string, string> = {
  '.png': 'image/png',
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

async function mirror(drive: drive_v3.Drive, local: string, parent: string, dry: boolean, log: string[]) {
  const existing = parent.startsWith('dry:') ? [] : await children(drive, parent);
  for (const entry of fs.readdirSync(local, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const p = path.join(local, entry.name);
    if (entry.isDirectory()) {
      const id = parent.startsWith('dry:') ? `dry:${entry.name}` : await folder(drive, parent, entry.name, dry);
      await mirror(drive, p, id, dry, log);
      continue;
    }
    const mimeType = mimeFor(entry.name);
    if (!mimeType) {
      log.push(`skip ${p} (unknown type)`);
      continue;
    }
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

async function syncToAceWeb(workspace: string, simId: string, opp: string): Promise<unknown> {
  const base = process.env.ACE_WEB_BASE_URL;
  const token = process.env.ACE_WEB_PAT_TOKEN;
  if (!base || !token) throw new Error('ACE_WEB_BASE_URL and ACE_WEB_PAT_TOKEN are required to sync to ace-web (or pass --no-sync)');
  const res = await fetch(syncUrl(base, workspace, simId, opp), {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
  const body = await res.text();
  if (!res.ok) throw new Error(`ace-web sync failed: HTTP ${res.status} ${body.slice(0, 400)}`);
  return JSON.parse(body);
}

async function main() {
  const opp = arg('opp');
  const dir = arg('dir');
  const dry = process.argv.includes('--dry-run');
  const root = arg('ace-root') ?? process.env.ACE_DRIVE_ROOT_FOLDER_ID;
  if (!opp || !dir || !root) {
    console.error('usage: simulation-upload.ts --opp <slug> --dir <sim folder> [--ace-root <id>] [--dry-run]');
    process.exit(2);
  }
  const local = path.resolve(dir);
  if (!fs.existsSync(path.join(local, 'simulation.yaml'))) {
    console.error(`${local} has no simulation.yaml`);
    process.exit(2);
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
  await mirror(drive, local, target, dry, log);
  const workspace = arg('workspace') ?? process.env.ACE_WEB_WORKSPACE;
  let synced: unknown = null;
  if (!dry && !process.argv.includes('--no-sync')) {
    if (!workspace) throw new Error('no --workspace and no ACE_WEB_WORKSPACE: cannot sync to ace-web (or pass --no-sync)');
    synced = await syncToAceWeb(workspace, simId, opp);
  }
  console.log(JSON.stringify({ opp, sim_id: simId, folder_id: target, files: log.length, synced, log }, null, 2));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
