/** On a cloud runner ACE's keys are in the turn's env file; signing in to ace-web writes a `.env` holding one token. That must hide none of them. */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { REPO_ROOT } from '../helpers/repo';

let tmp: string;
const turn = () => path.join(tmp, 'turn.env');
const own = () => path.join(tmp, 'data', '.env');
beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'turn-env-'));
  fs.mkdirSync(path.join(tmp, 'data'));
  fs.writeFileSync(turn(), 'ACE_HQ_USERNAME=from-turn\nOCS_TEAM_SLUG=turn-team\n');
  fs.writeFileSync(own(), '# local-only\nACE_WEB_PAT_TOKEN=tok\n');
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));
const env = () => ({ PATH: process.env.PATH, HOME: tmp, CLAUDE_PLUGIN_DATA: path.join(tmp, 'data'), CANOPY_AGENT_ENV_FILE: turn() });

describe('a script (loadPluginEnv)', () => {
  const read = () => {
    const file = path.join(REPO_ROOT, 'scripts', 'x.ts');
    const code = `import { loadPluginEnv } from ${JSON.stringify(path.join(REPO_ROOT, 'lib/load-plugin-env.ts'))};
      loadPluginEnv(${JSON.stringify(`file://${file}`)});
      console.log([process.env.ACE_WEB_PAT_TOKEN, process.env.ACE_HQ_USERNAME, process.env.OCS_TEAM_SLUG].join());`;
    return spawnSync(process.execPath, [path.join(REPO_ROOT, 'node_modules/tsx/dist/cli.mjs'), '--input-type=module', '-e', code], { env: env(), encoding: 'utf8' }).stdout.trim();
  };
  it('reads the token and the turn\'s keys', () => expect(read()).toBe('tok,from-turn,turn-team'));
  it('lets the plugin .env win', () => {
    fs.appendFileSync(own(), 'OCS_TEAM_SLUG=own-team\n');
    expect(read()).toBe('tok,from-turn,own-team');
  });
});

describe('the shell (ace_env_file)', () => {
  const pick = () => spawnSync('bash', ['-c', `. ${REPO_ROOT}/bin/_ace-plugin-paths.sh; ace_env_file ${tmp}/data ${tmp}/none`], { env: env(), encoding: 'utf8' }).stdout;
  it('takes the turn\'s file over a .env that holds only the ace-web token', () => expect(pick()).toBe(turn()));
  it('takes a real .env first, and the token\'s one when there is no other', () => {
    fs.rmSync(turn());
    expect(pick()).toBe(own());
    fs.writeFileSync(turn(), 'A=1\n');
    fs.appendFileSync(own(), 'OCS_TEAM_SLUG=own-team\n');
    expect(pick()).toBe(own());
  });
  it('knows a long full .env under pipefail, and gives the plugin .env\'s value first', () => {
    fs.appendFileSync(own(), Array.from({ length: 2000 }, (_, i) => `KEY_${i}=some-long-value\n`).join(''));
    fs.appendFileSync(turn(), 'ACE_WEB_PAT_TOKEN=turntok\n');
    const sh = (c: string) => spawnSync('bash', ['-c', `set -euo pipefail; . ${REPO_ROOT}/bin/_ace-plugin-paths.sh; ${c}`], { env: env(), encoding: 'utf8' });
    expect(sh(`ace_env_file ${tmp}/data ${tmp}/none`).stdout).toBe(own());
    const get = (k: string) => sh(`ace_env_value ${k} ${turn()} ${tmp}/data; echo " $?"`).stdout;
    expect([get('ACE_WEB_PAT_TOKEN'), get('OCS_TEAM_SLUG'), get('NOT_THERE')]).toEqual(['tok 0\n', 'turn-team 0\n', ' 0\n']);
  });
  it('the doctor sees the turn\'s keys and the token', () => {
    const out = spawnSync(path.join(REPO_ROOT, 'bin/ace-doctor'), ['--preflight'], { env: env(), encoding: 'utf8', timeout: 60_000 }).stdout;
    expect(out).toMatch(/ace_web_pat_token: present/);
    expect(out).toContain(`env_file: ${turn()}`);
  }, 70_000);
});
