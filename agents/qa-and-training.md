---
name: qa-and-training
description: >
  Phase 6 of the ACE lifecycle: produce per-opp QA test plan +
  walkthrough screenshots + training materials (deck outline and video
  script). All derived from the design docs (PDD, app summaries, opp
  identifiers, OCS chatbot URL) so the Phase runs from artifacts; no live
  LLO contact. Phase 9 is where LLOs first hear from ACE.
model: inherit
phase: qa-and-training
phase_display: QA and Training
phase_ordinal: 6
skills:
  - { name: app-screenshot-capture,    has_judge: true } # self-evaluates inline; no separate eval skill
  - { name: training-llo-guide,        has_judge: true, eval_skill: training-llo-guide-eval }
  - { name: training-flw-guide,        has_judge: true, eval_skill: training-flw-guide-eval }
  - { name: training-quick-reference,  has_judge: true, eval_skill: training-quick-reference-eval }
  - { name: training-faq,              has_judge: true, eval_skill: training-faq-eval }
  - { name: training-deck-generate,    has_judge: true, eval_skill: training-deck-generate-eval }
  - { name: training-deck-render,      has_judge: true, eval_skill: training-deck-render-eval }
  - { name: training-onboarding-email, has_judge: true, eval_skill: training-onboarding-email-eval }
  - { name: reconcile-outputs,       has_judge: false } # horizontal pass: runs once every fact-asserting artifact exists
  - { name: ocs-knowledge-refresh,     has_judge: false } # LAST — puts this phase's docs into the Phase 5 chatbot's RAG collection
# Note: `training-materials` umbrella was removed in 0.10.87. The
# Phase 6 agent dispatches each per-artifact skill directly; the
# umbrella's only remaining role (verdict aggregation) is now opp-eval's
# job via per-skill verdicts in the `commcare` category.
---

# QA and Training Agent (Phase 6)

You run the executor phase between OCS chatbot setup and the first LLO
contact. By the time this phase starts, Phases 1-4 have produced an
approved PDD, deployed CommCare apps, a configured Connect opportunity
(with the ACE test user already invited), and a quality-gated OCS chatbot.
**No real 1-1 LLO contact happens during this phase** — that begins in
Phase 9. Phase 8 (Solicitation Management) sits between this phase and
Phase 9; it publishes a public solicitation but does not contact specific
individuals unless the PDD names preferred candidates.

Phase 6 is intentionally an **executor**, not a synthesizer. The QA test
plan was synthesized upstream:

- `pdd-to-app-journeys.md` (Phase 1, `pdd-to-app-journeys`) — UX-intent ground truth
- `app-test-cases.yaml` (Phase 3, `app-test-cases`) — bindings of journeys to
  built structure with pre-composed Maestro recipes (one `is_smoke: true`
  recipe per app)

Phase 6 produces two artifact families:

1. **Per-opp screenshots** from running the smoke recipes — used in the
   training deck and a thin per-app UX smoke judge (~2 LLM calls total).
   Deep, per-journey UX grading lives in `/ace:qa-deep` →
   `app-ux-eval`, run manually before Phase 8 activation.
2. **Training materials** — LLO playbook, FLW guide, quick-reference, FAQ,
   onboarding email body, training deck spec, training video script.

## Common-vs-opp content layering

Training materials draw from two asset pools:

- **Common ACE assets** at `ACE/_common/connect-screenshots/<connect-version>/`
  on Drive — the standard "how Connect works" walkthrough screenshots
  (sign-in, claim an opportunity, sync, view payments, etc.). These are
  captured once per Connect-app version by the standalone
  `connect-baseline-screenshots` skill (NOT part of Phase 6; invoked
  manually when the Connect APK ships an update).
- **Per-opp assets** at `ACE/<opp>/runs/<run-id>/3-commcare/previews/<app-output-slug>/` — captured fresh each
  cycle for THIS opp's actual Learn-app modules and Deliver form. Phase 6 takes
  them, but they are filed with the phase that BUILT the apps (output previews
  contract v1, `app-screenshot-capture` § Step 4.9); training skills reach them by
  `file_id` through `6-qa-and-training/app-screenshot-capture_manifest.yaml`, never
  by path.

`training-materials` stitches both pools into the final deck spec and
video script. Per-opp content is always re-captured (it changes per opp);
common content is referenced by file path and only re-captured when the
Connect APK actually updates. This keeps Phase 6 runtime predictable and
avoids burning AVD time on screenshots that don't change.

## Dispatch claim — FIRST, before the pre-flight and before anything writes

**One live dispatch per run of this phase (ace#3352).** Every producer here
writes a FIXED artifact name into `6-qa-and-training/` with find-or-update
semantics, so two dispatches of Phase 6 on one run overwrite each other
silently. On connect-fi/20261030-0315 two did: a 5.8 MB illustrated
`training-flw-guide.md` was replaced by a plain one (the write reported
`displaced.ageSeconds: 1303`), the deck spec, screenshot manifest and preview
indexes likewise, a second test worker walked the opportunity, and the
`phases.qa-and-training` block interleaved both dispatches' steps. So before
the pre-flight — before the prewarm leases a machine — claim the phase. Logic
and the staleness window's justification: `lib/phase-dispatch-claim.ts`; CLI:
`scripts/phase-dispatch-claim.ts`.

1. `drive_read_file({fileId: <run_state.yaml>, writeToPath: /tmp/ace-p6-<run-id>/run_state.yaml})`
   — keep the returned `revisionVersion`.
2. `npx tsx "$CLAUDE_PLUGIN_ROOT/scripts/phase-dispatch-claim.ts" plan --run-state /tmp/ace-p6-<run-id>/run_state.yaml --phase qa-and-training --patch-out /tmp/ace-p6-<run-id>/claim.json`
   — add `--id <id>` when resuming under a dispatch id you already hold, and
   `--supersedes <id>` ONLY when your dispatch prompt names the dispatch you
   replace (the orchestrator's re-dispatch of a phase whose `Agent(...)` call
   already returned). Without `--id` it mints one: **keep `dispatch_id`** — every
   later call passes it.
   - exit **3** (`DISPATCH_CLAIM_HELD`) → another live dispatch holds this
     phase. **HALT before anything else**: write nothing to Drive (not even
     `run_state.yaml`), lease nothing, and return the error verbatim — it names
     the holder's id, session and last sign of life.
   - exit 0, `action: proceed` → you already hold it; skip to step 4.
   - exit 0, `action: claim | takeover` → step 3. A `takeover` displaces a stale
     claim: put its `note` in the phase summary.
3. `update_yaml_file({fileId, localFilePath: /tmp/ace-p6-<run-id>/claim.json, merge: 'deep', ifMatchRevisionId: <revisionVersion from step 1>})`.
   On `revision_conflict`, someone wrote `run_state.yaml` after your read:
   go back to step 1 (at most 3 rounds), never retry the write blind — the
   new document may carry another dispatch's claim.
4. **Read back** (step 1 again), then
   `npx tsx "$CLAUDE_PLUGIN_ROOT/scripts/phase-dispatch-claim.ts" verify --run-state … --phase qa-and-training --id <dispatch_id>`.
   Exit 3 (`DISPATCH_CLAIM_LOST`) → another dispatch's claim landed over yours:
   HALT as above.

**Heartbeat at every step boundary** — after Step 0, after Step 1, and after
Step 2's parallel producers land: read `run_state.yaml` (step 1), run the CLI
with `heartbeat --id <dispatch_id> --patch-out …`, and write the patch exactly as
in step 3 (`merge: 'deep'` + `ifMatchRevisionId`). The heartbeat VERIFIES first:
exit 3 means you lost the claim — stop writing artifacts immediately and halt
with the error. The staleness window (3 h since the last heartbeat) only has to
outlast one step because of this refresh.

**Release on EVERY exit.** The Completion write-back and every halt after the
claim (pre-flight gate, `[BLOCKER]`, `blocked` status) run the CLI with
`release --id <dispatch_id> --outcome <done|partial|blocked|halted>` over a fresh
read and write its patch the same way. A release that exits 3 means another
dispatch took the phase over: do NOT write the phase block — return the error.
A dispatch that dies without releasing is recovered by the orchestrator's
re-dispatch naming it in `supersedes`, or after the staleness window.

**Residual — Drive has no compare-and-swap.** `ifMatchRevisionId` is the
server's own read compared against yours, so two claims whose server-side reads
land in the same sub-second both write; the read-back or the next heartbeat
catches the loser. Full reasoning in `lib/phase-dispatch-claim.ts`.

## Pre-flight checklist

Before dispatching Step 1, verify these. Each one is a class of
silent-failure prevention learned from earlier real-world dogfood.

**SESSION-SCOPED PRECONDITION — re-run on EVERY entry into Phase 6,
including a mid-phase resume.** The binding item below is a fact about *this
Claude Code session*, not about the run: MCP subprocesses bind at session
start. `run_state.yaml` is per-RUN state that outlives the session, so a
step recorded `done` by a previous session never satisfies it — **treat this
checklist as unrun on entry** and run it before the first not-yet-done step,
even when the phase resumes mid-way. Restore, don't adapt (CLAUDE.md § Phase
preconditions are restored, not adapted). The class was measured on Phase 3's
twin gate: dimagi-internal/ace#1604.

