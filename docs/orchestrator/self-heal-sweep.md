# Self-heal sweep (phase boundary, Turn N+3)

Read-when-needed companion to `agents/ace-orchestrator.md § Self-heal sweep`:
the orchestrator reads this at Turn N+3 of the boundary fence whenever the
phase just finished filed at least one ACE issue. Rule 4 of the five (the run
consumes its own fix at the next boundary) stays in the orchestrator because
it applies at every boundary, not only after a sweep.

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
§ Fix-and-ship subagent template in `docs/orchestrator-reference.md`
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
   flag: `docs/orchestrator-reference.md § Dispatch it into its OWN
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
`docs/orchestrator-reference.md § The filed remedy is a lead, not an
instruction`, whose two checks (re-read the cited `file:line` against
current `origin/main`; execute the remedy before adopting it) cover all
four. **The sweep is the caller, so it enforces the return:** a dispatch
that comes back without a `Remedy:` line — `as-filed` / `re-derived` /
`refuted`, plus what was run — is an incomplete return, exactly like
"auto-merge armed", and must be sent back rather than counted as shipped.
`Remedy: refuted` closing the issue `not planned` counts as a completed
dispatch. ace#1900.
