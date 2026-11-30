
About 12 months from enrollment. Before month 1: walk, register import, validation meeting, eligibility visits, final selection. Month 1: enrollment, onboarding, baseline, savings groups form, first consumption transfer. Months 1 to 3: weekly sessions, monthly visits, business groups and plans. About month 4: first grant payment; month 5 verification visit 1; month 7 visit 2; month 8 second payment; month 10 visit 3 and readiness reviews; month 12 endline and closure. Opportunities run from the start date to the end date in Program Parameters.

## Program Parameters

| Key | Value | Provenance |
| :---- | :---- | :---- |
| worker\_roles | mentor, enumerator | read: v0.3 design § 1 |
| opportunity\_structure | per-role | read: v0.3 design § 1 and § 8 |
| learn\_app\_count | 2 | read: v0.3 design § 8 |
| deliver\_app\_count | 2 | read: v0.3 design § 1 |
| learn\_module\_visibility | all-workers | derived: jc-learn-assessment-size |
| learn\_app\_source | new | read: v0.3 design § 2 |
| learn\_passing\_score | 80 | read: build fixes § 4 (Learn: "8 of 10 correct") |
| assessment\_items | 10 | read: build fixes § 4 (10 mentor assessment questions) |
| payment\_rate\_min | 1000 \[PROPOSED\] | derived: jc-payment-rates |
| payment\_rate\_max | 1000 \[PROPOSED\] | derived: jc-payment-rates |
| payment\_rate\_currency | NGN | read: v0.3 design § 6 |
| payment\_rate\_unit | paid form submission | read: v0.3 design § 6 |
| llo\_payment\_per\_visit | 100 \[PROPOSED\] | derived: jc-payment-rates |
| daily\_cap\_per\_flw | 10 \[PROPOSED\] per payment unit, the largest across units; each unit has its own limits | derived: jc-payment-limits |
| total\_cap\_per\_flw | 450 \[PROPOSED\] per payment unit, the largest across units (routine home visit) | derived: jc-payment-limits |
| payment\_unit\_count | 13 (10 mentor, 3 enumerator) | read: v0.3 design § 6 |
| unpaid\_deliver\_forms | Business Savings Group formation; business group formation; business plan and agreement; escalation or referral; status update to an escalation | read: v0.3 design § 6 |
| flw\_count\_min | 3 | derived: jc-pilot-sizing |
| flw\_count\_max | 4 | derived: jc-pilot-sizing |
| expected\_reach\_min | 30 | derived: jc-pilot-sizing |
| expected\_reach\_max | 90 | derived: jc-pilot-sizing |
| campaign\_target\_visits | 3074 \[PROPOSED\] | derived: jc-payment-limits |
| total\_budget | 3381400 NGN \[PROPOSED\] (mentor opportunity 2963400; enumerator opportunity 418000\) | derived: jc-payment-limits |
| opportunity\_start\_date | 2026-11-10 \[PROPOSED\] | derived: jc-opportunity-dates |
| opportunity\_end\_date | 2027-12-31 \[PROPOSED\] | derived: jc-opportunity-dates |
| verification\_flags | short-visit flag at 6 minutes on every paid unit \[PROPOSED\]; other checks captured in the form and reviewed after the visit | derived: jc-verification-flags |
| entity\_id\_grain | the record the paid form is keyed to plus, where the form repeats, the scheduled month, grant payment number, visit number or session record: one payment entity per paid submission | read: v0.3 design § 6 |
| entity\_state\_taxonomy | enrolled=Enrolled; exited=Exited; graduated=Graduated; not\_graduated=Not graduated \[source: v0.3 design § 3 Participant record\] | read: v0.3 design § 3 |
| followed\_entity\_case\_type | participant | derived: jc-followed-entity |
| cap\_rationale | Reach counts women and caps count paid submissions; one woman produces about 17 paid mentor submissions (enrollment, onboarding, 12 routine visits, closure, targeted visits), so caps exceed reach by design | derived: jc-payment-limits |
| connect\_delivery\_type | ACE (delivery type id 14\) | derived: jc-delivery-type |
| opportunity\_country | NGA | read: v0.3 design § 6 |
| opportunity\_currency | NGN | read: v0.3 design § 6 |
| project\_space | connect-ace-prod, one shared space for both opportunities, case sharing by location | read: operator ruling shared-test-project-space; answer 5 |

Per-unit limits per worker, daily/total, \[PROPOSED\] (decision jc-payment-limits): mentor walk 2/4; validation meeting 2/4; eligibility visit 10/75; enrollment 8/45; onboarding 8/45; group session 3/110; routine home visit 10/450; targeted home visit 5/90; receipt confirmation 3/30; closure visit 8/45. Enumerator baseline 8/115; verification visit 8/150; endline 8/115.

## Conflicts and resolutions

