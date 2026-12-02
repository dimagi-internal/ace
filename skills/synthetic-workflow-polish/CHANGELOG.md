# synthetic-workflow-polish — change history

History for [`SKILL.md`](SKILL.md), kept out of the skill body so it is not loaded on every invocation. Append new rows here.

## Change Log

| Date | Change | Author |
|---|---|---|
| 2026-05-06 | Initial Stage 3a skill — surgical render-code patches with L2-rewrite fallback. | ACE team (Plan B Stage 3) |
| 2026-08-26 | **Utility-resolution gate before `workflow_patch_render_code` / `workflow_update_render_code` (ace#1662).** Lint the post-patch source with `scripts/check-render-code-utilities.ts`; a utility labs' own templates never use is purged from the shipped bundle and renders as the unstyled baseline with no error. | ACE team |
