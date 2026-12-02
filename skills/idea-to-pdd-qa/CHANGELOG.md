# idea-to-pdd-qa — change history

History for [`SKILL.md`](SKILL.md), kept out of the skill body so it is not loaded on every invocation. Append new rows here.

## Change Log

| Date | Change | Author |
|------|--------|--------|
| 2026-05-08 | Initial skill. First migration of the QA/Eval split principle (PR #146). Six static checks: required sections, archetype declaration, stress-test appendix, success-metrics table, evidence-model layers, reviewer-comment table-if-referenced. Companion `idea-to-pdd-eval` slimmed to quality-only dimensions in the same PR. | ACE team (0.13.88) |
| 2026-10-16 | **Check 12 `program_parameters_provenance` (ace#2364).** Every § Program Parameters row now carries `read:` / `derived:` / `borrowed:` provenance, and a `derived:` row must name an existing `decisions.yaml` row (or, for a mechanical value, the table keys it is computed from). The QA invocation gains `--decisions`. Reproducer: poverty-graduation/20260908-0510, where ACE-chosen assessment counts read like author values and no decision row recorded them. | ACE team |
