# eoi-criteria-proposal — change history

History for [`SKILL.md`](SKILL.md), kept out of the skill body so it is not loaded on every invocation. Append new rows here.

## Change Log

| Date | Change | Author |
|------|--------|--------|
| 2026-11-08 | Acting on AI Observations: AI Analysis' **Discuss and act on these** opens this skill as a conversation that goes through the version's observations, drafts only the agreed changes as the next version, and offers a run on it | ACE team |
| 2026-11-07 | Outcome rules are their own field: `marketplace_round_criteria_set(…, outcome_rules)`, kept on the criteria version and shown under Outcome rules on the Review tab › Criteria; `check_rubric.py` reads `outcome_rules` (and an older basis's `Outcome rules:` section); read-back via `marketplace_round_scores`; links point at the Review tab | ACE team |
| 2026-10-19 | Criteria versions: replacing the criteria adds a version and labs keeps every earlier one with its reviews (`marketplace_round_versions`); the save reply links the round's Scores page for the version comparison; deleting a version is an operator call, never this skill | ACE team |
| 2026-10-18 | A Recommended backup meets the Recommended bar (every condition the Recommended line sets) and differs only in rank or slot; `check_rubric.py` refuses a `Recommended backup:` line that does not say so. A round's backup rule had used a looser threshold, so an applicant with a criterion at 1 became a backup | ACE team |
| 2026-10-18 | Outcome labels renamed in labs: `backup` is shown as Recommended backup (was Backup), `waitlist` as Waitlist (was Keep in view); keys unchanged, and `check_rubric.py` still accepts the earlier labels and the keys | ACE team |
| 2026-10-18 | Three rule gaps from a round's review: the `Not recommended:` rule must say when it applies (`check_rubric.py` refuses a missing or empty one, key `pass`); a plan's timing before award costs no points, the `early-start` flag shows it (`check_rubric.py` warns); anchors name the checkable elements that earn points, never length or detail (method criteria had rewarded longer answers) | ACE team |
| 2026-10-18 | Labs' defined vocabulary: the outcome rules are written as Recommended / Backup / Keep in view / Not recommended (`check_rubric.py` requires those lines and still accepts the older Pick / Waitlist / Pass); answer quality points at the defined flags (`padded`, `templated`, `unsupported`), never "AI-drafted" | ACE team |
| 2026-10-18 | The rubric is explicit (§ The rubric shape): anchors at 1/3/5/7/10 written as observable evidence and a Silent rule in each `scoring_guide`, `Measures:`/`Separates:` in each `rationale`, and outcome rules (score formula, slots, pick/backup/waitlist/pass, overrides) in `basis`; `check_rubric.py` checks the shape before approval and after saving. The ULAB v1 guides had four 1-3/4-6/7-8/9-10 bands, no silent rule and no outcome rules | ACE team |
| 2026-10-18 | Pool profiling from the 44-response dry run: batches of ~9 to parallel subagents, each returning a structured profile per dimension (tally, strong/weak example, separates, judgeable from form) plus `everyone_passes`, `cost_quotes` and `form_limits`, then merged | ACE team |
| 2026-10-17 | Anchors written so a score's reason can quote the passage it rests on (AI reviews now cite evidence) | ACE team |
| 2026-10-17 | Initial version: criteria written after submissions, grounded in the pool's spread, saved on the round in labs (`marketplace_round_criteria_set`) after approval | ACE team |
