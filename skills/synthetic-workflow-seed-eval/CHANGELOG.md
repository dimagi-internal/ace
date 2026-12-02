# synthetic-workflow-seed-eval — change history

History for [`SKILL.md`](SKILL.md), kept out of the skill body so it is not loaded on every invocation. Append new rows here.

## Change Log

| Date | Change | Author |
|---|---|---|
| 2026-05-06 | Initial provisional rubric — Stage 4 of Plan B. | ACE team |
| 2026-05-07 | "saved-runs deferral honesty" → "saved-runs completion" after labs PR #168 unblocked the run-create + snapshot loop. Now grades whether both weeks landed cleanly instead of whether the deferral was disclosed. | ACE team (Stage 3b) |
| 2026-05-29 | Add `kpi_decision_relevance` (0.25) out-of-chain fitness dimension — grades whether seeded KPIs would actually drive an LLO supervisor's weekly decision (anchored on PDD success metrics + the rendered `pipeline_preview`), with a ≤3 hard-gate (`verdict: fail`) on meaningless-but-populated KPIs. Reweight conformance dims (workflow_wiring 0.30→0.20, kpi_population 0.25→0.15, coaching_task_creation 0.20→0.15) to absorb it; weights still sum to 1.00. Closes the all-conformance gap flagged in `docs/superpowers/specs/2026-05-29-eval-fitness-gap.md`. | ACE team |
