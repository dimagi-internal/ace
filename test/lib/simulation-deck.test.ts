import fs from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';
import { parse as parseYaml } from 'yaml';

import {
  audienceGaps, borrowSlides, checkPlan, deckJson, evalToken, lockSlide, mergeOrder, renderSlide, slideStatus, typedIn, unbackedFigures, wordsChanged,
  type DeckLock, type DeckPlan, type SlidePlan, type Step,
} from '../../lib/simulation-deck.js';

const step = (over: Record<string, unknown> = {}, data: Record<string, unknown> = {}, index = 13): Step => ({
  dir: '11-week-1',
  index,
  frame: { as_of: 'Day 20', label: 'Week 1 review', summary: '77 of 93 interviews are done.', numbers: [], panels: [{ snapshot: { url: 'https://labs/run/?run_id=1&program_id=2' } }], ...over },
  data: { done: 77, share: 0.865, people: [{ who: 'a', n: 4, agree: 2 }], ...data },
});
const steps = (s = step()) => new Map([[s.dir, s]]);
const slide = (over: Partial<SlidePlan> = {}): SlidePlan => ({
  id: 'week-1', layout: 'blocks', steps: ['11-week-1'], title: 'Done: **{{done}}**', notes: 'Say it.', blocks: [{ h: 'Share', text: '{{share|pct}} answered' }], ...over,
});
const plan = (...slides: SlidePlan[]): DeckPlan => ({ title: 'T', viewer: 'https://ace/sim', sections: {}, slides });
const html = (s: SlidePlan, m = steps()) => renderSlide(plan(s), s, m, () => ({ src: '/_blob/x', width: 100, height: 50 }));
const locked = (s: SlidePlan, m = steps()): DeckLock => ({
  created_at: '2026-12-24T00:00:00Z', order: [s.id], pictures: {},
  slides: { [s.id]: lockSlide(s, html(s, m), m) },
});

