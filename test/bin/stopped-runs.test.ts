/**
 * `bin/ace-stopped-runs`: runs whose session died, so nobody was told (ace#3829).
 *
 * Drive and canopy-web's sessions are in-memory; the board is a fake `canopy` CLI that keeps its
 * cards in a file, so what is filed is what the real commands would be asked to do.
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { stringify } from 'yaml';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { canopySessions, driveRuns } from '../../lib/stopped-runs-read';
import { canopyBoard, main, type Deps, type RunRecord, type SessionRow } from '../../lib/stopped-runs';
import { readRepo } from '../helpers/repo';

const NOW = Date.parse('2026-11-02T09:00:00Z');
const ago = (hours: number) => new Date(NOW - hours * 3_600_000).toISOString();
const PHASES = [
  'idea-to-design', 'scenarios-and-acceptance', 'commcare-setup', 'connect-setup', 'ocs-setup',
  'qa-and-training', 'synthetic-data-and-workflows', 'solicitation-management', 'execution-management', 'closeout',
];

/** Phases in order: the first `statuses.length` as given, the rest pending. */
const phases = (...statuses: string[]) =>
  Object.fromEntries(PHASES.map((p, i) => [p, { status: statuses[i] ?? 'pending' }]));

/** A run that died after Phase 4, like the one in the issue. */
const state = (over: Record<string, unknown> = {}, hours = 40) => ({
  opportunity: 'demo-opp', run_id: '20261031-1408', workspace: 'ws', mode: 'default',
  created: ago(hours + 3), last_actor_at: ago(hours),
  triggered_by: { surface: 'email', thread_id: 'th1', requester: 'pat@example.org' },
  phases: phases('done', 'done', 'done', 'done'),
  ...over,
});
const record = (s: unknown = state(), over: Partial<RunRecord> = {}): RunRecord => ({
  folderId: 'folder1', runId: '20261031-1408', opp: 'demo-opp', modifiedAt: ago(40), text: stringify(s), ...over,
});

let dir: string;
let boardFile: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stopped-'));
  boardFile = path.join(dir, 'board.json');
  fs.writeFileSync(boardFile, '{}');
  fs.writeFileSync(path.join(dir, 'canopy'), `#!/usr/bin/env python3
import json, sys
f = ${JSON.stringify(boardFile)}
b = json.load(open(f)); a = sys.argv[1:]
opt = lambda n: a[a.index(n) + 1] if n in a else None
assert a[0] == "agent" and opt("--slug") == "ace", a
if a[1] == "task":
    if a[2] not in b: sys.exit("Error: no task '%s' you can read on ace's board" % a[2])
    print(json.dumps(b[a[2]]))
elif a[1] == "tasks":
    print(json.dumps([c for c in b.values() if c["status"] not in ("done", "declined")]))
elif a[1] == "add":
    e = opt("--ext-id"); assert len(e) <= 64
    for n in ("--next-action", "--title"): assert len(opt(n)) <= 300, n
    b.setdefault(e, {"key": "CON-%d" % (len(b) + 1), "ext_id": e, "title": opt("--title"), "status": opt("--status"),
      "owner": opt("--owner"), "next_action": opt("--next-action"), "notes": opt("--notes"), "links": opt("--links")})
elif a[1] == "set":
    c = b[opt("--task-id")]; c["status"] = opt("--status"); c["next_action"] = opt("--next-action")
    c["notes"] += "\\n\\n" + opt("--append-notes"); c["title"] = opt("--title")
json.dump(b, open(f, "w"))
`, { mode: 0o755 });
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const cards = (): Record<string, any> => JSON.parse(fs.readFileSync(boardFile, 'utf8'));

async function run(records: RunRecord[], args: string[] = [], over: Partial<Deps> = {}) {
  let out = '';
  const code = await main(args, {
    now: NOW,
    runs: async () => ({ records, complete: true }),
    newestWrite: async (r) => r.modifiedAt,
    sessions: async () => [],
    board: canopyBoard(path.join(dir, 'canopy')),
    print: (s) => { out += `${s}\n`; },
    ...over,
  });
  return { code, out };
}
const listed = async (s: unknown, over: Partial<RunRecord> = {}, deps: Partial<Deps> = {}) =>
  JSON.parse((await run([record(s, over)], ['--json'], deps)).out).stopped.length === 1;

