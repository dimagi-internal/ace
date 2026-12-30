/**
 * `bin/ace-hq-plan-ends`: the HQ plans that are about to end (ace#3835).
 *
 * The spaces and their subscription pages are made up, in the shape HQ serves; the pages go through the
 * real parser. The board is a fake `canopy` CLI that keeps its cards in a file.
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { canopyPlanBoard, main, type Deps, type Space } from '../../lib/hq-plan-ends';
import { liveSpaces, spacesInRun, spacesOfOpportunities, type SpaceSources } from '../../lib/hq-plan-ends-read';
import { parseSubscriptionPage } from '../../mcp/connect/backends/commcare';
import { readRepo } from '../helpers/repo';

const NOW = Date.parse('2026-03-01T09:00:00Z');
const NONE = { exists: false, can_renew: true, name: null, price: null };
const next = (over: object = {}) => ({ exists: true, is_paused: false, date_start: 'Mar 10, 2026', name: 'CommCare Advanced Edition', price: 'x', ...over });

/** HQ's subscription page for a paid plan ending 10 March, 9 days from NOW. */
const page = (over: Record<string, unknown> = {}) => {
  const plan = {
    edition: 'Advanced', name: 'Made-up Plan', date_start: 'Mar 10, 2025', date_end: 'Mar 10, 2026', days_left: 9,
    is_trial: false, is_paused: false, is_auto_renew: false, do_not_invoice: true, next_subscription: NONE, ...over,
  };
  return `<div data-name="plan" data-value="${JSON.stringify(plan).replace(/"/g, '&quot;')}"></div>`;
};
const ending = (date: string, days: number) => page({ date_end: date, days_left: days });
const space = (domain = 'space-a', server = 'us'): Space => ({
  domain, server, baseUrl: server === 'us' ? 'https://www.commcarehq.org' : `https://${server}.commcarehq.org`, usedBy: ['ACE is a member'],
});

let dir: string;
let boardFile: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plans-'));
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
    assert "--full" in a and "--open" not in a, a
    print(json.dumps(list(b.values())))
elif a[1] == "add":
    e = opt("--ext-id"); assert len(e) <= 64
    for n in ("--next-action", "--title"): assert len(opt(n)) <= 300, n
    b.setdefault(e, {"key": "CON-%d" % (len(b) + 1), "ext_id": e, "title": opt("--title"), "status": opt("--status"),
      "next_action": opt("--next-action"), "notes": opt("--notes"), "due": opt("--due"), "links": opt("--links")})
