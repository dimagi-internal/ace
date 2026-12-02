# Orchestrator incident narratives (moved out of the inline procedure)

`agents/ace-orchestrator.md` is read inline on every `/ace:run`, so its rules keep
the directive and the issue link and leave the story here (CLAUDE.md § Gotchas).
Each section below is the measurement or incident behind a rule that still stands
in the orchestrator; the rule, not this file, is what a run follows.

## Phase dispatch without `isolation: "worktree"` (ace#2233)

On `poverty-graduation/20260908-0510` the Phase 8 agent filed and self-healed
ace#2231 → PR #2232 from the orchestrator's own worktree and left `/ace:run`'s
worktree on a foreign branch (`fix/2231-conditional-span-ceiling`) four versions
ahead of its own, while the orchestrator was writing `run_state.yaml` patches
from it. The run survived on a happens-to-be-clean tree — luck, not design, and
the same three-minute `git add -A` window as ace#2001. Prohibiting self-heal was
rejected: ace#2231 would otherwise have published a solicitation two weeks short
of its own declared post-award stages.

## The stream watchdog and Phase 3 (ace#2059)

`CLAUDE_ASYNC_AGENT_STALL_TIMEOUT_MS` (default `600000`). In the measured kill
the watchdog was *right*: the agent had begun a turn it never finished
(`stop_reason: null`, no content), so a longer leash buys only a later failure.
It does not fire while a phase waits on a child: across four `ace:commcare-setup`
transcripts (2026-08-28 … 2026-09-05), silent gaps of 462s, 557s, 570s, 820s and
899s spent awaiting `Agent(nova:nova-architect-autonomous)` all survived, and one
of those dispatches closed `Phase 3 — status: done`. So a phase that dispatches a
long Nova build is NOT structurally unable to run as a background `Agent`.

## An `auto` run that ended on a question (ace#1248)

A `mode: auto` iterate run finished Phase 3 with every step `pass`, hit an
interrupted eval dispatch, and ended its turn asking *"Want me to resume, or
skip the evals and take the partial?"* — burning the run's remaining phases on a
question nobody could answer. The same lesson CLAUDE.md records for gating hooks
("interactive 'ask' prompts stall autonomous runs — the hal lesson"), one layer
up.

## Mid-run status updates that buried the ask (2026-09-02)

Ada conduct cycle: **all four** human corrections in a 24-hour
`canopy agent-review ace` window were `[confusion]` — *"Clarify what you want my
opinion on. I can't follow. This is a lot of text."* and *"I'm lost. Be clear on
exactly what questions you have, what the options are, and what you recommend."*
Every one landed on a mid-run status update.

## The one-off stop that was not honoured (2026-10, ace#2848)

A `canopy agent-review ace` pass flagged a `strong_correction` (turn
e0505ad2-80f4-49d1-a8ad-aa5d29bf9c61): Jonathan told a run "stop after
idea-to-design" and it kept going past Phase 1 because nothing short of
switching modes could honor a one-off ask. Measured 2026-10-12 on
`turmeric-market-study-ghana/20261012-1749`: Phase 1 was dispatched at 17:59:18;
an operator stop request sent at 18:17:09 was, 100 seconds later, absent from the
session transcript entirely and had left `run_state.yaml` untouched at revision
19. The session was live and healthy the whole time — a message delivered late,
not an ask that could not be honoured.

## `/ace:update` does not rebind skills (ace#1729)

Measured on `spark-facilitator/20260820-0817` — an update at a phase boundary
moved installed 0.13.1003 → 0.13.1008, and the very next skill load printed
`Base directory for this skill: …/cache/ace/ace/0.13.1003/skills/demo-data-setup`,
then stayed on 1003 for the rest of the session.

## A bound stale skill that nearly published (ace#1685)

On `spark-facilitator/20260820-0817` the bound `skills/solicitation-create`
differed from installed, and the bound copy would have published a
partner-facing solicitation page stating that work starts ~2 weeks before
applications close. The fixed skill was on disk and would not have run.

## A run that ran 15 versions stale (ace#1500)

`bednet-check-2-visit/20260817-1720`: bound at 0.13.915, ran to Phase 6 while
main reached 0.13.930 — 13 changed files under `mcp/`, 21 under `skills/` +
`agents/`. Two costs. A premise retired as false that same day (`a9e4ff06`, HQ
uploads update in place) was propagated verbatim into the Phase 4 dispatch; and
five static mobile recipes changed under a device walk already in flight.

## Phase 7 under an insufficient depth budget (2026-08-13)

When `spark-facilitator/20260813-2126` ran Phase 7 as a subagent, the nested
`Agent(canopy:ddd)` dispatch was unreachable under the Claude Code of the time,
so only a single render+judge pass executed — no loop, no convergence rule, no
stopping rule — and a human halted it after four hand-driven iterations. The
cause was an insufficient depth budget, now pinned at 5.

## A seeded run with no inputs manifest (ace#1234)

Observed live on `bednet-check-2-visit/20260813-1639`: the seeded run folder held
exactly one file (`run_state.yaml`), so Phase 1 had no declared evidence pack to
inline and produced a PDD grounded in less than the operator staged — the
`No inferred backstory` class through the back door, and silent (Phase 1 still
emits a PDD). Halting instead of re-capturing was rejected: the manifest is
trivially derivable from `inputs/` at any time.

## Foreground sleeps past the prompt cache

noora Phase 7 slept 540–595 s seven times on the DDD loop and re-wrote a
450–720k context on every wake; canopy's `sleep_cap_guard` (canopy repo) now
refuses any foreground wait over 270 s. Counter-example that works: kaduna Phase
3 waited 43 minutes on the Nova architect with no timer and no poll — the
completion notification resumed it.