describe('which runs are stopped', () => {
  it('lists a run left with the next phase pending, naming who asked and where it stopped', async () => {
    const r = await run([record()]);
    expect(r.code).toBe(0);
    expect(r.out).toContain('ws/demo-opp/20261031-1408');
    expect(r.out).toContain('pat@example.org');
    expect(r.out).toContain('Phase 5 (ocs-setup) is pending');
    expect(cards()).toEqual({}); // a plain listing writes nothing
  });

  it('lists a phase cut off in the middle, and one after a partial phase', async () => {
    expect(await listed(state({ phases: phases('done', 'done', 'in_progress') }))).toBe(true);
    expect(await listed(state({ phases: phases('done', 'done', 'partial') }))).toBe(true);
  });

  it('reads the older shape, a phase as a map of its steps, and a phase never written at all', async () => {
    expect(await listed(state({ phases: { 'idea-to-design': { 'idea-to-pdd': 'done' }, 'scenarios-and-acceptance': { a: 'done', b: 'pending' } } }))).toBe(true);
    expect(await listed(state({ phases: { 'idea-to-design': { status: 'done' } } }))).toBe(true);
  });

  it('lists a run with no requester recorded, naming whoever is', async () => {
    const who = async (over: Record<string, unknown>) => JSON.parse((await run([record(state(over))], ['--json'])).out).stopped[0]?.requester;
    const board = { triggered_by: { surface: 'board' } };
    expect(await who({ ...board, initiated_by: 'sam@example.org' })).toBe('sam@example.org');
    expect(await who(board)).toBe('requester not recorded');
    expect(await who({ ...board, initiated_by: 'unknown' })).toBe('requester not recorded');
    expect(await who({ ...board, initiated_by: 'ace@dimagi-ai.com' })).toBe('requester not recorded'); // ACE did not ask itself
    await run([record(state(board))], ['--file']);
    const card = Object.values(cards())[0];
    expect(card.next_action).toMatch(/find who asked/);
    expect(card.title + card.notes).not.toMatch(/asked for by/);
    expect(card.owner).toBeNull();
  });

  it('does not list a run nobody asked for', async () => {
    expect(await listed(state({ triggered_by: undefined }))).toBe(false);
  });

  it('does not list a finished run: Phases 9 and 10 stay pending by design', async () => {
    expect(await listed(state({ phases: phases(...Array(8).fill('done')) }))).toBe(false);
    expect(await listed(state({ phases: phases(...Array(7).fill('done'), 'skipped') }))).toBe(false);
  });

  it('does not list a run that halted, was aborted, or has a recorded outcome or successor', async () => {
    for (const s of ['blocked', 'error', 'aborted']) expect(await listed(state({ phases: phases('done', 'done', s) })), s).toBe(false);
    expect(await listed(state({ outcome: { state: 'superseded', determined_by: 'next-run', closed_by: '20261101-0900' } }))).toBe(false);
    const next = record(state({ run_id: '20261101-0900', triggered_by: undefined, lineage: { supersedes: '20261031-1408' } }), { folderId: 'f2', runId: '20261101-0900' });
    expect(JSON.parse((await run([record(), next], ['--json'])).out).stopped).toEqual([]);
  });

  it('takes a recorded halt or open blocker for a pause, until the run goes on past it', async () => {
    const blocker = (over: object) => ({ blockers: [{ class: 'awaiting-human', state: 'open', ...over }] });
    for (const halt of [
      { halt_reason: 'waiting on a decision' }, { run_halted_at: ago(40) }, { session_halt: { why: 'limit' } },
      blocker({}), blocker({ as_of: ago(40).slice(0, 10) }),
      { phases: { ...phases('done', 'done', 'done', 'done'), 'ocs-setup': { status: 'in_progress', halt_reason: 'team missing' } } },
    ]) expect(await listed(state(halt)), JSON.stringify(halt)).toBe(false);

    const later = { ...phases('done', 'done', 'done', 'done'), 'connect-setup': { status: 'done', completed_at: ago(40) } };
    expect(await listed(state({ run_halted_at: ago(60), halt_reason: 'x', phases: later }))).toBe(true);
    expect(await listed(state({ ...blocker({ as_of: ago(90) }), phases: later }))).toBe(true);
    expect(await listed(state({ blockers: [{ class: 'tooling', state: 'cleared' }], halt_reason: null }))).toBe(true);
  });

  it('reads a finished run in the step-map layout as finished: the last two Phase 8 steps are done by hand later', async () => {
    const steps = (...names: string[]) => Object.fromEntries(names.map((n) => [n, 'done']));
    const old = (phase8: object) => ({ phases: {
      ...Object.fromEntries(PHASES.slice(0, 7).map((p) => [p, steps('a', 'b')])),
      'solicitation-management': phase8,
      'execution-management': { 'llo-onboarding': 'pending' },
    } });
    const later = { 'solicitation-monitor': 'pending', 'solicitation-review': 'pending' };
    expect(await listed(state(old({ ...steps('solicitation-create', 'llo-invite'), ...later })))).toBe(false);
    expect(await listed(state(old({ steps: { 'solicitation-create': { status: 'done' }, 'solicitation-review': { status: 'pending' } } })))).toBe(false);
    expect(await listed(state(old({ 'solicitation-create': 'done', 'llo-invite': 'pending', ...later })))).toBe(true);
    expect(await listed(state(old({ 'solicitation-create': 'pending', 'llo-invite': 'pending', ...later })))).toBe(true);
  });

  it('does not list a run at the stop its operator asked for, but does before that stop', async () => {
    const stop = (phase: string, status: string) => ({ operator_stop_after_phase: { phase, status } });
    expect(await listed(state(stop('connect-setup', 'fired')))).toBe(false);
    expect(await listed(state(stop('connect-setup', 'pending')))).toBe(false);
    expect(await listed(state(stop('synthetic-data-and-workflows', 'pending')))).toBe(true); // the issue's run
    expect(await listed(state(stop('commcare-setup', 'fired')))).toBe(true); // resumed past it, then died
  });

  it('does not list a review run at a checkpoint, but does between checkpoints', async () => {
    const review = (...s: string[]) => state({ mode: 'review', phases: phases(...s) });
    expect(await listed(review('done', 'done', 'done'))).toBe(false);
    expect(await listed(review('done', 'done'))).toBe(true);
    expect(await listed(review('done', 'done', 'done', 'in_progress'))).toBe(true);
  });
});

