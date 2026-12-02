# Connect 2.65.0 Mobile Navigation Atlas

Narrative companion to `mcp/mobile/selectors/connect-2.65.0.yaml`. The
selector map is the ground truth; this file explains the surfaces and how a
recipe moves between them. Evidence: `docs/mobile-atlas/evidence/connect-2.65.0/`
(ui-dumps cited by filename below, plus the two resource-id tables).

## Purpose

CommCare 2.65.0 became ACE's pinned APK on 2026-12-02 (dimagi-internal/ace#3404):
Nova-built apps declare a 2.65.0 minimum, so on 2.64.0 every Phase 6 claim
stopped at CommCare's version gate. This atlas records what changed in the
device flow and what was walked to prove it.

## What 2.65.0 changed: the short version

**The Connect opportunity flow was rebuilt.** CommCare core (StandardHomeActivity,
the suite grid, FormEntryActivity) did not change.

| 2.64.0 | 2.65.0 |
|---|---|
| Card carried buttons: `btn_resume` + `btn_view_info` (In Progress) or `btn_view_opportunity` (new) | Card is one tap target (`job_card_root`), no buttons |
| New opp: view opportunity → pre-claim detail → `btn_start` | Card → **job intro** (`connect_intro_cta_bar`, CTA "Download App") |
| Learn in progress: `btn_resume` → app, or detail sheet + `connect_learning_button` | Card → **Learn progress** (`learnProgressView`, `learn_progress_cta_bar`, CTA "Start") |
| Learn complete: certificate → `connect_learning_button` → Download Delivery gate → `connect_delivery_button` | Card → **delivery home** (`connect_delivery_home_fragment`, tabs Dashboard / Payment / Visits / More, `connect_delivery_cta_bar`, CTA "Download App") |

All three new screens put the action in the same `cta_button` (map row
`opp-cta-button`), so a recipe always guards on the screen's own bar
(`opp-intro-cta-bar`, `opp-learn-progress-cta-bar`, `opp-delivery-cta-bar`)
before tapping it.

The resource-table diff (`resource-ids-2.64.0.txt` → `resource-ids-2.65.0.txt`,
1,465 → 1,485 ids, 152 added, 132 removed) named all of this before a device
was booted. The `action_*` navigation ids say it outright, e.g.
`action_connect_jobs_list_fragment_to_connect_delivery_home_fragment` added and
`action_connect_jobs_list_fragment_to_connect_downloading_fragment` removed.
Also added: new PersonalID screens (send email OTP, profile phone/backup-code
edit, forgot backup code). Registration still passes (§ 1).

## Provenance and coverage

