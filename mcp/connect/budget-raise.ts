/**
 * Raising a live opportunity's `total_budget`: what is asked, what the person confirms, and the
 * check that they confirmed it. `PlaywrightBackend.raiseOpportunityBudget` is the only code that
 * posts the raise, and it cannot reach the POST without `BudgetConfirmations.spend`.
 *
 * The confirmation is canopy's act-as-you request (dimagi/canopy-web@f5695c6d
 * `apps/approvals/api_act_as.py`, `apps/harness/act_as.py`), because of what it already guarantees:
 * canopy-web works out WHO started the turn, refuses when nobody did (a schedule, a stored token, an
 * unverified or read-only sender), shows that person our words verbatim, takes their passkey, and
 * hands the asking agent a token once only. ACE does not want the permission, so it is bound to one
 * read ACE can already do, and the token is dropped unused. What counts is the record that this
 * person approved these exact words, and that the once-only read makes it good for one raise.
 */
import { ACE_SLUG, DEFAULT_CANOPY_WEB_API_URL, canopyIdentity, resetCanopyTokenCache } from '../../lib/ace-canopy-pat.js';
import { seatsFunded } from '../../lib/opportunity-seats.js';
import { ConnectError } from './errors.js';
import { minBudgetForOneUser } from './opportunity-capacity.js';
import type { PaymentUnit } from './types.js';

export type BudgetRaiseRefusal =
  | 'bad_request'
  | 'current_total_unknown'
  | 'not_a_raise'
  | 'over_program_budget'
  | 'nobody_to_confirm'
  | 'confirmation_unavailable'
  | 'not_confirmed'
  | 'confirmation_mismatch'
  | 'confirmation_already_used';

/** Refused before anything was sent to Connect. */
export class BudgetRaiseRefusedError extends ConnectError {
  retryable = false;
  constructor(public code: BudgetRaiseRefusal, detail: string) {
    super(`Budget not changed: ${detail}`);
  }
  toJSON() {
    return { error: 'budget_raise_refused' as const, code: this.code, message: this.message, retryable: false as const };
  }
}

export interface BudgetRaiseFacts {
  opportunity_id: string;
  name: string;
  currency: string;
  current_total: number;
  payment_units: PaymentUnit[];
  /** undefined: ACE could not read the program's figures, so only Connect's own check applies. */
  program?: { name: string; budget: number; allocated_budget: number };
}

export interface BudgetRaisePreview {
  opportunity_id: string;
  opportunity_name: string;
  currency: string;
  current_total_budget: number;
  new_total_budget: number;
  increase: number;
  /** What each total pays for if every worker does their full limit; null when Connect's page does not show the pay. */
  buys: { cost_per_worker: number; workers_before: number; workers_after: number; visits_before: number; visits_after: number } | null;
  program: { name: string; budget: number; allocated_budget: number; left_after: number } | null;
}

function buys(units: PaymentUnit[], before: number, after: number): BudgetRaisePreview['buys'] {
  const known: Array<{ amount: number; org_amount: number; max_total: number }> = [];
  for (const { amount, org_amount, max_total } of units) {
    if (amount === undefined || org_amount === undefined || max_total === undefined) return null;
    known.push({ amount, org_amount, max_total });
  }
  const cost = minBudgetForOneUser(known);
  if (cost <= 0) return null;
  const visits = known.reduce((n, u) => n + u.max_total, 0);
  const [b, a] = [seatsFunded(before, known), seatsFunded(after, known)];
  return { cost_per_worker: cost, workers_before: b, workers_after: a, visits_before: b * visits, visits_after: a * visits };
}

