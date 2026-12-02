# simulated-execution — change history

History for [`SKILL.md`](SKILL.md), kept out of the skill body so it is not loaded on every invocation. Append new rows here.

## Change Log

| Date | Change | Author |
|------|--------|--------|
| 2026-10-21 | One synthetic programme holds visits AND supply chain (Steps 1-3 move to Phase 9 S0b, before supply-chain-setup); manifest carries geography and handovers at the PDD's share; workers carry a float (`planWorkerTopUps`); a dispensing rule reads the handovers (write-all, rule, read-all); programme + partner + worker reports; `assessSupplyMotion` gate; summary links the supply pages (owner audit of connect-fi/20261018-1440, ace#3265) | ACE |
| 2026-10-19 | `template_workflow` defaults to `cascade.programme_report` (the worker review is never history-eligible); Step 3 creates the labs-only opportunity first and generates into it, never into the real Phase 4 opportunity; Step 4 repoints the linked clone at the synthetic opportunity (ace#3263) | ACE |
| 2026-10-19 | Step 3a: per-worker, per-week issue events from each commodity's declared `issue_event` drive the week's distribution (`week_activity`), generated from the PDD's eligibility share because the synthetic stream carries no per-form visits (ace#3216) | ACE |
| 2026-10-18 | Initial version (optional-track PR10): backdated N-week simulation on a labs-only copy under the ACE winner, weekly stock and saved report runs, one review per week | ACE |
