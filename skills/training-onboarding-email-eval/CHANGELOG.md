# training-onboarding-email-eval — change history

History for [`SKILL.md`](SKILL.md), kept out of the skill body so it is not loaded on every invocation. Append new rows here.

## Change Log

| Date | Change | Author |
|---|---|---|
| 2026-10-15 | **The CTA link is the partner's opportunity or a labelled placeholder — never ACE's own (ace#3000).** Since the PM→NM flow (ace#2419) the Phase 4 opportunity is held by ACE's NM org and is unreachable to the partner; the rubric now rewards `selected_llo.opportunity_url` or the verbatim placeholder and caps the CTA at 3 for any URL under `connect_orgs.pm_org` / `connect_orgs.nm_org`. | ACE team |
| 2026-08-26 | **Length is scored in exactly one dimension.** `clarity` carried `10 = ≤ 200 words` / `6 = ≥ 350 words` at weight 0.30 while `length_discipline` (0.05) carried an 80–350 band — so length was double-counted at 6× its own weight, and the producer's 200-word FLOOR was clarity's 10-anchor CEILING: no compliant email could score 10 on clarity. Re-anchored `clarity` on structure; length now lives only in `length_discipline`. The producer band was tightened 200-400 → 200-350 to match (the eval stays authoritative, per ace#1654). Enforced by `test/skills/onboarding-email-word-band.test.ts`. ace#1673. | ACE team |
| 2026-05-09 | Initial version. 5 dimensions: warmth (0.25), clarity (0.30), call_to_action_effectiveness (0.25), context_fidelity (0.15), length_discipline (0.05). Provisional rubric — calibration TBD until first real run grades the artifact; future external signal from Phase 9 `llo-onboarding` response rates. | ACE team (qa-eval-registry initial buildout) |