else: sys.exit("not allowed: " + a[1])
json.dump(b, open(f, "w"))
`, { mode: 0o755 });
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const cards = (): any[] => Object.values(JSON.parse(fs.readFileSync(boardFile, 'utf8')));
const putCard = (card: Record<string, unknown>) =>
  fs.writeFileSync(boardFile, JSON.stringify({ ...JSON.parse(fs.readFileSync(boardFile, 'utf8')), [card.ext_id as string]: { status: 'todo', notes: '', links: [], ...card } }));

/** `pages`: by domain, or `server/domain`; an Error is what the read throws. */
async function run(pages: Record<string, string | Error>, args: string[] = ['--file'], over: Partial<Deps> = {}) {
  let out = '';
  const code = await main(args, {
    now: NOW,
    spaces: async () => ({
      spaces: Object.keys(pages).map((k) => (k.includes('/') ? space(k.split('/')[1], k.split('/')[0]) : space(k))),
      unreachable: [], problems: [],
    }),
    readPlan: async (s) => {
      const p = pages[`${s.server}/${s.domain}`] ?? pages[s.domain];
      if (p instanceof Error) throw p;
      const info = parseSubscriptionPage(p, s.domain);
      if (!info) throw new Error('no "plan" page data');
      return info;
    },
    board: canopyPlanBoard(path.join(dir, 'canopy')),
    print: (s) => { out += `${s}\n`; },
    ...over,
  });
  return { code, out };
}
const json = async (pages: Record<string, string | Error>, over: Partial<Deps> = {}) => JSON.parse((await run(pages, ['--json'], over)).out);

describe('which plans are ending', () => {
  it('takes 14 days and nearer, the end day itself and a day already past, and not 15', async () => {
    const r = await json({
      d15: ending('Mar 16, 2026', 15), d14: ending('Mar 15, 2026', 14), d0: ending('Mar 01, 2026', 0), past: ending('Feb 27, 2026', -2),
    });
    expect(r.ending.map((e: any) => [e.space, e.ends, e.days])).toEqual([
      ['past', '2026-02-27', -2], ['d0', '2026-03-01', 0], ['d14', '2026-03-15', 14],
    ]);
    expect(r).toMatchObject({ spaces: 4, read: 4, unknown: [] });
  });

  it('does not take a plan with no end date', async () => {
    expect(await json({ a: page({ date_end: '--', days_left: null }) })).toMatchObject({ read: 1, ending: [], unknown: [] });
  });

  it('leaves out a renewed plan, and files nothing for it', async () => {
    const r = await run({ a: page({ next_subscription: next() }) }, ['--file', '--check']);
    expect(r.code).toBe(0);
    expect(r.out).toContain('a: renewed, CommCare Advanced Edition starts 2026-03-10');
    expect(cards()).toEqual([]);
  });

  it.each([
    ['the pause HQ queues by itself', { is_paused: true, name: 'CommCare Paused Edition' }],
    ['a plan that starts after a gap, in which HQ pauses the space', { date_start: 'Mar 12, 2026' }],
    ['the Free plan, which closes the API', { name: 'CommCare Free Edition' }],
    ['a smaller plan', { name: 'CommCare Standard Edition - Pay Monthly' }],
  ])('does not take for a renewal: %s', async (_, over) => {
    expect((await json({ a: page({ next_subscription: next(over) }) })).ending).toHaveLength(1);
  });

  it.each([
    ['its own name again', 'Made-up Plan'], ['a larger edition', 'CommCare Enterprise Edition'], ['an edition beside the word Community', 'Community Health Partners Enterprise 2026'],
  ])('takes for a renewal: %s', async (_, name) => {
    expect(await json({ a: page({ next_subscription: next({ name }) }) })).toMatchObject({ ending: [], unknown: [], renewed: [{ space: 'a' }] });
  });

  it('counts auto-renew only once HQ has queued the next plan', async () => {
    const r = await run({ a: page({ is_auto_renew: true }) });
    expect(cards()).toHaveLength(1);
    expect(r.out).toMatch(/auto-renew is on, but/i);
  });

  it('still reports a plan that ended and was paused these last 14 days, under the card it already had', async () => {
    await run({ a: page() });
    const paused = page({ edition: 'Paused', name: 'CommCare Paused Edition', is_paused: true, date_start: 'Mar 10, 2026', date_end: '--', days_left: null });
    const r = await run({ a: paused }, ['--file', '--check'], { now: Date.parse('2026-03-12T09:00:00Z') });
    expect(r.code).toBe(3);
    expect(r.out).toContain('ended 2026-03-10');
    expect(cards()).toHaveLength(1);
  });

  it('names a space paused long ago without a card', async () => {
    const r = await run({ a: page({ edition: 'Paused', is_paused: true, date_start: 'Jan 05, 2026', date_end: '--', days_left: null }) });
    expect(r.out).toMatch(/paused since 2026-01-05/);
    expect(cards()).toEqual([]);
  });
});

describe('the card', () => {
  it('is made once per space and end date, whatever the server, and says what to do by when', async () => {
    const pages = { 'us/a': page(), 'eu/a': page(), 'us/b': page() };
    expect((await run(pages, ['--file', '--check'])).code).toBe(3);
    await run(pages);
    expect((await run(pages, ['--check'])).out).toMatch(/CON-1[^]*CON-2[^]*CON-3/);
    expect(cards()).toHaveLength(3);
    expect(cards()[0]).toMatchObject({ title: 'HQ plan of a ends 2026-03-10', due: '2026-03-10', status: 'todo' });
    expect(cards()[1].title).toBe('HQ plan of a (eu) ends 2026-03-10');
    expect(cards()[1].links).toContain('https://eu.commcarehq.org/a/a/settings/project/subscription/');
  });

  it('is new for a new end date', async () => {
    await run({ a: page() });
    await run({ a: ending('Mar 12, 2026', 11) });
    expect(cards()).toHaveLength(2);
  });

  it('once closed is not made again, but the plan is still named', async () => {
    await run({ a: page() });
    putCard({ ...cards()[0], status: 'done' });
    const r = await run({ a: page() }, ['--file', '--check']);
    expect(cards()).toHaveLength(1);
    expect(r.code).toBe(3);
    expect(r.out).toMatch(/CON-1, closed/);
  });

  it('is not made beside one somebody wrote by hand for the same plan and end date', async () => {
    putCard({ key: 'CON-828', ext_id: 'hq-plans-end-20260310', title: 'HQ plans for a and b end 10 March', status: 'in_progress',
      links: [{ url: 'https://www.commcarehq.org/a/a/settings/project/subscription/' }, { url: 'https://www.commcarehq.org/a/b/settings/project/subscription/' }] });
    const r = await run({ 'us/a': page(), 'us/b': page() });
    expect(cards()).toHaveLength(1);
    expect(r.out.match(/CON-828/g)).toHaveLength(2);
  });

  it.each([
    ['another end date', { title: 'HQ plan for a ended', notes: 'Ended Mar 10, 2025.' }],
    ['a space whose name only contains this one', { title: 'HQ plan for a-b ends 2026-03-10' }],
    ['the same name on another server', { title: 'HQ plan for a ends 2026-03-10', links: [{ url: 'https://eu.commcarehq.org/a/a/settings/' }] }],
    ['an old end that was moved to this one', { ext_id: 'T9', status: 'done', title: 'HQ plan for a ends 10 March 2025', notes: 'Extended: a now ends Mar 10, 2026' }],
    ['the plan before, renewed until now and closed', { status: 'done', title: 'HQ plan for a ended 2025-12-31, renewed until 2026-03-10' }],
    ['another kind of plan', { status: 'done', title: 'Write the test plan for a by 2026-03-10' }],
    ['a space with a longer dotted name', { title: 'HQ plan for a.b ends 2026-03-10' }],
    ['other work in the space', { title: 'Rebuild the apps in a', notes: 'The plan ends 2026-03-10.' }],
  ])('is made in spite of a card about %s', async (_, card) => {
    putCard({ key: 'CON-1', ext_id: 'T1', ...card });
    await run({ a: page() });
    expect(cards()).toHaveLength(2);
  });

  it('by hand and without a link or server covers the US space only', async () => {
    putCard({ key: 'CON-1', ext_id: 'T1', title: 'HQ plan for a ends 2026-03-10' });
    await run({ 'us/a': page(), 'eu/a': page() });
    expect(cards().map((c) => c.title)).toEqual(['HQ plan for a ends 2026-03-10', 'HQ plan of a (eu) ends 2026-03-10']);
  });

  it.each(['HQ plans for a and b end 10 March', 'HQ plan for a ends March 10th, 2026'])('is not made beside an open one by hand titled "%s"', async (title) => {
    putCard({ key: 'CON-1', ext_id: 'T12', title });
    await run({ a: page() });
    expect(cards()).toHaveLength(1);
  });

  it('is made in spite of one by hand that names another server', async () => {
    putCard({ key: 'CON-1', ext_id: 'T1', title: 'HQ plan for a (eu) ends 2026-03-10' });
    await run({ 'us/a': page(), 'eu/a': page() });
    expect(cards().map((c) => c.title)).toEqual(['HQ plan for a (eu) ends 2026-03-10', 'HQ plan of a ends 2026-03-10']);
  });

  it('for a space that is already paused does not ask for something before a day that is gone', async () => {
    await run({ a: page({ edition: 'Paused', name: 'CommCare Paused Edition', is_paused: true, date_start: 'Feb 26, 2026', date_end: '--', days_left: null }) });
    expect(cards()[0].title).toBe('HQ plan of a ended 2026-02-26');
    expect(cards()[0].next_action).not.toMatch(/before/);
    expect(cards()[0].notes).not.toMatch(/Paused Edition.*ends/);
  });

  it('is never made without --file', async () => {
    const r = await run({ a: page() }, ['--check']);
    expect([r.code, cards()]).toEqual([3, []]);
  });

  it('that cannot be written is a failure, and the plan is still named', async () => {
    const r = await run({ a: page() }, ['--file'], { board: canopyPlanBoard(path.join(dir, 'missing')) });
    expect(r.code).toBe(2);
    expect(r.out).toContain('a: ends 2026-03-10');
  });
});

describe('what could not be read is unknown, never fine', () => {
  it.each([
    ['a refused page', new Error('returned 403')],
    ['a page without plan data', '<html></html>'],
    ['no end date given at all', page({ date_end: undefined })],
    ['an end date HQ left empty', page({ date_end: null })],
    ['an end date in another format', page({ date_end: '10/03/2026' })],
    ['an impossible end date', page({ date_end: 'Feb 31, 2026', days_left: 2 })],
    ['an end date that contradicts the days left', page({ date_end: 'Mar 10, 2027' })],
    ['no word on whether it is paused', page({ is_paused: undefined, date_end: '--', days_left: null })],
    ['a plan about to end with no word on the next one', page({ next_subscription: undefined })],
    ['a next plan without a start date', page({ next_subscription: next({ date_start: undefined }) })],
    ['a next plan that may be a pause', page({ next_subscription: next({ is_paused: undefined }) })],
    ['a next plan whose name says nothing of its size', page({ next_subscription: next({ name: 'Practice space (no charge)' }) })],
    ['a next plan whose name speaks of two sizes', page({ next_subscription: next({ name: 'Enterprise Partners Standard Plan' }) })],
    ['a next plan that is Pro Bono, not Pro', page({ edition: 'Pro', next_subscription: next({ name: 'Pro Bono Plan' }) })],
    ['a paused plan without its date', page({ is_paused: true, date_start: null, date_end: '--' })],
  ])('%s', async (_, p) => {
    const r = await run({ a: p, b: page({ date_end: '--', days_left: null }) }, ['--file', '--check']);
    expect(r.code).toBe(2);
    expect(r.out).toContain('Read 1 of 2');
    expect(r.out).toMatch(/unknown[^]*\n {2}a: /i);
    expect(cards()).toEqual([]);
  });

  it('does not hide the plans it could read', async () => {
    const r = await run({ a: new Error('returned 500'), b: page() });
    expect(cards().map((c) => c.title)).toEqual(['HQ plan of b ends 2026-03-10']);
    expect(r.code).toBe(2);
  });

  it('fails when no space was found, or the list is incomplete or cannot be read', async () => {
    const found = (over: object) => ({ spaces: async () => ({ spaces: [space()], unreachable: [], problems: [], ...over }) });
    expect((await run({}, [])).code).toBe(2);
    expect((await run({ 'space-a': page({ date_end: '--', days_left: null }) }, [], found({ problems: ['eu: HTTP 500'] }))).code).toBe(2);
    const r = await run({ 'space-a': page({ date_end: '--', days_left: null }) }, [], found({ unreachable: [{ space: 'partner', why: 'ACE is not a member' }] }));
    expect(r.code).toBe(2);
    expect(r.out).toContain('Read 1 of 2');
    expect((await run({}, [], { spaces: async () => { throw new Error('boom'); } })).code).toBe(2);
  });

  it('gives up on a read that never answers, and still shows the rest', async () => {
    const never = new Promise<never>(() => {});
    const r = await run({ a: page(), b: page() }, ['--file'], {
      patience: 50, readPlan: (s) => (s.domain === 'b' ? never : Promise.resolve(parseSubscriptionPage(page(), 'a')!)),
    });
    expect(r.code).toBe(2);
    expect(r.out).toMatch(/a: ends[^]*b: no answer/);
    const list = await liveSpaces({
      patience: 50, servers: [{ server: 'us', baseUrl: 'https://www.commcarehq.org', domain: 'home' }],
      memberSpaces: async () => ['m'], opportunitySpaces: async () => ({ spaces: [], problems: [] }), runSpaces: () => never,
    });
    expect(list.spaces).toHaveLength(2);
    expect(list.problems.join()).toMatch(/runs on Drive.*no answer/);
  });

  it('refuses a flag it does not know', async () => {
    expect((await run({ a: page() }, ['--fil'])).code).toBe(2);
  });
});

describe('which spaces live work uses', () => {
  const sources = (over: Partial<SpaceSources> = {}): SpaceSources => ({
    servers: [
      { server: 'us', baseUrl: 'https://www.commcarehq.org', domain: 'home' },
      { server: 'eu', baseUrl: 'https://eu.commcarehq.org' },
    ],
    memberSpaces: async (s) => (s === 'us' ? ['home', 'shared-name'] : ['Shared-Name', 'demo']),
    opportunitySpaces: async () => ({ spaces: [], problems: [] }),
    runSpaces: async () => ({ spaces: [], problems: [] }),
    ...over,
  });
  const names = (r: Awaited<ReturnType<typeof liveSpaces>>) => r.spaces.map((s) => `${s.server}/${s.domain}`).sort();

  it('is every space ACE belongs to on every server, each once', async () => {
    const r = await liveSpaces(sources({ opportunitySpaces: async () => ({ spaces: [{ domain: 'demo', usedBy: 'Opp 1' }], problems: [] }) }));
    expect(names(r)).toEqual(['eu/demo', 'eu/shared-name', 'us/home', 'us/shared-name']);
    expect(r.spaces.find((s) => s.domain === 'demo')!.usedBy).toContain('Opp 1');
    expect([r.unreachable, r.problems]).toEqual([[], []]);
  });

  it('names a space live work uses that ACE does not belong to', async () => {
    const r = await liveSpaces(sources({
      opportunitySpaces: async () => ({ spaces: [{ domain: 'partner', usedBy: 'Opp 1' }], problems: [] }),
      runSpaces: async () => ({ spaces: [{ domain: 'partner', usedBy: 'opp/run' }, { domain: 'other', usedBy: 'opp/run2' }], problems: [] }),
    }));
    expect(r.unreachable.map((u) => u.space)).toEqual(['partner', 'other']);
    expect(r.unreachable[0].why).toMatch(/Opp 1.*opp\/run/);
  });

  it('does not take a space for the one of the same name on another server', async () => {
    const r = await liveSpaces(sources({ runSpaces: async () => ({ spaces: [{ domain: 'home', usedBy: 'opp/run', host: 'eu.commcarehq.org' }, { domain: 'demo', usedBy: 'opp/run', host: 'eu.commcarehq.org' }], problems: [] }) }));
    expect(r.unreachable.map((u) => u.space)).toEqual(['home (eu.commcarehq.org)']);
  });

  it('still reads the home space of a server that would not list its spaces, and says so', async () => {
    const r = await liveSpaces(sources({ memberSpaces: async (s) => { if (s === 'us') throw new Error('HTTP 500'); return ['demo']; } }));
    expect(names(r)).toEqual(['eu/demo', 'us/home']);
    expect(r.problems).toEqual([expect.stringContaining('HTTP 500')]);
  });

  it('says when the opportunities or the runs could not be read', async () => {
    const r = await liveSpaces(sources({
      opportunitySpaces: async () => { throw new Error('Connect is down'); },
      runSpaces: async () => ({ spaces: [], problems: ['Drive searched only in part'] }),
    }));
    expect(r.problems.join()).toMatch(/Connect is down.*Drive searched only in part/);
  });
});

describe('the spaces of opportunities and runs', () => {
  const opp = (over: object = {}) => ({ active: true, short_description: 'x', dashboard_read: 'ok', learn_app: { cc_domain: 'learn' }, deliver_app: { cc_domain: 'deliver' }, ...over });
  /** `read`: by `org/id`; an Error is what Connect answers. */
  const connect = (lists: Record<string, string[] | Error>, read: Record<string, object | Error>, complete = true) => ({
    listOpportunities: async ({ organization_slug: org }: { organization_slug: string }) => {
      const ids = lists[org];
      if (ids instanceof Error) throw ids;
      return { opportunities: ids.map((id) => ({ id, name: `Opp ${id}` })), listing: { complete } };
    },
    getOpportunity: async (a: { organization_slug: string; opportunity_id: string }) => {
      const o = read[`${a.organization_slug}/${a.opportunity_id}`];
      if (o instanceof Error) throw o;
      return o;
    },
  }) as unknown as Parameters<typeof spacesOfOpportunities>[1];

  it('takes both apps of an active opportunity, once, and none of an inactive one', async () => {
    const r = await spacesOfOpportunities(['nm', 'pm'], connect({ nm: ['1', '2'], pm: ['1'] }, { 'nm/1': opp(), 'nm/2': opp({ active: false }) }));
    expect(r).toEqual({ spaces: [{ domain: 'learn', usedBy: 'Connect opportunity Opp 1' }, { domain: 'deliver', usedBy: 'Connect opportunity Opp 1' }], problems: [] });
  });

  it('asks the other org when one cannot open it', async () => {
    const r = await spacesOfOpportunities(['nm', 'pm'], connect({ nm: ['1'], pm: ['1'] }, { 'nm/1': new Error('HTTP 404'), 'pm/1': opp({ deliver_app: { cc_domain: 'learn' } }) }));
    expect(r).toMatchObject({ spaces: [{ domain: 'learn' }], problems: [] });
  });

  it('says when it saw only one of the two apps', async () => {
    const r = await spacesOfOpportunities(['nm'], connect({ nm: ['1'] }, { 'nm/1': opp({ deliver_app: undefined }) }));
    expect(r).toMatchObject({ spaces: [{ domain: 'learn' }], problems: [expect.stringContaining('Opp 1')] });
  });

  it('does not trust "inactive" from a page without the edit form', async () => {
    const r = await spacesOfOpportunities(['nm'], connect({ nm: ['1'] }, { 'nm/1': opp({ active: false, short_description: undefined }) }));
    expect(r.spaces).toHaveLength(2);
  });

  it('says which it could not read, and keeps the rest', async () => {
    const r = await spacesOfOpportunities(['nm', 'pm'], connect({ nm: ['1', '2', '3', '4'], pm: new Error('HTTP 500') }, {
      'nm/1': new Error('HTTP 502'), 'nm/2': opp({ learn_app: undefined, deliver_app: undefined, dashboard_read: 'no_cards' }),
      'nm/3': opp({ learn_app: undefined, deliver_app: undefined, dashboard_read: 'setup_incomplete' }), 'nm/4': opp(),
    }, false));
    expect(r.spaces).toHaveLength(2);
    expect(r.problems.join('\n')).toMatch(/nm only in part[^]*pm could not be read[^]*Opp 1 is not known: HTTP 502[^]*Opp 2 is not known/);
    expect(r.problems).toHaveLength(4);
  });

  it('finds the space of a run in a field or only in a link', () => {
    const run = (apps: string) => `phases:\n  commcare-setup:\n    products:\n      apps:\n${apps}`;
    expect(spacesInRun(run('        domain: a\n        learn: {hq_url: "https://www.commcarehq.org/a/a/apps/view/1/"}'))).toEqual([{ domain: 'a', host: 'www.commcarehq.org' }]);
    expect(spacesInRun(run('        learn: {hq_url: "https://eu.commcarehq.org/a/b/apps/view/1/"}'))).toEqual([{ domain: 'b', host: 'eu.commcarehq.org' }]);
    expect(spacesInRun(run('        domain: c'))).toEqual([{ domain: 'c' }]);
    expect(spacesInRun('phases: {}')).toEqual([]);
    expect(() => spacesInRun('a: [')).toThrow();
  });
});

it('the daily turn runs it, filing cards', () => {
  expect(readRepo('skills/turn/SKILL.md')).toContain('bin/ace-hq-plan-ends --file --check');
});
