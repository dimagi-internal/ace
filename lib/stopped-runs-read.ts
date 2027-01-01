/**
 * What `bin/ace-stopped-runs` reads: run records on Drive, and ACE's sessions on canopy-web.
 * Reads only. What it all means is `lib/stopped-runs.ts`.
 */
import type { google } from './google-shim.js';
import type { Deps, RunRecord, SessionRow } from './stopped-runs.js';

const FOLDER = 'application/vnd.google-apps.folder';
const GDOC = 'application/vnd.google-apps.document';

type Drive = Pick<ReturnType<typeof google.drive>, 'files'>;

/** Every run folder of this name, in any opportunity. `complete` is false when Drive searched only in part. */
export type FindRuns = (runId: string) => Promise<{ records: RunRecord[]; complete: boolean }>;

export function driveRuns(drive: Drive): Pick<Deps, 'runs' | 'newestWrite'> & { find: FindRuns } {
  async function search(q: string) {
    const files = [];
    let complete = true;
    let pageToken: string | undefined;
    do {
      const { data } = await drive.files.list({
        q: `${q} and trashed = false`,
        corpora: 'allDrives',
        supportsAllDrives: true,
        includeItemsFromAllDrives: true,
        pageSize: 1000,
        pageToken,
        fields: 'nextPageToken, incompleteSearch, files(id, name, mimeType, modifiedTime, parents)',
      });
      files.push(...(data.files ?? []));
      if (data.incompleteSearch) complete = false;
      pageToken = data.nextPageToken ?? undefined;
    } while (pageToken);
    return { files, complete };
  }

  async function parentOf(id: string): Promise<{ name: string; parent?: string }> {
    const { data } = await drive.files.get({ fileId: id, fields: 'name, parents', supportsAllDrives: true });
    return { name: data.name ?? '', parent: data.parents?.[0] };
  }

  type File = Awaited<ReturnType<typeof search>>['files'][number];

  async function recordOf(f: File): Promise<RunRecord | null> {
    if (!f.id || !f.parents?.[0]) return null;
    // Only `<opp>/runs/<run-id>/run_state.yaml`: a copy kept elsewhere is not a run.
    const run = await parentOf(f.parents[0]);
    const holder = run.parent ? await parentOf(run.parent) : undefined;
    if (holder?.name !== 'runs' || !holder.parent) return null;
    const res =
      f.mimeType === GDOC
        ? await drive.files.export({ fileId: f.id, mimeType: 'text/plain' }, { responseType: 'text' })
        : await drive.files.get({ fileId: f.id, alt: 'media', supportsAllDrives: true }, { responseType: 'text' });
    return {
      folderId: f.parents[0],
      runId: run.name,
      opp: (await parentOf(holder.parent)).name,
      modifiedAt: f.modifiedTime!,
      text: String(res.data).replace(/^\uFEFF/, ''),
    };
  }

  /** Every workspace's runs in one search, so a partner workspace's run is found too. */
  async function runs(since: Date) {
    const { files, complete } = await search(`name = 'run_state.yaml' and modifiedTime > '${since.toISOString()}'`);
    const records: RunRecord[] = [];
    for (const f of files) {
      const record = await recordOf(f);
      if (record) records.push(record);
    }
    return { records, complete };
  }

  async function find(runId: string) {
    const folders = await search(`name = '${runId.replace(/[\\']/g, '\\$&')}' and mimeType = '${FOLDER}'`);
    let { complete } = folders;
    const records: RunRecord[] = [];
    for (const folder of folders.files) {
      const inside = await search(`'${folder.id}' in parents and name = 'run_state.yaml'`);
      complete &&= inside.complete;
      for (const f of inside.files) {
        const record = await recordOf(f);
        if (record) records.push(record);
      }
    }
    return { records, complete };
  }

  async function newestWrite(record: RunRecord): Promise<string> {
    let newest = record.modifiedAt;
    const folders = [record.folderId];
    for (let id = folders.pop(); id; id = folders.pop()) {
      const { files, complete } = await search(`'${id}' in parents`);
      if (!complete) throw new Error('Drive listed it only in part');
      for (const f of files) {
        if (f.modifiedTime && f.modifiedTime > newest) newest = f.modifiedTime;
        if (f.mimeType === FOLDER && f.id) folders.push(f.id);
      }
    }
    return newest;
  }

  return { runs, find, newestWrite };
}

/** `get` answers a path under canopy-web's session list, or null when it answers 404. */
export function canopySessions(get: (path: string) => Promise<unknown>): Deps['sessions'] {
  // A list that is not there is not an empty list.
  const list = async (query: string): Promise<SessionRow[]> => {
    const rows = await get(query);
    if (!Array.isArray(rows)) throw new Error('canopy-web gave no session list');
    return rows;
  };
  let open: Promise<SessionRow[]> | undefined;
  return async (run) => {
    open ??= list('?agent=ace&state=active&limit=500');
    const rows = [...(await open)];
    const opp = run.run.split('/').at(-2)!;
    for (const s of await list(`?opp_slug=${encodeURIComponent(opp)}&state=active&limit=100`)) rows.push({ ...s, aboutOpp: true });
    for (const id of run.claimedBy) {
      if (!/^[0-9a-f-]{36}$/i.test(id)) continue;
      // canopy-web also finds a session by its runner key, but does not always return that key.
      const s = (await get(id)) as SessionRow | null;
      if (s) rows.push({ ...s, session_key: id });
    }
    return rows;
  };
}
