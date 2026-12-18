# PovGrad component library: data contract

The app's data is a **component catalogue**: plain phases, the components a graduation program is
built from, each component's variants and their typed choices, the reusable building blocks
(forms, Learn lessons, scripts, coaching sessions, instruments, Standards, shared sections), and
programs saved as configurations of them. Sophie Feintuch's documents (PDD, common build document,
Learn lesson text, curriculum) are generated from it, byte for byte for the imported baselines.

- Records: one collection each, declared in `scripts/povgrad/manifest-spec.ts`; the data in
  `data/<collection>.json` (written by `scripts/povgrad-import.ts`; never edit by hand).
- Types: `src/types.ts` (records, the in-memory `Library`, `ProgramJson`, `InputPack`).
- Code: `src/generator.js` (plain JS, shared by every page and the offline scripts).
- Keys: every reference is a natural key in a text field (`component.key`, `variant.key`,
  `choice.key`, `block.key`, `program.key`), never a record id, so records load into any workspace
  in any order. JSON fields arrive parsed from `app.query`; `pgJson(v, fallback)` accepts strings too.
- Limits (canopy-web `apps/workspace_apps/manifest.py`): 17 of 24 collections, at most 20 of 60
  fields in one, longtext ≤ 50,000 characters, json ≤ 256 KB, one query ≤ 2,000 rows, equality-only
  filters. Every collection fits one query (the largest, `library_rules`, has about 170 rows; it and `blocks` are read split by kind and type).

## The library (shared by every program)

### `phases` (4)
| Field | Type | Meaning |
|---|---|---|
| key | text | `find`, `support`, `track`, `oversee` |
| name | text | "Find and enroll households", "Support households", "Track and graduate", "Oversee" |
| description | longtext | One plain sentence or two |
| order, icon | number, text | Display order; icon key |

