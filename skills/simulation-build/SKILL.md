---
name: simulation-build
description: >
  Play a programme forward over weeks and freeze it at points in time, to read step by step in ace-web. Use when asked for a time-based simulation of a study or programme.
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

**How it relates to canopy's DDD.** Both are a script of steps, each captured as a signed-in
person sees it, checked by judges, and published. They share the capture layer: every screen
here is taken by canopy's still-capture (`python -m scripts.walkthrough.still`, the same sign-in,
blank-page and frame guards as DDD's recorder; lib/simulation-shots.ts), and the judge is
`canopy:visual-judge`. They differ on purpose. DDD walks a person through a product at one
moment to find and build what is missing, and renders a narrated video. A simulation walks a
programme through calendar time, freezes the data at each step as a Labs saved run, and is read
by scrubbing through still screens. A DDD scene's `before:` hook (a command between scenes) is
this skill's "advance"; a simulation's frozen runs can back a DDD story about change over time.
Do not write a simulation as a DDD spec (it would need personas, concept claims and a why-brief
it has no use for), and do not hand-roll capture code here: fix a guard in canopy's still.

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

**A simulation knows the programme it was captured from.** Each step records the programme's counts in
Labs (`programme:` in `frame.yaml`). Before showing a simulation or its deck, and after any change to the
programme, ask whether Labs still agrees:

```bash
ace-tsx scripts/simulation-programme.ts --dir <local dir>/<sim-id>
```

`changed` lists what moved and the steps left on the old programme: capture those again, then bring the
deck back in step. `unknown` is a simulation made before this existed: check its figures against Labs, then
`--record`. The upload and `simulation-deck.ts status` report the same comparison. Nothing runs it on a
schedule.

**Every screen says what it is, whose it is, and when it was captured** (10 Dec 2026: Connect Web
screens captioned "Maryam's phone", captured that day and shown under Day 1, 16 and 30, read as
phone screens from those days). Per panel, shown under its image in ace-web:
- `shown_on: device | browser`. Connect Web at phone width is `browser`; only the Connect app on
  a phone or emulator is `device`. Never title or caption a browser capture as a phone.
