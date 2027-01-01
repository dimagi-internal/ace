/** `bin/ace-waiting-cards`: a card that waits for a run is ready once the run is there. */
import { describe, expect, it, vi } from 'vitest';
import { stringify } from 'yaml';

import { PHASE_DEFS } from '../../lib/artifact-manifest';
import { driveRuns } from '../../lib/stopped-runs-read';
import type { RunRecord } from '../../lib/stopped-runs';
import { formatWait, main, parseWait, type Card, type Deps } from '../../lib/waiting-cards';

const NOW = Date.parse('2026-12-21T16:00:00Z');
const RUN = 'ws/demo-opp/20261217-0038';

/** A run whose phases have these statuses, in order; the rest are pending. */
const record = (statuses: string[], over: Record<string, unknown> = {}, opp = 'demo-opp'): RunRecord => ({
  folderId: 'f', runId: '20261217-0038', opp, modifiedAt: '2026-12-18T20:00:00Z',
  text: stringify({
    workspace: 'ws',
    phases: Object.fromEntries(PHASE_DEFS.slice(0, 8).map((p, i) => [p.agentName, { status: statuses[i] ?? 'pending' }])),
    ...over,
  }),
});
const done = (n: number) => Array<string>(n).fill('done');

const card = (over: Partial<Card> = {}): Card => ({
  key: 'CON-1', workspace: 'connect', title: 'Video from the run', status: 'todo',
  next_action: 'Draft the video story', notes: 'Old notes', ask_open: false, waiting_on_email: '',
  links: [
    { label: 'Who decides', url: 'https://example.org/d', kind: 'decision', waiting_on: 'A. Person' },
    { label: 'Run page', url: 'https://x/ace/opps/ws/demo-opp/runs/20261217-0038/summary', kind: '', waiting_on: formatWait({ run: RUN, phase: 7 }) },
  ],
  ...over,
});

async function go(args: string[], cards: Card[], records: RunRecord[] | Error = [], over: Partial<Deps> = {}) {
  const board = structuredClone(cards);
  let out = '';
  const patch = vi.fn(async (c: Card, fields: any) => { Object.assign(board.find((b) => b.key === c.key)!, structuredClone(fields)); });
  const code = await main(args, {
    now: NOW,
    find: async (id) => {
      if (records instanceof Error) throw records;
      return { records: records.filter((r) => r.runId === id), complete: true };
    },
    cards: () => structuredClone(board),
    card: (ref) => structuredClone(board.find((b) => b.key === ref) ?? null),
    patch,
    page: (run) => `https://x/ace/${run}`,
    print: (l) => { out += `${l}\n`; },
    ...over,
  });
  return { code, out, board, patch };
}
const ready = (c: Card, r: RunRecord[] | Error) => go(['--ready', '--check'], [c], r);

describe('a card whose wait is over', () => {
  it('becomes ready in one write, and the next turn finds nothing more to do', async () => {
    const r = await ready(card(), [record(done(7))]);
    expect(r.code).toBe(1);
    expect(r.out).toContain('CON-1');
    expect(r.patch).toHaveBeenCalledTimes(1);
    const c = r.board[0];
    expect(c.status).toBe('todo');
    expect(c.next_action).toBe('READY, Phase 7 (synthetic-data-and-workflows) is done. Draft the video story');
    expect(c.notes).toMatch(/^Old notes\n\n2026-12-21, .*Next action before: Draft the video story$/s);
    expect(c.links!.map((l) => l.waiting_on)).toEqual(['A. Person', '']);
    const again = await ready(c, [record(done(7))]);
    expect([again.code, again.patch.mock.calls.length]).toEqual([0, 0]);
  });

  it('is only listed without --ready', async () => {
    const r = await go(['--check'], [card()], [record(done(7))]);
    expect([r.code, r.patch.mock.calls.length]).toEqual([1, 0]);
  });

  it('comes out of a snooze and of the backlog, and keeps a long next action whole in the notes', async () => {
    const long = `Draft ${'x'.repeat(290)}`;
    const { board: [c] } = await ready(card({ status: 'backlog', snoozed_until: '2027-01-05T00:00:00Z', next_action: long }), [record(done(8))]);
    expect(c).toMatchObject({ status: 'todo', snoozed_until: null });
    expect(c.next_action!.length).toBeLessThanOrEqual(300);
    expect(c.notes).toContain(long);
    expect(c.notes).toContain('2027-01-05');
  });

  it('keeps its question and status when it also waits for a person', async () => {
    for (const over of [{ ask_open: true, waiting_on_email: 'a@example.org' }, { status: 'suggested' }]) {
      const r = await ready(card(over), [record(done(7))]);
      expect(r.code).toBe(0);
      expect(r.out).toContain('still wait for a person');
      expect(Object.keys(r.patch.mock.calls[0][1]).sort()).toEqual(['links', 'notes']);
    }
  });

  it('waits for the whole run when no phase is named', async () => {
    const whole = card({ links: [{ label: 'r', url: 'u', waiting_on: formatWait({ run: RUN }) }] });
    expect((await ready(whole, [record(done(7))])).code).toBe(0);
    expect((await ready(whole, [record(done(8))])).code).toBe(1);
  });
});