describe('when a run counts as stopped', () => {
  it('leaves a long phase alone while anything in the run folder is still being written', async () => {
    expect(await listed(state(), {}, { newestWrite: async () => ago(5) })).toBe(false);
    expect(await listed(state({}, 11), { modifiedAt: ago(11) })).toBe(false);
    expect(await listed(state({}, 13), { modifiedAt: ago(13) })).toBe(true);
  });

  it('never lists a run that stopped more than 30 days ago, even if somebody edited it since', async () => {
    const old = state({}, 31 * 24);
    expect(await listed(old, { modifiedAt: ago(31 * 24) })).toBe(false);
    expect(await listed(old, { modifiedAt: ago(20) })).toBe(false);
    expect(await listed(state({}, 29 * 24), { modifiedAt: ago(29 * 24) })).toBe(true);
    const r = await run([record(old, { modifiedAt: ago(20) })], ['--file', '--check']);
    expect(r.code).toBe(0);
    expect(cards()).toEqual({});
    expect((await run([], ['--days', '60'])).code).toBe(2); // the limit cannot be raised
  });

  it('takes the newest time in the phases when last_actor_at was never moved', async () => {
    const p = phases('done', 'done', 'done', 'done') as Record<string, object>;
    p['connect-setup'] = { status: 'done', completed_at: ago(40) };
    expect(await listed(state({ last_actor_at: ago(32 * 24), created: ago(32 * 24), phases: p }))).toBe(true);
  });

  it('does not list a run a session is working on now, and does when that session’s machine is gone', async () => {
    const s = (over: Partial<SessionRow>): SessionRow => ({ id: 's1', title: '', opening: '/ace:turn --thread th1', running: true, runner_online: true, ...over });
    const withSession = (x: SessionRow, st: unknown = state()) => listed(st, {}, { sessions: async () => [x] });
    expect(await withSession(s({}))).toBe(false);
    expect(await withSession(s({ opening: '/ace:run ws/demo-opp/20261031-1408' }))).toBe(false);
    expect(await withSession(s({ running: false }))).toBe(true);
    expect(await withSession(s({ runner_online: false }))).toBe(true);
    expect(await withSession(s({ opening: 'something else' }))).toBe(true);
    const claimed = state({ phases: { ...phases('done', 'done', 'done', 'done'), 'ocs-setup': { status: 'in_progress', dispatch: { id: 'd', session: 'key1' } } } });
    expect(await withSession(s({ opening: '', session_key: 'key1' }), claimed)).toBe(false);
  });
});

