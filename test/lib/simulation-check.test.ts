import { describe, expect, it } from 'vitest';

import { checkSimulation, type FrameFacts } from '../../lib/simulation-check.js';

const frame = (over: Partial<FrameFacts> = {}): FrameFacts => ({
  dir: '01-a', as_of: 'Day 1', label: 'A',
  panels: [{ surface: 'report', title: 'Labs report', shown_on: 'browser', captured_at: '2026-12-10T00:00:00Z', figures_from: 'product_run', links: [{ label: 'run', url: 'https://x', status: 'ok' }] }],
  files: ['report.png'], hashes: { 'report.png': 'h1' }, ...over,
});
const TODAY = new Date('2026-12-11T00:00:00Z');

describe('checkSimulation', () => {
  it('passes a clean simulation', () => {
    const r = checkSimulation({ calendar: { day1: '2026-09-28' } }, [frame(), frame({ dir: '02-b', as_of: 'Day 8', hashes: { 'report.png': 'h2' } })], TODAY);
    expect(r.ok).toBe(true);
    expect(r).toEqual({ ok: true, errors: [], warnings: [] });
  });
  it('refuses steps out of order or after today', () => {
    const r = checkSimulation({ calendar: { day1: '2026-12-01' } }, [frame({ as_of: 'Day 8' }), frame({ dir: '02-b', as_of: 'Day 5' }), frame({ dir: '03-c', as_of: 'Day 20' })], TODAY);
    expect(r.errors.join('\n')).toMatch(/02-b: Day 5 is before the step before it/);
    expect(r.errors.join('\n')).toMatch(/03-c: Day 20 is 2026-12-20, after today/);
  });
  it('allows two steps on the same day', () => {
    const r = checkSimulation({}, [frame({ as_of: 'Day 8' }), frame({ dir: '02-b', as_of: 'Day 8', hashes: { 'report.png': 'h2' } })], TODAY);
    expect(r.errors).toEqual([]);
  });
  it('refuses a browser capture captioned as a phone, and a screen without its label', () => {
    const r = checkSimulation({}, [frame({ panels: [
      { surface: 'phone', title: "Maryam's phone: the coaching chat", shown_on: 'browser', captured_at: 'x' },
      { surface: 'report', title: 'Report' },
    ], files: ['phone.phone.png', 'report.png'] })], TODAY);
    expect(r.errors.join('\n')).toMatch(/captioned as a phone/);
    expect(r.errors.join('\n')).toMatch(/report: does not say shown_on/);
    expect(r.errors.join('\n')).toMatch(/report: does not say when/);
  });
  it('refuses a real step that does not say who played whom', () => {
    const r = checkSimulation({}, [frame({ ran_for_real: 'Ran for real on 10 Dec' })], TODAY);
    expect(r.ok).toBe(false);
    expect(r.errors[0]).toMatch(/who played whom/);
  });
  it('refuses a wrong-page link and a repeated capture, and warns on an unchecked link', () => {
    const r = checkSimulation({}, [
      frame({ panels: [{ surface: 'report', shown_on: 'browser', captured_at: 'x', snapshot: { url: 'https://run', status: 'wrong_page' }, links: [{ label: 'live', url: 'https://y' }] }] }),
      frame({ dir: '02-b', as_of: 'Day 2' }),
    ], TODAY);
    expect(r.errors.join('\n')).toMatch(/saved run" is wrong_page/);
    expect(r.warnings.join('\n')).toMatch(/never checked/);
    expect(r.errors.join('\n')).toMatch(/02-b \/ report: report.png is the same picture as 01-a \/ report/);
  });
  it('refuses one picture under two surfaces, in one step or two, unless the panel says why it repeats', () => {
    const panel = (surface: string, over = {}) => ({ surface, shown_on: 'browser', captured_at: 'x', ...over });
    const two = (over = {}) => checkSimulation({}, [
      frame({ panels: [panel('report'), panel('map', over)], files: ['report.png', 'map.png'], hashes: { 'report.png': 'h1', 'map.png': 'h1' } }),
      frame({ dir: '02-b', as_of: 'Day 2', panels: [panel('phone', over)], files: ['phone.phone.png'], hashes: { 'phone.phone.png': 'h1' } }),
    ], TODAY).errors;
    expect(two()).toHaveLength(2);
    expect(two({ same_picture: 'nothing changed on this page between the two days' })).toEqual([]);
  });
  it("refuses a Labs link or screen of another programme than the simulation's own, unless it says why", () => {
    const url = 'https://labs.connect.dimagi.com/labs/workflow/5/run/?run_id=7&program_id=8';
    const l = { label: 'Report', url, status: 'ok' };
    const sim = (over = {}) => checkSimulation({ program_id: 9, links: [{ ...l, ...over }] }, [frame({
      manage_links: [{ ...l, ...over }],
      gallery: [{ title: 'Report', url, status: 'ok', ...over }],
      panels: [{ surface: 'report', shown_on: 'browser', captured_at: 'x', captured_url: url, snapshot: { url, status: 'ok', ...over }, ...over }],
    })], TODAY).errors;
    expect(sim()).toHaveLength(5);
    expect(sim()[0]).toMatch(/all links: "Report" is of another Labs programme than this simulation's \(9\)/);
    expect(sim({ other_programme: 'the real study this one is modelled on' })).toEqual([]);
    // Its own programme, a page that names none, and another product's programme numbers are fine.
    for (const u of [url.replace('=8', '=9'), 'https://labs.connect.dimagi.com/labs/maps/x/', 'https://connect.dimagi.com/a/x/program/8/']) {
      expect(checkSimulation({ program_id: 9, links: [{ ...l, url: u }] }, [frame()], TODAY).errors).toEqual([]);
    }
  });
  it('refuses a dead link wherever it is: the all-links list, a step\'s gallery, a management page', () => {
    const bad = { label: 'Day 7 report', url: 'https://run', status: 'wrong_page' };
    const r = checkSimulation({ links: [bad] }, [frame({ manage_links: [bad], gallery: [{ title: 'Day 7 report', url: 'https://run', status: 'not_found' }] })], TODAY);
    expect(r.errors).toEqual([
      'all links: "Day 7 report" is wrong_page (https://run)',
      '01-a: manage link "Day 7 report" is wrong_page (https://run)',
      '01-a: gallery page "Day 7 report" is not_found (https://run)',
    ]);
  });
  it('refuses a link that answers with a server error', () => {
    expect(checkSimulation({ links: [{ label: 'a', url: 'https://a', status: 'http_500' }] }, [frame()], TODAY).ok).toBe(false);
  });
  it('warns on every kind of link that was never opened, and leaves a declared blocked one alone', () => {
    const l = { label: 'x', url: 'https://x' };
    const r = checkSimulation({ links: [l] }, [frame({ manage_links: [l, { ...l, blocked: 'needs an HQ login' }], gallery: [{ title: 'x', url: 'https://x' }] })], TODAY);
    expect(r.errors).toEqual([]);
    expect(r.warnings.filter((w) => /never checked/.test(w))).toHaveLength(3);
  });
  it('refuses a live page captured later for an early step than for a later one', () => {
    const page = (captured_at: string, over = {}) => ({ surface: 'report', shown_on: 'browser', captured_url: 'https://labs/page', captured_at, ...over });
    const two = (first: object, second: object) => checkSimulation({}, [
      frame({ panels: [first as never] }), frame({ dir: '02-b', as_of: 'Day 8', panels: [second as never], hashes: { 'report.png': 'h2' } }),
    ], TODAY).errors;
    const [early, late] = ['2026-12-10T08:00:00Z', '2026-12-10T12:00:00Z'];
    expect(two(page(late), page(early))).toEqual([expect.stringMatching(/^01-a \/ report: captured after 02-b \/ report.*later state/)]);
    expect(two(page(early), page(late))).toEqual([]);
    expect(two(page(late, { later_state: 'the map does not change after day 1' }), page(early))).toEqual([]);
    // One sitting, and a saved run, say nothing about the order.
    expect(two(page('2026-12-10T08:05:00Z'), page(early))).toEqual([]);
    const run = { captured_url: 'https://labs/page?run_id=1' };
    expect(two(page(late, run), page(early, run))).toEqual([]);
  });
  it('refuses typed-in figures shown as the product\'s, and lists the ones that stay', () => {
    const typed = (over = {}) => checkSimulation({}, [frame({ panels: [{ surface: 'report', shown_on: 'browser', captured_at: 'x', figures_from: 'typed', ...over }] })], TODAY);
    expect(typed().errors).toEqual([expect.stringMatching(/01-a \/ report: its figures were typed in, and a reader takes them for the product's/)]);
    const said = typed({ source: 'Example sheet. Its figures were typed in for this simulation.' });
    expect(said.errors).toEqual([]);
    expect(said.warnings).toEqual([expect.stringMatching(/still shows figures that were typed in/)]);
    expect(typed({ figures_from: 'mock' }).errors[0]).toMatch(/figures_from mock/);
    expect(typed({ figures_from: undefined }).warnings).toEqual([expect.stringMatching(/not recorded for 1 screen/)]);
  });
  it('refuses a missing capture file', () => {
    expect(checkSimulation({}, [frame({ files: [] })], TODAY).errors[0]).toMatch(/no capture file/);
  });
});

describe('checkSimulation on the real 10 Dec simulation (fixture)', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const { parse } = await import('yaml');
  const dir = path.join(__dirname, '..', 'fixtures', 'simulation-check', 'level3-coaching-2rounds');
  const load = (name: string): FrameFacts => {
    const doc = parse(fs.readFileSync(path.join(dir, `${name}.frame.yaml`), 'utf8'));
    const files = doc.panels.map((p: { surface: string; phone_only?: boolean }) => `${p.surface}.png`);
    return { dir: name, as_of: doc.as_of, label: doc.label, ran_for_real: doc.ran_for_real, panels: doc.panels,
      manage_links: doc.manage_links, files, hashes: {} };
  };
  it('refuses it: the real step does not say who played whom, and no screen says where it was captured', () => {
    const r = checkSimulation({}, [load('03-coach-wave-a'), load('05-code-round-1')], TODAY);
    expect(r.ok).toBe(false);
    expect(r.errors.join('\n')).toMatch(/03-coach-wave-a: ran for real but no screen says who played whom/);
    expect(r.errors.join('\n')).toMatch(/05-code-round-1 \/ report: does not say shown_on/);
  });
  it('passes once each screen is labelled as the new capture labels it', () => {
    const label = (f: FrameFacts): FrameFacts => ({ ...f, panels: f.panels.map((p) => ({ ...p,
      title: p.surface === 'phone' ? 'Connect Web: the coaching chat' : p.title,
      shown_on: 'browser', captured_at: '2026-12-10T18:00:00Z', signed_in_as: 'ACE Test 5 (test worker)',
      links: (p.links ?? []).map((l) => ({ ...l, status: 'ok' })),
      snapshot: p.snapshot ? { ...p.snapshot, status: 'ok' } : undefined })) });
    const r = checkSimulation({}, [label(load('03-coach-wave-a')), label(load('05-code-round-1'))], TODAY);
    expect(r.errors).toEqual([]);
    expect(r.ok).toBe(true);
  });
});