const whole = (over: Partial<Card> = {}) => card({ links: [{ label: 'r', url: 'u', waiting_on: formatWait({ run: RUN }) }], ...over });
const gone = (state: string) => ({ outcome: { state, determined_by: 'operator' } });

describe('only a real finish ends a wait', () => {
  it('a run that was abandoned or replaced has not finished, whatever its phases say', async () => {
    for (const over of [gone('abandoned'), gone('superseded'), { outcome: { state: 'superseded' } }, { outcome: 'abandoned' }]) {
      for (const n of [4, 8]) {
        const r = await ready(whole(), [record(done(n), over)]);
        expect([over, n, r.code, r.patch.mock.calls.length]).toEqual([over, n, 0, 0]);
        expect(r.out).toMatch(/will not get there by itself[^]*The run ended \((abandoned|superseded)\)/);
      }
    }
    expect((await ready(whole(), [record(done(7), gone('shipped'))])).code).toBe(1);
    // What the card waits for was made before the run was given up.
    expect((await ready(card(), [record(done(7), gone('abandoned'))])).code).toBe(1);
  });

  it('a skipped phase made nothing, but a run that skipped one can still finish', async () => {
    const statuses = [...done(6), 'skipped', 'done'];
    const r = await ready(card(), [record(statuses)]);
    expect([r.code, r.patch.mock.calls.length]).toEqual([0, 0]);
    expect(r.out).toMatch(/will not get there by itself[^]*Phase 7 \(synthetic-data-and-workflows\) was skipped/);
    expect((await ready(whole(), [record(statuses)])).code).toBe(1);
  });
});

describe('a card that somebody else has in hand', () => {
  it('is never changed once it is started; its run being there is said', async () => {
    const r = await ready(card({ status: 'in_progress' }), [record(done(7))]);
    expect([r.code, r.patch.mock.calls.length]).toEqual([0, 0]);
    expect(r.out).toMatch(/Already started[^]*CON-1[^]*Phase 7/);
    expect(r.out).not.toContain('Start them');
  });

  it('is decided on again from the second read, and left alone when it changed', async () => {
    const moved = [{ ...card().links![1], waiting_on: formatWait({ run: RUN, phase: 8 }) }];
    for (const over of [{ status: 'done' }, { status: 'declined' }, { status: 'in_progress' }, { links: moved }, { links: [] }, null]) {
      const r = await go(['--ready', '--check'], [card()], [record(done(7))], { card: () => over && card(over) });
      expect([over, r.code, r.patch.mock.calls.length]).toEqual([over, 0, 0]);
      expect(r.out).toContain('CON-1');
      expect(r.out).not.toContain('Start them');
    }
    const asked = await go(['--ready', '--check'], [card()], [record(done(7))], { card: () => card({ ask_open: true, notes: 'Newer' }) });
    expect(asked.code).toBe(0);
    expect(asked.out).toContain('still wait for a person');
    expect(Object.keys(asked.patch.mock.calls[0][1]).sort()).toEqual(['links', 'notes']);
    expect(asked.board[0].notes).toMatch(/^Newer/);
  });
});

