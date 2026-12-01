import { describe, expect, it } from 'vitest';
import { docsAuth } from '../../scripts/gdoc-tab.js';
import { AceGoogleAuth } from '../../lib/ace-google-auth.js';

// ACE's only Google identity is ace@'s canopy-minted token (ace#3310); the
// service-account key it used to require no longer exists on any machine, and
// the `--key` override is retired with it (ace#3535).
describe('gdoc-tab auth', () => {
  it('signs in as ace@ with token auth', () => {
    expect(docsAuth()).toBeInstanceOf(AceGoogleAuth);
  });
});
