# New-run initialization (read by `/ace:run` at Resolution)

Read-when-needed companion to `agents/ace-orchestrator.md § Resolution`. The
orchestrator reads this file at the step that points here and follows it
exactly; nothing in it runs on its own. Section names below are the ones the
orchestrator cites (§ Zero-arg discovery, Steps 4–9, § Fallback).

## Zero-arg discovery (Resolution step 2(b) — no `<opp>` was passed)

1. Read `ACE_DRIVE_ROOT_FOLDER_ID`. If unset/empty, error:
   `ACE_DRIVE_ROOT_FOLDER_ID is not set in your .env (expected at
   $CLAUDE_PLUGIN_DATA/.env); set it in ACE's Canopy vault on
   canopy-web (Settings → Credentials), run /ace:setup --force-env
   (canopy agent env --plugin ace), restart Claude Code, and retry.`

2. **Shared-Drive precondition** (unchanged from prior version) — if
   the root is on My Drive instead of a Shared Drive, every artifact
   write fails. `drive_create_file` and `drive_create_folder`
   pre-flight this; `/ace:doctor` reports `drive_shared` PASS/FAIL.

3. `drive_list_folder` on the ACE root. Filter to subfolders that
   contain an `inputs/` subfolder (one extra `drive_list_folder`
   call per candidate to confirm). The `PDD/` folder, any other
   flat docs, and legacy flat opps without an `inputs/` subfolder
   are ignored.

4. For each candidate opp, compute `mtime` = newest of:
   - the `inputs/` folder's `modifiedTime`
   - every direct child of `inputs/`'s `modifiedTime`

   Pick the candidate with the latest `mtime`. Tiebreak alphabetical
   on opp name.

5. If no candidate exists (no folder under `ACE/` has an `inputs/`
   subfolder), stop with the new-layout fallback message — see
   § Fallback below. Do NOT silently fall through to the legacy
   `PDD/` picker.

## Steps 4–9 — fresh run setup (Step 5 also runs on every resume)

