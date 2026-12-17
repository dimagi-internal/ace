---
name: library-fidelity-qa
description: >
  Internal ACE step — Check a run's PDD and apps against its PovGrad library program.json.
user-invocable: false
disable-model-invocation: false
---

# Library fidelity QA

When someone picks components, options and settings in the PovGrad content library (canopy app
`povgrad-library`) and starts a run from it, the run's `inputs/` carry the library's documents
(PDD, common build document, Learn lesson text, curriculum, summary) and a machine-readable
`program.json`. This skill checks that ACE's own artifacts carry what was picked: each chosen
option, each setting, each setting the library leaves unset flagged rather than filled in, the not-used options left out, wording the library struck left out, the
graduation criteria, the Learn lessons in order, the curriculum, the display names, the Standards
and shared sections, and the `{brace words}` left to the Settings table.

See `skills/_qa-template.md` for the shared QA contract. The checks are deterministic
(`lib/library-fidelity.ts`); `library-fidelity-eval` reads the findings that need a reader.

## When it runs

- **Applies** when the run's `inputs-manifest.yaml` lists a JSON file whose content is a library
  program.json: `format` starts `povgrad-program/` or `source` is `povgrad-library`
  (`isLibraryProgramJson`). Any other run: skip and say so; there is nothing to be faithful to.
- **`--target pdd`** once Phase 1 is `done` (the PDD exists).
- **`--target apps`** once Phase 3 has built at least one app. Apps not built yet are passed as
  `pending` (and an app still building as `building: true`), so their checks read `pending`, never
  `missing`. Re-run when Phase 3 finishes.

It never changes the run: it reads, and writes its result files beside the phase's artifacts.

## Inputs

| Parameter | Used for | Resolver |
|---|---|---|
| `run` | the run to check | explicit `<ws>/<opp>/<run-id>` |
| `target` | `pdd` or `apps` | explicit; default `pdd` |
| library program.json | the expectations | `inputs-manifest.yaml` entry with `mime_type: application/json` that `isLibraryProgramJson` accepts |
| library PDD, curriculum, common | not-used options, struck wording, lessons, sessions, Standards (when program.json predates 2.3.0) | the manifest's Google Docs titled `<program> PDD v…`, `… coaching sessions …`, `PovGrad common build document …` |
| built PDD | `--target pdd` | `1-design/idea-to-pdd.source.md` (`phases.idea-to-design.steps.idea-to-pdd`) |
| app snapshot | `--target apps` | built from Nova reads, § Process step 3 |

## Products

- `1-design/library-fidelity-qa_result.yaml` (`--target pdd`) or
  `3-commcare/library-fidelity-qa_result.yaml` (`--target apps`): the QA result
  (`aggregateQAResult`, `lib/qa-types.ts`) plus `fidelity_score` (`scoreFidelity`).
- `1-design/library-fidelity_findings.json` / `3-commcare/library-fidelity_findings.json`: every
  finding (`{id, category, expected, status, evidence, judge, source}`), the input to
  `library-fidelity-eval`. Upload with `drive_upload_binary` (`mimeType: application/json`).

## Checks

The functions are `fidelityQAOutcomes` and `FIDELITY_QA_CHECKS` in `lib/library-fidelity.ts`.

| # | id | type | target | description | auto-fix on fail |
|---|---|---|---|---|---|
| 1 | `chosen_options_carried` | static | pdd | every chosen option is named in the PDD | name the option (its key or name) where the PDD covers the component |
| 2 | `no_struck_wording_live` | static | pdd | no wording the library struck (`~~…~~`, `[Removed: ~~…~~]`) is stated as live | delete the rule; the library removed it |
| 3 | `no_not_used_option_built` | static | both | no option the program does not use is built or specified | remove it; the program does not use it |
| 4 | `display_names_carried` | static | both | the coach and savings-group display names are the program's | use `program.coach_role` / `program.savings_group_name` |
| 5 | `forms_present` | static | apps | every form a chosen option adds is in a Deliver app (by name, or by a purpose naming it after a program change renamed it); a form the library makes a separate HQ-only app is in any app; a form named in a recorded residual is `delegated` | build the form from its library section, or record it in `phases.commcare-setup.residuals` |
| 6 | `lessons_in_order` | static | apps | each Learn lesson is in its role's Learn app, in the library's order | add or reorder the lesson |
| 7 | `unset_settings_flagged` | static | pdd | every setting the library leaves unset (`set: false` in program.json; the library PDD says "No <program> value in the library. ACE: flag it; do not fill it in." for an imported program, "To decide" for one made in the builder) is flagged in the PDD, never given a value | flag it as not set; remove the value the PDD filled in |

