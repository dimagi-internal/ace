# Test seed plan: Kaduna graduation v0.2 (mentor and enumerator)


Run kaduna-graduation/20261105-1840. Written by app-test-cases. Nothing in this plan has been run: it is a plan for the people (or the Phase 6 setup step) who load test records before a phone walk.


## Why this exists


The Deliver apps cannot create their own starting records on a phone. A mentor can only enroll a woman in a household that is already on her phone; a mentor can only see a woman who is already enrolled; the enumerator can only baseline a woman a mentor enrolled; closure needs an outcome; the grant receipt visit needs a payment already sent. So each stage below needs records loaded through HQ's case importer before the walk that uses them.


Property names below are the ones in the built Nova apps (checked against the saved blueprints on 2026-11-05), not the design notes. Two places where the design notes differ from the built apps: the participant status property is `participant_status` (notes say `status`) and the payment status properties are `transfer_status` and `tranche1_status` / `tranche2_status` (notes say `status`). `test_record` is in the design notes but is not a declared property in the apps. The importer accepts it as an extra column; no form reads it.


## HQ importer mechanics (not exercised by ACE; check on first use)


One upload per case type. In the importer's mapping step choose which column is the match key (this plan uses `external_id`, so a re-upload updates the same record instead of creating a duplicate), which is the case name (`name`), which is the owner (`owner_id`), and, for child records, which is the parent (`parent_external_id` with relationship `child`). Every other column is a case property of the same name. Dates are `YYYY-MM-DD`. Yes/no values are lowercase text `yes` / `no`.


Owner: every record is owned by the mentor's PLACE (so the mentor and, through the Area above it, the enumerator can sync it). Put the place's location id in `owner_id`. If the importer refuses a location id as owner, use the place's case-sharing group id (read it with the HQ location read). A record with an empty owner is invisible to everyone.


Ids to use (from the app deploy summary):


| Place or area | Location id |
|---|---|
| Area 1 | d7406cfe530e44948da30aec138d8a37 |
| Area 2 | 6957f90daad0483687c7e47d5316acd2 |
| Place 1A (mentor A1) | 8e92fcbab72b46768780d3dba355adb0 |
| Place 1B (mentor A2) | 704700a593b7411cbb475991c690b3c0 |
| Place 2A (mentor B1) | 5cb49c70396d48638d981e393b1b0250 |


Test marker: every test record's name starts `Kaduna graduation v0.2 TEST `. The recipes select the seeded household by the exact name `Kaduna graduation v0.2 TEST HH 1A-5` and the seeded woman by `Kaduna graduation v0.2 TEST Woman 1A-1`. Do not rename them without changing the two smoke recipes.


Before any phone walk: each test worker must already be assigned its place or area (see app-test-cases.yaml, `test_workers`). Mentor A1 to Place 1A, mentor A2 to Place 1B, mentor B1 to Place 2A, enumerator E1 to Area 1. Run the imports first, then the phone walk, because a phone restores its records at sync.


## Import template (blank, one header line per case type)


```
# community
external_id,name,owner_id,community_code,community_name,area,walk_status,walk_date,meeting_held,place_id,test_record
# household
external_id,name,owner_id,household_id,household_name,community_code,household_status,source,selected,validated,validation_outcome,eligibility_visit_done,enrollment_household_done,place_id,test_record
# participant
external_id,name,owner_id,parent_external_id,parent_relationship_type,participant_id,household_id,community_code,participant_status,consent,can_attend_groups,own_phone,phone_number,enrolled_date,missed_sessions,trigger_open,routine_visits_done,onboarding_done,baseline_done,endline_done,outcome,place_id,test_record
# group
external_id,name,owner_id,group_id,meeting_day,share_value,member_count,formed_date,group_status,place_id,test_record
# business_group
external_id,name,owner_id,parent_external_id,parent_relationship_type,business_group_id,group_id,member_count,confirmed,plan_status,plan_version,tranche1_eligible,place_id,test_record
# transfer
external_id,name,owner_id,participant_id,period,amount_due,date_sent,amount_sent,transfer_status,transaction_id,test_record
```


## Order of imports and who needs what


