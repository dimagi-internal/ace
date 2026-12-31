import { afterAll, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

/**
 * On a cloud machine a clone's node_modules is a link to a shared, read-only folder. Vite's default
 * config loader writes `node_modules/.vite-temp` first, so every test command died with a "Startup
 * Error" before any test. Here a plain file sits where that folder would go, so any loader that
 * writes there fails, on every machine.
 */
const ROOT = path.resolve(import.meta.dirname, '../..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ace-read-only-'));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const commands = Object.keys(pkg.scripts).filter((k) => /(^|\s)vitest\b/.test(pkg.scripts[k]) && k !== 'test:watch');

it('every test command starts when node_modules cannot be written to', () => {
  for (const f of fs.readdirSync(ROOT).filter((f) => /^vitest.*\.config\.ts$/.test(f) || f === 'package.json')) {
    fs.copyFileSync(path.join(ROOT, f), path.join(dir, f));
  }
  fs.mkdirSync(path.join(dir, 'test'));
  const mods = path.join(dir, 'node_modules');
  fs.mkdirSync(mods);
  const real = fs.realpathSync(path.join(ROOT, 'node_modules'));
  for (const m of fs.readdirSync(real).filter((m) => !m.startsWith('.vite'))) fs.symlinkSync(path.join(real, m), path.join(mods, m), 'junction');
  fs.writeFileSync(path.join(mods, '.vite-temp'), '');

  expect(commands).toContain('test');
  for (const c of commands) {
    const [, args] = pkg.scripts[c].split(/\bvitest\b(?=\s|$)/);
    const r = spawnSync(process.execPath, [path.join(real, 'vitest/vitest.mjs'), ...args.trim().split(/\s+/), '--passWithNoTests'],
      { cwd: dir, encoding: 'utf8', env: { ...process.env, VITEST: undefined } });
    expect(r.status, `npm run ${c}\n${r.stdout}${r.stderr}`).toBe(0);
  }
});
