# simulation-build — change history

## Change Log

| Date | Change | Author |
|------|--------|--------|
| 2026-12-08 | Initial version: dated simulation copy on Labs, as-of captures, Drive layout for ace-web's simulation viewer (CON-597) | ACE (turn 41903d78) |
| 2026-12-08 | Capture options from building rutf-followup-4wk: selector, height, width, click, storage_state; pointer parked off nav rails; upload loads the plugin env | ACE (turn 41903d78) |
| 2026-12-09 | Snapshots are Labs workflow saved runs only (`followup_monitor`); time steps forward frame by frame (`until`, `hold_first_batch`); `?as_of=` dropped; links on every panel with provenance, checked by `simulation-check-links.ts`; view moved into the opp workbench (CON-597) | ACE |
| 2026-12-09 | One discrete step per frame (Day N, verb-first titles, one panel, one sentence); no tags, badges or banner; only `ran_for_real` on steps proven against a real system (CON-597) | ACE |
| 2026-12-09 | Management links on every work step (`manage_links`); fieldwork driven by the study's actions (`microplans_followup_action`) and walked as planned; simulations run through close, the final dataset and the analysis (CON-597) | ACE (turn c7792efb) |
| 2026-12-11 | Capture through canopy's still engine (sign-in, empty-state, expect/forbid guards; clip); every screen says shown_on, screen, signed_in_as, played_by and captured_at; generic Labs simulation report (simulation-freeze.ts, SimState); simulation-check.ts; link checks cover manage and gallery links and flag wrong pages; upload --prune; YAML merge keys; relation to DDD | ACE |
| 2026-12-24 | Points to simulation-to-slides: a changed simulation says which slides of its deck moved | ACE |
| 2026-12-25 | Each step records its programme's counts, and `simulation-programme.ts` says when Labs has moved on; the upload checks everything before it writes; captures run four at a time and wait for pictures; dead links in the all-links list and galleries are refused | ACE |
| 2026-12-25 | The upload marks every Labs saved run it links to as in use, so a cleanup cannot delete it, and lists links already dead | ACE |
| 2026-12-27 | The check refuses one picture shown twice and a Labs page of another programme, unless the plan says why (`same_picture`, `other_programme`) | ACE |
| 2026-12-27 | Every panel says where its figures came from (`figures_from`); a live page captured later than its step is refused (`later_state`); the upload refuses a step whose pictures nobody has read (`simulation-check.ts --reads`) | ACE |
