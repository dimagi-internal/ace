/**
 * Raising an opportunity's total budget: nothing reaches Connect's budget form unless the person ACE
 * is working for approved exactly that raise, once.
 *
 * Both outside systems are strict fakes. Connect: `add_budget_new_users` (dimagi/commcare-connect
 * `AddBudgetNewUsersForm`), which itself accepts a LOWER total. canopy-web: act-as-you requests
 * (`apps/approvals/api_act_as.py`), whose approval hands over its token on the first read only.
 */
import { describe, it, expect } from 'vitest';
import type { APIRequestContext } from 'playwright';
import { PlaywrightBackend } from '../../../../mcp/connect/backends/playwright.js';
import { CompositeBackend } from '../../../../mcp/connect/backends/composite.js';
import { CanopyBudgetConfirmations, confirmationText, planBudgetRaise } from '../../../../mcp/connect/budget-raise.js';
import { readRepo } from '../../../helpers/repo';

const ORG = 'my-pm-org';
const OPP = 'dbff56e1-c3e9-4fd6-8e32-6d794663626b';
const OTHER = '11111111-c3e9-4fd6-8e32-6d794663626b';
const PERSON = 'person@example.org';

/** canopy-web, as far as this tool sees it. */
class FakeCanopy {
  rows = new Map<string, { status: string; reason: string; bound_actions: unknown; read: boolean }>();
  refuse?: { status: number; detail: string };
  calls = 0;
  fetch = (async (url: string, init: RequestInit) => {
    this.calls++;
    const m = /^https:\/\/canopy\.dimagi\.com\/api\/me\/act-as-requests\/(.*)$/.exec(url);
    if (!m || (init.headers as Record<string, string>).Authorization !== 'Bearer turn-login') return Response.json({}, { status: 401 });
    if (init.method === 'POST' && m[1] === '') {
      if (this.refuse) return Response.json({ detail: this.refuse.detail }, { status: this.refuse.status });
      const body = JSON.parse(String(init.body));
      if (body.reason.length > 500 || body.scope !== 'read') return Response.json({}, { status: 422 });
      const id = `00000000-0000-4000-8000-${String(this.rows.size + 1).padStart(12, '0')}`;
      this.rows.set(id, { status: 'pending', reason: body.reason.split(/\s+/).join(' '), bound_actions: body.bound_actions, read: false });
      return Response.json({ id, status: 'pending', approve_url: `https://canopy.dimagi.com/w/team/approvals/${id}`, expires_at: 'soon' }, { status: 201 });
    }
    const row = this.rows.get(m[1].replace(/\/stop$/, ''));
    if (!row) return Response.json({}, { status: 404 });
    if (m[1].endsWith('/stop')) return Response.json({});
    const token = row.status === 'approved' && !row.read ? 'person-token' : null;
    if (token) row.read = true;
    return Response.json({ ...row, person: PERSON, approved_at: '2026-12-27T10:00:00Z', token });
  }) as unknown as typeof fetch;
  approve(id: string) {
    this.rows.get(id)!.status = 'approved';
  }
}

interface World {
  totals: Record<string, number | null>;
  posts: Array<{ url: string; form: Record<string, string> }>;
  onPost?: (opp: string, total: number) => { status?: number; error?: string } | void;
}