Check 7 reads only a statement OF the setting: a table row with the label as a cell, or a line that
opens with the label then `:`, `=` or a dash and a short value. Flagged (`not set`, `TBD`, `to
confirm`, `flag`, `No … value`) is `carried`; a number is `conflict`; any other value (an `On` for an
on/off setting) is `missing` with `judge: true`, so `library-fidelity-eval` reads whether it fills
one in; not stated at all is `missing` (or `delegated` in a pointer PDD). A label shared by two
components ("Amount") is matched in either, so a conflict there is the eval's to place (ace#3720).

Statuses per finding: `carried` (stated), `delegated` (a pointer PDD that names the governing
library section and says the library wins; for apps, a form named in a recorded residual), `missing`, `conflict` (a different value on a line
about the same subject; a candidate the eval confirms), `leaked` (struck or not-used content stated
as live), `pending` (the build it needs is not there yet). A check whose findings are all pending
is `not_judged`, never passed.

## Process

1. **Find the library inputs.** Read `inputs-manifest.yaml`; read each JSON entry and keep the one
   `isLibraryProgramJson` accepts. None: write nothing and report "not a library run". Read the
   library PDD, curriculum and common build document with
   `drive_read_file(exportAs: 'text/markdown', writeToPath: …)`: the markdown export keeps the
   `~~struck~~` wording the struck check needs (a `text/plain` read drops it; ace#3691).
2. **`--target pdd`:** read `1-design/idea-to-pdd.source.md` to disk (it is `text/markdown`, read
   verbatim).
3. **`--target apps`:** for each app in `phases.commcare-setup.products.apps`, `get_app` (Nova) and
   write `AppSnapshot` (`lib/library-fidelity.ts`): per app `{name, kind, role, building, modules:
   [{name, forms: [{name, purpose, fields}]}]}`. Learn lessons are forms in one Learn menu (S11).
   For the curriculum check, `get_form` the group-session form and pass its select fields with
   their option labels. A select whose options come from a lookup table (`optionsSource.kind:
   'query'`) has no inline options: read the table (`get_lookup_table_rows`) and pass its rows'
   `rowLabel` values as `options`, with `lookup: {table, label_column}` (ace#3707). A lookup field
   passed without its rows makes the sessions `pending` (unreadable), never `missing`.
   Pass the run's recorded residuals (`phases.commcare-setup.residuals`, each as text) as
   `residuals`: a form named in one reads `delegated` (a known, recorded gap). A form the library
   PDD calls a separate **HQ-only** app (Smallholder v0.7 § 3.9 Menu builder) is looked for in any
   app (pass such an app with `kind: 'hq'`), never required in a Deliver app; unbuilt and not a
   residual, it is `missing` with a note to build it or record it. `payment_units` from Connect (`connect_list_payment_units`) once Phase 4
   ran, else `phases.idea-to-design.products.pdd.program_parameters.payment_units`. List every
   planned app not built yet (`worker_roles` × learn/deliver) in `pending`.
4. **Run**:
   `npx tsx "$CLAUDE_PLUGIN_ROOT/scripts/library-fidelity.ts" --program-json … --library-pdd … --curriculum … --common …
   [--built-pdd …] [--app-snapshot …] --out <findings.json> --qa-result <result.yaml>
   --target pdd|apps --run <ws>/<opp>/<run-id>`.
   A program.json from before library 2.3.0 lacks each option's forms; the script fills them from
   `apps/povgrad-library/data` by option key and says so under `enrichment` (with a `version_note`
   when the catalogue is a later library version).
5. **Write** both products to the phase folder (`drive_create_file` for the YAML with
   `localFilePath`; `drive_upload_binary` for the JSON).
6. **On fail**, return each failure with its evidence. A struck or not-used rule in the PDD is an
   ACE drift: file it (CLAUDE.md § File ACE issues) with the evidence quoted; the producer is the
   skill that wrote the artifact. Then run `library-fidelity-eval`.

## MCP Tools Used

- ace-gdrive: `drive_read_file`, `drive_list_folder`, `drive_create_file`, `drive_upload_binary`
- nova: `get_app`, `get_form` (`--target apps`)
- ace-connect: `connect_list_payment_units` (`--target apps`, after Phase 4)
