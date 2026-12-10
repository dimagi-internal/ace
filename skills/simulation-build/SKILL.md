---
name: simulation-build
description: >
  Play a programme forward over weeks and freeze it at points in time (Labs workflow saved runs) for ace-web's workbench simulation view. Use when asked for a time-based simulation of a study or programme.
disable-model-invocation: false
---

# Simulation Build

A **time-based simulation** plays a programme forward over a stated period (say four
weeks) and freezes every surface at a series of points (**frames**): the records, the
plan, the call, the Connect opportunities, a worker's phone, the monitor, back checks.
Between frames a short event log says what happened. ace-web shows it inside the opp's
workbench at `/ace/w/<ws>/opps/<opp>/simulations/<sim-id>`: the frames as the rail on the
left, the frame's panels in the middle, and on the right each panel's provenance, its
frozen run (if it has one), its live links and what changed since the last frame (design:
ace-web `docs/specs/2026-12-08-time-based-simulation-design.md`). A run or replay shows
how a thing was *built*; a DDD video narrates a *demo*; a simulation shows how the thing
*behaves over time once it runs*.

**A simulation is a sequence of discrete steps, one per frame** (Jon, 2026-12-09): build the
call, publish it, receive responses, score them, award, issue a batch, train, fieldwork week by
week, draw back checks, review. Each step has a day ("Day 8"), a short verb-first title (no ";",
no "and"), ONE main panel and one sentence on what happened. No bookkeeping in the step list
("saved run N frozen" is a link in the details, not an event).

**No tags.** Everything in a simulation is simulated, so no panel or link carries a
real / synthetic / simulated badge or provenance wording, and there is no banner saying it is a
simulation (Jon: "the tag doesn't make sense to me, lets remove it"). The one thing worth saying is
what has been PROVEN against a real system: a step that genuinely ran through Connect, CommCare HQ
or a phone gets one plain line, `ran_for_real: "Ran for real on 5 Dec: a test phone passed Learn
through Connect."`, shown in that step's details. Steps with nothing real get nothing. Never
relabel today's page as an earlier step: capture each page when the simulation reaches its step.
(`provenance` stays in the YAML for the link checker; the reader never sees it.)

