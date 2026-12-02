import { describe, it, expect } from 'vitest';
import { extractHtmlCsrfToken } from '../../lib/html-csrf.js';
import { csrfFromHtml as hqCsrf } from '../../lib/hq-web-users-page.js';
import { csrfFromHtml as ocsCsrf } from '../../lib/ocs-team-page.js';
import { extractCsrfToken as labsCsrf } from '../../lib/labs-run-state-reset.js';
import { extractFormCsrfToken as connectCsrf } from '../../mcp/connect/backends/html-scrape.js';

/**
 * The one CSRF-from-HTML extractor. Four copies had drifted: three matched only
 * `name="csrfmiddlewaretoken" value="…"`, so a reordered input read as "no
 * token". Every wrapper must now accept both attribute orders.
 */
describe('extractHtmlCsrfToken', () => {
  it('reads name-then-value, double-quoted', () => {
    expect(extractHtmlCsrfToken('<input type="hidden" name="csrfmiddlewaretoken" value="a1">')).toBe('a1');
  });

  it('reads value-then-name, single-quoted', () => {
    expect(extractHtmlCsrfToken("<input value='b2' type='hidden' name='csrfmiddlewaretoken'>")).toBe('b2');
  });

  it('falls back to data-csrf-token', () => {
    expect(extractHtmlCsrfToken('<div id="workflow-root" data-csrf-token="c3"></div>')).toBe('c3');
  });

  it('ignores hx-headers unless asked, and prefers it when asked', () => {
    const html =
      `<body hx-headers='{"X-CSRFToken": "HX"}'>` +
      `<input type="hidden" name="csrfmiddlewaretoken" value="FORM">`;
    expect(extractHtmlCsrfToken(html)).toBe('FORM');
    expect(extractHtmlCsrfToken(html, { preferHxHeaders: true })).toBe('HX');
    expect(extractHtmlCsrfToken(`<body hx-headers='{"X-CSRFToken": "HX"}'>`)).toBeUndefined();
  });

  it('returns undefined when there is no token', () => {
    expect(extractHtmlCsrfToken('<html><body>Please log in</body></html>')).toBeUndefined();
  });
});

describe('every wrapper accepts both attribute orders', () => {
  const nameFirst = '<input type="hidden" name="csrfmiddlewaretoken" value="tok-n">';
  const valueFirst = '<input value="tok-v" type="hidden" name="csrfmiddlewaretoken">';
  it.each([
    ['hq-web-users-page csrfFromHtml', hqCsrf],
    ['ocs-team-page csrfFromHtml', ocsCsrf],
    ['labs-run-state-reset extractCsrfToken', labsCsrf],
    ['connect html-scrape extractFormCsrfToken', connectCsrf],
  ] as const)('%s', (_name, fn) => {
    expect(fn(nameFirst)).toBe('tok-n');
    expect(fn(valueFirst)).toBe('tok-v');
  });
});