function setup(over: { program?: { budget: number; allocated: number } | null; onPost?: World['onPost'] } = {}) {
  const canopy = new FakeCanopy();
  const connect: World = { totals: { [OPP]: 1000, [OTHER]: 1000 }, posts: [], onPost: over.onPost };
  const formHtml = (opp: string, error = '') =>
    `<form id="form-content" hx-headers='{"X-CSRFToken": "tok"}'><input type="hidden" name="csrfmiddlewaretoken" value="tok">` +
    `<div id="div_id_add_users"><input type="number" name="add_users"></div>` +
    `<div id="div_id_total_budget"><input type="number" name="total_budget"${connect.totals[opp] === null ? '' : ` value="${connect.totals[opp]}"`}>${error ? `<p id="error_1_id_total_budget" class="text-red-500"><strong>${error}</strong></p>` : ''}</div></form>`;
  const res = (status: number, body: string, headers = {}) => ({ status: () => status, headers: () => headers, url: () => '', text: async () => body });
  const request = {
    get: async (url: string) => res(200, formHtml(url.split('/')[4])),
    post: async (url: string, opts: { form: Record<string, string> }) => {
      connect.posts.push({ url, form: opts.form });
      const opp = url.split('/')[4];
      const total = Number(opts.form.total_budget);
      const said = connect.onPost?.(opp, total);
      if (said?.status) return res(said.status, 'broken');
      if (said?.error) return res(200, formHtml(opp, said.error));
      if (!said) connect.totals[opp] = connect.onPost ? connect.totals[opp] : total;
      return res(200, '', { 'hx-redirect': '/next' });
    },
  } as unknown as APIRequestContext;
  const b = new PlaywrightBackend({
    baseUrl: 'https://connect.dimagi.com', csrfToken: 'stale', request,
    budgetConfirmations: new CanopyBudgetConfirmations({ fetch: canopy.fetch, login: () => 'turn-login' }),
  });
  const program = over.program === undefined ? { budget: 5000, allocated: 2000 } : over.program;
  b.getOpportunity = (async () => ({ name: 'Bednet check', currency: 'NGN', program_name: 'Malaria' })) as never;
  // One worker costs 10 x (15 + 5) = 200.
  b.listPaymentUnits = (async () => ({ payment_units: [{ amount: 15, org_amount: 5, max_total: 10 }] })) as never;
  b.listPrograms = (async () => ({ programs: program ? [{ id: 'p1', name: 'Malaria' }, { id: 'p2', name: 'Malaria 2' }] : [] })) as never;
  b.getProgram = (async ({ program_id }: { program_id: string }) =>
    program_id === 'p1' ? { budget: program!.budget, allocated_budget: program!.allocated } : { budget: 1, allocated_budget: 1 }) as never;
  const ask = (to: number, opp = OPP) => b.requestBudgetRaise({ organization_slug: ORG, opportunity_id: opp, new_total_budget: to });
  const raise = (to: number, confirmation_id: string, opp = OPP) =>
    b.raiseOpportunityBudget({ organization_slug: ORG, opportunity_id: opp, new_total_budget: to, confirmation_id });
  const approved = async (to: number, opp = OPP) => {
    const { confirmation_id } = await ask(to, opp);
    canopy.approve(confirmation_id);
    return confirmation_id;
  };
  return { b, canopy, connect, ask, raise, approved };
}

describe('asking for a budget raise', () => {
  it('shows the totals, the difference, the currency and what it buys, and changes nothing', async () => {
    const { ask, connect, canopy } = setup();
    const r = await ask(1500);
    expect(r).toMatchObject({
      current_total_budget: 1000, new_total_budget: 1500, increase: 500, currency: 'NGN',
      buys: { cost_per_worker: 200, workers_before: 5, workers_after: 7, visits_before: 50, visits_after: 70 },
      program: { budget: 5000, allocated_budget: 2000, left_after: 2500 },
    });
    expect(canopy.rows.get(r.confirmation_id)!.reason).toBe(r.asked);
    expect(r.asked).toContain(`from 1,000 NGN to 1,500 NGN (+500 NGN) on Connect opportunity ${OPP} "Bednet check"`);
    expect(connect.posts).toEqual([]);
  });

  it('takes an increase instead of a total, but not both or neither', async () => {
    const { b } = setup();
    const base = { organization_slug: ORG, opportunity_id: OPP };
    expect((await b.requestBudgetRaise({ ...base, increase: 200 })).new_total_budget).toBe(1200);
    await expect(b.requestBudgetRaise(base)).rejects.toMatchObject({ code: 'bad_request' });
    await expect(b.requestBudgetRaise({ ...base, increase: 200, new_total_budget: 1200 })).rejects.toMatchObject({ code: 'bad_request' });
  });

  it('is refused when the turn has no person behind it', async () => {
    const { ask, canopy } = setup();
    canopy.refuse = { status: 403, detail: 'a schedule started this turn' };
    await expect(ask(1500)).rejects.toMatchObject({ code: 'nobody_to_confirm', message: expect.stringContaining('a schedule started this turn') });
  });

  it('says so when the pay or the program figures cannot be read, rather than guessing', async () => {
    const { b, ask } = setup({ program: null });
    b.listPaymentUnits = (async () => ({ payment_units: [{ amount: 15, max_total: 10 }] })) as never;
    const r = await ask(1500);
    expect([r.buys, r.program]).toEqual([null, null]);
    expect(r.asked).toContain('What it buys could not be read.');
  });

  it('keeps the words within what canopy shows, whatever the name', () => {
    const preview = planBudgetRaise(
      { opportunity_id: OPP, name: 'x\n'.repeat(300), currency: 'NGN', current_total: 8_000_000_000_000_000, payment_units: [{ amount: 1, org_amount: 0, max_total: 1 } as never] },
      { increase: 1_000_000_000_000 },
    );
    expect(confirmationText(preview).length).toBeLessThanOrEqual(500);
    expect(confirmationText(preview)).not.toContain('\n');
  });
});