| # | Import | Needed by (journeys) |
|---|---|---|
| 0 | communities | community walk and meeting (2) |
| 1 | households | eligibility visit (3), enrollment smoke (4), case sharing (19, 20, 21), refusal paths (11) |
| 2 | selected flag | enrollment (4, 19, 20): only a selected household can be enrolled |
| 3 | participants | onboarding (5), case selection (6), group (7), home visits (8, 9, 12), enumerator baseline (15, 16 to 18, 19), case sharing (21 needs B1's own record) |
| 4 | account details | onboarding (5) |
| 5 | savings group and business group | group session (7), business group (10), verification (16) |
| 6 | tranche (grant) report | receipt visit (10), verification list (16) |
| 7 | transfer report | routine visit transfer question (8) |
| 8 | outcome | closure (13), endline (17) |


## Import 0: communities (case type `community`)


Stage: a walked community that has NOT had its meeting (the meeting list shows it), one with its meeting held, and one for Place 1B.


```
external_id,name,owner_id,community_code,community_name,area,walk_status,walk_date,meeting_held,place_id,test_record
KG2-C-1A-1,Kaduna graduation v0.2 TEST Community 1A-1,8e92fcbab72b46768780d3dba355adb0,KG2-C-1A-1,Kaduna graduation v0.2 TEST Community 1A-1,Area 1,walked,2026-11-02,,8e92fcbab72b46768780d3dba355adb0,yes
KG2-C-1A-2,Kaduna graduation v0.2 TEST Community 1A-2,8e92fcbab72b46768780d3dba355adb0,KG2-C-1A-2,Kaduna graduation v0.2 TEST Community 1A-2,Area 1,walked,2026-11-02,yes,8e92fcbab72b46768780d3dba355adb0,yes
KG2-C-1B-1,Kaduna graduation v0.2 TEST Community 1B-1,704700a593b7411cbb475991c690b3c0,KG2-C-1B-1,Kaduna graduation v0.2 TEST Community 1B-1,Area 1,walked,2026-11-02,,704700a593b7411cbb475991c690b3c0,yes
```


The meeting list filter is `walk_status = walked and meeting_held != yes`. The walk form itself picks the community from a lookup list; that list is separate from these case records.


## Import 1: household register (case type `household`)


Columns: `external_id` and `household_id` the same stable id; `name` the case name; `household_name` names only (lists show names, never scores); `community_code` links to import 0; `household_status` one of `listed|validated|objected|eligibility_done|selected|enrolled|not_enrolled`; `source` = `import`; `selected` = `yes` only for households staff selected; `validated`, `validation_outcome`, `eligibility_visit_done` as the earlier stage left them.


```
external_id,name,owner_id,household_id,household_name,community_code,household_status,source,selected,validated,validation_outcome,eligibility_visit_done,enrollment_household_done,place_id,test_record
KG2-HH-1A-3,Kaduna graduation v0.2 TEST HH 1A-3,8e92fcbab72b46768780d3dba355adb0,KG2-HH-1A-3,Kaduna graduation v0.2 TEST HH 1A-3,KG2-C-1A-2,validated,import,,yes,confirmed,,,8e92fcbab72b46768780d3dba355adb0,yes
KG2-HH-1A-5,Kaduna graduation v0.2 TEST HH 1A-5,8e92fcbab72b46768780d3dba355adb0,KG2-HH-1A-5,Kaduna graduation v0.2 TEST HH 1A-5,KG2-C-1A-2,eligibility_done,import,yes,yes,confirmed,yes,,8e92fcbab72b46768780d3dba355adb0,yes
KG2-HH-1B-5,Kaduna graduation v0.2 TEST HH 1B-5,704700a593b7411cbb475991c690b3c0,KG2-HH-1B-5,Kaduna graduation v0.2 TEST HH 1B-5,KG2-C-1B-1,eligibility_done,import,yes,yes,confirmed,yes,,704700a593b7411cbb475991c690b3c0,yes
```


Add two more rows of the same shape for the parents that import 3 needs (households with `household_status` = `enrolled`): `KG2-HH-1A-6` (Place 1A) and `KG2-HH-2A-1` (Place 2A, owner = Place 2A id, `community_code` any).


Roles of the rows: HH 1A-3 feeds the eligibility visit (validated, eligibility not done). HH 1A-5 is the enrollment smoke household for mentor A1. HH 1B-5 is the enrollment household for mentor A2 (journey 20). Mentor A1 and A2 each enroll one woman IN THE APP using the test names `Kgrad2 CS-A 20261105-1840` (A1) and `Kgrad2 CS-B 20261105-1840` (A2) so they can be told apart from seeded records.


## Import 2: selected flag (update, case type `household`)


Staff set `selected` on the households that may be enrolled. It is its own small upload so it can be re-run when the selection list changes. It matches on `external_id` and writes one property.


```
external_id,selected
KG2-HH-1A-5,yes
KG2-HH-1B-5,yes
```


The enrollment list shows a household only when `selected = yes` and its status is not `enrolled` or `not_enrolled`.


## Import 3: participants (case type `participant`, child of household)


Columns: `participant_id` stable; `parent_external_id` is the household's `external_id` and `parent_relationship_type` is `child`; `participant_status` = `enrolled`; `enrolled_date`; counters start at `missed_sessions` = 0 and `trigger_open` = `no`; `baseline_done`, `endline_done`, `outcome` blank until later stages.


```
external_id,name,owner_id,parent_external_id,parent_relationship_type,participant_id,household_id,community_code,participant_status,consent,can_attend_groups,own_phone,phone_number,enrolled_date,missed_sessions,trigger_open,routine_visits_done,onboarding_done,baseline_done,endline_done,outcome,place_id,test_record
KG2-HH-1A-6-P1,Kaduna graduation v0.2 TEST Woman 1A-1,8e92fcbab72b46768780d3dba355adb0,KG2-HH-1A-6,child,KG2-HH-1A-6-P1,KG2-HH-1A-6,KG2-C-1A-2,enrolled,yes,yes,yes,08031230001,2026-11-01,0,no,0,,,,,8e92fcbab72b46768780d3dba355adb0,yes
KG2-HH-1A-6-P2,Kaduna graduation v0.2 TEST Woman 1A-2,8e92fcbab72b46768780d3dba355adb0,KG2-HH-1A-6,child,KG2-HH-1A-6-P2,KG2-HH-1A-6,KG2-C-1A-2,enrolled,yes,yes,yes,08031230002,2026-11-01,2,yes,1,,,,,8e92fcbab72b46768780d3dba355adb0,yes
KG2-HH-2A-1-P1,Kaduna graduation v0.2 TEST Woman 2A-1,5cb49c70396d48638d981e393b1b0250,KG2-HH-2A-1,child,KG2-HH-2A-1-P1,KG2-HH-2A-1,KG2-C-2A-1,enrolled,yes,yes,yes,08031230003,2026-11-01,0,no,0,,,,,5cb49c70396d48638d981e393b1b0250,yes
```


Roles: Woman 1A-1 is the enumerator baseline smoke subject and an ordinary routine-visit subject (baseline not done). Woman 1A-2 has an open trigger (targeted visit list, journey 9) and one routine visit done. Woman 2A-1 is mentor B1's own record (journey 21: B1's list must show her, and none of the Area 1 women). Add a Place 1B participant the same way for mentor A2's own record (journey 20); change the place id, owner id and names.


