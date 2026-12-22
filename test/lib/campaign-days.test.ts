import { describe, expect, it } from 'vitest';

import { coverageByDay, dayState, matchVisits, partnerDays, type Partner } from '../../lib/campaign-days.js';
import { assertSimState } from '../../lib/simulation-state.js';

const v = (date: string, lon: number, child: string, status = 'approved') => ({ date, status, lat: 3, lon, child });
const partner = (): Partner => ({
  label: 'Baidoa partner',
  areas: [
    { key: '1:A', lat: 3, lon: 43, expected: 2 },
    { key: '1:B', lat: 3, lon: 43.0005, expected: 2 },
    { key: '1:C', lat: 3, lon: 43.001, expected: 1 },
  ],
  visits: [v('2026-12-05', 43, 'a'), v('2026-12-05', 43.0001, 'b'), v('2026-12-06', 43, 'c', 'rejected'), v('2026-12-06', 43.0005, 'd'), v('2026-12-06', 44, 'e')],
  stock: {
    '2026-12-05': { issued: 5, used: 2, left: 3, none: 0 },
    '2026-12-06': { issued: 5, used: 5, left: 0, none: 1 },
  },
});
const text = { kicker: 'Sim', footer: 'Simulated.', supply: 'Co-packs' };

describe('campaign days', () => {
  it('matches a visit to its nearest work area, and says when it is outside the plan', () => {
    const p = partner();
    expect(matchVisits(p.areas, p.visits)).toEqual(['1:A', '1:A', '1:A', '1:B', null]);
  });
  it('counts a planned visit once: extra visits in an area do not raise coverage', () => {
    const { days, areas, outside } = partnerDays(partner(), ['2026-12-05', '2026-12-06']);
    expect(days['2026-12-05']).toEqual({ children: 2, rejected: 0, met: 2, planned: 5 });
    expect(days['2026-12-06']).toEqual({ children: 5, rejected: 1, met: 3, planned: 5 });
    expect(areas).toEqual({ '1:A': 'covered', '1:B': 'partly', '1:C': 'not_reached' });
    expect(outside).toBe(1);
  });
  it('gives the map each day as it stood that day, and starts at the first visit', () => {
    const days = coverageByDay([partner()], ['2026-12-04', '2026-12-05', '2026-12-06']);
    expect(Object.keys(days)).toEqual(['2026-12-05', '2026-12-06']);
    expect(days['2026-12-05']).toEqual({ '1:A': 'covered' }); // the rest are not started, not missed
    expect(days['2026-12-06']).toEqual(partnerDays(partner(), ['2026-12-05', '2026-12-06']).areas);
  });
  it('writes a report the freeze accepts, showing only what was known that day', () => {
    const s = assertSimState(dayState([partner()], '2026-12-05', ['2026-12-05'], { heading: 'Start', body: 'First visits.' }, text));
    expect(s.heading).toBe('5 Dec: Start');
    expect(s.tiles!.map((t) => t.value)).toEqual(['2', '40%', '3', 0]);
    const end = assertSimState(dayState([partner()], '2026-12-06', ['2026-12-05', '2026-12-06'], { heading: 'End', body: 'Done.' }, text));
    expect(end.tiles!.map((t) => t.value)).toEqual(['5', '60%', '0', 1]);
    expect(end.sections.some((x) => x.kind === 'charts')).toBe(true);
  });
  it('refuses a day with no stock reading, and works with no supplies at all', () => {
    const p = { ...partner(), stock: {} };
    expect(() => dayState([p], '2026-12-05', ['2026-12-05'], { heading: 'x', body: 'y' }, text)).toThrow(/no stock reading/);
    const s = dayState([p], '2026-12-04', [], { heading: 'x', body: 'y' }, { kicker: 'k', footer: 'f' });
    expect(s.tiles!.map((t) => t.value)).toEqual(['0', '0%']);
  });
});
