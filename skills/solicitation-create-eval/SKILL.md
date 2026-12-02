---
name: solicitation-create-eval
description: >
  Internal /ace:run step — Grade the published solicitation against its PDD.
user-invocable: false
disable-model-invocation: false
---

# Solicitation Create — Eval

See `skills/_eval-template.md` for shared verdict / severity / stock-block
contracts. See `skills/_solicitation-template.md` for the labs-MCP atom
inventory. Calibrated per `skills/eval-calibration/SKILL.md` once 3+
real solicitations have shipped (provisional today).

Cross-artifact LLM-as-Judge eval. Reads the source PDD plus
`solicitation/draft.md` and `solicitation/published.md`, scores the
result, and writes a verdict YAML in the shared QA/eval shape so
`opp-eval` can aggregate it.

**Status:** Provisional. Calibration TBD until 3+ real solicitations have
shipped — see `skills/eval-calibration/SKILL.md`.

## Inputs

Pipeline-only: it grades this run's `solicitation-create` draft and
published records against the same run's PDD — the artifacts it judges exist
only as run outputs, and its verdict file lands next to them.

- `ACE/<opp-name>/inputs/pdd.md`
- `ACE/<opp-name>/runs/<run-id>/8-solicitation-management/solicitation-create_draft.md`
- `ACE/<opp-name>/runs/<run-id>/8-solicitation-management/solicitation-create_published.md`

## Rubric

Score each dimension 0-10. Hard-deduct rules listed inline.

The first four dimensions grade **fidelity to the PDD** (the upstream AI
artifact). On their own they certify only that the solicitation faithfully
carries a possibly-thin PDD forward — they cannot tell whether a real
candidate LLO could read this listing and respond. `respondability` is the
out-of-chain fitness dimension (per `_eval-template.md § The out-of-chain
fitness requirement`): it grades the solicitation from the **applicant's**
point of view, independent of the PDD, and carries teeth (a `≤3 → fail`
floor) so a PDD-faithful but unanswerable solicitation cannot pass.