describe('a card that must stay as it is', () => {
  const same = async (records: RunRecord[] | Error, c = card()) => {
    const r = await ready(c, records);
    expect(r.patch).not.toHaveBeenCalled();
    return r;
  };

  it('waits while the run is on its way, also when a later phase is done', async () => {
    expect((await same([record([...done(6), 'in_progress'])])).out).toContain('Still waiting');
    expect((await same([record([...done(6), 'pending', 'done'])])).code).toBe(0);
  });

  it('says so when the run will not get there by itself', async () => {
    const stuck = 'will not get there by itself';
    expect((await same([record([...done(4), 'blocked'])])).out).toContain(stuck);
    expect((await same([record(done(4), { outcome: { state: 'abandoned', determined_by: 'operator' } })])).out).toContain(stuck);
    const paused = { by: 'owner', reason: 'wait', since: '2026-12-18T10:00:00Z', lifted: null };
    expect((await same([record(done(4), { paused })])).out).toContain('paused by owner');
  });

  it('is reported as not checked when its run cannot be read, and never as ready', async () => {
    for (const records of [[], new Error('Drive is down'), [record(done(7)), record(done(7))], [record(done(7), {}, 'other-opp')],
      [record(done(7), { workspace: 'other' })], [{ ...record([]), text: '- a list' }]]) {
      const r = await same(records as RunRecord[]);
      expect(r.code).toBe(2);
      expect(r.out).toContain('CON-1');
    }
  });

  it('is listed when it names a run only in words', async () => {
    const words = card({ links: [], next_action: 'When run 20261217-0038 reaches Phase 7 done, draft the story' });
    const r = await same([record(done(6))], words);
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/only in words[^]*CON-1[^]*ws\/demo-opp\/20261217-0038: Phase 7 .* is pending/);
    const asked = await same([record(done(7))], { ...words, ask_open: true });
    expect(asked.out).toBe('No card waits for a run.\n');
  });

  it('and the phase those words name is said to be done only when they are plain', async () => {
    const said = async (next_action: string, statuses = done(7)) =>
      (await same([record(statuses), { ...record(done(7)), runId: '20261218-0000' }], card({ links: [], next_action }))).out;
    const named = 'the phase its words name is there: Phase 7 (synthetic-data-and-workflows) is done';
    expect(await said('Draft it once run 20261217-0038 finishes Phase 7')).toContain(named);
    expect(await said('Phase 7 of 20261217-0038; after phase 7, draft it')).toContain(named);
    for (const [words, statuses] of [
      ['20261217-0038: Phase 6, then Phase 7'], ['20261217-0038: Phases 7 and 8'], ['20261217-0038: Phase 7-8'], ['20261217-0038: Phase 7 and 8'],
      ['20261217-0038: Phase 9'], ['20261217-0038: Phase 70'], ['20261217-0038 finishes'], ['20261217-0038 and 20261218-0000: Phase 7'],
      ['20261217-0038: Phase 7', [...done(6), 'skipped']], ['20261217-0038: Phase 7', done(6)],
    ] as [string, string[]?][]) {
      const out = await said(words, statuses);
      expect([words, out.includes('its words name')]).toEqual([words, false]);
      expect(out).toMatch(/Phase \d \([\w-]+\) is pending/);
    }
  });

  it('one failed write leaves the others alone', async () => {
    const two = [card(), card({ key: 'CON-2' })];
    const wrote: string[] = [];
    const r = await go(['--ready', '--check'], two, [record(done(7))], {
      patch: async (c) => { if (c.key === 'CON-1') throw new Error('HTTP 500'); wrote.push(c.key); },
    });
    expect([r.code, wrote]).toEqual([2, ['CON-2']]);
    expect(r.out).toContain('CON-1: HTTP 500');
  });

  it('a board that cannot be read is no empty board', async () => {
    const r = await go(['--check'], [], [], { cards: () => { throw new Error('no board'); } });
    expect(r.code).toBe(2);
  });
});

