# ACE Skills — Author Contract

This file is the contract for authoring SKILL.md files in `skills/`. Read it before adding a new skill or making non-trivial edits to an existing one. Existing skills are the source of truth — if this contract drifts from them, fix the contract or fix the skills, but they should agree.

ACE skills are prompt-based capability definitions. Each one is a capability: an action on a platform (Nova, CommCare HQ, Connect, OCS, Labs, Drive), a producer of an artifact, or a judgment over one. ACE uses them in two ways. It builds new opportunities through the `/ace:run` phase pipeline (see the repo-root `CLAUDE.md` and `docs/orchestrator-reference.md` for state schemas). It also maintains and changes live programs, including ones ACE never built (`skills/partner-on-connect-program`). Write a skill so it serves both: it should do its action on the object it is given, and the pipeline is one caller among several (§ Mechanics vs pipeline). Skills are stateless. In a run they read from and write to the opportunity's Google Drive folder (`ACE/<opp-name>/`), and they reach external systems only through MCP tools. The agents in `agents/`, the turn, and program-project work all dispatch to skills.

## File location and naming

Each skill lives in its own directory under `skills/`:

```
skills/
└── <skill-name>/
    └── SKILL.md
```

`<skill-name>` is kebab-case and matches the `name:` frontmatter field exactly. Multi-word names use single hyphens, not underscores. Names should be verbs or verb phrases ("idea-to-pdd", "app-deploy", "llo-onboarding"), not nouns.

If a skill needs supporting files (templates, scripts, prompt fragments), they go alongside `SKILL.md` in the same directory.

## Required frontmatter

Every SKILL.md begins with YAML frontmatter:

```markdown
---
name: <skill-name>
description: >
  <verb> <object>. Use when <distinguishing condition>.
disable-model-invocation: true
---
```

### `name` (required)

Must match the directory name exactly.

### `description` (required, ≤250 chars, target ~150)

