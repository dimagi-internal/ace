/**
 * One way to pause a run and one way to resume it: `pause_run` and `resume_run` keep the `paused`
 * block, `update_yaml_file` refuses a pause written any other way, and `bin/ace-stopped-runs` goes by
 * the block. Drive is in memory. Old spellings on their own: `test/bin/stopped-runs.test.ts`.
 */
import { describe, expect, it, vi } from 'vitest';
import { parse, stringify } from 'yaml';

import { liftCopiedPause } from '../../../lib/run-pause.js';
import { validateRunState } from '../../../lib/run-state-validator.js';
import { main } from '../../../lib/stopped-runs.js';
import * as server from '../../../mcp/google-drive-server.js';
import { readRepo } from '../../helpers/repo';

const NOW = Date.parse('2026-11-02T09:00:00Z');
const at = (hoursAgo: number) => NOW - hoursAgo * 3_600_000;
const ago = (hours: number) => new Date(at(hours)).toISOString();

const PHASES = ['idea-to-design', 'scenarios-and-acceptance', 'commcare-setup', 'connect-setup', 'ocs-setup',
  'qa-and-training', 'synthetic-data-and-workflows', 'solicitation-management'];
/** The first `done` phases ended 70 hours ago; `next` is the phase after them. */
const phases = (done: number, next: object = { status: 'pending' }) => Object.fromEntries(PHASES.map((p, i) =>
  [p, i < done ? { status: 'done', started_at: ago(71), completed_at: ago(70) } : i === done ? next : { status: 'pending' }]));
/** A run somebody asked for that stands before Phase 5. */
const state = (over: object = {}) => ({
  workspace: 'ws', created: ago(100), last_actor_at: ago(70),
  triggered_by: { surface: 'email', thread_id: 'th1', requester: 'pat@example.org' }, phases: phases(4), ...over,
});

function file(content: unknown, name = 'run_state.yaml') {
  const f = { text: typeof content === 'string' ? content : stringify(content), version: 1 };
  const update = vi.fn(async (req: any) => {
    f.text = typeof req.media.body === 'string' ? req.media.body : (await req.media.body.toArray()).join('');
    f.version++;
    return { data: { id: 'f1', name, version: String(f.version) } };
  });
  const drive = { files: {
    get: vi.fn(async (req: any) => (req.alt === 'media' ? { data: f.text } : { data: { name, mimeType: 'text/yaml', version: String(f.version) } })),
    export: vi.fn(async () => ({ data: f.text })),
    list: vi.fn(async () => ({ data: { files: [{ id: 'f1', name, mimeType: 'text/yaml', version: String(f.version) }] } })),
    update,
  }, drives: { get: vi.fn(async () => ({ data: { id: 'd1' } })) } } as any;
  const parent = `folder-${name}`;
  const get = drive.files.get.getMockImplementation();
  drive.files.get.mockImplementation(async (req: any) =>
    (req.fileId === parent ? { data: { id: parent, driveId: 'd1', mimeType: 'application/vnd.google-apps.folder' } } : get(req)));
  return {
    update,
    now: () => parse(f.text) as any,
    pause: (hoursAgo: number, reason = 'visit quota to be decided', by = 'pat@example.org') =>
      server.handlePauseRun({ fileId: 'f1', by, reason }, drive, at(hoursAgo)),
    resume: (hoursAgo: number, by = 'sam@example.org') => server.handleResumeRun({ fileId: 'f1', by }, drive, at(hoursAgo)),
    write: (patch: Record<string, unknown>) => server.handleUpdateYamlFile({ fileId: 'f1', patch, merge: 'deep' }, drive),
    create: (content: unknown) => server.handleCreateFile({ name, content: stringify(content), parentFolderId: parent }, drive),
    upload: (content: unknown, mimeType = 'text/yaml') =>
      server.handleUploadBinary({ name, buffer: Buffer.from(stringify(content)), mimeType, parentFolderId: parent }, drive),
  };
}

