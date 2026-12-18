# PovGrad component library (canopy workspace app `povgrad-library`)

Sophie Feintuch's PovGrad option spec library v2 as a **component catalogue**: the 19 components a
graduation program is built from (her 17 PDD modules, named as in her 15 Dec module list, plus Escalation and referral and Learn), grouped in four plain phases (Find and enroll households; Support
households; Track and graduate; Oversee), each with its variants and their typed choices; the reusable
building blocks (forms, Learn lessons, S12 scripts, coaching sessions, instruments, Standards S1–S12,
shared sections H1–H8); and programs saved as configurations of them: Smallholder Seasonal v0.6 and
Kaduna-adjacent v0.4 exactly as imported, and **Smallholder Seasonal v0.7** and **Kaduna-adjacent v0.5**,
the baselines plus Sophie's net changes to 10 Dec 2026. A program page switches components on and off,
picks variants and choices, previews the generated PDD, summary and program.json, downloads them, and,
framed in ace-web's Program design tab, starts an ACE build run with the build input pack.
The app is three **bundle pages** (static files canopy serves in its sandbox; § Screens).
Spec: `docs/superpowers/specs/2026-12-10-povgrad-library-app-and-ace-web-embed.md` § 3.
**Data contract: [`DATA.md`](DATA.md)** (every collection and field, the in-memory shape, the build output); types in `src/types.ts`.

## Layout

| Path | What |
|---|---|
| `src/generator.js` | The one generator: the catalogue → document projection (`pgDocLib`), the PDD, common build document, Learn text, curriculum, summary, `program.json`, `buildInputPack`, start-run payload, program copy, `pgLibrary`. Plain JS; every page and the offline scripts run this same file. |
| `src/types.ts` | The data contract as TypeScript types. |
| `web/src/` | The UI: `main.jsx` (load, route, save), `screens/` (home, builder, preview, library), `ui.jsx` (controls), `markdown.jsx`, `logic.js` (everything testable: choice edits, stats, the start-run payload, split reads, new programs, the saver), `styles.css`, `icons.js` (Lucide paths). |
| `web/vendor/`, `web/fonts/` | Preact 10 (MIT), the Lucide licence (ISC), Work Sans 400–700 woff2 (OFL). Nothing is fetched at runtime. |
| `bundle/` | BUILT: `app.js`, `app.css`, `programs.html`, `program.html`, `library.html`, fonts, `LICENCES.txt`. Never edit; run the build. |
| `dev/` | The dev harness (`index.html` + `canopy-stub.js`, a stand-in `window.canopy` over `data/*.json`) and `screenshots/`. |
| `manifest.json`, `fixtures.json`, `scenarios.json` | BUILT from `scripts/povgrad/manifest-spec.ts` by `scripts/povgrad-build.ts`. |
| `data/*.json` | The catalogue, one file per collection (written by the import). |
| `source/*.txt` | The six source documents as exported from Google Docs. |
| `source/sophie-latest/` | Sophie's changes since the baselines (`deltas-*.json`, reconstructed from her emails, sessions and Drive on 10 Dec 2026), her open questions, her 22 Nov review email and the approved end-of-form lines. |
| `generated/` (git-ignored) | Each program's build input pack, written by `scripts/povgrad-generate.ts`. |

## Import, regenerate, build

```bash
npx tsx scripts/povgrad-import.ts            # source/ -> data/*.json (the catalogue, the latest programs, open questions, import_flags)
npx tsx scripts/povgrad-apply-deltas.ts      # what the latest programs applied, reconstructed and skipped (the import runs it)
npx tsx scripts/povgrad-generate.ts --diff   # every program's pack -> generated/<program>/, and the baselines against the originals
npx tsx scripts/povgrad-build.ts             # web/src + src/generator.js -> bundle/; spec -> manifest.json, fixtures.json, scenarios.json
npx tsx scripts/povgrad-screens.ts           # the screens in headless Chromium at 1440x900 and 1024x768 -> dev/screenshots/
npm test -- test/apps/povgrad-library
```

