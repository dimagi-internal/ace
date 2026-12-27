import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import sharp from 'sharp';
import { beforeEach, describe, expect, it } from 'vitest';

import { sha256 } from '../../lib/simulation-deck.js';
import { chromium } from 'playwright';

import { noteRendered, run as cli } from '../../scripts/simulation-deck.js';

/** The whole loop on a two-slide deck: publish, move the simulation, edit the deck, bring them back together. */
// Links count as opened only from this folder's receipts, never from the machine's own.
const receipts = fs.mkdtempSync(path.join(os.tmpdir(), 'simdeck-receipts-'));
process.env.ACE_LINK_RECEIPT_DIR = receipts;
const opened = (...urls: string[]) => fs.writeFileSync(path.join(receipts, `${sha256(urls.join())}.json`),
  JSON.stringify({ verified_at: Date.now() / 1000, results: urls.map((url) => ({ url, ok: true })) }));

let sim: string;
let live: string;

const put = (p: string, body: string | Buffer) => {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, body);
};
const cmdRun = (cmd: string, ...args: string[]) => cli([cmd, '--dir', sim, ...args]);
/** As ACE works: every build is drawn and looked at, then built again to get the list to publish. */
const run = async (cmd: string, ...args: string[]) => {
  const r = await cmdRun(cmd, ...args);
  if (cmd !== 'build' || !r.not_looked_at) return r;
  noteRendered(sim, new Map(r.not_looked_at.map((id: string) => [id, { png: 'x', problems: [] }])));
  return cmdRun(cmd, ...args);
};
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

  it('lists nothing to publish until each slide being sent was drawn at full size', async () => {
    done(80);
    const r = await cmdRun('build', '--live', live);
    expect(r).toMatchObject({ not_looked_at: ['week'], nothing_to_publish_yet: expect.stringMatching(/render/) });
    expect(r.publish).toBeUndefined();
    noteRendered(sim, new Map([['week', { png: 'x', problems: ['does not fit: 80 done'] }]]));
    const after = await cmdRun('build', '--live', live);
    expect(names(after)).toEqual(['project/slides/week.html']);
    expect(after.layout_problems).toEqual({ week: ['does not fit: 80 done'] });
  });

  it('lists nothing to publish until each link to our own pages was opened, with the words to look for', async () => {
    const yaml = path.join(sim, 'deck/deck.yaml');
    const url = 'https://labs.connect.dimagi.com/ace/w/t/simulations/s';
    const report = 'https://labs.connect.dimagi.com/labs/workflow/1/run/?run_id=2&program_id=3';
    fs.writeFileSync(yaml, fs.readFileSync(yaml, 'utf8').replace('https://ace/sim', url)
      .replace('title: The plan', `title: The plan\n    links: [{ label: Report, url: "${report}", expect: Day 7 report }]`));
    const r = await run('build', '--live', live);
    expect(r.publish).toBeUndefined();
    expect(r.nothing_to_publish_yet).toMatch(/open these links as the reader will.*ace-verify-links --body-file/);
    expect(r.links_not_opened).toEqual([`${url}?frame=0`, report, `${url}?frame=1`]);
    expect(JSON.parse(fs.readFileSync(path.join(sim, 'deck/.build/links.expect.json'), 'utf8')))
      .toEqual({ [`${url}?frame=0`]: 'Plan', [report]: 'Day 7 report', [`${url}?frame=1`]: 'Week 1' });
    opened(`${url}?frame=0`, report);
    expect((await run('build', '--live', live)).links_not_opened).toEqual([`${url}?frame=1`]);
    opened(`${url}?frame=1`);
    expect(names(await run('build', '--live', live))).toEqual(['project/slides/plan.html', 'project/slides/week.html']);
  });

  it('will not publish typed-in data as the product\'s, until the slide says so', async () => {
    const frameFile = path.join(sim, 'frames/02-week/frame.yaml');
    const from = (kind: string) => put(frameFile, `as_of: Day 7\nlabel: Week 1\nsummary: The first week is done.\npanels: [{ surface: report, figures_from: product_run }, { surface: state, figures_from: ${kind} }]`);
    from('product_run');
    done(80);
    const fine = await run('build', '--live', live);
    expect(fine.typed_in).toEqual({});
    expect(names(fine)).toEqual(['project/slides/week.html']);
    from('typed');
    const r = await run('build', '--live', live);
    expect(r.publish).toBeUndefined();
    expect(r.typed_in).toEqual({ week: ['{{done}}'] });
    expect(r.nothing_to_publish_yet).toMatch(/typed-in figures or pictures as the product's.*week/);
    const yaml = path.join(sim, 'deck/deck.yaml');
    fs.writeFileSync(yaml, fs.readFileSync(yaml, 'utf8').replace('stage: Visit', 'stage: Visit\n    typed_in: The number done was typed in for this simulation.'));
    const said = await run('build', '--live', live);
    expect(names(said)).toEqual(['project/slides/week.html']);
    expect(said.typed_in).toEqual({ week: ['{{done}}'] });
    expect(fs.readFileSync(path.join(sim, 'deck/.build/project/slides/week.html'), 'utf8')).toContain('The number done was typed in for this simulation.');
  });

  it('asks for every slide when the shared stylesheet is being sent, changed or not', async () => {
    // The deck was published with an older stylesheet, and drawn with it.
    const old = 'section { color: red }';
    fs.writeFileSync(path.join(live, 'deck.css'), old);
    const lockFile = path.join(sim, 'deck/deck.lock.json');
    fs.writeFileSync(lockFile, JSON.stringify({ ...JSON.parse(fs.readFileSync(lockFile, 'utf8')), css: sha256(old) }));
    fs.rmSync(path.join(sim, 'deck/.rendered.json'));
    expect((await cmdRun('build', '--live', live)).not_looked_at).toEqual(['plan', 'week']);
  });

  it('takes several pictures after one --set', async () => {
    expect((await run('pictures', '--set', '0123456789ab=/_blob/a', '0123456789ac=/_blob/b')).pictures).toBe(3);
  });
});

