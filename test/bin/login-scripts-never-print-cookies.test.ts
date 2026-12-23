/**
 * A login script that fails must not print its session. On 2026-12-23
 * `bin/labs-walkthrough-login.ts` printed a live labs `sessionid` when its
 * probe hit a socket hang-up: Playwright puts the request headers in both
 * `error.message` and `error.stack`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

const SECRET = 'not-a-real-session-value';

vi.mock('playwright', () => ({
  chromium: {
    launch: async () => ({
      newContext: async () => ({
        request: {
          get: async () => {
            throw new Error(
              'apiRequestContext.get: socket hang up\nCall log:\n' +
                '  - → GET https://labs.example/labs/overview/\n' +
                `    - cookie: sessionid=${SECRET}\n`,
            );
          },
        },
      }),
      close: async () => {},
    }),
  },
}));

describe('labs-walkthrough-login when the probe throws', () => {
  const saved = { ...process.env };
  let stateDir: string;

  beforeEach(() => {
    stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'labs-login-'));
    process.env.ACE_STATE_DIR = stateDir;
    process.env.ACE_HQ_USERNAME = 'user@example.com';
    process.env.ACE_HQ_PASSWORD = 'not-a-real-password';
  });
  afterEach(() => {
    vi.restoreAllMocks();
    process.env = { ...saved };
    fs.rmSync(stateDir, { recursive: true, force: true });
  });

  it('reports the failure and exits 3 without the cookie', async () => {
    let printed = '';
    const capture = ((s: string) => { printed += s; return true; }) as never;
    vi.spyOn(process.stderr, 'write').mockImplementation(capture);
    vi.spyOn(process.stdout, 'write').mockImplementation(capture);
    const exit = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never);

    await import('../../bin/labs-walkthrough-login.js');
    await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(3));

    expect(printed).toContain('ERROR: apiRequestContext.get: socket hang up');
    expect(printed).not.toContain(SECRET);
    expect(printed).not.toMatch(/cookie:/i);
  });
});

describe('every headless login script prints failures through safeErrorText', () => {
  const root = path.resolve(__dirname, '../..');
  it.each([
    'bin/labs-walkthrough-login.ts',
    'scripts/labs-mint-token.ts',
    'scripts/seed-connect-cookies.ts',
    'scripts/probe-connect-login.ts',
    'scripts/ace-web-bot-token-mint.ts',
  ])('%s', (file) => {
    const src = fs.readFileSync(path.join(root, file), 'utf8').replace(/^\s*\/\/.*$/gm, '');
    expect(src).toContain('safeErrorText(');
    expect(src).not.toMatch(/\b(?:e|err|error)(?: as Error\))?\??\.(?:message|stack)\b/);
  });
});

describe('no script holding a browser session prints a raw error (ace#3778)', () => {
  const root = path.resolve(__dirname, '../..');
  const HOLDS_SESSION =
    /(?:from|import\(|require\()\s*['"]playwright|PlaywrightSession|storageState|playwright-session|connect-session\.json|labs-session|browser-sessions|HqSession/;
  // `.message.split('\n')[0]` is allowed: the call log starts on the next line.
  const RAW =
    /\b(?:e|err|error)(?: as Error\))?\??\.(?:stack\b|message\b(?!\.split\('\\n'\)\[0\]))|console\.error\((?:e|err|error)\)|String\((?:e|err|error)\)/;
  const files = ['scripts', 'bin'].flatMap((dir) =>
    (fs.readdirSync(path.join(root, dir), { recursive: true }) as string[])
      .filter((f) => f.endsWith('.ts') && !f.includes('node_modules'))
      .map((f) => path.join(dir, f)),
  );
  const holders = files.filter((f) => HOLDS_SESSION.test(fs.readFileSync(path.join(root, f), 'utf8')));

  it('finds the scripts it is about', () => {
    expect(holders).toEqual(
      expect.arrayContaining(['scripts/clone-run.ts', 'scripts/grant-review-access.ts']),
    );
  });

  it.each(holders)('%s', (file) => {
    const raw = fs
      .readFileSync(path.join(root, file), 'utf8')
      .split('\n')
      .map((line, i) => `${i + 1}: ${line.trim()}`)
      .filter((line) => !/^\d+: (?:\/\/|\*)/.test(line) && RAW.test(line));
    expect(raw, 'print it with safeErrorText / safeErrorReport from lib/safe-error.ts').toEqual([]);
  });
});
