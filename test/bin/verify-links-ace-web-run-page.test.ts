/**
 * bin/ace-verify-links must be able to verify an ace-web run page (ace#3429).
 *
 * The public run page is a client-rendered shell: its static HTML is identical for every run
 * id, so no `--expect` could tell a real run from a wrong one and `bin/ace-email` refused every
 * reply that led with the run page. The page's data comes from
 * `/ace/api/opps/public/<ws>/<opp>/runs/<run>/summary`, which is run-specific and 404s on a
 * wrong id — that is the URL the verifier now opens.
 */
import { describe, it, expect } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { repoPath } from '../helpers/repo';

const BIN = repoPath('bin');

function contentUrl(url: string): string {
  return execFileSync(
    'python3',
    ['-c', 'import sys; from link_verification import content_url; print(content_url(sys.argv[1]))', url],
    { encoding: 'utf-8', cwd: BIN },
  ).trim();
}

describe('content_url', () => {
  it('maps the run summary page to its public data endpoint', () => {
    expect(
      contentUrl('https://labs.connect.dimagi.com/ace/opps/dimagi-team/kaduna-graduation/runs/20261112-2119/summary'),
    ).toBe(
      'https://labs.connect.dimagi.com/ace/api/opps/public/dimagi-team/kaduna-graduation/runs/20261112-2119/summary',
    );
  });

  it('keys on the run id, so a wrong-id control maps to a different (404) endpoint', () => {
    const real = contentUrl('https://labs.connect.dimagi.com/ace/opps/w/o/runs/20261112-2119/summary');
    const wrong = contentUrl('https://labs.connect.dimagi.com/ace/opps/w/o/runs/20269999-0000/summary');
    expect(real).not.toBe(wrong);
  });

  it('leaves every other URL unchanged', () => {
    const labs = 'https://labs.connect.dimagi.com/labs/workflow/12/';
    expect(contentUrl(labs)).toBe(labs);
    const workbench = 'https://labs.connect.dimagi.com/ace/w/dimagi-team/opps/o/runs/20261112-2119';
    expect(contentUrl(workbench)).toBe(workbench);
  });
});

describe('content_url: members-only simulation pages', () => {
  it('maps a simulation page to its member API, keeping ?opp=', () => {
    expect(contentUrl('https://labs.connect.dimagi.com/ace/w/dimagi-team/simulations/rutf-followup-4wk?opp=x&frame=2')).toBe(
      'https://labs.connect.dimagi.com/ace/api/w/dimagi-team/simulations/rutf-followup-4wk?opp=x',
    );
    // The simulation inside the opp workbench (ace-web#945): the opp is in the path.
    expect(
      contentUrl('https://labs.connect.dimagi.com/ace/w/dimagi-team/opps/rutf-followup-survey/simulations/rutf-followup-4wk?frame=3&panel=monitor'),
    ).toBe('https://labs.connect.dimagi.com/ace/api/w/dimagi-team/simulations/rutf-followup-4wk?opp=rutf-followup-survey');
    expect(contentUrl('https://labs.connect.dimagi.com/ace/w/dimagi-team/simulations')).toBe(
      'https://labs.connect.dimagi.com/ace/api/w/dimagi-team/simulations',
    );
  });

  it('sends ACE’s ace-web token only to member-gated ace-web API urls', () => {
    const auth = (url: string) =>
      execFileSync(
        'python3',
        [
          '-c',
          'import sys, json; from link_verification import ace_web_api_auth; print(json.dumps(ace_web_api_auth(sys.argv[1], {"ACE_WEB_PAT_TOKEN": "t0k"})))',
          url,
        ],
        { encoding: 'utf-8', cwd: BIN },
      ).trim();
    expect(auth('https://labs.connect.dimagi.com/ace/api/w/dimagi-team/simulations/x')).toBe(
      '{"Authorization": "Bearer t0k"}',
    );
    expect(auth('https://labs.connect.dimagi.com/labs/workflow/12/')).toBe('{}');
  });
});

describe('the same check for what is not an email', () => {
  const URL = 'https://labs.connect.dimagi.com/labs/workflow/1/run/?run_id=2&program_id=3';
  const py = (code: string, env = {}, ...args: string[]) =>
    execFileSync('python3', ['-c', code, ...args], { encoding: 'utf-8', cwd: BIN, env: { ...process.env, ...env } }).trim();

  it('reads an address out of HTML as the browser would', () => {
    expect(py('import sys; from link_verification import gated_urls; print(gated_urls(sys.argv[1])[0])', {}, `<a href="${URL.replaceAll('&', '&amp;')}">x</a>`)).toBe(URL);
  });

  it('finds the promised words as a page or an API writes them', () => {
    const ok = (body: string, expected: string) =>
      py('import sys; from link_verification import classify; print(classify(200, sys.argv[1], sys.argv[2])[0])', {}, body, expected);
    expect(ok('<h1>Q&amp;A round</h1>', 'Q&A round')).toBe('True');
    expect(ok('{"label": "Semaine 1 \\u00e0 Lom\\u00e9"}', 'Semaine 1 à Lomé')).toBe('True');
    expect(ok('<h1>Another page</h1>', 'Q&A round')).toBe('False');
  });

  it('--check opens nothing, and exits 1 while a link was not opened', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'verify-check-'));
    const body = path.join(dir, 'links.txt');
    fs.writeFileSync(body, URL);
    const check = () => spawnSync('python3', [path.join(BIN, 'ace-verify-links'), '--check', '--json', '--body-file', body],
      { encoding: 'utf8', env: { ...process.env, ACE_LINK_RECEIPT_DIR: dir } });
    expect(check()).toMatchObject({ status: 1, stdout: expect.stringContaining(URL) });
    py('import sys; from link_verification import write_receipt; write_receipt(body="b", recipients="", results=[{"url": sys.argv[1], "ok": True}])', { ACE_LINK_RECEIPT_DIR: dir }, URL);
    expect(check()).toMatchObject({ status: 0, stdout: '{"unopened": []}\n' });
  });
});
