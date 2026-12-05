import { describe, expect, it } from 'vitest';
import { parseProgramAllocatedBudget } from '../../lib/connect-program-allocated-budget.js';

const A = '80524134-4899-4daa-b5db-8ce470357307';
const B = 'd56dbf4b-3930-4994-a18e-94c9422dac50';
const card = (id: string, name: string, budget: string, allocated: string) => `
  <a hx-get="/a/ace-pm-org/program/${id}/edit">edit</a>
  <h3>${name}</h3><p>Budget is described in prose here 12 times</p>
  <select name="organization"><option value="x">Budget 999</option></select>
  <div class="infocard-dark"><h6>Budget</h6><p>${budget} NGN</p></div>
  <div class="infocard-dark"><h6 class="whitespace-nowrap">Allocated Budget</h6><p>${allocated} NGN</p></div>
  <p class="hint">Current Budget: ${allocated} NGN</p>`;

describe('parseProgramAllocatedBudget (PM home program card)', () => {
  const html = `<html>${card(B, 'Other', '33,000', '7,350')}${card(A, 'Community Kangaroo Care – Nigeria', '8,205,000', '8,205,000')}</html>`;

  it("reads this program's card, not a neighbour's", () => {
    expect(parseProgramAllocatedBudget(html, A)).toEqual({ budget: 8205000, allocated_budget: 8205000 });
    expect(parseProgramAllocatedBudget(html, B)).toEqual({ budget: 33000, allocated_budget: 7350 });
  });

  it('a program not on the page is unknown, never zero', () => {
    expect(parseProgramAllocatedBudget(html, '00000000-0000-0000-0000-000000000000')).toEqual({});
  });

  it('a card with no allocated figure leaves it undefined', () => {
    const h = `<a href="/a/o/program/${A}/edit"></a><h6>Budget</h6><p>10 NGN</p>`;
    expect(parseProgramAllocatedBudget(h, A).allocated_budget).toBeUndefined();
  });
});
