# Program Design Document (PDD)

## Opportunity: [Name]
**Date:** [Date]
**Author:** [Name]
**Archetype:** [atomic-visit | longitudinal-visits | focus-group | multi-stage]

> **Archetype guidance.** ACE skills branch on this field. Pick the closest single archetype, or `multi-stage` for PDDs that combine archetypes across stages (then declare each stage's archetype in its section header — see Stage examples below). The current supported archetypes are:
>
> - **`atomic-visit`** — one FLW visit produces one structured delivery (photo + GPS + form). Verification is automated. Examples: turmeric market survey, household-level data collection. **Default if unspecified.**
> - **`longitudinal-visits`** — repeat visits to a durable entity (community, household, patient, farm) over time. CommCare case management: case type + registration + follow-up forms against a case list. The paid unit is still one visit, but a visit's validity can depend on the entity's history. Pick this over `atomic-visit` whenever the same subject is visited more than once and the visits are not interchangeable; pick it over `multi-stage` whenever entities progress independently of each other. Example: FCAP community facilitation.
> - **`focus-group`** — one FLW-facilitated group session produces qualitative content (audio + per-domain summaries + attendance). Verification mixes automated session-level checks with AI-assisted content evaluation. Example: vaccine-hesitancy Stage 1.
> - **`multi-stage`** — combines two or more archetypes across sequenced stages, each with its own gate. Stage 1 may be `focus-group`, Stage 2 may be `atomic-visit`, etc. Example: full vaccine-hesitancy PDD.
>
> Adding a new archetype is a framework change — see `skills/README.md` (when it exists) or the `## Archetypes` section of any skill that branches on it.

---

## Problem Statement
[What health/development problem does this intervention address?]

## Intervention Design
[How does the intervention work? What is the mechanism of change?]

## Learn App Specification

> **Archetype-conditional.** For `atomic-visit`, `longitudinal-visits` and `multi-stage`,
> fill out the sub-sections below as the full training curriculum.
>
> For **`focus-group`**, this section describes a **minimal sentinel
> Learn app** — a one-form readiness gate, not a training curriculum.
> The real facilitator training lives out-of-band (per-opp OCS chatbot
> + handbook gdoc + coordinator-graded practice-session audio review,
> documented in § Facilitation Protocol below). The sentinel exists
> because (a) `connect_create_opportunity` requires a non-null
> `learn_app`, and (b) it provides one in-app gate ensuring the
> facilitator has completed practice-session-pass before they're
> cleared to submit attestation forms. See `pdd-to-learn-app/SKILL.md
> § Archetypes § focus-group` for the canonical sentinel spec (one
> "Briefing Acknowledgement" form with `acknowledge_readiness` y/n,
> Connect markers `learn_module` + `assessment`).

### Learning Objectives
- [What must the FLW be able to do after training? List by module.]

### FLW Work-Unit Structure
The unit of FLW work depends on the archetype:

- **`atomic-visit`** — one FLW visit produces one structured delivery.
  Fill in:
  - Visit frequency: [daily / weekly / monthly]
  - Expected visits per FLW: [number]
  - Duration per visit: [minutes]
- **`longitudinal-visits`** — one FLW visit to one followed entity.
  Fill in:
  - The entity: [what is followed over time; case type]
  - Expected visit sequence: [the visits, in order]
  - Cadence: [interval; note any change across the arc]
  - Expected active entities per FLW: [caseload]
  - **Payability against history:** [is the same activity twice payable?
    out-of-order? per-entity cap? — never leave blank; silence here makes
    the payment predicate "any visit counts", ace#1462]
  - **`entity_id` composition:** [default
    `concat(<case_id>, '-', <activity_code>)` = one entity row per activity
    per entity. The key groups; it does not cap — a repeat is paid again
    (ace#2512), so name the Connect-side stop for any per-entity cap]
- **`multi-stage`** — per-stage. Declare each stage's archetype and fill
  in that archetype's bullets in the stage's own subsection.

### Forms
| Form Name | Purpose | Key Fields |
|-----------|---------|------------|
| | | |

## Facilitation Protocol (`focus-group` archetype only)

> Use this section in place of "Learn App Specification" when archetype is `focus-group`.

### Training surface
- **OCS chatbot** (per-opp, Phase 5) — primary reference for facilitation craft + post-session writing guidance. Loaded with the FGD Guide + Output Specification + handbook gdoc via the chatbot's RAG content.
- **Facilitator handbook gdoc** — the LLO's prep doc; distributed out-of-band, referenced from the OCS chatbot's RAG content.
- **Practice-session audio review** — pre-fielding certification gate. Facilitator records a practice FGD, uploads audio, coordinator reviews and either passes (cleared for live fielding) or fails-with-notes.

### Facilitator profile
- Native fluency in working language: [yes/no]
- Prior community-work experience required: [yes/no; minimum years if yes]
- Facilitator-to-group ratio: [1 facilitator + 1 notetaker per group / other]

### Session logistics
- Session length target: [minutes]; hard cap: [minutes]
- Per-session payment (facilitator + notetaker): [USD-equivalent range]
- Training stipend on practice-session-pass: [USD-equivalent]
- Venue acceptable list: [neutral community space / school room / community hall / courtyard / other-with-justification]
- Venue disallow list: [health facilities / leader compounds / private homes of high-status families / other]

### Recording + consent
- Audio minimum duration: [minutes; default 45]
- Audio consent fallback: [if any participant declines, audio device OFF whole session — notetaker only / other]
- Photo policy: [attendance sheet only, NO participant faces by default / other]

## Deliver App Specification

> Section content branches on `Archetype:`. Skip sub-sections that don't apply.

### Services Delivered
- [What does each completed FLW work-unit produce? For **atomic-visit**: per-beneficiary form + verification artifact. For **focus-group**: one completed FGD session attested by a small CommCare form + a separately-submitted Google Doc with the qualitative content. For **multi-stage**: per-stage entry.]

### Workflow
- [Step-by-step from work-unit start to submission.]

### Case Management
The "case" depends on the archetype:

- **`atomic-visit`** — one case per beneficiary; lifecycle `create → update → close`.
  Fill in:
  - Case types: [list]
  - Case lifecycle: [create → update → close criteria]
- **`focus-group`** — one case per session; case-create only on the
  attestation form. **No case lifecycle beyond per-session attestation
  submission.** Reviewer verification happens out-of-band (via Connect
  FormRepeater observation feedback), not via a separate Deliver form.
  Fill in:
  - Case type: [e.g. `fgd_session`]
  - Note: NOT per-beneficiary. The Deliver app is the **payment trigger
    only** — all qualitative content (per-section themes, quotes,
    post-FGD report, reflection) lives in a **separately-submitted
    Google Doc**. The attestation form captures session metadata +
    artifacts (audio, photo, gdoc link). See `Output Specification
    (gdoc structure)` below for the gdoc shape.
- **`multi-stage`** — per-stage. Declare each stage's archetype and
  follow its case-management shape.

### Output Specification (gdoc structure, `focus-group` archetype only)

> Use this subsection when archetype is `focus-group`. The gdoc is the
> qualitative-content surface; CommCare captures only metadata +
> artifacts (audio file, attendance photo, gdoc link) via the
> per-session attestation form.

The facilitator's session gdoc should contain:

- **Per-section summary** (one block per FGD section): themes
  (3-6 bullets with specifics — named barriers, named options, named
  motivators); notable verbatim quotes (2-4, role-attributed: "mother"
  / "father" / "grandmother", NOT by name); level of consensus
  (strong agreement / mixed / strong disagreement, with one-line
  justification); time spent (minutes).
- **Post-FGD report**: top 5 things we heard; most-cited barriers (rough
  frequency order); per-program-option reactions (one block per option
  described in the PDD's Question Guide); surprises; facilitator
  recommendations.
- **Facilitator reflection**: 150–300 words on what surprised them,
  what fell flat, what to do differently next time.

The OCS chatbot for this opp is loaded with this Output Specification so
facilitators can ask it "what should I put in section 3?" during
write-up. The gdoc lives in the LLO's or ACE's shared Drive, not in
CommCare; the attestation form does **not** carry a `gdoc_link` field
(the gdoc is written after the form is submitted). Coordinator review
matches attestation to gdoc by `(FLW identity, session_date, venue)`
tuple, out-of-band.

## Target Population
- Beneficiary criteria: [who]
- Geographic scope: [where]
- Expected reach: [number of beneficiaries]

## FLW Requirements
- Number of FLWs: [number]
- Skills/qualifications: [list]
- Geographic distribution: [description]

## LLO Preference
- Preferred LLOs: [names, if known]
- LLO criteria: [what capabilities are needed]

## Solicitation
> Phase 7 (Solicitation Management) reads this section to publish a solicitation
> on labs.connect.dimagi.com that LLOs respond to. All fields below are optional
> — defaults apply if omitted, and the long-term flow (where ACE doesn't pre-name
> LLOs) leaves Preferred LLOs above empty so the solicitation goes to the public
> labs portal.
- Solicitation type: [EOI | RFP — default EOI]
- Response window: [number of days; default 14]
- Response template: [optional list of questions for responders; if empty, falls back to a default 6-question template covering experience, recruitment, timeline, supervision, language capacity, and budget]

## Success Metrics
| Metric | Target | Measurement Method |
|--------|--------|--------------------|
| | | |

## Evidence Model

> **What this section is for.** ACE downstream skills (`connect-opp-setup`, `app-test`, `flw-data-review`, `cycle-grade`) read this section to know what to verify, what to test for, what to analyze, and how to grade. The goal is **one place** where the PDD declares "what counts as a good delivery," using a consistent vocabulary across all archetypes.
>
> Three layers, increasing in cost and decreasing in automatability:
>
> - **Layer A — Delivery proof** (the thing happened). Automated, hard gates. Used by `connect-opp-setup` to set verification rules.
> - **Layer B — Content proof** (it was done properly). AI-assisted or structured human review. Used by `app-test` and `flw-data-review`.
> - **Layer C — Cross-delivery quality** (the data is useful). AI synthesis across deliveries. Used by `flw-data-review` and `cycle-grade`.
>
> Every PDD must fill in all three layers, even if Layer C is "not applicable, single-shot delivery." Worked examples for both `atomic-visit` and `focus-group` archetypes are in `docs/examples/pdd-stress-test-observations.md`.

| Layer | Purpose | Captured by | Verified by |
|---|---|---|---|
| **A — Delivery proof** | [What artifacts prove the delivery happened?] | [Form field, photo, audio, GPS, attendance, etc.] | [Automated check — what condition must hold?] |
| **B — Content proof** | [What artifacts prove the delivery was done properly?] | [Per-domain summary, photo content, form-field substance, etc.] | [AI-assisted check or structured human review — what's the rubric?] |
| **C — Cross-delivery quality** | [What patterns across deliveries indicate the dataset is useful?] | [Theme variance across segments, outlier detection, saturation, etc.] | [AI synthesis or analyst review — or "N/A — single delivery"] |

## Timeline
- **State where the clock starts.** If the rows below begin at
  solicitation-open (the normal shape for a solicited engagement), say so —
  `solicitation-create` must subtract the pre-award rows before deriving
  `expected_end_date`, and an unlabelled total is ambiguous between
  "from solicitation-open" and "from award" (dimagi-internal/ace#1858).
- Start date: [date]
- End date: [date]
- Key milestones:
  - [Milestone 1]: [date]
  - [Milestone 2]: [date]

## Program Parameters

> **Required, and machine-checked** (`idea-to-pdd-qa § program_parameters_coherent`).
> This is the typed handoff: every decision THIS document makes that a LATER
> phase must apply verbatim, and that cannot be applied in the artifact Phase 1
> produces. Prose elsewhere in the PDD is not a handoff — a later phase has to
> notice it, and when it does not the value silently falls back to a skill
> default. Keys are snake_case; omit a row only when this PDD genuinely does not
> decide it. Unknown keys are allowed.
>
> **Every row carries a Provenance cell** (`idea-to-pdd-qa §
> program_parameters_provenance`; ace#2364). Downstream phases read this table,
> not the prose, so a value ACE worked out must not look like one an author
> wrote. Exactly one of:
>
> - `read: <document § ref>` — an author document for THIS programme states the
>   value; cite where (`read: Learn annex §2`).
> - `derived: <decision-id>` — ACE chose or computed it. Name the
>   `decisions.yaml` row that records the choice, so a reviewer can find where
>   the number came from. A purely mechanical value worked out from other rows
>   of this table may name those keys instead (`derived: daily_cap_per_flw,
>   flw_count_max`) and needs no decision row of its own.
> - `borrowed: <source>` — taken from reference material about a DIFFERENT
>   programme (a model-comparison column, another country's rollout). Never
>   `read`. When it drives a live value, record a decision row so it reaches a
>   reviewer as a question.
>
> Only `read` values may be attributed to the author in correspondence, the
> Work Order or a solicitation; `derived` and `borrowed` values are provisional.

| Key | Value | Provenance |
|---|---|---|
| learn_passing_score | [0–100. The Learn gate as a PERCENTAGE. **Not settable on the app** — Nova's `connect.assessment` exposes only `{id, user_score}` — so this reaches Connect via Phase 4's `connect_create_opportunity.learn_app.passing_score` and nowhere else.] | [read / derived / borrowed — see above] |
| assessment_items | [number of scored items in the gating assessment. Checked against the threshold: with N items the attainable scores are `k*100/N`, so e.g. 90 over 6 items is only reachable by scoring all six and is really a 100% gate.] | [read / derived / borrowed — see above] |
| payment_rate_min | [lower bound of the proposed band] | [read / derived / borrowed — see above] |
| payment_rate_max | [upper bound] | [read / derived / borrowed — see above] |
| payment_rate_currency | [e.g. USD] | [read / derived / borrowed — see above] |
| payment_rate_unit | [what one payment buys — must be the SAME grain as `entity_id_grain` below, because Connect resolves payable units by `entity_id`. If the grain keys on a date, the unit is a worker-DAY (e.g. "verified follow-up day"), not a visit, however the Deliver app describes it. ace#1420.] | [read / derived / borrowed — see above] |
| daily_cap_per_flw | [max payable units per FLW per day] | [read / derived / borrowed — see above] |
| total_cap_per_flw | [max payable units per FLW over the opportunity] | [read / derived / borrowed — see above] |
| flw_count_min | [cohort size lower bound] | [read / derived / borrowed — see above] |
| flw_count_max | [upper bound] | [read / derived / borrowed — see above] |
| expected_reach_min | [beneficiaries/entities lower bound] | [read / derived / borrowed — see above] |
| expected_reach_max | [upper bound] | [read / derived / borrowed — see above] |
| entity_id_grain | [the payment dedup grain in words, e.g. "worker username + encounter date" — note this example groups several same-day events by one worker onto ONE payment entity, so `payment_rate_unit` above must be quoted per DAY — and since Connect still pays each approved visit on that entity (ace#2512), the per-day rate holds only with `max_daily` = 1 or a verification rule rejecting same-day repeats; name which. For a per-event unit, the grain needs a per-event key (e.g. "worker username + visit uuid").] | [read / derived / borrowed — see above] |
| paid_visits_per_entity | [OPTIONAL; fill it for `archetype: longitudinal-visits`. How many visits to one entity are paid: `1` when the design pays once per entity (the stop is a case closure or a rule, not the key), or `every` when each repeat visit is paid. `idea-to-pdd-qa § platform_constraints` reads it to pick the default for decision row `platform-repeat-visit-same-entity-is-duplicate` (ace#3558); left out, the row defaults to adding a period key.] | [read / derived / borrowed — see above] |
| entity_state_taxonomy | [REQUIRED when the followed entity carries states the app must name (always for `archetype: longitudinal-visits`). The entity's phase/stage/status vocabulary, in the PARTNER's own words, one line: `<value>=<Label> (steps <a>-<b>); <value>=<Label> (steps <c>-<d>) [source: <the document that fixes this vocabulary, as named in inputs/>]`. Omit the `(steps …)` clause when the lifecycle numbers no activities; keep `[source: …]` whenever a partner document — not this PDD — is the authority. Prose in § Entity Lifecycle is NOT a handoff: it is exactly where this got lost on `spark-facilitator/20260820-0817`, and the Deliver app shipped four invented phase names for the partner's own published process (ace#1564). Leaving this row unfilled HALTS the build rather than licensing an invented vocabulary. **A followed entity with NO states** (every visit is the same activity and nothing progresses — e.g. a group paid per session) writes `stateless [source: <doc>]`: declared with zero states, it passes QA and Phase 3 builds no state field (ace#2774). `none` / `n/a` read as an unfilled row, not as stateless.] | [read / derived / borrowed — see above] |
| followed_entity_case_type | [REQUIRED for `archetype: longitudinal-visits` and `multi-stage`. The CommCare case type of the entity a paid visit SERVES — the person or thing the programme follows (e.g. `participant`, `household`), as § Entity Lifecycle names it. On a child-case design (crop cycles, sessions, pregnancies under a woman) name the PARENT the programme follows, not the child. Phase 3 records that entity's id in a hidden `<case_type>_case_id` on EVERY paid form, and `app-release-qa` fails a paid form that does not: on `smallholder-seasonal/20261012-1549` the paid Harvest visit named only the crop cycle, so no report could attach it to the woman (ace#2889). A `multi-stage` programme whose stages follow no entity writes `none (<reason>)`.] | [read / derived / borrowed — see above] |
| duplicate_gps_rule | [ONLY when the PDD de-duplicates entities by GPS proximity. The WHOLE rule, not just the radius, one line: `radius_m=<n>; applies_when=both_accuracies_below_radius; fallback=identifiers`. Drop `applies_when` only when the GPS test runs whatever the readings' accuracy; drop `fallback` only when nothing else decides duplicates. **Do not emit a bare `duplicate_gps_radius_m` scalar** — it cannot say whether the radius is conditioned, so the condition is lost to every later reader, and `threshold-coherence-flag` then reads an accuracy-conditioned rule (coherent by construction) as an unconditioned radius under the tolerance (incoherent). ace#2373; classifier `lib/gps-dedup-coherence.ts`. Record the rule as the author wrote it — never raise or tie the radius to satisfy a coherence check.] | [read / derived / borrowed — see above] |
| cap_rationale | [REQUIRED only when a cap cannot bind — i.e. `flw_count_min × total_cap_per_flw` exceeds `expected_reach_max`. Say why it is deliberately non-binding, or correct the numbers. Picking the value is a program decision; noticing the incoherence is not optional.] | [read / derived / borrowed — see above] |
| connect_delivery_type | [REQUIRED. The Connect delivery-type **slug** this programme runs under, taken from `connect_list_delivery_types` on the PM org — never invented. Pick the type that describes the WORK (`nutrition`, `malaria`, `interview`, …); if none fits, say so in this row and raise it with the Connect team rather than settling for the nearest label. It is a design-time decision because `connect_update_program` CANNOT change it after create — the only correction is a replacement program. Undeclared, Phase 4 guesses: measured on `ai-demo-space` 2026-09-16, seven of eleven live turmeric programs run as `Interview` for a market survey.] | [read / derived / borrowed — see above] |
| opportunity_country | [REQUIRED. The country the work happens in. ISO 3166-1 alpha-3 preferred (`IND`, `NGA`); a plain country name is accepted and normalized. Create-time-only on the program. **If the inputs name no country, write `NGA`** (owner default 2026-12-02, `resolveProgramLocale` in `lib/program-locale.ts`, ace#3618) with provenance `default — owner default 2026-12-02; the design names no country` and a `recommended-confirmation` decision row. Never a placeholder country.] | [read / derived / borrowed — see above] |
| llo_org_slug | [OPTIONAL — set it whenever the LLO is already known, which makes Phase 8's solicitation unnecessary and lets it be `skipped`. **The Connect SLUG, not the organisation's name.** It is visible only in the org's Connect URL: `https://connect.dimagi.com/a/stewari/opportunity/` → `stewari`. A display name is refused — `connect_send_llo_invite` rejected the PDD-recorded `stewari_nm_sandbox` with *"Object with slug=… does not exist"* and accepted `stewari` first try (turmeric-market-study/20260914-1742). Note `/a/<slug>/opportunity/` 404s for an org `ace@` cannot see, so a 404 means "no access", not "no org".] | [read / derived / borrowed — see above] |
| llo_contact_email | [OPTIONAL, but REQUIRED whenever `llo_org_slug` is set — without it no outbound LLO contact can be automated, and the work-order round-trip cannot start.] | [read / derived / borrowed — see above] |
| llo_contact_name | [OPTIONAL — the human's name, for `{{LLO_FIRST_NAME}}` substitution in outbound email.] | [read / derived / borrowed — see above] |
| chatbot | [`included` (default) or `none`. Does this programme have a support chatbot (Phase 5's OCS bot, and the Phase 7 Coach cloned from it)? Write `none` ONLY when the inputs say there is no chatbot, and quote them in `chatbot_reason`; otherwise `included`. Never infer it, and never from a phase being skipped. Resolved once into `run_state.yaml.scope.chatbot` (`lib/chatbot-scope.ts`, ace#3320): with `none`, Phase 5 is skipped, the training materials say nothing about a support chatbot, and Phase 7 builds no Coach.] | [read / derived / borrowed — see above] |
| chatbot_reason | [REQUIRED when `chatbot` is `none`: why, quoting the input that says so (e.g. `"No chatbot" — operator brief § scope fence`). A `none` with no reason halts the run at the Phase 1→2 boundary.] | [read / derived / borrowed — see above] |
| worker_roles | [The kinds of worker who will claim THIS opportunity, comma-separated (e.g. `FLW, enumerator`). One role → `FLW`. Read by `idea-to-pdd-qa § platform_constraints`: with more than one role, `learn_module_visibility` below is required, because Connect counts EVERY Learn module toward every worker's completion (`config/platform-constraints.yaml`, ace#3036).] | [read / derived / borrowed — see above] |
| learn_module_visibility | [`all-workers` (every worker sees and completes every Learn module — the only shape one Learn app can complete) or the gating you intend (`per-role`, `per-component`). Anything but `all-workers` FAILS QA unless `opportunity_structure` is `per-role` with one Learn app per role: a module hidden from a worker still counts against her, Learn completes only at 100%, and Deliver never unlocks (kaduna-graduation/20261015-1411: 9/14 = 64.3%).] | [read / derived / borrowed — see above] |
| opportunity_structure | [OPTIONAL. `single` (default — one opportunity for every role) or `per-role` (one opportunity per worker role). `per-role` needs `learn_app_count` AND `deliver_app_count` equal to the number of roles: Connect allows one ACTIVE opportunity per Learn or Deliver app id.] | [read / derived / borrowed — see above] |
| learn_app_count | [OPTIONAL, default 1. Number of Learn apps.] | [read / derived / borrowed — see above] |
| deliver_app_count | [OPTIONAL, default 1. Number of Deliver apps.] | [read / derived / borrowed — see above] |
| deliver_unit_map | [OPTIONAL. Which Deliver forms make up each payment unit: `<payment unit>: <form>, <form>?; <unit>: <form>` — a trailing `?` marks an OPTIONAL deliver unit. A unit of only optional forms never completes on Connect; where optional sits beside required, each completion also needs one optional.] | [read / derived / borrowed — see above] |
| unpaid_deliver_forms | [OPTIONAL. Deliver forms that record work but are NOT paid, or `none`. They must carry no Connect deliver-unit marker — a deliver unit with no payment unit has every submission refused.] | [read / derived / borrowed — see above] |
| payment_unit_count | [OPTIONAL. Number of payment units, when there is more than one. Connect's daily cap is per payment unit, so a worker's real daily ceiling is the sum.] | [read / derived / borrowed — see above] |
| learn_app_source | [OPTIONAL. `new` (default) or `reuse <app>`. Connect never deletes a Learn module it has seen, so a reused or shrunk Learn app keeps counting retired modules.] | [read / derived / borrowed — see above] |
| opportunity_currency | [REQUIRED, and it must be the LOCAL currency of `opportunity_country` — a Nigeria deployment is `NGN`, an India deployment is `INR`. Every payment figure in this PDD is denominated in it, and `connect_create_payment_unit`'s `amount` / `org_amount` are WHOLE-currency-unit integers, so the wrong currency misprices every payment rather than merely mislabelling it. **Never default to USD.** Machine-checked against the country by `idea-to-pdd-qa § launch_parameters_present` (`lib/program-locale.ts`); create-time-only on the program.] | [read / derived / borrowed — see above] |

## Budget
- Estimated cost: [amount]
- Payment structure: [per visit / per delivery / fixed]
