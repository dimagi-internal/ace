# synthetic-walkthrough-spec-qa — change history

History for [`SKILL.md`](SKILL.md), kept out of the skill body so it is not loaded on every invocation. Append new rows here.

## Change Log

| Date | Change | Author |
|------|--------|--------|
| 2026-05-09 | Initial skill — closes the deferred has-QA row in `_qa-decisions.md` for `synthetic-walkthrough-spec`. Seven static checks anchored on a Zod schema mirror of the canopy:walkthrough spec contract: YAML parse, required top-level keys, scenes array shape (≥4 scenes with required fields), scene-persona resolvability, ai_quality falsifiability, persona intros documented, scene-title uniqueness. | ACE team |
| 2026-05-09 | **Cross-checked Zod against upstream** at `canopy/plugins/canopy/skills/walkthrough/SKILL.md § Walkthrough Spec Format` (canopy v0.2.87). Two drift fixes: (1) `auth` is OPTIONAL — upstream explicitly says "omit for public pages"; earlier draft put it in `REQUIRED_TOP_LEVEL_KEYS` and would have failed on every public-page walkthrough. (2) `scenes[].ai_quality` is OPTIONAL — example marks it `# optional`; earlier draft required it. Added a positive-case test for an `ai_quality`-omitted scene to lock in the contract. Also added discriminator check for `auth.type` (`url` or `command`) when `auth` is present. | ACE team |
