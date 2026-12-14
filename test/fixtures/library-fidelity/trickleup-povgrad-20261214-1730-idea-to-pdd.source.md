# Smallholder Seasonal graduation program on Connect

**Archetype:** longitudinal-visits
**Opportunity:** trickleup-povgrad
**Run:** 20261214-1730
**Status:** Draft for Dimagi review. Built in autonomous mode: every [PROPOSED] or [PLACEHOLDER] value below is unapproved.
**Design source (authoritative):** Smallholder Seasonal PDD v0.7 (PovGrad option spec library 2.2.1, generated 10 December 2026), with the PovGrad common build document, the PovGrad Learn lesson text, the Smallholder Seasonal core coaching sessions 1 to 12 (draft), the v0.7 at-a-glance summary and the v0.7 program.json, all staged 14 December 2026.
**Background only:** Graduation Menu of Services (September 2026), a general description of graduation program functions "for discussion with Dimagi".

## How to read this document

This document does not re-design the program. The Smallholder Seasonal PDD v0.7 is a complete, generated design that says "Build only what this document specifies". This document:

1. points every downstream phase at the library section that governs each piece of the build, so the build can be traced back to the library (§ Source traceability);
2. adds the Connect layer the library leaves to ACE: opportunities, payment units, payment keys, caps, verification, dates, budget and the program shell;
3. lists what the library still has open, as decisions with an owner.

Where this document and the library disagree, **the library wins** and the disagreement is a defect in this document. A form's fields, scripts, settings and rules are read from the library section named for it, never from a summary here. The library documents say "Do not edit this document"; every fix goes into the library and the documents are generated again.

Authorship: the design is the PovGrad option spec library's. It cites Trickle Up's guidance (coach caseload guide, Round 3 review) and records changes from Sophie Feintuch's reviews. No input says the design is Trickle Up's own program, and this document does not claim it.

## 1. Archetype

**longitudinal-visits.** Each enrolled woman is followed for about 30 months by one coach (home visits, grant follow-ups, harvest visits, closure) and measured at set rounds by an independent enumerator (baseline, midline, endline, reassessment, follow-up). Visits are ordered and not interchangeable: a grant follow-up is paid once per tranche in order, a home visit once per due period or open trigger, a survey once per round. Each area runs on its own seasonal calendar, so women progress asynchronously; this is not `multi-stage` (one clock for the cohort).

The program has **two worker roles** and therefore **two Connect opportunities** (common build document § 1 Platform facts, Roles: "One opportunity, one Learn app and one work app per role. Two roles in one opportunity lock workers out of the work app."):

| Opportunity | Worker role | Learn app | Deliver (work) app |
|---|---|---|---|
| Coach opportunity | Coach (display name "Coach", PDD v0.7 § 5) | Coach Learn: 19 lessons (PDD v0.7 § 4.1) | Coach work app: 14 menus (PDD v0.7 § 5 Deliver app menus) |
| Enumerator opportunity | Enumerator | Enumerator Learn: 6 lessons (PDD v0.7 § 4.2) | Enumerator work app: Surveys due, Graduation assessments, Report a concern |

## 2. Problem Statement

Very poor rural households in the program areas, most of them smallholder farmers, cannot move out of extreme poverty on their own: food runs short in the lean season, assets get sold to eat, and income depends on one rain-fed crop. The graduation approach answers this with a time-bound, sequenced package for each woman: consumption support through the lean season, a savings group, a costed farm plan funded by a cash grant, and regular one-to-one coaching, until she meets objective graduation criteria (PDD v0.7 § 3; at-a-glance "What she receives and when").

The program runs in Nigeria (PDD v0.7 § 3.3: the eligibility scorecard is the "Nigeria 2018 PPI as published"; common build document § Shared tables: areas hold LGA, state and geopolitical zone). No state, LGA or community is named in the inputs and none is assumed here.

Connect's role: the coach and enumerator work apps are the system of record for targeting, enrollment, coaching, grant follow-up, harvest monitoring, surveys and graduation, and Connect pays the coach and enumerator per verified form.

## 3. Intervention Design

Sixteen of the library's seventeen components, in four phases (at-a-glance; PDD v0.7 § 3 module table). "Business group formation" is not used.