describe('recording a wait', () => {
  const wait = (args: string[], c: Card, records: RunRecord[]) => go(['wait', ...args], [c], records);

  it('uses the run link the card has, or adds one, and replaces an earlier run', async () => {
    const plain = card({ links: [{ label: 'Run page', url: 'https://x/ace/w/ws/opps/demo-opp/runs/20261217-0038', kind: '', waiting_on: '' }] });
    const r = await wait(['CON-1', RUN, '--phase', 'synthetic-data-and-workflows'], plain, [record(done(3))]);
    expect(r.code).toBe(0);
    expect(r.board[0].links).toEqual([{ ...plain.links![0], waiting_on: `run ${RUN} phase 7` }]);
    const old = card({ links: [{ label: 'x', url: 'u', kind: '', waiting_on: 'run ws/a/20260101-0000' }] });
    const { board: [c] } = await wait(['CON-1', '--phase', '7', RUN], old, [record(done(3))]);
    expect(c.links!.map((l) => l.waiting_on)).toEqual(['', `run ${RUN} phase 7`]);
    expect((await go(['--ready', '--check'], [c], [record(done(7))])).code).toBe(1);
  });

  it('says that a started card will not be made ready, and keeps what was written while the run was read', async () => {
    const r = await wait(['CON-1', RUN, '--phase', '7'], card({ links: [], status: 'in_progress' }), [record(done(3))]);
    expect([r.code, r.board[0].status]).toEqual([0, 'in_progress']);
    expect(r.out).toContain('CON-1 is in progress');
    let now = card({ links: [] });
    const late = { label: 'Added meanwhile', url: 'https://x/late', kind: '', waiting_on: '' };
    const q = await go(['wait', 'CON-1', RUN, '--phase', '7'], [now], [], {
      find: async () => { now = card({ links: [late] }); return { records: [record(done(3))], complete: true }; },
      card: () => now,
      patch: async (_c, f) => { now = { ...now, ...f }; },
    });
    expect(q.code).toBe(0);
    expect(now.links!.map((l) => l.url)).toContain('https://x/late');
  });

  it('takes a wait back', async () => {
    const r = await wait(['CON-1', '--none'], card(), []);
    expect(r.board[0].links!.map((l) => l.waiting_on)).toEqual(['A. Person', '']);
  });

  it('records nothing for a wait that is over, an unknown run or card, or a bad phase', async () => {
    const none = card({ links: [] });
    const runs = [record(done(7))];
    for (const [args, code] of [
      [['CON-1', RUN, '--phase', '7'], 1], [['CON-1', 'ws/demo-opp/20990101-0000'], 2], [['CON-9', RUN], 2],
      [['CON-1', RUN, '--phase', '9'], 2], [['CON-1', RUN, '--phase'], 2], [['CON-1', 'demo-opp/20261217-0038'], 2], [['CON-1'], 2], [[], 2],
    ] as [string[], number][]) {
      const r = await wait(args, none, runs);
      expect([args, r.code, r.patch.mock.calls.length]).toEqual([args, code, 0]);
    }
  });

  it('a person on a link is not a run', () => {
    for (const s of ['A. Person', '', undefined, 'run it by Sam', `run ${RUN} phase 9`]) expect(parseWait(s)).toBeNull();
  });
});

it('finds a run on Drive by its folder name, and only under runs/', async () => {
  const names: Record<string, { name: string; parents?: string[] }> = {
    r1: { name: '20261217-0038', parents: ['runs'] }, runs: { name: 'runs', parents: ['opp'] }, opp: { name: 'demo-opp' },
    r2: { name: '20261217-0038', parents: ['copies'] }, copies: { name: 'copies', parents: ['opp'] },
  };
  const list = vi.fn(async ({ q }: any) => ({
    data: { files: q.startsWith("name = '20261217-0038'") ? [{ id: 'r1' }, { id: 'r2' }] : [{ id: `s-${q.slice(1, 3)}`, parents: [q.slice(1, 3)], modifiedTime: 't' }] },
  }));
  const get = vi.fn(async (p: any) => ({ data: p.alt ? 'phases: {}' : names[p.fileId] }));
  const { records, complete } = await driveRuns({ files: { list, get } } as any).find('20261217-0038');
  expect(complete).toBe(true);
  expect(records).toEqual([{ folderId: 'r1', runId: '20261217-0038', opp: 'demo-opp', modifiedAt: 't', text: 'phases: {}' }]);
});
