import { describe, expect, it } from 'vitest';

import {
  assertRealStepNamesActors,
  assertShotsOk,
  buildShot,
  canopyStillCommand,
  defaultForbidText,
  frameTakenAt,
  screenLabel,
  withProgram,
} from '../../lib/simulation-shots.js';

const NOW = '2026-12-10T13:25:00.000Z';

describe('withProgram', () => {
  // 10 Dec 2026: a saved run without program_id captured "Please select an opportunity…" as a step.
  it('adds program_id to a Labs workflow run URL', () => {
    expect(withProgram('https://labs.connect.dimagi.com/labs/workflow/31576/run/?run_id=31580', 380))
      .toBe('https://labs.connect.dimagi.com/labs/workflow/31576/run/?run_id=31580&program_id=380');
  });
  it('leaves a URL that already names a program or opportunity', () => {
    const u = 'https://labs.connect.dimagi.com/labs/workflow/1/run/?run_id=2&opportunity_id=3';
    expect(withProgram(u, 380)).toBe(u);
  });
  it('leaves non-workflow URLs and plans without a program', () => {
    expect(withProgram('https://connect.dimagi.com/a/x/', 380)).toBe('https://connect.dimagi.com/a/x/');
    expect(withProgram('https://labs.connect.dimagi.com/labs/workflow/1/', undefined)).toBe('https://labs.connect.dimagi.com/labs/workflow/1/');
  });
});

describe('screenLabel', () => {
  it('labels a URL capture as a browser page captured now', () => {
    expect(screenLabel({ url: 'https://x' }, 'f', NOW)).toEqual({ shown_on: 'browser', captured_at: NOW });
  });
  it('requires shown_on and captured_on on a panel copied from a file', () => {
    expect(() => screenLabel({ phone_image: 'a.png' }, 'f', NOW)).toThrow(/shown_on/);
    expect(() => screenLabel({ phone_image: 'a.png', shown_on: 'browser' }, 'f', NOW)).toThrow(/captured_on/);
    expect(screenLabel({ phone_image: 'a.png', shown_on: 'browser', screen: 'Connect Web', signed_in_as: 'ACE Test 5', captured_on: '2026-12-10' }, 'f', NOW))
      .toEqual({ shown_on: 'browser', screen: 'Connect Web', signed_in_as: 'ACE Test 5', captured_at: '2026-12-10T00:00:00.000Z' });
  });
  it('refuses a made-up shown_on', () => {
    expect(() => screenLabel({ url: 'https://x', shown_on: 'phone' }, 'f', NOW)).toThrow(/device .* or browser/);
  });
});

describe('assertRealStepNamesActors', () => {
  it('needs signed_in_as or played_by on a step that ran for real', () => {
    expect(() => assertRealStepNamesActors({ ran_for_real: 'Ran for real', panels: [{}] }, 'f')).toThrow(/played_by/);
    expect(() => assertRealStepNamesActors({ ran_for_real: 'Ran for real', panels: [{ played_by: 'ACE played the worker' }] }, 'f')).not.toThrow();
    expect(() => assertRealStepNamesActors({ panels: [{}] }, 'f')).not.toThrow();
  });
});

describe('buildShot', () => {
  it('adds the host empty states to forbid_text and keeps the panel’s own', () => {
    const s = buildShot('f / report', { url: 'https://labs.connect.dimagi.com/labs/workflow/1/run/?run_id=2', forbid_text: ['Oops'], phone: true },
      '/o/report.png', '/o/report.phone.png', '~/.ace/labs-session.json');
    expect(s.forbid_text).toContain('Please select an opportunity from the labs context');
    expect(s.forbid_text).toContain('Oops');
    expect(s.phone_out).toBe('/o/report.phone.png');
    expect(s.storage_state).not.toMatch(/^~/);
    expect(s.viewport).toEqual({ width: 1280, height: 800 });
  });
  it('has no empty states for an unknown host', () => {
    expect(defaultForbidText('https://example.org/')).toEqual([]);
  });
});

describe('assertShotsOk', () => {
  it('names every refused shot', () => {
    expect(() => assertShotsOk({ ok: false, shots: [
      { id: 'a', ok: true, url: 'u' },
      { id: 'b', ok: false, url: 'u2', landed_url: 'u3', error: { kind: 'forbidden_text', message: 'Please select an opportunity' } },
    ] })).toThrow(/b: forbidden_text/);
    expect(assertShotsOk({ ok: true, shots: [{ id: 'a', ok: true, url: 'u' }] })).toHaveLength(1);
  });
});

describe('canopyStillCommand', () => {
  it('runs still from the installed canopy runtime and checks it is there', () => {
    const c = canopyStillCommand('/s/shots.json', '/s/report.json');
    expect(c).toContain('canopy-runtime.sh');
    expect(c).toContain('scripts/walkthrough/still.py');
    expect(c).toContain('python -m scripts.walkthrough.still --shots "/s/shots.json" --report "/s/report.json"');
  });
});

describe('defaultForbidText on a Labs saved run', () => {
  it('forbids the 200-status "not found" sentences for the workflow and run it names', () => {
    const f = defaultForbidText('https://labs.connect.dimagi.com/labs/workflow/31632/run/?run_id=31634&program_id=380');
    expect(f).toContain('Workflow definition 31632 not found');
    expect(f).toContain('Workflow run 31634 not found');
    expect(defaultForbidText('https://connect.dimagi.com/a/x/')).not.toContain('Workflow run 31634 not found');
  });
});

describe('frameTakenAt', () => {
  it('is the latest screen capture, not the rebuild time', () => {
    expect(frameTakenAt(['2026-12-10T00:00:00.000Z', '2026-12-09T00:00:00.000Z'], '2026-12-14T12:00:00.000Z')).toBe('2026-12-10T00:00:00.000Z');
    expect(frameTakenAt([undefined, 'x'], '2026-12-14T12:00:00.000Z')).toBe('2026-12-14T12:00:00.000Z');
  });
});
