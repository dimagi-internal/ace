---
name: simulate-existing-programme
description: >
  Simulate a programme already on Connect in another country, app or set of partners, from its measured data. Never a fresh build.
disable-model-invocation: false
---

# Simulate an existing programme

When a programme already runs on Connect (CHC, KMC, …) and someone wants to see it in another
country, on an adapted app, or with other partners, there is a direct path, and it is
neither a fresh build nor a hand-written dataset. Labs **measures** the real opportunities:
answer distributions, worker personas, timing. It then **generates new labs-only data** on the
adapted app, in the target places, at the declared size: one clone per partner, each
labelled "(simulated)" and carrying a record of what was measured, remapped, authored or
dropped. Jonathan Jackson, 2026-12-21: *"get the distributions and data from existing opps,
but then apply it to a mutated app in a new geography."*

The labs side is one call: `synthetic_clone_opp` with a `transplant` block (connect-labs
`docs/SYNTHETIC_OPPS.md` § "Transplant: same programme, new app, new place"; code
`connect_labs/labs/synthetic/transplant*.py`). This skill sequences everything around that
call.

## Use this, not the others

| Ask | Path |
|---|---|
| "Simulate programme X in country Y" / "show X with these partners" when X runs on Connect | **this skill** |
| A brand-new programme with no Connect history | `/ace:run` (Phase 7 synthesises from the PDD) |
| A change to the live programme itself (an app edit, a payment unit) | `partner-on-connect-program` § Changing a live program |
| A demo of one real opportunity in its own app and its own places | `demo-data-setup` `clone` |
| Playing a built simulation forward week by week in ace-web | `simulation-build`, after this skill |

Three wrong turns this skill exists to stop (the somalia-chc run, 2026-12-20, canopy session
352b5da9):

