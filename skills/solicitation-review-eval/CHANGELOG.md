# solicitation-review-eval — change history

History for [`SKILL.md`](SKILL.md), kept out of the skill body so it is not loaded on every invocation. Append new rows here.

## Change Log

| Date | Change | Author |
|------|--------|--------|
| 2026-05-29 | Added the award-existence gate: when no human award decision exists yet (`award-record.md` missing / not `success` / `selected_llo.org_slug` null), emit `verdict: incomplete` instead of scoring the soft 0.6 dimensions and passing. The 0.4 `recommendation_alignment` anchor is the only out-of-chain (human-ground-truth) dimension; before an award exists it has nothing to score, so the gate prevents the softer intra-chain dims (rationale quality, specificity, edge-case coverage) from silently carrying a pass on craft alone. Process change only — weights unchanged (0.4/0.3/0.2/0.1 = 1.0). Per `docs/superpowers/specs/2026-05-29-eval-fitness-gap.md`. | ACE team |