describe('raising it', () => {
  it('raises once the person approved, and reports what Connect then says', async () => {
    const { raise, approved, connect } = setup();
    const r = await raise(1500, await approved(1500));
    expect(connect.posts).toEqual([
      { url: `/a/${ORG}/opportunity/${OPP}/add_budget_new_users`, form: { csrfmiddlewaretoken: 'tok', add_users: '', total_budget: '1500' } },
    ]);
    expect(r).toMatchObject({ read_back_total_budget: 1500, matches: true, approved_by: PERSON });
    expect(JSON.stringify(r)).not.toContain('person-token');
  });

  it.each([
    ['pending', 'the person has not approved it yet'],
    ['declined', 'the confirmation is declined'],
    ['expired', 'the confirmation is expired'],
    ['stopped', 'the confirmation is stopped'],
  ])('is refused on a %s confirmation, saying which', async (status, said) => {
    const { ask, raise, canopy, connect } = setup();
    const { confirmation_id } = await ask(1500);
    canopy.rows.get(confirmation_id)!.status = status;
    await expect(raise(1500, confirmation_id)).rejects.toMatchObject({ code: 'not_confirmed', message: expect.stringContaining(said) });
    expect(connect.posts).toEqual([]);
  });

  it.each([['none', undefined, 0], ['made up', 'yes', 0], ['a path to some other page', '../../agents/ace', 0], ['unknown to canopy', OTHER, 1]])(
    'is refused with a confirmation that is %s', async (_, id, lookups) => {
    const { raise, connect, canopy } = setup();
    await expect(raise(1500, id as string)).rejects.toMatchObject({ code: 'not_confirmed' });
    expect(canopy.calls).toBe(lookups);
    expect(connect.posts).toEqual([]);
  });

  it('a confirmation for one amount is no good for another', async () => {
    const { raise, approved, connect } = setup();
    await expect(raise(1501, await approved(1500))).rejects.toMatchObject({ code: 'confirmation_mismatch' });
    expect(connect.posts).toEqual([]);
  });

  it('a confirmation for one opportunity is no good for another', async () => {
    const { raise, approved, connect } = setup();
    await expect(raise(1500, await approved(1500), OTHER)).rejects.toMatchObject({ code: 'confirmation_mismatch' });
    expect(connect.posts).toEqual([]);
  });

  it('a confirmation is void once the current total has moved', async () => {
    const { raise, approved, connect } = setup();
    const id = await approved(1500);
    connect.totals[OPP] = 1200;
    await expect(raise(1500, id)).rejects.toMatchObject({ code: 'confirmation_mismatch' });
    expect(connect.posts).toEqual([]);
  });

  it('a confirmation is good once, even when the total is back where it was', async () => {
    const { raise, approved, connect } = setup();
    const id = await approved(1500);
    await raise(1500, id);
    connect.totals[OPP] = 1000;
    await expect(raise(1500, id)).rejects.toMatchObject({ code: 'confirmation_already_used' });
    expect(connect.posts).toHaveLength(1);
  });

  it('an approval of the same words for some other permission does not count', async () => {
    const { raise, approved, canopy, connect } = setup();
    const id = await approved(1500);
    canopy.rows.get(id)!.bound_actions = [];
    await expect(raise(1500, id)).rejects.toMatchObject({ code: 'confirmation_mismatch' });
    expect(connect.posts).toEqual([]);
  });
});