/** Where `bin/ace-stopped-runs` puts the run. `stopped` is the one that gets a card asking to resume it. */
async function place(content: unknown) {
  let out = '';
  await main(['--json'], {
    now: NOW,
    runs: async () => ({ complete: true, records: [{ folderId: 'r1', runId: '20261029-0500', opp: 'demo-opp', modifiedAt: ago(20), text: stringify(content) }] }),
    newestWrite: async (r) => r.modifiedAt,
    sessions: async () => [],
    board: { file: () => ({ state: 'none' }), look: () => ({ state: 'none' }) },
    print: (s) => { out += s; },
  });
  const o = JSON.parse(out);
  return o.stopped.length ? (o.stopped[0].pauseUnclear ? 'unclear' : 'stopped') : o.paused.length ? 'paused' : 'nowhere';
}

/** What `run_status` and the status of an `owner_change` may say. */
const RUN_VALUES = ['running', 'in_progress', 'acknowledged', 'applied', 'declined', 'done', 'complete', 'completed', 'partial', 'error', 'shipped', 'superseded', 'abandoned'];

const block = (over: object = {}) => ({ by: 'pat@example.org', reason: 'quota', since: ago(60), lifted: null, ...over });

describe('a pause has one spelling', () => {
  it('update_yaml_file refuses a pause written any other way, naming the command, and writes nothing', async () => {
    for (const patch of [
      { run_status: 'paused-by-owner' },
      { run_status: { state: 'on hold', at: ago(40) } },
      { status: 'paused' },
      { owner_change: { at: ago(40), status: 'paused-by-owner-stop', summary: 'x' } },
      { owner_change_2: { at: ago(40), status: 'acknowledged; stopped' } },
      { owner_change: [{ at: ago(40), status: 'paused' }] },
      { paused: { at: ago(40), by: 'pat@example.org', reason: 'x' } },
      { paused: true },
      { paused: block() }, // by hand, even in the right shape
      { paused_at: ago(40) },
      { run_paused: true },
      { on_hold: 'until Monday' },
      { phases: { 'ocs-setup': { paused: { at: ago(40) } } } },
      // Words no list of pauses would have.
      ...['frozen by owner', 'on ice', 'shelved', 'stopped by Pat', 'awaiting Pat', 'do not dispatch', { value: 'paused' }, true, ['paused']]
        .flatMap((said) => [{ run_status: said }, { run_state: said }, { status: said }]),
      ...['on ice', 'deferred', 'standby', 'applied: stopped the Nova build'].flatMap((status) => [
        { owner_change: { at: ago(40), status } }, { owner_change_2: { at: ago(40), state: status } }, { owner_changes: [{ status: 'applied' }, { status }] },
        { owner_changes: { first: { status } } },
      ]),
      ...[{ paused: true }, { action: 'pause' }, { paused_at: ago(40) }].map((o) => ({ owner_change: { at: ago(40), status: 'acknowledged', ...o } })),
      { owner_change: 'paused' },
      { owner_change: { status: { value: 'paused' } } },
      { owner_change_status: 'on ice' },
      { is_paused: true },
    ]) {
      const f = file(state());
      await expect(f.write(patch), JSON.stringify(patch)).rejects.toThrow(/pause_run/);
      expect(f.update).not.toHaveBeenCalled();
    }
  });

  it('refuses lifting or removing the block by hand', async () => {
    for (const patch of [{ paused: null }, { paused: { lifted: { at: ago(30), by: 'x' } } }, { paused: { status: 'lifted' } }]) {
      const f = file(state({ paused: block() }));
      await expect(f.write(patch), JSON.stringify(patch)).rejects.toThrow(/resume_run/);
      expect(f.update).not.toHaveBeenCalled();
    }
  });

  it('names the values it takes and where the words go', async () => {
    await expect(file(state()).write({ run_status: 'on ice' })).rejects.toThrow(/running.*applied.*`note`/s);
  });

  it('lets every other write through', async () => {
    for (const patch of [
      { last_actor_at: ago(1) },
      ...RUN_VALUES.flatMap((said) => [{ run_status: said }, { run_status: { state: said, at: ago(1), reason: 'paused for a while' } }, { owner_change: { at: ago(40), status: said } }]),
      { run_status: 'In-Progress' },
      { owner_change: { at: ago(40), by: 'pat@example.org', status: 'applied', note: 'stopped the Nova build, paused nothing' } },
      { owner_change: { at: ago(40), summary: 'start from the app we have' }, owner_change_at: ago(40), owner_change_note: 'on ice' },
      { operator_stop_after_phase: { phase: 'ocs-setup', status: 'pending' } },
      { phases: { 'ocs-setup': { status: 'in_progress', started_at: ago(1) } } },
      { notes: ['the run was paused by the owner last week'] },
      { pause_points: [3], hold_minutes: 5, paused_opportunity_id: 'x', suspended_workers: 2, paused_at_step: 'y' },
      { phases: { 'ocs-setup': { status: 'in_progress', pause_points: [1], hold_minutes: 5, suspended_workers: ['w'] } } },
    ]) await expect(file(state()).write(patch), JSON.stringify(patch)).resolves.toBeDefined();
    await file({}, 'opp.yaml').write({ paused: true, status: 'on ice' }); // not a run's record
  });

  it('lets a record keep an old pause through other writes, and not take a second one', async () => {
    const old = { run_status: 'frozen by owner', is_paused: true, owner_changes: [{ status: 'on ice' }], owner_change_2: { status: 'paused-by-owner', paused: true }, paused: { at: ago(60), by: 'x' } };
    const f = file(state(old));
    await f.write({ last_actor_at: ago(1) });
    await f.write({ ...old, paused: { by: 'x', at: ago(60) } }); // the same, its keys in another order
    await f.write({ owner_change_2: { note: 'seen' }, owner_changes: [{ status: 'applied' }, { status: 'on ice' }] });
    await expect(f.write({ owner_changes: [{ status: 'applied' }, { status: 'on ice' }, { status: 'on ice', at: ago(1) }] })).rejects.toThrow(/pause_run/);
  });

  it('refuses creating or uploading over a run record the same way', async () => {
    for (const how of ['create', 'upload'] as const) {
      const f = file(state());
      await expect(f[how](state({ run_status: 'on ice' })), how).rejects.toThrow(/pause_run/);
      expect(f.update).not.toHaveBeenCalled();
      await f[how](state({ mode: 'review' }));
      expect(f.now().mode).toBe('review');
    }
    const f = file(state({ paused: block() }));
    await expect(f.upload(state(), 'text/markdown')).rejects.toThrow(/resume_run/); // another type bins the old file first
    expect(f.update).not.toHaveBeenCalled();
  });

  it('checks a whole-file rewrite the same way', () => {
    const before = stringify(state());
    expect(server.runStatePauseRefusal('run_state.yaml', before, stringify(state({ run_status: 'paused' })))).toMatch(/pause_run/);
    expect(server.runStatePauseRefusal('run_state.yaml', before, stringify(state({ mode: 'review' })))).toBeNull();
    expect(server.runStatePauseRefusal('run_state.yaml', 'a: [', before)).toBeNull(); // a repair of a broken file
    expect(server.runStatePauseRefusal('opp.yaml', '', 'paused: true')).toBeNull();
  });

  it('validate_run_state points an old or half-written pause to the command, and stays valid', () => {
    for (const over of [{ run_status: 'paused' }, { run_status: 'on ice' }, { owner_change: { status: 'deferred' } }, { is_paused: true }, { paused: { at: ago(40) } }, { paused: { since: ago(40), lifted: null } }]) {
      const v = validateRunState(state(over));
      expect(v.valid).toBe(true);
      expect(v.warnings.map((w) => w.message).join(), JSON.stringify(over)).toMatch(/pause_run/);
    }
    for (const over of [{}, { run_status: 'running', pause_points: [1] }, { paused: block() }, { paused: block({ lifted: { at: ago(50), by: 'x' } }), run_status: 'paused' }]) {
      expect(validateRunState(state(over)).warnings.map((w) => w.message).join()).not.toMatch(/pause_run/);
    }
  });
});