Device: a canopy-web `android-emulator` lease booted in state `cc-2.64.0`, with
CommCare 2.65.0 installed over it by `mobile_install_apk` (`adb install -r`;
versionName 2.65.0, versionCode 492731). There is no `dumpsys` on a lease, so
the version is confirmed by the app: the Kaduna Learn app, which requires
2.65.0 and hit the version gate on 2.64.0 (ace#3404), opened its Learn home
without the gate (`06c-after-cta-35s.xml`).

| Surface | Status | Evidence |
|---|---|---|
| Registration, fresh install (to-OTP + from-OTP, email step) | **calibrated by recipe pass** (no dumps) | `mobile_register_test_user` on a fresh 2.65.0 install, lease e273726e |
| Connect login → jobs list | **calibrated** | `connect-login-home.xml`, `11-jobs-list-after-fresh-2.65.0-registration.xml`, `list-scroll-1..4.xml` |
| Job card (new opportunity) | **calibrated** | `05a-list-kaduna-tile.xml` |
| Job intro + Learn modules sheet | **calibrated** | `05b-opp-detail.xml`, `05c-opp-detail-scrolled.xml`, `06a-learn-modules-sheet.xml` |
| "Launching App" dialog → Learn home | **calibrated** | `06b-after-cta-8s.xml`, `06c-after-cta-35s.xml` |
| Learn suite grid, module forms, form entry | **calibrated** | `07a-learn-menu.xml`, `07c-module-forms.xml`, `07d-form-entry.xml` |
| Learn progress (Learn in progress) | **calibrated** (screen + CTA tap; the tap on a baked cc-2.65.0 lease, ace#3597) | `09a-learn-in-progress.xml`, `12a-learn-progress-baked.xml`, `12b-after-learn-progress-cta-learn-home.xml` |
| Job intro inline Learn download ("Step N of M") | **calibrated** (baked lease, ace#3597) | `13a-job-intro-before-inline-download.xml`, plus the 2.65.0 common screenshot pool's `learn-install` frame and its device video |
| PersonalID drawer → phone entry → app lock, first-start, jobs list | **calibrated** (baked lease, ace#3597) | `14a`, `14b`, `15a`, `15b`, `15c` |
| Delivery home (Learn complete) + CTA → Deliver home | **calibrated** | `09b-delivery-home.xml`, `09c-delivery-home-scrolled.xml`, `10a-deliver-home.xml` |
| Recipes re-run on 2.65.0 | **calibrated** | `recipe-*.xml` (claim, learn-launch, resume, deliver-launch) |
| Learn assessment + result, Learn-complete certificate (`learnCompleteView`) | **uncovered** | needs a fresh `/ace:run` opp (Learn completion is one-way, #568) |
| Deliver forms, case list, camera, geopoint, date picker, repeats | **carried over** from 2.64.0, unverified | no id removed (resource table); not walked |
| Version-upgrade prompt | **dormant** | fires only on version skew |

## § 1 Registration

`mobile_register_test_user` ran `connect-register-to-otp.yaml` and
`connect-register-from-otp.yaml` against a fresh 2.65.0 install (the cc-2.64.0
machine's CommCare replaced before anything registered) and returned
`alreadyRegistered: false`. `connect-login.yaml` then reached the jobs list.
The removed `etPhoneNumber` / `tvCountryCode` ids were not used by any recipe.
No dumps were taken inside registration, so the registration rows stay
`unverified` in the map; the recipe pass is the evidence.

## § 2 Jobs list

Unchanged ids: `connect_fragment_jobs_list`, `rvJobList`, `tv_section_header`,
`action_sync`, `action_bell`, `tvTitle`, `tvDate`. Each card is now
`job_card_root` (clickable) holding `tvTitle`, `llOpportunity`
(`tvDateLabel` "Expires on" + `tvDate`), `progressBar`, `imgJobType`. Recipes
tap the card through its title text (`.*${OPP_RUN_ID}.*`).

## § 3 The three opportunity screens

**Job intro** (`05b`): `tv_opportunity_badge` "New Opportunity", `tv_job_title`,
`tv_job_description`, expiry and maximum earnings, a Learn section with
`card_learn_modules` (tapping it opens `connect_learn_modules_bottom_sheet`,
`06a`: `tv_modules_title`, `rv_modules`, `tv_module_name`, `tv_module_estimate`),
a Delivery section (`card_max_visits`, `card_days`, `card_max_earnings`) and
`connect_intro_cta_bar`: `cta_title_text` "Start Learning", `cta_subtitle_text`
"Download Learn", `cta_button` "Download App". Tapping the CTA downloads Learn
INLINE, on this same screen: there is no full-screen "Downloading Learn App"
page on 2.65.0 (2.64.0 had one). The bar's subtitle reads "Starting Learn",
then "Step N of M" while a spinner stands where the button was, then
"Download complete, launching app…" (seen in the device video of the
2026-12-02 baked-lease walk, ace#3597). Then "Launching App" / "Communicating
with server…" (`progress_dialog_title`, `progress_dialog_message`, `06b`) and
the Learn home in about 30 s. The "Step N of M" bar lasts about 2 s; it is the
`learn-install` frame of the common screenshot pool.
On a fresh machine a claimed opp whose Learn app is not installed there shows
the job intro again.

**Learn progress** (`09a`): `learnProgressView`, `learn_progress_job_title`,
`learn_progress_card` ("Modules Completed", "0 of 10", "Complete all modules to
unlock assessment."), `learn_progress_sync_card`, "Up Next" continue card, and
`learn_progress_cta_bar` ("Continue Learning" / "Learn Modules" / `cta_button`
"Start"). One `cta_button` tap opened the installed Learn app's home
(`12b`, `nsv_home_screen`), on a baked cc-2.65.0 lease with 0 of 2 modules
done (ace#3597). The screen only appears when the Learn app is installed on
THAT device; a fresh machine shows a claimed-but-not-downloaded opp as the job
intro again.

**Delivery home** (`09b`, `09c`): toolbar subtitle "Delivery",
`connect_delivery_home_tabs` (Dashboard / Payment / Visits / More),
`delivery_progress_card` (semi-circle "1 of 60 total visits completed", "Daily
Visits"), `delivery_sync_card`, `delivery_progress_grid`, and
`connect_delivery_cta_bar` ("Continue your visits" / "Download Delivery" /
`cta_button` "Download App"). The CTA downloaded the Deliver app and reached the
Deliver home in about 10 s (`10a`).

## § 4 CommCare: Learn and Deliver homes, grid, forms

Unchanged from 2.64.0: `nsv_home_screen`, `viewJobCard` (`tv_job_title`,
`tv_job_description`, `connect_job_end_date`; Deliver adds `rdDeliveryTypeList`
with `tv_primary_visit_title` "Daily Visits"), the four home tiles
(`card_text` Start / View Job Status / Sync with Server / Log out of CommCare),
`grid_menu_grid` with `row_txt`, and form entry (`nav_btn_prev`,
`nav_btn_next`, `nav_prog_bar`, `form_entry_group_label`, `form_entry_pane`).

## § 5 The version-upgrade prompt

Dormant on 2.65.0 for the same reason it was dormant on 2.64.0: it appears only
when a CCZ requires a newer CommCare than the installed one. Its rows
(`prompt_title`, `do_later_button`, `action_button`) still exist in the 2.65.0
resource table and stay `unverified`.

## Residuals

1. Learn assessment, result and the Learn-complete certificate
   (`learnCompleteView`, `learn_complete_cta_bar`) were not reached; they need
   a fresh `/ace:run` opportunity. `deliver-launch.yaml` taps the
   `deliver-download-button` row (`cta_button` on 2.65.0) if a CTA is showing,
   which covers that screen by construction but has not been observed there.
2. ~~The Learn-progress CTA tap was not exercised.~~ **Closed 2026-12-02
   (ace#3597)**: walked on a baked cc-2.65.0 lease as worker-2 on opp
   20261202-1251, `12a` → one tap → `12b`; `static/connect-claim-opp.yaml`'s
   learn-progress branch then passed end to end on the same device.
3. ~~Walked only over the cc-2.64.0 image.~~ **Closed 2026-12-02 (ace#3597)**:
   the baked `cc-2.65.0` lease (image baseline `c5f8a1242963`) cold-booted,
   registered worker-1 and worker-2, and ran `connect-login`,
   `connect-claim-opp`, the four baseline pool recipes and the learn-progress
   walk, all passing. Verification checklist:
   `docs/mobile-calibration/connect-2.65.0-upgrade-verification.md`.