- **Baselines.** `--diff` converts each original to markdown with the same heading and table rules the
  importer reads it with, then compares. All six documents (both PDDs, the common build document, the
  Learn lesson text and both curricula) come back byte-identical. The import never guesses: where the
  two PDDs word a shared thing differently, the library keeps one wording and the program keeps its own
  (`program_overrides`), and `import_flags` says so.
- **Latest programs** (`scripts/povgrad-apply-deltas.ts`). Each delta lands where it says, marked in the
  documents as `**Changed|Added|Removed since v0.6 [<delta id>]:** <her words>` (struck baseline wording
  `~~…~~` where she replaced or removed it) and recorded in `program_changes`. Library-wide text
  (Standards, shared sections, lessons) becomes a block revision the latest program picks; program text
  becomes a program override; settings become typed choice values. Smallholder v0.7: 59 deltas, 48
  applied, 9 reconstructed, 2 skipped; Kaduna-adjacent v0.5: 39 deltas, 28 applied, 9 reconstructed, 2
  skipped (reasons in `program_changes.reason` and `import_flags`). Reconstructed (status
  `reconstructed — confirm with Sophie`): shared sections H1–H3 and H5–H7 (her 22 Nov library tabs were
  never readable; rebuilt from her email wording), the new H8 (her email item 10, verbatim), and each
  program's approved end-of-form lines (from the 18 Nov approval document).
- **Library rules** (`scripts/povgrad/promote.ts`, run by the import). A program started from scratch has only its
  configuration; lessons, scripts, criteria, section 5, the current wording of Standards, shared sections and variant
  sections, and its curriculum come from `library_rules`, keyed to the variants it uses and its focus (DATA.md § library_rules).
  Built from scratch with v0.7's choices, a program's pack matches v0.7's structure
  (`test/apps/povgrad-library/scratch-parity.test.ts`).
- **Choices.** 87 of the 96 settings are typed (41 single select, 22 yes/no, 17 number, 5 multi select,
  2 money); 9 stay free text, each with its reason (`choices.typing_note`).

## Screens

Connect Web design system (Work Sans; deep purple, indigo, cornflower; message colours; bordered cards, light shadows, no
gradients; Title Case buttons and headers), light and dark: inside canopy it follows canopy's theme (its client sets
`<html class="dark">`), elsewhere the system's. Inside canopy the app draws no top bar of its own (canopy's page tabs are
the navigation). Keyboard reachable throughout, visible focus, WCAG AA text. Internal codes and keys appear only in
detail drawers, labelled Reference.

- **Programs** (`programs.html`): the library at a glance and each program as a card (components on, as a meter by phase;
  open questions; changes since the baseline; last changed), Open Builder / Preview Docs, and **New Program** (from any
  program, copying its records with `planProgramCopy`, or from scratch with the always-on components on). Canopy's
  app API has no batch create (bulk actions refuse `create`), so `runPlan` writes the program record first, then the
  rest six at a time.
- **Readable documents (2.7.0).** The documents of a program made in the builder are written as structured
  markdown (`pgReadable` in `src/generator.js`): section labels ("What it does.", "Form content.") in bold, a run of
  steps as a numbered list, a script read aloud as a quote, a script's Key / Used in / Programs / Status as a list,
  a short title line ("App structure", "Key messages") as a heading, practice answers and open questions as lists.
  Words never change: stripping the markup gives back the same words in the same order (`pgPlainWords`, tested in
  `scratch-parity.test.ts`). The imported originals and Sophie's revisions (v0.7, v0.5) keep their sources' layout
  byte for byte. The Documents view renders every program better: section labels as eyebrows, status tags
  ("[FIXED]") as small badges, "To decide" / "Not set" cells as neutral pills, change marks as a pill with a quiet
  note and an accent bar, struck wording with a Removed pill, numbered steps, prose held to about 72 characters,
  modules separated by rules, and a sticky contents rail whose sections fold open to their subsections. The same
  markdown converts cleanly in ace-web's Google Doc import (Drive's markdown import: headings, lists, quotes,
  tables, bold and code survive; badges are their own words in plain text). 2.7.1: table cells wrap between
  words, never inside one, and a module's Option and ID lines sit together.
