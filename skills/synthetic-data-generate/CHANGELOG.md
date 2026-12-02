# synthetic-data-generate — change history

History for [`SKILL.md`](SKILL.md), kept out of the skill body so it is not loaded on every invocation. Append new rows here.

## Change Log

| Date | Change | Author |
|---|---|---|
| 2026-10-18 | `## Inputs` are parameters with resolvers. New `--opportunity-uuid`, `--organization-slug`, `--out-folder-id`; with `--opp-int-id`, `--manifest` and `--out-folder-id` the skill runs without a run folder and skips the run_state writes. | ACE (#3148 batch 3) |
| 2026-05-06 | Initial Stage 1 MVP skill — default manifest + labs MCP call + opp.yaml update | ACE team (Plan B Stage 1) |
| 2026-05-06 | Post-smoke fixes: payment-unit pre-flight (step 1a), fixture verification (step 3a), read-merge-write run_state update (step 6 — replaces naïve `update_yaml_file` patch that would clobber sibling phases), warning banner in run summary for payment-unit/schema/share gaps. | ACE team (Plan B Stage 1.1) |
