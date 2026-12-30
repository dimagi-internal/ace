# Recording an answer or a decision

Part of [`SKILL.md`](SKILL.md) § 2g and § 2b.

## Answers

**Write back** to the routed run's comms-log: thread summary, sender + tier, what ACE did, any
commitment made. Skills stay stateless — the comms-log and `run_state.yaml` are the memory.

**An ANSWER about their programme lands in the routed run's decisions log — never only in
the comms-log, and never in `docs/learnings/`.** The open-questions ledger is retired (owner
decision 2026-10-04; `docs/decisions-contract.md § Open asks`): an open question is a
decision row, and open asks are a filter over those rows. Two cases:

- **The counterpart ANSWERED an ask** — a decision row with an unanswered `review_ask` whose
  `owner` they are. Record their answer as an attributed ruling in the opp's
  `inputs/decision-overrides.yaml`: `id` = the row's id, `override` = their answer as one of
  the row's options (add it if missing), `override_reasoning` = the gist plus the thread id,
  `decided_by` = their address, `decided_at` = the message date (read the file first and keep
  every other row — ace-web writes it too; create it with `schema_version: 1`,
  `kind: decision-overrides`, `opp` when absent — `lib/decision-overrides.ts`). That file is the sanctioned
  channel for a human ruling — it binds at the decisions write boundary on every later run
  and answers the ask for the release gate and the award gate (`lib/open-asks.ts`). Only an
  **act**-tier sender's ruling is written directly, after step e's approval; a
  **correspond**-tier answer (an outside implementing organisation) is proposed to the run's
  operator in the close-out, never written by the turn.
- **ACE answered THEIR question** (a platform fact, a design choice ACE made) and the
  answer is a default the run builds on: append it to the routed run's `decisions.yaml` with
  `decisions_append_rows` under the producer rule (`skills/_decisions-review-fields.md`), with
  `feedback_ref` when it came from a logged review; a later answer that corrects an earlier
  one uses `supersedes`. A pure platform fact with nothing to build on goes in the reply and
  the comms-log gist — and the reply is itself the record the counterpart keeps.

The comms-log holds a one-line gist, never the body, and **`docs/learnings/` is never the
programme's record**: it is ACE's engineering notebook for platform mechanics, read by people
working on ACE, not by the programme's runs or its author. Writing a platform finding there
is fine; writing it ONLY there leaves the programme with no record of its own answer.
(Origin: 2026-09-10, `poverty-graduation`, thread `19f86579142e6ba5` — two platform answers
given to the design author on 2026-09-05 were recorded only as `docs/learnings/2026-09-02-*`
and `2026-09-04-*`; asked "which record holds the answer", a turn pointed her at the repo, and
Jon: *"that's definitely not where learnings go for runs."*)

## Claims

When an **act**-tier counterpart decides something that changes what the next run must BUILD,
record it as claims in `ACE/<opp>/pending-claims.yaml` (shape + rules: `lib/run-claims.ts`;
design: `docs/superpowers/specs/2026-09-15-pre-run-claims-post-run-validation-design.md`).

**Why this exists.** Routing their words into a store is not the same as the work happening. A
decision can be recorded correctly, bind correctly on the next run, and still never reach the
artifact they actually read — silently, because every existing gate passes. `feedback-ledger`
answers *did their input reach us*; claims answer *did the work implied by it happen*. It has
already gone wrong here: `poverty-graduation` carried a decision row recording that the Deliver
app, the Connect opportunity and the support assistant disagreed about whether consumption
support is paid. Nothing could ask them to agree, because "these three artifacts must agree" is
not a property any check could express.

**One claim per ARTIFACT that must change — never one per decision.** *"Make the Deliver app,
the Connect opportunity and the support assistant agree that consumption support is unpaid"* is
ONE decision and THREE claims, because the three artifacts are produced in three different
phases. As a single claim it is unverifiable at any one checkpoint, and it fails as a lump —
telling the reader nothing about which surface is wrong.

**Carry their own acceptance criteria VERBATIM.** When a counterpart says what they want to see
(*"I want to see the memo, whether Targeting v1.1 compiles as Component 2, and whether my
comments land"*), each becomes a claim with `authored_by: counterpart` and their words in
`origin.quote`. Claims ACE drafts are `authored_by: ace`. They render distinctly, so a bar the
counterpart set cannot be quietly softened into one ACE set — that visibility is the only real
check on ACE marking its own exam.

Each claim states ONE checkable property of ONE artifact, names `checkable_at` (the first phase
whose output can settle it), and declares `check.kind`: `probe` where a mechanical check exists,
`judged` where it does not. **Do not declare a probe you cannot actually write** — a `probe`
claim that degrades into an opinion is refused at record time, and correctly so.

**Write `check.how` so the check produces BOTH of the verdict's two sentences.** When the
fence answers a claim it writes an `evidence` and a `says`, and they are for different
people:

- **`evidence` — the audit record.** What was OBSERVED, for whoever may later have to
  re-derive the verdict: file ids, revisions, the atom call that produced the read, the
  caveats of that read path. Internal, and it stays exactly as strong as it is.
- **`says` — the counterpart-facing sentence.** What the verdict says to the person who
  asked, in their terms, with no internal identifiers. It is what the run page and the
  reply render; `evidence` never leaves ACE.

On the first live run these read, for the same claim:

> `evidence`: *"Probed by the orchestrator against the RELEASED artifact …
> `connect_markers.deliver=2` and `projected_connect_state.deliver_units = [targeting_survey
> …]` with `collision_count 0`. Unzipped the same CCZ and grepped independently…"*
>
> `says`: *"The Deliver app has no payment marker on consumption support — two payable
> activities, and no consumption form in it at all."*

A `check.how` that only describes the mechanical probe gets you the first and not the
second; say what the answer should TELL HER, not just what to measure. A claim answered
without a `says` renders to her as a bare pass with nothing behind it, and
`verify_run_claims` names it in `missing_says[]` at the next boundary (ace#2420).

**Do NOT write claims into `decisions.yaml`.** A claim is **not a decision** — ACE weighed
nothing and chose nothing. Writing it there fabricates a deliberation that never happened and
corrupts the one store whose worth depends on honestly recording what ACE actually considered
(Jon, 2026-07-27: *"not everything can be constituted as a decision"*).

Claims are authored here and frozen when the next run starts. A claim authored while a run is
already under way belongs to the run after it — the exam cannot be rewritten once results are
arriving.
