# supply-chain-procure — change history

History for [`SKILL.md`](SKILL.md), kept out of the skill body so it is not loaded on every invocation. Append new rows here.

## Change Log

| Date | Change | Author |
|------|--------|--------|
| 2026-12-01 | § Partner-supplied sourcing: the skill is recorded as skipped with a reason, never half-run, and its QA and eval are not dispatched (ace#3347) | ACE |
| 2026-10-20 | Step 5 records `fx_rate_to_usd` (from the PDD budget rate) on every non-USD quote, without which `tender_compare` ranks nothing, and names the two shapes labs accepts for "price plus freight" (DAP + freight excluded is refused as double-charging) (ace#3262) | ACE |
| 2026-10-18 | Initial version (optional-track PR7): tender → quotes as stated → compare → award with rationale → close → contract under the runner's buyer of record | ACE |
