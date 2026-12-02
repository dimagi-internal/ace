---
name: app-connect-coverage
description: >
  Check that every form in a Nova-built Learn or Deliver app carries the right CommCare Connect
  markers, auto-fixing via Nova edits until clean. Needs the Nova app id.
disable-model-invocation: false
---

# App Connect Coverage

**Worker role (multi-role runs):** when the dispatch carries a `worker_role: {key, label}` block, scope this run to that role's apps and its part of the PDD, and read and write every `3-commcare/` (or `4-connect/`) file at the same name under `3-commcare/roles/<key>/` (`4-connect/roles/<key>/`). No block = a single-role run, unchanged. Contract: [`skills/_worker-roles.md`](../_worker-roles.md).

Make every form in a Connect Learn or Deliver app expose the metadata
Connect's runtime needs to enumerate `LearnModule`, `Assessment`,
`DeliverUnit`, and `TaskUnit` records. Nova's autobuild can silently
skip these even when its system prompt knows about them, and a future
edit (e.g. adding a question, splitting a module) can drop them again.
Don't trust first-pass output — verify and fix in a loop.

## Inputs

| Parameter | Used for | Resolver |
|---|---|---|
| `nova_app_id` | the app to check and fix | explicit argument; default: `3-commcare/pdd-to-{learn,deliver}-app_summary.md` frontmatter |
| (live) | the blueprint: form list and marker presence | always read live: `get_app({app_id: <nova_app_id>})` |
| `payable_forms` (Deliver only) | which forms are paid, so which carry a `deliver_unit` (Step 2) | explicit argument (a list of form names), else the PDD's § Deliver App Specification and run_state `phases.idea-to-design.products.pdd.program_parameters.payable_stage`, else **inferred from the app's existing `deliver_unit` markers**. See § Existing objects |
| `gating_assessment_form` (Learn only) | the one form that may carry `assessment` | explicit argument, else the PDD's Deliver-unlock threshold, else the last assessment in module order |
| `report_folder_id` | where the Step 7 report goes | default: the run's `3-commcare/` folder; outside a run, the program project's Drive folder |

## Existing objects

