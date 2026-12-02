# pdd-to-test-prompts-eval — change history

History for [`SKILL.md`](SKILL.md), kept out of the skill body so it is not loaded on every invocation. Append new rows here.

## Change Log

| Date | Change | Author |
|------|--------|--------|
| 2026-05-08 | Initial skill. Phase 1 PR #3 of the QA/Eval split migration (greenfield — pdd-to-test-prompts had neither QA nor eval before this PR). 6 quality dimensions. Provisional. | ACE team (0.13.90) |
| 2026-05-29 | Added out-of-chain `failure_mode_coverage` dimension (18%, floor ≤3 → fail) graded against "does this suite stress the safety-critical and out-of-KB scenarios a real LLO supervisor in this domain would hit, including ones the PDD didn't enumerate?", exempt from deferral carve-outs. Raised `adversarial_prompt_quality` 20→30% (the existing fitness dim). Removed the PDD-deferral exemption from `archetype_coverage` — PDD thinness is now a finding, not a free pass. Reweighted fidelity dims (expected-answer 25→17, archetype 15→10, phrasing 15→10, tag 15→10, escalation 10→5). Implements `skills/_eval-template.md § The out-of-chain fitness requirement`; closes the ITN post-mortem inflation gap per `docs/superpowers/specs/2026-05-29-eval-fitness-gap.md`. | ACE team |
