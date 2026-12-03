/**
 * `commcare_close_cases` against a mocked HQ. Contract from upstream source
 * (dimagi/commcare-hq corehq/apps/hqcase/api/updates.py `_get_bulk_updates`):
 * every bulk item needs a `create` flag; `create: false` + `case_id` is a
 * `JsonCaseUpdate`, whose `close` becomes the case block's close. The reply is
 * {form_id, cases: [serialized case]} with each case's `closed`.
 */
import { describe, it, expect, vi } from 'vitest';
import { CommCareBackend } from '../../../../mcp/connect/backends/commcare.js';

function fakeHq(opts: { reportClosed?: boolean; status?: number } = {}) {
  const posts: Array<{ url: string; body: Array<Record<string, unknown>>; auth: string }> = [];
  const request = {
    get: vi.fn(),
    post: vi.fn(async (url: string, o: { data: string; headers: Record<string, string> }) => {
      const body = JSON.parse(o.data) as Array<Record<string, unknown>>;
      posts.push({ url, body, auth: o.headers.Authorization });
      if (opts.status && opts.status !== 200) return { status: () => opts.status!, text: async () => '{"error":"No case found"}' };
      const cases = body.map((b) => ({ case_id: b.case_id, closed: opts.reportClosed ?? true }));
      return { status: () => 200, text: async () => JSON.stringify({ form_id: `form-${posts.length}`, cases }) };
    }),
  };
  const session = { getContext: async () => ({ request }), invalidate: async () => {} } as never;
  const backend = new CommCareBackend({ baseUrl: 'https://eu.commcarehq.org', session, hqUsername: 'ace@dimagi-ai.com', hqApiKey: 'k' });
  return { backend, posts };
}

describe('CommCareBackend.closeCases', () => {
  it('posts {create:false, case_id, close:true} per id, de-duplicated, to the Case API v2', async () => {
    const { backend, posts } = fakeHq();
    const r = await backend.closeCases({ domain: 'connect-demo', case_ids: ['a', 'b', 'a', ''] });
    expect(posts).toHaveLength(1);
    expect(posts[0].url).toBe('https://eu.commcarehq.org/a/connect-demo/api/case/v2/');
    expect(posts[0].body).toEqual([
      { create: false, case_id: 'a', close: true },
      { create: false, case_id: 'b', close: true },
    ]);
    expect(posts[0].auth).toBe('ApiKey ace@dimagi-ai.com:k');
    expect(r).toEqual({ closed: ['a', 'b'], form_ids: ['form-1'] });
  });

  it('chunks at 100 items per request', async () => {
    const { backend, posts } = fakeHq();
    const ids = Array.from({ length: 150 }, (_, i) => `c${i}`);
    const r = await backend.closeCases({ domain: 'd', case_ids: ids });
    expect(posts.map((p) => p.body.length)).toEqual([100, 50]);
    expect(r.closed).toHaveLength(150);
  });

  it('does nothing for an empty list', async () => {
    const { backend, posts } = fakeHq();
    expect(await backend.closeCases({ domain: 'd', case_ids: [] })).toEqual({ closed: [], form_ids: [] });
    expect(posts).toHaveLength(0);
  });

  it('refuses to report a case closed that HQ did not report closed', async () => {
    const { backend } = fakeHq({ reportClosed: false });
    await expect(backend.closeCases({ domain: 'd', case_ids: ['x'] })).rejects.toThrow(/did not report case x closed/);
  });

  it('surfaces an HQ refusal', async () => {
    const { backend } = fakeHq({ status: 400 });
    await expect(backend.closeCases({ domain: 'd', case_ids: ['x'] })).rejects.toThrow(/returned 400/);
  });
});
