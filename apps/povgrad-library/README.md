# PovGrad content library (canopy workspace app `povgrad-library`)

Sophie Feintuch's PovGrad option spec library v2 as a canopy workspace app: the modules and
options a graduation program is built from, their settings, the Standards (S1–S12), the shared
sections (H1–H7), the S12 scripts, the Learn lessons, and the programs made from them
(Smallholder Seasonal v0.6 and Kaduna-adjacent v0.4 to start). A program page chooses an option
per module, edits its settings, previews the generated PDD and a one-page summary, downloads them,
and, framed in ace-web's Program design tab, starts an ACE build run.
Spec: `docs/superpowers/specs/2026-12-10-povgrad-library-app-and-ace-web-embed.md` § 3.

## Layout

| Path | What |
|---|---|
| `src/generator.js` | The one generator: PDD, common build document, Learn lesson text, curriculum, summary, start-run payload, program copy. Plain JS; every page and the offline scripts run this same file. |
| `src/ui.jsx`, `src/pages/*.jsx` | Shared page helpers (markdown preview, tabs, edit-in-place) and the three pages. |
| `pages/*.jsx` | BUILT: `generator.js` + `ui.jsx` + the page. Never edit; run the build. |
| `manifest.json`, `fixtures.json`, `scenarios.json` | BUILT from `scripts/povgrad/manifest-spec.ts` by `scripts/povgrad-build.ts`. |
| `data/*.json` | The imported records, one file per collection. |
| `source/*.txt` | The six source documents as exported from Google Docs (the import's input). |

References between records are natural keys in text fields (`program.key`, `module.code`,
`option.option_id`, `setting_def.key`), not `ref` fields, so the records load into any workspace
in any order and the generator reads the same keys offline.

## Import, regenerate, build

```bash
npx tsx scripts/povgrad-import.ts            # source/*.txt -> data/*.json (+ data/import_flags.json)
npx tsx scripts/povgrad-generate.ts --diff   # data -> generated/*.md, and the diff against the originals
npx tsx scripts/povgrad-build.ts             # src + spec -> pages/*.jsx, manifest.json, fixtures.json, scenarios.json
npm test -- test/apps/povgrad-library
```

`--diff` converts each original to markdown with the same heading and table rules the importer
reads it with, then compares. Today all six documents (both PDDs, the common build document, the
Learn lesson text and both curricula) come back byte-identical. The import never guesses: where the
two PDDs word a shared thing differently, the library keeps one wording and the program keeps its
own (`program_texts`), and `import_flags` says so; the app's Library page lists the flags.

## Install on canopy (a workspace admin)

1. Validate against canopy-web's own validator (optional; the tests check the same limits):

   ```bash
   npx tsx scripts/povgrad-build.ts --install /tmp/povgrad-install.json
   uv run --project <canopy-web> --directory <canopy-web> python scripts/povgrad/validate_manifest.py /tmp/povgrad-install.json
   ```

2. Install: `install_workspace_app(workspace="connect", manifest=<the contents of /tmp/povgrad-install.json>)`.
   It starts enabled, not public. Grant `editor` to library editors beyond workspace editors.
3. Load the records: `CANOPY_TOKEN=<an editor's PAT> npx tsx scripts/povgrad-load.ts --workspace connect --apply`
   (630 records, one `create_<collection>` action each; a dry run without `--apply` prints the counts).
   One record by hand is `act_workspace_app(workspace="connect", key="povgrad-library", action="create_<collection>", input={...})`.
   `bulk_act_workspace_app` cannot load them: canopy's bulk runs only update/delete actions over existing records;
   use it afterwards for mass changes (for example an update over many `import_flags`).
4. A new library version: change `src/` or the spec, rebuild, bump `APP_VERSION` in
   `scripts/povgrad-build.ts`, and publish with `publish_workspace_app_version`.

## What it needs from canopy

- Workspace apps with JSX member pages, `app.query` / `app.act`, `canopy.download` (Download buttons).
- **Host events** (spec §§ 1–2, being added to canopy-web in parallel): the manifest declares
  `host_events: [{name: "start-run", …}]` and the program page calls
  `canopy.host.emit("start-run", payload)` only when `canopy.host.available` is true. Until canopy-web
  ships it, its validator drops the `host_events` key silently and the button explains that runs start
  from the opportunity's Program design tab in ace-web.
- The `/embed/app` frame and a registered ace-web host site, for the button to reach ace-web.
