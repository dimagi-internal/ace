# The cases behind the rules

Part of [`SKILL.md`](SKILL.md). The rules are there and in the files it names; this file holds why, for anyone about to bend, change or remove one.

## The mail this skill routes

ACE's outbound skills (`llo-invite`, `llo-onboarding`, `llo-uat`, `timeline-monitor`, …) email real
people, and program teams write to ACE about live programs it supports. This skill is how that mail
gets handled **without a human relaying it**: each thread is routed either to the run that sent it
or to the **program project** it concerns (`skills/partner-on-connect-program`). Its content then
advances that run, becomes program work, or gets escalated. A request to change something already
live (an app, an opportunity, a bot, a report) is program work, not a new run.

## Tiers

(Origin: thread `1a1691a41973d718` — eight requested edits parked for ten days behind an
ACE-team approval no rule required, after an act-tier requester was recorded as `unlisted`.
Sarvesh Tewari, 2026-11-12: *"You should have worked based on Fio's approval, as he is driving
these changes."*)

(Origin: Jon, 2026-09-11, on the
`poverty-graduation` design author: *"And then Sophie can tell you to trigger a run if she wants,
you don't need to check with me."* — honoured since 2026-10-06 as her `connect` workspace editor
membership.)

## Noise

The governing line (Jon, 2026-07-03): **act on what a human or another AI is *directly telling* you; a
system *notification* is auto-handled.**

The first live turn triaged 170+ threads
of which ~97% were notifications — and the noise buried a real LLO counterpart for 23 days
(jjackson/ace#817, #818).

## § 1: an empty queue, and the search row's `from`

An empty unread queue is not an idle turn: §4 exists
to catch threads where the ball is on ACE, which by definition generate no new inbound, so a quiet
inbox is exactly when it must run. Ending the turn at this line is how a counterpart waits 42 days
(ace#1931; the same shape as the HENIKE case §4 was written for).

On any thread past its first reply those are two
different people.

Two distinct
failures otherwise, and §2c cannot save you from the second because it runs after the disposal:
a thread STARTED by an `@dimagi.com` colleague and last replied to by an external party presents as
**act tier** on this row, and a thread whose first message came from an auto-dismiss sender but
whose newest message is a real human reply is **dropped as noise and never reaches §2 at all**.
(Measured 2026-09-15 on thread `19f86579142e6ba5`: the row read `from: Neal Lesh <nlesh@dimagi.com>`
against `date: 2026-09-14 12:26`; message 0 was Neal's, on 21 July, and the 14 September message
33 messages later was Sophie Feintuch's. ace#2399.)

## § 2a: work done outside the thread, and the parked-draft lock

The same work is often handled in a Slack thread or in someone's own Claude Code session, and
neither writes to the email thread, the comms-log or the board card.

(Origin: thread
`1a1691a41973d718`. Sarvesh Tewari and Fio fixed a labs fault on Slack and in Sarvesh's
laptop session on 2026-11-19, and on 2026-11-20 the daily turn emailed Fio a fix that was
already superseded, because it read only the email and the card.)

(Origin: ace#3444, thread `1a1691a41973d718`. A `manual` turn parked a verified reply; two
sibling turns, finding nothing where they looked, each sent the partner a different reply
within a minute of each other, one repeating a diagnosis the parked session had already
falsified. Process-liveness checks could not tell them apart from idle windows:
dimagi-internal/canopy#1268.)

## § 2b: routing evidence

1. Match the Gmail `thread_id` against the run comms-logs (`<skill>_comms-log.md` under
   `ACE/<opp>/runs/<run-id>/<N>-<phase>/`, **and** `*_comms-log.md` at the run root
   `ACE/<opp>/runs/<run-id>/` — where sends that belong to no phase log, today
   `release-run_comms-log.md`, the reviewer emails `/ace:release` sends, ace#2780, and
   `run-closeout_comms-log.md`, the orchestrator's close-out reply, ace#2823) — every send
   records it (see `email-communicator`). The `comms-log/` subfolder holds no send records.

**Ambient session context is
NEVER routing evidence** — the cwd/worktree/branch name, recently-triaged noise subjects, or
whichever opp this session happens to be working on say nothing about where a thread belongs
(jjackson/ace#854: a worktree named after one opp silently hijacked an act-tier instruction that
belonged to another; both opps were plausibly paused at the same phase, so nothing contradicted
the wrong guess).

## § 2d: no reply just to be responsive

- **No-op (mark read)** — the thread was addressed to ACE but there is **no work for ACE
  to do right now**: the ask directed at ACE is gated on another party delivering first
  (e.g. "after Sarvesh shares the details, build the opp"), or it's an FYI / loop-in with no
  action owned by ACE. **Do NOT send an acknowledgment reply just to be responsive** — a "got
  it, standing by" email is noise, and it makes a post-send promise the turn can't keep
  anyway (the turn ends when the send goes; nothing auto-resumes when the other party
  replies). Mark it read (`--no-reply "no-op: <why>"`, § 3) and move on; assume the named party does their job — their reply
  lands as a genuinely-new inbound that triggers the real work then. Only reply when ACE is
  actually doing work in this turn or answering a real question the sender asked ACE *now*.
  (Jon, 2026-07-22: "when you aren't doing any work and no one asked you for anything, you
  shouldn't respond just for the sake of responding — mark it read and assume Sarvesh will do
  his job." Fleet-general for every turn-based agent → candidate for promotion into
  `canopy` `agent-core/turn.md` Step 2.)
  - **A person merely being ADDED to the thread is not a trigger — and never warrants a
    welcome/orientation reply.** A "thanks, adding <name>", "looping in <name>", or bare
    new-`Cc` message is an FYI, not an ask. Do **not** reply to greet the new person, re-share
    links they can already see, or orient them — the whole thread is right above them and they
    can read it; if they have a question they'll ask it. Mark read (`--no-reply "FYI: <name> added"`)
    and name it in the close-out.
    (Jon, 2026-07-23: "when someone is simply being added to a thread, there is no need to
    respond / do anything." Fleet-general → candidate for promotion into `canopy`
    `agent-core/turn.md` Step 2.)

## § 3: marking read

In zsh, pipe ids through `xargs` —
unquoted `$IDS` does not word-split.)

Canopy reads each thread first and **refuses one whose newest message is a person's, not
ACE's** (machine mail needs no reason): a read thread with their last word is what the owed-reply sweep (`canopy
email dangling`) calls HANDLED, so marking it read without a reply hides the silence (ace#3447).

## § 4: aging

This section reads inbox *state*, not inbox *events*, so it is never skipped for want of unread
mail — see §1's routing note.
An unanswered external counterpart is **state, not an event** — a turn that only triages new mail
lets an open thread age silently between turns (HENIKE waited 23 days). Every turn:

Their
automatic reply is filtered to `ignored/out-of-office` on a thread of its own, so no inbox pass
shows it.

## Neighbouring skills

- A newcomer, or a question about how ACE works, who reviews it or what it can see, is answered
  via `skills/explain-ace` (Canopy's explainer links + the live system, never a stored write-up).
- A member asking ACE to add an org to the LLO Directory (typically a forwarded connect.dimagi.com
  Contact Us lead) is handled by `skills/llo-directory-add`. Don't hand-run the sheet edit.

## Related skills
- `turn` — the orchestrator; this is its Step 3
- `email-communicator` — Gmail I/O + the comms-log `thread_id` contract
- `agent-turn-review` — pre-send audit for every reply. Read `skills/agent-turn-review/SKILL.md`
  top to bottom and apply its A/B/C/D checklist INLINE; never dispatch it (or
  `canopy:agent-turn-review`) via the `Skill` tool, which drops §D. Supersedes `self-review`.