1. **A fresh `/ace:run` build for a programme that exists.** The run built new Nova apps,
   Connect programme 561 and opportunity 2612 for CHC, which already runs on Connect
   (ace#3755). An existing programme is adapted (step 3), never rebuilt.
2. **Copying an existing synthetic clone, or hand-writing a manifest.** A clone keeps its
   source's app and map: opp 10120 was an empty shell, and opp 10170 had the wrong app version
   and Nigerian GPS. A hand-written manifest invents the distributions the real programme
   already measured. Both lose the one claim worth making: *measured from real opportunities*.
3. **Asking for a labs token to run the clone.** When ACE cannot read the sources, the person
   starts the clone themselves, under their own signed-in session, with **Regenerate** on
   `/labs/synthetic/` (or the clone page for a template); ACE only saves the definition
   (step 6). Six token requests expired unanswered before Jonathan said so (2026-12-21):
   *"STOP asking for a labs token for the clone."* A token, at no-user-visit level, is for
   reads ACE cannot do itself, never for starting a clone.

## Inputs

| Parameter | Used for | Resolver |
|---|---|---|
| `programme` | the real programme to measure | explicit arg; else the program context doc (`partner-on-connect-program`) |
| `source_opportunity_ids` | the real opportunities to measure | explicit arg; else chosen in step 2 from `labs_context` |
| `target_app` | the adapted app the clones fill: `{domain, app_id, version}` (HQ) or `{opportunity_id}` | explicit arg; else the adaptation recorded in step 3 |
| `partners[]` | one clone each: name, areas, size | explicit arg; else the brief or PDD (partner, districts, target count, days, visit cap) |
| `areas` per partner | where its workers and households sit | `admin_area` (`{country, level, name}`), `targeting` (`{org, programme}`), or `microplan` (`{program_id, plan_id}`) |
| `size` per partner | `{beneficiaries, workers, start_date, days, max_visits_per_worker_day}` | the brief or PDD; never invented (step 5) |
| `field_map` / `authored` | declared changes between the source app and the target app | step 4, each with a cited `note` |
| `program_name` | the synthetic programme's name, ending "(simulated)" | explicit arg |

## Products

- One labs synthetic programme (scope_config namespace `synthetic`) and one labs-only
  opportunity per partner, each named `<partner> (simulated)`.
- Per clone, in labs: `transplant_provenance.json` beside the fixtures, a one-line provenance
  sentence in the opportunity description, and `last_generation.transplant` on the
  programme's `synthetic` settings.
- `<project or run folder>/simulate-existing-programme_summary.md` (a rendered gdoc): the
  sources, the target app, the per-partner areas and sizes, and the **real / measured /
  authored** table (step 8). It goes in the program project's folder, or in the run's Phase 7
  folder when a run is calling this skill.

## Process

1. **Read what exists before planning anything, and name what ACE's account cannot see.**
   - `labs_context({search: "<programme>"})` and the program context doc: the programme, its
     opportunities, apps and partners. If the programme runs on Connect, nothing in this skill
     builds a new app, programme or opportunity on Connect.
   - ACE's labs account (`ace@dimagi-ai.com`) does not see most real programmes; CHC's S4
     opportunities 2364-2373 answer nothing to it. That does not block the work and needs no
     token: **the person starts the clone on the page** (step 6). Say early whose click it
     will be, and do steps 2-5 meanwhile.
   - If you need a READ you cannot do (an app's structure on a real opportunity), ask for a
     temporary **no-user-visit** token (`_acting-as-you.md` § Short-lived access), naming the
     read. Never ask for a token to start a clone.
2. **Pick the source opportunities and say why.** Choose real opportunities of the same app
   family that are as close as possible to the target: newest app version, the same delivery
   archetype, and enough visits to measure. Record each id and the reason. One source can
   serve several partners (`source_opportunity_id` per clone; default the first).
3. **Fix the target app: the adapted app, not a new one.**
   - If the adaptation exists (an HQ copy of the source app with the country changes), name its
     domain, app id and **released** version.
   - If it does not, adapt the source app first. The path that worked is HQ-native:
     `commcare_linked_app_copy` (`linked: false`) → `commcare_patch_xform` → build and release
     (ace#3755). Nova `read_hq_app` answers `state: account` for the real CHC masters, so
     Nova bring-in is not a path for them.
   - Labs reads the target app as the person, with their CommCare HQ login. If they have none
     for that domain, fetch the app JSON with ACE's HQ API key
     (`/a/<domain>/api/application/v1/<app_id>/`) and pass it as `target_app_json`.
4. **Diff the source app against the target app, and declare every change.**
   - For each measured question path, decide its treatment. Same path and options: carried.
     Renamed: `field_map` `from`/`to`. Options renamed or merged: `field_map` `options`. Shares
     that must change (e.g. a different vaccine schedule): `field_map` `weights`. A question new
     in the target app: `authored`, or left blank. A question removed: dropped automatically.
   - Every entry carries a `note` that **cites** its source: a schedule document, a decision,
     or the literal word `assumption`. Never invent a figure (CLAUDE.md "No inferred
     backstory"); a question without a cited figure is left blank, and labs then generates
     nothing for it.
   - Leave `undeclared_option_changes: error` (the default) on the first try. Labs lists every
     option change you missed. Switch to `trim` only for options the target app deliberately
     dropped.
5. **Set each partner's places and size from the brief.**
   - Areas, in order of preference:
     1. the partner's microplan work areas (`microplan`);
     2. its targeting submission (`targeting`);
     3. the named districts (`admin_area`, HDX ADM2 through labs' boundary resolver).
     No step builds coverage microplans yet (ace#3750), so `admin_area` is the usual case today.
   - Size: `beneficiaries`, `days` (whole weeks), `start_date` and `max_visits_per_worker_day`
     come from the brief or PDD. If `workers` is not given, derive the minimum: `beneficiaries ÷
     (worked days × daily cap)`. Worked days come from the source's own week (Labs refuses a
     size the cap cannot carry and names the workers it needs). Example: S4's rule of at most
     10 paid visits a day, with 5,000 children in one week of 6 worked days, needs at least
     ⌈5000 ÷ 60⌉ = 84 workers.
6. **Start the transplant: ACE when it can read the sources, else the person on the page.**
   - Write the `definition_yaml` (shape below).
   - **ACE can read every source:** call `synthetic_clone_opp(definition_yaml=…,
     target_app_json=…)` as ACE.
   - **ACE cannot read the sources (the usual case):** save the definition on a labs-only
     programme WITHOUT running it, with
     `synthetic_programme_definition_set(program_id, definition_yaml, target_app_json)`
     (connect-labs#3795; make the programme first with `synthetic_clone_to_labs_only` if there
     is none). Pass `target_app_json` (the HQ application API response, fetched with ACE's HQ
     API key) so the run does not depend on the person's HQ access. Then send the person ONE
     link, `https://labs.connect.dimagi.com/labs/synthetic/`, naming the programme whose
     **Regenerate** button to press and one line on what it generates. It runs under their
     signed-in session (`regenerate_programme_from_page`, connect-labs#3481), and the job keeps
     going after they leave the page. Never ask for a labs token to start it.
   - Keep the definition easy to change: a later `synthetic_programme_definition_set` replaces
     it (attributed, undoable), and the next Regenerate uses the new one.
7. **Check the result, not just the state.** Poll `synthetic_job_status` until it finishes, then
   read each clone's `transplant` summary:
   - coverage: share of visits inside the worker's area. Expect 1.0.
   - the busiest worker-day: never above the cap.
   - fidelity: mean TVD of the measured categoricals against the source.
   - field counts by class.
   - `left_blank` paths: say which ones, because a deck must not show them as answered.
   Open one clone in labs as its reader would and confirm three things: the "(simulated)" name,
   the provenance line, and visits on the map in the right district.
8. **Label real vs measured vs authored in what people read.** The summary gdoc carries one
   table with three groups.
   - **Real**: the source opportunities, their app, and the date they were measured.
   - **Measured**: carried, trimmed and remapped fields, worker personas and timing.
   - **Chosen or authored**: target app, places, size, re-weights, authored fields.
   Quote the clone's provenance sentence verbatim, e.g. *"distributions measured from N real
   Nigerian CHC opportunities; app and places changed"*. Never call a measured figure real, and
   never call an authored figure measured.
9. **To change it later, regenerate in place.** `synthetic_programme_regenerate` with the edited
   definition re-measures the sources and rebuilds every clone under the same ids, so reports
   and links keep working.

10. **Play the campaign day by day, from the visits, and check coverage against the plan.** One
    end-of-campaign total is not a simulation over time.
    - Compute every day's numbers with the script; never type them:

      ```bash
      "$(ace-root)/bin/ace-tsx" scripts/simulation-campaign-days.ts --plan days.yaml --out <dir>
      ```

      `days.yaml` names the programme, each partner's opportunity and microplan ids, the item to
      follow, and each day's heading (shape: the script's header). It writes one simulation state
      per day, `coverage.json` (every work area at the end) and `coverage_by_day.json` (every
      work area at the end of each day). Coverage is measured from
      visit GPS against the plan; the script prints how many visits fall outside it.
    - Write a day's heading AFTER reading that day's numbers, so the text says what happened.
    - Freeze each day as a saved run and show it with `simulation-build` steps 2-4. Put
      `coverage.json` and `coverage_by_day.json` on the partners' map layer as `coverage` and
      `coverage_by_day` with `map_view_set` (`merge: true`). The map then has a button per day, and
      `/labs/maps/<slug>/?layers=<layer>&at=<lat>,<lon>,<zoom>&day=YYYY-MM-DD` opens one day.
      Check a day's legend counts against the counts the script printed.
    - **Choose the partners first.** The campaign's first step is a simulated private call with the
      microplans attached (`source_plan_ids`), seeded responses, scores and awards
      (`solicitation-seed-responses`). Nobody is contacted, and if a real open call exists, never
      present the private one as its outcome.
    - **Need, then areas, then the choice.** Where an organisation can work is an input to choosing
      it, never a step after the award. In this order: (1) a ranked need map from the best public
      source (`map_view_set`, a choropleth with `ranked`, `columns` and `reasons`: what it measures,
      why this source, what is missing), set on the call with `targeting_call_need_map_set`;
      (2) every bidder's areas for that call, not only the winners' (`targeting_submit` with
      `solicitation_id` and `synthetic: true`), each on an organisation created for the simulation,
      never a real one; (3) the choice, read off `/solicitations/<id>/area-answers/`. Show the page
      they fill in from `…/area-answers/form/?org=<slug>` (signed in, saves nothing), never a
      private link.
    - **Show the people too.** One worker-review workflow per partner, with a saved run on the
      first, a middle and the last day. A run's `period_end` is exclusive: to include 8 December,
      end it on 9 December. Call `pipeline_preview` before `workflow_save_snapshot`, or the run
      freezes with no rows. Check each run's visits against that day's report.
    - After any Regenerate, run the script again, and check that worker stock (issued, used,
      left) still balances and that nobody is below zero before re-freezing.
11. **Add what happens around the round of visits** with `synthetic_campaign_steps(opportunity_id,
    steps, dry_run)`: `field_events`, `training`, `second_pass`, `stock_outs`, `payments`. It changes a generated
    clone in place, so no source is re-measured and nobody has to press Regenerate. Field list and
    limits: connect-labs `docs/SYNTHETIC_OPPS.md` § Campaign steps.
    - Always dry-run first and read the counts. Each call REPLACES the last, so pass every step you
      want; `{}` puts the visits back as generated.
    - Every figure is a choice: `note` cites a source or says `assumption`, and so does any slide.
    - Date the additions outside the first round, so day reports already frozen stay true: training
      before the first visit, the second pass after the last one. An undated link does change:
      add a date to any link whose number is quoted.
    - **`field_events` puts ordinary trouble in the round**: rain, a sick worker and who covers, a phone
      that syncs late, a worker who makes visits up and what the supervisor does. It changes the first
      round itself, so apply it BEFORE freezing day reports or capturing a simulation. On a programme
      a simulation or deck already uses, every figure moves: try it on a copy first
      (`synthetic_clone_to_labs_only(..., own_data: true)`; a plain clone shares the source's files).
      If the reply has `stock_to_read_again`, run `supply_chain_visit_consumption_reread`.
    - **A second pass uses stock.** Order: apply it, read the visits per worker, record a handout
      from the partner's store dated before it, then apply again with `stock_outs: {}`. A worker
      the handout did not cover then loses visits, so the cost of a stock-out is real in the data.
    - **Only claim that a stock-out cost visits when `stock_outs` is on** and its report counts them.
      Without it labs generates the visits first, and a worker who runs out loses none.
    - Training and pay are read on `/labs/workers/training-and-pay/?program_id=N`.

### Definition shape

```yaml
program_name: Somalia CHC campaign (simulated)
org_name: Labs Synthetic
case_timelines: false
opportunity_ids: [2364]
transplant:
  target_app: {domain: connect-ace-prod, app_id: 2426ff0cf1d4428cbab1a803845dbe03, version: 3}
  field_map: []          # step 4, each with a cited note
  authored: {}           # step 4, each with a cited note
  person_names: {child: [<child-name path>]}
  clones:
    - name: IDIL — Buur Hakaba + Diinsoor
      person_names_locale: so
      areas:
        - admin_area: {country: SOM, level: 2, name: Buur Hakaba}
        - admin_area: {country: SOM, level: 2, name: Diinsoor}
      size: {beneficiaries: 5000, workers: 84, start_date: 2027-01-10, days: 7, max_visits_per_worker_day: 10}
```

## Access

| Read or write | Token level |
|---|---|
| App structure (`get_opportunity_apps`, HQ application API) | no-user-visit |
| Targeting, microplans, boundaries | no-user-visit |
| The whole transplant (`synthetic_clone_opp`, `synthetic_programme_regenerate`, `synthetic_job_status`, `synthetic_fidelity_vs_source`) | **no-user-visit** (labs `SYNTHETIC_TOOLS`), when ACE can read the sources |
| Starting a clone of sources ACE cannot read | **no token**: `synthetic_programme_definition_set`, then the person presses Regenerate on `/labs/synthetic/` |
| The step-by-step tools (`synthetic_profile_opp`, `synthetic_generate_*`) | full, and not needed here |

Labs records the decision in connect-labs `docs/SYNTHETIC_OPPS.md` § Which token (2026-12-21).
Asking for `--level full` for this work is a defect, and so is asking for any token to start a
clone (connect-labs `docs/SYNTHETIC_OPPS.md` § Sources an agent cannot read).

## MCP Tools Used

- connect-labs: `labs_context`, `get_opportunity_apps`, `synthetic_clone_opp`,
  `synthetic_job_status`, `synthetic_programme_regenerate`, `synthetic_fidelity_vs_source`,
  `labs_config_get`, `targeting_current`, `microplans_list_plans`, `microplans_plan_work_areas`,
  `solicitation_area_search`
- connect-labs (step 11): `synthetic_campaign_steps`, `supply_chain_distribution_record`
- connect-labs (step 10, through the script): `microplans_plan_work_areas`, `data_query`,
  `supply_chain_worker_stock`; then `map_view_set`
- ace-connect (only to adapt the app in step 3): `commcare_linked_app_copy`,
  `commcare_patch_xform`, `commcare_make_build`, `commcare_release_build`
- connect-labs: `synthetic_programme_definition_set`, `synthetic_clone_to_labs_only` (step 6, the person's click)
- canopy-web: `canopy_sessions_send` / `report_back_to_parent` (step 6's Regenerate link)
- ace-gdrive: `drive_create_doc_from_markdown` (the summary)

## Mode Behavior

- **Auto:** steps 1-10 without pausing. The Regenerate link goes out the moment the definition is
  saved, and the turn continues with other work. The clones are labs-only and labelled, so no outward-facing
  checkpoint applies; nothing contacts a real organisation.
- **Review:** present the source choice (step 2), the field map (step 4) and the sizes
  (step 5) before step 6, then continue on approval.

## Related skills

- `partner-on-connect-program` — the program project this usually runs inside.
- `simulation-build` — plays the generated programme forward in ace-web.
- `_acting-as-you.md` — the temporary token and whose account a labs write runs as.
