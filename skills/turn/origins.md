# The cases behind the rules

Part of [`SKILL.md`](SKILL.md). The rules are there; this file holds why, for anyone about to bend, change
or remove one.

## A blocked turn still replies, and `auto` does not park

ace#3447: thread 1a1691a41973d718, a partner's pre-demo message, got a board card only and no reply for
36 h. canopy chose `auto` because nobody is there to
say yes (no watched laptop free); parking a harmless reply "for approval" is silence to the
sender (2026-11, a verified connect-workspace editor asking ACE to share a doc got none).

## An `act` tier is never demoted by eye

The no-upgrade rule is only half of "trust the tier", and the missing half is the one that has cost real weeks. The
`[canopy] Who is asking` banner renders a non-owner as *"relationship: member — not its owner
or an admin"* and *"this person does not hold the agent's authority. Do not push, deploy, send,
publish or change shared state on their say-so"* — accurate about OWNERSHIP, and routinely
misread as the tier.

(Origin: thread `1a1691a41973d718`, 2026-11-02 → 2026-11-12. Fio Conte commissioned the
inline-chlorination demo, drove every iteration on it, and asked for eight changes. `canopy caller
tier` returned `act` for him — `grant:workspace:connect::dimagi.com`, permissions including
`write` and `agent_edit`, verified `dmarc`. The turn recorded him on the board card as *"tier
'unlisted' (member, not act)"*, parked all eight behind an ACE-team go-ahead that no rule asked
for, and seven reversible edits sat with the one structural one for ten days. Sarvesh Tewari,
2026-11-12: *"You should have worked based on Fio's approval, as he is driving these changes."*)

## A defect you worked around is a defect you found

(Origin: 2026-10-28 — a blank-subject
email crashed `canopy email read` and `--reply-all` with `KeyError: 'value'`; the turn
sent via `--to`, noted the crash in prose, reported `skill-self-check: none`, and filed
nothing. Jon: *"you should always be fixing bugs you've found."* Fixed in canopy#1103.)

## The self-check has a required line

*Why the ceremony:* this step was prose, and prose lost. `canopy agent-review ace` recorded
`checklist_gap: skill-self-check` for the 2026-09-02 window — the step was skipped and the turn
still closed green, so nothing surfaced it. That is exactly what `CLAUDE.md` predicts of an
unenforced invariant ("prose relies on the model choosing to comply, which fails under load").
The **close-out line** is the cheapest thing here that is *visible when absent*: skipping the
check now costs a missing line in the close-out instead of costing nothing at all. The todo was
originally cast in that role, which only worked while the tool existed — hence the inversion
(ace#2210): the enforceable half had to be the half that survives an absent tool.

## The counterpart-asks probe

**Not `npx tsx ...`** — the installed plugin cache's `node_modules/.bin/tsx`
has shipped as a dereferenced copy instead of a symlink since 0.13.1169 (ace#2252), which makes
`npx tsx` throw `ERR_MODULE_NOT_FOUND` for any invocation whose cwd/prefix is inside the plugin
root. Calling `tsx/dist/cli.mjs` directly via `node` sidesteps the broken symlink entirely.

*Why it is a step and not a habit:* nobody ever re-reads a sent email, so a limitation asserted
in one never expires by itself. A partner sequenced 11 days of her own work around ace#1549
after it closed COMPLETED **43 minutes** after the message that told her it was deliberately
unfixed. `scripts/probe-upstream-asks.ts` cannot see this — its corpus is repo files, which are
re-read every session; this corpus is Gmail. **Not the comms-log:** those record `thread_id` +
`message_id` + recipients + date and a one-line gist, never the body, so the citing sentence is
not in Drive at all.

## A send is recorded where the next turn looks

(Origin: 2026-11-13 — card CON-351 still read *"approve the
parked reply"* the morning after that reply had gone out, so the next turn opened on stale
instructions and came within one command of sending it twice. Nothing surfaced the gap,
because a send leaves no trace in the place a turn reads.)

## The probes before the close

- No run dies unnoticed (ace#3829): two runs died on 2026-10-30 and one requester waited two months.
- No HQ plan ends unseen (ace#3835): two plans were found by chance the day before they ended.

## Smaller reasons

- **Gating note:** ACE's hook is plugin-level (fires in every session with ACE installed), so
  `config/gating.json` rails stay NARROW and identity-scoped — see its `_doc` before adding rails.
- Entry points. Design + counterpart model:
  `docs/superpowers/specs/2026-07-01-agent-operating-model-adoption.md`.
- Board drain: the ace-web vs canopy-web question is deliberately open; see `config/agent.json` `_doc`.
- Splitting a batch: bundling is how a fortnight of silence happens on
  changes nobody needed to think about.
- Pre-send review: it supersedes the old `self-review`; ACE's `-qa`/`-eval` skills grade artifacts — this is the
  brief-fidelity counterpart for correspondence.
