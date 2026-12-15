import { describe, it, expect } from 'vitest';
import { extractOrganizationSlugs } from '../../../../mcp/connect/backends/html-scrape.js';
import { findConnectCsrfToken } from '../../../../mcp/connect/auth/playwright-session.js';

/**
 * ace#3702. Since 2026-12 an authenticated Connect `/accounts/login/` lands on
 * `/users/select_organization/` and `/` on `/public`; neither renders a CSRF
 * token, so every `commcare_*` / `connect_*` atom failed at session bootstrap.
 * Shapes below are trimmed from the live pages (2026-12-15).
 */
const SELECT_ORG = `<html><body><form method="get" class="flex flex-col gap-3">
<select name="organization" class="base-input" required id="id_organization">
<option value="" selected>Select an organization</option>
<option value="ace-nm-org">ace-nm-org</option>
<option value="ace-pm-org">ace-pm-org</option>
</select></form></body></html>`;
const PUBLIC = '<html><body><h1>Connect</h1></body></html>';
const ORG_PAGE = `<html><body hx-headers='{"X-CSRFToken": "tok-from-org-page"}'>ok</body></html>`;

function fakeConnect(pages: Record<string, string>) {
  const calls: string[] = [];
  return {
    calls,
    get: async (url: string) => {
      calls.push(url);
      if (!(url in pages)) throw new Error(`404 ${url}`);
      return { status: 200, html: pages[url] };
    },
  };
}

describe('extractOrganizationSlugs', () => {
  it('lists the picker options, without the empty placeholder', () => {
    expect(extractOrganizationSlugs(SELECT_ORG)).toEqual(['ace-nm-org', 'ace-pm-org']);
  });
  it('is empty on a page with no organization picker', () => {
    expect(extractOrganizationSlugs(PUBLIC)).toEqual([]);
  });
});

describe('findConnectCsrfToken (ace#3702)', () => {
  it('falls back to an org page when login lands on the organization picker', async () => {
    const c = fakeConnect({
      '/accounts/login/': SELECT_ORG,
      '/': PUBLIC,
      '/a/ace-nm-org/opportunity/': ORG_PAGE,
    });
    const r = await findConnectCsrfToken(c.get);
    expect(r.token).toBe('tok-from-org-page');
    expect(c.calls).toEqual(['/accounts/login/', '/', '/a/ace-nm-org/opportunity/']);
  });

  it('prefers the configured org when the picker lists it', async () => {
    const c = fakeConnect({
      '/accounts/login/': SELECT_ORG, '/': PUBLIC, '/a/ace-pm-org/opportunity/': ORG_PAGE,
    });
    expect((await findConnectCsrfToken(c.get, 'ace-pm-org')).token).toBe('tok-from-org-page');
    // ...and ignores one the picker does not offer.
    const d = fakeConnect({
      '/accounts/login/': SELECT_ORG, '/': PUBLIC, '/a/ace-nm-org/opportunity/': ORG_PAGE,
    });
    expect((await findConnectCsrfToken(d.get, 'someone-elses-org')).token).toBe('tok-from-org-page');
  });

  it('still takes the token straight from /accounts/login/ when it is there', async () => {
    const c = fakeConnect({ '/accounts/login/': ORG_PAGE });
    const r = await findConnectCsrfToken(c.get);
    expect(r.token).toBe('tok-from-org-page');
    expect(c.calls).toEqual(['/accounts/login/']);
  });

  it('reports what it tried when no page has a token', async () => {
    const c = fakeConnect({ '/accounts/login/': PUBLIC, '/': PUBLIC });
    const r = await findConnectCsrfToken(c.get);
    expect(r.token).toBeUndefined();
    expect(r.tried).toEqual(['/accounts/login/', '/']);
    expect(r.lastStatus).toBe(200);
  });
});