/** Work out the raise, refusing anything that is not one. */
export function planBudgetRaise(f: BudgetRaiseFacts, ask: { new_total_budget?: number; increase?: number }): BudgetRaisePreview {
  if ((ask.new_total_budget === undefined) === (ask.increase === undefined)) {
    throw new BudgetRaiseRefusedError('bad_request', 'give either new_total_budget or increase, not both.');
  }
  const total = ask.new_total_budget ?? f.current_total + ask.increase!;
  if (!Number.isSafeInteger(total)) {
    throw new BudgetRaiseRefusedError('bad_request', `the new total must be a whole number of ${f.currency || 'currency units'}, got ${total}.`);
  }
  if (total <= f.current_total) {
    throw new BudgetRaiseRefusedError('not_a_raise', `${total} is not more than the current total ${f.current_total}. This tool only raises.`);
  }
  const increase = total - f.current_total;
  let program: BudgetRaisePreview['program'] = null;
  if (f.program) {
    const left_after = f.program.budget - f.program.allocated_budget - increase;
    if (left_after < 0) {
      throw new BudgetRaiseRefusedError(
        'over_program_budget',
        `it would put program "${f.program.name}" ${-left_after} ${f.currency} over its budget of ${f.program.budget} ` +
          `(${f.program.allocated_budget} is already given to its opportunities).`,
      );
    }
    program = { ...f.program, left_after };
  }
  return {
    opportunity_id: f.opportunity_id,
    opportunity_name: f.name,
    currency: f.currency,
    current_total_budget: f.current_total,
    new_total_budget: total,
    increase,
    buys: buys(f.payment_units, f.current_total, total),
    program,
  };
}

/** canopy-web keeps at most this much of a reason. */
const REASON_MAX = 500;
const NAME_MAX = 60;
const num = (n: number) => n.toLocaleString('en-US');

/**
 * The one line the person reads and approves. It is rebuilt from a fresh read of Connect when the
 * raise is made and must match word for word, so a different opportunity, a different amount, or a
 * current total that has moved since all void the confirmation. Figures come before the name, which
 * is free text other people wrote.
 */
export function confirmationText(p: BudgetRaisePreview): string {
  const cur = p.currency ? ` ${p.currency}` : '';
  const name = p.opportunity_name.replace(/\s+/g, ' ').trim();
  const effect = p.buys
    ? `Workers it can pay at their full limit: ${num(p.buys.workers_before)} to ${num(p.buys.workers_after)}; visits: ${num(p.buys.visits_before)} to ${num(p.buys.visits_after)}.`
    : 'What it buys could not be read.';
  const text =
    `Raise the total budget from ${num(p.current_total_budget)}${cur} to ${num(p.new_total_budget)}${cur} (+${num(p.increase)}${cur}) ` +
    `on Connect opportunity ${p.opportunity_id} "${name.length > NAME_MAX ? `${name.slice(0, NAME_MAX - 3)}...` : name}". ${effect} ` +
    `Your approval is good for this one raise. The "GET" permission shown is only how canopy records it; ACE does not use it.`;
  if (text.length > REASON_MAX) throw new BudgetRaiseRefusedError('bad_request', `the confirmation text is ${text.length} characters; canopy shows at most ${REASON_MAX}.`);
  return text;
}

export interface ConfirmationRequest {
  confirmation_id: string;
  approve_url: string;
  expires_at: string;
}

export interface BudgetConfirmations {
  /** Ask the person this turn is for. Changes nothing in Connect. */
  request(text: string): Promise<ConfirmationRequest>;
  /** Use up the person's approval of exactly `text`, or throw. Returns who approved and when. */
  spend(confirmation_id: string, text: string): Promise<{ approved_by: string; approved_at: string }>;
}

/** The read the permission is bound to: ACE's own agent page, which ACE reads anyway. */
const BOUND = { kind: 'route', method: 'GET', path: `/api/agents/${ACE_SLUG}` } as const;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** ACE's canopy login for the turn running NOW: a later message is a new turn with a new login. */
function currentLogin(): string {
  resetCanopyTokenCache();
  const id = canopyIdentity();
  if (id.token === null) throw new BudgetRaiseRefusedError('nobody_to_confirm', `ACE has no canopy login to ask a person with. ${id.reason}`);
  return id.token;
}

