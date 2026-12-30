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

  /** `hidden`: a pause. `doubt`: listed, saying a halt is recorded. `listed`: listed without that. */
  const verdict = async (over: Record<string, unknown>) => {
    const [run1] = JSON.parse((await run([record(state({ created: ago(100), ...over }))], ['--json'])).out).stopped;
    return !run1 ? 'hidden' : /a halt is recorded; it may be paused/.test(run1.cautions.join()) ? 'doubt' : 'listed';
  };
  /** Four phases done, the last of them `last` hours ago; Phase 5 as given. */
  const timed = (last: number, phase5: object = { status: 'pending' }) => ({
    ...Object.fromEntries(PHASES.slice(0, 4).map((p, i) => [p, { status: 'done', completed_at: ago(last + 3 - i) }])),
    'ocs-setup': phase5,
  });
  const blocker = (over: object) => ({ blockers: [{ class: 'awaiting-human', state: 'open', ...over }] });

  it('takes a halt that nothing came after for a pause', async () => {
    for (const halt of [
      { run_halted_at: ago(40) },
      { run_halted_at: ago(40), halt_reason: 'x', phases: timed(40.1) },
      { ...blocker({ as_of: ago(40) }), phases: timed(41) },
      { ...blocker({ at: 'ocs-setup/ocs-agent-setup' }), phases: timed(41) },
      { phases: timed(41, { status: 'blocked', started_at: ago(41), blocked_at: ago(40), halt_reason: 'x' }) },
      { phases: timed(41, { status: 'blocked' }) },
      { phases: timed(41, { status: 'in_progress', halt_reason: 'x', dispatch: { id: 'd', started_at: ago(41), finished_at: ago(40) } }) },
      { halt_reason: 'no inputs', phases: phases() },
      { phases: timed(41, { status: 'pending', paused: { at: ago(40) } }) },
    ]) expect(await verdict(halt), JSON.stringify(halt)).toBe('hidden');
  });

  it('does not let an old halt hide a run that went on after it', async () => {
    for (const halt of [
      { run_halted_at: ago(60), halt_reason: 'x', phases: timed(40) },
      { ...blocker({ as_of: ago(90) }), phases: timed(40) },
      { ...blocker({ at: 'commcare-setup/app-deploy' }), phases: timed(40) },
      { ...blocker({ at: 'commcare-setup' }) }, // the order of the phases is enough
      { phases: { ...timed(40), 'commcare-setup': { status: 'done', halt_reason: 'old' } } },
      { ...blocker({ at: 'ocs-setup', as_of: ago(60) }), phases: timed(70, { status: 'in_progress', dispatch: { id: 'd2', started_at: ago(41) } }) },
      { blockers: [{ class: 'tooling', state: 'cleared' }], halt_reason: null },
      { paused: { at: ago(60), reason: 'x' }, phases: timed(40) },
      { paused: false, phases: timed(40) },
      { paused: null, phases: timed(40) },
    ]) expect(await verdict(halt), JSON.stringify(halt)).toBe('listed');
  });

  it('lists the run, saying a halt is recorded, when it cannot tell which came first', async () => {
    for (const halt of [
      { halt_reason: 'waiting on a decision', phases: timed(40) },
      { ...blocker({}), phases: timed(40) },
      { ...blocker({ as_of: ago(40).slice(0, 10) }), phases: timed(40) }, // the same day
      { ...blocker({ at: 'connect-setup' }), phases: timed(40) }, // that phase then finished
      { halt_reason: 'x', run_halted_at: 'yesterday', phases: timed(40) },
      { run_halted_at: ago(60), last_actor_at: ago(40), phases: timed(70) },
      { phases: timed(41, { status: 'in_progress', halt_reason: 'x', dispatch: { id: 'd2', started_at: ago(40) } }) },
      { phases: timed(41, { status: 'blocked', dispatch: { id: 'd2', started_at: ago(40) } }) },
      // Restarted, or it may have been.
      { phases: timed(60, { status: 'in_progress', halt_reason: 'x' }) },
      { phases: timed(60, { status: 'in_progress', halt_reason: 'x', started_at: ago(41) }) },
      { ...blocker({ at: 'ocs-setup' }), phases: timed(60, { status: 'in_progress', started_at: ago(41) }) },
      { phases: timed(60, { status: 'blocked', blocked_at: ago(50), started_at: ago(41) }) },
      { phases: timed(60, { status: 'blocked', blocked_at: ago(40.1), started_at: ago(40) }) }, // minutes later
      { phases: timed(60, { status: 'in_progress', halted_at: ago(40.1), started_at: ago(40) }) },
      { phases: timed(60, { status: 'blocked', halt_reason: 'x', started_at: ago(41) }) },
      { run_halted_at: ago(50), phases: timed(60, { status: 'blocked', started_at: ago(41) }) },
      { ...blocker({ at: 'ocs-setup' }), forked_from: '20260901-0000', phases: timed(60) }, // perhaps inherited
      { phases: { ...timed(41), 'commcare-setup': { status: 'error' } } },
      { outcome: { state: 'halted', determined_by: 'operator' }, phases: timed(41) },
    ]) expect(await verdict(halt), JSON.stringify(halt)).toBe('doubt');
    await run([record(state({ halt_reason: 'x', phases: timed(40) }))], ['--file']);
    expect(Object.values(cards())[0].notes).toMatch(/a halt is recorded; it may be paused/);
  });

  /** Where a run is listed: among the stopped, apart as paused, or nowhere. */
  const place = async (over: Record<string, unknown>) => {
    const o = JSON.parse((await run([record(state({ created: ago(100), ...over }))], ['--json'])).out);
    // `unclear`: listed, but asking whether the pause still holds and not for a resume.
    return o.stopped.length ? (o.stopped[0].pauseUnclear ? 'unclear' : 'stopped') : o.paused.length ? 'paused' : 'nowhere';
  };
  const change = (status: string | undefined, at = ago(43)) => ({ at, by: 'pat@example.org', summary: 'start from the app we have', status });

  it('lists a run its owner paused apart, wherever the pause is written', async () => {
    for (const over of [
      { paused: { at: ago(40), by: 'the owner', reason: 'x' }, phases: timed(41) },
      { paused: { at: ago(40.1), reason: 'x' }, phases: timed(40) },
      { paused: true, phases: timed(40) },
      { paused: { reason: 'no time given' }, phases: timed(40) },
      { paused: ago(40), phases: timed(41) },
      { paused: ago(40).slice(0, 10), phases: timed(40) }, // a date alone is that whole day
      { paused: { at: ago(43) }, phases: timed(43.6, { status: 'done', started_at: ago(43.5), completed_at: ago(40) }), last_actor_at: ago(40) },
      { run_status: 'paused', phases: timed(40) },
      { run_status: 'stopped-by-owner', phases: timed(40) },
      { owner_change: change('paused-by-owner-stop'), phases: timed(41) }, // two phases ended before the work wound down
      { owner_change: change(undefined), owner_change_2: change('stopped by the owner'), phases: timed(41) },
      { owner_change_2: change('paused'), paused: { at: ago(40) }, run_status: 'adapting-the-old-app', phases: timed(41) },
      { paused: { at: ago(40) }, owner_change_2: change('resumed', ago(50)), phases: timed(41) }, // paused again since
      { paused: { at: ago(40) }, halt_reason: 'x', phases: timed(41) },
      // What would lift it is not that it was lifted.
      ...['paused-until-owner-resumes', 'paused, do not resume without Pat', 'paused until the owner clears it', 'paused-awaiting-clearance', 'paused until resumed by Pat', 'paused, not yet resumed', 'on-hold', 'held-by-owner', 'suspended-by-owner', 'parked', 'waiting-for-owner', 'stopped-by-user', 'run paused by the owner',
        'paused, to be resumed by Pat', 'paused; will be resumed after review', 'paused, resuming Monday', 'paused; needs go ahead from Pat', 'paused; phase 3 cleared and saved', 'paused by owner, old build withdrawn',
        'stopped-as-requested by the owner', 'paused the run as asked', 'acknowledged; run paused', 'user-stopped', 'stop-requested']
        .flatMap((said) => [{ run_status: said }, { owner_change: change(said) }, { paused: { at: ago(40) }, run_status: said }, { paused: { at: ago(40), status: said } }].map((o) => ({ ...o, phases: timed(41) }))),
      { paused: { at: ago(40) }, run_status: 'resumed', phases: timed(41) }, // left from an earlier pause
      { owner_change: change('paused-by-owner', ago(43.5)), paused: { at: ago(43.5) }, phases: timed(41) }, // the change's time, copied
      { paused_at: ago(40), paused_by: 'pat', phases: timed(41) },
      { paused: { at: ago(40) }, resume_plan: { at: ago(40), how: 'when Pat says' }, phases: timed(41) },
      { paused: { at: ago(40) }, owner_change: change('in-progress', ago(60)), phases: timed(41) }, // said before the pause
      { run_status: { state: 'paused', at: ago(40) }, phases: timed(41) },
      ...['stopped-as-requested', 'stopped-awaiting-instructions', 'halt-requested', 'stop acknowledged', 'cancelled'].map((said) => ({ owner_change: change(said), phases: timed(41) })),
      { paused: { at: ago(40), resumed_at: ago(60) }, phases: timed(41) }, // paused again, the old resume left in
      { paused: { at: ago(40) }, owner_change: { ...change('paused-by-owner', ago(40)), resolved_at: ago(39.9) }, phases: timed(41) },
      { paused: { at: ago(40), by: 'pat@example.org', reason: 'visit quota to be decided' }, phases: timed(41) },
      { paused: { at: '31 October 2026' }, phases: timed(40) },
      { paused: { at: '2026-10-31 (evening)' }, phases: timed(40) },
      { paused: { at: ago(40) }, phases: { ...timed(41), 'commcare-setup': { status: 'error' } } },
    ]) expect(await place(over), JSON.stringify(over)).toBe('paused');
  });

  it('lists it among the stopped again when it went on after the pause and then died', async () => {
    const on = { status: 'in_progress', started_at: ago(40) };
    for (const over of [
      { paused: { at: ago(60) }, phases: timed(70, on) },
      { paused: { at: ago(60) }, run_status: 'paused', owner_change: change('paused-by-owner', ago(61)), phases: timed(70, on) }, // nobody cleared it
      { run_status: { state: 'paused', at: ago(60) }, phases: timed(70, on) },
      { paused: { at: ago(60) }, resume: { at: ago(50) }, phases: timed(70) },
      { paused: { at: ago(60) }, run_resumed_at: ago(50), phases: timed(70) },
      { paused: { at: ago(60) }, phases: timed(70, { status: 'in_progress', dispatch: { id: 'd', started_at: ago(40) } }) },
      { paused: { at: ago(60) }, phases: timed(70, { status: 'done', completed_at: ago(40) }) }, // one phase, no start recorded
      { paused: { at: ago(60), resumed_at: ago(50) }, phases: timed(70) },
      { paused: { at: ago(60), status: 'lifted' }, run_status: 'paused', owner_change: change('paused', ago(61)), phases: timed(70) },
      { paused: { at: ago(60) }, resume_2: { resumed_at: ago(50) }, phases: timed(70) },
      { paused: { at: ago(60) }, owner_change_2: change('resumed-by-owner', ago(50)), phases: timed(70) },
      { paused: { at: ago(60) }, forked_from: '20260901-0000', created: ago(50), phases: timed(70) },
      { owner_change: change(undefined), phases: timed(40) },
      { owner_change: change('applied'), run_status: 'adapting-the-old-app', phases: timed(40) },
      { owner_change: change('no longer paused'), phases: timed(40) },
      ...['cancelled the fresh build, adapting the old app', 'applied: stopped the Nova build', 'applied; old build aborted', 'stopped-phase-3-and-restarted'].map((said) => ({ owner_change: change(said), phases: timed(41) })),
      { paused: { by: 'the owner', resumed_at: ago(50) }, phases: timed(70) },
      { paused: { at: ago(60), resumed_at: ago(50) }, run_status: 'paused', phases: timed(70) },
      ...[{ resumed: true }, { resumed_at: ago(50) }, { cleared: true }, { resolved_at: ago(50) }, { active: false }].map((o) => ({ paused: { at: ago(60), ...o }, phases: timed(70) })),
      { paused: { at: ago(60).slice(0, 10), resumed_at: ago(60).slice(0, 10) }, phases: timed(70) },
      { paused: { at: ago(60), status: 'lifted' }, owner_change: change('paused', ago(59.9)), phases: timed(70) },
      { paused: { at: ago(60) }, owner_change_2: change('restarted', ago(50)), phases: timed(70) },
      { owner_change: { ...change('paused', ago(60)), cleared_at: ago(50) }, phases: timed(70) },
      { run_status: 'paused', paused_at: ago(60), phases: timed(70, on) },
      { paused: { at: '2026-10-30 19:00 CAT' }, phases: timed(70, { status: 'in_progress', started_at: ago(30) }) },
      { paused: { at: ago(60), resumed_at: ago(50) }, phases: timed(70, { status: 'paused' }) },
      { paused: { at: ago(60), resumed_at: ago(50) }, run_halted_at: ago(60), last_actor_at: ago(60), phases: timed(70) },
      // What killed it is not a pause.
      ...['stopped', 'stopped: session died', 'halted: nova 503', 'aborted (tool timeout)', 'stopped at phase 4'].map((said) => ({ run_status: said, phases: timed(40) })),
      { paused: { at: ago(60) }, phases: timed(70, { status: 'in_progress', resumed_at: ago(40) }) },
      { paused: { by: 'pat', requested_at: ago(60) }, phases: timed(70, on) },
      { paused: {}, phases: timed(40) },
      { run_status: 'paused-until-2026-11-10', paused: { at: ago(60) }, resumed_at: ago(50), phases: timed(70, on) },
      ...['awaiting-nova-build', 'waiting for ocs indexing', 'awaiting-review'].map((said) => ({ run_status: said, phases: timed(40) })),
      { owner_change: change('approved, go ahead with the old app'), phases: timed(41) },
    ]) expect(await place(over), JSON.stringify(over)).toBe('stopped');
  });

  it('lists a run whose pause may be over, asking whether it is and not for a resume', async () => {
    const on = { status: 'in_progress', started_at: ago(40) };
    for (const over of [
      { paused: { at: ago(60) }, run_status: 'resumed', phases: timed(70) },
      { run_status: 'paused', resumed_at: ago(50), phases: timed(70) },
      { owner_change: change('paused', ago(60)), phases: timed(70, { status: 'in_progress', started_at: ago(50) }) },
      { owner_change_2: change('paused-by-owner', ago(60)), phases: timed(70, on) },
      { run_status: 'paused', forked_from: '20260901-0000', phases: timed(40) }, // perhaps inherited
      { paused: { at: ago(60), reason: 'usage limit' }, phases: timed(61) }, // nobody paused it
      { run_status: 'paused-usage-limit', phases: timed(61) },
      ...[{ resumed: true }, { cleared: true }, { active: false }].map((o) => ({ paused: { at: ago(60), ...o }, run_status: 'paused', phases: timed(70) })),
      { paused: { at: ago(60) }, run_status: 'running', phases: timed(70) }, // last acted on 20 hours after
      { paused: { at: ago(60) }, owner_change_2: change('applied', ago(50)), phases: timed(70) },
      { paused: { at: ago(41) }, phases: timed(43, on) }, // begun an hour after: perhaps before it was read
      ...[{ paused: true }, { run_status: 'paused-by-owner' }].map((o) => ({ ...o, phases: timed(60, on) })), // undated, and a phase was cut off
      { paused: { by: 'pat', reason: 'wait' }, run_status: 'running', phases: timed(40) },
      { paused: { at: ago(50) }, run_status: 'running', phases: timed(60) },
      { paused: { at: ago(50), resumed_by: 'pat' }, phases: timed(60) },
      { paused: { at: ago(50) }, owner_change_2: change('proceed', ago(45)), phases: timed(60) },
      ...['acknowledged-paused', 'work paused', 'do-not-resume', 'awaiting-go-ahead', 'waiting for Pat', 'pausing'].map((said) => ({ owner_change: change(said), phases: timed(41) })),
      ...['suspended: session expired', 'cancelled: tool timeout'].map((said) => ({ run_status: said, phases: timed(41) })),
      { run_status: `paused-by-owner-${ago(60).slice(0, 10)}`, phases: timed(70, { status: 'in_progress', started_at: ago(30) }) },
      { run_status: 'paused by owner, see email of 2026-10-28', phases: timed(41, on) },
      { paused: null, paused_at: ago(60), phases: timed(70) },
      { run_status: 'paused-by-owner-2026-10-30', phases: timed(41) }, // a phase ended the day after
      ...['stopped-waiting-for-owner', 'stopped waiting on Pat', 'stopped waiting for nova'].map((said) => ({ owner_change: change(said), phases: timed(41) })),
      ...['acknowledged; stopped', 'work stopped', 'stopped-and-saved', 'stopping', 'frozen'].map((said) => ({ owner_change: change(said), phases: timed(41) })),
      ...['suspended: runner restarted', 'cancelled (session killed)', 'held up by nova'].map((said) => ({ run_status: said, phases: timed(41) })),
      { paused: false, owner_change: change('paused-by-owner'), phases: timed(41) },
      { paused: { at: ago(60), by: 'ace@example.org', reason: '5-hour limit reached' }, phases: timed(61) },
      ...['paused-then-resumed', 'paused before phase 4, then resumed', 'paused until Monday; resumed Monday'].map((said) => ({ owner_change: change(said), phases: timed(41) })),
    ]) expect(await place(over), JSON.stringify(over)).toBe('unclear');
    await run([record(state({ created: ago(100), paused: { at: ago(60) }, run_status: 'running', phases: timed(70) }))], ['--file']);
    const [card] = Object.values(cards());
    expect(card.next_action).toMatch(/^Do not resume it yet: find out whether its pause still holds/);
    expect(card.notes).toMatch(/paused on purpose/);
  });

  it('still hides a run that was resumed after a pause and then halted', async () => {
    const paused = { at: ago(60), resumed_at: ago(50) };
    expect(await place({ paused, phases: timed(70, { status: 'blocked', started_at: ago(49), blocked_at: ago(45) }) })).toBe('nowhere');
    expect(await place({ paused, run_halted_at: ago(45), last_actor_at: ago(45), phases: timed(70) })).toBe('nowhere');
    expect(await place({ paused, blockers: [{ state: 'open', as_of: ago(45) }], last_actor_at: ago(45), phases: timed(70) })).toBe('nowhere');
  });

  it('files no card for a paused run and does not fail on it, but shows it with who and why', async () => {
    const s = state({ created: ago(100), paused: { at: ago(40), by: 'pat@example.org', reason: 'not a fresh build' }, phases: timed(41) });
    const r = await run([record(s)], ['--file', '--check']);
    expect(r.code).toBe(0);
    expect(cards()).toEqual({});
    expect(r.out).toMatch(/Paused on purpose.*\n.*20261031-1408: paused .* by pat@example\.org: not a fresh build/);
    expect(r.out).not.toMatch(/resume the run/);
    const undated = await run([record({ ...s, paused: true })]);
    expect(undated.out).toMatch(/check that the pause still holds/);
  });

  it('never names a paused run older than the limit, or a finished one', async () => {
    const day = 24;
    expect(await place({ paused: { at: ago(35 * day) }, created: ago(36 * day), last_actor_at: ago(35 * day) })).toBe('nowhere');
    expect(await place({ run_status: 'paused', phases: phases(...Array(8).fill('done')) })).toBe('nowhere');
  });

  it('does not read an unknown step status as done', async () => {
    const steps = (o: object) => ({ 'idea-to-design': { status: 'done' }, 'scenarios-and-acceptance': o });
    const rest = Object.fromEntries(PHASES.slice(2, 8).map((p) => [p, { status: 'done' }]));
    for (const block of [{ a: 'done', b: 'failed' }, { b: 'failed' }, { a: 'done', b: { status: 'failed' } }, { steps: { a: { status: 'done' }, b: { status: 'crashed' } } }, { a: 'done', b: null }]) {
      expect(await verdict({ phases: { ...steps(block), ...rest } }), JSON.stringify(block)).toBe('listed');
    }
    expect(await verdict({ phases: { ...steps({ a: 'done', verdict: 'pass', summary_artifact: 'x.md', completed_at: ago(40) }), ...rest } })).toBe('hidden');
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

  it('dates a fork by its own creation, not by the phases it inherited', async () => {
    const day = 24;
    const inherited = Object.fromEntries(PHASES.slice(0, 4).map((p) => [p, { status: 'done', completed_at: ago(40 * day) }]));
    const fork = (created: string, last?: string) => state({ created, last_actor_at: last, forked_from: '20260920-0000', phases: inherited });
    for (const last of [undefined, ago(40 * day), 'soon']) {
      const young = fork(ago(41), last);
      expect(await listed(young), String(last)).toBe(true);
      const broken = await run([record(young, { text: `${stringify(young)}\nbroken: [` })], ['--json', '--check']);
      expect(broken.code).toBe(2);
      expect(JSON.parse(broken.out).unreadable).toHaveLength(1);
      // All its own times over 30 days back: never named, whole or broken, though the file is newer.
      const old = fork(ago(31 * day), last);
      for (const text of [stringify(old), `${stringify(old)}\nbroken: [`]) {
        const r = await run([record(old, { text })], ['--json', '--check']);
        expect(r.code).toBe(0);
        expect(JSON.parse(r.out)).toEqual({ stopped: [], paused: [], unreadable: [], problems: [] });
      }
    }
    // A halt older than the fork was inherited with it.
    expect(await listed({ ...fork(ago(41)), run_halted_at: ago(39 * day) })).toBe(true);
  });

  it('lists a run whose only recorded time is a creation inside the 30 days', async () => {
    expect(await listed(state({ last_actor_at: undefined }))).toBe(true);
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

  it('reopens after a second death in the same phase, seen only in its new dispatch', async () => {
    const at = (id: string, hours: number, status: string, extra = {}) => state({
      phases: { ...phases('done', 'done', 'done', 'done'), 'ocs-setup': { status, dispatch: { id, session: id, started_at: ago(hours), ...extra } } },
    });
    for (const status of ['in_progress', 'pending']) {
      fs.writeFileSync(boardFile, '{}');
      await run([record(at('d1', 41, status))], ['--file']);
      const b = cards();
      Object.values(b)[0].status = 'done';
      fs.writeFileSync(boardFile, JSON.stringify(b));
      // A later heartbeat of the same dispatch is not a new start.
      expect((await run([record(at('d1', 41, status, { heartbeat_at: ago(40) }))], ['--file', '--check'])).code).toBe(0);
      expect((await run([record(at('d2', 20, status), { modifiedAt: ago(20) })], ['--file', '--check'])).code).toBe(1);
      expect(Object.values(cards()).map((c) => c.status)).toEqual(['todo']);
    }
  });

  it('sees a phase begun past the operator’s stop though it still reads pending', async () => {
    const p = { ...phases('done', 'done', 'done', 'done'), 'ocs-setup': { status: 'pending', dispatch: { id: 'd', started_at: ago(40) } } };
    expect(await listed(state({ operator_stop_after_phase: { phase: 'connect-setup', status: 'fired' }, phases: p }))).toBe(true);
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
    // Written in the last 12 hours: it may be working.
    const bad = state({ created: undefined, last_actor_at: 'soon' });
    expect((await run([record(bad, { modifiedAt: ago(2) })], ['--check'])).code).toBe(0);
    expect((await run([record(bad)], ['--check'], { newestWrite: async () => ago(2) })).code).toBe(0);
    // Any time that shows it stopped before the limit keeps it unnamed, whatever else is missing or broken.
    const p = { ...phases('done', 'done', 'done'), 'connect-setup': { status: 'done', completed_at: ago(35 * day) } };
    for (const last_actor_at of [undefined, 'soon', ago(35 * day)]) {
      const s = state({ created: ago(36 * day), last_actor_at, phases: p });
      for (const text of [stringify(s), `${stringify(s)}\nbroken: [`]) {
        const r = await run([record(s, { text })], ['--json', '--check']);
        expect(r.code, text).toBe(0);
        expect(JSON.parse(r.out)).toEqual({ stopped: [], paused: [], unreadable: [], problems: [] });
      }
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