// Draws in a real browser, so it runs only where one is installed (not on the PR check).
describe.skipIf(!fs.existsSync(chromium.executablePath()))('simulation-deck render', () => {
  it('draws each slide at full size, clears it for publishing, and says which ones look different', async () => {
    // Without the web font: the network is not under test.
    const build = async () => {
      const r = await cmdRun('build', '--live', live);
      const preview = path.join(sim, 'deck/.build/preview.html');
      fs.writeFileSync(preview, fs.readFileSync(preview, 'utf8').replace(/<link [^>]*>/, ''));
      return r;
    };
    done(80);
    await build();
    const first = await cmdRun('render');
    expect(first.slides).toHaveLength(2);
    expect(await sharp(first.slides[0]).metadata()).toMatchObject({ width: 1920, height: 1080 });
    expect(first.problems).toEqual({});
    expect(names(await build())).toEqual(['project/slides/week.html']);
    expect((await cmdRun('render')).look_different).toEqual([]);
    done(81);
    await build();
    expect((await cmdRun('render')).look_different).toEqual(['week']);
  });

  it('draws a deck made by hand, in its order, and names what the slide app will drop and what did not load', async () => {
    const project = path.join(sim, 'hand-made');
    put(path.join(project, 'deck.json'), JSON.stringify({ order: ['b', 'a'] }));
    put(path.join(project, 'deck.css'), 'p { font-size: 30px; margin: 0 } .big { font-size: 60px }');
    put(path.join(project, 'slides/a.html'), '<section id="a"><p>Total <span class="big">80</span> and <b>bold</b></p></section>');
    put(path.join(project, 'slides/b.html'), '<section id="b"><p style="margin-top:1070px">Low</p><img src="/_blob/pic" alt="Map"><img src="/_blob/gone" alt="Chart"></section>');
    const pictures = path.join(sim, 'pics');
    put(path.join(pictures, 'pic.png'), await sharp({ create: { width: 20, height: 10, channels: 3, background: '#000' } }).png().toBuffer());
    const go = () => cli(['render', '--project', project, '--pictures', pictures]);
    const r = await go();
    expect(r.slides.map((f: string) => path.basename(f))).toEqual(['b.png', 'a.png']);
    expect(r.problems.a).toEqual(['the slide app drops the size, padding or background of: 80']);
    expect(r.problems.b).toEqual(expect.arrayContaining(['does not fit: Low', 'picture did not load: Chart']));
    expect(r.problems.b).not.toContain('picture did not load: Map');
    // A style meant for one slide that reaches another: only the stylesheet changed.
    put(path.join(project, 'deck.css'), 'p { font-size: 26px; margin: 0 }');
    expect((await go()).look_different).toEqual(['b', 'a']);
  });
});
