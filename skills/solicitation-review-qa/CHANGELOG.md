# solicitation-review-qa — change history

History for [`SKILL.md`](SKILL.md), kept out of the skill body so it is not loaded on every invocation. Append new rows here.

## Change Log

| Date | Change | Author |
|------|--------|--------|
| 2026-05-09 | Initial skill. Closes the deferred has-QA candidate row in `_qa-decisions.md` for `solicitation-review`. Eight static checks: recommendation_section_present, awardee_named, awardee_reasoning_substantive, all_responses_scored, criteria_coverage_table_populated, scoring_table_well_formed, tie_break_resolved, no_award_action_yet. The last check (no_award_action_yet) is the load-bearing one for safety: QA must run BEFORE the HITL human triggers the irreversible `award_response`, so the doc must not yet claim award. | ACE team |
| 2026-09-07 | **Steps 1–2 now mandate `exportAs: 'text/plain'`, and `checks.ts` normalises markdown-export escaping (ace#2178).** Fourth instance of the class already fixed by name in ace#1609 / ace#1617 / ace#2169; this one was latent, not live — the atom's default happened to be the format the checks want. Derived from the producer's writer atom: `solicitation-review` writes both artifacts with `drive_create_file`, which leaves the `#` / `**` / `|` markers literal, so the markdown export escapes exactly what the checks anchor on. Measured on a correct 3-response recommendation + scoring pair: 8/8 plain vs 2/8 markdown, with `no_award_action_yet` — the safety check gating the irreversible `award_response` — passing **vacuously** on a doc that carries `awarded_at:`. *Enforced:* `test/skills/qa-export-format.test.ts` (this skill moved from `KNOWN_UNFIXED` to `MANDATED`, emptying the ratchet's allowlist). | ACE team |
