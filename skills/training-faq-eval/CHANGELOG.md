# training-faq-eval — change history

History for [`SKILL.md`](SKILL.md), kept out of the skill body so it is not loaded on every invocation. Append new rows here.

## Change Log

| Date | Change | Author |
|---|---|---|
| 2026-05-09 | Initial version. 5 dimensions: comprehensiveness (0.35), accuracy (0.25), scannability (0.20), field_realism (0.10), anticipated_question_depth (0.10). Provisional rubric — calibration TBD until first real run grades the artifact. | ACE team (qa-eval-registry initial buildout) |
| 2026-05-29 | Promoted the fitness axis above the comprehensiveness tally: renamed `field_realism` → `answer_usefulness` (0.10→0.30, out-of-chain, hard-gate) and folded in an "answer actually resolves the question" judgment distinct from "question appears". Demoted comprehensiveness 0.35→0.20 (it was a topic tally); accuracy 0.25→0.20, scannability 0.20→0.15, anticipated_question_depth 0.10→0.15. Sum = 1.00. Per `docs/superpowers/specs/2026-05-29-eval-fitness-gap.md`. | ACE team (eval-fitness-gap) |
| 2026-08-26 | **An absent consent protocol becomes a BLOCKER (ace#1687).** `comprehensiveness` already listed "consent gate" among the Layer A verification edges, and it scored `hh-poverty-targeting/20260824-1404` as covering it while the published FAQ contained the word zero times across 11,822 characters — on an `atomic-visit` PDD mandating a six-element read-aloud script in § 7.5 and making refusal one of three non-payable outcomes. A clause inside a 0.20-weighted dimension is not a gate: partial credit absorbed a total absence. Added a hard-deduct BLOCKER firing on `_app-component-library.md § consent-script-floor` — the same trigger the producer, the build, and `pdd-to-deliver-app-eval` share — requiring the script AND the refusal/withdrawal path, graded by scanning the published body rather than by impression. Weights unchanged. Mirrors the producer-side obligation added as `training-faq § step 4b` the same day, so build-emit and eval-grade cannot drift. *Enforced:* `test/skills/training-faq-consent-coverage.test.ts`. | ACE team |