describe('pause_run and resume_run', () => {
  it('pauses, resumes, and pauses again, in one block', async () => {
    const f = file(state());
    expect(await place(f.now())).toBe('stopped');
    expect(await f.pause(60)).toMatchObject({ changed: true });
    expect(f.now().paused).toEqual({ by: 'pat@example.org', reason: 'visit quota to be decided', since: ago(60), lifted: null });
    expect(await place(f.now())).toBe('paused');
    expect(await f.resume(50)).toMatchObject({ changed: true });
    expect(f.now().paused).toMatchObject({ since: ago(60), lifted: { at: ago(50), by: 'sam@example.org' } });
    expect(await place(f.now())).toBe('stopped'); // resumed, and then died
    await f.pause(40, 'second thoughts');
    expect(f.now().paused).toEqual({ by: 'pat@example.org', reason: 'second thoughts', since: ago(40), lifted: null });
    expect(await place(f.now())).toBe('paused');
    expect(f.now().phases).toEqual(state().phases); // nothing else is touched
  });

  it('keeps the first pause when it is paused twice', async () => {
    const f = file(state());
    await f.pause(60);
    expect(await f.pause(40, 'another reason')).toMatchObject({ changed: false, paused: { since: ago(60) } });
    expect(f.update).toHaveBeenCalledTimes(1);
  });

  it('dates a pause anew when the run went on after the first without being resumed', async () => {
    const f = file(state({ paused: block(), phases: phases(4, { status: 'in_progress', started_at: ago(50) }) }));
    expect(await place(f.now())).toBe('unclear'); // never a card that asks for a resume
    await f.pause(40);
    expect(f.now().paused.since).toBe(ago(40));
    expect(await place(f.now())).toBe('paused');
  });

  it('writes nothing when a run that is not paused is resumed, or resumed twice', async () => {
    const f = file(state());
    expect(await f.resume(50)).toMatchObject({ changed: false });
    expect(f.now().paused).toBeUndefined();
    await f.pause(45);
    await f.resume(40);
    expect(await f.resume(30)).toMatchObject({ changed: false, paused: { lifted: { at: ago(40) } } });
    expect(f.update).toHaveBeenCalledTimes(2);
  });

  it('refuses a missing reason or name', async () => {
    const f = file(state());
    await expect(f.pause(60, '  ')).rejects.toThrow(/reason/);
    await expect(f.pause(60, 'x', '')).rejects.toThrow(/`by`/);
    await expect(f.resume(60, ' ')).rejects.toThrow(/`by`/);
    expect(f.update).not.toHaveBeenCalled();
  });

  it('refuses to pause a finished run, and never lists one', async () => {
    for (const over of [{ phases: phases(8) }, { outcome: { state: 'superseded', determined_by: 'next-run', closed_by: '20261101-0900' } }]) {
      const f = file(state(over));
      await expect(f.pause(40)).rejects.toThrow(/finished/);
      expect(f.update).not.toHaveBeenCalled();
    }
    expect(await place(state({ paused: block(), phases: phases(8) }))).toBe('nowhere');
  });

  it('refuses a file that is not a readable run record', async () => {
    await expect(file(state(), 'opp.yaml').pause(40)).rejects.toThrow(/run_state\.yaml/);
    for (const broken of ['', '- a\n', 'a: [']) {
      const f = file(broken);
      await expect(f.pause(40)).rejects.toThrow();
      expect(f.update).not.toHaveBeenCalled();
    }
  });

  it('writes on the newest record when another writer lands in between', async () => {
    const f = file(state());
    const real = f.update.getMockImplementation()!;
    f.update.mockImplementationOnce(async () => { throw new Error('revision_conflict: moved'); }).mockImplementation(real);
    expect(await f.pause(40)).toMatchObject({ changed: true });
    expect(f.now().paused.since).toBe(ago(40));
  });
});