## Import 4: account details (update, case type `participant`)


Sent by the program's finance side after enrollment. Matches on `external_id` and writes only the masked account details. A woman appears in the onboarding list only when both are set. Never import a full account number, a PIN or a BVN.


```
external_id,bank_name,account_last4
KG2-HH-1A-6-P1,Test Bank,4821
KG2-HH-1A-6-P2,Test Bank,5532
KG2-HH-2A-1-P1,Test Bank,6643
```


## Import 5a: savings group (case type `group`) and 5b: business group (case type `business_group`, child of group)


```
external_id,name,owner_id,group_id,meeting_day,share_value,member_count,formed_date,group_status,place_id,test_record
KG2-G-1A-1,Kaduna graduation v0.2 TEST Group 1A-1,8e92fcbab72b46768780d3dba355adb0,KG2-G-1A-1,mon,500,3,2026-11-02,active,8e92fcbab72b46768780d3dba355adb0,yes
KG2-G-1A-2,Kaduna graduation v0.2 TEST Group 1A-2,8e92fcbab72b46768780d3dba355adb0,KG2-G-1A-2,tue,500,3,2026-11-02,active,8e92fcbab72b46768780d3dba355adb0,yes
KG2-G-1B-1,Kaduna graduation v0.2 TEST Group 1B-1,704700a593b7411cbb475991c690b3c0,KG2-G-1B-1,wed,500,3,2026-11-02,active,704700a593b7411cbb475991c690b3c0,yes
```


