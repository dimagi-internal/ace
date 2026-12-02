# pdd-to-work-order-eval — change history

History for [`SKILL.md`](SKILL.md), kept out of the skill body so it is not loaded on every invocation. Append new rows here.

## Change Log

| Date | Change | Author |
|------|--------|--------|
| 2026-05-21 | Add `writing_style` 6th dimension scoped to renderable conventions (acronyms, modals, voice, partner-naming, terminology). Reweight: 5 content dims × 0.17 + writing_style × 0.15 = 1.00. Bold deferred until docs-finalize-bold post-processor ships. | ACE team |
| 2026-05-29 | Strengthen the out-of-chain fitness axis per `docs/superpowers/specs/2026-05-29-eval-fitness-gap.md`. (1) Raised `verification_realism` 0.17→0.20 and made it an explicit out-of-chain fitness dimension graded against the live Connect platform (not the PDD); `fail` is now a `[BLOCKER]`. (2) Added `commercial_realism` (0.17, new) — payment-schedule / NTE sanity against external market benchmarks + enforceability from a contracts-counsel "would a real Dimagi contracts person sign this?" lens; `fail` is a `[BLOCKER]`. Reweighted in-chain conformance dims down: contractual_clarity 0.17→0.15, pdd_alignment 0.17→0.13, decisions_traceability 0.17→0.10, archetype_fit 0.17→0.10; writing_style held at 0.15. Seven dimensions; weights sum to 1.00. A faithful-but-unshippable draft can no longer clear `pass`. | ACE team |