- **Info buttons (2.8.0).** A quiet (i) beside every setting, component, way of running and Program Settings field
  opens a short popover (keyboard and screen-reader reachable; Escape closes). It holds only what the library
  already says (`choices.help`, unit, range, default; `components.purpose`/`description`; `variants.when_to_choose`/
  `summary`/`adds`; the Program Settings help), or one line generated from a setting's kind and options; internal
  keys sit under a Reference fold (`logic.js` `choiceInfo`, `componentInfo`, `variantInfo`, `SETTINGS_INFO`). The
  Design | Documents (generated) switch never wraps or shrinks out of the header.
- **Plain-language settings and module names (2.9.0).** Each of the 98 settings explains itself in one or two plain
  sentences: what it controls and why a program designer would change it (`choices.explain`, with `explain_source`
  naming where in the library it comes from: the v0.7 and v0.5 PDDs' Settings rows, their value notes, the variant's
  own sections, the Standards and open questions; written in `scripts/povgrad/choice-explain.ts`, copied by the
  import). The setting's (i) popover leads with it; the allowed values, unit and default follow in one quieter line,
  and the Reference fold also says what it was explained from. A program made in the builder names its modules in its
  documents as the builder does (Sophie's 15 Dec names: Group sessions, Individual coaching, Livelihood check, Outcome
  surveys, Productive asset transfer) in headings, the contents rail, the modules table and module references; the
  imported originals and Sophie's revisions keep their PDDs' names.
- **Simple by default (2.6.0).** The builder opens calm: each component is one compact row (icon, name, a short
  purpose line, a quiet chip naming how it runs, changeable from the chip, and its switch), and its settings, open
  questions, wording to confirm and changes sit behind a small **Adjust settings (optional)** with a count ("12 settings ·
  defaults"). An unset setting reads **Default** in a neutral style, never a warning; the rail keeps four numbers
  (components, forms, Learn lessons, roles) and says "Ready to build. Anything left on default is listed for you to
  confirm." (ACE flags each one as "To decide"; it never fills one in.) Program Settings is one row of four small fields. **Show Details** in the header (or
  `&details=1`) restores the full view described below. Review and Build and the Documents view say what the documents
  are: "Generated from your choices. This is what ACE builds from."
- **Program builder, Show Details** (`program.html?program=<key>&details=1`): phases as sections (a scrolling strip on narrow screens); each
  component a card with its on/off switch (locked when always on, with why), "How it runs" cards with when to choose each,
  and its **Settings** as real controls (select or segmented, chips, number with unit or range, yes/no, money with
  currency, text) whose words are rewritten from the value (`pgFormatValue`). Open questions, wording to confirm and the
  changes since the baseline are small chips at the card's foot that open a drawer. The "Your Program" rail counts
  components, roles, forms, payment units, Learn lessons and undecided items, and holds **Review and Build**.
  **Program Settings** at the top (coach role and savings group names, the focus, the coaching curriculum), **Graduation
  Criteria** in the graduation card (which apply, required, thresholds) and **Program Specifics** (design doc section 5)
  at the foot write the program record and its own criteria and specifics rows.
  An editor's edit saves itself (`update_program_components`, debounced per component, a saved indicator, an error toast);
  a viewer can explore without saving.
- **Framed by ace-web** (`canopy.host.available`; ace-web passes `linked=<the opp's program>`): the app moves
  between its pages itself, without reloading the frame. Each program card offers **Use This Program**, and a program
  just made offers **Use It for This Opportunity**: both emit the `link-program` host event (key, name, version), and
  ace-web links the opp and names the program. A program the opp does not build says so, with **Use This Program
  Instead**. ace-web frames `programs` with `pick=1` to choose a program (no program yet, or Change program).