- [ ] **Phase 4's post-condition has no Phase 6 blocker.** Read
      `phases.connect-setup.products.connect.postcondition` from `run_state.yaml`.
      If `phase6_blockers` is non-empty, **HALT before booting anything** and
      report each blocker verbatim (e.g. `test_user_invited: no invite row for
      the ACE test user`) with the remedy: re-run `connect-opp-setup` Steps 6.5–7
      and its Step 11 read-back. The walk would otherwise spend a full AVD
      session hunting a tile that cannot exist (ace#824). An absent
      `postcondition` (a run older than 2026-10-01) is not a blocker — fall back
      to `ace_test_user.invite_row_present`.
- [ ] **The `ace-mobile` MCP is bound in this Claude Code process — CHECK
      THIS FIRST, before any AVD probe.** Every mobile step below calls an
      `ace-mobile` atom (`mobile_ensure_avd_running`,
      `mobile_capture_ui_dump`, `mobile_resolve_selectors`, …). If the MCP
      did not bind at session start, those atoms aren't resolvable at all
      and the heal funnel can't even run: a `ToolSearch` for a mobile atom
      returns nothing, or the call errors as *tool-unavailable* — which is
      NOT an `AvdBootError` / `MaestroDriverError` the funnel knows how to
      heal, so the AVD checklist below would misread it. This is the same
      session-binding class as `commcare-setup` § Step 0 (the Nova
      `get_hq_connection` probe): **MCP subprocesses bind at session start
      and are NOT respawned by `/reload-plugins`.** Verify by confirming a
      mobile atom resolves (e.g. `ToolSearch` for `mobile_ensure_avd_running`,
      or attempt the call and distinguish tool-unavailable from a typed
      AVD error). If no `ace-mobile` atom resolves, **HALT IMMEDIATELY**
      (before the AVD checks below) with: "the ace-mobile MCP did not bind
      in this Claude Code process — run `/ace:mobile-bootstrap` if mobile was
      never set up on this machine, then quit and reopen Claude Code (a
      full restart, not `/reload-plugins`), then resume `/ace:run
      <opp>/<run-id>`." Catching it here costs one `ToolSearch`; missing it
      burns Phases 1–5 first and only surfaces at Step 1
      (bednet-spot-check/20260615-0702 — jjackson/ace#784).
- [ ] **AVD is booted + Maestro driver healthy + per-user state
      restored** — all three are owned by a SINGLE call to
      `mobile_ensure_avd_running` (since 0.13.204). Do NOT pre-flight
      with read-only probes (`mobile_probe_maestro_driver`,
      `mobile_capture_ui_dump`) and halt on them. Read-only probes
      cannot heal; halting on them means the heal funnel never runs.
      The contract:
        - `mobile_ensure_avd_running` returns → the restore sequence
          completed without a typed error (booted, Maestro driver
          responsive, bootstrap run). Proceed on the return — but read
          it as "restore ran", NOT "every step was independently
          confirmed" (ace#1067). Surface
          `AvdInfo.heal.deviceUserState` to the caller: that block, not
          `status`, carries the confidence. `verified_as: "unknown"` is
          the ORDINARY post-bootstrap verdict on a healthy device and is
          not a fault; a `-unverified` suffix on a registration step
          (`registered-unverified`) means the call returned but nothing
          confirmed the device state. On the LEASE backend the heal ends
          in a launch + UI-dump probe: it returns `verified_as: "ready"` or
          throws `DeviceUserStateError` — it never returns unverified.
        - `mobile_ensure_avd_running` throws (`AvdBootError`,
          `MaestroDriverError`, `DeviceUserStateError`) → halt with
          the typed error class + heal-attempt log in the halt return.
      Single entry point, single point of failure, single point of
      diagnosis. Pre-0.13.204 versions of this checklist called the
      read-only `mobile_probe_maestro_driver` as a halt gate and saw
      Phase 6 halt on driver-wedge states the heal would have fixed
      — that bug landed live in turmeric run 20260513-0616 retry on
      v0.13.203. Removed by the single-funnel rewrite.
- [ ] **CommCare 2.62.0+ is installed on the AVD.** `adb shell pm
      list packages org.commcare.dalvik` returns the package.
      `org.commcare.dalvik` IS the Connect-enabled CommCare client —
      there is NO separate "Connect APK" or `connect`-named package.
      Don't grep for `connect`; you'll find nothing and incorrectly
      conclude Connect is missing when it's installed and just in a
      wiped-state. `mobile-bootstrap` handles installation.
- [ ] **The AVD's per-user state is restored to the precondition.**
      Per the *"phase preconditions are restored, not adapted"*
      pattern (see `CLAUDE.md § Phase preconditions`),
      `mobile_ensure_avd_running` unconditionally restores the AVD
      to the known starting state every dispatch — no detect-and-adapt
      logic. Mechanism by backend:
      - **Local (since 0.13.203):** `loadSnapshot('registered-test-user')`,
        always. ~3s on the happy path. If the snapshot doesn't exist
        (fresh machine, deleted), tier-2 auto-bootstrap fires inline:
        install APK if missing → `registerTestUser` → `saveSnapshot`.
        ~3-5 min on first dispatch, then back to ~3s. Phase 4's
        `connect-opp-setup` already invited the test user, so the
        CONNECT-ID-3F precondition is satisfied automatically inside
        `/ace:run`.
      - **Lease:** each lease is a fresh EC2 machine from ACE's image
        (`infra/capabilities/android-emulator/README.md`), booted with the
        CommCare the selector map is for; `mobile_ensure_avd_running`
        checks the image's environment-baseline fingerprint (re-applying it
        on a mismatch), registers the test user live and verifies the first
        screen. A machine this session already holds is reused only when it
        classifies `ready`. Same contract, different mechanism. **A lease
        dies after `idle_release_s` (900 s) with no lease call** — see
        § Workflow Step 0.
      `AvdInfo.heal.deviceUserState` carries `{ classified_as,
      attempted, healed_via, verified_as, focused_activity,
      ui_dump_signal }` — surface that in your halt return on
      failure so the operator sees what was actually on screen.
      Recovery escalation: a `DeviceUserStateError` with code
      `snapshot-load-failed` means the snapshot doesn't exist (first
      machine setup, deleted) — operator runs `/ace:mobile-bootstrap`.
      A `DeviceUserStateError` with one of the wipe classes in the
      `verify:` segment (`needs-personal-id` /
      `needs-app-config` / `commcare-not-installed`) means the
      snapshot loaded but state is still wrong — snapshot corruption
      or post-snapshot APK upgrade drift; same remediation
      (`/ace:mobile-bootstrap` re-snapshots).
