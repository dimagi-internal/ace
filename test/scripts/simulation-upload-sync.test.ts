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
