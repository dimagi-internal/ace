# Program Design Document: Inline Chlorination Demo

**Archetype:** longitudinal-visits **Opportunity:** inline-chlorination **Run:** 20261028-0330 **Status:** Draft for partner demo (due Thursday 29 October 2026). Written in auto mode with no human approval step; every value marked \[PROPOSED\] is unapproved. **Sources:** (1) "01 Brief: inline chlorination demo" by Fiorenzo Conte, 23 October 2026\. (2) "02 Fio's answers", 26 October 2026, which overrides the brief on timing. (3) Three reference screenshots: the Connect Deliver screen and two Labs dashboards.

## Archetype

**longitudinal-visits.** A circuit rider returns to the same water point again and again (daily for the first week after installation, then monthly), and the visits are not interchangeable: whether a visit is on schedule depends on the point's history. The followed entity is the water point (the farthest point of a piped water system, registered once and visited many times).

## Problem Statement

An organization installs in-line chlorination devices on piped water systems. Circuit riders visit periodically, take a water sample at a tap and measure free chlorine residual with a Hanna colorimeter, then adjust the chlorine dose. The partner needs to see how a Connect opportunity could capture and verify that work: where the rider was, whether the sample and test were really done (not skipped), whether the photographed ID and meter belong to the right point, and whether the dosing action followed the reading.

This document designs a **partner demo**, not a field launch. Fiorenzo Conte ("Fio") runs the demo himself, live, on Thursday 29 October 2026\. "Done" means: (a) the app can accept a new submission from a phone; (b) the Deliver dashboard in Connect shows visits, some flagged, with verification visible; (c) three Labs dashboards (plus at most one more) show the same verification story. The Deliver dashboard and the Labs dashboards run on synthetic data.

**Scope fence (operator decision).** Phases 1 to 4, light Phase 6 and Phase 7 only. No chatbot, no implementing organization (LLO), no solicitation, no closeout.

## Intervention Design

In the real world the circuit rider, at each point of the piped system: goes to the specified point; flushes the tap for 1 minute; takes 10 ml of water; inserts the sample in the colorimeter and runs the test; and takes an action based on the result. The rider repeats this for 4 points (each less than 20 m from the others, each with a unique ID).

**Demo scope: one point, the farthest one.** The app models the visit to the farthest point only. A system has 4 points in the field; the demo does not build the other three.

**Dosing rule (from the brief).** Free chlorine residual above 0.2 mg/L: reduce the chlorine dose. Below 0.15 mg/L: increase the dose. From 0.15 to 0.2 mg/L inclusive: no change. The two boundary values themselves count as "no change" (the brief says "above" and "below"; a design choice that Fio can correct).

