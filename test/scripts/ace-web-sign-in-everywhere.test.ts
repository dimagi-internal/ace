/** A machine with no ace-web token signs ACE in by itself; no script stops and asks for /ace:setup first. */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { REPO_ROOT } from '../helpers/repo';

describe('scripts that need ACE\'s ace-web token', () => {
  // These two ARE the sign-in.
  const SIGN_INS = ['ace-web-bot-token-mint.ts', 'ace-web-pat-mint.ts'];
  const dir = path.join(REPO_ROOT, 'scripts');
  const readers = fs.readdirSync(dir).filter((f) => f.endsWith('.ts') && !SIGN_INS.includes(f)
    && /\benv\.ACE_WEB_PAT_TOKEN/.test(fs.readFileSync(path.join(dir, f), 'utf8')));
  it('finds them', () => expect(readers).toEqual(expect.arrayContaining(['clone-run.ts', 'release-readiness.ts', 'resolve-run-workspace.ts'])));
  it.each(readers)('%s signs ACE in when there is none', (f) => {
    expect(fs.readFileSync(path.join(dir, f), 'utf8')).toMatch(/\bensureAceWebSignIn\(/);
  });
});

describe('bin/ace-bind on a machine with no ace-web token', () => {
  let tmp: string;
  let server: http.Server;
  let asked: string[];
  beforeEach(async () => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ace-bind-sign-in-'));
    fs.mkdirSync(path.join(tmp, 'bin'));
    fs.mkdirSync(path.join(tmp, 'data'));
    asked = [];
    server = http.createServer((req, res) => {
      asked.push(`${req.url} ${req.headers.authorization}`);
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ tenancy: { hq_domain: 'connect-ace-spark' } }));
    });
    await new Promise<void>((done) => { server.listen(0, '127.0.0.1', done); });
  });
  afterEach(() => { server.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

  const bind = (node: string, extra: Record<string, string> = {}) => new Promise<{ code: number | null; err: string }>((done) => {
    fs.writeFileSync(path.join(tmp, 'bin', 'node'), `#!/bin/sh\n${node}\n`, { mode: 0o755 });
    const p = spawn(path.join(REPO_ROOT, 'bin/ace-bind'), ['spark/x'], {
      env: {
        PATH: `${tmp}/bin:${process.env.PATH}`, HOME: tmp, CLAUDE_PLUGIN_DATA: `${tmp}/data`, ACE_OPP_BIND_DIR: `${tmp}/bind`,
        CLAUDE_CODE_SESSION_ID: 's1', ACE_WEB_BASE_URL: `http://127.0.0.1:${(server.address() as { port: number }).port}`, ...extra,
      },
    });
    let err = '';
    p.stderr.on('data', (d) => { err += d; });
    p.on('close', (code) => done({ code, err }));
  });

  it('signs in, then reads the tenancy with the new token', async () => {
    const r = await bind(`echo "$2" > "${'$'}HOME/ran"; echo ACE_WEB_PAT_TOKEN=new > "${'$'}CLAUDE_PLUGIN_DATA/.env"`);
    expect(r.err).not.toMatch(/required/);
    expect(r.code).toBe(0);
    expect(fs.readFileSync(path.join(tmp, 'ran'), 'utf8').trim()).toBe(path.join(REPO_ROOT, 'scripts/ace-web-sign-in.ts'));
    expect(asked).toEqual(['/api/w/spark/opps/x/tenancy Bearer new']);
  });
  it('does not sign in when there is a token', async () => {
    const r = await bind('touch "$HOME/ran"', { ACE_WEB_PAT_TOKEN: 'have' });
    expect(r.code).toBe(0);
    expect(fs.existsSync(path.join(tmp, 'ran'))).toBe(false);
    expect(asked).toEqual(['/api/w/spark/opps/x/tenancy Bearer have']);
  });
  it('uses the token in the env file canopy hands a cloud turn', async () => {
    fs.writeFileSync(path.join(tmp, 'turn.env'), 'ACE_WEB_PAT_TOKEN=turn\n');
    const r = await bind('touch "$HOME/ran"', { CANOPY_AGENT_ENV_FILE: path.join(tmp, 'turn.env') });
    expect(r.code).toBe(0);
    expect(fs.existsSync(path.join(tmp, 'ran'))).toBe(false);
    expect(asked).toEqual(['/api/w/spark/opps/x/tenancy Bearer turn']);
  });
  it('says why when it cannot, and asks ace-web nothing', async () => {
    const r = await bind('echo "ACE could not sign in to ace-web on this machine (page moved): run /ace:setup" >&2; exit 1');
    expect(r.code).toBe(1);
    expect(r.err).toMatch(/page moved.*\/ace:setup/);
    expect(asked).toEqual([]);
  });
});

describe('scripts run on a machine with no ace-web token and no ACE login', () => {
  const run = (script: string, args: string[], extra: Record<string, string> = {}) => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ace-no-login-'));
    const r = spawnSync(process.execPath, [path.join(REPO_ROOT, 'node_modules/tsx/dist/cli.mjs'), path.join(REPO_ROOT, 'scripts', script), ...args], {
      env: { PATH: process.env.PATH, HOME: tmp, CLAUDE_PLUGIN_DATA: tmp, PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD: '1', ...extra }, encoding: 'utf8', timeout: 60_000,
    });
    fs.rmSync(tmp, { recursive: true, force: true });
    return r;
  };
  const TRIED = /signing in as ACE/;
  it('the default workspace runs from .env and waits for no sign-in', () => {
    const r = run('resolve-run-workspace.ts', ['x'], { ACE_WEB_WORKSPACE: 'dimagi-team', ACE_HQ_DOMAIN: 'd', CONNECT_PM_ORG: 'p', CONNECT_HOLDING_ORG: 'h', OCS_TEAM_SLUG: 't' });
    expect(r.stderr).not.toMatch(TRIED);
  }, 70_000);
  it('a partner workspace tries the sign-in, and prints only its block on stdout', () => {
    const r = run('resolve-run-workspace.ts', ['spark/x']);
    expect(r.stderr).toMatch(TRIED);
    expect(r.status).toBe(2);
    expect(r.stdout).toMatch(/^run_workspace:\n {2}status: fail\n {2}code: ACE_WEB_NOT_CONFIGURED/);
  }, 70_000);
  it('links names a missing flag before it signs in', () => {
    expect(run('release-readiness.ts', ['links']).stderr).not.toMatch(TRIED);
  }, 70_000);
});
