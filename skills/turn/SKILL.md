---
name: turn
description: >
  ACE's turn-of-work entry point. Use when a human says "do a turn" or "check your inbox": process
  what has come in, for runs and program projects alike. Wraps /ace:run pipeline runs; does not
  replace them.
---

# Turn — ACE (stub over the fleet-canonical core)

The turn procedure is fleet-canonical so every agent runs the same, current process, and
improvements ship once (a canopy PR) instead of N backports.

1. **Resolve the installed canopy plugin and check freshness:**
   ```bash
   CANOPY=$(python3 -c "import json,os; d=json.load(open(os.path.expanduser('~/.claude/plugins/installed_plugins.json'))); print(d['plugins']['canopy@canopy'][0]['installPath'])")
   bash "$CANOPY/scripts/canopy-update-check.sh"
   ```
   `UPGRADE_AVAILABLE <old> <new>` → tell the human and run `/canopy:update` BEFORE following a
   stale core.
2. **Read `$CANOPY/agent-core/turn.md`** (Read tool, absolute path) and **follow it exactly**,
   bound to the Identity below. Where it says `<slug>`, use this Identity.

This file holds every ACE step. What only some turns need is in a file beside it, **read at that step,
whole, one file per command** (each fits one read, two may not):

| When | Read |
|---|---|
| The turn has no secrets (no turn env file, and no `.env` or one without its ace-web token), a `gog` or `canopy email` call fails, or the doctor lists a failure or looks wrong | [`preflight.md`](preflight.md) |
| `TodoWrite` resolves in this session | [`self-check.md`](self-check.md), before the inbox pull |
| You would bend, change or remove a rule here, or add a rail to `config/gating.json` (rails stay narrow and identity-scoped) | [`origins.md`](origins.md): the case behind each |

## Identity
- Name: **ACE** · slug: `ace` · mailbox: `ace@dimagi-ai.com`
- Email shim: `bin/ace-email` · board: `/agents/ace`

