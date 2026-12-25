import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import sharp from 'sharp';
import { beforeEach, describe, expect, it } from 'vitest';

import { run as cli } from '../../scripts/simulation-deck.js';

/** The whole loop on a two-slide deck: publish, move the simulation, edit the deck, bring them back together. */
let sim: string;
let live: string;

const put = (p: string, body: string | Buffer) => {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, body);
};
const run = (cmd: string, ...args: string[]) => cli([cmd, '--dir', sim, ...args]);
const names = (r: Record<string, any>) => r.publish.map((f: { as: string }) => f.as);
/** What the artifact server would hold after publishing the last build. */
const publish = async () => {
  fs.cpSync(path.join(sim, 'deck/.build/project'), live, { recursive: true });
  return run('record', '--slug', 's', '--url', 'https://claude.ai/artifact/x', '--version', '1');
};
const done = (n: number) => put(path.join(sim, 'frames/02-week/state.json'), JSON.stringify({ done: n }));
const editLive = (slide: string, a: string, b: string) => {
  const p = path.join(live, 'slides', `${slide}.html`);
  const s = fs.readFileSync(p, 'utf8');
  expect(s).toContain(a);
  fs.writeFileSync(p, s.replace(a, b));
};

beforeEach(async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'simdeck-'));
  sim = path.join(root, 'sim');
  live = path.join(root, 'live');
  put(path.join(sim, 'simulation.yaml'), 'frames: [{ dir: 01-plan }, { dir: 02-week }]');
  put(path.join(sim, 'frames/01-plan/frame.yaml'), 'as_of: Day 1\nlabel: Plan\nsummary: Two people plan the visits.');
  put(path.join(sim, 'frames/02-week/frame.yaml'), 'as_of: Day 7\nlabel: Week 1\nsummary: The first week is done.');
  put(path.join(sim, 'frames/02-week/report.png'), await sharp({ create: { width: 200, height: 100, channels: 3, background: '#fff' } }).png().toBuffer());
  done(77);
  put(path.join(sim, 'deck/deck.yaml'), `title: T
viewer: https://ace/sim
journey: [Plan, Visit]
sections: {}
slides:
  - id: plan
    layout: blocks
    steps: [01-plan]
    title: The plan
    blocks: [{ h: Who, text: Two people }]
    notes: Say it.
  - id: week
    layout: picture
    steps: [02-week]
    title: "**{{done}}** done"
    stage: Visit
    product: { name: Monitor, in: Labs, does: Counts visits., so: A gap shows early. }
    pictures: [{ image: 02-week/report.png, crop: [0, 0, 100, 50], alt: The report }]
    notes: Say it.
`);
  const first = await run('build');
  expect(first.nothing_to_publish_yet).toMatch(/upload the pictures/);
  await run('pictures', '--set', `${first.upload[0].key}=/_blob/abc`);
  expect(names(await run('build'))).toEqual(['project/deck.json', 'project/deck.css', 'project/slides/plan.html', 'project/slides/week.html']);
  await publish();
});