**Timing controls (Fio's 26 October answers override the brief).**

1. **In-form wait: 3 minutes, SOFT.** After the rider ticks the checklist (flush, sample, test), the form expects at least 3 minutes before the colorimeter photo. If the photo is taken sooner, the form shows a warning message and records a flag. It never blocks. Fio will explain live that production would hard-stop here.  
2. **Submit / Form Duration threshold: 6 minutes, SOFT.** A visit shorter than 6 minutes from check-in to submit shows a warning and is flagged. It never blocks. The extra time over the 3-minute wait covers the dosing action (Fio's stated reason).

>   
> **ASSUMPTION for Fio to correct.** Fio wrote "Maybe we can increase it to 6 min?" This design reads that as the **submit / Form Duration threshold** (the brief's 4 minutes becomes 6), and **not** as the in-form wait (which stays 3 minutes). Reason for the reading: Fio has just asked to soften the in-form wait, so lengthening it would defeat the purpose. If he meant the wait, change `wait_threshold_minutes` and leave the submit threshold at 4\. Recorded as decision row `timing-submit-threshold-6min` with a review ask.

**The 4-minute check and the 3-minute wait are not redundant** (the brief asked). The wait guards one specific skip (running the test too early after sampling); the duration threshold covers the whole visit from check-in, including the flush, the dosing action and the manual entries. The two controls fail independently and the demo shows both.

**Hard-stop versus soft.** Both timing controls are warn-and-flag in this build. Any sentence in the Work Order or training that says a wait or minimum duration is "enforced" must say "flagged" instead.

## Entity Lifecycle

- **Entity:** the water point (case type `water_point`). One instance is the farthest point of one piped system, identified by its unique ID.  
- **Registration:** a separate Registration form, filled at the first visit, creates the point.  
- **Visit sequence and cadence:** a follow-up visit every day for the first week after installation (days 1 to 7), then one visit every month.  
- **Installation reference date (assumption).** The brief says "a visit every day 1 week after installation" but registration is "first visit" and records "date of registration". This design uses the **registration date** as the installation reference. If installation precedes registration, the rule must read a separate installation date.  
- **State carried on the case:** `first_week` (daily visits) and `ongoing` (monthly visits). The case moves to `ongoing` after the 7th daily visit.  
- **State read by each visit:** point ID, registered GPS fix, registration date, date of last visit, phase.  
- **State written back by each visit:** date of last visit, visit count, phase, last reading.  
- **Completion:** none. A point is followed indefinitely; nothing closes it in the demo.  
- **Ownership:** any worker may visit any registered point (the demo has few workers and one point per visit).

**Visit interval rule (Requirement).** A follow-up visit is "on schedule" unless it comes too late. If the previous visit fell on days 0 to 6 after registration (registration day is day 0), the next visit is due within 1 day. From the 7th day on, the next visit is due within 31 days. A gap longer than the allowed one shows a warning and is flagged. A visit earlier than due is not flagged by this rule (a second visit the same day is handled by the daily cap). This is a design reading of "a visit every day 1 week after installation, a visit every month after that"; decision row `visit-interval-rule` asks Fio to confirm.

## Learn App Specification

**Working language:** English (CommCare language code `en`). No other language is in scope.

**Thin scaffolding, kept out of the demo narrative.** Fio approved a minimal Learn app because a Connect opportunity needs a distinct Learn app to be created and to finish setup. It teaches nothing the demo needs.

- One module, "Orientation", with one short lesson (what the circuit-rider visit is, in two or three sentences taken from this document) and one assessment question: an acknowledgement that the rider has read it.  
- Pass mark 100% over 1 item (see Program Parameters), so Learn completion is trivially reachable for the test worker.  
- No role gating of modules: every worker sees the one module.  
- **Not in the demo story.** Fio does not open Learn, and no dashboard shows Learn data.

### Learning Objectives

- Acknowledge the visit steps (flush, sample, test, act). Scaffolding only; no competence claim.

### FLW Work-Unit Structure

- **The entity:** the water point (case type `water_point`).  
- **Expected visit sequence:** daily for 7 days after registration, then monthly.  
- **Cadence:** changes from daily to monthly after the first week.  
- **Expected active entities per FLW:** 1 in the demo (the farthest point only).  
- **Payability against history:** a visit is paid unless it is flagged; at most one paid visit per worker per day (daily cap 1); a flagged visit is not paid but still counts toward the caps. Out-of-order or late visits are payable only if no flag fires on them (a late visit raises the interval flag, so under Connect's automatic verification it is not paid).  
- **`entity_id` composition:** followed point ID plus the visit date, so each point-day is its own record. The key groups; it does not cap. The stop that limits a repeat the same day is the payment unit's daily cap of 1\.

### Forms

| Form Name | Purpose | Key Fields |
| :---- | :---- | :---- |
| Orientation acknowledgement | Learn scaffolding | one acknowledgement question |
| Register water point | First visit; creates the point | GPS, ID photo, registration date, ID typed in |
| Follow-up visit | The paid, verified visit | see Deliver App Specification |

## Deliver App Specification

### Services Delivered

Each completed follow-up visit records: where the rider was, that the checklist steps were ticked, the colorimeter reading and photo, the dosing action taken, and a set of verification results visible on the form and in Connect.

### Workflow

**Menu structure (Requirement).** Two modules: one for registering a point (a registration-only menu), one for follow-up visits (reached through a plain case list of registered points). No case-search inputs (they need feature flags that Connect builds cannot use).

**Register water point** (unpaid; no Connect payment marker on this form)

1. Record GPS (the accuracy of the fix is captured as well).  
2. Take a picture of the point's ID (camera only).  
3. Enter the date of registration by hand (cannot be in the future).  
4. Enter the point ID by hand (required; kept exactly as typed apart from trimming and upper-casing; the brief gives no ID format, so none is imposed). Creating the case records the point ID, registered GPS, registration date, phase `first_week` and last-visit date equal to the registration date.

**Follow-up visit** (the one paid form; Connect payment marker here)

*Part 1: check-in*

1. Pick the point from the case list. The form records the point's case id (hidden) on this form.  
2. Check-in GPS. Computed on the device: distance to the registered fix. More than 20 m shows a warning "You are more than 20 m from the registered point" and sets the flag `flag_gps_checkin`. Never blocks.  
3. Days elapsed since the last visit are computed and compared with the visit interval rule. A late visit shows a warning and sets `flag_visit_interval`. Never blocks.  
4. Picture of the point's ID (camera only).  
5. Type the ID seen on the point. If it differs from the registered ID, show "The ID you typed does not match the registered ID" and set `flag_id_typed`. Never blocks. (The brief's flagging story mentions "the code between the picture and manual entry"; this design adds the typed ID so that comparison has two sides. Decision `follow-up-typed-id`.)

*Part 2: the sampling checklist and the soft wait* 6\. Checklist, shown as three tick boxes: "Flush the tap for 60 seconds", "Take a 10 ml sample", "Run the test in the colorimeter". All three must be ticked to continue. Ticking the last box starts the wait clock. 7\. Picture of the Hanna colorimeter (camera only). If this photo is taken less than 3 minutes after the checklist was completed, show "Warning: less than 3 minutes since the checklist. In production the form will not let you continue before 3 minutes." and set `flag_wait`. Never blocks.

*Part 3: reading and action* 8\. Enter the colorimeter reading by hand, in mg/L, to two decimals (accepted range 0.00 to 5.00; a generous plausibility bound that is a design choice, not from the brief). 9\. Second GPS fix. If it is more than 20 m from the registered point (outside the check-in area), warn and set `flag_gps_end`. Never blocks. 10\. The form shows the **required dosing action** computed from the reading (see the dosing rule above). The rider must record the action taken (reduce dose, increase dose, no change) and the form accepts only the action the reading calls for ("The reading calls for: . Record that action to continue."). This is the one forced step, as the brief asks. 11\. On submit, the form computes the visit length from check-in to the recorded action. Under 6 minutes shows "Warning: this visit was shorter than 6 minutes" and sets \`flag\_duration\`. Never blocks.

**Verification surface on every form (Requirement, per Fio's 26 October answer).** Every check has a visible result on the form (a warning message in words, in plain language) **and** a hidden result submitted with the form, so Connect and Labs can show it. The checks, their names as shown in Connect (25 characters or fewer) and what decides them:

| \# | Check (Connect rule name) | Decided by | Live app or stand-in |
| :---- | :---- | :---- | :---- |
| 1 | GPS check-in in range | check-in GPS within 20 m of registered point | live (computed on the device) |
| 2 | GPS fill-out in range | second GPS within 20 m of registered point | live |
| 3 | Visit interval met | visit interval rule | live |
| 4 | 3 min wait respected | checklist-to-photo gap at least 3 minutes | live |
| 5 | Visit 6 min or longer | check-in-to-submit at least 6 minutes | live; the same threshold is also Connect's own Form Duration check |
| 6 | ID typed matches record | typed ID equals registered ID | live |
| 7 | ID photo readable | image review | stand-in |
| 8 | ID photo matches record | image review: code in the photo equals registered ID | stand-in |
| 9 | Meter photo is a screen | image review: a digital screen, not paper | stand-in |
| 10 | Meter photo not duplicate | image review: not a repeat of another photo | stand-in |
| 11 | Meter photo matches entry | image review: reading in the photo equals the typed reading | stand-in |

**Image checks are stand-ins in this build.** Neither the app nor Connect reads images: Connect's attachment check cannot be set on an ACE opportunity (Table A in the component library: Connect removes it under automatic visit verification). Checks 7 to 11 are therefore hidden "flag raised: yes/no" fields. A live submission from the phone leaves them at "no" (read it as "no image-review flag raised yet", never as "image verified"). On the synthetic visits the scripted scenario sets them. The PDD does **not** claim that images are verified. In production an image-review step (Layer B, outside Connect) would set them. Recorded as decision `image-review-stand-in` with a review ask.

**Timestamp chain (Requirement; load-bearing, from the component library § section-timestamps).** Both timing thresholds depend on elapsed time, and the build has no reference app, so the chain is specified here. A bare `now()` never recomputes in a form: every bare `now()` resolves to form-open time and any difference between two is permanently zero, which would leave both controls silently inert while reading as configured everywhere (hh-poverty-targeting/20260727-1406, ace\#995).

- `visit_start_time` \= `format-date(now(), '%Y-%m-%d %H:%M:%S')`. The first timestamp only; never a bare `now()` (an unbound hidden field keeps only the date).  
- `checkin_time` \= `if(<check-in GPS answer> = '', '', format-date(now(), '%Y-%m-%d %H:%M:%S'))`  
- `checklist_done_time` \= `if(<checklist answer> = '', '', format-date(now(), '%Y-%m-%d %H:%M:%S'))`  
- `meter_photo_time` \= `if(<colorimeter photo answer> = '', '', format-date(now(), '%Y-%m-%d %H:%M:%S'))`  
- `form_end_time` \= `if(<dosing action answer> = '', '', format-date(now(), '%Y-%m-%d %H:%M:%S'))`  
- Wait elapsed \= `meter_photo_time` minus `checklist_done_time`; flag when under 180 seconds. Both timestamps are bound to different answers, so both can vary.  
- Visit length \= `form_end_time` minus `checkin_time`; flag when under 360 seconds. Both can vary.

Each later timestamp depends on the last answer of the part before it. **Before shipping, Phase 3 traces each threshold to its two timestamps and confirms both can differ** (a read-back of two successive openings, or a unit evaluation); a threshold that cannot vary is an open item in the build report, never silently compiled. Mechanism (advisory): the exact XPath for date-time subtraction and for distance between two fixes is Phase 3's choice; the requirement is the elapsed time and the metres. Connect's own Form Duration check reads the submission's own start and end times, a separate measurement that also varies.

**What the wait warning does and does not do.** The warning appears when the colorimeter photo is taken, not while the clock runs (a form cannot tick a countdown without a user action). It states honestly that production would hard-stop; the build does not claim a hard stop.

**Photos and placeholders (Fio, 26 October).** Real photographs arrive "in the next couple of days". Until then every photo is a placeholder labelled "pic 1", "pic 2" and so on:

| Label | Stands in for |
| :---- | :---- |
| pic 1 | point ID photo at registration |
| pic 2 | same ID, same point, taken at a different time (follow-up that is accepted) |
| pic 3 | a different ID at the same point (follow-up that is flagged: wrong code, and typed ID differs) |
| pic 4 | Hanna colorimeter photo of a digital screen |
| pic 5 | Hanna colorimeter photo of a result on paper (flagged: not a screen) |

Fio's two meter-photo scenarios: one form with the paper photo (check 9 flagged), another where the photo's result differs from the typed one (check 11 flagged).

**Two places a photo lives, so the swap is two steps (design choice, decision `placeholder-media-two-places`).** (a) On the synthetic visits, the photos are attachments of the scripted submissions; swapping them is a data refresh of those visits. (b) Each photo screen in the app shows one on-screen example image (placeholder "pic N" now); swapping those is an app edit and re-release on the **same** opportunity, as Fio expects. Fio's instruction mentions only the app edit, so the attachment swap is surfaced here. If example images are unwanted, drop (b).

### Case Management

- **Case type:** `water_point`. Created by Register water point; updated by every Follow-up visit (last-visit date, visit count, phase, last reading). One case per point; never closed in the demo.  
- **Followed entity id on every paid form:** the follow-up form records the point's case id in a hidden field `water_point_case_id`.  
- **Connect markers:** Follow-up visit is the single deliver unit. Register water point carries **no** deliver-unit marker, because a deliver unit with no payment unit has every submission refused, and the demo has exactly one payment unit. Consequence: registrations are not Connect visits and do not appear on the Deliver screen.

### Connect configuration this design requires (handoff to Phase 4\)

- One payment unit on the follow-up deliver unit (nominal; see Program Parameters). Daily cap 1 per worker: every visit on the paid unit counts toward the cap whether flagged or not, so the cap is sized for visits, not for paid visits.  
- **Form Duration:** the per-deliver-unit duration check set to 6 minutes (Connect stores it in minutes).  
- **Form-value rules:** one rule per live or stand-in check 1 to 4 and 6 to 11 above (check 5 is carried by the native Form Duration check), each requiring the hidden result to read "no flag", named as in the table. A visit failing a rule is flagged; under Connect's automatic visit verification a flagged visit is then rejected (so flagged demo visits read as flagged or rejected on the Deliver screen, which suits a demo of verification; they are not paid).  
- **Not configurable on an ACE opportunity:** a GPS radius, a GPS duplicate check and an attachment check (Connect removes them from the form under automatic visit verification; Table A of the component library). The in-range GPS tests above are in-form computations surfaced as rules, not Connect radius settings.  
- **Error message on the Deliver screen (residual).** Connect shows its own wording for a failed rule (the rule name is what ACE controls). Whether the exact words suit a demo is confirmed when Phase 4 reads the rules back; the full plain-language message lives on the form.

### Deliver dashboard in Connect (synthetic data)

**Requirement:** the Deliver screen shows visits from several named synthetic workers, mostly clean, with flagged ones that illustrate each check (the screen resembles the reference screenshot: worker header, total/pending/rejected/accrued/paid tiles, visit list on the left, detail with photos and verification parameters on the right).

**Honest constraint (decision `deliver-synthetic-population`).** The Deliver screen in Connect lists visits that were actually submitted to the opportunity. The Labs synthetic generator populates Labs-only data and does not write into Connect's own screens. Mechanism (advisory): scripted submissions of the real follow-up form, posted for a small set of test workers with chosen timestamps, positions and values, so each flag fires for the reason it shows. Phase 7 decides the exact method; if scripted submissions are not possible in time, the fallback is that the Deliver screen shows the few real test submissions and the Labs dashboards carry the full synthetic story. This is named as a residual, not assumed solved. The reference screenshot shows photos of many visits; with placeholders those are "pic N".

## Target Population

- **Beneficiaries (demo):** piped water systems with an in-line chlorination device. The program serves the people who drink from those systems; the demo does not size a population.  
- **Geographic scope:** the brief names no place. The demo uses synthetic point names (design choice, "Point 01"..."Point 12") and no real geography.  
- **Expected reach (demo):** 12 water points, one farthest point each (synthetic).

## FLW Requirements

- **Role:** circuit rider (called "FLW" in Connect).  
- **Number (demo):** 5 synthetic workers, 1 real test worker for the live submission.  
- **Skills:** operate a Hanna colorimeter; use the camera and GPS on a phone. Every worker is assumed to have a smartphone with data.  
- **Geographic distribution:** not specified; synthetic.

## LLO Preference

None. No implementing organization is selected or contacted; this run has no solicitation.

## Solicitation

Not applicable. Phase 8 is out of scope for this demo.

## Success Metrics

| Metric | Target | Measurement Method |
| :---- | :---- | :---- |
| A new follow-up visit can be submitted from the app on the demo opportunity | 1 live submission succeeds before the demo | Phase 6 device walk reaches Submit and the visit appears in Connect |
| Deliver screen shows verification for each check | all 11 checks appear at least once, clean and flagged | read back the synthetic visits on the Deliver screen |
| Both timing thresholds fire on synthetic data | wait flag and 6-minute flag each appear on at least one synthetic visit | trace each to two timestamps that differ |
| Labs dashboards built | 3 required, at most 1 more | open each from its link |
| Photo placeholders replaceable | swap needs no new opportunity | re-release the app on the same opportunity |

## Evidence Model

| Layer | Purpose | Captured by | Verified by |
| :---- | :---- | :---- | :---- |
| **A: Delivery proof** | the rider was at the point and did the steps in time | two GPS fixes with accuracy, checklist ticks, timestamps chained to answers, typed ID, reading, dosing action | in-form computed flags (checks 1 to 6\) shown on the form; Connect Form Duration at 6 minutes; form-value rules in Connect for the flags. A GPS accuracy is captured and submitted; readings are flagged, not refused (Connect does not enforce a radius on ACE opportunities) |
| **B: Content proof** | the right ID and a real meter result | ID photo, meter photo, typed ID, typed reading | image review (checks 7 to 11): **stand-in only in this build**; scenario-set on synthetic visits |
| **C: Cross-delivery quality** | the chlorine program is working | readings and actions over visits | Labs dashboards: share of visits not meeting each check, flagged points, per-worker results, and (optional fourth) readings against the 0.15 to 0.20 band |

Longitudinal clause (Layer A): the payment predicate reads the case's registered fix, registration date and last-visit date (for checks 1, 2, 3, 6), and the key is the point ID plus the visit date.

## Labs dashboards (Phase 7\)

Fio's cap: the three named in the brief and at most one more. Do not expand. Look and feel follow the two reference screenshots (light cards, red count badges with a thin bar, an amber-highlighted flagged table). Data is synthetic.

1. **Not meeting standard, by verification check.** A grid of cards, one per check in the table above, each with the count of visits not meeting it and a proportional bar, under a short heading and one-line explanation (reference: "Disqualifying reasons observed").  
2. **Furthest points with verification scores and a summary review flag.** Summary cards on top (points registered, visits flagged, flags per worker), then a table of points: date, point, system, worker, which checks failed, visit status, review in Connect, reviewer check. Flagged rows highlighted (reference: the registrations table). A "Mark agree" button appears in the reference; here it is display only unless Labs state already supports it.  
3. **Workers, all verification checks and results, with a summary review flag.** One row per worker; a column per check with the count of passes and failures; a flag if any check fails.  
4. **(Optional, droppable) Chlorine residual by point.** Latest free chlorine reading per point against the 0.15 to 0.20 mg/L band, with counts of "reduce", "increase" and "no change" actions. This is the only extra one; drop it first if time is short.

Synthetic visit design (design choice): enough clean visits that flags stand out, with at least one visit for each check failing, plus Fio's named scenarios (accepted repeat of an ID photo, a different ID flagged, a paper meter photo, a reading that differs from the typed one).

## Timeline

The clock starts when the opportunity is created; there is no solicitation.

- Start date: 1 September 2026 \[PROPOSED\] (set before the first synthetic visit, because a visit before the start date is treated as practice, never paid, never counted).  
- End date: 31 March 2027 \[PROPOSED\].  
- Key milestones: demo ready Thursday 29 October 2026; real photographs expected within "a couple of days" of 26 October; swap by re-release after that.

## Program Parameters

| Key | Value | Provenance |
| :---- | :---- | :---- |
| learn\_passing\_score | 100 | derived: learn-scaffold |
| assessment\_items | 1 | derived: learn-scaffold |
| payment\_rate\_min | 500 \[PROPOSED\] | derived: nominal-payment-unit |
| payment\_rate\_max | 500 \[PROPOSED\] | derived: nominal-payment-unit |
| payment\_rate\_currency | NGN | derived: program-shell-country-currency |
| payment\_rate\_unit | verified follow-up visit, one per point per day | derived: payment-unit-entity-id |
| llo\_payment\_per\_visit | 100 \[PROPOSED\] | derived: nominal-payment-unit |
| daily\_cap\_per\_flw | 1 \[PROPOSED\] | derived: nominal-payment-unit |
| total\_cap\_per\_flw | 60 \[PROPOSED\] | derived: nominal-payment-unit |
| flw\_count\_min | 5 | derived: demo-scale-synthetic-roster |
| flw\_count\_max | 5 | derived: demo-scale-synthetic-roster |
| expected\_reach\_min | 12 | derived: demo-scale-synthetic-roster |
| expected\_reach\_max | 12 | derived: demo-scale-synthetic-roster |
| campaign\_target\_visits | 300 \[PROPOSED\] | derived: nominal-payment-unit |
| total\_budget | 180000 \[PROPOSED\] | derived: nominal-payment-unit |
| cap\_rationale | The caps count visits, not points: 5 workers x 60 visits is 300 visits against 12 points. The cap is deliberately non-binding scaffolding for a nominal payment unit; it is not a program decision. | derived: nominal-payment-unit |
| entity\_id\_grain | followed point id \+ visit date | derived: payment-unit-entity-id |
| entity\_state\_taxonomy | first\_week=First week after installation; ongoing=After the first week | derived: visit-sequence-and-cadence |
| followed\_entity\_case\_type | water\_point | derived: longitudinal-entity |
| connect\_delivery\_type | chlorine | derived: program-shell-country-currency |
| opportunity\_country | NGA | derived: program-shell-country-currency |
| opportunity\_currency | NGN | derived: program-shell-country-currency |
| opportunity\_start\_date | 2026-09-01 \[PROPOSED\] | derived: opportunity-dates |
| opportunity\_end\_date | 2027-03-31 \[PROPOSED\] | derived: opportunity-dates |
| verification\_flags | Form Duration 6 minutes on the follow-up unit; form-value rules for checks 1 to 4 and 6 to 11 (named in the Deliver spec); no GPS radius, GPS duplicate or attachment check (not settable) | derived: verification-flag-surface |
| wait\_threshold\_minutes | 3 (soft) | read: 02 Fio's answers § 5 |
| submit\_threshold\_minutes | 6 (soft) \[ASSUMPTION: reading of "increase it to 6 min"\] | derived: timing-submit-threshold-6min |
| gps\_range\_metres | 20 | read: 01 Brief § Follow-up visit |
| worker\_roles | FLW | read: 01 Brief § The program |
| learn\_module\_visibility | all-workers | derived: learn-scaffold |
| opportunity\_structure | single | derived: learn-scaffold |
| learn\_app\_count | 1 | derived: learn-scaffold |
| deliver\_app\_count | 1 | derived: learn-scaffold |
| deliver\_unit\_map | Verified follow-up visit: Follow-up visit | derived: registration-unpaid-no-marker |
| unpaid\_deliver\_forms | Register water point | derived: registration-unpaid-no-marker |
| payment\_unit\_count | 1 | read: 02 Fio's answers § 4 |
| learn\_app\_source | new | derived: learn-scaffold |

## Budget

Estimated cost: 180,000 NGN of nominal Connect budget \[PROPOSED\], which is scaffolding for the demo and not a program cost. Payment structure: per verified follow-up visit.

## Open Questions

Each item is also a decision row in the decisions log.

1. Does "increase it to 6 min" mean the submit threshold (assumed) or the in-form wait? (`timing-submit-threshold-6min`)  
2. Is the visit interval rule right: daily through day 7 after registration, then within 31 days, late visits only? (`visit-interval-rule`)  
3. Is the registration date the installation reference? (`registration-date-as-installation-date`)  
4. Country and currency for the Connect program shell (immutable once created). The brief names none; Nigeria and its currency are proposed. (`program-shell-country-currency`)  
5. How does the Connect Deliver screen get its synthetic visits? (`deliver-synthetic-population`)  
6. Are image-review stand-ins acceptable for checks 7 to 11 in the demo? (`image-review-stand-in`)  
7. Photos live in two places; is the two-step swap acceptable? (`placeholder-media-two-places`)  
8. Which fourth Labs dashboard, if any? Chlorine residual by point is proposed. (`labs-dashboard-set`)

## Stress Test Results

| \# | Check | Grade | Evidence |
| :---- | :---- | :---- | :---- |
| 1 | Executability | pass | Form flow walked screen by screen for answerability: GPS, ID photo, typed ID and checklist come before the reading; the required dosing action comes after the reading it depends on; no field depends on a later screen. The visit result flags are computed, never asked. |
| 2 | Verifiability | partial | Checks 1 to 6 are computed from captured values; checks 7 to 11 are stand-ins and say so. Accepted for a demo. |
| 3 | Measurability | pass | Thresholds with units: 20 m, 3 min, 6 min, 0.15 and 0.2 mg/L; metrics table names a target and method. |
| 4 | Stage-gate clarity | pass | Single stage; the demo gate is the live submission plus the three dashboards. |
| 5 | Resource realism | pass | The payment unit is nominal scaffolding, not an earnings claim: gross at the cap is 600 NGN per day (500 plus 100\) and effective earnings per field day are not estimated because no geography or market floor is named; recorded as a review ask. Unpaid work: the registration visit. |
| 6 | Launch readiness | pass | Every launch parameter is a row in Program Parameters; unapproved values are marked \[PROPOSED\] with derived provenance and a decision row. |

Two or more checks are not graded other than pass: only check 2 is partial, so the PDD is approved. Both timing mechanisms were checked against the must-not-assert list: the elapsed-time controls use chained `format-date(now(), ...)` timestamps (never a bare `now()`), and the GPS and image checks are stated as flags and stand-ins, not as enforced controls.