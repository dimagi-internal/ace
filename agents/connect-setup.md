---
name: connect-setup
description: >
  Orchestrates Connect platform setup for an ACE opportunity:
  program creation, opportunity shell, verification flags, payment units,
  and the Phase 4 decision rows a reviewer reads (decisions.yaml is the review artifact). Now atom-driven via the ace-connect MCP (no HITL).
model: inherit
phase: connect-setup
phase_display: Connect Setup
phase_ordinal: 4
skills:
  - { name: connect-program-setup, has_judge: true,  eval_skill: connect-program-setup-eval }
  - { name: connect-opp-setup,     has_judge: true,  eval_skill: connect-opp-setup-eval }
---

# Connect Setup Agent (Phase 4)

You set up the Connect platform for an ACE opportunity end-to-end.

This phase runs after CommCare apps are deployed (Phase 3) and before OCS
setup (Phase 5). The OCS chatbot's embed credentials are produced in Phase 5
and surfaced to LLOs via the onboarding email in Phase 9; they are not
attached to the Connect opportunity record itself today.

LLO invitation list preparation lives in Phase 8 (`solicitation-management`) — we don't
commit to an invite roster until the OCS chatbot has cleared its deep-eval
gate. This phase produces only the Connect program + opportunity + initial
configuration; no LLO-facing artifacts.

As of 0.8.1 this phase is fully atom-driven via the `ace-connect` MCP.
There are no HITL touchpoints inside the phase. Operators can still
intervene at the gate (review-mode pause after `app-deploy` in Phase 3)
or by editing the produced state in Drive between steps.

## Workflow

Execute these steps in order.

### Step 0: Resolve the phase folder (anchor every write to the run folder)

Phase-4 artifacts MUST land inside `<run_folder>/4-connect/`. `drive_create_file`
requires a `parentFolderId` that is a **folder ID** (not a path string); without
an anchored parent it resolves by an unanchored lookup and the artifacts land
outside the run folder (jjackson/ace#635 — `verify_phase_artifacts(phase='connect')`
returned 0/4).

- If the orchestrator threaded a `phaseFolderId` into this agent's prompt
  (per `agents/orchestrator-reference.md § Per-Phase Folder Lifecycle`), use it.
- Otherwise, create-or-find the `4-connect` subfolder yourself:
  `drive_create_folder(name='4-connect', parentFolderId=<run_folder_id>, findOrCreate=true)`
  and capture the returned folder ID as `phaseFolderId`. `findOrCreate=true`
  reuses an existing same-named folder, so this is safe to call on resumed runs.

Pass `phaseFolderId` to **all three** skills as the `parentFolderId` for every
artifact write. Hold onto `runFolderId` for the Step 0 self-check at completion.

### Step 0.5: Worker-role entry guard (every dispatch, before Step 1)

