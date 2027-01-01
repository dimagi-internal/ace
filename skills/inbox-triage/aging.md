# Threads that aged

Part of [`SKILL.md`](SKILL.md) § 4 and § 4b.

## An item parked on purpose

**EXCEPTION — an item the operator has DELIBERATELY PARKED is not escalated on age (Jon,
2026-09-16).** The rule above exists for the thread nobody decided about; it says nothing about the
thread someone decided to leave. Once a board card or a prior close-out records an explicit
decision to wait — with the reason, and the condition that would end the wait — the elapsed time
**stops being a finding**. Report it as parked, in one line, and escalate only on something that
actually CHANGED: the gating condition clearing, the counterpart writing again, or the work the
wait was for completing. Do not re-derive "ACE went silent on a partner" from the date arithmetic
and hand it back as new information; the operator already knows, and re-raising a settled decision
every turn is how a close-out teaches its reader to skim past the escalations that are real.

The test is **whether a decision is recorded**, not whether the thread feels old or important.
No recorded decision → it is the §4 case above, and age escalates exactly as written. A recorded
decision that has since been overtaken (the condition cleared, the counterpart wrote) → that is a
CHANGE, so it escalates on the change, never on the age.

(Origin: the `spark-connect-program` card. A turn verified the thread's last inbound was 53 days
old, found the card reading "outbound drafted + parked, needs approval to send", and surfaced the
age as a decision needing an answer. The wait was deliberate and Jon was aware of it: *"we are
aware its been a long time and that in and of itself shouldn't be flagged going forward."* The card
now records the gate — a full re-run, after the poverty-graduation work lands — and that recorded
gate, not the date, is what a later turn reads.)

## A thread that waits on somebody who is away

- **A thread that waits on somebody who is away: run `bin/ace-env bin/ace-away-replies`.** Their
  automatic reply is filtered to `ignored/out-of-office` on a thread of its own, so no inbox pass
  shows it. It prints two groups: "Waiting on them", and "Probably settled or only copied"; read the
  last lines of the second group and move back to the first any thread in which somebody still waits
  ("I will look into it" is no answer). For each thread that waits, in the same turn and without waiting for the 5 days: put it
  on the thread's card. **When their away reply, which the list quotes, says they are back within 5
  days, and nobody in the thread needs an answer sooner: write that day on the card, snooze the
  card until the day after, and ask nobody.** Waiting is then the answer, so there is no
  decision to bring to a person. A question asked before that day was known is taken back: the list shows
  it under its thread as OPEN QUESTION, with the command. Otherwise ask the run's operator (ACE's owner when no run fits) who takes it
  over. Hand it to a backup yourself only when the operator already named one on the card. Never
  pick a new person, and never tell anyone outside.

## A stale inbound is closed, not answered late (Jon, 2026-08-14)

Aging cuts both ways. §4 covers a thread ACE is sitting on; this covers the inbound that went
unread so long that **answering it is the wrong move**. Once an unread inbound is roughly **two
weeks or older**, the default action is **close it (`bin/ace-env canopy email archive`) WITHOUT sending** —
not draft the substantive reply it would have earned on day one. The world has moved: the run it
referenced has been superseded, the question has been overtaken, or the sender has stopped
waiting. A detailed answer to a three-week-old message spends the counterpart's attention
re-opening something they closed, and spends ACE's on work nobody is waiting for.

**Do NOT read this as "old mail is worthless."** Two obligations survive the close, and skipping
either is the actual failure:
1. **The WORK behind the thread outlives the thread.** Before archiving, make sure every ask in it
   is captured on the board (`skills/task-tracker`) — as `in_progress` if it is clearly still
   wanted, `suggested` if closing it as stale casts doubt on that. Archiving a thread that carried
   an unbuilt request, with no card, silently deletes the request.
2. **Name every close in the close-out**, with the sender and what was in it, so the operator can
   override. Closing is reversible; a silent close is not visible enough to be overridden.

**The exception is a counterpart actively blocked on an ACE deliverable.** They get a **short
status reply** — where the deliverable actually stands and what happens next — NOT the full late
answer to their original question. Length here is a tell: if the stale-thread reply is long, it is
answering the old message rather than unblocking the person.

Escalate rather than decide when the aged thread is an **external partner who delivered something
we asked for** (materials, answers, a file). Closing silently on them is a relationship cost ACE
should not spend unilaterally — surface it and let the operator choose.

(Origin: a 2026-08-14 turn found 5 threads aged 9–22 days behind a silently dead mailbox
([#1338](https://github.com/dimagi-internal/ace/issues/1338)) and drafted full substantive replies
to all 5. Jon: *"close all of them and don't send since they are old, aside from responding to
Sophie and telling her I'm still working on getting the next rev running correctly."*)