export class CanopyBudgetConfirmations implements BudgetConfirmations {
  // The address is fixed, not `canopyApiBase()`: an environment variable must not be able to name
  // the server that says a person agreed.
  constructor(private deps: { fetch?: typeof fetch; login?: () => string } = {}) {}

  private async call(method: 'GET' | 'POST', path: string, body?: unknown): Promise<{ status: number; data: Record<string, unknown> }> {
    const login = (this.deps.login ?? currentLogin)();
    let res: Response;
    try {
      res = await (this.deps.fetch ?? fetch)(`${DEFAULT_CANOPY_WEB_API_URL}/api/me/act-as-requests/${path}`, {
        method,
        headers: { Authorization: `Bearer ${login}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
        redirect: 'error',
        signal: AbortSignal.timeout(30_000),
      });
    } catch (e) {
      throw new BudgetRaiseRefusedError('confirmation_unavailable', `canopy did not answer (${(e as Error).name}).`);
    }
    const data = await res.json().catch(() => null);
    return { status: res.status, data: data && typeof data === 'object' ? (data as Record<string, unknown>) : {} };
  }

  async request(text: string): Promise<ConfirmationRequest> {
    const { status, data } = await this.call('POST', '', { reason: text, scope: 'read', bound_actions: [BOUND] });
    if (status === 201 && typeof data.id === 'string' && typeof data.approve_url === 'string') {
      return { confirmation_id: data.id, approve_url: data.approve_url, expires_at: String(data.expires_at ?? '') };
    }
    const why = String(data.detail ?? `HTTP ${status}`);
    if (status === 403) throw new BudgetRaiseRefusedError('nobody_to_confirm', `canopy has no person to ask in this turn. ${why}`);
    throw new BudgetRaiseRefusedError('confirmation_unavailable', `canopy did not take the question. ${why}`);
  }

  async spend(confirmation_id: string, text: string): Promise<{ approved_by: string; approved_at: string }> {
    if (!UUID.test(confirmation_id ?? '')) {
      throw new BudgetRaiseRefusedError('not_confirmed', 'no confirmation. Ask with connect_request_budget_raise and wait for the person to approve.');
    }
    const { status, data } = await this.call('GET', confirmation_id);
    if (status === 404) throw new BudgetRaiseRefusedError('not_confirmed', 'canopy has no such confirmation for this conversation.');
    if (status !== 200) throw new BudgetRaiseRefusedError('confirmation_unavailable', `canopy could not read the confirmation (HTTP ${status}).`);
    if (data.status === 'pending') throw new BudgetRaiseRefusedError('not_confirmed', 'the person has not approved it yet.');
    if (data.status !== 'approved') throw new BudgetRaiseRefusedError('not_confirmed', `the confirmation is ${String(data.status)}. Ask again if the raise is still wanted.`);
    const token = data.token;
    // Reading an approval uses it up at canopy, whatever is decided below.
    const bound = data.bound_actions as Array<Record<string, unknown>> | undefined;
    const ours = Array.isArray(bound) && bound.length === 1 && bound[0].method === BOUND.method && bound[0].path === BOUND.path;
    if (data.reason !== text || !ours) {
      throw new BudgetRaiseRefusedError(
        'confirmation_mismatch',
        `the person approved something else. Approved: ${JSON.stringify(data.reason)}. Now asked: ${JSON.stringify(text)}. Ask again.`,
      );
    }
    if (typeof token !== 'string' || !token) {
      throw new BudgetRaiseRefusedError('confirmation_already_used', 'this confirmation was already used. Each raise needs its own.');
    }
    await this.call('POST', `${confirmation_id}/stop`).catch(() => undefined); // tidy up; the approval is spent either way
    return { approved_by: String(data.person ?? ''), approved_at: String(data.approved_at ?? '') };
  }
}