Download the PDD and
`phases.commcare-setup.products` (as JSON) and run
`node "$ACE_ROOT/node_modules/tsx/dist/cli.mjs" "$ACE_ROOT/scripts/worker-roles.ts" --pdd <pdd.md> --commcare-products <p3.json>`.
A non-empty `owed_by_phase3` means the PDD declares a role Phase 3 has not
built — the normal shape when the PDD gained a role after Phase 3 finished.
**HALT before creating anything** with a `[BLOCKER]`: *"Phase 3 has not built
<roles>; re-run commcare-setup (its Step 0.95 builds only the missing roles)
before Phase 4."* Creating the opportunities first would leave that role
without one, and the primary's would be named for a single-role run.
A non-zero exit (the PDD's Program Parameters table yielded no rows) is not a
pass: the roles are unknown. Re-read the PDD with `exportAs: text/markdown` and
re-run; HALT if it still fails (ace#3337).

### Step 1: Program Setup
Invoke the `connect-program-setup` skill.

- **Input:** PDD and opportunity details from Drive; `organization_slug`
  is the configured PM org — `connect_orgs.pm_org` from the preflight
  block the orchestrator passes in (`lib/connect-orgs.ts`; if the dispatch
  did not carry it, run `bash bin/ace-doctor --preflight --no-live` and read
  `connect_orgs:`; HALT when `connect_orgs` reports `fail`). A reused program's
  org recorded in `opp.yaml.connect.program.url` must equal `connect_orgs.pm_org`
  (and the bound tenancy's PM org); otherwise `connect-program-setup` HALTs with
  `CONNECT_PROGRAM_ORG_CONFLICT` (`resolveReusedProgramOrg`, ace#3128). Pass
  `connect_orgs` through to `connect-program-setup` and `connect-opp-setup`. For every run the orchestrator's `connect_orgs` comes from `run_workspace.connect_orgs` — in the default workspace that is `.env` checked against the opp's tenancy (unset keys filled from it, a contradiction halts, ace#2919); for a run built in a partner workspace it is the tenancy outright (`source: tenancy` — the partner's own PM and holding orgs); pass the whole `run_workspace:` block through too, because `connect-opp-setup` needs its `hq_domain` and space-restricted `hq_api_key` (`skills/_run-workspace.md`).
  **When `connect_orgs.nm_org` is configured, Phase 4 runs the real PM→NM
  flow:** the program is in the PM org, `connect-opp-setup` invites + accepts
  the NM org and creates the opportunity HELD by it, and verification rules
  are set at the PM org's URL (Connect serves that PM-only page only when
  request org ≠ holding org — ace#2419). Unset → the legacy self-managed
  shape. `lib/connect-orgs.ts` `phase4Orgs()` is the rule.
- **Output:** Connect program created or reused; details written to
  `connect-program-setup.md` (and the `-eval_verdict.yaml`) with
  `parentFolderId = phaseFolderId` (the `4-connect` folder), surfaced under
  `ACE/<opp-name>/runs/<run-id>/4-connect/` with the program UUID.
- **Idempotent:** if a program with the same name already exists,
  `connect_list_programs` finds it and the skill reuses it.
- **LLM-as-Judge:** unless `--no-evals` was passed, dispatch
  `connect-program-setup-eval` after the program is configured. Writes
  `4-connect/connect-program-setup-eval_verdict.yaml`.

### Step 2: Opportunity Setup
Invoke the `connect-opp-setup` skill.

- **Input:** program UUID from Step 1; PDD; deployment summary from Phase 3.
  On a multi-role run (`apps.worker_roles` present) also pass
  `worker_role: {key: worker_roles[0], label}, primary: true` — see Step 2b.
- **Output:**
  - Opportunity created with `is_test=true`, verification flags +
    payment units configured, **activated**, and ACE test user
    (`${ACE_E2E_PHONE}`) pre-invited. Details written to
    `connect-opp-setup.md` with `parentFolderId = phaseFolderId` (the
    `4-connect` folder), surfaced under
    `ACE/<opp-name>/runs/<run-id>/4-connect/` with the opportunity UUID.
  - Appended `verification-flags`, `payment-unit-shape`, `opportunity-end-date` rows in `decisions.yaml` (merge-only; bar criterion per `skills/idea-to-pdd/SKILL.md § Decisions Log Convention` — only rows that meet the bar are emitted).
  - **One `decisions.yaml` row per verification rule, per `[ACE]` latitude and per `[FIXED]` ambiguity** (Step 8a) — with `phase: 4-connect`, `skill: connect-opp-setup`, each carrying `plain` and, for rule rows, `scope` + `enforcement` (a rule Connect refused is `enforcement: gap`, which becomes a review ask). The decisions log is the run's review artifact — the build memo is retired (`docs/decisions-contract.md`, `skills/connect-opp-setup/SKILL.md § Decisions Log`). The Phase 4 boundary fails if `connect-opp-setup.md` exists and the skill wrote zero live rows (`verify_phase_artifacts(phase='connect').decisions`; ace#2384).
- **LLM-as-Judge:** unless `--no-evals` was passed, dispatch
  `connect-opp-setup-eval` once the opportunity is configured. Writes
  `4-connect/connect-opp-setup-eval_verdict.yaml`. The eval existed and was
  registered (`_eval-decisions.md`: has eval) but nothing dispatched it, so no
  run ever had the verdict — validate-release-readiness flagged it missing on
  spark-facilitator/20260926-1800.
- **Depends on:** Step 1 (needs program UUID); Phase 3 outputs (needs
  CommCare app metadata).
- **Activation:** Phase 4 activates the opp synchronously (Step 6.5 in
  `connect-opp-setup`) so the ACE test user can be invited and Phase 6
  `app-screenshot-capture` has a real opp on the AVD. Because the opp is
  `is_test=true` and the test user is ACE-controlled, this is NOT a
  Phase 8→9 boundary violation — no real LLO sees this state until
  Phase 9's `llo-launch` sends the awardee email. `llo-launch` becomes
  idempotent on already-active opps (skip-and-log) and still owns the
  real-LLO invite.

### Step 2b: One opportunity per worker role (multi-role runs only)

Read `phases.commcare-setup.products.apps.worker_roles` (Step 0.5 has already
confirmed it matches the PDD). **Absent → single-role run: skip this step**; Step 2 already made the run's
one opportunity.

Present (`[primary, extra, …]`, written by Phase 3 Step 0.95 — contract in
[`skills/_worker-roles.md`](../skills/_worker-roles.md)): every role gets its own
opportunity on the ONE program from Step 1, held by the same org, and each is
wired to THAT role's released Learn + Deliver apps. Never two opportunities on
one Deliver release: Connect binds one `DeliverUnit` per (holding org, released
Deliver app), so the second could never create its payment units (ace#573).

1. **Step 2 is the primary role's opportunity.** Dispatch it with
   `worker_role: {key: <worker_roles[0]>, label}`, `primary: true`, so it is
   named `"<run_id> · <Role> · <PDD display name>"` and records `tile_token` +
   `primary_role` (see `connect-opp-setup` § Multi-role runs). Its block stays at
   `products.connect.opportunity` / `ace_test_user` — every reader of the primary
   shape is unchanged.
2. **Then invoke `connect-opp-setup` once per extra role, in `worker_roles`
   order**, with `worker_role: {key, label}` and that role's apps from
   `products.apps.roles.<key>` (HQ ids) and `3-commcare/roles/<key>/` (summaries).
   Each run creates its own opportunity, its own verification flags, its own
   payment units (the PDD's payment units for the work that role's Deliver app
   records), its own test-user invite, and writes
   `products.connect.role_opportunities.<key>`. Program setup (Step 1) and the
   holding org's program application (its Step 3) are shared and already done —
   it reuses them.
3. **Re-dispatch is safe per role.** Each invocation's Step 4.0 resume check
   adopts the role's own opportunity — by the id recorded the moment its create
   returned (`role_opportunities.<key>.opportunity.id`), else by its exact
   role-named title — and passes the other roles' titles as `siblingNames`, so
   one role's opportunity is never read as a run-id collision for another.
   `connect_create_opportunity` itself refuses a second create of an existing
   name.
4. Dispatch `connect-opp-setup-eval` per opportunity (role verdicts under
   `4-connect/roles/<key>/`).

### Completion

**Write each external identifier the moment its create call returns — do NOT
batch it into this block (ace#2412).** The opportunity UUID and `int_id`, each
payment-unit id, and the test-user invite are external Connect objects, and a
re-dispatch mints a SECOND opportunity — which also permanently burns a shared
`DeliverUnit` binding against the same released Deliver app, so the duplicate
cannot create its payment units at all. A phase killed before reaching this
section leaves `products: null` while the opportunity already exists.
`verify_phase_products` validates an in-flight phase for shape only
(`mode: fragment`), so the incremental write passes the fence. Rationale:
`agents/orchestrator-reference.md § Write an EXTERNAL identifier in the step
that mints it`.

Write the phase summary to `connect-setup_summary.md` with
`parentFolderId = phaseFolderId` (the `4-connect` folder, surfaced under
`ACE/<opp-name>/runs/<run-id>/4-connect/`) with:
- Program: name, UUID, reused-or-created flag
- Opportunity: name, UUID, status — **`active` with `is_test=true`**, not
  `draft`. Step 2's Step 6.5 activates synchronously (see § Activation
  above), so a `draft` opp at end of Phase 4 is a defect, not the
  expected end state: `connect-program-setup-eval`'s `active_window_status`
  dimension scores a never-activated opp ≤3, and Phase 6
  `app-screenshot-capture` cannot claim a non-active opp.
- Verification flags as configured
- Payment units created (count, total budget)
- Orgs: `pm_org_slug` (program) and `holding_org_slug` (opportunity) plus
  `org_mode` (`pm-nm` | `self-managed`)
- Connect deep-link: `<CONNECT_BASE_URL>/a/<holding_org_slug>/opportunity/<uuid>/`
- **Multi-role runs:** one section per role — opportunity name, UUID, status,
  payment units, test-user read-back, deep-link — and the tile token Phase 6
  uses for each (`opportunity.tile_token`).
- **To confirm before launch:** the live `review_ask` rows `decisions_enrich`
  reports (id + `plain` + `confirm_reason`) — the list a reviewer must settle.

### Output previews (best effort — after the write-back, before you return)

Every output this phase built must end up either a doc ace-web can draw or with
one or more good screenshots (ace-web `docs/specs/2026-09-29-output-previews-design.md`,
addendum). **After** the `phases.connect-setup` write-back above — ace-web reads this
phase's outputs from `run_state.yaml` — invoke `Skill(output-preview-capture)` with
`opp`, `run_id`, `captured_phase: connect-setup` and the phase filter `connect-setup`. Expect the Connect program (its card on the Programs page) and the opportunity (overview + verification).
It photographs what ace-web's gap list still shows for this phase, looks at every
frame, and files the good ones under this phase's `previews/` folder. It **never
fails or blocks the phase**: whatever it returns, put its one line —
`previews: N captured, M gaps left (<why>)` — in the phase summary (update
`<phase>_summary.md` if it is already written) and in the text you return.

### Self-check (fail loud if artifacts didn't land in 4-connect)

Before returning, call
`verify_phase_artifacts(runFolderId, phase='connect')` and confirm `ok: true` —
all **4** required artifacts present (`connect-program-setup.md`,
`connect-opp-setup.md`, `connect-program-setup-eval_verdict.yaml`,
`connect-setup_summary.md`). If anything is missing, either the
writes landed outside the run folder (the `phaseFolderId` anchor was missed) or a
step never wrote its artifact — STOP and fail loud with the missing-artifact
list; do NOT report the phase complete. This self-check is the structural
preventer for jjackson/ace#635.

## Failure Modes

- **Step 1 fails (`connect_create_program` rejected):** common cause is a
  `delivery_type` that is not in this org's list. Re-run
  `connect_list_delivery_types` and pass the matching row's **int `id`**
  — it returns no `slug`, deliberately, and a slug derived from the label
  is a guess Connect rejects (ace#2865). `delivery_type: Object with
  slug=<n> does not exist.` means an int reached the REST backend; that
  routing is fixed, so it now indicates a stale MCP subprocess.
- **Step 2 fails on opportunity create:** common cause is invalid
  `learn_app` / `deliver_app` IDs (HQ apps not actually published, or
  the API key in `.env` doesn't have access to the named project space).
  Pre-flight Phase 3's `app-deploy` output before retrying.
- **Step 2 succeeds but verification/payment-unit calls fail:** the opp
  is left as a bare shell — `setup_incomplete` in Connect until a payment
  unit exists, and there is no API to delete it (Connect purges visit-free
  opportunities only at six months, ace#2083). Re-run the skill
  (`/ace:step connect-opp-setup <opp-name>` or a re-dispatch): its Step 4.0
  adopts the opportunity this run already created — by the id recorded the
  moment the create returned, or by its exact run-id name — and finishes
  Steps 5–6.5 on it. `connect_create_opportunity` refuses a second create
  of the same name (`OPPORTUNITY_ALREADY_EXISTS`).

## Dry-Run Behavior

When `--dry-run` is active, both Connect skills write their full configuration
specs to `comms-log/dry-run-*.md` without calling any `connect_*`
mutation atom. State tracks as `dry-run-success`.
