# supply-chain-setup — change history

History for [`SKILL.md`](SKILL.md), kept out of the skill body so it is not loaded on every invocation. Append new rows here.

## Change Log

| Date | Change | Author |
|------|--------|--------|
| 2026-12-01 | `sourcing` input and § Partner-supplied sourcing: the network and commodity are built, suppliers are skipped, and `products.supply_chain.sourcing` tells procure and fulfil (ace#3347) | ACE |
| 2026-10-21 | Simulated track builds on the visits' labs-only programme (`products.simulation.program_id`), declares Dimagi as runner there, gives stores coordinates and worker points the visit `opportunity_id` (owner audit of connect-fi/20261018-1440, ace#3265) | ACE |
| 2026-10-20 | Step 4 reads `supply_chain_org_list` first and skips the upsert when the row already matches: labs refuses even an identical upsert of an org that runs a programme, and a mismatched running org is a halt (ace#3261) | ACE |
| 2026-10-19 | Step 2 declares each commodity's `issue_event` (form + field + issue answers + eligibility share, or `per_enrolment` when the PDD says so) and optional `count_form` (ace#3216) | ACE |
| 2026-10-18 | Initial version (optional-track PR6): runner gate with self-serve declaration and winner-runs-procurement, registry build, deterministic source refs | ACE |