| Phase | Component (library option ID) | What happens | Who | Library section |
|---|---|---|---|---|
| Find and enroll | Community entry (`community-entry.walk`) | Markets and services walk, once per community | Coach | PDD v0.7 § 3.1 |
| Find and enroll | Household identification (`household-id.enumeration`) | Area enumeration: every dwelling visited, every consenting cooking unit surveyed; "Door not completed" for dwellings with no survey | Coach | § 3.2 |
| Find and enroll | Eligibility assessment (`eligibility.scorecard`) | Nigeria 2018 PPI section inside the household survey; score hidden from coach and household | Coach | § 3.3 |
| Find and enroll | Verification and validation (`validation.meeting`) | Community validation meeting (with women-only discussion), then a results meeting after final selection | Coach | § 3.4 |
| Find and enroll | Enrollment (`enrollment.visit`) | Enroll every adult woman who eats from the pot and agrees; household orientation (S8) | Coach | § 3.5 |
| Find and enroll | Account and ID onboarding (`onboarding.checklist`) | ID, phone, SIM and wallet in her own name before money is sent | Coach | § 3.6 |
| Support | Consumption support (`consumption.flat-transfer`) | Lean-season money by mobile money, off-platform; provider report imported | Implementing organization | § 3.7 |
| Support | Savings (`savings.vsla`) | Savings groups ("farmer group", 15 to 25 members) formed about a month after enrollment | Coach | § 3.8 |
| Support | Livelihood planning (`livelihood.costed-menu`) | Costed farm plan from the area's menu; market checks price the menu | Coach; staff build menus | § 3.9 |
| Support | Training and coaching sessions (`sessions.group`) | Weekly group session record (coaching, training, savings meeting, share-out); trainings led by someone else on their own form | Coach | § 3.10 |
| Support | Asset transfer (`asset-transfer.cash-grant`) | Grant = farm plan total up to the ceiling, two tranches before the Year 1 and Year 2 main plantings, off-platform; follow-up visit within 14 days | Coach | § 3.11 |
| Support | Coaching (`coaching.home-visit`) | One-to-one home visits: first coaching visits, routine, flagged, home-visit track, readiness review, up to 2 unscheduled a month | Coach | § 3.12 |
| Track and graduate | Progress monitoring (`monitoring.harvest-visit`) | One harvest visit per woman per cropping cycle | Coach | § 3.13 |
| Track and graduate | Outcome measurement (`outcomes.survey`) | Outcome survey at baseline, midline, endline, reassessment and 12-month follow-up | Enumerator | § 3.14 |
| Track and graduate | Graduation and exit (`graduation.extension`) | Graduation criteria form after the baseline, endline, reassessment and follow-up rounds (none at midline, [SH-3.14-midline]); endline decides; 6 months extended support for women who do not graduate; closure visit | Enumerator; coach for closure | § 3.15 |
| Oversee | Supervision (`supervision.off-platform`) | Observation, phone back-checks and support, outside the app | Implementing organization supervisors | § 3.16 |

Every form also meets Standards S1 to S12 and builds the shared sections H1 to H8 named under it, exactly as the common build document specifies (PDD v0.7 § 1).

**Requirement, not mechanism.** Everything in the library marked [FIXED] is a requirement for the build. How Nova and CommCare implement a requirement (module partitioning, marker placement, how a payment key is concatenated) is a build choice unless the common build document's platform-facts table fixes it.

## 4. Entity Lifecycle

**Followed entity:** the enrolled woman, as a `participant` case (one per enrolled person, PDD v0.7 § 3.5 Records). Other records exist and are not the followed entity: community, dwelling ("come back" record), household (cooking unit), savings group and its session and membership records, market, harvest cycle, transfer and grant records, concern and referral records. Every paid form that serves a woman records her participant id, including the harvest visit, which updates the harvest-cycle child record (PDD v0.7 § 3.13: "Both carry her participant ID").

**Registration:** the participant case is created by the Enrollment visit, only for a household carrying the selected flag, which arrives by staff import (common build document § 1 Setup: "Selection reaches the app by CommCare HQ case import with selected and waiting_list_rank columns").

**States** (shared terms, common build document § Shared terms; PDD v0.7 § 3.5, § 3.15):

| State | Label shown | Entered when | Leaves when |
|---|---|---|---|
| `enrolled` | Enrolled | She consents at the Enrollment visit | Baseline declined or not reached (S3, she leaves); graduation result; exit |
| `away_not_confirmed` | Away, not confirmed | The home is empty and she cannot be reached; support continues (S4, H6) | She is seen, or the exit is confirmed after the set calls and days |
| `extended_support` | Extended support | She does not meet the rule at endline (about month 24) | Reassessment (about month 30) |
| `graduated` | Graduated | The endline or reassessment criteria form computes a pass | Never; record stays open for follow-up |
| `not_graduated` | Not graduated | The reassessment computes a fail (recorded only at reassessment) | Never; record stays open for follow-up |
| `left_program` | Left the program | Exit confirmed as S4 allows, or first survey declined or not reached (S3) | Exit reversal is staff-only by upload (H6, not yet built) |

The graduation status is computed by the criteria form, never entered by hand (§ 3.15). A woman's record stays open after the closure visit for the 12-month follow-up round.

**Expected sequence and cadence** (month 0 = enrollment at the end of the Year 0 lean season, about September, § 3.5):

