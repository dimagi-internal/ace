---
name: pdd-to-deliver-app-eval
description: >
  Internal /ace:run step — Grade the Nova-built Deliver app against its PDD.
user-invocable: false
disable-model-invocation: false
---

# PDD-to-Deliver-App Eval

**Worker role (multi-role runs):** when the dispatch carries a `worker_role: {key, label}` block, scope this run to that role's apps and its part of the PDD, and read and write every `3-commcare/` (or `4-connect/`) file at the same name under `3-commcare/roles/<key>/` (`4-connect/roles/<key>/`). No block = a single-role run, unchanged. Contract: [`skills/_worker-roles.md`](../_worker-roles.md).

The Deliver app is the most testable artifact ACE produces. This skill
grades it on **two axes**: (1) does the build match the PDD's stated
structure (count, order, conditional logic, gate, Connectify wiring) —
*conformance*; and (2) **is the build a deployable data-capture
instrument** — *fitness* — graded against an expert "would a CommCare
specialist ship this?" bar that is **decoupled from the PDD**.

The second axis is load-bearing and dominates the weight (55%). It
exists because conformance alone is the ITN failure mode: a faithful
build of a thin PDD (no input validation, plain geopoint instead of
accuracy-gated GPS, a follow-up form that writes nothing back to the
case, English-only when the PDD named French) matched its skeleton and
scored 9.6 — while being materially undeployable next to a human
expert's hand-finished build. See `skills/_eval-template.md § The
out-of-chain fitness requirement` and
`docs/superpowers/specs/2026-05-29-eval-fitness-gap.md`.

Sibling rubric to `pdd-to-learn-app-eval`. See `skills/_eval-template.md`
for shared contracts (verdict shape, severity rules, stock blocks)
and `skills/eval-calibration/SKILL.md` for calibration methodology.

## Inputs

Pipeline-only: grades a run's Nova-built Deliver app against its PDD, which exists only in a run.

| Source | Artifact | Used for |
|---|---|---|
| Phase 1 | `1-design/idea-to-pdd.md` | source PDD; archetype + Deliver App Specification + delivery unit drive expectation |
| Phase 3 | `3-commcare/pdd-to-deliver-app_summary.md` | Deliver-app structure summary (`nova_app_id`, forms, fields), its frontmatter check blocks, and its `## Build notes` (the build's non-decision check records) |
| Run root | `runs/<run-id>/decisions.yaml` — live rows (no `superseded_by`) with `phase: 3-commcare`, `skill: pdd-to-deliver-app` | the build's disclosures: every latitude taken, ambiguity hit, stated exemption and named gap. Wherever a criterion below asks whether the build "disclosed", "recorded" or "justified" something, a decision row or a `## Build notes` entry satisfies it; neither → it was not disclosed |
| Nova MCP (optional) | `get_app({app_id: <nova_app_id>})` | authoritative field-by-field blueprint (recommended) |
| Run root (conditional) | `runs/<run-id>/inputs-manifest.yaml` + the `file_id` it names | the published source file for a `[FIXED]` instrument, graded by § 5b `fixed_instrument_fidelity` (ace#1527). Read only when the PDD marks an instrument `[FIXED]`. |

## Products

- `3-commcare/pdd-to-deliver-app-eval_verdict.yaml` — verdict YAML per `_eval-template.md § Verdict YAML contract`

## Process

1. **Read inputs from GDrive** (paths in `## Inputs` above).

2. **Detect HITL-pending stub.** If the deliver app summary contains
   any of:
   - `nova_app_id: null`, `nova_app_id: TBD`, or no `nova_app_id` at all
   - explicit status text marking the build as HITL-pending
     (e.g. "actual app JSON/CCZ not yet produced", "awaiting human
     completion", "HITL-pending", "stub-only")
   - the summary lists *only* placeholders/section names with no
     field-level structure (the "skeleton" shape Phase 3 emits before
     Nova finishes a build)

   then emit `verdict: incomplete` immediately with `[INFO] HITL-stub
   summary; no built app to grade against PDD spec`. Do NOT score zero
   or warn — like degraded mode in `connect-program-setup-eval`, this
   is a structural gap in the upstream environment, not a quality
   defect. Once Nova produces a real `nova_app_id` and field-level
   structure, the rubric becomes gradable. Surfaced 0.9.11 cross-opp
   validation: trying to grade a HITL-pending summary makes 2 of 5
   dimensions ungradable (field-order, conditional-logic) and inflates
   the others toward "looks fine" because there's nothing concrete to
   discriminate against.

3. **Extract the PDD's Deliver spec.** Parse the `## Deliver App
   Specification` section (or equivalent for `multi-stage`). Build a
   structured expectation:
   - Total field count (sum across all sections).
   - Section list with question count per section.
   - Question order (the LLO-spec'd numbering).
   - Required-yes consent gate location (which question, what semantics).
   - Conditional-display rules (e.g. "only shown if Q11 = yes").
   - Connectify Deliver Unit name and Entity ID composite formula.
   - Operational caps that should appear in form intro copy.

4. **Extract the built app's actual structure** from the Nova
   blueprint (or app summary). Build the matching structured snapshot.

5. **Grade across 10 dimensions** — 5 conformance (45%) + 5 fitness
   (55%). Each dimension is 0–10. Overall score is the weighted mean.

   **The fitness dimensions are graded against an external expert
   "would a CommCare data-capture specialist ship this instrument?"
   bar — NOT against the PDD.** If the PDD was silent on something a
   deployable instrument needs, that silence is a *finding against the
   build*, never an exemption (per `_eval-template.md` contract rule 3).
   Read the live Nova blueprint (`get_app`) for these — `validate`/
   `constraint` expressions, capture type (bare geopoint vs the
   `gps-accuracy-capture` observability contract),
   choice-list vs free-text, `case_property` writes on update forms, and
   itext/translation entries are all visible there.

   *Conformance axis (45% — does it match the PDD skeleton):*

   | Dimension | Weight | Criteria |
   |---|---|---|
   | **Field-count match** | 7% | Total field count matches the PDD's spec. **Split rule (0.9.1):** one PDD field implemented as parent + relevance-conditional child = one half-deviation (-0.5). **Sub-question rule:** a separate `_other` field for spec'd "free-text other" = zero deviation. ±1 net = 0.5 off; ±2+ = 2 off. |
   | **Question-order match** | 6% | Per-section order matches LLO numbering. 1-point deduction per out-of-order question, dimension floor 5.0. |
   | **Gate semantics match** | 14% | Required-yes consent gate present, in correct form-flow position, with correct branch behavior ("if no → refusal-reason + submit"). Missing gate ≤3. Wrong branch ≤4. |
   | **Conditional logic match** | 8% | Relevance/display-conditional fields ONLY (e.g. "Q12 shown iff Q11=yes"). Missing relevance condition = 2-point deduction; inverted = ≤3. **ADDED relevance on a stated requirement (ace#1326).** A field that is `required` in the build AND `required` in the PDD, but carries a `relevant` the PDD did not specify, is either the correct consent resolution or an undisclosed narrowing of a stated requirement — and until this row existed it was neither scored nor surfaced. **Do not eyeball it — run `checkConsentBranchCompleteness` from `lib/consent-branch.ts`** over the blueprint plus the PDD field specs plus the build's disclosed list (the fields its decision rows name) (the same helper the build calls per `_app-component-library.md § consent-script-floor`, so build-emit and eval-grade cannot drift). **Pass the field TREE exactly as `get_form` returns it — containers keeping their `children`, each node carrying only its own `relevant` — and do NOT pre-flatten to per-field `relevant` strings (ace#2415).** The helper resolves effective relevance (own ∧ every enclosing group's) plus one hop of hidden-calculate indirection itself; a pre-flattened read cannot see a gate that sits on the group, which is where Nova almost always puts it, and reports every question inside a correctly gated group as `ungated-required-after-consent` — 14 false findings on `poverty-graduation/20260915-1518`'s correct build, every one of them hard-gating this dimension. Grade its findings: `disclosed-consent-gate` → no deduction, surface a `[WARN]` naming the metric-denominator consequence; `undisclosed-consent-gate` → 1-point deduction (the build is right, the record is wrong); `undisclosed-narrowing` → 2-point deduction; `ungated-required-after-consent` → **hard-gate ≤3** — a household that withdraws cannot close the form without an answer it has no way to give, so what lands is invented data in the fields the primary metric is computed from. **An ATTESTATION is not a consent gate (ace#2647).** When the consent field cannot be answered "no" — every submittable option is affirmative, or a `validate` such as `. = 'yes'` pins it — "gate it on the consent field" gates nothing, so the helper does NOT report `ungated-required-after-consent` and does NOT prescribe that gate. Pass the decision-row id that owns the decline path (who may refuse, and what the form records then — a `photo-declined-path`-shaped row) as `declinePathDecision`, and grade: `attestation-decline-path-deferred` → no deduction, `[WARN]` naming the row; `attestation-decline-path-unrouted` → 1-point deduction (the design, not the build, owes the answer) — never the ≤3 hard-gate. A consent whose "no" IS submittable keeps the hard-gate whatever `declinePathDecision` says. Live: `spark-facilitator/20261004-1706`, `photo_statement_read` (options yes / "Not yet", `validate: . = 'yes'`). (Capture-quality validation expressions are graded under `data_quality_validation`, not here.) |
   | **Connectify wiring** | 10% | (a) Deliver Unit name exact match; (b) Entity ID composite matches PDD formula (or sensible — market_name + GPS hash for atomic-visit). **(b) YIELDS TO (b2) — ace#1434.** When the PDD pins an identity-only grain AND a non-payable branch exists, the two are in direct conflict: (b2) mandates a third key component and (b) mandates exactly two. The **discriminator wins**, so a build shipping the payability-scoped key and disclosing it as a named deviation takes **NO deduction under (b)** — it is doing what (b2) requires. Deduct under (b) only when the build deviates from the pinned grain for some OTHER reason, or deviates without disclosing. Do not grade this by judgement: `resolveEntityIdGrain()` in `lib/entity-id-precedence.ts` returns the one required shape, and the same opportunity resolved this two different ways on two consecutive runs before it existed; **(b2) PAYABILITY (ace#969): when the PDD marks a subset of submissions to this form non-payable (a did-not-happen branch, a screening-only visit, a committee-vs-community meeting type), the `entity_id` calculate MUST reference the payability discriminator. An identity-only key on such a form lets a non-payable submission mint the key first, so the real payable visit dedups against it and the worker cannot be paid for work they did. Hard-gate the dimension ≤3 if the non-payable branch exists and is neither keyed nor recorded in a decision row. **Read `entity_name` too (ace#1958):** the key and the display name are graded as a PAIR. `entity_id` is Connect's dedup grain; `entity_name` is what the worker reads on their completed-work / invoice view, so a build that scopes the key and leaves the label unable to distinguish the same branches ships two byte-identical rows on one worker-day — one approved, one rejected by the Phase-4 predicate — with nothing on either saying which encounter it was. Deduct 1 point and raise a `[WARN]` when a payability-scoped `entity_id` ships alongside an `entity_name` that cannot distinguish the non-payable branch and no decision row discloses it (`_app-component-library § payability-scoped-key` REQUIRED WITH THE KEY). Grade the DISTINCTION, never the string: the display format is the author's call and is not a deduction on its own. **The key's benefit is CONTINGENT (ace#1434):** it stops a non-payable submission consuming the payable slot, but it also mints `<identity> - no` as its own countable entity, so the worker is paid correctly only if Phase 4 applies a verification rule rejecting that predicate. If the build ships a payability-scoped key, the residual list MUST name the required Phase-4 predicate; a PDD naming a predicate no Phase 4 step applies is a 1-point deduction and an `[INFO]`, because without it the daily cap decides and a worker whose first follow-up was a refusal can still be blocked — the #969 failure one layer down.** (c) required-for-credit fields (photo + GPS + consent) wired with relevant `validate` rules. |

   *Fitness axis (55% — is it a deployable instrument, graded vs expert bar):*

   | Dimension | Weight | Criteria |
   |---|---|---|
   | **Capture fitness** | 14% | Does the instrument capture *reliable, structured* data? Check, independent of the PDD: (a) **GPS** — where the PDD's evidence model specifies an arrival/location radius or accuracy tolerance, the build must ship the `gps-accuracy-capture` **observability** contract: the tolerance stated in the question hint, a `gps_accuracy_m` calculate SUBMITTED on every visit, normalized lat/lon outputs, and a live accuracy advisory whose relevance branches cover the whole range INCLUDING an above-tolerance branch. A plain `geopoint` with only a text hint does **not** satisfy a stated tolerance. **Do NOT credit — and do NOT deduct for the absence of — a hard capture-gate that rejects low-accuracy fixes: it is unbuildable on both surfaces** (Nova rejects `validate` on `kind: geopoint`; Connect's verification-flags form no longer carries `gps` / `gps_radius_meters` — dimagi-internal/ace#1006, ace#1013). Grading a build down for lacking it, or up for claiming it, is rubric noise. An accuracy advisory that fires only inside a band BELOW the tolerance (silent on the worst readings — the ace#1006 blind spot) is a 2-point deduction; (b) **structured choices** — answers with an enumerable option set (who-sleeps-under-net, net-condition, risk groups) use single/multi-select, not free `text`; (c) **`other → specify`** — every "Other" option has a conditional free-text follow-up; (d) **bucketed numerics** where field-reliable (net age as `<1 / 1–2 / 3–4 / 5+ / don't know` rather than a raw int); (e) **group attendance** — where a form opened on a group-like case records which of its existing child cases took part, the build ships ONE case-sourced checklist per `_app-component-library § case-choice-attendance` (`voidcraft-labs/commcare-nova#728`, available since 2026-10-08). A yes/no question per member in a roster repeat is a 1-point deduction, unless the build summary records that `scripts/probe-nova-case-choices.ts` regressed (exit 2/3), which is the only legitimate reason for that fallback. A per-member update repeat driven by the checklist answer (`count-selected` / `selected-at`) is a 2-point deduction, because a member unticked after Back is still updated on submit. **Hard-gate:** PDD specifies a GPS radius/tolerance AND the build ships a plain geopoint with no submitted `gps_accuracy_m` and no accuracy advisory → dimension **≤3**. (The gate is on the *observability* contract, not on enforcement — see (a).) ≥2 enumerable answers left as free-text → ≤4. |
   | **Data-quality validation** | 13% | Does the instrument *enforce* data quality? Graded vs what a deployable form should constrain, NOT vs the PDD: numeric bounds on counts (`household_size 1–30`), cross-field checks (`under_5 ≤ household_size`), **two-sided bounds on every date field**, phone-format regex where a phone field exists, char limits on free text, required `validate` on every credit-bearing field. **Dates are graded like counts, not like the PDD (ace#1788).** A date bounded on only ONE side is an unbounded field, and the PDD specifying only one side is not a defence — this is a fitness dimension. Check each date field for a bound on BOTH sides: an upper (typically `. <= today()` for a past event) and a plausible bound on the open side derived from the programme's own window (enrolment period, visit cadence, recall horizon) and disclosed in a decision row. Do NOT require a specific window — the floor is programme-specific; require that one exists and is justified. **Escalation:** where a downstream programme rule does arithmetic on the field (a minimum gap between visits, an age computation, an eligibility window), a one-sided bound is a **2-point deduction**, not 1.5, and carries a `[WARN]` naming the rule it defeats — the failure is not merely bad data but a check that reports green on it. Live anchor: `bednet-check-2-visit/20260828-0629`, `bednet_given_date` with `. <= today()` and no lower bound, on a programme whose R7 requires ≥3 days between registration and follow-up; a registration typed `2025-08-14` instead of `2026-08-14` satisfies the field constraint AND the gap check. That build scored 8.5 on this dimension. **Hard-gate:** a data-capture instrument with near-zero validation (only a consent check + one range) → dimension **≤3**. Each whole class of missing constraint that a deployable build needs (counts unbounded, phone unformatted, free-text uncapped, dates one-sided) = 1.5-point deduction. |
   | **Case persistence** | 12% | Do follow-up / case-update forms **write back the observations they capture**? A case-update form that captures new observations (retention, change, V2 readings) but writes **zero** case properties defeats its own purpose. **Hard-gate:** a case-update form that captures new user-facing observations and writes 0 case properties → dimension **≤2** (this is the exact ITN Visit-2 defect). **N/A rule:** single-form atomic-visit with no follow-up form has nothing to persist — score this dimension `null` and redistribute its weight proportionally across the other fitness dims (do NOT score it 10 — absence of the form isn't a win). |
   | **Field answerability (walkability)** | 8% | **Can a real user walk this form front-to-back in the real-world sequence, answering each question at the moment it is asked and fixing every error where it appears?** Graded by mentally walking the form in order as the FLW lives it — NOT by checking it against the PDD (the PDD usually leaves flow to ACE, which is why this is a fitness dimension). Two independent checks, each with its own hard-gate: **(a) Observable-before-derived** — no required, user-facing question may ask for a value that is a function of answers ordered AFTER it. The tell is an outcome / disposition / status field near the top of the form with downstream questions relevance-gated on it. **Hard-gate:** a user-facing outcome question precedes its own inputs → dimension **≤3** (ace#979: `visit_outcome` was question 1, with 20+ fields gated on it). **(b) Constraint locality** — every `constraint` / `validate` must be satisfiable on the screen where it fires, referencing only `.` or same-repeat siblings, with a `validate_msg` naming an action available on THAT screen. **Hard-gate:** any constraint references a node the user cannot edit from that screen → dimension **≤3** (ace#980: a 50m GPS-accuracy rule whose message said "recapture the location" sat on a later yes/no confirmation; a roster-minimum rule sat on an unrelated zone question). **(c) Relevance reachability** — a `relevant` clause must be decidable by the time the form walks past the field it gates. A relevance referencing a field answered LATER means the field is skipped and, if a later branch ends the form, never revisited. **Hard-gate:** a field whose relevance references ONLY later answers can never display → dimension **≤3** (ace#996: `outcome_note` submitted empty on exactly the two outcomes it existed to capture). A partially-decidable relevance is a 1-point deduction. **(d) Screen composition** — a `group` is a CommCare field-list, so every question inside it shares ONE scrollable screen. **This is NOT a one-question-per-screen criterion and must never be graded as one** (operator ruling, 2026-08-13: multiple questions per screen is good design when they belong together). Grade the two things that are actually defects: a screen carrying more answerable questions than a worker can hold in view, and a `repeat` nested inside a group (which does not render as its own repeat flow). **Do not eyeball the counts — run `checkScreenShape` from `lib/screen-shape.ts` over the blueprint** (same helper the build calls at `pdd-to-deliver-app § Step 4g`, so build-emit and eval-grade cannot drift). **Hard-gate:** any `severity: 'violation'` finding → dimension **≤3**. Each `severity: 'warn'` that the summary's `## Build notes` does NOT justify is a 1-point deduction; a warn `## Build notes` justifies as one coherent set is no deduction. Cross-check against `app-release-qa`'s mechanical bind report when a released CCZ exists — that check is authoritative for (b) and (c); disagreeing with it means re-reading, not overriding. **(e) Cross-question satisfiability** — two REQUIRED questions on the same walk path that capture the same real-world value must not carry constraints a worker cannot satisfy together. Identifying the pair is your call (it is semantic); what the pair IMPLIES is arithmetic — **run `checkPairSatisfiable` from `lib/constraint-satisfiability.ts`**, do not eyeball the intervals. `satisfiable: false` (empty intersection) → **hard-gate ≤3**. `narrowed: true` with a non-empty intersection → **1-point deduction**: the worker can answer the first question with a date the form ACCEPTED and then be blocked on the second. `'unknown'` (a constraint the parser could not read) is judged by hand and must not be recorded as a pass. Live: spark-facilitator/20260728-1338 asked the next-meeting date twice — `. >= today()` then `. > today() and . <= today() + 30` — so rescheduling for TODAY was a dead end, on exactly the branch the PDD required to be reachable without friction. All of (a)/(b)/(c) passed on that form (ace#1015). |
   | **Language conformance** | 8% | **HARD-FAIL dimension — RE-INVERTED 2026-08-17 (PR #1463, superseding ace#968/#1391). Read the criteria, not your memory: this dimension has flipped TWICE in four days.** Until 2026-08-14 complete inline coverage was full credit; from 2026-08-14 English-only was full credit; from **2026-08-17** Nova ships a real per-language channel and ACE builds it, so a *real translation layer* is full credit and English-only is a miss. Applies only when the PDD names a working language other than English; otherwise `null` + redistribute. **English is always the source language and the review surface** (standing decision, Jon, 2026-08-17 — see `_app-component-library.md § app-language-layer`). Grade against `get_languages` + `get_translatable_content` on the built app, plus the summary's `## Build notes` (the language-layer coverage counts): (a) **English source complete AND the working language present as a real target with authored translations, `out-of-date` = 0**, English still `sourceLanguage` → full credit, with an `[INFO]` recording the coverage counts; (b) **language added but thinly authored** — a substantial share of units still `origin: copied` (an English copy wearing the language's name) → **5** + `[WARN]` naming the roles left untranslated; **(b1) language added and NOTHING authored** — every unit `origin: copied`, 0 ready in the target → **≤3 → suite `fail`**, NOT a 5: an app that offers a language and serves English under its name is a false affordance, strictly worse than English-only, because the worker cannot tell it from a real translation. This is the exact signature of ace#1556 (`spark-facilitator/20260820-0817`: 207 copied, 0 ready, both targets) and it scored as merely thin under the pre-2026-08-23 anchors; (c) **no language layer at all** when the PDD names a working language → **≤3 → suite `fail`**; (d) **`out-of-date` > 0 at hand-off** → **≤3 → suite `fail`** — the English moved after translation and those strings silently fell back to English, which is the exact failure the translate-LAST rule exists to prevent; (e) **English is no longer the source language, or was removed/relabelled away** → **≤3 → suite `fail`**; (f) **systematic inline stacking** (labels carrying `English / <LANGUAGE>: …`, the pre-2026-08-14 pattern) or a **language-selector question** → **≤3 → suite `fail`** — a real channel exists now, so faking one is strictly worse than it was. **Review state is NOT a deduction.** ACE-authored translations are `origin: ai` / `review: needs-review` by construction and Nova serves them live; `needs-review` is an audit trail, not a defect, and it is cleared by the same human review the English copy gets — do not treat it as a special gate. **Quality note, not a deduction:** since the English is both the translation source and the fallback for every stale unit, surface a `[WARN]` where stems or labels are long, idiomatic or clause-heavy. |

   **Deduction rules:**
   - Any single dimension ≤3 → suite verdict `fail`, regardless of
     overall mean. (This now bites the fitness hard-gates: a build that
     conforms perfectly but has a plain-geopoint GPS against a stated
     radius, near-zero validation, a write-nothing V2, or missing
     required translations **fails** — it can no longer launder to 9.6.)
   - **`null` dimensions** (case_persistence / language_conformance when
     N/A) are excluded from the weighted mean and their weight is
     redistributed proportionally across the scored dimensions.
   - **Inflation guard (0.9.1, mirrors `ocs-chatbot-eval`):** if the
     rubric surfaces ≥2 `[WARN]`-tier `auto_surfaced` entries, overall
     is capped at **8.5**.

   **Terminal verdict bands — an ORDERED cascade, first match wins
   (ace#1568).** Evaluate top to bottom and STOP at the first rule that
   fires. The order is load-bearing: it is what makes the bands both
   exhaustive (every reachable score vector lands somewhere) and
   unambiguous (a vector matching two rules takes the more severe one).

   1. Any scored dimension ≤3, **or** any § 5b hard-gate `[BLOCKER]` →
      suite verdict `fail`.
   2. Any scored dimension **< 7**, **or** overall < 7.5 → suite verdict
      `warn`.
   3. Otherwise — every scored dimension ≥ 7 **and** overall ≥ 7.5 →
      suite verdict `pass`.

   Rule 2 is the catch-all, not a special case. **Do not** read it as
   "2+ dimensions in 4–6" (its pre-ace#1568 wording), and do not narrow
   it back to a 4–6 *range* — scores here are fractional (every anchor is
   stated at the half-point), so a range trigger leaves 3 < s < 4 and
   6 < s < 7 homeless in exactly the same way. Under the old
   three-independent-tests reading a build with **exactly one** dimension
   in 4–6 matched no rule at all, and neither did one with every
   dimension ≥ 7 but an overall under 7.5 — so the judge had to legislate
   at grade time and two runs with identical scores could disagree. Live
   case: `spark-facilitator/20260820-0817`, `language_conformance` **5.0**
   with every other dimension ≥ 8.0, overall 8.58 → capped 8.5. Every
   outcome the old wording produced is preserved — 2+ dimensions in 4–6
   still lands on rule 2 — and the `fail` trigger is untouched at ≤3, so a
   dimension at 3.5 warns rather than failing.

   `incomplete` and `partial` are **gradability** states, resolved BEFORE
   this cascade (Step 2's HITL-stub early return; a live probe that failed
   at grading time), not bands within it. *Enforced:*
   `test/lib/eval-verdict-bands.test.ts` enumerates the score space and
   asserts totality + severity ordering; the cascade is encoded as data in
   `lib/eval-verdict-bands.ts`.

5b. **Standing-instruction hard-gates (binary, non-weighted).** Pass/fail
   conformance checks on the standing app-build instructions (see
   `skills/_app-component-library.md`). NOT weighted dimensions — they never
   enter the weighted mean — but a violation surfaces `[BLOCKER]` and forces
   suite verdict `fail`, exactly like a dimension ≤3. Both are readable
   straight from the Nova blueprint (confirmed applied by the 2026-06-25 build).

   **Run the deterministic lint FIRST and take these gates from it — do not
   re-derive them by reading.** One call:
   `node "$ACE_ROOT/node_modules/tsx/dist/cli.mjs" "$ACE_ROOT/scripts/nova-app-lint.ts" --app <nova_app_id> --type deliver`

   **Read the Phase 3 snapshot, not Nova (ace#3132).** When the dispatch
   passes `nova_snapshot`, first run
   `node "$ACE_ROOT/node_modules/tsx/dist/cli.mjs" "$ACE_ROOT/scripts/nova-app-snapshot.ts" --snapshot <nova_snapshot> --app <nova_app_id> --check`.
   On exit 0 (`FRESH`), lint with `--from-bundle <nova_snapshot>` in place of
   `--app`, and take every blueprint read in this rubric from the snapshot:
   `scripts/nova-app-snapshot.ts --snapshot <nova_snapshot> --outline` for
   the uuid map (in place of `get_app`), `--form <formUuid>` for each form (in
   place of `get_form`; the response is byte-for-byte what `get_form`
   returned). This eval writes nothing to Nova, so nothing it reads needs to
   be live. On any other exit, or with no `nova_snapshot`, read live as below.
   (`$ACE_ROOT` resolved as in `agents/commcare-setup.md § Step 1.4`). Every
   lint `[BLOCKER]` is a § 5b `[BLOCKER]` here, quoted with its rule and
   location; exit 3 (a rule could not run) makes this eval `incomplete`,
   never `pass`. Phase 3 does not dispatch this eval until the lint exits 0,
   so on the normal path these gates arrive already clean. The rules moved
   into code because as rubric prose they were applied when the judge
   remembered them and cost a full eval pass each time (smallholder-seasonal
   /20261015-1402: three passes, ~42 min, for one banned word in 7 lookup
   rows).

   - **`naming_convention`** — the app's display name MUST contain the words
     "Deliver app". Lint rule `app-name`. Absent → `[BLOCKER]` → `fail`.
   - **`terminology`** — the words "section" and "module" MUST NOT appear in
     any USER-FACING string: form names, module/menu names, question labels,
     hints, help, validation messages, inline choice labels, case-list headers
     and labels, and the displayed column of every BOUND lookup table
     (ace#2976). Lint rule `terminology`; `{{…}}` references and API keys
     (uuids, "Module 0") are not displayed text and are ignored there.
     Any user-facing occurrence → `[BLOCKER]` → `fail`.
   - The lint's `lookup-binds`, `case-list-label-fidelity`,
     `casedb-prefill` and `registration-open-case` blockers are build defects too — quote them under the
     dimension they hit (`capture_fitness` / `case_persistence` / `connectify_wiring`) rather than
     re-checking them.

   **Addressing note (ace#1132).** Nova is uuid-addressed since 2026-07-31 —
   no tool accepts `moduleIndex` / `formIndex` / `fieldId`. Get the uuids
   from the summary's `nova_uuids:` frontmatter block if the build wrote one,
   otherwise from ONE `get_app({app_id})` (its blueprint prints `[uuid …]` on
   every module, form, and field); `search_blueprint({query, app_id})`
   resolves a single semantic name. Resolve once at the top of the run and
   reuse the map for every `get_form` read below.
   - **`consent_floor`** (added 2026-07-27, ace#983; trigger + search widened
     2026-07-31, ace#1137) — **grade this whenever the PDD describes consent
     being sought from the people whose data, photographs, or recordings are
     captured — WHETHER OR NOT the PDD declares a consent FIELD.** The trigger
     is the build-side one in `_app-component-library.md §
     consent-script-floor`, verbatim, and it fires on ANY of: a consent gate /
     consent field in the Deliver App Specification; a **read-aloud, verbatim,
     spoken, or announced** consent of any kind, even when the only place it
     lives is a `label` or a Learn-app lesson; a photograph, audio, or video
     capture of identifiable people; a survey that feeds an eligibility,
     targeting, or enrolment decision. Build-emit and eval-grade are
     deliberately symmetric in that library — if the component fires on the
     build side, this dimension MUST fire here.

     **Find the script wherever it lives — do not look only at a consent
     field's hint.** Scan every form's fields via `get_form` and take the
     consent script to be whichever of these carries the consent language:
     a consent field's `hint`, a consent field's `label`, a read-aloud
     `label` node (the `photo_consent_script` shape), an
     `embedded-bc-script` passage that contains a consent ask, or a
     consent passage in the Learn app. A verbatim read-aloud passage that
     seeks consent is a consent script first and a read-aloud script
     second — grade it here even when the build emitted it as
     `embedded-bc-script`.

     The script MUST contain all six floor elements per
     `_app-component-library.md § consent-script-floor`: (a) purpose ·
     (b) voluntary · (c) may stop · (d) **confidential** ·
     (e) **where the data goes / who sees it** · (f) **whether
     participation guarantees a benefit**. Check each element by name. Any
     missing element → `[BLOCKER]` → `fail`.

     **Elements (d), (e) and (f) are the ones builds actually omit** —
     (e)/(f) in ace#983, (d)/(e) in ace#1137. Do not assume a
     fluent-sounding paragraph covers them. Element (e) must name any
     automated / AI verification layer and any human audit sample, not just
     the implementing organization; element (f) is mandatory whenever the
     PDD says eligibility, targeting, or enrolment is determined
     downstream.

     **When the trigger fires but the PDD declares no consent field,
     ALSO assert the attestation is recorded in a field** — an unrecorded
     consent is unauditable, and the payment record is the only place it
     can be evidenced. Script present at full floor but no attestation
     field → `[BLOCKER]` → `fail`.

     Reproducer for the narrow-trigger miss this widening closes:
     `spark-facilitator/20260731-0656` (Deliver app
     `657a4bb7-fb2f-4a10-af43-8414707b2c43`, field `photo_consent_script`)
     shipped the programme's only consent language as a read-aloud script
     scoring **4/6** — `confidential` and `where the data goes / who sees
     it` both absent, on a programme whose photos go to an AI verification
     layer plus a 10% human audit sample. The PDD declared no consent-gate
     *field*, so the old wording (*"when the PDD requires recorded
     consent"* / *"read the consent field's hint"*) did not fire and the
     build passed the gate **by not being checked**.
   - **`threshold_coherence`** (added 2026-07-27, ace#984) — when the PDD fixes
     ≥2 numbers constraining the same physical quantity, the pair MUST be
     coherent OR the conflict MUST be surfaced (a decision row, or the check in
     the summary's `## Build notes`). Check at
     minimum: dedup radius vs accepted GPS accuracy tolerance (read the
     tolerance from the geopoint's hint + the `gps_accuracy_m` advisory
     branches — NOT from a `constraint`, which Nova cannot emit on a geopoint,
     ace#1006); duration floor vs realistic completion
     time for the actual item count; any score threshold / lookup range vs the
     instrument's attainable min–max computed from the point values. An
     incoherent pair surfaced NOWHERE → `[BLOCKER]` → `fail`. An
     incoherent pair that IS surfaced → `[WARN]` (the value is a PM decision;
     noticing it is ACE's job).

     **A per-entity cap expressed through the KEY is a threshold pair too
     (ace#2148).** When `entity_id` carries a clamped counter, the clamp
     constant and the PDD's per-entity cap are two numbers constraining one
     quantity — and they are deliberately NOT the same number, because a
     `casedb` read is the state BEFORE this submission. Do not compare them
     by eye and do not re-derive the trace by hand: call
     `checkPayableCapArithmetic()` in `lib/payable-cap-arithmetic.ts` over
     the released form. A `capacity` above the cap is a `[BLOCKER]` — it
     pays for work outside the agreed cap, which is partner-facing — and
     `report.indices` is the trace to quote in the finding. This criterion
     is how ace#2148 was caught, by hand, on
     `spark-facilitator/20260906-2233`.

     **The dedup pair is not two scalars (ace#2373).** Classify it with
     `lib/gps-dedup-coherence.ts` rather than by comparing the numbers: read
     the rule with `readGpsDedupRule` over `program_parameters`, and when that
     returns `null` or a `bare-scalar` source (a bare
     `duplicate_gps_radius_m` cannot say whether the radius is conditioned),
     read the PDD's own duplicate-rule sentence with `parseGpsDedupWording`;
     then `classifyGpsDedupCoherence(rule, <worst accepted accuracy>)`. An
     **accuracy-conditioned radius** — the GPS test runs only where BOTH
     readings report accuracy better than the radius, identifiers deciding the
     rest — is `coherent`: it takes no `[WARN]` and no deduction, however far
     below the tolerance the radius sits. Only an **unconditioned** radius at
     or below the worst accepted accuracy is `incoherent`. Controls, both
     against a 50 m tolerance: Targeting PDD v1.1 §6 [FIXED] *"same GPS point
     (< 15m) where both readings have accuracy better than 15m. Where either
     reading is less accurate than the radius, duplicate detection relies on
     identifiers alone"* → `coherent`; v1.0 *"same GPS point (< 15m)"* →
     `incoherent`. An `unclear` verdict is not a defect: read the sentence
     yourself and decide, and do not deduct for a phrasing the parser does not
     recognise.

     **A build that CHANGED a `[FIXED]` or author-attributed threshold to
     resolve a conflict it noticed → `[BLOCKER]` → `fail`**, whichever
     direction it moved and whether or not a decision row records it — including
     "raising the radius or tying it to the tolerance", #984's recommendation,
     which the author of the case that prompted this gate explicitly
     declined. Noticing is the build's job; the value is the PM's or the
     author's.
   - **`fixed_instrument_fidelity`** (added 2026-08-20, ace#1527) — **when the
     PDD marks an instrument `[FIXED]` and the run's `inputs-manifest.yaml`
     carries its published source file, every scoring constant in the build MUST
     match that file.** Binary, non-weighted, and deliberately NOT a rubric
     dimension: this is arithmetic against a published table, not a judgement,
     and the weighted dimensions are the reason it went unseen — they grade the
     build against the PDD, which describes the instrument narratively, so a
     fabricated constant reads as PDD-conformant prose. Pairs 1:1 with
     `_app-component-library.md § fixed-instrument-transcription` and the build's
     `pdd-to-deliver-app § Step 4k`, which runs the same helper.

     **Do not eyeball this and do not re-derive it — run
     `lib/instrument-constants.ts`** over (a) the source file, fetched by
     `file_id` from the manifest via `drive_download_binary` + `writeToPath`, and
     (b) the built literals read from the Nova blueprint. In order:
     `assertExtractionTrusted` on the extracted series FIRST, then
     `diffScoringConstants`, then `compareMaxScore`. Pass `direction: 'none'`
     for a scorecard POINTS column (it restarts at 0 per indicator, so it is
     never monotonic); keep the default for a poverty-likelihood column, which
     is (ace#2932).

     Verdicts:
     - `trusted: false` on the extraction → `[BLOCKER]` → `fail`, reported as an
       **eval-side extraction failure**, not as a build defect. An unchecked
       extraction is a second way to ship a wrong instrument while reporting
       success: the ace#1527 repair round's first read produced `score 4 -> 79.0`
       because an `.xlsx` `t="s"` cell holds an INDEX into `xl/sharedStrings.xml`
       and an undecoded index is a plausible number. Re-extract; never grade
       against a series that failed its own endpoint / monotonicity / row-count
       assertions.
     - Any `mismatches`, `missingInBuild`, or `extraInBuild` → `[BLOCKER]` →
       `fail`, listing each `{key, source, built}`. There is no tolerance band:
       these are published integers.
     - `clampDead: true` where the PDD mandates a `min(<score>, N)` clamp →
       `[BLOCKER]` → `fail`. The built Nigeria PPI 2020 maxed at **96** against
       an official **102**, so the clamp was dead code and the overshoot the PDD
       wants observable could never fire — the instrument was internally
       consistent with its own wrong numbers, which is exactly why nothing
       downstream had a symptom.
     - The summary's `instrument_constants:` frontmatter block present, with
       `mismatches: 0` and a source `file_id` that matches the manifest entry →
       no finding. A `[FIXED]` instrument with NO such block, and no recorded
       skip reason, → `[BLOCKER]` → `fail`: the check not having run is
       indistinguishable at this layer from it having been skipped because it
       would have failed.

     **Why a blocker rather than a deduction.** A wrong scorecard produces a
     complete, plausible, fully-verified dataset that ranks the wrong households
     for a programme that acts on the list, and every Evidence Model control
     passes it. The licence is the second half: the PPI permits digitising the
     scorecard and its lookup tables only UNMODIFIED, so a deviation is a
     compliance finding as well as a quality one (ace#1527).
   - **`entity_state_fidelity`** (added 2026-08-23, ace#1564) — **when the app
     ships a state the worker sees (a phase / stage / status / round picker,
     case-list column, or filter — always for `archetype:
     longitudinal-visits`), every state value, label, and member activity/step
     range MUST match the taxonomy the PDD declares.** Binary, non-weighted,
     and deliberately NOT a rubric dimension, for the same reason
     `fixed_instrument_fidelity` is not: the weighted dimensions grade the build
     against a PDD that describes the entity lifecycle NARRATIVELY, so an
     invented phase vocabulary reads as PDD-conformant prose. Pairs 1:1 with
     `_app-component-library.md § entity-state-taxonomy` and the build's
     `pdd-to-deliver-app § Step 4l`, which runs the same helper.

     **Do not eyeball this and do not re-derive it — run
     `lib/entity-state-taxonomy.ts`** over (a) the PDD's
     `program_parameters.entity_state_taxonomy` row via `parseStateTaxonomy`
     and (b) the option set read back from the Nova blueprint, via
     `diffStateTaxonomy`.

     Verdicts:
     - `stateless: true` (PDD row `stateless [source: …]`, ace#2774) → the
       declared set is EMPTY: a build with no state option set is a clean
       pass (finding count `0`, summary records `stateless`), and any state
       option set the build ships is `extraInBuild` → `[BLOCKER]`. Never
       fail a stateless declaration for lacking states.
     - `declared: false` while the trigger fires → `[BLOCKER]` → `fail`,
       reported as a **Phase-1 gap** (the PDD owes the taxonomy), not as an
       architect defect. The build was supposed to HALT here; a build that
       proceeded shipped an invented vocabulary by construction.
     - Non-empty `problems` on the declaration (overlapping step ranges,
       duplicate values or labels) → `[BLOCKER]` → `fail`, again against the
       PDD.
     - Any `extraInBuild`, `missingInBuild`, `relabelled`, or `repartitioned`
       → `[BLOCKER]` → `fail`, listing each finding from
       `describeTaxonomyDiff`. There is no tolerance band and no "clearer
       label" allowance: these are the partner's own words.
     - The summary's `entity_state_taxonomy:` block present, with a finding
       count of `0` and the declared states echoed → no finding. A triggered
       app with NO such block and no recorded skip reason → `[BLOCKER]` →
       `fail`: the check not having run is indistinguishable at this layer from
       it having been skipped because it would have failed.

     **Why a blocker rather than a deduction.** An invented state vocabulary has
     no downstream symptom — the app is complete and internally consistent with
     its own invention, and every structural gate passes it. What it produces
     instead is a Learn app teaching one mapping while Deliver offers another
     (a trained worker picks the taught phase and cannot find the taught step),
     Program Parameters that stop mapping onto the built app, and — on a real
     partner — ACE's invented labels for the partner's OWN published process,
     shown to real field workers and read back to the partner through the
     training deck. That is `no-inferred-backstory` at its most expensive
     (ace#1564).

   - **`option_register_fidelity`** (added 2026-08-24, ace#1621) — **when the
     PDD sources a field's options from a NAMED PARTNER REGISTER, the build
     must bind that register; an inline option list the architect composed is a
     `[BLOCKER]`.** Binary, non-weighted, for the same reason its two siblings
     are: the weighted dimensions grade the build against a PDD that describes
     the field narratively, so an invented option set reads as PDD-conformant
     prose. Pairs 1:1 with `_app-component-library.md § partner-option-register`
     and the build's `pdd-to-deliver-app § Step 4f` register halt, which runs
     the same helper.

     **Do not eyeball this and do not re-derive it — run
     `lib/option-register.ts`** over (a) the PDD's register declaration via
     `parseRegisterDeclaration` and (b) the option source read back from the
     Nova blueprint, via `diffOptionRegister`. Where the bound table's rows are
     available, also run `diffRegisterRows` against the register extracted from
     the source file (`parseFixtureRegister` on a partner `.ccz`).

     Verdicts:
     - `unbound-register` (an inline list, or no source at all, where a
       register is declared) → `[BLOCKER]` → `fail`. This is the reported
       defect: 11 invented activity names on a real partner's published
       process. Never gradeable as a deduction — see below.
     - `undeclared-register` while the field exists → `[BLOCKER]` → `fail`,
       reported as a **Phase-1 gap** (the PDD owes the register), not as an
       architect defect.
     - `unfiltered-register` / `wrong-table` → `[BLOCKER]` → `fail`. An
       unfiltered register shows every partition's options on every partition —
       the "11 options identical on all 24 steps" symptom.
     - `source-unavailable` (the declared source file is not in the run's
       manifest, or could not be read) → `[BLOCKER]` → `fail`. Unverifiable and
       correct are different answers; a read failure is never permission.
     - `invented-option` / `missing-option` / `relabelled-option` from
       `diffRegisterRows` → `[BLOCKER]` → `fail`, listing each. No tolerance
       band and no "clearer label" allowance: these are the partner's own
       codes and words.
     - The summary's `option_register:` block present, finding count `0`,
       register tag echoed, **and `verified: true`** → no finding. A triggered
       field with NO such block and no recorded skip reason → `[BLOCKER]` →
       `fail`: the check not having run is indistinguishable at this layer from
       it having been skipped because it would have failed.
     - **`verified` missing or not `true` → `[BLOCKER]` → `fail` (ace#1886).**
       Since 2026-09-06 Step 4f binds the register itself rather than handing
       the bind to an operator, so the build now makes a claim it did not make
       before — *this select draws from the partner's table* — and `verified`
       is the only evidence for it. It must come from `verifyLookupBind` over a
       `get_field` read-back: Nova answers a *correctly bound* lookup field with
       `"options": []` and no mention of the source, so the write's own response
       cannot confirm a bind, and a build that treats "no error" as success is
       asserting something it never observed. An unbound select renders **empty**
       to a field worker while every artifact in the run reports the register
       shipped — the same no-symptom class as an invented option list, which is
       why it grades as a blocker rather than a deduction.
     - **The `lookup_bind_audit:` block missing, or `failures` not `0` →
       `[BLOCKER]` → `fail` (ace#2143).** This grades the WHOLE APP, not just
       the declared register, and is the only clause here that fires on a build
       with no register declared at all — so read it even when the
       `option_register:` block is legitimately absent. `sites: 0` is the
       correct value for an app with no lookup-backed select; an app that HAS
       one and carries no block reads as "the sweep did not run". The failure it
       exists for is `duplicate-values`: on
       `spark-facilitator/20260906-2233` a build-authored table repeated `other`
       on seven rows (unique within each filter partition, not across the
       table), `app-deploy` could not upload the Deliver app at all, and
       everything ACE had written said the register was bound and verified.

     **Why a blocker rather than an `option_source_gaps` entry.** Step 4f
     already *permitted* this: its halt is scoped to payment correctness
     (`feeds_entity_id` on a payable unit), so a field that fails neither test
     records a named gap and proceeds. That is right for a genuinely
     unknowable set and wrong for a register that exists — on
     `spark-facilitator/20260820-0817` the gap was duly recorded, the run
     continued, and it took an operator reading the residual days later to stop
     the release. A named gap discharges the obligation to a human who may not
     read it; the harm here is not payment but `no-inferred-backstory` on a
     partner's OWN published process, reaching real field workers and — through
     the training deck — the partner.

   *Not enforced here (deferred to the post-build HQ step per
   `docs/superpowers/specs/2026-06-25-post-build-hq-settings-automation.md`):*
   `live-photo-capture` (`acquire` appearance) and `grid-menu-display` are not
   representable in the Nova blueprint, so this rubric cannot read them yet.

6. **Write the verdict YAML** to
   `3-commcare/pdd-to-deliver-app-eval_verdict.yaml` using the shape
   from `skills/_eval-template.md § Verdict YAML contract`.

   **Compose the YAML to a LOCAL FILE first, then pass `localFilePath` to
   `drive_create_file` — do not emit the verdict inline (ace#1918).** The
   server reads the bytes off disk, so the write costs ~zero context regardless
   of size. This verdict carries per-dimension evidence for a whole app and was
   measured at 44,716 chars in the 2026-09-02 corpus (four runs re-sampled
   2026-09-06: 11k–26k, so the size tracks app size). The inline `content`
   param still works for a small verdict.

   Dimensions:

   ```yaml
   dimensions:
     # Conformance axis (45%) — matches the PDD skeleton
     field_count_match:        { weight: 0.07 }
     question_order_match:     { weight: 0.06 }
     gate_semantics_match:     { weight: 0.14 }
     conditional_logic_match:  { weight: 0.08 }
     connectify_wiring:        { weight: 0.10 }
     # Fitness axis (55%) — deployable instrument, graded vs expert bar
     capture_fitness:          { weight: 0.14 }
     data_quality_validation:  { weight: 0.13 }
     case_persistence:         { weight: 0.12 }   # null + redistribute when no follow-up form
     field_answerability:      { weight: 0.08 }   # walkability: observable-before-derived + constraint locality
     language_conformance:      { weight: 0.08 }   # null + redistribute when PDD names no working language; a REAL translation layer (English source complete + working language authored + out-of-date 0) is full credit; HARD-FAIL on no layer at all, out-of-date > 0, English no longer source, inline stacking, or a language-selector question (ace#1391, re-inverted 2026-08-17)
   ```

7. **Write the human-readable report** to
   `3-commcare/pdd-to-deliver-app-eval_report.md` summarizing each
   dimension's score, surfaced discrepancies (WARN/INFO table), and
   suggested Nova edits to bring the build into spec.

8. **Auto-surfaced concerns** (per `_eval-template.md § Auto-surfaced
   severity rules`, plus skill-specific surfaces):
   - `[WARN]` for each user-facing field present in the build but not
     in the PDD spec.
   - `[INFO]` for the EXISTENCE of hidden/computed fields added beyond
     spec (case_name, entity_id, etc.) — those are typical Nova
     decisions, not bugs. **This carve-out is about existence only. It
     does NOT license the CONTENT of an `entity_id` calculate, which is
     graded by `connectify_wiring` (b)/(b2) and can absolutely be a bug
     — an identity-only key on a form with a non-payable branch costs a
     frontline worker their pay. As originally worded this line read as
     "entity_id is not a bug surface", which is how ace#969 came to be
     surfaced only as a free-form observation AGAINST this rule.**
   - `[BLOCKER]` for each fitness hard-gate that fired (plain geopoint
     vs stated radius; near-zero validation; write-nothing case-update
     form; missing or materially-incomplete required-language coverage;
     a `checkScreenShape` violation — an oversized field-list screen or a
     `repeat` nested in a group).
   - `[WARN]` for each `checkScreenShape` warn the summary's `## Build notes`
     does not justify, naming the group and its question count. A grouping
     `## Build notes` defends as one coherent set (one recall period, one answer source) is
     NOT a finding — say so explicitly rather than leaving it unmentioned.
   - `[INFO]` when the PDD names a working language other than English,
     recording the final `get_languages` coverage counts for that language
     (`ready` / `needs-review` / `out-of-date` / `missing`) and that the
     translations are ACE-authored (`origin: ai`) and awaiting the same
     review the English copy gets — so a reader can see the review state
     without reading it as a defect (PR #1463, superseding ace#968/#1391).
   - `[WARN]` for each user-facing string still carrying a stacked or
     parenthetical translation — the retired pre-2026-08-14 mechanism
     leaking into a build.
   - `[BLOCKER]` for each standing-instruction hard-gate that fired
     (`naming_convention`: display name lacks "Deliver app"; `terminology`:
     "section"/"module" in a user-facing string).
   - `[WARN]` for each enumerable answer left as free-text, each whole
     class of missing data-quality constraint, and each "Other" option
     with no specify follow-up.

## LLM-as-Judge Rubric

This rubric is **structural-first, semantic-second**. Most
discrepancies between PDD and built app are mechanical: count, order,
condition, name. The judge prompt should compute these
deterministically from the two snapshots before spending tokens on
"is this Connectify wiring sensible?" semantic judgments.

When invoking the LLM judge, seed the prompt with both snapshots in
structured form (parsed JSON or YAML), not the raw artifact text.
That way the judge spends its tokens on the comparison, not on
parsing the markdown.

**Calibration:** the rubric is calibrated against the
`eval-calibration` ground-truth catalogue. For
`smoke-20260428-1242`, known discrepancies the rubric MUST detect
are listed in
`ACE/smoke-20260428-1242/eval-calibration/known-issues.md` (the
Q8/Q8b split, the Q21b sub-question, the operational-caps
server-side note). Detection rate must be ≥ 80% on a calibration
run.

**Fitness-axis ground truth (added 2026-05-29):**
`measured_on: 2026-05-29`. Both cited builds are **live and mutable**
CommCare/Nova apps — re-measure before using either as a regression gate
rather than assuming these verdicts still reproduce (`eval-calibration
§ Step 3c`). The durable half of this anchor is the **verdict list**
below, not any ratio: verdicts survive re-enumeration, scores don't.

The fitness
dimensions are calibrated against the malaria-itn-app pair —
the human expert's `[Final]` builds as the *deployable* bar and the
ACE run `20260528-1607` thin build as the *negative control*. The
negative control MUST score: `capture_fitness ≤3` (plain geopoint vs
a stated 100m radius), `data_quality_validation ≤3` (only a consent
check + confidence 1–5), `case_persistence ≤2` (Visit 2 writes no
case properties). If the rubric scores the thin ITN build above `warn` on
any of these, the rubric is not yet calibrated. **Anchor amended
2026-08-14 (ace#968), then RE-amended 2026-08-17 (PR #1463, superseding ace#968/#1391):**
this anchor originally required `localization_match ≤3 → fail`
(English-only against a French PDD). The 2026-08-14 amendment removed that
clause because English-only had become the correct build. Nova shipped a
real per-language channel on 2026-08-17, so the clause is **RESTORED** —
as `language_conformance ≤3 → fail`, case (c), no language layer when the
PDD names a working language. The anchor's original 2026-05-29 verdict was
right all along; only the mechanism changed. The three dimensions above
still force `fail` on their own, so the negative control holds either way.
See `docs/superpowers/specs/2026-05-29-eval-fitness-gap.md`.

## Archetypes

| Archetype | What this skill does |
|---|---|
| `atomic-visit` | Default. Grades the single-form Deliver app against the PDD's Deliver Specification. |
| `focus-group` | Grades the FGD facilitation form (typically multi-section, attendance + per-domain summaries) against the PDD's session-form spec. The "consent gate" criterion shifts to the participant-consent script's location and semantics. |
| `multi-stage` | Run once per stage that has its own delivery work, branching on each stage's archetype. The stage-gate field is graded under `gate_semantics_match`. |

## MCP Tools Used

See `skills/_eval-template.md § MCP Tools Used (stock)` for the Drive
block. Plus:
- Nova MCP: `get_app` (authoritative blueprint, recommended over the
  human summary alone)

## Mode Behavior

See `skills/_eval-template.md § Mode Behavior (stock)`.

## Dry-Run Behavior

See `skills/_eval-template.md § Dry-Run Behavior (stock)`.

## Taught-vs-collectable (shared with the sibling eval, ace#1259)

Read the Step 4h `taught-vs-collectable` report from the Phase 3 summary's `## Build notes` and the
producer's decision rows (or
re-run `checkTaughtStepsCollectable` from `lib/taught-vs-collectable.ts` over
the two blueprints). Every evidence step the instrument states as unconditional must be
recordable on EVERY branch a worker can be on.

A finding is an `[INFO]` on this eval, not a deduction, **unless** this artifact
is the one that should change — because both apps can be PDD-conformant while
disagreeing with each other, which is exactly what happened on
hh-poverty-targeting/20260813-1612 (Learn M8 taught an unconditional
photograph; the Deliver photo field was gated on consent and unreachable on a
vacant visit). Say which side you think should move and why; do not silently
absorb the disagreement into a score.