describe('simulation-deck', () => {
  it('has nothing to do straight after a publish, and will not publish blind over a live deck', async () => {
    expect((await run('status', '--live', live)).current).toBe(2);
    expect((await run('build')).nothing_to_publish_yet).toMatch(/--live/);
  });

  it('sends only the slide whose figure moved in the simulation, and names the figure', async () => {
    done(80);
    const r = await run('build', '--live', live);
    expect(r.simulation_changed).toEqual([{ slide: 'week', figures: ['done: 77 -> 80'] }]);
    expect(names(r)).toEqual(['project/slides/week.html']);
    await publish();
    expect((await run('status', '--live', live)).current).toBe(2);
  });

  it('never writes over a person\'s edit, and carries it back either way', async () => {
    done(80);
    editLive('plan', 'Two people', 'A pair');
    editLive('week', 'done', 'finished');
    const r = await run('build', '--live', live);
    expect(r.publish).toEqual([]);
    expect(r.edited_in_the_deck).toEqual([{ slide: 'plan', removed: ['Two people'], added: ['A pair'] }]);
    expect(r.edited_and_changed[0]).toMatchObject({ slide: 'week', figures: ['done: 77 -> 80'], added: ['77 finished'] });

    // One stays as they left it; the other's words go into the plan and it is built again.
    await run('take', '--live', live, '--slide', 'plan', '--as', 'hand');
    await run('take', '--live', live, '--slide', 'week', '--as', 'plan');
    const yaml = path.join(sim, 'deck/deck.yaml');
    expect(fs.readFileSync(yaml, 'utf8')).toContain('crop: [0, 0, 100, 50]');
    fs.writeFileSync(yaml, fs.readFileSync(yaml, 'utf8').replace('}}** done', '}}** finished'));
    expect(names(await run('build', '--live', live))).toEqual(['project/slides/week.html']);
    await publish();
    expect(fs.readFileSync(path.join(live, 'slides/week.html'), 'utf8')).toContain('<b>80</b> finished');
    expect(fs.readFileSync(path.join(live, 'slides/plan.html'), 'utf8')).toContain('A pair');
    expect((await run('status', '--live', live)).current).toBe(2);
  });

  it('asks for a new upload when a step is captured again', async () => {
    put(path.join(sim, 'frames/02-week/report.png'), await sharp({ create: { width: 200, height: 100, channels: 3, background: '#000' } }).png().toBuffer());
    const r = await run('build', '--live', live);
    expect(r.upload).toMatchObject([{ slide: 'week' }]);
    expect(r.simulation_changed).toEqual([{ slide: 'week', recaptured: 'a picture from its steps' }]);
  });

  it('takes a dropped slide out of the live deck, where leaving it out of the order would still show it', async () => {
    const yaml = path.join(sim, 'deck/deck.yaml');
    const text = fs.readFileSync(yaml, 'utf8');
    fs.writeFileSync(yaml, text.slice(0, text.indexOf('  - id: week')));
    const r = await run('build', '--live', live);
    expect(r.remove).toEqual(['project/slides/week.html']);
    expect(r.hide.map((f: { as: string }) => f.as)).toEqual(r.remove);
    fs.copyFileSync(r.hide[0].path, path.join(live, 'slides/week.html'));
    await publish();
    const after = await run('status', '--live', live);
    expect(after).toMatchObject({ current: 1, added_by_a_person: [], dropped_from_the_plan: [] });
  });

  it('makes a second deck for another audience and leaves the first as it is', async () => {
    const mine = ['--audience', 'ministry'];
    put(path.join(sim, 'decks/ministry/deck.yaml'), 'title: M\naudience: ministry\nsections: {}\nslides:\n  - use: week\n    title: "{{done}} visits made"\n');
    const before = fs.readFileSync(path.join(sim, 'deck/deck.lock.json'), 'utf8');
    const r = await run('build', ...mine);
    expect(r.artifact).toBeNull();
    await run('pictures', ...mine, '--set', `${r.upload[0].key}=/_blob/other`);
    expect(names(await run('build', ...mine))).toContain('project/slides/week.html');
    expect(fs.readFileSync(path.join(sim, 'decks/ministry/.build/project/slides/week.html'), 'utf8')).toMatch(/77 visits made[^]*\/_blob\/other/);
    expect(fs.readFileSync(path.join(sim, 'deck/deck.lock.json'), 'utf8')).toBe(before);
    expect((await run('status', '--live', live)).current).toBe(2);
    await expect(run('build', '--audience', '../x')).rejects.toThrow(/lower case/);
  });

  it('takes several pictures after one --set', async () => {
    expect((await run('pictures', '--set', '0123456789ab=/_blob/a', '0123456789ac=/_blob/b')).pictures).toBe(3);
  });
});