- **Preview / Build** (`program.html?view=preview&doc=…`): the one-page summary, design doc, common build doc, Learn,
  curriculum and program.json, typeset with a contents rail; Download This Document in the toolbar, and the zipped build pack as
  the page's build action (`canopy.download`). Review and Build says what is still to decide (settings left open, by component; open
  questions; wording to confirm); a program made in the builder prints an open setting as "To decide". Framed by ace-web (`canopy.host.available`), **Start Build Run** is the primary action and emits
  `start-run`; on canopy the primary action is **Download Build Pack** and a quiet "How builds start" says runs start
  from the opportunity's Program Design tab in ace-web (`logic.js` `buildActions`).
- **Library** (`library.html`): building blocks searchable and filterable by type and status, with where-used and a
  detail drawer (body rendered, revisions, source); editors edit a block's text in place (`update_blocks`). Also the
  component catalogue and the open questions.

Data: each page reads every collection through `app.query` (`logic.js` `loadRecords`): a full 2,000-row page is split by
`program` (program records) or `type` (blocks), else read from both ends, and an overflow is an error, never a silent cut.

**Dev harness.** `npx tsx scripts/povgrad-screens.ts --serve` (or any static server over `apps/povgrad-library/`), then
`dev/index.html?page=programs|program|library` with `&program=<key>`, `&view=preview&doc=pdd`, `&role=viewer`, `&host=1`
(framed: emits recorded), `&scratch=1` (adds "Scratch demo", a program just made from scratch), `&pagesize=N` (exercise split reads), `&fail=act` (error toasts), `&theme=dark` (canopy's dark theme), `&standalone=1` (outside canopy: the app's own top bar). Calls land on `window.__canopyCalls`.

## Install on canopy (a workspace admin)

1. Validate against canopy-web's own validator (optional; the tests check the same limits):

   ```bash
   npx tsx scripts/povgrad-build.ts --install /tmp/povgrad-install.json   # also writes /tmp/povgrad-install.files.json
   uv run --project <canopy-web> --directory <canopy-web> python <ace>/scripts/povgrad/validate_manifest.py /tmp/povgrad-install.json /tmp/povgrad-install.files.json
   ```

2. Install: `install_workspace_app(workspace="connect", manifest=<the contents of /tmp/povgrad-install.json>,
   files=<the contents of /tmp/povgrad-install.files.json>)` (the bundle, ~320 kB), or publish it as a new version
   (`publish_workspace_app_version`, with the same `files`). Over an installed 1.x, 2.x replaces every collection, so
   load the records into a fresh install. It starts enabled, not public. Grant
   `editor` to library editors beyond workspace editors.
3. Load the records: `CANOPY_TOKEN=<an editor's PAT> npx tsx scripts/povgrad-load.ts --workspace connect --apply`
   (about 1,050 records, one `create_<collection>` action each; a dry run without `--apply` prints the counts).
   Over a live app whose programs must stay as they are, `scripts/povgrad-sync-library.ts` instead updates and creates
   only the library's records (by key) and never touches a program's own records.
   One record by hand is `act_workspace_app(workspace="connect", key="povgrad-library", action="create_<collection>", input={...})`.
   `bulk_act_workspace_app` cannot load them: canopy's bulk runs only update/delete actions over existing records;
   use it afterwards for mass changes (for example an update over many `import_flags`).
4. A new library version: change `src/` or the spec, rebuild, bump `APP_VERSION` in
   `scripts/povgrad-build.ts`, and publish with `publish_workspace_app_version`.

## What it needs from canopy

- Workspace apps with bundle pages (`kind: "bundle"`), `app.query` / `app.act`, `canopy.download`, `canopy.page.setParams`.
- **Host events** (spec §§ 1–2, being added to canopy-web in parallel): the manifest declares
  `host_events: [{name: "start-run", …}]` and the program page calls
  `canopy.host.emit("start-run", payload)` only when `canopy.host.available` is true. Until canopy-web
  ships it, its validator drops the `host_events` key silently and the button explains that runs start
  from the opportunity's Program design tab in ace-web.
- The `/embed/app` frame and a registered ace-web host site, for the button to reach ace-web.
