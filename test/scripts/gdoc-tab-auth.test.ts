import { describe, expect, it } from 'vitest';
import { docsAuth } from '../../scripts/gdoc-tab.js';
import { AceGoogleAuth } from '../../lib/ace-google-auth.js';

// ACE's only Google identity is ace@'s canopy-minted token (ace#3310); the
// service-account key it used to require no longer exists on any machine.
describe('gdoc-tab auth', () => {
  it('uses ace@ token auth when no --key is given', () => {
    expect(docsAuth(undefined)).toBeInstanceOf(AceGoogleAuth);
  });

  it('ignores a --key path that does not exist rather than failing', () => {
    expect(docsAuth('/nonexistent/sa.json')).toBeInstanceOf(AceGoogleAuth);
  });
});