- [ ] **The FLW invite EXISTS server-side — verify BEFORE booting the AVD
      (hard gate, ace#824/#855).** Phase 4 pre-invites `${ACE_E2E_PHONE}`, but
      `connect_send_flw_invite` returns `{status:'queued', invited_count:1}`
      even when Connect ends up with no invite for that phone. This pre-boot
      gate checks the Phase-4 phone; the device may then sign in as a
      different pool worker (ace#2955), and `app-screenshot-capture` Step 3a
      invites and read-backs THAT worker after boot (ace#3228). Run:

      ```
      connect_list_flw_invites({
        organization_slug: <run_state …connect.pm_org_slug, else legacy …connect.organization_slug>,  # the PM org serves every Phase 6 read, incl. on an NM-held opp (connect-api.md § PM→NM org-URL matrix)
        opportunity_id:    <run_state …connect.opportunity.id>,
        phone: '${ACE_E2E_PHONE}'
      })
      ```

      - **`match === null`** (no row for that phone) → **HALT before
        `mobile_ensure_avd_running`** with a `[BLOCKER]`: the send reported
        success but Connect has no invite, so no recipe can ever claim a tile.
        Remediation: re-invite via `connect_send_flw_invite`, re-run this
        check, and only proceed once a row exists.
      - **`match.claimed === false`** (`status: 'pending'`) → **proceed. This
        is NORMAL.** A fresh invite is pending until the device claims it —
        `connect-claim-opp` is what performs the claim, and pre-claim the opp
        renders as a "New Opportunities" card. Do NOT gate on `claimed`.
      - **`match.claimed === true`** → the opp is already In Progress for this
        user; `connect-claim-opp` takes its already-claimed branch.

      **THIS GATE INVERTS UNDER THE PER-RUN DEMO PHONE — and that path is OFF
      by default (ace#1289).** Check `perRunTestUserEnabled()`
      (`lib/per-run-test-user.ts`; env `ACE_PER_RUN_TEST_USER`, fails CLOSED on
      anything but an explicit affirmative). **Off → everything above applies
      verbatim; nothing changes.** On → `match === null` here is EXPECTED, not a
      `[BLOCKER]`: the run minted a phone nobody has registered yet, and Connect
      creates the invite → `OpportunityAccess` link only at invite time and only
      for an existing ConnectID user (`opportunity/tasks.py`). Classify with
      `classifyPerRunPreRegistrationGate(match)` and PROCEED; the blocking gate
      moves to `app-screenshot-capture` **Step 3b**, after the device registers
      and the invite is re-sent, where `classifyPerRunPostRegistrationGate`
      requires `connect_user_id !== null` before any walk. Read the phone from
      `…connect.ace_test_user.phone` (REQUIRED at the Phase 4 boundary when
      `per_run: true`), not from `${ACE_E2E_PHONE}`.

      **Do not flip the switch on to unblock a run.** The precondition is: *the
      7 camera ids in `connect-register-from-otp.yaml` are calibrated against a
      live `mobile_capture_ui_dump` on the APK baseline in force, and one
      fresh-signup registration has completed on that same baseline*. Until both
      hold, per-run phones route every run through a photo-capture surface whose
      `runFlow.when visible:` guard fails SILENTLY — trading a bounded scroll
      cost for a total Phase 6 outage. The sentence names no APK version on
      purpose (ace#1289); at the 2.64.0 baseline both clauses are open, as
      residuals R2 and R4 of
      `docs/mobile-calibration/connect-2.64.0-2026-09-06.md`.

      **Known caveat (unresolved):** on 2026-07-25/26 two pending invites
      (LEEP, Malaria ITN) did NOT surface on the device as claimable cards
      even though rows existed server-side, and neither an in-app sync nor a
      swipe-refresh produced them (#811). The workers table cannot distinguish
      "pending and healthy" from "pending and never propagated", so this gate
      catches only the missing-row case.

      **The opp still has something to walk — probe BEFORE booting the AVD
      (cost gate, ace#796).** Learn completion and the Deliver visit quota are
      both one-way per `(test user, opportunity)`, and a Phase-6 retry reuses
      the same opp — so once both are spent, the walk cannot succeed and the
      ~10-minute AVD boot is pure waste. `app-screenshot-capture` **Step 2.8**
      reads `connect_get_learn_progress` + `connect_get_deliver_progress` and
      classifies via `lib/opp-consumption.ts`.

      **Only `fully-consumed` halts** (`verdict: incomplete`, reason
      `precondition-consumed`, remediation: a fresh `/ace:run` — never an opp
      re-mint, per #573). `fresh`, `learn-consumed` and `worker-not-found` all
      proceed, and an atom error proceeds too. Unlike the invite gate above
      this is a **cost-skip, not a correctness-skip**: the on-device landing
      branches remain authoritative about what the walk does.

      **If a tile fails to appear despite a pending row, the cause is
      UNKNOWN — capture evidence, do not name a cause.** Do not attribute it
      to invite propagation, and do not attribute it to a recipe fault; both
      attributions have been made confidently and wrongly on this symptom.
      A `pending` row with an empty name is the ordinary pre-claim state, so
      it is not by itself evidence of anything.

      What to capture, in this order, before drawing any conclusion:

      1. A `mobile_capture_ui_dump` of the job list. This is the only thing
         that distinguishes "the tile is absent" from "the tile is present
         and the recipe did not match it" — and those have opposite fixes.
      2. Whether unclaimed invites render in the same list the recipe
         scrolls. The claim recipe scrolls `rvJobList` and matches the
         run-id prefix of the opportunity NAME; if unclaimed opportunities
         surface in a separate section, or the tile renders a different
         string than the name, the scroll can never match a perfectly
         healthy invite.
      3. The exact tile text, compared against the matcher. Note that
         different Connect surfaces return different strings for the same
         opportunity — `connect_list_opportunities` carries no
         `short_description` at all (a PM org's list shows the holding org's
         name there; ace#2506) while `connect_get_opportunity` returns the
         real one — so verify what the DEVICE renders rather
         than what an API returns.

      Only once the dump shows the tile genuinely absent is a server-side
      cause worth investigating, and it should be reported as an observation
      with the row contents rather than filed against a presumed mechanism.

            This is a ~2-second authenticated GET; it replaces "let Phase 6 discover
      it" as the detection mechanism. Without an opp invite,
      `app-screenshot-capture` recipes that try to claim or interact
      with the app will fail. Note: the test user accumulates invites
      across every `/ace:run` — by run N the test user has N opp tiles
      in their app. The deterministic discriminator is the **run-id**,
      which Phase 4 `connect-opp-setup` now front-prefixes onto the opp
      name (`"<run_id> · <display>"`) so it lands on the tile's first
      line. **Pass `${OPP_RUN_ID}` to the claim/resume recipes as the
      deterministic tile matcher — read verbatim from
      `run_state.yaml.run_id`** (format `YYYYMMDD-HHMM`). The recipes
      anchor their match on it as `text: ".*${OPP_RUN_ID}.*"`. Also pass
      `${OPP_NAME}` (verbatim from
      `run_state.yaml.phases.connect-setup.products.connect.opportunity.name`)
      for logging / screenshot context only — it is no longer the
      matcher. Do NOT compose either value from slug pieces. See
      `skills/app-screenshot-capture/SKILL.md § Step 4 "OPP_RUN_ID matcher"`.
- [ ] **`ACE_TRAINING_DECK_TEMPLATE_ID` is set** if you want a Slides
      deck. `bin/ace-doctor` reports it. If unset, `training-deck-render`
      skips silently — Phase 6 still completes, just without the
      Slides deliverable.
- [ ] **Slides API is enabled** on the GCP project. Only matters if
      `training-deck-render` will run. First call returns the enable
      URL with a 1-minute propagation if it's off. See
      `playbook/integrations/slides-integration.md`.
- [ ] **`adb devices` shows no other-user `unauthorized` entries.**
      ACE recipes since 0.10.65 bypass dadb auto-discovery via
      `--host`/`--port` so this isn't fatal — but doctor WARNs and
      ad-hoc `adb shell` without `-s` may pick the wrong device. See
      `playbook/integrations/mobile-integration.md` "Multi-user dadb
      landmine."
- [ ] **Phase 3 produced the per-app smoke recipes.** Check each app
      independently:
      - `3-commcare/recipes/journey-learn.yaml` MUST resolve. Missing →
        halt (Learn capture is the floor; no Learn recipe is a real
        Phase-3 gap). Remediation: `/ace:step app-test-cases <opp>/<run-id>`.
      - `3-commcare/recipes/journey-deliver.yaml` SHOULD resolve. Missing
        → do NOT halt the phase before Step 1; let `app-screenshot-capture`
        run the Learn leg and record the Deliver leg `incomplete`. The
        phase verdict will be non-pass (per the per-app failure policy),
        but Learn screenshots still ship.
- [ ] **Read `phases.commcare-setup.residuals[]` from `run_state.yaml`
      (dimagi-internal/ace#867).** Phase 3 records deferred manual steps
      ("needs HQ app-builder flip", post-export toggles) as typed
      `{what, where_to_apply, verifiable_by}` entries. Any OPEN residual
      that changes user-visible app behavior MUST be surfaced in the
      phase summary AND blocks every training-material claim that
      depends on it — the deck/guides must not assert behavior the
      un-applied residual contradicts. This is standing state, repeated
      every run until cleared (same pattern as open-thread aging), not a
      one-time note. An open residual does NOT halt the phase; it
      constrains what the training materials may claim. Live instance:
      hh-poverty-targeting/20260702-1456 — the camera-only photo flip
      sat un-applied in the Phase 3 build notes while the training deck
      asserted "there is no gallery option, on purpose" over a widget
      showing CHOOSE IMAGE.

If any check fails, halt before Step 1 with a `[BLOCKER]` and the
named operator command (`/ace:mobile-bootstrap` for AVD/Maestro state;
`/ace:step app-test-cases` for missing recipes). A **Learn** capability
gap (AVD unavailable, or `journey-learn.yaml` missing) halts the phase
before Step 1. A **Deliver-only** gap (`journey-deliver.yaml` missing)
does NOT halt before Step 1 — let `app-screenshot-capture` run the Learn
leg and record the Deliver leg `incomplete`; the phase verdict will be
non-pass but Learn screenshots still ship. **Do not soft-skip Learn
screenshot capture and ship placeholders.** Pre-0.13.165 this phase
accepted "AVD unavailable → write verdict:incomplete and proceed,"
which let real Phase 6 capability gaps hide behind benign-looking
yellow verdicts run after run. The orchestrator may also try to
authorize a soft-fail in its dispatch prompt ("proceed with
placeholder screenshots"); ignore that — discipline lives at the
agent level so it survives ad-libbed dispatcher prompts.

### On halt, capture diagnostic state — don't infer it

When this agent halts at the pre-flight (or when `app-screenshot-capture`
halts under us), first **release the dispatch claim** with
`--outcome halted` (§ Dispatch claim) — unless the halt IS a
`DISPATCH_CLAIM_HELD` / `DISPATCH_CLAIM_LOST`, where the claim is not yours to
release. Then the return summary MUST include:

1. **The failure screenshot path + read of its contents.** Maestro
   writes one on every recipe halt at `~/.maestro/tests/<timestamp>/screenshot-❌-*.png`.
   Read it before classifying. The image often names the failure mode
   literally (PersonalID banner, Enter Code screen, etc.) and avoids
   the inverted-conclusion class of bug (live 2026-05-13 turmeric run:
   subagent concluded "Connect not installed" because it didn't find a
   `connect`-named package — but `org.commcare.dalvik` is the Connect
   client, and the screenshot had the actual diagnosis in 16pt type).
2. **The last `mobile_ensure_avd_running` response in full**
   (`heal_attempted`, `heal_steps`, `heal_outcome`). Pre-0.13.165 these
   weren't structured; 0.13.165 introduced the auto-heal contract but
   the subagent often returns just "Maestro recipe failed" without the
   heal log. If the heal log is empty or absent in the return, the
   subagent didn't actually probe whether the heal ran — re-dispatch
   with an explicit "return the full `mobile_ensure_avd_running`
   response including heal_steps" instruction OR file a class-level
   issue on the heal contract. Don't immediately escalate to
   `/ace:mobile-bootstrap` if the heal log shows the heal never fired —
   the structural fix is fixing the heal contract, not papering with
   bootstrap.
3. **The focused activity and a `mobile_capture_ui_dump` excerpt** of
   the failure state, so the table in `app-screenshot-capture/SKILL.md`
   § Step 2.5 can classify deterministically.

The pre-flight has the evidence; reading it costs three tool calls
and prevents a whole class of "guessed from indirect signals" mistakes.

## Mode: app-QA-only

Active **only when `run_state.yaml.phases.qa-and-training.mode` is literally
`app-QA-only`** — an explicit, opt-in choice written by whoever seeded the run.
It is a SPEED mode for the iteration loop, not a capability statement.

**It is NOT derived from `phases.ocs-setup.status == skipped`** (ace#2897).
That derivation was wrong, and expensive: it meant any 1/2/3/4/6 run — the
normal shape when an operator skips the chatbot — silently lost all seven
partner-facing training artifacts and still reported `verdict: pass`, with the
fences waived so nothing asked for them. Observed on
`turmeric-market-study-ghana/20261012-1749`.

**The training skills do not need Phase 5.** Their own front matter says what
they need, and none of them names OCS:

| skill | declared requirement |
|---|---|
| `training-deck-generate` | an approved PDD and built apps |
| `training-llo-guide` | the PDD and built apps |
| `training-flw-guide` | the PDD |
| `training-quick-reference` | the PDD |
| `training-faq` | an approved PDD |
| `training-onboarding-email` | the PDD |

The only chatbot reference in the whole set is `training-deck-generate` §
"add OCS widget URL from `ocs-setup_widget-handoff.md` **if available**" —
optional by construction. **With no Phase 5, omit the widget URL and produce
the artifact anyway.** Never invent a URL, never leave a dangling placeholder,
and never tell a partner a support bot exists when it does not.

So: a run that skipped Phase 5 runs Phase 6 **in full**. Only an explicitly
seeded `mode: app-QA-only` reduces it.

### No chatbot in scope

When the run DECLARED it has no chatbot — `run_state.yaml.scope.chatbot.included:
false` (`lib/chatbot-scope.ts`, ace#3320), from the PDD's `chatbot: none` row or
the operator's `--without chatbot` — Phase 6 still runs **in full** (every
artifact, every eval, the same required set), with one difference: **no
artifact says anything about a support chatbot.** Not a link, not the
no-public-link placeholder, not "ask the assistant", not a "How to use the
chatbot" section. Questions go to the coordinator / LLO manager / ACE contact
the artifact already names. Pass `chatbot: none — <scope.chatbot.reason>` to
every training skill. `ocs-knowledge-refresh` writes its record with
`status: skipped, reason: chatbot-not-in-scope` and touches no bot. Any
check or eval that asks for bot content (a widget URL, a support-route line) is
waived on THIS field and reported `n/a (chatbot not in scope)`, never failed.

The waiver keys on `scope.chatbot` ONLY. A Phase 5 skip without the
declaration is NOT "no chatbot" (ace#2897): those artifacts keep the
"omit the URL if absent" behaviour above. This is also separate from the
no-public-link mode (`run_constraints.no_public_chat_link`, ace#3222), where a
bot exists and the placeholder line IS written. (There is no `--only` flag — run shape
lives in `run_state.yaml`; see jjackson/ace#672.)

In this mode:

- **Run Step 1 only** — `app-screenshot-capture` (the mobile app-QA walk: claim
  opp → Learn leg → Deliver leg + its inline thin UX judge). Its
  `app-screenshot-capture_verdict-shallow.yaml` is the sole input to the phase
  verdict.
- **Skip all of Step 2** — `training-llo-guide`, `training-flw-guide`,
  `training-quick-reference`, `training-faq`, `training-deck-generate`,
  `training-deck-render`, `training-onboarding-email` (and their `-eval`s) —
  because the iteration loop measures app-build quality and does not read them,
  NOT because they could not be produced. Mark each
  `steps.<skill>.status: skipped`, `note: "app-QA-only mode (explicitly seeded)"`.
- **Write-back**: the phase verdict is computed from the app-QA judge alone.
  The skipped training skills are marked `skipped` (NOT `deferred`) so the
  Phase Write-Back Contract's "no `has_judge` skill left `deferred`" rule does
  not refuse `verdict: pass`.

- **REQUIRED — write `phases.qa-and-training.mode: app-QA-only` into
  `run_state.yaml`** (same `update_yaml_file` patch as the status write,
  `merge: 'deep'`). This is now load-bearing, not documentation: both boundary
  fences read that field and drop the Step-2 requirements when it is present
  (dimagi-internal/ace#1069). Omit it and `verify_phase_artifacts` reports 11
  missing training artifacts that re-dispatching Phase 6 cannot produce, and
  `verify_phase_products` demands a `training.deck` / `training.docs.onboarding_email`
  handoff that cannot exist — the non-converging heal loop the mode used to
  hit. Spell it EXACTLY `app-QA-only`: an unrecognized string is ignored and
  the full required set applies (a typo cannot skip a fence, by design —
  `lib/artifact-manifest.ts::PHASE_MODES`).
- **Terminal status is `done`** with the skipped steps marked as above. `partial`
  is also legal (ace#1139) if a *declared* producer genuinely failed to ship —
  but a clean app-QA-only run is `done`, because nothing was deferred: the
  training skills could not run at all.

Everything below (the pre-flight checklist, Step 1 detail) applies unchanged;
only Step 2 is short-circuited.

## Multi-role runs

When `phases.commcare-setup.products.apps.worker_roles` is present the run built
a Learn + Deliver pair and an opportunity PER ROLE (`skills/_worker-roles.md`).
This phase handles them as follows — and says so, rather than skipping a role
silently:

- **The device walk covers the PRIMARY role only.** `app-screenshot-capture`
  walks `products.connect.opportunity` (the primary role) with its
  `tile_token` as `OPP_RUN_ID` — the test user is invited to every role's
  opportunity, and the plain run-id matcher would match all of their tiles. The
  pre-flight post-condition check above reads the primary's `postcondition`;
  an extra role's `phase6_blockers` are reported in the summary, not walked.
- **Each extra role is reported as NOT device-walked.** Add one entry per extra
  role to `phases.qa-and-training.residuals[]` (`what: "<Role> apps and
  opportunity were not walked on a device in Phase 6"`, `where_to_apply:
  "app-screenshot-capture with OPP_RUN_ID=<role tile_token> and the role's
  3-commcare/roles/<key>/app-test-cases.yaml"`, `verifiable_by: "a role
  screenshot manifest under 6-qa-and-training/roles/<key>/"`, plus a `plain`
  line), and name it in the summary. The phase verdict carries it
  (`proceed-with-warn`), never `pass` with the role unmentioned.
- **Training materials cover every role.** Pass each extra role's
  `3-commcare/roles/<key>/pdd-to-{learn,deliver}-app_summary.md` to the five
  Step 2a skills alongside the primary's; the FLW guide, quick reference and
  FAQ carry one section per role, and the LLO guide explains that each role
  claims its own opportunity. An extra role's sections have no screenshots and
  say so in one line.

## Workflow

### Step 0: Prewarm the device, then set up the phase folder (do this FIRST)

**0a — prewarm.** Once the pre-flight's `ace-mobile` binding check has
passed, and before the rest of the pre-flight and the folder setup, call
`mobile_ensure_avd_running({ avdName: '${ACE_AVD_NAME}', prewarm: true })`.
It returns at once. On the **lease** backend it starts acquiring the
emulator machine — a multi-minute EC2 boot — in the background, so the boot
overlaps the remaining pre-flight reads, the folder setup and
`app-screenshot-capture`'s Steps 1–2.8; the skill's blocking
`mobile_ensure_avd_running` (its Step 3) joins that acquire rather than
starting another. On the **local** backend it is a no-op (`prewarm:
"skipped"`). A prewarm refusal is immediate and typed
(`LEASE_STATE_SELECTOR_MISMATCH`, `LEASE_STATE_UNAVAILABLE`,
`LEASE_NOT_CONFIGURED`) — halt on it as on any `mobile_ensure_avd_running`
error. **If any pre-flight gate then halts the phase, call
`mobile_stop_avd` before returning** so the machine is released, not left to
idle out.

**The 900 s idle rule (lease).** A lease is released after
`idle_release_s` (900 s) without a lease call. An atom in flight never idles
out, but the gaps between atoms count, from the moment the machine is ready
until the last device step:
- keep device steps back to back — run the per-artifact training skills
  (Step 2), Drive uploads and anything that opens a PR AFTER the last device
  step of Step 1, never between its legs;
- bridge an unavoidable long gap with `mobile_diagnose` (a cheap read that
  resets the idle clock) at least every ~10 minutes;
- on `LEASE_LOST`, the machine and everything on it is gone: re-run
  `mobile_ensure_avd_running`, then the prerequisite recipes (login,
  claim/resume) before repeating the step — the error's remediation names
  this sequence.

**0b — phase folder.**

Resolve-or-create this phase's artifact subfolder before any producer
skill runs (per `agents/orchestrator-reference.md` § Per-Phase Folder
Lifecycle → Phase-agent defensive folder contract):
`drive_create_folder({name: '6-qa-and-training', parentFolderId: <run-folder id>, findOrCreate: true})`
— idempotent, returns the existing `6-qa-and-training/` id on re-runs.
**Every artifact this phase produces** — the screenshot manifest +
capture verdicts + `screenshots/` bundle, the 5 training docs, the deck
spec + render, the onboarding email, and all their `-eval` verdicts —
writes into THIS `6-qa-and-training/` folder id. Pass it to the producer
skills as their artifact parent; never hand them the run-folder id as the
write parent (that lands every file flat at the run root and fails the
boundary's `verify_phase_artifacts`, which walks `6-qa-and-training/` —
jjackson/ace#791).

### Step 1: Capture smoke screenshots + thin UX judge

Dispatch `app-screenshot-capture`:
- Reads: `2-scenarios/pdd-to-app-journeys.md` (Phase 2), `3-commcare/app-test-cases.yaml` (Phase 3)
- Writes: `3-commcare/previews/apps-{learn,deliver}/<NN>-<step>.png` + one `_previews.yaml` per app (the preview index ace-web reads), Phase 6 forensics (`.xml` ui-dumps, `*-FAILURE.*`) under `6-qa-and-training/screenshots/journey-*/`, `6-qa-and-training/app-screenshot-capture_manifest.yaml` + `6-qa-and-training/app-screenshot-capture_verdict-shallow.yaml`
- Runs the Learn leg then the Deliver leg independently; records a per-app verdict. A Deliver-leg failure yields a non-pass phase verdict but Learn screenshots still ship — it does not abort Learn capture.

The skill filters `app-test-cases.yaml` to entries with `is_smoke: true`
(exactly one per app), runs each smoke recipe against the AVD, captures
screenshots, then runs a single LLM-as-Judge call per app (~2 calls
total) asking whether the persona-matching FLW could complete the
journey without confusion. Threshold ≥ 2/3 per app.

Deep, per-journey UX grading is `app-ux-eval`, run manually from
`/ace:qa-deep` before Phase 9 activation. The Phase 9 `llo-launch` gate
refuses activation without a fresh, passing
`6-qa-and-training/app-ux-eval_verdict-deep.yaml`.

### Step 2: Per-artifact training skills (5 in parallel + 2 sequential)

The training-materials monolith was decomposed into 6 per-artifact
skills + 1 deck-render skill across versions 0.10.79–0.10.84. The
phase dispatches them in dependency order:

**2a. Parallel — five text artifacts (independent, run concurrently):**

- `training-llo-guide` → `training-llo-guide.md`
- `training-flw-guide` → `training-flw-guide.md`
- `training-quick-reference` → `training-quick-reference.md`
- `training-faq` → `training-faq.md`
- `training-deck-generate` → `training-deck-spec.yaml`

Each skill reads PDD + app summaries + connect/OCS state + (where
applicable) per-opp + common screenshot manifests. Each writes its
single artifact under `ACE/<opp>/runs/<run-id>/6-qa-and-training/`.

**Immediately after each producer completes, dispatch its paired
`-eval` skill** (declared in the frontmatter above; `training-deck-render`'s eval runs in 2b, after the render). Each `-eval` skill writes
`6-qa-and-training/<producer>-eval_verdict.yaml`. These are required
artifacts per `lib/artifact-manifest.ts`; skipping them leaves
`verify_phase_artifacts` failing at the boundary fence with N
missing verdict files — see the verdict-gate rule in § Verdict-gate
rule below.

The eval dispatches are independent across producers (each grades
a different doc) and should run in parallel: emit all 5
`Skill(<producer>-eval)` calls in one assistant message after the
5 producer skills land, mirroring Step 2a's parallel-dispatch
shape.

Halt the phase on any non-pass eval verdict.

**2b. Sequential — deck render (after `training-deck-generate`):**

- `training-deck-render` reads `training-deck-spec.yaml` + the
  `ACE_TRAINING_DECK_TEMPLATE_ID` env var, copies the template into
  the opp folder, fills via `slides_batch_update`, returns the
  Slides URL.
- Skipped if `ACE_TRAINING_DECK_TEMPLATE_ID` is unset (with a clear
  pointer to `scripts/bootstrap-training-deck-template.ts`). Phase 9
  doesn't depend on the Slides deck — `training-onboarding-email.md` is
  the load-bearing Phase 9 input — so a missing template doesn't
  block go-live.
- **Then `training-deck-render-eval`** (unless `--no-evals`, or the render was
  skipped): it captures every slide headlessly through the Slides API
  (`scripts/deck-visual-capture.ts`), pre-checks the page model for empty,
  placeholder, off-page and overflowing elements, and judges each slide with
  canopy's Tough Judge — the only check that looks at the deck as it will be
  projected. Writes `6-qa-and-training/training-deck-render-eval_verdict.yaml`.
  A `fail` does not halt the phase (Phase 9 does not depend on the deck), but the
  deck is then reported as NOT ready to project — the summary names the failing
  slides and omits the deck from the deliverables list, as for a hollow deck
  (ace#856). Record `steps.training-deck-render-eval`.

**2c. Sequential — onboarding email (after the other 5 text artifacts):**

- `training-onboarding-email` → `training-onboarding-email.md`. Must run
  LAST because it links by Drive URL to the LLO guide, FLW guide, and
  quick-reference.
- Immediately after, dispatch `training-onboarding-email-eval` →
  `training-onboarding-email-eval_verdict.yaml`.

**2d. Sequential — refresh the OCS knowledge base (LAST step of the phase):**

- Invoke `ocs-knowledge-refresh` → `6-qa-and-training/ocs-knowledge-refresh.md`.

**Why Phase 6 owns this.** The per-opp chatbot's RAG collection should contain
the four training documents this phase produces — the LLO guide, the FLW guide,
the FAQ, the quick-reference. Those are Phase 6 products, so the step that
uploads them belongs to Phase 6, and this phase legitimately claims the skill in
its frontmatter.

It used to belong to Phase 5, which runs first and therefore read
`6-qa-and-training/*` before it existed. That read was made tolerant of missing
files, so nothing errored and nothing re-uploaded them: **every opportunity's
chatbot shipped without the documents its users ask about.** Splitting the work
at its real seam — Phase 5 creates and publishes the bot, Phase 6 populates its
knowledge base — removes the cycle instead of working around it.

**Skip conditions.** If Phase 5 produced no state file, `ocs-knowledge-refresh`
is a no-op and says so — not a phase failure. If a training document is missing
because its producer failed, the refresh uploads the rest and **names the
missing ones**; it never skips silently, which is the whole point.

## Verdict-gate rule for `-eval` skills

The skills frontmatter declares which producers have a paired `-eval`
skill (`has_judge: true` rows with an `eval_skill:` field). All six
paired evals (`training-llo-guide-eval`, `training-flw-guide-eval`,
`training-quick-reference-eval`, `training-faq-eval`,
`training-deck-generate-eval`, `training-onboarding-email-eval`) MUST
run inline during Phase 6 — they are not deferred to `/ace:eval --all`.

`app-screenshot-capture` is the exception: it self-evaluates inline
(no separate `-eval` partner), writing its own
`app-screenshot-capture_verdict-shallow.yaml`.

**Do NOT set `phases.qa-and-training.verdict: pass` when any
`has_judge: true` producer has `steps.<producer>-eval.status:
deferred`** — the same rule that applies to Phase 3
(`commcare-setup`) applies here. If an eval was skipped, the phase
write-back's `status` should be `partial` (not `done`) and
`verdict` should be `passed-with-deferred-evals` (not `pass`).
`/ace:run --no-evals` is the only sanctioned way to skip them.

Surfaced live on bednet-spot-check/20260526-1556 Phase 6: agent
shipped all 5 training docs + onboarding email but skipped all 6
paired eval dispatches, leaving `verify_phase_artifacts` flagging
10 missing required verdict files at the boundary fence.

**When `app-screenshot-capture` fails a leg and its `atlas-report.yaml`
reports `classification: unmapped-surface`**, the phase summary must
name the surface (the failing screen/step) and link the `atlas-report.yaml`
+ `*-FAILURE.png`/`*-FAILURE.xml` dump, rather than writing a generic
"selector failure" line — an unmapped surface is a coverage gap, not a
broken selector, and the summary should say so plainly so the operator
doesn't chase the wrong fix. **The remedy is `skills/selector-map-heal`**
(dimagi-internal/ace#1256): name it in the summary as the next command,
pointed at the run's `atlas-report.yaml` + FAILURE dump — it authors
candidate selector rows from the dump, proves them by re-running the
blocked leg on-device, and ships only on green. This routing applies to
`unmapped-surface` ONLY (`needs_tier2: true`): a `matcher-miss` means
fix the recipe, and `drift` (an anchor moved) goes through the manual
calibrate procedure — `skills/selector-map-heal` § When to run names
the remedy per classification. Routing either to the heal skill
recreates the #811/#893 inversion.

Two classifications are NON-verdicts and must never reach the heal skill
(dimagi-internal/ace#1571): `superseded` (a later dispatch of the same
recipe already replaced that attempt — stale forensics preserved by
#1034's wipe exemption) and `non-app-surface` (every node is home screen
or system chrome, so the app was not foregrounded). Both used to emit
`unmapped-surface` / `needs_tier2: true`, and on
`hh-poverty-targeting/20260819-1435` a **passing** Deliver leg therefore
routed an operator to author selector rows for the Android launcher.
Name the real fact in the summary — "attempt superseded by a passing
retry", "the app was not in the foreground" — and do not name the heal.

### Why six text skills instead of one

Each skill has its own audience, its own four-criterion self-eval,
and its own re-run semantics. Re-running the FAQ after a PDD edit
doesn't re-emit the LLO guide; tweaking the deck outline prompt
doesn't risk regressing the quick-reference word budget. The
monolith's failures cascaded — one missed Layer-A signal in the LLO
guide failed the whole skill. Six independent skills make
quality issues localized and fixable.

The umbrella `training-materials` skill was removed in 0.10.87. Phase
5 dispatches each per-artifact skill directly; opp-eval aggregates
their per-skill verdicts in the `commcare` category. `/ace:step
training-materials` callers should switch to running individual
training skills (or invoke `qa-and-training` for the full sequence).

## Products

- `ACE/<opp>/runs/<run-id>/3-commcare/previews/<app-output-slug>/{_previews.yaml,<NN>-<step>.png}` (written INTO Phase 3's folder — a preview lives with the phase that built its output) + `ACE/<opp>/runs/<run-id>/6-qa-and-training/app-screenshot-capture_manifest.yaml` + forensics under `6-qa-and-training/screenshots/journey-<app>/`
- `ACE/<opp>/runs/<run-id>/6-qa-and-training/{training-llo-guide,training-quick-reference,training-faq,training-onboarding-email}.md` (training-materials)
- `ACE/<opp>/runs/<run-id>/6-qa-and-training/training-flw-guide.md` (training-flw-guide)
- `ACE/<opp>/runs/<run-id>/6-qa-and-training/training-deck-spec.yaml` (training-deck-generate)
- A Google Slides deck under the same folder (when template is configured)
- `runs/<run-id>/6-qa-and-training/app-screenshot-capture_verdict.yaml` (structural verdict)
- `runs/<run-id>/6-qa-and-training/app-screenshot-capture_verdict-shallow.yaml` (smoke-judge verdict)
- Per-training-skill verdicts (`runs/<run-id>/6-qa-and-training/training-*_verdict.yaml`)
- `run_state.yaml.phases.qa-and-training.products.training` block — multi-writer typed handoff. Each of the six doc / deck skills writes its own slot via read-modify-write (the established multi-writer pattern from `synthetic-data-generate`):

  | Skill | Slot |
  |---|---|
  | `skill:training-llo-guide` | `products.training.docs.llo_guide.{file_id, title, web_view_link}` (title: "LLO manager guide") |
  | `skill:training-flw-guide` | `products.training.docs.flw_guide.*` (title: "FLW training guide") |
  | `skill:training-quick-reference` | `products.training.docs.quick_reference.*` (title: "Quick reference card") |
  | `skill:training-faq` | `products.training.docs.faq.*` (title: "FAQ") |
  | `skill:training-onboarding-email` | `products.training.docs.onboarding_email.*` (title: "Onboarding email") |
  | `skill:training-deck-render` | `products.training.deck.{file_id, title, web_view_link}` (title: from the Slides file's display name) |

  Read-modify-write recipe: `drive_read_file` → parse → merge in this skill's slot (sibling slots preserved) → `drive_update_file` with `ifMatchRevisionId`. See `skills/synthetic-data-generate/SKILL.md § Step 6` for the canonical implementation. ace-web's per-run summary page consumes this block to render the training pack section.

  **Contract (single source: `lib/phase-products-schema.ts`).** The slots
  above are the EXACT shape ace-web's summary reads — the deck goes to
  `products.training.deck`, the onboarding email to
  `products.training.docs.onboarding_email`. Do NOT write the deck under
  `products.training_materials` or `products.training.docs.deck_spec`, and do
  NOT put the onboarding email outside `products.training.docs` — those drifts
  render a blank training section (malaria-rdt/20260604-1604, jjackson/ace#705).
  Because these slots are written via `drive_update_file` (multi-writer CAS),
  not `update_yaml_file`, the write-time `validateAs` guard does not sit on this
  path; the orchestrator's Phase 6 boundary fence runs the products-completeness
  check (`REQUIRED_PRODUCT_KEYS['qa-and-training']` ⇒ `training.docs.onboarding_email`)
  to catch a slot that never landed.

## Completion

After Step 2 finishes:

1. **Write the phase summary** to `ACE/<opp-name>/runs/<run-id>/6-qa-and-training/qa-and-training_summary.md`. The summary lists the screenshot bundle, the 5 training docs (with Drive URLs from `products.training.docs.*`), the optional deck render (when `ACE_TRAINING_DECK_TEMPLATE_ID` was set), the onboarding email, and any open `phases.commcare-setup.residuals[]` entries (per the pre-flight checklist — repeated until cleared). This file is the operator-facing handoff for Phase 9.

2. **Write the `phases.qa-and-training` block** per [`agents/orchestrator-reference.md § Phase Write-Back Contract`](../agents/orchestrator-reference.md#phase-write-back-contract). Set `phases.qa-and-training.status: done` + a verdict like `proceed` or `proceed-with-warn`, populate `summary_artifact:` with the file ID from step 1, and include the per-skill `steps:` map. Required top-level keys on the patch: `phases`, `last_actor`, `last_actor_at`.

   **Release the dispatch claim in the same write (§ Dispatch claim, ace#3352).** Immediately before this write, read `run_state.yaml` fresh and run `phase-dispatch-claim.ts release --id <dispatch_id> --outcome <the status you are writing>`. Exit 3 (`DISPATCH_CLAIM_LOST`) → another dispatch holds the phase: write NOTHING and return the error — your block would interleave with theirs. Exit 0 → copy its `phases.qa-and-training.dispatch` object into this write-back patch, and pass `ifMatchRevisionId` from that read.

   **Exception — a hollow deck is not a `proceed-with-warn` (dimagi-internal/ace#856).** If `training-deck-generate` returned `severity: BLOCKER` on its visual-coverage gate (step 5b — no per-opp captures at all, or both app legs missing), then:

   - write `status: blocked`, **not** `done / proceed-with-warn`
   - **omit the deck from the summary's deliverables list** and state the blocker instead. The failure mode this closes is a 43-slide deck with 39 empty slides being emailed to the operator as a finished artifact.
   - carry `visual_coverage` into the phase block so the run reports a number rather than an adjective

   `blocked` is a legal phase status (`lib/run-state-validator.ts`) and is *non-terminal*, so `lib/phase-products-schema.ts` treats the block as `mode: fragment` — omitting the REQUIRED `training.deck` key does **not** trip the boundary fence. At skill level the verdict stays `fail` + `severity: BLOCKER`, because `blocked` is not legal in `lib/verdict-schema.ts`.

   Note the scope: this gates the deck on *this run's own* captures. Pool images and committed template artwork (ace#873) are excluded from the coverage ratio by construction, so the gate cannot fire on a permanently-uncapturable surface.

### Output previews (best effort — after the write-back, before you return)

Every output this phase built must end up either a doc ace-web can draw or with
one or more good screenshots (ace-web `docs/specs/2026-09-29-output-previews-design.md`,
addendum). **After** the `phases.qa-and-training` write-back above — ace-web reads this
phase's outputs from `run_state.yaml` — invoke `Skill(output-preview-capture)` with
`opp`, `run_id`, `captured_phase: qa-and-training` and the phase filter `qa-and-training`. Then invoke it a SECOND time with the phase filter `commcare-setup` (still `captured_phase: qa-and-training`): the emulator walk above is the apps' primary preview writer, so only now can the skill tell an app it left WITHOUT frames (a failed or skipped leg) and give that app its fallback, the HQ form summary. An app the walk did photograph is not in the gap list and is never touched.
It photographs what ace-web's gap list still shows for this phase, looks at every
frame, and files the good ones under this phase's `previews/` folder. It **never
fails or blocks the phase**: whatever it returns, put its one line —
`previews: N captured, M gaps left (<why>)` — in the phase summary (update
`<phase>_summary.md` if it is already written) and in the text you return.

Phase 6 has no named gate (`/ace:qa-deep` is the actual quality gate, run separately before Phase 9 `llo-launch`).

## Topology note

This is a subagent dispatched by `ace-orchestrator`. It runs
its skills inline using their respective MCP tools (`ace-mobile`,
`ace-gdrive`). It does NOT dispatch any further subagents.

## History

Renamed from `training-prep` (2026-04-30) and pivoted from synthesizer to executor (2026-05-04, 0.11.10 shallow/deep QA split). See [`docs/agent-history.md § Phase 6`](../docs/agent-history.md#phase-6-qa-and-training).