describe('the card', () => {
  it('is made once: a second run changes nothing', async () => {
    expect((await run([record()], ['--file', '--check'])).code).toBe(1);
    const first = cards();
    expect(Object.keys(first)).toHaveLength(1);
    const card = Object.values(first)[0];
    expect(card).toMatchObject({ status: 'todo', owner: 'pat@example.org' });
    expect(card.next_action).toMatch(/\/ace:run ws\/demo-opp\/20261031-1408/);
    expect(card.next_action).toMatch(/pat@example\.org/);
    expect(card.notes).toContain('th1');
    expect((await run([record()], ['--file', '--check'])).code).toBe(1);
    expect(cards()).toEqual(first);
  });

  it('once closed, keeps that stop closed', async () => {
    await run([record()], ['--file']);
    const b = cards();
    Object.values(b)[0].status = 'done';
    fs.writeFileSync(boardFile, JSON.stringify(b));
    const r = await run([record()], ['--file', '--check']);
    expect(r.code).toBe(0);
    expect(cards()).toEqual(b);
  });

  it('stays closed when only last_actor_at moved, and reopens when a step went on', async () => {
    const at = (step: string, hours: number) => state({
      last_actor_at: ago(hours),
      phases: { ...phases('done', 'done', 'done', 'done'), 'ocs-setup': { status: 'in_progress', steps: { 'ocs-agent-setup': { status: step } } } },
    });
    const close = () => {
      const b = cards();
      Object.values(b)[0].status = 'done';
      fs.writeFileSync(boardFile, JSON.stringify(b));
    };
    await run([record(at('in_progress', 40))], ['--file']);
    close();
    expect((await run([record(at('in_progress', 20), { modifiedAt: ago(20) })], ['--file', '--check'])).code).toBe(0);
    expect(Object.values(cards())[0].status).toBe('done');
    expect((await run([record(at('done', 20), { modifiedAt: ago(20) })], ['--file', '--check'])).code).toBe(1);
    expect(Object.values(cards()).map((c) => c.status)).toEqual(['todo']);
  });

  it('warns when a live session is on the same opportunity but names no run', async () => {
    const file = async (rows: SessionRow[]) => {
      fs.writeFileSync(boardFile, '{}');
      const r = await run([record()], ['--file'], { sessions: async () => rows });
      return { out: r.out, notes: Object.values(cards())[0].notes as string };
    };
    const live: SessionRow = { id: 's7', title: 'Building demo-opp', running: true, runner_online: true };
    for (const row of [live, { ...live, title: 'Build', aboutOpp: true }]) {
      const r = await file([row]);
      expect(r.notes).toMatch(/session may still be working.*s7/i);
      expect(r.out).toMatch(/session may still be working.*s7/i);
    }
    for (const row of [{ ...live, running: false }, { ...live, title: 'Building demo-opp-two' }]) {
      expect((await file([row])).notes).not.toMatch(/may still be working/i);
    }
  });

  it('is reopened, not doubled, when the run was resumed and stopped again', async () => {
    await run([record()], ['--file']);
    const b = cards();
    Object.values(b)[0].status = 'done';
    fs.writeFileSync(boardFile, JSON.stringify(b));
    const again = state({ phases: phases('done', 'done', 'done', 'done', 'done') }, 20);
    expect((await run([record(again, { modifiedAt: ago(20) })], ['--file', '--check'])).code).toBe(1);
    const after = Object.values(cards());
    expect(after).toHaveLength(1);
    expect(after[0].status).toBe('todo');
    expect(after[0].notes).toContain('Phase 6 (qa-and-training)');
  });

  it('names an open card that already speaks of the run, so the two do not disagree', async () => {
    fs.writeFileSync(boardFile, JSON.stringify({ T9: { key: 'CON-9', ext_id: 'T9', status: 'in_progress', title: 'Build', next_action: 'Work this dispatch', notes: 'run demo-opp/20261031-1408' } }));
    await run([record()], ['--file']);
    const mine = Object.values(cards()).find((c) => c.key !== 'CON-9')!;
    expect(mine.notes).toContain('CON-9');
    expect(cards().T9.next_action).toBe('Work this dispatch');
  });

  it('says so and fails when the board cannot be written', async () => {
    fs.writeFileSync(path.join(dir, 'canopy'), '#!/bin/sh\necho "Error: 503 from canopy-web" >&2; exit 1\n', { mode: 0o755 });
    const r = await run([record()], ['--file']);
    expect(r.code).toBe(2);
    expect(r.out).toContain('ws/demo-opp/20261031-1408');
    expect(r.out).toMatch(/503 from canopy-web/);
  });
});

