import { describe, expect, it } from 'vitest';

import { syncUrl } from '../../scripts/simulation-upload.js';

describe('simulation-upload → ace-web sync', () => {
  it('posts to the workspace simulation sync route, opp scoped', () => {
    expect(syncUrl('https://labs.connect.dimagi.com/ace/', 'dimagi-team', 'rutf-followup-4wk', 'rutf-followup-survey'))
      .toBe('https://labs.connect.dimagi.com/ace/api/w/dimagi-team/simulations/rutf-followup-4wk/sync?opp=rutf-followup-survey');
  });
  it('encodes path parts', () => {
    expect(syncUrl('https://x/ace', 'w s', 'a/b', 'o&p')).toBe('https://x/ace/api/w/w%20s/simulations/a%2Fb/sync?opp=o%26p');
  });
});

describe('simulation-upload mirror', async () => {
  const { staleEntries, uploadable } = await import('../../scripts/simulation-upload.js');
  const ent = (name: string, dir = false) => ({ name, isDirectory: () => dir });
  it('never uploads dotfiles or page text', () => {
    const names = uploadable([ent('.shots.json'), ent('report.png'), ent('report.png.txt'), ent('frames', true), ent('frame.yaml')]).map((e) => e.name);
    expect(names).toEqual(['report.png', 'frames', 'frame.yaml']);
  });
  it('keeps a slide deck\'s published files, and leaves its build behind', () => {
    const names = uploadable([ent('deck.yaml'), ent('cover.html'), ent('deck.css'), ent('.build', true)]).map((e) => e.name);
    expect(names).toEqual(['deck.yaml', 'cover.html', 'deck.css']);
  });
  it('finds Drive entries the local copy no longer has', () => {
    expect(staleEntries([{ name: 'a.png' }, { name: '04-old' }, { name: 'frame.yaml' }], new Set(['a.png', 'frame.yaml'])).map((f) => f.name)).toEqual(['04-old']);
  });
});

describe('simulation-upload preflight', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const { preflight } = await import('../../scripts/simulation-upload.js');
  const { recordReads } = await import('../../lib/simulation-folder.js');
  const SHOWS = { '01-a': { report: 'The day 1 report: two workers, Ana and Ben, 12 visits, none flagged.' } };
  const env = { ACE_WEB_BASE_URL: 'https://x/ace', ACE_WEB_PAT_TOKEN: 'k' };
  const ok = async () => ({ ok: true, status: 200 });
  const build = (status: string, read = true) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sim-'));
    fs.mkdirSync(path.join(dir, 'frames', '01-a'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'simulation.yaml'), `frames: [{dir: 01-a, as_of: Day 1, label: A}]\nlinks: [{label: Day 7, url: https://run, status: ${status}}]\n`);
    fs.writeFileSync(path.join(dir, 'frames', '01-a', 'frame.yaml'), 'as_of: Day 1\nlabel: A\npanels: [{surface: report, shown_on: browser, captured_at: x}]\n');
    fs.writeFileSync(path.join(dir, 'frames', '01-a', 'report.png'), 'png');
    if (read) recordReads(dir, SHOWS);
    return dir;
  };
  it('passes a sound simulation that ace-web will accept', async () => {
    expect((await preflight(build('ok'), { sync: true, workspace: 'w', env, probe: ok })).problems).toEqual([]);
  });
  it('uploads nothing until somebody has read each step\'s pictures, and again once one changed', async () => {
    const go = async (dir: string) => (await preflight(dir, { sync: false, env: {}, probe: ok })).problems.join();
    const dir = build('ok', false);
    expect(await go(dir)).toMatch(/open the pictures of these steps.*01-a \(never read\)/);
    recordReads(dir, SHOWS);
    expect(await go(dir)).toBe('');
    fs.writeFileSync(path.join(dir, 'frames', '01-a', 'report.png'), 'another picture');
    expect(await go(dir)).toMatch(/01-a \(changed since it was read\)/);
  });
  it('names a dead link before anything is uploaded', async () => {
    expect((await preflight(build('wrong_page'), { sync: true, workspace: 'w', env, probe: ok })).problems.join()).toMatch(/"Day 7" is wrong_page/);
  });
  it('names a missing key and workspace before anything is uploaded, unless there is no sync', async () => {
    const r = await preflight(build('ok'), { sync: true, env: {}, probe: ok });
    expect(r.problems.join()).toMatch(/ACE_WEB_PAT_TOKEN/);
    expect(r.problems.join()).toMatch(/workspace/);
    expect((await preflight(build('ok'), { sync: false, env: {}, probe: ok })).problems).toEqual([]);
  });
  it('names a key ace-web refuses', async () => {
    const r = await preflight(build('ok'), { sync: true, workspace: 'w', env, probe: async () => ({ ok: false, status: 401 }) });
    expect(r.problems.join()).toMatch(/refused.*401/);
  });
});
