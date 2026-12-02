# interview-opp-verify — change history

History for [`SKILL.md`](SKILL.md), kept out of the skill body so it is not loaded on every invocation. Append new rows here.

## Change Log

| Date | Change | Author |
|------|--------|--------|
| 2026-05-21 | Initial V1 — read-only verifier; ~80% of rules implementable with current atoms | ACE team |
| 2026-06-19 | Migrated every OCS rule (~8 rules) to a single `ocs_inspect_chatbot` call via OCS PR #3536. Closes the 24-hr `TimeoutTrigger` gap that drove our companion issue #3458. Adds `ocs_get_me` precheck for team scope. | ACE team |
