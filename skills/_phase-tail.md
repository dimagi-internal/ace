# Phase-agent boilerplate — folder, write-back, self-check, output previews

The steps every `/ace:run` phase agent (`agents/<phase>.md`) shares, written once. A phase
agent links the section it uses and states only its **arguments** — its phase key, folder,
manifest key and anything phase-specific. Where an agent's own text adds to a section below,
the agent's text wins for that phase; it never replaces the shared rule.

The arguments come from `lib/artifact-manifest.ts` `PHASE_DEFS` (`key` / `agentName` /
`folder`) — never retype a folder name from memory:

| Phase agent | `phases.<phase>` key | Folder | `verify_phase_artifacts` key |
|---|---|---|---|
| `idea-to-design` | `idea-to-design` | `1-design` | `design` |
| `scenarios-and-acceptance` | `scenarios-and-acceptance` | `2-scenarios` | `scenarios-and-acceptance` |
| `commcare-setup` | `commcare-setup` | `3-commcare` | `commcare` |
| `connect-setup` | `connect-setup` | `4-connect` | `connect` |
| `ocs-setup` | `ocs-setup` | `5-ocs` | `ocs` |
| `qa-and-training` | `qa-and-training` | `6-qa-and-training` | `qa-and-training` |
| `synthetic-data-and-workflows` | `synthetic-data-and-workflows` | `7-synthetic` | `synthetic-data-and-workflows` |
| `solicitation-management` | `solicitation-management` | `8-solicitation-management` | `solicitation-management` |
| `execution-manager` | `execution-management` | `9-execution-manager` | `execution-management` |
| `closeout` | `closeout` | `10-closeout` | `closeout` |

## Phase folder (Step 0 — do this FIRST)

Resolve-or-create the phase's artifact subfolder before any producer skill runs
(`docs/orchestrator-reference.md § Per-Phase Folder Lifecycle` → Phase-agent defensive folder
contract):

```
drive_create_folder({name: '<folder>', parentFolderId: <run-folder id>, findOrCreate: true})
```

It is idempotent — it returns the existing folder id on a re-run. **Every artifact the phase
produces** (producer outputs, their QA + eval verdicts, the phase summary) writes into THIS
folder id. Pass it to the producer skills as their artifact parent; never hand them the
run-folder id as the write parent. A producer handed the run-folder id lands every file flat
at the run root, which fails the boundary's `verify_phase_artifacts` (it walks `<folder>/`)
and forces the orchestrator to relocate the files post-hoc (jjackson/ace#623, #791).

Only run-level files stay at the run-folder root: `decisions.yaml` and its rendered
`decisions.gdoc`, plus the orchestrator's `run_state.yaml`, `inputs-manifest.yaml` and
`README.md`.

## Write-back (Completion)

1. **Write each external identifier the moment its create call returns — never batch it into
   the final block** (ace#2412). A phase killed before its completion step otherwise leaves
   `products: null` while the external object (opportunity, chatbot, app, solicitation)
   already exists, and the resume path re-mints it. `verify_phase_products` validates an
   in-flight phase for shape only (`mode: fragment`), so the incremental write passes the
   fence. Rationale: `docs/orchestrator-reference.md § Write an EXTERNAL identifier in the step
   that mints it`.
2. Write the phase summary to `<folder>/<phase-agent>_summary.md` (parent = the Phase folder
   id).
3. Write the `phases.<phase>` block per `docs/orchestrator-reference.md § Phase Write-Back
   Contract` with `update_yaml_file`. Required top-level keys on the patch: `phases`,
   `last_actor`, `last_actor_at`. The status enum is closed (`lib/run-state-validator.ts`):
   `done` is canonical — `complete` is a tolerated legacy synonym (ace#992) — and `done` is a
   rail: `update_yaml_file` refuses it while manifest-required artifacts are absent
   (`PHASE_ARTIFACTS_INCOMPLETE`). `partial` is the honest alternative.

## Self-check (fail loud before returning)

Before returning, call `verify_phase_artifacts(runFolderId, phase='<manifest key>')` and
confirm `ok: true`. If anything is missing, either a write landed outside the phase folder
(the Phase folder id was not passed) or a step never wrote its artifact — STOP and fail loud
with the missing-artifact list; do NOT report the phase complete (jjackson/ace#635). The
boundary fence runs the same call, so this costs one call and saves a re-dispatch.

## Output previews (best effort — after the write-back, before you return)

Every output the phase built must end up either a doc ace-web can draw or with one or more
good screenshots (ace-web repo: `docs/specs/2026-09-29-output-previews-design.md`, addendum).
**After** the `phases.<phase>` write-back — ace-web reads the phase's outputs from
`run_state.yaml` — invoke `Skill(output-preview-capture)` with `opp`, `run_id`,
`captured_phase: <phase>` and the phase filter `<phase>`, plus whatever the agent's own text
says to expect. It photographs what ace-web's gap list still shows for the phase, looks at
every frame, and files the good ones under the phase's `previews/` folder. It **never fails or
blocks the phase**: whatever it returns, put its one line — `previews: N captured, M gaps left
(<why>)` — in the phase summary (update `<phase-agent>_summary.md` if it is already written)
and in the text you return.
