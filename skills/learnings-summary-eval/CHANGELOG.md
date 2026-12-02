# learnings-summary-eval — change history

History for [`SKILL.md`](SKILL.md), kept out of the skill body so it is not loaded on every invocation. Append new rows here.

## Change Log

| Date | Change | Author |
|------|--------|--------|
| 2026-05-09 | Initial version. 5 dimensions: opp_lifecycle_coverage (0.30), recommendation_actionability (0.30 — paired-highest because the recommendation block is the next cycle's PDD seed), tone_calibration_vs_cycle_grade (0.20), evidence_citation_discipline (0.10), forward_seeding_clarity (0.10). Inflation guard at 8.5. Closeout-category sibling of `cycle-grade-eval`: that one re-grades the meta-grade, this one grades the narrative synthesis. Three hard-block rules / inflation cases: lifecycle coverage ≤ 3 of N phases; tone contradicts cycle-grade; ≥ 2 vague recommendations triggers inflation cap. Ships at provisional calibration until a real closed cycle produces ground truth. Closes the "not yet migrated" registry row for `learnings-summary`. | ACE team |
| 2026-05-29 | Re-anchored the 0.20 tone dimension from `cycle-grade`'s own number to an **independent outcome signal** — renamed `tone_calibration_vs_cycle_grade` → `tone_calibration_vs_outcome`. Tone is now graded against whether the opp actually delivered (real Phase-9 UAT outcome / launch-or-award reached / raw delivery evidence), with `cycle-grade.md` demoted to a secondary cross-check (a disagreement is now a `[WARN]` that cycle-grade may itself be inflated). Added a hard block (≤ 3) for a celebratory synthesis over a did-not-deliver outcome, and added Process step 4 building the observed-outcome anchor. No weight change (0.30/0.30/0.20/0.10/0.10 = 1.0). Per `docs/superpowers/specs/2026-05-29-eval-fitness-gap.md` — anchoring tone to cycle-grade *amplified* upstream inflation: an inflated cycle-grade plus a celebratory synthesis agreed with each other and both passed. | ACE team |
