import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { endDateWarnings, isoDate, parseClaimEndDates } from '../../../../mcp/connect/end-date-check.js';

describe('end-date-check', () => {
  it('reads the ways Connect prints a date', () => {
    expect(['2026-12-31', '12/31/2026', 'Dec. 31, 2026', 'Sept. 1, 2026', 'May 5, 2026'].map((d) => isoDate(d)))
      .toEqual(['2026-12-31', '2026-12-31', '2026-12-31', '2026-09-01', '2026-05-05']);
    expect(isoDate('None')).toBeNull();
  });

  it('says nothing when everything runs to the new date', () => {
    expect(endDateWarnings('2026-12-31', [{ name: 'A', end_date: '12/31/2026' }, { name: 'B' }], ['Jan. 5, 2027']))
      .toEqual([]);
  });

  it('reports a date it cannot read instead of passing it', () => {
    const out = endDateWarnings('2026-12-31', [{ name: 'A', end_date: 'soon' }], ['None']);
    expect(out).toHaveLength(2);
    expect(out.every((w) => /could not be read/.test(w))).toBe(true);
  });

  it('tells an empty workers page from some other page', () => {
    expect(parseClaimEndDates('<p>No Opportunity Claims yet.</p>')).toEqual([]);
    expect(() => parseClaimEndDates('<h1>Sign in</h1>')).toThrow(/no workers table/);
  });
});

describe('tools that make Connect message people say so', () => {
  const server = readFileSync(new URL('../../../../mcp/connect-server.ts', import.meta.url), 'utf8');
  it.each(['connect_create_opportunity', 'connect_send_llo_invite', 'connect_send_flw_invite'])('%s', (tool) => {
    const at = server.indexOf(`server.tool('${tool}',`);
    expect(at).toBeGreaterThan(0);
    expect(server.slice(at).split('\n')[1]).toMatch(/^\s*'\*\*(EMAILS|MESSAGES) REAL PEOPLE\.\*\*/);
  });
});
