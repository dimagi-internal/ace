/**
 * Pull Django's CSRF token out of a rendered page — the ONE extractor.
 *
 * Four copies of this had drifted apart (`lib/labs-run-state-reset.ts`,
 * `lib/hq-web-users-page.ts`, `lib/ocs-team-page.ts`,
 * `mcp/connect/backends/html-scrape.ts`): only the labs one tolerated both
 * attribute orders, single quotes and `data-csrf-token`; the other three
 * matched exactly `name="csrfmiddlewaretoken" value="…"`, so a template that
 * reordered the attributes would have read as "no token". Each of those names
 * is now a thin wrapper over this.
 *
 * Accepted shapes, in order:
 *   0. (only with `preferHxHeaders`) Connect's `<body hx-headers='{"X-CSRFToken": "…"}'>`
 *      — every HTMX request on a Connect page inherits it (verified 2026-05-06).
 *   1. `{% csrf_token %}`'s hidden input, `name` before `value`, either quote style.
 *   2. The same input with `value` before `name`.
 *   3. `data-csrf-token="…"` (the labs workflow runner's `#workflow-root`).
 *
 * `hx-headers` is opt-in rather than always tried: on labs it is a HEADER
 * name, not the form field, and `test/lib/labs-run-state-reset.test.ts` pins
 * that it must not match there.
 *
 * *Enforced:* `test/lib/html-csrf.test.ts`.
 */

export interface CsrfExtractOptions {
  /** Try Connect's body-level `hx-headers` X-CSRFToken first. */
  preferHxHeaders?: boolean;
}

const HX_HEADERS = /hx-headers\s*=\s*['"][^'"]*"X-CSRFToken"\s*:\s*"([^"]+)"/;
const FORM_PATTERNS = [
  /name=["']csrfmiddlewaretoken["'][^>]*\svalue=["']([^"']+)["']/i,
  /value=["']([^"']+)["'][^>]*\sname=["']csrfmiddlewaretoken["']/i,
  /data-csrf-token=["']([^"']+)["']/i,
];

export function extractHtmlCsrfToken(html: string, opts: CsrfExtractOptions = {}): string | undefined {
  const patterns = opts.preferHxHeaders ? [HX_HEADERS, ...FORM_PATTERNS] : FORM_PATTERNS;
  for (const re of patterns) {
    const m = re.exec(html);
    if (m) return m[1];
  }
  return undefined;
}