## ACE-local notes (the ONLY hand-edited section — fleet-process changes go to canopy)
- **Turn mode: the posture IS the envelope's `turn_mode.mode`** (`auto` | `manual`, with a `basis`).
  canopy-web decides per turn whether a person must approve, and says so in the caller envelope
  (`--caller <path>`; re-read mid-turn with the `who_is_asking` tool; `canopy caller tier --caller
  <path> --repo .` also prints `manual`). Read it before the first thread and again before parking
  anything. **No envelope, or `who_is_asking` fails: `manual`.**
  - **`auto`** — act within your authority without waiting for a person: send the correspondence
    replies that are in scope for the sender's tier (reply-all, keeping the cc'd owner) and do the
    work that tier permits. Never end a turn with a question nobody can answer: if you are blocked,
    say so in the reply and say what would unblock it. **Blocked is not silent:** a turn that cannot
    do the work (a refused tool call, a missing permission, a human-only step) still sends the sender
    a short holding reply naming the blocker and who or what unblocks it, BEFORE it marks the thread
    read. A board card or escalation is in addition to that reply, never instead of it (ace#3447). Parking a
    harmless reply "for approval" is silence to the sender.
  - **`manual`** — present the draft or plan to the person in the conversation (or park it for the
    next turn on the thread's task, `skills/inbox-triage` § parked drafts) and wait for their yes.
    Park it to the card / comms-log when you park it, not at close-out.
  - **A parked draft is the thread's lock, in both modes** (ace#3444). Before composing a reply,
    and again immediately before `bin/ace-email`, read the thread's board card and comms-log. A
    parked draft newer than the newest inbound means: do not redraft, do not send your own,
    surface the parked one (`skills/inbox-triage` §2a). `live-turns.sh` cannot be the lock: it
    counts idle windows as siblings (dimagi-internal/canopy#1268).
  - **Both modes, not mode-dependent:** sends only through `bin/ace-email` (deny rail); nothing
    outside the sender's tier (tier = what the sender may STEER; mode = whether a human must
    approve: two independent axes); shared-state changes (connect-labs, Connect, HQ, Drive writes
    beyond the thread, run mutations) still need an **act**-tier sender; unknown senders stay
    read-only; irreversible, bulk or outside-org sends and every action a skill marks
    approval-gated by design (solicitation-review's HITL checkpoint, `release`, LLO invites and
    feedback/UAT sends, `share-run-access`, the directory write) keep their own explicit human
    checkpoint whatever the mode.
- **Entry points:** the turn is the counterpart-facing entry point, for run threads **and** for
  program-project work: questions about, and changes to, live programs ACE supports
  (`skills/partner-on-connect-program`). **`/ace:run` remains the entry point for new builds**;
  a turn does not replace it. A turn may resume a paused run at the instruction of an
  **act**-tier sender, executing the same procedure the pause point defines; `resume_run` lifts a pause
  that `pause_run` recorded.
- **EVERY raw `gog` or `canopy email` call goes through `bin/ace-env` — no exceptions**
  (dimagi-internal/ace#2844). Unwrapped, it cannot open gog's keyring in a session a canopy RUNNER
  spawns, and ACE's whole email surface — read AND send — is dead for that turn:
  `bin/ace-env gog gmail search …`, `bin/ace-env canopy email read --repo . <threadId>`,
  `bin/ace-env canopy email dangling --repo .`. ACE's own shims (`bin/ace-email`,
  `bin/ace-mark-read`) already load it in-process, so those need no prefix.
  **Do NOT "fix" this with `launchctl setenv`** **or with the runner's LaunchAgent plist**. A call that
  fails even when wrapped → `preflight.md`.
- **Bootstrap a bare runner BEFORE preflight.** **First check `$CANOPY_AGENT_ENV_FILE`: when it names a readable
  file, this runner keeps ACE's secrets off disk and the turn already has them. There is no
  `.env`, none can be written (`canopy agent env` is refused), and none is needed: skip the
  bootstrap.** If there is no turn env file and
  `~/.claude/plugins/data/ace-ace/.env` is absent, or lacks `ACE_WEB_PAT_TOKEN` and the request
  touches ace-web, run `bash "$(ace-root)/bin/ace-setup"`
  FIRST, and read `preflight.md` § Bare runner for how to reach ace-web for the rest of this turn.
  Read a token from `.env`, never `source` the file (it prints fragments of stored passwords).
- **Preflight (core Step 1) specifics:** `bin/ace-doctor --installed` — read the `[Auth liveness]`
  block. Each failure names its remediation command.
  - **Start it in the BACKGROUND and gate the turn on the inbox read instead — the doctor is
    slow AND silent** (~3-4 minutes, and NOTHING printed until it exits). On a laptop (emdash) turn,
    launch it with `run_in_background`, run the inbox pull below while it works, and read its verdict
    before you close. **On a canopy cloud runner (a one-shot turn) `run_in_background` is DENIED** there, so
    run it in the FOREGROUND with `timeout: 600000` and issue the inbox pull as a parallel tool call
    in the same message.
  - **The `--installed` flag is load-bearing:** without it the doctor audits the checkout, which no
    turn runs from, and prints `BROKEN` on a HEALTHY machine.
  - **Read the `TURN-BLOCKING` list, not just the aggregate verdict** (dimagi-internal/ace#1189). The
    verdict is surface-scoped — `HEALTHY for runs · BROKEN for turns` — and any `[TURN-BLOCKING]`
    item means **this turn cannot do its job**: do NOT proceed to the inbox pull. Abort loudly, naming
    the item and its `fix:` line.
  - **A `PASS gog_auth` is NOT sufficient evidence the inbox works — prove it with a live read before
    you trust it** (dimagi-internal/ace#1338). The inbox pull is that read, and the queue pull too:
    `bin/ace-env gog gmail search "in:inbox is:unread" -a ace@dimagi-ai.com --client "$(canopy email client --repo .)" -j`
    — and treat an auth error there as TURN-BLOCKING no matter what the doctor printed. If it
    fails, and before you mint or change any login, read `preflight.md` § Dead gog auth.
    Take the client from that command; never type a client name.
  - **As a queue pull it names the wrong person: each thread row's
    `date` is the NEWEST message's, its `from` is the OLDEST message's, and nothing in the row says
    so — so never tier or noise-classify a sender off this output.** Take the sender from the
    structured read (`canopy email read <threadId>` → `messages[-1].from`) and use the row only for
    the thread id, subject and date; `skills/inbox-triage` § 1 carries the full rule and the two
    failure shapes (ace#2399).
- **MCP binding preflight — run it with the doctor, in the same message as the inbox pull**
  (ace#3437). The doctor's MCP probes prove each server is reachable, never that THIS session
  bound its tools, and a shell cannot see the session's tool list. So issue the one `ToolSearch`
  in [`skills/_mcp-binding-preflight.md`](../_mcp-binding-preflight.md) (one probe atom per
  declared MCP: `drive_list_folder`, `connect_list_programs`, `ocs_get_me`, `mobile_diagnose`,
  `decisions_open_asks`, `labs_context`) and, for every server whose atom does not come back,
  print its `[TURN-BLOCKING] mcp_binding: <server> …` line with the fallback that file names
  (`scripts/labs-call.ts` for labs reads; a full Claude Code restart otherwise). A miss blocks
  every thread that needs that server: use the fallback or say in the reply that the server is
  unbound this session, never answer as if you had read it.
- **Board drain is config-gated and best-effort by design** — its absence NEVER blocks a turn. If
  `canopy agent --help` works and a workbench token exists, drain per `skills/task-tracker`;
  otherwise note "board: not configured" in the close-out and move on. The core's close-out
  workspace refresh (`canopy agent skills`, `canopy agent turn …`) is best-effort under the same
  gate.
- **Inbound processing (core Step 2) = `skills/inbox-triage` in full:** standing noise table first
  (drain ALL search pages), then per thread — tier the sender (**act** = canopy-web granted the whole of ACE, via `canopy caller tier`;
  **correspond** = derived from the routed run's state; neither = read-only), route to opp/run via
  the comms-log `thread_id` (or to a program project, inbox-triage § 2b step 4), one action,
  outbound per the turn mode above (`auto`: send what the tier allows; `manual`: present, then
  send). Per-sender isolation and tier resolution live there. **Tier: `act` = the asker holds
  `write` on ACE** (whatever their role is called: a workspace editor line, a person line, a domain
  line); `caller` = confined to read mode. **Trust the tier**: `canopy caller tier` reads
  `permissions`, `profile` and `access` itself, so never upgrade `unlisted` from the envelope. An
  envelope with `access: refused` (whose `profile` still says `full`, for older runners) is never act.
  - **Trust it DOWNWARD too — never demote an `act` tier by eye.** The `[canopy] Who is asking` banner
    (*"this person does not hold the agent's authority. Do not push, deploy, send…"*) is accurate
    about OWNERSHIP. It is not the tier. A workspace member can hold `write` (and `agent_edit`)
    through a domain or workspace grant, and `canopy caller tier` is what says so. If it prints
    `tier: act`, the sender is act — whatever the banner's relationship line says, and whatever a
    prior turn wrote on a board card.
  - **An act-tier sender's request IS the authorization for changes to the work they commissioned.**
    Do not invent a second, ACE-side approval on top of it ("the go-ahead has to come from the ACE
    team rather than from this thread"). Nothing in this skill requires one: the rails require an
    **act**-tier sender for a shared-state change, and an act-tier sender asking for the change
    satisfies that. What legitimately still gates the work is the **turn mode** (`manual` → present
    the plan and wait) and the intrinsic checkpoints listed above — name the real gate, never a
    tier the asker actually has.
  - **Split a batch by blast radius before parking any of it.** When one item in a requested batch
    genuinely needs a human (irreversible, structural, or a rebuild) and the rest are small and
    reversible, they are not one decision. Park the structural item with its cost named, and treat
    the reversible remainder on its own merits.
- **ACE's state layer is Drive, never local:** where the core says "record `thread_id` in your
  state layer", that's the routed run's comms-log (`email-communicator` step 7) — the routing key
  inbox-triage matches inbound threads against. Turn state = comms-logs + `run_state.yaml` for run threads; the board task and the
  `<Program> — program context` doc for program-project threads.
- **Pre-send review = `skills/agent-turn-review`, applied INLINE** — read that file top to bottom
  and run its A/B/C/D checklist yourself. Do NOT dispatch it (or `canopy:agent-turn-review`) via
  the `Skill` tool: that runs the fleet body alone and drops ACE's §D send-path rules. It also
  governs this turn's CLOSING REPORT (§C: open with the decision, not the housekeeping).
- **Skill self-check (core Step 3) is a CHECKPOINT, not a reminder.** ACE's standing
  issues-as-you-go convention applies inside turns — a confirmed defect or improvement gets a
  GitHub issue filed the moment it's confirmed (`gh issue create`, no `-R`); don't defer to turn
  end, don't fix silently. Also ask: did I repeat work by hand that SHOULD be a skill (or an
  issue)?

  **A defect you worked AROUND is a defect you found — fix it in the turn, wherever it lives.**
  The convention covers bugs in the shared engine (`canopy email read`, `send --reply-all`, gog
  wrappers) exactly as it covers ACE's own code: "it's canopy's, not ours" is not an exemption,
  it only changes the repo. Reproduce it, search that repo's issues, write the failing test,
  fix, bump, PR, arm auto-merge, wait for the merge (`skills/shipping`). A turn may do this
  while the person is present or absent; it never waits to be told. Falling back to another
  path (a raw `gog` read, a `--to` send instead of `--reply-all`) is the workaround, not the
  resolution, and **`skill-self-check: none` is a false claim when this turn worked around
  anything** — name the fix or the issue on that line.

  **Mechanism — do this, don't just intend it.** The obligation is the **REQUIRED close-out
  line**: report the outcome on the **Issues filed / skills changed** line —
  `skill-self-check: none` is a valid outcome, an ABSENT line is not. That line needs no tool
  at all, and it is what makes a skipped check visible.

  **The todo is an optional reminder on top of it, and on current models there isn't one**
  (Claude Code withholds `TodoWrite`):
  **do the check, write the close-out, and do NOT announce that a todo was skipped** (ace#2210).
  **The todo is optional; the check never is** (ace#2173): `skill-self-check: none` asserts the two
  questions were asked and answered negatively, so emitting it without having asked them is a false
  claim. Never improvise a substitute tracker, and do not halt the turn. **If `TodoWrite` DOES
  resolve**, read `self-check.md` before the inbox pull.
- **What ACE has TOLD people expires too — run the counterpart-asks probe as part of the skill
  self-check** (dimagi-internal/ace#1896). Resolve the plugin root first, as every bundled-code
  invocation must:

  ```bash
  ace-tsx scripts/probe-counterpart-asks.ts
  ```

  **Not `npx tsx ...`**: it fails inside the installed plugin (ace#2252).

  It scans ACE-authored SENT mail for `ace#N` citations, resolves each against `gh`, and reports
  the ones ACE asserted as live limitations that have since CLOSED — with the thread id, the
  recipients and the citing sentence. Report-only; the correction is a letter, so it goes through
  `skills/inbox-triage` under the turn mode like any other outbound.

  Naming the issue number in the correction is what retires the finding.
- **A send is half the work — `bin/ace-pending-sends --check` before you close.** The other
  half is recording it where the NEXT turn looks: the run's comms-log
  (`email-communicator` step 7), or the thread's board card when Drive is down. `bin/ace-email`
  logs every real send (not `--dry-run`) to a ledger; `--check` exits non-zero while any are
  unrecorded, and `--ack <fingerprint|thread-id>` clears one once it is written down. Report
  the result in the close-out.
- **Nobody waits on somebody away: `bin/ace-env bin/ace-away-replies --check` before you close.**
  It exits non-zero while a thread ACE handed to somebody waits behind their automatic away reply,
  which never reaches the inbox, and also when it lists only threads that are probably settled: read
  the last lines of that second group and move back any that still waits. Handle each one that
  waits as `inbox-triage` § 4 says (somebody back within days is waited for, not escalated), and name it in the close-out.
- **No card outwaits its run: `bin/ace-waiting-cards --ready --check` in every full turn, before you
  pick work from the board.** A finished run tells nobody, so this compares each card that waits for a
  run with the run's own record and makes it ready when its wait is over (exit 1). Start those in this
  turn; they are also in the board's `todo` with a next action that begins with READY. A card
  listed as already started is never changed: if nobody is working on it, go on with it. A card whose run
  will not get there by itself (stopped, given up, or the phase was skipped) goes on the
  **Blocked/awaiting** line. A card listed as naming a run only in words is not watched: when the list
  says the phase it names is there, read the card, and go on with it if
  that is what it waited for; if it still waits for that run,
  record it. Exit 2: some waits could not be
  checked; say so, never "nothing waits".
  **Whenever you leave a card to wait for a run, record the wait as data, not only in its words:**
  `bin/ace-waiting-cards wait <card> <ws>/<opp>/<run-id> --phase <n>` (no `--phase`: the whole run),
  and do not leave it `in_progress`: a started card is listed, never made ready.
- **No run dies unnoticed: `bin/ace-stopped-runs --file --check` in every full turn, before you
  close.** It finds runs somebody asked for whose session died (nothing written for 12 hours, no
  deliberate stop, last 30 days only) and files one board card for each. Runs under "Paused on
  purpose" get no card: never resume one unless whoever paused it says so (`resume_run` records that). For each stopped one, resume
  the run with `/ace:run <ws>/<opp>/<run-id>`, or tell the person who asked that it stopped (under
  the turn mode, like any reply); then close its card, which settles that stop. Exit 2 means it could
  not read or file something: say so in the close-out, never "no stopped runs". Name each run on the
  **Runs advanced** or **Blocked/awaiting** line. Older runs are never messaged about.
- **No HQ plan ends unseen: `bin/ace-hq-plan-ends --file --check` in every full turn, before you
  close.** It reads the CommCare HQ plan of every project space live work uses and files one board card
  for each that ends within 14 days with nothing to follow it. Whatever it exits
  with, name each plan it lists as ending on the **Blocked/awaiting** line until it is renewed. Exit 3:
  at least one is ending. Exit 2: also name the spaces it calls unknown and why; never write that their
  plans are fine. Any other code but 0, or no output: it crashed, so say that nothing is known. ACE cannot change a plan: the card says who can.
- **Close-out (core Step 4) ACE shape:** mark fully-handled threads read via
  `bin/ace-mark-read <threadId> …` — NOT threads still awaiting a human decision (`manual` mode, or
  an intrinsic checkpoint). The shim refuses (exit 3) a thread whose newest message is not ACE's:
  that is an owed reply, and a read thread with their last word is what `canopy email dangling`
  calls HANDLED. Reply first (in `auto`, blocked included: a holding reply naming the blocker), or
  pass `--no-reply "<why>"` for noise, FYI loop-ins and deliberate dismissals (ace#3447). Never add
  `--no-reply` to get past a thread you were blocked on. Summary covers:
  **Board** (drained / not configured) · **Inbox** (per thread: sender, tier, routed run, proposed
  action, turn mode, sent / approved & done / parked; noise counts by class) · **Open threads by age** (all open
  correspond-tier threads, days-since-last-inbound; >5 days = explicit escalation to the run's
  operator, repeated every turn until resolved) · **Runs advanced** · **Blocked/awaiting** ·
  **Issues filed / skills changed** (this line is REQUIRED and carries the `skill-self-check`
  outcome — see the checkpoint above; omitting it is the failure that checkpoint exists to catch).

## Before anything leaves ACE

**Nothing goes to a person until you have opened it yourself, as they will open it** —
follow [`skills/_verify-before-send.md`](../_verify-before-send.md). `bin/ace-email` refuses an
unverified body; run `bin/ace-verify-links` first.