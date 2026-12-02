# synthetic-data-generate-eval — change history

History for [`SKILL.md`](SKILL.md), kept out of the skill body so it is not loaded on every invocation. Append new rows here.

## Change Log

| Date | Change | Author |
|---|---|---|
| 2026-05-06 | Initial provisional rubric — Stage 4 of Plan B. | ACE team |
| 2026-05-29 | Add `data_plausibility` (0.25) out-of-chain fitness dimension — reads the ACTUAL generated records via `synthetic_local_record_dump` and judges whether they'd fool a domain expert, with a ≤3 hard-gate (`verdict: fail`) on schema-valid-but-garbage data. Reweight the conformance dims (record_count 0.30→0.20, form_schema 0.25→0.15, warning_honesty 0.20→0.15) to absorb it; weights still sum to 1.00. Closes the all-conformance gap flagged in `docs/superpowers/specs/2026-05-29-eval-fitness-gap.md`. | ACE team |