### `components` (19: Sophie's modules b01–b17, plus two of her 15 Dec list with no PDD module)
| Field | Type | Meaning |
|---|---|---|
| key | text | e.g. `household-id` (the prefix of its variants' keys); never changes |
| code | text | `b01` … `b17` (the PDD's module order); empty = no module of its own in the PDD (`escalation`, `learn`) |
| name | text | The name in Sophie's 15 Dec module list: "Household identification", "Group sessions" (was Training and coaching sessions), "Individual coaching" (Coaching), "Livelihood check" (Progress monitoring), "Outcome surveys" (Outcome measurement), "Productive asset transfer" (Asset transfer) |
| pdd_name | text | The module's name in the PDD (the imported name; the documents keep printing it) |
| phase, order | text, number | Its phase key; order within the phase |
| library_order | number | Order in the PDD module table (1–17) |
| icon | text | Icon key (lucide-style names) |
| purpose | text | One line |
| description | longtext | 2–3 plain sentences written from the PDDs' "What it does" texts |
| required | bool | `true` = cannot be switched off (community entry; outcome measurement) |
| required_basis | longtext | Why: a quote, or "Unclear: … to confirm" |
| required_confirmed | bool | `false` = the on/off answer is still to confirm with Sophie (13 of 17; each has an import flag) |
| intro | longtext | The module's intro in the PDD (`{{tokens}}`) |

Her list's other new modules: **Escalation and referral** (always on; covered by shared section H7 in every visit form and the lesson "When something is wrong") and **Learn** (always on; Standard S11 and the Learn lessons). **Market assessment** is left out: the library says a program's market assessment is done off-platform and specifies none (the walk adds local detail; the costed menu's Market check prices packages).

### `variants` (24: Sophie's 22 options, plus one each for Escalation and referral and Learn)
| Field | Type | Meaning |
|---|---|---|
| key | text | The option ID, e.g. `household-id.registry` |
| component | text | Component key |
| name, order | text, number | |
| when_to_choose | text | One line: when a program picks this variant |
| summary | text | "What it does", first sentence |
| adds | json | `{forms: [names], roles: [who works it], payments: [first sentence of "Payment and verification"], lessons: [lesson ids]}` |
| sections | json | The PDD option sections in order: `{key, label, text}`, or `{key, label, block}` where the section is a form building block. `{{settings:N}}` in a text marks where choices table N is printed |
| id_note, not_used_label | text | Words after the ID; name in an "Options not used" list |
| status | text | `specified`, or `named only (no PDD specifies it)` (in-app observation) |

### `choices` (98: Sophie's 96 settings, typed, plus 2 added after the baseline)
| Field | Type | Meaning |
|---|---|---|
| key | text | `<variant>#<table>/<slug>`, e.g. `savings.vsla#0/group-size` |
| variant, table, order | text, number, number | Its variant; which choices table of the variant; order in it |
| label | text | Plain label (the PDD's "Setting" column) |
| kind | enum | `single_select`, `multi_select`, `number`, `yes_no`, `text`, `money` |
| options | json | `[{value, label}]` for the select kinds; `[{value: true, label}, {value: false, label}]` for yes_no |
| unit, min, max, range | text, number, number, bool | Number kinds; `range` = the value is `{min, max}` |
| currency | text | Money kind (`NGN`, or "" when no program states one) |
| default | json | Always `null`: the library states no defaults |
| help | longtext | "Allowed values: …" (the popover's quieter line) |
| allowed_values | longtext | The library's own words (the PDD prints them) |
| typing_note | longtext | Why a `text` choice is free text |
| only_if_set | bool | Printed in a program's PDD only where the program sets it (the 2 HDDS local-food choices added in the 23 Nov builds) |
| explain | longtext | One or two plain sentences: what the setting controls and why a program designer would change it, written from the library's own words (`scripts/povgrad/choice-explain.ts`). The (i) popover leads with it |
| explain_source | text | Where `explain` comes from, e.g. `PDD v0.7 §3.8 Settings row; Savings group, Gates` |

Typing of the 96: single_select 41, yes_no 22, number 17, multi_select 5, money 2, **text 9 (90.6% typed)**.
The 9 left as text: the failed-door rate and cap (two values, both placeholders), the savings group's
name (free text), a program's extra survey questions (free description), the criteria and thresholds
settings of both graduation variants (the criteria are their own records), the register's name and its
field mapping (registry import).

### `blocks` (150: the reusable content library)
| Field | Type | Meaning |
|---|---|---|
| key | text | `<type>.<name>`; `@<program>` for a program's own copy (`script.grad_criteria_sh@smallholder-seasonal`); `@<date>[-<program>]` for a revision (`shared.H1@2026-12-10`) |
| type | enum | `standard` (S1–S12), `shared_section` (H1–H8), `form` (22), `script` (S12 scripts), `lesson` (Learn), `coaching_session`, `curriculum_intro`, `instrument` (PPI, FIES, HDDS, Washington Group). An instrument's `meta.source_file` (`{drive_file_id, name, mime_type, published_by}`, from `scripts/povgrad/catalogue-meta.ts` INSTRUMENTS) is the published file it is digitised from (the PPI: the Nigeria 2018 workbook in Sophie's Drive folder) |
| title, summary | text, longtext | Title; one line |
| body | longtext | Markdown with `{{tokens}}` (`{{short}}`, `{{program}}`, …), filled per program |
| used_by | json | Component and variant keys that use it (`[]` = every program, e.g. "Always" lessons) |
| program | text | "" = the library's; a program key = that program's own text |
| revision_of | text | "" = a baseline block; else the block it revises. A program picks a revision through `programs.block_revisions`; without one it reads the baseline block |
| status | text | `baseline`, `revised` (from Sophie's own words), or `reconstructed — confirm with Sophie` |
| source, order | longtext, number | Where it came from; order within its type |
| meta | json | By type: standard `{code, title, locked, decided}`; shared_section `{code, title, included_in, settings_text, ace_items}`; script `{script_key, programs}`; lesson `{lesson_id, role, role_label, tags, preface}`; coaching_session/curriculum_intro `{curriculum, kind, number}`; form `{variant, section}` |

### `doc_texts` (21)
The documents' own wording (title, header paragraphs, section intros, platform facts): `key, title, text`.
A program overrides one with a `program_overrides` row of the same key.

### `open_questions` (24; Sophie's Q1–Q24 as of 10 Dec)
`key` (Q1…), `title`, `group` (blocking / owed texts / loose ends), `body` (markdown), `order`,
`components`, `blocks`, `programs` (json key lists), `status` (`open` | `settled`), `source`.

### `library_rules` (about 170: what a program started from scratch gets)
Written by the import (`scripts/povgrad/promote.ts`) from the latest programs' own rows; applied by the generator (`pgResolve`)
to a program that is not an imported original and has no rows of its own in that collection.
`key, kind, when (json variant keys; [] = always), match (any|all), focus, order, role, target, label, text, extra (json), status, source`.

| kind | What it gives a program | Keyed to |
|---|---|---|
| `lesson` | A Learn lesson row (title, lesson id, "included because"), in one order per role both programs agree on | the variants named in "included because" (or always) |
| `script_use` | A PDD section 2 row; `extra.used_in` with `{{sec:<component>}}` section numbers computed from the program's own modules; `extra.text_order` = its place in 2.1 | the variant of the form it is used in; the focus |
| `criterion` | A graduation criterion (`extra`: evidence, required, alone_only) | the graduation variant |
| `specific` | A PDD section 5 item; `{{coach}}`, `{{group}}`, `{{curriculum_title}}` come from the program | the focus |
| `wording` | A variant section's or document text's wording (`target` = a `program_overrides` key) | the variant; the focus where the programs differ |
| `block` | The current revision of a Standard, shared section or lesson (`target` family → `text` revision) | the focus where the programs differ (S11; enum.checked-paid) |
| `intro`, `table_label` | A module intro, the module-table wording | the variant (and household-id variant) |
| `curriculum` | The curriculum and its title | group session or home visit; the focus |
| `family` | Whose scripts a focus reads (`extra.programs`, newest first) | the focus |

The **focus** is the walk's `community-entry.walk#0/focus` choice: farming reads Smallholder Seasonal's wording where the two
latest programs differ, trades and services Kaduna-adjacent's. Sophie's 10 Dec changes become the library's current wording,
reworded from "since v0.6" to "in Sophie's 10 Dec changes, not yet confirmed by her" (status `Sophie's 10 Dec change — not yet
confirmed by her`). Generated, not ruled: PDD header lines 1, 3 and 5 (no "Replaces" or prior build), the instructions'
comparison paragraph (only when the program replaces a build), the Learn intro's role sentence, section 4.3 (only with a prior
version), the Roles row of the common build document, and each role's first lesson ("The program and your role").

### `import_flags`
What the import could not settle without guessing: `source, location, issue, text, status`.

## Programs (saved configurations)

### `programs` (4, plus any made in the app)
| key | name | version | based_on | status |
|---|---|---|---|---|
| `smallholder-seasonal` | Smallholder Seasonal | v0.6 | | published (baseline, as imported) |
| `kaduna-adjacent` | Kaduna-adjacent | v0.4 | | published (baseline, as imported) |
| `smallholder-seasonal-v07` | Smallholder Seasonal | v0.7 | smallholder-seasonal | draft (latest) |
| `kaduna-adjacent-v05` | Kaduna-adjacent | v0.5 | kaduna-adjacent | draft (latest) |

Fields: the PDD header's (`name, display_name, short_name, version, generated, replaces, prior_version,
prior_apps, coach_display_name, group_display_name, curriculum_title`), `status`, `published`,
`curriculum` (whose curriculum sessions it uses), `copied_from` (scripts resolve along this chain),
`based_on`, `block_revisions` (json `{block key: revision key}`), `summary`, `notes`. The builder's Program Settings write
`coach_display_name`, `group_display_name` and `curriculum` / `curriculum_title` (`''` = follow the focus, `none` = no curriculum).

### `program_components` (one per program and component: 68)
`program, component, enabled (bool), variant, values, table_label, intro, note`.
`values` is json `{choice key: {value, text}}`: `value` is typed by the choice's kind (string for
single_select, string[] for multi_select, boolean for yes_no, number or `{min, max}` for number,
`{amount, currency}` for money, string for text; `null` where the words could not be read as a typed
value), and `text` is what the PDD prints. A UI that sets a typed value should set `text` to
`pgFormatValue(choice, value)`; editing the words alone keeps `value`. A component switched off keeps
its `variant` so it can be switched back on.

### `program_overrides`
A program's own wording: `program, key, text, source`. Keys: a `doc_texts` key; `option:<variant>:<section key>`;
`option:<variant>:__segments` (the whole section list, where a program lays an option out differently);
`scripts.order` (a JSON list of script keys for PDD section 2.1).

### `criteria`, `script_uses`, `program_lessons`, `specifics`
A program's graduation criteria (`number, criterion, question, evidence, required, alone_only`), PDD
section 2 status rows, PDD section 4 lesson lists, PDD section 5 rows. One set per program; a program with none reads
`library_rules`. The builder writes a program's own criteria (which apply, required, a threshold in place of a
`{criterion …}` word) and section 5 items when an editor changes them, all at once (`planRowReplace`).

### `program_changes` (98)
How each of Sophie's net changes since the baseline landed in a latest program:
`program, delta_id, order, doc, target, change (replace|add|remove), before, after, source, live_status,
note, result (applied|reconstructed|skipped), applied_as, location, reason`. In the generated documents each
change is marked `**Changed|Added|Removed since v0.6 [<delta_id>]:**` (struck baseline wording `~~…~~`
where she replaced or removed it), so "what changed since v0.6" is both a list and visible in place.

## In memory: `pgLibrary(records)`

The pages load the library collections through their page sources and a program's collections with
`app.query(<collection>, {where: {program}})`, then:

```js
const lib = pgLibrary(records)   // records: {phases, components, variants, choices, blocks, programs, open_questions, program_components, …}
lib.phases[i].components          // component keys, in order
lib.components[i].variants        // variant keys
lib.variants[i].choices           // choice keys (sections and adds parsed)
lib.programs[i].components[componentKey]  // its ProgramComponent, values parsed
lib.byKey.components['savings']   // and byKey.phases / variants / choices / blocks / programs / openQuestions
```

`src/types.ts` `Library` is the exact shape. ("`loadLibrary()`" in a UI = query the collections, then `pgLibrary`.)

## Build output: `buildInputPack(records, programKey, {libraryVersion})`

Deterministic (no clock, no network, no model). Struck wording (`~~…~~`, a change that removed it) is printed as
`[Removed: ~~…~~]` in every document, so a plain-text read (which drops strikethrough) cannot take it for a live rule. `records` is the catalogue (all collections, or the
library ones plus that program's). Returns `InputPack`:

| Field | What |
|---|---|
| program_summary | One plain page: components on per phase, the graduation rule and criteria, what is still to decide, and (latest programs) the count of changes since the baseline |
| pdd | Sophie's PDD skeleton, with the program's choices, wording and changes |
| common | The common build document, with the program's block revisions (latest: revised S5/S11/S12/H4, reconstructed H1–H3/H5–H7 and the new H8) |
| learn | The Learn lesson text, with the program's lesson revisions |
| curriculum | The program's curriculum (its `curriculum` program's sessions) |
| program_json | `ProgramJson` (`source: povgrad-library`): program meta, every component (enabled, variant with what it adds: forms, roles, payments, lessons; the options not used; typed choice values with their words), every block key the documents use, criteria, changes, undecided items, and (2.3.0) the Learn lessons per role in order, the curriculum's sessions, the Standards (locked or not), the shared sections, and each `{brace word}` with the record that supplies it (`null` = none: flag it, never fill it), and (2.5.0) `source_files`: the published file behind each instrument the program uses. ACE's `library-fidelity-qa` checks a build against it |
| undecided | Open questions that concern the program, reconstructed blocks it uses, placeholder values, section 5 placeholders, changes not applied |
| documents | `[{kind, title, markdown}]` for kinds `pdd`, `common`, `summary`, `learn`, `curriculum`, `program-json` (the JSON text): the `start-run` payload's documents. The payload also carries `source_files` (`[{block, title, drive_file_id, name}]`); ace-web copies each file from the library's Drive folder into the opp's `inputs/` under its own name, where ACE's build checks a `[FIXED]` instrument against it (pdd-to-deliver-app Step 4k halts without it) |

Other entry points: `generatePdd / generateCommon / generateLearn / generateCurriculum / generateSummary
(records, programKey)`, `buildProgramJson`, `buildStartRunPayload(records, programKey, {programId, libraryVersion})`,
`planProgramCopy(records, fromKey, {key})` (records to create for a copy; the new program record should
carry `copied_from`, `based_on`, `curriculum`, `block_revisions` from the source), `pgDocLib(records, programKey)`
(the document-shaped projection every generator runs on).
