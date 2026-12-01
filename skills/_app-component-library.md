# App component library (`_app-component-library.md`)

Reference document, **not a skill** — the leading `_` excludes it from the
skill catalog (same convention as `_eval-template.md`, `_qa-template.md`).
It is never invoked; the build skills read it and assemble their
`/nova:autobuild` brief from it.

This is the **single source of truth** for the *deployable-by-default* field /
calculate / constraint patterns the CommCare build skills emit. Each component
is a named, parameterized building block with a **verbatim brief paragraph**
the build skill drops into the autobuild brief. The library exists so depth is
the **default** — not bespoke hand-craft re-derived per opportunity — and so a
new build skill or archetype can emit a component by name instead of
reinventing it.

**Provenance.** The component set was distilled 2026-05-29 from the field-level
comparison of ACE's ITN build (`malaria-itn-app/20260528-1607`) against
Sarvesh's hand-finished `[Final]` ITN builds — where ACE scored 9.6 on a
hollow build that a domain expert would not deploy. See
`docs/superpowers/specs/2026-05-29-eval-fitness-gap.md` and the comparison doc
`1Ch8Hb9byn3mIz1p0oi7qqB_KS2CHPIlrgrgWmEJsSDA`.

## Nova's authoring contract (read before any tool shape below)

Since `voidcraft-labs/commcare-nova#693` (2026-09-27) every Nova mutation is a
**private-work** edit: open with `begin_work({app_id | new_app, request_id})`,
stage each mutation with `work_id` + a fresh `request_id` (**never `app_id`**),
and nothing reaches the app until `save_work({work_id, request_id,
expected_revision})` answers `saved: true`. Reads take exactly one of `app_id`
(saved state — what HQ receives) or `work_id` (the candidate). Wording
(`label`, `hint`, `help`, option `label`) is a Markdown **string** where
`{{field_id}}` inserts an answer; expressions (`relevant`, `calculate`,
`default_value`, `required`, `validate.expr`) are **strings** naming answers
as `#form/<path>`. The 2026-07-31 `{parts: [...]}` shapes are retired, and
address params accept a stable id OR an unambiguous name.

Two consequences for this library:

- **The architect owns its own lifecycle.** nova plugin v2's
  `nova-architect-autonomous` opens work, builds module → empty form →
  `add_fields`, saves checkpoints and runs isolated app-test journeys itself.
  Brief paragraphs therefore name WHAT to build, not `app_id`-shaped calls;
  a brief that dictates an `app_id` argument to a mutation is now wrong.
- **ACE-direct edits** (the language layer, marker/label heals, register
  binds) open their own work, stage, and save — via `lib/nova-work.ts`
  (`NovaWork.begin` → `stage` → `save`, which throws unless Nova saved) or the
  same sequence by hand, checking `saved: true`. Read back with `app_id`
  AFTER the save.

Contract and observed behaviour: `playbook/integrations/nova-integration.md
§ The private-work authoring contract`.

## How the build skills use this file

In Step 3 (brief assembly), the build skill:

1. Determines which components are **triggered** for this app, from the PDD and
   the archetype (see each component's **Trigger**).
2. For every triggered component, inserts its **Brief paragraph** into the
   `/nova:autobuild` brief **verbatim**, in its own paragraph, prefixed
   `REQUIRED:`, substituting any `<PARAM>` placeholders from the PDD
   (`<RUN_ID>` is the exception: it is this run's id, `YYYYMMDD-HHMM`, from
   the run state, not from the PDD).
3. Skips components whose trigger doesn't fire (e.g. no GPS radius in the
   Evidence Model → no `gps-accuracy-capture`).

**Where a component's disclosures land.** The run's review artifact is its
decision rows (`decisions.yaml`, schema v6 — `docs/decisions-contract.md`,
producer obligations in `skills/_decisions-review-fields.md`). So wherever a
component below says a build must *record*, *name*, *disclose* or *justify*
something:

- a **choice a reviewer could disagree with** — a deviation, a stated
  exemption, a degraded select, a re-allocated gate, a named gap — is a
  **decision row** the build skill appends with `decisions_append_rows`
  (`plain`, plus `check_at` / `correct_looks_like` where it is visible in the
  app; `review_ask: recommended-confirmation` + `confirm_reason` when a person
  must settle it before launch);
- a **check record with no decision in it** — threshold-coherence verdicts,
  screen-grouping notes, consent-floor checklists, case-read notes, GPS
  advisory notes, language coverage counts, self-check tables — goes under the
  `## Build notes` section of the build skill's summary file (for the Deliver
  app, `3-commcare/pdd-to-deliver-app_summary.md`).

A **Brief paragraph** goes to the Nova architect, which writes neither: where it
says "name it in your build report", the build skill reads the architect's
report and records each item in one of the two places above.

**The symmetry that makes this safe.** Every component pairs 1:1 with the eval
dimension that **hard-fails** a build which omits it (the **Enforced by**
field). If the brief assembly drops a triggered component, the matching
`pdd-to-*-app-eval` fitness dimension catches it as a build failure — not a
silent quality gap. Build-emit and eval-grade are deliberately symmetric: this
library and the eval rubrics are two views of the same contract.

## Generic vs opportunity-specific (open decision #2, resolved 2026-05-29)

These components are **generic** — they apply to any data-capture or training
app of the relevant archetype, so they live here and are emitted by name.

What is **NOT** a library component (stays opportunity-specific hand-craft,
authored from the PDD per run):

- **Deliver form architecture** — single comprehensive visit form vs. two
  linked visit forms. This is a per-intervention design decision (and a
  Phase-1 `evidence_basis` call — see `idea-to-pdd`), not a reusable component.
- **Domain content** — the actual KAP item list, module curriculum text,
  choice enumerations, BC script wording. The *patterns* for capturing them
  (structured-capture, embedded-bc-script) are components; the *content* is not.

## Component index

