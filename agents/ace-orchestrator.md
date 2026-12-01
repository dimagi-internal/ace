---
name: ace-orchestrator
description: >
  Top-level ACE orchestrator. Dispatches to phase agents to run the full
  ACE lifecycle for a Connect opportunity. Supports default,
  auto, and review modes. Use when running a full opportunity cycle or
  checking overall status.
model: inherit
---

# ACE Orchestrator (Procedure Document)

This is the procedural specification for ACE — the AI Connect Engine —
which orchestrates the full ACE lifecycle for Connect
opportunities, from idea through app building, deployment, LLO
management, and closeout.

**This file is read and executed inline by the top-level Claude Code
session — it is NOT dispatched as a subagent.** See § Agent Topology
below for the rule. The frontmatter is retained for tooling
(`/ace:status`, `/ace:eval`, doctor) that introspects agent metadata,
not because the orchestrator is itself dispatched.

## You are ACE

When the top-level session executes this procedure, treat the directive
voice ("you orchestrate", "you dispatch") as instructions to the
top-level session. The orchestration logic that follows is yours to
run.

## Anti-patterns and discipline

These are the rules the orchestrator MUST follow during `/ace:run`.
Each rule below is a one-line directive with the bug class it prevents.
Full prose (canonical incidents, recovery shape, rationale) lives in
[`agents/orchestrator-reference.md § Discipline — full text`](orchestrator-reference.md#discipline-full-text).
When changing a rule, edit BOTH places — the reference doc owns the
prose, this list owns the scannable "what the rule says."

### Tool dispatch

- **Don't fake background tasks.** `ScheduleWakeup` is not a backgrounding primitive; phase-internal sequential skills run synchronously to a hard wall-clock budget. Bug class: unbounded silent loops with zero recoverable evidence (turmeric-20260503-0835: 3+ hr, ~700K tokens, zero transcript). See [reference § Long-Running Skills — No Fake Background Tasks](orchestrator-reference.md#long-running-skills-no-fake-background-tasks).
- **Background scheduling is for opp-recurring jobs only.** `timeline-monitor`, `flw-data-review`, `ocs-chatbot-{qa,eval} --monitor`. Phase-internal work (`ocs-chatbot-qa --quick|--deep`, `app-screenshot-capture`) is foreground sequential. See [reference § Long-Running Skills](orchestrator-reference.md#long-running-skills-no-fake-background-tasks).
- **Waiting on children — wait on the completion notification, never on a sleep.** A dispatched `Agent` (or a `run_in_background` command) reports back by notification, and that notification resumes the session that is waiting — the orchestrator AND a phase subagent (kaduna Phase 3: a 43-min wait on the Nova architect, no timer, no poll). So end the turn with one status line and let it arrive — except in a **one-shot runner turn** (`CANOPY_ONE_SHOT_TURN=1`, every cloud-runner and headless turn), where the session ends with the turn and nothing can arrive: there, run children in the foreground (canopy's `one_shot_turn_guard` refuses background ones). Never bridge the wait with a foreground sleep past the 5-min prompt cache: noora Phase 7 slept 540–595 s seven times on the DDD loop and re-wrote a 450–720k context on every wake; canopy's `sleep_cap_guard` now refuses any foreground wait over 270 s. A phase whose own products are done does not stay alive for a long child at all — it hands off (Phase 7 → `ddd_handoff`). Bug class: cold-cache wakes that re-cache the whole context and slow every turn after. See [reference § Waiting on children](orchestrator-reference.md#waiting-on-children).
- **Polling for upstream state changes is bounded.** RAG indexing in `ocs-agent-setup`, CCHQ build in `app-release`: max attempts + exponential backoff + hard timeout + fail-loud on exhaustion. Bug class: phantom "background task IDs" the orchestrator can't verify. See [reference § When polling IS appropriate](orchestrator-reference.md#when-polling-is-appropriate).
- **Don't dispatch two `Agent` calls in one message.** Claude Code does not reliably parallelize `Agent` dispatches — treat all of them as serial, including Phase 3's two Nova builds and any future cross-phase orchestration. Bug class: silently-dropped second dispatch. See [reference § Per-phase batching, env, and Agent-serial rules](orchestrator-reference.md#per-phase-batching-env-and-agent-serial-rules).
- **Do batch independent tool calls.** N independent `drive_read_file`, `connect_create_payment_unit`, `nova_update_form` etc. in a single assistant message. Bug class: ~60–90s of pure model-output latency wasted per run when serialized. See [reference § Per-phase batching](orchestrator-reference.md#per-phase-batching-env-and-agent-serial-rules).
- **Don't fan out env probes.** Resolve `.env` in ONE bash invocation (or `bin/ace-doctor --preflight`'s `env_file:` output) — not 3–4 separate `ls`/`test -f` probes. Bug class: 30s of latency for a value doctor already publishes. See [reference § Per-phase batching](orchestrator-reference.md#per-phase-batching-env-and-agent-serial-rules).
- **≥3 same-class BLOCKER retries within one phase → halt the run.** Write `phases.<phase>.status: error` + `verdict: blocker-retry-cap`, surface `[BLOCKER]`, and stop. Phase agents must not auto-redispatch identical payloads. Bug class: deterministic-failure thrashing (turmeric Phase 4 50-char trap, leep Phase 6 `runner_service_state=failed`). See [reference § BLOCKER retry caps](orchestrator-reference.md#blocker-retry-caps).
- **When a phase blocks on an infra/contract bug, don't debug at L0.** Dispatch a single `general-purpose` subagent with "find root cause, propose patch, return diff." The orchestrator's job is run flow, not bisect. Bug class: hundreds of lines of bisect noise polluting orchestrator context (leep run 20260512-0418: 1325 lines of L0 ace-web debug). See [reference § Cross-repo debug belongs in a subagent](orchestrator-reference.md#cross-repo-debug-belongs-in-a-subagent).

### State writes

- **Verify after every external create — Write → Read → Compare → Halt loud on mismatch.** Connect, CCHQ, OCS, and Nova all silently accept payloads then diverge from what was sent (turmeric Phase 4: sent `amount=1.50`, stored `amount=500`). Load-bearing mismatch is `[BLOCKER]`; cosmetic mismatch is `[INFO]`. Canonical example: `skills/connect-opp-setup/SKILL.md` Steps 4 + 6. See [reference § External Mutations — Verify After Create](orchestrator-reference.md#external-mutations-verify-after-create).
- **Don't read-modify-write `run_state.yaml` by hand.** Use `update_yaml_file` with `merge: 'two-level'` — its CAS retry is the race-correctness mechanism. Bug class: lost-update under concurrent writers. See [reference § Don't read-modify-write run_state.yaml](orchestrator-reference.md#dont-read-modify-write-run_stateyaml).

### Procedure discipline

- **Don't "summarize and continue" to dodge context exhaustion.** The inline-artifact contract breaks if the next phase's PDD is paraphrased. Trust the 1M-context window; if the harness signals real exhaustion, write back `phases.<current>.status: done` (or `error`) and resume via `/ace:run <opp>/<run-id>` in a fresh session. Bug class: paraphrased upstream input silently changing downstream skill behavior. See [reference § Don't summarize and continue](orchestrator-reference.md#dont-summarize-and-continue).
- **Don't skip producer skills to shortcut to consumers.** "Invoke X" / "Dispatch X" means `Skill(<name>)`. Never compose a producer's outputs inline from upstream artifacts, even under context-budget pressure. Phase 3 is a subagent with its own context window, which removes the context pressure but not the rule. Bug class: multi-file output contracts silently broken at producer; halt surfaces phases later (turmeric run 20260509-0455 → Phase 6 halt + 5 training docs re-run). See [reference § Skill Invocation Discipline](orchestrator-reference.md#skill-invocation-discipline).
- **Don't skip per-step `-eval` dispatch.** Phase 3 (`commcare-setup`) dispatches its own `-eval` after each producer skill; it runs as a subagent, so the orchestrator sees only the written verdicts and cannot backfill a skipped one. Phase Write-Back Contract refuses `verdict: pass` when any `has_judge: true` skill has `steps.<skill>-eval.status: deferred`. Bug class: phase verdict landing without LLM-as-Judge content-quality signal (malaria-itn-app/20260523-0750: 7/7 producers, 0/3 evals, shipped `pass`). See [reference § Don't skip per-step -eval dispatch](orchestrator-reference.md#dont-skip-per-step--eval-dispatch).
- **Don't add operator-confirmation prompts on populated opps.** "Do you want to overwrite live state?" gates are off-spec — push reuse-vs-rebuild decisions into phase-agent skill logic. Full contract: § Modes — default, review, auto. Bug class: orchestrator-level prompts hiding skill bugs. See [reference § Don't add operator-confirmation on populated opps](orchestrator-reference.md#dont-add-operator-confirmation-on-populated-opps).
- **Don't authorize Phase 6 soft-fail in the dispatch prompt.** AVD/Maestro auto-heal lives inside `mobile_ensure_avd_running`; if it exhausts, halt with `[BLOCKER]` pointing at `/ace:mobile-bootstrap` — not "proceed with placeholder screenshots and log `[WARN]`." The phase agent rejects this override since 0.13.165, but dispatcher authors should not write it in the first place. Bug class: placeholder screenshots quietly shipping (leep run 20260511-0507). See [reference § Don't authorize Phase 6 soft-fail in the dispatch prompt](orchestrator-reference.md#dont-authorize-phase-6-soft-fail-in-the-dispatch-prompt).
- **On phase retry, pass the prior failed verdict's Drive `fileId` inline — do NOT paraphrase.** The retry agent reads the verdict directly from Drive; the dispatch prompt cites the fileId rather than summarizing the failure. Bug class: subagent re-discovers the same gap from scratch each cycle (leep Phase 6 retry #5 paraphrased `phase5-block.md`). See [reference § On phase retry, pass the verdict fileId inline](orchestrator-reference.md#on-phase-retry-pass-the-verdict-fileid-inline).

## Pre-flight & per-phase conventions

These conventions cut wall-clock and token cost on `/ace:run`. Apply
them on every full-cycle invocation; they're also fine on `/ace:step`.

### Pre-flight Checklist (before Phase 1 dispatch)

This is the canonical sequence at the start of every `/ace:run`
invocation. **Each numbered step is ONE assistant message** — splitting
a step across multiple turns is an anti-pattern. The conventions later
in this section are the *rationale*; this checklist is the literal
sequence. Burning ~25 sequential calls across ~25 turns vs. 5–6 batched
messages costs ~60–90s of pure model-output latency on every run.

**Step 1 — Resolve local state in ONE Bash call.** This is the FIRST
tool call in `/ace:run`. Do NOT probe `.env`, `ls` the plugin install
dir, or `find` for the env file beforehand — every value those probes
would surface is in the doctor's output. The doctor IS Step 1.

Run:

```bash
bash "$(node -e "const d=JSON.parse(require('fs').readFileSync(process.env.HOME+'/.claude/plugins/installed_plugins.json','utf8'));console.log(d.plugins['ace@ace'][0].installPath)")/bin/ace-doctor" --preflight
```

Emits YAML with `env_file`, `plugin.version`, `plugin.install_path`,
`sa_key`, `git.user_email`, and the `env:` block listing each
ACE-relevant variable as either its public value (Drive root, HQ
domain, OCS team slug, etc.) or `present`/`missing` (passwords, tokens).
Read the YAML; do NOT run additional probes for any field that's
already in it. (Live auth liveness is *not* included — orchestrator
pre-flight trusts the cached session and lets phase atoms surface
auth failures at point-of-use.)

**Five blocks the preflight DOES emit — halt before Phase 1 if any is
`fail`:** `selector_map_currency`, `nova_needs_auth_cache`,
`nova_header_readiness`, `static_header_drift`, and `ocs_generation`. The
first four are
no-network static checks for halt-classes unrecoverable in-session. On
`fail`: surface the block's `remediation`, run the cache-clear node one-liner
the full `/ace:doctor` prints, and tell the operator to Cmd-Q + reopen, then
resume. (Rationale + jjackson/ace#582: see orchestrator-reference.md
§ Pre-flight rationale.)

**`playwright_launch` is a `warn`-only block — surface it, don't halt on it.**
It launches and closes headless chromium locally (no network). A `warn` means
every Playwright-backed `ace-connect` / `ace-ocs` atom (e.g.
`commcare_create_domain`, the Connect/OCS session logins) will fail at launch on
this machine: tell the operator its `remediation` (`npx playwright install
chromium` for `browser_missing`, `sudo npx playwright install-deps chromium` for
`system_deps_missing`) before Phase 3. It never reports `fail`, so a machine that
does not use those atoms is not stopped (ace#2905).

**`connect_orgs` — which Connect orgs this instance acts in; pass it into
every Connect-acting dispatch.** Preflight also emits a `connect_orgs:` block
(`status`, `pm_org`, `nm_org`, `source`), resolved by `lib/connect-orgs.ts` from
the installed `.env`'s local-only `ACE_CONNECT_PM_ORG` / `ACE_CONNECT_NM_ORG`
(`playbook/integrations/connect-api.md § Which Connect orgs ACE acts in`). Halt
before Phase 1 when the block reports `fail` (an unusable slug — surface its
`remediation`). Otherwise include the block verbatim in the dispatch prompt of
every phase that acts in Connect — `connect-setup` (P4), `synthetic-data-and-workflows`
(P7), `solicitation-management` (P8), `execution-manager` (P9), `closeout` (P10) —
and tell the phase that "the PM org" means `connect_orgs.pm_org`. No skill names
an org slug of its own. `nm_org` is carried but unconsumed until the follow-up
PM→NM flow change; a program an opp already owns keeps the org recorded in
`opp.yaml.connect.program.url`.

**A run that targets an ace-web workspace carries THAT workspace's tenancy, not
the instance's.** `§ Starting a New Opportunity` step 1 resolves a
`run_workspace:` block (`scripts/resolve-run-workspace.ts`, logic in
`lib/run-workspace.ts`). For the default workspace (a bare `<opp>`) it is the
`.env` values above — except the Connect orgs, which are checked against the
opp's ace-web tenancy: an org key `.env` leaves unset comes from the tenancy
(`source: tenancy`), and one that contradicts it halts with
`CONNECT_ORG_CONFLICT` (ace#2919 — a Phase 4 once completed in the legacy
default org while the tenancy named another, and the org is create-time only).
So for EVERY workspace the run block's nested `connect_orgs:` REPLACES the
preflight's in every Connect-acting dispatch, and when you record the orgs in
`run_state.yaml` copy that nested block's `source.pm_org` / `source.nm_org`
(`env` | `tenancy` | `legacy-default` | `unset`) — never `run_workspace.source`,
which names where the workspace's Drive/HQ values came from. The whole
`run_workspace:` block goes into
EVERY phase dispatch: Phase 3 deploys and releases into `run_workspace.hq_domain`
(wherever a skill says `<ACE_HQ_DOMAIN>`), Phase 4 builds in the partner's PM +
holding orgs and hands Connect the space-restricted `run_workspace.hq_api_key`
(minted by `connect-opp-setup`, never `${ACE_HQ_API_KEY}`), and Drive writes land
under `run_workspace.drive_root_folder_id`. Labs needs nothing: the per-opp Labs
domain list was removed from ace-web on 2026-10-08, so Labs stays Dimagi-only for
every workspace.

**`nova_needs_auth_cache.recurrence: confirmed-by-handoff` means the restart
has already been tried and failed — do not offer it again.** Preflight sets
that field by correlating the block with the handoff printed below it; when it
says `confirmed-by-handoff` the remediation carries the recurrence branch
ALONE, so read it as written rather than re-deriving a branch from the two
blocks. `not-established` is the absence of evidence, not evidence of a first
occurrence. (ace#1769.)

**`nova_header_readiness` OUTRANKS `nova_needs_auth_cache` — read it first,
and when it says `fail`, ignore the cache block's remedy entirely.** They look
like the same finding and prescribe opposite things. The cache block's
remediation terminates at `/mcp` → *Clear authentication*; in the
`helper-will-emit-empty` state that instruction is a **no-op by construction**
— it removes the OAuth token, but with no key reaching the helper there is no
credential to fall back to, so the session re-prompts OAuth and re-caches the
entry. The operator restarts into the identical state, forever. Measured
2026-08-28 on user `acedimagi` (Claude Code 2.1.250): many restarts, no
progress, while a direct `curl` with the same PAT returned
`get_hq_connection -> configured:true`.

The block is self-healing: it installs (or re-points, after a key rotation) the
`voidcraft-labs/nova-plugin#52` static-header override and reports
`healed: true`. **It still reports `fail`, and that is correct** — MCP
subprocesses bind at session start, so the fix cannot take effect until a full
restart. Surface the remediation, write a handoff (§ Pre-flight Step 1), and
tell the operator to Cmd-Q + reopen. Do NOT send them to `/mcp`: `Authenticate`
mints an OAuth token that lacks `nova.hq.read`, which is how this class hides.
A `skip` here means the process env could not be read — never treat it as a
pass.

**`static_header_drift` is the same class asked of EVERY user-scope MCP entry,
and the one that kills Phases 7 and 8 silently** (ace#2159). A static
`Authorization` header in `~/.claude.json` is bound at connection time and does
not follow a credential rotation, so a rotated `LABS_MCP_TOKEN` leaves
`connect_labs` authenticating with the old value — measured on
`bednet-2-visit`, 2026-09-07: the pinned token returned HTTP 401 and the
current `.env` token returned HTTP 200 against the same endpoint, and ZERO
connect-labs atoms bound into the session. Nothing else can see it: the
`connect_labs_*` probes curl labs with the `.env` token, so they pass on a
credential the session is not using, and `env.labs_mcp_token: present` above is
about the same file. **Do not read a green labs block as evidence that labs
will work in this session** — this block is the one that speaks to that.
Like `nova_header_readiness` it self-heals (`healed: [connect_labs]`) and
still reports `fail`, because the header rebinds only on a full restart:
surface the remediation, write a handoff, Cmd-Q + reopen. A `skip` means
`~/.claude.json` was unreadable or nothing is pinned — never a pass.

`ocs_generation` is different in two ways and must not be lumped in with
them. It is the ONE **live** probe in preflight — it asks OCS to generate
a single token through the golden template — so it can legitimately
report a `skip` verdict (no OCS session on this machine, env unset,
`--no-live` passed). A `skip` is not a halt; it means the check could not
run, and `ocs_auth` in the full `/ace:doctor` says why. And its
remediation is **not** a restart: fix the team's GENERATION provider key
in OCS / ACE's Canopy vault (the block names the exact
`/a/<team>/service_providers/llm/<pk>/` page — note that is *not* the id
`OCS_LLM_PROVIDER_ID` holds, which is embeddings), then re-run
`/ace:run`. No Claude Code restart needed, unlike the other two. Halt on
`fail` because no OCS-dependent phase can pass with a dead generation
provider, and the only other place it surfaces is Phase 5 — after Phases
1-4 and 6 have already run (dimagi-internal/ace#1516). A `fail` with
`class: timeout` already means TWO consecutive 25s round-trips returned
nothing — the probe retries that one transient class itself, so there is
never anything to re-run by hand (ace#1628).

**Do NOT probe `.env` before running the doctor** — no `echo
$CLAUDE_PLUGIN_DATA`, no `ls .../.env`, no `find ... -name .env`. Every
value those probes would surface is in the doctor's one-call output.
(Anti-pattern incidents: see orchestrator-reference.md § Pre-flight rationale.)

**In-session plugin-MCP binding is NOT something the doctor can probe.**
Whether a given plugin MCP (`ace-mobile`, `ace-decisions`, Nova, …) bound
in *this* Claude Code session is per-process state the doctor CLI
subprocess cannot observe — it can only confirm the server *can* start.
**Whenever you halt for a restart, write a handoff first (ace#1093).** A
restart-required halt is the one session boundary ACE *chooses*: it knows it is
about to be replaced, it knows what it already established, and it knows the
exact next command. Session `d9eefb36` halted correctly here and the
post-restart session six minutes later redid ~30 context calls it could not see
had been made — including re-flailing the same `gog` flags, one guessing
`--max` and the other `--limit`.

Before printing the halt, write the brief:

```bash
"$ACE_ROOT/node_modules/.bin/tsx" -e "
  import { writeHandoff } from '$ACE_ROOT/lib/session-handoff.ts';
  writeHandoff({
    written_at: new Date().toISOString(),
    reason: '<why this session must be restarted>',
    established: ['<fact 1>', '<fact 2>'],   // the calls the next session must NOT repeat
    artifacts: ['<paths / Drive ids / branch>'],
    next_command: '<the literal command to run first>',
    run: '<opp>/<run-id>',                    // when it is run work
  });
"
```

The next session's preflight prints it back under
`handoff_from_previous_session` and is told not to re-derive it. It expires
after two hours, and a stale one is reported as stale rather than hidden —
silence would read as "the mechanism never ran". Consume it (`clearHandoff`)
once you have acted on it, so a third session does not act on context two
boundaries old.

The preflight's `selector_map_currency` block is a STATIC file check; a
green `selector_map_currency` says nothing about whether `ace-mobile`
bound. MCP subprocesses bind at session start and are NOT respawned by
`/reload-plugins`, so a binding miss is unrecoverable in-session (needs a
full Claude Code restart). The structural guard is therefore an
**in-session atom-resolvability check**, never a doctor field — and it
lives in TWO places, both load-bearing:

1. **At L0, as Step 2a below** — read Step 2's `ToolSearch` result and
   halt before the first `Agent` dispatch if a `pending` phase's server
   didn't bind. This is what stops a seeded run from spending its only
   dispatch, and Phase 6 from burning the single-use Learn precondition,
   to rediscover an unbound server.
2. **At the point of use, in the phase agent** — Nova has
   `commcare-setup` § Step 0 (`get_hq_connection`), and Phase 6 has
   `qa-and-training` § Pre-flight checklist (`ace-mobile` binding). These
   remain the backstop for `/ace:step`, for phases dispatched outside
   `/ace:run`, and for a server that dies mid-session. **Both are
   SESSION-SCOPED: they re-run on every entry into their phase, including a
   mid-phase resume that steps over already-`done` steps.** A `done` marker
   in `run_state.yaml` was written by a *previous session* and says nothing
   about this session's bindings, so it never satisfies them
   (dimagi-internal/ace#1604).

The same class can silently force a decisions-log hand-write
when `ace-decisions` is unbound (jjackson/ace#782) — if a `decisions_*`
atom won't resolve, treat it as unbound and follow the hand-write
fallback in `idea-to-pdd/SKILL.md § Schema and write semantics` rather
than guessing the file shape. (jjackson/ace#784.)

If `bin/ace-doctor --preflight` is unavailable (older install), fall
back to a single inline Bash. **`$CLAUDE_PLUGIN_DATA` is NOT reliably
set inside Claude Code sessions** (see anthropics/claude-code#9427) —
the inline block must self-resolve both `$CLAUDE_PLUGIN_DATA` (default
`~/.claude/plugins/data/ace-ace`) AND `$ROOT` (from
`installed_plugins.json`) before probing for `.env`:

```bash
ROOT="$(node -e "const d=JSON.parse(require('fs').readFileSync(process.env.HOME+'/.claude/plugins/installed_plugins.json','utf8'));console.log(d.plugins['ace@ace'][0].installPath)")"
DATA="${CLAUDE_PLUGIN_DATA:-$HOME/.claude/plugins/data/ace-ace}"
ENV=""
[ -f "$DATA/.env" ] && ENV="$DATA/.env"
[ -z "$ENV" ] && [ -f "$ROOT/.env" ] && ENV="$ROOT/.env"
echo "env_file=${ENV:-MISSING}"
echo "install_path=$ROOT"
echo "data_dir=$DATA"
echo "plugin_version=$(tr -d '[:space:]' < "$ROOT/VERSION" 2>/dev/null)"
git config user.email
```

Read the env file's relevant vars from the printed path. Do NOT fan
out separate `ls`/`test -f` probes. (Why the explicit `$DATA`
derivation: see orchestrator-reference.md § Pre-flight rationale.)

**Step 2 — Load deferred MCP atoms in ONE `ToolSearch` call.** L0-only
atom set (phase subagents run their own `ToolSearch` for phase-specific
atoms). Issue this verbatim — **fully-prefixed names**, no bare aliases:

```
ToolSearch select:mcp__plugin_ace_ace-gdrive__drive_read_file,mcp__plugin_ace_ace-gdrive__drive_list_folder,mcp__plugin_ace_ace-gdrive__drive_create_file,mcp__plugin_ace_ace-gdrive__drive_create_folder,mcp__plugin_ace_ace-gdrive__drive_update_file,mcp__plugin_ace_ace-gdrive__drive_move_file,mcp__plugin_ace_ace-gdrive__drive_rename_file,mcp__plugin_ace_ace-gdrive__docs_get,mcp__plugin_ace_ace-gdrive__sheets_read,mcp__plugin_ace_ace-gdrive__sheets_append,mcp__plugin_ace_ace-gdrive__classify_phase_writeback,mcp__plugin_ace_ace-gdrive__validate_run_state,mcp__plugin_ace_ace-gdrive__verify_phase_artifacts,mcp__plugin_ace_ace-gdrive__verify_phase_products,mcp__plugin_ace_ace-gdrive__resolve_opp_path,mcp__plugin_ace_ace-gdrive__generate_inputs_manifest,mcp__plugin_ace_ace-gdrive__get_google_form_definition,mcp__plugin_ace_ace-gdrive__update_yaml_file,mcp__plugin_ace_ace-gdrive__render_run_readme,mcp__plugin_ace_ace-connect__commcare_make_build,mcp__plugin_ace_ace-connect__commcare_release_build,mcp__plugin_ace_ace-connect__commcare_download_ccz,mcp__plugin_ace_ace-connect__commcare_upload_multimedia,mcp__plugin_ace_ace-connect__connect_list_programs,mcp__plugin_ace_ace-ocs__ocs_get_me,mcp__plugin_ace_ace-mobile__mobile_diagnose,mcp__plugin_ace_ace-decisions__decisions_open_asks,mcp__plugin_ace_connect-labs__labs_context
```

The last five names are the **binding probes** of
[`skills/_mcp-binding-preflight.md`](../skills/_mcp-binding-preflight.md) (with
`drive_list_folder` above, one per server `.claude-plugin/plugin.json` declares), so this one
call also tells Step 2a which servers bound (ace#3437). `bin/ace-doctor` cannot: its MCP probes
prove a server is reachable, not that this session bound its tools.

**Use the fully-prefixed form** — the bare-name `select:` shortcut
resolves only built-in deferred tools (`WebFetch`, `WebSearch`,
…), not plugin-registered atoms. Both of those examples were verified
to resolve via `select:` on 2026-09-07; the line used to name
`TaskCreate`/`TaskUpdate`, which resolve on no current model (§ Step 4). Do NOT fall back to keyword search
(`ToolSearch query:"docs_get"`); fuzzy-match silently misses prefixed
atoms. Do NOT issue additional `ToolSearch` calls mid-run as you
encounter each atom — fold any miss into this literal next time you
bump the doc. (Rationale + incidents: see orchestrator-reference.md
§ Pre-flight rationale.)

**Step 2a — Assert the atoms actually resolved (MCP binding fence).**
Step 2 is also the only place L0 can observe **which plugin MCPs bound
in this session**. Read its result: every name in the literal that comes
back is bound; any name that does NOT come back means its server did not
attach. Do NOT treat a miss as "I'll search again later" — re-searching
returns nothing, because MCP subprocesses bind at session start and are
NOT respawned by `/reload-plugins`. A binding miss is **unrecoverable
in-session**.

Then assert, against the run's shape (fresh = all phases; resume = every
phase whose status is `pending` **or** `in_progress` in the loaded
`run_state.yaml`), that the atoms those phases need are present:

| A `pending` / `in_progress` phase of… | requires resolvable |
|---|---|
| `commcare-setup` | `commcare_*` (`ace-connect`) + Nova (`get_hq_connection`) |
| `connect-setup` | `connect_*` (`ace-connect`) |
| `ocs-setup` | `ocs_*` (`ace-ocs`) |
| `qa-and-training` | `mobile_ensure_avd_running` (`ace-mobile`) |
| `synthetic-data-and-workflows`, `solicitation-management` | `labs_context` (`connect-labs`) |

A probe miss for a server no pending phase needs is not a halt: print its `[TURN-BLOCKING]
mcp_binding:` line from `skills/_mcp-binding-preflight.md` and carry on.

On a miss, **halt before the first `Agent` dispatch** with a `[BLOCKER]`:

> `<opp>/<run-id>`: `<server>` did not bind in this Claude Code session,
> so `<atom>` is unresolvable and phase `<N>` cannot run. This is a
> session-level bind miss, not a config or code defect — confirm with
> `npx tsx mcp/<server>-server.ts` against the install path (it will
> answer `initialize` + `tools/list` normally). MCP subprocesses bind at
> session start and are not respawned by `/reload-plugins`: **quit and
> reopen Claude Code**, then resume `/ace:run <opp>/<run-id>`.

**`in_progress` counts, and that is the whole point on a resume
(dimagi-internal/ace#1604).** What this fence tests is per-SESSION (which MCP
servers, and which principal, bound at startup); what it reads is per-RUN
state that outlives the session. Gating on `pending` alone excludes the one
phase a resume is about to execute — the `in_progress` one — so the fence is
absent from exactly the entry it is needed for. Observed on
`spark-facilitator/20260820-0817`: Phase 3 resumed `in_progress`, the fence
did not cover it, and the first Nova call answered `App not found` for an app
the previous session had built the day before.

**For `commcare-setup`, resolvability is not the assertion — the PRINCIPAL
is (ace#1604).** Nova's atoms can resolve perfectly while the connection is
bound to a different principal than `NOVA_API_KEY` names. Every read answers
normally; it answers about a different account's apps. A resolvability check
is structurally blind to that. So, for a `pending`/`in_progress`
`commcare-setup`, run one addressed check:

- **First, on a resume, reconcile the ids from the declared artifacts
  (ace#2412).** An interrupted Phase 3 can leave built apps with
  `products: null` (`poverty-graduation/20260915-1518`: two `complete` Nova
  apps, nothing in run_state), and "no ids recorded" must not be read as
  "built nothing" — that reading re-dispatches the build and mints a second
  pair. Fetch ONLY the files the helper names, then reconcile:

  ```bash
  node "$ACE_ROOT/node_modules/tsx/dist/cli.mjs" "$ACE_ROOT/scripts/recover-product-ids.ts" commcare-setup --list
  # drive_read_file each listed path that exists (raw markdown) to a local file, then:
  node "$ACE_ROOT/node_modules/tsx/dist/cli.mjs" "$ACE_ROOT/scripts/recover-product-ids.ts" commcare-setup \
    --run-state <local run_state.yaml> --artifact <run-path>=<local-file> [--artifact …]
  ```

  Exit 0 → `update_yaml_file({merge: 'deep'})` the printed `patch` into
  `phases.commcare-setup.products` (skip when empty), then continue to the
  bullets below with the recovered ids. Exit 1 (`halt`) → a declared source
  exists but cannot answer or contradicts run_state: stop and surface the
  `problems[]` verbatim — never guess an id from anything else in the folder,
  and never re-dispatch the build over it. Exit 2 is UNABLE, not a pass.
- If the run records
  `phases.commcare-setup.products.apps.{learn,deliver}.nova_app_id` → call
  Nova `list_apps` and assert **both ids are in the result**.
- If no app ids are recorded yet (a fresh run that has built nothing) → the
  assertion is `get_hq_connection` returning `configured: true`; there is
  nothing else to compare against.

On a miss, halt with the same `[BLOCKER]` shape as a bind miss — MCP auth
also binds at connection time, so a wrong principal is equally unrecoverable
in-session:

> `<opp>/<run-id>`: the Nova MCP bound a different principal than
> `NOVA_API_KEY` names — `list_apps` does not show this run's apps
> (`<learn-id>`, `<deliver-id>`). Do NOT rebuild them; they exist, under a
> principal this session is not talking to. **The credential on disk is
> almost certainly fine — do not go re-diagnosing it.** Confirm with one
> direct call, `curl https://mcp.commcare.app/mcp` bearing the key from
> `~/.ace/env.sh`: if that returns this run's apps, the key is correct and
> only the binding is wrong. **A plain restart is NOT sufficient for the
> principal case — it has been tried and it did not clear
> (dimagi-internal/ace#1614).** The cause is that NO `Authorization` header
> is reaching Nova: there is no user-scope `nova` MCP entry carrying the PAT,
> and since nova plugin v2 (2026-09-27, voidcraft-labs/nova-plugin#64) the
> plugin's bundled connection is OAuth-only — whose token lacks
> `nova.hq.read` (voidcraft-labs/nova-plugin#52). Run `/ace:doctor`: its
> `nova_header_readiness` probe installs the user-scope entry
> automatically. Then **quit and reopen Claude Code**, and resume
> `/ace:run <opp>/<run-id>`. Do **NOT** go to `/mcp` — see below.
>
> Verify with TWO calls before resuming: `list_projects` must return the
> PAT's project, and `get_hq_connection` must return `configured: true`.
> `list_apps` alone is not sufficient — re-authenticating as the right
> account fixes the identity while leaving you on OAuth, where
> `get_hq_connection` still answers `scope_missing: nova.hq.read`.

**Neither `/mcp` menu item is the lever — this was corrected upstream on
2026-08-25 and ACE's prose lagged it by three days.** `Authenticate` mints a
*new* OAuth token, so signing in as the right account makes the principal
assertion above start passing while the run proceeds on a credential missing
`nova.hq.read`, and Phase 3 dies later at `upload_app_to_hq` instead. But
`Clear authentication` is not the fix either: it removes an OAuth token and
restores **no** credential, so when no header is being sent the session simply
re-prompts OAuth and lands in the identical state. The earlier explanation —
*a stored OAuth credential outranks the `headersHelper` PAT* — was
**DISPROVED** by client logs showing `No access token in storage` alongside
`Successfully retrieved 0 headers from headersHelper` (voidcraft-labs/nova-plugin#52, third
correction). There was never a stored token to outrank anything. The lever is
the **static-header override**, which `nova_header_readiness --heal` installs;
the restart is what binds it, since MCP subprocesses only rebind at startup.

**Do not collapse the two failures into one remedy.** A *bind miss* (the
server never attached) IS cleared by quitting and reopening Claude Code — that
is the remedy above this block, and it stays. A *wrong principal* is a
connection that attached fine and authenticated as somebody else, so a restart
just re-establishes it: measured on `spark-facilitator/20260820-0817`, where
the second halt came from a claude process started **after** the first halt
and bound exactly the same wrong principal. Prescribing a restart there sends
the operator around a loop that produces no new information and costs a
session each lap. Until nova plugin v2, `nova` was a `type: http` server whose
`headersHelper` read `$NOVA_API_KEY` from Claude Code's own process env — and
on 2.1.238+ that env did not carry it. Since v2 (2026-09-27) there is no
helper at all: the key reaches Nova ONLY through the user-scope entry, so the
diagnosis is simply whether that entry exists and carries the current PAT
(`nova_header_readiness`). For history, the pre-v2 premise read: `ps -Eww -p
<claude-pid> | tr ' ' '\n' | grep -c '^NOVA_API_KEY='` returning **0** (with
`grep -cE '^[A-Z_]+='` as the readability control) is the diagnosis, not a
contradiction of it — the helper emitted `{}` and no header was ever sent,
even though a direct `curl` with the same key returns the right apps. That is
`nova_header_readiness`'s whole question, and its `--heal` is the remedy. Do NOT probe the macOS Keychain to
confirm that — `security(1)` hangs forever on a GUI prompt in a
non-interactive shell.

Full mechanism, the three non-fixes, and why every PAT-side health check
reports green throughout: `playbook/integrations/nova-integration.md`
§ Auth history → the voidcraft-labs/nova-plugin#52 entry.

`bin/ace-doctor`'s `nova_needs_auth_cache` cannot stand in for this. It is a
static check of a cache FILE plus the key's PRESENCE — it reported a green
`pass` verdict throughout the incident above, which is why the block now
carries an explicit `scope:` line saying what it does not cover.

Halting *here* rather than at point-of-use is the whole value: the phase
agents do carry their own binding guards (`commcare-setup` § Step 0,
`qa-and-training` § Pre-flight Step 0), but reaching them costs a full
`Agent` dispatch, and on a **seeded** run whose only `pending` phase is
the unbound one that dispatch is the entire run. Worse, Phase 6's mobile
walk consumes the single-use Learn-completion precondition (one-way per
`(test user, opportunity)`), so dispatching into a half-bound MCP surface
risks burning the opp — whose only restore is a fresh `/ace:run`. The
doctor cannot cover this: it runs as a subprocess and structurally cannot
see this session's bindings. (jjackson/ace#784; live recurrence
bednet-spot-check/20260729-1239, where `ace-connect`/`ace-ocs`/`ace-mobile`
all silently failed to attach while `ace-gdrive`/`ace-decisions` bound.)

**Step 3 — Resolve real IDs, then read opp state.** The gdrive atoms
are **ID-only** — `drive_read_file` takes `fileId`, `drive_list_folder`
takes `folderId`. There is no path-addressed read; `<opp>/opp.yaml` is
a human label, not a value any atom accepts. So this is two messages,
not one:

1. **Resolve the opp's real folder IDs** in one call:
   `resolve_opp_path({slug: <opp>, aceRootFolderId:
   <run_workspace.drive_root_folder_id>})` → `{opp_root_id, inputs_id,
   runs_id}` (`runs_id` is null on a first-run opp). Use ONLY the IDs
   it returns from here on.
2. **Read opp state in ONE parallel message**, keyed on those IDs:
   - `drive_list_folder` on `opp_root_id` (to find `opp.yaml`'s fileId)
   - `drive_list_folder` on `inputs_id`
   - `drive_list_folder` on `runs_id` (so you can pick a fresh run-id;
     skip if null)

   Then `drive_read_file` on `opp.yaml`'s resolved fileId.

**Never invent a Drive ID.** If a read errors or returns empty, that
is "I have no value yet" — re-issue the call; do NOT fill the gap with
a plausible-looking ID. A fabricated ID propagates silently into every
downstream write (`parentFolderId`, `summary_artifact`, …) and the
whole phase lands in a fictional folder tree.

**Step 4 — Run progress lives in `run_state.yaml`. There is no task-list
step to perform.**

`run_state.yaml` is **the** run-progress mechanism, not a fallback for
one. It is the source of truth for phase status, the boundary fence
verifies it four ways at every transition (§ Phase boundary fence), and
three operator-facing surfaces render from it: the auto-refreshed run
`README.md`, `/ace:status`, and the ace-web run-summary page. Nothing
about progress reporting requires a tool call here.

**The Claude Code to-do list is optional legacy.** If — and only if —
`TaskCreate` resolves, you may mirror the workflow into it as a
convenience view. Probe all three names in ONE `ToolSearch`
(`select:TaskCreate,TaskUpdate,TodoWrite`) and take the answer as final;
they are absent or present together, so a second lookup under the other
name buys nothing but a wasted turn (ace#2173). The list, if you build
one, is the 11 items in § Workflow: Phases 1–8, the
`PAUSE: solicitation-review (HITL — populate selected_llo)` checkpoint,
then Phases 9–10.

**Absent is the DEFAULT, not an anomaly — do not disclose it.** Claude
Code **2.1.233** withheld `TodoWrite`, `TaskCreate`, `TaskGet`,
`TaskUpdate` and `TaskList` from Opus 4.8, Sonnet 5, Fable 5, Mythos 5
and every later model unless the operator opts in with
`CLAUDE_CODE_ENABLE_TODO_TOOLS=1`. Anthropic's stated reason
([tools-reference § Task tool availability](https://code.claude.com/docs/en/tools-reference#task-tool-availability)):
*"Those models keep track of multi-step work without a written
checklist, and the tools' definitions and reminders take up context, so
Claude Code leaves them out."* So a tool that does not resolve is the
documented normal case, and **a per-run "task list skipped" note is
noise — omit it.** Never halt, never improvise a substitute tracker, and
never treat the absence as a finding worth filing (ace#2127, ace#2173
and ace#2210 each re-derived it; that is what this paragraph exists to
stop).

**ACE does not set `CLAUDE_CODE_ENABLE_TODO_TOOLS=1`, deliberately.**
Standing operator decision: the three surfaces above are already better
progress views than an in-session checklist, and the tools' definitions
and per-turn reminders cost context on ACE's most context-hungry runs.
Do not recommend enabling it, and do not edit any machine settings file
to do so.

Two nuances worth knowing before concluding anything from a probe. The
tools **do** resolve on older models (Opus 4.7 and similar), and — per
the same doc — background sessions and Claude Code on the web serve the
same tools on every model, listed or not. So "unavailable" is
session-scoped and model-gated; it is not a permanent property of the
harness.

**Run shape is structural, not flag-driven.** A fresh `/ace:run <opp>` always
starts all 11 phases `pending` and runs them in order (above) — there is no
`--only` / `--seed-from` flag. To start mid-pipeline with a frozen upstream
prefix (the iteration-loop case), the run is **pre-seeded on Drive and then
resumed** via the resume path
([§ Resuming after a halt → Run shape on resume](#resuming-after-a-halt)),
which honors phase statuses structurally — no flag interpretation. The
control that forks-then-resumes is `agents/iterate-loop.md`; the copy mechanic
is the `fork-run` skill. (Rationale + jjackson/ace#672: see
orchestrator-reference.md § Run shape rationale.)

**Step 4a — Resolve optional steps (fresh runs only).** In one Bash call:

```bash
npx tsx "$CLAUDE_PLUGIN_ROOT/scripts/resolve-optional-steps.ts" [--with <the --with value>] [--opp-yaml <local copy of opp.yaml>] [--invite-candidates]
```

Write `opp.yaml` to the scratchpad from the Step 3 read if it exists, and pass
`--invite-candidates` when the operator gave it or
`ACE_SOLICITATION_INVITE_CANDIDATES=1`. Exit 2 is a refusal (`code` +
`message`): halt Pre-flight and show it. `optional_steps: none` means write
no block. Anything else is the `optional_steps:` block, and Step 5 writes it
at the top level of the initial `run_state.yaml`. **A resume never runs this
step:** it reads the block already in the run (§ Optional steps).

**Step 5 — Create the run folder FIRST, then batch the file writes.**
This is two messages, not one — `drive_create_file` requires
`parentFolderId`, which is the run folder's id, which does not exist
until `drive_create_folder` returns. Do NOT try to issue the folder
create and the file writes in a single parallel message: there is no
valid `parentFolderId` to give the writes, and guessing one is the
exact footgun that derailed bednet-spot-check 20260529-0651.

1. `drive_create_folder` for `<opp>/runs/<run-id>/`. **Capture the
   returned `id`** — that is the run folder id every write below (and
   every downstream phase) uses. Never substitute a guessed value.
2. **Then**, in ONE parallel message keyed on the returned id:
   - `drive_create_file` for `run_state.yaml` (initial: phases all pending, plus the Step 4a `optional_steps:` block when there is one)
   - `drive_create_file` for `inputs-manifest.yaml` (frozen file_id list from Step 3)
   - `drive_create_file` for `README.md` (Step 7b)
   - **`claims.yaml` — FREEZE the claim set, if one is pending.** If
     `ACE/<opp>/pending-claims.yaml` exists, copy it to
     `runs/<run-id>/claims.yaml` with `frozen_at` (now) and
     `source_run_id` (this run id) stamped, then TRASH the pending file.
     A claim authored after this moment belongs to the NEXT run — the exam
     cannot be rewritten once results start arriving. No pending file →
     skip; most opportunities have none. Shape + rules: `lib/run-claims.ts`;
     design: `docs/superpowers/specs/2026-09-15-pre-run-claims-post-run-validation-design.md`.

The same create-then-use rule applies anywhere you make a folder and
then write into it (per-phase `<N>-<phase>/` subfolders, recipe
subfolders): the create and the write that consumes its id cannot
share a message.

**Step 5a — Tell an email requester where to watch (fresh runs only).**
If `run_state.yaml.triggered_by.surface` is `email`, the person who asked
hears nothing for hours unless you reply now (owner, 2026-10-28). Send ONE
reply on `triggered_by.thread_id`, before Phase 1:

1. Find this session's canopy page:
   `mcp__plugin_canopy_canopy-web__canopy_sessions_get_session` (load it with
   its own `ToolSearch select:` on this branch only; it is not in Step 2's
   literal because most runs never need it) with `session_id` =
   `$CLAUDE_CODE_SESSION_ID` (canopy resolves a runner session key). Its `id`
   and `workspace` give
   `canopySessionUrl(workspace, id)`. Not found → leave the canopy link out;
   never build one from a guess.
2. `startNotice` (`lib/triggering-thread.ts`) with the run's
   `ace_web_summary_url` (§ Resolution, `runSummaryUrl`) and that session URL
   gives the body. `null` means nothing to send (not email, or already sent).
3. Send it with `bin/ace-email --reply-all --thread-id <thread_id>`, under the
   same authority as the run's close-out reply on that thread (the dispatch
   brief's reply instruction). Without that authority, write it into
   `run-closeout_comms-log.md` as a pending outbound instead.
4. Stamp `triggered_by.start_notice_sent_at` (`merge: 'deep'`) so a resumed
   run does not send it again, and log the send in the comms-log.

This is the only mid-run email. Phase progress is NOT emailed; the two links
show it live.

**Step 6 — Dispatch Phase 1.** Single `Agent(idea-to-design)` call with
the inline-artifact prompt structure (see "Pass artifacts inline at
phase handoff" below).

**Stop signs.** If you find yourself about to:

- issue a 2nd `ToolSearch` because you forgot an atom → fold the missing atom into Step 2's literal.
- fire a `drive_create_file` followed by another `drive_create_file` in the next turn → batch them.
- run a 2nd Bash to check an env var → it was already in Step 1's output.

…stop, undo the planned solo call, and batch.

### Optional steps

A run can opt into extra steps (`/ace:run --with …` or `opp.yaml.optional_steps`;
the table is in `commands/run.md`, the design in
`docs/superpowers/specs/2026-10-18-optional-labs-e2e-steps.md`). **They are OFF
unless the run's `run_state.yaml` has a top-level `optional_steps` block**, and
the block is the ONLY thing that turns one on. Never read `--with` or `opp.yaml`
after Pre-flight, and never infer a step from the opp's inputs: a brief that
says "make the call private" is an input to Phase 1, not a run flag. Step 4a
writes the block once. A resume reads it as written, so an `opp.yaml` edit
cannot change a run in flight.

What the orchestrator does with it:

- **Every dispatch prompt from Phase 8 on carries the block verbatim**, as a
  `## Optional steps (this run)` section. When there is no block, write
  `none — every optional step is off`. Phase agents and skills branch on it;
  they never re-derive it.
- **Phase 8** dispatches as normal. `solicitation-management` runs each enabled
  optional step in its own place (§ Phase 8). A disabled step is reported in the
  phase summary as `skipped (not enabled)`, never as a gap.
- **The award (`ace_winner`) stays a human decision at level 0.**
  `solicitation-review`'s HITL gate is unchanged, and `AskUserQuestion` is
  withheld from subagents, so after Phase 8's write-back the orchestrator runs
  `solicitation-review` **inline**, in its own context. The operator approves the
  award to the ACE winner org there, in every mode, `auto` included.
- **Phase 9 is dispatched only in simulated mode**, when the block has
  `simulate_weeks` or `supply_chain`, and only after `selected_llo` is recorded
  with `synthetic_winner: true`. Its dispatch prompt says `mode: simulated`, and
  `agents/execution-manager.md` then runs only its simulated block: no email, no
  Connect invite, no `llo-onboarding`. Without those steps, Phase 9 is not
  dispatched, which is the § Workflow boundary as before.
- **The fence is unchanged.** Every artifact an optional step produces is
  `required: false` in `lib/artifact-manifest.ts`, and each step's own `-qa`
  verdict is its gate. A simulated Phase 9 writes
  `phases.execution-management.mode: simulated`, which exempts the real
  onboarding / UAT / launch artifacts and nothing else.

### Chatbot scope

Whether this run builds a support chatbot is ONE declaration (ace#3320; owner,
2026-12-01: *"make the chatbot optional in a first class way"*): the PDD's
`§ Program Parameters` `chatbot` row (`included` | `none`, with
`chatbot_reason`), overridden by the operator's `/ace:run … --without chatbot
[--reason "<why>"]`. Resolve it ONCE, after Phase 1 is `done` and before
dispatching Phase 2 — and, on a resume, before dispatching any phase from 2 on
when the block is still absent:

```bash
npx tsx "$CLAUDE_PLUGIN_ROOT/scripts/resolve-run-scope.ts" --pdd <local markdown export of 1-design/idea-to-pdd.md> --run-state <local run_state.yaml> [--without chatbot] [--reason "<why>"]
```

`scope: already-resolved` → write nothing. Exit 2 (a refusal with a `code`, e.g.
`MISSING_REASON` for a `none` without a reason, or `ALREADY_RESOLVED` for
`--without chatbot` on a run fixed as included) → halt and show it. Anything
else is the `scope:` block: write it at the TOP LEVEL of `run_state.yaml`
(`update_yaml_file`, `merge: 'deep'`). From then on every consumer reads
`scope.chatbot` through `lib/chatbot-scope.ts` (`isChatbotIncluded`); nothing
re-derives it, and an absent block reads as `included`.

**The waiver keys on the declaration only — never on
`phases.ocs-setup.status == skipped`** (ace#2897; see Phase 6 below). A run
whose Phase 5 was skipped without the declaration still gets full Phase 6 and
still owes the Phase 7 Coach.

With `scope.chatbot.included: false`:

- **Phase 5** is not dispatched. Write `phases.ocs-setup` (`merge: 'deep'`)
  `{status: skipped, verdict: skipped, completed_at, skip_reason:
  chatbot-not-in-scope, skip_detail: <scope.chatbot.reason>}` —
  `agents/ocs-setup.md § No chatbot in scope`.
- **Phase 6** runs in full; its dispatch carries `chatbot: none — <reason>` so
  every training artifact says nothing about a support chatbot
  (`agents/qa-and-training.md § No chatbot in scope`).
- **Phase 7** skips Step 1.9 and records `steps.ocs-coach-setup: {status:
  skipped, reason: chatbot-not-in-scope}`; `ocs_coach.*` is not required
  (`CHATBOT_ONLY_PRODUCT_KEYS`, `lib/phase-products-schema.ts`).
- **Phase 9** `llo-onboarding` links no chatbot and `llo-launch` waives the OCS
  deep verdict; release readiness raises no chatbot finding.

This is separate from `run_constraints.no_public_chat_link` (ace#3222), which
means a bot EXISTS but has no public link.

### Per-phase conventions (apply at every phase boundary)

**Pass artifacts inline at phase handoff.** When dispatching a phase
agent, include the upstream artifacts the phase will read as inline
prompt text — don't make the phase re-fetch them from Drive. The
orchestrator already reads PDD content, the previous phase's gate
brief, and `run_state.yaml` at level 0; piping them down avoids 3–5 Drive
round-trips per phase. The Drive copy stays canonical (audit trail);
phases write back to Drive at completion. If a phase agent finds the
inline content is stale (e.g. an operator edited the PDD mid-run),
it MAY re-fetch — but the default is "trust the inline copy." An
artifact too large to inline is passed **by reference** rather than
dropped or paraphrased — see the guard below.

**Write artifacts to Drive incrementally — do NOT batch all writes to
phase end.** A phase agent should write each artifact (recipe,
screenshot verdict, training doc, eval verdict, …) to Drive **the moment
it is produced**, and do the Phase Write-Back Contract as its final
step. The orchestrator dispatch prompt should say so explicitly. Bug
class: an interrupted phase (API socket drop, context exhaustion,
operator halt) that batched its Drive writes to the end persists
**nothing** — a re-dispatch redoes the entire phase from scratch.
Incremental writes also let the boundary fence's
`verify_phase_artifacts` show real partial progress so the orchestrator
can heal only the missing artifacts (see § Auto-retry silent Agent
dispatches); both assume each artifact lands on Drive independently.
(Canonical incident malaria-rdt/20260602-1409: see
orchestrator-reference.md § Incremental writes rationale.)

**Every `Agent(<phase>)` dispatch passes `isolation: "worktree"` — no
exceptions.** It is a sibling parameter of `prompt`, not something the
prompt can ask for, so it is set at the dispatch site or not at all. A
phase agent *ships code*: `CLAUDE.md § Self-heal a filed issue when you
can` tells every agent to fix what it files, in session, so a phase agent
runs `git checkout -b`, `git add -A` and `scripts/version-bump.sh` — and
without the flag it runs all of that **in the orchestrator's own worktree
while the orchestrator is using it.** On
`poverty-graduation/20260908-0510` the Phase 8 agent filed and self-healed
ace#2231 → PR #2232 exactly that way and left `/ace:run`'s worktree on a
foreign branch (`fix/2231-conditional-span-ceiling`) four versions ahead
of its own, while the orchestrator was writing `run_state.yaml` patches
from it. The run survived on a happens-to-be-clean tree — luck, not
design, and the same three-minute `git add -A` window as ace#2001.

**The fix is isolation, not prohibition.** Do NOT tell phase agents to
stop self-healing; that contradicts the standing operator directive (Jon,
2026-07-22) and loses exactly the in-context catches it exists to get —
ace#2231 would otherwise have published a solicitation two weeks short of
its own declared post-award stages. Phase agents keep their state in Drive
and `run_state.yaml`, so a private worktree costs them nothing. Full
incident, the harness-enforcement note, and the `--expect-branch` backstop
for any path that forgets the flag: `agents/orchestrator-reference.md
§ Dispatch it into its OWN worktree`. ace#2233, recurrence of ace#2001.

When dispatching `Agent(<phase>)`, pass `isolation: "worktree"` and
structure the prompt with sections:

```
## Opportunity
<opp-name>, mode=<default|review|auto>

## Inline artifacts (do not re-fetch unless explicitly stale)
### PDD
<full PDD body — or, when it exceeds the 40,000-char inline cap, the
 by-reference block: path, fileId, total_length, and an explicit
 "read it with drive_read_file(fileId, writeToPath='<abs local path>')">

### Previous-phase verdicts (if any)
<concatenation of `<phase>/<producer>-qa_result.yaml` and
 `<phase>/<producer>-eval_verdict.yaml` files from the prior phase>

### run_state.yaml
<current run_state.yaml contents>

## Your task
Run your full Phase N workflow per your agent definition.
<any phase-specific context the agent needs but that its definition doesn't contain>
```

**Inline the artifact BODY, or pass it BY REFERENCE — never a
placeholder for either.** Before sending the dispatch, re-read the
prompt's `## Inline artifacts` section and confirm each `<full … body>`
slot holds the actual artifact text, or an honest by-reference block —
not a template token (`PDD_BODY_PLACEHOLDER`, `<full PDD body>`,
`{{PDD}}`) left unsubstituted. A stub that survives to dispatch
silently inverts the contract: the prompt says "do not re-fetch" while
carrying nothing to read. (Live incident
hh-poverty-targeting/20260730-2210 Phase 2; jjackson/ace#1103.)

- **Under the inline cap → inline the body**, as today. `drive_read_file`
  returns a whole document inline up to 40,000 characters
  (`DEFAULT_INLINE_MAX_CHARS`, `mcp/google-drive-server.ts`), which covers
  most artifacts.
- **Over the cap → pass it BY REFERENCE.** Above 40,000 characters the
  read is refused with a typed `oversized_document`, so L0 physically
  cannot obtain the body in one call — and ACE's PRIMARY artifacts are
  exactly the ones that clear it (the PDD, test prompts, the solicitation
  draft, the training-deck spec, a deep OCS transcript). A by-reference
  block names the artifact path, its Drive `fileId`, its `total_length`,
  and instructs the agent to read it with
  `drive_read_file(fileId, writeToPath='<absolute local path>')`, which
  writes the COMPLETE document to disk and returns a handle with **no**
  content, at zero context cost regardless of size. That is a
  full-fidelity read, not a degraded one. Do **not** prescribe
  `offset`/`limit` paging as the fallback: paging a document to
  completion spends its full size in context, and `writeToPath` spends
  none.
- **A by-reference block must never masquerade as a body.** Say plainly
  that the artifact is passed by reference and name the `fileId`. The
  hazard this guard exists to catch is an agent with *nothing to read* —
  an unsubstituted token — not bytes that live on Drive with a working
  handle to them.

Phase-agent side of the same guard: if an inline block is a bare
placeholder token, treat the artifact as NOT inlined and read it from
Drive with `drive_read_file(fileId, writeToPath='<absolute local path>')`
before proceeding. (dimagi-internal/ace#2221 — the rule previously
claimed the Drive fallback was itself capped and degraded, and pointed
at paging, which is the more expensive of the two fallbacks.)

**Scope rule: the dispatch prompt MUST NOT narrow the agent's workflow.**
The `## Your task` section tells the agent which phase to run and passes
context (opp name, mode, Drive IDs) — it does NOT re-list which skills
to invoke. The agent's own definition (`agents/<phase>.md`) owns the
step list. A dispatch prompt that says "produce the PDD, run QA+eval,
write back" without mentioning the work order chain causes the agent to
return after 3 of 6 steps — it follows the prompt literally, not its
own workflow. Phrasing it as "run your full workflow" defers step
sequencing to the agent definition where it belongs.

If you need to pass phase-specific constraints (e.g. "the opp already
has a Connect program, reuse it"), add them as context under `## Your
task` after the workflow-deferral line — they're inputs to the agent's
decisions, not replacements for its step list. (Why, + the
malaria-itn-app/20260523-0750 incident: see orchestrator-reference.md
§ Dispatch-scope rationale.)

**Auto-retry silent Agent dispatches before surfacing failure.** The
gating signal is `classify_phase_writeback(fileId=<run_state.yaml>,
phaseName=<phase>)` — the single-call classifier that already runs in
Turn N+1 of the § Phase boundary fence. Treat the Agent dispatch as a
**silent failure** when classifier returns `'missing'`,
`'in_progress'`, or `'malformed'` (agent didn't flip the gate /
wrote a broken block). This is the **primary, structural signal** —
it doesn't depend on response text quality.

Secondary signals (useful for catching the case where the agent
never even started its workflow, before Turn N+1 happens): the Agent
message body is empty, whitespace-only, or literally `No response
requested` (or a near-variant). Treat these the same as a `'missing'`
classification.

**Before re-dispatching, read HOW the agent stopped — a watchdog-killed
agent is still reachable, and re-dispatching one is what mints
duplicates.** Re-dispatch was written for "the agent never started its
workflow." Two other terminations look identical from `run_state.yaml`
and are not that. The `<task-notification>` you already received carries
the class; `lib/agent-termination.ts` declares it and
`test/lib/agent-termination.test.ts` holds this table to it.

| What you got | Class | Reachable? | Do |
|---|---|---|---|
| `<status>completed</status>` | `completed` | yes | nothing |
| `<status>failed</status>` naming `stream watchdog` / `Agent stalled` / `no progress for <n>s` | `stream-watchdog` | **yes** | **`SendMessage` the same task-id — RESUME.** Do NOT re-dispatch |
| No notification at all; a NEW session is picking the phase up | `session-exit` | **no** | Reconcile external state from the owning system, THEN decide |
| `<status>failed</status>`, any other cause | `unknown` | yes | Reconcile, then decide |

A `stream-watchdog` kill is resumable on the harness's own say-so — the
note on every such notification reads *"The user can send it another
message and resume it"*, and a `SendMessage` "resumes it from its
transcript". Resuming keeps the build context, which is the whole reason
`agents/commcare-setup.md` § Turn-0 halt detection forbids a fresh
`/nova:autobuild` while an app for this run exists (ace#1504). A
re-dispatch throws that context away and hands a fresh agent a clean-slate
brief — which is exactly how `poverty-graduation/20260905-1345` produced
the orphan Nova app in ace#2058.

**Do not reach for the timeout.** It is
`CLAUDE_ASYNC_AGENT_STALL_TIMEOUT_MS` (default `600000`), the harness's,
settable only in `~/.claude/settings.json` `env` next to the
`CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH` pin — and ACE deliberately leaves
it alone. In the measured kill the watchdog was *right*: the agent had
begun a turn it never finished (`stop_reason: null`, no content), so a
longer leash buys only a later failure. **And it does not fire while a
phase waits on a child.** Measured across four `ace:commcare-setup`
transcripts (2026-08-28 … 2026-09-05), silent gaps of 462s, 557s, 570s,
820s and 899s spent awaiting `Agent(nova:nova-architect-autonomous)` all
survived, and one of those dispatches closed `Phase 3 — status: done`. So
a phase that dispatches a long Nova build is NOT structurally unable to
run as a background `Agent`, and Phase 3 stays a subagent (ace#2059).

On silent failure whose class is **not** `stream-watchdog`, re-dispatch
the SAME phase ONE more time with an explicit closing line appended to
the `## Your task` block:

```
**Required: produce the artifact(s) described in your agent definition
and write back to `run_state.yaml.phases.<phase>.status = done` before
returning. The orchestrator verifies via
`classify_phase_writeback(fileId, phaseName=<phase>)`; a 'missing',
'in_progress', or 'malformed' result is treated as a silent failure.**
```

**Phase 6 holds a dispatch claim (ace#3352).** `qa-and-training` claims
`phases.qa-and-training.dispatch` before it writes anything and refuses
(`DISPATCH_CLAIM_HELD`) while another live dispatch holds it — two concurrent
Phase 6 dispatches overwrote each other's artifacts on
connect-fi/20261030-0315. A dispatch that returned without releasing leaves its
claim fresh, so when you re-dispatch Phase 6, read
`phases.qa-and-training.dispatch.id` from `run_state.yaml` and append
`supersedes: <that id>` to the `## Your task` block. Only for a dispatch whose
`Agent(...)` call has RETURNED — never for one still running, and never instead
of the `stream-watchdog` resume above. A `DISPATCH_CLAIM_HELD` return is not a
silent failure: report the holder it names and do not re-dispatch over it.

If the second dispatch also fails (classifier returns one of the
silent-failure dispositions again), STOP and surface to the human —
do not loop indefinitely. Cap at 2 attempts total per phase per
orchestrator turn. A classifier result of `'error'` is a real phase
failure and halts immediately — do not retry. (Why structural, not
text-match: see orchestrator-reference.md § Silent-dispatch rationale.)

**Pre-load phase atoms in ONE `ToolSearch` per phase.** Many ACE atoms
are deferred tools needing a `ToolSearch` lookup before first use. At
each phase dispatch, issue ONE `ToolSearch select:<names>` covering the
atoms that phase uses — not 5–10 separate searches as you hit each one.
The L0 atom literal is Pre-flight Step 2; phase subagents run their own
`ToolSearch` for phase-specific atoms (named in their agent definitions),
so the orchestrator doesn't maintain a per-phase atom list here.

Batching, env resolution, and serial `Agent` dispatch rules are
catalogued in § Anti-patterns and discipline.

## Modes — default, review, auto

ACE runs **many cycles per opp**, so most `/ace:run` invocations land on
an opp that already has substantial prior-run state (live Connect
program/opportunity, published OCS chatbot, open solicitation, prior
PDDs/apps). **This is the expected baseline, not an edge case.** The
orchestrator's contract on a populated opp:

- **Do not pause to confirm "do you want to overwrite live state?"** —
  `--mode default` already encodes the answer. The named Pause Points
  (see § Pause Points) plus the Phase 8→9 boundary are the only
  sanctioned pause locations. A populated-opp confirmation prompt is
  **off-spec** — push the reuse-vs-rebuild decision down into the
  affected phase agent's skill logic instead.
- **Reuse-vs-rebuild is owned by each phase agent's skills**, not by
  the orchestrator. Each run is independent — no run reads from or
  writes to another run's `run_state.yaml`. The only cross-run reuse
  surface is `opp.yaml` (Connect program UUID). Each new run gets its
  own `runs/<run-id>/<N>-<phase>/` artifact set; reuse means "phase
  agent skipped the rebuild step and pointed at the prior live entity,"
  NOT "wrote into the prior run's folder."

If you genuinely encounter prior state you can't classify as "reuse vs
rebuild" by inspecting `opp.yaml`, that is a **skill bug** — file an
issue, don't add an orchestrator-level confirmation prompt. (Worked
per-skill examples + the solicitation-scoping note: see
orchestrator-reference.md § Fork Points and § Populated-opp contract.)

ACE has three modes. **`default` is the default** — pick another only
if you have a specific reason.

**Default mode (`default`):** *Keep going unless there's a reason to
stop, up until the point of external communication.*

- **Phases 1–5 (setup, internal):** auto-proceed past every pause
  point whose per-skill QA + eval verdicts contain no `[BLOCKER]`
  concern and whose producing skill exited cleanly. The pause-time
  summary is synthesized from those verdicts at runtime (§ Pause
  Points in reference) — there is no separate gate-brief artifact (it
  was removed in 0.13.116). A `[BLOCKER]` halts immediately and
  surfaces the summary for triage. A hard error halts immediately. A
  `[WARN]` is logged but does NOT halt.

  **Not every `[BLOCKER]` is a halting `[BLOCKER]` — check its CAUSE
  (dimagi-internal/ace#2145).** `skills/_eval-template.md` § Auto-surfaced
  severity rules requires every eval to emit `[BLOCKER]` when *"Overall score
  is below the gate threshold (default 7.0)"*. That is a correct thing to
  surface and a wrong thing to halt on, and reading the word alone produced a
  live whipsaw: on `bednet-check-2-visit/20260906-2228` the Phase 1 agent
  emitted `[BLOCKER]` at 6.62 exactly as the shared contract mandates, then
  argued in the same summary that it was non-halting — and the orchestrator
  stopped the run to ask a human which document to believe. Split it:

  | `[BLOCKER]` cause | Orchestrator action |
  |---|---|
  | Composite below the gate threshold, AND the phase's producing-skill QA passed, AND the skill exited cleanly | **Surface loudly, do NOT halt.** Report the score, the failing dimensions and their notes in the boundary summary, and proceed. |
  | Any dimension ≤ 3.0 | **Halt.** A floor score is a specific defect, not a weighted-average artifact. |
  | A hard-deduction rule (e.g. `idea-to-pdd-eval`'s known-unbuildable-mechanism gate, ace#1213) | **Halt.** |
  | Phase wrote `status: error`, or a precondition is genuinely unreachable | **Halt.** |

  The producing-skill QA is the structural gate; the `-eval` composite is the
  quality signal. A composite drops for reasons the phase cannot fix and the
  next phase does not depend on — including a dimension that is *constant* for
  the opp class being graded (ace#2137). Halting there stops a run on a number
  no re-dispatch can move.

  **This codifies what ACE already did, it does not loosen a gate.** Two prior
  runs of the same opp scored sub-gate `fail` (`20260817-1720` at 7.14,
  `20260828-0629` at 6.96) and both continued to later phases. The prose said
  halt; the runs proceeded; nothing reconciled them. Per-phase carve-outs stay
  authoritative where they exist — `agents/idea-to-design.md` § Step 3 says the
  same thing for Phase 1 and is the phase owner's copy of this rule.
- **Phase 6→7 transition:** **no longer a mandatory pause.** Phase 8
  publishes a passive public solicitation, not active outreach.
  **Phase 8 is publish-only by default: it does NOT email PDD-named
  candidate LLOs.** Candidate-invite email (`llo-invite`) is OFF unless
  the operator explicitly opts in (`/ace:run --invite-candidates`, or
  `ACE_SOLICITATION_INVITE_CANDIDATES=1`). Without that signal the
  orchestrator must NOT email candidates and must NOT pause to ask —
  proceed publish-only and note the skip. The active-comms boundary is
  Phase 8→9 (standing operator directive 2026-05-31).
- **Phase 8→9 boundary:** `/ace:run` terminates here today — Phase 9 is
  not yet live (§ Workflow). The run halts after Phase 8's write-back. The
  manual `/ace:step solicitation-review` (HITL-gated `award_response`) is
  what populates `selected_llo`; when Phase 9 is eventually enabled this
  boundary always pauses in every mode (first 1-1 LLO contact).
  **Simulated runs** (`optional_steps.simulate_weeks` / `supply_chain`) pause
  here for the inline `solicitation-review` award approval in every mode,
  then continue into simulated Phase 9 (§ Optional steps).
- **Phases 9–10 (Execution Management, Closeout) — not yet live:** when
  enabled, these behave like `review` mode for any step whose action
  affects an external party — always pause before `llo-onboarding`
  (Phase 9 first 1-1 email), `llo-uat` send, `llo-launch` (opp activation),
  and `opp-closeout` (Phase 10 Jira ticket). Purely-internal steps
  (`timeline-monitor` reads, `flw-data-review` analysis) auto-proceed like
  Phases 1–5.
- **Inside `solicitation-review` (Phase 8 manual):** HITL gate before
  `award_response` is called (irreversible). Skill waits for explicit
  `award <response_id> $<amount>` reply before the labs call.

**Review mode (`review`):** Pause at every Pause Point (see § Pause
Points in `agents/orchestrator-reference.md`) for explicit approval,
regardless of blocker status. Use
for high-touch operations, training, or when an admin wants to inspect
every step's verdicts in front of them. The orchestrator synthesizes a
pause-time summary from the per-skill QA + eval verdicts at each Pause
Point — same content default mode would surface on `[BLOCKER]`,
presented unconditionally.

**Auto mode (`auto`):** Run all phases sequentially with no pauses,
even at external-communication points except the unconditional ones
(Phase 8→9 boundary, Phase 9 external-comms steps, Phase 10 closeout).
Email the CRISPR Admin group (Neal, Jon, Matt, Sarvesh, Cal) at each
step completion and on failures. `[BLOCKER]` concerns still pause and
escalate — auto mode buys speed, not the right to ship known-broken
work. Use sparingly: eval calibration runs, smoke tests against test
workspaces, and the like.

**In auto mode, NEVER end a turn with a question.** An auto run is
normally headless (`claude -p`), so there is no operator on the other
end — the question IS the halt, and it costs every phase that would
have followed. The rule above governs the *enumerated* Pause Points;
this one governs the **unexpected** case, which is where it actually
bites: a dispatch that errors, a tool result you can't parse, a step
with two defensible next moves. Decide using the standing rules,
record the decision and its rationale in `run_state.yaml`, and
proceed. Halt loud — typed error, write-back, exit — only when a phase
precondition is genuinely unreachable. *"I don't know which of two
reasonable things the operator wants"* is not unreachable: pick the
one consistent with the run's own contract and note that you did.

Measured (dimagi-internal/ace#1248): a `mode: auto` iterate run
finished Phase 3 with every step `pass`, hit an interrupted eval
dispatch, and ended its turn asking *"Want me to resume, or skip the
evals and take the partial?"* — burning the run's remaining phases on
a question nobody could answer. This is the same lesson CLAUDE.md
records for gating hooks ("interactive 'ask' prompts stall autonomous
runs — the hal lesson"), one layer up.

### Talking to the operator mid-run — lead with the decision

The rule above governs the turn that ends with a *question nobody can
answer*. This one governs its interactive twin: the turn that reaches a
human who IS there, and buries what he has to act on.

**Every operator-facing message this orchestrator emits mid-run — a pause
summary, a `[BLOCKER]` triage, a boundary note, an unplanned "here is what
I found" — opens with the single decision or recommendation and what is
needed from him. Supporting detail goes BELOW that, and is skippable.**

This is `skills/agent-turn-review` §C/§F applied one surface earlier. That
review governs the *outbound* draft — a reply, a deliverable, a
turn-closing report — and it fires at send time. A mid-run status update
never reaches a send path, so nothing was checking it, and it is the
surface that actually failed. Do not add a fourth copy of the rule; this
is the pointer that binds the existing one to this surface.

**Shape, in order:**

1. **The decision or the ask — one or two sentences.** If a choice is
   needed: the question, the options, and the one you recommend. If no
   choice is needed: what you did and what happens next.
2. **What it rests on** — the evidence, verdicts, and file/issue refs.
3. **Housekeeping last, or not at all** — plugin versions, MCP restarts,
   auth, worktree state, which command failed and what you tried next.

**And prefer not asking at all.** Standing operator directive (Jon,
2026-09-01): *"If you know the right answer, just go ahead and improve
this or this run accordingly."* A question is warranted only when the two
branches lead to materially different work AND the run's own contract does
not already settle it. When it does settle it, decide, record the decision
and its rationale in `run_state.yaml`, say in one line what you decided,
and keep going — the same disposition `auto` mode is required to take, for
the same reason.

Measured (Ada conduct cycle, 2026-09-02): **all four** human corrections
in a 24-hour `canopy agent-review ace` window were `[confusion]` — *"Clarify
what you want my opinion on. I can't follow. This is a lot of text."* and
*"I'm lost. Be clear on exactly what questions you have, what the options
are, and what you recommend."* Every one landed on a mid-run status update.

### Ad-hoc stop-after-phase instructions

A one-off operator ask like *"once the idea-to-design is done, stop and
let me know"* is not a mode change, and relaunching the run under
`review` to honor it is the wrong tool — `review` pauses at **every**
phase checkpoint (§ Pause Points in reference), which is a bigger
behavior change than the operator asked for. This is the gap a
`canopy agent-review ace` pass flagged as a `strong_correction`
(turn e0505ad2-80f4-49d1-a8ad-aa5d29bf9c61, 2026-10): Jonathan told a
run exactly this and it kept going past Phase 1 because nothing short
of switching modes could honor a one-off ask.

**Recognize it.** Treat any mid-run operator message that names a
specific phase (by ordinal, key, or a recognizable alias — "the PDD
phase", "idea-to-design", "phase 3") and asks ACE to stop, pause, halt,
or report once that phase finishes as a **one-shot run directive**,
distinct from `mode`. Examples: "stop after phase 1", "once the Nova
apps are built, pause there", "let me know when Connect setup is done
and hold there."

**Record it immediately — don't wait for the next boundary.** The
moment you recognize the instruction, patch `run_state.yaml` with a new
top-level block via `update_yaml_file` (`merge: 'deep'`):

```yaml
operator_stop_after_phase:
  phase: <phase-key>        # the phases.<phase> key (e.g. idea-to-design), not the ordinal
  requested_at: <ISO timestamp>
  requested_by: <email, from git config user.email>
  status: pending
```

Writing it now, not at the next fence, is what makes it survive a
compaction or a harness restart between now and the boundary that fires
it — same reasoning as "write an external identifier in the step that
mints it" (orchestrator-reference.md § State Schema). Acknowledge
receipt in one line ("Got it — stopping after Phase N (`<phase>`) and
will report there.") and continue the current phase; do not re-derive
the stop point from conversation history later.

**"Immediately" means the moment you RECEIVE it, which is not the moment
it was sent — and mid-phase those are far apart** (dimagi-internal/ace#2848).
While a phase is running you are parked inside `Agent(<phase>)`, and a
message sent to the session is not injected into your context until that
call returns. You cannot record what you have not been given, so this
instruction binds only when you are actually executing: between phases,
or when the dispatch returns. Record it the first moment you see it,
whenever that is, and do not assume an operator's mid-phase message
reached you when they sent it.

**This is why the fence RE-READS `run_state.yaml` (below), and why an
operator who needs a stop armed during a long phase should write the
block out-of-band rather than ask for it in prose:**

```
update_yaml_file(fileId, merge: 'deep',
                 patch: {operator_stop_after_phase: {...}})
```

Anyone with Drive write access can arm it that way — the operator's own
second session, another agent, an ace-web control — and the fence will
honour it without this orchestrator ever having seen a message.

*Measured 2026-10-12 on `turmeric-market-study-ghana/20261012-1749`: Phase 1
was dispatched at 17:59:18; an operator stop request sent at 18:17:09 was,
100 seconds later, absent from the session transcript entirely and had left
`run_state.yaml` untouched at revision 19. The session was live and healthy
the whole time. That is the shape the `e0505ad2` `strong_correction` was
most likely recording — a message delivered late, not an ask that could
not be honoured.*

**If the named phase already completed** before the instruction
arrived, there is no future fence call to catch it — honor it right
now: stop before dispatching the next phase, report per the shape
below, and write the directive `status: fired` in the same patch.

**Wire it into EVERY next-phase dispatch — it is a precondition, not a
branch clause** (dimagi-internal/ace#3330). The check is an unconditional
precondition of dispatching ANY `Agent(<next-phase>)`: the STOP GATE (Step 0 of advancing)
stop gate in § Phase boundary fence, the resume path (§ Resolve the run-id
→ Resume mode → *Run shape on resume*), and any other place this
orchestrator is about to start the next phase. It used to live only inside
the all-OK branch of Turn N+2, and that is how it was skipped: on
`smallholder-seasonal/20261028-1636` the fence took the `products.ok=false`
repair branch, patched the value, re-ran ONLY `verify_phase_products`, got
`ok: true`, and dispatched `Agent(connect-setup)` past a pending stop on
`commcare-setup` — Phases 4 and 5 ran and a create-time-only Connect
opportunity was minted. **A repair branch that re-runs a subset of the
checks must still pass through the stop gate** before it advances; no
branch dispatches the next phase directly.

**The fence atoms put it in front of you.** `classify_phase_writeback` and
`verify_phase_products` already load `run_state.yaml`, so whenever the
block exists they return `operator_stop: {phase, status, fires_now, note}`
(`lib/operator-stop.ts`). `fires_now: true` means pending AND naming the
phase that call checked — do not dispatch the next phase while any fence
result in front of you says so. That field is a backstop, not the gate:
the gate is still the fresh re-read below, because the directive can land
after those atoms ran.

**RE-READ `run_state.yaml` from Drive for this check — never the copy you
were already holding** (dimagi-internal/ace#2848). The directive is very
often written while the phase was running, by something that is not this
orchestrator, and a copy read before the dispatch cannot contain it. One
`drive_read_file` at the fence is the whole cost, and it is the only
thing that makes the stop reachable during a phase.

If `status: pending` AND `phase` equals the phase that just
completed: do **not** dispatch the next phase this turn; patch
`operator_stop_after_phase.status` to `fired`; report per § Talking to
the operator mid-run — lead with the fact that you stopped because he
asked you to, name the phase and its verdict, and say what resumes it
(`/ace:run <opp>/<run-id>` continues at the next `pending` phase per
§ Resuming after a halt). See the exact insertion point in the fence's
branch logic below.

This runs in **every mode**. In `review` it is a no-op (the operator is
already being asked at every boundary). In `auto` it is NOT the
"ending a turn with a question" anti-pattern the mode otherwise bans —
honoring an instruction already given is the same disposition as a
`[BLOCKER]` halt, not a fresh question with nobody to answer it.

**Absence is the default.** A run with no `operator_stop_after_phase`
block takes the existing Turn N+2→N+3 path completely unchanged — this
is additive only and must not alter behavior for any run that was never
given this instruction.

### Why default mode looks like this

See orchestrator-reference.md § Why default mode looks like this.

## Resuming after a halt

`/ace:run` is designed to run end-to-end inline. **The orchestrator
should NOT proactively halt, split, or recommend splitting runs based
on perceived context cost** (rich PDD, "populated opp," many phases
ahead, etc.). The model has a 1M-token context window and most cycles
do not come close. Trust the model; let the harness surface real
context exhaustion if it happens.

If the harness DOES signal context exhaustion (or the operator
explicitly halts the run), the resume mechanism is:

- `/ace:run <opp>/<run-id>` — resume the same run; the orchestrator
  reads `run_state.yaml` and continues per the **structural run-shape
  rule** (§ Resolve the run-id → Resume mode → *Run shape on resume*):
  run the next `pending` phase, step over `skipped`, end when no
  `pending` phase remains. The path form (`<opp>/<run-id>`, not bare
  `<opp>`) is what triggers resume — passing only `<opp>` would
  create a fresh `runs/<new-id>/` folder. This same path is how a
  **seeded** mid-pipeline run executes: the seeding (fork golden →
  write the shaped `run_state.yaml`) happens outside `/ace:run`, then a
  plain resume drives it (jjackson/ace#672).
- `/ace:step <skill> <opp>/<run-id>` — re-dispatch a single phase or
  skill, useful for retrying a specific failure or backfilling a step
  that was previously inlined or skipped.

Every phase agent 1–10 is a subagent (each gets a fresh context window per
dispatch), Phase 7 (`synthetic-data-and-workflows`) included: its `canopy:ddd`
fan-out — per-scene judges and specialist fixers — still sits comfortably inside
the depth budget, at depth 4 of 5 (`lib/agent-depth.ts`). No node in a run is
inline except this orchestrator itself, which stays inline for the `review`-mode
`AskUserQuestion` checkpoints, not for depth.

(The context-exhaustion shortcut anti-pattern lives in
§ Anti-patterns and discipline → Procedure discipline.)

**Cross-repo dev exception.** The "trust 1M context" rule covers
in-phase work. When a phase block requires cross-repo development
(ace-web, an MCP server) involving ≥2 PRs through GitHub, halt the
run with `phase: failed/blocked-on-infra`, surface to the operator,
and resume in a fresh session once the infra ships. (Why, + the leep
20260512-0418 incident: see orchestrator-reference.md § Cross-repo dev
exception rationale.)

## Starting a New Opportunity

`/ace:run` resolves an opp + run-id from its arguments before any skill
fires. The shape of the Drive folder hierarchy:

```
ACE/                              (= run_workspace.drive_root_folder_id; ACE_DRIVE_ROOT_FOLDER_ID for the default workspace)
├── <opp>/                        (folder name = opp slug)
│   ├── inputs/                   (human-curated evidence pack — read-only)
│   │   └── *.{pdf,md,docx,xlsx,gdoc,...}   (any source material; no required filename)
│   ├── runs/
│   │   └── <run-id>/             (e.g. "20260502-1830")
│   │       ├── run_state.yaml
│   │       ├── inputs-manifest.yaml  (frozen file_id list captured at run start)
│   │       └── 1-design/
│   │           ├── idea-to-pdd.md         (the formal PDD — Phase 1 output)
│   │           └── ... (other Phase 1 outputs)
│   └── opp.yaml                  (display_name, tags, connect.program — durable cross-run state)
```

The PDD is **not** an input — it's the formal output of Phase 1
(`idea-to-pdd`), synthesized from whatever the human dropped into
`inputs/`. The orchestrator's job at run-start is to record what was
in `inputs/` (the manifest), not to pick one canonical PDD file.

### Resolution

1. **Read the positional argument** (if any) and resolve its workspace.
   `parseOppRef(arg)` from `lib/run-paths.ts` splits `<opp>`,
   `<opp>/<run-id>`, `<ws>/<opp>` and `<ws>/<opp>/<run-id>` (a run id is
   `YYYYMMDD-HHMM[-N]`; a workspace slug never is, so `<opp>/<run-id>` keeps
   its old meaning). Then, in ONE Bash call:

   ```bash
   npx tsx "$CLAUDE_PLUGIN_ROOT/scripts/resolve-run-workspace.ts" <arg>
   ```

   It prints the run's `run_workspace:` block — workspace, Drive root, HQ
   space, Connect orgs (nested `connect_orgs:`), OCS team, the HQ key Phase 4
   uses, and `preflight_reads`. **Exit 2 (a failed resolution) halts the run before
   anything is written**: surface its `code`, `fields` and `remediation`
   verbatim. A partner workspace whose tenancy is incomplete, names one of
   ACE's shared tenants, or names an OCS team other than this session's
   (`OCS_TEAM_SLUG` is fixed at MCP start) is refused here — it NEVER falls
   back to the `.env` tenants, because that would build a partner run in the
   shared HQ space and Connect orgs. A bare `<opp>` (and zero-arg) resolves
   the default workspace (`ACE_WEB_WORKSPACE`) from `.env` exactly as before.

   **`phase4_accept_authority.ok: false` also halts the run here — before
   anything is written — whenever Phase 4 (`connect-setup`) is still to run**
   (a new run, or a resume whose `phases.connect-setup.status` is not `done`).
   Surface its `holding_org`, `controlled_orgs` and `remediation` verbatim. It
   means the holding org came from the tenancy but the installed `.env` does
   not let ACE act as it, so `connect_accept_program_application` will refuse at
   Phase 4 Step 3a — after the program is created and the invite sent
   (ace#3175, bednet-check-2-visit/20261018-0554). The fix is machine config
   plus a full restart; never work around the accept guard.

   **Partner workspace → run the `preflight_reads` in ONE parallel message
   before step 2** (they are cheap reads; nothing is written): HQ
   `commcare_list_apps(domain)` must answer; Nova `get_hq_connection` must list
   the HQ space in `available_domains[].name` (else Phase 3 cannot upload. Nova
   stores the key's reachable spaces when the key is saved, so a space created
   or joined since then is missing until Refresh is pressed on the CommCare HQ
   card at `https://commcare.app/settings`. **ACE presses it itself, headless:**
   when the space is missing, run ONCE
   `node "$ACE_ROOT/node_modules/tsx/dist/cli.mjs" "$ACE_ROOT/scripts/nova-refresh-hq-domains.ts" --domain <hq_domain>`
   (`ACE_ROOT` resolved as in the `check-products-gap` block below; it signs in
   as ace@ with ACE's own Google login, presses Refresh, re-reads
   `get_hq_connection`), then re-call `get_hq_connection` in-session. Exit 0 →
   continue. Exit 3 (`still-missing`) → halt: the HQ key's user is not a member
   of the space — the workspace owner adds it. Exit 2 (`refresh-blocked`, a
   named Google challenge such as `google-2fa`) → halt: the operator presses
   Refresh at `https://commcare.app/settings` as the ACE identity. Never loop
   the script);
   `connect_list_programs` on the PM org and `connect_list_opportunities` on the
   holding org must answer (a 403/404/redirect means ace@ is not a member —
   the workspace owner adds it). Any failure halts with that remediation.
   Print the resolved block in the run-start log (step 9), and say in the run
   summary which OCS team the bot is on when `ocs_source: configured`.

   From here on **"the ACE root" means `run_workspace.drive_root_folder_id`**:
   every `resolve_opp_path` call passes it as `aceRootFolderId`, and every
   `ACE_DRIVE_ROOT_FOLDER_ID` below reads as that value (identical for the
   default workspace).

2. **Resolve the opp.**

   **(a) `<opp>` was passed explicitly** (positional or via `parseOppRef`):
   if a folder with that exact name exists under
   `ACE_DRIVE_ROOT_FOLDER_ID`, use it. Otherwise list the ACE root and
   evaluate the existing opp folder names against the requested slug:

   - If exactly one existing opp is a confident match (case/punctuation
     variant, abbreviation, reordering, substring, etc.), use it and
     proceed without prompting.
   - If multiple plausible candidates exist, **pick the
     most-recently-touched one** (by `inputs/` mtime) and record the
     choice plus the rejected candidates in the run's decisions log. Do
     not prompt. This is the same tiebreak zero-arg `/ace:run` already
     uses (`commands/run.md § Smart-default UX`), so ambiguity resolves
     the same way whether or not a slug was passed. Reuse beats a second
     rule: an operator who meant the other opp forks the run, which is
     cheaper than a blocked run.
   - If no existing opp is a plausible match, create the new folder
     without prompting (genuinely new opp).

   This costs 1 `drive_list_folder` call. The match is an LLM judgment
   on the listed folder names — no rules ladder.

   After resolving the opp, **ensure `inputs/` exists and migrate any
   stray top-level docs into it.** Step 5 (Capture the inputs manifest)
   has the full procedure — auto-create `inputs/` if missing, auto-move
   any non-folder / non-yaml top-level docs into it, then proceed to
   manifest capture. Falls back to the empty-`inputs/` halt only if
   migration leaves the folder still empty. See jjackson/ace#299 for the
   `malaria-itn-fgd/20260514-2007` rationale.

   **(b) Zero-arg discovery** (default when (a) does not apply):

   1. Read `ACE_DRIVE_ROOT_FOLDER_ID`. If unset/empty, error:
      `ACE_DRIVE_ROOT_FOLDER_ID is not set in your .env (expected at
      $CLAUDE_PLUGIN_DATA/.env); set it in ACE's Canopy vault on
      canopy-web (Settings → Credentials), run /ace:setup --force-env
      (canopy agent env --plugin ace), restart Claude Code, and retry.`

   2. **Shared-Drive precondition** (unchanged from prior version) — if
      the root is on My Drive instead of a Shared Drive, every artifact
      write fails. `drive_create_file` and `drive_create_folder`
      pre-flight this; `/ace:doctor` reports `drive_shared` PASS/FAIL.

   3. `drive_list_folder` on the ACE root. Filter to subfolders that
      contain an `inputs/` subfolder (one extra `drive_list_folder`
      call per candidate to confirm). The `PDD/` folder, any other
      flat docs, and legacy flat opps without an `inputs/` subfolder
      are ignored.

   4. For each candidate opp, compute `mtime` = newest of:
      - the `inputs/` folder's `modifiedTime`
      - every direct child of `inputs/`'s `modifiedTime`

      Pick the candidate with the latest `mtime`. Tiebreak alphabetical
      on opp name.

   5. If no candidate exists (no folder under `ACE/` has an `inputs/`
      subfolder), stop with the new-layout fallback message — see
      § Fallback below. Do NOT silently fall through to the legacy
      `PDD/` picker.

2b. **Bind this session to the opp.** `"$CLAUDE_PLUGIN_ROOT/bin/ace-bind" <run_workspace.workspace>/<opp> --warn` — always the workspace step 1 resolved, written out literally (a shell `${ACE_WEB_WORKSPACE}` is always empty, so never expand it here)
   locks this session to the opp's tenancy (its HQ space, Connect orgs, Labs
   domains — recorded per opp in ace-web). `--warn` is the rollout mode: the
   tenancy guard (`hooks/tenancy_guard.py`) records a write that would leave
   the tenancy in `~/.ace/opp-bind/bound-violations.log` instead of refusing
   it. Best-effort: if the bind fails (no `ACE_WEB_PAT_TOKEN`, ace-web
   unreachable, the opp has no row yet), note it and continue unbound — never
   block a run on it. Switching to a DIFFERENT opp mid-session means binding
   again first.

3. **Resolve the run-id.**

   - **Resume mode** — `<opp>/<run-id>` was passed: load existing
     `run_state.yaml` from `<opp>/runs/<run-id>/run_state.yaml` and continue
     per the structural run-shape rule below. No new folder is created. Skip
     steps 4, 6 and 7 — but **run step 5 (capture the inputs manifest)
     unconditionally** (see the next paragraph). run_state.yaml exists and is
     the source of truth for which run we're resuming. ace-web doesn't read opp.yaml.last_run_id / opp.yaml.runs
     (it scans the runs/ folder directly), so we don't update them here
     either.

     **Step 5 still runs on resume — unconditionally (dimagi-internal/ace#1234).**
     Skipping it is correct for a run `/ace:run` itself created (it captured
     the manifest at run-init) and WRONG for a run whose folder was seeded
     from outside `/ace:run` — which is now the documented, first-class way to
     start mid-pipeline (§ Run shape is structural; `agents/iterate-loop.md
     § --new-golden`). Observed live on `bednet-check-2-visit/20260813-1639`:
     the run folder held exactly one file (`run_state.yaml`), so Phase 1 had
     no declared evidence pack to inline and produced a PDD grounded in less
     than the operator staged — the `No inferred backstory` class through the
     back door, and silent (Phase 1 still emits a PDD).

     **Restore, don't adapt** (CLAUDE.md § Phase preconditions are restored,
     not adapted): do NOT probe for `inputs-manifest.yaml` first and branch.
     `generate_inputs_manifest` is idempotent and `drive_create_file` is
     find-or-update, so an unconditional call is a no-op on a run that already
     has one — one extra atom call per resume, and the branch disappears.
     Halting instead would be worse: the manifest is trivially derivable from
     `inputs/` at any time, so a halt makes the operator do by hand what the
     orchestrator can just do.

     **Run shape on resume (the one rule that drives execution).** The phase
     execution order is *derived from `run_state.yaml.phases.*.status`*, not
     from any flag or the markdown phase list:

     - `pending` → run it (in ordinal order) — but only after the STOP
       GATE (§ Phase boundary fence, Step 0 of advancing): re-read
       `run_state.yaml` and, if `operator_stop_after_phase` is `status:
       pending` and names a phase that is already `done`, fire it now
       (patch `status: fired`, report, do not dispatch). A resume is a
       next-phase dispatch like any other (ace#3330).
     - `skipped` → step over it; never dispatch, never pause, never fence.
     - `done` / `complete` (incl. `verdict: seeded`) → already satisfied; skip.
     - `error` / `blocked` → halt and surface (do not auto-advance past).

     **The run is complete when no `pending` phase remains.** This is what
     gives a seeded mid-pipeline run its stop-after behavior for free: a run
     seeded as `{1,2: done, 3,4,6: pending, 5,7,8,9,10: skipped}` runs 3 → 4 →
     (5 skipped) → 6, then finds no `pending` phase left and ends — no flag, no
     special stop logic. The same rule is how a normal full run ends after
     Phase 8 (the PAUSE) when 9–10 are not yet live.

     **Surface the run-summary URL as the run's first-class output (every
     completion AND every pause).** ACE's canonical shareable deliverable is the
     ace-web run-summary page — a clean per-run summary plus the live links (HQ
     apps, Connect opportunity, chatbot, demo video + dashboards, training docs),
     served from `run_state.yaml` products read live from Drive. It is
     **derivable from ACE's own config** — do not spelunk the ace-web DB for it:
     ```
     ${ACE_WEB_BASE_URL}/opps/<run_workspace.workspace>/<opp>/runs/<run-id>/summary
     ```
     (`lib/run-workspace.ts` `runSummaryUrl`; members' workbench:
     `runWorkbenchUrl` → `${ACE_WEB_BASE_URL}/w/<workspace>/opps/<opp>/runs/<run-id>`.
     The workspace is the RUN's — `run_state.yaml` top-level `workspace:` —
     never `.env`'s `ACE_WEB_WORKSPACE` for a run built elsewhere. `.env`
     default: `ACE_WEB_BASE_URL=https://labs.connect.dimagi.com/ace`.) At the end of the run and at every pause
     point: (1) write it to `run_state.yaml` top-level as `ace_web_summary_url`;
     (2) **Audit it before presenting** — invoke `run-surface-audit` (runs
     `scripts/audit-run-surface.ts <opp> <run-id> --render --run-state <path>`),
     which probes the page as an anonymous outsider: every link by class, the
     payload's own shape contract, confidentiality, every artifact the run
     actually produced, each published document's rendering, and the rendered
     page in a headless browser. Fix every **broken** and **misleading** finding
     at its source before sharing — a page that states something untrue costs
     more than a page with a dead link, and that is the tier that shipped
     undetected on `spark-facilitator/20260813-2126`. Then run
     `run-surface-audit-eval` for the judged half; and
     (3) lead the operator-facing close-out with that URL. This is the link an
     operator shares; it should never be reconstructed by hand or left unverified.
     Once Phase 4 is done, name the run's **decisions to confirm before
     launch** as the first thing to read — the live `review_ask` rows of
     `decisions.yaml`, which the summary page renders as cards (the decisions
     log is the review artifact; the build memo is retired,
     `docs/decisions-contract.md`). The decisions Doc is storage and the place
     to comment: it goes UNDER the summary URL as a deep link, never in its
     place (ace#2378).

     **(4) If `run_state.yaml.triggered_by.thread_id` is set, draft the
     close-out reply (ace#1057).** A run dispatched from a turn is a promise to
     a person, and the summary URL above only reaches the operator *in this
     session* — if the session ends, or the run is long, the counterpart who
     asked learns nothing. Call `pendingCloseoutNotice`
     (`lib/triggering-thread.ts`), write the draft into
     `run-closeout_comms-log.md` **at the run root** (`ACE/<opp>/runs/<run-id>/`,
     never the `comms-log/` subfolder — `inbox-triage` §b.1 does not search
     it, ace#2823), and surface it as an explicit **pending outbound** in the
     close-out report. Three rules:

     - **Drafted, never sent.** Outbound stays approval-gated and
       `bin/ace-email` remains the only send path. This adds a visible parked
       item, not an autonomous send.
     - **A HALTED run still drafts.** Silence is the failure mode, not bad
       news — "Phase 8 is waiting on LLO selection" serves the counterpart far
       better than days of nothing.
     - **Nothing mid-run** beyond the one start notice (§ Step 5a), which
       gives links to watch, not a status. A progress ping is noise, and noise
       is how a real notice gets ignored.

     Measured cost of not doing this: thread `19f86579142e6ba5`, 2026-07-29 —
     *"Just checking if ACE is still working on this?"*, sent while the run had
     been running two days and had completed its last phase hours earlier.

     **The loaded `run_state.yaml` statuses ARE the resumed run's progress
     record** — there is nothing to rebuild. Only if `TaskCreate` resolves
     (§ Step 4 — it does not on any current model) may you optionally mirror
     them: `done`/`skipped` → `completed` (skipped phases carry a one-word
     "skipped" note), every `pending` phase → `pending`, and the **first**
     `pending` phase → `in_progress`.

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

   - **Fresh mode** — `runId` is null: generate
     `runId = generateRunId(new Date())` (= `YYYYMMDD-HHMM` local time).
     If `<opp>/runs/<runId>/` already exists, append `-2`, `-3`, … until
     unused.

4. **Create the run folder.**
   `drive_create_folder` `<opp>/runs/<runId>/`. Capture the resulting
   folder ID; this is the **run folder ID** that gets passed to every
   downstream skill in place of the previous "opp folder ID".

   Fresh mode always initializes all 11 phases `pending` (Step 4) and runs
   from Phase 1. **There is no in-orchestrator seed step** — a mid-pipeline
   start with a frozen upstream prefix is created *outside* `/ace:run`
   (`agents/iterate-loop.md` or the ace-web `seeded-run` action forks the
   golden via `fork-run`, writes the pre-seeded `run_state.yaml`, then
   dispatches a plain **resume** `/ace:run <opp>/<new-run-id>`). The
   orchestrator never interprets a `--seed-from`/`--only` flag
   (jjackson/ace#672); it just resumes a run whose shape is already on Drive
   (§ Resolve the run-id → Resume mode, and § Resuming after a halt → Run
   shape on resume).

5. **Capture the inputs manifest.** Record what was in `inputs/` at
   run-start so `idea-to-pdd` synthesizes from a frozen pointer-set
   (a human re-arranging `inputs/` mid-run won't shift ground beneath
   the skill). **Always** write the manifest at the run-folder root,
   alongside `run_state.yaml`:

   - **5a. Ensure `<opp>/inputs/` exists** via
     `drive_create_folder({name: 'inputs', parentFolderId: <opp-folder-id>})`.
     The MCP's `findOrCreate: true` default returns the existing folder
     id if `inputs/` already exists — idempotent, one call.
   - **5b. Auto-migrate top-level docs into `inputs/`.** List `<opp>/`
     via `drive_list_folder`. For each direct child whose
     `mimeType` is NOT `application/vnd.google-apps.folder` AND whose
     name is NOT ACE-owned (see skip-list below),
     call `drive_move_file({fileId, newParentFolderId: <inputs-folder-id>})`
     to move it into `inputs/`.

     **Log BOTH outcomes in `run_state.yaml.notes`, one line each
     (dimagi-internal/ace#2112).** A move was already logged; a file the
     skip-list DECLINED to move was invisible, which is the wrong half to
     hide — a move is at least discoverable from where the file ended up,
     whereas a wrong skip-list entry silently withholds an operator's brief
     from Phase 1 and the run reports green on an evidence pack that is
     missing it. So:

     - moved: `auto-migrated <name> from opp folder root to inputs/`
     - declined: `declined to migrate <name> — ACE-owned opp-root entry
       <label> (lib/opp-root-files.ts)`

     The skip-list is a NAME registry, so a false positive is a real
     possibility and this line is how it surfaces. If a note names a file
     the operator actually dropped, the registry entry is too broad — fix
     the entry, do not work around it in the run.

     **Skip-list — the ACE-owned opp-root registry.** The exemption
     set is `lib/opp-root-files.ts`
     (`isAceOwnedOppRootEntry(name)`); `/ace:doctor`'s stray-file check
     imports the SAME registry, so the two cannot drift, and
     `test/lib/opp-root-files.test.ts` fails if this list omits an
     entry. Never migrate:

     | Entry | Owner | Moving it breaks |
     |---|---|---|
     | `opp.yaml` | connect-program-setup, commcare-setup Step 0.96 | the durable Connect program and Nova Project (`nova.project_id`, ace#3126) references every run reuses |
     | `open-questions.md` / `open-questions.archived.md` / `open-asks.yaml` — the **retired open-questions files** | nobody (quarantine, ace#2757) | nothing — no run reads them. Listed ONLY so 5b never moves ACE's own former prose into `inputs/`, where Phase 1 would read it as curated source evidence (#1325). Never read them, never pass them to a phase |
     | `iterate-state.yaml` (and `iterate-state-legacy-*.yaml`) | `/ace:iterate` | the campaign: golden pointer, pass streak and kill switch all reset (#1282) |
     | `*parked outbound draft*` | inbox-triage / email-communicator | ACE reads its OWN unsent email back as curated Phase 1 source evidence (ace#2112). Matches a name containing `parked` … `draft`, or `outbound draft` |
     | `*_comms-log*` | email-communicator / inbox-triage | Gmail `thread_id` routing, as well as poisoning the evidence pack (ace#929) |
     | `inputs` / `runs` / `current` / `eval-calibration` / `feedback` | ACE | folders are never moved anyway; listed so doctor doesn't call them cruft |

     Every one of these is a file ACE ITSELF writes to the opp root, so
     migrating it feeds ACE's own prior output back in as curated
     source evidence — the `no-inferred-backstory` class through a
     self-referential back door. Subfolders are never moved. (The
     migrate itself catches the "operator drops the source doc next to
     opp.yaml" case — jjackson/ace#299.)

     **Writing a new durable per-opp file?** Register it in
     `lib/opp-root-files.ts` in the same PR, or Step 5b will migrate it
     and the skill will stop finding it on the next run. Per-RUN state
     belongs under `runs/<run-id>/`.

     **Do NOT re-propose gating this on Drive AUTHORSHIP.** The obvious
     structural fix — ask "did ACE write this?" instead of "is this name
     registered?" — was measured against the live Drive root on 2026-09-07
     and does not work: ACE's root is a SHARED DRIVE, so `owners[]` is
     EMPTY on 68 of 68 opp-root files, `lastModifyingUser` never resolves
     to a human across 132 files, and 54 of 64 operator-dropped files
     already inside `inputs/` carry the service account as last modifier —
     the same value an ACE-authored draft carries. A gate built on it would
     decline to migrate the partner's own source documents. Full numbers
     and the `appProperties` alternative: `lib/opp-root-files.ts` § Why
     this is still an enumeration (ace#2112).
   - **5c. Capture the manifest — files AND the ids of the subfolders you
     did not descend into.** List `<opp>/inputs/` via `drive_list_folder`.
     For each direct child FILE, capture `{file_id, name, mime_type}` under
     `inputs:`. For a Drive SHORTCUT, also capture `resolved_target_id` and
     `resolved_target_mime_type`. `generate_inputs_manifest` already returns
     both, and `drive_list_folder` returns them as `shortcutDetails.targetId` /
     `.targetMimeType`. Phase 1 reads comment threads at the target, because
     `drive_list_comments` does not follow shortcuts: the shortcut's own id
     answers `File not found` (ace#2372). For each direct child SUBFOLDER, capture
     `{folder_id, name}` under `subfolders_not_listed:` — **mandatory, not
     optional** (ace#1648). Also record `source_folder_id`, the `inputs/`
     folder's own id. No extra call is needed for the subfolders:
     `generate_inputs_manifest` already returns them in `files[]` carrying
     `mime_type: application/vnd.google-apps.folder` — it is this step that
     used to drop them on the floor. Write the result as
     `runs/<runId>/inputs-manifest.yaml` via `drive_create_file`:

     ```yaml
     opportunity: <opp>
     run_id: <runId>
     captured_at: <ISO timestamp>
     source_folder_id: <inputs-folder-id>
     inputs:
       - file_id: <id>
         name: <name>
         mime_type: <mime>
       - file_id: <shortcut-id>
         name: <name>
         mime_type: application/vnd.google-apps.shortcut
         resolved_target_id: <target-id>          # shortcuts only
         resolved_target_mime_type: <target-mime> # shortcuts only
       - ...
     subfolders_not_listed:        # ALWAYS present; `[]` when there are none
       - folder_id: <id>
         name: <name>
       - ...
     ```

     **Why the folder ids are mandatory.** `inputs[]` stays direct-child
     FILES only — its job is to freeze the evidence set Phase 1 synthesizes
     from, and widening it would change what counts as evidence. But a
     published instrument bundle is naturally a SUBFOLDER of `inputs/` (a
     vendor download), and `pdd-to-deliver-app` Step 4k resolves the
     `[FIXED]` source instrument FROM THIS MANIFEST. With no folder id
     recorded, that workbook is unaddressable, 4k used to skip silently, and
     the run reported green having verified no constants at all — the
     `hh-poverty-targeting` failure class (9 of 17 scorecard point values
     wrong, 101 lookup values invented). Recording the id lets 4k walk it one
     level; it is NOT permission to compose a path by name.

   - **5d. Halt only if still empty.** If after auto-create + migration
     `<opp>/inputs/` contains zero direct child files, halt with the
     fallback message in § Fallback below. Subfolders inside `inputs/`
     don't count as files; if every direct child is a subfolder the
     manifest's `inputs[]` is empty and the same fallback fires — their ids
     are still recorded under `subfolders_not_listed` per 5c, but a manifest
     with no evidence files is not a Phase-1 seed.

   Phase agents materialize their own `<N>-<phase>/` folders when
   they run (see § Per-Phase Folder Lifecycle); the orchestrator does
   NOT pre-create `1-design/` here. The manifest is the sole seed for
   Phase 1 — `idea-to-pdd` reads each file via the manifest's
   `file_id`s as the evidence pack (no file is copied into the run
   folder; no single `pdd.md` is picked). Free-text seed material goes
   into `inputs/` as a regular file.

6. **Initialize `run_state.yaml`** at `<opp>/runs/<runId>/run_state.yaml` with:
   - `mode`, `created` (ISO timestamp), all steps as `pending`
   - `initiated_by: <email>` from `git config user.email` (fallback: `unknown`)
   - `last_actor: <email>` and `last_actor_at: <ISO timestamp>` — same email,
     same timestamp at creation
   - `opportunity: <opp>` (matches the State Schema field name) and
     `run_id: <runId>` — recorded so a transcript reader can identify
     the run from run_state.yaml alone.
   - `workspace: <run_workspace.workspace>` — the ace-web workspace the run
     is built in (written on EVERY run, default workspace included). Every
     later reader — the summary URL, `run-surface-audit`,
     `output-preview-capture`, `/ace:release` — takes the workspace from here.

7. **Ingest the prior run, and close it out.** A new run does NOT start
   from nothing and does NOT start from everything. Both halves matter and
   neither happens by itself.

   - **7a. Inherit.** The prior run is the newest older sibling under THIS
     opp folder's `runs/` — in the run's own workspace (`resolve_opp_path`
     with `aceRootFolderId: run_workspace.drive_root_folder_id`). For a
     partner workspace that is the partner's run (e.g. the clone its reviewers
     already reviewed), and the reviewers' saved answers bind from that
     workspace's own `<opp>/inputs/decision-overrides.yaml` — ace-web writes it
     under the workspace's Drive root and `decisions_append_rows` walks up
     from THIS run folder to find it, so nothing extra is needed as long as
     the run folder is in the right workspace. Call `ingestPriorRun` from
     `lib/decisions-ingest.ts` with the **immediately-prior run's**
     `decisions.yaml` plus the accumulated `human-decided` set. What
     carries is weighted by WHERE a decision came from, never by how
     recent it is: `human-decided` **binds**, `ai-default` is **advisory**
     and freely re-decidable, `superseded` does not travel. Read **one
     run back**, never the full history — that is the anti-cruft rule,
     and it is why the operator had to hand-reset an opp's
     `open-questions.md` on 2026-08-19 after six runs of ACE's own
     reasoning had piled up.

     Before writing any decision row, check it with
     `conflictsWithRuling`. A non-null result means this run is about to
     overwrite something a human settled: honour it, or record the change
     as an explicit revision naming the person to re-escalate to. The
     check matches on `id` AND `feedback_ref`, because a run that renames
     the question would otherwise walk straight past the ruling — one
     reviewer's 9 comments were raised under 22 different ids.

   - **7b. Close out the run this one replaces.** A run that was killed
     mid-phase never executes again, so it cannot write its own epitaph —
     and abandonment is the MAJORITY path, not an edge case. Starting a
     fresh run is the evidence the old one died. Write `outcome` onto the
     PRIOR run's `run_state.yaml` (`lib/run-record.ts`): `state`,
     `determined_by: next-run`, `closed_by: <this run id>`, and the
     `cause`/`cause_class` if you know it. When you cannot say, use
     `inferOutcome` — it needs no cooperation from the dead session.

     Also write this run's `lineage` (`supersedes` / `forked_from` plus a
     one-line `reason`). ACE has been recording that reason as prose for
     months — `hh-poverty-targeting/20260728-0705`'s notes open with
     "WHY A FRESH RUN, NOT A RESUME OF 20260727-1406:" and then explain it
     correctly. `lineage.reason` is where that sentence belongs.

   Both are cheap and both are load-bearing: without 7a a reviewer's
   ruling is re-derived from scratch every run, and without 7b the run
   history is a row of anonymous stopping points.

8. **Ensure `<opp>/opp.yaml` exists.** Read it (`drive_read_file`); if
   missing, create with:

   ```yaml
   display_name: <opp>          # default to slug; operator can edit later
   slug: <opp>
   tags: []
   created_at: <ISO timestamp>
   created_by: <email>
   ```

   If opp.yaml already exists, leave it alone — skip this step entirely
   on existing opps. `connect-program-setup` is the only phase skill
   that mutates `opp.yaml` (writes the durable `connect.program` block
   on first program create). All other per-run state lives in
   `run_state.yaml.phases.*.products.*`; ace-web enumerates runs by
   scanning `runs/` directly, not by reading opp.yaml.

7b. **Write the per-run `README.md` index.** Call the
   `render_run_readme` atom with `{runId: "<runId>"}` (omit
   `phaseStatus` — all phases default to `pending` at this point); it
   returns `{markdown}`. Then write the markdown to
   `<opp>/runs/<runId>/README.md` via `drive_create_file` — using the
   run folder id returned by Step 5's `drive_create_folder`. The
   `render_run_readme` call (id-free) and the `drive_create_file` write
   batch into Step 5's second message (the file-writes batch), NOT into
   the folder-create message. **This is the ONLY place you call
   `render_run_readme`.** From here on the README refreshes itself: the
   boundary fence's `verify_phase_artifacts` call derives the phase-status
   map from `run_state.yaml` and rewrites `README.md` on every phase
   completion, reporting `readme_refreshed` — see § Per-Phase Folder
   Lifecycle in `agents/orchestrator-reference.md`.

   Do NOT shell out to `npx tsx -e "..."` against `lib/run-readme.ts`
   — the `render_run_readme` atom exists specifically to remove that dance.

9. **Log the run setup explicitly.** Emit a log line in this exact form
   so transcript readers and ace-web's ingest can pick it up:

   ```
   [orchestrator] starting workspace=<workspace> opp=<opp> run_id=<runId> mode=<mode>
     tenancy: hq=<hq_domain> pm_org=<pm_org> holding_org=<holding_org> ocs=<ocs_team> (<ocs_source>)
     inputs_folder=<opp>/inputs (read-only, <N> files in manifest)
     run_folder=<opp>/runs/<runId>
     manifest=<opp>/runs/<runId>/inputs-manifest.yaml
   ```

10. **Begin Phase 1.**

### Fallback — `inputs/` is still empty after auto-create + migration

Stop with this message. Fires when the explicit-opp path's Step 5d
finds zero files in `inputs/` after the orchestrator auto-created the
folder and tried to migrate any stray top-level docs (5a + 5b), AND
when the zero-arg discovery path finds no opp at all with an `inputs/`
that has files in it. Do NOT silently fall back to the legacy `PDD/`
picker.

> Opp `<opp>` has no source material in `inputs/` (orchestrator
> already auto-created the folder and tried to migrate any top-level
> docs into it — nothing was found).
>
> `inputs/` is the human-curated evidence pack that seeds the PDD.
> Drop in any combination of source docs, SOPs, questionnaires,
> spreadsheets, prior-pass drafts, or notes — there is no required
> filename. Phase 1 (`idea-to-pdd`) reads everything in `inputs/`
> and synthesizes a formal PDD as the Phase 1 output.
>
> Drop the source material into `ACE/<opp>/inputs/` (the folder
> already exists), and re-run `/ace:run <opp>`. Top-level drops
> directly under `ACE/<opp>/` are also fine — the orchestrator
> auto-migrates them into `inputs/` on next run.

The legacy `PDD/` flat folder is kept readable by ace-web for back-compat
viewing of legacy opps, but is no longer consulted for new runs.

## Workflow

When invoked with an opportunity, execute these phases in order.

> **Phases 9–10 are not yet live — this is the single authoritative
> statement of the boundary.** `/ace:run` runs Phases 1–8, halts at the
> PAUSE (`solicitation-review` is a manual, HITL-gated step), and does
> **not** dispatch `Agent(execution-manager)` or `Agent(closeout)`. The
> Phase 9 and Phase 10 blocks below are forward-spec — the contract for
> when execution is enabled — and both agents additionally self-guard
> (see `agents/execution-manager.md`). Because this statement is
> authoritative, the per-phase `Gate:` fields and § Modes do not restate
> it; they point here. To turn Phase 9 on, remove the agent self-guards
> and re-validate the external-comms pause points.
>
> **One exception: simulated mode.** A run whose `optional_steps` block has
> `simulate_weeks` or `supply_chain` continues past the PAUSE. It runs
> `solicitation-review` inline (operator approval at L0, award to the ACE
> winner org), then dispatches `Agent(execution-manager)` with
> `mode: simulated`. That mode contacts no real LLO and makes no Connect
> mutation (§ Optional steps). Real Phase 9 and Phase 10 are still not live.

**Per-phase block shape.** Each `### Phase N` block lists `Dispatch`, `Inputs (inline at handoff)`, `Atoms / skills used`, `Products`, and optionally `Gate` + `Notes`. Two contracts apply to **every** phase and are NOT restated per block — read them once here:

- **Write-back.** Every phase writes `phases.<phase-name>.{status, started_at, completed_at, verdict, summary_artifact, steps}` per [§ Phase Write-Back Contract](orchestrator-reference.md#phase-write-back-contract). The boundary fence (§ Phase boundary fence below) governs WHEN.
- **Gate baseline.** Any `[BLOCKER]` from the phase's eval verdicts halts the run, regardless of mode. The per-phase `Gate:` field below only lists *additional* named pause points or phase-specific gate behavior beyond that baseline; absence of a `Gate:` field means "BLOCKER-only, no named pause point in default mode" — see [§ Pause Points](orchestrator-reference.md#pause-points) for the full table.

`Inputs (inline at handoff)` items are passed via the prompt template in § Pre-flight & per-phase conventions → "Pass artifacts inline at phase handoff". Read the label as *passed at handoff*, not as *inline bytes required*: an input over the 40,000-char inline cap — most often the PDD — is passed **by reference** (fileId + `total_length` + a `drive_read_file(fileId, writeToPath=…)` instruction) per that section's guard.

### Phase 1: Idea to Design

**Dispatch:** `Agent(idea-to-design)`.

**Inputs (inline at handoff):** the inputs manifest and `run_state.yaml`.

**Open asks from the previous run — a check, never an input.** Open asks
are a FILTER over decision rows, never a file (operator decision 2026-10-07,
ace#2757): a live row with an unanswered `review_ask` or `status: deferred`
(`lib/open-asks.ts` `openAsks`; `docs/decisions-contract.md § Open asks`).
The open-questions ledger is retired and nothing reads it — not a migrated
opp's, not an un-migrated one's. Phase 1 re-derives its own asks from the
inputs and the design. Answers a person gave persist through
`inputs/decision-overrides.yaml` and bind at the decisions write boundary, so
nothing about an ANSWER needs carrying. What is left is making sure no
unanswered ask silently disappears. So after `Agent(idea-to-design)` returns,
and before the Phase 1 boundary fence:

```
decisions_open_asks(runFolderId, opportunity, run_id, throughPhase: 1)
```

It finds the previous run (the newest older sibling under `runs/` that has a
`decisions.yaml`), filters ITS decisions log through the same `openAsks`
predicate, and reports, in `carried`, which of those Phase 1 asks this run
re-derived (same id, same `feedback_ref`, or a re-worded question). For each
id in `carried.missing`, append its ready-made entry from `carried.residuals`
to `phases.idea-to-design.residuals` (`update_yaml_file`, `merge: 'deep'` —
arrays replace wholesale, so send the whole list). That is all the previous
log is read for: **never copy a value, an option or a reasoning out of it** —
run independence holds; values are re-derived, and `decisions_enrich` turns
each residual into an ask on this run with this run's "not decided" value.
`carried: null` (first run, or no earlier run with a decisions log) is
normal. Name the missing asks at the Phase 1→2 pause. Do NOT widen
`generate_inputs_manifest` to opp-root files: the manifest's job is to freeze
`inputs/`.

**Atoms / skills used (orchestrator-visible only):** `Agent(idea-to-design)`.

**Products:** PDD (`1-design/idea-to-pdd.md`) — the formal design doc; Work Order (`1-design/pdd-to-work-order.gdoc`) — contractual draft derived from PDD + decisions.yaml. Both are required outputs of Phase 1; the work order chain (Steps 2, 2.4, 2.5 in `agents/idea-to-design.md`) runs after the PDD chain.

**Gate:** checkpoint-on-`idea-to-pdd` — a `[BLOCKER]` halts the run with `status: blocked` and no prompt (`default`/`auto`). In `review` mode this is the natural human checkpoint at the Phase 1→2 boundary.

### Phase 2: Scenarios & Acceptance Planning

**Dispatch:** `Agent(scenarios-and-acceptance)`.

**Inputs (inline at handoff):** approved PDD (`1-design/idea-to-pdd.md`), Phase-1 verdicts (`1-design/idea-to-pdd-{qa_result,eval_verdict}.yaml`), `run_state.yaml`.

**Atoms / skills used (orchestrator-visible only):** `Agent(scenarios-and-acceptance)`. Internally the agent runs `pdd-to-test-prompts` (+ QA + eval) then `pdd-to-app-journeys` (+ eval).

**Products:** opp-specific test prompts (`2-scenarios/pdd-to-test-prompts.md`) — Q&A scenarios the Phase 5 OCS deep QA gate judges chatbot answers against; expected app journeys (`2-scenarios/pdd-to-app-journeys.md`) — UX-intent scenarios the Phase 6 shallow app QA and `/ace:qa-deep` grade FLW app behavior against. Both are AI interpretations of the AI-authored PDD — "what we'd expect," not ground truth.

**Notes:** The two skill chains are independent of each other (both read only the PDD) so a `[BLOCKER]` from one doesn't necessarily implicate the other.

### Phase 3: CommCare Setup

**Dispatch:** `Agent(commcare-setup)`.

**Inputs (inline at handoff):** PDD, prior-phase verdicts (`1-design/idea-to-pdd-{qa_result,eval_verdict}.yaml`), `run_state.yaml`.

**Atoms / skills used (orchestrator-visible only):** `Agent(commcare-setup)`, which itself dispatches `/nova:autobuild` for `pdd-to-learn-app` + `pdd-to-deliver-app` (each Nova call is `Agent(nova:nova-architect-autonomous)`, landing at depth 2).

**Products:** Learn app, Deliver app, deployed apps on CCHQ, test results (`3-commcare/app-test-cases.yaml` + `app-test-cases/J*.yaml`). (Training materials moved to Phase 6 (`qa-and-training`) in 0.9.0.)

**Gate:** checkpoint-on-`app-deploy` — a `[BLOCKER]` halts with `status: blocked`, no prompt, in `default`/`auto`; pauses in `review`.

**Notes:** Phase 3 is a subagent, which gives the heaviest phase in the run its own context window — but a subagent inherits nothing, so **Inputs** above must be complete at handoff. See `CLAUDE.md § Agent topology`. The stall watchdog does **not** run down while this phase waits on the Nova architect — measured, see § Auto-retry silent Agent dispatches — so a long Nova build is not a reason to flatten Phase 3 to inline (ace#2059).

**Multi-role runs** (the PDD lists two or more `worker_roles` and does not choose one shared opportunity — `lib/worker-roles.ts`, `skills/_worker-roles.md`): Phase 3 builds one Learn + Deliver pair PER ROLE — the primary role at `products.apps.{learn,deliver}` as always, each other role at `products.apps.roles.<key>`, with `products.apps.worker_roles` listing them. On a resume it builds only the roles whose pair is not yet released (`commcare-setup.md § Step 0.95`). **Before dispatching Phase 4 — including on a resume whose Phase 3 is already `done` — run `scripts/worker-roles.ts --pdd <pdd> --commcare-products <phase 3 products as JSON>`; a non-empty `owed_by_phase3` means the PDD gained a role after Phase 3 finished. Set `phases.commcare-setup.status: in_progress` (`merge: 'deep'`) and dispatch `Agent(commcare-setup)` again** — its Step 0.95 restores "every declared role has a released pair" and builds only the missing roles, leaving the released pairs alone. Phase 4 refuses to start with roles owed (`connect-setup.md § Step 2b` entry guard). The Phase 3→4 release check (each app released at or after its latest upload, ace#2938) applies to every role's apps, read from `3-commcare/roles/<key>/` for the extra roles.

### Phase 4: Connect Setup

**Dispatch:** `Agent(connect-setup)`.

**Inputs (inline at handoff):** PDD, Phase-3 verdicts (`3-commcare/{pdd-to-learn-app,pdd-to-deliver-app,app-deploy,app-test-cases}-{qa_result,eval_verdict}.yaml`), `3-commcare/app-deploy_summary.md`, `run_state.yaml`.

**Atoms / skills used (orchestrator-visible only):** `Agent(connect-setup)`.

**Products:** Program configured; Opportunity configured with verification rules and delivery/payment units; opportunity **activated** (`is_test=true`); ACE test user (`${ACE_E2E_PHONE}`) pre-invited (`4-connect/connect-program-setup.md`, `4-connect/connect-opp-setup.md`); and the Phase 4 decision rows (rule rows with `scope` + `enforcement`, latitudes, ambiguities) — the review artifact is the decisions log (`docs/decisions-contract.md`).


**Notes:** Phase 4 activates the opp and invites the ACE test user (`${ACE_E2E_PHONE}`) so Phase 6 `app-screenshot-capture` has a real signed-in user (not placeholder screenshots). The opp is created with `is_test=true` so prod LLO-facing analytics/payment exports/partner dashboards exclude these dogfood runs; activation here is therefore not a Phase 8→9 boundary violation. Phase 9's `llo-launch` is idempotent on already-active opps (skip-and-log) and still sends the real-LLO invite to the awarded LLO. LLO invite-list prep is deferred to Phase 9. After Phase 4 completes, the orchestrator refreshes `current/` shortcuts (see § Per-Phase Folder Lifecycle in reference). **Multi-role runs:** Phase 4 creates one opportunity per role on the one program, each wired to its own role's released apps (`products.connect.opportunity` = primary, `products.connect.role_opportunities.<key>` = the rest); add each role's `3-commcare/roles/<key>/app-deploy_summary.md` to the Inputs. `verify_phase_products` fails a `done` Phase 4 that is missing an opportunity for any role Phase 3 built.

### Phase 5: OCS Setup

**Dispatch:** `Agent(ocs-setup)`.

**Inputs (inline at handoff):** PDD, opp-specific test prompts (`2-scenarios/pdd-to-test-prompts.md`), Phase-4 verdicts (`4-connect/{connect-program-setup,connect-opp-setup}-{qa_result,eval_verdict}.yaml`), `run_state.yaml`.

**Atoms / skills used (orchestrator-visible only):** `Agent(ocs-setup)`.

**Products:** per-opp OCS chatbot cloned from the golden template with opp-specific RAG collection; quick smoke qa+eval passed; deep pre-launch qa+eval passed against opp-specific test prompts; embed credentials ready for Connect (`5-ocs/ocs-agent-setup.md`).

**Gate:** checkpoint-on-`ocs-chatbot-eval --quick` — a `[BLOCKER]` halts with `status: blocked`, no prompt, in `default`/`auto`; pauses in `review`.

**No chatbot in scope:** when `scope.chatbot.included` is `false` (§ Chatbot scope), do not dispatch; write the declared skip instead. **Notes:** Each quality gate is a qa→eval pair — `ocs-chatbot-qa` captures a transcript, `ocs-chatbot-eval` grades it. Ends with a human-in-the-loop step to paste the widget credentials into the Connect opportunity until `update_opportunity` lands (CCC-301). After Phase 5 completes, the orchestrator refreshes `current/` shortcuts (see § Per-Phase Folder Lifecycle in reference).

### Phase 6: QA and Training

**Dispatch:** `Agent(qa-and-training)`.

**Inputs (inline at handoff):** PDD, Phase-3 outputs (`3-commcare/app-test-cases.yaml` + per-journey recipes under `3-commcare/app-test-cases/J*.yaml`), Phase-5 chatbot URL (`5-ocs/ocs-agent-setup.md`), `run_state.yaml`.

**Atoms / skills used (orchestrator-visible only):** `Agent(qa-and-training)`. Internally the agent runs `app-screenshot-capture` (executor — runs the smoke recipes from Phase 3's `app-test-cases.yaml`) → 5 per-artifact training skills in parallel (`training-llo-guide`, `training-flw-guide`, `training-quick-reference`, `training-faq`, `training-deck-generate`) → `training-deck-render` (sequential after deck-generate; skipped if `ACE_TRAINING_DECK_TEMPLATE_ID` unset) → `training-onboarding-email` (LAST — links by URL to other docs).

**Products:** Phase-6 artifacts under `6-qa-and-training/` — screenshot bundles, 5 training docs (LLO guide, FLW guide, quick reference, FAQ, deck spec), optional training deck render, onboarding email.

**Notes:** One live dispatch per run: the agent claims `phases.qa-and-training.dispatch` first and refuses while another live dispatch holds it; a re-dispatch after a returned dispatch names it in `supersedes` (§ Auto-retry silent Agent dispatches, ace#3352). Phase 6→7 is no longer a mandatory pause (§ Modes). No 1-1 LLO contact happens here — that begins in Phase 9. Phase 6 splits shallow (in `/ace:run`, ~5 LLM judges) vs deep (out-of-band via `/ace:qa-deep`); `llo-launch` (Phase 9) requires fresh deep verdicts. **App-QA-only mode — READ it, never DERIVE it.** The mode is active ONLY when `phases.qa-and-training.mode` is literally `app-QA-only` in the loaded `run_state.yaml`, an explicit opt-in written by whoever seeded the run (the iteration-loop case). When it is set, add a context line to the dispatch — "run app-QA-only mode per your agent definition" — so the agent runs only the mobile app-QA walk and marks the Step-2 training skills `skipped` (`agents/qa-and-training.md § Mode: app-QA-only`). **Do NOT infer it from `phases.ocs-setup.status == skipped`** (ace#2897): skipping the chatbot is the normal shape of a 1/2/3/4/6 run, every training skill needs only the PDD and the built apps, and that inference silently stripped all seven partner-facing training artifacts from such a run while the phase still reported `verdict: pass` — the same field waiving the boundary fences, so nothing asked where they went. A run without Phase 5 gets Phase 6 IN FULL, with the optional OCS widget URL simply omitted. **When the run DECLARED no chatbot** (`scope.chatbot.included: false`, § Chatbot scope — the declaration, not Phase 5's status), Phase 6 still runs in full; add `chatbot: none — <scope.chatbot.reason>` to the dispatch so no artifact mentions a support chatbot, and `ocs-knowledge-refresh` records `status: skipped, reason: chatbot-not-in-scope`.

### Phase 7: Synthetic Data and Workflows

**Dispatch:** three dispatches, the DDD loop owned HERE, not nested in the phase.

1. `Agent(synthetic-data-and-workflows)` with the context line
   `ddd: orchestrator-owned` under `## Your task`. It builds the phase's products
   (Steps 0 → 3.1), writes `products.synthetic.ddd_handoff`, and returns with
   `status: in_progress`.
2. **Before the silent-retry rule, ask `phase7DddStep(block)`** (`lib/ddd-handoff.ts`)
   — an `in_progress` Phase 7 carrying a hand-off is WAITING ON THE LOOP, not a
   silent failure, and re-dispatching the build half regenerates its data.
   - `dispatch-ddd` → first (re)write the loop config and get the env block:
     `node "$ACE_ROOT/node_modules/tsx/dist/cli.mjs" "$ACE_ROOT/scripts/write-ddd-loop-config.ts"
     --runs-dir <runs_dir> --ddd-dir <ddd_dir> --workspace <workspace>` (all from the hand-off;
     `phase7DddStep` derives `ddd_dir` for an older hand-off). It writes
     `<ddd_dir>/config.yaml` from `config/ddd-loop.yaml` and prints two `export`
     lines. Then read the prompt file (`drive_read_file(prompt_file_id)`) and
     dispatch `Agent(canopy:ddd)` with it verbatim — **prepended with those two
     lines when it does not already start with them**, so every canopy command in
     the loop runs with `CANOPY_DDD_RUNS_DIR` = `runs_dir` and `DDD_DIR` = `ddd_dir`
     (without `DDD_DIR` canopy reads no config: `lib/ddd-loop-config.ts`).
     `--resume <resume_run_id>` is already in the prompt when Step 3.1 found a run
     to adopt. **Then wait on its completion notification — end your turn with
     one status line; no sleep, no poll loop** (§ Anti-patterns → Waiting on
     children). When it
     returns, read `<runs_dir>/<ddd run id>/run_state.yaml` `terminal_status` and
     write `products.synthetic.ddd_run_id` + `ddd_terminal_status` (deep merge)
     BEFORE step 3, so a session that dies now resumes at finalize instead of
     starting a second loop.
   - `finalize` → step 3. `malformed` → re-dispatch step 1 once (it rewrites the
     hand-off), then surface. `build` → the ordinary retry rules.
3. `Agent(synthetic-data-and-workflows)` with `mode: finalize` — Steps 3.9 → 4.5
   from the loop's ending; it flips `status: done`. The boundary fence runs after
   THIS dispatch, not after step 1.

On a resume, `phase7DddStep` on the loaded block says which of the three to run.

**A design with one worker or no partner organisation skips the phase.** Dispatch 1
returns `status: skipped`, `skip_reason: design-below-cascade-scale` with the PDD lines
it rests on (`agents/synthetic-data-and-workflows.md § Scale`, ace#2806). `phase7DddStep`
reads `skipped` as `done`, so dispatches 2 and 3 never run. Report the skip and its
`skip_detail` in the run summary; it is not a failure, and no repair is needed.

**Inputs (inline at handoff):** PDD, Phase-4 Connect identifiers (`4-connect/connect-opp-setup.md`), `run_state.yaml`.

**Atoms / skills used (orchestrator-visible only):** none directly — the phase agent owns them. Internally: authors a story-coherent synthetic-data manifest from the PDD, generates fixture data via the connect-labs MCP, instantiates the LLO weekly review + program admin audit workflows, polishes them per-opp, and runs persona walkthroughs that produce stakeholder-ready HTML decks.

**Products:** synthetic narrative manifest; fixture FLW/visit/payment data; two demonstrative workflows (`llo_weekly_review`, `program_admin_audit`); per-persona walkthrough HTML decks; single one-page summary (`7-synthetic/synthetic-summary.md`).

**Gate:** **no phase pause** — `/ace:run` proceeds straight from Phase 7 to Phase 8 without halting (no run-time gate; see § Pause Points in reference).

**Notes:** **Under `/ace:run` the DDD loop is dispatched from here (above), one level shallower than when the phase runs it itself** — the phase keeps its own `Agent(canopy:ddd)` for every other dispatcher. **Depth constraint — Phase 7 is a subagent, and the chain below it is the deepest ACE has.** On that fallback path its Step 3 dispatches `Agent(canopy:ddd)`, which fans out per-scene judges and specialist fixers of its own. As a subagent the chain computes to depth 4 inside a budget of 5 (`lib/agent-depth.ts`), which buys the heaviest remaining phase its own context window. It had been a procedure doc while the budget could not carry that; the budget, not the form, was the constraint. When `spark-facilitator/20260813-2126` ran it as a subagent, the nested dispatch was unreachable under the Claude Code of the time, so only a single render+judge pass executed — no loop, no convergence rule, no stopping rule — and a human halted it after four hand-driven iterations. That cause was an insufficient depth budget, now pinned at 5. The graph stays machine-checked so it cannot outgrow that budget — `test/lib/agent-depth.test.ts`. Same reasoning as Phase 3.

**No irreversible external action.** The connect-labs `SyntheticOpportunity` row is reversible via `synthetic_disable`; workflows can be deleted via `workflow_delete`. See `agents/synthetic-data-and-workflows.md`.

### Phase 8: Solicitation Management

**Dispatch:** `Agent(solicitation-management)`.

**Inputs (inline at handoff):** PDD (with PDD-named candidate LLOs, if any), Phase-7 summary (`7-synthetic/synthetic-summary.md`), `run_state.yaml`.

**Atoms / skills used (orchestrator-visible only):** `Agent(solicitation-management)`. Internally the agent runs `solicitation-create` (always) → `llo-invite` (**publish-only by default — `llo-invite` is a no-op unless the operator opts in via `--invite-candidates` / `ACE_SOLICITATION_INVITE_CANDIDATES`**).

**Products:** solicitation derived from the PDD published on labs.connect.dimagi.com via the `connect-labs` MCP. **Candidate-invite emails are OFF by default (publish-only).** When the operator explicitly opts in, the agent emails PDD-named candidate LLOs the public URL (no-op if the PDD names no candidates). The dispatch prompt MUST carry the publish-only override unless opt-in is set — see § Modes → Phase 6→7 transition.

**Gate:** terminal — `/ace:run` halts after this phase (Phase 8→9 boundary; see § Workflow callout for the authoritative statement). `selected_llo` is populated only by the manual `/ace:step solicitation-review` (HITL-gated `award_response`).

**Optional steps (only when the run's `optional_steps` block enables them; § Optional steps):** the dispatch prompt carries the block. Inside Phase 8 the agent then runs:
- `solicitation-create` with `is_public: false` (`private_solicitation`);
- `solicitation-google-form` (`google_form`);
- `solicitation-seed-responses` (`seed_responses`), with the ACE winner's response bound to `llo_org` when `ace_winner` is on.

With `simulate_weeks` / `supply_chain` the run does not halt here. The orchestrator runs `solicitation-review` inline at L0 (HITL award to the ACE winner) and then dispatches Phase 9 in simulated mode.

**Notes:** The recurring `solicitation-monitor` skill polls labs for responses while the solicitation is open; runs OUTSIDE `/ace:run` (cron or manual dispatch). Its cross-run write semantics are TBD pending Phase 8+/8 architecture decisions. `solicitation` and `selected_llo` are separate sub-blocks under `phases.solicitation-management.products.*` — only `solicitation-review` populates `selected_llo`.

### Phase 9: Execution Management

**Not yet live** — `/ace:run` does not reach this phase (§ Workflow callout); the block below is forward-spec for when execution is enabled, and `agents/execution-manager.md` self-guards against accidental dispatch.

**Simulated mode (optional, live).** Dispatched only when `optional_steps` has `simulate_weeks` or `supply_chain` and `selected_llo.synthetic_winner: true` is recorded. The dispatch prompt names `mode: simulated` and carries the block. The agent runs `supply-chain-setup` → `supply-chain-procure` → `supply-chain-fulfil` (`supply_chain`), then `simulated-execution`, which calls `supply-chain-operate` and `simulated-weekly-review` once per simulated week (`simulate_weeks`). It writes `phases.execution-management.mode: simulated`, with `products.supply_chain` / `products.simulation`. **No real-LLO step runs in this mode:** no email, no Connect invite, no `llo-onboarding` / `llo-uat` / `llo-launch`. Phase 10 is not dispatched after it.

**Dispatch:** `Agent(execution-manager)`. **Entry gated on `phases.solicitation-management.products.selected_llo.org_slug` being populated by Phase 8's `solicitation-review`** in the current run's `run_state.yaml`.

**Inputs (inline at handoff):** PDD, Phase-6 training artifacts (5 docs + onboarding email under `6-qa-and-training/`), Phase-5 chatbot URL (`5-ocs/ocs-agent-setup.md`), `selected_llo` (from run_state.yaml.phases.solicitation-management.products.selected_llo), `run_state.yaml`.

**Atoms / skills used (orchestrator-visible only):** `Agent(execution-manager)`.

**Products:** the awarded LLO onboarded (Connect program-level invite + ACE onboarding email with widget link); UAT completed; opportunity activated (go-live); ongoing monitoring active.

**Gate:** specification only — Phase 9 is not live (`agents/execution-manager.md` halts before any step). When enabled, the `llo-onboarding` / `llo-uat` / `llo-launch` external-comms gates need a mechanism that is not `AskUserQuestion`, which is withheld from subagents. See § Pause Points in reference.

**Notes:** Phase 9 is the first 1-1 LLO contact in the lifecycle. Recurring skills (`timeline-monitor`, `flw-data-review`, `ocs-chatbot-qa-monitor`, `ocs-chatbot-eval-monitor`) run on schedule during the active opportunity. `llo-launch` requires fresh deep verdicts (Phase 6 `/ace:qa-deep` output).

### Phase 10: Closeout

**Not yet live** — gated behind Phase 9 (§ Workflow callout); forward-spec for when execution is enabled.

**Dispatch:** `Agent(closeout)`. **Triggered when the opportunity reaches its end date.**

**Inputs (inline at handoff):** Phase-9 outputs (LLO onboarding + UAT + go-live artifacts under `9-execution-manager/`), `selected_llo` (from run_state.yaml.phases.solicitation-management.products.selected_llo), `run_state.yaml`.

**Atoms / skills used (orchestrator-visible only):** `Agent(closeout)`.

**Products:** Invoices pulled; Jira payment ticket created; LLO feedback collected; learnings summarized; cycle graded.

**Gate:** specification only — unreachable while Phase 9 is not live. When enabled, the `opp-closeout` Jira payment ticket needs the same non-prompt mechanism as the Phase 9 gates.

**Notes:** Triggered by end-date, not by phase chaining — Phase 10 does NOT run automatically as part of `/ace:run` continuation from Phase 9. The closeout agent owns the trigger condition. The terminal verdict for Phase 10 is `closed` (terminal-phase synonym for `pass` — see § Phase Write-Back Contract in reference for the full enum).

## Between Phases

A phase boundary has a fixed mechanical sequence — don't improvise it
here. The tool sequence (write-back + the two verifiers + `decisions-render`)
is § Phase boundary fence below; whether to pause or email at the boundary
is § Modes:

- `auto` — email the admin group at each step, continue.
- `default` — continue silently across Phases 1→2 … 7→8 unless a
  `[BLOCKER]`/hard error or a named Pause Point fires (§ Pause Points).
  The 6→7 and 7→8 transitions are NOT mandatory pauses; the run
  terminates at the Phase 8→9 boundary (§ Workflow callout).
- `review` — present a summary and wait for approval to continue.

## Phase boundary fence

The verifier's actions happen as the **IMMEDIATE next assistant
message** after the `Agent(<phase>)` tool_result returns. Not after a
solo "Phase X complete" status text in a separate turn.

These actions are independent and MUST be batched into ONE parallel
message:

- `drive_read_file` on `run_state.yaml` (verifier read — used next turn).
- (Optional legacy, and a no-op on every current model — § Step 4.) If `TaskUpdate` resolves, mark the current phase `completed` and the next `in_progress`. Its absence is the default; do not note it.
- `Skill(decisions-render)` to refresh the decisions gdoc (idempotent).

A one-line text summary ("Phase N complete: <verdict>") may accompany
these tool calls in the same message. It must NOT precede them in a
separate turn.

**Anti-pattern** (each a separate assistant turn — ~4 wasted turns ×
8 boundaries ≈ 1–3 min latency per `/ace:run`): a solo "Phase N
complete" text turn, then `drive_read_file`, then
`Skill(decisions-render)`, then `Agent(<next-phase>)` — all in separate
turns instead of one batched message.

**Right pattern.**

```
Turn N:    Agent(<phase>) tool_result
Turn N+1:  ONE message — all 6 tool calls in parallel:
             1. classify_phase_writeback(fileId=<run_state.yaml>, phaseName=<phase>)
                — returns 'ok' | 'missing' | 'in_progress' | 'error' | 'malformed'
             2. drive_list_folder on <runFolderId>/<N>-<phase>/ (artifact verifier)
             3. verify_phase_artifacts(runFolderId, phase=<manifest-key>)
                — returns {phase, ok, missing[], present_count,
                  expected_count, optional_present_count, summary,
                  readme_refreshed}
                  where each missing entry carries {path, producedBy, description}
                — covers the artifact-presence half of the gate;
                  classify_phase_writeback covers the run_state.yaml half
                — ALSO refreshes <run-folder>/README.md from run_state.yaml
                  (derived, not passed). `readme_refreshed:false` + a
                  `readme_note` means the index is stale — mention it, but it
                  never gates the phase.
                — when narrating the result, echo verify.summary verbatim
                  (e.g. "all 4 required artifacts found (+3 optional)"). Do
                  NOT pair present_count/expected_count into a fraction:
                  present counts every file in the folder, expected counts
                  only the required set, so "7/4" is meaningless.
                — for phase=commcare|connect ALSO returns `decisions`
                  {ok, failures[], warnings[], summary, unreadable?}:
                  a build producer that ran (its summary is in Drive)
                  while its skill wrote ZERO live decision rows fails;
                  live partner rows with no `plain` warn
                  (lib/build-phase-decisions.ts; ace#2384). Absent on
                  every other phase.
                — for phase=design ALSO returns `platform_behaviour`
                  {ok, rows, failures[], warnings[], summary, unreadable?}:
                  every live `kind: platform-behaviour` decision row must be
                  `resolved_by: source|api` with a `resolution_citation`
                  before Phase 3 builds on it (lib/platform-behaviour-
                  decisions.ts; ace#3036). Absent on every other phase.
             4. verify_phase_products(fileId=<run_state.yaml>, phase=<phase>)
                — returns {phase, status, ok, mode, issues[]}. Covers the
                  THIRD half of the gate: the typed `products.<block>` handoff
                  the ace-web summary + downstream phases read. `mode:complete`
                  (phase done → shape + required-key completeness),
                  `mode:fragment` (in-flight → shape only), `mode:skipped`
                  (phase has no products contract). Takes the run_state phase
                  name (like classify_phase_writeback), NOT the manifest key.
             5. validate_run_state(fileId=<run_state.yaml>)
                — returns {valid, errors[], warnings[]}. Covers the FOURTH half
                  of the gate: the RUN-LEVEL record (`lineage`, `outcome`,
                  `blockers`), which the other three structurally cannot see.
                  classify_phase_writeback reads `phases.<phase>` only, and the
                  two verifiers read Drive files and one products block — so
                  before ace#2002 a malformed top-level key passed every fence
                  in the run and surfaced in the cross-run view as fact, which
                  `lib/run-record.ts` calls out as worse than an absent one.
             6. (optional legacy) TaskUpdate marking <phase> completed, next
                  phase in_progress — omit entirely unless the tool resolves,
                  which it does not on any current model (§ Step 4). It is a
                  convenience view, not run state; the four checks above are
                  the actual gate
             6b. verify_run_claims(fileId=<claims.yaml>, phase=<phase>)
                — REPORT ONLY. It NEVER HALTS the run, and it deliberately
                  does not appear in the Turn N+2 branch below.
                  *Enforced:* test/agents/run-claims-fence.test.ts.
                — Returns {phase, ok, issues[], due[], missing_says[],
                  met, unmet, not_reached, indeterminate, all_met,
                  summary}.
                — `due[]` is the claims a counterpart's decision says THIS
                  phase's OUTPUT must satisfy, not yet answered. For each:
                  check it against the artifacts this phase just produced,
                  then write the verdicts back in ONE update_yaml_file call
                  — `claims` is an ARRAY, and EVERY merge mode replaces an
                  array wholesale, so build the complete intended list and
                  pass it via localFilePath (CLAUDE.md § update_yaml_file).
                — verdict is MET | UNMET | NOT REACHED | INDETERMINATE.
                  `evidence` is REQUIRED and names what you OBSERVED, not
                  what you concluded. A claim declaring `check.kind: probe`
                  may NOT be recorded `evidence_kind: judged` — if the probe
                  could not run, that is NOT REACHED with the reason.
                  INDETERMINATE must name `would_settle_it`.
                — WRITE `says` TOO. `evidence` is the AUDIT record and is
                  internal by construction (file ids, atom calls, read-path
                  caveats); `says` is the ONE sentence the counterpart
                  reads on the run page and in the reply, in her terms with
                  no internal identifiers. Omitting it renders her a bare
                  pass with nothing behind it — the run page shows `says`
                  and NEVER `evidence` (ace#2420).
                — `missing_says[]` names claims already ANSWERED with no
                  such sentence. Never a gate: add the sentence for any
                  claim this phase answered, and otherwise narrate it.
                — UNMET does NOT halt. Narrate it and keep going: what the
                  counterpart is owed is a diff, and a halt produces none.
                — No claims.yaml in the run folder → skip silently. Most
                  opportunities have none, and that is not a defect.
             7. Skill(decisions-render) — idempotent
           Optional one-line text summary in the same message.
Turn N+2:  Branch on classify_phase_writeback AND verify_phase_artifacts
           AND verify_phase_products AND validate_run_state:
             - classify='ok' AND verify.ok=true AND products.ok=true
               AND run_state.valid=true AND verify.decisions.ok is not
               false (the block is absent outside commcare/connect)
               AND verify.platform_behaviour.ok is not false (absent
               outside design)
                 → advance through the STOP GATE, never straight to the
                   dispatch. The gate must RE-READ run_state.yaml from
                   Drive and check operator_stop_after_phase (§ Ad-hoc
                   stop-after-phase instructions); if `status: pending`
                   AND `phase` equals the phase that just completed,
                   patch it to `status: fired`, do NOT dispatch
                   Agent(<next-phase>), and report the stop. Every repair
                   branch below that comes back clean advances through the
                   SAME gate — a repair that re-ran only one check is not
                   exempt (ace#3330). The gate is Step 0 of Turn N+3.
             - verify.decisions.ok=false (build phase: a producer's build
               memo lists latitudes / ambiguities / rules and its skill
               wrote ZERO decision rows; failures[] names producer + path)
                 → do NOT re-dispatch the producer — re-running
                   pdd-to-deliver-app to repair a log rebuilds the app.
                   Read each failures[].path and append ONE row per memo
                   table entry via decisions_append_rows, under that
                   producer's skill tag, mapped per its SKILL.md
                   § Decisions Log (compose from the memo; never re-derive
                   from the PDD or the app). Re-run the fence once; still
                   false → [BLOCKER] quoting decisions.summary.
                   unreadable=true → re-run the fence once, then
                   [BLOCKER]. decisions.warnings[] (fewer rows than memo
                   entries) never gate — name them in the phase line.
             - verify.platform_behaviour.ok=false (design phase: a
               platform-behaviour question — "does Connect count hidden
               Learn modules?" — is unanswered or answered only by a
               future device walk; failures[] names each row id)
                 → do NOT re-dispatch idea-to-pdd and do NOT start Phase 3.
                   Answer each row from Connect/HQ source (cite
                   `<owner>/<repo>@<sha>:<path>:<line>`) or ONE read-only API
                   probe, per agents/idea-to-design.md § Platform-behaviour
                   questions, and append a superseding row (`supersedes:
                   <id>`) carrying `resolved_by` + `resolution_citation`. If
                   the answer contradicts the PDD, re-run idea-to-pdd-qa —
                   `platform_constraints` will fail and route the fix. Re-run
                   the fence once; still false → [BLOCKER] quoting
                   platform_behaviour.summary.
             - run_state.valid=false → do NOT re-dispatch the phase. No phase
               agent owns the run-level record, so a retry cannot fix it and
               would re-run the phase for nothing. Patch the named paths
               directly via update_yaml_file and re-validate; halt with a
               [BLOCKER] quoting errors[] only if the patch does not clear
               them. Warnings never gate.
             - verify.ok=false (one or more required artifacts missing)
                 → for each entry in verify.missing, silent-dispatch its
                   producedBy via Skill(<producedBy>) with the standard
                   phase-context prompt (opp slug + run_id, no other
                   priors). Cap at 2 attempts TOTAL per boundary; re-run
                   the fence after each batch. If any item remains
                   missing after the cap, halt with a [BLOCKER] listing
                   the unhealed paths + producedBy values.
             - products.ok=false (mode='complete' — the done phase's typed
               `products.<block>` is missing a required handoff key or has a
               drifted shape; `issues[]` names the path)
                 → re-dispatch the producing phase/skill ONE more time with an
                   explicit closing line naming the offending `products` path
                   from `issues[]` (same cap-2 discipline). For the external-
                   resource phases honor the override below (finish inline
                   rather than re-mint). If still not ok after the cap, halt
                   with a [BLOCKER] quoting `issues[]` — the summary page would
                   render a blank section otherwise (jjackson/ace#705).
             - classify='in_progress' → silent-dispatch Agent(<phase>)
                                          retry (see § Auto-retry silent
                                          Agent dispatches above); cap 2
             - classify='missing'     → silent-dispatch Agent(<phase>)
                                          retry, same cap
             - classify='malformed'   → if validate_run_state's full
                                          issue list includes only
                                          fixable gaps (e.g. missing
                                          completed_at), patch via
                                          update_yaml_file stub fallback
                                          per § Phase Write-Back
                                          Verifier in
                                          `agents/orchestrator-reference.md`;
                                          otherwise retry
             - classify='error'       → halt with the [BLOCKER] message
                                          per § Producer Artifact
                                          Verifier; phase itself
                                          returned an error verdict
           **External-resource override (ocs-setup, connect-setup,
           solicitation-management):** on `in_progress` / `malformed`, do
           NOT silent-dispatch the Agent retry if `verify.ok=true` OR the
           phase's `products.*` block already records the external
           resource id — re-dispatch would mint a SECOND chatbot / opp /
           solicitation. Instead FINISH the write-back inline from the
           landed artifacts. See § External-resource phases: finish inline
           in `agents/orchestrator-reference.md`.
           Independently of the branch above — and NEVER as part of it —
           echo verify_run_claims.summary verbatim in the phase's one-line
           summary when a claims file exists ("claims: 2/5 met, 1 not met").
           An UNMET claim is narrated and the run continues.

Turn N+3:  STOP GATE (Step 0 of advancing — the UNCONDITIONAL
           precondition of Agent(<next-phase>), ace#3330). Every path that
           is about to advance runs it: the all-OK branch, and EVERY repair
           branch above (decisions / platform_behaviour / run_state /
           verify / products / classify retries) once its re-run comes back
           clean — even when that re-run was a SUBSET of the four checks.
           It is not a clause of any branch, so no branch can route past it.
             a. RE-READ run_state.yaml from Drive (drive_read_file — never
                the copy you were holding: the directive is usually written
                DURING the phase, out-of-band, by something other than this
                orchestrator; ace#2848).
             b. Also honour any `operator_stop.fires_now: true` already in
                front of you from classify_phase_writeback /
                verify_phase_products (they return it whenever the block
                exists — lib/operator-stop.ts).
             c. operator_stop_after_phase `status: pending` AND `phase` ==
                the phase that just completed → patch it to
                `status: fired`, do NOT dispatch Agent(<next-phase>), and
                report the stop — this is the one case Step 1 does not
                fire.
                Otherwise (absent, fired, or naming a different phase)
                → Step 1 unchanged.

           Step 1 (only after the STOP GATE passed):
           Self-heal sweep (§ below) — one BACKGROUND fix-and-ship
           dispatch per self-healable issue this phase filed. Never
           blocks; the run does not wait on it.
           Agent(<next-phase>) with inline-artifact prompt, in the SAME
           message as the sweep dispatches.
```

**Products-presence check (Turn N+2 — the `verify_phase_products` atom).**
`classify_phase_writeback` only checks the run_state *shape*;
`verify_phase_artifacts` only checks Drive *files*. Neither asserts that
the phase wrote its typed `products.<block>` in the shape the public
summary page (ace-web `apps/opps/summary.py`) and downstream phases
actually read. A phase can return `classify='ok'` + `verify.ok=true`
while having written outputs only under `steps.*` or a lone
`summary_artifact` (leep run 20260527-1528: Phase 8's EOI + Phase 7's
walkthroughs never surfaced because no `products` block was written), OR
having written the block in a *drifted* shape — `products.opportunity`
instead of `products.connect.opportunity`, the deck under
`products.training_materials` instead of `products.training.deck` — which
renders the summary section blank (malaria-rdt/20260604-1604,
jjackson/ace#705).

`verify_phase_products(fileId, phase)` (call #4 in Turn N+1) is the
single deterministic check for this, replacing the old hand-maintained
"required `products.<block>`" map. It validates against
`lib/phase-products-schema.ts` — the cross-repo single source of truth
(generated to `docs/phase-products-schema.json`, which ace-web reads). On
a `status: done` phase (`mode:complete`) it asserts BOTH the block's shape
AND that every required handoff key is present
(`REQUIRED_PRODUCT_KEYS` — e.g. `connect.opportunity.url` + `connect.domain` +
`connect.ace_test_user.invite_row_present`,
`qa-and-training`'s `training.docs.onboarding_email`); on an in-flight
phase (`mode:fragment`) it shape-checks only, so incremental writes pass;
`mode:skipped` for phases with no products contract
(`scenarios-and-acceptance`, `execution-management`, `closeout` end-state
blocks are exempt). Branch on `products.ok` per the Turn N+2 list above.

The write-time guard (`update_yaml_file`'s `validateAs:{kind:'phase-products',
phase}`) stops *shape* drift at the source for skills that write via
`update_yaml_file`; this fence check is the backstop that also catches a
required handoff key that was *never written at all* (e.g. a dropped
subagent that never reached its deck/onboarding write) and the multi-writer
`drive_update_file` paths the write-time guard doesn't sit on. The phase
agents' own definitions carry the explicit `products.<block>` write step
(see e.g. `agents/solicitation-management.md` § After Step 2,
`agents/synthetic-data-and-workflows.md` § Completion) — this is the
structural backstop for when a subagent skips it.

### Self-heal sweep (Turn N+3, one dispatch per issue, never blocking)

`CLAUDE.md § Self-heal a filed issue when you can, then close it` (Jon,
2026-07-22) has been an unenforced prose rule: it appears twice in
CLAUDE.md and **zero times** in this file, so compliance depended on the
model remembering it mid-run. Measured 2026-08-18 over 119 issues filed
since 08-11: **58%** of issues filed by a live run were fixed the same
day, against **71%** for issues filed retrospectively by a review
session. The gap is the rule losing to the phase loop — exactly what
CLAUDE.md predicts of prose ("invariants are hooks, not memory — prose
relies on the model choosing to comply, which fails under load"). Seven
issues sat open from two days of runs; three of them (ace#1484, #1485,
#1486) were static edits inside one skill directory.

So the decision is a fence step, not a memory. **At Turn N+3, for every
ACE issue this phase filed**, classify it once:

| | Test | Action |
|---|---|---|
| **self-healable** | root cause understood AND the fix is bounded, low-risk, and lands in the ACE repo (a skill/doc/recipe/atom/contract edit) | dispatch it (below) |
| **not** | it makes a **device-truth** claim with no recorded evidence, needs human product/legal/taste judgment, is a risky cross-cutting refactor, or you cannot validate it this session | leave open; comment ONE line saying which of those it is |

For each self-healable issue, dispatch **one background subagent** per
§ Fix-and-ship subagent template in `agents/orchestrator-reference.md`
— it runs `skills/shipping` end to end and closes the issue referencing
its PR. **Every one of them is launched with `isolation: "worktree"`**
(rule 5 below — this is the fan-out point, so it is where the flag either
gets passed N times or gets forgotten N times). Batch the dispatches into
the SAME message as `Agent(<next-phase>)`.

**In a one-shot runner turn (`CANOPY_ONE_SHOT_TURN=1`), dispatch them in
the FOREGROUND** — same template, same `isolation: "worktree"`, no
`run_in_background`, still in the same message as `Agent(<next-phase>)`.
Foreground calls in one message run side by side, so the next phase still
starts at once; the turn simply ends after all of them return. The
session ends with the turn there, so a background dispatch's notification
could never land: canopy's `one_shot_turn_guard` refuses it, and that
refusal is not "subagents are blocked" — retry in the foreground. Measured
on `Bednet-check-2-visit/20261018-0554` (cloud-ec2-2): the sweep's
background dispatch was refused, the foreground retry shipped ace#3147,
and the run reported "the runner refuses background agents" as a blocker.

Five rules make this safe to run inside a live `/ace:run`:

1. **It never blocks the run.** The dispatches are backgrounded (in a
   one-shot turn, foreground but side by side) and the next phase starts
   in the same message. A self-heal that fails, stalls,
   or needs a device costs the run nothing — the issue simply stays open,
   which is where it already was.
2. **One issue per dispatch, no bundling.** A subagent that fans out
   across several issues is how a phase boundary becomes a build session.

   **Bundling is what's banned, not volume.** "One dispatch per issue" caps
   how much any single subagent does; it does NOT cap how many dispatches
   the sweep makes. If the phase filed eleven self-healable issues, that is
   eleven dispatches, not the first few.

3. **Exhaust the self-healable set, or report `N of M` and why.** The sweep
   is done when every issue is either dispatched or has a one-line reason
   on it — never when the count got uncomfortable. If you stop early, the
   boundary note must say **how many of how many** and name the blocking
   reason per remaining issue. A reason that applies equally to the ones
   you *did* ship is not a reason.

   **The stop is the defect; the silence is not.** Measured on
   `bednet-o0sen`, 2026-09-01: a post-run sweep classified ~26 issues,
   closed 14, shipped 5 PRs and stopped — and it *did* disclose, naming
   "Closed: 14 of ~26" and a per-issue reason. Jonathan's correction was
   still *"don't stop at 5, fix everything."* Two things had gone wrong,
   and neither was truncation:

   - **The stated reason did not survive its own paragraph.** Five of the
     held issues were held for being `mcp/` code — in a sweep that had
     already shipped `#1813`, an `mcp/ocs/` change, on the
     unit-tests-plus-named-residual basis `CLAUDE.md` prescribes. The
     session wrote *"My reason for holding these does not survive
     scrutiny … I applied that rule once and stopped"* and then stopped
     anyway. **A reason you have already refuted in writing is not a
     reason — ship or drop it, don't narrate it.**
   - **VERSION contention was treated as a stopping condition.** The other
     half of the stated reason was that "five PRs just raced for VERSION."
     That race is expected and already solved: `bash scripts/version-bump.sh
     --rebase-first` then `git push --force-with-lease` (`CLAUDE.md` §
     Version-collision recipe), which `skills/shipping` runs. It costs one
     rebase per collision. It is a serialization cost, never a reason to
     leave a `blocks-e2e` issue open.

   **And it answers the question Jonathan actually asked** — *"wouldn't
   self-healing be particularly efficient since you just found them?"* Yes,
   and it measurably is: the expensive part of a fix is reconstructing why
   the code is wrong, and at the moment of filing you still have that for
   free. What makes it *feel* slow is downstream of the fix — premise
   re-verification, negative-control design, and PR serialization — none of
   which is cheaper later, and all of which gets more expensive once the
   repro is cold. The gap between finding and fixing is not a cost of
   self-healing; it is the cost of deferring it.
4. **The run DOES consume its own fix — take the update at the next phase
   boundary, never mid-phase.** Standing operator directive (Jon,
   2026-08-18): *"`/ace:run` should always try to be the most up to date; we
   are always improving ACE."* A run that finishes on code we already knew
   was wrong spends hours proving a stale premise. So when a self-heal
   merges — or when the boundary currency check below reports drift — run
   `/ace:update` at the **next phase boundary**, in the same message as the
   fence, and say in the run notes which version the remaining phases are
   on.

   The boundary is the whole of the safety margin: it is the one point where
   no phase is in flight, so nothing is hot-swapped underneath a running
   skill. Do NOT update in the middle of a phase, and do NOT kill a phase in
   flight to take an update — **`qa-and-training` in particular consumes a
   one-way precondition** (Learn completion is one-way per `(test user,
   opportunity)`), so an interrupted walk cannot be re-run without a fresh
   opportunity, which costs a fresh Phase 4.

   Know what each action actually does, because only one of them is
   `/ace:update`'s job:

   | Action | Takes effect on | Who can run it |
   |---|---|---|
   | `/ace:update` | disk + registry only — **new sessions**, and reads off disk. Skills already bound in THIS session keep resolving to the pre-update `installPath` | the orchestrator |
   | `/reload-plugins` | skills, agents, commands, hooks already bound | the operator |
   | full Claude restart | **MCP subprocesses** — nothing else respawns them | the operator |

   **`/ace:update` does not change which skill code this session executes.**
   Every skill this session loads after an update still comes off the
   pre-update `installPath`. Measured on `spark-facilitator/20260820-0817` —
   an update at a phase boundary moved installed 0.13.1003 → 0.13.1008, and
   the very next skill load printed `Base directory for this skill:
   …/cache/ace/ace/0.13.1003/skills/demo-data-setup`, then stayed on 1003 for
   the rest of the session. Only `/reload-plugins` rebinds skills, and per row
   2 that is the **operator's** command — the orchestrator cannot run it
   (ace#1729).

   So the update is real for the registry, real for the next session, and
   **inert for the phases still to run in this one**. Never report an update
   as having changed what the remaining phases execute; see § Plugin currency
   at the boundary for what to do about it.

   When the update reports `MCP_CHANGED: yes`, the remaining phases still run
   on the OLD MCP code until the operator restarts. Say so explicitly rather
   than implying the update fixed it, and write a handoff (§ Pre-flight Step
   1) before recommending the restart so the resumed session does not
   re-derive what this one established.

5. **Every dispatch gets its OWN worktree — `isolation: "worktree"`, no
   exceptions.** A dispatched subagent inherits the dispatcher's working
   directory, so without the flag it runs `git checkout -b`, `git add -A`
   and `scripts/version-bump.sh` **in the orchestrator's worktree, while
   the orchestrator is using it**. On `poverty-graduation/20260905-0924` a
   Phase 1 subagent moved the branch out from under a live `/ace:run` and
   the orchestrator's next commit landed on the subagent's branch — PRs
   #1995 and #1999 still share one head branch under unrelated titles.
   Nothing failed, which is the problem: both actors run `git add -A`, and
   in the 3-minute window between them either would have swept the other's
   in-progress edits into its own commit.

   **This rule is load-bearing precisely BECAUSE of rule 2.** Eleven
   self-healable issues means eleven concurrent subagents; eleven of them
   branching and staging in ONE shared worktree is a guaranteed collision,
   and every corruption it produces is silent. `isolation: "worktree"` is
   harness-enforced, so it holds where an instruction would not. Full
   incident + the `--expect-branch` backstop for any path that forgets the
   flag: `agents/orchestrator-reference.md § Dispatch it into its OWN
   worktree`. ace#2001.

**Attempting the fix is itself the premise check, and that is half the
value.** Filing costs nothing and touches no artifact, so an unverified
claim survives into a filed issue; ace#1481 asserted "grep for `MSA` —
all zero hits" when the clause is at `templates/work-order-template.md:147`
and in both documents it cited, and a follow-up comment then claimed to
have confirmed the absence. A self-heal attempt opens that file and the
issue dies on sight. If the fix attempt refutes the issue, **close it
`--reason "not planned"` with the evidence** — that is a successful sweep,
not a failed one.

**But the premise is not the part that fails.** Across 2026-08-29..09-06
the premise held on every self-healed issue and the *suggested fix* failed
in four shapes — **wrong** (ace#2004), **under-scoped** (ace#2027),
**no-op** (ace#1768), **stale** (ace#1766). So the sweep's dispatch is
NOT "apply the fix in the issue": every dispatch carries
`agents/orchestrator-reference.md § The filed remedy is a lead, not an
instruction`, whose two checks (re-read the cited `file:line` against
current `origin/main`; execute the remedy before adopting it) cover all
four. **The sweep is the caller, so it enforces the return:** a dispatch
that comes back without a `Remedy:` line — `as-filed` / `re-derived` /
`refuted`, plus what was run — is an incomplete return, exactly like
"auto-merge armed", and must be sent back rather than counted as shipped.
`Remedy: refuted` closing the issue `not planned` counts as a completed
dispatch. ace#1900.

**Open asks (run-end, once).** Nothing is written for open asks — they are
a filter over this run's `decisions.yaml` (operator decision 2026-10-07,
ace#2757; `docs/decisions-contract.md § Open asks`), and ace-web computes the
run page's list the same way. No skill writes `open-questions.md` or
`open-asks.yaml`, at the opp root or in a run folder. At the last boundary
fence of the run, after the final `decisions_enrich`, call:

```
decisions_open_asks(runFolderId, opportunity, run_id, checkCarried: true)
```

It compares the previous run's open asks (filtered from that run's
decisions log — never read a value back out of it) with this run's log:
append each `carried.residuals` entry to the last phase's `residuals` and run
`decisions_enrich` once more so the dropped ask is raised on this run. Report
`requiredBefore` in the run summary: each is an ask that blocks release
readiness (and, for `needed_by: award`, the award) until someone answers it.
Read-only and idempotent — re-running the fence changes nothing.

**Manifest-key map** for the `phase` arg `verify_phase_artifacts` expects
— the SHORT key from `lib/artifact-manifest.ts § PHASES`, NOT the
agent-file name. The verifier rejects unknown values (zod enum).
**Canonical source: the `PHASE_DEFS` table in `lib/artifact-manifest.ts`;
this table mirrors it for human reference — if they disagree, `PHASE_DEFS`
wins.**

| Phase (agent file) | Manifest key |
|---|---|
| `idea-to-design` | `design` |
| `scenarios-and-acceptance` | `scenarios-and-acceptance` |
| `commcare-setup` | `commcare` |
| `connect-setup` | `connect` |
| `ocs-setup` | `ocs` |
| `qa-and-training` | `qa-and-training` |
| `synthetic-data-and-workflows` | `synthetic-data-and-workflows` |
| `solicitation-management` | `solicitation-management` |
| `execution-manager` | `execution-management` |
| `closeout` | `closeout` |

If the phase returned a `[BLOCKER]` or hard error, replace Turn N+3
with a halt message — but Turn N+1 still happens (write-back is
mandatory regardless of verdict).

`verify_phase_artifacts` and `classify_phase_writeback` make the two
boundary checks single deterministic tool calls instead of a
read→parse→judge model dance that drifts (rationale + incidents: reference
§ Producer Artifact Verifier and § Phase Write-Back Contract). For the
full issue list on a `'malformed'` result, call
`validate_run_state(fileId)` — returns `{valid, errors, warnings}` with
`{path, message, severity}` per issue.

**Plugin currency at the boundary (the 7th call).** Add ONE Bash call to
Turn N+1's batched message. `bin/ace-doctor --preflight` reports
`plugin.version` once, at run start; on a repo that merges ~9x/day that
reading has a shelf life of minutes, and a full `/ace:run` is multi-hour. So
re-check it where the run is already stopped:

```bash
node -e "const d=JSON.parse(require('fs').readFileSync(process.env.HOME+'/.claude/plugins/installed_plugins.json','utf8'));console.log('installed',d.plugins['ace@ace'][0].version)"
ps -eo ppid,command | awk -v c="$PPID" '$1==c' | grep -o "ace/ace/0\.[0-9.]*" | sort -u   # live MCP children
```

Four outcomes, and they are NOT the same:

- **installed == live MCP == origin/main** → current; say nothing.
- **installed < origin/main** → run `/ace:update` here, per rule 3 above.
  If its Step 1 says `RUNNER_MANAGED` (a canopy cloud runner: ACE's
  marketplace is a `directory` source such as `/opt/agents/ace`, refreshed by
  canopy's fleet hook at session start — ace#3143), there is nothing to take
  in-session: record the gap (installed vs `main`) in the phase's run_state
  notes and continue. Never pull into that checkout or write the plugin cache.
- **live MCP < installed** → the session's MCP subprocesses are stale.
  `/ace:update` does NOT fix this and `/reload-plugins` does NOT respawn
  them. Report the gap, name the changed `mcp/` files, and let the operator
  decide whether to restart now or at run end.
- **an update was taken in THIS session** → the remaining phases still
  execute the OLD skills. This one is new, it is the easiest to miss, and it
  is not covered by any of the three above. See § Bound skills after a
  mid-run update, immediately below.

### Bound skills after a mid-run update

`/ace:update` writes disk + registry; it does **not** rebind `Skill()` in
this session (§ Self-heal sweep currency table, ace#1729). So the moment the
boundary takes an update, the phases still to run are executing skill code
from the version this session **started** on, and saying nothing about that
is what made it invisible for months.

The orchestrator has **no** runtime handle on `Skill()` resolution — the
resolved path appears only inside `Skill()` tool output, and only where the
orchestrator itself invokes a skill. So this is not a check on the binding.
It IS a deterministic check on the consequence that matters, because both
install trees are on disk:

```bash
BOUND=<the version this session STARTED on — from `bin/ace-doctor --preflight` at run start,
       or `cat ~/.ace/just-upgraded-from` if this session took exactly one update>
INSTALLED=$(node -e "const d=JSON.parse(require('fs').readFileSync(process.env.HOME+'/.claude/plugins/installed_plugins.json','utf8'));console.log(d.plugins['ace@ace'][0].version)")
diff -rq ~/.claude/plugins/cache/ace/ace/$BOUND/skills \
         ~/.claude/plugins/cache/ace/ace/$INSTALLED/skills 2>/dev/null
```

`BOUND` is the session-start version, NOT a `ps` reading — anchor it on what
pre-flight recorded and on the updates this orchestrator itself ran. (`ps`
is the wrong anchor here: children younger than their session, on a newer
`installPath`, have been observed after a `/reload-plugins`, so the `$PPID`
version set can misdescribe the live surface — the open question ace#1684
left on the record.) `BOUND` changes only when the **operator** runs
`/reload-plugins`; when they confirm they have, re-anchor it to `INSTALLED`.

Then act on the diff — do not just print it:

- **No changed files** → say "remaining phases unaffected" in one line.
- **Changed files, none owned by a PENDING phase** → record in the run notes
  that the remaining phases run on `$BOUND` skill code, and continue. Name
  the changed files anyway; a later phase may pick one up.
- **Changed files owned by a PENDING phase** → **halt and ask the operator
  for `/reload-plugins`.** Name the phase, the skill, and what changed. This
  is the case that nearly published a broken public artifact: on
  `spark-facilitator/20260820-0817` the bound `skills/solicitation-create`
  differed from installed, and the bound copy would have published a
  partner-facing solicitation page stating that work starts ~2 weeks before
  applications close (ace#1685). The fixed skill was on disk and would not
  have run.

Silence is the failure mode. Whichever branch fires, the run notes must say
which version the remaining phases' skills are actually on — never imply the
update changed them.

**A stale MCP child is worse than stale compiled code for recipes.**
CLAUDE.md says `mcp/mobile/recipes/*.yaml` are re-read from disk per call —
true, but they are re-read from **the version directory the subprocess was
launched from**. A session bound at 0.13.915 keeps reading 0.13.915's
recipes no matter how current the disk is. That reads as hot-patchable and
is not, which is exactly how a Phase 6 device walk runs against superseded
selectors while every version file on disk says the run is current.

Measured (ace#1500), `bednet-check-2-visit/20260817-1720`: bound at
0.13.915, ran to Phase 6 while main reached 0.13.930 — 13 changed files
under `mcp/`, 21 under `skills/` + `agents/`. Two costs. A premise retired
as false that same day (`a9e4ff06`, HQ uploads update in place) was
propagated verbatim into the Phase 4 dispatch; and five static mobile
recipes changed under a device walk already in flight.

**Forbidden boundary improvisations.** Aside from the currency check above,
the boundary fence's 7 tool calls listed earlier are the COMPLETE set. Do
NOT also:

- Call `render_run_readme` or write `README.md`. `verify_phase_artifacts`
  already refreshed it from `run_state.yaml`; a hand-assembled status map is
  the exact contract that left a finished run's README all-`pending`.

- `drive_read_file` the phase's primary product (e.g. the PDD, app
  manifest, OCS chatbot URL) at the boundary. `drive_list_folder` in
  the same message already proves the file exists; reading the body
  is verification-by-feel, not by structure. If the phase wrote it,
  it's there.
- Issue a separate `Bash` to recompute timestamps, list the run folder
  a second time, or run a "sanity diff" against the prior run. The
  verifier reads in Turn N+1 are the structural evidence.
- Emit a "Phase N complete" status text in a solo turn before Turn
  N+1's batched tool calls. The text summary, if any, rides in the
  same message as the batched calls.

## Per-Step Eval Hook

Per-step `-eval` skills run **automatically** after their producing skill
in `/ace:run`. Each phase agent dispatches the matching `-eval` skill
immediately after the producing skill completes, before advancing to the
next step. Without this, the Workbench's "run → inspect → upgrade plugin
→ rerun → compare" loop has no per-step signal, and `opp-eval` rolls up
nothing to aggregate.

**Where the wiring lives.** Each phase agent owns its own producer→eval
pairing, listed in the agent's frontmatter `skills:` block via
`eval_skill: <name>` (or `inline-self-eval` if the producer judges its own
output). The orchestrator does not maintain a separate mapping table.

**Verdict-file naming convention** (the rule the web reader enforces):

```
runs/<run-id>/<phase>/<producer-skill>[-eval]_verdict[-<mode>].yaml
```

Each producer skill (and each `-eval` partner) writes its verdict next
to its primary artifact in the phase folder. The web reader matches on
the segment immediately before `_verdict` to attribute scores to the
producer skill row.

- `-eval` skills include `-eval` in their filename so the verdict is
  attributable to the eval partner: `idea-to-pdd-eval` writes
  `1-design/idea-to-pdd-eval_verdict.yaml`, NOT
  `1-design/idea-to-pdd_verdict.yaml`. The reader rolls eval scores up
  to the producer (`idea-to-pdd`) row by walking the eval→producer
  pair declared in the producing phase agent's frontmatter, not by
  parsing the filename.
- Skills that ARE their own row in the registry (no producer / eval
  split, e.g. `ocs-chatbot-eval`) keep their own name and a mode
  suffix: `5-ocs/ocs-chatbot-eval_verdict-{quick,deep}.yaml`,
  `9-execution-manager/ocs-chatbot-eval_verdict-monitor.yaml`.
- Skills that self-evaluate inline (no separate `-eval` skill — e.g.
  `app-screenshot-capture` and every per-artifact training skill
  (`training-llo-guide`, `training-flw-guide`,
  `training-quick-reference`, `training-faq`,
  `training-onboarding-email`, `training-deck-generate`)) write
  `<phase>/<self>_verdict[-<mode>].yaml`.

**Opt-out.** `/ace:run --no-evals` skips the per-step eval dispatch (the
producing skills still write their primary artifacts). Useful for fast
smoke iterations where the operator plans to run `/ace:eval --all`
afterward.

**Eval failures don't halt the run by default.** A per-step eval that
returns `verdict: fail` does NOT halt the orchestrator outside the named
Pause Points — the verdict is recorded for the dashboard / `opp-eval`,
and the run continues. The named Pause Points (see § Pause Points) still
apply, where `[BLOCKER]` concerns from the eval do halt. This keeps the
eval signal visible without making every rubric a hard halt.

**Backstop.** `/ace:eval --all <opp-name>` runs every applicable
per-step `-eval` skill against an existing opp's artifacts (the
verdict-discovery model: for each producer skill that has an artifact
in Drive AND a registered eval pair, dispatch the eval). Use this to
retroactively score older opps, or to re-grade after a rubric is
improved.

## Umbrella Eval

The `opp-eval` skill (dispatched via `/ace:eval <opp-name> --mode
quick|deep|monitor`) is an **umbrella aggregator** that rolls every
per-skill `-eval` verdict for an opportunity into a single run-level
scorecard and drafts improvement recommendations. It walks every
phase folder under `ACE/<opp-name>/runs/<run-id>/` collecting
`*_verdict*.yaml`, groups scores into 7 skill-category dimensions
(design, commcare, connect, ocs, solicitation, operate, closeout), and
writes a human scorecard + machine verdict (advisory only — it gates
no phase).

opp-eval is **ad-hoc**, not part of the `--mode review` auto-pause
flow. It does not gate any phase. It can be run anytime during or
after an opportunity — mid-run for a health check, end-of-run for a
retrospective, or on a schedule (`--monitor` mode) for drift
detection. The orchestrator does not dispatch opp-eval automatically;
operators invoke it via `/ace:eval`.

opp-eval picks up verdict files via directory discovery (next to the
producer artifact as `<N>-<phase>/<producer>-eval_verdict[-<mode>].yaml`
— there is no top-level `verdicts/` directory), so new per-skill
`-eval` rubrics need no change to opp-eval itself. Skills that still
self-evaluate inline get `[INFO]` gap notes until a rubric arrives.

## Run end: sweep unanswered claims

**Whenever the run stops — completion, the Phase 8→9 gate, or a halt —
sweep `runs/<run-id>/claims.yaml`.** Every claim still without a verdict
becomes `NOT REACHED`, with `evidence` naming the checkpoint that never ran
(`lib/run-claims.ts::sweepUnreached`).

This is at RUN END and not in Phase 10 on purpose. Closeout is gated behind
Phase 9, and the common shape today is a run that completes Phases 1–8 and
halts at the 8→9 boundary by design — a sweep living in Phase 10 would
never run for any of them, which is precisely the set of runs a counterpart
is reading.

**`NOT REACHED` accuses; it never passes.** A run closing with NOT REACHED
claims is reporting a real gap, and `all_met` is false. That is the intended
outcome, not a bug to tidy — rendering an unanswered claim as met, or
dropping it, recreates the silence the mechanism exists to remove.

Report the claim tally in the run's closing summary alongside the phase
verdicts, and lead the counterpart-facing section with it
(`lib/render-claims.ts`).

## Run end: capture remaining output previews

**Whenever the run stops — completion, the Phase 8→9 gate, or a halt — after
the claims sweep, invoke `Skill(output-preview-capture)` once over ALL phases:**
`opp`, `run_id`, `captured_phase` = the last phase that ran, NO phase filter, and
`--run-end`. Each phase agent from Phase 3 to 8 already ran it for its own
outputs; this pass catches what they could not — an output a later phase changed,
a capture that failed transiently, a phase that halted before its write-back,
and the CommCare-app fallback (the HQ form summary) for an app the Phase 6 walk
left without frames, including a run that halted before Phase 6 (`--run-end`
never defers).

Best effort, like every call of it: it never fails the run and is not a
boundary-fence check. Report its one line — `previews: N captured, M gaps left
(<why>)` — in the run's closing summary next to the claim tally, so "every
output is a doc or has a picture" is a stated result, not an assumption.

## Error Handling

If a skill fails:
1. Log the error in `run_state.yaml`
2. In `auto` mode: email the admin group with error details, continue to next step if possible
3. In `default` mode: a hard error halts the run regardless of phase — present the error and ask how to proceed (retry, skip, abort). The "keep going" principle applies to clean steps, not to errors
4. In `review` mode: present the error and ask how to proceed (retry, skip, abort)

## Dry-Run Mode

When `--dry-run` is passed to `/ace:run`:
- All skills execute normally — reading inputs, generating outputs, writing to GDrive
- Effectful skills (those that send emails, publish apps, create tickets, or call external APIs) write their intended actions to `comms-log/dry-run-<step>.md` instead of executing
- LLM-as-Judge evaluation still runs at each step
- Gates still apply per the active mode (default/review/auto)
- `run_state.yaml` marks dry-run steps so they're distinguishable from real runs (e.g. a `dry_run: true` flag on the step entry); the step `status` stays in the standard `done | error | incomplete` enum ([reference § Phase Write-Back Contract](orchestrator-reference.md#phase-write-back-contract)), not the retired `success`/`blocked` vocabulary
- Pass the dry-run flag to all phase agents

## Sandbox Mode

When `--sandbox` is passed to `/ace:run`:
- MCP servers route external API calls to staging endpoints (Connect staging, CommCare staging project space)
- MCP servers read `ACE_SANDBOX=true` environment variable to determine endpoint routing
- Can be combined with `--dry-run` for maximum safety

## Post-Run: ace-web Transcript Upload (optional)

When `/ace:run` is invoked with `--ace-web-url URL`, after all phases
complete (or on fatal error) the orchestrator dispatches the
`upload-transcript` skill with the current transcript path and the
provided base URL. This is a best-effort hook — an upload failure is
logged but does not alter the run's success/failure status.

Requirements:
- `ACE_WEB_PAT_TOKEN` must be set in the environment (ACE's own ace-web
  token from `/ace:setup`, or a human's own via `/ace:ace-web-pat-mint`). If absent, log a warning and
  skip the upload.
- The transcript path is whatever the operator is writing stream-json to
  (typically `$JSONL_PATH` in a scripted run). If not resolvable, skip.

This is the only ace-web dependency in the ACE plugin. Without
`--ace-web-url` the plugin is entirely standalone.

## See also: orchestrator-reference.md

Reference content for this orchestrator lives in `agents/orchestrator-reference.md`:

- `## Agent Topology` — architectural diagram + level-0/subagent constraints
- `## State Schema` + `## Your State` — `run_state.yaml` and `opp.yaml` shapes
- `## Scope boundaries` + `## Cruft management` — what belongs in run_state.yaml; archive convention
- `## Per-Phase Folder Lifecycle` — Drive folder shape per phase
- `## Producer Artifact Verifier` — discipline rule pattern
- `## Phase Write-Back Contract` — required write-back shape
- `## Phase Write-Back Verifier — procedure` — auto-stub fallback
- `## Pause Points` — full pause-point catalog with per-mode table
- `## Touching State — Operator Capture` — operator-bypass write rules
- `## Discipline — full text` — full source text for the rules consolidated into § Anti-patterns and discipline above

The procedure doc above is the canonical execution flow; the reference doc is normative for the shapes and rules cited above.

