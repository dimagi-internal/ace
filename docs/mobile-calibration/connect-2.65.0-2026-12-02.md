# Connect APK 2.65.0 calibration, 2026-12-02

`skills/connect-apk-upgrade` run for 2.64.0 → 2.65.0 (dimagi-internal/ace#3404,
owner directive 2026-12-02). Products: `mcp/mobile/selectors/connect-2.65.0.yaml`,
`docs/mobile-atlas/connect-2.65.0.md`, evidence under
`docs/mobile-atlas/evidence/connect-2.65.0/`, the recipe branches in
`connect-claim-opp.yaml` and `connect-resume-opp.yaml`, and the pin flip.

## Step 0: BEFORE state

`bin/ace-doctor`, 2026-12-02, before any edit:

```
PASS selector_map_currency: APK 2.64.0, 73 verified + 30 unverified row(s), 54 selector(s) referenced across 27 recipe(s) all resolvable
INFO selector_map_currency: 14 distinct raw resource-id(s) hardcoded in static recipes (5 not represented in mcp/mobile/selectors/connect-2.64.0.yaml)
INFO mobile_backend_default: lease (no provisioned AVD in ~/.android/avd)
PASS common_screenshot_pool: pool for 2.64.0: 7/7 capturable aliases live and distinct
```

Installed `.env`: `ACE_CONNECT_APK_VERSION=2.64.0`. Live device version: a
cc-2.64.0 lease (its runner log: `installing CommCare 2.64.0`). There is no
`dumpsys` on a lease (exec allowlist is the ace-mobile CLI only).

## Step 1: the release resolves to an APK asset

```
$ gh release view commcare_2.65.0 -R dimagi/commcare-android --json isDraft,isPrerelease,publishedAt,assets
isDraft false, isPrerelease false, published 2026-10-20
assets: app-commcare-release.aab, app-commcare-release.apk (42,888,086 bytes,
        sha256 f56a075737e5eb7e207141bf5cb5637980efb71ef194fe29a9c6227aaa43bafd)
```

`app-commcare-release.apk` is a convention `mcp/mobile/client.ts` already
probes first. Downloaded and re-hashed: equal to the pin in
`infra/capabilities/android-emulator/image/scripts/40-commcare-apk.sh`.
`aapt2 dump badging`: `versionName='2.65.0' versionCode='492731'`,
minSdk 23, targetSdk 36.

## Step 1b: resource-table diff

`aapt2` 2.19 (Google Maven `com.android.tools.build:aapt2:8.7.3-12006047`).
Lists committed as `evidence/connect-2.65.0/resource-ids-{2.64.0,2.65.0}.txt`:
1,465 → 1,485 ids, **152 added, 132 removed**.

Clusters, and whether a recipe walks through them:

| Cluster | Added / removed | Recipe impact |
|---|---|---|
| Connect opportunity flow: `job_card_root`, `connect_intro_cta_bar`, `learn_progress_*`, `connect_delivery_home_*`, `delivery_*`, `cta_button` bars; removed `btn_resume`, `btn_view_info`, `btn_view_opportunity`, `btn_start`, `connect_learning_button`, `connect_delivery_button`, `connect_job_delivery_*`, `connect_downloading_*` | both | **blocks-e2e**: claim, resume and deliver-launch all tapped removed ids |
| Learn-complete screen: `learnCompleteView`, `learn_complete_*`, `revisit_learning_*`, certificate ids | added | deliver-launch's pre-state; not walked (residual) |
| PersonalID: `personalid_send_email_otp_fragment`, profile phone / backup-code, forgot backup code; removed `etPhoneNumber`, `tvCountryCode` | both | registration recipes use neither removed id; registration passed on-device |
| Nav drawer: removed `nav_drawer`, `drawer_*`, `menu_activity_drawer_layout` | removed | only `recipes/baseline/02-learn-install.yaml` references `menu_activity_drawer_layout` (not a static palette recipe) |

Removed ids referenced by the 2.64.0 map: `btn_resume`, `btn_start`,
`btn_view_info`, `btn_view_opportunity`, `connect_delivery_action_details`,
`connect_delivery_action_title`, `connect_delivery_button`,
`connect_delivery_title`, `connect_learning_button`,
`connect_learning_certificate_container`, `tv_learn_modules_list`.

## Step 2.0: getting 2.65.0 onto the device

No cc-2.65.0 lease state exists until the owner bakes it. The lease backend
supports `mobile_install_apk`: the in-VM `install-apk` runs `adb install -r`
on an uploaded APK. Flow used:

1. `mobile_ensure_avd_running`: three leases died ~1.5 s after launch
   (`LEASE_READINESS_INSTANCE_GONE`, leases 07dcb18a / 1d6680af / d987f1f4);
   the fourth (475d6fdb) came up. Transient launch-side failure, not the image.
2. `mobile_install_apk` with the 2.65.0 APK → `versionName 2.65.0,
   versionCode 492731` (install Success).
