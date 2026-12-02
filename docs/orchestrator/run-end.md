# Run end (read whenever `/ace:run` stops or pauses)

Read-when-needed companion to `agents/ace-orchestrator.md § Run end`. The
orchestrator reads this file whenever the run stops — completion, a pause
point, the Phase 8→9 gate, or a halt — and does each section below in order.

## Surface the run-summary URL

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

## sweep unanswered claims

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

## capture remaining output previews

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
