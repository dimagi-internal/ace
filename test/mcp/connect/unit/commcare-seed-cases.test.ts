/**
 * `commcare_seed_cases` + `commcare_find_cases_by_external_id` against a
 * mocked HQ (ace#3386).
 *
 * The HQ contract is read from upstream source (dimagi/commcare-hq
 * corehq/apps/hqcase/views.py `case_api` / `_handle_ext_get`, and
 * corehq/apps/hqcase/api/updates.py `_get_bulk_updates`) and from the live use
 * recorded in the ace#3386 comment (kaduna-graduation/20261105-1840): POST
 * /a/<domain>/api/case/v2/ takes a JSON LIST of {create: true, case_type,
 * case_name, owner_id, external_id, properties, indices} and answers
 * {form_id, cases: [serialized case]}; GET …/case/v2/ext/<external_id>/ is
 * 200 with the case or 404.
 */
import { describe, it, expect, vi } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { CommCareBackend } from '../../../../mcp/connect/backends/commcare.js';

type Posted = Array<Record<string, unknown>>;

function fakeHq(initial: Record<string, { case_id: string; case_type: string }> = {}) {
  const db = new Map(Object.entries(initial));
  const posts: Array<{ url: string; body: Posted; auth: string }> = [];
  const gets: string[] = [];
  let n = 0;
  const request = {
    get: vi.fn(async (url: string) => {
      gets.push(url);
      const m = /\/api\/case\/v2\/ext\/([^/]+)\/$/.exec(url);
      const ext = m ? decodeURIComponent(m[1]) : '';
      const hit = db.get(ext);
      if (!hit) return { status: () => 404, text: async () => JSON.stringify({ error: `Case '${ext}' not found` }) };
      return { status: () => 200, text: async () => JSON.stringify({ external_id: ext, ...hit, case_name: ext, owner_id: 'loc', closed: false }) };
    }),
    post: vi.fn(async (url: string, opts: { data: string; headers: Record<string, string> }) => {
      const body = JSON.parse(opts.data) as Posted;
      posts.push({ url, body, auth: opts.headers.Authorization });
      const cases = body.map((item) => {
        const case_id = `case-${++n}`;
        db.set(String(item.external_id), { case_id, case_type: String(item.case_type) });
        return { case_id, external_id: item.external_id, case_type: item.case_type };
      });
      return { status: () => 200, text: async () => JSON.stringify({ form_id: `form-${posts.length}`, cases }) };
    }),
  };
  const session = { getContext: async () => ({ request }), invalidate: async () => {} } as never;
  const backend = new CommCareBackend({
    baseUrl: 'https://www.commcarehq.org',
    session,
    hqUsername: 'ace@dimagi-ai.com',
    hqApiKey: 'defaultkey',
  });
  return { backend, posts, gets, db };
}

const HH = { external_id: 'HH-1', case_type: 'household', case_name: 'TEST HH 1', owner_id: 'loc-1', properties: { selected: 'yes' } };
const P1 = { external_id: 'P-1', case_type: 'participant', case_name: 'TEST Woman 1', owner_id: 'loc-1', parent_external_id: 'HH-1' };

