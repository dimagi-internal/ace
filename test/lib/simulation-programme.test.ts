import { describe, expect, it } from 'vitest';

import { programmeDrift, readProgramme, type ProgrammeRecord } from '../../lib/simulation-programme.js';

const rec = (visits: number, over: Partial<ProgrammeRecord> = {}): ProgrammeRecord => ({
  program_id: 10269, read_at: '2026-12-24T10:00:00Z', work_areas: 90,
  opportunities: { '10274': { name: 'Partner A', visits, workers: 5, approved: 400, first_day: '2026-11-28', last_day: '2026-12-20', fingerprint: `f${visits}` } },
  ...over,
});

describe('programmeDrift', () => {
  it('says nothing when Labs still holds what the screens show', () => {
    expect(programmeDrift([{ dir: '01-a', programme: rec(517) }], rec(517))).toEqual({ state: 'current', changes: [], older_steps: [], unrecorded_steps: [] });
  });
  it('names each count that moved since the screens were taken', () => {
    const d = programmeDrift([{ dir: '01-a', programme: rec(517) }], rec(530));
    expect(d.state).toBe('changed');
    expect(d.changes).toEqual(['Partner A visits: 517 -> 530']);
  });
  it('sees visits that changed while every count stayed the same', () => {
    const now = rec(517);
    now.opportunities['10274'].fingerprint = 'other';
    expect(programmeDrift([{ dir: '01-a', programme: rec(517) }], now).changes).toEqual(['Partner A: its visits changed, though the counts did not']);
  });
  it('sees an opportunity added or removed', () => {
    const now = rec(517);
    now.opportunities['10280'] = { ...now.opportunities['10274'], name: 'Partner B' };
    expect(programmeDrift([{ dir: '01-a', programme: rec(517) }], now).changes).toEqual(['Partner B: added']);
    expect(programmeDrift([{ dir: '01-a', programme: now }], rec(517)).changes).toEqual(['Partner B: gone']);
  });
  it('allows a study stepped forward: earlier steps hold fewer visits', () => {
    const frames = [{ dir: '01-a', programme: rec(100, { read_at: '2026-12-20T00:00:00Z' }) }, { dir: '02-b', programme: rec(517) }];
    expect(programmeDrift(frames, rec(517)).state).toBe('current');
  });
  it('finds steps left on the old programme when only one was captured again', () => {
    const frames = [
      { dir: '01-a', programme: rec(517, { read_at: '2026-12-25T00:00:00Z' }) },
      { dir: '02-b', programme: rec(400, { read_at: '2026-12-20T00:00:00Z' }) },
    ];
    const d = programmeDrift(frames, rec(517));
    expect(d.state).toBe('changed');
    expect(d.older_steps).toEqual(['02-b']);
  });
  it('does not call an unrecorded simulation current', () => {
    expect(programmeDrift([{ dir: '01-a' }], rec(517))).toMatchObject({ state: 'unknown', unrecorded_steps: ['01-a'] });
  });
});

describe('readProgramme', () => {
  const row = [10274, 517, 5, 477, '2026-11-28', '2026-12-20', 'abc'];
  it('reads visits per opportunity and the plans\' work areas', async () => {
    const r = await readProgramme(async (tool) => (tool === 'data_query'
      ? { rows: [row], opportunities: [{ id: 10274, name: 'Partner A', cached_at: 'x' }] }
      : { plans: [{ n_work_areas: 90 }, { n_work_areas: 10 }] }), 10269);
    expect(r.work_areas).toBe(100);
    expect(r.opportunities['10274']).toEqual({ name: 'Partner A', visits: 517, workers: 5, approved: 477, first_day: '2026-11-28', last_day: '2026-12-20', fingerprint: 'abc' });
  });
  it('loads visits Labs has not read yet, rather than recording none', async () => {
    const calls: string[] = [];
    let loaded = false;
    const r = await readProgramme(async (tool) => {
      calls.push(tool);
      if (tool === 'data_describe') { loaded = true; return {}; }
      if (tool === 'microplans_list_plans') return { plans: [] };
      return { rows: loaded ? [row] : [], opportunities: [{ id: 10274, name: 'Partner A', cached_at: loaded ? 'x' : null }] };
    }, 10269);
    expect(calls).toEqual(['data_query', 'data_describe', 'data_query', 'microplans_list_plans']);
    expect(r.opportunities['10274'].visits).toBe(517);
  });
  it('fails when the visits are withheld or never load', async () => {
    await expect(readProgramme(async () => ({ withheld: true }), 1)).rejects.toThrow(/withheld/);
    await expect(readProgramme(async () => ({ rows: [], opportunities: [{ id: 1, name: 'A', cached_at: null }] }), 1)).rejects.toThrow(/no visits loaded/i);
  });
});

describe('programmeNote', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const { programmeNote } = await import('../../lib/simulation-folder.js');
  const folder = (head: string) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sim-'));
    fs.writeFileSync(path.join(dir, 'simulation.yaml'), `${head}\nframes: []\n`);
    return dir;
  };
  it('says it could not look, and why, instead of calling the simulation current', async () => {
    const r = await programmeNote(folder('program_id: 1'), async () => { throw new Error('Labs is down'); });
    expect(r).toEqual({ state: 'not checked', why: 'Labs is down' });
  });
  it('has nothing to say about a simulation with no programme', async () => {
    expect(await programmeNote(folder('title: x'), async () => { throw new Error('never called'); })).toBeNull();
  });
});