- `screen` (what it is: "Connect Web", "Labs report"), `signed_in_as` ("ACE Test 5 (test worker)").
- `played_by` on any real exchange: who played which side ("ACE played the worker; the coach is
  the live AI coach"). A step with `ran_for_real` must name it, or the capture refuses the frame.
- `captured_on: YYYY-MM-DD` on a panel copied from a file (`image:`/`phone_image:`); a URL
  capture is stamped with the real time automatically. The simulated day is never the capture
  date, and the reader is shown both.
- `figures_from: product | product_run | typed`, on every panel (the capture refuses one without it):
  real data the product holds, the product run on simulated data, or figures and pictures made up for the
  simulation that the product did not produce. Prefer to make the product produce them. A `typed` panel must say
  "typed in" in its `source`, which the reader sees; the check refuses it otherwise and lists each one that
  stays. Name those in your report.

**Every step that plans, unlocks, assigns or watches work links where a person does it** (Jon,
2026-12-09: "there needs to be clear links to the MGMT pages of the works areas and progress in
labs or prod"). Confirm the plan, unlock a week, fieldwork days and weeks, draw or assign back
checks, and close fieldwork each carry `manage_links` (shown prominently in the step, never only in
the all-links list): Connect's microplanning page (work-area upload and assignment, `/a/<org>/
microplanning/<opp>/`), each worker's work areas (`/a/<org>/opportunity/<opp>/workers/work-areas/`),
the visits (`/a/<org>/opportunity/<opp>/user_visits/`) for the survey and back-check opportunities,
and the Labs monitor run. Where the step IS one of those pages, its main panel shows it. Open every
link as ACE before listing it, and say in `access` who else can.

**Fieldwork is driven by the study's own actions**, the same ones the monitor's buttons run
(`microplans_followup_action`: `confirm_plan`, `unlock_batch`, `draw_backchecks`,
`assign_backchecks`, `check_backcheck_assignment`, `close_fieldwork`), each dated with `at`. **Drawing
and assigning back checks are two steps with two actors:** Labs draws, every
Monday and Thursday from the third field day (20% of finished interviews; never wait for the week to
end), and the LLO sends people who only do back checks, never the enumerator who did the interview.
Name those people as `backcheckers` (rules: `playbook/integrations/connect-api.md`). **Plan the whole study once, then
unlock it week by week** (Jon, 2026-12-23: "we would do the whole plan all at once (and confirm its
feasible) and then we would see the progress week over week"). `confirm_plan` (`enumerators`,
`start`) plans every batch before fieldwork (proximity territories, routed days capped at six
interviews, distance flags), refuses a plan the team cannot finish, and sends every household to
Connect as an unassigned work area. `unlock_batch` assigns one batch as planned, which is what puts
it in the enumerators' app. `issue_batch` and `assign` remain only for older studies without a
confirmed plan (connect-labs#3917). Then `microplans_followup_simulate_visits`
then walks that plan day by day, so the monitor's daily trendlines, map and distance panel have
something real to show. In a live study, Labs uploads and assigns the work areas through Connect's
token API (connect-labs#3561; `playbook/integrations/connect-api.md` § Work areas). It falls back to
the files and Connect's page when an access id or a permission is missing, and says which.

**Tell what would really happen, over time** (Jon, 2026-12-25: "model what we think would really happen in
real life ... and how it would feel to do everything"). A simulation is not a test that plants a cheat and
catches them on day 3. Research how such work goes (published back-check guidance, survey methods papers),
write down every assumed rate with its source or the word "assumed", and link the sources in the
simulation. Then let ordinary trouble happen (`events` on `microplans_followup_simulate_visits`: a lost day,
somebody ill, a phone that syncs late, somebody who starts cutting corners from a date) and let people react
to what they could know that day:
- the evidence builds slowly and first looks like bad luck; an honest person has a bad result too, and
  the story shows how they are treated fairly;
- the reaction goes in steps: `watch_enumerator` (more back checks, they go on working), then
  `take_off_enumerator` (their unvisited households go to the others or a trained reserve), then
  `redo_interviews` (what no back check confirmed is done again as `HH-0001R`; some cannot be);
- the ending is imperfect and says so: refusals, doubtful interviews left out, whether the conclusion moved.
Try a few seeds and publish a typical one, saying which. When unsure, take the richer path, and prove the
new parts for real on a small study (28 households, two test workers).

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
  for this step: `{label, url, access, status}`), `taken_at`, `numbers`, panels
  (`surface, title, provenance, shown_on, screen, signed_in_as, played_by, captured_at,
  capture_note, snapshot, links`; no phone-width copies of desktop pages).
  `snapshot` is `{url, kind: workflow_run, label, taken_at}`, a Labs saved run only.
- `…/frames/<NN>-<slug>/<surface>.png`, `<surface>.phone.png` (390px), `<surface>.json`.
- A local plan file (`sim-plan.yaml`) that reproduces the captures; keep it beside the output.

## Process

### 1. Decide the frames and the calendar

Write the frame table: simulated time, what has happened, which surfaces show. Anchor
`calendar.day1` so the last frame's date is on or before today (a simulation never writes
records dated in the future). Simulated time is the only time the viewer shows.

For a campaign that has simulated visits, do not write the daily numbers by hand:
`scripts/simulation-campaign-days.ts` reads visits, plan coverage and worker stock from Labs and
writes one state per day (`simulate-existing-programme` step 10).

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

**Any other programme** (no follow-up study: a coaching evaluation, a supply chain, a pilot)
freezes its numbers in the generic simulation report instead of a study monitor. The model that
steps the programme writes each step's numbers as a `SimState` (lib/simulation-state.ts: header
tiles, then sections of text, tiles, line charts, tables and small maps), and one workflow per
program draws them (templates/labs/simulation-state.jsx). `marks` on a table shades the cells that are
over a limit; a `maps` section draws outlines and coloured points, one small map per place:

```bash
ace-tsx scripts/simulation-freeze.ts create --program <id> --opp <any opp of the program> --name "<title>"
ace-tsx scripts/simulation-freeze.ts freeze --program <id> --workflow <id> --state <step.json> --name "Day 34: Code Round 1" --period <date>
```

`freeze` checks the state, saves the run and prints its page with the `program_id` it needs.
Never write a program-specific report for a simulation; add a section kind to the template. The
template is styled with `window.LabsReport` (playbook/integrations/connect-labs.md § "Style
`render_code` with `window.LabsReport`"), so it looks like every other Labs report.

### 3. Step time forward, one frame at a time

For each frame, in order:

1. **Advance** with the dated tools (labs-only synthetic programmes only):
   - `microplans_followup_action` with `run: true` and `at` for the step's action (issue a batch,
     assign it, draw or assign back checks, close fieldwork); preview first and keep the preview's
     work plan (days, routes, flags) beside the plan;
   - `microplans_followup_simulate_visits` with the SAME `seed`, `start_date` and `days` every
     time and `until` = this frame's date: the visits made by then, and stepping on only adds.
     Record `seed`, `start_date`, `days` and `completion` beside the plan: a later replay with other
     values changes every published number;
   - `microplans_followup_draw_backchecks` with `at` = the draw's date (it sees only the visits
     done by then), then `microplans_followup_simulate_visits` again with the same `until` to add
     the back-check visits made by then.
2. **Freeze** the monitor: `workflow_create_run` (`program_id`, `initial_state: {plan_id}`,
   period = the frame's date), then `workflow_save_snapshot` with `snapshot_name` = the frame's
   simulated time and label (or `simulation-freeze.ts freeze` for the generic report). The run's
   page is `https://labs.connect.dimagi.com/labs/workflow/<def>/run/?run_id=<run>&program_id=<id>`
   (without `program_id` it asks to "select an opportunity"; set the plan's `program_id` and the
   capture adds it); save the `microplans_followup_monitor` JSON beside the plan as the panel's `data:`.
3. **Capture** that frame only: `simulation-capture.ts --only <dir>`. The monitor and back-check
   panels capture the saved run's URL and carry it as `snapshot:`; the plan and call panels
   capture the live pages now, with a `capture_note` saying so.

`sim-plan.yaml`'s schema is in `scripts/simulation-capture.ts`'s header and its `PanelPlan`
type. Per panel: `selector` captures one element (e.g. `section[aria-label="Back checks"]`),
`full_page: false` + `height` keeps a long page to its top, `width` widens the desktop capture,
`click` dismisses an overlay first (Labs pages open their menu flyout:
`button[aria-label="Hide menu"]`), and `storage_state` swaps the session (Connect pages:
`~/.ace/connect-session.json`). `expect_text` lists text that must be on the page and
`forbid_text` text that must not (added to each host's known empty states). `clip: {from_text,
to_text}` cuts one span out of a long page: one conversation out of a Connect Web chat page,
from the coach's opening line to its last. `{name}` placeholders come from `vars` (put each
frame's run id there). Device screens or pages captured earlier go in as `image:`/`phone_image:`
with `shown_on`, `captured_on` and a `capture_note` saying what state. YAML anchors and `<<:`
merge keys work. Every panel lists `links` to the live objects it shows, each with its
provenance and an `access` note (who can open it).

A shot that lands on a sign-in page, an HTTP error, a blank page, a known empty state, a picture that did not load, or a missing
`expect_text` stops the frame: nothing is written for it. Fix the cause (refresh the session
with `/ace:labs-login`, add `program_id`), never loosen the guard. The capture runs canopy's
still from its installed runtime; if it reports no `scripts/walkthrough/still.py`, run
`/canopy:update`.

```bash
ace-tsx scripts/simulation-capture.ts --plan sim-plan.yaml --out <local dir> --only <frame dir>
ace-tsx scripts/simulation-check-links.ts --dir <local dir>/<sim-id> --write
ace-tsx scripts/simulation-check.ts --dir <local dir>/<sim-id>
ace-tsx scripts/simulation-upload.ts --opp <opp> --dir <local dir>/<sim-id> --workspace <ws> --prune
```

**The saved runs a simulation links to are marked as in use in Labs** by the upload (and by the deck's
`record`). Labs then refuses to delete them, or their workflow, and names what uses them (connect-labs#3971).
`saved_runs.gone` in the output lists links that are already dead: freeze those reports again and relink.
When clearing old runs, a `CONFLICT` means something links to that run. Leave it, unless you are replacing
what links to it: then release it with `workflow_run_keep(release: true)`.

**A programme already in its final state** (a campaign) is captured in one run without `--only`: four
steps at once (`--parallel`), and every refused step is listed at the end. A recaptured step loses its
link checks, and the upload refuses links nobody has opened, so check them again first.

**A saved run draws inside an iframe**, so an ad-hoc screenshot script that waits for text on the
page never finds it. Wait a fixed 7-8 seconds (`wait_ms` here) and look at the picture.

**The whole monitor needs a tall window, not `full_page`.** A saved run scrolls inside its own pane, so a
full-page capture stops at the window's height. Set `height` to the pane's full length, then look: the
last section must be there. Measure any crop or outline on that picture, not from element positions in
the page, which sat 142 px off.

**An edited script runs only by its full path** (`ace-tsx <clone>/scripts/<name>.ts`): the relative path above runs the installed copy, and says so. Both read the installed settings.

**Pictures are waited for.** A shot whose picture never loads is refused (`picture_missing`, naming it);
set `allow_missing_pictures: true` on that panel only when the missing picture is not the point. Maps drawn
on a canvas and background pictures are not covered: look at those.

**Real app screens, without a phone.** Open the campaign's real app in CommCare HQ's Web Apps at phone size and
capture the moments that matter (place, dose, referral). Web Apps cannot run `distance()` or
`is-point-inside-polygon` (`NoClassDefFoundError … GlobalCoordinates`, 2026-12-24). For the
screens behind such a check, make a throwaway copy in the same space (`commcare_linked_app_copy`,
`linked: false`), switch off that check only, and use made-up cases. Then close the cases and delete the
copy. These are `browser` captures, and the note says which check was off.

`simulation-check-links.ts` opens every link once, four at a time (panel links, saved runs, `manage_links`,
gallery pages), with the labs session for Labs and the Connect session for Connect and CommCare
HQ, and stamps `status` + `checked_at`; a link that opens on a known empty state is
`wrong_page`. Links into another Labs programme than the simulation's `program_id` are listed under
`other_programme`: after a programme is rebuilt, they are the ones left behind. `simulation-check.ts` refuses a simulation that would mislead: steps out of order
or after today, a screen that does not say `shown_on` or when it was captured, a browser
capture captioned as a phone, a real step that does not say who played whom, a missing capture,
a dead link anywhere in the simulation, one picture shown twice, a Labs page of another programme. When a
repeat or another programme's page is right, say why in the plan: `same_picture:` on the panel, `other_programme:` on
the panel, link, `snapshot` or gallery page. It also refuses a live page captured for a step after the same page was captured for a
later step, since it shows the later state: use a saved run, or say why in `later_state:`. It cannot see a page
captured only once but too late, or a screen that names one worker where the step names four. For those, `to_read` lists each step
whose pictures nobody has read since they changed, with names and figures no page holds. Open each picture, write
what is on it (who, how many, which day) in a file as `<step>: {<surface>: <what it shows>}`, fix any step whose words it does not
bear out, and pass the file with `simulation-check.ts --reads <file.yaml>`. The upload refuses while a step is unread. The upload
runs the same checks, and asks ace-web whether the key works, before it writes anything. `--prune` on
upload removes Drive files the local copy no longer has. ACE reaching
a page is not the reader reaching it: say in `access` who can (e.g. "members of ACE's Connect
PM org"), and list anything the reader cannot open in the report. The upload mirrors the folder
into `ACE/<opp>/simulations/<sim-id>/` (YAML as text, never a Google Doc; a re-upload replaces
files in place), then asks ace-web to copy it into its own storage (Postgres rows, captures in
object storage; ace-web `docs/specs/2026-12-09-simulation-first-class-storage.md`). The
workbench reads that copy, never Drive, so an upload with `--no-sync` shows the old simulation.

### 4. Judge each step, then check it in the workbench, as the reader will

Judge each step's main panel with `canopy:visual-judge` (`screenshot_path` = the panel's
capture, `page_text` = the `<surface>.png.txt` still wrote beside it, `context` = the step's
label and summary). Rubric: *does this screen show what the step's summary says happened, on
the page it claims to be (not an empty state, not a later or earlier state), with the numbers the
step's `numbers` quote?* Fix a step that scores below 3 before upload.

Open `https://labs.connect.dimagi.com/ace/w/<ws>/opps/<opp>/simulations/<sim-id>` at 1280px
and 390px:
- every frame loads, every image renders, and each screen's line says where it was captured,
  signed in as whom, and when; a real step says who played whom; its run link (monitor panels)
  and live links are there;
- "what changed" matches the events and the numbers compared with the step before, and nothing
  scrolls sideways at 390px;
- the numbers move forward in time (an earlier frame showing a later state means a step ran
  out of order).
Open each saved run link yourself. **Any deck or document that quotes the simulation, or live Labs
counts beside it, takes each number from the Labs page it links to**, on the day it is written: a
separate count of the same rows can differ (grouping organisations by hand gave 25 where the page
says 26). Only then send the link (`skills/_verify-before-send.md`).

**After changing a simulation that has a deck** (`deck/deck.yaml` in its folder), bring the deck back in
step: `skills/simulation-to-slides` says which slides moved. That skill also makes the first deck.

**Sharing outside the workspace.** ace-web can make a read-only link for one simulation (the
workbench's Share control). Anyone with it sees every screen, including test workers'
conversations, so create one only on the requester's explicit yes, name who it is for, and turn
it off when they are done.

## MCP Tools Used

- connect-labs: `microplans_followup_create`, `microplans_followup_action`,
  `microplans_followup_dataset`, `microplans_followup_simulate_visits`,
  `microplans_followup_draw_backchecks`, `microplans_followup_rewind`,
  `microplans_followup_monitor`, `workflow_create_from_template`, `workflow_update_definition`,
  `workflow_create_run`, `workflow_save_snapshot`, `get_solicitation` (the generic report through
  `scripts/simulation-freeze.ts`: `workflow_create`, `workflow_create_run`,
  `workflow_save_snapshot`, `workflow_update_render_code`)
- canopy: `scripts.walkthrough.still` (capture, via lib/simulation-shots.ts) and `canopy:visual-judge`
- connect-labs (via the upload and deck scripts): `workflow_run_keep`
- Drive (via `scripts/simulation-upload.ts`, ace@'s token): folder find-or-create, file upload
- ace-connect (read-only, for Connect panels): `connect_get_opportunity`

## Mode Behavior

- **Auto:** build, capture, check, judge, upload and open the simulation; report the workbench
  link with what ran for real (and who played whom), what is modelled, and any link the reader
  cannot open. Never create a share link unasked.
- **Review:** stop after step 1 with the frame table and calendar for approval, then run the rest.