The description appears in the harness skill listing at session start.
That listing is capped at 1% of the model's context window, shared by every
installed plugin; on overflow Claude Code keeps every skill name and drops
descriptions, starting with the skills invoked least
(<https://code.claude.com/docs/en/skills>, § "Skill descriptions are cut
short", checked 2026-10-18). So a description earns its chars only when the
skill has to be found from what a person asks for. Two classes:

- **Discoverable** — reached by intent ("change the live app", "extend the
  solicitation"). Two clauses: `<verb> <object>. Use when <distinguishing
  condition>.`, with the words a person would actually use. Don't lead with the
  skill name.
- **Internal step** — reached only by exact name from an agent doc, command or
  turn (every skill with a `Pipeline-only:` line, plus turn machinery). One
  short clause: `Internal /ace:run step — <what it does>` (or `Internal ACE turn
  step —`), with `user-invocable: false`.

*Enforced:* `test/skill-dispatchability.test.ts` — internal entries have a
per-entry cap, discoverable skills share a total budget, and a `Pipeline-only:`
skill must use the internal form unless it is allowlisted with a reason. Over
budget? Convert a pipeline step to an internal line before trimming a
discoverable description.

**Banned patterns in `description:`**

The following information belongs in the body, not the description.
The CI lint (planned) fails if any of these match:

| Pattern | Where to put it |
|---|---|
| `Phase N` / `Step N of Phase M` (a trailing "Also run by …" clause is fine) | Body intro paragraph |
| File paths (`*.yaml`, `*.md`, `ACE/<opp>/...`) | `## Inputs` / `## Products` |
| `reads X, writes Y` | `## Inputs` / `## Products` |
| `Sibling of` / `Successor to` / `Mirror of` | `## Related skills` |
| `TEMPORARY`, `Provisional`, `Delete this skill when…` | `## Removal criteria` |
| 3+ trigger-phrase paraphrases (`or "X"`, `or "Y"`) | Cut entirely; the harness routes by intent, not by exact phrase match |
| `skills/<name>/SKILL.md` paths | Body cross-references |

The generated playbook (`docs/generated/playbook.md`) renders the
description verbatim, so a tight description doubles as a tight
playbook entry.

### `disable-model-invocation`

**`true` makes a skill undispatchable — including by exact name.** The harness
refuses `Skill(<name>)` on a flagged skill with:

> `Skill ace:<name> cannot be used with Skill tool due to disable-model-invocation.`
> `Do not replicate this skill's workflow by other means — it is reserved for`
> `explicit user invocation.`

**Any skill a phase agent or the orchestrator dispatches MUST be
`disable-model-invocation: false`.** The flag is only for skills reserved for
explicit human `/ace:<name>` invocation.

### Confirmed against the official docs (2026-08-12)

Not inferred from our own commits — verified at
<https://code.claude.com/docs/en/skills>:

- **Frontmatter reference:** *"Set to `true` to prevent Claude from automatically loading this
  skill. Use for workflows you want to trigger manually with `/name`. **Also prevents the skill
  from being preloaded into subagents.**"*
- **Skill visibility section:** *"This removes the skill from Claude's context entirely."*
- **The load-bearing line:** *"The `user-invocable` field only controls menu visibility, not Skill
  tool access. **Use `disable-model-invocation: true` to block programmatic invocation.**"*
- **Changelog v2.1.222 (2026-08-04):** *"Improved the refusal when Claude tries to invoke a skill
  with `disable-model-invocation`: Claude is now told to ask you to run the skill instead of
  replicating its workflow."* That is why the refusal text gained its "do not replicate" sentence
  in early August — the enforcement was being tightened in exactly the window our runs started
  failing.

So the flag blocking by-name dispatch is **documented, intended behavior** — not a regression and
not a misuse on our part. `disable-model-invocation` is the documented way to say "a human types
this; the model never calls it." A pipeline step an orchestrator dispatches is the opposite of
that, so the flag was simply the wrong field for these skills.

**There is no supported "dispatchable but hidden" state for plugin skills.** Settings offer a
`skillOverrides` four-state control (`on` / `name-only` / `user-invocable-only` / `off`), and
`"name-only"` is exactly the shape ACE wants — listed by name, no description in context, still
invocable. But the same doc ends that section with: *"**Plugin skills are not affected by
`skillOverrides`. Manage those through `/plugin` instead.**"* ACE is a plugin, so that escape
hatch is unavailable to us today. Full listing is the only way to keep a plugin skill
dispatchable. (If that restriction is ever lifted, `name-only` becomes the correct answer for
every ACE pipeline skill and this whole section should be revisited.)

**The listing budget degrades gracefully, and always keeps names:** *"The listing always contains
every skill name, but if you have many skills, Claude Code shortens descriptions to fit the
listing's character budget... The budget scales at 1% of the model's context window. When the
listing overflows, Claude Code drops descriptions starting with the skills you invoke least."*
Levers: `skillListingBudgetFraction` (e.g. `0.02`), `SLASH_COMMAND_TOOL_CHAR_BUDGET`, and a
per-entry cap `skillListingMaxDescChars` (default 1,536). **`/doctor` estimates the listing's cost
and names its biggest contributors** — measure there before arguing about it.

Because names always survive the squeeze, an over-budget catalog does not break ACE's by-name
dispatch; it degrades *auto-routing*, which ACE does not rely on. The real cost of ACE's footprint
is therefore borne by OTHER plugins' skills, whose descriptions get dropped to make room. That is
the externality to keep honest, and the reason the ratchet test below exists.

### Subagents are NOT exempt

The 2026-05-25 carve-out (0.13.423) recorded the
opposite — that "subagent-dispatched phases (1, 2, 4-10) work fine under the flag
because the parent Agent dispatch satisfies the platform's invocation chain," and
that only level-0 `Skill()` was blocked. That is why Phase 3 (an L0 procedure doc)
and later Phase 1 were carved out surgically while Phases 2 and 4-10 were left
flagged as safe.

**Measured 2026-08-12 (v0.13.761): a subagent gets the identical refusal.** Probe:
dispatch any subagent and have it call `Skill()` on a flagged skill — same error,
verbatim, as at L0. Whether the platform tightened after May or the model was
always incomplete, the exemption does not hold now. Re-run that probe before
trusting any future claim that some dispatch path is exempt.

### The cost, stated honestly

Unflagging is not free, and the flag was not cargo-culted. The 2026-05-06 skill
audit (PRs 1-6, ending 0.13.40) drove ACE's description budget 15,834 → 6,877
chars and flagged all 54 skills, so that **"ACE's contribution to the global
skill-catalog budget is effectively zero."** That was a deliberate, achieved goal.
Every unflagged skill puts its `description:` back into the routing index of every
session in every repo with ACE installed.

So the policy is a **carve-out, not a blanket** — which is what the 2026-05-25
commit already planned but never landed:

> keep the flag on the small subset of skills with generic-verb descriptions that
> match casual user sentences, drop it on the niche ones

1. **Dispatched by an agent doc → must be `false`.** Non-negotiable; it otherwise
   halts the phase.
2. **Everything else → keep `true`.** Human-invoked `/ace:<name>` entry points,
   and anything whose description is generic enough to hijack routing on a casual
   sentence.
3. **Spend description chars only where they route.** The listing holds
   `description:`, so that field IS the cost. Since 2026-10-18 the budget is split
   (§ description): pipeline steps reached by name get one-line `Internal …`
   entries under a per-entry cap, and the shared budget is kept for skills a person
   has to find by intent. Before that, one total budget covered both, and nearly
   every new skill paid for itself by trimming the descriptions of the live-program
   skills that most need them.

**What inline replication actually costs — it is NOT loss of eval independence.**
`Skill()` injects the skill body into the *calling* context; it does not spawn a
fresh one. So `Skill(producer)` then `Skill(producer-eval)` share a context exactly
as reading both files inline would. Producer/judge context-sharing is a property of
the per-step eval hook (`agents/ace-orchestrator.md § Per-Step Eval Hook`, which
tells each phase agent to run the eval in its own context), and unflagging does not
change it. What inline replication really costs is **fidelity**: an agent
paraphrasing a procedure instead of executing the current file, which is the drift
`CLAUDE.md § Skill Invocation Discipline` already has an incident for. Do not
justify this flag policy with an eval-independence argument — it is not one.

Caught on `hh-poverty-targeting/20260812-1613` Phase 2 (dimagi-internal/ace#1203).

*Enforced:* `test/skill-dispatchability.test.ts` — fails if any skill referenced in
`agents/*.md` carries the flag, and fails if internal entries or the discoverable
catalog blow their budgets.

### Public by default; `user-invocable: false` for machinery and pipeline-only steps

**Rule:** a skill that can act on an object it is handed is public (the default — in
the `/` menu and in the model's listing) and is described as a **standalone
capability**: what it does on its own, when to reach for it, and its key inputs
("Needs an approved PDD."). That is the discoverable class (§ description), and it is
most of what ACE does on live programs (Jonathan, 2026-10-09).

A skill whose `## Inputs` declares `Pipeline-only:` exists only inside a run (it grades
or derives that run's artifacts), so nobody can hand it an object outside one. Since
2026-10-18 it takes the internal-step form instead: `Internal /ace:run step — …` and
`user-invocable: false`. It is still dispatchable by name, and `/ace:step` and
`/ace:eval` still reach it.

Write the description for someone who has never heard of the cascade:

- Lead with the verb and the artifact or answer it produces. No `Internal … step`
  framing, no phase numbers up front.
- Name the key inputs it needs, so a person (or the model) knows whether it can run.
- Mention the orchestrator at most as a trailing clause ("Also run by /ace:demo.").
- Aim ≤ 250 chars; the discoverable budget (§ description) still applies.

**Also hide pure machinery** with no standalone value to a person: turn sub-steps and turn utilities (`agent-turn-review`, `inbox-triage`,
`task-tracker`, `shipping`, `email-communicator`), per-phase bookkeeping
(`decisions-render`, `output-preview-capture`), failure-triggered repair
(`selector-map-heal`), methodology references (`eval-calibration`), aggregators that
already have a public entry point (`opp-eval` behind `/ace:eval`), deprecated
fallbacks, and canopy-started entry points. When unsure, leave it public.

Verified 2026-10-09 (Claude Code 2.1.295, docs + live probe):

- `user-invocable: false` only hides the skill from the `/` menu. Its description
  **stays** in the model's listing and `Skill(<name>)` still works, so dispatch is
  unaffected. It does **not** save catalog budget by itself — only description length
  does, which is why the internal-step form pairs it with a one-line description.
- Only `disable-model-invocation: true` removes a description from the model listing,
  and that blocks dispatch (above). It stays reserved for skills nothing dispatches
  (e.g. the superseded `self-review` stub) and human-only `/ace:` entries.
- A person should never be told to type `/ace:<hidden-skill>`; the flag makes that a
  no-op. Hidden machinery is reached through its orchestrator.

### Other fields

No other frontmatter fields are used. Don't add `version:`, `author:`,
or similar — git is the source of truth for authorship and history.

## Required sections

Every SKILL.md must have these sections, in this order:

### 1. `# <Skill Display Name>` (h1)

The h1 is the human-readable display name (e.g., "Idea to PDD"), not the kebab-case `name`. One short paragraph after the h1 restates the skill's purpose in plain language for someone who hasn't read the frontmatter.

### 2. `## Inputs`

A table of every input the skill needs, written as **parameters**: object
ids, HQ domain, org slug, files. Each row also says how the value is
found. The `Resolver` column says where the value comes from when the
caller doesn't pass it: a run artifact or a `run_state.yaml` path when
the skill runs inside `/ace:run`, a program context doc when it runs on
a live program, or `explicit arg` when the caller must always supply it.
Inputs are the contract between the skill and whoever calls it. Keeping
them in one section means a phase agent, a turn, or a person working on
a live program can satisfy the contract without reading the full
procedure.

```markdown
## Inputs

| Parameter | Used for | Resolver |
|---|---|---|
| `hq_domain` | target project space | explicit arg; default: run_state `phases.commcare-setup.products.apps.*.domain` |
| `learn_app_id` | the app to release | explicit arg; default: `3-commcare/app-deploy_summary.md` |
| `archetype` | branch selection | default: `1-design/idea-to-pdd.md` frontmatter; else program context doc |
```

If the skill can only run inside the pipeline, which is true of most
build-artifact `-qa` / `-eval` skills, say so in one line inside the
section, with the reason: `Pipeline-only: grades the run's Phase 3
summary, which exists only in a run.` Say it explicitly; don't leave
the reader to infer it. *Enforced:* `test/skills/inputs-parameterized.advisory.test.ts`
fails a skill whose `## Inputs` cites run artifacts (`run_state`,
`runs/`, `<N>-<phase>/` paths, `Phase N`) with no parameter or resolver
marker and no `Pipeline-only:` line. The skills that predated the rule
are in a grandfathered ledger. Shrink it; don't grow it.

### 3. `## Products`

A bullet list of every artifact the skill writes. Same contract
discipline as `## Inputs`. Path uses the artifact-path scheme
defined under `## QA vs Eval — the two-phase pattern` below.

```markdown
## Products

- `<phase>/<skill>_summary.md` — primary artifact
- `<phase>/<skill>_verdict[-<mode>].yaml` — verdict YAML (when self-evaluating)
```

### 4. `## Process`

A numbered list of steps the skill executes. Each step is a single imperative sentence in **bold**, optionally followed by a sub-bulleted breakdown of what the step entails. Steps should be sequential and the numbering must be sequential — if you insert a step in the middle of the list, renumber every step after it. Use `grep -nE '^[0-9]+\.' SKILL.md` to verify after edits.

If the skill reads from the PDD's `archetype:` and/or `## Evidence Model` section, that read should be an explicit early step. Don't bury it in prose — it's load-bearing for downstream behavior.

### 5. `## MCP Tools Used`

A bullet list of MCP tools the skill calls, grouped by server. For each tool, indicate whether it's built or "NOT YET BUILT" (with the relevant ticket number when applicable). Example:

```markdown
## MCP Tools Used
- Google Drive: `drive_read_file`, `drive_create_file`, `drive_update_file`
- Connect: `create_opportunity`, `set_verification_rules` — **NOT YET BUILT** (CCC-301)
```

**Human-facing prose is a RENDERED gdoc; machine-parsed files are not.** If a
human reads the artifact — a PDD, a training guide, a work order, an email
body — write it with `drive_create_doc_from_markdown` so Drive converts the
markdown into native headings, bold, links and tables. `drive_create_file`
uploads `text/plain`, so the reviewer opens the doc and sees literal `##`,
`**`, `|` and `---`; the failure is silent because every content check still
passes. Machine-parsed artifacts (`run_state.yaml`, `decisions.yaml`, every
`*_verdict.yaml`, `app-test-cases.yaml`, manifests, specs) stay on
`drive_create_file` — Drive's markdown converter mangles YAML. Declare the
distinction in `lib/artifact-manifest.ts` with `rendered: true`;
`test/lib/rendered-artifacts.test.ts` enforces it.

**Reading a rendered artifact back: pass `exportAs: 'text/markdown'`.** A
native Google Doc's default `text/plain` export drops the markdown syntax
entirely — a real H2 comes back as bare text with no `##`. Any skill that
regex-checks sections, tables or bold in a rendered artifact MUST read it with
`drive_read_file(..., exportAs: 'text/markdown')` or its checks fail against a
perfectly good document. Never pass `exportAs` when reading a YAML/JSON doc:
the markdown exporter escapes markdown-significant characters (`---` → `\---`,
`run_id` → `run\_id`) and breaks every parser downstream.

**Drive parent contract.** Every `drive_create_file` and `drive_create_folder` call MUST pass an explicit `parentFolderId` rooted in the opportunity's `ACE/<opp-name>/` folder. The MCP rejects calls whose parent isn't on a Shared Drive (typed error from `assertParentOnSharedDrive`, added 0.5.18) — ACE's files belong in the shared `ACE/` tree, never in the My Drive of its Google identity (ace@dimagi-ai.com, ace#3310). Never call these tools without `parentFolderId`, and never rely on a "default to root" fallback.

### 6. `## Mode Behavior`

How the skill behaves in **Auto** vs **Review** mode. One bullet per mode. Both modes execute the same steps; only the gating and human-handoff differs.

```markdown
## Mode Behavior
- **Auto:** <action>, notify admin group, proceed
- **Review:** <action>, present for human approval, wait
```

### 7. History lives in `CHANGELOG.md`, not in the SKILL.md

A skill's dated history is a sibling file, `skills/<name>/CHANGELOG.md`; a
partial's (`skills/_<name>.md`) is `skills/_changelogs/_<name>.md`. The
SKILL.md carries **no** `## Change Log` section: everything in a SKILL.md is
loaded on every invocation, and history (~86k words across the skills when
it lived inline) is read by people and reviewers, not by the agent running
the skill. `CHANGELOG.md` is not a skill and not a partial — Claude Code
discovers skills only as `skills/<dir>/SKILL.md`.

Append a row on every non-trivial edit; don't delete history. Keep the
file's `## Change Log` heading — the scanners that exempt dated history
(e.g. `test/skills/no-hardcoded-connect-org.test.ts`) key on it and on the
dated-row shape. Format:

```markdown
# <name> — change history

## Change Log

| Date | Change | Author |
|------|--------|--------|
| 2026-04-03 | Initial version | ACE team |
| 2026-04-08 | <description of change> | <author or context> |
```

Trivial typo fixes don't need a row; behavior changes do. When in doubt, append.
If a body sentence needs the history ("see the 2026-08-13 row"), link the
CHANGELOG.md rather than restating it.

## Running bundled code from a skill

A skill's Bash runs in the user's project, not in ACE's checkout, so every
call to ACE's own code resolves the plugin root first
(`test/skills/runtime-resolution.test.ts`). Two shims in the plugin's `bin/`
— on the Bash tool's PATH while ACE is enabled — do it:

```bash
ace-tsx scripts/<file>.ts [args…]   # bundled TypeScript, via the plugin's own tsx
ACE_ROOT="$(ace-root)"               # any other bundled path: "$ACE_ROOT/templates/…"
```

`ace-root` prefers an ACE `$CLAUDE_PLUGIN_ROOT`, then the registry's
`ace@<any marketplace>` installPath, then the newest cache dir. Never paste
the old inline `python3 -c` registry resolver (it hardcoded the `ace@ace` key)
(`test/scripts/ace-root-tsx.test.ts`), and never `npx tsx` (ace#2252).

## Mechanics vs pipeline

ACE builds programs and keeps them running. The second job is mostly
the same platform actions applied to objects that already exist:
re-release an app that is already live, change a live opportunity's
flags, refresh a bot's knowledge, read a solicitation's responses. A
skill that hard-wires its ids to a run's files can't do the second job,
even when the action itself is general. The 2026-10-18 audit found
about 30 such skills, and the old `## Inputs` contract told authors to
write them that way.

The rules:

1. **A skill that acts on an existing platform object must run without
   `run_state.yaml` when it is given explicit ids.** Reading those ids
   from a run is a resolver default, not a precondition. Halting
   because "run_state has no `phases.X`" is correct only when the
   caller passed no id either.
2. **Writing back to `run_state.yaml` is an optional final step,** and
   it runs only when a run is bound. On a live program, record the
   result where that work is tracked: the program context doc's
   Decisions, or the board task.
3. **The description's "Needs X" must match `## Inputs`.** "Needs the
   bot and the training docs" is a promise that the skill can be handed
   a bot. If the only path to the bot is `5-ocs/ocs-agent-setup.md`,
   either the description or the Inputs is wrong.
4. **Don't gate on another skill's artifact when you can run the check
   yourself.** "Halt unless `app-connect-coverage_*.md` says clean" ties
   the skill to the run. "Run the coverage check against the app" does
   not.
5. **Reusable operations inside a big skill should be extractable.**
   When a skill bundles several operations that also make sense alone,
   keep each one a self-contained step that takes its object id, so a
   later skill can call it or lift it out without rewriting it.
   `connect-opp-setup` (create, verification flags, payment units,
   passing-score repair) and `app-release-qa` (the re-release
   invariants) are the current examples. Once a step is needed outside
   its parent, extract it.

Inherently pipeline-specific skills are fine. Grading a Phase 3 summary
needs a Phase 3 summary. Declare them `Pipeline-only:` (§ `## Inputs`)
so the call is visible and auditable.

## Body templates (`_*.md` reference docs)

These reference documents extract shared boilerplate so individual
skills don't duplicate it:

- **`skills/_eval-template.md`** — for `*-eval` skills. Defines the
  verdict YAML contract, auto-surfaced severity rules, inflation guard
  pattern, and stock blocks for `## MCP Tools Used / ## Mode Behavior /
  ## Dry-Run Behavior`. Every `*-eval` skill body should reference
  this file's "Verdict YAML contract" instead of inlining the YAML
  schema.
- **`skills/_training-template.md`** — for `training-*` skills. Defines
  the per-artifact decomposition rationale, sibling map, common Drive
  paths, and shared verdict shape (which itself references
  `_eval-template.md`). Per-skill format rules and audience-specific
  concerns stay in each skill's own file.
- **`skills/_solicitation-template.md`** — for the Phase 8 solicitation
  family. Defines the
  `phases.solicitation-management.products.{solicitation, selected_llo}`
  per-run contract, the connect-labs MCP atom inventory per skill, and
  the Phase 8 → Phase 9 boundary rule.
- **`skills/_app-component-library.md`** — for the CommCare build skills
  (`pdd-to-deliver-app`, `pdd-to-learn-app`). The canonical, named,
  parameterized **deployability/fitness components** (GPS accuracy-capture,
  data-quality constraints, case-write-back, assessment-gate,
  app-language-layer, …) the build skills emit into the `/nova:autobuild`
  brief by archetype. Single source of truth for each component's verbatim
  brief paragraph; each component pairs 1:1 with the `pdd-to-*-app-eval`
  fitness dimension that hard-fails a build omitting it.

(Plus the registries `_qa-decisions.md` / `_eval-decisions.md` — see
above.) These files start with `_` so they are excluded from the skill
catalog (they aren't skills — they're reference docs). When you add a new
skill in one of the template families, copy the skeleton from the matching
template and reference shared sections rather than duplicating them.

## Optional sections

These are added when the skill needs them. They have a fixed location and format so the structure stays predictable across skills.

### `## Archetypes` (when the skill branches on PDD delivery archetype)

Required if the skill behaves differently for `atomic-visit` vs `longitudinal-visits` vs `focus-group` vs `multi-stage` PDDs. Place this section **immediately before** `## MCP Tools Used`.

Each archetype is a `### <archetype-name>` subheading with a short description and the archetype-specific instructions. The default (`atomic-visit`) goes first. Skills that don't branch on archetype omit this section entirely.

```markdown
## Archetypes

### `atomic-visit` (default)
<what the skill does for atomic-visit PDDs>

### `focus-group`
<what the skill does differently for focus-group PDDs>

### `multi-stage`
<how the skill handles multi-stage PDDs — typically dispatches per stage>
```

The 9 archetype-aware skills today are: `idea-to-pdd`, `pdd-to-test-prompts`, `pdd-to-app-journeys`, `pdd-to-learn-app`, `pdd-to-deliver-app`, `connect-opp-setup`, `llo-invite`, `flw-data-review`, `cycle-grade`.

### `## LLM-as-Judge Rubric` (when the skill self-evaluates or is an eval skill)

Some skills self-evaluate their output before passing it downstream; dedicated `-eval` skills (see `## QA vs Eval — the two-phase pattern` below) exist entirely to apply a rubric. In both cases, when the rubric is non-trivial, factor it out into its own section instead of burying it inside a process step. Place this section **immediately before** `## Gate Brief` (if present), `## Archetypes` (if present), or `## MCP Tools Used` (if neither).

The rubric should be concrete enough to grade on — bullet points with grading anchors, or a numbered checklist with pass/fail conditions. See `skills/idea-to-pdd/SKILL.md` for the canonical example (the 5-question stress-test rubric with worked anchors from the example PDDs). See `skills/ocs-chatbot-eval/SKILL.md` for the 4-dimension weighted-score pattern that dedicated `-eval` skills follow.

### `## Gate Brief` — OPTIONAL, and never an artifact

**There is no gate-brief artifact, and a new skill should not add this
section.** 0.13.116 removed the per-skill gate-brief file class across
every phase; `lib/artifact-manifest.ts` registers none. At a
`--mode review` pause the orchestrator reads the per-skill QA verdict
(`<phase>/<producer>-qa_result.yaml`) and eval verdict
(`<phase>/<producer>-eval_verdict.yaml`) directly and synthesizes the
pause summary on the fly — the verdicts ARE the source of truth. See
`docs/orchestrator-reference.md § Pause Points`, whose **Why no
separate gate-brief artifact** paragraph records the reasoning.

Two skills (`ocs-chatbot-eval`, `opp-eval`) keep a section titled
`## Gate Brief — reference only, NOT an artifact this skill writes`,
which specifies the *content* of the summary the orchestrator renders
from their verdict. That is a documentation convenience for two
long-standing gates, not a pattern to copy: put the same information
in `auto_surfaced` entries in the verdict YAML instead. Where the
section does exist, it sits **immediately after** `## LLM-as-Judge
Rubric` (if present) and **immediately before** `## Archetypes` (if
present) or `## MCP Tools Used` (if neither).

### `## Current Workaround` (when the skill is blocked on un-built APIs)

For skills whose ideal flow depends on APIs that don't exist yet, document the manual fallback. Place this **after** `## MCP Tools Used` and **before** `## Mode Behavior`. The workaround should be a numbered list of human-in-the-loop steps that produce the same external effect.

Many existing skills have these blocks (everything blocked on CCC-301, Nova bot API, OCS MCP, etc.) — they're expected and not tech debt. They get removed once the underlying API ships.

### `## Existing objects` (when the skill mutates shared or create-time-only platform state)

Required for any skill whose atoms change state that other
opportunities share, or that can't be changed after create. It tells
someone running the skill on a live object what will happen to things
they didn't ask to change. Cite the trap; don't restate the mechanism:

- **Deliver units are shared** across opportunities wired to the same
  released Deliver app (ace#573). A new opportunity on an existing
  release cannot create payment units. Pair it with a new release.
- **The Learn `passing_score` lives on the shared `CommCareApp` row**
  (ace#1350). Changing it for one opportunity changes it for every
  opportunity on that app, and a create against an existing row
  discards the value you posted.
- **`target_organization_slug` is create-time only** (ace#2919).
  `connect_update_opportunity` has no org field, and nothing can repair
  a wrong holding org after create.
- **`app-deploy` updates an HQ app in place** (re-uploading a Nova app
  keeps its HQ id). That is what makes a modify flow possible, and it
  also means a re-upload goes straight to the live app's next build.

Say which of these the skill can trigger, what it does about each one
(refuse, warn, or pair with a fresh object), and which reads prove the
result.

### `## Dry-Run Behavior` (when the skill has external side effects)

Required for any skill that sends emails, publishes apps, creates Jira tickets, or otherwise produces external effects. Document what the skill does instead under `--dry-run`. Place this **after** `## Mode Behavior` and **before** `## Failure Modes` (if present).

```markdown
## Dry-Run Behavior

When `--dry-run` is active:
- <full-action> is generated normally
- <effectful-action> is written to `comms-log/dry-run-<step>.md` instead of executing
- State tracks as `dry-run-success`
```

The shape above is the full dry-run model — there's no longer a separate design doc for it.

### `## Failure Modes` (when the skill has typed errors worth enumerating)

Optional. Use it to enumerate named errors and recovery hints — the kind of thing an operator wants to grep when a skill stops cold. Bullet list of `<ErrorName>` → recovery hint. Place this section **after** `## Dry-Run Behavior` (if present) or `## Mode Behavior` (if not), and at the end of the file. Canonical examples: `skills/ocs-agent-setup/SKILL.md`, `skills/pdd-to-test-prompts/SKILL.md`.

## QA vs Eval — the two-axis pattern

Every producer artifact is checked along two **orthogonal** axes. Both run on every artifact (separately or inline); QA gates eval.

- **QA = structural correctness.** Binary pass/fail. Hard do-not-pass-go failures. Mostly static checks; LLM use is allowed but discouraged unless static can't capture the rule. Reference: `skills/_qa-template.md`. **Some producers explicitly opt out** of QA when downstream is LLM-driven and structural format gates nothing real — see `skills/_qa-template.md § When to skip QA`.
- **Eval = quality judgment.** Soft 0-10 scores via LLM-as-Judge. Always uses LLM. Surfaces `auto_surfaced` BLOCKERs that halt phases at the pause point, plus WARN/INFO advisory signals. Reference: `skills/_eval-template.md`.

For per-skill status registries:
- QA status (which producers have a `-qa` companion, which deliberately don't, which are pending) → see `skills/_qa-decisions.md`.
- Eval status (which producers have an `-eval` companion, which use inline self-eval, which deliberately don't, which are pending) → see `skills/_eval-decisions.md`.

### The line between them

Rule of thumb: **if the AI can typically fix the issue by re-reading inputs and trying again, it's QA. If fixing requires substantive design decisions or value judgments, it's eval.**

| Issue | Why | Lives in |
|---|---|---|
| Required section missing | AI re-reads upstream, writes the section | QA |
| Section is empty / placeholder | Same | QA |
| Reviewer-comment table missing rows for [a]–[d] | Same | QA |
| Verdict YAML weights don't sum to 1.0 | Arithmetic; AI normalizes | QA |
| Number consistency (regex same value formatted same way) | Mechanical | QA |
| Archetype declared and matches the enum | Static schema check | QA |
| **Reviewer dispositions are concrete vs hand-waved** | Substantive judgment | Eval |
| **Archetype matches the *spirit*, not just the declaration** | Semantic | Eval |
| **Named downstream consumer is committed vs vague** | Judgment | Eval |
| **Budget covers labor at recruitment-realistic rates** | Domain judgment | Eval |
| **Primary metrics measure goal vs upstream proxy** | Semantic | Eval |

### QA: hard fails, AI-fixable, mostly static

A QA check is a **do-not-pass-go check**. There is no "this is bad but okay to continue" tier in QA — that pattern belongs in eval. When QA fails:

1. Orchestrator attempts automated remediation (regenerate the artifact with explicit instructions to address each failed check, using the `auto_fix_hint` per failure).
2. Re-run QA. If now passing, proceed to eval.
3. If after a bounded number of auto-fix attempts QA still fails, **halt** with `verdict: incomplete` and surface the failed checks + auto-fix hints to the operator. Never silently proceed.

**Tooling.** Static checks (regex, parsing, schema validation, file existence, count thresholds, arithmetic) are preferred. LLM use IS allowed when the check requires semantic interpretation that's still hard-fail-shaped — e.g. "is this section actually about X or just labeled X?" But static is cheaper and more reliable; reach for LLM only when static can't capture the rule.

**QA is necessary but not sufficient.** Orchestrator-level meta-judgment still applies. QA can't be comprehensive; it catches what we know how to check, but the producer (or a human reviewer) may still flag things QA missed. QA passing ≠ artifact is good — it just means the artifact is gradable.

### Eval: soft scores, LLM, quality-only

Eval applies LLM-as-Judge rubrics to grade *quality* dimensions, given QA has confirmed the artifact is structurally correct. Eval:

- **Always** runs LLM-as-judge.
- **Never** re-checks structural concerns QA already covered.
- Produces 0-10 dimension scores + weighted overall.
- Surfaces `auto_surfaced` BLOCKERs that halt phases at the pause point (different from QA hard fails — these are quality concerns severe enough to stop, not structural failures).
- Soft signals (WARN/INFO) inform reviewers but don't auto-halt.
- Can read upstream evals' verdicts as **context** when forming judgments, but should NOT have hardcoded cross-eval cap rules. Each eval stands on its own.

### Coverage rule: every producer has both

- Every producer skill has either a `-qa` companion skill OR an inline QA step.
- Every producer skill has either an `-eval` companion skill OR an inline self-eval.
- QA always runs. Eval gates on QA — if QA fails irrecoverably, eval is skipped (`verdict: incomplete`).
- Producer skills CAN inline both for simple artifacts; the contract is that QA checks are still binary hard fails (vs eval's soft scores) even when inline.

### When the QA work requires runtime

Some artifacts can only be checked by running something — a deployed chatbot must be exercised before structural checks (response received, citation field populated, latency under threshold) can run. In that case, the QA skill exercises the artifact and writes a capture/transcript alongside its QA result. The eval skill reads the capture as input. This is the original "QA captures evidence" pattern; it remains valid for runtime-exercise artifacts. Reference example: `ocs-chatbot-qa` + `ocs-chatbot-eval`.

### Migration

Many existing rubrics mix structural dimensions (e.g. `structural_completeness`, `numbers_present`) with quality dimensions (e.g. `demand_reality`, `mission_alignment`). They're being restructured one at a time. Pattern:

1. Extract structural dimensions to a `-qa` skill (or inline QA step). Convert tier deductions to binary pass/fail with `auto_fix_hint`.
2. Leave quality dimensions in `-eval`. Tighten anchors to span the full 0-10 range now that the rubric isn't anchored by easy-to-pass structural checks.
3. Update artifact paths: `<phase>/<producer>-qa_result.yaml` (new) alongside `<phase>/<producer>-eval_verdict.yaml` (existing).

The `idea-to-pdd-eval` rubric (post-0.13.84) is the next migration target; `ocs-chatbot-qa` + `ocs-chatbot-eval` is the runtime-exercise reference pattern.

### Artifact-path contract

**The rule (one path scheme for all per-run artifacts):**

> Every per-run artifact lives at
> `ACE/<opp-name>/runs/<run-id>/<phase>/<skill>_<artifact>[-<mode>].<ext>`.

Phase folders are `1-design/`, `3-commcare/`, `4-connect/`, `5-ocs/`,
`6-qa-and-training/`, `8-solicitation-management/`,
`9-execution-manager/`, `10-closeout/`. Skills choose the phase that
matches **when the work runs** (so `--monitor` mode for OCS lands
under `9-execution-manager/`, not `5-ocs/`, because monitoring is
Phase 9 work). The canonical inventory is in `lib/artifact-manifest.ts`
— that file is the source of truth when prose and code drift.

**No opp-level `qa-captures/`, `verdicts/`, `eval-reports/`,
`gate-briefs/`, `scorecards/` directories.** No `YYYY-MM-DD-` filename
prefixes (the run-id encodes time). The single durable exception is
golden-template no-opp runs, which keep
`ACE/golden-template/qa-captures/<dated>.md` because there is no
run-id to slot into — used only by `ocs-chatbot-qa` /
`ocs-chatbot-eval` when invoked without an `opp_name`.

| Purpose | Path | Writer |
|---|---|---|
| Capture / transcript / evidence | `<phase>/<producer>_transcript[-<mode>].md` | `-qa` skill |
| Structured machine-readable verdict | `<phase>/<producer>[-eval]_verdict[-<mode>].yaml` | `-eval` skill (or producer with inline self-eval) |
| Human-readable eval report | `<phase>/<eval-skill>_report[-<mode>].md` | `-eval` skill |
| Rolling monitor trend | `<phase>/<eval-skill>_trend.md` | `-eval` skill (`--monitor` mode only) |

Paths are uniform across skills so the umbrella `opp-eval` aggregator
can discover verdicts by walking phase folders without per-skill
knowledge.

**Verdict filename rule.** The segment immediately before `_verdict`
identifies the eval that wrote it. The Workbench / ace-web reader
maps eval names back to producer rows via the eval→producer pairing
declared in each phase agent's frontmatter, not by parsing the
filename. Concrete consequences:

- `-eval` skills include `-eval` in their filename (e.g.
  `1-design/idea-to-pdd-eval_verdict.yaml`).
- Recurring per-step evals append a mode suffix:
  `9-execution-manager/flw-data-review-eval_verdict-monitor.yaml`.
- Skills that self-evaluate inline (no separate `-eval` skill — e.g.
  `app-screenshot-capture`, every per-artifact training skill) write
  `<phase>/<self>_verdict[-<mode>].yaml`.
- Skills that ARE their own registry row (no producer/eval split,
  e.g. `ocs-chatbot-eval`) keep their own name and a mode suffix:
  `5-ocs/ocs-chatbot-eval_verdict-{quick,deep}.yaml`,
  `9-execution-manager/ocs-chatbot-eval_verdict-monitor.yaml`.
- The umbrella `opp-eval` writes into its own subfolder under
  `10-closeout/`:
  `10-closeout/opp-eval/opp-eval_verdict-deep.yaml` (and matching
  scorecard / trend siblings) so re-runs and the
  per-skill verdicts don't collide.

**Wiring.** Per-step `-eval` skills run automatically in `/ace:run` —
each phase agent dispatches the matching eval after each producer skill
completes. See `agents/ace-orchestrator.md § Per-Step Eval Hook`. Use
`/ace:eval --all <opp>` to retroactively run evals over an existing opp.

### Verdict YAML shape

Every `-eval` skill writes the same top-level shape so `opp-eval` can
aggregate verdicts uniformly across skills:

```yaml
skill: <eval-skill-name>       # e.g., ocs-chatbot-eval
target: <what-was-judged>      # e.g., experiment_id, pdd-path
mode: quick | deep | monitor   # or omit if the eval has one mode
ran_at: <ISO timestamp>
capture_path: <phase>/<producer>_transcript[-<mode>].md  # relative to runs/<run-id>/, or "inline-self-eval" if the skill is its own producer

# Evals of a PUBLISHED Google Doc (producer artifact `rendered: true` in
# lib/artifact-manifest.ts) also record the surface a reader opens — see
# skills/_eval-template.md § Published-render gate (stock). capture_path
# keeps naming the run-folder source.
published_url: https://docs.google.com/document/d/<id>/edit
published_render: { ok: true, literal_markdown_hits: [], rendered_image_count: 12 }

overall_score: 0.0-10.0           # weighted, post-cap
overall_score_pre_cap: 0.0-10.0   # optional; raw weighted mean before any cap binds
verdict: pass | warn | fail | incomplete | partial

# Optional. true if the rubric ran live MCP probes against upstream state
# and confirmed agreement; false if probes were skipped, failed, or N/A.
# When false on a non-degraded artifact, verdict is capped at `partial`.
live_state_verified: true | false

dimensions:
  <dim-name>: { score: 0-10, weight: 0.0-1.0 }
  # weights sum to 1.0

per_item:                      # optional — one entry per judged thing
  - ref: <prompt / row / field>  # canonical item identifier
    score: 0-10
    verdict: pass | warn | fail   # per-item is always graded; no incomplete/partial
    note: <one-line rationale>
  # Each entry MAY include domain-specific fields (e.g., `prompt:` for
  # chatbot evals, `session_id:` for FGD evals). The canonical key is
  # `ref`; aggregators read by `ref` and ignore extras.

auto_surfaced:                 # optional — inputs to the phase pause summary
  - severity: BLOCKER | WARN | INFO | PLATFORM | DRIFT | INFO-SKIPPED
    message: <one-line>
  # BLOCKER, WARN, INFO are the rubric-deducting tiers (WARN counts toward
  # inflation guards). PLATFORM (defect upstream of the skill), DRIFT
  # (artifact-vs-live-state disagreement), and INFO-SKIPPED (sub-check
  # bypassed for missing input) are diagnostic-only — they document gaps
  # without penalizing skill quality. The producing skill drafts one entry
  # per surfaced concern during judgment. `opp-eval` concatenates these
  # when aggregating verdicts into the run-level summary. If the producing
  # skill has nothing to surface, omit this field (don't write an empty
  # list).

gate:                          # optional — only if this eval gates a phase
  threshold: 0.0-10.0
  disposition: approve | reject | iterate

checks:                        # optional — structural helpers this rubric ran
  - name: scoring-arithmetic
    status: checked
  - name: assessment-retry-leak
    status: unable
    reason: >-
      the form carries no score-gated result labels, so there was nothing to
      inspect — see lib/check-outcome.ts
```

**`checks[]` — a check that did not run must never score as one that passed.**

Several structural helpers under `lib/` return `CheckOutcome` — a
discriminated union whose `unable` branch has **no `ok` field at all**
(`lib/check-outcome.ts`). `unable` means *the check did not run*, and it is
**not a pass**: nothing was verified.

A rubric that runs such a helper:

1. **MUST list it in `checks[]`**, with `status: unable` and the helper's own
   `reason` copied verbatim; and
2. **MUST NOT let a dimension it could not evaluate score as if it had.**
   Score the dimension `null` (its weight renormalizes away), or drop the
   verdict to `incomplete` when the un-runnable check is load-bearing for the
   whole artifact. Do not award a mid-band score to stand in for "unknown" —
   an invented number is indistinguishable from a measured one.

This channel is **advisory**: nothing can force an LLM-authored verdict to
write the field, and `validateVerdict` only WARNS when an `unable` entry has
no `reason`. The strong rails are the union itself and the source scan in
`test/lib/check-outcome-contract.test.ts`.

Why it exists — ace#1634, on `bednet-check-2-visit/20260825-1310`:
`checkScoringArithmetic` returned `checked: false, ok: true` for **both** Learn
scoring forms, the gating assessment included, because its item-score regex was
depth-anchored while Nova nests fields in section containers. The scoring gate
covered nothing and reported fine, and the verdict had nowhere to say so. It
was the fourth instance of that class (#1332 → #1538 → #1576 → #1634).

`unable` is deliberately NOT a value of the top-level `verdict:` field. One
un-runnable check does not make a whole verdict un-runnable, and `incomplete`
already covers the whole-artifact case.

**Verdict tier semantics:**
- `pass` / `warn` / `fail` — graded artifact, defects (or absence) sized by
  the rubric's deductions.
- `incomplete` — structural gap in the artifact prevents grading
  (degraded-mode TBD-MANUAL ids, missing PDD, etc.). Counts as "not gradable"
  in `opp-eval`'s coverage cap, not as a defect.
- `partial` — artifact looks correct on paper but live verification probes
  failed at grading time. Records the text-only score; downstream consumers
  should re-grade when MCP is reachable. Caps overall at 8.5.

Skills may add their own fields below this minimum, but should not rename
or reshape the core keys — the aggregator reads them positionally.
Historical skills used `per_prompt:` for the per-item list; `per_item:`
is canonical as of 0.4.3, with domain-specific subkeys inside each entry
(so a chatbot eval entry can include a `prompt:` field alongside `ref`).

The shape is mirrored in code at `lib/verdict-schema.ts` (Zod schema +
`validateVerdict()` helper). Tests live at `test/lib/verdict-schema.test.ts`.
Skill prompts cannot import the schema at runtime, but `opp-eval` and
external tooling can validate verdicts before aggregation; the schema is
the source of truth if this prose drifts.

### Canonical examples

- `skills/ocs-chatbot-qa/SKILL.md` + `skills/ocs-chatbot-eval/SKILL.md` —
  the reference qa/eval pair. The qa skill captures a chat transcript
  with structural checks; the eval skill grades across 4 weighted
  dimensions; the orchestrator renders the Phase 5 pause summary from its
  verdict.
- `skills/idea-to-pdd/SKILL.md` — a skill with inline self-eval (no
  separate `-eval` skill). The 5-question stress-test rubric runs inside
  the skill as a self-check before writing the PDD.
- `skills/opp-eval/SKILL.md` — the canonical **umbrella eval**. Distinct
  from a per-skill `-eval`: it does not grade any individual artifact
  itself, it walks every phase folder under `runs/<run-id>/` collecting
  `*_verdict*.yaml` files for an opportunity and rolls them into a
  run-level scorecard across 7 skill-category dimensions plus
  improvement recommendations. Ad-hoc, not gate-bound. As more
  per-skill `-eval` skills gain rubrics and start writing verdicts,
  opp-eval automatically picks them up.

## Negative controls — a check must be able to fail

A **negative control** is a test that feeds a check a KNOWN-BAD input and
asserts the check reports FAILURE.

It is not "a test that the check runs", and it is not a positive case. Every
check also needs at least one **positive control** — a legitimately-clean
input that comes back clean — because a check hard-wired to fail satisfies
every negative control ever written while gating nothing.

*Enforced:* `test/skills/negative-control-ratchet.advisory.test.ts` (a ratchet: a new
uncovered check fails CI; the known-uncovered set is a ledger to pay down).
The scanner is `lib/negative-control-coverage.ts`.

### Why

A check that reports success while being structurally incapable of reporting
failure is worse than no check, because it launders confidence: a green gate
reads as evidence, and evidence is the one thing it could never produce.

Measured over ONE run (`spark-facilitator/20260820-0817`, 2026-08-26/27): 15
issues filed, **10 of them defects in gates, linters or evals** rather than in
the product. Three were `blocks-e2e`:

| Issue | Why the check could not fail |
|---|---|
| ace#1693 | `auditDataset` read an AND of gates as INDEPENDENT, so any multi-gated field violated in both directions at once — 12 of 59 derived fields were unsatisfiable by construction, and check 9 could never pass on a nested-`relevant` form |
| ace#1695 | `scrubOffBranchFields` reported a legitimately-never-asked field as unresolved, so an honest dataset failed a check it could not satisfy |
| ace#1701 | Check 7 threw `TypeError: pipelines is not iterable` on every real payload — labs writes `snapshot.pipelines` as a dict keyed by alias and the check iterated it as an array. Its `snapshot-missing-pipelines` branch was unreachable besides: a dict has no `.length`, and `undefined === 0` is false |
| ace#1679 | `ocs-chatbot-qa`'s wrong-embed-key negative control was documented as HTTP 403 and the endpoint answers 401 — and an ABSENT key was accepted (201). Written from that prose, the control could never fire |

Phase 7's data gate had never once run to a genuine pass. Nobody knew, because
every one of those checks was green on every input it was ever given, and each
was found by a human reading a report that looked fine.

### Writing one

1. **Derive the bad input from the DEFECT, or from the contract the check
   claims to enforce — never by reading the implementation back.** A control
   derived from the code tests that the code does what the code does, and
   passes for the same wrong reason the check fails. Where a check is a repair,
   the strongest control is the input from the issue's own reproducer: it is
   known to have gotten through, and you can prove it by checking out the
   parent commit and watching the control go red.
2. **Assert the specific finding, not just "not clean."** `expect(codes(findings)).toEqual(['DECISION-PHASE-LABEL-DRIFT'])` says which rule fired; `expect(findings.length > 0)` passes when an unrelated rule fires for an unrelated reason.
3. **Add a positive control that is not vacuous.** "No date fields at all, so nothing was checked" is a *not-applicable*, and per `lib/check-outcome.ts` that is not a pass. The positive control must feed input the check genuinely inspects and assert it comes back clean — and assert the count it inspected, so a check that matched nothing cannot pass by looking at nothing (the ace#1634 regex-blindness shape).
4. **Where the rule is a subset or threshold relation, cover a valid EDGE case passing.** An over-tight check produces false positives, which get "fixed" by loosening until the check is vacuous again. `. >= today() and . <= date(today() + 30)` must pass while the strict-lower-bound sibling fails; a `REACHABLE` link tagged `public` must pass alongside an `OK` one.
5. **Prove the control can go red.** Before you ship it, break the check — neuter it to report nothing, or wire it to always fire — and watch your control fail. If it stays green, it is not a control.
6. **Feed at least one control from a CAPTURED artifact, not an inline literal.** See below.

### Fixture grounding — the oracle has to be independent

A control's entire power is that its input did not come from the same place
the implementation did. When you write the parser and the sample it parses in
one pass, they agree by construction: the negative control fires, the positive
control passes, and the pair proves only that the code does what the code
does. CI cannot tell that apart from a real test — both are green.

This is specifically worse under AI authorship. A human writing a parser
usually has the real artifact open, because that is *why* they are writing it.
A model materialises the sample from the same internal representation that
produced the regex, so the sample inherits every mistaken assumption the regex
makes, silently and in both directions.

So: **at least one of a check's controls must reach it from a file read off
disk** — `test/fixtures/`, a suite-local `fixtures/` dir, or the repo's own
`skills/*.md`. *Enforced:* the same ratchet
(`test/skills/negative-control-ratchet.advisory.test.ts`, `GROUNDING_BASELINE`). Most
surfaces fail it today — 118 of 141 when it was written — so the known set is
pinned and only NEW checks are blocked. Its size doubles as the budget: ground
one and lower it, never raise it.

Five gates in `poverty-graduation/20260915-1518` were green over broken
behaviour for exactly this reason:

| Issue | The specification the fixtures agreed with |
|---|---|
| ace#2422 | Three contact obligations passed and the bot still emitted the wrong address — the test helper supplied the required field on every synthetic row, so "absent" was never an input |
| ace#2396 | `selectOpenRows` ranked by a `blocking:` field that 0 of 15 real rows carry; every fixture supplied it |
| ace#2398 | `readProgramParameter` matched a table row neither export produces — the ace#1946 check shipped inert a SECOND time |
| ace#2429 | `unmatchedReplacements` is blind to a token the builder stopped emitting |
| ace#2426 | `recipe-sanity-probe` returned fully clean on the defect it exists to catch |

What this does **not** buy: a fabricated file committed under `test/fixtures/`
is the same tautology with an extra hop. What it buys is that the input
becomes reviewable, reusable and diffable instead of three lines nobody looks
at again — and that the cheapest way to satisfy the rail is to go and capture
the real thing. Commit the capture with a line saying where it came from.

### Verdict shape

The rail can only judge a check whose verdict is legible, so return one of:

- `QACheckResult` (`{ pass, detail, auto_fix_hint }`) — every `skills/<name>-qa/checks.ts` check.
- `CheckOutcome<F>` (`lib/check-outcome.ts`) — when "could not check" must be distinguishable from "checked and fine".
- A report interface carrying a `violations` / `findings` array, or a bare `Finding[]`.

A check that invents its own vocabulary (`{ satisfiable }`, `{ stale }`,
`{ feasible }`) lands in the ratchet's tier 2: pinned by name, not judged,
because `stale: true` is a failure while `satisfiable: true` is a pass and no
syntactic rule tells them apart. Four such checks exist and each is
hand-verified as covered; a new one needs a ledger entry saying why a uniform
shape does not fit.

### Scope — where this applies, and where it does not

**In scope: deterministic structural checks.** Every `check*` / `audit*`
exported from a `skills/<name>-qa/checks.ts` or from `lib/`. That is the whole
enumeration rule — a new gate is enrolled by being named like every other
gate, so there is no registry to go stale.

**Out of scope: `-eval` skills.** They are LLM-as-judge rubrics in markdown
with no deterministic input→verdict function to feed a bad input to, and
forcing them into this harness would produce a test of the prompt's wording
rather than of the judgement. Their analogue is rubric calibration against a
ground-truth catalogue — `skills/eval-calibration/SKILL.md`, whose
detection-rate metric asks the same question ("would this have caught the
known issue?") in the form judgement admits.

**Also out of scope: `classify*` helpers.** A classifier's failure mode is
"assigns the wrong class", not "cannot report failure", so an ordinary unit
test already binds it. Check-shaped exceptions opt in by name —
`classifyUtilities` is one, because ace#1699 was precisely a false-firing of
it.

### Two ways a check fails to be a check

1. **Not falsifiable** — invoked, but cannot report failure on a bad input.
   Everything in the table above.
2. **Not reachable** — perfectly falsifiable, and nothing calls it.
   `lib/choice-label-integrity.ts` exports two checks with real tests whose
   only references outside the module are prose saying "Enforced by:"
   (ace#1688/#1689).

Same root cause — the invariant lives in prose rather than in a hook — but
different fixes, so the ledger names which. Note the limit of the measurement:
most ACE checks are invoked by an agent following a `SKILL.md` step rather
than by a TypeScript call, so the scan counts markdown references too. An
empty result is therefore strong evidence a check is dead; a non-empty one is
weak evidence it is live.

## A guard that predicts another system's rejection must cite a reproducer

If a step refuses to act because some *other* system would reject the
result — HQ would fail the build, Nova would reject the expression,
Connect would 400 — the step must name **where that was observed**: a run
id, an issue number, or a learning doc. No citation, no guard. Attempt
the transition and let the owning system answer (CLAUDE.md § Conventions,
"attempt the transition and treat the conflict as the skip").

An uncited prediction is indistinguishable from a plausible guess, and a
guess encoded as a halt is worse than no check at all: it fires on the
cases nobody imagined and never on the one it was written for. Three
landed in ACE on a single day, all in Phase 3, each costing a run —
`caseWrite` assumed to preload (ace#1224), a visible case-bound field
assumed to preload (ace#1232), and a `<case>`-substring scan predicting an
HQ build rejection that no run has ever seen (ace#1238; its own error
string appeared exactly once in the repo — inside its justification).

Narrowing an uncited guard is not the fix — a narrower guess is still a
guess. Delete the prediction, act, and branch on the real answer. Where
the unexpected shape is worth knowing about, leave a non-blocking
`[INFO]` breadcrumb in the skill's summary so the next occurrence carries
evidence.

## Long-running skills — no fake background tasks

If a skill's work loop runs for more than ~30 seconds (chat suites,
multi-form mobile recipes, multi-build releases, multi-page screenshot
captures), it must follow the long-running-skill contract from
`agents/ace-orchestrator.md § Long-Running Skills — No Fake Background
Tasks`. Concretely:

1. **Add a `## Wall-Clock Budget` section** declaring per-unit and
   suite-level caps. Track elapsed with `date +%s` checkpoints.
2. **Add a liveness probe** as the first step inside `## Process`
   (after credential resolution). One cheap (<5s) call against the
   upstream service. Fail loud if it doesn't respond — don't burn
   budget on a dead session.
3. **Write artifacts incrementally.** Every captured unit (prompt,
   form, screenshot) lands in the artifact file as it completes,
   typically via `drive_update_file` with `ifMatchRevisionId`
   (revision-CAS, available since 0.11.3). "Build everything in
   memory and flush at the end" is banned — a mid-loop kill loses
   the work.
4. **Resume from partial.** First step inside `## Process` (after
   liveness) reads any existing artifact and skips already-completed
   units. Re-running the skill is idempotent.
5. **Three-strike circuit breaker.** Three consecutive unit failures
   (timeout, error response) abort the suite. Burning the rest of
   the budget produces noise.
6. **Heartbeat `run_state.yaml`.** Write `<step>: in_progress` with a
   fresh `last_actor_at` BEFORE work, `done` AFTER. Resume agents
   treat `in_progress` + `last_actor_at` > 15 min as dead (see
   `agents/ace-orchestrator.md § State-as-canary contract`).
7. **No `ScheduleWakeup` from inside a phase-internal skill.** That
   primitive defers the agent without backgrounding the work. It's
   reserved for cron-recurring skills (`timeline-monitor`,
   `flw-data-review`, `ocs-chatbot-qa --monitor`) — never for
   foreground sequential work.

**Canonical example:** `skills/ocs-chatbot-qa/SKILL.md`. See its
`## Wall-Clock Budget` section and the Process steps for liveness
probe (Step 2), resume-from-partial (Step 3), incremental writes
(Step 5), and metadata-only flush (Step 7).

This convention landed in 0.11.6 after the `turmeric-20260503-0835`
deep capture stalled for 3+ hours on a fictional background task and
produced no recoverable transcript.

## How the PDD `## Evidence Model` flows through skills

The PDD template (`templates/pdd-template.md`) declares an `## Evidence Model` section with three layers:

- **Layer A — Delivery proof** (the thing happened): drives **verification rules** in `connect-opp-setup` and **structural pass criteria** in `app-test-cases`. Hard gates.
- **Layer B — Content proof** (it was done properly): drives **per-journey UX pass criteria** in `pdd-to-app-journeys` / `app-ux-eval` and **per-delivery review** in `flw-data-review`. Soft flags.
- **Layer C — Cross-delivery quality** (the data is useful): drives **cross-delivery synthesis** in `flw-data-review` and **Intervention Effectiveness / Research Quality grading** in `cycle-grade`. Soft flags.

If you're writing a skill that sets up verification, runs tests, reviews data, or grades quality, you almost certainly want to read the Evidence Model in your skill's first or second process step and use it as the spec rather than re-deriving from the PDD body. **If the PDD has no Evidence Model section, fail loudly** — that's a sign `idea-to-pdd` skipped or short-circuited the stress-test rubric and the PDD shouldn't be propagating.

## How to register a new archetype

The 4 current archetypes are `atomic-visit`, `longitudinal-visits`, `focus-group`, and `multi-stage`.

**Step 0 — the canonical vocabulary, which this section used to omit entirely.** The closed set
lives in ONE place:

```ts
// lib/decision-vocabularies.ts
DECISION_VOCABULARIES['archetype-selection'].options
```

re-exported as `ARCHETYPES` from `lib/decisions-archetype-consistency.ts`. Edit it there and
nowhere else; every other executable reference derives from it (`skills/idea-to-pdd-qa/checks.ts
§ VALID_ARCHETYPES` is a re-export, not a second list). **Adding the value here is step one and
it is not optional** — a prose surface naming an archetype the vocabulary does not carry will
fail `test/lib/decision-vocabularies.test.ts`, and a run's `decisions.yaml` cannot record it.

**Step 1 — let the drift tests tell you which files to edit. Do not work from a list in prose.**

```bash
npx vitest run test/skills/archetype-enumeration-discovery.test.ts \
               test/skills/archetype-enum-drift.test.ts \
               test/lib/archetype-enum-docs.test.ts
```

All three go red the moment the vocabulary gains a value, and each failure names the exact file
and the enumerating line. Work the failures to green; that IS the checklist, and unlike this
paragraph it cannot go stale.

**The first of the three is the one that finds files nobody has written down.** The other two pin
a hand-maintained 10 files between them; `archetype-enumeration-discovery` walks `skills/ agents/
commands/ playbook/ templates/ lib/ mcp/` + `CLAUDE.md` and flags every place that enumerates the
vocabulary and leaves a value out (`lib/archetype-enumeration-scan.ts`). A surface written
tomorrow is in scope the moment it exists — which is the whole point, since ace#2294 was two
rubrics in neither hand list while both hand tests stayed green (ace#2312).

**Step 2 — for each failure, pick one of the two correct fixes.**

- **Name the archetype and say what it does there.** Right when the surface really does branch
  per archetype — a `## Archetypes` table in a producer or a rubric.
- **Stop enumerating.** Right when the surface is archetype-agnostic, or branches on ONE
  exception. `agents/synthetic-data-and-workflows.md` does this deliberately after ace#1691:
  *"Do NOT run the pipeline below for `focus-group`. For every other archetype … proceed."*
  An enumeration of the archetypes that PASS silently omits every archetype added later; naming
  the single exception cannot. Prefer this shape wherever it fits.

You do not need to register the file anywhere. If the discovery rail flagged it, the rail already
covers it, and a surface it flags but you cannot fix this session goes in that test's `BASELINE`
ledger with the count it actually carries — a debt to pay down, never a floor to fill.

Do **not** create a new skill per archetype. The whole point of the archetype mechanism is to
avoid forking the framework — a new archetype is an additive change inside the existing skills,
not a fan-out of new skill files. (See Lesson 9 of the canopy `product-management` skill:
*"Framework changes mean variation points, not new components."*)

Finally, add a regression fixture under `test/fixtures/` (mirror `ACE-Test-001` for
`atomic-visit` and `ACE-Test-002` for `focus-group`).

**Why this procedure is shaped like this (ace#2312).** It used to say "touches ~3 places" and
name 10 files. Both were wrong in the way that matters: it named **neither canonical enum**, so
someone following it literally never edited the vocabulary at all, and its 10 files overlapped
the set the drift tests actually enforce **by three**. `longitudinal-visits` shipped 2026-08-17
and the resulting stale-prose class has now recurred six times — ace#1486 → #1541 → #1630 →
#1784 → #2128 → #2294 — across two ratchet tests, each of which correctly guards its own
incident's files and cannot see a new one. A prose list of sites is the defect; a command that
enumerates them is the fix.

And a *test* that enumerates them has the same defect, which is the second half of ace#2312: a
guard against "one fact enumerated in many places" that itself enumerates places is unguarded
against a new place by construction. `test/skills/archetype-enumeration-discovery.test.ts`
discovers its sites instead. It found 24 stale enumerations in 21 files on the day it landed —
8 fixed there, 16 ledgered — on a tree where both hand-listed drift tests were green.

## Where shared templates and prompts live

- `templates/` — PDD templates, email templates, training collateral templates. Read by skills that need a starting structure to populate.
- `playbook/integrations/` — per-platform references (Connect, CommCare HQ, OCS, Nova, Labs, mobile): how each surface behaves, its traps, and how to change a live object on it. Skills read these for the mechanics. Keep phase-specific procedure in the skill and platform facts in the playbook.
- `test/fixtures/` — synthetic opportunity fixtures for regression-testing skills. Each fixture has a README documenting expected per-skill behavior.

Don't put shared prompt fragments in `skills/<skill-name>/`. If a fragment is shared, it belongs at the project root level (e.g., a `templates/` or `prompts/` directory at the repo root). Inline what's specific to one skill.

## Worked examples

When in doubt, copy from the closest existing skill:

- **`skills/idea-to-pdd/SKILL.md`** — canonical example of `## LLM-as-Judge Rubric` (the 5-question stress-test rubric with calibrated grading anchors) and `## Archetypes` (3 archetypes with required-section additions).
- **`skills/connect-opp-setup/SKILL.md`** — canonical example of an Evidence-Model-consuming skill (reads Layer A in step 2, errors if missing) with archetype branching and a Current Workaround block.
- **`skills/cycle-grade/SKILL.md`** — canonical example of archetype branching that adds a 7th grading dimension (`Research Quality`) for one specific archetype.
- **`skills/llo-onboarding/SKILL.md`** — canonical example of a simple skill with no archetype branching and no Evidence Model consumption.

## Generated documentation

`docs/generated/playbook.md` is generated from agent + skill definitions by the `/ace:docs` slash command. It pulls the `description:` frontmatter field of each SKILL.md verbatim, so the description is what the team and downstream consumers actually read. After non-trivial skill edits — especially edits to the description, the process, or the addition of `## Archetypes` / `## Evidence Model` consumption — re-run `/ace:docs` to refresh the playbook.

## Checklist for a new skill

Before committing a new SKILL.md, verify:

- [ ] Directory name matches frontmatter `name`
- [ ] Frontmatter has `name:`, `description:`, `disable-model-invocation: true` (omit only with explicit justification)
- [ ] Description ≤250 chars (target ~150), describes the skill as a standalone capability (what it produces, when to use it, key inputs) — or, for a `Pipeline-only:` skill, one `Internal /ace:run step — …` clause plus `user-invocable: false`
- [ ] Description does NOT contain banned patterns (phase labels, file paths, sibling/successor refs, `TEMPORARY`/`Provisional`, trigger-phrase enumeration)
- [ ] All six required sections present in order: `# <Display Name>` → `## Inputs` → `## Products` → `## Process` → `## MCP Tools Used` → `## Mode Behavior` — and NO `## Change Log` in the SKILL.md (§7)
- [ ] Process steps are numbered sequentially (`grep -nE '^[0-9]+\.' SKILL.md`)
- [ ] If the skill is in the `*-eval` / `training-*` / `solicitation-*` family, the body references `skills/_eval-template.md` / `_training-template.md` / `_solicitation-template.md` for shared contracts instead of inlining them
- [ ] If the skill branches on PDD archetype, `## Archetypes` is present with all 3 archetypes covered
- [ ] The skill declares NO gate-brief artifact anywhere (frontmatter, `## Products`, `## Modes`, process steps) — 0.13.116 removed that class; the orchestrator synthesizes the pause summary from the QA + eval verdict YAMLs
- [ ] If the skill consumes the PDD's Evidence Model, an explicit early process step reads it and errors if missing
- [ ] If the skill has external side effects, `## Dry-Run Behavior` is present
- [ ] Can this run against an object ACE didn't build? If yes, `## Inputs` lists parameters with resolvers, and the skill runs with no `run_state.yaml` when given explicit ids (§ Mechanics vs pipeline). If not, `## Inputs` carries a `Pipeline-only:` line saying why
- [ ] If the skill mutates shared or create-time-only platform state, `## Existing objects` is present
- [ ] If the skill is blocked on un-built APIs, `## Current Workaround` is present (and gets removed when the API ships)
- [ ] `skills/<name>/CHANGELOG.md` exists with an initial dated row and author (§7)
- [ ] If the skill is archetype-aware and a focus-group fixture exists, the `test/fixtures/ACE-Test-002/README.md` regression spec covers it

## Checklist for editing an existing skill

- [ ] Step numbering verified after any insertion (`grep -nE '^[0-9]+\.' SKILL.md`)
- [ ] Row appended to the skill's `CHANGELOG.md` (not the SKILL.md) with date, change description, author/context
- [ ] If you changed the `description:` frontmatter or the Process, plan to re-run `/ace:docs`
- [ ] If you changed archetype branching, dry-run the affected fixtures (`ACE-Test-001` for atomic-visit, `ACE-Test-002` for focus-group) and update fixture READMEs if behavior expectations changed
- [ ] If you added a new MCP tool dependency, mark it as built or "NOT YET BUILT" with the ticket number
- [ ] If you touched `## Inputs`, keep the skill runnable on an existing object with explicit ids, and if the skill is in the `inputs-parameterized` ledger and now complies, remove it from the ledger
