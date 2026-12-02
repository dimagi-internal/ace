# semantic-registry-author — change history

History for [`SKILL.md`](SKILL.md), kept out of the skill body so it is not loaded on every invocation. Append new rows here.

## Change Log

| Date | Change |
|---|---|
| 2026-12-02 | § 3 "Labels": a label names the thing measured — a yes/no label states what is true ("Consent confirmed", not "Still agrees"), a gap names both events and the unit, no threshold with no subject; the 3-word indicator cap stays. Checked as a QA `display-text` warn by `lib/registry-label-clarity.ts`. Found on bednet-check-2-visit/20261202-1251 (ace#3619, evidence ace#3615). | ACE team |
| 2026-10-18 | `## Inputs` are parameters: an `indicator_spec` (a PDD, or a spec for a live program), the released app ids, real `--opportunity-id` partners and `out_folder_id`. The run_state write happens only when a run is bound. | ACE (#3148 batch 3) |
| 2026-10-16 | § After a registry edit: the run_state relink is the WHOLE Phase 7 products block via `relink-rebuilt-history --run-state` (`relinkRunStateProducts`), not a hand list of fields — the list missed `source.dashboards[].par_url` and left seven dead dashboard links on spark-facilitator/20261004-1706 (ace#2739). | ACE team |
| 2026-10-13 | § 1: the entity key's path is the one the RELEASED app writes — Nova operation forms put it under `form.__nova_operations.<op>.case.@case_id` — declared as `paths` with the generator's `form.case.@case_id` last; new product `semantic-registry-author_layer1.json`. Enforced by `entity-key` / `layer1-paths` in QA (`lib/layer1-path-check.ts`). Found on smallholder-seasonal/20261012-1549, registry 8527 (ace#2883). | ACE team |
| 2026-10-06 | § 3: reader-facing registry text is plain language for a programme manager (no PDD/§/section numbers, indicator codes, `≥`/`≤`, or column names); the Spark `targets_note` before/after. Enforced by `lib/registry-display-text.ts` in both QA gates (ace#2748). The worked example's `targets_note` is rewritten to match. | ACE team |
| 2026-10-05 | § After a registry edit: re-publish the benchmark per rebuilt run, oldest first, planned by `lib/benchmark-republish.ts`; verify the Benchmarks tab's as-of is the latest week; a classifier refusal is surfaced, never worked around (ace#2717). | ACE team |
| 2026-10-05 | § After a registry edit: a rebuild mints new run ids; relink every artifact from before/after `workflow_history_runs` listings via `scripts/relink-rebuilt-history.ts` (ace#2700). Proved on spark-facilitator/20261004-1706 (registry 7185 v3). | ACE team |
| 2026-09-28 | The Nova `get_form` read accepts either tool namespace: since nova plugin v2 (voidcraft-labs/commcare-nova#693, voidcraft-labs/nova-plugin#64) ACE's PAT connection is the user-scope entry (`mcp__nova__*`), the plugin's own namespace is OAuth. | ACE team |
| 2026-09-26 | Created (ace#2510). Proved on `spark-facilitator/20260926-1800`: registry 6369, 10 indicators from PDD §8.1/§8.2 and the §5.4/§5.6/§7.2 review flags; P2 and P4 recorded as not computable. |