describe('only a raise, within the program budget', () => {
  it.each([999, 1000])('refuses a new total of %i when it is 1000 now', async (to) => {
    const { ask, raise, canopy, connect } = setup();
    await expect(ask(to)).rejects.toMatchObject({ code: 'not_a_raise' });
    await expect(raise(to, OTHER)).rejects.toMatchObject({ code: 'not_a_raise' });
    expect([canopy.rows.size, connect.posts.length]).toEqual([0, 0]);
  });

  it('allows a raise that uses the program budget up, and refuses one unit more', async () => {
    const { ask, raise } = setup({ program: { budget: 2500, allocated: 2000 } });
    expect((await ask(1500)).program!.left_after).toBe(0);
    await expect(ask(1501)).rejects.toMatchObject({ code: 'over_program_budget' });
    await expect(raise(1501, OTHER)).rejects.toMatchObject({ code: 'over_program_budget' });
  });

  it('refuses when Connect shows no current total', async () => {
    const { ask, connect } = setup();
    connect.totals[OPP] = null;
    await expect(ask(1500)).rejects.toMatchObject({ code: 'current_total_unknown' });
  });
});

describe('what Connect says afterwards', () => {
  it('Connect refusing the total is an error in its own words, with the total as it stands', async () => {
    const { raise, approved } = setup({ program: null, onPost: () => ({ error: 'Total budget exceeds program budget.' }) });
    await expect(raise(1500, await approved(1500))).rejects.toThrow(/Total budget exceeds program budget\..*Connect now says 1000 NGN/s);
  });

  it('a server error whose change landed anyway is reported as the raise it was', async () => {
    const w = setup({ onPost: (opp, total) => { w.connect.totals[opp] = total; return { status: 502 }; } });
    expect(await w.raise(1500, await w.approved(1500))).toMatchObject({ matches: true, read_back_total_budget: 1500 });
  });

  it('says so plainly when the total read back is not the one asked for', async () => {
    const w = setup({ onPost: (opp) => { w.connect.totals[opp] = 1400; } });
    const r = await w.raise(1500, await w.approved(1500));
    expect(r).toMatchObject({ matches: false, read_back_total_budget: 1400 });
    expect(r.message).toContain('Connect now says 1400 NGN');
  });
});

describe('no way round it', () => {
  it('one method posts the budget form, and no other tool takes a budget for an existing opportunity', () => {
    const src = readRepo('mcp/connect/backends/playwright.ts');
    expect(src.match(/\/add_budget_new_users`/g)).toHaveLength(1);
    expect(src.match(/total_budget: String\(/g)).toHaveLength(1);
    const server = readRepo('mcp/connect-server.ts');
    const update = server.slice(server.indexOf("'connect_update_opportunity',"));
    expect(update.slice(0, update.indexOf('runAtom('))).not.toMatch(/budget:/);
  });

  it('the composite client routes both steps, and the tenancy guard covers them', async () => {
    const { b } = setup();
    const composite = new CompositeBackend({ rest: b as never, playwright: b });
    expect((await composite.requestBudgetRaise({ organization_slug: ORG, opportunity_id: OPP, increase: 1 })).increase).toBe(1);
    await expect(composite.raiseOpportunityBudget({ organization_slug: ORG, opportunity_id: OPP, new_total_budget: 1500, confirmation_id: OTHER }))
      .rejects.toMatchObject({ code: 'not_confirmed' });
    const rule = JSON.parse(readRepo('config/tenancy-targets.json')).rules.find((t: { name: string }) => t.name === 'connect-org-writes');
    for (const t of ['request_budget_raise', 'raise_opportunity_budget']) expect(`mcp__plugin_ace_ace-connect__connect_${t}`).toMatch(new RegExp(rule.tool_pattern));
  });
});
