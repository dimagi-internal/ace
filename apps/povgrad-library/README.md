# PovGrad component library (canopy workspace app `povgrad-library`)

Sophie Feintuch's PovGrad option spec library v2 as a **component catalogue**: the 17 components a
graduation program is built from, grouped in four plain phases (Find and enroll households; Support
households; Track and graduate; Oversee), each with its variants and their typed choices; the reusable
building blocks (forms, Learn lessons, S12 scripts, coaching sessions, instruments, Standards S1–S12,
shared sections H1–H8); and programs saved as configurations of them: Smallholder Seasonal v0.6 and
Kaduna-adjacent v0.4 exactly as imported, and **Smallholder Seasonal v0.7** and **Kaduna-adjacent v0.5**,
the baselines plus Sophie's net changes to 10 Dec 2026. A program page switches components on and off,
picks variants and choices, previews the generated PDD, summary and program.json, downloads them, and,
framed in ace-web's Program design tab, starts an ACE build run with the build input pack.
Spec: `docs/superpowers/specs/2026-12-10-povgrad-library-app-and-ace-web-embed.md` § 3.
**Data contract: [`DATA.md`](DATA.md)** (every collection and field, the in-memory shape, the build output); types in `src/types.ts`.

## Layout

| Path | What |
|---|---|
| `src/generator.js` | The one generator: the catalogue → document projection (`pgDocLib`), the PDD, common build document, Learn text, curriculum, summary, `program.json`, `buildInputPack`, start-run payload, program copy, `pgLibrary`. Plain JS; every page and the offline scripts run this same file. |
| `src/types.ts` | The data contract as TypeScript types. |
| `src/ui.jsx`, `src/pages/*.jsx` | Shared page helpers and the three pages (library, programs, program). |
| `pages/*.jsx` | BUILT: `generator.js` + `ui.jsx` + the page. Never edit; run the build. |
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
npx tsx scripts/povgrad-build.ts             # src + spec -> pages/*.jsx, manifest.json, fixtures.json, scenarios.json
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
- **Choices.** 87 of the 96 settings are typed (41 single select, 22 yes/no, 17 number, 5 multi select,
  2 money); 9 stay free text, each with its reason (`choices.typing_note`).

## Install on canopy (a workspace admin)

1. Validate against canopy-web's own validator (optional; the tests check the same limits):

   ```bash
   npx tsx scripts/povgrad-build.ts --install /tmp/povgrad-install.json
   uv run --project <canopy-web> --directory <canopy-web> python scripts/povgrad/validate_manifest.py /tmp/povgrad-install.json
   ```

2. Install: `install_workspace_app(workspace="connect", manifest=<the contents of /tmp/povgrad-install.json>)`,
   or, over an installed 1.x, publish it as a new version (`publish_workspace_app_version`): 2.0.0 replaces
   every collection, so load the records into a fresh install. It starts enabled, not public. Grant
   `editor` to library editors beyond workspace editors.
3. Load the records: `CANOPY_TOKEN=<an editor's PAT> npx tsx scripts/povgrad-load.ts --workspace connect --apply`
   (881 records, one `create_<collection>` action each; a dry run without `--apply` prints the counts).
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
