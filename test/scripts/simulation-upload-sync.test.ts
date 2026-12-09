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
