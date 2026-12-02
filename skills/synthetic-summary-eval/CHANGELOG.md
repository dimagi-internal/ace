# synthetic-summary-eval — change history

History for [`SKILL.md`](SKILL.md), kept out of the skill body so it is not loaded on every invocation. Append new rows here.

## Change Log

| Date | Change | Author |
|---|---|---|
| 2026-05-09 | Initial provisional rubric — five dimensions covering stakeholder-readiness (0.30), narrative coherence (0.25), completeness (0.25), source fidelity (0.10), what's-next clarity (0.10). Closes the deferred has-eval row in `_eval-decisions.md` for `synthetic-summary`. | ACE team |
| 2026-05-29 | Add `substrate_fidelity` (0.20) out-of-chain fitness dimension — cross-references the summary's HEADLINE claims against the ACTUAL rendered labs state (records + dashboard via `synthetic_local_record_dump` / `mbw_dashboard_v3`), NOT upstream markdown, with a ≤3 hard-gate (`verdict: fail`) when a headline claim is contradicted by what a stakeholder would see. Reweight prose/completeness dims (stakeholder 0.30→0.25, narrative 0.25→0.20, completeness 0.25→0.20, whats_next 0.10→0.05) to absorb it; weights still sum to 1.00. Replaced the no-op inflation guard with a real substrate-claim audit guard (caps overall when polished prose masks a thin substrate). Closes the grades-the-doc-never-the-demo gap flagged in `docs/superpowers/specs/2026-05-29-eval-fitness-gap.md`. | ACE team |