1. Before month 0: markets and services walk → household survey and doors not completed → supervisor coverage sign-off and provisional list import → validation meeting → final selection import → results meeting.
2. Month 0: Enrollment visit → onboarding checklist (reopened until done) → baseline survey and baseline criteria form by the enumerator (before the area's first session or transfer, S3).
3. About month 1: savings group formed; weekly group sessions start; first three coaching home visits (core sessions 2, 7, 9).
4. From about two months before the first grant payment to the end of the Year 1 lean season: consumption transfers (off-platform).
5. Before the Year 1 main planting: farm plan; market check rounds; grant tranche 1 → grant follow-up within 14 days. Before the Year 2 main planting: tranche 2 → follow-up.
6. Each cropping cycle: harvest visit within 14 days of the harvest tick. Quarterly criteria progress check at home visits. Readiness review about month 21.
7. Midline survey (Year 1); endline survey and graduation criteria form after the Year 2 lean season (about month 24), which decides graduation.
8. Women who do not graduate: 6 months extended support, monthly home visits, no transfers; reassessment about month 30.
9. Closure visit within 14 days of the final result (up to three tries). Follow-up survey and criteria form 12 months after support ends, for every woman.

Routine home visits in the main program are built as **monthly** (decision `visit-sequence-and-cadence`; the library states the routine value only for extended support).

**End of arc:** graduated or not graduated after the final result, closure visit held or recorded as not reached, follow-up round complete.

## 5. Learn App Specification

Two Learn apps, one per opportunity. Lesson text is written by Dimagi in the PovGrad Learn lesson text and loaded exactly as written (S11); ACE adds screenshots, fills setting values and flags any screen that no longer matches the build. All lessons sit in one Learn menu (S11 change C-S11-one-menu).

### Learning Objectives

A coach can run every coach form in the order the work happens, applying S1 to S12 and H1 to H8; an enumerator can run a survey round and the graduation criteria form privately and independently. Each worker knows how her work is checked and paid.

### Coach Learn (PDD v0.7 § 4.1, in order)

1 The program and your role; 2 Using the app; 3 Being a coach; 4 Consent and privacy; 5 The markets and services walk; 6 Finding households; 7 The community meeting; 8 Enrolling women; 9 Setting up her phone and money; 10 Survey visits by an enumerator; 11 The savings group; 12 Running the weekly meeting; 13 The farm plan; 14 After the money arrives; 15 Home visits; 16 Harvest visits; 17 Graduation and ending coaching; 18 When something is wrong; 19 How your work is checked and paid (last, not assessed). Target about 2 hours.

### Enumerator Learn (PDD v0.7 § 4.2, in order)

1 The program and your role; 2 Using the app; 3 Consent and privacy; 4 Doing a survey round; 5 The graduation assessment; 6 How your work is checked and paid (last, not assessed). Target about 1 hour. The enumerator is never "she" or "he" in lessons (S11).

### Assessment (S11 and its 22 Nov changes)

- Pass mark 80% on both apps (one pass mark per Learn app).
- Three fixed question sets, option order fixed at build; about three bank questions per lesson; no assessment question repeats a practice question.
- Coach: one question per assessed lesson, 18 items (decision `coach-assessment-items`, open). Enumerator: two per lesson, 8 items, 7 of 8 to pass.
- End with the score and pass or fail only; after a fail, list the lessons to reread. No right/wrong feedback during the assessment; practice questions inside lessons keep their feedback.

### FLW Work-Unit Structure

Every worker completes every module of her own role's Learn app. Connect counts every Learn module toward completion and completes Learn only at 100%, so no module is hidden by role inside an app: role separation is done by having one Learn app per role (`learn_module_visibility | all-workers`, `opportunity_structure | per-role`). Both Learn apps are new apps (the v0.5 Learn apps are compared, not reused: Connect never deletes a module it has seen).

### Forms

Language: English first; Hausa planned and tested later (S11). Pictures are on hold (library open question). Screens over about 55 words, design jargon, placeholder text and partner names are not allowed on worker screens (S11, S12).

## 6. Deliver App Specification

### Services Delivered

The coach work app records every coach activity in § 3 above; the enumerator work app records outcome survey rounds and graduation criteria forms. Consumption transfers and grants are sent off-platform by the implementing organization through the payment provider; their reports are imported, and a failed or reversed transfer never reads as paid (§ 3.7, § 3.11).

### Workflow

**Coach menus** (PDD v0.7 § 5, short names per C-S12-menu-names): 1 Markets and services walk; 2 Find households (Household survey; Door not completed); 3 Meetings (Validation; Results); 4 Enroll households; 5 Phone and money setup; 6 My groups (Form a group; Group session; Training led by someone else); 7 Farm plans; 8 Market checks; 9 Grant follow-ups; 10 Harvest visits; 11 Visits due; 12 All participants (Unscheduled home visit; Referral; Payments received; Confirm she has left); 13 Report a concern, and Concerns to follow up (numbered); 14 Closure visits.

**Enumerator menus:** Surveys due; Graduation assessments; Report a concern.

Menu, list and form rules come from the common build document § App structure and § 1 Platform facts (menus always show in stage order; a parent menu always has a form of its own; lists show only what can be done now; time windows a list cannot read are checked in the form). Each form ends with the approved end-of-form line (PDD v0.7 § 2.1.6).

### Forms and payment

Each form is specified in the library section named; fields, scripts and settings come from there.

| # | Form | Role | Paid? | Library section |
|---|---|---|---|---|
| 1 | Markets and services walk | Coach | Paid, once per community | § 3.1 |
| 2 | Household survey (with eligibility scorecard section) | Coach | Paid, per consenting cooking unit | § 3.2, § 3.3 |
| 3 | Door not completed | Coach | Paid at a much smaller rate, once per dwelling | § 3.2 |
| 4 | Community validation meeting | Coach | Paid, once per community | § 3.4 |
| 5 | Results meeting | Coach | Paid, once per community | § 3.4 |
| 6 | Enrollment visit | Coach | Paid, per consenting enrolled person | § 3.5 |
| 7 | Onboarding checklist | Coach | Paid, once per participant, visit completed | § 3.6 |
| 8 | Form a savings group | Coach | Unpaid | § 3.8 |
| 9 | Group session | Coach | Paid, one record per group per day | § 3.10 |
| 10 | Training led by someone else | Coach | Paid at a lower rate, per group per day | § 3.10 |
| 11 | Farm plan | Coach | Paid once, when first saved | § 3.9 |
| 12 | Market check | Coach | Paid, once per market per round | § 3.9 |
| 13 | Grant follow-up | Coach | Paid, once per tranche | § 3.11 |
| 14 | Harvest visit | Coach | Paid, once per cropping cycle | § 3.13 |
| 15 | Home visit (due) | Coach | Paid, once per scheduled period or open trigger; unpaid if it records an exit | § 3.12 |
| 16 | Unscheduled home visit | Coach | Paid only when a coaching step is recorded, at most 2 per woman per month | § 3.12 |
| 17 | Referral | Coach | Unpaid | H7 |
| 18 | Payments received | Coach | Unpaid | § 3.7, § 3.11 |
| 19 | Confirm she has left | Coach | Unpaid | H6 |
| 20 | Report a concern (coach) | Coach | Unpaid | H7 |
| 21 | Concern status update | Coach | Unpaid | H7 |
| 22 | Closure visit | Coach | Paid, once per participant | § 3.15 |
| 23 | Outcome survey round | Enumerator | Paid once per round per woman, when both parts are complete | § 3.14 |
| 24 | Graduation criteria form | Enumerator | Paid once per assessment, when complete | § 3.15 |
| 25 | Report a concern (enumerator) | Enumerator | Unpaid | H7 |

Each paid form carries a paid marker and Connect pays only when it is yes; unpaid forms carry no Connect deliver-unit marker (common build document § 1 Payment). One payment unit per paid form.

### Case Management

| Case | Created by | Owner / reach | Key fields written back |
|---|---|---|---|
| community | Markets and services walk | Coach's place | walked, market link |
| dwelling ("come back") | Household survey / Door not completed | Coach's place | attempt count, GPS, reason |
| household | Household survey | Coach's place | PPI score (hidden), selected flag and waiting-list rank (import) |
| participant (followed) | Enrollment visit | Coach's place; reaches the area enumerator by place level | status, account status, plan and grant amount, round-due field, graduation status, missed-session count |
| savings group, session, membership | Form a group; Group session | Coach's place | attendance, savings, harvest ticks |
| harvest cycle | Group session harvest tick or staff import | Under the participant | cycle, crops, due window |
| concern, referral | Report a concern; Referral; any visit form | Coach's place for the proof of concept | type, urgency, status |

The enumerator's work app never shows coaching data, earlier answers, goals, plans or asset counts (common build document § App structure). The enumerator form updates a status field on the shared participant record, which the coach's lists filter on (PDD v0.7 § 3.14 [SH-3.14-status-sync]). **Launch blocker:** concern details also reach the area enumerator's phone in the proof-of-concept ownership; this must be fixed before any real participant is enrolled (H7; decision `concern-privacy-launch-blocker`).

## 7. Target Population

Very poor households in Nigerian program areas, identified by area enumeration of every dwelling in each community, ranked by the Nigeria 2018 PPI (with categorical flags: female-headed, widowed head, a member with a disability, displaced, many dependents), validated by the community, and selected by program staff with replacements from a hidden waiting list (PDD v0.7 § 3.2 to 3.4; program.json). In each selected household every adult woman who eats from the same pot and agrees is enrolled; where there is no adult woman, a man is enrolled (program.json enrollment settings).

Expected reach for this first cohort: **400 enrolled women [PROPOSED]** (decision `expected-reach`). The library's caseload is 40 households per coach, and a household can enroll more than one woman, so 10 coaches may serve 400 to 500 women; the build plans for 400 and sizes per-woman caps for up to 50 per coach (decision `women-per-household`). The real number follows the workload assessment.

## 8. FLW Requirements

- **Coaches:** 10 [PROPOSED] (decision `flw-count`). Caseload up to 40 households each (40 to 50 women), "Trickle Up's guide, set for each program by a workload assessment and a pilot" (PDD v0.7 § 3.16). Up to five areas per coach (common build document § Shared tables). Female coaches are encouraged; the implementing organization decides and records the choice in the safeguarding workbook (S9). Each real coach needs a coach code before launch.
- **Enumerators:** 4 [PROPOSED], about 100 women each per round. Independent: never the participant's own coach (§ 3.14).
- **Supervisors:** from the implementing organization, off-platform (§ 3.16).
- **Devices:** every worker has a smartphone running Connect (ACE standing assumption); test phones need CommCare 2.65.0 or later.

### Worker economics (placeholder rates)

All rates are placeholders (PDD v0.7 § 5), and they show on workers' Connect cards as if real, so the placeholders are set high enough not to sit below a legal floor; they are still not a recommendation. A coach in a steady month (40 to 50 women) records about 40 to 50 home visits, about 9 group sessions across her 2 groups, and a few unscheduled visits: about 60 paid forms, or about 120,000 NGN a month at the placeholder 2,000 NGN. Gross: about 6,000 NGN per working day over about 20 field days. Effective: if unpaid forms (forming groups, referrals, concern reports and updates, payments-received checks, exit confirmations), travel between homes and the unpaid savings part of sessions take about a quarter of field time (an assumption; the surveys and visits have never been timed, library open question), the same pay over about 25 days of total field time is about 4,800 NGN per day of total field time, a gap of about a fifth. Comparison floor, NOT from the inputs and to be verified by the reviewer: Nigeria's national minimum wage of 70,000 NGN a month (about 3,200 NGN per working day) under the 2024 amendment. The placeholder clears it; a rural field premium, transport and phone data are not costed. In the targeting months the household-survey cap (25 a day) dominates; an enumerator at 4 rounds a day earns about 16,000 to 24,000 NGN per survey day (round plus criteria form), but survey days are seasonal. Real rates must be costed against the full field time, including unpaid forms and travel, before launch (decision `payment-rate-placeholders`, required before go-live).

## 9. LLO Preference

No implementing organization is named in the inputs: the organization name, complaints number and safety contact are placeholders in the Settings table (PDD v0.7 § 5). The implementing organization must run the off-platform parts: transfers and grant payments through the payment provider, ID registration days, the menu builder, staff imports, supervision and back-checks, and the safeguarding workbook (S9). No candidate list is named (decision `candidate-llo-roster`: public).

For ACE's own build and QA, Phase 4 runs in ACE's program-manager and network-manager orgs; that opportunity is a test vehicle, not the partner's.

## 10. Solicitation

- **Type:** EOI (default).
- **Deadline:** 14 days after publishing (default).
- **Response template:** default, plus these asks: a proposed rate in NGN for each paid form in § 14 (the build's rates are placeholders; decision `wo-rate-basis`); how the organization would receive and disburse transfer and grant funds (decision `wo-transfer-grant-funding`); experience running graduation or VSLA programs with women in rural Nigeria; capacity to run mobile-money transfers and grants off-platform with provider reports; supervision and phone back-check capacity; safeguarding workbook readiness (S9).

## 11. Success Metrics

Indicators come from each module's Indicators line in PDD v0.7 § 3; targets are not set in the library and are [PROPOSED] here for monitoring only.

| Metric | Level | Source | Target |
|---|---|---|---|
| % of women graduating at endline (food plus 4 of the other 6 criteria, provisional rule) | Goal (primary) | Enumerator graduation criteria form, endline (§ 3.15) | Not set in the library; report the rate [PROPOSED: no target] |
| % of graduates still meeting the rule at follow-up | Sustainability | Follow-up criteria form | Report |
| % with a confirmed account before the first transfer | Output | Onboarding checklist (§ 3.6) | 100% [PROPOSED] |
| % of due transfers sent on schedule; % failed and resent | Output | Imported provider reports (§ 3.7) | Report |
| % attending at least 75% of core sessions, home versions counted | Output | Group session, home visit (§ 3.10) | Report |
| % with a saved farm plan before the grant list | Output | Farm plan (§ 3.9) | 100% [PROPOSED] |
| % of grants followed up within 14 days | Output | Grant follow-up (§ 3.11) | 90% [PROPOSED] |
| % of due home visits done within the window | Output | Home visit (§ 3.12) | 85% [PROPOSED] |
| % of harvest visits within 2 weeks | Output | Harvest visit (§ 3.13) | 85% [PROPOSED] |
| % of members saving at 3 or more of the month's meetings | Intermediate | Group session savings entries (§ 3.8) | Report |
| % of households that sold productive assets to buy food in the last 3 months | Intermediate | Home visit, outcome survey | Report |
| % of coaches observed at least once a quarter | Oversight | Off-platform supervision (§ 3.16) | 100% [PROPOSED] |

## 12. Evidence Model

**Layer A — Connect automatic checks (pays or holds the form).** Of the checks the library lists (common build document § 1 Verification), the ones Connect holds on these opportunities are minimum visit time, set answer values (the paid-marker form rule) and the payment caps. On both opportunities:

- **Paid-marker rule:** every paid form carries a paid marker; a Connect form rule pays only when it is yes. The marker is no on a visit that did not happen (H1), a session not held, a visit that records an exit, a survey stopped part-way or waiting for private questions (H4, H5), an unscheduled visit with no coaching step recorded, a household survey after the area's enrollment end date, and a Door not completed saved within 15 m of a survey saved the same day.
- **GPS:** the library's platform-facts table says Connect can check duplicates, GPS, catchment and missing photos; Connect's own source shows those checks are removed on opportunities with automatic visit verification, which new opportunities get (decisions `platform-verification-flags-off-under-auto-verify`, `library-connect-checks-fact`). Here the platform source wins over the library, and the library's fact should be corrected upstream; so location is a required capture in the paid branch of the form and is reviewed in Layer B. It is captured at the start of walks, meetings, sessions, market checks, receipt and follow-up visits; on household visits only after she consents (H2). The phone check-in in insecure areas waives GPS and is flagged for back-check.
- **Minimum visit time:** per form, from the Settings table's short-visit minutes (placeholder).
- **Caps:** per payment unit `max_daily` and `max_total` (§ Payment units). Connect pays a repeated payment key again unless a cap or a form rule stops it, so each "at most N" rule names its stop.
- **Longitudinal clause:** the payment key for each unit is the record the form pays for plus the period, round, tranche, cycle or visit number from the participant (or group, community, market) case, read at the visit: for example a due home visit keys on the participant id plus the due reason and its period, and a grant follow-up on the participant id plus the tranche number. The form computes the paid marker from case state (due flag, tranche sent, round open, unscheduled count this month) before payment. A visit with no due reason on the case is not a due visit.

**Layer B — reports and flags (reviewed, not automatic).** Connect cannot check duplicated photos, score outliers or a GPS accuracy rule; those go to Labs reports and phone back-checks (common build document § 1 Verification). Flags: visits implausibly short for the survey length; GPS missing, spoofed or implausible travel; duplicate identifiers; photos missing or duplicated (a worker with many missing photos is flagged, S5); a coach's PPI score distribution an outlier against peers; coaches with unusually many unscheduled visits; late harvest and grant follow-up visits; tranches reported not received.

**Layer C — people.** Supervisors from the implementing organization observe coaches' sessions and visits at least once a quarter and phone back-check a sample of household surveys across score levels, baseline and endline surveys, and graduation decisions (§ 3.16), off-platform. Sampling [PROPOSED] (decision `back-check-sample`): at least 10% of graduation decisions each round, drawn from both graduated and not-graduated women, and 5% of household surveys spread across PPI score bands; a back-check agreement rate below 90% on any criterion triggers a review of that enumerator's or coach's work. Dimagi reads each build's form summary export against S12 before release.

## 13. Timeline

Months are counted from month 0 = enrollment at the end of the Year 0 lean season, about September (§ 3.5). The library names no calendar year; dates are [PROPOSED] (decision `opportunity-dates`).

| Window | Work |
|---|---|
| June to August 2027 | Walks, area enumeration, validation and results meetings, market check (targeting round) |
| September 2027 (month 0) | Enrollment, onboarding, baseline round |
| October 2027 to about August 2028 | Groups, sessions, coaching, consumption transfers, farm plans, tranche 1 and follow-up, harvest visits; midline in Year 1 |
| 2028 to September 2029 (month 24) | Tranche 2 before the Year 2 planting; readiness review about month 21; endline and graduation assessment after the Year 2 lean season |
| October 2029 to March 2030 (month 30) | Extended support for women who did not graduate; reassessment about month 30; closure visits |
| Until April 2031 | 12-month follow-up round for every woman whose support ended (timing for women on extended support is open: decision `follow-up-round-timing`) |

Opportunity dates for both opportunities: start 2027-06-01, end 2031-04-30 [PROPOSED]. Before launch the library requires: real rates, limits, budgets and dates set; coach codes; real places and accounts in CommCare HQ; test leftovers removed; concern-record privacy fixed; safeguarding workbook done (common build document § App structure, H7, S9).

## 14. Payment units

Rates are **[PLACEHOLDER]** values in NGN, whole naira, chosen only so Connect can create payment units (decision `payment-rate-placeholders`); they must be replaced before any real worker is invited. The organization amount is a placeholder of 25% (decision `llo-payment-per-visit`). Caps are per worker and per payment unit; `max_total` is sized for up to 50 women and 2 communities per coach, because the library's caseload is 40 households and a household can enroll more than one woman (§ 3.5; decision `women-per-household`). Enumerator caps are sized for up to 120 women.

**Coach opportunity**

| Unit | Payment key (record + period) | Worker NGN | Org NGN | max_daily | max_total |
|---|---|---|---|---|---|
| Markets and services walk | community id | 2000 | 500 | 2 | 5 |
| Household survey | household id | 2000 | 500 | 25 (read: § 3.2) | 150 |
| Door not completed | dwelling record id | 400 | 100 | 10 [PLACEHOLDER] | 40 [PLACEHOLDER] |
| Validation meeting | community id | 2000 | 500 | 1 | 5 |
| Results meeting | community id | 2000 | 500 | 1 | 5 |
| Enrollment visit | household id + her number in the household | 2000 | 500 | 10 | 60 |
| Onboarding checklist | participant id | 2000 | 500 | 10 | 60 |
| Group session | group id + session date | 2000 | 500 | 3 | 230 |
| Training led by someone else | group id + training date | 1000 | 250 | 3 | 60 |
| Farm plan | participant id | 2000 | 500 | 6 | 60 |
| Market check | market id + round number | 2000 | 500 | 2 | 20 |
| Grant follow-up | participant id + tranche number | 2000 | 500 | 8 | 120 |
| Harvest visit | participant id + cycle number | 2000 | 500 | 8 | 250 |
| Home visit (due) | participant id + due reason + period number | 2000 | 500 | 8 | 1600 |
| Unscheduled home visit | participant id + month + slot (1 or 2) | 2000 | 500 | 4 | 3000 |
| Closure visit | participant id | 2000 | 500 | 6 | 60 |

**Enumerator opportunity**

| Unit | Payment key | Worker NGN | Org NGN | max_daily | max_total |
|---|---|---|---|---|---|
| Outcome survey round | participant id + round name | 4000 | 1000 | 4 | 600 |
| Graduation criteria form | participant id + round name | 2000 | 500 | 4 | 500 |

Unpaid outcomes saved on a paid form count toward that form's daily limit, so limits leave room for them (common build document § 1 Payment). The household survey daily cap is the library's ("Paid surveys per coach per day: 25"); the failed-door rate and cap are placeholders in the library and here; every other cap is [PROPOSED].

## Budget

Placeholder rates x planned volumes for 400 women, 10 coaches, 4 enumerators (decision `budget-placeholder`). **Transfers and grants to women are paid off-platform and are not in this budget.**

| Opportunity | Paid forms (planned) | Worker total NGN | Org total NGN | Total NGN |
|---|---|---|---|---|
| Coach | 21,480 standard-rate forms (incl. about 11,720 due home visits, 2,400 unscheduled, 2,080 group sessions, 1,600 harvest visits, 1,200 household surveys), 300 doors, 240 trainings led by others | 43,320,000 | 10,830,000 | 54,150,000 |
| Enumerator | 1,720 survey rounds (baseline, midline, endline, reassessment, follow-up), 1,320 criteria forms (no criteria form at midline) | 9,520,000 | 2,380,000 | 11,900,000 |
| **Both** | 25,060 paid forms | 52,840,000 | 13,210,000 | **66,050,000** |

## Program Parameters

| Key | Value | Provenance |
|---|---|---|
| connect_delivery_type | [TBD] pick from connect_list_delivery_types on ace-pm-org before program create (live read failed this run); never invent a slug | derived: connect-delivery-type |
| opportunity_country | NGA | read: Smallholder Seasonal PDD v0.7 § 3.3 (Nigeria 2018 PPI); common build document § Shared tables |
| opportunity_currency | NGN | derived: opportunity-country |
| payment_rate_currency | NGN | derived: opportunity-country |
| payment_rate_min | 400 [PLACEHOLDER] | derived: payment-rate-placeholders |
| payment_rate_max | 4000 [PLACEHOLDER] | derived: payment-rate-placeholders |
| payment_rate_unit | one completed paid form for the record it pays for (per payment unit, § Payment units) | read: common build document § 1 Payment |
| llo_payment_per_visit | 25% of the worker amount per paid form, 100 to 1000 [PLACEHOLDER] | derived: llo-payment-per-visit |
| daily_cap_per_flw | 25 [read: household survey]; other units per § Payment units [PROPOSED]; every cap is per payment unit, and Connect holds no per-worker cap across units | read: Smallholder Seasonal PDD v0.7 § 3.2 (Paid surveys per coach per day) |
| total_cap_per_flw | 3000 (largest per-unit cap; per-unit caps in § Payment units) [PROPOSED] | derived: flw-count, payment-unit-entity-id |
| cap_rationale | Caps count paid forms, not women: one woman generates about 29 due home visits over the program and up to 2 unscheduled visits a month, so a per-worker unit cap far above the number of women is intended | derived: payability-against-history |
| campaign_target_visits | 25,060 paid forms across both opportunities (coach 22,020; enumerator 3,040) [PROPOSED] | derived: budget-placeholder |
| total_budget | 66050000 NGN (coach 54150000; enumerator 11900000) [PLACEHOLDER] | derived: budget-placeholder |
| opportunity_start_date | 2027-06-01 [PROPOSED] | derived: opportunity-dates |
| opportunity_end_date | 2031-04-30 [PROPOSED] | derived: opportunity-dates, follow-up-round-timing |
| verification_flags | duration on (minutes from the Settings table, placeholder); form rule: paid marker yes on every paid form; GPS, duplicate, catchment and photo flags not configured on Connect (removed under automatic visit verification), met in the form instead: required location on the paid branch, reviewed in Layer B | derived: platform-verification-flags-off-under-auto-verify |
| flw_count_min | 14 [PROPOSED] (coach opportunity 10; enumerator opportunity 4) | derived: flw-count |
| flw_count_max | 14 [PROPOSED] (coach opportunity 10; enumerator opportunity 4) | derived: flw-count |
| expected_reach_min | 400 [PROPOSED] | derived: expected-reach, women-per-household |
| expected_reach_max | 400 [PROPOSED] | derived: expected-reach, women-per-household |
| entity_id_grain | per payment unit: the record the form pays for plus its period, round, tranche, cycle or visit number (§ Payment units) | read: common build document § 1 Payment |
| paid_visits_per_entity | every | derived: payability-against-history |
| followed_entity_case_type | participant | derived: longitudinal-entity |
| entity_state_taxonomy | enrolled=Enrolled; away_not_confirmed=Away, not confirmed; extended_support=Extended support; graduated=Graduated; not_graduated=Not graduated; left_program=Left the program [source: PovGrad common build document § Shared terms; Smallholder Seasonal PDD v0.7 § 3.15] | read: PovGrad common build document § Shared terms; Smallholder Seasonal PDD v0.7 § 3.15 |
| worker_roles | Coach, Enumerator | read: PovGrad common build document § 1 Roles |
| opportunity_structure | per-role | derived: opportunity-structure |
| learn_app_count | 2 | derived: opportunity-structure |
| deliver_app_count | 2 | derived: opportunity-structure |
| learn_module_visibility | all-workers | derived: opportunity-structure |
| learn_app_source | new | derived: opportunity-structure |
| learn_passing_score | 80 | read: PovGrad common build document S11 |
| assessment_items | 18 [PROPOSED] (coach); 8 (enumerator) | derived: coach-assessment-items, enumerator-assessment-items |
| payment_unit_count | 18 (16 coach, 2 enumerator) | derived: payment-unit-entity-id |
| deliver_unit_map | Coach: one unit per paid form 1-7, 9-16, 22 (§ Deliver App Specification); Enumerator: forms 23, 24 | read: Smallholder Seasonal PDD v0.7 § 3 Payment and verification |
| unpaid_deliver_forms | Form a savings group; Referral; Payments received; Confirm she has left; Report a concern (coach and enumerator); Concern status update | read: Smallholder Seasonal PDD v0.7 § 3.8, H6, H7 |
| chatbot | included | derived: chatbot-scope |
| working_language | English first; Hausa planned | read: PovGrad common build document S11 |

## Open questions and asks

The library's own open items are listed, not settled (PDD v0.7 § 1). Each one that affects the build is carried as a decision row; the library tracks the rest.

- **Required before go-live:** real worker pay rates, limits and budgets (`payment-rate-placeholders`); concern-record privacy (H7) fixed (`concern-privacy-launch-blocker`); Connect delivery type read from the live list (`connect-delivery-type`).
- **Required before award:** the implementing organization's amount per paid form (`llo-payment-per-visit`).
- **Follow-up timing (conflict):** the library puts every round "at the end of a lean season" but also says the follow-up comes "12 months" after support ends; for women on extended support these disagree (decision `follow-up-round-timing`).
- **Library items that change the build, carried as decisions:** privacy tries before a criterion is set aside (`grad-privacy-tries`); HDDS group A staple foods (`hdds-staple-foods`); whether screens call the participant "She" (`screen-pronoun`); the D8 status sync (`status-sync-d8`); end-of-form lines (`end-of-form-lines`); a Learn retake can land on the same question set (`learn-retake-same-set`, which the library asks ACE to list).
- **Recommended confirmations:** routine home-visit schedule in the main program (`visit-sequence-and-cadence`); coach assessment item count (`coach-assessment-items`); cohort size and dates (`flw-count`, `opportunity-dates`); participant case type name (`longitudinal-entity`).
- **Library open questions (20), from the at-a-glance and program.json:** the 22 Nov library changes never seen; privacy tries before a criterion is set aside (two or three); her share per co-owned item; HDDS group A staple foods (ACE's proposal "tuwo, masa, pap (koko or ogi)" and "acha" not confirmed); the 8 Dec graduation rule points; concern-record privacy; texts that do not exist yet; FIES check against FAO's 12-month household text; survey length never timed; whether screens call the participant "She"; pictures on hold; menu builder access; D8 status sync; end-of-form lines; who the D11 assessment rule covers; builds that differ from what she asked for; texts only in live apps; stale lines in the baseline PDD; truncated demo comment; process items.
- **Wording to confirm with Sophie Feintuch (8):** on-screen notes; H1, H2, H3, H5, H6, H7, H8 (reconstructed text).
- **Placeholders to set before launch (14):** failed-door rate and cap; transfer amount; grant ceiling; off-menu proposal deadline; session rates; graduation thresholds (savings, productive assets); consumption transfer; grant; worker pay rates, daily limits, budgets; farm plan menu packages and prices; seasonal calendar per area; organization name, complaints number, safety contact, local services list.
- **Changes not applied (2):** SH-2.1.13-plainwords; SH-concern-blocker.

## Source traceability

| Build piece | Governing source | Notes for Phase 3 |
|---|---|---|
| Roles, opportunities, record sharing, menus, lists, forms, payment, verification, photos, language, Learn, setup | Common build document § 1 Platform facts | [FIXED]; never ask for what it says cannot be done |
| Menus, lists, shared lookup tables (Areas, Settings, Scripts, Menu, PPI points), short household ID, staff imports, test seeding, pre-launch list | Common build document § App structure, § Shared tables | Lookup tables are edited in HQ without a rebuild |
| Standards S1 to S12 | Common build document § 2 | Every form |
| Shared sections H1 to H8 | Common build document § 3 | Built inside each form that names them; 17 Nov plus 22 Nov change notes apply |
| Scripts Dimagi writes | PDD v0.7 § 2 and § 2.1 | Copied exactly into the Scripts table; never written by ACE; [SCRIPT NOT YET WRITTEN] screens hidden and listed |
| Each module's form, records, gates, payment, settings | PDD v0.7 § 3.1 to § 3.16; program.json components[] | program.json is the machine-readable copy of the same settings |
| Coach and enumerator Learn | PDD v0.7 § 4; PovGrad Learn lesson text; S11 | Text loaded as written |
| Coaching session guides | Smallholder Seasonal core coaching sessions 1 to 12 (draft) | Draft; to confirm |
| Graduation criteria (7) and rule | program.json criteria[]; PDD v0.7 § 3.15; at-a-glance | Rule provisional; thresholds in a lookup table |
| Placeholders and open questions | PDD v0.7 § 5; program.json undecided[] | Flag, do not fill |
| Pre-build comparison | PDD v0.7 § 1 | Before building, compare with the v0.5 build (Coach Learn v.21, Coach Deliver v.76, Enumerator Learn v.21, Enumerator Deliver v.4) and list gaps, conflicts, per-form shared sections and settings, and lessons per role |

**Prose versus program.json.** Spot-checked this run: module options, settings values, the seven criteria and the rule, the Smallholder display names ("Coach", "farmer group") and the open-question list agree between the PDD v0.7 prose and program.json. One gap, not a disagreement: neither states the main-program routine home-visit schedule (decision `visit-sequence-and-cadence`). The at-a-glance counts 20 open questions, 8 wording confirmations, 14 placeholders and 2 unapplied changes; program.json carries the same 44 undecided items.

**Superseded inputs.** The `inputs/superseded/` folder holds the earlier pack and was not used. The prior run (20261001-1929) built its design from the September Menu of Services alone and proposed India and rupees with no source basis; its decisions were read as advisory only and none was copied.

## Reviewer Comments

No comment threads were found on the prior run's PDD or on any Google Doc input (read 14 December 2026).

| Comment | Disposition |
|---|---|
| (none) | No threads to disposition |

## Stress Test Results

| # | Check | Grade | Evidence |
|---|---|---|---|
| 1 | Executability | pass | Every form is specified field by field in the library section named in § Deliver App Specification; the library orders each form (H1 visit outcome first, consent before location, privacy check before sensitive questions), so each screen is answerable at its point in the visit. The library itself flags the remaining gaps (scripts not yet written, placeholders) and says to hide and list them. |
| 2 | Verifiability | pass | Every paid form has a paid marker, a payment key and GPS or a stated GPS waiver; photo rules (S5) and back-checks (Layer C) cover what Connect cannot check. |
| 3 | Measurability | partial | Indicators are defined per module with units, but the library sets no targets; targets here are [PROPOSED] and the graduation rule is provisional. |
| 4 | Stage-gate clarity | pass | Gates are data on the record (selected flag, baseline done, account confirmed, plan saved, tranche sent, round due) per module; month-24 endline decides graduation, month-30 reassessment for extended support. |
| 5 | Resource realism | partial | Gross (about 6,000 NGN per working day) and effective (about 4,800 NGN per day of total field time) earnings are computed and compared with the national minimum wage (a floor not in the inputs, to verify). Rates remain placeholders, field premium and transport are uncosted, and the caseload ratio of women to households is unknown. |
| 6 | Launch readiness | pass | Every launch parameter is a row in § Program Parameters; unsettled values are marked [PROPOSED], [PLACEHOLDER] or [TBD] with a decision row, and are unapproved. |

Two checks are partial (3 and 5). Both trace to values the library deliberately leaves open and forbids ACE to fill (targets, rates, caseload); iterating cannot close them without inventing program facts. Check 6 passes. In autonomous mode the PDD proceeds as an unapproved draft: every [PROPOSED], [PLACEHOLDER] and [TBD] value needs Dimagi review, and the two partials are surfaced in the phase summary.
