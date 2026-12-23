// Three spellings that work on macOS/Linux and fail SILENTLY on Windows. Seen together on one
// Windows 11 machine (0.13.2634): the ace-web token was never minted, and /ace:doctor said
// "BROKEN ... plugin.json does not parse" about a valid file.
import { afterEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { canopyExe } from '../../lib/ace-canopy-pat.js';
import { isMain } from '../../lib/is-main.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SELF = 'test/scripts/windows-portability.test.ts';

const offenders = (pathspecs: string[], bad: RegExp): string[] =>
  execFileSync('git', ['ls-files', ...pathspecs], { cwd: ROOT, encoding: 'utf8' })
    .trim()
    .split('\n')
    .filter((f) => f !== SELF && fs.existsSync(path.join(ROOT, f)))
    .flatMap((f) =>
      fs
        .readFileSync(path.join(ROOT, f), 'utf8')
        .split('\n')
        .flatMap((line, i) => (bad.test(line) ? [`${f}:${i + 1}`] : [])),
    );

const tmp: string[] = [];
const mkdir = () => {
  const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ace win ')));
  tmp.push(d);
  return d;
};
const savedPath = process.env.PATH;
const savedBin = process.env.ACE_CANOPY_BIN;
afterEach(() => {
  process.env.PATH = savedPath;
  if (savedBin === undefined) delete process.env.ACE_CANOPY_BIN;
  else process.env.ACE_CANOPY_BIN = savedBin;
  for (const d of tmp.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

describe('isMain', () => {
  it('matches the invoked file, including a path with a space', () => {
    const f = path.join(mkdir(), 'script.ts');
    fs.writeFileSync(f, '');
    expect(isMain(pathToFileURL(f).href, f)).toBe(true);
  });

  it('is false for an imported module, a missing file, and no argv[1]', () => {
    const f = path.join(mkdir(), 'script.ts');
    fs.writeFileSync(f, '');
    expect(isMain(import.meta.url, f)).toBe(false);
    expect(isMain(pathToFileURL(f).href, `${f}.missing`)).toBe(false);
    expect(isMain(pathToFileURL(f).href, '')).toBe(false);
  });

  it('no script compares import.meta.url with a hand-built file:// string', () => {
    expect(offenders(['*.ts', '*.mjs', '*.js'], /import\.meta\.url\s*===?\s*`file:\/\/\$\{/)).toEqual([]);
  });
});

describe('shell paths handed to node', () => {
  // Git Bash rewrites /c/Users/... to C:/Users/... in ARGUMENTS only, never inside a JS string.
  it('are passed as argv, never interpolated into the program text', () => {
    expect(offenders(['bin', 'commands'], /(require|readFileSync)\(\\?["']\$/)).toEqual([]);
  });

  it('JSON is read with node: `python3` is the Microsoft Store stub on Windows', () => {
    expect(offenders(['bin'], /python3 -c .*json\.load/)).toEqual([]);
  });
});

describe('canopyExe', () => {
  it.each([
    ['win32', 'canopy.exe'],
    ['linux', 'canopy'],
  ] as const)('on %s finds %s on PATH', (platform, name) => {
    const dir = mkdir();
    fs.writeFileSync(path.join(dir, name), '');
    delete process.env.ACE_CANOPY_BIN;
    process.env.PATH = dir;
    expect(canopyExe(platform)).toBe(path.join(dir, name));
  });
});
