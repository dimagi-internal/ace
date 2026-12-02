# synthetic-narrative-plan-qa — change history

History for [`SKILL.md`](SKILL.md), kept out of the skill body so it is not loaded on every invocation. Append new rows here.

## Change Log

| Date | Change | Author |
|------|--------|--------|
| 2026-05-09 | Initial skill — closes the deferred has-QA row in `_qa-decisions.md` for `synthetic-narrative-plan`. Eight static checks anchored on a Zod schema mirror of the connect-labs `synthetic_generate_from_manifest` manifest contract: YAML parse, required keys, flw_personas shape + archetype enum, KPI field-path resolvability (context-dependent), anomaly traceability, coaching-arc cross-ref, random_seed presence, timeline date consistency. | ACE team |
| 2026-05-09 | **Cross-checked Zod against upstream Pydantic** at `commcare_connect/labs/synthetic/generator/manifest.py` (connect-labs origin/main commit `c20a91b6`). Five drift fixes: (1) `anomalies[].flw_ids` is a list, not singular `flw_id` (was the highest-cost drift — earlier draft would have failed on every valid manifest); (2) `flw_personas[].id` is REQUIRED upstream (was optional); (3) `random_seed` is `NonNegativeInt` (0 OK), was `PositiveInt` (≥1); (4) `opportunity_name` added to required keys; (5) `kpi_config` is min_length=1, was unbounded. AnomalyZ now also requires `id` and `type` (enum). KpiZ requires `kpi`, `field_path`, `aggregation` (enum). Schema-skeleton approach: mirror upstream's required field structure (names, arity, list-vs-scalar) but don't re-validate every value constraint upstream enforces. | ACE team |