```
external_id,name,owner_id,parent_external_id,parent_relationship_type,business_group_id,group_id,member_count,confirmed,plan_status,plan_version,tranche1_eligible,place_id,test_record
KG2-B-1A-1,Kaduna graduation v0.2 TEST Business 1A-1,8e92fcbab72b46768780d3dba355adb0,KG2-G-1A-1,child,KG2-B-1A-1,KG2-G-1A-1,3,yes,approved,1,yes,8e92fcbab72b46768780d3dba355adb0,yes
KG2-B-1A-2,Kaduna graduation v0.2 TEST Business 1A-2,8e92fcbab72b46768780d3dba355adb0,KG2-G-1A-2,child,KG2-B-1A-2,KG2-G-1A-2,3,yes,approved,1,yes,8e92fcbab72b46768780d3dba355adb0,yes
KG2-B-1B-1,Kaduna graduation v0.2 TEST Business 1B-1,704700a593b7411cbb475991c690b3c0,KG2-G-1B-1,child,KG2-B-1B-1,KG2-G-1B-1,3,yes,submitted,1,,704700a593b7411cbb475991c690b3c0,yes
```


Limit: the member lists (`member_case_ids`, `current_member_ids`) hold the HQ-generated case ids of enrolled participants. They cannot be known before import 3 has run. Export the participant case ids after import 3, then add `member_case_ids` (space-separated) as an update upload. Without it the member-change form and the per-member rows of the verification visit show nothing.


## Import 6: tranche (grant) report (update, case type `business_group`)


The payment side sends this after a grant payment. It matches on `external_id` and writes the tranche properties the receipt list reads. `tranche1_received_confirmed` is deliberately NOT included: the mentor writes it at the receipt visit. For the enumerator verification list, a second upload sets it on one group.


```
external_id,tranche1_date_sent,tranche1_amount_sent,tranche1_status,tranche1_txn_id
KG2-B-1A-1,2026-11-03,50000,sent,TEST-TXN-0001
KG2-B-1A-2,2026-11-03,50000,sent,TEST-TXN-0002
KG2-B-1B-1,2026-11-03,50000,failed,TEST-TXN-0003
```


Verification list (journey 16, 18) needs `tranche1_received_confirmed = yes` and `verif_next` not `done`:


```
external_id,tranche1_received_confirmed
KG2-B-1A-2,yes
```


Amounts are test numbers, not the program's grant amount.


## Import 7: transfer report (case type `transfer`)


The monthly money sent to each woman, from the payment side. The routine visit asks the woman whether it arrived and compares it with this record. In the built app `transfer` has no parent; it links by `participant_id`.


```
external_id,name,owner_id,participant_id,period,amount_due,date_sent,amount_sent,transfer_status,transaction_id,test_record
KG2-T-P1-1,Kaduna graduation v0.2 TEST Transfer 1A-1 period 1,8e92fcbab72b46768780d3dba355adb0,KG2-HH-1A-6-P1,1,10000,2026-11-03,10000,sent,TEST-TR-0001,yes
KG2-T-P2-1,Kaduna graduation v0.2 TEST Transfer 1A-2 period 1,8e92fcbab72b46768780d3dba355adb0,KG2-HH-1A-6-P2,1,10000,2026-11-03,10000,failed,TEST-TR-0002,yes
KG2-T-P2-2,Kaduna graduation v0.2 TEST Transfer 1A-2 period 2,8e92fcbab72b46768780d3dba355adb0,KG2-HH-1A-6-P2,2,10000,,0,failed,TEST-TR-0003,yes
```


Amounts are test numbers, not the program's monthly amount.


## Import 8: outcome (update, case type `participant`)


Normally written by the enumerator's endline form. For the closure visit (journey 13) and the endline list (journey 17) a test record needs it before the real endline has been done. This is a test shortcut and should not be run on a live program.


```
external_id,baseline_done,endline_done,outcome
KG2-HH-1A-6-P2,yes,yes,graduated
KG2-HH-2A-1-P1,yes,yes,not_graduated
KG2-HH-1A-6-P1,,,
```


Third row is a no-op control: Woman 1A-1 must stay without an outcome so the baseline smoke still sees her. Do not import `outcome` for Woman 1A-1 before the baseline walk.


## What the seeds do not cover


- Lookup-table content (communities list, curriculum, settings, services directory, survey questions) is loaded by the app build, not by imports. Several are placeholder rows by the author's design; the smoke recipes match the placeholder text ("Household question 1", "Answer 1A").
- A worker with no place or no area for the refusal journeys (11 and 18): create a separate test worker and leave it unassigned.
- The mentor-enrolled women for the case-sharing journeys (19 to 21) are NOT seeded on purpose: the point is that they are created in the app.