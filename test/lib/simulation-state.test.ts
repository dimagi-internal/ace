import fs from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { assertSimState, savedRunUrl } from '../../lib/simulation-state.js';
import { createArgs, TEMPLATE } from '../../scripts/simulation-freeze.js';

const OK = {
  heading: 'Day 34: Code Round 1',
  tiles: [{ label: 'Connect Workers', value: 240 }],
  sections: [
    { kind: 'text', title: 'What happened', body: ['Wave A was asked.'] },
    { kind: 'charts', x: ['28 Sep', '5 Oct'], charts: [{ title: 'Scale photo', y: { min: 0, max: 100, unit: '%' },
      series: [{ name: 'Wave A', values: [51, 60], tone: 'a' }, { name: 'Goal', values: [90, 90], tone: 'good', style: 'dotted' }] }] },
    { kind: 'table', title: 'Round 1', columns: ['Measure', 'Value'], rows: [['Workers asked', 56]], align: ['left', 'right'] },
  ],
};

describe('assertSimState', () => {
  it('accepts a well-formed step', () => {
    expect(assertSimState(OK).heading).toBe('Day 34: Code Round 1');
  });
  it('refuses a chart series that does not match the x axis', () => {
    const bad = structuredClone(OK);
    (bad.sections[1] as any).charts[0].series[0].values = [1];
    expect(() => assertSimState(bad)).toThrow(/1 values for 2 x labels/);
  });
  it('refuses a table row of the wrong width and an unknown section', () => {
    const bad = structuredClone(OK);
    (bad.sections[2] as any).rows = [['only one']];
    expect(() => assertSimState(bad)).toThrow(/1 cells for 2 columns/);
    expect(() => assertSimState({ heading: 'x', sections: [{ kind: 'map' }] })).toThrow(/unknown kind/);
  });
  it('needs a heading', () => {
    expect(() => assertSimState({ sections: [] })).toThrow(/heading/);
  });
});

describe('the generic simulation report', () => {
  it('reads the step from run state `sim`, and its empty state is one the capture refuses', () => {
    const src = fs.readFileSync(TEMPLATE, 'utf8');
    expect(src).toContain('view.state.sim');
    expect(src).toContain('This run has no simulation state yet');
    for (const kind of ['text', 'tiles', 'charts', 'table', 'tables']) expect(src).toContain(`s.kind === '${kind}'`);
    // Inline styles only: Labs drops Tailwind utilities it does not use itself (ace#1662).
    expect(src).not.toMatch(/className=/);
    expect(src).toContain('window.LabsReport');
  });
  it('is created program-owned, completable from state, with an opportunity', () => {
    const a = createArgs(380, 2560, 'L3 sim', 'code');
    expect(a).toMatchObject({ program_id: 380, opportunity_ids: [2560], snapshot_inputs: { state_keys: ['sim'] } });
  });
  it('links a saved run with the program it needs', () => {
    expect(savedRunUrl(31576, 31580, 380)).toBe('https://labs.connect.dimagi.com/labs/workflow/31576/run/?run_id=31580&program_id=380');
  });
  it('the template file sits where the script looks', () => {
    expect(fs.existsSync(path.resolve(TEMPLATE))).toBe(true);
  });
});
