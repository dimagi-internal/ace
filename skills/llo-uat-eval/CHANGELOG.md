# llo-uat-eval — change history

History for [`SKILL.md`](SKILL.md), kept out of the skill body so it is not loaded on every invocation. Append new rows here.

## Change Log

| Date | Change | Author |
|------|--------|--------|
| 2026-05-09 | Initial version. 5 dimensions: uat_coverage_completeness (0.30 — most load-bearing for "did we actually test what we said we'd test"), llo_signoff_clarity (0.25), blocker_resolution (0.20), evidence_citation_discipline (0.15), launch_readiness_recommendation (0.10). Inflation guard at 8.5. Three hard-block rules: <50% Success Metric coverage; LLO no-go but recommend launch; unresolved blocker with no path. Explicit `incomplete` verdict when Phase 9 hasn't reached `llo-uat`. Last quality gate before `llo-launch` activation. Ships at provisional calibration until a real UAT compilation produces ground truth. Closes the "not yet migrated" registry row for `llo-uat`. | ACE team |
| 2026-05-29 | Added `metric_outcome_fitness` (0.25) — the out-of-chain fitness dimension grading the observed UAT *outcome* (did each Success Metric's measured value clear its declared threshold) against the real results, separate from `uat_coverage_completeness` which only grades whether the metric list was *exercised*. Carries a hard block: a primary Success Metric measurably missing its threshold while the doc recommends `launch` = fail. Reweighted: uat_coverage_completeness 0.30→0.20, llo_signoff_clarity 0.25→0.20, blocker_resolution 0.20→0.15, evidence_citation_discipline 0.15→0.10; launch_readiness_recommendation held at 0.10. Per `docs/superpowers/specs/2026-05-29-eval-fitness-gap.md` — coverage-of-the-metric-list is PDD conformance; a UAT could exercise every metric and still report most failing, scoring ~9 on coverage while the opp is not launch-ready. Weights sum to 1.00. | ACE team |
