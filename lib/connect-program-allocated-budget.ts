/**
 * Connect's OWN Σ of a program's opportunity budgets, read off the
 * program-manager home page (`/a/<org>/program/`).
 *
 * Why this exists: the per-opportunity sum (`connect_list_opportunities`
 * `summarize_by_program`) can never place a `setup_incomplete` opportunity —
 * Connect redirects its dashboard to the payment-unit wizard, so no read
 * surface states its program or budget (ace#1637). ONE abandoned half-built
 * opportunity anywhere in the org therefore made Σ unknown for EVERY program
 * in it, and blocked e.g. the Edesia demo reset on program 380 because of a
 * turmeric run's opportunity in a different program.
 *
 * The PM home renders, per program card, "Allocated Budget" =
 * Σ(total_budget) over the program's opportunities held by an org with a
 * program application (`program_manager_home`:
 * `Sum("program__opportunity__total_budget", filter=Q(program__opportunity__organization=F("organization")))`
 * summed over the program's applications). An opportunity can only be created
 * for a holding org with an ACCEPTED application, so that is every
 * opportunity of the program — setup-incomplete ones included, which is the
 * point. The create API's own check (`Opportunity.objects.filter(program=…)
 * .aggregate(Sum("total_budget"))`) counts the same rows.
 *
 * The program's `/program/<id>/view` opportunity list would be the other
 * program-scoped surface, but it 500s on connect.dimagi.com (its template
 * `opportunity/opportunity_list.html` no longer exists; probed 2026-12-05).
 */

export interface ProgramAllocatedBudget {
  /** "Budget" on the program card, as Connect rendered it. */
  budget?: number;
  /** "Allocated Budget" on the program card: Connect's Σ over the program's opportunities. */
  allocated_budget?: number;
}

const UUID_EDIT_LINK = /\/program\/([0-9a-f-]{36})\/edit/g;

function cardValue(text: string, label: string): number | undefined {
  // `<h6>Allocated Budget</h6><p>8,205,000 NGN</p>` → text "Allocated Budget 8,205,000 NGN"
  const re = new RegExp(`(?:^|\\s)${label}\\s+([0-9][0-9,]*)(?:\\.\\d+)?\\b`);
  const m = text.match(re);
  if (!m) return undefined;
  const n = Number(m[1].replace(/,/g, ''));
  return Number.isFinite(n) ? n : undefined;
}

/**
 * The program's card, from its `/program/<id>/edit` link up to the next
 * program's edit link. Returns `{}` (both undefined) when the card is not on
 * the page — undefined means unknown, never zero.
 */
export function parseProgramAllocatedBudget(html: string, programId: string): ProgramAllocatedBudget {
  const marker = `/program/${programId}/edit`;
  const start = html.indexOf(marker);
  if (start < 0) return {};
  let end = html.length;
  for (const m of html.matchAll(UUID_EDIT_LINK)) {
    if ((m.index ?? 0) > start && m[1] !== programId) { end = m.index!; break; }
  }
  const card = html
    .slice(start, end)
    .replace(/<select[\s\S]*?<\/select>/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ');
  return { budget: cardValue(card, 'Budget'), allocated_budget: cardValue(card, 'Allocated Budget') };
}
