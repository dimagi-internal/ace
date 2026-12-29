# Writing a reply

Part of [`SKILL.md`](SKILL.md) § 2d (Reply) and § 2e. The turn mode, the pre-send parked-draft check and the intrinsic gates stay there and bind every reply.

## The draft

- **Reply** — draft in ACE's voice (see `persona.md`: warm and concrete to external LLO
  counterparts, no Dimagi-internal jargon, always self-identifying as ACE). Apply
  `skills/agent-turn-review` INLINE (A/B/C/D, read the file — do not dispatch it as a Skill)
  against the sender's asks first. Per §1b: **deliverables/attachments are gdocs, the draft is
  shown inline** (never a local .txt the human must open, never a wall of pasted text);
  **verify recipients from the structured thread read** — a raw dump hides `Cc:` and silently
  drops cc'd people; reply must cover the full recipient set.
  **A reply about a run leads with that run's ace-web page** (`ace_web_summary_url` in the
  routed run's `run_state.yaml`); Drive, HQ and Connect links go behind it as deep links, never
  as the entry point. `bin/ace-email` refuses a Drive-linked body with no ace-web link unless
  `--no-run-page "<why>"` names a thread with no run behind it. (Origin: ace#2378 — from
  2026-09-02 ACE's replies to the poverty-graduation design author on thread
  `19f86579142e6ba5` linked Docs and HQ pages, never the run page that existed the whole time.)
  **Never cite a GitHub issue or PR to a programme counterpart as a deliverable or a receipt
  of work.** "Filed as #N" / "merged in PR #N" are ACE-side facts and belong in the operator
  close-out; the counterpart cannot open the tracker. Say what they will see or do differently
  on the run's ace-web page instead. A defect that is really a question for them **is ASKED as
  a question** in the reply, never handed over as an issue number — and the "how I improved
  this turn" section goes to the operator, not to them, whatever their email domain. The one
  exception is a record they **asked for BY NUMBER** (Sophie: *"I want it recorded clearly
  because issue 984 is closed with a different answer"*), which is cited as the receipt they
  requested, not as evidence of activity. (Origin: ace#2386 — Jon, 2026-09-11: *"Why would
  Sophie be able to do anything with a github issue … what would the end user do about it?"*
  The test is whether the recipient can act on the link, not whether they are internal;
  upstream wording raised as dimagi-internal/canopy#633.)

**Decide, then show.** Per §1b,
**decide-then-show in one coherent order**: number the asks, keep the ask/show order
consistent, and never manufacture a decision out of a thread already classified read-only —
either you've decided and you show the result, or you have a real question and ask it cleanly.

## A reported labs page fault

**A reported labs page fault:** when the thread reports "Please select an opportunity from the
labs context" or a link losing its `&opportunity_id=`, the first remedy is to log out of labs
and back in (`playbook/integrations/connect-labs.md` § Troubleshooting). Lead with it.

## A member asks for a shared-state change (the Sophie-style flow)

**A member asks for a shared-state change but the tier is correspond or unlisted (the
Sophie-style flow).** A verified member asks ACE to change something shared (share a doc, edit
an app, change an opportunity) and the tier does not let ACE do it. In `auto` still REPLY,
reply-all, owner cc'd: acknowledge the ask; say what ACE can and cannot do from this seat; ask
for exactly what is needed (e.g. "please share the doc with ace@dimagi-ai.com"); then park only
the shared-state implementation on the thread's board task for an act-tier turn. Silence is
never the safe default: a harmless reply ("please share the doc") must go out. (Origin:
2026-11, a verified connect-workspace editor emailed ACE; canopy ran the turn `auto`, nobody was
present, ACE parked even the reply "for approval", and she got nothing.) In `manual`, present
that same reply for the yes instead of sending it. The unknown-sender rule is unchanged: a
sender with no tier at all still gets read-only handling, not this reply.

## Terminology

**The platform is `Connect`, never `CommCare Connect`** — in every word this skill
puts in front of a human. The full rule, including the carve-outs for CommCare the
mobile app, CommCare HQ and code-level identifiers, is
[`skills/_terminology.md`](../_terminology.md). Read it before writing prose; it is
binding on this skill's output.

## Before it leaves ACE

**Nothing goes to a person until you have opened it yourself, as they will open it** —
follow [`skills/_verify-before-send.md`](../_verify-before-send.md). `bin/ace-email` refuses an
unverified body; run `bin/ace-verify-links` first.
