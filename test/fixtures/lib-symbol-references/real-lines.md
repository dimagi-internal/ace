<!-- docs/orchestrator/resume-checks.md line 13, origin/main 3950315 -->
`lib/phase-inputs.ts`. Do **not** call `artifactsConsumedBy(<phase>)`:
<!-- skills/app-screenshot-capture/SKILL.md line 633, origin/main 3950315 -->
`perRunTestUserEnabled()` (`lib/per-run-test-user.ts`; env var
<!-- skills/_phase-tail.md line 8, origin/main 3950315 -->
The arguments come from `lib/artifact-manifest.ts` `PHASE_DEFS` (`key` / `agentName` /
<!-- skills/_qa-decisions.md line 177, origin/main 3950315 -->
The cross-cutting `verdict-yaml-qa` skill structurally checks any `<producer>-eval_verdict.yaml` written by any `-eval` skill. 7 static checks: YAML parses, schema validates against `lib/verdict-schema.ts § VerdictSchema`, dimension weights sum to 1.0, `overall_score` ≈ weighted mean (with `overall_score_pre_cap` honored when an inflation cap was applied), verdict tier matches score range, `live_state_verified: false` caps at `partial` / 8.5, gate disposition consistent with score-vs-threshold.
<!-- skills/app-screenshot-capture/SKILL.md line 25, origin/main 3950315 -->
| `organization_slug` | the org for EVERY Connect call in this skill. On a PM→NM run the opportunity is HELD by the NM org, but the PM org's URL serves every surface this skill reads (invite read-back, dashboard, learn/deliver progress); live matrix in `playbook/integrations/connect-api.md § PM→NM org-URL matrix`. `runConnectOrgs()` (`lib/connect-orgs.ts`) is the rule | explicit arg; default: run_state `phases.connect-setup.products.connect.pm_org_slug` (legacy: `organization_slug`) |
<!-- docs/superpowers/plans/2026-05-27-phase6-learn-deliver-decoupling.md line 162, origin/main 3950315 -->
- Modify: `lib/phase-closeout.ts:146` (comment example)
<!-- skills/supply-chain-setup/SKILL.md line 28, origin/main 3950315 -->
| `pm_org` | the Connect org that manages the program | explicit arg; default: run_state `products.connect.pm_org_slug`, else `connect_orgs.pm_org` (`lib/connect-orgs.ts`) |
<!-- skills/_training-template.md line 154, origin/main 3950315 -->
When `run_state.yaml.scope.chatbot.included` is `false` (`lib/chatbot-scope.ts`
<!-- skills/idea-to-pdd/SKILL.md line 240, origin/main 3950315 -->
*Enforced:* `idea-to-pdd-qa` check `us_spelling` (`lib/us-spelling.ts`) fails a PDD with a lower-case
<!-- agents/synthetic-data-and-workflows.md line 210, origin/main 3950315 -->
   `cascadeBuildOutcomes` (`lib/cascade-build-qa.ts`, ace#2735): flagged records
