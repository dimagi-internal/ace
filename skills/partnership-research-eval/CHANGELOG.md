# partnership-research-eval — change history

History for [`SKILL.md`](SKILL.md), kept out of the skill body so it is not loaded on every invocation. Append new rows here.

## Change Log

| Date | Change | Author |
|------|--------|--------|
| 2026-06-06 | Initial version. Four dimensions: grounding, relevance, capability_fit, factual_safety. Hard BLOCKER on factual_safety ≤ 3 given prospect-facing risk. | ACE team |
| 2026-11-30 | **`grounding` no longer deducts for the "Unverified" flag the producer is required to emit (ace#3283).** On `edesia/20261023-1822` five of six flags were the research correctly refusing to repeat unsupported claims from the commissioning brief; the old rule (−1.0 per flag, cap 4.0) took `grounding` 9.5 → 5.5 and the verdict pass → warn. The deduction now applies only to an unverified claim the research relies on (asserted unflagged, or flagged and then used as a stat or angle input); a flagged-and-set-aside claim is neutral and counts for `factual_safety`. *Enforced:* `test/skills/partnership-research-unverified-flag.test.ts`. | ACE team |