On an app that already backs a live opportunity, Connect markers are **payment wiring**.
A `deliver_unit` is what a payment unit attaches to. Removing one makes a paid form unpayable.
Adding one creates a payable unit the program may never have meant to pay for (ace#1327).

So when `payable_forms` is **inferred** (no PDD and no explicit list), the existing markers are
the expectation. The skill fixes only *malformed* blocks (wrong expression shape, a missing
`name`) and adds `task`/`learn_module` blocks that carry no payment. It **reports, never applies**:
- adding or removing a `deliver_unit`;
- moving `assessment` to a different form (the Learn passing score is shared across every
  opportunity on the app, ace#1350).

Those changes go to the owner as a proposal with the affected opportunities named. After
any applied fix, re-upload and re-release the app (`app-deploy` § Re-uploading to an existing HQ
app, then `app-release`), or the fix never reaches workers.

## Products

- `3-commcare/app-connect-coverage_<app-type>.md` (`_learn.md` / `_deliver.md`; outside a run, in `report_folder_id`) — per-form marker coverage report and any Nova edits applied. The app-type suffix is REQUIRED: Phase 3 runs this skill twice into the same folder and `drive_create_file` is find-or-update by name, so an undiscriminated name makes the second pass silently overwrite the first (ace#1528).

## Why this skill exists

Connect's per-opportunity sync (verified 2026-04-29 against
`dimagi/commcare-connect:commcare_connect/opportunity/app_xml.py`) reads
form XML from the released CCZ and yields `DeliverUnit` /
`LearnModule` / `Assessment` records from elements in the
`http://commcareconnect.com/data/v1/learn` namespace:

```python
def extract_deliver_unit(xml):
    for block in xml.findall(f".//{XMLNS_PREFIX}deliver"):
        slug = block.get("id"); name = get_element_text(block, "name")
        yield DeliverUnit(slug, name)
```

That XML element comes from Nova's `connect.deliver_unit` block on the
form. If Nova didn't set it, the CCZ has no marker, Connect's sync
returns 200 / "Delivery unit sync completed." with **zero** units, and
the opp is stuck — `connect-opp-setup` finishes the create but the
wizard's payment-unit step has no deliver units to attach. That dead
end is **silent** without this skill.

This skill turns "did Nova set Connect markers correctly?" from a
silent Phase 4 mystery into a Phase 3 deterministic check.

## Scope

**Connect markers are FIELDS since voidcraft-labs/commcare-nova#949 (merged
2026-11-27, ace#3563).** There is no per-form `connect` block and no app-level
`connect` type any more: `get_app` returns `app.connectRoles: ["learn"] |
["deliver"]`, and each marker is a field of `kind: "connect_activity"` placed
in the form (possibly inside a group) whose `activity.kind` is one of the four
below. Shapes are from the live `add_fields` schema and `get_form` read-backs
(2026-12-02). This skill keeps ACE's historical names (`learn_module`,
`assessment`, `deliver_unit`, `task`) for the four kinds; `lib/nova-connect-activity.ts`
(`formConnectMarkers`) maps both shapes onto them.

| App role | Form pattern | Expected `connect_activity` field (`activity`) | ACE name |
|---|---|---|---|
| `learn` | content-only (labels, no inputs) | `{ kind: "learning-module", name, description, estimatedHours }` (all required; whole hours) | `learn_module` |
| `learn` | quiz-only, **the gating post-test** (single/multi_select questions + `user_score` hidden) | `{ kind: "assessment", score: "#form/<user_score field path>" }` | `assessment` |
| `learn` | quiz-only, **a baseline pre-test** (same shape, but NOT the gate) | `learning-module` only — **never `assessment`** (ace#1131) | `learn_module` |
| `learn` | content + quiz mixed | one `learning-module` and one `assessment` field | both |
| `deliver` | a payable form | `{ kind: "delivery", name, entityId?, entityName?, workAreaId? }` — expressions are strings (`"#form/entity_key"`); a bare id is refused | `deliver_unit` |
| `deliver` | label-only delivery / no case action | `{ kind: "assigned-task", name, description }` | `task` |

Live example (app `112e88d0-…`, form `23dd7e6b-…`): `{"kind":"connect_activity",
"id":"chlor_visit","activity":{"kind":"delivery","name":"Follow-up visit",
"entityId":"#form/entity_key","entityName":"#form/entity_label"}}`. The field's
`id` is the marker's id (the old block `id`).

Out of scope (separate sibling skills): multimedia attachments,
localization coverage, accessibility, app-summary completeness. Each
gets its own `app-<concern>-coverage` skill following the same
verify+fix pattern.

## Process

Inputs (see § Inputs for resolvers):
- `app_id` — the Nova app id (`nova_app_id`)
- the PDD, when there is one — for context when heuristics are ambiguous

The skill targets ONE app at a time. Phase 3 runs it twice (once per
app). Each run is bounded by a max iteration count (default 3) to
prevent infinite Nova loops.

### Step 1: Read the blueprint

**From the Phase 3 snapshot when you have one (ace#3132).** With a
`nova_snapshot` from Step 1.4, run
`node "$ACE_ROOT/node_modules/tsx/dist/cli.mjs" "$ACE_ROOT/scripts/nova-app-snapshot.ts" --snapshot <nova_snapshot> --app <nova_app_id> --check`.
On exit 0 (`FRESH`), take Step 1's map from
`scripts/nova-app-snapshot.ts --snapshot <nova_snapshot> --outline` and
Step 3's per-form reads from `--form <formUuid>` — no `get_app`, no
`get_form`. On any other exit, or with no snapshot, read live as below.
**Step 4e stays live regardless:** it verifies this skill's own write,
which no earlier snapshot can show (`LIVE_READS`,
`lib/nova-app-snapshot.ts`).

Otherwise call `get_app({app_id})`. Extract:
- `connectRoles` (`["learn"]`, `["deliver"]`, or empty — an empty or wrong
  role set is fixed in Step 4a, not a halt)
- The **complete** module + form list, **with their uuids**

**Nova is uuid-addressed.** Since the 2026-07-31 migration (ace#1132)
no Nova tool accepts `moduleIndex` / `formIndex` / `fieldId`; every
addressed call takes `moduleUuid` / `formUuid` / `fieldUuid`, regex-checked
as canonical lowercase RFC UUIDs. `get_app` is the resolver — its
blueprint prints `[uuid <rfc-uuid>]` on every module, form, and field:

```
- Module "CBF Registration" [uuid b60055c1-…] (case_type: cbf)
  - Form "CBF Registration" [uuid c3deb000-…] (registration, 12 fields)
    [Connect enabled]
```

Build the `(module, form) -> {moduleUuid, formUuid}` map from this ONE
response and carry it through Steps 3 and 4. If `pdd-to-*-app_summary.md`
already carries a `nova_uuids:` block, prefer it and use `get_app` to
confirm it is still current. `search_blueprint({query, app_id})` resolves
a single semantic name if you're missing one.

Capture the COMPLETE form list here: Step 3 must read every form, because a
marker can sit on any of them.

### Step 2: Per-form expectation

For each form, decide the expected Connect activity deterministically
where possible, with one LLM-judgment fallback when the form is
ambiguous:

**Deliver app — decide by ROLE, not by type.** Same rule the Learn
branch below states for the pre-test, and for the same reason: an unpaid
registration form has exactly the shape of a paid one.

1. **Read what is declared payable**: the explicit `payable_forms`
   argument when given; else the PDD's § Deliver App Specification plus the
   typed handoff
   `run_state.yaml…products.pdd.program_parameters.payable_stage`; else,
   on an existing app with no PDD, the forms that ALREADY carry a
   `deliver_unit` (§ Existing objects: report-only for any change to that
   set). Map each form to `payable` / `not-payable`. That mapping is your job; what
   it IMPLIES is `deliver-expectations.ts`, so call it rather than
   re-deriving:

   ```ts
   import { decideDeliverExpectations, classifyDeliverObservation }
     from './deliver-expectations';
   const decisions = decideDeliverExpectations(forms); // forms carry pddRole
   ```

2. A form the PDD marks **not payable** expects **no** `deliver_unit`,
   whatever its Nova type. An observed `deliver_unit` there is `extra` —
   a defect to **REMOVE**, never a match to preserve.
3. A form the PDD marks **payable** expects
   `deliver_unit: { name: <form name> }`, whatever its Nova type
   (`registration`, `followup`, `close`, `survey`). Multiple payable
   forms each get their own — each is a distinct delivery action.
4. **Only when the PDD is silent** does shape get a vote: label-only
   `survey` → `task: { name, description }`; `registration` →
   `deliver_unit`; otherwise LLM judgment from the form's purpose and
   fields, defaulting to `deliver_unit`. Every fallback sets
   `fellBack: true` and **must be recorded in the report** — a
   defaulted answer is not a known one.

**Why this is role-keyed (ace#1327).** On `bednet-check-2-visit` the PDD's
operating rule R2 is *"only the follow-up visit is paid; registration is
not"* — a requirement, taught in the Learn app and tested by an item in the
gating assessment. The registration form is therefore built with no
`deliver_unit` on purpose. Type-keyed, it classified `missing` and Step 4
would have **fixed** it: a deliver_unit on a form the programme says is
never payable, which Phase 4 can then wire a payment unit to, so the program
pays for the stage it explicitly does not pay for. The mirror failure is quieter: the paid
form on that app is `type: close`, which no row covered, so it reached the
right answer by *defaulting* rather than by knowing.

**Learn app:**
- Form has zero `single_select` / `multi_select` / `text` inputs (only
  `label` and `hidden` kinds) → `learn_module` only.
- Form has a `user_score` hidden field AND select inputs → at minimum
  an `assessment` activity `{ kind: "assessment", score: "#form/<the
  user_score field's path from the Step 1 map>" }` — **but ONLY if
  this form is the gating post-test.** A `user_score` + selects shape does NOT
  by itself mean the form is the gate: a **baseline pre-test has exactly the
  same shape** and must carry `learn_module` only. Decide by role, not by
  shape — the gate is the form the PDD's Deliver-unlock threshold refers to,
  normally the last assessment in module order. **EXACTLY ONE `assessment`
  activity per Learn app** (`_app-component-library.md §
  assessment-gate`): Connect stores one `passing_score` per app and uses
  any-passed semantics, so a second marked form lets a worker be recorded
  `passed=True` off the ungated baseline bank (ace#1131). If you find a
  pre-test carrying `assessment`, that is a defect to **remove**, not coverage
  to preserve — this rule previously said "quiz-only → assessment" with no
  pre/post distinction, so a coverage pass would add it straight back.
  `score` is an expression string (`"#form/user_score"`) — compare it as a
  string. If the form ALSO
  has substantial label content explaining concepts (ratio of label
  fields to question fields ≥ 1), include `learn_module` too. ACE's
  default PDD pattern uses Form 0 = content, Form 1 = quiz, so this
  rule rarely fires "both" but the heuristic is content-aware.
- Form name contains "Knowledge check", "Quiz", "Assessment", or
  "Test" → assessment.
- Otherwise → ask LLM judgment with the form's field structure.

### Step 3: Per-form verification

(Read each form from the snapshot when Step 1's `--check` was `FRESH`.)
Otherwise, **issue all per-form `get_form` reads in ONE parallel message** — they
target distinct `(moduleUuid, formUuid)` pairs, share no state, and a
typical Connect app has 4–12 forms across Learn + Deliver. Batched,
the reads complete in ~one round-trip; sequentially, ~7s × N forms
adds 30–80s per coverage pass with no benefit.

For each form:
- Call `get_form({app_id, moduleUuid, formUuid})` using the Step 1 map
  (in the parallel block above)
- Collect the form's `connect_activity` fields — walk `fields` AND every
  group's `children`; a marker may be nested. `formConnectMarkers(form)` in
  `lib/nova-connect-activity.ts` does exactly this (and still reads a legacy
  `form.connect` block on an old snapshot). Compare them to expected.
- Classify:
  - `match` — actual matches expected
  - `missing` — no `connect_activity` field of the expected kind
  - `partial` — the right kind, but a required property is empty (e.g. a
    `delivery` with no `entityId`, a `learning-module` with no `estimatedHours`)
  - `wrong` — a different kind (e.g. `assigned-task` where we expected
    `delivery`)
  - `extra` — an activity the expectation says must not exist (a `delivery`
    on an unpaid form, an `assessment` on a pre-test)

### Step 4: Auto-fix

**Every fix is a private-work edit (voidcraft-labs/commcare-nova#693).**
Open ONE work per fix pass with `begin_work({app_id, request_id})`, stage the
Step 4a–4d calls with that `work_id` and a fresh `request_id` each (never
`app_id`), then `save_work({work_id, request_id, expected_revision})` with the
latest candidate `revision`. The pass is only applied when the save answers
`saved: true` — a stale or refused save comes back as DATA, not an error, and
an unsaved fix never reaches HQ. Scripted passes use `lib/nova-work.ts`
(`NovaWork.begin` → `stage` → `save`, which throws unless Nova saved). On
`stale-base`, `discard_work` and redo the pass from current saved state. Full
contract: `playbook/integrations/nova-integration.md § The private-work
authoring contract`.

Since voidcraft-labs/commcare-nova#949 (ace#3563) the app's Connect ROLE and
each form's Connect ACTIVITY are set separately, and neither is replace-all.
The retired path — `configure_connect({mode, participants})` and
`update_form({connect})` — is refused by the live schema; never send it.

| Situation | Tool |
|---|---|
| `connectRoles` is empty or lacks this app's role | **4a `configure_connect({roles})`** |
| A form is `missing` its activity | **4b `add_fields`** with a `connect_activity` field |
| An activity is `partial` / `wrong` | **4c `edit_field`** on that field (`updates.activity`) |
| An activity is `extra` (and § Existing objects allows applying it) | **4d `remove_field`** |

#### 4a. `configure_connect` — the app's role

```
configure_connect({ work_id, request_id, roles: ["learn"] })   // or ["deliver"]
```

`roles` is the complete role set (`[]`, `["learn"]`, `["deliver"]`, or both).
It touches no form; a role can be set before its first activity exists. Nova
asks that activities using a role be removed or changed before the role is
removed — so never drop a role mid-repair.

**Precondition: the app runs only on Android.** Nova refuses
`configure_connect` on an app that also runs in Web Apps (since 2026-10-27,
ace#3308). If `get_app` does not show the app as Android-only, call
`update_app({work_id, request_id, runs_only_on: "android"})` first. A Connect
app is Android-only by definition, so this never changes what workers get.

#### 4b. `add_fields` — add a missing activity

```
add_fields({ work_id, request_id, moduleUuid, formUuid, fields: [
  { kind: "connect_activity", id: "visit_delivery",
    activity: { kind: "delivery", name: "<form name>",
                entityId: "#form/entity_key", entityName: "#form/entity_label" } }
]})
```

Other activity shapes: `{ kind: "learning-module", name, description,
estimatedHours }` (all required; `estimatedHours` is whole hours), `{ kind:
"assessment", score: "#form/user_score" }`, `{ kind: "assigned-task", name,
description }`. Expressions are strings (*"#form/age reads an answer;
#case/age reads the current record"*); a bare id is refused. Place it with
`afterFieldUuid` / `beforeFieldUuid` / `parentUuid` where the form needs it —
for an `assessment`, after the field that computes the score. A `delivery`
inside a repeat needs a per-row unique id question; read the `add_fields`
`activity` description before building one.

#### 4c. `edit_field` — repair a `partial` / `wrong` activity

`edit_field({ work_id, request_id, moduleUuid, formUuid, fieldUuid, updates:
{ activity: { …the COMPLETE activity… } } })`. Upstream: *"Replacing an
activity replaces all of its settings"* — so resend every property, not just
the one you are fixing (a `delivery` value left out submits empty text).

#### 4d. `remove_field` — drop an `extra` activity

`remove_field({ work_id, request_id, moduleUuid, formUuid, fieldUuid })`.
Only when § Existing objects allows applying it; on a live app a removed
`delivery` is a removed payment unit, so it is a proposal, not a fix.

**Batch the calls of one pass** in one assistant message, all in the same
work, each with its own `request_id`. Then ONE `save_work` for the pass,
using the revision from the last staged answer (or a fresh `get_work`).

#### 4e. Save, then re-fetch from SAVED state

After the pass's `save_work` answers `saved: true`, re-fetch via
`get_form({app_id, moduleUuid, formUuid})` for every form the pass touched,
plus `get_app({app_id})` when 4a ran (to see `connectRoles`) — `app_id`, not
`work_id`: a work read shows the candidate even when the save failed, so it
cannot prove the fix shipped. Batch the re-fetches in one message.

Nova checks each staged call's input and **stages nothing on rejection**,
naming the exact problem; `save_work` then validates the complete candidate
and commits the whole batch or nothing. So a rejected call or save is safe
to read and retry against — there is no partial-apply state to defend
against, only an unsaved one (which the `saved: true` check catches).

### Step 5: Confirm save-time validation raised no errors

Nova's platform-rule validation (broken XPath, schema mismatches,
missing required references) runs **server-side at save time on every
mutation** — there is no callable `validate_app` tool at the L0/user
surface (jjackson/ace#821; still absent from the live 127-tool surface as
of 2026-09-28). A platform-rule violation now surfaces either at the staged
`configure_connect` / `add_fields` / `edit_field` call, in the candidate's `diagnostics`
(`canCommit: false`), or as a refused `save_work` (`saved: false` with a
message) — surface those errors directly. The per-mutation `get_form` re-fetch (Step 4e) remains
the structural gate that the intended change actually persisted.

### Step 6: Loop or exit

If Step 4 found nothing to fix AND no Step 4 mutation errored (Step
5), the app is clean. Exit with success.

If Step 4 fixed things (and its save answered `saved: true`), go back to
Step 2 (re-derive expectations against the now-SAVED app, read with
`app_id`, in case our edits revealed new issues). Each loop iteration is its
own work + save.

After max iterations (default 3), exit with failure listing the
remaining gaps. Don't loop forever — Nova bugs can prevent
convergence (see below).

### Step 7: Report

Write `app-connect-coverage_<app-type>.md` (`_learn.md` or `_deliver.md`)
into the report folder: in a run, `3-commcare/` in the current run folder.

```yaml
---
app_id: <nova app_id>
app_type: learn | deliver
connect_roles: <from blueprint connectRoles>
iterations: <N>
status: clean | blocked | partial
forms_total: <N>
forms_compliant: <N>
forms_fixed: <N>
forms_blocked: <N>
---

# Connect Coverage Report — <App Name>

## Summary
<one-paragraph: was the app already clean, did we fix it, did we hit a Nova bug>

## Per-form coverage

| formUuid | Form name | Expected | Before | After | Action |
|---|---|---|---|---|---|
| c3deb000-… | New vendor visit | deliver_unit | missing | match | Fixed via add_fields (delivery activity) |
| 4452f12b-… | Follow-up | deliver_unit | partial | match | Fixed via edit_field (complete activity resent; entityId was empty) |
| ... |

## Validation result
<save-time validation outcome: any mutation errors surfaced in Step 5,
or "no mutations issued / all mutations accepted at save time">

## Known-issue blockers
<if any forms remain blocked, list them with the upstream issue ref>
```

## Mode behavior

- **Auto:** verify, auto-fix, loop, exit clean or surface blockers.
- **Review:** same, but pause before Step 4 and present the
  expected-vs-actual diff for operator approval.

## Dry-run behavior

When `--dry-run` is active:
- Run Steps 1–3 (read-only verify).
- Skip Step 4 (no mutations).
- Write the would-fix list to `comms-log/dry-run-app-connect-coverage-<app-type>.md`.
- State tracks as `dry-run-success`.

## Failure modes

- **Empty `connectRoles` but the PDD specified a Connect app.**
  Recoverable in-place: `configure_connect({work_id, request_id, roles})`
  (then `save_work`, Step 4a). Only halt and re-run
  `pdd-to-{learn,deliver}-app` if that call fails after 3 iterations, or
  if the app's module/form structure is itself wrong (a misclassified
  build, not a missing marker).
- **The retired Connect path refused.** `configure_connect` answering that
  `roles` is required, or `update_form` refusing `connect`, means a brief or
  memory sent the pre-#949 shape (ace#3563). Re-issue as Step 4a–4d; never
  retry the old shape.
- **`edit_field` delivers empty `entityId`/`entityName` on re-fetch.**
  `edit_field` replaces the whole activity; a property left out is emptied.
  Resend the COMPLETE activity. If a complete resend still reads back
  empty, exit `blocked` and treat it as an upstream regression.
- **Save-time validation misses malformed deliver_unit binds
  (defensive).** Don't rely on Nova's save-time platform validation
  alone to catch coverage failures — Step 4's per-mutation re-fetch is
  the actual gate.
- **Fix pass not saved.** A `save_work` that answers `saved: false`
  (`kind: "stale-base"` when the architect or another work saved first, or
  a validation message) leaves the app exactly as it was — the Step 4e
  `app_id` re-fetch still shows the gap. On stale: `discard_work` and redo
  the pass from current state; on a validation refusal: fix the named
  problem in the same work and save again. Never report a fix from a staged
  receipt (`ok: true, saved: false`).
- **Iteration budget exhausted (3+ rounds with no convergence).**
  Either the heuristic is wrong (we keep "fixing" something that
  Nova then resets) or there's an unknown Nova bug. Halt with the
  full per-iteration delta dumped to the report so the operator can
  diagnose.

## Reusable pattern

This is the first of a planned family of `app-<concern>-coverage`
skills. The shared shape:

1. **Bounded read-only verify pass** that derives expectations from
   the PDD and compares to the Nova blueprint.
2. **Per-item auto-fix** via Nova mutation tools, with a re-fetch
   gate after each fix.
3. **Platform validate** as the final coherence check.
4. **Bounded loop** with a max-iteration ceiling.
5. **Coverage report** in a uniform shape at
   `<N>-<phase>/app-<concern>-coverage_<app-type>.md` in the run folder.
6. **Known-bug taxonomy** that distinguishes "we can fix this" from
   "upstream blocker" so the operator gets unambiguous direction.

Future siblings:
- `app-multimedia-coverage` — verify form labels referencing image
  resources have the resource files attached, fix by re-running Nova
  asset-generation or by uploading from PDD-referenced sources
- `app-language-conformance` — when the PDD names a working language,
  verify the app carries it as a **real CommCare language** (`get_languages`:
  English still `sourceLanguage`, the working language present, `out-of-date`
  = 0) rather than as stacked or parenthetical translations inside single
  labels, and that there is no in-app language-selector *question*. ACE
  builds a real per-language layer as of 2026-08-17 (PR #1463, superseding ace#968/#1391 — see
  `_app-component-library.md § app-language-layer`). **This check has
  inverted twice** — it required inline translations until 2026-08-14, then
  required English-only until 2026-08-17 — so implement it against the
  current component brief, not against memory
- `app-summary-coverage` — verify the human-readable
  `app-summaries/*.md` written to Drive matches the live blueprint
  (catches stale summaries after edits)

Each one stays single-concern and follows the same shape so the
verify+fix discipline is reliable across concerns.

## MCP tools used

- Google Drive: `drive_read_file`, `drive_create_file`
- Nova: `get_app` (blueprint + uuid map), `search_blueprint` (single-name
  uuid resolver), `get_form`, `begin_work` / `get_work` / `save_work` /
  `discard_work` (the private-work lifecycle), `configure_connect` (app
  roles), `add_fields` / `edit_field` / `remove_field` (`connect_activity`
  fields — voidcraft-labs/commcare-nova#949)

Signatures live in `docs/atom-schemas.md` and Nova's own `tools/list`;
`playbook/integrations/nova-integration.md § The 2026-07-31 uuid-addressing
migration` carries the addressing history;
`§ The private-work authoring contract` carries the work/save lifecycle.

## Change log

| Date | Change | Author |
|------|--------|--------|
| 2026-12-02 | **Connect markers are `connect_activity` fields (voidcraft-labs/commcare-nova#949, ace#3563).** Nova removed the per-form `connect` block, the app-level `connect` type, `configure_connect`'s `mode`/`participants` and `update_form`'s `connect`. The role is now `configure_connect({roles})`; each marker is a field added with `add_fields` (`kind: connect_activity`, `activity.kind` `learning-module` / `assessment` / `delivery` / `assigned-task`), repaired with `edit_field` (whole activity resent) and dropped with `remove_field`. Neither path is replace-all, so the participant-set warnings are gone. Step 3 reads markers through `lib/nova-connect-activity.ts`, which also reads a legacy block. | ACE team |
| 2026-10-23 | **Reads the Phase 3 Nova app snapshot instead of re-walking Nova (ace#3132, P12).** Step 1.4's `nova-app-lint --snapshot-out` reads the app once; with a `nova_snapshot` this skill makes one `nova-app-snapshot.ts --check` call and takes Step 1's uuid map and Step 3's per-form reads from the file. Not `FRESH` → read live as before. Step 4c's post-fix re-fetch stays live (`LIVE_READS`). Before this, checker re-walks were 953 of 1,254 `get_form` calls. *Enforced:* `test/lib/nova-app-snapshot.test.ts`. | ACE team |
| 2026-09-28 | **Fixes are private-work edits (voidcraft-labs/commcare-nova#693).** Nova now stages every mutation: `configure_connect` / `update_form` take `work_id` + `request_id` (no `app_id`) and change nothing until `save_work`. Step 4 opens one work per fix pass and saves it, requiring `saved: true` (a stale save is returned as data, not an error); Step 4c re-fetches with `app_id` AFTER the save, because a work read shows the unsaved candidate. New failure mode: fix pass not saved. | ACE team |
| 2026-08-14 | **Step 2's Deliver branch is now role-keyed, not type-keyed (ace#1327).** It expected `deliver_unit` from `type === "registration"`, so a deliberately-unpaid registration form classified `missing` and Step 4 would have added a deliver_unit to a form the PDD says is never payable — via `configure_connect`, which is replace-all. It also had no row for a paid `close`-type form, which reached the right answer only by defaulting. Expectations now come from the PDD's payable-stage declaration; shape votes only when the PDD is silent, and every fallback is recorded. New verdict `extra` (a deliver_unit on an unpaid form is a defect to REMOVE) mirrors the Learn side's pre-test rule (ace#1131). Decision extracted to `deliver-expectations.ts` with a two-form fixture pair — paid/unpaid roles swapped — so the type-keyed reading cannot come back. | ACE team |
| 2026-08-11 | **Finished the 2026-07-31 expression migration in Step 2 (residual of ace#1132/#1133).** Step 4a's `configure_connect` example already emitted the structured `{parts: […]}` shape, but the Step 2 decision table and the Learn per-form rule still specified the `assessment` slot's `user_score` as the bare XPath string `#form/user_score`. The skill therefore computed a string *expectation*, compared it against the structured value Nova returns, and classified correct forms as `wrong`; the "fix" is then a `configure_connect` call, which is replace-all and can clear markers off every form omitted from `participants[]`. Same residual fixed in `pdd-to-deliver-app` for `entity_id`/`entity_name` (case-CREATE now shows `field-ref` parts, case-UPDATE `case-ref` parts, the optional per-form suffix a `text` part). Preventer added: `test/skills/nova-uuid-addressing.test.ts` now fails on any skill documenting `user_score`/`entity_id`/`entity_name` as a string — the pre-existing uuid lint only inspected spelled-out tool-call argument lists, so a shape stated in prose or a table was invisible to it. | ACE team |
| 2026-04-29 | Initial version. First in the post-Nova verify+fix family. Detection of Connect markers per form, auto-fix via `nova_update_form`, loop until clean or until a known Nova-side blocker is hit. Documents the pattern for future `app-<concern>-coverage` siblings. (0.10.7) | ACE team |
| 2026-04-29 | Smoke-tested live against `turmeric-market-survey-2026-04-29-coverage`. Skill exited `clean` in one iteration on the Learn side, `blocked` in one iteration on the Deliver side. Updates from the run: (a) bug description was inverted — Nova INJECTS empty `entity_id`/`entity_name`, doesn't strip them; (b) `nova_validate_app` returns `success: true` despite the malformed deliver_unit, so the per-mutation re-fetch in Step 4 is the actual gate (validate_app is necessary but not sufficient). Both findings folded back into Failure Modes. (0.10.12) | ACE team |
| 2026-07-31 | **Migrated to uuid addressing and split the fix path in two (ace#1132, ace#1133).** Nova's 2026-07-31 redeploy moved its whole surface from `moduleIndex`/`formIndex`/`fieldId` to `moduleUuid`/`formUuid`/`fieldUuid` — this skill's read/fix loop named uncallable operations. Step 1 now builds the `(module, form) -> uuid` map from the single `get_app` blueprint (which prints `[uuid …]` on every module/form/field) and captures the COMPLETE form list; Step 3's batched reads pass `{moduleUuid, formUuid}`. Step 4 is split because the two Connect tools have **inverted** semantics: `configure_connect` (new, replaces the removed `update_app({connect_type})`) sets app mode + every form block atomically but is **REPLACE-ALL** — any form omitted from `participants[]` has its Connect block CLEARED, so a partial list turns a marker-repair into a marker-deletion — while `update_form({connect})` stays per-form and additive and cannot enable Connect or add a participant. Added the matching re-fetch rule (after `configure_connect`, re-fetch EVERY form, not just the changed ones) and a `Partial participants[] cleared correct forms` failure mode. Expression sub-configs now take the structured `{parts: […]}` shape, not XPath strings. Contract pinned by `scripts/probe-nova-contract.ts`. | ACE team |