describe('what it could not read is never "none"', () => {
  it('fails when Drive cannot be read, or answers only in part', async () => {
    const dead = await run([], [], { runs: async () => { throw new Error('no token'); } });
    expect(dead.code).toBe(2);
    expect(dead.out).toMatch(/nothing is known/);
    expect(dead.out).not.toMatch(/No run/);
    const part = await run([], [], { runs: async () => ({ records: [], complete: false }) });
    expect(part.code).toBe(2);
    expect(part.out).not.toMatch(/No run/);
  });

  it('names a record that is not YAML, and still lists the others', async () => {
    const r = await run([record(state(), { text: 'phases: [unclosed', runId: '20261030-0000', folderId: 'f3' }), record()]);
    expect(r.code).toBe(2);
    expect(r.out).toMatch(/could not be read.*20261030-0000/s);
    expect(r.out).toContain('20261031-1408');
  });

  it('fails on a broken, empty or shapeless record, in the text and in the JSON', async () => {
    for (const broken of ['', 'phases: [unclosed', 'just words', 'phases: done\ntriggered_by: {surface: board}']) {
      const text = await run([record(state(), { text: broken })], ['--file', '--check']);
      expect(text.code, broken).toBe(2);
      expect(text.out).not.toMatch(/No run/);
      const json = await run([record(state(), { text: broken })], ['--json', '--check']);
      expect(json.code, broken).toBe(2);
      expect(JSON.parse(json.out)).toMatchObject({ stopped: [], unreadable: [{ run: 'demo-opp/20261031-1408' }] });
      const old = await run([record(state(), { text: broken, modifiedAt: ago(31 * 24) })], ['--check']);
      expect(old.code, broken).toBe(0); // older than 30 days: never named
      expect(old.out).not.toContain('20261031-1408');
    }
    expect(cards()).toEqual({});
  });

  it('reports a run whose times are missing or malformed as unreadable, unless it may be older', async () => {
    const day = 24;
    for (const times of [
      { created: undefined, last_actor_at: undefined },
      { created: 'yesterday', last_actor_at: 'soon' },
      { created: ago(35 * day), last_actor_at: 'soon' },
      { created: ago(35 * day), last_actor_at: undefined },
    ]) {
      const r = await run([record(state(times))], ['--json', '--file', '--check']);
      expect(r.code, JSON.stringify(times)).toBe(2);
      expect(JSON.parse(r.out)).toMatchObject({ stopped: [], unreadable: [{ run: 'demo-opp/20261031-1408' }] });
      const old = await run([record(state(times), { modifiedAt: ago(31 * day) })], ['--json', '--check']);
      expect(old.code).toBe(0);
      expect(JSON.parse(old.out)).toMatchObject({ stopped: [], unreadable: [] });
    }
    // A time that can be read says it is old, and a finished run needs no times.
    expect((await run([record(state({}, 35 * day))], ['--check'])).code).toBe(0);
    expect((await run([record(state({ created: undefined, last_actor_at: undefined, phases: phases(...Array(8).fill('done')) }))], ['--check'])).code).toBe(0);
    expect(cards()).toEqual({});
  });

  it('files nothing when the sessions could not be read, a 404 on the list included', async () => {
    const sessions = canopySessions(async () => null);
    const r = await run([record()], ['--file', '--check'], { sessions });
    expect(r.code).toBe(2);
    expect(r.out).toContain('20261031-1408');
    expect(r.out).toMatch(/sessions could not be read/);
    expect(cards()).toEqual({});
    const json = await run([record()], ['--json', '--file'], { sessions: async () => { throw new Error('401'); } });
    expect(json.code).toBe(2);
    expect(JSON.parse(json.out).problems.join()).toMatch(/401/);
    expect(cards()).toEqual({});
  });
});

