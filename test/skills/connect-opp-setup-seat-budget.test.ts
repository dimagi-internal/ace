// connect-opp-setup sizes total_budget in SEATS, never the PDD figure alone (ace#3403).
//
// kaduna-graduation/20261105-1840: the multi-role Step 6 row took "the PDD's
// figure for that role", 385000 = one 350 × 1100 reservation, so the second
// claimant got OPPORTUNITY_FULL. These pins keep the skill routed through
// lib/opportunity-seats.ts.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const SKILL = readFileSync('skills/connect-opp-setup/SKILL.md', 'utf8');

describe('connect-opp-setup seat budget', () => {
  it('the multi-role Step 6 row sizes the budget with planOpportunityBudget', () => {
    const row = SKILL.split('\n').find((l) => l.startsWith('| 6 payment units + `total_budget` |'));
    expect(row).toBeDefined();
    expect(row).toMatch(/planOpportunityBudget/);
    expect(row).toMatch(/never taken alone/);
    expect(row).not.toMatch(/Budget: the PDD's figure for that role when it gives one;/);
  });

  it('Step 4 names seats, the helper and the invite-time check', () => {
    expect(SKILL).toMatch(/Seats, not one user \(ace#3403\)/);
    expect(SKILL).toMatch(/lib\/opportunity-seats\.ts/);
    expect(SKILL).toMatch(/assertSeatsInvitedLogins/);
  });
});