**Every step that issues, assigns or watches work links where a person does it** (Jon,
2026-12-09: "there needs to be clear links to the MGMT pages of the works areas and progress in
labs or prod"). Issue a batch, assign work areas, fieldwork days and weeks, draw or assign back
checks, and close fieldwork each carry `manage_links` (shown prominently in the step, never only in
the all-links list): Connect's microplanning page (work-area upload and assignment, `/a/<org>/
microplanning/<opp>/`), each worker's work areas (`/a/<org>/opportunity/<opp>/workers/work-areas/`),
the visits (`/a/<org>/opportunity/<opp>/user_visits/`) for the survey and back-check opportunities,
and the Labs monitor run. Where the step IS one of those pages, its main panel shows it. Open every
link as ACE before listing it, and say in `access` who else can.

**Fieldwork is driven by the study's own actions**, the same ones the monitor's buttons run
(`microplans_followup_action`: `issue_batch`, `assign`, `draw_backchecks`, `assign_backchecks`,
`close_fieldwork`), each dated with `at`. Assignment makes a work plan (proximity territories,
routed days capped at six interviews, distance flags), and `microplans_followup_simulate_visits`
then walks that plan day by day, so the monitor's daily trendlines, map and distance panel have
something real to show. In a live study, Labs uploads and assigns the work areas through Connect's
token API (connect-labs#3561; `playbook/integrations/connect-api.md` § Work areas). It falls back to
the files and Connect's page when an access id or a permission is missing, and says which.

**A simulation runs to the end of the study**: after the last fieldwork step, close fieldwork, show
the final dataset (codebook and CSV, weights applied: `microplans_followup_dataset`) and the
analysis, each as its own step and its own saved run.

**Snapshots are Labs workflow saved runs, and nothing else** (Jon, 2026-12-08: "We don't
need to introduce new snapshots outside of workflows"). The study's monitor is the
`followup_monitor` workflow; at each frame the simulation saves a run of it, which Labs
freezes and reopens with `?run_id=`. Every other surface (the plan page, the call, Connect,
the apps, the phone) is shown **live**: captured when the simulation reached that frame,
linked to the live object, and labelled. Never date-filter a page to fake an earlier moment
(Labs' old `?as_of=` is gone).

## Inputs

| Parameter | Used for | Resolver |
|---|---|---|
| `opp` | Drive home: `ACE/<opp>/simulations/<sim-id>/` | explicit arg |
| `sim_id` | folder name and viewer URL (kebab-case, e.g. `rutf-followup-4wk`) | explicit arg |
| `period` | weeks simulated and the frame table (simulated time `W<n> D<n>`) | explicit arg, or the design table in the request |
| `calendar.day1` | the real date W0 D1 is anchored to, for the dated steps | explicit arg; pick it so every simulated date is in the past |
| programme objects | the Labs programme / plan / call and Connect opps the panels show | explicit arg or the program context doc |
| `workspace` | ace-web workspace whose Drive root holds `ACE/` | `ACE_WEB_WORKSPACE` (run workspace contract: [`skills/_run-workspace.md`](../_run-workspace.md)) |

## Products

- `ACE/<opp>/simulations/<sim-id>/simulation.yaml`: identity, period, surfaces, frame index,
  events, and `links` (every link worth clicking, grouped: `{group, label, url, provenance,
  access, status, checked_at}`).
- `…/frames/<NN>-<slug>/frame.yaml`: `as_of` ("Day N"), label (the step title), summary (one
  sentence), `ran_for_real` (only where a real system ran), `manage_links` (the management pages
  for this step: `{label, url, access}`), `taken_at`, `numbers`, panels
  (`surface, title, provenance, capture_note, snapshot, links`; no phone-width copies of desktop
  pages, only real phone screens).
  `snapshot` is `{url, kind: workflow_run, label, taken_at}`, a Labs saved run only.
- `…/frames/<NN>-<slug>/<surface>.png`, `<surface>.phone.png` (390px), `<surface>.json`.
- A local plan file (`sim-plan.yaml`) that reproduces the captures; keep it beside the output.

## Process

### 1. Decide the frames and the calendar

Write the frame table: simulated time, what has happened, which surfaces show. Anchor
`calendar.day1` so the last frame's date is on or before today (a simulation never writes
records dated in the future). Simulated time is the only time the viewer shows.

### 2. Set up the simulation copy and its monitor workflow (once)

Never write simulated records into a live study's state. On Labs:

1. `microplans_followup_create` with `from_plan_id` (the live study), the same `recurring`
   config, no Connect opportunities, and `simulated_dates: {drawn_at: <W0 D1>, hold_first_batch: true}`,
   so no batch is issued until the simulation issues it at its own frame.
2. A call for the copy, if the simulation shows one: a labs-only synthetic call made from the
   copy (`source_plan_ids`), seeded responses (`skills/solicitation-seed-responses`), scored.
   After the award the call's responses page keeps every applicant, score and review
   reviewable, named; link it rather than freezing it.
3. `workflow_create_from_template` with `template_key: followup_monitor` on the program, then
   `workflow_update_definition` to set `config.plan_id` (and `config.program_id`).

### 3. Step time forward, one frame at a time

For each frame, in order:

1. **Advance** with the dated tools (labs-only synthetic programmes only):
   - `microplans_followup_action` with `run: true` and `at` for the step's action (issue a batch,
     assign it, draw or assign back checks, close fieldwork); preview first and keep the preview's
     work plan (days, routes, flags) beside the plan;
   - `microplans_followup_simulate_visits` with the SAME `seed`, `start_date` and `days` every
     time and `until` = this frame's date: the visits made by then, and stepping on only adds;
   - `microplans_followup_draw_backchecks` with `at` = the draw's date (it sees only the visits
     done by then), then `microplans_followup_simulate_visits` again with the same `until` to add
     the back-check visits made by then.
2. **Freeze** the monitor: `workflow_create_run` (`program_id`, `initial_state: {plan_id}`,
   period = the frame's date), then `workflow_save_snapshot` with `snapshot_name` = the frame's
   simulated time and label. The run's page is
   `https://labs.connect.dimagi.com/labs/workflow/<def>/run/?run_id=<run>`; save the
   `microplans_followup_monitor` JSON beside the plan as the panel's `data:`.
3. **Capture** that frame only: `simulation-capture.ts --only <dir>`. The monitor and back-check
   panels capture the saved run's URL and carry it as `snapshot:`; the plan and call panels
   capture the live pages now, with a `capture_note` saying so.

`sim-plan.yaml`'s schema is in `scripts/simulation-capture.ts`'s header and its `PanelPlan`
type. Per panel: `selector` captures one element (e.g. `section[aria-label="Back checks"]`),
`full_page: false` + `height` keeps a long page to its top, `width` widens the desktop capture,
`click` dismisses an overlay first (Labs pages open their menu flyout:
`button[aria-label="Hide menu"]`), and `storage_state` swaps the session (Connect pages:
`~/.ace/connect-session.json`). `{name}` placeholders come from `vars` (put each frame's run id
there). Device screens or Connect pages captured earlier go in as `image:`/`phone_image:` with
a `capture_note` saying when and what state. Every panel lists `links` to the live objects it
shows, each with its provenance and an `access` note (who can open it).

```bash
ace-tsx scripts/simulation-capture.ts --plan sim-plan.yaml --out <local dir> --only <frame dir>
ace-tsx scripts/simulation-check-links.ts --dir <local dir>/<sim-id> --write
ace-tsx scripts/simulation-upload.ts --opp <opp> --dir <local dir>/<sim-id> --workspace <ws>
```

The capture uses `~/.ace/labs-session.json` (ace@ on Labs) and fails loudly on a login page.
`simulation-check-links.ts` opens every link once, with the labs session for Labs and the
Connect session for Connect and CommCare HQ, and stamps `status` + `checked_at`. ACE reaching
a page is not the reader reaching it: say in `access` who can (e.g. "members of ACE's Connect
PM org"), and list anything the reader cannot open in the report. The upload mirrors the folder
into `ACE/<opp>/simulations/<sim-id>/` (YAML as text, never a Google Doc; a re-upload replaces
files in place), then asks ace-web to copy it into its own storage (Postgres rows, captures in
object storage; ace-web `docs/specs/2026-12-09-simulation-first-class-storage.md`). The
workbench reads that copy, never Drive, so an upload with `--no-sync` shows the old simulation.

### 4. Check it in the workbench, as the reader will

Open `https://labs.connect.dimagi.com/ace/w/<ws>/opps/<opp>/simulations/<sim-id>` at 1280px
and 390px:
- every frame loads, every image renders, and every panel shows its provenance badge, its run
  link (monitor panels) and its live links;
- "what changed" matches the events, and nothing scrolls sideways at 390px;
- the numbers only grow forward in time (an earlier frame showing a later state means a step
  ran out of order).
Open each saved run link yourself. Only then send the link (`skills/_verify-before-send.md`).

## MCP Tools Used

- connect-labs: `microplans_followup_create`, `microplans_followup_action`,
  `microplans_followup_dataset`, `microplans_followup_simulate_visits`,
  `microplans_followup_draw_backchecks`, `microplans_followup_issue_batch`,
  `microplans_followup_monitor`, `workflow_create_from_template`, `workflow_update_definition`,
  `workflow_create_run`, `workflow_save_snapshot`, `get_solicitation`
- Drive (via `scripts/simulation-upload.ts`, ace@'s token): folder find-or-create, file upload
- ace-connect (read-only, for Connect panels): `connect_get_opportunity`

## Mode Behavior

- **Auto:** build, capture, upload and check the simulation; report the workbench link with
  what is real, synthetic and simulated, and any link the reader cannot open.
- **Review:** stop after step 1 with the frame table and calendar for approval, then run the rest.