describe('what it reads', () => {
  const GDOC = 'application/vnd.google-apps.document';
  const FOLDER = 'application/vnd.google-apps.folder';
  const stateFile = { id: 'state1', name: 'run_state.yaml', mimeType: GDOC, modifiedTime: ago(40), parents: ['run1'] };
  const folders: Record<string, object> = {
    run1: { name: '20261031-1408', parents: ['runs1'] }, runs1: { name: 'runs', parents: ['opp1'] },
    opp1: { name: 'demo-opp' }, elsewhere: { name: 'copies', parents: ['opp1'] },
  };
  /** Drive's `files`, paging its search. Anything but these three reads would throw. */
  const drive = (artifactAt: string, incompleteSearch = false) => driveRuns({
    files: {
      list: async ({ q, pageToken }: { q: string; pageToken?: string }) => ({
        data: q.startsWith("name = 'run_state.yaml' and modifiedTime > '2026-10-03T")
          ? pageToken
            ? { files: [stateFile] }
            : { files: [{ ...stateFile, id: 'copy', parents: ['elsewhere'] }], nextPageToken: 'p2', incompleteSearch }
          : q.startsWith("'run1' in parents")
            ? { files: [stateFile, { id: 'ph1', mimeType: FOLDER, modifiedTime: ago(41) }] }
            : { files: [{ id: 'a1', mimeType: GDOC, modifiedTime: artifactAt }] },
      }),
      get: async ({ fileId }: { fileId: string }) => ({ data: folders[fileId] }),
      export: async () => ({ data: `\uFEFF${stringify(state())}` }),
    },
  } as unknown as Parameters<typeof driveRuns>[0]);

  it('finds the run across pages, skips a copy kept outside runs/, and looks inside phase folders', async () => {
    const idle = await run([], ['--json'], drive(ago(39)));
    expect(JSON.parse(idle.out).stopped).toMatchObject([{ run: 'ws/demo-opp/20261031-1408', folderId: 'run1', idleHours: 39 }]);
    expect(JSON.parse((await run([], ['--json'], drive(ago(1)))).out).stopped).toEqual([]);
    expect((await run([], [], drive(ago(39), true))).code).toBe(2);
  });

  it('asks for the sessions of the opportunity, and says when one that claimed the run is not on canopy-web', async () => {
    const key = '00000000-0000-4000-8000-000000000002';
    const sessions = canopySessions(async (p) => (p.includes('opp_slug=demo-opp') ? [{ id: 's8', running: true, runner_online: true }] : p.startsWith('?') ? [] : null));
    const s = state({ phases: { ...phases('done', 'done', 'done', 'done'), 'ocs-setup': { status: 'in_progress', dispatch: { id: 'd', session: key } } } });
    const r = await run([record(s)], ['--file'], { sessions });
    expect(r.out).toMatch(/may still be working.*s8/i);
    expect(Object.values(cards())[0].notes).toContain(`${key}, which canopy-web does not show`);
  });

  it('asks canopy-web once for the open sessions, and for a session that claimed a phase by its key', async () => {
    const key = '00000000-0000-4000-8000-000000000001';
    const asked: string[] = [];
    const sessions = canopySessions(async (p) => {
      asked.push(p);
      return p.startsWith('?') ? [] : { id: 'other', running: true, runner_online: true };
    });
    const s = state({ phases: { ...phases('done', 'done', 'done', 'done'), 'ocs-setup': { status: 'in_progress', dispatch: { id: 'd', session: key } } } });
    const r = await run([record(s), record(state(), { folderId: 'f2', runId: '20261031-2000' })], ['--json'], { sessions });
    expect(JSON.parse(r.out).stopped).toMatchObject([{ folderId: 'f2' }]);
    expect(asked.filter((p) => p.startsWith('?agent=ace'))).toEqual(['?agent=ace&state=active&limit=500']);
    expect(asked).toContain(key);
  });
});

it('a turn runs it, filing the cards', () => {
  expect(readRepo('skills/turn/SKILL.md')).toContain('bin/ace-stopped-runs --file --check');
});
