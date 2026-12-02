# opp-closeout — change history

History for [`SKILL.md`](SKILL.md), kept out of the skill body so it is not loaded on every invocation. Append new rows here.

## Change Log

| Date | Change | Author |
|------|--------|--------|
| 2026-04-28 | Replace HITL workaround with `connect_list_invoices` + `connect_get_invoice` (ace-connect 0.8.1). Note: invoice page shape was not yet probed at 0.8.1 ship; atoms return conservative defaults until the page has been observed live | ACE team |
| 2026-10-18 | Add `## Inputs` as parameters (`opportunity_id`, `organization_slug`, LLO) with run defaults; live-program mode reads the opportunity live and records outside the run. ace#3148. | ACE (build-vs-maintain audit) |
| 2026-05-08 | Add `## Decisions Log` section: 2 anchor rows (closeout-depth, learnings-summary-scope) + bar-criterion reference. Pairs with decisions-log PR #4 (Phase 3-10 writes). | ACE team (decisions-log PR #4) |
