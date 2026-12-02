# semantic-registry-author-qa — change history

History for [`SKILL.md`](SKILL.md), kept out of the skill body so it is not loaded on every invocation. Append new rows here.

## Change Log

| Date | Change |
|---|---|
| 2026-10-13 | Gate 3, released-app fidelity: new `layer1-paths` and `entity-key` checks (`lib/layer1-path-check.ts`) resolve every Layer-1 path, the entity key above all, against the released Deliver form XML (`--layer1` + `--ccz-dir`; missing either FAILS both). smallholder-seasonal/20261012-1549's registry 8527 keyed on `form.case.@case_id` while the Nova forms wrote `form.__nova_operations.<op>.case.@case_id`, and passed 12/12; it fails `entity-key` on all three paid forms now (`test/lib/layer1-path-check.test.ts`, ace#2883). Fourteen outcomes per result. |
| 2026-10-06 | New `display-text` check (`lib/registry-display-text.ts`, ace#2748): the registry text the cascade renders must read plainly — no PDD/§/section numbers, indicator codes, `≥`/`≤` or column names. spark-facilitator/20261004-1706's `targets_note` "Targets are the PDD's own (§8.1 P1 ≥ 80%, P3 ≥ 75%)" capped its DDD demo at clarity 2; this check fails it at build time. Twelve outcomes per result now. |
| 2026-10-01 | Result goes through the shared writer (`scripts/semantic-registry-author-qa.ts` → `aggregateQAResult`): one outcome per check, so the file counts what it checked. spark-facilitator/20260926-1800's `{verdict, findings}` result displayed as "Passed (0/0 checks)" on ace-web; re-run against its real registry and PDD it reads 11/11 pass. The PDD is read as `text/markdown` and normalised — the plain export left `pddSectionIds` with no headings, which silently disabled `pdd-anchor`; a missing input now FAILS its check. |
| 2026-09-26 | Created (ace#2510). Positive control: the live-accepted Spark registry (`test/fixtures/cascade/spark-facilitator-registry.json`); one negative control per check in `test/lib/semantic-registry-authoring.test.ts`. |
