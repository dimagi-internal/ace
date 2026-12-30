# Board tasks and parked drafts

Part of [`SKILL.md`](SKILL.md) § Parked drafts. A parked draft is the thread's lock: §2a and §2e check for one.

**A multi-turn thread gets a board task, and a parked draft is written down
(ace#1093).** Four sessions in one window each independently read thread
`19f86579142e6ba5`, reconstructed run state from Drive, re-verified access, and
drafted a full reply — each draft parked for approval and superseded before the
next turn started from zero. A fifth session existed only to reconcile the
three divergent drafts. One of them noted in passing: *"No board task exists
for this thread"* — `skills/task-tracker` was never invoked by any of the four.
Worse, a false claim ("Sophie has no Connect account", the #1064 parser bug) was
"independently confirmed" three times: replication without shared state just
replicates the bug.

So, as a step and not an option:

1. **Create-or-advance the thread's board task** on any thread that will take
   more than one turn. It carries what has been VERIFIED (access, links,
   membership) so the next turn does not re-verify — and so a wrong verification
   is corrected once rather than re-confirmed.
2. **Park the draft where the next turn will look.** When `manual` mode (or an intrinsic checkpoint) parks a
   reply awaiting approval, write the draft VERBATIM plus its
   `agent-turn-review` verdict to the thread's comms-log AT THE MOMENT YOU PARK IT,
   not at close-out: a sibling turn can start on the same thread while yours is
   still running, and the durable copy is the only thing it can find (ace#3444).
   Head the entry `PARKED DRAFT — thread <threadId> — <ISO timestamp>` so a sibling
   can compare it against the newest inbound. The next turn's first move on that
   thread is *read the parked draft*, not redraft it (§2a). A scratchpad does not count: CLAUDE.md says turn state lives in
   Drive, and a parked draft in a per-session scratchpad is exactly the state
   that dies at the boundary.

   **An unroutable thread has no comms-log — its parked draft goes on the board
   task instead** (ace#2381). A comms-log lives under a run folder, and most
   act-tier mail (a staff request, a test, a directory ask) routes to no run. So
   a parked reply on such a thread REQUIRES item 1's board task even for a
   one-message thread: create it, and put the draft verbatim plus the review
   verdict in its `notes` (or link a gdoc holding them). Parking at the gate is
   itself what makes the thread multi-turn. (Origin: 2026-09-10, the
   canopy-router test `1a08c2bfcc49b4e3` — the draft was left only in a
   scratchpad, the operator left without approving, and the next turn found it
   only by grepping every session transcript for the thread id.)