describe('records with an old or broken pause', () => {
  const change = (status: string, h = 60) => ({ at: ago(h), by: 'pat@example.org', summary: 'wait for the quota', status });

  it('resume_run lifts an old spelling, which then reads as resumed', async () => {
    for (const over of [
      { run_status: 'paused' },
      { run_status: 'paused-by-owner', owner_change: change('paused-by-owner-stop') },
      { paused: { at: ago(60), by: 'pat@example.org', reason: 'x' } },
      { paused: true },
      { owner_change_2: change('acknowledged; stopped') },
    ]) {
      const f = file(state(over));
      expect(await place(f.now()), JSON.stringify(over)).not.toBe('stopped');
      expect(await f.resume(50)).toMatchObject({ changed: true });
      expect(f.now().paused.lifted).toEqual({ at: ago(50), by: 'sam@example.org' });
      expect(await place(f.now()), JSON.stringify(over)).toBe('stopped');
    }
    const f = file(state({ owner_change: change('paused-by-owner') }));
    await f.resume(50);
    expect(f.now().paused).toMatchObject({ by: 'pat@example.org', reason: 'wait for the quota', since: ago(60) });
  });

  it('goes by the block, whatever is worded beside it', async () => {
    for (const said of ['resumed', 'running', 'cancelled: tool timeout', 'pausing', 'frozen', 'in-progress']) {
      const beside = { run_status: said, owner_change: change(said, 59) };
      expect(await place(state({ paused: block(), ...beside })), said).toBe('paused');
      expect(await place(state({ paused: block({ lifted: { at: ago(50), by: 'x' } }), ...beside })), said).toBe('stopped');
    }
  });

  it('holds a pause in an old spelling that is dated after the lift', async () => {
    const lifted = block({ lifted: { at: ago(50), by: 'x' } });
    expect(await place(state({ paused: lifted, owner_change_2: change('paused-by-owner', 40) }))).toBe('paused');
  });

  it('never asks for a resume over a malformed or half-written block', async () => {
    for (const over of [
      { lifted: undefined }, { since: undefined }, { by: undefined }, { since: 'yesterday' }, { reason: '' },
      { lifted: { by: 'sam' } }, { lifted: 'yes' }, { lifted: { at: 'soon', by: 'sam' } }, { lifted: { at: ago(65), by: 'sam' } },
    ]) {
      const s = parse(stringify(state({ paused: block(over) })));
      expect(await place(s), JSON.stringify(over)).toMatch(/^(paused|unclear)$/);
      const f = file(s);
      await f.pause(40);
      expect(f.now().paused, JSON.stringify(over)).toEqual({ by: 'pat@example.org', reason: 'visit quota to be decided', since: ago(40), lifted: null });
    }
  });

  it('does not hold a fork to the pause it inherited', async () => {
    expect(await place(state({ paused: block(), forked_from: '20260901-0000', created: ago(50), phases: phases(4) }))).toBe('stopped');
    expect(await place(state({ paused: block(), created: ago(50) }))).toBe('unclear'); // no fork: one of its times is wrong
  });

  it('reads no pause in a value that may be written', async () => {
    for (const said of RUN_VALUES) {
      expect(await place(state({ run_status: said, owner_change: change(said) })), said).toBe('stopped');
    }
  });

  it('a copy made by clone-run does not start paused, and keeps a pause of its own', () => {
    const lift = (copy: any, source: any) => { liftCopiedPause(copy, source, NOW); return copy.paused; };
    for (const over of [{ paused: block() }, { run_status: 'paused' }, { owner_change: change('paused-by-owner') }]) {
      expect(lift(state(over), state(over)).lifted, JSON.stringify(over)).toMatchObject({ at: new Date(NOW).toISOString() });
    }
    const lifted = block({ lifted: { at: ago(50), by: 'x' } });
    expect(lift(state({ paused: block() }), state({ paused: lifted })).lifted).toBeTruthy(); // resumed at the source since
    expect(lift(state({ paused: block({ since: ago(5) }) }), state({ paused: block() })).lifted).toBeNull(); // paused after the copy
    expect(lift(state(), state())).toBeUndefined();
    expect(readRepo('scripts/clone-run.ts')).toMatch(/saveStage\('ace_web'.*\n.*\n\s*liftCopiedPause\(rs, sourceRunState/);
  });

  it('finds a run that died after a pause longer than the limit', async () => {
    const day = 24;
    const old = { created: ago(41 * day), last_actor_at: ago(40 * day), phases: { 'idea-to-design': { status: 'done', completed_at: ago(40 * day) } } };
    expect(await place(state({ ...old, paused: block({ since: ago(39 * day), lifted: { at: ago(30), by: 'x' } }) }))).toBe('stopped');
  });
});
