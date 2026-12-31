# Doing the work a thread asks for

Part of [`SKILL.md`](SKILL.md) § 2b and § 2d: advance a run, start a run, program work, file an attachment. The first three are **act tier only**.

## Before you change anything

**Pre-mutation assert (act tier):** before executing any run mutation (resuming a phase,
dispatching a skill, writing run state), re-read the thread for opp identifiers and confirm
they resolve to the routed run. Any mismatch = halt and re-route; a misroute at act tier
executes real work against the wrong opp. Then **bind the session to the routed opp**
(`"$CLAUDE_PLUGIN_ROOT/bin/ace-bind" <opp> --warn` — a bare opp; ace-bind reads the workspace from the plugin `.env`) before
the mutation, and `bin/ace-bind --clear` when the thread is done — the next thread may be a
different opp. Triage itself (reading, routing, drafting) runs unbound. Best-effort: a
failed bind is noted in the report, never a reason to skip the thread. A thread routed to a
**program project** has no opp to bind, because `ace-bind` takes `<ws>/<opp>`. Its writes run
unbound and are logged to `unbound-writes.log`. Before each write, confirm that every target
ID appears in the project's context-doc Scope, and say in the report that the work ran
unbound.

## A program with no project yet

An act-tier
sender asking for work on a program that has no project yet is not a dead end. Escalate
with the proposal to open one (`skills/partner-on-connect-program` § The project), and
let the owner decide.

## The action

- **Advance the run** *(act tier only)* — e.g. "approved, go ahead" on a pause-point thread →
  execute the pause point's approve path; a UAT-feedback reply forwarded by staff → feed the
  relevant Phase 9 skill. Correspond-tier content that *should* advance a run (an LLO's UAT
  feedback, a solicitation question) becomes a **drafted reply + an escalation note** to the
  act-tier operator on the run (`initiated_by` / `last_actor` in `run_state.yaml`).
- **Pause or resume a run** *(act tier only)* — `pause_run(fileId, by, reason)` or
  `resume_run(fileId, by)` on its `run_state.yaml`, with the sender as `by`. Never write a pause any
  other way (`agents/ace-orchestrator.md § Pausing a run now, and resuming it`).
- **Start a run** *(act tier only)* — e.g. "please build v0.1" of an opp. Never run `/ace:run`
  inline inside the turn (it outlives the turn by hours); hand it to a dedicated session:
  write a brief file, then
  `canopy agent dispatch --slug ace --title "<opp>: /ace:run for <sender>" --prompt-file <brief> --handoff --handoff-reason "/ace:run for <opp>, asked by <sender>: it outlives this turn and replies on their thread, so the run session is theirs to watch and steer"`.
  **`--handoff`, never `--managed`:** this turn does not read the run's result, so the session
  is the sender's (`--handoff-to` defaults to the person this turn runs for, the sender; canopy
  refuses a dispatch that declares neither mode). It lands in their attention list.
  The brief carries: the command `/ace:run <ws>/<opp>`; the routing thread id; the sender's
  asks **verbatim** (quoted, not paraphrased) plus the source doc(s) they named; this turn's
  mode (`canopy agent mode --slug ace --caller <path>`); and the instruction *"reply on thread
  `<id>` with `bin/ace-email --reply-all --thread-id <id>`, leading with
  the run's ace-web page"*. Dispatch reports
  LAUNCHED (unverified) — confirm the turn was queued with `canopy agent turns --slug ace`
  before marking the thread read. **Send no handoff ack** ("a run session was started"): the
  run session replies on the thread itself as soon as its run page exists,
  with the ace-web page and its canopy session to watch
  (`ace-orchestrator.md § Step 5a`), and again when the run finishes. (Origin: ace#2961 — turn d45e2ac0
  had to reverse-engineer this from an earlier ACE email.)
- **Program work** *(act tier only; the thread routed to a program project)*: a question
  about a live program, or a change to something already live (an app, the opportunity's
  flags or payment units, a bot, a report, a solicitation). Follow
  `skills/partner-on-connect-program`. Questions are answered from a live read (§ Every
  session). Changes follow § Changing a live program: before/after evidence, the owner's
  approval of any outbound or shared act, and a dated line in the context doc's Decisions.
  File or advance the project's board task (`skills/task-tracker`). A change that outlives the
  turn (an app edit and re-release, a multi-step reconfiguration) is dispatched like
  **Start a run**, with a brief carrying the project name, the context-doc link, the
  sender's asks verbatim, the turn mode and the reply instruction. Only a genuinely new
  build (a new opportunity, a fresh app for a new partner) is a **Start a run**.
- **File** — save an attachment/asset to the run's Drive folder. Intake recipe (use the
  shared canopy engine, not raw `gog` — canopy ≥ 0.2.344): `bin/ace-env canopy email read
  <threadId> --repo .` returns each message's `attachments[]` with the `attachment_id`; then
  `bin/ace-env canopy email fetch-attachment <messageId> <attachmentId> --repo . --out <dir>` downloads it and
  returns `.path`/`saved_to` (there is NO `-o` flag and no base64 `data` field — that's
  what the engine handles). Parse xlsx/docx with Python **stdlib** (`zipfile` + `xml`) — the
  runtime env is externally-managed, so don't `pip install`. Then upload the file to the
  run's Drive folder.
