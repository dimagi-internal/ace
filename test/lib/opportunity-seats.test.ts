/**
 * An opportunity's `total_budget` must seat every worker the run will claim
 * with, not just one (ace#3403).
 *
 * Repro: kaduna-graduation/20261105-1840, enumerator opp
 * 91a133e1-f157-4227-b516-c18ad1495cb5. Units 100/150/100 at amount 1000 +
 * org_amount 100 → one worker reserves 350 × 1100 = 385000, and the PDD's
 * per-role figure was exactly 385000. Connect reserves each claimant's full
 * per-user limit at claim time and answers OPPORTUNITY_FULL when
 * `remaining_budget < budget_per_user()`
 * (dimagi/commcare-connect@fef43b8 opportunity/api/views/mobile.py:106-107),
 * so ACE Test 4 claimed and the requester's claim failed.
 */
import { describe, expect, it } from 'vitest';

import {
  assertSeatsInvitedLogins,
  OpportunitySeatsError,
  planOpportunityBudget,
  seatsFunded,
} from '../../lib/opportunity-seats';

const KADUNA_ENUMERATOR_UNITS = [
  { name: 'household', amount: 1000, org_amount: 100, max_total: 100 },
  { name: 'member', amount: 1000, org_amount: 100, max_total: 150 },
  { name: 'followup', amount: 1000, org_amount: 100, max_total: 100 },
];

describe('seatsFunded', () => {
  it('reads the repro budget as exactly one seat', () => {
    expect(seatsFunded(385000, KADUNA_ENUMERATOR_UNITS)).toBe(1);
  });

  it('floors partial seats — Connect refuses a claim the remainder cannot fully reserve', () => {
    expect(seatsFunded(385000 * 2 - 1, KADUNA_ENUMERATOR_UNITS)).toBe(1);
  });

  it('is unbounded for a zero-cost opportunity', () => {
    expect(seatsFunded(0, [{ amount: 0, max_total: 5 }])).toBe(Infinity);
  });
});

describe('planOpportunityBudget', () => {
  it('does not take the PDD figure when it seats fewer than the run claims with', () => {
    const plan = planOpportunityBudget({
      paymentUnits: KADUNA_ENUMERATOR_UNITS,
      pddBudget: 385000,
      testLogins: 2, // ${ACE_E2E_PHONE} + the requester invited at her request
    });
    expect(plan.per_worker_reservation).toBe(385000);
    expect(plan.seats).toBe(3); // FUND_USERS floor beats 0 + 2
    expect(plan.total_budget).toBe(385000 * 3);
    expect(plan.source).toBe('seats');
    expect(plan.seats_funded).toBeGreaterThanOrEqual(2);
  });

  it('seats the PDD head-count plus every test login', () => {
    const plan = planOpportunityBudget({
      paymentUnits: KADUNA_ENUMERATOR_UNITS,
      pddBudget: 385000,
      pddHeadCount: 10,
      testLogins: 2,
    });
    expect(plan.seats).toBe(12);
    expect(plan.total_budget).toBe(385000 * 12);
  });

  it('keeps a PDD figure that already seats more', () => {
    const plan = planOpportunityBudget({
      paymentUnits: KADUNA_ENUMERATOR_UNITS,
      pddBudget: 385000 * 20,
      pddHeadCount: 10,
      testLogins: 1,
    });
    expect(plan.total_budget).toBe(385000 * 20);
    expect(plan.source).toBe('pdd');
    expect(plan.seats_funded).toBe(20);
  });

  it('honours a custom FUND_USERS floor', () => {
    const plan = planOpportunityBudget({
      paymentUnits: KADUNA_ENUMERATOR_UNITS,
      testLogins: 1,
      fundUsersFloor: 5,
    });
    expect(plan.seats).toBe(5);
  });

  it('rejects a non-integer or negative seat count', () => {
    expect(() =>
      planOpportunityBudget({ paymentUnits: KADUNA_ENUMERATOR_UNITS, testLogins: -1 }),
    ).toThrow(OpportunitySeatsError);
    expect(() =>
      planOpportunityBudget({ paymentUnits: KADUNA_ENUMERATOR_UNITS, testLogins: 1, pddHeadCount: 2.5 }),
    ).toThrow(OpportunitySeatsError);
  });
});

describe('assertSeatsInvitedLogins', () => {
  it('refuses the repro budget for two invited logins', () => {
    expect(() => assertSeatsInvitedLogins(385000, KADUNA_ENUMERATOR_UNITS, 2)).toThrow(
      OpportunitySeatsError,
    );
    try {
      assertSeatsInvitedLogins(385000, KADUNA_ENUMERATOR_UNITS, 2);
    } catch (e) {
      const err = e as OpportunitySeatsError;
      expect(err.message).toMatch(/OPPORTUNITY_FULL/);
      expect(err.message).toMatch(/770000/);
    }
  });

  it('passes when every invited login has a seat', () => {
    expect(() => assertSeatsInvitedLogins(385000 * 2, KADUNA_ENUMERATOR_UNITS, 2)).not.toThrow();
  });

  it('passes a free opportunity', () => {
    expect(() => assertSeatsInvitedLogins(0, [{ amount: 0, max_total: 3 }], 4)).not.toThrow();
  });
});
