# synthetic-walkthrough-spec-eval — change history

History for [`SKILL.md`](SKILL.md), kept out of the skill body so it is not loaded on every invocation. Append new rows here.

## Change Log

| Date | Change | Author |
|---|---|---|
| 2026-05-06 | Initial provisional rubric — Stage 4 of Plan B. | ACE team |
| 2026-05-29 | Add `persona_resonance` (0.25) out-of-chain fitness dimension — grades the spec from the viewer/funder's POV ("would this viewer actually be persuaded", distinct from "covers every priority"), with a ≤3 hard-gate (`verdict: fail`) on inert/checklist-only specs. Reweight the coverage/checklist dims (priority_coverage 0.30→0.20, wow_specificity 0.25→0.20, ai_falsifiability 0.20→0.15, anomaly_mapping 0.15→0.10) to absorb it; weights still sum to 1.00. Restored an inflation guard (coverage-vs-resonance cap). Closes the coverage-checklist-without-persuasion gap flagged in `docs/superpowers/specs/2026-05-29-eval-fitness-gap.md`. | ACE team |