describe('CommCareBackend.seedCases', () => {
  it('creates households before children, the child indexed to the parent case_id HQ returned', async () => {
    const { backend, posts } = fakeHq();
    // Child listed FIRST: ordering must come from parentage, not list order.
    const r = await backend.seedCases({ domain: 'kaduna-grad', cases: [P1, HH] });
    expect(posts).toHaveLength(2);
    expect(posts[0].url).toBe('https://www.commcarehq.org/a/kaduna-grad/api/case/v2/');
    expect(posts[0].body).toEqual([
      { create: true, case_type: 'household', case_name: 'TEST HH 1', owner_id: 'loc-1', external_id: 'HH-1', properties: { selected: 'yes' } },
    ]);
    expect(posts[1].body).toEqual([
      {
        create: true, case_type: 'participant', case_name: 'TEST Woman 1', owner_id: 'loc-1', external_id: 'P-1', properties: {},
        indices: { parent: { case_id: 'case-1', case_type: 'household', relationship: 'child' } },
      },
    ]);
    expect(posts[0].auth).toBe('ApiKey ace@dimagi-ai.com:defaultkey');
    expect(r.created).toEqual([{ external_id: 'HH-1', case_id: 'case-1' }, { external_id: 'P-1', case_id: 'case-2' }]);
    expect(r.form_ids).toEqual(['form-1', 'form-2']);
  });

  it('is idempotent by external_id: a second run creates nothing', async () => {
    const { backend, posts } = fakeHq();
    await backend.seedCases({ domain: 'd', cases: [HH, P1] });
    const again = await backend.seedCases({ domain: 'd', cases: [HH, P1] });
    expect(posts).toHaveLength(2);
    expect(again.created).toEqual([]);
    expect(again.existing.map((e) => e.external_id)).toEqual(['HH-1', 'P-1']);
  });

  it('indexes a child to a parent already in HQ, outside the plan', async () => {
    const { backend, posts } = fakeHq({ 'HH-1': { case_id: 'old-hh', case_type: 'household' } });
    await backend.seedCases({ domain: 'd', cases: [P1] });
    expect(posts).toHaveLength(1);
    expect(posts[0].body[0].indices).toEqual({ parent: { case_id: 'old-hh', case_type: 'household', relationship: 'child' } });
  });

  it('blocks a child whose parent is nowhere, and its descendants, without sending them', async () => {
    const { backend, posts } = fakeHq();
    const G = { ...P1, external_id: 'G-1', parent_external_id: 'P-1', case_type: 'grandchild' };
    const r = await backend.seedCases({ domain: 'd', cases: [P1, G] });
    expect(posts).toHaveLength(0);
    expect(r.blocked).toEqual([
      { external_id: 'P-1', reason: 'parent HH-1 is not in HQ and is not a creation row in the plan' },
      { external_id: 'G-1', reason: 'parent P-1 is itself blocked' },
    ]);
  });

  it('chunks at 100 items per request (HQ CASEBLOCK_CHUNKSIZE)', async () => {
    const { backend, posts } = fakeHq();
    const many = Array.from({ length: 205 }, (_, i) => ({ ...HH, external_id: `HH-${i}` }));
    const r = await backend.seedCases({ domain: 'd', cases: many });
    expect(posts.map((p) => p.body.length)).toEqual([100, 100, 5]);
    expect(r.created).toHaveLength(205);
  });

  it('dry_run plans children without writing', async () => {
    const { backend, posts } = fakeHq();
    const r = await backend.seedCases({ domain: 'd', cases: [HH, P1], dry_run: true });
    expect(posts).toHaveLength(0);
    expect(r.created.map((c) => c.external_id)).toEqual(['HH-1', 'P-1']);
    expect(r.blocked).toEqual([]);
  });

  it('refuses to report a case created when HQ did not return it', async () => {
    const { backend } = fakeHq();
    const req = (await (backend as never as { opts: { session: { getContext(): Promise<{ request: { post: ReturnType<typeof vi.fn> } }> } } }).opts.session.getContext()).request;
    req.post.mockImplementationOnce(async () => ({ status: () => 200, text: async () => JSON.stringify({ form_id: 'f', cases: [] }) }));
    await expect(backend.seedCases({ domain: 'd', cases: [HH] })).rejects.toThrow(/returned no case for HH-1/);
  });

  it('surfaces an HQ refusal with its body', async () => {
    const { backend } = fakeHq();
    const req = (await (backend as never as { opts: { session: { getContext(): Promise<{ request: { post: ReturnType<typeof vi.fn> } }> } } }).opts.session.getContext()).request;
    req.post.mockImplementationOnce(async () => ({ status: () => 400, text: async () => '{"error": "Error in row 1: owner_id required"}' }));
    await expect(backend.seedCases({ domain: 'd', cases: [HH] })).rejects.toThrow(/returned 400.*owner_id required/);
  });

  it('reads a real test-seed-plan.md and leaves its update blocks unapplied', async () => {
    const { backend, posts } = fakeHq();
    const plan = path.join(__dirname, '..', '..', '..', 'fixtures', 'test-seed-plan', 'kaduna-graduation-20261105-1840.md');
    const r = await backend.seedCases({ domain: 'd', seed_plan_path: plan });
    // KG2-HH-1A-6 / KG2-HH-2A-1 are described only in prose, so their
    // participants are blocked; everything else is created, groups before businesses.
    expect(r.blocked.map((b) => b.external_id)).toEqual(['KG2-HH-1A-6-P1', 'KG2-HH-1A-6-P2', 'KG2-HH-2A-1-P1']);
    expect(r.created).toHaveLength(15);
    const order = posts.flatMap((p) => p.body.map((b) => b.external_id));
    expect(order.indexOf('KG2-G-1A-1')).toBeLessThan(order.indexOf('KG2-B-1A-1'));
    expect(r.update_blocks_not_applied).toHaveLength(5);
  });

  it('wants exactly one of cases / seed_plan_path', async () => {
    const { backend } = fakeHq();
    await expect(backend.seedCases({ domain: 'd' })).rejects.toThrow(/exactly one/);
  });

  it('sends a caller hq-key reference as the key, under ACE\'s username', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hqkey-'));
    const prev = process.env.ACE_HQ_KEY_DIR;
    process.env.ACE_HQ_KEY_DIR = dir;
    try {
      const { saveHqKey } = await import('../../../../lib/hq-api-key-store.js');
      saveHqKey('seed-kaduna', 'scopedkey');
      const { backend, posts } = fakeHq();
      await backend.seedCases({ domain: 'd', cases: [HH], api_key: 'hq-key:seed-kaduna' });
      expect(posts[0].auth).toBe('ApiKey ace@dimagi-ai.com:scopedkey');
    } finally {
      if (prev === undefined) delete process.env.ACE_HQ_KEY_DIR;
      else process.env.ACE_HQ_KEY_DIR = prev;
    }
  });
});

describe('CommCareBackend.findCasesByExternalId', () => {
  it('uses the DB-backed ext read and splits found from missing', async () => {
    const { backend, gets } = fakeHq({ 'HH-1': { case_id: 'c1', case_type: 'household' } });
    const r = await backend.findCasesByExternalId({ domain: 'd', external_ids: ['HH-1', 'HH 2/x', 'HH-1'] });
    expect(gets).toEqual([
      'https://www.commcarehq.org/a/d/api/case/v2/ext/HH-1/',
      'https://www.commcarehq.org/a/d/api/case/v2/ext/HH%202%2Fx/',
    ]);
    expect(r.found.map((f) => [f.external_id, f.case_id, f.case_type])).toEqual([['HH-1', 'c1', 'household']]);
    expect(r.missing).toEqual(['HH 2/x']);
  });
});
