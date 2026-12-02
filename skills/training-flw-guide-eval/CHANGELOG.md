# training-flw-guide-eval — change history

History for [`SKILL.md`](SKILL.md), kept out of the skill body so it is not loaded on every invocation. Append new rows here.

## Change Log

| Date | Change | Author |
|---|---|---|
| 2026-05-09 | Initial version. 5 dimensions: step_concreteness (0.35), screenshot_completeness (0.25), language_accessibility (0.15), error_recovery_coverage (0.15), flow_ordering_fidelity (0.10). Provisional rubric — calibration TBD until first real run grades the artifact. | ACE team (qa-eval-registry initial buildout) |
| 2026-05-29 | Converted `step_concreteness` (0.35, unchanged weight) from a "names the visible UI control" presence check into an out-of-chain held-out comprehension test (naive first-timer with only the guide completes the visit), with a hard-gate. Weighted `error_recovery_coverage` up 0.15→0.20 (where naive readers get stuck); demoted screenshot_completeness 0.25→0.20 to compensate. Sum = 1.00. Per `docs/superpowers/specs/2026-05-29-eval-fitness-gap.md`. | ACE team (eval-fitness-gap) |
| 2026-08-14 | Screenshot dimension now judges the PUBLISHED document's rendered image count (`docs_get` inlineObjects / anonymous `<img>` export), not the markdown's reference count. Zero rendered images → dimension 0 + BLOCKER. Closes the blind spot that scored `spark-facilitator/20260813-2126` a pass with 44 references and 0 pictures (ace#1418). | ACE team (ace#1418) |
