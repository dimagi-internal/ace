/**
 * What a simulation's programme held in Labs when its screens were captured, and whether Labs
 * still holds it (scripts/simulation-programme.ts; skills/simulation-build).
 *
 * A programme can be rebuilt, or given more visits, after its simulation and deck were made, and
 * every number on them then reads differently from the page it links to. The capture records the
 * programme on each step; comparing the record with Labs says whether the simulation is out of date.
 */
import type { LabsCall } from './labs-rpc.js';

export interface OpportunityCounts {
  name: string;
  visits: number;
  workers: number;
  approved: number;
  first_day: string | null;
  last_day: string | null;
  /** Changes when any visit's id, day, status or worker does, even if every count stays the same. */
  fingerprint: string;
}

export interface ProgrammeRecord {
  program_id: number;
  read_at: string;
  /** Work areas over all its plans. */
  work_areas: number;
  opportunities: Record<string, OpportunityCounts>;
}

export interface ProgrammeDrift {
  /** `unknown`: no step says what the programme held, so nothing can be compared. */
  state: 'current' | 'changed' | 'unknown';
  /** What Labs holds now against the latest capture. */
  changes: string[];
  /** Steps captured before the programme changed, left behind when another was captured again. */
  older_steps: string[];
  unrecorded_steps: string[];
}

const SQL = `SELECT opportunity_id, count(*) AS visits, count(DISTINCT username) AS workers,
  count(*) FILTER (WHERE status = 'approved') AS approved, min(visit_date)::text AS first_day, max(visit_date)::text AS last_day,
  md5(string_agg(visit_id::text || ' ' || visit_date::text || ' ' || coalesce(status, '') || ' ' || coalesce(username, ''), ',' ORDER BY visit_id)) AS fingerprint
  FROM visits GROUP BY 1 ORDER BY 1`;

/** Read the programme's counts from Labs, loading visits it has not read yet. */
export async function readProgramme(call: LabsCall, programId: number): Promise<ProgrammeRecord> {
  const query = () => call('data_query', { program_ids: [programId], sql: SQL });
  const unread = (x: any) => ((x.opportunities ?? []) as { name: string; cached_at?: string | null }[]).filter((o) => !o.cached_at).map((o) => o.name);
  let r = await query();
  if (r.withheld) throw new Error(`program ${programId}: Labs withheld its visits from this login`);
  if (unread(r).length) {
    await call('data_describe', { program_ids: [programId], load_missing: true });
    r = await query();
    if (unread(r).length) throw new Error(`program ${programId}: no visits loaded for ${unread(r).join(', ')}`);
  }
  const names = new Map(((r.opportunities ?? []) as { id: number; name: string }[]).map((o) => [String(o.id), o.name]));
  const opportunities: ProgrammeRecord['opportunities'] = {};
  for (const [id, visits, workers, approved, first_day, last_day, fingerprint] of r.rows) {
    opportunities[String(id)] = { name: names.get(String(id)) ?? `opportunity ${id}`, visits, workers, approved, first_day, last_day, fingerprint };
  }
  const { plans } = await call('microplans_list_plans', { program_id: programId });
  return {
    program_id: programId,
    read_at: new Date().toISOString(),
    work_areas: ((plans ?? []) as { n_work_areas?: number }[]).reduce((n, p) => n + (p.n_work_areas ?? 0), 0),
    opportunities,
  };
}

/** Compare what each step recorded with what Labs holds now. */
export function programmeDrift(frames: { dir: string; programme?: ProgrammeRecord }[], now: ProgrammeRecord): ProgrammeDrift {
  const unrecorded_steps = frames.filter((f) => !f.programme).map((f) => f.dir);
  const recorded = frames.flatMap((f) => (f.programme ? [{ dir: f.dir, programme: f.programme }] : []));
  if (!recorded.length) return { state: 'unknown', changes: [], older_steps: [], unrecorded_steps };

  const then = recorded.reduce((a, b) => (Date.parse(b.programme.read_at) > Date.parse(a.programme.read_at) ? b : a)).programme;
  const changes: string[] = [];
  if (then.work_areas !== now.work_areas) changes.push(`work areas: ${then.work_areas} -> ${now.work_areas}`);
  for (const id of new Set([...Object.keys(then.opportunities), ...Object.keys(now.opportunities)])) {
    const [a, b] = [then.opportunities[id], now.opportunities[id]];
    if (!a || !b) {
      changes.push(`${(a ?? b).name}: ${a ? 'gone' : 'added'}`);
      continue;
    }
    const moved = (['visits', 'workers', 'approved', 'first_day', 'last_day'] as const).filter((k) => a[k] !== b[k]);
    changes.push(...moved.map((k) => `${b.name} ${k.replace('_', ' ')}: ${a[k]} -> ${b[k]}`));
    if (!moved.length && a.fingerprint !== b.fingerprint) changes.push(`${b.name}: its visits changed, though the counts did not`);
  }

  // Time only adds visits, so a step holding fewer than one before it is from another build.
  const most = new Map<string, number>();
  const older_steps: string[] = [];
  for (const f of recorded) {
    const counts = Object.entries(f.programme.opportunities);
    if (counts.some(([id, o]) => o.visits < (most.get(id) ?? 0))) older_steps.push(f.dir);
    for (const [id, o] of counts) most.set(id, Math.max(most.get(id) ?? 0, o.visits));
  }
  return { state: changes.length || older_steps.length ? 'changed' : 'current', changes, older_steps, unrecorded_steps };
}
