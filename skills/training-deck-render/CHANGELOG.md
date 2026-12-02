# training-deck-render — change history

History for [`SKILL.md`](SKILL.md), kept out of the skill body so it is not loaded on every invocation. Append new rows here.

## Change Log

- 2026-10-18: `## Inputs` are parameters (`spec`, `out_folder_id`); step 10's run_state handoff runs only when a run is bound (#3148 batch 3).
- v3 (2026-10-01): Step 2b — refuse a screen slide with no screen and any
  `mobile_flow` (`checkDeckScreenBacking`); walkthrough phones drawn at ~91%
  of the slide height (was 82%); body URLs rendered as link text styled onto
  the slide's named body frame; `parseTrainingSpec` refuses a body taller
  than its frame. From the render eval of spark-facilitator/20260926-1800
  (4.66 / fail): ten screen slides with no screenshot, unreadable three-up
  phones, and slide 53's raw URLs printed over its title.
- v2: Step 7b — post-copy stencil placeholder-drift scan, blocking.
  Catches builder/template drift in both directions at the one point
  where both halves are in hand (dimagi-internal/ace#2429). Logic in
  `lib/stencil-token-drift.ts`; `--repair` reconciles the template in
  place, so no template id changes and no `.env` rotation.
- v1: Initial skill. Replaces `training-deck-build`. Reads
  `training-deck-spec.yaml` (from `training-deck-generate`) instead
  of `training-deck-outline.md`. Single-pass render via
  `buildSlidesRequestsV2` against 14-stencil template. No speaker
  notes pass.
