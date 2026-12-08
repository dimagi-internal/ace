---
name: simulation-build
description: >
  Play a programme forward over weeks and freeze it at points in time for ace-web's simulation viewer. Use when asked for a time-based simulation of a study or programme.
disable-model-invocation: false
---

# Simulation Build

A **time-based simulation** plays a programme forward over a stated period (say four
weeks) and freezes every surface at a series of points (**frames**): the records, the
plan, the call, the Connect opportunities, a worker's phone, the monitor, back checks.
Between frames a short event log says what happened. ace-web shows it at
`/ace/w/<ws>/simulations/<sim-id>` (design: ace-web
`docs/specs/2026-12-08-time-based-simulation-design.md`). A run or replay shows how a
thing was *built*; a DDD video narrates a *demo*; a simulation shows how the thing
*behaves over time once it runs*.

**The honesty rule is the whole job.** Every panel says where it came from: `real`
(captured from a live system at that state), `synthetic` (real systems, generated data,
e.g. a synthetic clone) or `simulated` (produced by a simulator: dated simulated visits,
seeded firm responses). Never relabel today's page as an earlier frame. An earlier frame
comes from a render **as of** its date (Labs `?as_of=`). A surface that cannot be shown
as of a date (Connect's own pages, a device screen) is captured when the simulation
reaches that state, and its caption says when it was captured and what state it shows.

## Inputs

| Parameter | Used for | Resolver |
|---|---|---|
| `opp` | Drive home: `ACE/<opp>/simulations/<sim-id>/` | explicit arg |
| `sim_id` | folder name and viewer URL (kebab-case, e.g. `rutf-followup-4wk`) | explicit arg |
| `period` | weeks simulated and the frame table (simulated time `W<n> D<n>`) | explicit arg, or the design table in the request |
| `calendar.day1` | the real date W0 D1 is anchored to, so Labs can filter by date | explicit arg; pick it so every simulated date is in the past |
| programme objects | the Labs programme / plan / call and Connect opps the panels show | explicit arg or the program context doc |
| `workspace` | ace-web workspace whose Drive root holds `ACE/` | `ACE_WEB_WORKSPACE` (run workspace contract: [`skills/_run-workspace.md`](../_run-workspace.md)) |

## Products

- `ACE/<opp>/simulations/<sim-id>/simulation.yaml`: identity, period, surfaces, frame index, events.
- `ACE/<opp>/simulations/<sim-id>/frames/<NN>-<slug>/frame.yaml`: `as_of`, label, summary, panels
  (`surface, title, provenance, caption, capture_note, links`).
- `…/frames/<NN>-<slug>/<surface>.png`, `<surface>.phone.png` (390px), `<surface>.json`: captures
  and the numbers behind each panel.
- A local plan file (`sim-plan.yaml`) that reproduces the captures; keep it beside the output.

## Process

### 1. Decide the frames and the calendar

Write the frame table: simulated time, what has happened, which surfaces show. Anchor
`calendar.day1` so the last frame's date is on or before today (a simulation never writes
records dated in the future). Simulated time is the only time the viewer shows.

### 2. Run the programme forward with dated steps, on a simulation copy

Never write simulated records into a live study's state. On Labs, make a simulation copy
of the study (`microplans_followup_create` with `from_plan_id`, the same `recurring` config,
no Connect opportunities, `simulated_dates: {drawn_at, first_batch_issued_at}`). Then advance it
with the dated tools (labs-only synthetic programmes only; real ones refuse them):

1. `microplans_followup_simulate_visits` with `start_date` and `days` spanning the fieldwork
   window: visits get dated timestamps across it.
2. `microplans_followup_draw_backchecks` with `at` = each draw's simulated date: a draw sees
   only the visits done by then.
3. `microplans_followup_simulate_visits` again (same seed, same window): survey visits are
   unchanged and each back check is visited one to three days after its own draw.
4. `microplans_followup_issue_batch` with `at` for any later batch inside the period.

Check each frame's numbers with `microplans_followup_monitor` `as_of=<frame date>` and save
the JSON beside the plan (`data:` for the monitor and back-check panels).

### 3. Write the plan file and capture

`sim-plan.yaml` lists frames and panels (schema in `scripts/simulation-capture.ts`'s header and
its `PanelPlan` type). Per panel: `selector` captures one element (e.g.
`section[aria-label="Back checks"]`), `full_page: false` + `height` keeps a long page to its top,
`width` widens the desktop capture, `click` dismisses an overlay first (Labs pages open their menu
flyout: `button[aria-label="Hide menu"]`), and `storage_state` swaps the session (Connect pages:
`~/.ace/connect-session.json`).
Labs pages take `{date}`: `…/plan/<id>/followup/monitor/?as_of={date}`,
`…/plan/<id>/review/?as_of={date}`. Device screens or Connect pages captured earlier go in
as `image:`/`phone_image:` with a `capture_note` saying when and what state.

```bash
ace-tsx scripts/simulation-capture.ts --plan sim-plan.yaml --out <local dir>
ace-tsx scripts/simulation-upload.ts --opp <opp> --dir <local dir>/<sim-id>
```

The capture uses `~/.ace/labs-session.json` (ace@ on Labs) and fails loudly on a login page.
The upload mirrors the folder into `ACE/<opp>/simulations/<sim-id>/` (YAML as text, never a
Google Doc; a re-upload replaces files in place).

### 4. Check it in the viewer, as the reader will

Open `https://labs.connect.dimagi.com/ace/w/<ws>/simulations/<sim-id>` at 1280px and 390px:
every frame loads, every image renders, every panel shows its provenance badge, the
what-changed strip matches the events, and nothing scrolls sideways at 390px. Look at the
frames in order and confirm the numbers only grow forward in time (an earlier frame showing
a later state means a capture missed its `{date}`). Only then send the link
(`skills/_verify-before-send.md`).

## MCP Tools Used

- connect-labs: `microplans_followup_create`, `microplans_followup_simulate_visits`,
  `microplans_followup_draw_backchecks`, `microplans_followup_issue_batch`,
  `microplans_followup_monitor`, `get_solicitation`
- Drive (via `scripts/simulation-upload.ts`, ace@'s token): folder find-or-create, file upload
- ace-connect (read-only, for Connect panels): `connect_get_opportunity`

## Mode Behavior

- **Auto:** build, capture, upload and check the simulation; report the viewer link with what
  is real, synthetic and simulated.
- **Review:** stop after step 1 with the frame table and calendar for approval, then run the rest.
