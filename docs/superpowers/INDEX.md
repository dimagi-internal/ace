# Design specs and plans — index

One row per spec/plan pair (or unpaired doc). Status is read from the code, not
from the doc's own header:

- **live** — still the governing reference: code, skills, tests or CLAUDE.md point at it.
- **shipped** — built; the doc is the design history. Kept in place when live files cite it.
- **abandoned** — not built in this repo, or built and then regressed.
- Docs that are shipped-and-uncited or abandoned live under `archive/`.

When you add a spec or plan, add its row here. When its work ships and nothing
outside `docs/superpowers/` cites it any more, move it to `archive/` and update
the row.

## Current

| Spec / plan | Topic | Status | Evidence |
|---|---|---|---|
| `specs/2026-05-04-shallow-deep-qa-split-design.md` | Shallow vs deep QA split | shipped | `commands/qa-deep.md`, `shallow` mode in `lib/verdict-schema.ts` |
| `specs/2026-05-08-decisions-log-design.md` | Decisions log | shipped | `lib/decisions-schema.ts`, `skills/decisions-render`; current contract `docs/decisions-contract.md` |
| `specs/2026-05-08-qa-eval-migration.md` | QA / Eval two-phase migration | shipped | `*-qa` / `*-eval` pairs, `skills/_qa-decisions.md`, `skills/_eval-decisions.md` |
| `specs/2026-05-10-state-consolidation.md` | Per-run state in `run_state.yaml` | shipped | `lib/run-state-validator.ts` |
| `specs/2026-05-15-focus-group-archetype-redefinition.md` | Focus-group archetype | live | `focus-group` branches across skills/agents |
| `specs/2026-05-27-phase6-learn-deliver-decoupling-design.md` + `plans/…` | Phase 6 Learn/Deliver split | shipped | `journey-learn.yaml` / `journey-deliver.yaml` in `skills/app-test-cases` |
| `specs/2026-05-29-eval-fitness-gap.md` | Eval fitness gap (rubric rationale) | live | cited by ~30 `*-eval` skills and `skills/_eval-template.md` |
| `specs/2026-06-01-ace-iterate-loop-design.md` + `plans/…` | `/ace:iterate` seeded-run loop | live | `commands/iterate.md`; doc records its two pivots |
| `specs/2026-06-25-post-build-hq-settings-automation.md` | HQ settings after build | live | `skills/app-hq-settings` |
| `specs/2026-07-01-agent-operating-model-adoption.md` | ACE as a canopy fleet agent | live | `commands/turn.md`, `config/agent.json`, `config/gating.json`; cited by CLAUDE.md |
| `specs/2026-07-20-demo-workflow-ddd-design.md` + `plans/2026-07-20-ace-demo-workflow-plan-a-denovo.md`, `plans/2026-07-20-ace-demo-workflow-plan-b-clone.md`, `plans/2026-07-20-plan-a-task1-findings.md` | `/ace:demo` | shipped (Plan B live test pending) | `commands/demo.md`, `lib/demo-run-state.ts`, `skills/demo-*` |
| `specs/2026-07-30-avd-session-recording-design.md` + `plans/2026-07-30-avd-session-recording-phase1.md` | Session recording to mp4 | shipped | `mcp/mobile/screen-recorder.ts`, `mcp/mobile/video-spool.ts` |
| `specs/2026-08-12-mobile-mapping-completeness-design.md` + `plans/…` | Device-surface mapping gaps | shipped | `lib/atlas-drift.ts`, `skills/selector-map-heal` |
| `specs/2026-09-05-multi-component-programmes.md` | Multi-component programmes | live | `lib/component-set.ts`, `lib/component-products.ts` |
| `specs/2026-09-15-pre-run-claims-post-run-validation-design.md` + `plans/…` | Pre-run claims / post-run validation | live | `lib/run-claims.ts`, `verify_run_claims` atom |
| `specs/2026-10-04-open-questions-into-decisions-design.md` | Open questions folded into decisions | live | `lib/open-asks.ts`, `docs/decisions-contract.md` |
| `specs/2026-10-06-ocs-coach-design.md` | ACE Coach (OCS) | live | `skills/ocs-coach-setup`, `lib/coach-briefing.ts` |
| `specs/2026-10-09-case-coaching-design.md` | Case states and coaching | live | `lib/coach-briefing.ts` |
| `specs/2026-10-18-optional-labs-e2e-steps.md` + `plans/…` | Optional Labs E2E track | live | `lib/optional-steps.ts`, supply-chain skills; cited by CLAUDE.md |

## Archive (`archive/`)

| Spec / plan | Topic | Status | Evidence |
|---|---|---|---|
| `archive/specs/2026-05-22-fork-decisions-modes-design.md` + `archive/plans/…` | Fork modes `keep-all` / `keep-overrides-only` | shipped | `skills/fork-run`, `ai-default` in `lib/decisions-schema.ts` |
| `archive/specs/2026-05-23-training-deck-spec-system-design.md` + `archive/plans/…` | YAML-spec training decks | shipped | `lib/training-deck-spec.ts`, `skills/training-deck-*` |
| `archive/plans/2026-06-04-phase-runtime-reduction.md` | Phase 3/6 runtime reduction | abandoned | SKILL.md size targets regressed; nothing cites it |
| `archive/specs/2026-06-06-partnership-video-design.md` + `archive/plans/…` | `/ace:partnership-video` | shipped | `commands/partnership-video.md`, `skills/partnership-*` |
| `archive/specs/2026-06-07-video-narrative-workbench-substrate.md` + `archive/plans/2026-06-07-{ace-adopt-narrative-contract,canopy-narrative-substrate,workbench-layout-kit}.md` | Shared narrative / workbench substrate | abandoned here | no generated verdict schema or `WorkbenchLayout` in this repo; DDD continued in the demo spec |
| `archive/specs/2026-06-09-general-video-generator-design.md`, `archive/specs/2026-06-09-general-video-generator-eval-loop-results.md` | General video-spec generator | shipped | `skills/video-spec-generate`, `-qa`, `-eval` |