1. **PDD-fidelity (weight 0.30).** Does the solicitation's `description`
   and `scope_of_work` actually carry the PDD's intervention summary,
   target FLW profile, and visit structure forward? Hard-deduct -3 if
   either field paraphrases away a PDD constraint (e.g. PDD says "weekly
   visits" and solicitation says "regular visits"). Hard-deduct -5 if a
   key PDD element (visit cadence, target population, archetype-specific
   capability requirements) is missing entirely.

2. **Field completeness (weight 0.20).** All required fields present?
   `evaluation_criteria` non-empty (or marked `needs-review`), with weights
   summing to 100? `questions` non-empty (the archetype default set merged
   with any PDD-supplied additions), each carrying a non-empty `framing`?
   `program_id` resolved to the labs **integer** id (not the Connect UUID)?
   `estimated_scale` populated and commercially legible?
   `contact_email` either sourced from the PDD or **deliberately omitted**
   — omission is correct when the PDD names no point of contact, so do NOT
   deduct for it (`solicitation-create` § Step 2 forbids an env-var or
   bot-inbox fallback).

   **There is deliberately no `budget` field to check.** The labs canonical
   schema has none, `solicitation-create` § Step 6 lists `budget` among the
   fields that must be removed from the payload, and the MCP rejects unknown
   top-level fields with `INVALID_SCHEMA`. Per-unit payment is *negotiated
   via the `questions` block, not declared on the record* — see
   `solicitation-create` § "Design principle: per-unit payment is negotiated,
   not declared". Do not deduct for a missing budget, and never reward a
   populated one: for opps whose PDD deliberately states no rate, a number on
   the record would be invented backstory.

3. **Deadline sanity (weight 0.08).** Two things: the deadline itself, and
   its ordering against the published work window.
   - **The deadline.** `application_deadline` is `now + 7..30 days`. Hard-
     deduct -5 if the deadline is in the past or > 90 days out.
   - **The ordering.** `expected_start_date` must fall strictly AFTER
     `application_deadline` (the deadline plus a contracting allowance), and
     `expected_end_date` strictly after `expected_start_date`. **Hard-deduct
     -5 if `expected_start_date` is on or before `application_deadline`** —
     a public page telling candidate LLOs the work starts before their
     application is even due is incoherent on its face, however sensible the
     deadline is in isolation. Hard-deduct -5 as well if `expected_end_date`
     is on or before `expected_start_date`. The deducts are independent and
     can both apply. The classic cause is inheriting the Phase 4 Connect opp
     `start_date`, which is an artefact of when that row was created and is
     always at or before the publish date (dimagi-internal/ace#1685) — see
     `solicitation-create` § Step 2.

4. **Criteria alignment (weight 0.20).** Do the evaluation criteria reflect
   what the PDD actually cares about (e.g. archetype-specific capabilities,
   geographic fit, language capacity)? Penalize generic criteria like
   "demonstrate experience" when the PDD has specific archetype demands.
   Score 9-10 if every PDD-declared criterion has a matching rubric entry;
   5-7 if criteria are partially aligned; 0-3 if rubric is generic and
   doesn't reflect the PDD.

5. **Respondability (weight 0.22) — OUT-OF-CHAIN FITNESS.** Grade the
   published solicitation purely from the POV of a real candidate LLO
   deciding whether to respond — **do not reference the PDD when scoring
   this dimension** (the PDD is the AI authoring chain; this is the
   independent anchor). Ask the questions an actual applicant would:
   - **Clarity:** Can a reader who has never seen the PDD understand what
     the work is, who it serves, where, and what "done" looks like — from
     the solicitation text alone? Jargon or PDD-internal shorthand that
     leaks into the public listing (archetype names, internal metric IDs)
     is a real applicant blocker, not a style nit.
   - **Answerability:** Do the `questions` ask for things a candidate LLO can
     actually supply (capacity, geographic reach, relevant past work) rather
     than information only ACE/Dimagi holds? Questions that can't be answered
     by an external org are dead weight.
   - **Attractiveness:** Is the scope scoped tightly enough that a
     qualified org would self-select in (or correctly self-select out)?
     A listing so generic that every org "qualifies" is as broken as one
     so narrow no real org fits.
   - **Commercial legibility:** Can a respondent work out what they'd be
     signing up for financially? Where the solicitation *states* a payment
     band or scale, is it plausible for the scope described — enough to
     deliver the intervention at the implied volume, neither a rounding
     error nor wildly over-spec? A stated band that no real LLO would
     accept (or that no funder would believe) caps this dimension at ≤ 4
     regardless of clarity.

     **Where the solicitation deliberately states no rate — the correct
     shape when the PDD declines to assert one — the ≤ 4 cap does NOT
     apply.** There is no stated number to be implausible. Judge instead
     how well the absence is handled: does the listing say plainly that no
     rate is stated and why, publish the justification structure the
     respondent should argue against, and ask separately for the costs that
     aren't per-unit so a cap can still be derived? Handled that way it is
     real friction (a respondent prices with no anchor) and should cost
     roughly a point — not a floor. Handled badly (silence that reads as an
     oversight, or a justification structure the respondent has to invent)
     it is a genuine blocker.

   Scoring: 9-10 = a domain-literate LLO could read this once and decide
   to respond with a credible proposal; 5-7 = respondable but with friction
   (one or two questions unanswerable, or commercial terms vague-but-
   workable — including a *poorly*-handled deliberate no-rate, i.e. one
   that reads as an oversight or leaves the respondent to invent the
   justification structure); ≤ 3 = an
   external org could not realistically respond (incomprehensible scope,
   unanswerable questions, or an implausible stated band).
   **`respondability ≤ 3`
   forces suite verdict `fail`** even if PDD-fidelity is perfect — a
   solicitation no one can answer is undeployable regardless of how
   faithfully it mirrors the PDD.

## Hard-deduct triggers

- `[BLOCKER]` if any dimension scores ≤ 3.
- `[BLOCKER]` if `respondability` scores ≤ 3 (an external LLO could not
  realistically respond — undeployable regardless of PDD fidelity).
- `[BLOCKER]` if deadline is in the past or > 90 days out.
- `[BLOCKER]` if `published.md` lacks a `solicitation_id` or `public_url`
  (publish silently failed and was not caught upstream).
- `[WARN]` per generic criterion (lacks archetype-specific signal).
- `[WARN]` if `evaluation_criteria` is marked `needs-review` (degenerate
  generate_criteria output that the operator should revisit).
- `[WARN]` per unanswerable `questions` entry (asks for info only
  ACE/Dimagi holds, not the candidate LLO).
- `[WARN]` per question with an empty or missing `framing` (the review
  path scores responses against it; `solicitation-create` treats an empty
  `framing` as a `[BLOCKER]` at author time).

## Verdict shape

Write `8-solicitation-management/solicitation-create-eval_verdict.yaml` per `lib/verdict-schema.ts`:

```yaml
schema_version: 1
skill: solicitation-create-eval
target: <opp-name>
mode: deep
ran_at: <ISO timestamp>
capture_path: solicitation/published.md

overall_score: <weighted mean>
overall_score_pre_cap: <weighted mean before any cap>
verdict: pass | warn | fail

dimensions:
  pdd_fidelity:        { score: <0-10>, weight: 0.30 }
  field_completeness:  { score: <0-10>, weight: 0.20 }
  deadline_sanity:     { score: <0-10>, weight: 0.08 }
  criteria_alignment:  { score: <0-10>, weight: 0.20 }
  respondability:      { score: <0-10>, weight: 0.22 }

hard_deduct_triggered: [ ... ]
auto_surfaced: [ ... ]
gate:
  threshold: 7.0
  disposition: approve | iterate | reject
```

Weights sum: 0.30 + 0.20 + 0.08 + 0.20 + 0.22 = 1.00.

## LLM-as-Judge calibration

Provisional. Once 3+ real solicitations have shipped:
- Build a ground-truth catalogue at
  `eval-calibration/known-issues.md § Solicitation create`.
- Target detection rate ≥ 80% on catalogued issues.
- Inter-run variance ≤ 0.5 across 3 same-model runs.
- Cross-model variance ≤ 1.0 for strong calibration.

See `skills/eval-calibration/SKILL.md` for the methodology.
