/**
 * How many workers an opportunity's `total_budget` can SEAT, and the budget
 * that seats everyone the run will claim with (ace#3403).
 *
 * Connect reserves each claimant's FULL per-user limit at claim time and
 * answers `OPPORTUNITY_FULL` (400) when
 * `opportunity.remaining_budget < opportunity.budget_per_user()`
 * (dimagi/commcare-connect@fef43b8 `opportunity/api/views/mobile.py:106-107`;
 * `remaining_budget` / `claimed_budget` at `models.py:217-240`,
 * `budget_per_user` at `models.py:330-334`). So a budget is a whole number of
 * seats: `floor(total_budget / per_worker_reservation)`. A budget equal to one
 * reservation lets exactly one login claim; the second fails.
 *
 * `assertFundsAtLeastOneUser` (mcp/connect/opportunity-capacity.ts) is the
 * boundary guard for ONE seat. This module is the sizing rule above it: seats
 * = max(FUND_USERS, PDD head-count + every test login), budget =
 * max(PDD figure, reservation × seats), and a loud refusal when a budget seats
 * fewer than the logins the run invites.
 *
 * Observed: kaduna-graduation/20261105-1840, enumerator opp at 385000 = one
 * reservation of 350 × 1100; ACE Test 4 claimed, the requester could not.
 */
import { minBudgetForOneUser, type CapacityPaymentUnit } from '../mcp/connect/opportunity-capacity.js';

/** Step 4's smoke headroom: a fresh opportunity seats at least this many. */
export const FUND_USERS = 3;

export class OpportunitySeatsError extends Error {}

/** Whole workers `total_budget` seats. Infinity for a zero-cost opportunity. */
export function seatsFunded(total_budget: number, paymentUnits: CapacityPaymentUnit[]): number {
  const reservation = minBudgetForOneUser(paymentUnits);
  if (reservation <= 0) return Infinity;
  return Math.floor(total_budget / reservation);
}

export interface OpportunityBudgetInput {
  /** The payment units this opportunity will carry (amount + org_amount, max_total). */
  paymentUnits: CapacityPaymentUnit[];
  /** The PDD's budget figure for this opportunity / role, when it gives one. */
  pddBudget?: number | null;
  /** The PDD's worker head-count floor for this opportunity / role. */
  pddHeadCount?: number | null;
  /**
   * Every login the run will claim with: `${ACE_E2E_PHONE}`, each pool slot
   * Phase 6 checks out, any requester phone invited at their request.
   */
  testLogins: number;
  /** Override for Step 4's FUND_USERS floor. */
  fundUsersFloor?: number;
}

export interface OpportunityBudgetPlan {
  per_worker_reservation: number;
  seats: number;
  floor_budget: number;
  total_budget: number;
  /** `pdd` when the PDD figure already met the floor, else `seats`. */
  source: 'pdd' | 'seats';
  seats_funded: number;
}

function wholeCount(name: string, v: number | null | undefined): number {
  if (v == null) return 0;
  if (!Number.isInteger(v) || v < 0) {
    throw new OpportunitySeatsError(`${name} must be a non-negative integer, got ${v}`);
  }
  return v;
}

/** The `total_budget` an opportunity is created with. */
export function planOpportunityBudget(input: OpportunityBudgetInput): OpportunityBudgetPlan {
  const testLogins = wholeCount('testLogins', input.testLogins);
  const headCount = wholeCount('pddHeadCount', input.pddHeadCount);
  const fundUsers = wholeCount('fundUsersFloor', input.fundUsersFloor ?? FUND_USERS);
  const pdd = input.pddBudget ?? 0;

  const reservation = minBudgetForOneUser(input.paymentUnits);
  const seats = Math.max(fundUsers, headCount + testLogins);
  const floor = reservation * seats;
  const total_budget = Math.max(pdd, floor);
  const plan: OpportunityBudgetPlan = {
    per_worker_reservation: reservation,
    seats,
    floor_budget: floor,
    total_budget,
    source: pdd >= floor && pdd > 0 ? 'pdd' : 'seats',
    seats_funded: seatsFunded(total_budget, input.paymentUnits),
  };
  assertSeatsInvitedLogins(plan.total_budget, input.paymentUnits, testLogins);
  return plan;
}

/**
 * Refuse a `total_budget` that seats fewer workers than the logins the run
 * invites. Call it on the budget actually sent, and again before inviting an
 * extra login onto a live opportunity.
 */
export function assertSeatsInvitedLogins(
  total_budget: number,
  paymentUnits: CapacityPaymentUnit[],
  invitedLogins: number,
): void {
  const seats = seatsFunded(total_budget, paymentUnits);
  if (seats >= invitedLogins) return;
  const reservation = minBudgetForOneUser(paymentUnits);
  throw new OpportunitySeatsError(
    `total_budget ${total_budget} seats ${seats} worker(s) at a per-worker reservation of ` +
      `${reservation} (Σ max_total × (amount + org_amount)), but the run invites ${invitedLogins} ` +
      `login(s). Connect reserves each claimant's full limit and answers OPPORTUNITY_FULL to the ` +
      `next claim once remaining_budget < budget_per_user. Need total_budget ≥ ` +
      `${reservation * invitedLogins}.`,
  );
}
