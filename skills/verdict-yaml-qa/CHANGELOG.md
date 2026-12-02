# verdict-yaml-qa — change history

History for [`SKILL.md`](SKILL.md), kept out of the skill body so it is not loaded on every invocation. Append new rows here.

## Change Log

| Date | Change | Author |
|------|--------|--------|
| 2026-05-09 | Initial skill. Closes the "eval-self-QA" deferred workstream from `_eval-decisions.md`. 7 static checks: yaml_parses, schema_validates (calls `VerdictSchema`), dimension_weights_sum_to_one, overall_score_consistent_with_dimensions, verdict_tier_matches_score, live_state_verified_consistency, gate_disposition_consistent. Single shared helper covers all 27 -eval skills' verdicts. | ACE team (qa-eval-registry initial buildout follow-up) |
