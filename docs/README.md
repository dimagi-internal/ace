# docs/

Reference material for people and agents working ON ACE. Runtime procedure lives
in `agents/`, `skills/` and `commands/`; per-integration mechanics live in
`playbook/integrations/`. Nothing here is read by a run unless a skill links it.

| Path | What it is |
|---|---|
| `atom-schemas.md` | Generated catalog of every MCP atom and its Zod schema — grep here, never paraphrase. Regenerate with `npx tsx scripts/dump-atom-schemas.ts`. |
| `phase-products-schema.json` | Generated JSON schema for `run_state.yaml` phase products (`scripts/dump-phase-products-schema.ts`). |
| `decisions-contract.md` | The `decisions.yaml` review contract (current schema). |
| `agent-history.md` | Why agents and artifacts are named and placed as they are: renames, pivots, moves. |
| `eval-calibration-learnings.md` | Patterns from calibrating the `-eval` rubrics. |
| `learnings/` | Dated, durable cross-session learnings (one incident or fact per file). |
| `superpowers/` | Design specs and implementation plans; start at `superpowers/INDEX.md` for what is live, shipped or archived. |
| `issues/` | Upstream issue drafts ACE still cites. |
| `examples/` | Example PDDs and stress-test observations. |
| `connect-interviews/` | The Connect interview pipeline: checklist schema, probe reports, the v1 dry run. |
| `mobile-atlas/` | Per-APK-version screen atlases of the CommCare app, plus UI-dump evidence. |
| `mobile-calibration/` | Per-APK-version selector-map calibration records. |
| `generated/` | Not checked in: `/ace:docs` writes `generated/playbook.md` on demand. |
