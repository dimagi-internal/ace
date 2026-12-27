import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { checkFolder } from '../../lib/simulation-folder.js';

/** A simulation folder as the capture leaves it. */
function folder(figures_from: string, captured = true): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'simfolder-'));
  fs.mkdirSync(path.join(dir, 'frames/01-a'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'simulation.yaml'), 'frames: [{ dir: 01-a }]');
  if (captured) fs.writeFileSync(path.join(dir, 'frames/01-a/frame.yaml'), `as_of: Day 1\nlabel: A\npanels: [{ surface: report, shown_on: browser, captured_at: x, figures_from: ${figures_from} }]`);
  fs.writeFileSync(path.join(dir, 'frames/01-a/report.png'), 'png');
  return dir;
}

describe('checkFolder', () => {
  it('passes a clean folder', () => {
    const r = checkFolder(folder('product_run'));
    expect(r.ok).toBe(true);
    expect(r.warnings).toEqual([]);
  });
  it('refuses a step never captured, and typed-in figures shown as the product\'s', () => {
    const uncaptured = checkFolder(folder('product_run', false));
    expect(uncaptured.ok).toBe(false);
    expect(uncaptured.errors).toEqual(['01-a: not captured yet']);
    const typed = checkFolder(folder('typed'));
    expect(typed.ok).toBe(false);
    expect(typed.errors[0]).toMatch(/its figures were typed in/);
  });
  it('refuses two steps of a real simulation that never said where their screens were captured', () => {
    const fixture = path.join(__dirname, '../fixtures/simulation-check/level3-coaching-2rounds');
    const names = fs.readdirSync(fixture).filter((n) => n.endsWith('.frame.yaml')).map((n) => n.replace('.frame.yaml', ''));
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'simfolder-'));
    fs.writeFileSync(path.join(dir, 'simulation.yaml'), JSON.stringify({ frames: names.map((d) => ({ dir: d })) }));
    for (const n of names) {
      fs.mkdirSync(path.join(dir, 'frames', n), { recursive: true });
      fs.copyFileSync(path.join(fixture, `${n}.frame.yaml`), path.join(dir, 'frames', n, 'frame.yaml'));
    }
    const r = checkFolder(dir);
    expect(r.ok).toBe(false);
    expect(r.errors.join()).toMatch(/does not say shown_on/);
  });
});
