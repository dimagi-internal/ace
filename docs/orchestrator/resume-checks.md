# Resume checks (read by `/ace:run` on a resume, before the first `pending` phase)

Read-when-needed companion to `agents/ace-orchestrator.md § Resolution`
step 3 (Resume mode). Run both checks below before dispatching; they are the
structural fence a seeded or forked run needs.

**Structural precondition check (before dispatching each `pending`
phase).** Confirm the phase's required input artifacts are present —
produced by a `done`/`seeded` phase or an earlier `pending` phase in this
run. The input list is the union of what the phase's skills consume
(agent frontmatter `skills` / `recurring_skills` / `manual_skills` + each
`eval_skill`), restricted to required artifacts an EARLIER phase produces —
`lib/phase-inputs.ts`. Do **not** call `artifactsConsumedBy(<phase>)`:
`consumedBy` holds SKILL names, so a phase-keyed lookup returns `[]` and
the fence passes vacuously (ace#2134). Run:

```bash
# present.json: run-folder paths that exist (verify_phase_artifacts found
# lists / drive_list_folder); statuses.json: {"<phase>": "<status>"} from
# run_state phases.*.status
node "$ACE_ROOT/node_modules/tsx/dist/cli.mjs" "$ACE_ROOT/scripts/phase-inputs.ts" <phase> \
  [--mode=<phases.<phase>.mode>] \
  --present=present.json --statuses=statuses.json
```

Exit 0 = every input present (or its producer still `pending` — it runs
first). Exit 1 lists each missing input with `producerStatus` and
`remedy`. Exit 2 is **UNABLE TO CHECK** (unknown phase, or the agent's
frontmatter yielded no skills) — that is NOT a pass; halt and fix the
lookup rather than dispatching. If a required input is missing AND its
producer is `skipped` (or absent) — `remedy: reshape` — halt loud, a
seeded run was shaped wrong:

> resume `<opp>/<run-id>`: phase <N> needs `<artifact>` produced by phase
> <M>, which is `skipped`/absent in this run's run_state. The run was
> seeded with the wrong shape — re-seed including phase <M>.

**Products-presence check — the same fence for the TYPED handoff
(ace#1888).** The artifact check above covers Drive *files*. It says
nothing about `products`, and a forked or seeded run is exactly the run
whose statuses are copied and whose `products` blocks are not: on
`hh-poverty-targeting/20260901-1932`, `idea-to-design`, `ocs-setup` and
`qa-and-training` were all `status: done, verdict: seeded` with no
`products` key. `verify_phase_products` cannot catch that — it returns
`ok:true` on a wholly-absent block for any phase with no entry in
`REQUIRED_PRODUCT_KEYS`. So run the dedicated check once, over the whole
loaded run_state, **before dispatching the first `pending` phase**:

```bash
ACE_ROOT="${CLAUDE_PLUGIN_ROOT:-$(python3 -c "import json,os; d=json.load(open(os.path.expanduser('~/.claude/plugins/installed_plugins.json'))); print(d['plugins']['ace@ace'][0]['installPath'])")}"
node "$ACE_ROOT/node_modules/tsx/dist/cli.mjs" "$ACE_ROOT/scripts/check-products-gap.ts" \
  <local-run_state.yaml> --label <run-id>
```

Exit 0 → proceed. **Exit 1 (BLOCKING) → halt with the printed text.** Do
not dispatch over it and do not re-derive the missing values: seed each
named phase's block verbatim from the source run
(`skills/fork-run/SKILL.md` § Process step 6 owns the recipe), then
re-check. Exit 2 with an `ADVISORY` status is a completed run with a
historical gap — record it, don't halt.
