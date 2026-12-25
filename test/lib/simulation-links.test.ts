import { describe, expect, it } from 'vitest';

import { classifyLanding, otherProgramme, parseLinks, parseSnapshot, slideLinks, storageFor } from '../../lib/simulation-links.js';

describe('simulation links', () => {
  it('needs a label, an https url and a provenance on every link', () => {
    const ok = parseLinks([{ label: 'Opportunity 2554', url: 'https://connect.dimagi.com/a/x/opportunity/2554/', provenance: 'real' }], 'f');
    expect(ok[0].provenance).toBe('real');
    expect(() => parseLinks([{ label: 'x', url: 'https://a.b/' }], 'f')).toThrow(/provenance/);
    expect(() => parseLinks([{ label: 'x', url: 'http://a.b/', provenance: 'real' }], 'f')).toThrow(/https/);
    expect(() => parseLinks([{ url: 'https://a.b/', provenance: 'real' }], 'f')).toThrow(/label/);
  });

  it('the registry needs a group on every link', () => {
    expect(() => parseLinks([{ label: 'x', url: 'https://a.b/', provenance: 'real' }], 'sim', { group: true })).toThrow(/group/);
  });

  it('the only snapshot is a Labs workflow saved run', () => {
    const snap = parseSnapshot({ url: 'https://labs.connect.dimagi.com/labs/workflow/8800/run/?run_id=91' }, 'p');
    expect(snap).toEqual({ url: 'https://labs.connect.dimagi.com/labs/workflow/8800/run/?run_id=91', kind: 'workflow_run', label: 'Labs saved run 91' });
    expect(() => parseSnapshot({ url: 'https://labs.connect.dimagi.com/microplans/program/1/plan/2/followup/monitor/?as_of=2026-11-20' }, 'p')).toThrow(/saved run/);
    expect(() => parseSnapshot({ kind: 'capture', url: 'https://x/' }, 'p')).toThrow(/workflow_run/);
    expect(parseSnapshot(undefined, 'p')).toBeUndefined();
  });

  it('classifies what opening a link showed', () => {
    expect(classifyLanding(200, 'https://labs.connect.dimagi.com/x/')).toBe('ok');
    expect(classifyLanding(200, 'https://connect.dimagi.com/accounts/login/?next=/a/')).toBe('login_required');
    expect(classifyLanding(404, 'https://x/')).toBe('not_found');
    expect(classifyLanding(500, 'https://x/')).toBe('http_500');
    expect(classifyLanding(null, 'https://x/')).toBe('error');
  });

  it('opens Connect and HQ with the Connect session, labs with the labs one', () => {
    expect(storageFor('https://labs.connect.dimagi.com/a')).toBe('labs');
    expect(storageFor('https://connect.dimagi.com/a/x/opportunity/2554/')).toBe('connect');
    expect(storageFor('https://www.commcarehq.org/a/x/apps/view/1/')).toBe('connect');
    expect(storageFor('https://github.com/x')).toBe('none');
  });

  it('reads each link in a slide once, as a browser would open it', () => {
    const a = '<a href="https://labs.connect.dimagi.com/labs/workflow/1/run/?run_id=2&amp;program_id=3">Report</a>';
    expect(slideLinks(`${a}<p data-href="x">${a}</p><a href="#next">n</a>`)).toEqual(['https://labs.connect.dimagi.com/labs/workflow/1/run/?run_id=2&program_id=3']);
  });

  it('names links left on an earlier programme, in the query or the path', () => {
    const labs = 'https://labs.connect.dimagi.com';
    const old = [`${labs}/supply/deliveries/?program_id=7`, `${labs}/microplans/program/7/plan/1/`];
    expect(otherProgramme([...old, `${labs}/supply/deliveries/?program_id=9`, `${labs}/labs/maps/x/`], 9)).toEqual(old);
    expect(otherProgramme(old)).toEqual([]);
  });
});
