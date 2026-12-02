# CommCare 2.65.0 upgrade: verification checklist

`skills/connect-apk-upgrade § Step 8`, filled in **2026-12-02** on a real
**baked `cc-2.65.0` lease** (canopy-web `android-emulator`, lease
`78901b5f-8b62-4c46-b132-d7debeb6065e`, image baseline `c5f8a1242963`,
`baseline_parity: match`), after the bake landed and the pins were flipped
(PR #3553, ace#3404). Tracking issue: dimagi-internal/ace#3597. Companion to
the calibration report, `docs/mobile-calibration/connect-2.65.0-2026-12-02.md`,
whose walk ran on 2.65.0 installed over the cc-2.64.0 image. This pass is the
re-walk on the baked state that the report's residual 3 asked for.

Test workers: worker-1 (+74260000101, the bednet Phase 6 worker) was signed in by
the boot and released untouched. **worker-2** (+74260000102) did everything
below. It was invited to the bednet opp `20261202-1251` (opp 2530, held by
`ace-nm-org`, `is_test: true`) for this walk.

## A. The pin actually took

| # | Assert | Status | Evidence |
|---|---|---|---|
| A1 | `selector_map_currency` is `pass`; pin == code default == newest map == `2.65.0` | **PASS** | `bin/ace-doctor`: `PASS selector_map_currency: APK 2.65.0, … 58 selector(s) referenced across 27 recipe(s) all resolvable`. Installed `.env` `ACE_CONNECT_APK_VERSION=2.65.0`; `mcp/mobile/client.ts` `DEFAULT_APK_VERSION = '2.65.0'`; `connect-2.65.0.yaml` is the newest map. |
| A2 | The residual names exactly which rows are `unverified` and why | **PASS** | This pass took the map from 19 to **29 verified**. It added the now-verified tap to the two learn-progress rows (`opp-learn-progress-cta-bar`, `opp-cta-button`), which were already verified as screens. It also promoted 10 more rows seen in baked-lease dumps (`14a`–`15c`, each named in its `purpose`). The remaining unverified rows each say "NOT re-observed on 2.65.0" plus the 2.64.0 evidence they carry. They are the surfaces listed under § Open residuals. Doctor passes with an `info`, as designed. |
| A3 | `unresolved_selectors: []` | **PASS** | Doctor: all 58 referenced selectors resolve. `test/mcp/mobile/static-palette-health.test.ts` is green. |
| A4 | No stale MCP process | **WARN, unrelated to the pin** | Doctor `session_freshness`: running v0.13.2542, registry has v0.13.2543. A sibling PR (#3614) merged during this session. The pin, map and recipes this checklist exercises are the same in both versions. |
| A5 | The live MCP subprocess runs the merged version | **PASS** | The mobile MCP (launched from `/home/cu-dimagi/agents/ace`) acquired state `cc-2.65.0` with `selector_map_version: "2.65.0"`. Every recipe resolved against `connect-2.65.0.yaml`, and the screenshot provenance reads `ace_version 0.13.2542`, which already contains the 2.65.0 pin. |
| A6 | The device runs `2.65.0` | **PASS** | A lease has no `dumpsys`. The lease boot log reads `state=cc-2.65.0 commcare_version=2.65.0 … installing CommCare 2.65.0`. The app's nav-drawer footer reads **"v 2.65.0"** (pool frame `personal-id-start`, dump `15a-personalid-drawer-baked.xml`). |
| A7 | Every pin site agrees; no unclassified pin site | **PASS** | `npx vitest run test/lib/apk-pin-sites.test.ts`: green. |

## B. The device still works

| # | Assert | Status | Evidence |
|---|---|---|---|
| B1 | A cold boot reaches the precondition | **PASS** | `mobile_ensure_avd_running`: cold boot (`-wipe-data`) in 82 s, `heal.deviceUserState: ready` via lease bootstrap. Worker-1 registered, first screen settled. |
| B2 | The APK is the baked one; no download failure | **PASS** | The image carries `/opt/ace/apks/2.65.0/commcare.apk`, installed at boot (`launch_commcare_installed_s: 59.1`). No `APK_DOWNLOAD_FAILED`. |
| B3 | Registration completes | **PASS (fresh-machine branch)** | `mobile_register_test_user(slot: worker-2)` on the baked image returned `alreadyRegistered: false` and reached the jobs list. `04-personal-id.yaml` then walked the PersonalID recovery path end to end (phone → app lock → device PIN → name → backup code). The fresh-*account* branch (photo capture) is still not reachable with a `+7426` demo number that already has a server account (unchanged from 2.64.0). |
| B4 | Claim → Learn → Deliver on one journey | **PASS (Learn legs here; Deliver leg from today's Phase 6)** | This session, worker-2 on opp 2530 did claim (`01-claim-opp`), then the intro CTA's inline Learn download (`02-learn-install`), then the Learn home, then the **Learn-progress CTA** back into Learn (`12a` → `12b`). No module was completed, so no Learn completion was spent. The Deliver leg ran today on a cc-2.65.0 lease in bednet-check-2-visit/20261202-1251 Phase 6 (worker-1, Learn complete 02-Dec-2026 16:18 per Connect's workers table). It was not re-walked here. |
| B5 | Every static recipe `validated` + `resolved` + `ran-on-device`, or a named reason | **PASS (as named)** | All 27 resolve (A3). Ran on the baked device this session: `connect-login` (×2), `connect-claim-opp` (learn-progress branch), `baseline/00-connect-home`, `baseline/01-claim-opp` (×3), `baseline/02-learn-install` (×2), `baseline/04-personal-id` (with `clearState`), plus registration via `mobile_register_test_user`. The calibration report's Step 3 table covers `learn-launch`, `connect-resume-opp` and `deliver-launch` over the cc-2.64.0 image. Forms, quiz, case select, messaging and labs field-page recipes need a run opportunity or a labs page; none touches a removed id. |
| B6 | Version-upgrade prompt | **UNVERIFIABLE-POST-UPGRADE** | Same as 2.64.0: it needs version skew. The rows stay `unverified` as defence (calibration report § Step 2b). |

## C. The rest of ACE agrees with the new pin

| # | Assert | Status | Evidence |
|---|---|---|---|
| C1 | `npm test` green | see the ship PR | Run on the PR branch. On this runner, `test/mcp/mobile/maestro.test.ts › repairDriver` (2 tests) fails only because the runner has no `zip` binary for its fixture. That is environmental; CI's `clean-install` is the gate. |
| C2 | `npx tsc --noEmit` clean | see the ship PR | |
| C3 | The atlas for `2.65.0` exists | **PASS** | `docs/mobile-atlas/connect-2.65.0.md`, updated this pass: inline Learn download, learn-progress tap, baked-lease rows, residuals 2 and 3 closed. |
| C4 | `app-release-qa`'s CCZ min-version check changed disposition | **PASS (as designed)** | Unchanged since PR #3553: CCZs requiring ≤ 2.65.0 are `ok`. Anything requiring more is `warn` until a newer map exists. |
| C5 | Calibration residuals carried forward | **PASS** | `connect-2.65.0-2026-12-02.md` § Follow-up records residuals 2–4 closed and 1 open. The atlas § Residuals does the same. |
| C6 | Common screenshot pool for `2.65.0` exists; previously-live aliases live (or named) and distinct | **PASS** | `bin/ace-doctor`: `PASS common_screenshot_pool: pool for 2.65.0: 7/7 capturable aliases live and distinct`. `ACE/_common/connect-screenshots/2.65.0/` has `manifest.yaml` (Drive `1wbNJjxq-3DJqFTuVIjf-U2vJGc4ognit`) and `verdict.yaml` (`1vTlNpbSAxgh9j3ZR-eczEtyGUE2NnPc6`, `warn` for the same 8 placeholders as 2.64.0). There are 4 live and 3 composited frames. `classifyPoolDistinctness` passes. **Named reason:** `learn-install` was live on 2.64.0 and is composited on 2.65.0. 2.65.0 removed the full-screen download page, and the download now runs on the job intro, which shows the opportunity. |

## What 2.65.0 changed that this pass found

1. **No full-screen "Downloading Learn App" page.** The intro's CTA downloads
   Learn inline. The bar's subtitle runs "Starting Learn" → "Step N of M"
   (spinner in place of the button) → "Download complete, launching app…".
   Then comes the "Launching App" dialog, then the Learn home.
   `baseline/02-learn-install.yaml` now waits for `Step [0-9]+ of [0-9]+`.
2. **The baseline claim recipes were 2.64.0-only.** `btn_view_opportunity`
   and `btn_start` no longer exist. `baseline/01-claim-opp.yaml` now taps the
   card and waits for `connect_intro_cta_bar`. `02` taps `cta_button`. Both keep
   the 2.64.0 path behind `when:` guards. `01` takes `claim-opp` at top level,
   so the runner writes its UI dump, which the compositor needs.
3. **Lease prep for the pool capture.** A lease has no `adb shell`. So `pm
   clear` became `launchApp: clearState: true`. `pm enable
   com.google.android.gms` became CommCare's own "Enable Google Play services"
   dialog → ENABLE → Settings › Enable. The bootstrap had disabled GMS, and
   PersonalID refused to start until it was re-enabled.
4. **Compositor font without `adb pull`.** AOSP
   `platform/external/roboto-fonts` `android14-release` `Roboto-Regular.ttf`
   has the sha256 pinned from the 2.64.0 device pull (`9ca9debb…`), so it is
   the same file.

## Open residuals

1. **Learn assessment, result and Learn-complete certificate**
   (`learnCompleteView`, `learn_complete_cta_bar`): not walked here. Bednet
   Phase 6 walked them today, but no dumps from it are committed. Next
   calibration pass: harvest them from a fresh run's Phase 6.
2. **Deliver forms, case list, camera, geopoint, date picker, repeats**:
   carried from 2.64.0, `unverified`. No id was removed.
3. **Fresh-account PersonalID branch** (photo capture): needs a `+7426`
   number with no server account (unchanged since 2.64.0).
4. **2.65.0 `claim-opp` is shareable, but decks will not bind it yet.**
   `lib/training-deck-frames.ts` `PROGRAM_SPECIFIC_POOL_ALIASES` flags
   `claim-opp` for every APK version, because of 2.64.0's frame (ace#3236). It
   needs to become version-aware before 2.65.0 decks use the pool's
   `claim-opp`.