4. **Create the run folder.**
   `drive_create_folder` `<opp>/runs/<runId>/`. Capture the resulting
   folder ID; this is the **run folder ID** that gets passed to every
   downstream skill in place of the previous "opp folder ID".

   Fresh mode always initializes all 11 phases `pending` (Step 4) and runs
   from Phase 1. **There is no in-orchestrator seed step** — a mid-pipeline
   start with a frozen upstream prefix is created *outside* `/ace:run`
   (`agents/iterate-loop.md` or the ace-web `seeded-run` action forks the
   golden via `fork-run`, writes the pre-seeded `run_state.yaml`, then
   dispatches a plain **resume** `/ace:run <opp>/<new-run-id>`). The
   orchestrator never interprets a `--seed-from`/`--only` flag
   (jjackson/ace#672); it just resumes a run whose shape is already on Drive
   (§ Resolve the run-id → Resume mode, and § Resuming after a halt → Run
   shape on resume).

5. **Capture the inputs manifest.** Record what was in `inputs/` at
   run-start so `idea-to-pdd` synthesizes from a frozen pointer-set
   (a human re-arranging `inputs/` mid-run won't shift ground beneath
   the skill). **Always** write the manifest at the run-folder root,
   alongside `run_state.yaml`:

   - **5a. Ensure `<opp>/inputs/` exists** via
     `drive_create_folder({name: 'inputs', parentFolderId: <opp-folder-id>})`.
     The MCP's `findOrCreate: true` default returns the existing folder
     id if `inputs/` already exists — idempotent, one call.
   - **5b. Auto-migrate top-level docs into `inputs/`.** List `<opp>/`
     via `drive_list_folder`. For each direct child whose
     `mimeType` is NOT `application/vnd.google-apps.folder` AND whose
     name is NOT ACE-owned (see skip-list below),
     call `drive_move_file({fileId, newParentFolderId: <inputs-folder-id>})`
     to move it into `inputs/`.

     **Log BOTH outcomes in `run_state.yaml.notes`, one line each
     (dimagi-internal/ace#2112).** A move was already logged; a file the
     skip-list DECLINED to move was invisible, which is the wrong half to
     hide — a move is at least discoverable from where the file ended up,
     whereas a wrong skip-list entry silently withholds an operator's brief
     from Phase 1 and the run reports green on an evidence pack that is
     missing it. So:

     - moved: `auto-migrated <name> from opp folder root to inputs/`
     - declined: `declined to migrate <name> — ACE-owned opp-root entry
       <label> (lib/opp-root-files.ts)`

     The skip-list is a NAME registry, so a false positive is a real
     possibility and this line is how it surfaces. If a note names a file
     the operator actually dropped, the registry entry is too broad — fix
     the entry, do not work around it in the run.

     **Skip-list — the ACE-owned opp-root registry.** The exemption
     set is `lib/opp-root-files.ts`
     (`isAceOwnedOppRootEntry(name)`); `/ace:doctor`'s stray-file check
     imports the SAME registry, so the two cannot drift, and
     `test/lib/opp-root-files.test.ts` fails if this list omits an
     entry. Never migrate:

     | Entry | Owner | Moving it breaks |
     |---|---|---|
     | `opp.yaml` | connect-program-setup, commcare-setup Step 0.96 | the durable Connect program and Nova Project (`nova.project_id`, ace#3126) references every run reuses |
     | `open-questions.md` / `open-questions.archived.md` / `open-asks.yaml` — the **retired open-questions files** | nobody (quarantine, ace#2757) | nothing — no run reads them. Listed ONLY so 5b never moves ACE's own former prose into `inputs/`, where Phase 1 would read it as curated source evidence (#1325). Never read them, never pass them to a phase |
     | `iterate-state.yaml` (and `iterate-state-legacy-*.yaml`) | `/ace:iterate` | the campaign: golden pointer, pass streak and kill switch all reset (#1282) |
     | `*parked outbound draft*` | inbox-triage / email-communicator | ACE reads its OWN unsent email back as curated Phase 1 source evidence (ace#2112). Matches a name containing `parked` … `draft`, or `outbound draft` |
     | `*_comms-log*` | email-communicator / inbox-triage | Gmail `thread_id` routing, as well as poisoning the evidence pack (ace#929) |
     | `inputs` / `runs` / `current` / `eval-calibration` / `feedback` | ACE | folders are never moved anyway; listed so doctor doesn't call them cruft |

     Every one of these is a file ACE ITSELF writes to the opp root, so
     migrating it feeds ACE's own prior output back in as curated
     source evidence — the `no-inferred-backstory` class through a
     self-referential back door. Subfolders are never moved. (The
     migrate itself catches the "operator drops the source doc next to
     opp.yaml" case — jjackson/ace#299.)

     **Writing a new durable per-opp file?** Register it in
     `lib/opp-root-files.ts` in the same PR, or Step 5b will migrate it
     and the skill will stop finding it on the next run. Per-RUN state
     belongs under `runs/<run-id>/`.

     **Do NOT re-propose gating this on Drive AUTHORSHIP.** The obvious
     structural fix — ask "did ACE write this?" instead of "is this name
     registered?" — was measured against the live Drive root on 2026-09-07
     and does not work: ACE's root is a SHARED DRIVE, so `owners[]` is
     EMPTY on 68 of 68 opp-root files, `lastModifyingUser` never resolves
     to a human across 132 files, and 54 of 64 operator-dropped files
     already inside `inputs/` carry the service account as last modifier —
     the same value an ACE-authored draft carries. A gate built on it would
     decline to migrate the partner's own source documents. Full numbers
     and the `appProperties` alternative: `lib/opp-root-files.ts` § Why
     this is still an enumeration (ace#2112).
   - **5c. Capture the manifest — files AND the ids of the subfolders you
     did not descend into.** List `<opp>/inputs/` via `drive_list_folder`.
     For each direct child FILE, capture `{file_id, name, mime_type}` under
     `inputs:`. For a Drive SHORTCUT, also capture `resolved_target_id` and
     `resolved_target_mime_type`. `generate_inputs_manifest` already returns
     both, and `drive_list_folder` returns them as `shortcutDetails.targetId` /
     `.targetMimeType`. Phase 1 reads comment threads at the target, because
     `drive_list_comments` does not follow shortcuts: the shortcut's own id
     answers `File not found` (ace#2372). For each direct child SUBFOLDER, capture
     `{folder_id, name}` under `subfolders_not_listed:` — **mandatory, not
     optional** (ace#1648). Also record `source_folder_id`, the `inputs/`
     folder's own id. No extra call is needed for the subfolders:
     `generate_inputs_manifest` already returns them in `files[]` carrying
     `mime_type: application/vnd.google-apps.folder` — it is this step that
     used to drop them on the floor. Write the result as
     `runs/<runId>/inputs-manifest.yaml` via `drive_create_file`:

     ```yaml
     opportunity: <opp>
     run_id: <runId>
     captured_at: <ISO timestamp>
     source_folder_id: <inputs-folder-id>
     inputs:
       - file_id: <id>
         name: <name>
         mime_type: <mime>
       - file_id: <shortcut-id>
         name: <name>
         mime_type: application/vnd.google-apps.shortcut
         resolved_target_id: <target-id>          # shortcuts only
         resolved_target_mime_type: <target-mime> # shortcuts only
       - ...
     subfolders_not_listed:        # ALWAYS present; `[]` when there are none
       - folder_id: <id>
         name: <name>
       - ...
     ```

     **Why the folder ids are mandatory.** `inputs[]` stays direct-child
     FILES only — its job is to freeze the evidence set Phase 1 synthesizes
     from, and widening it would change what counts as evidence. But a
     published instrument bundle is naturally a SUBFOLDER of `inputs/` (a
     vendor download), and `pdd-to-deliver-app` Step 4k resolves the
     `[FIXED]` source instrument FROM THIS MANIFEST. With no folder id
     recorded, that workbook is unaddressable, 4k used to skip silently, and
     the run reported green having verified no constants at all — the
     `hh-poverty-targeting` failure class (9 of 17 scorecard point values
     wrong, 101 lookup values invented). Recording the id lets 4k walk it one
     level; it is NOT permission to compose a path by name.

   - **5d. Halt only if still empty.** If after auto-create + migration
     `<opp>/inputs/` contains zero direct child files, halt with the
     fallback message in § Fallback below. Subfolders inside `inputs/`
     don't count as files; if every direct child is a subfolder the
     manifest's `inputs[]` is empty and the same fallback fires — their ids
     are still recorded under `subfolders_not_listed` per 5c, but a manifest
     with no evidence files is not a Phase-1 seed.

   Phase agents materialize their own `<N>-<phase>/` folders when
   they run (see § Per-Phase Folder Lifecycle); the orchestrator does
   NOT pre-create `1-design/` here. The manifest is the sole seed for
   Phase 1 — `idea-to-pdd` reads each file via the manifest's
   `file_id`s as the evidence pack (no file is copied into the run
   folder; no single `pdd.md` is picked). Free-text seed material goes
   into `inputs/` as a regular file.

6. **Initialize `run_state.yaml`** at `<opp>/runs/<runId>/run_state.yaml` with:
   - `mode`, `created` (ISO timestamp), all steps as `pending`
   - `initiated_by: <email>` from `git config user.email` (fallback: `unknown`)
   - `last_actor: <email>` and `last_actor_at: <ISO timestamp>` — same email,
     same timestamp at creation
   - `opportunity: <opp>` (matches the State Schema field name) and
     `run_id: <runId>` — recorded so a transcript reader can identify
     the run from run_state.yaml alone.
   - `workspace: <run_workspace.workspace>` — the ace-web workspace the run
     is built in (written on EVERY run, default workspace included). Every
     later reader — the summary URL, `run-surface-audit`,
     `output-preview-capture`, `/ace:release` — takes the workspace from here.

7. **Ingest the prior run, and close it out.** A new run does NOT start
   from nothing and does NOT start from everything. Both halves matter and
   neither happens by itself.

   - **7a. Inherit.** The prior run is the newest older sibling under THIS
     opp folder's `runs/` — in the run's own workspace (`resolve_opp_path`
     with `aceRootFolderId: run_workspace.drive_root_folder_id`). For a
     partner workspace that is the partner's run (e.g. the clone its reviewers
     already reviewed), and the reviewers' saved answers bind from that
     workspace's own `<opp>/inputs/decision-overrides.yaml` — ace-web writes it
     under the workspace's Drive root and `decisions_append_rows` walks up
     from THIS run folder to find it, so nothing extra is needed as long as
     the run folder is in the right workspace. Call `ingestPriorRun` from
     `lib/decisions-ingest.ts` with the **immediately-prior run's**
     `decisions.yaml` plus the accumulated `human-decided` set. What
     carries is weighted by WHERE a decision came from, never by how
     recent it is: `human-decided` **binds**, `ai-default` is **advisory**
     and freely re-decidable, `superseded` does not travel. Read **one
     run back**, never the full history — that is the anti-cruft rule,
     and it is why the operator had to hand-reset an opp's
     `open-questions.md` on 2026-08-19 after six runs of ACE's own
     reasoning had piled up.

     Before writing any decision row, check it with
     `conflictsWithRuling`. A non-null result means this run is about to
     overwrite something a human settled: honour it, or record the change
     as an explicit revision naming the person to re-escalate to. The
     check matches on `id` AND `feedback_ref`, because a run that renames
     the question would otherwise walk straight past the ruling — one
     reviewer's 9 comments were raised under 22 different ids.

   - **7b. Close out the run this one replaces.** A run that was killed
     mid-phase never executes again, so it cannot write its own epitaph —
     and abandonment is the MAJORITY path, not an edge case. Starting a
     fresh run is the evidence the old one died. Write `outcome` onto the
     PRIOR run's `run_state.yaml` (`lib/run-record.ts`): `state`,
     `determined_by: next-run`, `closed_by: <this run id>`, and the
     `cause`/`cause_class` if you know it. When you cannot say, use
     `inferOutcome` — it needs no cooperation from the dead session.

     Also write this run's `lineage` (`supersedes` / `forked_from` plus a
     one-line `reason`). ACE has been recording that reason as prose for
     months — `hh-poverty-targeting/20260728-0705`'s notes open with
     "WHY A FRESH RUN, NOT A RESUME OF 20260727-1406:" and then explain it
     correctly. `lineage.reason` is where that sentence belongs.

   Both are cheap and both are load-bearing: without 7a a reviewer's
   ruling is re-derived from scratch every run, and without 7b the run
   history is a row of anonymous stopping points.

8. **Ensure `<opp>/opp.yaml` exists.** Read it (`drive_read_file`); if
   missing, create with:

   ```yaml
   display_name: <opp>          # default to slug; operator can edit later
   slug: <opp>
   tags: []
   created_at: <ISO timestamp>
   created_by: <email>
   ```

   If opp.yaml already exists, leave it alone — skip this step entirely
   on existing opps. `connect-program-setup` is the only phase skill
   that mutates `opp.yaml` (writes the durable `connect.program` block
   on first program create). All other per-run state lives in
   `run_state.yaml.phases.*.products.*`; ace-web enumerates runs by
   scanning `runs/` directly, not by reading opp.yaml.

7b. **Write the per-run `README.md` index.** Call the
   `render_run_readme` atom with `{runId: "<runId>"}` (omit
   `phaseStatus` — all phases default to `pending` at this point); it
   returns `{markdown}`. Then write the markdown to
   `<opp>/runs/<runId>/README.md` via `drive_create_file` — using the
   run folder id returned by Step 5's `drive_create_folder`. The
   `render_run_readme` call (id-free) and the `drive_create_file` write
   batch into Step 5's second message (the file-writes batch), NOT into
   the folder-create message. **This is the ONLY place you call
   `render_run_readme`.** From here on the README refreshes itself: the
   boundary fence's `verify_phase_artifacts` call derives the phase-status
   map from `run_state.yaml` and rewrites `README.md` on every phase
   completion, reporting `readme_refreshed` — see § Per-Phase Folder
   Lifecycle in `docs/orchestrator-reference.md`.

   Do NOT shell out to `npx tsx -e "..."` against `lib/run-readme.ts`
   — the `render_run_readme` atom exists specifically to remove that dance.

9. **Log the run setup explicitly.** Emit a log line in this exact form
   so transcript readers and ace-web's ingest can pick it up:

   ```
   [orchestrator] starting workspace=<workspace> opp=<opp> run_id=<runId> mode=<mode>
     tenancy: hq=<hq_domain> pm_org=<pm_org> holding_org=<holding_org> ocs=<ocs_team> (<ocs_source>)
     inputs_folder=<opp>/inputs (read-only, <N> files in manifest)
     run_folder=<opp>/runs/<runId>
     manifest=<opp>/runs/<runId>/inputs-manifest.yaml
   ```


## Fallback — `inputs/` is still empty after auto-create + migration


Stop with this message. Fires when the explicit-opp path's Step 5d
finds zero files in `inputs/` after the orchestrator auto-created the
folder and tried to migrate any stray top-level docs (5a + 5b), AND
when the zero-arg discovery path finds no opp at all with an `inputs/`
that has files in it. Do NOT silently fall back to the legacy `PDD/`
picker.

> Opp `<opp>` has no source material in `inputs/` (orchestrator
> already auto-created the folder and tried to migrate any top-level
> docs into it — nothing was found).
>
> `inputs/` is the human-curated evidence pack that seeds the PDD.
> Drop in any combination of source docs, SOPs, questionnaires,
> spreadsheets, prior-pass drafts, or notes — there is no required
> filename. Phase 1 (`idea-to-pdd`) reads everything in `inputs/`
> and synthesizes a formal PDD as the Phase 1 output.
>
> Drop the source material into `ACE/<opp>/inputs/` (the folder
> already exists), and re-run `/ace:run <opp>`. Top-level drops
> directly under `ACE/<opp>/` are also fine — the orchestrator
> auto-migrates them into `inputs/` on next run.

The legacy `PDD/` flat folder is kept readable by ace-web for back-compat
viewing of legacy opps, but is no longer consulted for new runs.