3. Version check without `dumpsys`: the Kaduna graduation Learn app (minimum
   2.65.0; it hit "The application requires CommCare version 2.65.0. You are
   currently running 2.64.0" on lease c6d531f0, ace#3404) launched to its Learn
   home with no gate (`06c-after-cta-35s.xml`).
4. For registration on 2.65.0: a second lease (e273726e) was prewarmed,
   2.65.0 installed **before** registration, then `mobile_register_test_user`
   ran (`alreadyRegistered: false`) and `connect-login` reached the jobs list.

GMS: not touched; the lease bootstrap's baseline left PersonalID rendering
normally.

## Step 2: the state walk

`selector-map-calibrate` was not invoked as a skill: as in the 2.64.0 run,
the walk was hand-driven with small exploratory Maestro recipes whose
screenshots leave ui-dump sidecars. The map was then built from those dumps by
a script that marks a row verified **only** if its id or text appears in a
2.65.0 dump. One automatic hit was demoted by hand: `form-choice-dialog-title`
(`dialog_title_text` was seen on the "Launching App" dialog, a different
surface).

| # | State | Reached on 2.65.0 | Evidence |
|---|---|---|---|
| 1–3 | Cold start, login, registration | yes (recipe pass, fresh install) | `mobile_register_test_user`; `11-jobs-list-after-fresh-2.65.0-registration.xml` |
| 4 | Jobs list | yes | `connect-login-home.xml`, `list-scroll-1..4.xml` |
| 5 | Opp detail, pre-Learn (now the job intro) | yes | `05a`, `05b`, `05c`, `06a` |
| 6 | Learn home | yes | `06c`, `06d`, `recipe-claim-opp-handoff-learn-home.xml` |
| 7 | Form entry | yes (opened, not submitted) | `07a`, `07c`, `07d` |
| 8 | Quiz result | **no**: needs a Learn-incomplete opp to be consumed | — |
| 9 | Opp detail, Learn complete (now the delivery home) | yes, via an already-Learn-complete opp (20260825-1310) | `09b`, `09c` |
| 10 | Deliver home | yes | `10a`, `recipe-deliver-launch-home.xml` |

No Learn completion was consumed. The worker claimed the Kaduna `20261110-2209 ·
Mentor` opp (the job-intro CTA), which a Phase 6 run does as well, and opened
one Learn form without submitting it.

Map result: **107 rows, 19 verified, 88 unverified** (10 of them ABSENT ids,
kept so pre-2.65.0 recipe branches still resolve). Changed rows:
`deliver-download-button` → `cta_button` (verified, tapped). New rows (all
verified): `opp-cta-button`, `opp-intro-cta-bar`, `opp-learn-progress-cta-bar`,
`opp-delivery-cta-bar`. The four new names were also added to
`connect-2.64.0.yaml` as dormant `unverified` rows (three of the ids do not exist
in 2.64.0), so the shared recipes still resolve on a rollback.

## Step 2b: version-upgrade prompt

Rows `commcare-version-prompt-title`, `-update-later`, `-update-now` carried
unverified; their ids exist in 2.65.0. The surface is dormant without skew.
The ace#3404 failure dump on 2.64.0 (Drive file
`1Cc5VSLmgQWnFQQ3EfARvy9s1iZgzYVEq`) already shows `prompt_title` unchanged.

## Step 3: every static recipe

All 27 static recipes: **resolved** (0 unresolved placeholders) and **lint
clean** against both `connect-2.65.0.yaml` and `connect-2.64.0.yaml`.

On-device on 2.65.0 (resolved against the 2.65.0 map by
`resolveSelectorsInYaml`, then run through `mobile_run_recipe`):

| Recipe | Result | Path taken |
|---|---|---|
| `connect-register-to-otp` + `connect-register-from-otp` | pass | fresh install, via `mobile_register_test_user` |
| `connect-login` | pass (3 runs) | first-start → `connect_login_button` → PIN → jobs list |
| `connect-claim-opp` (OPP_RUN_ID `20261110-2209 · Mentor`) | pass | legacy branches skipped → card tap → `opp-intro-cta-bar` → CTA → Learn home |
| `learn-launch` | pass | Start tile → `grid_menu_grid` |
| `connect-resume-opp` (OPP_RUN_ID `20260825-1310`) | pass | back ×3 → jobs list → card tap → `opp-delivery-cta-bar` → CTA → off the list |
| `deliver-launch` | pass | already on Deliver home → asserts `viewJobCard` + "Daily Visits" |
| all others | not reached | Learn forms/quiz, Deliver form walk, case select, messaging and labs field-page recipes need a run opp or labs page; none touches a removed id |

## Residuals (carried into the verification checklist)

1. **Learn assessment, result and Learn-complete certificate** (state 8 and
   `learnCompleteView`): not walked. The bednet run that follows exercises
   them.
2. **Learn-progress CTA tap**: the guard is verified, the tap is not.
3. **Walked on 2.65.0 installed over the cc-2.64.0 image**, not on a baked
   cc-2.65.0 state. Re-walk after the bake (Step 8).
4. **Common screenshot pool for 2.65.0** (Step 7b): needs a cc-2.65.0 lease.
   Until it exists, `bin/ace-doctor common_screenshot_pool` reports the 2.65.0
   pool missing.

### Follow-up, same day (ace#3597, baked cc-2.65.0 lease)

- Residual 2 **closed**: the Learn-progress CTA tap reached the Learn home
  (`12a-learn-progress-baked.xml` → `12b-after-learn-progress-cta-learn-home.xml`).
- Residual 3 **closed**: everything above re-ran on the baked image.
- Residual 4 **closed**: the pool is published at
  `ACE/_common/connect-screenshots/2.65.0/`; `common_screenshot_pool` passes.
- Residual 1 stays open.
- Map: 10 more rows promoted to verified from baked-lease dumps (`14a`–`15c`).

Checklist: `docs/mobile-calibration/connect-2.65.0-upgrade-verification.md`.
5. **Registration rows** stay `unverified`: the recipes passed on 2.65.0 but no
   dumps were captured inside registration.