| Component | App | Trigger | Enforced by (eval dimension) |
|---|---|---|---|
| [`choice-label-rendering`](#choice-label-rendering) | Deliver + Learn | Always, whenever a choice label is authored | `lib/choice-label-integrity.ts § renderMarkdownLabel`, gated over composed recipes by `recipe-sanity-probe § markdown-eaten-option-matcher` (ace#1689, ace#2876) |
| [`case-list-enum-fidelity`](#case-list-enum-fidelity) | Deliver | A case-list column renders a property through an id-mapping enum a form also writes | `lib/choice-label-integrity.ts § checkCaseListEnumDrift`, gated over the CCZ by `lib/ccz-enum-fidelity.ts` at `app-release-qa § Step 4` (ace#1688) |
| [`gps-accuracy-capture`](#gps-accuracy-capture) | Deliver | PDD Evidence Model specifies a GPS arrival/location radius or accuracy tolerance (observability only — a hard gate is unbuildable, ace#1006) | `pdd-to-deliver-app-eval § Capture fitness` |
| [`init-safe-calculates`](#init-safe-calculates) | Deliver (cross-cutting) | Any hidden calc parses a capture-later value (`selected-at`/`substr`/`regex`/`number`) | `app-release-qa` (`commcare-cli play`) |
| [`data-quality-constraints`](#data-quality-constraints) | Deliver | Always, for any data-capture instrument | `pdd-to-deliver-app-eval § Data-quality validation` |
| [`case-write-back`](#case-write-back) | Deliver | A case-UPDATE / follow-up form captures new observations | `pdd-to-deliver-app-eval § Capture fitness`; `app-connect-coverage` |
| [`structured-capture`](#structured-capture) | Deliver | An answer has an enumerable option set, OR the PDD spells the field `select` / `lookup` / "choose from", OR the field feeds a Connect `entity_id` | `pdd-to-deliver-app-eval § Capture fitness` |
| [`section-timestamps`](#section-timestamps) | Deliver | PDD success metrics reference visit-time / a cost model | `pdd-to-deliver-app-eval § Capture fitness` |
| [`payability-scoped-key`](#payability-scoped-key) | Deliver | The PDD declares ANY submission to the Deliver form non-payable (did-not-happen branch, screening-only visit, ineligible record, non-paid meeting type) | `pdd-to-deliver-app-eval § Connectify wiring (b2)` |
| [`embedded-bc-script`](#embedded-bc-script) | Deliver | PDD specifies a behavior-change segment delivered verbatim | `pdd-to-deliver-app-eval` |
| [`assessment-gate`](#assessment-gate) | Learn | PDD specifies a readiness / competency gate before delivery | `pdd-to-learn-app-eval § assessment_gating` |
| [`app-language-layer`](#app-language-layer) | Learn + Deliver | PDD names a working language other than English | `pdd-to-{learn,deliver}-app-eval § language_conformance` |
| [`learn-app-naming`](#learn-app-naming) | Learn | Always | `pdd-to-learn-app-eval § naming_convention` (NEW) |
| [`end-of-form-previous`](#end-of-form-previous) | Learn | Always | `pdd-to-learn-app-eval § form_navigation` (NEW) |
| [`assessment-display-lifecycle`](#assessment-display-lifecycle) | Learn | App has BOTH a pre- and a post-assessment form | `pdd-to-learn-app-eval § assessment_gating` (extends) |
| [`grid-menu-display`](#grid-menu-display) | Learn + Deliver | Always | `pdd-to-{learn,deliver}-app-eval § menu_display` (NEW) |
| [`deliver-app-naming`](#deliver-app-naming) | Deliver | Always | `pdd-to-deliver-app-eval § naming_convention` (NEW) |
| [`live-photo-capture`](#live-photo-capture) | Deliver | Any image / photo capture question | `pdd-to-deliver-app-eval § Capture fitness` (extends) |
| [`no-section-module-language`](#no-section-module-language) | Deliver | Always | `pdd-to-deliver-app-eval § terminology` (NEW) |
| [`connect-supported-capabilities-only`](#connect-supported-capabilities-only) | Learn + Deliver | Always | `app-deploy` feature-flag verification (a required flag other than `commcare_connect` is a build defect) |
| [`observable-before-derived`](#observable-before-derived) | Deliver | Always, for any visit/encounter form with an outcome or disposition field | `pdd-to-deliver-app-eval § field_answerability` |
| [`constraint-locality`](#constraint-locality) | Deliver | Always, for any form carrying `constraint` / `validate` expressions | `pdd-to-deliver-app-eval § field_answerability`; `app-release-qa` (mechanical bind check) |
| [`relevance-reachability`](#constraint-locality) | Deliver | Always, for any form carrying `relevant` expressions | `pdd-to-deliver-app-eval § field_answerability`; `app-release-qa` (mechanical bind check) |
| [`screen-grouping`](#screen-grouping) | Deliver (+ Learn) | Always, for any form that puts more than one question in a `group` | `pdd-to-deliver-app-eval § field_answerability`; `pdd-to-deliver-app § Step 4g` (mechanical, `lib/screen-shape.ts`) |
| [`repeat-count-source`](#repeat-count-source) | Deliver (+ Learn) | Any repeat whose row count is known in advance (`count_bound`) | `app-release-qa § Step 4` dead-repeat-count check (mechanical, `lib/repeat-count-audit.ts`, ace#2517) |
| [`case-choice-attendance`](#case-choice-attendance) | Deliver | A form opened on a group-like case records WHICH of its existing child cases took part (attendance, who received a distribution, who was screened) | `pdd-to-deliver-app-eval § Capture fitness` (e); recipe pinned in `lib/case-choice-attendance.ts`; live tripwire `scripts/probe-nova-case-choices.ts` (voidcraft-labs/commcare-nova#728) |
| [`consent-script-floor`](#consent-script-floor) | Deliver | The PDD describes consent being sought from the people whose data/images are captured — **whether or not it declares a consent FIELD** (a read-aloud announcement counts) | `pdd-to-deliver-app-eval § consent_floor` (hard-gate — backstop only; this is a BUILD-TIME component) |
| [`threshold-coherence-flag`](#threshold-coherence-flag) | Deliver | PDD fixes ≥2 numeric thresholds constraining one physical quantity | `pdd-to-deliver-app-eval § threshold_coherence` (hard-gate) |
| [`discriminating-assessment-items`](#discriminating-assessment-items) | Learn | Any scored assessment | `pdd-to-learn-app-eval § assessment_rule_coverage` |
| [`instrument-grounded-examples`](#instrument-grounded-examples) | Learn | Learn app teaches administration of a fixed instrument | `pdd-to-learn-app-eval § assessment_rule_coverage` (examples criterion) |
| [`fixed-instrument-transcription`](#fixed-instrument-transcription) | Deliver | The Deliver app digitises a `[FIXED]` published instrument whose source file is in `inputs/` (scorecard, eligibility matrix, dosing table, fee schedule) | `pdd-to-deliver-app-eval § fixed_instrument_fidelity` (hard-gate); `pdd-to-deliver-app § Step 4k` (mechanical, `lib/instrument-constants.ts`); `app-release-qa § Step 4.8` question text + option set (mechanical, `lib/fixed-instrument-verbatim.ts`, ace#2366); field-identifier provenance against any partner instrument in `inputs/`: `pdd-to-deliver-app § Step 4k′` (mechanical, `lib/instrument-field-provenance.ts`, ace#2197) |
| [`entity-state-taxonomy`](#entity-state-taxonomy) | Learn + Deliver | The followed entity carries STATES the app must name — always for `archetype: longitudinal-visits`, and for any archetype whose PDD declares a phase / stage / status vocabulary the worker sees | `pdd-to-deliver-app-eval § entity_state_fidelity` (hard-gate); `pdd-to-deliver-app § Step 4l` (mechanical, `lib/entity-state-taxonomy.ts`) |
| [`partner-option-register`](#partner-option-register) | Deliver | The PDD sources a field's options from a NAMED PARTNER REGISTER the partner already maintains (activity register, commodity list, cadre list, facility roster) | `pdd-to-deliver-app-eval § option_register_fidelity` (hard-gate); `pdd-to-deliver-app § Step 4f` register halt (mechanical, `lib/option-register.ts`) |
| [`no-starter-module`](#no-starter-module) | Learn + Deliver | Always | `app-release-qa § Step 4` starter-module check (mechanical, `lib/starter-module.ts`) |
| [`flat-root-menus`](#flat-root-menus) | Deliver | Always | `app-release-qa` `menu-children-shadowed` (mechanical, `lib/suite-menu-reachability.ts`; ace#3340) |
| [`nova-authoring-rules`](#nova-authoring-rules) | Learn + Deliver | Always | `test/skills/nova-authoring-rules-brief.test.ts` pins the brief text; effect measured by invalid_input rejections and `get_authoring_guide` lookups per build (ace#3300) |

---

## Mechanisms a PDD must not assert

**Read this before specifying any enforcement or verification mechanism**
(`idea-to-pdd § Step 4a`), and before building one.

Each row is a mechanism ACE has specified, shipped downstream, and only then
found not to work as written. The cost is never just a missing feature: the
PDD's sentence flows verbatim into the **Work Order** and the **training
materials**, so a control that does not fire still reads as real in a
contractual document and in what the LLO is taught (ace#995, ace#1006,
ace#1121).

**Two categories, and the difference is load-bearing.** Table A is closed at
the platform surface — there is no path, and the design must change. Table B
is buildable in principle but not something ACE's toolchain produces today —
the PDD still must not assert it, but the escalation path is a **capability
request**, not a dead end. Collapsing B into A manufactures false platform
constraints, which is worse than having no list: it teaches every future
reader that a solvable problem is unsolvable. (This section shipped with
exactly that error — see the change log for 2026-08-13.)

### Table A — closed at the platform surface

| Mechanism | Why it is closed | Sanctioned alternative | Origin |
|---|---|---|---|
| **Connect-side enforcement of a GPS accuracy / location radius** — Connect refuses or flags a visit on fix quality | Connect removes `gps` / `location` (the radius ACE calls `gps_radius_meters`) from the verification-flags form, and clears them on save, on every opportunity with automatic visit verification — which every ACE opportunity has (Connect `forms.py:1559-1561`, `1580-1583` at c7409bd35; ace#3138; first observed live as #1013, where they were posted as unrecognized keys and never persisted; the atom now refuses them). On the **form** side Nova additionally rejects `validate` on `kind: geopoint` (#695/#699); note that an in-form accuracy gate via an adjacent constrained question is **ACE policy-closed, not platform-closed** (#723 FLW UX, PR #988's constraint-locality parser) — do not describe it as impossible | **Observability, stated honestly.** Tolerance in the question hint, `gps_accuracy_m` submitted every visit, a whole-range on-screen advisory, normalized lat/lon, down-weighting in dedup. See [`gps-accuracy-capture`](#gps-accuracy-capture) | ace#1006, ace#1013 |
| **~~Reading a case property into a followup form's field~~ — RETIRED 2026-08-29, the upstream fix SHIPPED** | **This row is history, not a live constraint.** `voidcraft-labs/commcare-nova#458` closed COMPLETED on 2026-08-15 and `ace#1180` on 2026-08-13: a followup form's `case-ref` to its OWN case type now survives Nova's canonical identity round-trip, so a case-UPDATE form CAN read its own case and an `entity_id` MAY be keyed on case values. The preload-bound-hidden-field workaround is retired. Two narrower facts from the original row still hold and are NOT platform closures: `caseWrite` is a WRITE destination, so it must never be authored as a pseudo-preload (`ace#1224`), and a visible case-bound field emits no preload of its own (`ace#1232`) — use an explicit `case-ref` instead of either. | **Use `case-ref`.** Key `entity_id` on the case values the PDD's grain names. Do NOT fall back to `concat(username, today())` — that is the `atomic-visit` grain and it silently degrades a `longitudinal-visits` design into "any visit counts". | `voidcraft-labs/commcare-nova#458` (fixed), ace#1180, ace#1224, ace#1232, ace#1558, ace#1798 |
| **A test or practice submission inside a REAL opportunity** — "this visit was only a test, so it is unpaid and does not count" | Connect makes either a TEST opportunity (test data only) or a REAL one, with no third category and no per-submission test flag. A real opportunity **cannot hold test users or test data**: anything inside it is a real dataset counted against verified or rejected visits (operator, 2026-11-26). Measured on `tekzal/20261013-2314` — the Phase 6 device walk submitted one record into live opportunity `61db5faf`, payable at GHS 7 worker / GHS 4 partner, consuming one of the 20 per-worker slots | **Use a second opportunity, do not relabel a submission.** Stand up a separate `is_test: true` opportunity for any ACE device walk and leave the production one to the partner's own workers. A worker's own stray entries come out of their 20 and the FAQ says so. **Never pad budget or cap "for testing"** — the opportunity budget is what Dimagi is liable to pay | ace#3461, tekzal Round 1 |
| **An elapsed-time floor or cap derived from bare `now()` calculates** — "the form cannot be submitted in under N minutes" | JavaRosa evaluates a calculate at form-init and thereafter **only when a node it references changes**. A bare `now()` references no node, so every bare `now()` in a form resolves to form-init time and any duration between two of them is permanently 0 — the threshold is structurally unable to fire. This is an evaluation-semantics fact, not a tooling gap | **The mechanism IS buildable — this implementation is not.** Chain each timestamp to the previous part's last answer: `<part>_start = if(<last answer of previous part> = '', '', now())`. See [`section-timestamps`](#section-timestamps) | ace#995 |

### Table B — buildable, but not supported by ACE's toolchain today

A PDD must not assert these **as delivered**, because ACE will not build
them this cycle. But they are not platform limits, and saying so in a
document that outlives the constraint is a lie with a long tail.

| Mechanism | Actual status | What ACE does instead | Origin |
|---|---|---|---|
| **A conditional primary-case create** — "if `consent_given = no` the form ends WITHOUT creating a case", or any registration form whose own case is opened only on some answers | **Not expressible on Nova's authoring surface**, established by construction on Nova app `74a097c6` and read back, not inferred. `create_form` / `update_form` carry no create-condition slot. `add_case_operations` DOES accept a `create` action with a `condition` Predicate and the call SUCCEEDS — but a read-back shows the form's own primary-case create still present, so what was accepted is an **ADDITIONAL** case that would double-create on every consenting submission (Nova's own framing agrees: case operations exist for creating *another* case). Relevance is not a workaround — a relevance-hidden case-bound field skips its property write, but the form still opens the case. So `type: registration` implies an **unconditional** primary-case create. CommCare itself supports a conditional open-case action, so this is a **Nova toolchain gap, not a platform closure** | **Screen consent BEFORE the registration form, or mark the case rather than withhold it.** Either put the consent question in a preceding form/menu so a decline never reaches the registering form, or let the case be created and carry `consent_given = no` as a case property that every downstream filter and payment rule excludes on. State the residual honestly: a declined household DOES produce a case record. Where withholding the record genuinely matters, raise it as a **Nova capability request** | ace#1294 |
| **A randomized / per-attempt item draw from an assessment bank** — "12 items served per attempt, drawn from a bank of 30, fresh draw each retake" | **Expressible in XForms.** A seeded random value (`once(random())`) can drive item selection either from a **lookup-table/fixture** nodeset (`randomize()` over the bank, take the first N) or from **hidden questions gated on `relevant`** within a single form. A fresh form instance means a fresh draw, so per-attempt rotation follows. **Seed it from the clock, not `random()`, when the variation must show up on a device:** on a CommCare 2.64.0 emulator a `round(random() * 1000000)` seed gave the same answer order on two consecutive attempts while Nova's preview varied it; `number(format-date(now(), '%H%M%S'))` varied (ace#3368, three observed attempts — see `playbook/integrations/nova-integration.md § Gotchas`). **Connect scores it fine** — a fixed-size draw keeps the denominator constant (12 of 30 served → `passing_score: 10` works normally); only a *variable-size* draw would break commensurability with the single `passing_score`. The real blockers are that **Nova has no authoring primitive for it** and the fixture/relevance machinery is a material complexity and maintenance cost for the value returned | **One fixed bank sized for the gate** (plus a distinct pre-test bank where a baseline is wanted — see [`assessment-gate`](#assessment-gate)). Where retake-resistance genuinely matters, raise it as an **open question** and, if the program needs it, file it as a **Nova capability request** — do not record it as impossible | ace#1121, ace#1213 |

**Evidence discipline — the rule this section broke on its first day.** "Not
exposed on Nova's authoring surface" is a statement about **ACE's builder**,
not a proof about what XForms or CommCare can express. Do not launder one
into the other. Before a mechanism goes in **Table A**, name the surface and
how it is closed (a rejected call, a source citation, a field that no longer
renders) and check that the closure is not merely *our* policy or *our*
tooling. When in doubt it goes in **Table B** — under-claiming a constraint
costs a capability request, over-claiming it costs the capability.

**How Phase 1 uses this.** `idea-to-pdd` checks every enforcement or
verification mechanism it is about to specify against **both tables**. A
listed mechanism **must not be asserted as enforced or delivered**. Where
the design intent is still wanted, the PDD states the **buildable
approximation and names the residual** — the shape `gps-accuracy-capture`
already models ("observability, stated honestly — not enforcement") — or
records it as a decision row with a `review_ask` (the producer rule,
`skills/_decisions-review-fields.md`). `idea-to-pdd-eval` treats a listed mechanism
asserted as enforced/delivered as a finding. The two tables produce the same
PDD behaviour and different escalation paths.

**How to add a row.** Only when the status is **verified at the surface**,
not inferred from one failed build attempt. A mechanism that merely proved
awkward once does not belong here; put that in the relevant component. Rows
are cheap to read and expensive to get wrong, so an unverified row is worse
than no row — and a row in the wrong table is worse than an unverified one,
because it reads as settled.

**Related but NOT Phase-1 assertable** (build-surface constraints the PDD
never speaks to — listed so this reference is complete, detail in their own
components): any capability requiring a **CommCare HQ feature flag** other
than `commcare_connect` is out of scope, several being `TAG_FROZEN` upstream
([`connect-supported-capabilities-only`](#connect-supported-capabilities-only),
ace#1195). A **multilingual app UI** used to sit here, and then in Table B; as of
2026-08-17 it is neither, because Nova shipped a real per-language channel
and ACE builds it. The PDD may name a working language AND expect the app to
be delivered in it, on top of an always-complete English source
([`app-language-layer`](#app-language-layer), ace#1391).

---

## Components

### gps-accuracy-capture

- **App:** Deliver
- **Trigger:** the PDD's Evidence Model specifies an arrival/location radius
  or an accuracy tolerance (e.g. "GPS at arrival within 100 m", "fix accuracy
  ≤ 50 m").
- **Parameters:** `<PREFERRED_M>` (preferred accuracy, default `15`),
  `<MINIMUM_M>` (stated accuracy tolerance — **advisory**, default `25`),
  `<GEOPOINT_ID>` (the geopoint question id).
- **Enforced by:** `pdd-to-deliver-app-eval § Capture fitness` — a plain
  `geopoint` with only a text hint when the PDD states a tolerance caps the
  dimension at ≤3.
- **Pairs with:** [`init-safe-calculates`](#init-safe-calculates) — always emit
  both; the normalized `lat`/`lon`/accuracy outputs here are exactly the
  capture-later calculates that rule guards.

**A hard accuracy gate is NOT achievable — on either side
(dimagi-internal/ace#1006).** Do not spec one, do not build one, and do not
credit one. Both enforcement surfaces are closed:

- **On-device (Nova).** Nova rejects `validate` on a `geopoint` at input
  validation (`kind "geopoint" carries no validate slot`), so
  `selected-at(., 3) <= <MINIMUM_M>` cannot live on the geopoint. It used to be
  silently dropped (#695/#699); now it fails loudly. The old escape hatch — a
  separate adjacent `gps_accuracy_gate` question — is closed twice over: as bad
  FLW UX (#723), and by the mechanical constraint-locality parser
  (`lib/constraint-locality.ts`, checked in `app-release-qa`), which sanctions
  only a self-reference and a cardinality gate adjacent to its repeat. An
  adjacent GPS gate is neither and now hard-fails QA.
- **Server-side (Connect).** Connect's
  `/opportunity/<id>/verification_flags_config/` form does not render `gps`,
  `location` (`gps_radius_meters`), `duplicate`, or `check_attachments` on an
  ACE opportunity: Connect removes them from the form and clears them on save
  whenever the opportunity uses automatic visit verification, which every new
  opportunity gets from a site-wide switch
  (`dimagi/commcare-connect@c7409bd35:commcare_connect/opportunity/forms.py:692-693, 1559-1561, 1580-1583, 1602-1603, 1630-1631`;
  dimagi-internal/ace#3138). `catchment_areas` is not on the form at all. First
  observed live as dimagi-internal/ace#1013 (posted as unrecognized keys, `ok:
  true`, never persisted); `connect_set_verification_flags` now refuses them
  with `unsupported_verification_flag`. No ACE run has ever persisted one, and
  Phase 1 flags a PDD that asks for one (platform-constraint rule
  `verification-flags-off-under-auto-verify`). And even when
  `location` existed it was a *radius*, never an *accuracy* bound — so Connect
  was never a complete answer to the accuracy ceiling anyway.

**So the contract is observability, stated honestly — not enforcement.** Emit:

1. The tolerance in the question **hint** (`"Capture GPS. Target accuracy
   ≤ <MINIMUM_M> m — move to open sky and re-capture if the reading is
   worse."`).
2. `gps_accuracy_m` computed and **submitted on every visit**, so the
   verification layer can weight dedup by each fix's own error.
3. A live advisory label reading the captured accuracy back to the FLW, with
   **conditional branches covering the WHOLE range on both sides of the
   tolerance** — see the blind-spot rule below.
4. Normalized `lat` / `lon` outputs.

**FORBIDDEN — the advisory blind spot.** An advisory whose relevance conditions
cover only a band *below* the tolerance (e.g. `20 <= gps_accuracy_m <= 50`)
goes **silent on exactly the readings it exists to catch**: a 90 m fix shows no
warning at all, which reads to the FLW as "fine." This shipped in
`hh-poverty-targeting/20260728-0705` and had to be patched by hand. Every
accuracy advisory MUST have a branch for `gps_accuracy_m > <MINIMUM_M>` — the
loudest one — as well as the marginal band beneath it. Enumerate the branches
and check they partition the range with no gap.

**Build-notes requirement (mandatory).** Whenever the PDD, Work Order, or
Evidence Model states a GPS accuracy tolerance, the build summary's `## Build
notes` MUST carry an explicit line recording that **the stated tolerance is advisory, not
enforced** — naming both closed surfaces above. Shipping a build whose
artifacts assert a control that cannot fire is the ace#995 / ace#981 family
(dead `now()` duration floor; decorative assessment gate) and is what this
requirement exists to stop.

*(A banded gate — have the form emit a `gps_quality` band and add a Connect
`form_json` field-value rule requiring it to equal `good` — is the one path
that could convert this from advisory to enforced, since `form_field_rules` do
still persist. It needs the band thresholds to be a deliberate design decision
per opp, so it is NOT part of this component; noted here so the option isn't
rediscovered from scratch.)*

**Brief paragraph (verbatim):**

> REQUIRED — GPS accuracy capture (observability, NOT a gate): if the PDD's
> Evidence Model specifies an arrival/location radius or accuracy tolerance
> (e.g. "within 100 m", "fix accuracy ≤ 50 m"), a bare `geopoint` with a
> "cross-check manually" hint is NOT sufficient — but a hard capture-gate is
> NOT buildable either (Nova rejects `validate` on `geopoint`; Connect's
> verification flags no longer carry `gps` / `gps_radius_meters`). Emit
> instead: the target accuracy stated in the question HINT (<MINIMUM_M> m); a
> hidden `gps_accuracy_m` calculate SUBMITTED on every visit so the
> verification layer can weight dedup by each fix's own error; normalized `lat`
> / `lon` outputs; and a live accuracy-readout advisory label whose relevance
> branches cover the WHOLE range — a marginal band (<PREFERRED_M>–<MINIMUM_M> m)
> AND, mandatorily, an above-tolerance branch (> <MINIMUM_M> m). An advisory
> that only fires inside a band goes silent on exactly the bad readings it
> exists to catch. Do NOT emit a `constraint` / `validate` accuracy gate on the
> geopoint, and do NOT emit a separate adjacent `gps_accuracy_gate` question —
> the first is rejected by Nova, the second hard-fails `app-release-qa`'s
> constraint-locality check. State in your build report that the stated
> tolerance is ADVISORY, not enforced.
> INIT-SAFETY (load-bearing — do NOT skip): the hidden `lat` / `lon` /
> accuracy calculates that split the geopoint via
> `selected-at(<GEOPOINT_ID>, N)` MUST be guarded against an empty geopoint.
> CommCare evaluates ALL calculates eagerly at form-init
> (`FormDef.initAllTriggerables`) BEFORE any GPS is captured, so
> `selected-at()` on an empty (zero-length) geopoint throws a fatal
> `XPathException` and the whole form fails to initialize ("A part of your
> application is invalid" on device; caught by `app-release-qa`'s
> `commcare-cli play` gate, NOT by `validate_app` or `make_build`). Wrap every
> such calculate so it returns empty (or a sentinel) until the geopoint is set:
> `lat  = if(<GEOPOINT_ID> = '', '', selected-at(<GEOPOINT_ID>, 0))`,
> `lon  = if(<GEOPOINT_ID> = '', '', selected-at(<GEOPOINT_ID>, 1))`,
> `accuracy = if(<GEOPOINT_ID> = '', -1, number(selected-at(<GEOPOINT_ID>, 3)))`.
> The `-1` sentinel is what the advisory branches test against, so an
> un-captured geopoint shows no warning rather than a spurious one. (An
> accuracy `constraint` / `validate` on the geopoint itself is moot — Nova
> rejects it; see the gate section above.)

> Reproducer: malaria-itn-app/20260529-1124 Phase 3 — the baseline form's
> unguarded `selected-at(gps_raw, 0)` on `lat` threw at init and blocked the
> entire app from installing.

### init-safe-calculates

- **App:** Deliver (cross-cutting — applies to any form with capture-later
  calculates, not just GPS).
- **Trigger:** ANY hidden `calculate` that calls `selected-at()`, `substr()`,
  `regex()`, `number()`, or otherwise indexes/parses a value the FLW supplies
  later (a geopoint, a not-yet-answered question, a repeat-group reference).
- **Enforced by:** `app-release-qa` (`commcare-cli play` install-time gate) —
  an unguarded extraction is a fatal install-time error, invisible to
  `validate_app` and `make_build`.

**Brief paragraph (verbatim):**

> REQUIRED — Init-safe calculates (general rule): ANY hidden `calculate` that
> calls `selected-at()`, `substr()`, `regex()`, `number()`, or otherwise
> indexes/parses a value the FLW supplies LATER (a geopoint, a not-yet-answered
> question, a repeat-group reference) MUST guard against that source being
> empty at form-init, by wrapping it `if(<source> = '', <empty-or-sentinel>,
> <expr>)`. Every calculate runs at `initAllTriggerables` before any answer
> exists; an unguarded extraction over an empty source is a FATAL install-time
> error (the form never initializes), not a recoverable runtime one. This
> generalizes the GPS lat/lon case to every capture-later extraction.

**Addressing rule for every calculate (both apps):** a reference to
another question is written `#form/<id>`, never a bare `<id>` — Nova
persists a bare id as raw text with no error, so the reference silently
never resolves. Full rule + the two-call read-back check in
[`assessment-gate`](#assessment-gate) (ace#1119).

### data-quality-constraints

- **App:** Deliver
- **Trigger:** always — every data-capture instrument.
- **Parameters:** field-specific bounds drawn from the PDD's roster / counts
  (e.g. `<HH_MAX>` for household size). Cross-field relationships from the PDD's
  data model.
- **Enforced by:** `pdd-to-deliver-app-eval § Data-quality validation` — a
  capture instrument whose only constraints are a consent gate + one range caps
  the dimension at ≤3, with a 1.5-point deduction per whole missing constraint
  class (unbounded counts / unformatted phone / uncapped free text /
  **one-sided date bounds**), escalating to 2 points where a downstream
  programme rule does arithmetic on the unbounded date.

**Brief paragraph (verbatim):**

> REQUIRED — Data-quality validation by default: every numeric count field MUST
> carry a sensible bound `constraint` (e.g. household_size 1–<HH_MAX>);
> cross-field counts MUST be constrained against their parent (e.g.
> `under_5 <= household_size`); **every DATE field MUST carry bounds on BOTH
> sides** — an upper bound (typically `. <= today()` for a past event, or
> `. >= today()` for a future one) AND a plausible bound on the open side,
> derived from the programme's own window (its enrolment period, visit cadence,
> or recall horizon) and stated in your build report; any phone field MUST carry a
> format regex (e.g. `regex(., '^[0-9]{10,13}$')`); every free-text field MUST
> carry a character limit; every credit-bearing field (photo, GPS, consent) MUST
> be `required` with a `validate`. Do NOT ship a data-capture instrument whose
> only constraints are the consent gate and one range — unbounded counts and
> unformatted phones produce unusable field data, and a one-sided date bound
> lets a year typo pass and silently satisfy any downstream rule that does
> arithmetic on the field.

**Do NOT hard-code a window.** The plausible floor is programme-specific —
derive it from the PDD's stated cadence and disclose the derivation; `today() - 90`
is an illustration, not a default.

**Why a one-sided date bound is not cosmetic (ace#1788).** Live on
`bednet-check-2-visit/20260828-0629` (Deliver app `fd1eb8db-89c1-4626-accc-3a0123d7f522`):
the PDD specified `bednet_given_date` as "Required; today or earlier", the build
implemented exactly that — `validate: . <= today()`, no lower bound — and
`data_quality_validation` scored it **8.5**. Correct against the PDD, and still
wrong. That programme's rule R7 is *"leave at least three days between
registration and follow-up"*, enforced post-hoc off this very field. A worker who
types **2025**-08-14 instead of **2026**-08-14 — one keystroke, on a date most
workers enter by hand — produces a value that:

1. passes `. <= today()` (it is emphatically in the past),
2. is written to the case and shown in the follow-up case list, and
3. **trivially satisfies the three-day gap check**, because the gap now computes
   as ~365 days.

So the one integrity check standing behind R7 is silently defeated by a typo, and
nothing in the app, the eval, or `app-release-qa` can see it. The same shape
applies to any date-of-birth, date-of-last-visit or date-of-distribution field:
an unbounded past is exactly as wrong as an unbounded count, and **more**
dangerous when a downstream rule does date arithmetic on it — an unbounded count
yields obviously-bad data, an unbounded date yields a check that reports green.

### case-write-back

- **App:** Deliver
- **Trigger:** a case-UPDATE / follow-up form (Visit 2+, retention, monitoring)
  captures new observations.
- **Enforced by:** `pdd-to-deliver-app-eval § Capture fitness` (a write-nothing
  follow-up form is an explicit hard-gate) and the `app-connect-coverage`
  structural check.
- **Note:** this is the **opposite** of the Learn-app rule — Learn forms carry
  NO case blocks; Deliver follow-up forms MUST write back.

**Brief paragraph (verbatim):**

> REQUIRED — Follow-up / case-update forms MUST persist their observations to
> the case: every user-facing observation field on a case-UPDATE form
> (retention, change-since-last-visit, V2 readings) MUST be bound with
> `case_property_on` to the relevant case type. A case-update form that
> captures new observations but writes zero case properties is pointless — the
> change it observed is lost.

### structured-capture

- **App:** Deliver
- **Trigger:** an answer has an enumerable option set, or a numeric whose field
  reliability improves when bucketed, **or** the PDD spells the field as
  `select` / `lookup` / "choose from" / "from the registered <X>", **or** the
  field is a component of a Connect `entity_id`.
- **Enforced by:** `pdd-to-deliver-app-eval § Capture fitness` — ≥2 enumerable
  answers left as free `text` caps the dimension at ≤4.
- **Origin of the option-source rule:** dimagi-internal/ace#1136.
  `spark-facilitator/20260731-0656` (Deliver app
  `657a4bb7-fb2f-4a10-af43-8414707b2c43`) shipped **all four** PDD-declared
  select/lookup fields — `traditional_authority`, `group_village`, `village`
  ("select, from registered communities; required"), `community_id`
  ("select/lookup") — as free `text`. Only `district` survived as a real
  `single_select`, because its option set happened to be inline-enumerable from
  the source `.ccz`. Nothing in this library or in `pdd-to-deliver-app` said
  anything about **where options come from**, so an architect facing "select
  from registered communities" with no list in front of it degraded silently to
  `kind: text` and reported the form complete. `capture_fitness` scored 4.0.

**A PDD-declared select that ships as `text` is a DEFECT, not a degradation.**
The architect has a lookup-backed option source available today; there is no
"couldn't enumerate it" excuse. Two Nova tools do the whole job, and this
library is the only place ACE names them:

- **`get_lookup_tables({app_id | work_id})`** — lists the app Project's data tables and
  their columns, with the stable `tableId` / column ids you need. Call it
  **at most once per build, and only before authoring a select whose options
  are not in the PDD**, and read the result before deciding a field's kind.
  The catalog is PROJECT-WIDE: every ACE build shares the Project, so it lists
  every earlier build's tables (56 tables, ~35 KB per read, on 2026-10-17 —
  ace#3078). Only a table created for THIS RUN qualifies (by this build, or by
  this run's Learn build); never bind another opp's table. A table you create comes back with its ids from
  `create_lookup_table`, so you never need to re-list to find it.
  **The run id goes in the table's NAME** (`<RUN_ID> Services directory`),
  because the catalog records no creator or creation time and the name is the
  only mark a table can carry. `nova-app-lint --run-id` (`lookup-run-scope`,
  ace#3126) blocks any bind to a table whose name lacks it. The remedy is a
  fresh table for this run, never renaming one this run did not create.
- **`create_lookup_table({work_id, request_id, name, tag, columns, rows})`** — creates the
  table AND up to 5000 rows in ONE atomic write, returning every table, column
  and row id. It takes `work_id` for authority but is **not staged**: the table
  lands on the PROJECT at call time and `discard_work` does not undo it; only
  the field BIND is staged and needs `save_work`. So "no table exists yet" is not a reason to degrade a field:
  build the table. (Lookup ids are **UUIDv7**; a regex written for Nova's
  app/module/form/field uuids rejects them.)
- **`set_field_options_source({work_id, request_id, moduleUuid, formUuid,
  fieldUuid, source})`** — replaces a single/multi-select field's COMPLETE
  choice source in the candidate (save to ship it). `source` is either
  `{kind: 'inline', options: [{value, label}, …]}` with `label` a string and
  `value` a lowercase slug (≥2 options) or
  `{kind: 'lookup', tableId, valueColumnId, labelColumnId, filter?}` or —
  since 2026-10-08 (`voidcraft-labs/commcare-nova#728`) —
  `{kind: 'cases', caseType, labelProperty?, filter?}`, whose answers are case
  ids (see [`case-choice-attendance`](#case-choice-attendance)).
  It is a REPLACE, not a patch — there is no retained inactive source, so send
  the complete set. (`edit_field`'s `updates.optionsSource` takes the same
  `LookupOptionsSource` shape if you are already editing the field.)

Nova is **uuid-addressed** — `moduleUuid` / `formUuid` / `fieldUuid`, not
indexes. Resolve them from `get_app` / `get_module` / `get_form`, or in one
call from a semantic id with
`search_blueprint({query: '<field id>', app_id | work_id})`. Prefer it (or `get_field`) to `get_form` when you want one field
([`nova-authoring-rules`](#nova-authoring-rules) clause 9).

**When no suitable lookup table exists.** Do NOT fall through to `kind: text` —
that is the exact failure this rule exists to stop.

Read this first, because it decides the ladder below: ACE can build the table
(`create_lookup_table`) **and bind a select to it**. Both halves were confirmed
live on 2026-09-06 — `add_fields optionsSource`, `set_field_options_source` on
an existing select, and `edit_field` converting a `text` field all land a
`kind: 'lookup'` source, and `get_field` reads it back
(`voidcraft-labs/commcare-nova#545` closed COMPLETED 2026-09-02; ace#1886).
**So a lookup-backed select is the preferred rung, and inline is the fallback,
not the working route** — that ordering was inverted while the bind was
blocked, and inverting it back is the point of this change. Two things a build
must not skip: `set_field_options_source` refuses a `text` field
(*"is not a single- or multiple-choice field"*), so convert with `edit_field`
first; and the bind must be proven with a `get_field` read-back through
`verifyLookupBind`, because `add_fields` reports `"options": []` on a field
that IS correctly bound. Re-check with `scripts/probe-nova-fixtures.ts`
(resolve `$ACE_ROOT` first, per `skills/nova-capability-adoption`) — exit 0 is
the expected state, exit 2 means the bind regressed and rung 1 is unavailable
again. Full contract: `playbook/integrations/nova-integration.md § The fixtures
(Project data table) channel`.

In priority order:

1. **Build the table and bind to it** whenever the option set exists as DATA —
   a partner register in the run's `inputs/`, a source `.ccz`'s fixture XML, a
   roster file. `create_lookup_table` (columns + up to 5000 rows, one atomic
   write) then bind, then **verify with a `get_field` read-back AND a
   `get_lookup_table_rows` read through `verifyLookupBind`**. This rung was
   unavailable until 2026-09-06 and is now the default; a register that exists
   must never be retyped as an inline list, because that substitutes ACE's
   transcription for the partner's own codes.

   **The value column must be unique ACROSS THE WHOLE TABLE, not just within a
   filter partition (ace#2143).** Nova's `upload_app_to_hq` preflight refuses
   the entire app otherwise — *"A lookup-powered choice list uses activity_id
   for its saved values, but malawi_activities repeats the same value in
   several rows."* A partitioned register with one "Other (specify)" row per
   partition is the shape that trips it: the rows are unique to a worker and
   duplicated to the preflight. Either give each partition its own code
   (`s1_other` … `s7_other`, and widen the follow-up's `relevant` to
   `ends-with(activity, 'other')`) or hold a single shared row that the filter
   admits. `pdd-to-deliver-app § Step 4f` step 8 sweeps every lookup-backed
   select in the app for this, whoever built it.
2. **Enumerate inline** if the option set is knowable and bounded from the
   source material (the PDD, the inputs pack) but is NOT a partner register —
   `set_field_options_source` with `kind: 'inline'`. This is how `district`
   came through correctly on the run above. For a PDD-declared partner
   register this rung is withdrawn entirely (see `partner-option-register`).
3. **If the set is real but not in hand** (a roster of registered communities
   that lives with the LLO), ship a `single_select` over the values you
   DO have plus an explicit "Other" with a relevance-gated `_other` free-text
   follow-up — and record the field as a decision row (with `review_ask:
   recommended-confirmation` + `confirm_reason`) naming the exact table +
   value column + label column that needs to exist before go-live. A partially-enumerated select degrades gracefully; free text does
   not degrade, it just loses the constraint.
4. **Never** ship free `text` for a PDD-declared select without a decision
   row saying so. An unrecorded degradation is what made #1136 invisible until
   the eval caught it.

*(Build the table through **Nova**, not HQ. `create_lookup_table` puts it in
the app's own Project, where `get_lookup_tables` sees it immediately — verified
2026-09-01. ACE's `commcare_create_lookup_table` / `commcare_lookup_table_append_rows`
atoms act on a CommCare HQ project space and are for HQ-side work such as the
Connect Interviews bootstrap; do not reach for them to feed a Nova select.)*

**Free text must never feed a Connect `entity_id`.** `entity_id` is Connect's
dedup and payment grain (see `pdd-to-deliver-app § entity_id`), so an editable
free-text component of the key opens two failure modes at once: a typo mints a
SECOND payable delivery for the same real-world event, and two distinct
entities that share a name collapse into one. On the run above the operator had
to repoint the key mid-run from `village + date_of_meeting` to `community_id`
— which closed the name-collision mode only, because `community_id` was free
text too. A lookup-backed select closes both. If a key component cannot be made
a select, record it as a decision row naming the `entity_id` you shipped.

**Brief paragraph (verbatim):**

> REQUIRED — Structured capture over free text: any answer with an enumerable
> option set (who-sleeps-under-net, net condition, risk groups, how-obtained)
> MUST be a single- or multi-select, never free `text`; every "Other" option
> MUST have a conditional `_other` free-text follow-up (relevance-gated on the
> Other selection); prefer bucketed selects over raw integers where field
> reliability matters (net age as `<1 / 1–2 / 3–4 / 5+ / don't know`).
> OPTION SOURCES — read this before you type `kind: text`. When the PDD spells a
> field `select` / `lookup` / "choose from" / "from the registered <X>" and you
> do NOT have the option list in front of you, that is NOT permission to ship
> free text. Call `get_lookup_tables` FIRST (with your `work_id`), ONCE — it lists
> this app Project's data tables and columns with their stable ids. The Project is
> shared by every ACE build, so ignore every table not created for this run (never
> bind another opp's table), and don't re-list to find a table you created:
> `create_lookup_table` already returned its ids. Every table you create MUST
> carry the run id <RUN_ID> in its `name` (e.g. "<RUN_ID> Services directory");
> a bind to a table whose name lacks it fails ACE's lint gate. If a table of yours
> holds the option set, bind it with
> `set_field_options_source({work_id, request_id, moduleUuid, formUuid, fieldUuid, source:
> {kind: 'lookup', tableId, valueColumnId, labelColumnId}})`, then save. That call is an
> atomic REPLACE of the field's complete choice source (there is no retained
> inactive source), and Nova is uuid-addressed — resolve moduleUuid / formUuid /
> fieldUuid from `get_app` / `get_form`, or in one call from a semantic id via
> `search_blueprint({query, work_id})`. If NO table holds the set: enumerate the
> options inline with `set_field_options_source({… source: {kind: 'inline',
> options: [...]}})` when the set is knowable from the PDD or the source
> material; otherwise ship a select over the values you DO have plus an "Other"
> + relevance-gated `_other` follow-up, and name in your build report the exact
> table + value column + label column that still needs to exist. Degrading a
> PDD-declared select to `kind: text` SILENTLY is a build defect — if you must
> degrade, name the field and the reason in your build report. And never let free
> text feed a Connect `entity_id`: an editable key component means one typo
> mints a second payable delivery and two same-named entities collapse into one.

### section-timestamps

- **App:** Deliver
- **Trigger:** the PDD's success metrics reference visit-time, a time/cost
  model, or per-section duration.
- **Enforced by:** `pdd-to-deliver-app-eval § Capture fitness`.
- **Origin of the `format-date` rule:** ace#2935. ace#995's fix left the
  first timestamp as a bare `now()`; on `tekzal/20261013-2314` that field
  evaluated to `2026-10-15` with no time, and two openings of the form
  minutes apart produced the identical key
  `ace@dimagi-ai.com | 2026-10-15 | no` — up to a daily cap's worth of
  surveys payable as one. Nova's authoring guide names the cause (*"An
  unbound hidden field has text semantics; ordinary text conversion of
  now() can keep only its calendar date"*); `format-date(now(),
  '%Y-%m-%d %H:%M:%S')` read back from the saved app gave
  `2026-10-15 05:30:25` and `05:30:28` on successive openings.
- **Origin of the dependency rule:** ace#995. A bare `now()` **references no
  node**, and JavaRosa evaluates a calculate at form-init and thereafter only
  when a node it references changes — so every bare `now()` in a form resolves
  to the same instant. On `hh-poverty-targeting/20260727-1406` that made all
  five timestamps identical, `form_duration_seconds` permanently ~0, and the
  PDD's 6-minute duration floor **structurally unable to fire**. A fraud
  control that reads as configured in the PDD, the Work Order, the training
  deck and the Connect opportunity, and is inert in the built app.

**Brief paragraph (verbatim):**

> REQUIRED — Section timestamps: emit a hidden timestamp at the start of each
> major part of the encounter (and `today()` for visit_date) so the cost/time
> model can reconstruct per-part duration distributions. (Only when the PDD's
> success metrics reference visit-time or a cost model.)
> LOAD-BEARING — a bare `now()` NEVER RECOMPUTES. A calculate is evaluated at
> form-init and thereafter only when a node it references changes; `now()`
> references nothing, so every bare `now()` in the form records form-init time
> and they are all equal. Any duration derived from two of them is always zero,
> which silently disables every control that reads it. So every timestamp after
> the first MUST depend on the last answer of the part before it:
> `<part>_start_time = if(<last answer of previous part> = '', '',
> format-date(now(), '%Y-%m-%d %H:%M:%S'))`.
> Only the very first timestamp (`visit_start_time`) may skip that
> dependency — form-init IS its intended meaning — and it is still written
> `format-date(now(), '%Y-%m-%d %H:%M:%S')`, NEVER a bare `now()`.
> LOAD-BEARING — a bare `now()` in a hidden field RENDERS DATE-ONLY. An
> unbound hidden field has text semantics, and ordinary text conversion of
> `now()` keeps only the calendar date: the time is gone. A timestamp that
> reads `2026-10-15` cannot carry a duration, and any `entity_id` / key
> built from it collapses to ONE key per worker per day, so Connect pays a
> day's submissions as one. `format-date(..., '%Y-%m-%d %H:%M:%S')` keeps the
> time and still references no answer node, so the first timestamp is still
> evaluated once at form-init. Before emitting a duration-derived
> verification threshold (a duration floor, a per-part cap), trace it back to
> its two timestamps and confirm both can actually vary; if they can't, the
> threshold is decorative and belongs in your build report as an open item,
> not silently compiled.
> BRANCH CAUTION: an end-of-encounter timestamp anchored to the last question
> of the *payable* path is never reached on non-payable outcomes. If the PDD
> has non-payable branches, either anchor per-branch or state in your build
> report that duration is measured on completed encounters only — do NOT pick silently.

### payability-scoped-key

- **App:** Deliver
- **Trigger:** the PDD declares any submission to the Deliver form
  **non-payable** — a did-not-happen branch, a screening-only visit, an
  ineligible-household record, a meeting type that isn't paid work.
- **Enforced by:** `pdd-to-deliver-app-eval § Connectify wiring (b2)`; the
  CAPPED INDEX half by `app-release-qa § Step 4` via
  `lib/payable-cap-arithmetic.ts` (`checkPayableCapArithmetic`, ace#2148).
- **Origin:** ace#969. `entity_id` is Connect's dedup grain, and the brief
  derived it from the PDD's `duplicate-detection-key` — the *identity* fields —
  alone. On a form that records both payable and non-payable events, the
  non-payable submission mints the key first and the real payable visit then
  dedups against it. The FLW is structurally blocked from being paid for work
  they actually did, and the form's own closing text typically tells them to
  record both. Sibling of [`section-timestamps`](#section-timestamps)'s BRANCH
  CAUTION — same blind spot (non-payable branches), different mechanism.

**Brief paragraph (verbatim):**

> REQUIRED — Payability-scoped `entity_id`: when a SUBSET of submissions to
> this form is non-payable, the payability discriminator MUST be a component of
> `entity_id`. Derive the key from the PDD's **paid-unit definition**, not only
> its `duplicate-detection-key` identity fields — the key must be unique per
> *payable* event so a non-payable submission occupies a different key space
> and cannot consume the payable one. Put the discriminator INSIDE the
> `concat(...)`, never as a separate `{ kind: "text" }` part between two
> references (a bare separator parses as XPath subtraction). A dedup key of
> (community, date) on a form recording both committee and community meetings
> becomes `concat(/data/community_code, '-', /data/meeting_date, '-', /data/meeting_type)`.
> The discriminator is a key component, so the no-free-text rule applies to it:
> it MUST be a select. If the non-payable set cannot be expressed as a form
> field, do NOT ship the identity-only key silently — state in your build
> report that non-payable submissions share the payable key space, and name the
> field that would fix it.
> PRECEDENCE (ace#1434) — when the PDD **pins an identity-only `entity_id`
> grain** (typically in § Program Parameters, often marked source-pinned and
> "not to be re-litigated per run") AND a non-payable branch exists, **the
> discriminator wins.** Ship the payability-scoped key and disclose the
> override as a NAMED deviation at the Phase 3 boundary; state in your build
> report which payable-grain invariant is preserved. The two are not symmetric:
> honouring the pin ships a build that is wrong in the field — the non-payable
> submission mints the key first and the real payable visit dedups against it,
> so the worker is blocked from payment for work they did (#969) — whereas
> honouring the discriminator leaves the PDD out of date, which is a disclosure
> problem, not a payment problem. "Source-pinned" binds against per-run
> re-litigation on TASTE; it does not bind against a correctness preventer.
> Use `resolveEntityIdGrain()` in `lib/entity-id-precedence.ts` rather than
> re-deciding — the same opportunity resolved this two different ways on two
> consecutive runs.
> REQUIRED WHEN THIS SHIPS: a payability-scoped key only delivers its benefit
> if Phase 4 applies a verification rule rejecting the non-payable predicate.
> Without one, the run's daily payable cap decides, and a worker whose first
> follow-up of the day was a refusal can STILL be blocked — the #969 failure
> one layer down. So name the required Phase-4 predicate in the residual list,
> and fail loud if the PDD names a predicate no Phase 4 step applies.
> REQUIRED WITH THE KEY — the DISPLAY NAME must distinguish what the key
> distinguishes. `entity_id` is what Connect dedups on; `entity_name` is what
> the WORKER reads on their completed-work and invoice views, and nothing
> above constrains it — so a build that scopes the key and derives the label
> from the identity fields alone (the default construction in
> `pdd-to-deliver-app`) mints two entities on one worker-day that are
> byte-identical on screen: one approved, one rejected by the Phase-4
> predicate, with nothing on either row saying which encounter it was or why
> one failed. So whenever the discriminator enters `entity_id`, `entity_name`
> MUST also distinguish the non-payable branch — carrying the same
> discriminator, or any other answered field that differs across it. The exact
> display string is the author's call: this is a distinguish-and-disclose
> requirement, **not a mandated format**. If no available field can
> distinguish them, do NOT ship indistinguishable names silently — say so in
> your build report next to the key you shipped, exactly as for a key that
> cannot be scoped. (ace#1958, observed on `bednet-check-2-visit/20260902-1555`:
> `entity_key` carried `consent_confirmed`, `entity_label` did not.)
> CAPPED INDEX — the key GROUPS over-cap encounters; it does NOT stop them
> being paid (ace#2512). A per-entity cap ("at most 3 paid meetings per FCAP
> step") puts a CLAMPED counter in `entity_id`: a fresh index per payable
> encounter up to the cap, then the same index forever, so the over-cap
> encounters land on an existing CompletedWork. But with the `duplicate` flag
> off — always, on ACE opportunities (`connect_set_verification_flags` refuses
> it, ace#1013) — Connect resets a repeat key to `pending`, auto-approves it,
> and `payment_accrued` counts it again (`processor.py` `clean_form_submission`;
> `models.py` `CompletedWork.payment_accrued`, "Includes duplicates"; see
> `playbook/integrations/connect-api.md § A repeated entity_id is PAID AGAIN`).
> So the cap MUST ALSO be enforced Connect-side: the form computes
> `payable_slot` (`yes` only for an in-cap payable encounter), and Phase 4
> adds a `form_field_rules` row requiring `payable_slot = yes`, so an over-cap
> record is flagged and never auto-approved. Name that rule in the residual
> list exactly as for the non-payable predicate above. The clamped key stays,
> as belt-and-braces grouping — and the clamp constant is still NOT the cap
> (ace#2148). The invariant nobody states is the TIMING of the counter: **a `casedb` read is
> the state BEFORE this submission, because the case property is written on
> submit.** So `min(<casedb count>, cap)` admits `cap + 1` distinct keys, not
> `cap` — the (cap+1)-th encounter mints an index that has never existed and
> Connect pays it. Two correct spellings, sharing no constant:
> `if(<casedb count> >= <cap>, <cap - 1>, <casedb count>)` (indices 0..cap-1)
> and `min(<casedb count> + 1, <cap>)` (indices 1..cap). Both have shipped.
> The app's own `is_payable` flag does NOT save you — Connect never reads it —
> so a build can have a correct `is_payable` and an over-paying key, which is
> exactly what ace#2148 was. Do not eyeball this: trace the first `cap + 1`
> submissions and confirm the last one lands on an index an earlier one already
> used, or run `checkPayableCapArithmetic()` in `lib/payable-cap-arithmetic.ts`,
> which does that trace mechanically over the released form.
> SCOPE: this closes the slot-consumption mode only. A non-payable record still
> mints a CompletedWork on its own key until Layer A verification rejects it —
> the `deliver_unit` marker carries no relevance condition, which is upstream
> of ACE. And a REJECTED visit still counts toward `max_daily` / `max_total`
> (the counts exclude only `over_limit` and `trial`), so record kinds the
> design never pays for (committee meetings, did-not-happen reports) belong on
> a SEPARATE form with no `deliver_unit` marker — or the payment unit's caps
> must be sized for them. Sized for payable units only, they let unpaid
> records exhaust `max_total` and later payable visits go `over_limit`
> (ace#2512: on the spark-facilitator design, ~week 10 of 13).

### embedded-bc-script

- **App:** Deliver
- **Trigger:** the PDD specifies a behavior-change / read-aloud segment to be
  delivered verbatim.
- **Enforced by:** `pdd-to-deliver-app-eval`.

**Brief paragraph (verbatim):**

> REQUIRED — Embed any verbatim read-aloud / behavior-change script in-form as
> a `label`, not as something the FLW must recall from the Learn app. If the
> PDD specifies a BC segment to be delivered verbatim, the exact script text
> goes in the Deliver form.

### assessment-gate

- **App:** Learn
- **Trigger:** the PDD specifies a readiness / competency gate before delivery.
- **Parameters:** `<THRESHOLD>` (passing percentage, e.g. `80`).
- **Enforced by:** `pdd-to-learn-app-eval § assessment_gating` — a label-only
  curriculum + one trivial quiz with an unconditional pass message is a
  hard-fail.
- **Architecture note:** the Deliver-unlock gate is enforced **Connect-side**
  (Connect reads the assessment completion). Do NOT enforce it via in-app
  case-property sequential unlock — Learn forms carry no case blocks. The
  in-app job is a genuine pre/post assessment plus an honest pass/fail
  experience. (`user_score` is a percentage 0–100; see
  `pdd-to-learn-app § user_score MUST be a PERCENTAGE`.)

**MANDATORY — write every cross-field reference as `#form/<id>`, never a
bare `<id>`** (dimagi-internal/ace#1119). Until 2026-09-27, `edit_field` with
`calculate: "if(q1 = 'c', 1, 0)"` persisted `q1` as raw text and did not
error. Since `voidcraft-labs/commcare-nova#693` a bare id is **refused** (*"Unknown or
ambiguous reference: q1. Use #form/<full-path> for an answer…"*, observed live
2026-09-28), which makes the class loud — but only if the caller reads the
refusal. `if(#form/q1 = 'c', 1, 0)` resolves correctly. Because every
`qN_score` is `if(qN = '<key>', 1, 0)` and `user_score` sums those refs,
a single re-authoring pass that drops the `#form/` prefix silently
breaks the whole scoring chain — `get_app` still shows every field, the
build still succeeds, `make_build` still passes, and the FLW's score is
wrong. Same rule applies to a `relevant` / `constraint` referencing
another question. Inside a group or repeat the reference is the FULL path,
`#form/<group>/<field>` ([`nova-authoring-rules`](#nova-authoring-rules) clause 2).

**EXACTLY ONE form in a Learn app may carry `connect.assessment`
(dimagi-internal/ace#1131).** Connect stores a single `passing_score` per
`CommCareApp` (`opportunity/models.py`, set once via `learn_app_passing_score`),
and `process_assessments` runs for **every** submitted form block carrying
`user_score`, setting `passed = score >= app.passing_score`. Every Connect
surface that asks "has this worker passed?" then uses **any-passed** semantics
— `assessment_exists_subquery(passed=True)` in `opportunity/helpers.py`,
credentialing in `users/user_credentials.py`, the `passed` count in
`opportunity/models.py`. There is no per-form distinction anywhere in the
platform.

So a pre-test carrying `connect.assessment` **is a gating instrument**, whatever
its intro copy says. A worker who has opened no module can submit the baseline
bank, score above the threshold, and be recorded `passed=True` — measured live
at 0.85 against an 80 gate. The pre-test's own "this is not the gate" reassurance
is contradicted by the platform, and the FLW is the one who pays for it.

The pre-test still belongs in the Learn flow: give it `connect.learn_module` so
Connect shows it and counts its completion, and compute `user_score` internally
for its own baseline result labels. Just never hand that score to Connect.
Note that `app_xml.py` does NOT extract assessments from the CCZ (only module /
deliver / task), so this is **submission-time** behaviour — CCZ marker-presence
QA cannot see it, which is why `app-release-qa` checks marker CARDINALITY
instead.

**Read back after any pass that rewrites scoring calculates.** Two tool
calls, and it converts a silent class into a checked one: after the
`save_work`, `get_field({app_id, …})` on one `qN_score` and on `user_score`,
then assert each returned `calculate` string references the question as
`#form/<id>` (reads return the authored text, e.g.
`"if(#form/q1 = 'c', 1, 0)"`). If it does not, re-issue the `edit_field`
with the `#form/` prefix, save, and re-read before moving on. Cheap enough to run every
time; do not skip it because the app "looks right" structurally.

**Brief paragraph (verbatim):**

> REQUIRED: When the PDD specifies a readiness gate before delivery, the
> assessment must be a real competency gate: (a) build a **pre-test AND a
> post-test** with distinct item banks (pre-test surfaces baseline; post-test
> is the gate); (b) include enough scored items to actually test the curriculum
> — roughly **≥1 item per module/major topic**, not 5 items for a 5-module
> course — and **when the PDD names the required topics, the GATING bank must
> cover THOSE topics, at whatever per-topic minimum the PDD states.** Write the
> PDD's topic list down, map every gating item to one of them, and check the
> counts before you ship. A topic taught in the curriculum but tested only in
> the non-gating pre-test is NOT covered by the gate: the worker can certify
> without ever being examined on it. If you deliberately re-allocate the gate
> toward harder-to-guess topics (a legitimate trade — it raises discrimination),
> the topics you moved OUT must be named in your build report as a reduction in
> what the certificate certifies, never left implicit; (c) compute `user_score`
> as a percentage (per the rule above) and
> wire it to `connect.assessment` at the PDD's threshold (<THRESHOLD>) so
> Connect enforces the Deliver-unlock gate — **on the POST-TEST ONLY. The
> pre-test MUST NOT carry a `connect.assessment` block** (see the
> exactly-one-gating-instrument rule below); give it `connect.learn_module`
> only, and let it compute its own internal `user_score` for its baseline
> result labels; (d) the result screen MUST be
> **conditional on the score** — a pass `label` relevant when
> `#form/user_score >= <THRESHOLD>` AND a separate fail/retry `label` relevant
> when below — NOT an unconditional "Well done!" that fires regardless of the
> score; (e) give a failing FLW retry guidance that **MUST NOT contain the
> correct answer** — not the correct option's label text, not a paraphrase that
> uniquely identifies it. Point the worker back at the MODULE CONTENT instead:
> the point of a fail message is to send them to the teaching, not to
> substitute for it. Without this clause the natural authoring of "retry
> guidance" re-teaches by restating the right answer and then invites another
> attempt — and with no attempt limit, a worker who fails once is shown the
> answer and passes on attempt 2, leaving the `user_score >= <THRESHOLD>`
> wiring intact and completely inert (dimagi-internal/ace#1041; shipped through
> two runs, including one promoted to golden). Do NOT try to enforce the gate
> via in-app case-property sequential unlock — Learn forms carry no case blocks;
> the gate is Connect-side. The in-app job is a genuine pre/post assessment
> plus an honest pass/fail experience.

### app-language-layer

- **App:** Learn **and** Deliver.
- **Trigger:** the PDD names a working language other than English.
- **Parameters:** `<LANGUAGE>` (the PDD's named working language), `<CODE>` (its
  CommCare language code).
- **Enforced by:** `pdd-to-{learn,deliver}-app-eval § language_conformance`.
- **Standing decision (Jon, 2026-08-17): English is always the source language
  and the review surface; a named working language is added on top as a real
  per-language layer.** Nova shipped a genuine translation channel over the
  weekend of 2026-08-16/17 — six atoms, itext-shaped — re-verified live against
  `tools/list` on **2026-08-17**: **95 tools, up from 81 on 2026-08-14**. ACE
  now uses it. The English-only period (2026-08-14 → 2026-08-17, ace#1391) is
  over. The inline-stacking period before it (2026-07-30 → 2026-08-14, ace#968)
  stays retired — **inline stacking never comes back.** It was a fake when there
  was no channel; it is indefensible now that there is one.

**The six atoms** — `get_languages`, `get_translatable_content`, `add_language`,
`update_language`, `remove_language`, `update_translations` — are on
`nova-architect-autonomous`'s allowed-tool list AND on ACE's own Nova MCP
surface. Read their live schemas from Nova's `tools/list`; do not
paraphrase them into a skill.

> **"ACE-direct"** means a call ACE makes on its own Nova MCP surface, as
> opposed to one the autonomous architect makes inside `/nova:autobuild`.
> The distinction is about WHICH agent holds the connection, not about
> dispatch depth.

**WHO authors the translations: ACE-direct, never the architect
(ace#1556).** This is the load-bearing correction of 2026-08-23, and it is a
mechanism fix, not a reversal of Jon's 2026-08-17 decision — that decision
("translations are authored by ACE") is exactly what the old wiring failed to
execute, because it delegated the authoring to a subagent whose own operating
prompt forbids it.

Nova's architect operating prompt — read verbatim off disk from the installed
plugin at `nova/1.27.0/skills/autobuild/SKILL.md` (also `1.26.0`, and the same
sentence appears in `agents/nova-architect-autonomous.md`) — says:

> Never treat your own language fluency as a substitute or bulk-translate
> self-generated text through `update_translations`. Only save target text
> supplied by the user: page `get_translatable_content` to completion,
> preserve typed `protectedParts`, and write at most 50 distinct stable unit
> IDs per atomic call. … never mark copied or machine-authored text reviewed
> on the user's behalf.

An `/ace:run` supplies no human-authored target strings, so a brief that told
the architect to author them asked for the one thing that clause rules out.
The architect declined, correctly, and the language step became a silent no-op:
`spark-facilitator/20260820-0817`, Learn app `64ec7be2-e9a4-49c5-8151-3dca69f9b879`,
PDD working languages `nya` + `tum` — final `get_languages` reported **207
units `needs-review`, 0 ready in BOTH targets**, i.e. every unit still the
copied English string, presented to a worker under the language's name. That
is a false affordance, and it shipped on every multilingual build.

The fix is the **ownership split** below. It resolves the conflict rather than
arguing with it: the clause constrains the ARCHITECT's self-generated text, and
ACE — the caller, the "user" in that sentence — supplies the target text.
Nova's platform contract already anticipates this: writes from ACE are
auto-tagged `origin: "ai"` and land `needs-review`, so provenance stays honest
by construction and nothing is marked reviewed on anyone's behalf.

| | Architect (inside `/nova:autobuild`) | ACE (direct, after the build returns) |
|---|---|---|
| English source content | **owns it** — every string, final | reads it |
| `add_language` / `update_translations` | **never calls them** | **owns them** |
| `get_languages` verification | reports what it sees | gates on `out-of-date` = 0 |

**Contract facts, each proven live on 2026-08-17 against a scratch Nova app
(`b4e2c8fd`, since deleted) — observed, not inferred:**

| Fact | Consequence for the build |
|---|---|
| An app is born `sourceLanguage: en`, `defaultLanguage: en` | English is the substrate. Never relabel or remove it |
| `add_language({language, copyFrom})` **copies** source strings — `origin: copied`, `review: needs-review`. It does NOT translate | Adding a language alone ships an English app wearing a second language's name |
| Automatic translation covers only a checked-in **57-language set**, and **no MCP atom triggers it**. Chichewa/Nyanja returns `status: not-evaluated` | Translations are **authored by ACE** via `update_translations`. Assume no machine-translation service exists |
| `needs-review` translations **ARE served to workers** (`effective` = the translation) | `review` is bookkeeping, **not a publish gate**. Nothing withholds unreviewed text |
| Editing an English string demotes its translation to `out-of-date`, and `effective` **falls back to the English source** | **Translate LAST.** A mid-build language add is silently undone by every later edit |
| `update_translations` needs an exact `expectedSourceFingerprint`; max 50 units per call | Read `get_translatable_content` immediately before writing; page with `nextCursor` |
| Since `voidcraft-labs/commcare-nova#693`, a translation `value` is a plain STRING for every unit (the `{parts}` prose shape is retired) | Preserve `{{field_id}}` insertions exactly as the source carries them |
| A language is an identity OBJECT `{language, script?, region?}` — ISO 639-3 (`nya`, `eng`), never a two-letter or combined code string | Two-letter and macrolanguage codes are refused with the identifiers to use instead |
| `add_language` / `update_translations` are STAGED private-work edits | Nothing ships until `save_work` answers `saved: true`; `get_languages({app_id})` after the save is the gate |
| ACE's writes are auto-tagged `origin: "ai"` | Provenance is recorded for you. Never claim a human review you did not do |

**Build order — the load-bearing rule.** Steps 2–4 are ACE's, run ACE-direct
after `/nova:autobuild` returns AND after every ACE-direct English repair step in
the build skill has finished. Nothing may edit an English string after step 3.

1. **Architect:** build the **entire** app in English. Every string, final.
   The architect adds NO language and calls NO language atom.
2. **ACE-direct:** only once the English is settled and the app has passed
   its build checks, add the language:
   `add_language({language: {language: <CODE>}, copyFrom: {language: 'eng'}})`.
3. **ACE-direct:** page `get_translatable_content({language: {language: <CODE>}})` to
   completion and author real `<LANGUAGE>` values through
   `update_translations`, echoing each unit's current `sourceFingerprint`.
4. **ACE-direct:** re-read `get_languages`. **`out-of-date` must be 0 at
   hand-off.** A non-zero count means the English moved after step 3:
   re-translate those units rather than shipping them.

Inverting steps 1 and 2 is precisely the failure this rule prevents — the copy
lands, editing continues, every edited string silently reverts to English, and
the coverage counts still look populated. Putting steps 2–4 wholly outside the
architect's turn is what makes translate-LAST structural rather than a request.

**English stays the runtime default — CONFIRMED by Jon, 2026-08-17.**
`defaultLanguage` remains `en` and `<LANGUAGE>` is a selectable target. Jon's
words: *"all screenshots for review for now should stay english."* So this is a
settled call for the current REVIEW posture, not an unreviewed default and not a
limitation — do not re-raise it as an open question. It stays ONE atom to change
(`update_language action: 'set-default'`) if a live deployment later needs the
worker's language first; the reason to hold it is that `needs-review` text is
served live, so making an ACE-authored language the first thing an FLW sees is a
product decision, not a build detail. Practical consequence to keep in mind:
**Phase 6 screenshots and every review artifact render in English**, which is
what makes a run reviewable by Dimagi staff who do not read the working
language.

**What this asks of the English.** Unchanged, and now doubly load-bearing —
English is both the fallback every `out-of-date` unit resolves to AND the text
every translation is derived from. Keep source sentences SHORT, plain and
concrete; no idiom, no clauses stacked three deep. A convoluted English sentence
yields a convoluted translation *and* a convoluted fallback.

**Never inline-stack.** Do not author `English / <LANGUAGE>: …` labels, do not
put a translation in parentheses after the English, and do not add a
language-selector *question*. Language choice is CommCare's own runtime
affordance once the app carries real languages. Systematic stacking is
`language_conformance ≤ 3 → fail`.

**Record in the build summary's `## Build notes`:** the working language and its code, the coverage
counts from the final `get_languages`, and one line stating that the
translations are ACE-authored (`origin: ai`) and carry `needs-review` until a
speaker of `<LANGUAGE>` reviews them — a normal ACE review obligation, exactly
like the English copy, not a special gate.

**ACE's ACE-direct recipe (steps 2–4 above).** Run it in the build skill after
every English-editing step has completed, immediately before the summary is
written. `pdd-to-learn-app § 4e` and `pdd-to-deliver-app § 4m` are the two
homes; both are thin wrappers over this recipe.

`<CODE>` is the ISO 639-3 identity (`{language: 'nya'}`), never a two-letter
code. Steps 1–3 run in ONE private work on the app (`begin_work({app_id,
request_id})`); every write carries `work_id` + a fresh `request_id`.

1. `get_languages({work_id})` — confirm English is still `sourceLanguage` and
   that `<CODE>` is not already present. If it is present (a rerun), skip the add.
2. `add_language({work_id, request_id, language: {language: <CODE>},
   copyFrom: {language: 'eng'}})`.
3. Loop until `nextCursor` is absent: `get_translatable_content({work_id,
   language: {language: <CODE>}})` → author real `<LANGUAGE>` values for every
   unit in the page → `update_translations({work_id, request_id, language,
   updates})` with at most **50** `{operation: 'set', unitId, value,
   expectedSourceFingerprint}` entries per call, echoing each unit's just-read
   `sourceFingerprint`. `value` is a plain string for every unit; preserve
   every `{{…}}` insertion exactly as the source carries it. Keep sibling choice labels semantically distinct — a
   translation that collapses two options destroys an assessment item's
   discrimination.
3b. `save_work({work_id, request_id, expected_revision})` — **require
   `saved: true`**. A refused or stale save answers as data, not an error, and
   unsaved translations ship nothing.
4. `get_languages({app_id})` again, AFTER the save. Record the counts. **`out-of-date` must be 0
   and `missing` must be 0.** Non-zero `out-of-date` means an English string
   moved after step 3 — re-run step 3 for those units. Never mark anything
   reviewed; `needs-review` is the correct resting state for ACE-authored text.

If any step cannot complete, fail loud with the counts rather than writing a
summary that claims a language layer the app does not carry. A partially
authored layer is the false affordance ace#1556 was filed about: the units left
`origin: copied` are English strings wearing `<LANGUAGE>`'s name, and the
worker cannot tell them apart from real translations.

**Brief paragraph (verbatim) — Deliver:**

> REQUIRED: Build every user-facing string (module names, form names, labels,
> choices, hints, help, validation messages) in **English, and only English.**
> English is the app's source language and stays the runtime default.
> **Do NOT add any language and do NOT call `add_language`,
> `update_language` or `update_translations`** — even though the PDD names
> <LANGUAGE> as the working language, and even if you are asked to make the app
> multilingual. ACE adds the <LANGUAGE> layer itself, at its own level, after
> this build returns and after its own English repair passes have finished;
> your operating instructions are right that self-generated target text is not
> yours to save, and the split exists so that neither of us has to break its
> own contract (ace#1556). Adding a language now would also be silently undone:
> every English string you edit afterwards demotes its translation to
> `out-of-date`, which falls back to English.
> **Do not stack languages inline.** No `English / <LANGUAGE>: …` labels, no
> parenthetical translations, no language-selector question. Stacking fails
> `language_conformance` at the eval gate.
> Keep the English SHORT, plain and concrete — it is both the translation source
> and the fallback for every stale unit. State in your build report that the
> app is English-complete and carries no language layer yet.

**Brief paragraph (verbatim) — Learn:**

> REQUIRED: Build every user-facing string (module names, form names, labels,
> choices, hints, assessment items and their option labels) in **English, and
> only English.** English is the app's source language and stays the runtime
> default.
> **Do NOT add any language and do NOT call `add_language`,
> `update_language` or `update_translations`** — even though the PDD names
> <LANGUAGE> as the working language, and even if you are asked to make the app
> multilingual. ACE adds the <LANGUAGE> layer itself, at its own level, after
> this build returns and after its own English repair passes have finished;
> your operating instructions are right that self-generated target text is not
> yours to save, and the split exists so that neither of us has to break its
> own contract (ace#1556). Adding a language now would also be silently undone:
> every English string you edit afterwards — assessment re-keys included —
> demotes its translation to `out-of-date`, which falls back to English.
> **Do not stack languages inline.** No `English / <LANGUAGE>: …` labels, no
> parenthetical translations, no language-selector question. Stacking fails
> `language_conformance` at the eval gate.
> Keep the English SHORT, plain and concrete — it is both the translation source
> and the fallback, and assessment stems are read repeatedly. State in your
> build report that the app is English-complete and carries no language layer
> yet.

---

## Standing build-settings components (added 2026-06-25)

> **Scope note.** The components below differ in kind from those above: they are
> app- and form-level **build settings** (naming, menu display, end-of-form
> navigation, photo appearance, assessment form Display Conditions, terminology),
> not field/calculate/constraint patterns. Several are CommCare-HQ settings that
> Nova's documented MCP tools (`update_app` / `update_form` / `edit_field`, all
> staged private-work edits since `voidcraft-labs/commcare-nova#693`) do
> not surface — they are emitted as brief instructions on the understanding that
> Nova's autonomous architect can apply them. The first Learn + Deliver test
> build is the gate that confirms (a) Nova actually applies each setting and
> (b) the result is readable so the matching eval dimension can enforce it.
> Eval dimensions marked **(NEW)** are pending addition to the eval skills.

### learn-app-naming

- **App:** Learn
- **Trigger:** always.
- **Enforced by:** `pdd-to-learn-app-eval § naming_convention` (NEW) — a Learn
  app whose name omits "Learn app" is a hard-fail.

**Brief paragraph (verbatim):**

> REQUIRED — App naming: the app's display name MUST contain the words
> "Learn app" (e.g. "<PROGRAM> Learn app"). Do not ship a Learn app whose name
> omits "Learn app".

### end-of-form-previous

- **App:** Learn
- **Trigger:** always — every form.
- **Enforced by:** `pdd-to-learn-app-eval § form_navigation` (NEW) — any form
  whose end-of-form navigation is not "Previous Screen" is a hard-fail.
- **HQ surface:** Form Settings > End of Form Navigation = "Previous Screen"
  (Nova post-submit target `previous`).

**Brief paragraph (verbatim):**

> REQUIRED — End of Form Navigation: EVERY form's "End of Form Navigation"
> setting MUST be "Previous Screen" (CommCare HQ: Form Settings > End of Form
> Navigation > "Previous Screen"; equivalently, post-submit returns to the
> previous screen). Do not leave any form on the default app-home / module
> navigation.

### assessment-display-lifecycle

- **App:** Learn
- **Trigger:** the app has BOTH a pre-assessment and a post-assessment form.
- **Parameters:** `<THRESHOLD>` (passing percentage, e.g. `80` — the same value
  wired in [`assessment-gate`](#assessment-gate)).
- **Enforced by:** none — see status. The Connect-side gate is enforced by
  [`assessment-gate`](#assessment-gate) (`pdd-to-learn-app-eval § assessment_gating`).
- **Status — WON'T-DO as a Display Condition (decided 2026-07-15).** The
  2026-06-25 Learn build (`dMtqjjKy8mGKTlkZgREH`) plus the 2026-07-15 spike
  confirmed this is not expressible: a CommCare form Display Condition
  (`form_filter`) can only test case/session state, and ACE Learn apps are
  case-less by hard rule (`assessment-gate`; `pdd-to-learn-app` "no `<case>`
  blocks"), so there is no app-readable "completed" signal for the condition to
  read. The intended behavior (shown-once / gated / hidden-after-pass) is already
  delivered **Connect-side** via `assessment-gate` + Connect's native
  module-completion tracking. **This component is deprecated** and has been
  removed from the `pdd-to-learn-app` emit-checklist; it is retained here for
  provenance. See `docs/superpowers/specs/2026-06-25-post-build-hq-settings-automation.md`.
- **Superseded by:** [`assessment-gate`](#assessment-gate) — it builds the real
  pre/post test, scoring, and Connect wiring, and Connect enforces the gate. The
  "shown-once / hidden-after-pass" experience is a Connect module-completion
  behavior, not a CommCare Display Condition.

**Brief paragraph (verbatim):**

> REQUIRED — Assessment form display lifecycle, enforced via CommCare form
> Display Conditions (set on each assessment form's settings):
> (a) the Pre-assessment form's Display Condition MUST make it appear only until
> it has been completed once — after the FLW submits it, it is hidden and does
> not show again;
> (b) the Post-assessment form's Display Condition MUST evaluate true ONLY after
> the Pre-assessment has been completed (it stays hidden until then);
> (c) once the Post-assessment has been completed AND the FLW has met the
> passing score (<THRESHOLD>), the Post-assessment's Display Condition MUST
> evaluate false so it never shows again.
> Implement all three as explicit form Display Conditions — do not rely on menu
> ordering or a manual step.

### grid-menu-display

- **App:** Learn + Deliver
- **Trigger:** always (every app).
- **Enforced by:** applied post-build by the `app-hq-settings` skill
  (`commcare_set_menu_display` per module + `commcare_set_app_menu_display`
  per app); verified from the raw app doc (`GET /apps/source/<build_id>/`,
  session-cookie auth) by `app-release-qa` — NOT from `suite.xml`, which
  carries no style attribute (ace#1009).
- **HQ surface:** App Settings > Advanced Settings > set "Modules Menu Display"
  AND "Forms Menu Display" to "Grid", then save & publish.
- **Status (completed 2026-07-30, dimagi-internal/ace#1082):** the component is
  THREE fields, all now applied by `app-hq-settings` (Phase 3 Step 2.65):
  app-level `use_grid_menus: true` (the root module menu) + app-level
  `grid_form_menus: 'some'` (without which the suite generator IGNORES
  per-module styles — HQ `suite_xml/sections/menus.py:86-92`) via the
  `commcare_set_app_menu_display` atom (`edit_app_attr/<app_id>/all/` +
  JSON `{"hq": {...}}`), plus per-module `display_style: 'grid'` via
  `commcare_set_menu_display`. History: 2026-07-17 shipped only the
  per-module half; spark-facilitator/20260730-1718 observed
  `use_grid_menus: false` + `grid_form_menus: 'none'` on both live apps —
  confirmed-separate fields, and the shipped per-module grids were inert.
  App-level atom live-validated 2026-07-30 against those apps.
  `app-release-qa` BLOCKER-gates all three fields.
- **DO NOT BRIEF THIS (dimagi-internal/ace#1632).** This component is applied
  entirely HQ-side, post-build. Nova's authoring surface exposes no
  menu-display-format control, so the Brief paragraph below MUST NOT be emitted
  into a `/nova:autobuild` brief by `pdd-to-learn-app` / `pdd-to-deliver-app` —
  the architect can only search for an atom that does not exist and then report
  an "unmet requirement", polluting the run's recorded deviations (live on
  `bednet-check-2-visit/20260825-1310`). It is kept below as the statement of
  intent that `app-hq-settings` implements and `app-release-qa` gates.
  **General rule for this library:** when a component's **Enforced by** names a
  post-build skill rather than a build-time eval dimension, it is NOT briefed —
  mark it with a `DO NOT BRIEF THIS` bullet the same way, and keep it out of the
  build skills' emit-checklists.

**Brief paragraph (verbatim)** — reference only; NOT emitted into any Nova
brief (see the DO NOT BRIEF THIS bullet above)**:**

> REQUIRED — Grid menu display: the app MUST present BOTH its module/menu list
> and its form list as a GRID, not a list. In CommCare HQ: App Settings >
> Advanced Settings > set "Modules Menu Display" and "Forms Menu Display" both
> to "Grid". Applies to every app (Learn and Deliver).

### deliver-app-naming

- **App:** Deliver
- **Trigger:** always.
- **Enforced by:** `pdd-to-deliver-app-eval § naming_convention` (NEW) — a
  Deliver app whose name omits "Deliver app" is a hard-fail.

**Brief paragraph (verbatim):**

> REQUIRED — App naming: the app's display name MUST contain the words
> "Deliver app" (e.g. "<PROGRAM> Deliver app"). Do not ship a Deliver app whose
> name omits "Deliver app".

### live-photo-capture

- **App:** Deliver
- **Trigger:** any image / photo capture question.
- **Enforced by:** ensured post-build by `app-hq-settings` (`commcare_get_form_source`
  → verify `acquire`, patching it in via `commcare_patch_xform` only if missing —
  Nova's compiler was observed emitting `appearance="acquire"` on every image
  `<upload>` on `tekzal/20261013-2314`, ace#2953), then verified by the `app-release-qa`
  camera-only check (dimagi-internal/ace#867) — a released Deliver image `<upload>`
  lacking `appearance` containing `acquire` halts with `[BLOCKER]
  camera-only-appearance-missing`.
- **HQ surface:** the image question's Advanced options > Appearance Attribute =
  `acquire`.
- **Decision (2026-07-15):** always-on for Deliver (matches the original "photos
  always taken live" instruction). This is a superset of #867's PDD-conditional
  verify — if `acquire` is always applied, that check always passes — so the two
  do not conflict.
- **Status (built 2026-07-17):** APPLIED post-build by `app-hq-settings` (Phase 3
  Step 2.65) — for each Deliver form with an image `<upload>` it fetches the draft
  XForm (`commcare_get_form_source`), injects `appearance="acquire"` (idempotent),
  and patches it back (`commcare_patch_xform` with sha1) before `app-release`.
  Verified by `app-release-qa`'s #867 check on the released CCZ; clears the
  camera-only residual. Best-effort on this initial rollout (a failure leaves the
  residual open + is caught by `app-release-qa`, never halts Phase 3); end-to-end
  live validation lands on the first post-install runs. The image-field blueprint
  still has no appearance key, but **Nova's compiler now emits `appearance="acquire"`
  at `upload_app_to_hq` time**: on `tekzal/20261013-2314` all five Deliver image
  `<upload>`s arrived in the HQ draft already carrying it, before any patch, and the
  step recorded `already-acquire` with no `commcare_patch_xform` call (ace#2953;
  observed on one app — whether Nova emits it unconditionally is not yet
  established). So the step *verifies* and patches only what is missing; it and the
  `app-release-qa` gate stay, because they fail closed if Nova ever stops.
- **DO NOT BRIEF THIS (dimagi-internal/ace#1640).** This component is applied entirely
  HQ-side, post-build, so the Brief paragraph below MUST NOT be emitted into a
  `/nova:autobuild` brief by `pdd-to-deliver-app`. Confirmed against Nova's live
  `add_fields` / `edit_field` schemas: an `image` field has no `appearance` slot on any
  kind (`caseWrite.mode` saves a link to the attachment, which is unrelated), so the
  architect can only report an "unmet requirement" it has no call to satisfy — noise in
  the one artifact meant to carry real deviations. Kept below as the statement of intent
  that `app-hq-settings` § Step 3 implements and `app-release-qa` gates
  (`camera-only-appearance-missing`). Same defect as ace#1632; see the general rule under
  `grid-menu-display`.

**Brief paragraph (verbatim)** — reference only; NOT emitted into any Nova
brief (see the DO NOT BRIEF THIS bullet above)**:**

> REQUIRED — Live photo capture only: EVERY photo/image capture question MUST be
> taken live with the camera, never browsed from the device gallery. Set the
> question's Appearance Attribute to "acquire" (Advanced options > Appearance
> Attribute = acquire). Do not leave any image question on the default appearance
> (which lets the user choose an existing image from the library).

### no-section-module-language

- **App:** Deliver
- **Trigger:** always.
- **Enforced by:** `pdd-to-deliver-app-eval § terminology` (NEW) — any
  user-facing "section" / "module" string is a hard-fail.

**Brief paragraph (verbatim):**

> REQUIRED — Terminology: the words "section" and "module" MUST NOT appear
> anywhere user-facing in a Deliver app — not in form names, not in menu names,
> not in question labels, hints, help text, or choice labels. Use plain
> task-oriented names instead. This holds even when the PDD itself says
> "section" or "module" — the PDD describes the form's structure, so reword
> it ("Household questions", "Her questions", "Did she answer all of her
> questions?") instead of copying it into a label.

The PDD clause is from ace#3078 arm A (kaduna-graduation, 2026-10-17): the brief
carried this paragraph, but the PDD's "household section / her section" wording
came through into 7 labels, every one a terminology BLOCKER.

### connect-supported-capabilities-only

- **App:** Learn **and** Deliver
- **Trigger:** always.
- **Enforced by:** `app-deploy` Step 4.5's project-space check
  (`check_project_space_compatibility`, which replaced the retired
  `get_app_hq_feature_flags`) — a required flag other than `commcare_connect`
  is a BUILD DEFECT to fix in the app, not an operator email to send.
- **Origin:** dimagi-internal/ace#1195. `spark-facilitator/20260810-0737` built
  the first ACE Deliver app to use **case-search inputs** — two per module,
  across all three modules. Nothing in the PDD asked for them; they came out of
  the architect's default module authoring. They pulled in two HQ flags that
  are **`TAG_FROZEN`** in `dimagi/commcare-hq:corehq/toggles/__init__.py`:
  `search_claim` (Simple Case Search) and `case_search_advanced` (Advanced Case
  Search, itself described as *"complex, fragile case search configuration for
  USS projects"*). `TAG_FROZEN` reads: *"This feature flag will be removed with
  an alternative solution in future. **Do not add new projects to this list.**"*
  The deploy step correctly detected the gap but emitted the wrong remedy —
  "email support@dimagi.com" — which asks Dimagi staff to override a stated
  internal policy for a capability the app never needed.

**The distinction that matters: a case LIST is free; a case SEARCH is
flag-gated.** The local case list is served from the device casedb and needs no
flag at all — which is why the Deliver smoke walked fine on a project space
where both search flags were absent. Search inputs are the only thing that
pulls the flags in, and on a 20-community pilot they buy nothing over scrolling
a list.

**Why this is a standing component rather than a one-line ban on case search.**
Nova exposes flag-gated capabilities through the same tool surface as
everything else, with nothing marking them. Banning the one feature that burned
us leaves the next one (related lookups, split-screen case search, USH
case-claim updates) to sail through. The rule is therefore stated as a
capability budget, not a blocklist.

**Brief paragraph (verbatim):**

> REQUIRED — Use only CommCare capabilities that work WITHOUT a feature flag.
> The single exception is **CommCare Connect** (`commcare_connect`), which is
> the flag this whole app exists to use and is already enabled on the ACE
> project space. Any OTHER capability that requires a CommCare HQ feature flag
> is out of scope for this build — do not use it, and do not assume a flag can
> be switched on later. Many HQ flags are frozen or deprecated, meaning HQ's own
> source instructs staff not to enable them for new projects, so a build that
> depends on one is not merely waiting on provisioning; it cannot ship as
> designed. Concretely, and most importantly: **do NOT add case-search inputs to
> any menu.** A case LIST needs no flag and is what the worker actually uses;
> a case SEARCH requires `search_claim`, and any fuzzy or advanced matching
> additionally requires `case_search_advanced` — and BOTH of those are frozen.
> Give each menu **that a worker navigates THROUGH to reach an existing
> record** a plain case list with useful columns instead. A
> **registration-only** menu — one whose only form CREATES a new case, and
> which no other menu opens that case type from — must NOT be given case-list
> columns: its entry's only session datum is `function="uuid()"`, so CommCare
> never pushes an entity-selection screen and nothing can ever navigate to
> those columns. That dead detail set is a `[BLOCKER]` at `app-release-qa`
> Step 2.8 (`case-list-unreachable`; ace#977, #1281, #1652), and it cannot be
> healed afterwards — Nova refuses to remove the last visible Results column
> from a module that declares a case type. If you believe a
> capability genuinely requires a feature flag and the app cannot meet its
> requirement without it, do NOT quietly use it: name the capability, the flag
> it needs, and the requirement it serves in your build report, and build the
> closest flag-free alternative.

---

## Walkability components (added 2026-07-27 — domain-expert review)

The four Deliver components below and the two Learn components after them came
from **Sophie Feintuch's expert review** of `hh-poverty-targeting/20260722-1341`
(dimagi-internal/ace#979–#984) — the first time anyone outside the ACE authoring
chain iterated on an ACE build. They share one root cause: **the build was graded
against the PDD and against a structural bar, but never against the lived
sequence of a real visit or the competence of a real worker.** Every finding was
verified against the *deployed* CCZ, not just the Nova blueprint.

### observable-before-derived

- **App:** Deliver
- **Trigger:** always, for any visit/encounter form that records an outcome,
  disposition, or status that summarizes how the encounter went.
- **Parameters:** `<OUTCOME_ID>` (the outcome field id), the PDD's enumerated
  outcome values.
- **Enforced by:** `pdd-to-deliver-app-eval § field_answerability` — a required
  non-hidden field whose value is determined by fields ordered after it caps the
  dimension at ≤3.
- **Origin:** ace#979. The hh-poverty-targeting Deliver form asked "What was the
  outcome of this visit?" as **question 1**, with 20+ fields relevance-gated on
  the answer — so the FLW had to *declare* the outcome before the app would let
  them collect the evidence for it.

**Brief paragraph (verbatim):**

> REQUIRED — Ask only what the user can observe; COMPUTE what is derived. Never
> ask for a value that is a function of answers not yet given. An outcome /
> disposition / status field (`<OUTCOME_ID>`) is almost always derived: it
> summarizes the encounter, so it cannot be answered before the encounter has
> happened. Order the form as the real-world sequence actually unfolds, asking at
> each step ONLY what the user knows at that step, then compute the outcome as a
> hidden calculate from those observations. For a household/doorstep visit the
> canonical sequence is: (1) is the dwelling occupied? (observation) (2) if
> occupied, is an eligible respondent available? (observation) (3) if yes, read
> the consent script and record consent yes/no (4) if consent yes, the substantive
> instrument (roster, indicators, photo, GPS). Then:
> `<OUTCOME_ID> = if(occupied = 'no', 'vacant', if(eligible_respondent = 'no',
> 'no_eligible_respondent', if(consent = 'no', 'refused', 'completed')))`.
> Relevance-gate downstream questions on the OBSERVATIONS (e.g.
> `consent = 'yes'`), never on the derived outcome. A user-facing outcome question
> placed before its own inputs is a build defect, not a style choice.

### screen-grouping

- **App:** Deliver (the same reasoning applies to Learn content forms).
- **Trigger:** always, for any form that puts more than one question in a
  `group`.
- **Parameters:** none — the thresholds live in `lib/screen-shape.ts`
  (`SCREEN_INPUT_WARN` = 6, `SCREEN_INPUT_MAX` = 8) so the brief, the build
  check and the eval cannot drift apart.
- **Enforced by:** `pdd-to-deliver-app § Step 4g` (mechanical, ACE-direct, runs
  on the already-fetched blueprint BEFORE deploy) and
  `pdd-to-deliver-app-eval § field_answerability`.
- **Origin:** dimagi-internal/ace — hh-poverty-targeting/20260812-2034.

**This is NOT a one-question-per-screen rule, and must never become one.**
Operator ruling (Jon, 2026-08-13): *"It's actually fine app design practice to
have multiple questions on a screen if that makes sense for the flow, not
strictly requiring one question per screen, so it's fine that it is built that
way and shouldn't be viewed as a problem. It shouldn't be a super long
scroll."* Grouping questions that belong together is GOOD design and the
default; the defect is only a group that has quietly become a wall.

**Why this component exists at all.** A Nova `kind: group` compiles to a
CommCare **field-list** — every child, labels and questions alike, renders on
ONE scrollable screen. Until this component landed, nothing in ACE said so at
build time: `observable-before-derived` governs question ORDER,
`constraint-locality` governs CONSTRAINTS, and no component governed screen
COMPOSITION. `pdd-to-deliver-app`'s Steps 4a–4f checked field counts,
one-form-per-module, case write-back, case-list columns, the deliver marker and
option sources — none checked screen shape. And `pdd-to-deliver-app-eval`'s ten
dimensions included nothing that looks at how many questions share a screen.

The result on hh-poverty-targeting/20260812-2034: the architect grouped by
relevance condition — defensible on its own terms, one authored condition per
block — which put **all ten PPI indicators plus the household roster repeat on
a single screen**. It cleared every Phase 3 gate and `field_answerability`
scored **9.5**. The shape surfaced two steps later while authoring the Phase 6
smoke recipe, by which time the app was already on CommCare HQ, so the fix cost
a re-upload, a fresh HQ app id and an orphan app to soft-delete. Had Phase 4
run first it would have cost a delete-and-recreate of the Connect opportunity,
because `connect_create_opportunity` writes HQ app ids at create time and
Connect's edit form does not expose them.

**The rule is coherence first, count second.** Group questions that share
something the worker can feel: one recall period, one answer source, one
instruction, one physical object. Split when the shared thing changes — and
give a question its own screen precisely when its rule DIFFERS from its
neighbours', because the separation is what makes the difference visible at the
point of use. The canonical example is the Nigeria PPI: the four consumption
items share a 7-day recall and one help text, so they belong together; the
electricity item uses a **30-day** recall, and the Learn curriculum explicitly
teaches workers not to carry the seven days across to it — so it earns its own
screen, and that screen is itself a teaching aid.

**A repeat never belongs inside a field-list.** A repeat nested in a group does
not render as its own repeat flow. Put it at the form root or in a group of its
own.

**A long read-aloud passage belongs with the answer it governs.** A consent
script or verbatim behaviour-change segment sharing a screen with unrelated
earlier questions scrolls out of view before the worker reaches the answer —
which for a consent script means the attestation is recorded against text the
respondent may never have heard read out.

**Brief paragraph (verbatim):**

> REQUIRED — Screen grouping: a `group` renders as a CommCare field-list, so
> every question inside it shares ONE scrollable screen. Multiple questions per
> screen is GOOD design when they belong together — do NOT put one question per
> screen. Group by something the worker can feel: one recall period, one answer
> source, one instruction, one physical object. Split when that shared thing
> changes, and deliberately give a question its own screen when its rule DIFFERS
> from its neighbours' (e.g. an item with a 30-day recall sitting among items
> with a 7-day recall gets its own screen, so the difference is visible where it
> matters). Keep a screen to a set the worker can hold in view: more than 6
> answerable questions on one screen needs a justification, and more than 8 is a
> defect — split it. Never nest a `repeat` inside a group; it will not render as
> its own repeat flow, so put it at the form root or in a group of its own. Put
> a long read-aloud passage (a consent script, a verbatim script segment) on the
> screen that carries the answer it governs, not above unrelated earlier
> questions, or it scrolls out of view before the worker answers.

> Mechanically enforced by `lib/screen-shape.ts` (`checkScreenShape`), which the
> build calls at Step 4g and the eval reuses — see
> `test/lib/screen-shape.test.ts`, whose regression anchor is the exact
> ten-indicators-plus-repeat group that shipped.

### constraint-locality

- **App:** Deliver
- **Trigger:** always, for any form carrying `constraint` / `validate`
  expressions.
- **Enforced by:** `pdd-to-deliver-app-eval § field_answerability`, plus the
  **mechanical bind check** in `app-release-qa` (no LLM — parses each `<bind>` in
  the released CCZ and flags any `constraint` referencing a node outside its own
  nodeset, AND any minimum-rows gate bound inside the repeat it counts, whether
  spelled `count(...)` or `sum(<per-row 0/1 flag>)` —
  `lib/constraint-locality.ts`, `checkConstraintLocality`).
- **Origin:** ace#980 — two independent instances in one form. `gps_onsite_confirm`
  carried `constraint="number(selected-at(/data/gps, 3)) <= 50"` with the message
  "recapture the location", on a screen with no location widget; `i1_zone` ("In
  which zone does the household live?") carried
  `constraint="count(/data/roster) >= 1"`, blocking the FLW over a roster several
  screens earlier.

**Brief paragraph (verbatim):**

> REQUIRED — Constraint locality: a `constraint` / `validate` MUST be enforceable
> on the screen where it fires. If satisfying the message requires navigating to a
> DIFFERENT question, the constraint is attached to the wrong question — move it
> to the node it is actually about. Concretely: a GPS-accuracy rule belongs on the
> geopoint question itself (`selected-at(., 3) <= <MINIMUM_M>`), NEVER on a later
> confirmation question; a repeat-cardinality rule ("roster must have ≥1 row")
> belongs on a gate question **immediately** following the repeat — never on an
> unrelated later question. Every `constraint` expression should reference
> only `.` (the question itself), same-repeat siblings, or the repeat it directly
> guards; a constraint reaching out to a node the user cannot edit from this
> screen is a build defect. Wrapping the foreign reference in a hidden calculate
> does NOT make it local — the check resolves calculates transitively. The
> `validate_msg` must name an action the user can take RIGHT NOW, on THIS screen.
>
> CARVE-OUT — a MINIMUM-rows gate must be bound OUTSIDE the repeat it counts
> (ace#1560). "Same-repeat siblings are local" is true and is NOT a licence to
> put the cardinality gate there: a `constraint` on a node inside a repeat is
> evaluated per repeat INSTANCE, so at **zero** repetitions it never evaluates —
> the one case the gate exists to catch. `count(/data/roster[…]) >= 1` bound on a
> question inside `/data/roster` is therefore dead, and dead silently: the FLW
> sees no error, and a device walk cannot catch it either. Locality and
> reachability are different properties. Bind the minimum on a question
> immediately AFTER the repeat, which always exists. (Not on the repeat
> container: `edit_field` on a repeat answers `kind "repeat" carries no
> 'validate' slot`.) An UPPER bound — a cap like `count(…) <= 10` — is the
> opposite case and correctly stays INSIDE the repeat, where it fires on the row
> that breaks it. Both spellings count: `sum(/data/roster/member_flag) >= 1` over
> a per-row `calculate="if(/data/roster/is_member = 'yes', 1, 0)"` is the same
> gate as `count(/data/roster[is_member = 'yes']) >= 1` and is governed by the
> same rule in both directions — legal immediately after the repeat, dead inside
> it (ace#2416). A `sum()` over anything that is NOT a 0/1 indicator is not a row
> count at all and is read as an ordinary foreign reference.
>
> RELEVANCE REACHABILITY (the temporal sibling of the same rule): a `relevant`
> expression MUST be decidable by the time the form walks past the field it
> gates. Never gate a field on an answer the user gives LATER — CommCare only
> advances to the next relevant question after the current index, so the field
> is skipped, and if a later branch ends the form it is never revisited. If a
> note or follow-up must capture something decided on a later screen, place a
> SECOND field after that screen rather than back-referencing forward. Wrapping
> the later answer in a hidden calculate does NOT help — the calculate inherits
> the position of the latest question it depends on.

### repeat-count-source

- **App:** Deliver (+ Learn — any form with a repeat)
- **Trigger:** any repeat whose number of rows is fixed in advance — a Nova
  `repeat.mode: "count_bound"`.
- **Enforced by:** the mechanical CCZ check in `app-release-qa § Step 4`
  (`lib/repeat-count-audit.ts`, `auditRepeatCounts`, halts as
  `dead-repeat-count`).
- **Origin:** ace#2517 — on `spark-facilitator/20260926-1413` all 5 count-bound
  repeats in the Deliver app (meeting activities, independent projects,
  Participant Feedback participants) counted from a question answered in the
  same form, so every one rendered zero rows on device.

Nova snapshots a ROOT `count_bound` count once, when the form opens
(`<setvalue event="xforms-ready">` into `__nova_count_<id>`, no `calculate`),
and does not track later answers — its own tool schema says "Count is fixed when
the enclosing instance opens. Use user_controlled for rows added while
answering." Nova's validator does not refuse the misuse (upstream ask:
`voidcraft-labs/commcare-nova#692`), so the brief must.

**Brief paragraph (verbatim):**

> REQUIRED — Repeat count source: a `count_bound` repeat's `count` MUST be known
> when the form OPENS — a case property, a session value, a lookup, or a
> constant. NEVER set it to a question answered in the same form ("How many
> activities were handled?" → N rows): Nova captures the count at form open,
> while that question is still blank, so the repeat renders ZERO rows and the
> worker is carried straight past it. For "the worker states how many, then
> fills that many rows", use `repeat.mode: "user_controlled"` (the worker adds
> each row), drop the how-many question, and derive the number as a hidden
> `calculate` of `count(<repeat>)` wherever a case property or report needs it.
> If the PDD requires at least one row, that minimum goes on a gate question
> IMMEDIATELY AFTER the repeat, never inside it (`constraint-locality`'s
> ace#1560 carve-out).
> A nested `count_bound` repeat (inside another repeat) snapshots when its parent
> row is created, so it may read an answer given BEFORE that parent row; it may
> never read a field of its own row.

### case-choice-attendance

- **App:** Deliver
- **Trigger:** a form is opened on a group-like case (savings group, class,
  household, clinic session) and records **which of that case's existing child
  cases** took part, whether as attendance, a distribution received, or a
  screening done. It does NOT trigger when each member needs real per-member
  ANSWERS beyond present/absent. That is a roster with questions per row.
- **Enforced by:** `pdd-to-deliver-app-eval § Capture fitness` (e). The recipe
  is code, `lib/case-choice-attendance.ts`, pinned by
  `test/scripts/nova-case-choices-probe.test.ts`. The live tripwire is
  `scripts/probe-nova-case-choices.ts` (exit 0 = build this, exit 2/3 = fall
  back to yes/no per member).
- **Origin:** `group-payment-test/20261007-1700` (Sophie Feintuch's group
  payment test, a livelihoods savings-group shape). Nova's choice fields then
  took options only from an inline list or a Project data table, so attendance
  shipped as one "Was <member> at this session?" yes/no screen per member, ~30
  screens for a real group. ACE filed `voidcraft-labs/commcare-nova#728`; Nova
  PR #730 added a `kind: 'cases'` choice source and closed it on 2026-10-08.
  Contract: `playbook/integrations/nova-integration.md § The case choices channel`.

The obvious design is the trap: driving the per-member update repeat from the
checklist answer (`count-selected` / `selected-at`). ACE's own #728 filing
proposed it. A repeat KEEPS rows it already created when its count shrinks, so
a member ticked, then unticked after going Back, is still updated on submit.
The roster must be captured from the case database when the form opens and
checked against the FINAL checklist.

**Brief paragraph (verbatim):**

> REQUIRED — Group attendance is ONE checklist of the group's own members, never
> a yes/no screen per member. Build it exactly as follows (shapes from
> `lib/case-choice-attendance.ts`):
> (1) Declare the member type's parent first:
> `set_case_type_parent({caseType: '<member>', parentType: '<group>'})`. The
> filter below is refused without it.
> (2) A `multi_select` (e.g. `present`, required) with
> `optionsSource: {kind: 'cases', caseType: '<member>', labelProperty:
> 'case_name', filter: "#row/status = 'open' and exists(ancestor('parent'),
> #row/case_id = #case/case_id)"}`. `#row` is the candidate member and `#case`
> is the group the form was opened on. Keep the status clause, because without
> it closed members still on the device are offered. The answer is the ticked
> members' case ids.
> (3) An UNLABELLED repeat `roster` with `repeat: {mode: 'query_bound', ids_query:
> "instance('casedb')/casedb/case[@case_type = '<member>'][@status =
> 'open'][index/parent = #case/case_id]/@case_id"}`, holding two hidden fields:
> `member_id` = `current()/../@id`, and `attended` =
> `if(selected(#form/present, #form/roster/member_id), 'yes', 'no')`. NEVER
> drive this repeat from the checklist answer (`count-selected` /
> `selected-at`). A repeat keeps rows after its count shrinks, so a member
> unticked after Back would still be updated.
> (4) One `update` case operation on `<member>`: `target: {kind: 'expression',
> expr: '#form/roster/member_id'}`, `forEach: {repeat: <roster uuid>}`,
> `condition: "#form/roster/attended = 'yes'"`, with the per-member writes the
> PDD asks for (e.g. `last_attended = #form/session_date`). Do not put
> `selected()` in the condition; Nova refuses it in record expressions.
> If the group record needs the attendee list, write `#form/present` straight to
> a group or session property; it is already a space-separated id list. A
> "how many attended" figure is `count-selected(#form/present)`. Any
> at-least-one rule goes on the checklist's own `required` / `validate`.

Things this does not change: choices are the cases already synced to that
worker, since a filter narrows and never fetches. HQ's form designer needs the
Lookup Tables privilege to edit the question. `app-release-qa`'s `commcare-cli
play` skips such a form as `cli-case-index-unsupported`, which is expected.

### branch-scoped-groups

- **App:** Deliver
- **Trigger:** any `group` whose questions are only meaningful on ONE branch of
  a discriminator question (an outcome, a disposition, a yes/no gate).
- **Rule:** that group MUST carry `relevant` on the discriminator. A
  branch-scoped group left ungated displays on every branch, which is how a
  form ends up asking for a value the current branch cannot produce.
- **Why it is a component and not a style note (ace#1015).** On
  `spark-facilitator/20260728-1338` the `savings` group had no `relevant`, so
  it showed on both branches of `meeting_conducted`. On the did-not-happen
  branch the CBF was asked the next-meeting date **twice**, by two required
  questions with different constraints:

  | Field | Constraint |
  |---|---|
  | `meeting_did_not_happen/reschedule_date` | `. >= today()` |
  | `savings/next_meeting_date` | `. > today() and . <= today() + 30` |

  Rescheduling for **today** satisfies the first and hard-blocks the second,
  with no way to reconcile — on exactly the branch the PDD required to be
  "reachable without friction" (a worker honestly reporting that a meeting did
  not happen is doing the right thing). The pair is unsatisfiable only at the
  EDGE, which is why per-field analysis and a happy-path smoke walk both pass.
- **The surgical fix is one line** (`relevant` on the group); this component
  exists so the next form does not need one.
- **Enforced by:** `pdd-to-deliver-app-eval § field_answerability` (e)
  cross-question satisfiability, graded via `checkPairSatisfiable` from
  `lib/constraint-satisfiability.ts`.

### consent-script-floor

- **App:** Deliver
- **This is a BUILD-TIME component, not only an eval criterion.** The floor is
  an authoring requirement on the `/nova:autobuild` brief; the eval gate is the
  BACKSTOP. Discovering the floor at eval time is a bad place to discover it —
  it lands after the app is built, after `app-connect-coverage`, one step before
  deploy, and remediating means re-authoring consent language (often in several
  languages), redeploying and re-releasing.
- **Trigger (deliberately wide — see the miss below):** any of the four clauses
  below, **evaluated INDEPENDENTLY**. The PDD does not have to describe consent,
  declare a consent FIELD, or mention consent at all — **a PDD that is silent
  about consent still fires this component** whenever one of the clauses holds.
  In particular clause 3 is always-on for capture of identifiable people, on the
  same detection as [`live-photo-capture`](#live-photo-capture): a photo question
  that needs `acquire` is categorically also a photo question that needs this
  floor (ace#1223). It fires on ANY of:
  - a consent gate / consent field in the Deliver App Specification;
  - a **read-aloud, verbatim, spoken, or announced** consent of any kind, even
    when the only place it lives is a `label` or a Learn-app lesson;
  - a photograph, audio, or video capture of identifiable people;
  - a survey that feeds an eligibility, targeting, or enrolment decision.

  When the trigger fires but the PDD declares no consent field, the build MUST
  still (a) put the full-floor script in the form as a read-aloud `label` at the
  point the worker speaks it, and (b) record the attestation in a field — an
  unrecorded consent is unauditable, and the payment record is the only place it
  can be evidenced.
- **`consent-branch-completeness` — what element (c) implies for REQUIRED
  fields (ace#1326).** When this floor fires AND the PDD states any field
  downstream of the consent gate as unconditionally required, the two
  requirements contradict each other on the withdrawal branch, and **both
  resolutions build fine**:

  - *Keep `required`, no `relevant`.* The worker who has just read aloud "you
    can stop at any time" must then interrogate the household that withdrew,
    or put SOMETHING in the fields to close the form. Those fields cannot be
    legitimately answered, so what lands is **invented data** — in exactly the
    fields the programme's primary metric is computed from.
  - *Add `relevant: <consent> = 'yes'`.* Correct, but it silently changes an
    observable program fact and puts blank-observation records into a
    denominator the PDD defined with no exclusion.

  **The build MUST:** (1) gate those fields on the consent answer — **element
  (c) wins over a literal completeness rule; collecting data after a
  withdrawal is never the right resolution**; (2) record the deviation as a
  decision row naming each gated field; (3) note the denominator consequence for
  any metric computed over them.

  Run `checkConsentBranchCompleteness` from `lib/consent-branch.ts` over the
  blueprint — the same helper `pdd-to-deliver-app-eval § conditional_logic_match`
  grades with, so build-emit and eval-grade cannot drift.

  **Hand it the field TREE, not a flattened list (ace#2415).** Pass `get_form` /
  `get_app` output as-is: containers keep their `children`, and each node carries
  only the `relevant` declared on it. The helper resolves EFFECTIVE relevance —
  a field is gated if it OR any enclosing group carries the condition — and
  resolves one hop of hidden-calculate indirection, so a gate written as
  `#form/<outcome> = '<value>'` over a calculate on the consent answer still
  reads as a consent gate. **Do not pre-flatten to per-field `relevant` strings:**
  in a Nova blueprint the gate almost always sits on the group, so a flattened
  read reports every question inside a correctly gated group as
  `ungated-required-after-consent`. Measured on
  `poverty-graduation/20260915-1518`: 14 false findings on a correct build, each
  hard-gating `conditional_logic_match` to ≤ 3.

  **An attestation is not a consent gate (ace#2647).** A read-aloud
  confirmation whose only submittable answer is affirmative (no decline option,
  or `validate: . = 'yes'`) cannot withdraw anything, so gating fields on it is
  a no-op — do NOT add that gate. The decline path (who may refuse, what the
  form records then) belongs in a decision row; pass its id to the helper as
  `declinePathDecision`. A consent whose "no" is submittable is unaffected.

  Live: `bednet-check-2-visit/20260814-0856`, whose primary metric is "share
  of followed-up households with `slept_under_net = yes` AND `net_hanging =
  yes`" over closed `household` cases with **no** exclusion for withdrawn
  consent, on a programme targeting ≥ 90% `consent_confirmed = yes` — so up to
  ~10% of follow-ups can bias the headline net-use rate downward.
- **Enforced by:** `pdd-to-deliver-app-eval § consent_floor` — binary hard-gate,
  surfaces `[BLOCKER]`; and `§ conditional_logic_match` for the branch-
  completeness clause.
- **Overlaps with [`embedded-bc-script`](#embedded-bc-script) — both fire; this
  one wins.** A verbatim read-aloud passage that seeks consent is a consent
  script first and a read-aloud script second. Emitting only `embedded-bc-script`
  for it satisfies "the exact text goes in the form" while saying nothing about
  what the text must CONTAIN, which is precisely how the miss below happened.
- **Origin:** ace#983. The built consent script covered purpose / voluntary /
  may-stop / confidential, and omitted **where the data goes** and **that
  participation does not guarantee selection** — on a survey whose entire purpose
  is deciding who gets into a benefit program.
- **The trigger miss (dimagi-internal/ace#1137).**
  `spark-facilitator/20260731-0656` (Deliver app
  `657a4bb7-fb2f-4a10-af43-8414707b2c43`, field `photo_consent_script`) shipped
  a read-aloud-verbatim script the CBF speaks to an assembled village meeting
  before photographing them — the only consent language in the programme — and
  it scored **4/6**: `confidential` and `where the data goes / who sees it` both
  absent, on a programme where the photo goes to an **AI verification layer plus
  a 10% human audit sample**. That is exactly the fact a consenting participant
  would want. The PDD declared no consent-gate *field* (consent was a verbal
  announcement taught in the Learn app), so the orchestrator composing the brief
  read the old trigger — *"the PDD requires recorded consent (any form with a
  consent gate)"* — as not firing, and emitted `embedded-bc-script` instead.
  Hence the widened trigger above: **spoken consent with no consent field is
  still consent.**
- **Elements (d), (e) and (f) are the ones builds omit** — (e)/(f) in ace#983,
  (d)/(e) in ace#1137. Check those three explicitly and by name; do not assume a
  fluent-sounding paragraph covers them.
- **Eval-side note (routed to the owner of `pdd-to-deliver-app-eval`).** That
  skill's `§ 5b consent_floor` still says *"when the PDD requires recorded
  consent"* and *"read the consent field's hint"* — narrower than this
  component's trigger on both counts, so a spoken-consent build with the script
  in a `label` and no consent field can pass the gate by not being checked.
  Build-emit and eval-grade are deliberately symmetric in this library; the eval
  wording needs the same widening (any read-aloud consent text, wherever it
  lives).

**Worked example — a script that satisfies all six.** Substitute every
angle-bracket parameter with the PDD's real value and keep the sentences short
(see [`app-language-layer`](#app-language-layer) — this English is read aloud by a
worker who may not be a native speaker). Element letters are annotations, not part of the read-aloud text.
**No angle bracket may survive into the shipped label** — a literal `<`/`>` in
label text is invalid XML at `make_build` (see `pdd-to-deliver-app § REQUIRED —
Forbid angle-bracket placeholder notation`).

> Before we begin, I want to explain what I am doing and ask your permission.
> **(a)** I am recording that this meeting took place, for
> `<PROGRAM_NAME>`'s report on `<WHAT_THE_PROGRAM_DOES>`. I will take one photo
> of the group.
> **(e)** The photo and my notes go to `<IMPLEMENTING_ORG>`. They are checked
> automatically by a computer system, and a small number are reviewed by a
> person at `<ORG_OR_FUNDER>` to confirm the meeting happened.
> **(d)** Your name is not attached to the photo, and it is not shared publicly
> or with anyone outside that work.
> **(b)** Taking part is your choice.
> **(c)** If you do not want to be in the photo, move and sit to one side, and
> you can tell me at any time — before or after — and I will not include you.
> **(f)** Being in the photo does not give you any payment and does not place
> you in `<PROGRAM_NAME>`. Staying out of it takes nothing away from you — you
> are still counted as attending this meeting, and as taking part if you spoke.
> Does anyone want to sit out of the photo?

**Brief paragraph (verbatim):**

> REQUIRED — Consent-script floor (BUILD-TIME): any consent language the worker
> obtains from the people whose data, photographs, or recordings are captured
> MUST contain ALL of these elements, in plain read-aloud language: (a) the
> purpose of the survey / recording; (b) that participation is voluntary; (c)
> that the respondent may stop or opt out at any time — including AFTER the
> moment they are asked; (d) that responses are kept confidential — say what is
> and is not attached to their name; (e) **where the data goes / who will see
> it** — name that it leaves the worker and reaches the implementing
> organization and any downstream program owner who will act on it, INCLUDING
> any automated / AI verification layer and any human audit sample; (f)
> **whether participation guarantees any benefit** — when the activity feeds an
> eligibility, targeting, or enrolment decision made elsewhere, the script MUST
> state explicitly that taking part does NOT guarantee selection, payment, or
> assistance, and that opting out costs them nothing they would otherwise get.
> THIS APPLIES WHETHER OR NOT THE PDD DECLARES A CONSENT FIELD. A read-aloud
> announcement to an assembled group, a verbal consent taught in the Learn app,
> or a photo-consent line inside a behavior-change script are all consent
> scripts and all carry the full floor. Where the PDD names spoken consent with
> no consent field, put the full-floor script in the form as a read-aloud
> `label` at the point the worker speaks it AND record the attestation in a
> field — an unrecorded consent cannot be evidenced against a payment. Elements
> (d), (e) and (f) are the ones builds actually omit; check those three by name
> — and where any field downstream of the consent gate is stated as
> unconditionally required, gate it on the consent answer (`relevant: <consent>
> = 'yes'`) rather than leaving a withdrawn household unable to close the form:
> a respondent who has just been told they may stop must not then be required
> to answer. Name every field you gate this way in your build report.
> before you ship. They matter most on exactly the programs where a participant
> has the strongest incentive to misreport: a script that says "to help target
> support to families who need it most" while hiding that most respondents will
> not be enrolled both misleads the respondent and manufactures the misreporting
> the verification rules exist to catch.

### threshold-coherence-flag

- **App:** Deliver (with `connect-opp-setup` for the Connect-side half).
- **Trigger:** the PDD fixes ≥2 numeric thresholds that constrain the same
  physical quantity.
- **Enforced by:** `pdd-to-deliver-app-eval § threshold_coherence` — binary
  hard-gate: an incoherent pair that was compiled *without* being surfaced (a
  decision row, or the check in `## Build notes`) surfaces `[BLOCKER]`.
- **Origin:** ace#984. The PDD dedups households at `< 15m` while the built form
  accepts GPS readings with accuracy up to `50m` — so the discriminator carries no
  signal (honest neighbours flag as duplicates; real duplicates read far apart).
  ACE compiled both numbers without ever comparing them.
- **Amended:** ace#2373. #984's closing record recommends "raise the dedup radius
  above the worst accepted accuracy … or tie them". That is ONE resolution, not
  the only one, and it is not ACE's to impose. The Targeting PDD author resolved
  the same problem a third way — she conditioned the radius per reading and moved
  neither number — and asked that this be recorded because the closed issue reads
  otherwise. Her rule is coherent by construction, and a builder must never move
  it toward "raise or tie".
- **Helper:** `lib/gps-dedup-coherence.ts` — `readGpsDedupRule` (from
  `program_parameters.duplicate_gps_rule`), `parseGpsDedupWording` (from the
  PDD's own sentence) and `classifyGpsDedupCoherence`. The controls below are
  pinned by `test/lib/gps-dedup-coherence.test.ts`.

**The dedup pair, classified** (worst accepted accuracy 50 m in both rows):

<!-- gps-dedup-controls:begin -->
| Targeting PDD §6 wording | Verdict |
|---|---|
| v1.0: "Duplicates: same household identifiers, or same GPS point (< 15m)." | **incoherent** — an unconditioned radius at or below the worst accepted accuracy (ace#984) |
| v1.1 [FIXED]: "Duplicates: same household identifiers, or same GPS point (< 15m) where both readings have accuracy better than 15m. Where either reading is less accurate than the radius, duplicate detection relies on identifiers alone." | **coherent** — accuracy-conditioned: the GPS test only runs where both readings can resolve the radius; identifiers decide the rest |
<!-- gps-dedup-controls:end -->

**Brief paragraph (verbatim):**

> REQUIRED — Threshold coherence: when two configured numbers constrain the same
> physical quantity, CHECK them against each other and surface any conflict in
> your build report rather than silently compiling both. Pairs to check on every build:
> GPS de-duplication radius vs accepted GPS accuracy tolerance (an UNCONDITIONED
> dedup radius at or below the worst accepted accuracy is meaningless — but a
> radius the PDD applies only where BOTH readings report accuracy better than the
> radius, with identifiers deciding the rest, is an accuracy-conditioned radius
> and is coherent by construction: record it as coherent, do not flag it, and
> carry the condition into your build report with the radius); form duration floor
> vs a realistic completion time for the actual item count; max payable
> visits/day vs a realistic per-visit duration; any score threshold vs the
> instrument's attainable score range (compute the true min/max from the point
> values — a lookup table covering 0–100 for an instrument that can score 102 is
> a defect). Picking the value may be a PM decision and not ACE's; NOTICING the
> incoherence is always ACE's job. NEVER change a threshold the PDD marks
> `[FIXED]` or attributes to its author to resolve a conflict you noticed — not
> toward "raise the radius or tie them", not toward anything: the value is the
> PM's or the author's, so surface the conflict and build the number as written.
> Record each checked pair and its verdict in your build report.

### discriminating-assessment-items

- **App:** Learn
- **Trigger:** any scored assessment (pre-test, post-test, knowledge check).
- **Enforced by:** `pdd-to-learn-app-eval § assessment_rule_coverage` — a
  structural audit of which taught rules the bank actually keys on. Uncovered
  rules come back as a `repairs[]` work order addressed to THIS skill.
- **What you are optimizing.** Every item should key on a rule the worker can
  only know because a module taught it. **An item nobody can answer without the
  training is perfect even if it looks easy; an item that is hard because it is
  arbitrary is a worse instrument, not a better one.** You are NOT trying to
  make items hard for a clever guesser — see the warning below, which is the
  single most expensive lesson in this file.

**Author each item in this order.**

**Step 1 — pick the RULE before you write a single option.** Write down three
things: (i) the taught rule, in one sentence; (ii) the module that teaches it,
by name; (iii) the operation it protects — the instrument field or step whose
mishandling causes an **unpaid visit**, a **blocked form**, or **corrupted
data**. If you cannot name the module, discard the item.

**Step 2 — prefer COUNTER-INTUITIVE rules.** Among the taught rules, the ones
that carry training signal are those where ordinary common sense gives the
WRONG answer. Four recurring shapes, and they are where your items should
concentrate:

| Shape | Example |
|---|---|
| A convention that reads backwards | leave `amount_saved` BLANK when not saving — never `0`, because `0` means "tried and saved nothing" |
| A deliberate non-payment | a committee meeting is recorded and correctly NOT paid |
| An inclusion/exclusion rule | `members_with_disability` sit INSIDE `total_attendance`, not added to it |
| A named number the worker cannot derive | the appeal window, a minimum subject count in a photo, a recency limit on a date |

A scenario item ("heavy rain stopped the meeting — what do you do?") is answered
by ordinary decency and carries little signal, however carefully its options are
written. It is still worth having a few — they build confidence and confirm the
obvious rule — but a bank made only of them is a comprehension check, not a
readiness gate. **Aim for roughly half the items keyed on counter-intuitive
rules**, and make sure every counter-intuitive rule the curriculum teaches is
covered at least once. That coverage is what the eval scores.

**Step 3 — keep the bank INDEPENDENT.** At most ~1 item per underlying rule. Two
items on one rule are one item's worth of resolution reported as two. If item N's
answer follows from item N−1's, they are the same item.

**Step 4 — option hygiene. Necessary, not sufficient.** Every distractor must be
an action a competent, decent worker might ACTUALLY take: a real misconception, a
defensible-sounding wrong practice, or a near-miss on a real rule (off-by-one
threshold, right action wrong trigger). **No option may be rejectable on sight** —
"fake a photo", "fudge the figures" collapse four options to two before any
reasoning starts, and that is the one option-craft defect the eval still deducts
for. Beyond that, do not spend effort normalizing option length or inverting which
option sounds most virtuous: both were measured and neither moves the outcome
(ace#1014).

**Apply all of this to the PRE-test as well.** Hardening only the post-test makes
the PDD's pre/post learning-gain metric overstate the gain.

**Do NOT pad the bank to hit an item count.** A padded item is usually one that
fails Step 1, and it lowers the effective bar the gate applies.

> **⚠ Do NOT author items to defeat a smart reader — this is the expensive
> lesson.** Between 2026-07-27 and 2026-08-13 this component and its eval were
> built around an LLM "blind reader" probe: items were scored on how well an
> untrained model could guess them, and a bank the model could answer was failed.
> That was retired on 2026-08-13 (ace#1206) for two reasons. **(a)** An LLM told
> to role-play a low-literacy CHW still reads English fluently, does the
> arithmetic, and eliminates options — its floor is its own competence, not the
> persona's, and no ACE bank has ever been put in front of a real CHW to validate
> the inference. **(b)** For a CHW curriculum, where most taught rules amount to
> "record what happened, honestly", a bank an intelligent reader CAN mostly answer
> is the expected and correct result. The only way to drive that number down is to
> write arbitrary trivia — which is harder to learn, less useful in the field, and
> a worse instrument for exactly the cohort the gate protects. Roughly 500K
> subagent tokens went into two authoring cycles chasing that number
> (ace#1014, ace#1187). Author for **taught-rule dependence**, not for difficulty.

**Pre-release self-check (do this during the build, record it in the build
summary's `## Build notes`).** One table, one row per item: the taught rule · the module that teaches
it · the operation it protects · counter-intuitive yes/no · whether any other
item tests the same rule · whether any option is rejectable on sight. An item
that cannot fill the first three columns gets discarded, not rewritten.

**Consuming a `repairs[]` work order.** When `pdd-to-learn-app-eval` returns
`repairs[]`, each entry names an uncovered rule, the module that teaches it, and
a `suggested_target` item to re-key. Re-key the named item — keep its stem and
its subject where you can, and change what the options *differ on* so the answer
turns on the uncovered rule rather than on judgment. Do not add items to cover a
rule when an existing free item can be re-pointed at it; growing the bank lowers
the effective bar. One repair round, then re-grade.

**Brief paragraph (verbatim):**

> REQUIRED — Every assessment item must key on a rule a module TEACHES, and the
> bank must cover the counter-intuitive ones. For each item, before writing any
> option, name three things: the taught rule in one sentence, the module that
> teaches it, and the operation it protects (the field or step whose mishandling
> causes an unpaid visit, a blocked form, or corrupted data). If you cannot name
> the module, discard the item. Then concentrate the bank on the taught rules
> where ordinary common sense gives the WRONG answer — a convention that reads
> backwards (leave the amount blank, never zero), a deliberate non-payment (a
> committee meeting is recorded and correctly not paid), an inclusion rule (people
> with a disability are already inside total attendance, not added to it), or a
> named number the worker cannot derive (an appeal window, a minimum count, a
> recency limit). Aim for roughly half the items on those, and make sure EVERY
> counter-intuitive rule the curriculum teaches is tested at least once. Scenario
> items answered by ordinary decency are fine in moderation but carry little
> signal. Keep the bank independent — at most about one item per rule; if item N
> follows from item N-1 they are the same item. Every distractor must be something
> a competent, decent worker might actually do: no option may be rejectable on
> sight, because that collapses four options to two before any reasoning starts.
> Do NOT spend effort making items hard for a clever reader — for this curriculum
> most correct answers are sensible, and a bank engineered to defeat a smart
> guesser is a bank of arbitrary trivia, which is worse training for a
> low-literacy cohort, not better. Apply all of this to the pre-test as well as
> the post-test, and do not pad the bank to hit a count. Record a per-item table
> in your build report: rule, module, operation, counter-intuitive yes/no,
> independence, and whether any option is rejectable on sight.
### instrument-grounded-examples

- **App:** Learn
- **Trigger:** the Learn app teaches administration of a fixed instrument
  (scorecard, questionnaire, protocol) that the Deliver app implements.
- **Enforced by:** `pdd-to-learn-app-eval § assessment_rule_coverage` (examples
  criterion) — a teaching example referencing a question absent from the
  instrument is a deduction.
- **Origin:** ace#982. Module 1 taught neutral-vs-leading administration using
  *roof material* and *number of rooms* — neither is in the Nigeria PPI. The one
  place training addressed the highest-risk FLW behavior did it on questions the
  FLW will never ask.

**Brief paragraph (verbatim):**

> REQUIRED — Teaching examples MUST come from the real instrument. Every worked
> example, good/bad pair, and practice item in the Learn app MUST be built from a
> question that actually appears in the instrument the Deliver app implements —
> never invented survey content. The Learn app is authored from the same PDD that
> fixes the instrument, so there is no excuse for teaching against questions the
> worker will never ask. Where a teaching point needs a good/bad pair, draw it
> from the real item and prefer the items with the HIGHEST coaching risk:
> self-reported consumption and recall questions (did your household eat X this
> week) are far easier to lead than observable assets, so they are where a
> leading-questions lesson earns its keep. Example of the right shape, for a
> consumption indicator: bad/leading — "You haven't had eggs this week, have you?"
> said with a tone that signals which answer helps the household qualify; good —
> read the item verbatim, then wait quietly.

---

### fixed-instrument-transcription

- **App:** Deliver
- **Trigger:** the Deliver app digitises a `[FIXED]` published instrument —
  a scorecard, eligibility matrix, dosing table, fee schedule — whose source
  file is in the opportunity's `inputs/` and named by the run's
  `inputs-manifest.yaml`.
- **Enforced by:** `pdd-to-deliver-app-eval § fixed_instrument_fidelity`
  (binary hard-gate) and, on the build side, `pdd-to-deliver-app § Step 4k`,
  which runs `lib/instrument-constants.ts` against the source file itself.
- **Origin:** ace#1527. On `hh-poverty-targeting/20260819-1435` the digitised
  Nigeria PPI 2020 shipped **9 of 17 point values wrong and all 101
  poverty-likelihood values invented** — that run's build memo described the latter as
  *"provisional placeholders with the correct monotonic shape"*, and the point
  values were not flagged at all. Nothing caught it: a wrong scorecard produces
  a complete, plausible, fully-verified dataset that ranks the wrong
  households, so there is no downstream symptom. The licence half matters too —
  the PPI permits digitising the scorecard and its lookup tables only
  UNMODIFIED.

  The sibling component `instrument-grounded-examples` says the Learn app must
  TEACH the real instrument. This one says the Deliver app must IMPLEMENT it,
  digit for digit.

**Brief paragraph (verbatim):**

> REQUIRED — This instrument is FIXED by a published source document, and every
> constant below is transcribed from it. Use the point values, thresholds, and
> lookup-table rows EXACTLY as given: no rounding, no smoothing, no rescaling,
> no "provisional placeholder with the correct shape", and no value carried over
> from a similar instrument you know. If a constant you need is missing from
> this brief, or a table is truncated, or two figures here contradict each
> other, STOP and say which one — an invented value is worse than a gap, because
> a gap is visible and a plausible wrong number is not. Where the instrument's
> maximum attainable score overshoots a downstream lookup, keep the clamp the
> spec states (e.g. `min(<score>, 100)`) — do not "fix" the overshoot by
> lowering point values, and do not drop the clamp because the values you were
> given happen not to reach it.

**Skill-side half (not the architect's job).** The brief is model-authored, so
the architect transcribing it faithfully proves nothing about whether the brief
matches the source. `pdd-to-deliver-app § Step 4k` closes that loop ACE-DIRECT:
it fetches the source file by `file_id` from `inputs-manifest.yaml`, clears the
extraction with `assertExtractionTrusted` before trusting a single value, then
runs `diffScoringConstants` + `compareMaxScore` against the literals read back
from Nova. Any mismatch is a HALT with a bounded repair loop, and a `clampDead`
verdict — the built maximum cannot reach the clamp the spec mandates — is
treated the same way, because that is the shape a wrong instrument takes when it
is internally consistent with its own wrong numbers (ace#1527).

---

### partner-option-register

- **App:** Deliver
- **Trigger:** the PDD sources a field's options from a NAMED PARTNER REGISTER
  — a code list the partner already maintains (activity register, commodity
  list, cadre list, facility roster), declared in § Program Parameters as
  `<field> from <tag> [source: <file>] [filtered by <column>]`.
- **Enforced by:** `pdd-to-deliver-app-eval § option_register_fidelity` (binary
  hard-gate) and, on the build side, `pdd-to-deliver-app § Step 4f`'s register
  halt, which runs `lib/option-register.ts`.
- **Origin:** ace#1621. On `spark-facilitator/20260820-0817` the meeting-activity
  repeat shipped **11 ACE-authored placeholders** (`attendance_register`,
  `facilitated_discussion`, `savings_collection`, …), identical on all 24 FCAP
  steps, while Spark's own 78-activity register sat in the run's frozen
  `inputs/` — both as a published structure guide and as fixture XML inside
  Spark's production CCZ, which carries the register's REAL value codes.

  What let it through was not a missing rule but a **wrongly-scoped** one. Step
  4f already governs this field, and its halt fires only when a degraded select
  `feeds_entity_id` on a payable deliver unit — payment correctness. The
  activity field feeds neither, so 4f recorded a named gap and proceeded
  exactly as written. The gap was real and duly written down; it then took an
  operator reading the residual, days later, to stop the release.

  So the register halt is a SECOND halt class alongside the payment one, and it
  is not dischargeable as a named gap. A named gap defers the obligation to a
  human who may not read it, and the harm here is not payment but
  `no-inferred-backstory` on a partner's own published process, reaching real
  field workers and — through the training deck — the partner.

  Sibling of `entity-state-taxonomy` one layer down: that one governs the STATE
  vocabulary (which phase, which step), this one governs the OPTION SET WITHIN
  a state (which activities belong to step 3). Both fail silently for the same
  reason — an app internally consistent with its own invention passes every
  structural gate.

  **Prefer the partner's `.ccz` fixture XML over a prose source document.** A
  production CCZ carries the real value codes, which are what the app stores
  and what the partner's M&E joins on; a human-readable guide usually carries
  only labels, so sourcing from it forces the build to mint an identifier
  scheme the partner has never seen. Same rule as
  `fixed-instrument-transcription`'s "trust extraction first".

  **Ships no register of its own, deliberately** — no default activity list, no
  fallback vocabulary, no normalisation of the partner's codes toward ACE's.
  Absence is a HALT with a Phase-1 finding, never a licence to invent.

  **ACE finishes the job — and proves it did.** `create_lookup_table` takes
  the columns and the partner's real rows in one atomic write, and binding the
  select to that table works (`voidcraft-labs/commcare-nova#545` closed
  COMPLETED 2026-09-02; confirmed live 2026-09-06, ace#1886). Terminal
  behaviour is: extract → create and populate the table → bind the field →
  **verify with a `get_field` read-back through `verifyLookupBind`** → record
  the table id, column ids and the verdict. There is no operator step and no
  CSV. The halt survives for what ACE still cannot do: an undeclared register
  (Phase-1 gap), an unreadable declared source, any `diffOptionRegister`
  finding, or a bind that does not verify. That last one is not paranoia — the
  write's own response reports `"options": []` on a correctly bound field, so
  "no error" has never been evidence either way. Re-check the surface with
  `scripts/probe-nova-fixtures.ts` (exit 0 expected; exit 2 = the bind
  regressed). *Enforced:* `test/lib/option-register.test.ts`,
  `test/scripts/nova-fixtures-probe.test.ts`.

**Brief paragraph (verbatim):**

> REQUIRED — This field's options are the PARTNER's register, not yours. Do not
> compose, guess, complete, or "improve" the option set, and do not ship a
> partial set plus "Other" as a stand-in for it. The values and labels come
> from the named register EXACTLY as published — the partner's own codes, which
> their own reporting joins on. If the register is not in front of you, STOP
> and say so; an invented option list is worse than an unfinished form, because
> nothing downstream can tell that it is invented.

### entity-state-taxonomy

- **App:** Learn + Deliver
- **Trigger:** the followed entity carries STATES the app has to name — a
  phase, stage, status, or round the worker selects, filters on, or is shown.
  Always fires for `archetype: longitudinal-visits` (the archetype requires a
  case list showing which visit is due, which is a state by definition); fires
  for any other archetype whose PDD declares such a vocabulary.
- **Enforced by:** `pdd-to-deliver-app-eval § entity_state_fidelity` (binary
  hard-gate) and, on the build side, `pdd-to-deliver-app § Step 4l`, which runs
  `lib/entity-state-taxonomy.ts` against the taxonomy the PDD declared.
- **Origin:** ace#1564. On `spark-facilitator/20260820-0817` the entity's state
  model lived only as PROSE in the PDD's § Entity Lifecycle — sourced from
  Spark's own published *FCAP Structure, Phases and Activities* guide, which
  sequences all 24 steps explicitly and sat in the run's own `inputs/`. Nothing
  carried it into the Nova brief, and the architect needs those option sets to
  build the phase-filtered step picker the archetype requires, so it invented
  them: the PDD's `1 = Planning (steps 1–14)` … `4 = Transition (steps 23–24)`
  shipped as `1 = "Introduction and community entry" (steps 1–4)` …
  `4 = "Sustainability and graduation" (steps 23–24)`, with all 24 step names
  invented too.

  Three consequences, none of which any existing gate caught. **Learn and
  Deliver contradict each other** — a worker trained on the PDD's mapping picks
  "Planning", lands in a different phase, and cannot find the step they were
  taught. **Program Parameters stop mapping** — a pilot window pinned to
  `Goal Setting (Planning, Steps 1–7)` straddles two phases under the built
  taxonomy. And it is **`no-inferred-backstory` on a real partner**: invented
  labels for the partner's OWN published process reach real field workers and,
  through the training deck, the partner itself.

  Same shape as `fixed-instrument-transcription`, one layer up: that one says
  the app must implement the published NUMBERS digit for digit, this one says
  it must use the published WORDS. Both fail silently, because an app that is
  internally consistent with its own invention passes every structural gate.

  **This component ships no vocabulary of its own, deliberately.** There is no
  canonical state set here and there must never be one: hard-coding
  "enrolled / active / lapsed / graduated" would impose ACE's words on every
  partner, which is the mirror image of the defect above and a worse one,
  because it would be systematic rather than per-run. The taxonomy is DERIVED
  from the PDD or the build HALTS. *Enforced:*
  `test/skills/entity-state-taxonomy-component.test.ts`.

**Brief paragraph (verbatim):**

> REQUIRED — The entity's states are the PARTNER's vocabulary, not yours. Use
> the state values, their labels, and the activity/step numbers belonging to
> each one EXACTLY as given below: no renaming, no re-ordering, no merging or
> splitting of phases, no "clearer" label, and no state model carried over from
> a similar programme you know. Where a state's label reads oddly or a phase
> boundary looks wrong to you, it is still the partner's published process and
> it ships as written. Every state the app offers — in a picker, a case-list
> column, a filter, or a training screen — MUST be one of the values below, and
> the activity/step list you show inside a state MUST be exactly that state's
> members. If a state you need is missing from this brief, or the step ranges
> here overlap or leave a gap, or two places in this brief disagree, STOP and
> say which — an invented phase name is worse than a gap, because a gap is
> visible and a plausible wrong vocabulary is not, and it will be taught to
> workers and read back by the partner as their own.

**Where the taxonomy comes from (skill-side, not the architect's job).** The
brief is model-authored, so an architect transcribing it faithfully proves
nothing about whether the brief matches the partner's process. The build skill
reads `program_parameters.entity_state_taxonomy` from the PDD (the typed
handoff — `templates/pdd-template.md § Program Parameters`) via
`parseStateTaxonomy`, and:

- **`stateless: true` → build no state field (ace#2774).** The PDD row reads
  `stateless [source: …]`: a positive declaration that the repeated-visit
  entity has zero states. Emit no state picker, no phase-filtered list and no
  state column; the build-time diff against `[]` flags anything added anyway.
- **`declared: false` → HALT.** The PDD declares no taxonomy while the trigger
  fires. That is a Phase-1 gap: record it as a finding naming the PDD section
  that would close it, and do not build the state picker. Never substitute a
  generic lifecycle vocabulary "to unblock" — that is the defect.
- **`source` names a document → read THAT document** out of the run's frozen
  `inputs/`, resolved through `inputs-manifest.yaml`, and brief from it rather
  than from the PDD's summary table. The canonical register was one document
  away on `spark-facilitator/20260820-0817` and the brief never reached for it.
- **`source` names a document that does NOT contain the declared states → brief
  from the PDD's declared table and record a provenance finding. Do NOT halt,
  and do NOT treat the citation as evidence** (ace#2276). `parseStateTaxonomy`
  extracts the `[source: ...]` annotation but nothing verifies it, so a PDD can
  cite a document that carries no state vocabulary at all — and then the rule
  above has no satisfiable branch. Grep the cited document for the declared
  values before briefing from it; on a miss the values are **model-authored**,
  which is legitimate content but NOT sourced provenance, and the summary must
  say so rather than repeating the citation. Halting here would be spurious (a
  validly declared, non-overlapping taxonomy is present); silently falling back
  would drain the precedence rule of meaning for the next run whose citation is
  real. Live: `bednet-check-2-visit/20260908-1544`, whose § 12 cites
  `idea.md § Connect Deliver app` for three `snake_case` states that appear
  0 times in that document and 4 times in the PDD. This is the inverse of
  ace#1564 — there the taxonomy was absent and the architect invented the
  vocabulary; here the vocabulary is fine and its PROVENANCE is fabricated,
  which is the more dangerous shape because it reads as partner-published.
- **`problems` non-empty → HALT.** Overlapping step ranges, duplicate values,
  or duplicate labels make the picker non-deterministic; fix the PDD, do not
  resolve the ambiguity by choosing.

`pdd-to-deliver-app § Step 4l` then diffs the option set the app actually
shipped against the declared taxonomy with `diffStateTaxonomy`. The Learn app
is briefed from the same declared taxonomy, so Learn/Deliver agreement is
transitive — two builds that each match the PDD cannot contradict each other.

---

### flat-root-menus

- **App:** Deliver
- **Trigger:** always.
- **Enforced by:** `app-release-qa` — `menu-children-shadowed`
  (`checkSuiteMenuReachability`, `lib/suite-menu-reachability.ts`,
  `test/lib/suite-menu-reachability.test.ts`).

**Brief paragraph.** *Put every form's module at the root menu, each with its
own case list (root tile, pick the record, the form opens). Never nest form
modules under a parent module that has a case list, and never make a module a
"grouping menu" only to hold a read-only list. A list the coach should be able
to look at is its own root module with no children and no forms.*

**Why.** `smallholder-seasonal/20261029-1243` built 5 parent modules, each a
view-only case list with 2-4 child form modules. On a phone (CommCare 2.64.0)
tapping a parent opened the list at once; the child menus never appeared and
11 of 14 coach forms (9 of 11 paid units) could not be opened. Cause, from
commcare-core `CommCareSession.getNeededData`: the entry of the tapped menu
needs a datum and `getDataNeededByAllEntries` answers with the datum screen
before the session offers any command; child menus (`root="mN"`) are not
entries of their parent. The fix was a flat root, same form uuids and xmlns, so
Connect's deliver units were unchanged. Nova itself refuses a grouping module
with no form and no list, which is what pushed the builder into the shape.

### no-starter-module

- **App:** Learn + Deliver
- **Trigger:** always.
- **Enforced by:** `app-release-qa § Step 4` — the starter-module check
  (`auditReleasedModules` from `lib/starter-module.ts`). A surviving seed is a
  `starter-module-present` halt.

**Why this exists.** Until 2026-09-27 Nova seeded every new app with a
placeholder module: a top-level menu **"Survey"** holding one form **"Survey"**
holding one text field **`question_1`** labelled "Question 1". Since
`voidcraft-labs/commcare-nova#693` a new app is `begin_work({new_app})` and starts EMPTY —
*"There is no starter module or placeholder app to replace"* (Nova docs) — so
this component is now a **regression guard**: it still catches an app created
before that date, an app edited in place from one, or the seed coming back. Nothing in ACE ever told the
architect to remove it, so removal depended on whether the architect happened to
notice — and on `bednet-check-2-visit/20260828-0629` the Deliver app shipped
carrying it while the Learn app, briefed from the same template in the same
phase, removed it unprompted. On a Deliver app that is worse than cosmetic: an
FLW tapping that menu lands in a dead form that writes nothing and is not a
payable unit.

**Brief paragraph (verbatim):**

> REQUIRED — No starter module: the finished app must contain ONLY the modules
> the brief specifies. New apps are no longer seeded, but an app created before
> 2026-09-27 may still carry Nova's old starter module — a top-level menu named
> "Survey" containing one form named "Survey" containing a single text field
> `question_1` labelled "Question 1". If it is present, DELETE that module and
> its placeholder form before you report the build complete, and say in your
> report whether it was present and removed. Do not repurpose it into a real
> module: build the brief's modules explicitly and remove the seed.

### nova-authoring-rules

- **App:** Learn + Deliver
- **Trigger:** always.
- **Enforced by:** `test/skills/nova-authoring-rules-brief.test.ts` pins the
  paragraph and both emit-checklist entries. There is no eval dimension: these
  are instruction-only fixes for tool refusals and lookups, not properties of
  the finished app.

**Why this exists (ace#3300).** The "Nova × ACE — build efficiency audit
(Oct 2026)" (Google Doc `1zsAv_4Fo5nUUBqv9b73RgA3-_DXe3uZwuPyFHRgAtI0`) counted
6,805 Nova calls over 120 days and found the same refusals and lookups recurring
because the architect's brief never said the rule. Each clause below maps to one
of them: declare-before-use (25 rejections), full paths in groups (13), reserved
case properties (6), per-kind slots (14), function names and expression context
(166 single-function `get_authoring_guide` lookups, 10 context rejections),
`evaluate_form` on lookup tables, throttling (37 of 102 throttled calls retried
inside 5 s), `continue_app_test` arguments, and `get_form` walks of up to 13.
Clause 7 asks for no waiting because the architect cannot wait: its tools are
ToolSearch and Nova only (nova-plugin 2.2.1 `agents/nova-architect-autonomous.md`),
so "back off N seconds" would be an instruction it has no way to follow. What
keeps it under the limit is ACE running one build per Nova account (ace#3301);
the clause only stops the burst re-sends and the "did that write land?" re-reads.
The brief reaches the architect intact: the truncation behind ace#989 is fixed
(`voidcraft-labs/commcare-nova#363`) and the architect's operating prompt ends
with a `NOVA-PROMPT-END` sentinel it checks for.

Clause 10 came later (ace#3308): Nova's "where the app runs" release
(`voidcraft-labs/commcare-nova` #814–#822, 2026-10-27) made `configure_connect`
refuse on any app that runs on both platforms, which is how every new app
starts. App tests and form checks still run on an Android-only app.

This component is the ONE place these rules are written. It extends rather than
repeats three rules that already exist: the `#form/` prefix rule
([`assessment-gate`](#assessment-gate)), the `search_blueprint` uuid lookup
(§ Nova's authoring contract tool list above), and app-test batching (the
App-test economy paragraph in `pdd-to-deliver-app` Step 3).

**Brief paragraph (verbatim):**

> REQUIRED — Nova authoring rules (each one is a refusal or a lookup that
> recurs across builds):
> (1) Declare before use: declare record types and their properties with
> `generate_schema` before any form, case operation or case list references
> them, and set a relationship only after BOTH record types exist.
> (2) Full paths: inside a group or repeat, reference an answer by its full
> path, `#form/<group>/<field>`, never `#form/<field>`. If you are unsure of a
> path, read it with `search_blueprint` first.
> (3) Reserved properties: do not write `opened_on`, `category` or any other
> property a case operation sets by itself as a property of
> `add_case_operations`; Nova rejects it.
> (4) Slots differ by field kind: a `geopoint` has no `validate`, a `repeat` has
> no `hint`, and an `image` has no hint media. Do not set a slot the kind does
> not have; if unsure, check the kind once in `get_authoring_guide`.
> (5) Functions: `jr:choice-name`, `choice-name`, `decimal-date-time`, `once`
> and `lookup-table` are CommCare/ODK names, not Nova functions. Look a name up
> once, for several functions at a time, rather than one call per function.
> `selected()` and `string-length()` work in form expressions but NOT in record
> expressions.
> (6) `evaluate_form` does not evaluate lookup-table expressions (it answers
> `"kind":"unsupported"` every time), so do not try; check that logic with an
> app test.
> (7) Rate limit: "Too many requests" means the call did NOT apply. Never
> resend it back-to-back; re-read only the entity it touched, then resend with
> the SAME `request_id`. If the same call is throttled three times running,
> stop and return `rate-limited` with what is done so far, rather than looping.
> (8) `continue_app_test`: each action's `kind` is one of `menu`, `form`,
> `answer` and the other kinds the tool schema lists; pass exactly one of
> `app_id` or `work_id`. A media question (image, audio, signature) cannot be
> answered in a test, so do not try to answer one.
> (9) Read narrowly: to find one field use `search_blueprint` or `get_field`;
> call `get_form` only when you need the whole form.
> (10) Android only: this is a CommCare Connect app, and Connect workers open
> it only in the Connect app on Android. Before the first `configure_connect`,
> call `update_app` with `runs_only_on: "android"`. Never set `"web-apps"`.
> (voidcraft-labs/commcare-nova#822) Nova refuses to turn Connect on in an app
> that also runs in Web Apps.


## Label-fidelity components (added 2026-08-26)

Both came from `spark-facilitator/20260820-0817` Phase 6, and they share a root
cause: **the label the field worker actually reads stopped matching the label
ACE authored, and nothing downstream could tell.** The app is complete,
internally consistent, and passes every structural gate in both cases. Only a
direct comparison sees it. *Enforced:* `lib/choice-label-integrity.ts` +
`test/lib/choice-label-integrity.test.ts`.

### choice-label-rendering

- **App:** Deliver and Learn — any `select1` / `select` choice list.
- **Trigger:** always, whenever a choice label is authored.
- **Parameters:** none.
- **Enforced by:** the renderer model `renderMarkdownLabel` /
  `checkMarkdownEatenLabels` (`lib/choice-label-integrity.ts`), which until
  ace#2876 had NO caller. The live gate is now `recipe-sanity-probe`'s
  `markdown-eaten-option-matcher` (Phase 3 Step 2.6 and Phase 6 Step 2.6):
  a recipe `text:` matcher that matches an authored option label but not
  its rendered form fails the probe. The authoring guard below is still
  prose — an `N. ` label that ships is caught where it breaks a recipe,
  not where it is authored.
- **Origin:** ace#1689. Nova emits every choice label with a
  `form="markdown"` twin and CommCare prefers it. `1. Planning` at the start of
  a line **is** a markdown ordered-list item, so the renderer consumes the
  `1. ` marker and the radio button reads `Planning`. Live ui-dump from the
  run: the four authored FCAP phases rendered as `Planning`,
  `Implementation`, `Second Round Planning and Implementation`, `Transition` —
  every number gone. Cost one full Deliver-leg dispatch, diagnosed only by
  reading the failure ui-dump.

**Brief paragraph (verbatim):**

> REQUIRED — Choice labels are rendered as MARKDOWN. A label that begins with a
> markdown block marker loses that marker on-device: `1. Planning` displays as
> `Planning`, `- Yes` as `Yes`, `# Total` as `Total`. Never start a choice
> label with `N. `, `N) `, `- `, `* `, `+ `, `# ` or `> `. When a number
> carries meaning, put it somewhere markdown will not eat it — `Phase 1:
> Planning` or `1 - Planning`, not `1. Planning`. This is not cosmetic: any
> Maestro recipe, screenshot assertion or training material that matches the
> authored text can never match what the device shows.

### case-list-enum-fidelity

- **App:** Deliver.
- **Trigger:** always, when a case-list column renders a property through an
  id-mapping enum that a form also writes.
- **Parameters:** the property id, the writing form's choice list.
- **Enforced by:** `checkCaseListEnumDrift` (`lib/choice-label-integrity.ts`),
  run over the released CCZ by `checkCczCaseListEnumFidelity`
  (`lib/ccz-enum-fidelity.ts`) at `app-release-qa § Step 4` check 3, where
  drift is a `[BLOCKER]` `case-list-enum-drift`. The rule is **subset**: every
  value the tile labels must agree with the form; the tile may label fewer.
  *Enforced:* `test/lib/ccz-enum-fidelity.test.ts`, whose negative control is
  the ace#1688 drift itself and must FAIL.
- **Origin:** ace#1688, on released Deliver CCZ
  `bf4898f5d80b456eb4525fc4e2d9ced9`. The `fcap_community` tile rendered
  `phase` and `current_step_id` through id-mapping enums carrying a
  **completely different taxonomy** from the one the meeting form offered:
  stored `1` read as `1. Introduction` on the tile and `1. Planning` in the
  form. The FLW reads one taxonomy before the visit and picks from another
  during it.

**Brief paragraph (verbatim):**

> REQUIRED — A case-list id-mapping enum MUST be derived from the choice list
> of the form that writes the property, never authored independently. The form
> is the authority: it is what the worker picks from, and it defines what the
> stored value means. Before configuring a case list, read the writing form's
> choice list and map value-for-value. An enum value the form cannot produce is
> dead; and a value that exists in both with different labels is the worst
> case, because both surfaces look correct in isolation. Labelling only SOME of
> the form's values is allowed — the tile then shows the raw code for the rest —
> so the rule is subset, not equality.

## Change log

| Date | Change | By |
|---|---|---|
| 2026-10-26 | **New component `nova-authoring-rules` (ace#3300).** One brief paragraph carrying the nine instruction-only fixes from the Oct 2026 Nova × ACE build-efficiency audit: declare before use, full paths inside groups, reserved `add_case_operations` properties, per-kind slots, function names and expression context, `evaluate_form` and lookup tables, 429 handling (no timed wait: the architect has no tool to wait with), `continue_app_test` arguments, targeted reads. Written once here; both build skills emit it by name. Extends the `#form/` rule and the `search_blueprint` lookup rather than repeating them. Not re-observed live: the full `action.kind` list, the full reserved-property list and the full per-kind slot table are left to the tool schema and `get_authoring_guide`, because the issue evidence names only examples. | ACE team |
| 2026-10-16 | **`section-timestamps`: the first timestamp is `format-date(now(), '%Y-%m-%d %H:%M:%S')`, never a bare `now()` (ace#2935).** ace#995 left `visit_start_time` as a bare `now()` because form-init is its meaning — true of when it evaluates, false of what it renders: an unbound hidden field has text semantics and keeps only the calendar date. On `tekzal/20261013-2314` two openings minutes apart gave the identical key `ace@dimagi-ai.com \| 2026-10-15 \| no`, so a whole day's surveys would pay as one. `format-date` keeps the time and still references no node. `pdd-to-deliver-app § entity_id`'s `concat` example now uses a time-bearing component and states the per-day grain of a date-only one. *Enforced:* `test/skills/no-bare-now-timestamp.test.ts`. | ACE team |
| 2026-10-16 | **`live-photo-capture`: "applies" → "ensures" (ace#2953).** Nova's compiler was observed emitting `appearance="acquire"` on every Deliver image `<upload>` (`tekzal/20261013-2314`), so `app-hq-settings` Step 3 verifies and patches only if missing. Step and `app-release-qa` gate unchanged — they fail closed if Nova stops. | ACE team |
| 2026-10-08 | **New component `case-choice-attendance` (voidcraft-labs/commcare-nova#728).** Nova PR #730 added a third choice source, `kind: 'cases'`, so a group's members can be ONE checklist. `group-payment-test/20261007-1700` had shipped one yes/no screen per member because only inline and table sources existed. The recipe was built and verified live on a throwaway app: choices scoped to the selected group's open members, and after tick-three-untick-one the roster keeps all three with the unticked member at `attended = 'no'`. The brief forbids the design ACE itself proposed in #728, a repeat driven by the checklist, because repeats keep rows after deselection. *Enforced:* `lib/case-choice-attendance.ts` + `test/scripts/nova-case-choices-probe.test.ts`; live tripwire `scripts/probe-nova-case-choices.ts`. | ACE team |
| 2026-09-28 | **Tool shapes move to Nova private work (`voidcraft-labs/commcare-nova#693`).** New § Nova's authoring contract: mutations take `work_id` + `request_id` (never `app_id`) and land only on a `save_work` answering `saved: true`; wording and expressions are plain strings (`{{id}}` / `#form/<path>`), the `{parts}` shapes are retired; the plugin-v2 architect owns its own begin/save/app-test. Lookup-tool, language-layer recipe (identity objects, string values, save before the gate) and ace#1119 read-back (bare ids are now REFUSED; assert the `#form/` text) updated. `no-starter-module` re-framed as a regression guard — new apps are unseeded. | ACE team |
| 2026-09-27 | **New component `repeat-count-source` (ace#2517).** Nova compiles a root `count_bound` repeat's count as a one-shot `xforms-ready` snapshot — documented Nova semantics, not a compiler slip — and its validator accepts a count read from a same-form question, which is therefore always blank at snapshot time. `spark-facilitator/20260926-1413` shipped 5 of 5 count-bound repeats that way; every one rendered zero rows and a Phase 6 device walk was the first thing to notice. The brief now forbids the shape and routes "worker states N, then fills N rows" to a `user_controlled` repeat whose count is derived, not asked. *Enforced:* `lib/repeat-count-audit.ts` + `test/lib/repeat-count-audit.test.ts` (the released Participant Feedback form as the positive fixture), halting in `app-release-qa` as `dead-repeat-count`. | ACE |
| 2026-09-17 | **`payability-scoped-key` states the CAPPED-INDEX timing invariant, and a helper now checks it (ace#2148).** The component described the mechanism — the per-entity cap is enforced by deduplication, not by the app refusing a submission — and never stated the relationship between the clamp constant and WHEN the counter is read. A `casedb` read is the state BEFORE this submission (the case property is written on submit), so `min(<casedb count>, cap)` admits `cap + 1` distinct keys: the (cap+1)-th mints an index that has never existed and Connect pays it. On `spark-facilitator/20260906-2233` a cap of 3 shipped binding at 4 — 4 x 7 steps = 28 payable events against a declared `total_cap_per_flw` of 21 — with `validate_app`, `compile_app` and `make_build` all green and the app internally consistent with its own wrong key. The app's own `is_payable` was correctly 0 on the fourth meeting and made no difference, because Connect never reads it. **Not gateable by comparing the clamp to the cap:** both correct constructions are live in this same opportunity and share no constant — `min(<casedb count> + 1, 3)` on build `b08533bdf26a48a295a362ff204fb88d` (indices 1..3) and `if(pcts >= 3, 2, pcts)` on `0cb63a78fd9949b696876ee7a642b685` (indices 0..2). So `checkPayableCapArithmetic` SIMULATES the first submissions and counts distinct keys, and falls back to the app's own `is_payable` guard when no cap is plumbed through — which is what makes the ace#2148 build self-contradictory and therefore catchable. *Enforced:* `test/lib/payable-cap-arithmetic.test.ts`, whose controls are the two real released forms and whose negative control is the shipped defect reconstructed from the fixed artifact by the single character the fix changed. | ACE team |
| 2026-09-16 | **`consent-branch-completeness` resolves the gate's LOCATION, not just its presence (ace#2415).** `checkConsentBranchCompleteness` read one flat `relevant` string per field, and in a Nova blueprint the consent gate almost always sits on the enclosing GROUP — so run over the blueprint exactly as this section and `pdd-to-deliver-app-eval § conditional_logic_match` both instruct, every question inside a correctly gated group came back `ungated-required-after-consent`, which hard-gates that dimension to ≤ 3 and fails the suite. Measured on `poverty-graduation/20260915-1518`: **14 false findings on a correct build**, each with a paragraph of correct-sounding reasoning, on the one check those callers explicitly say to run *instead of* eyeballing; the single field that passed did so by accident, having happened to carry the gate on itself. The inverse of ace#1509, which closed the SCOPE gap ("the gate governs too much") — that asked *which fields the gate covers*, this asks *where the gate is*. The helper now takes the field TREE and resolves effective relevance itself (own ∧ every ancestor's), plus one hop of hidden-calculate indirection for a gate written over a named outcome; the resolution lives in the helper rather than at each call site because a caller that must pre-flatten is a caller that can forget to, and both of them did. An ancestor gate on something other than consent is still `undisclosed-narrowing`, so nothing here disables the check. *Enforced:* `test/lib/consent-branch.test.ts` — the group-nested fixtures the suite lacked, with a genuinely-ungated control. | ACE |
| 2026-09-11 | **`threshold-coherence-flag` recognises an accuracy-conditioned dedup radius (ace#2373).** The brief read "dedup radius vs accepted GPS accuracy" as two scalars, so the Targeting PDD author's v1.1 §6 [FIXED] rule — 15 m applied only where both readings beat 15 m, identifiers otherwise — was briefed to the builder as a conflict against a 50 m tolerance, and #984's recommended remedy ("raise the radius or tie them") sat one step away. The paragraph now names the conditioned radius as coherent by construction, keeps the unconditioned radius at or below the tolerance as the incoherent case, and forbids moving a `[FIXED]` or author-attributed threshold in any direction to resolve a noticed conflict. The two §6 wordings are pinned as a controls table and executed by `lib/gps-dedup-coherence.ts`; the canonical `program_parameters.duplicate_gps_rule` key carries the condition the bare `duplicate_gps_radius_m` scalar dropped. *Enforced:* `test/lib/gps-dedup-coherence.test.ts` + `test/skills/threshold-coherence-conditioned-radius.test.ts`. | ACE (Sophie Feintuch review) |
| 2026-08-24 | **New component `partner-option-register` (ace#1621).** A field whose options the PDD sources from a NAMED PARTNER REGISTER could ship an option list the architect composed. What let it through was not a missing rule but a **wrongly-scoped** one: `pdd-to-deliver-app § Step 4f` already governs option sources, and its halt fires only when a degraded select `feeds_entity_id` on a PAYABLE deliver unit — payment correctness — so anything else records an `option_source_gaps` entry and proceeds. On `spark-facilitator/20260820-0817` the meeting-activity repeat shipped **11 ACE-authored placeholders** (`attendance_register`, `facilitated_discussion`, `savings_collection`, …) identical on all 24 FCAP steps, while Spark's own 78-activity register sat in the run's frozen `inputs/` — as a published guide AND as fixture XML in Spark's production CCZ carrying the real value codes. The field feeds neither `entity_id` nor a payable unit, so 4f recorded the gap and proceeded exactly as written, and an operator reading the residual days later is what stopped the release. 4f gains a SECOND halt class, not dischargeable as a named gap: a declared register + an inline option list is a HALT regardless of payability, because the harm is `no-inferred-backstory` on the partner's own published process rather than payment. Both inline rungs of the escape ladder are withdrawn when a register is declared — "knowable from the PDD / inputs / a source `.ccz`" is exactly the case where the real values exist and must be READ. Ships no register of its own; absence is a HALT with a Phase-1 finding. Where ACE cannot finish, the terminal behaviour is extract → build the table → halt with the operator handoff, never placeholders. *(Both reasons recorded for this halt have since been overtaken. The 2026-08-24 reason — a missing create atom — was superseded 2026-09-01, when `create_lookup_table` proved to ship columns and rows atomically. Its replacement — a refused BINDING, `voidcraft-labs/commcare-nova#545` — was superseded on 2026-09-06, when that issue closed COMPLETED and the bind was accepted and read back live. ACE now builds AND binds; the halt is scoped to an undeclared register, an unreadable source, a diff finding, or a bind that fails to verify (ace#1886).)* Paired 1:1 with the eval's `option_register_fidelity` hard-gate. *Enforced:* `test/lib/option-register.test.ts`. | ACE team |
| 2026-08-23 | **`app-language-layer` ownership split — ACE authors the translations at level 0; the architect never touches a language atom (ace#1556).** The 2026-08-17 decision said translations are *authored by ACE*; the wiring delegated the authoring to `/nova:autobuild`, whose operating prompt (read verbatim off disk, nova plugin `1.26.0` and `1.27.0`, `skills/autobuild/SKILL.md` + `agents/nova-architect-autonomous.md`) says: *"Never treat your own language fluency as a substitute or bulk-translate self-generated text through `update_translations`. Only save target text supplied by the user…"* An `/ace:run` supplies no human target strings, so the architect declined — correctly — and the language step was a silent no-op on every multilingual build. Measured: `spark-facilitator/20260820-0817`, Learn app `64ec7be2-e9a4-49c5-8151-3dca69f9b879`, working languages `nya` + `tum` → **207 units `needs-review`, 0 ready in BOTH targets**, i.e. every unit still the copied English string served to a worker under the language's name. This is a MECHANISM fix, not a product reversal: the clause constrains the architect's *self-generated* text, and ACE — the caller, the "user" in that sentence — supplies the target text through the same six atoms on its own Nova MCP surface. New homes: `pdd-to-learn-app § Step 4e` and `pdd-to-deliver-app § Step 4m`, both thin wrappers over the component's level-0 recipe. Both brief paragraphs now tell the architect to build English-ONLY and to call no language atom, which makes translate-LAST structural rather than a request — the architect's turn is over before the language exists. Provenance is unchanged and honest: ACE's writes stay `origin: ai` / `needs-review`, nothing is marked reviewed on anyone's behalf. *Enforced:* `test/skills/app-language-layer.test.ts`. | ACE team |
| 2026-08-23 | **New component `entity-state-taxonomy` (ace#1564).** The followed entity's state model — the phase names and which activity/step numbers belong to each phase — existed only as PROSE in the PDD's § Entity Lifecycle, and nothing in `pdd-to-deliver-app`'s brief-composition checklist asked for it. The architect needs those option sets to build the phase-filtered step picker `longitudinal-visits` requires, so on `spark-facilitator/20260820-0817` it invented them: the PDD's `1 = Planning (steps 1–14)` … `4 = Transition (steps 23–24)`, sourced from Spark's own published FCAP guide sitting in the run's `inputs/`, shipped as `1 = "Introduction and community entry" (steps 1–4)` … `4 = "Sustainability and graduation" (steps 23–24)`, with all 24 step names invented too. Learn then teaches one mapping while Deliver offers another, a pilot window pinned to `Goal Setting (Planning, Steps 1–7)` straddles two phases, and `no-inferred-backstory` fails on a REAL partner's own published process, in front of real workers. The component **ships no vocabulary**: the taxonomy is DERIVED from the PDD's typed `entity_state_taxonomy` handoff (or the source document it names, read out of `inputs/`) and the build HALTS when it is absent — hard-coding a canonical state set would be the mirror image of the defect, and systematic. Paired 1:1 with the eval's `entity_state_fidelity` hard-gate and the build's `pdd-to-deliver-app § Step 4l`. *Enforced:* `test/lib/entity-state-taxonomy.test.ts` + `test/skills/entity-state-taxonomy-component.test.ts` + `test/skills/deliver-l0-loop-integrity.test.ts`. | ACE team |
| 2026-08-20 | **New component `fixed-instrument-transcription` (ace#1527).** A `[FIXED]` published instrument's point values reached the Nova architect as PROSE in the Step-3 brief, and nothing anywhere re-opened the source file sitting in the run's own frozen `inputs/`. On `hh-poverty-targeting/20260819-1435` that shipped 9 of 17 point values wrong and all 101 poverty-likelihood values invented, past `validate_app` (structure, not values), past `pdd-to-deliver-app-eval` (grades against a narrative PDD, so a wrong constant is conformant prose) and past `app-release-qa` (counts and install-time behaviour). The component carries both halves: a brief paragraph telling the architect to transcribe exactly and to STOP rather than invent when a constant is missing, and the skill-side check (`pdd-to-deliver-app § Step 4k`) that diffs the built literals against the source file via `lib/instrument-constants.ts` — extraction trusted FIRST (an undecoded `t="s"` shared-string index reads as a plausible number: `score 4 -> 79.0`), then `diffScoringConstants` and `compareMaxScore`. Paired 1:1 with the eval's new `fixed_instrument_fidelity` hard-gate. Sibling of `instrument-grounded-examples`: that one makes the Learn app TEACH the real instrument, this one makes the Deliver app IMPLEMENT it. Also a licence rule — the PPI permits digitising the scorecard and its lookup tables only UNMODIFIED. *Enforced:* `test/lib/instrument-constants.test.ts` + `test/skills/deliver-l0-loop-integrity.test.ts`. | ACE team |
| 2026-08-17 | **Nova shipped a real per-language channel; ACE builds multilingual again — `english-only-ui` → `app-language-layer` (PR #1463, superseding ace#968/#1391; Jon).** Verified live against `tools/list`: **95 tools, up from 81 on 2026-08-14**, carrying six itext-shaped language atoms (`get_languages`, `get_translatable_content`, `add_language`, `update_language`, `remove_language`, `update_translations`) — translation units with source fingerprints, provenance, review state and protected reference parts. The 2026-08-14 English-only decision rested on that channel not existing; it now does, so the decision is superseded, NOT reversed on taste. Jon's call: fully implement, but **English is always the source language and the review surface** (every app always gets a complete English version), and translations are reviewed like any other artifact — English included — with no bespoke native-speaker gate. Contract proven live on scratch app `b4e2c8fd`, not inferred: `add_language` COPIES rather than translates; automatic translation covers only a checked-in 57-language set with no MCP trigger (Chichewa = `not-evaluated`), so ACE authors the strings; `needs-review` text **IS served to workers**, so review is bookkeeping and not a publish gate; and editing an English string demotes its translation to `out-of-date` whose `effective` **falls back to English** — hence the load-bearing **translate-LAST** ordering rule. `defaultLanguage` stays `en` for now (one `update_language set-default` call to change). Inline stacking stays retired and is now a hard fail. Table B's multilingual row is DELETED — it is no longer a toolchain gap. *Enforced:* `test/skills/app-language-layer.test.ts`. | ACE team |
| 2026-08-14 | **ACE builds English-only app UIs; `localization-layer` retired and `localization_match` INVERTED (ace#1391, superseding ace#968; Jon).** Re-verified Nova's live surface: zero hits for `itext`/`locale`/`i18n`/`translat` across all **81** tools (was 63 on 2026-07-31), `update_app` carries only `name`, and the architect's own 70k-char operating prompt never mentions languages; the surface's only language parameter is `defaultLanguageCode` on messaging automations. Since 2026-07-30 the sanctioned fallback had been stacking every language inline in one label — Jon's call: that is a terrible solution and localization should be solved properly when it can be solved at all, so until Nova ships a real per-language channel ACE ships an honest monolingual UI rather than a convincing fake. Component `localization-layer` → **`english-only-ui`** (same trigger, opposite instruction: build English, do not stack, do not hunt for a translations parameter, record the decision in the build memo). Eval dimension `localization_match` → **`language_conformance`**, same 8% and same null-when-N/A: English-only is now FULL CREDIT, stray stacked strings score 5 + `[WARN]`, systematic inline stacking or an in-app language selector is ≤3 → `fail`. Both calibration anchors amended — the ITN negative control's `localization_match ≤3` clause is REMOVED, not relaxed (the same artifact now scores full credit there; the other three dimensions still force `fail`). Phase 1 still records the working language — it drives training, facilitation, the OCS chatbot and the solicitation — but must not assert a translated app; multilingual UI is now a **Table B** row (buildable in CommCare via itext, closed on ACE's builder — never call it a platform limit). *Enforced:* `test/skills/english-only-ui.test.ts`. | ACE team |
| 2026-08-14 | **New component `branch-scoped-groups` (ace#1015).** A group whose questions only make sense on one branch of a discriminator must be gated on that discriminator. Ungated, the `savings` group on spark-facilitator/20260728-1338 displayed on both branches of `meeting_conducted` and asked the next-meeting date twice with incompatible constraints, so rescheduling for TODAY was a dead end on the branch the PDD required to be frictionless. Paired with `pdd-to-deliver-app-eval § field_answerability` (e). | ACE |
| 2026-08-14 | **`consent-script-floor` gains `consent-branch-completeness` (ace#1326).** Element (c) — "you may stop at any time, including after being asked" — and an unconditionally-required observation field contradict each other on the withdrawal branch, and nothing owned the interaction: both resolutions were silently shippable, and one produces INVENTED data in the fields the primary metric is computed from. Element (c) now explicitly wins; the build gates those fields on the consent answer, records each in the memo, and names the denominator consequence. Graded mechanically by `checkConsentBranchCompleteness` (`lib/consent-branch.ts`), shared with `pdd-to-deliver-app-eval § conditional_logic_match` so build-emit and eval-grade cannot drift — same pairing as `screen-grouping` / `lib/screen-shape.ts`. | ACE |
| 2026-08-14 | **Table B gains "a conditional primary-case create" (ace#1294).** A PDD said a registration form with `consent_given = no` ends "without creating a case". The Nova architect disproved it by construction on app `74a097c6`: no create-condition slot on `create_form`/`update_form`; `add_case_operations` accepts a conditioned `create` and succeeds, but a read-back shows the form's own primary create still present, so the accepted operation is an ADDITIONAL case that would double-create on consent; relevance skips a property write but still opens the case. Filed in **Table B**, not A — CommCare supports a conditional open-case action, so the closure is Nova's authoring surface, and the section's own tiebreak sends a doubtful mechanism to B. Phase 3 was the earliest point this could be falsified, which is exactly the ace#995/#1006/#1121 cost pattern: the sentence had already reached the PDD and would have reached the Work Order and all five Phase-6 training documents. | ACE |
| 2026-08-13 | **Table A gains "reading a case property into a followup form's field" (ace#1180 / ace#1224 / ace#1232), and `consent-script-floor`'s trigger is restated as four INDEPENDENT clauses.** The case-read row records three separately-proven closures — `case-ref` rejected app-wide, `caseWrite` write-only, and a visible case-bound field emitting no preload (proven against a compiled CCZ) — because each one was rediscovered by a different run reaching for the next workaround, and the sanctioned alternative (re-ask as a select, or key on worker identity + encounter date via a `user-ref` part inside an explicit `concat(...)`) is what `pdd-to-deliver-app § entity_id` now mandates. The consent trigger's lead-in used to read "the PDD describes consent being sought…", which primed exactly one misread: a PDD *silent* about consent was treated as not firing it. `spark-facilitator/20260812-1635` shipped 0-of-6 floor elements on an app photographing 8+ identifiable people into an AI verification layer plus a human audit sample (ace#1223) — the second miss on the same opp. Clause 3 is now stated as always-on for capture of identifiable people, on the same detection as `live-photo-capture`. | ACE team |
| 2026-08-13 | **CORRECTION — split the section into Table A / Table B; question-bank randomization was wrongly listed as unbuildable (ace#1213).** Jonathan, same day: *"you can select a random number and then select the questions from a fixture or from the form based on that … it's certainly possible to do in an xform + fixture or just within an xform with hidden questions."* Correct, and **both** of the arguments the row shipped with were wrong. (1) *"No per-attempt item-selection primitive on Nova's surface"* is a fact about ACE's BUILDER; the entry itself said not to launder that into a platform claim, and then the row did exactly that. (2) The supposedly decisive Connect argument — one absolute `passing_score` per `CommCareApp`, so a draw is not commensurable with the gate — **only holds for a VARIABLE-size draw.** The specified mechanism was a FIXED 12-of-30, which keeps the denominator constant at 12, so `passing_score: 10` works normally. The argument never bit. The section is renamed **`Mechanisms a PDD must not assert`** and split: **Table A** = closed at the platform surface (Connect's verification-flags form no longer renders `gps`/`gps_radius_meters`; JavaRosa's calculate-recomputation semantics making a bare-`now()` duration permanently 0), **Table B** = buildable but outside ACE's toolchain today (question-bank randomization). Both tables produce the same PDD behaviour — do not assert it — and different escalation paths: Table A means the design changes, Table B means a **capability request**. Also corrected in Table A: an in-form GPS accuracy gate via an adjacent constrained question is **ACE policy-closed** (#723, PR #988), not platform-closed, and must not be described as impossible. New tiebreak: **when in doubt a mechanism goes in Table B** — under-claiming a constraint costs a capability request, over-claiming it costs the capability, and a false platform limit written into a Work Order outlives the constraint. `idea-to-pdd-eval` gains a **symmetric check**: asserting a Table B mechanism is *impossible* is itself a 1-point deduction + `[INFO]`. *Enforced:* `test/skills/pdd-must-not-assert-mechanisms.test.ts` pins randomization to Table B and fails on either retired claim by name. | ACE team |
| 2026-08-13 | **New reference section: `Known-unbuildable mechanisms` (ace#1213).** Three mechanisms have now been specified by Phase 1, shipped into the PDD, the Work Order AND the Phase-6 training materials, and only then found to be unbuildable — a hard GPS accuracy gate (ace#1006), an elapsed-time floor derived from bare `now()` (ace#995), and a randomized per-attempt assessment item draw (ace#1121). Each was already documented, but as **prose inside whichever component happened to be adjacent**, discoverable only by someone who already knew to look; Phase 1 had nothing enumerable to check a specified mechanism against. The new section is that list: per row, the mechanism, WHY it is closed (naming each enforcement surface and how), the sanctioned alternative, and the origin issue. `idea-to-pdd § Step 4a` now checks every enforcement/verification mechanism against it before specifying one, and `idea-to-pdd-eval § feasibility_headline_metrics` treats a listed mechanism asserted as enforced as a 2-point deduction + `[BLOCKER]`, hard-gating at >=2. Two deliberate design choices: (1) an **evidence-discipline caveat** — 'no per-attempt item draw is exposed on Nova's authoring surface' is a fact about ACE's BUILDER, not a proof about XForms. (2) A **bar for adding rows** — closure must be verified at the surface, not inferred from one failed build attempt, because an unverified row is worse than no row. **RETRACTED SAME DAY — see the correction entry above:** this version listed question-bank randomization as unbuildable on two arguments that were both wrong, and the section has since been split into Table A / Table B. Build-surface constraints Phase 1 never speaks to (itext ace#968, feature flags ace#1195) are cross-referenced rather than duplicated. *Enforced:* `test/skills/known-unbuildable-mechanisms.test.ts`. | ACE team |
| 2026-05-29 | **Created the library.** Extracted the deployability/fitness `REQUIRED:` brief paragraphs that previously lived inline in `pdd-to-deliver-app` and `pdd-to-learn-app` into named, parameterized components: `gps-accuracy-capture`, `init-safe-calculates`, `data-quality-constraints`, `case-write-back`, `structured-capture`, `section-timestamps`, `embedded-bc-script` (Deliver), `assessment-gate` (Learn), `localization-layer` (both — dedups the previously-duplicated localization paragraph). Each component pairs 1:1 with the `pdd-to-*-app-eval` fitness dimension that hard-fails a build omitting it. Closes the "reusable component library" item (PR-8 build track) from `docs/superpowers/specs/2026-05-29-eval-fitness-gap.md` / open decision #2. | ACE team |
| 2026-06-25 | **Added standing app-build instructions** (per-app guidance applied to every Nova build). New components: `learn-app-naming`, `end-of-form-previous`, `assessment-display-lifecycle` (Learn); `grid-menu-display` (Learn + Deliver); `deliver-app-naming`, `live-photo-capture`, `no-section-module-language` (Deliver). Extends the library beyond field/calculate/constraint patterns to app- and form-level build settings (naming, menu display, end-of-form navigation, photo appearance, assessment form Display Conditions, terminology). The "Other → free-text follow-up" requirement was already covered by `structured-capture`, so no separate component was added. Several components are CommCare-HQ settings not surfaced by Nova's documented MCP tools; they are emitted as brief instructions and the first Learn + Deliver test build must confirm (a) Nova applies them and (b) they are readable by the eval. Eval dimensions marked (NEW) are pending addition to the eval skills. | Sarvesh |
| 2026-07-01 | **Enforcement landed for the blueprint-readable components.** After the 2026-06-25 test builds confirmed which instructions Nova actually applies, added binary `[BLOCKER]` hard-gates (NOT weighted dimensions — no rubric-weight rebalancing) to the eval skills: `naming_convention` + `form_navigation` in `pdd-to-learn-app-eval`, `naming_convention` + `terminology` in `pdd-to-deliver-app-eval`. A violation forces suite verdict `fail`. The three HQ-layer components (`grid-menu-display`, `live-photo-capture`, `assessment-display-lifecycle`) remain provisional/unenforced pending the post-build step in `docs/superpowers/specs/2026-06-25-post-build-hq-settings-automation.md`. | Sarvesh |
| 2026-07-15 | **Post-build spike resolved the three HQ-layer components.** (1) `assessment-display-lifecycle` → **WON'T-DO** as a Display Condition (case-less Learn apps have no app-readable state for a `form_filter`); deprecated + removed from the `pdd-to-learn-app` emit-checklist; the behavior is already delivered Connect-side by `assessment-gate`. (2) `live-photo-capture` → verify side is now live on `main` (`app-release-qa` camera-only check, dimagi-internal/ace#867); decided always-on for Deliver (superset of #867's PDD-conditional verify); auto-apply via `commcare_patch_xform` is pending one live probe (no tool fetches the draft XForm yet). (3) `grid-menu-display` → verifiable from `suite.xml`, auto-apply pending a write-mechanism probe (HQ endpoint vs Playwright). Both apply-automations are tracked as `commcare-setup.residuals[]` per #867. | Sarvesh |
| 2026-07-27 | **Walkability components (first external domain-expert iteration).** Sophie Feintuch reviewed `hh-poverty-targeting/20260722-1341` and found 6 defect classes ACE's own evals passed (ace#979–#984). New components: `observable-before-derived`, `constraint-locality`, `consent-script-floor`, `threshold-coherence-flag` (Deliver); `discriminating-assessment-items`, `instrument-grounded-examples` (Learn). Root cause shared across all six: the build was graded against the PDD and a structural bar, never against **the lived sequence of a real visit or the competence of a real worker**. Two enforcement lessons baked in: (1) `constraint-locality` is checked **mechanically** in `app-release-qa` (bind-level, no LLM) because the class is 100% detectable; (2) `assessment_discrimination` is an **executed blind-guess probe**, not a prose criterion — `instructional_depth` already required "anti-guess (plausible distractors)" and still scored the decorative bank 9.4/10, so the fix is forcing the judge to show per-item work. Every finding verified against the deployed CCZ, not the Nova blueprint. | ACE (Sophie Feintuch review) |
| 2026-07-17 | **Built the post-build auto-apply (`app-hq-settings`).** New atoms `commcare_get_form_source` + `commcare_set_menu_display`; new Phase-3 skill `app-hq-settings` (Step 2.65, between `app-deploy` and `app-release`) patches `appearance="acquire"` onto Deliver image uploads and sets `display_style=grid` per module on both apps, then clears the matching `residuals[]`. `live-photo-capture` and `grid-menu-display` flip from provisional to **applied** (verified by `app-release-qa`). Fail-soft on this initial rollout (errors leave the residual open + are caught by `app-release-qa`, never halt Phase 3); end-to-end live validation lands on the first post-install runs. | Sarvesh |
| 2026-07-30 | **`discriminating-assessment-items` gets an authoring PROCEDURE, and `localization-layer` stops instructing an unbuildable mechanism.** (1) **ace#1014** — three measured authoring passes on the same 12-item bank (`spark-facilitator/20260730-1718`) showed the component's adjectives don't bite: 12/12 cold-guessable as built, 10/12 after full typography normalization, 9–10/12 after deliberate virtue-inversion. Typography is not the lever (q5 was exactly uniform at 65/65/65/65 chars and still fell; 7 of 10 misses were general competence alone) and virtue-inversion is not sufficient either (q1/q4 were properly inverted and still fell on structural tells). Rewrote the brief as **two gates** — Gate 1 behavioural plausibility, Gate 2 no structural giveaway (self-justifying key, minimal-claim tell, odd-one-out on a binary, absurdity elimination) — with virtue-inversion demoted to a third, weaker heuristic, plus a **mandatory pre-release self-check** cheap enough to run inside the build brief. Eval side: `assessment_discrimination` gains per-item structural-tell deductions, a **gate-margin hard-gate** (`ratio × 100 >= the PDD's unlock threshold` → fail; a 75% gate has zero margin, `9 * 100 div 12` = exactly 75.0), pre-test coverage, and the blind-probe harness contract — `get_form` returns stems, options AND the `qN_score` calculates atomically, so a self-probe is contaminated by construction and the probe must be run by separate agents on independently permuted neutral labels with picks committed before reveal. (2) **ace#968** — the component said to ship translations "via itext", but Nova exposes **no per-language / locale / itext channel on any tool** (`update_app` carries only `name` and `connect_type`), so it instructed something unbuildable; four architect instances across two opps each independently fell back to inline stacking and reported it as a deviation. Rewrote both brief paragraphs to name **inline multilingual authoring as the sanctioned mechanism**, require COMPLETE COVERAGE (English-only stays a hard fail), permit two degradations (bare proper nouns; compact slash form in short strings), and require short English source sentences plus a build-memo note where the PDD carries a literacy constraint. Eval side: `localization_match` in **both** `pdd-to-{learn,deliver}-app-eval` now grades coverage rather than mechanism — inline coverage takes full credit with an `[INFO]`, incomplete coverage and English-only both hard-fail, and the literacy/reading-load tension surfaces as a `[WARN]` for a human rather than a deduction against the build. | ACE team |
| 2026-07-31 | **`structured-capture` learns where options COME FROM (ace#1136), and `consent-script-floor` becomes a build-time component with a trigger that fires on spoken consent (ace#1137).** Both from `spark-facilitator/20260731-0656`, Deliver app `657a4bb7-fb2f-4a10-af43-8414707b2c43`. (1) **ace#1136** — the PDD spelled four fields `select`/`lookup` (`traditional_authority`, `group_village`, `village` "from registered communities", `community_id`) and the build shipped all four as free `text`; only `district`, whose option set was inline-enumerable from the source `.ccz`, came through as a real `single_select`. Root cause: neither this library nor `pdd-to-deliver-app` said anything about option SOURCES, so an architect with no list in hand degraded silently to `kind: text`. Nova's post-2026-07-31 surface makes a lookup-backed source buildable — `get_lookup_tables({app_id})` lists the app Project's data tables + column ids, `set_field_options_source` (then addressed by `app_id`; a staged private-work edit since 2026-09-28) atomically replaces a select's complete choice source with `{kind:'lookup', tableId, valueColumnId, labelColumnId}` or `{kind:'inline', options}` — and this component is the only place ACE names them. Widened the trigger to include "the PDD spells it select/lookup" and "the field feeds a Connect `entity_id`"; added the no-table-exists ladder (inline-enumerate → partial select + Other + build-memo entry → never a silent `text`); made a silent degradation an explicit defect; and stated that free text must never feed an `entity_id` (it forced a mid-run dedup-key change on this very run, and the replacement key `community_id` was free text too, so only the name-collision mode closed). (2) **ace#1137** — `photo_consent_script`, read aloud verbatim to an assembled village meeting before photographing them and the programme's only consent language, scored 4/6: `confidential` and `where the data goes / who sees it` both missing, on a programme whose photos go to an AI verification layer plus a 10% human audit sample. The PDD declared no consent *field*, so the old trigger ("the PDD requires recorded consent (any form with a consent gate)") read as not firing and the orchestrator emitted `embedded-bc-script` instead. Widened the trigger to any consent sought from the people whose data/images are captured — spoken, read-aloud, announced, Learn-taught, or field-gated; marked the component BUILD-TIME (the eval gate is the backstop, and discovering the floor one step before deploy means re-authoring consent language in N languages); noted the `embedded-bc-script` overlap explicitly (both fire; this one wins); added a worked six-element script; and named (d)/(e)/(f) as the elements builds actually omit. Eval-side wording still says "when the PDD requires recorded consent" / "read the consent field's hint" — flagged in the component for the owner of `pdd-to-deliver-app-eval` rather than edited here. | ACE team |
| 2026-07-28 | **`gps-accuracy-capture` stops requiring an unbuildable gate (ace#1006).** The component demanded "a capture-gate that re-prompts / refuses to accept a fix worse than the minimum." That is not expressible on EITHER enforcement surface: Nova rejects `validate` on `kind: geopoint` (#695/#699), the adjacent-gate workaround is closed by both #723 (FLW UX) and PR #988's constraint-locality parser, and Connect's verification-flags form no longer renders `gps` / `gps_radius_meters` at all (#1013 — posted as unrecognized keys, `ok: true`, never persisted on any run). Rewritten to the honest contract: tolerance in the hint, `gps_accuracy_m` submitted every visit, whole-range advisories, normalized lat/lon — plus a mandatory build-memo line recording that a stated tolerance is ADVISORY. New FORBIDDEN rule: an advisory whose branches cover only a band BELOW the tolerance (the >50 m blind spot that shipped in `hh-poverty-targeting/20260728-0705`) — every advisory must have an above-tolerance branch. Matching edits: `pdd-to-deliver-app-eval § Capture fitness` stops crediting the gate, `idea-to-pdd § Step 4a` stops letting a PDD assert an enforced tolerance. | ACE team |
| 2026-08-02 | **`assessment-gate` gains the bare-id calculate rule + a read-back check (ace#1119, partial).** `edit_field` with `calculate: "if(q1 = 'c', 1, 0)"` persists `q1` as a raw TEXT part — Nova does not resolve a bare id into a `field-ref` and emits no error, so `if(#form/q1 = 'c', 1, 0)` is the only form that resolves. Since every `qN_score` is `if(qN = '<key>', 1, 0)` and `user_score` sums those refs, one re-authoring pass using bare ids silently zeroes the scoring chain while the app still looks structurally correct. The component now mandates `#form/<id>` for every cross-field reference and requires a two-call read-back (`get_field` on one `qN_score` and on `user_score`; assert `calculate.parts` contains a `field-ref`) after any pass that rewrites scoring calculates. Cross-referenced from `init-safe-calculates` so Deliver authors hit it too. Does NOT close #1119 — its main finding (the authoring procedure doesn't produce discriminating items) is untouched. | ACE team |
| 2026-08-12 | **`discriminating-assessment-items` is re-pointed at item TOPIC selection and bank INDEPENDENCE; option-craft demoted to hygiene (ace#1187).** Re-measurement of the same 20-item bank (`spark-facilitator/20260810-0737`, Learn app `34a66bf7-9b48-40ef-aa56-31ac357e8a72`) with three readers — trained field persona **19.0/20**, untrained field persona **8.0/20**, untrained M&E domain expert **11/20** — showed the *reader*, not the options, was carrying the ace#1014 plateau. The expert proxy the eval had been briefing sat 15pp above the population the Deliver gate protects and understated true discrimination by 27% (A−C = 8.0 vs A−B = 11.0), and its edge was stability of exam technique rather than knowledge the training supplies. The component's own **"Ceiling, not field, measurement"** caveat had documented exactly this since 2026-07-30 while the eval hard-gated on the number anyway; that is now resolved rather than merely noted. Build-side rewrite: **Step 1 (the lever)** — before writing any option, name the taught rule, the module that teaches it, and the operation it protects (unpaid visit / blocked form / corrupted data); an item with no module is testing general competence, which an untrained worker already has, so it cannot move the contrast however its options are written. **Step 2** — at most ~1 item per underlying rule; duplicated rules inflate the nominal item count while effective resolution stays flat. **Step 3** — Gates 1 and 2 retained verbatim but explicitly reframed as *necessary, not sufficient*, and unable to rescue a Step-1 failure; the brief no longer implies option-craft can move the number. Padding is now named as what it is — a free mark that lowers the effective bar (5 free items turned a nominal 16/20 = 80% gate into 11/15 = 73%). The pre-release self-check leads with rule/module/operation + independence, and demotes the author's own cold pick to weak evidence (rewrite 2 self-predicted 5–7/12 and measured 9–10/12). Paired 1:1 with the contrast statistic in `pdd-to-learn-app-eval § assessment_discrimination` and the new `assessment_operation_coverage` dimension. | ACE team |
| 2026-08-12 | **New component `connect-supported-capabilities-only` — ACE apps may depend on no HQ feature flag but `commcare_connect` (ace#1195).** `spark-facilitator/20260810-0737` built the first ACE Deliver app to use **case-search inputs** (two per menu, all three menus). Nothing in the PDD asked for them; they came from the architect's default module authoring. They pulled in `search_claim` and `case_search_advanced`, **both `TAG_FROZEN`** in `dimagi/commcare-hq:corehq/toggles/__init__.py` — whose tag description reads *"This feature flag will be removed with an alternative solution in future. Do not add new projects to this list."* — with the advanced one further scoped to USS projects. `app-deploy`'s flag verification correctly detected the gap but emitted the wrong remedy ("email support@dimagi.com"), which asks Dimagi staff to override a stated internal policy for a capability the app never needed. The component states the rule as a **capability budget rather than a blocklist**, because Nova exposes flag-gated capabilities through the same tool surface as everything else with nothing marking them — banning only case search leaves related lookups, split-screen search and USH case-claim updates to sail through. The load-bearing distinction: **a case LIST is free, a case SEARCH is flag-gated**; the local list is served from the device casedb, which is why the Deliver smoke walked fine on a space where both flags were absent. Matching edit to `app-deploy` Step 4.5: it now branches on WHERE the requirement came from — traces to the PDD → operator email as before; does NOT trace to the PDD → `[BLOCKER]` build defect naming the capability to remove. Deliberately scoped: no slug→tag map was vendored (operator decision, 2026-08-12) — the instruction is "nothing but `commcare_connect`", which needs no lookup. | ACE team |
| 2026-08-12 | **`assessment-gate` gets the exactly-one-gating-instrument rule; `app-connect-coverage` stops mandating the defect (closes ace#1131).** The component said to wire `user_score` to `connect.assessment` at the PDD threshold but never said WHICH form, while clause (a) told the architect to build a pre-test AND a post-test — so architects wired both. `app-connect-coverage § Scope` then made it structural: its Learn row read "quiz-only (select inputs + `user_score` hidden) → `assessment`", and a **baseline pre-test has exactly that shape**, so a coverage pass would add the marker back even if a build removed it. Connect has no per-form distinction anywhere: one `passing_score` per `CommCareApp`, `process_assessments` sets `passed = score >= passing_score` for every submitted block carrying `user_score`, and every "has this worker passed?" surface uses any-passed semantics (`assessment_exists_subquery(passed=True)`, credentialing, the `passed` count). So a pre-test carrying the marker IS a gating instrument whatever its intro copy claims — measured live at 0.85 cold against an 80 gate, i.e. a worker who opened no module is recorded `passed=True`. Fixes: (1) the brief now says the marker goes on the **post-test only**, with the pre-test carrying `connect.learn_module` and computing its score internally for its own baseline labels; (2) a new mechanism block states the exactly-one rule with the Connect source citations; (3) `app-connect-coverage` splits its Learn quiz row into gating-post-test vs baseline-pre-test, says to decide **by role, not by shape**, and says a pre-test carrying `assessment` is a defect to REMOVE rather than coverage to preserve; (4) `app-release-qa` gains a **cardinality** halt (`learn-assessment-cardinality`) — exactly one form may declare `connect.assessment`, zero or ≥2 halts the release. The cardinality check has to live in release QA because `app_xml.py` never extracts assessments from the CCZ, so the behaviour is submission-time and marker-PRESENCE QA is structurally blind to it; the blueprint is the only pre-release surface that can see the count. | ACE team |
| 2026-08-12 | **`discriminating-assessment-items` enforcement moves off the author onto a measured build-time probe (closes ace#1119).** The component shipped a mandatory PRE-RELEASE SELF-CHECK graded by the same agent that wrote the bank — while the component's own text records that author self-prediction here is worthless (ace#1014's rewrite 2 self-predicted 5–7/12 and measured 9–10/12). New `pdd-to-learn-app § 4d` replaces the prediction with a measurement at build time, alongside the existing 4a/4b/4c post-build pre-checks: two separate agents, PDD-derived FLW persona, stems and options only, independently permuted neutral labels, picks committed before reveal, scored against the live `qN_score` calculates. Gate is `untrained_max × 100 >= the PDD's unlock threshold` → rewrite the items the probe got right, **bounded at two cycles**, then record a residual and proceed. Deliberately a FLOOR, not the eval's contrast: it catches only 'the protected population passes cold', and the brief says explicitly not to tune against it beyond clearing it — chasing an absolute cold score is what ace#1187 cost two authoring cycles. Calibrated on three real banks with large margins (decorative hh-poverty 20260722 fires at 1.00; spark-facilitator 20260810 clears at 0.55; hh-poverty 20260730 clears at 0.17). Skips below 5 scored items (degenerate, ace#1042). Carries a topology note: the step calls `Agent` so it must run at level 0, which holds because `commcare-setup` is executed inline — if the skill is ever dispatched as a subagent, skip and let the eval carry it rather than restructuring the phase. The self-check paragraph stays as authoring hygiene, now labelled as such. | ACE team |
| 2026-08-13 | **Retired the cold-read probe on BOTH sides; `discriminating-assessment-items` is now enforced by a structural audit (ace#1206).** The 2026-08-12 entries above hardened a persona-based blind-reader measurement in two places — a blocking build-time floor in `pdd-to-learn-app § 4d` and a trained-minus-untrained contrast in `pdd-to-learn-app-eval § assessment_discrimination`. Both are removed. **(1)** The eval's gate was arithmetically the statistic the same revision had just declared too noisy to gate on: `delta <= 1 - untrained_ratio`, tight whenever the trained reader scores 100%. **(2)** More fundamentally, the untrained reader is an LLM told to role-play a low-literacy CHW, and an LLM's floor is its own competence — it still reads English fluently, does the arithmetic, and eliminates options. For a CHW curriculum whose taught rules are largely "record what happened, honestly", the proxy passing cold is the EXPECTED result for a GOOD bank, so it cannot be a failure signal; the only way to drive it down is arbitrary trivia, which is harder to learn and less useful in the field. The metric's gradient pointed away from good material for the cohort it protected. No ACE bank has ever been put in front of a real CHW, so the LLM->CHW inference was never validated while being load-bearing for a gate. Trigger: `spark-facilitator/20260812-1635` — untrained persona 11/12 twice with identical miss sets, trained 12/12, on a build scoring 8.45 with complete trilingual coverage, worked examples from the real instrument and correct conditional gating. **The replacement asks the same question structurally**: enumerate the taught rules where common sense gives the WRONG answer (a convention that reads backwards, a deliberate non-payment, an inclusion rule, a named window or threshold) plus the high-consequence operations, map each scored item to the rule it keys on, and score coverage with counter-intuitive rules weighted double — from the artifact, with no persona, no dispatched agents and no run-to-run noise. An item whose distractors are all rejectable on sight is EXCLUDED from coverage rather than deducted for, so the penalty scales with how hollow the bank is — a capped deduction let nine hollow items cost the same as two and failed the negative control on measurement. Uncovered rules return as `repairs[]`, a work order the orchestrator hands to `pdd-to-learn-app` (never applied by the judge, which would converge on passing itself), capped at one round. Component text went 216 -> ~120 lines; the authoring guidance now leads with TOPIC selection and counter-intuitive coverage, and option craft is explicitly hygiene. Kept from the retired pass: the framing that an item nobody can answer without the training is perfect even if it looks easy. Negative control unchanged — `hh-poverty-targeting/20260722-1341` covers ~0 counter-intuitive rules and takes the absurd-distractor deduction on every item. | ACE team |
| 2026-08-13 | **New `screen-grouping` component — nothing governed screen composition (hh-poverty-targeting/20260812-2034).** A Nova `kind: group` compiles to a CommCare field-list, so every child shares ONE scrollable screen — and no component said so at build time: `observable-before-derived` governs question ORDER, `constraint-locality` governs CONSTRAINTS, and that was the whole surface. `pdd-to-deliver-app`'s Steps 4a-4f checked field counts, one-form-per-module, case write-back, case-list columns, the deliver marker and option sources; `pdd-to-deliver-app-eval` had ten dimensions. None looked at how many questions share a screen. So an architect grouping by relevance-condition (defensible on its own terms) put **all ten PPI indicators plus the household roster repeat on one screen**, cleared every Phase 3 gate, and scored `field_answerability` **9.5**. It surfaced two steps later while authoring the Phase 6 smoke recipe — after upload — costing a re-upload, a fresh HQ app id and an orphan to soft-delete; after Phase 4 it would have cost a delete-and-recreate of the Connect opportunity. **This is explicitly NOT a one-question-per-screen rule** (operator ruling, Jon 2026-08-13: multiple questions per screen is good design when they belong together; it just "shouldn't be a super long scroll") and must never be graded as one. The component states the coherence rule — group by a shared recall period / answer source / instruction, split when that changes, and give a question its own screen precisely when its rule DIFFERS (the 30-day electricity item among 7-day consumption items earns its own screen, and that separation is itself a teaching aid). Thresholds live in `lib/screen-shape.ts` so the brief, the build check and the eval cannot drift. Also extends `assessment-gate` (b): when the PDD names required topics and a per-topic minimum, the GATING bank must cover THOSE topics — a topic tested only in the non-gating pre-test is not covered by the gate, and a deliberate re-allocation must be named in the build memo. *Enforced:* `pdd-to-deliver-app § Step 4g` + `test/lib/screen-shape.test.ts` (regression anchor is the exact shipped group). | ACE team |
| 2026-08-23 | **`constraint-locality` gains a zero-row carve-out — a MINIMUM-rows gate must be bound OUTSIDE the repeat it counts (ace#1560).** The rule as written ("may reference only `.` or same-repeat siblings") licensed the one shape that silently never fires: on `hh-poverty-targeting/20260819-1435` (Deliver app 8c57579d-bc5a-40df-8e60-0c26d030bb38, released v5) `member_confirm` — a field INSIDE the `roster` repeat — carried `constraint="count(/data/roster[member_confirm = 'yes']) >= 1"`. A constraint on a node inside a repeat is evaluated per repeat INSTANCE, so at zero repetitions it never evaluates at all, and a completed visit with an EMPTY roster was submittable: `i2_household_size` derived 0 and the PPI card forfeited its largest single indicator (31 points). Invisible to the FLW (no score is shown) and invisible to a device walk for the same reason — it took an eval reading the released binds. Locality and reachability are different properties and only the first was checked. Verified against the runtime rather than argued: played through upstream `commcare-cli.jar` (`org.javarosa.engine.XFormPlayer`), the defective form COMPLETED entry with the repeat declined and emitted `<i2_household_size>0</i2_household_size>`; the same rule bound after the repeat blocked the identical walk with `Input yes is invalid!`. The check is deliberately narrow — only a LOWER bound (`>= N` / `> N` and reversed) is a minimum; a cap (`count(…) <= 10`) is correctly placed inside the repeat and must never be flagged. *Enforced:* `lib/constraint-locality.ts` (`findMinimumCardinalityGate`, `kind: 'dead-repeat-cardinality-gate'`, severity `blocker`) + `lib/constraint-locality.test.ts`, with the real shipped bind as the negative control; halts in `app-release-qa` as `dead-repeat-cardinality-gate`. | ACE team |
| 2026-08-25 | **`grid-menu-display` is no longer briefed to Nova (closes dimagi-internal/ace#1632).** The component was in the `pdd-to-{learn,deliver}-app` emit-checklists — i.e. its Brief paragraph went verbatim into the `/nova:autobuild` brief — while its own **Enforced by** says it is applied POST-BUILD by `app-hq-settings` (Phase 3 Step 2.65) via `commcare_set_menu_display` + `commcare_set_app_menu_display`. Nova's authoring surface has no menu-display-format control at all, so every architect build was asked for something structurally impossible and reported a spurious "unmet requirement" in the build memo — the one artifact meant to carry REAL deviations — twice per run (Learn + Deliver). Live on `bednet-check-2-visit/20260825-1310`: the Learn architect searched the deferred tool catalogue three ways, found no atom, and reported it unmet; Step 2.65 then applied all three fields HQ-side on the first attempt and verified them from the raw app doc. Both emit-checklist entries now say **do NOT put it in the Nova brief** and name the post-build owner, and the component carries a `DO NOT BRIEF THIS` bullet stating the general rule (a component enforced by a post-build skill is never briefed). *Enforced:* `test/skills/post-build-components-not-briefed.test.ts`. | ACE team |
| 2026-08-25 | **`live-photo-capture` is no longer briefed to Nova either (closes dimagi-internal/ace#1640).** The sibling instance of the ace#1632 defect, one component over: it sat in `pdd-to-deliver-app`'s emit-checklist while its own **Enforced by** says it is applied POST-BUILD by `app-hq-settings` § Step 3 (`commcare_get_form_source` -> inject `acquire` -> `commcare_patch_xform`) and gated by `app-release-qa` (`camera-only-appearance-missing`) — and `pdd-to-deliver-app-eval` already said in so many words that it "is not representable in the Nova blueprint". Confirmed against Nova's LIVE `add_fields` / `edit_field` schemas rather than our own docs: no field kind has an `appearance` slot (`caseWrite.mode` saves a link to the attachment, which is a different thing), so the paragraph was unsatisfiable by any call the architect has. Entry now marked **do NOT put it in the Nova brief** with the post-build owner and gate named, plus a `DO NOT BRIEF THIS` bullet here. The `KNOWN_UNMARKED` ledger row in `test/skills/post-build-components-not-briefed.test.ts` is deleted, so the rail now enforces the rule with no exception. | ACE team |
| 2026-08-25 | **`connect-supported-capabilities-only`'s brief no longer instructs UNCONDITIONAL case-list authoring (closes dimagi-internal/ace#1652).** The clause conflated two different things: *don't use case SEARCH* (correct, always) and *therefore give each menu a case LIST* (correct only for a menu a worker navigates THROUGH to reach an existing record). On a registration-only module the entry's only session datum is `function="uuid()"`, so CommCare pushes no entity-selection screen and the authored columns are unreachable by construction — `app-release-qa` Step 2.8 raises `[BLOCKER] case-list-unreachable` on exactly that shape. ace#1281 closed this class at the OTHER producer (`pdd-to-deliver-app` § 4d's case-list *heal*, which now correctly declines), but § 4d only ever fires on a module whose `caseListConfig.columns` is EMPTY — and this brief, whose trigger is **always**, had already populated it. Same class, different door: the configuration was authored upstream of its own guard. Observed on `hh-poverty-targeting/20260824-1404` (HQ app `f94db1bd…`, build v10 `is_released: true`): one `<entry>`, one `uuid()` datum, a dead 4-column detail set traceable to this paragraph. It is also unhealable after the fact — Nova refuses to remove the last visible Results column from a module that declares a case type — and the PDD (`archetype: atomic-visit`, census-saturation, each household surveyed at most once) implies no followup form, so neither documented remediation was available. The second half of the clause is now scoped to navigate-through menus, with the registration-only carve-out stated explicitly. Checked while in the file: no other always-on component instructs case-list authoring. *Enforced:* `test/skills/component-brief-case-list-scoping.test.ts`. | ACE team |
| 2026-09-26 | **`payability-scoped-key`: the clamped key no longer claims over-cap encounters "collide onto a key Connect has already paid" (ace#2512).** With the `duplicate` flag off — always, on ACE opportunities — Connect resets a repeat key to `pending`, auto-approves it and pays it again, so the clamp groups the over-cap encounter but does not stop its payment. The cap now also requires a computed `payable_slot` field plus a Phase 4 `form_field_rules` row, and SCOPE adds that a rejected visit still counts toward `max_daily` / `max_total`, so non-payable record kinds go on a form with no `deliver_unit` marker. Source: commcare-connect `form_receiver/processor.py` `clean_form_submission` + `opportunity/models.py` `CompletedWork.payment_accrued`. *Enforced:* `test/skills/repeat-entity-id-payment.test.ts`. | ACE team |
| 2026-10-03 | **Build memo retired — decisions.yaml is the review artifact (schema v6).** Every "record it in the build memo" now lands as a decision row (choices a reviewer could disagree with) or under the build summary's `## Build notes` (check records with no decision), and Brief paragraphs ask the architect for its build report, which the build skill transcribes; the new "Where a component's disclosures land" note states the split once. Contract: docs/decisions-contract.md. | ACE team |
