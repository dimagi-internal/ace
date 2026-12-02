---
name: pdd-to-app-journeys-eval
description: >
  Internal /ace:run step — Grade the PDD-derived app journeys.
user-invocable: false
disable-model-invocation: false
---

# PDD-to-App-Journeys Eval

Quality grader for the `pdd-to-app-journeys.md` artifact. This skill grades whether the journey set is *good*.

**Fitness axis (out-of-chain).** Six of the seven dimensions grade *fidelity* — does the journey set faithfully realize the PDD's declared surfaces? But the PDD is itself a thin, first-pass AI draft in the same authoring chain, so fidelity alone certifies nothing about whether the resulting app is deployable. The seventh dimension, **deployability_fitness** (25%), grades against an anchor *outside* the chain — "would a CommCare expert ship an app built from these journeys into the field?" — and is **exempt from any deferral carve-out**: it asks what a deployable instrument must demand (input validation, GPS accuracy observability, case write-back on follow-up, data-quality enforcement) even where the PDD was silent. PDD thinness is a *finding*, never a free pass. See `skills/_eval-template.md § The out-of-chain fitness requirement`.

There is **no companion QA skill** for this artifact — see `skills/_qa-decisions.md` for the rationale (downstream consumers `app-test-cases` and `app-ux-eval` are LLM-driven and grade content, not bold-label punctuation, so structural QA gates nothing real). See `skills/_eval-template.md` for the shared eval contract.

## Inputs

Pipeline-only: grades a run's app journeys against its PDD, which exists only in a run.

| Source | Artifact | Used for |
|---|---|---|
| Phase 2 producer (this phase) | `2-scenarios/pdd-to-app-journeys.md` | the journeys doc under judgment |
| Phase 1 producer | `1-design/idea-to-pdd.md` | the source PDD; archetype + FLW Requirements section for grading alignment |

## Products

- `2-scenarios/pdd-to-app-journeys-eval_verdict.yaml` — verdict YAML per `_eval-template.md § Verdict YAML contract`

## Process

1. **Use inputs already in context (preferred) or read from Drive.**
   When invoked from the `scenarios-and-acceptance` subagent (the common
   `/ace:run` path), the journeys artifact and PDD are already loaded
   by the parent's Step 2 / Step 0.5 — do NOT re-issue
   `drive_read_file`. See `agents/scenarios-and-acceptance.md` § Performance
   conventions. Only re-read when invoked standalone via
   `/ace:step pdd-to-app-journeys-eval <opp>/<run-id>`.

   Inputs (location for standalone reads):
   - `runs/<run-id>/2-scenarios/pdd-to-app-journeys.md` (artifact under judgment)
   - `runs/<run-id>/1-design/idea-to-pdd.md` (PDD; for archetype + FLW Requirements reference — pre-2026 PDDs may use the legacy "Target FLW" header name; treat both as equivalent)

