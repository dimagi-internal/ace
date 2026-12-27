/**
 * Links and snapshots in ACE's time-based simulations (skills/simulation-build).
 *
 * Every panel links to the live thing it shows, and each link says what it is:
 * `real`, `synthetic` or `simulated` (no default). The ONLY frozen snapshot a
 * panel may carry is a Labs workflow saved run (`/labs/workflow/<def>/run/?run_id=<run>`):
 * Jon, 2026-12-08: "We don't need to introduce new snapshots outside of
 * workflows". Everything else is shown live, linked and labelled.
 *
 * ace-web reads these fields (apps/opps/simulations.py, schema v2):
 *   simulation.yaml  links: [{group, label, url, provenance, access, status, note, checked_at}]
 *   panel            snapshot: {url, kind: workflow_run, label, taken_at}
 *                    links: [{label, url, provenance, access, status, checked_at}]
 */
import { assertProvenance, type Provenance } from './simulation-time.js';

export interface SimLink {
  label: string;
  url: string;
  provenance: Provenance;
  group?: string;
  access?: string;
  note?: string;
  status?: LinkStatus;
  checked_at?: string;
  /** A short tag shown only when the reader can NOT open it ("needs an HQ login"). */
  blocked?: string;
  /** Why this link belongs to another Labs programme than the simulation's (lib/simulation-check.ts). */
  other_programme?: string;
}

/** `wrong_page`: it opened, but on a known empty state or error page (scripts/simulation-check-links.ts). */
export type LinkStatus = 'ok' | 'login_required' | 'not_found' | 'forbidden' | `http_${number}` | 'error' | 'wrong_page';

export interface SimSnapshot {
  url: string;
  kind: 'workflow_run';
  label: string;
  taken_at?: string;
  other_programme?: string;
}

const SAVED_RUN = /^https:\/\/labs\.connect\.dimagi\.com\/labs\/workflow\/\d+\/run\/\?(?:.*&)?run_id=\d+(?:&.*)?$/;

/** A panel's links, each checked: an https URL, a label and a provenance. */
export function parseLinks(raw: unknown, where: string, opts: { group?: boolean } = {}): SimLink[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) throw new Error(`${where}: links must be a list`);
  return raw.map((l, i) => {
    const at = `${where} link ${i + 1}`;
    if (!l || typeof l !== 'object') throw new Error(`${at}: not an object`);
    const { label, url, provenance, group, access, note, status, checked_at, blocked, other_programme } = l as Record<string, unknown>;
    if (typeof label !== 'string' || !label.trim()) throw new Error(`${at}: needs a label`);
    if (typeof url !== 'string' || !/^https:\/\//.test(url)) throw new Error(`${at} (${label}): needs an https url`);
    if (opts.group && (typeof group !== 'string' || !group.trim())) throw new Error(`${at} (${label}): needs a group`);
    const out: SimLink = { label, url, provenance: assertProvenance(provenance, `${at} (${label})`) };
    if (typeof group === 'string') out.group = group;
    if (typeof access === 'string') out.access = access;
    if (typeof note === 'string') out.note = note;
    if (typeof status === 'string') out.status = status as LinkStatus;
    if (typeof checked_at === 'string') out.checked_at = checked_at;
    if (typeof blocked === 'string' && blocked.trim()) out.blocked = blocked;
    if (typeof other_programme === 'string' && other_programme.trim()) out.other_programme = other_programme;
    return out;
  });
}

/** A panel's frozen snapshot: only ever a Labs workflow saved run. */
export function parseSnapshot(raw: unknown, where: string): SimSnapshot | undefined {
  if (raw === undefined || raw === null) return undefined;
  const s = raw as Record<string, unknown>;
  const kind = s.kind ?? 'workflow_run';
  if (kind !== 'workflow_run') {
    throw new Error(`${where}: the only snapshot is a Labs workflow saved run (kind workflow_run), not ${JSON.stringify(kind)}`);
  }
  if (typeof s.url !== 'string' || !SAVED_RUN.test(s.url)) {
    throw new Error(`${where}: snapshot url must be a Labs saved run (…/labs/workflow/<def>/run/?run_id=<run>), got ${JSON.stringify(s.url)}`);
  }
  return {
    url: s.url,
    kind: 'workflow_run',
    label: typeof s.label === 'string' && s.label ? s.label : `Labs saved run ${new URL(s.url).searchParams.get('run_id')}`,
    ...(typeof s.taken_at === 'string' ? { taken_at: s.taken_at } : {}),
    ...(typeof s.other_programme === 'string' && s.other_programme.trim() ? { other_programme: s.other_programme } : {}),
  };
}

const LOGIN = [/\/accounts\/login/, /\/auth\/login/, /\/oauth\/authorize/, /\/login\/?(\?|$)/, /accounts\.google\.com/];

/** What opening a link as ACE showed: ok, a login page, or the HTTP failure. */
export function classifyLanding(status: number | null, landedUrl: string): LinkStatus {
  if (LOGIN.some((re) => re.test(landedUrl))) return 'login_required';
  if (status === null) return 'error';
  if (status === 404) return 'not_found';
  if (status === 403) return 'forbidden';
  if (status >= 400) return `http_${status}`;
  return 'ok';
}

/** Which Playwright storage state opens a host as ACE (labs vs Connect / CommCare HQ). */
export function storageFor(url: string): 'labs' | 'connect' | 'none' {
  const host = new URL(url).host;
  if (host === 'labs.connect.dimagi.com') return 'labs';
  if (host === 'connect.dimagi.com' || host.endsWith('commcarehq.org')) return 'connect';
  return 'none';
}

/** The links in a deck's slides, whoever made them: every https `href`, once each. */
export function slideLinks(html: string): string[] {
  const hrefs = [...html.matchAll(/\bhref="(https:\/\/[^"]+)"/g)].map((m) => m[1].replace(/&amp;/g, '&'));
  return [...new Set(hrefs)];
}

/** Links into another programme than the simulation's: left behind when it was rebuilt. */
export function otherProgramme(urls: string[], programId?: number | string): string[] {
  if (programId === undefined || programId === '') return [];
  return urls.filter((u) => {
    const id = new URL(u).searchParams.get('program_id') ?? /\/program\/(\d+)(?:\/|$)/.exec(new URL(u).pathname)?.[1];
    return id !== undefined && id !== null && id !== String(programId);
  });
}
