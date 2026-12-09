import { describe, expect, it } from 'vitest';

import { assertProvenance, fillTemplate, simDate, simDay } from '../../lib/simulation-time.js';
import { mimeFor } from '../../scripts/simulation-upload.js';

describe('simulation time', () => {
  it('parses simulated labels the way ace-web does', () => {
    expect(simDay('W0 D1')).toBe(1);
    expect(simDay('W2 D5')).toBe(19);
    expect(simDay('Week 3')).toBe(21);
    expect(simDay('2026-11-02')).toBeNull();
  });

  it('maps a simulated time onto the anchor calendar', () => {
    expect(simDate('W0 D1', '2026-11-02')).toBe('2026-11-02');
    expect(simDate('W2 D1', '2026-11-02')).toBe('2026-11-16');
    expect(simDate('W4 D5', '2026-11-02')).toBe('2026-12-04');
    expect(() => simDate('soon', '2026-11-02')).toThrow(/simulated time/);
  });

  it('fills URL templates and refuses a missing value', () => {
    expect(fillTemplate('/plan/{plan}/monitor/?as_of={date}', { plan: 7, date: '2026-11-16' })).toBe(
      '/plan/7/monitor/?as_of=2026-11-16',
    );
    expect(() => fillTemplate('/x/{nope}', {})).toThrow(/nope/);
  });

  it('never defaults a provenance label', () => {
    expect(assertProvenance('simulated', 'p')).toBe('simulated');
    expect(() => assertProvenance(undefined, 'frame 01 / monitor')).toThrow(/frame 01/);
    expect(() => assertProvenance('real-ish', 'p')).toThrow();
  });

  it('uploads YAML as text, never as a Google Doc', () => {
    expect(mimeFor('frame.yaml')).toBe('text/yaml');
    expect(mimeFor('monitor.phone.png')).toBe('image/png');
    expect(mimeFor('notes.txt')).toBeNull();
  });
});

describe('simulated time as a plain day', () => {
  it('reads "Day N" as day N', async () => {
    const { simDay, simDate } = await import('../../lib/simulation-time.js');
    expect(simDay('Day 8')).toBe(8);
    expect(simDay('day 33')).toBe(33);
    expect(simDate('Day 1', '2026-11-06')).toBe('2026-11-06');
    expect(simDate('Day 33', '2026-11-06')).toBe('2026-12-08');
  });
});