2. **Halt on missing inputs.** If `pdd-to-app-journeys.md` is absent or empty, emit `verdict: incomplete` with `[INFO] producer artifact missing; eval skipped`. (No QA gate replaces this fast-path; the eval itself short-circuits when there's nothing to grade.)

3. **Grade across 7 dimensions.** Each 0–10. Overall = weighted mean.

4. **Write the verdict YAML** to `2-scenarios/pdd-to-app-journeys-eval_verdict.yaml`.

5. **Auto-surfaced concerns** per `_eval-template.md § Auto-surfaced severity rules`.

## LLM-as-Judge Rubric

This skill ships **provisional** until calibrated against ground truth. Initial anchors below; refine per `eval-calibration` methodology.

   | Dimension | Weight | Criteria |
   |---|---|---|
   | **Persona specificity** | 12% | Does the persona block describe a SPECIFIC FLW (named or archetypal) with concrete, gradable attributes (smartphone proficiency tier, daily volume, connectivity context, prior-research-experience baseline)? **Anchors:** named FLW with all attributes specific = **9.5**; specific attributes but generic role = **7.5**; generic "FLWs are smartphone-literate" = **5.0**; absent or template-placeholder content = **2.0**. When the source PDD is silent on persona attributes (e.g. smoke opps that don't specify proficiency tier or prior-research baseline), do NOT invent backstory to fill the gap — but DO record the silence as a finding (`[INFO]` at minimum, `[WARN]` if the gap would block downstream UX grading). PDD thinness is a finding, not an exemption: score against what a gradable journey set *needs*, and name what's missing. |
   | **Archetype alignment** | 10% | The journey set's category mix matches the declared archetype's expected branches (per skills/pdd-to-app-journeys/SKILL.md § Archetypes). **Anchors:** every expected category has a journey, no off-archetype journeys = **9.5**; one expected category missing = **7.0**; off-archetype journey present (e.g. eligibility-edge in a focus-group set) = **5.0**; majority of journeys mismatch archetype = **3.0**. When the PDD omits a domain surface (e.g. no eligibility criteria, no GPS/photo capture) and so a category is absent, that absence is a **finding**, not a free pass: surface it (`[INFO]`/`[WARN]`) as "PDD declared no <surface>; journey set therefore can't exercise <category>." Do not silently waive the category — the deployability_fitness dimension below grades whether that omission would block a shippable app. |
   | **Coverage completeness** | 12% | Within the archetype, are the journey set's edge cases comprehensive enough that `app-ux-eval` can grade real failure modes? **Anchors:** ≥2 distinct error-recovery edge cases per journey covering data-quality, eligibility, connectivity, and submission-confirmation paths = **9.0**; covers most failure modes but ≥1 obvious gap = **7.0**; happy paths only with thin edge cases = **5.0**; no recovery edge cases at all = **3.0**. If the PDD's declared surfaces are too thin to support a given failure-mode category, record that thinness as a finding rather than waiving it — the journey set is only as deployable as its weakest gap, and deployability_fitness will grade the gap on its own anchor. |
   | **Happy-path narrative voice** | 13% | Each Happy path narrative uses **user-outcome language** ("FLW confirms household by name and phone, completes screening, photographs the MTN card, and submits") not **field/form mechanics** ("tap next, fill household_id, click submit button"). **Anchors:** every narrative is user-outcome-grounded with concrete actions = **9.5**; mostly user-outcome with ≥1 mechanics-leaning narrative = **8.0**; mixed; mechanics dominate ≥1 narrative = **6.0**; field/form mechanics throughout = **3.5**; UI-callout descriptions ("the button on screen 3") = **2.0**. |
   | **Edge-case recoverability** | 13% | Each edge case is phrased as a **UX outcome the FLW experiences** with a clear recovery path, NOT a backend error code. **Anchors:** every edge case names the FLW outcome + the recovery action = **9.5**; mostly UX outcomes but ≥1 backend-error-flavored = **7.5**; mixed; ≥half are error-code-flavored ("returns 409 Conflict") = **5.0**; backend errors throughout = **3.0**. |
   | **Pass-criteria measurability** | 15% | Pass criteria are concrete enough that `app-ux-eval` (LLM-as-Judge over screenshots + transcripts) can grade them. **Anchors:** every criterion has a concrete measurement (time bound, error visibility, recoverability with no data loss) = **9.5**; most measurable but ≥1 vague ("works correctly") = **7.5**; multiple vague criteria = **5.0**; criteria are aspirational/un-gradable = **3.0**. |
   | **Deployability fitness** (out-of-chain) | 25% | **Anchor is OUTSIDE the AI authoring chain** — not the PDD. The question: *would a CommCare field expert ship an app built from this journey set into real data collection?* A deployable instrument demands things the journeys must drive even when the PDD never mentioned them. Check whether the journeys demand: (a) **input validation** — required-field enforcement, type/range constraints, implausible-value rejection (a date-of-birth in the future, a negative count); (b) **GPS accuracy OBSERVABILITY** — where the intervention is location-bound, journeys must demand more than "capture location": the accuracy reading visible to the FLW before the fix is accepted, a `gps_accuracy_m` value SUBMITTED on every visit and available to review, and normalized lat/lon. **Where the PDD's evidence model specifies an arrival/location radius or accuracy tolerance**, the journeys must ALSO demand the tolerance stated in the question hint and an on-screen accuracy advisory whose branches cover the whole range INCLUDING readings worse than the tolerance — the same condition `pdd-to-deliver-app-eval § Capture fitness` (a) grades the build on (ace#3562). **Where the PDD deliberately sets NO tolerance** (accuracy recorded for post-hoc review, never used to refuse), do NOT deduct for journeys that demand no tolerance and no tolerance-keyed advisory: the journey author could only supply one by inventing it (the no-inferred-backstory rule forbids that), and the Deliver build is never graded on it. There the anchor is met by accuracy visible + submitted + reviewable; record the missing tolerance as a PDD-level `[INFO]` finding (a `decisions.yaml` ask), not a journeys deduction. **Do NOT credit — and do NOT deduct for the absence of — a hard capture-gate that rejects low-accuracy fixes** (dimagi-internal/ace#1006, ace#1013): Nova rejects `validate` on `kind: geopoint` and Connect's verification-flags form no longer carries `gps` / `gps_radius_meters`, so `idea-to-pdd § Step 4a` FORBIDS the PDD from asserting it and `pdd-to-deliver-app-eval § Capture fitness` refuses to grade it. A journey set that demands an advisory rather than a block scores at the TOP of the anchor, not below it. (An in-form gate via an adjacent constrained question is ACE **policy**-closed, not platform-closed — see `skills/_app-component-library.md § Mechanisms a PDD must not assert` Table A — so do not write that it is impossible either;) (c) **case write-back on follow-up** — multi-visit / longitudinal archetypes must update the existing case, not silently create duplicates; (d) **data-quality enforcement** — photo legibility, duplicate-household detection, consistency checks across fields. Two symmetrical cautions, both checked for ace#1619. Connect's retired `duplicate` **verification flag** (ace#1013) is one surface among several, so its absence does NOT by itself make duplicate handling unbuildable — that inference was made and refuted. But do not swing the other way either: this rubric does not assert which duplicate mechanism is available for the archetype in hand. Apply the Table-A/Table-B check below to (d) exactly as anchor (b) applies it, and where the journeys state, WITH A REASON, that no duplicate control exists on the surfaces this design can reach, surface that as a residual (`[INFO]`) rather than deducting. **This dimension is EXEMPT from any deferral carve-out:** a PDD silence on validation/GPS/write-back is exactly the gap to surface, not a reason to skip the check. **Anchors:** journeys demand all relevant deployability behaviors a field expert would require, with concrete recovery paths = **9.0–10**; demands most but ≥1 material gap (e.g. captures GPS but never surfaces the accuracy reading to the FLW, or never submits it) = **6.0–7.0**; happy-path-only journeys that move data through screens but demand no validation, no write-back, no quality enforcement = **≤3.0**; thin happy path with the PDD silent and the journeys inheriting that silence wholesale = **≤3.0**. **Before deducting on ANY of (a)–(d), check the behaviour you are about to require against `skills/_app-component-library.md` § Mechanisms a PDD must not assert.** A **Table A** mechanism is closed at the platform surface, so its absence is not a gap: demanding it is the ace#1238 guard-predicts-a-rejection failure inverted — a rubric grading against something no build can produce, on every opportunity, unrecoverably by writing better journeys. A **Table B** mechanism is buildable but outside ACE's toolchain this cycle: name it as a residual (`[INFO]`), do not deduct, and do not call it impossible. This check is stated once for all four sub-anchors on purpose — ace#1619 reached anchor (b) and the same drift can arrive at any of them. **Hard gate:** if the journey set describes only a thin happy path with none of (a)–(d), score ≤3 and the suite verdict is `fail` regardless of the other six dimensions. A faithful build of a thin skeleton is undeployable — that is the failure this axis exists to catch. |

   **Deduction rules:**
   - Any single dimension ≤3 → suite verdict `fail`.
   - **Deployability hard gate:** `deployability_fitness ≤3` → suite verdict `fail`, even if every fidelity dimension scores ≥9. This is the out-of-chain teeth: a faithful-but-thin journey set must not pass. Surface a `BLOCKER`.
   - **Inflation guard:** a high weighted mean driven entirely by the six fidelity dimensions while `deployability_fitness` is the lowest score is the canonical ITN failure shape — surface a `WARN` noting "fidelity-high / fitness-low; verify the journey set is deployable, not merely faithful to a thin PDD." If overall ≤6 with 0 dimension flagged ≤3, that's a calibration signal that the rubric isn't discriminating; surface `[INFO]`.
   - Pre-cap and post-cap reporting per the standard contract.

## Verdict YAML

   ```yaml
   skill: pdd-to-app-journeys-eval
   target: <opp-name>
   ran_at: <ISO>
   capture_path: 2-scenarios/pdd-to-app-journeys.md

   overall_score: 0.0-10.0
   overall_score_pre_cap: 0.0-10.0
   verdict: pass | warn | fail | incomplete

   dimensions:
     persona_specificity:           { weight: 0.12 }
     archetype_alignment:           { weight: 0.10 }
     coverage_completeness:         { weight: 0.12 }
     happy_path_narrative_voice:    { weight: 0.13 }
     edge_case_recoverability:      { weight: 0.13 }
     pass_criteria_measurability:   { weight: 0.15 }
     deployability_fitness:         { weight: 0.25 }   # out-of-chain; hard-gate ≤3 → fail

   auto_surfaced:
     - severity: BLOCKER | WARN | INFO
       message: "..."
   ```

## Calibration target

- **Detection rate:** ≥ 80% of catalogued journeys-doc issues from `eval-calibration/known-issues.md § journeys` (when populated).
- **Inter-run variance:** ≤ 0.5 across 3 same-model runs.
- **Cross-model variance:** ≤ 1.0 for strong calibration.

Ships **provisional**; promote to strongly-calibrated after first cross-opp validation.

## MCP Tools Used

- Google Drive: `drive_read_file`, `drive_create_file`

## Mode Behavior

- **Auto:** Grade, write verdict, return overall + disposition.
- **Review:** Pause for human inspection of the verdict before propagating.

## Dry-Run Behavior

When `--dry-run`: read inputs and write verdict normally (verdict is an internal artifact, not external comm).
