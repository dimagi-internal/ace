# fork-run — change history

History for [`SKILL.md`](SKILL.md), kept out of the skill body so it is not loaded on every invocation. Append new rows here.

## Change Log

| Date | Change | Author |
|---|---|---|
| 2026-10-03 | **Build memo retired — decisions.yaml is the review artifact (schema v6).** Step 6b (re-compose the memo after a fork past Phase 4) and the report's `Build memo:` line are removed — a fork's review artifact is its decisions log, whose re-run rows are already retired and re-emitted per phase. Contract: docs/decisions-contract.md. | ACE team |
| 2026-10-02 | **A fork keeps the decision history but retires what it re-runs (ace#2582).** Rows at/after the fork point are moved to `<id>-<source-run-id>` and marked `superseded_by: <id>` + `inherited_from_run` by ace-web, instead of staying live under their canonical ids (where they silently beat the re-run's appends) — `spark-facilitator/20261001-2208` carried 33 Phase 4/5/8 rows it never ran and hand-minted 27 `-2208` corrections. Schema declares `inherited_from_run`; the Doc labels such rows as inherited. | ACE team |
| 2026-10-01 | **Step 6b: re-compose the build memo after a fork past Phase 4.** `spark-facilitator/20260926-1800` (forked from 20260925-1536) carried its source's memo titled "run 20260925-1536", and its `products.connect.build_memo` pointed at the SOURCE run's Doc rather than the copy in its own `4-connect/` — so the run page showed a memo for a different run, and build-memo-eval flagged the label. `/ace:step build-memo <opp>/<run_id>` now runs after any fork whose `connect-setup` is done; the report states it. | ACE team |