describe('figures come from the steps', () => {
  it('reads a path, a named row, a difference and a format', () => {
    const s = slide();
    expect(evalToken('done', s, steps())).toBe('77');
    expect(evalToken('share | pct', s, steps())).toBe('87%');
    expect(evalToken('people[who=a].n - people[who=a].agree', s, steps())).toBe('2');
    expect(evalToken('@11-week-1 frame.as_of', s, steps())).toBe('Day 20');
    expect(evalToken('steps', s, steps())).toBe('1');
  });

  it('refuses a figure that is not there rather than leaving a blank on a slide', () => {
    expect(() => evalToken('gone', slide(), steps())).toThrow(/nothing at gone/);
    expect(() => evalToken('people[who=b].n', slide(), steps())).toThrow(/nothing at/);
    expect(() => evalToken('people', slide(), steps())).toThrow(/a group/);
  });

  it('refuses a figure from a step the slide does not name: nothing would mark it stale', () => {
    expect(() => evalToken('@12-close done', slide(), steps())).toThrow(/not in the slide's steps/);
  });

  it('names typed figures that no step says', () => {
    const s = slide({ title: '77 done, 41 to go', notes: 'By day 20.' });
    expect(unbackedFigures(s, steps())).toEqual(['41']);
    expect(unbackedFigures({ ...s, typed_ok: ['41'] }, steps())).toEqual([]);
  });
});

describe('where a slide\'s figures came from', () => {
  const from = (figures_from?: string) => steps({ ...step({ panels: [{ surface: 'report', figures_from }] }), data_from: { done: 'report', share: 'report' } });
  const product = { name: 'Monitor', in: 'Labs', does: 'Counts.', so: 'Shows gaps.' };

  it('passes the product\'s own data, and lists a screen that does not say', () => {
    expect(typedIn(slide({ product }), from('product_run'))).toEqual({ typed: [], not_recorded: [], passed_off: false });
    expect(typedIn(slide({ product }), from())).toEqual({ typed: [], not_recorded: ['{{done}}', '{{share|pct}}'], passed_off: false });
  });

  it('finds a typed-in picture, figure or number on a slide that presents the product', () => {
    const pictures = [{ image: '11-week-1/report.png', alt: 'x' }];
    expect(typedIn(slide({ product, pictures }), from('typed'))).toMatchObject({ typed: ['11-week-1/report.png', '{{done}}', '{{share|pct}}'], passed_off: true });
    expect(typedIn(slide({ chip: { kind: 'real', t: 'Ran for real' } }), from('typed')).passed_off).toBe(true);
    expect(typedIn(slide({ product, title: '412 done' }), from('product'))).toMatchObject({ typed: ['412'], passed_off: true });
  });

  it('lets it stand when the slide says so, or presents no product; a number somebody vouched for stays listed', () => {
    expect(typedIn(slide({ product, typed_in: 'The share was typed in.' }), from('typed'))).toMatchObject({ typed: ['{{done}}', '{{share|pct}}'], passed_off: false });
    expect(typedIn(slide(), from('typed')).passed_off).toBe(false);
    expect(typedIn(slide({ product, title: '412 done', typed_ok: ['412'] }), from('product'))).toMatchObject({ typed: ['412'], passed_off: false });
  });
});

describe('a deck for each audience', () => {
  it('takes a slide from the first deck and changes only what the second one says', () => {
    const second = borrowSlides({ ...plan(), slides: [{ use: 'week-1', title: 'For you' }] } as unknown as DeckPlan, plan({ ...slide(), by_hand: true }));
    expect(second.slides).toEqual([{ ...slide(), title: 'For you' }]);
    expect(() => borrowSlides({ ...plan(), slides: [{ use: 'gone' }] } as unknown as DeckPlan, plan(slide()))).toThrow(/use: gone/);
  });

  it('says what the audience will look for and not find, and when the explanation comes late', () => {
    const p = { ...plan(...['a', 'b', 'c', 'd'].map((id) => slide({ id }))), audience: ['funder', 'ministry'] };
    p.slides[3].answers = ['what', 'proof', 'limits', 'role'];
    p.slides[0].answers = ['why'];
    expect(audienceGaps(p)).toEqual([
      'ministry: no slide says what is still to agree (answers: agree)',
      'what was simulated comes on slide 4: put it in the first three',
      'why it matters comes before what was simulated: explain first',
    ]);
    p.slides[0].answers = ['what'];
    p.slides[3].answers = ['why', 'proof', 'limits', 'agree', 'role'];
    expect(audienceGaps(p)).toEqual([]);
    expect(audienceGaps(plan(slide()))[0]).toMatch(/no audience named/);
    expect(checkPlan({ ...plan(slide()), audience: 'public' }).violations[0]).toMatch(/audience public/);
  });

  it('lets a slide of outside facts name its source instead of a step', () => {
    const s = slide({ steps: undefined, title: '14% covered', blocks: [], outside: { source: 'https://data', checked: '2026-12-25' } });
    expect(checkPlan(plan(s)).violations).toEqual([]);
    expect(unbackedFigures(s, steps())).toEqual([]);
    expect(checkPlan(plan({ ...s, outside: { source: 'https://data', checked: '' } })).violations[0]).toMatch(/the day it was checked/);
  });
});

describe('a slide', () => {
  it('names its steps, links to them by number, and escapes what it is given', () => {
    const h = html(slide({ blocks: [{ text: 'a <b> & c' }], links: [{ label: 'Report', run: true }] }));
    expect(h).toContain('data-steps="11-week-1"');
    expect(h).toContain('href="https://ace/sim?frame=13">Step 14 ↗');
    expect(h).toContain('run_id=1&amp;program_id=2');
    expect(h).toContain('a &lt;b&gt; &amp; c');
    expect(h).toContain('Done: <b>77</b>');
  });

  it('must name a step and have notes', () => {
    expect(checkPlan(plan(slide({ steps: [], notes: '' }))).violations).toEqual([
      'week-1: no speaker notes', 'week-1: names no step, so nothing would say when it goes out of date',
    ]);
  });

  it('passes the plan of a published deck, and catches the comma that was really left unquoted in it', () => {
    const real = fs.readFileSync(path.join(__dirname, '../fixtures/simulation-deck/rutf-deck.yaml'), 'utf8');
    expect(checkPlan(parseYaml(real)).violations).toEqual([]);
    const cut = real.replace('"One plan for the whole study, unlocked week by week"', 'One plan for the whole study, unlocked week by week');
    expect(cut).not.toBe(real);
    expect(checkPlan(parseYaml(cut)).violations).toEqual(['"unlocked week by week" has no value: put quotes round text that holds a comma']);
  });

  it('catches text cut at an unquoted comma', () => {
    const p = { ...plan(slide()), sections: parseYaml('a: { description: One plan, unlocked weekly, start: week-1 }') };
    expect(checkPlan(p).violations).toEqual(['"unlocked weekly" has no value: put quotes round text that holds a comma']);
  });

  const product = { name: 'Fieldwork monitor', in: 'Labs', does: 'Compares enumerators.', so: 'Bad data shows early.' };
  const shown = (over: Partial<SlidePlan> = {}) => slide({ layout: 'picture', blocks: undefined, stage: 'Interview', product, pictures: [{ image: '11-week-1/a.png', alt: 'A' }], ...over });
  const journey = (s: SlidePlan) => ({ ...plan(s), journey: ['Design', 'Interview', 'Report'] });

  it('will not show a screen without saying which feature it is and what that does for the outcome', () => {
    expect(checkPlan(journey(shown())).violations).toEqual([]);
    expect(checkPlan(journey(shown({ product: undefined }))).violations[0]).toMatch(/shows a screen without its `product`/);
    expect(checkPlan(journey(shown({ product: { ...product, so: '' } }))).violations).toEqual(['week-1: `product` needs name, in, does and so']);
    expect(checkPlan(journey(shown({ stage: 'Lunch' }))).violations).toEqual(["week-1: Lunch is not one of the journey's stages"]);
    // The published deck, as it was when a reader could not tell what was on the screens.
    const real = parseYaml(fs.readFileSync(path.join(__dirname, '../fixtures/simulation-deck/rutf-deck.yaml'), 'utf8')) as DeckPlan;
    const pictures = real.slides.filter((s) => s.layout === 'picture');
    pictures.forEach((s) => { delete s.product; });
    expect(checkPlan(real).violations).toHaveLength(pictures.length);
  });

  it('marks the stage, and outlines the part of the page the picture is cut from', () => {
    const page = { image: '11-week-1/p.png', crop: [0, 1000, 848, 400] as [number, number, number, number], box: [100, 1100, 200, 50] as [number, number, number, number], alt: 'The page' };
    const draw = (p: typeof page) => { const s = shown({ product: { ...product, page: p } }); return renderSlide(journey(s), s, steps(), () => ({ src: '/_blob/x', width: 848, height: 400 })); };
    expect(draw(page)).toContain('<p class="js past">Design</p><p class="js on">Interview</p><p class="js">Report</p>');
    expect(draw(page)).toContain('left:50px; top:50px; width:100px; height:25px;');
    expect(() => draw({ ...page, box: [100, 900, 200, 50] })).toThrow(/outside the page picture/);
  });

  it('gives a step range low to high whatever order the slide lists them', () => {
    const m = new Map([3, 0, 2, 1].map((i) => [`s${i}`, { ...step({}, {}, i), dir: `s${i}` }]));
    expect(html(slide({ steps: ['s3', 's0', 's2', 's1'] }), m)).toContain('Steps 1 to 4');
  });
});

describe('which side moved', () => {
  const s = slide();

  it('says current, then simulation when a figure in the step moves', () => {
    expect(slideStatus(s, html(s), steps(), locked(s)).state).toBe('current');
    const m = steps(step({ summary: '80 of 93 interviews are done.' }, { done: 80 }));
    expect(slideStatus(s, html(s, m), m, locked(s))).toMatchObject({ state: 'simulation', steps_changed: ['11-week-1'] });
  });

  it('names a figure that moved in a step\'s data although the step tells the same story', () => {
    const m = steps(step({}, { done: 80 }));
    expect(slideStatus(s, html(s, m), m, locked(s))).toMatchObject({ state: 'simulation', steps_changed: [], figures_changed: [{ figure: 'done', was: '77', now: '80' }] });
  });

  it('puts a recaptured picture down to the simulation, not to the plan', () => {
    expect(slideStatus(s, html(s).replace('Share', 'Share '), steps(), locked(s))).toMatchObject({ state: 'simulation', figures_changed: [] });
  });

  it('does not let a slide kept by hand go stale unseen', () => {
    const kept = { ...s, by_hand: true };
    const m = steps(step({}, { done: 80 }));
    expect(slideStatus(kept, html(s), m, locked(s))).toMatchObject({ state: 'wording', figures_changed: [{ figure: 'done' }] });
  });

  it('does not call a figure the plan has just started to use a change in the simulation', () => {
    const t = { ...s, title: 'Share **{{share}}**' };
    expect(slideStatus(t, html(t), steps(), locked(s)).state).toBe('plan');
  });

  it('asks for the wording to be read when the step tells a new story but no figure on the slide moved', () => {
    const m = steps(step({ summary: 'The first back checks found nothing.' }));
    expect(slideStatus(s, html(s, m), m, locked(s)).state).toBe('wording');
  });

  it('says plan when only the slide was rewritten here', () => {
    const t = { ...s, title: 'Another title' };
    expect(slideStatus(t, html(t), steps(), locked(s)).state).toBe('plan');
  });

  it('sees a person\'s edit in the deck, with the words, and calls it a conflict if the step moved too', () => {
    const live = { html: html(s).replace('Share', 'Response'), published: html(s) };
    expect(slideStatus(s, html(s), steps(), locked(s), live)).toMatchObject({ state: 'edited', edit: { removed: ['Share'], added: ['Response'] } });
    const m = steps(step({}, { done: 80 }));
    expect(slideStatus(s, html(s, m), m, locked(s), live).state).toBe('conflict');
    expect(wordsChanged('<p>a</p><p>b</p>', '<p>a</p><p>c</p>')).toEqual({ removed: ['b'], added: ['c'] });
  });
});

describe('deck.json', () => {
  it('uses the plan\'s order until a person changes it, then keeps theirs', () => {
    expect(mergeOrder(['a', 'c', 'b'], ['a', 'b'], ['a', 'b'])).toEqual(['a', 'c', 'b']);
    // They moved b first, added x and deleted d; we add c after a and drop e.
    expect(mergeOrder(['a', 'c', 'b', 'd'], ['a', 'b', 'd', 'e'], ['b', 'x', 'a', 'e'])).toEqual(['b', 'x', 'a', 'c']);
  });

  it('keeps what the app or a person wrote into it', () => {
    const j = deckJson(plan(slide()), { ...locked(slide()) }, { v: 5, order: ['week-1', 'x'], theme: 'theirs' });
    expect(j).toMatchObject({ theme: 'theirs', order: ['week-1', 'x'], cover: 'week-1' });
  });
});
