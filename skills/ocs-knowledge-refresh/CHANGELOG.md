# ocs-knowledge-refresh — change history

History for [`SKILL.md`](SKILL.md), kept out of the skill body so it is not loaded on every invocation. Append new rows here.

## Change Log

| Date | Change | Author |
|---|---|---|
| 2026-10-19 | Step 1 runs `scripts/screen-kb-deny-list.ts` over the download dir before upload; exit 1 (a file names a party in `inputs/confidentiality.yaml`'s `llo_facing_deny_list`) blocks the upload. Repro `connect-fi/20261018-1440`, chatbot 14329. ace#3223. | ACE team |
| 2026-10-18 | Inputs are parameters (`experiment_id`, `collection_id`, `files[]`) with the Phase 5/6 run paths as defaults; live-program mode (no run) for Step 0 and Step 4; `## Existing objects` (publish is live for every embedder, uploads append, shared collections). ace#3148. | ACE (build-vs-maintain audit) |
