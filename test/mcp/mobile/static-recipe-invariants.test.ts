import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parse as parseYaml } from 'yaml';
import { resolveSelectorsInYaml } from '../../../mcp/mobile/recipe-resolver.js';
import {
  lintRecipeText,
  PALETTE_INVOCATION_DISCRIMINATOR,
  PALETTE_REQUIRED_SCREENSHOT_ENV,
} from '../../../mcp/mobile/recipe-lint.js';

// Static-recipe content invariants. These guard against regressions in the
// hand-tuned palette recipes under `mcp/mobile/recipes/static/` — the kind
// of bugs that only surface live (silent off-screen tap targets, etc.) and
// are cheap to assert structurally here.

const STATIC_DIR = fileURLToPath(
  new URL('../../../mcp/mobile/recipes/static/', import.meta.url),
);

const SELECTORS_DIR = fileURLToPath(
  new URL('../../../mcp/mobile/selectors/', import.meta.url),
);

/** Escape a literal string for embedding in a RegExp source. */
function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function selectorMap(apk: string): {
  selectors: Record<string, { type: string; value: string; unverified?: boolean; purpose?: string }>;
} {
  return parseYaml(readFileSync(`${SELECTORS_DIR}connect-${apk}.yaml`, 'utf8')) as ReturnType<
    typeof selectorMap
  >;
}

// The RESOLVED menu-container matcher, read from the map rather than
// duplicated here — so an intentional widening of the anchor (a third
// display mode) updates these structural regexes in one place instead of
// silently failing five of them (dimagi-internal/ace#1127).
const MENU_ID_RE = escapeRe(selectorMap('2.63.0').selectors['learn-suite-menu'].value);

// Assert on the RESOLVED recipe (every `${SELECTOR:logical-name}` /
// `"${SELECTOR:logical-name}"` replaced with its concrete matcher) so
// these structural invariants test the EFFECTIVE recipe Maestro runs —
// robust to whether a selector is written as a raw resource-id literal
// or referenced via the selector map (jjackson/ace#650). Resolving here
// also implicitly asserts the recipe's placeholders all resolve.
function readRecipe(name: string): string {
  const raw = readFileSync(`${STATIC_DIR}${name}`, 'utf8');
  return resolveSelectorsInYaml(raw, '2.63.0').yaml;
}

describe('connect-claim-opp.yaml', () => {
  const yaml = readRecipe('connect-claim-opp.yaml');

  it('anchors every scrollUntilVisible on a button id below the run-id matcher (not just the title text)', () => {
    // Regression guard for the 2026-05-15 turmeric run halt: anchoring
    // scrollUntilVisible on the title text alone left the button
    // beneath the title clipped off-screen, so the subsequent
    // `tapOn(id:btn_view_opportunity, below:text:".*${OPP_RUN_ID}.*")`
    // matched a node that wasn't actually rendered. Driving the scroll by
    // the element we need to tap is the structural fix.
    //
    // The tile discriminator is now the run-id (#618): Phase 4
    // front-prefixes the opp name with the run-id, and the recipe matches
    // `text: ".*${OPP_RUN_ID}.*"` (a substring-regex on the line-1 token)
    // instead of the full `${OPP_NAME}` label.
    //
    // Both Resume and New-Opportunity branches each ship a
    // scrollUntilVisible — assert each one targets a button id and
    // is scoped to the target card via `below: text: ".*${OPP_RUN_ID}.*"`.
    // The unconditional title-scroll added before the branches uses
    // `text:` (no button id) — exclude it here; it has its own
    // dedicated regression test below.
    const scrollBlocks = [
      ...yaml.matchAll(
        /- scrollUntilVisible:\s*\n\s*element:\s*\n([\s\S]*?)\n\s*direction:/g,
      ),
    ];
    const buttonAnchoredScrolls = scrollBlocks
      .map((m) => m[1])
      .filter((clause) => /id: "org\.commcare\.dalvik:id\/btn_/.test(clause));
    expect(
      buttonAnchoredScrolls.length,
      'expected one button-anchored scrollUntilVisible per branch',
    ).toBeGreaterThanOrEqual(2);
    for (const elementClause of buttonAnchoredScrolls) {
      expect(elementClause).toMatch(
        /id: "org\.commcare\.dalvik:id\/(btn_resume|btn_view_opportunity)"/,
      );
      // Card-scoping must still pin to the run-id matcher so a stale
      // prior-run invite higher in the list isn't matched first.
      expect(elementClause).toContain('below:');
      expect(elementClause).toContain('text: ".*${OPP_RUN_ID}.*"');
    }
  });

  it('still scopes the final tapOn to the run-id-matched card', () => {
    // The `below: text: ".*${OPP_RUN_ID}.*"` scoping on the tapOn is the
    // original safeguard against tapping a stale prior-run invite, now
    // anchored on the run-id token (#618). Keep it.
    expect(yaml).toMatch(
      /- tapOn:\s*\n\s*id: "org\.commcare\.dalvik:id\/btn_view_opportunity"\s*\n\s*below:\s*\n\s*text: "\.\*\$\{OPP_RUN_ID\}\.\*"/,
    );
  });

  it('scrolls the target title into the viewport BEFORE the branch `when:` guards evaluate', () => {
    // Regression guard for the 2026-05-17 malaria-itn-fgd run halt
    // (run 20260515-1645 Phase 6 attempt 8): with 4+ prior-run invite
    // cards rendered ahead of the target tile, both Branch A
    // (`btn_resume` + `below: text: ".*${OPP_RUN_ID}.*"`) and Branch B
    // (`btn_view_opportunity` + `below: text: ".*${OPP_RUN_ID}.*"`)
    // `when:` guards evaluate to false because the title is below the
    // fold. The in-body `scrollUntilVisible` lives INSIDE each guard,
    // so it never fires — recipe halts without claiming. Fix:
    // unconditional `scrollUntilVisible` on `text: ".*${OPP_RUN_ID}.*"`
    // before either branch, restoring the visibility precondition
    // both guards depend on.
    const titleScrollIdx = yaml.search(
      /- scrollUntilVisible:\s*\n\s*element:\s*\n\s*text: "\.\*\$\{OPP_RUN_ID\}\.\*"\s*\n\s*direction: DOWN/,
    );
    expect(titleScrollIdx, 'expected an unconditional title scroll').toBeGreaterThan(-1);
    const branchAIdx = yaml.indexOf('# --- BRANCH A:');
    expect(branchAIdx, 'expected Branch A marker').toBeGreaterThan(-1);
    expect(
      titleScrollIdx,
      'title scroll must precede Branch A so its `when:` guard can resolve when the target is below the fold',
    ).toBeLessThan(branchAIdx);
  });

  it('centers the target card on the title scroll, so the branch buttons land in the viewport', () => {
    // `centerElement: true` (jjackson/ace#800) is the SOLE mechanism
    // putting the card's button in the rendered viewport before the
    // Branch A/B `when:` guards evaluate. Without it the title-scroll
    // leaves the matched card at the viewport BOTTOM, the button below
    // the title is clipped, both guards evaluate false, and the recipe
    // falls through to the #629 wedge detector on a healthy tile.
    // Probe-confirmed twice on bednet-spot-check/20260618-2112: the
    // below-scoped tapOn SKIPPED without centering and COMPLETED with it.
    //
    // This was asserted by NO test until 2026-07-29, which is how the
    // pre-branch button-scroll blocks (the older, redundant fix for the
    // same failure — see the sibling test below) survived long enough to
    // cause a regression of their own.
    const titleScroll = yaml.match(
      /- scrollUntilVisible:\s*\n\s*element:\s*\n\s*text: "\.\*\$\{OPP_RUN_ID\}\.\*"\s*\n([\s\S]*?)(?=\n- )/,
    );
    expect(titleScroll, 'expected the unconditional title scroll').not.toBeNull();
    expect(
      titleScroll![1],
      'title scroll must set centerElement: true — it is the only thing bringing the branch button into view',
    ).toMatch(/centerElement: true/);
  });

  it('lets nothing scroll the list between the title scroll and Branch A', () => {
    // Regression guard for bednet-spot-check/20260729-1239 Phase 6.
    //
    // Two "pre-branch button-scroll" runFlow blocks used to sit here —
    // the older fix for the below-fold catch-22 (malaria-itn-fgd
    // 20260515-1645), superseded by `centerElement: true` above. Their
    // `when:` guards were deliberately UNSCOPED (`visible: { id:
    // btn_resume }`, no `below:`), so on the steady-state accumulated
    // invite list the guard matched a STALE In-Progress tile's Resume
    // button, entered the body, and the below-scoped `optional: true`
    // scroll — hunting a btn_resume below a title that is a NEW
    // opportunity, where none exists — ran its full 40s budget
    // scrolling to the list BOTTOM.
    //
    // The trap: an `optional: true` scrollUntilVisible that never finds
    // its target does NOT no-op. It still scrolls, and that side effect
    // destroyed the centered viewport the title-scroll had just
    // established — so both Branch A/B guards evaluated false and the
    // recipe wedged on a claimable tile.
    //
    // The old test asserted only the BODY scoping of those blocks and
    // never constrained their GUARD scoping; the defect lived exactly in
    // that gap. So assert the postcondition instead of an
    // implementation.
    //
    // RESTATED 2026-08-20 (ace#1289, second clause). The original form of
    // this test said "nothing may follow the FIRST title-scroll". That
    // over-constrained: the fallback re-hunt added for #1289 legitimately
    // scrolls after the primary scroll, and then re-establishes the
    // centering itself. What #800 actually requires is weaker and exact:
    //
    //   (a) the LAST viewport-moving step before Branch A is a centered
    //       DOWN hunt for the run-id — so the card (title + button) is in
    //       the viewport when the `below:`-scoped guards evaluate; and
    //   (b) every runFlow that sits before Branch A scopes its `when:`
    //       guard to `${OPP_RUN_ID}` — which is the property the
    //       2026-07-29 wedge blocks lacked (their guards were UNSCOPED, so
    //       a stale In-Progress tile's btn_resume entered the body).
    //
    // Both halves of the original defect still fail here.
    const branchAIdx = yaml.indexOf('# --- BRANCH A:');
    expect(branchAIdx, 'expected Branch A marker').toBeGreaterThan(-1);

    // Strip comments — the rationale prose legitimately names these steps.
    const preBranch = yaml
      .slice(0, branchAIdx)
      .split('\n')
      .filter((line) => !line.trimStart().startsWith('#'))
      .join('\n');

    // (a) The last scroll before the guards must be the centered run-id hunt.
    const lastScrollIdx = preBranch.lastIndexOf('scrollUntilVisible:');
    expect(lastScrollIdx, 'expected a tile scroll before Branch A').toBeGreaterThan(-1);
    const lastScroll = preBranch.slice(lastScrollIdx);
    expect(
      lastScroll,
      'the last scroll before the branch guards must hunt the run-id tile',
    ).toMatch(/text: "\.\*\$\{OPP_RUN_ID\}\.\*"/);
    expect(
      lastScroll,
      'the last scroll before the branch guards must center the card (#800) — ' +
        'without it btn_view_opportunity/btn_resume is clipped and both guards evaluate false',
    ).toMatch(/centerElement: true/);
    expect(
      lastScroll,
      'the last scroll before the branch guards must run DOWN onto the tile',
    ).toMatch(/direction: DOWN/);

    const after = preBranch.slice(lastScrollIdx + 'scrollUntilVisible:'.length);
    expect(
      after,
      'nothing may move the list after the centered run-id scroll — it destroys the centering',
    ).not.toMatch(/(scrollUntilVisible|swipe|scroll):/);

    // (b) Every guard in the TILE-DISCOVERY region — i.e. from the first
    //     run-id scroll to Branch A — must be scoped to THIS run's tile.
    //     (Earlier runFlows in this recipe handle app first-start and are
    //     legitimately unscoped; they run before any tile exists.)
    const firstTileScrollIdx = preBranch.search(
      /-\s*scrollUntilVisible:\s*\n\s*element:\s*\n\s*text: "\.\*\$\{OPP_RUN_ID\}\.\*"/,
    );
    expect(firstTileScrollIdx, 'expected a run-id tile scroll').toBeGreaterThan(-1);
    const guards = preBranch.slice(firstTileScrollIdx).split(/-\s*runFlow:/).slice(1);
    for (const [i, chunk] of guards.entries()) {
      const when = chunk.split(/commands:/)[0];
      expect(
        when,
        `pre-branch runFlow ${i}: its \`when:\` guard must reference \${OPP_RUN_ID} — ` +
          'an unscoped guard matches a STALE tile and wedges a claimable opp (2026-07-29)',
      ).toMatch(/\$\{OPP_RUN_ID\}/);
    }
  });

  it('branches on btn_resume vs btn_view_opportunity, both card-scoped', () => {
    // Regression guard for the 2026-05-15 turmeric run wrong-opp claim:
    // when the target opp tile lives in the "In Progress" section it
    // shows `btn_resume` instead of `btn_view_opportunity`. The earlier
    // recipe assumed always-`btn_view_opportunity` and the `below:`
    // anchor matched the next downstream "New Opportunities" card,
    // silently claiming the wrong opp. Both branches must exist and
    // both must be scoped by `below: text: ".*${OPP_RUN_ID}.*"` so the
    // runtime visibility probe acts on the target card, not a sibling.
    expect(yaml).toMatch(
      /when:\s*\n\s*visible:\s*\n\s*id: "org\.commcare\.dalvik:id\/btn_resume"\s*\n\s*below:\s*\n\s*text: "\.\*\$\{OPP_RUN_ID\}\.\*"/,
    );
    expect(yaml).toMatch(
      /when:\s*\n\s*visible:\s*\n\s*id: "org\.commcare\.dalvik:id\/btn_view_opportunity"\s*\n\s*below:\s*\n\s*text: "\.\*\$\{OPP_RUN_ID\}\.\*"/,
    );
  });

  it('resume branch handles both connect_learning_button and btn_start surfaces', () => {
    // After tapping Resume on a Connect-data-wiped device the user lands on
    // an opp-detail "Job Card" with `connect_learning_button`
    // ("DOWNLOAD LEARN APP"); on other Connect states the same Resume
    // tap can land on the New-Opportunity-style detail with `btn_start`.
    // The Resume branch must probe both before falling through to the
    // shared `nsv_home_screen` wait.
    expect(yaml).toContain('org.commcare.dalvik:id/connect_learning_button');
    expect(yaml).toContain('org.commcare.dalvik:id/btn_start');
  });

  // ------------------------------------------------------------------
  // ace#2424 — the mechanism behind the closed ace#629.
  //
  // `btn_start` is NOT inert. It claims the opportunity server-side (read
  // back in the same dispatch: `connect_list_flw_invites` -> claimed:
  // true, status 'accepted'; `connect_preflight_learn_app_user` -> ok:
  // true) and hands back to an opp-detail Job Card carrying a SECOND gate:
  // `connect_learning_button` labelled "DOWNLOAD LEARN APP" at Learn
  // Progress 0%. Nothing tapped it, so the post-Start path burned its 180s
  // and emitted `claim-START-HANDOFF-WEDGED-issue629` on a healthy opp.
  //
  // `deliver-launch.yaml` has a download-gate branch; the Learn side had
  // none, and `learn-launch.yaml` cannot cover it (its header declares the
  // pre-state as "the Learn CCZ download completed").
  //
  // Live-verified on poverty-graduation/20260915-1518, APK 2.64.0: an
  // isolated assertVisible -> tapOn -> extendedWaitUntil(nsv_home_screen)
  // probe returned `status: pass`, Learn home in ~23s.
  it('taps the opp-detail DOWNLOAD LEARN APP gate on the POST-START path, not only on resume', () => {
    // The resume branch's tap has always existed (see the test above), so
    // asserting the id is present is vacuous. What matters is that the
    // gate is also handled AFTER btn_start — i.e. inside the branch that
    // runs when the Deliver download gate is NOT what rendered.
    const postStart = yaml.slice(yaml.indexOf('BRANCH B'));
    expect(
      postStart,
      'the post-Start path must tap connect_learning_button, not just wait 180s past it',
    ).toMatch(
      /- tapOn:\s*\n\s*id: "org\.commcare\.dalvik:id\/connect_learning_button"/,
    );
    // Guarded, so it is inert when the gate is absent — this must never
    // become an unconditional tap on the healthy download path.
    expect(postStart).toMatch(
      /when:\s*\n\s*visible:\s*\n\s*id: "org\.commcare\.dalvik:id\/connect_learning_button"/,
    );
    // And the diagnostic frame has to be distinct from the resume one, so
    // an artifact names which surface it came from.
    expect(postStart).toContain('claim-opp-detail-download-learn-gate');
  });

  it('never reaches the #629 verdict without having tried the download gate', () => {
    // A `claim-START-HANDOFF-WEDGED-issue629` frame is a claim about
    // btn_start. It may only be minted once the second gate has been
    // tapped and STILL produced no Learn home — otherwise the artifact
    // names a wedge that did not happen (ace#2424).
    const wedgeAt = yaml.indexOf('takeScreenshot: "claim-START-HANDOFF-WEDGED-issue629"');
    expect(wedgeAt).toBeGreaterThan(-1);
    const lateGateAt = yaml.indexOf(
      'takeScreenshot: "claim-opp-detail-download-learn-gate-late"',
    );
    expect(
      lateGateAt,
      'the wedge detector must probe the DOWNLOAD LEARN APP gate before classifying',
    ).toBeGreaterThan(-1);
    expect(lateGateAt).toBeLessThan(wedgeAt);
    // ...and the classification is wrapped in a `notVisible: nsv_home_screen`
    // guard, so a run the late gate RECOVERED does not mint the frame at all.
    const between = yaml.slice(lateGateAt, wedgeAt);
    expect(between).toMatch(
      /when:\s*\n\s*notVisible:\s*\n\s*id: "org\.commcare\.dalvik:id\/nsv_home_screen"/,
    );
  });

  it('first-start recovery uses the on-screen button, never a closed drawer item', () => {
    // ace#2424 defect 2: branch (a) tapped `text: "Opportunities"` with no
    // drawer-open step. On a cold `screen_first_start_main` the drawer is
    // CLOSED, so that element is not in the hierarchy and the tap dies
    // `Element not found: Text matching regex: Opportunities` — the FAILURE
    // dump held only str_setup_message, connect_login_button
    // ("GO TO CONNECT MENU"), "Scan Application Barcode" and "Enter Code".
    // `connect-login.yaml` branch (a) taps connect_login_button on this same
    // surface and is live-verified on 2.64.0.
    const branchAAt = yaml.indexOf('# Branch (a)');
    const afterBranchAAt = yaml.indexOf('# Either branch lands us on the jobs list');
    expect(branchAAt).toBeGreaterThan(-1);
    expect(afterBranchAAt).toBeGreaterThan(branchAAt);
    const firstStart = yaml.slice(branchAAt, afterBranchAAt);
    expect(firstStart).not.toMatch(/- tapOn:\s*\n\s*text: "Opportunities"/);
    expect(firstStart).toMatch(
      /- tapOn:\s*\n\s*id: "org\.commcare\.dalvik:id\/connect_login_button"/,
    );
    // The OS unlock prompt still has to be handled after it.
    expect(firstStart).toContain('com.android.systemui:id/lockPassword');
  });

  it('both branches converge on the Learn-app nsv_home_screen wait', () => {
    // The handoff selector for `learn-launch.yaml` is the Learn-app
    // StandardHomeActivity ScrollView. Whichever branch ran, the
    // recipe must end on this wait.
    expect(yaml).toMatch(
      /- extendedWaitUntil:\s*\n\s*visible:\s*\n\s*id: "org\.commcare\.dalvik:id\/nsv_home_screen"/,
    );
  });

  it('nsv_home_screen wait timeout is generous enough for CommCare Learn first-boot', () => {
    // Regression guard for the 2026-05-17 malaria-itn-fgd run halt
    // (run 20260515-1645 Phase 6 attempt 9): after the btn_start tap,
    // CommCare fires POST /users/start_learn_app/, downloads the
    // 14-step Learn CCZ, installs modules, and runs the initial sync
    // before StandardHomeActivity renders nsv_home_screen. The full
    // first-boot window can run past 60s on a fresh cold-booted AVD,
    // so the wait must be ≥120s. Earlier 60s value expired with the
    // recipe still on opp-detail, halting the run.
    const match = yaml.match(
      /- extendedWaitUntil:\s*\n\s*visible:\s*\n\s*id: "org\.commcare\.dalvik:id\/nsv_home_screen"\s*\n\s*timeout:\s*(\d+)/,
    );
    expect(match, 'expected an extendedWaitUntil on nsv_home_screen with an explicit timeout').not.toBeNull();
    const timeoutMs = Number(match![1]);
    expect(
      timeoutMs,
      'nsv_home_screen wait must be ≥120s to cover CommCare Learn first-boot (CCZ download + module install + initial sync)',
    ).toBeGreaterThanOrEqual(120000);
  });
});

describe('learn-tap-module.yaml', () => {
  const yaml = readRecipe('learn-tap-module.yaml');

  it('does NOT assume CommCare auto-skip into the only form — branches on nav_btn_next visibility', () => {
    // Regression guard for the 2026-05-15 turmeric run halt on Module 4
    // ("Form Walkthrough — Vendor & Product"): when a module's name
    // equals its single form's display name, CommCare suppresses the
    // auto-skip-into-only-form behavior and the device sits on the
    // intermediate one-row `screen_suite_menu_list`. The pre-fix
    // recipe taps the suite-root row and immediately handed off to
    // `form-advance.yaml`'s `tapOn nav_btn_next` — which halts
    // because the form hasn't been entered yet.
    //
    // The structural fix is a `runFlow when:` branch that probes for
    // `screen_suite_menu_list` still visible AND `nav_btn_next` NOT
    // visible (the same-name intermediate-list state), then taps the
    // only row to enter the form.
    expect(yaml).toMatch(/- runFlow:\s*\n\s*when:/);
    expect(yaml).toMatch(
      new RegExp(
        `when:\\s*\\n\\s*visible:\\s*\\n\\s*id: "${MENU_ID_RE}"\\s*\\n\\s*notVisible:\\s*\\n\\s*id: "org\\.commcare\\.dalvik:id/nav_btn_next"`,
      ),
    );
  });

  it('Branch B converges on nav_btn_next visible (form entered)', () => {
    // After tapping the intermediate-list row, the recipe must assert
    // that `nav_btn_next` becomes visible — so any further halt is
    // fast and named at the precondition rather than deep inside
    // form-advance.yaml.
    expect(yaml).toMatch(
      /extendedWaitUntil:\s*\n\s*visible:\s*\n\s*id: "org\.commcare\.dalvik:id\/nav_btn_next"/,
    );
  });

  it('Branch B TAP is body-scoped to MODULE_NAME (not the bare toolbar-colliding text match)', () => {
    // Regression guard for jjackson/ace#590 (malaria-rdt/20260531-0739
    // Phase 6 halt on Module 1 "Program Orientation"). Branch B's
    // *when:* guard was already body-scoped, but its *tap* still used
    // the bare `${SELECTOR:learn-suite-row-by-name}` (a `text:
    // ${MODULE_NAME}` matcher). On the intermediate form-list screen the
    // TOOLBAR TITLE also reads ${MODULE_NAME}, so the bare matcher
    // resolved to the non-tappable toolbar title, the form row was never
    // opened, and the nav_btn_next assert expired.
    //
    // The fix mirrors Branch C: Branch B's tap must be scoped to the
    // menu-list body via `below: id: screen_suite_menu_list` so it lands
    // on the (tappable) form row, not the (non-tappable) toolbar title.
    // FORM_NAME identifies Branch C's tap; MODULE_NAME identifies
    // Branch B's — this regex matches only Branch B.
    expect(
      yaml,
      'expected Branch B to tapOn text:${MODULE_NAME} scoped to the menu body (below: the menu container)',
    ).toMatch(
      new RegExp(
        `- tapOn:\\s*\\n\\s*text: "\\$\\{MODULE_NAME\\}"\\s*\\n\\s*below:\\s*\\n\\s*id: "${MENU_ID_RE}"`,
      ),
    );
  });

  it('opens the form via FORM_NAME when form-name != module-name (Branch C — name-mismatch case)', () => {
    // Regression guard for the malaria-itn-app/20260528-1607 Phase 6
    // halt. The ITN Learn app uses distinct, descriptive per-form names
    // (module "Visit Purpose & Ethics" → form "Purpose, Consent &
    // Do-No-Harm" — good authoring practice). When module-name !=
    // form-name, CommCare does NOT auto-skip into the single form: the
    // device sits on an intermediate one-row form-list whose only row is
    // the FORM name. The pre-fix recipe handled ONLY the same-name case
    // (Branch B taps by ${MODULE_NAME}); for the name-mismatch case it
    // skipped, leaving the form unopened. The generated journey then
    // tapped a form-internal option, found no target on the menu-list
    // screen, and hard-failed with selector-not-found.
    //
    // Structural fix (Branch C): when ${FORM_NAME} is supplied and a row
    // matching it is rendered in the menu-list body (scoped via
    // `below: id: screen_suite_menu_list` so the toolbar title — which
    // still reads ${MODULE_NAME} — is excluded), tap that form row to
    // open the form, then assert nav_btn_next visible. A SINGLE
    // learn-tap-module call (MODULE_NAME + FORM_NAME) now opens the form
    // in BOTH the same-name and name-mismatch cases.
    //
    // This assertion FAILS on the pre-fix recipe (which had no
    // ${FORM_NAME} matcher anywhere) and PASSES on the fixed one.
    expect(
      yaml,
      'expected a Branch C guard matching text:${FORM_NAME} scoped to the menu body',
    ).toMatch(
      new RegExp(
        `visible:\\s*\\n\\s*text: "\\$\\{FORM_NAME\\}"\\s*\\n\\s*below:\\s*\\n\\s*id: "${MENU_ID_RE}"`,
      ),
    );
    // And the body must TAP that form row (scoped the same way) to open
    // the form — not merely probe for it.
    expect(
      yaml,
      'expected Branch C to tapOn the ${FORM_NAME} form row scoped to the menu body',
    ).toMatch(
      new RegExp(
        `- tapOn:\\s*\\n\\s*text: "\\$\\{FORM_NAME\\}"\\s*\\n\\s*below:\\s*\\n\\s*id: "${MENU_ID_RE}"`,
      ),
    );
  });

  it('documents FORM_NAME as an optional parameter so callers know to pass it in a single call', () => {
    // The class-level fix only works if recipe authors (and the
    // app-test-cases generator) know to pass FORM_NAME alongside
    // MODULE_NAME in a single learn-tap-module invocation. The header
    // comment is the contract surface; assert it names FORM_NAME so the
    // parameter can't silently disappear from the documented interface.
    expect(yaml).toMatch(/\$\{FORM_NAME\}/);
    expect(yaml.toLowerCase()).toContain('optional');
  });

  it('Branch B only fires when the form row text matches MODULE_NAME (same-name case)', () => {
    // Regression guard for the 2026-05-19 malaria-itn-fgd run halt
    // (run 20260515-1645 Phase 6 attempt 12) on J1 module
    // "Briefing Acknowledgement" → form "Acknowledge Readiness":
    // Branch B's pre-fix `when:` clause only required the
    // intermediate form-list to be visible + nav_btn_next NOT visible,
    // so it fired regardless of whether the form's display name
    // matched the module name. On the form-list screen the toolbar
    // still reads ${MODULE_NAME}, so the inner re-tap of
    // `learn-suite-row-by-name` (text-anchored on ${MODULE_NAME})
    // landed on the non-tappable toolbar TextView; the subsequent
    // extendedWaitUntil on nav_btn_next then expired against the
    // unchanged form-list.
    //
    // Structural fix: Branch B's effective trigger must additionally
    // require a `${MODULE_NAME}`-matching node SCOPED to the menu-list
    // body (via `below: id: <the menu container>`). When form-name
    // != module-name, no such body node exists, so Branch B skips and
    // the caller's next learn-tap-module invocation (with FORM_NAME)
    // drills the form row by its own label.
    //
    // Expressed as a nested runFlow because Maestro `when:` clauses
    // accept ONE `visible:` element selector — combining two visible-
    // predicate semantics (outer: list-id visible; inner: text-in-
    // body visible) requires a nested flow.
    expect(yaml).toMatch(
      new RegExp(
        `visible:\\s*\\n\\s*text: "\\$\\{MODULE_NAME\\}"\\s*\\n\\s*below:\\s*\\n\\s*id: "${MENU_ID_RE}"`,
      ),
    );
  });
});

describe('connect-resume-opp.yaml', () => {
  const yaml = readRecipe('connect-resume-opp.yaml');

  /**
   * The ace#2101 result-branch block: the top-level `runFlow` whose guard is
   * `when: visible: id: <connect_fragment_jobs_list>` — i.e. "the CTA tap did
   * not leave the jobs list". Sliced to the next top-level step so the
   * assertions above test the block, not the rest of the file.
   * Returns '' when no such block exists (the pre-#2101 state).
   */
  function reattemptBlock(): string {
    const lines = yaml.split('\n');
    for (let i = 0; i < lines.length; i++) {
      if (!/^- runFlow:$/.test(lines[i])) continue;
      const guard = lines.slice(i + 1, i + 5).join('\n').replace(/\s+/g, ' ');
      if (!guard.includes('when: visible: id: "org.commcare.dalvik:id/connect_fragment_jobs_list"')) {
        continue;
      }
      let j = i + 1;
      while (j < lines.length && !/^[-A-Za-z]/.test(lines[j])) j++;
      return lines.slice(i, j).join('\n');
    }
    return '';
  }

  it('scopes the CTA tap to the target card (childOf containsChild), not the leaky below:text pattern', () => {
    // Regression guard for jjackson/ace#591 (malaria-rdt/20260531-0739):
    // the prior recipe tapped `id: btn_resume, below: text: ${OPP_NAME}`,
    // which matches the FIRST btn_resume in DOCUMENT ORDER below the title
    // and leaked into a LATER tile's button — resuming the WRONG opp when
    // the target was Learn-complete (its own CTA is "Proceed", not
    // "Resume"). Live-confirmed fix (ACE_Pixel_API_34, 2.63.0): each tile
    // is a rootCardView whose inner ViewGroup holds tvTitle + the CTA as
    // sibling direct children, so `childOf: { containsChild: { text:
    // ".*${OPP_RUN_ID}.*" } }` pins the tap to the target card. The
    // card-identity anchor is the run-id token (#618), not the full
    // ${OPP_NAME} label.
    expect(
      yaml,
      'expected card-scoped CTA tap via childOf/containsChild on the run-id matcher',
    ).toMatch(
      /childOf:\s*\n\s*containsChild:\s*\n\s*text:\s*"\.\*\$\{OPP_RUN_ID\}\.\*"/,
    );
    // The old leaky tap (btn_resume directly below the title text) must be gone.
    expect(
      yaml,
      'the leaky `id: btn_resume / below: text: ".*${OPP_RUN_ID}.*"` tap must not return',
    ).not.toMatch(
      /id: "org\.commcare\.dalvik:id\/btn_resume"\s*\n\s*below:\s*\n\s*text:\s*"\.\*\$\{OPP_RUN_ID\}\.\*"/,
    );
  });

  it('Branch B (Learn-complete) guards POSITIVELY on the Proceed CTA, not on btn_resume absence', () => {
    // Caught live 2026-05-31: a `notVisible btn_resume` guard for the
    // Proceed branch becomes TRUE after Branch A taps Resume and navigates
    // away, wrongly firing Branch B (which then fails to find "Proceed").
    // The two CTA branches must use mutually-exclusive POSITIVE guards
    // (only one CTA label is present per card), so neither re-fires after
    // a tap navigates off the jobs list.
    expect(
      yaml,
      'expected a positive `visible: text: "Proceed"` guard for the Learn-complete branch',
    ).toMatch(
      /when:\s*\n\s*visible:\s*\n\s*text: "Proceed"/,
    );
    expect(
      yaml,
      'the Proceed branch must NOT guard on `notVisible btn_resume` (fires post-navigation)',
    ).not.toMatch(
      /when:\s*\n\s*notVisible:\s*\n\s*id: "org\.commcare\.dalvik:id\/btn_resume"/,
    );
  });

  // Regression guard for dimagi-internal/ace#1848. The guarded back-nav budget
  // was 3, calibrated against POST-LEARN landings only (Learn suite = 2 backs,
  // Learn home = 1). A DELIVER-SIDE re-entry — a retry of the Deliver leg, or
  // any resumed run where the device is already inside the Deliver app — is
  // deeper: measured on spark-facilitator/20260828-0703 (APK 2.63.2), three
  // guarded backs left the device on the Deliver app's own module grid
  // (`grid_menu_grid`), and two FURTHER backs reached the jobs list. The
  // recipe then failed at its very first assert.
  //
  // The count and the guard are asserted together on purpose: the count is
  // only safe BECAUSE every back is wrapped in `notVisible: home-jobs-list`,
  // which self-terminates the sequence the instant the jobs list appears and
  // means the recipe never presses back FROM the jobs list (the one surface
  // where back exits CommCare to the launcher, per #1032). An UNGUARDED back
  // is the real regression — it would make the extra depth overshoot.
  it('walks back 5 guarded levels, deep enough for a Deliver-side re-entry (ace#1848)', () => {
    const backFlows = collectGuardedBackFlows(parseSteps(yaml));
    expect(
      backFlows.length,
      'connect-resume-opp.yaml must carry exactly 5 guarded `pressKey: back` steps — ' +
        'the deepest measured landing (Deliver app home / module grid) needs 5, ' +
        'while Learn home (1) and Learn suite (2) self-terminate early (ace#1848).',
    ).toBe(5);
  });

  it('guards every back on notVisible home-jobs-list, so the extra depth cannot overshoot', () => {
    const backFlows = collectGuardedBackFlows(parseSteps(yaml));
    const unguarded = backFlows.filter((f) => !f.guardedOnJobsList);
    expect(
      unguarded.length,
      'every `pressKey: back` in connect-resume-opp.yaml must sit inside a runFlow ' +
        'guarded on `when: notVisible: id: <home-jobs-list>` — the guard is what makes ' +
        'the 5-back floor safe (an unguarded back would pop past the jobs list and ' +
        'exit CommCare to the launcher, #1032).',
    ).toBe(0);
    // Non-vacuity: the collector must actually be finding backs to guard.
    expect(backFlows.length).toBeGreaterThan(0);
  });

  // --- ace#2101: branch on the RESULT, not on the rendered CTA label -------
  //
  // bednet-check-2-visit/20260902-1555. Connect had recorded Learn 100%
  // complete and the Deliver leg was dispatched straight after; the target
  // card had NOT re-rendered (`journey-deliver-FAILURE.xml`: `btn_resume`
  // "Resume", `tv_progress_percent` "83 %"). Branch A's positive guard was
  // therefore true, Branch B was SKIPPED, and the terminal assert failed after
  // 10s. Every /ace:run dispatches Deliver directly after Learn, so this is on
  // the critical path of every Phase 6.
  //
  // The filed diagnosis — "that button does nothing in that state" — does not
  // survive the issue's OWN evidence: a raw `adb shell input tap 204 801` at
  // the same `btn_resume` bounds navigated immediately to
  // `connect_learning_certificate_container` / "Completed on: Sep 7, 2026",
  // which is this recipe's declared post-state. Resume WORKS on a
  // Learn-complete card; what failed is that Maestro's tap did not take.
  //
  // So the fix is not "poll for Proceed before branching" (the card never
  // reached Proceed in that run, so the poll would have timed out, and it
  // would make Branch A unreachable on cards where it demonstrably works). It
  // is CLAUDE.md's standing rule for an external state transition: attempt it,
  // then branch on the CALL RESULT rather than on a flag you read. The
  // rendered CTA label is exactly such a flag.

  it('settles the list before the CTA guards read it', () => {
    // The tile scroll is a smooth `centerElement: true` fling. Before #2101
    // nothing between it and the tap waited for it to stop — only
    // `assertVisible` and `takeScreenshot`, which the splitter itself treats
    // as SCREEN-NEUTRAL. That is also what defeats `retryTapIfNoChange`: a
    // settling RecyclerView changes the hierarchy for reasons unrelated to the
    // tap, so Maestro concludes the tap landed.
    const lastScroll = yaml.lastIndexOf('- scrollUntilVisible:');
    const tileShot = yaml.indexOf('takeScreenshot: "connect-resume-opp-tile"');
    expect(lastScroll, 'expected a tile scroll').toBeGreaterThan(-1);
    expect(tileShot, 'expected the tile screenshot').toBeGreaterThan(lastScroll);
    expect(
      yaml.slice(lastScroll, tileShot),
      'a `waitForAnimationToEnd` must sit between the last list scroll and the CTA ' +
        'branches — the guards and the tap must not read a still-moving RecyclerView ' +
        '(ace#2101)',
    ).toMatch(/- waitForAnimationToEnd:\s*\n\s*timeout: \d+/);
  });

  it('re-attempts the CTA when the tap did not leave the jobs list (branch on result)', () => {
    // "Still on the jobs list" IS the call result: the transition did not
    // happen, whatever the card's label said. Robust to either reading of the
    // failure — tap-missed (the second tap lands, as the adb tap shows) or
    // stale-card (Proceed fires if the card refreshed; Resume if it did not,
    // and Resume navigates).
    const reattempt = reattemptBlock();
    expect(
      reattempt,
      'expected a runFlow guarded on `visible: <jobs-list>` that re-attempts the CTA',
    ).not.toBe('');
    expect(
      reattempt,
      'the re-attempt must cover BOTH CTA labels — the card may have refreshed to ' +
        '"Proceed" in the meantime, or may still render "Resume"',
    ).toMatch(/btn_resume/);
    expect(reattempt).toMatch(/text: "Proceed"/);
  });

  it('keeps the re-attempt card-scoped, so it cannot resume the wrong opp (#591)', () => {
    // The #591 leak was an unscoped `below:`-anchored tap reaching a LATER
    // tile's Resume button. Every CTA tap in this file — the original two and
    // the two added by #2101 — must stay pinned to the run-id card.
    const taps = [...yaml.matchAll(/- tapOn:\n((?:\s{8,}.*\n)+)/g)].map((m) => m[1]);
    const ctaTaps = taps.filter((t) => /btn_resume|text: "Proceed"/.test(t));
    expect(ctaTaps.length, 'expected 4 CTA taps after ace#2101 (2 original + 2 re-attempt)').toBe(4);
    for (const t of ctaTaps) {
      expect(
        t,
        'every CTA tap must carry `childOf: containsChild: text: ".*${OPP_RUN_ID}.*"`',
      ).toMatch(/childOf:\s*\n\s*containsChild:\s*\n\s*text: "\.\*\$\{OPP_RUN_ID\}\.\*"/);
    }
  });

  it('never scrolls inside the re-attempt — a missed scroll destroys the centered viewport', () => {
    // connect-claim-opp.yaml's #1289/#800 note is the reproducer: an
    // `optional: true` scrollUntilVisible that misses does NOT no-op, it runs
    // its full budget to the list bottom. Doing that here would un-centre the
    // card the `childOf containsChild` guards depend on and turn a recoverable
    // miss into a guaranteed failure.
    const reattempt = reattemptBlock();
    expect(reattempt, 'precondition: the re-attempt block exists').not.toBe('');
    expect(
      reattempt,
      'the re-attempt must not move the list — wait, do not scroll (ace#2101)',
    ).not.toMatch(/scrollUntilVisible/);
  });

  it('puts the re-attempt BEFORE the loud terminal assert, and does not soften it', () => {
    // The re-attempt buys exactly one more transition. #591's fail-loud
    // contract is unchanged: if we are still on the jobs list after it, halt.
    const reattemptStart = yaml.indexOf('- runFlow:', yaml.indexOf('text: "Proceed"'));
    const terminal = yaml.lastIndexOf('- extendedWaitUntil:');
    expect(reattemptStart).toBeGreaterThan(-1);
    expect(
      terminal,
      'the terminal notVisible assert must come AFTER the re-attempt',
    ).toBeGreaterThan(reattemptStart);
    expect(
      yaml.slice(terminal),
      'the terminal assert must still be a hard `extendedWaitUntil notVisible` on the ' +
        'jobs list — the re-attempt must not have made it optional',
    ).not.toMatch(/optional: true/);
  });

  it('fails loud if the CTA tap did not leave the jobs list (no silent wrong-opp resume)', () => {
    // #591: a correct CTA tap navigates off connect_fragment_jobs_list.
    // The recipe must assert we left the list so a no-op / wrong-surface
    // tap halts with a named failure instead of silently proceeding into
    // the wrong opp's app.
    expect(
      yaml,
      'expected a fail-loud notVisible assertion on connect_fragment_jobs_list after the CTA tap',
    ).toMatch(
      /notVisible:\s*\n\s*id: "org\.commcare\.dalvik:id\/connect_fragment_jobs_list"/,
    );
  });
});

describe('deliver-sync.yaml', () => {
  const yaml = readRecipe('deliver-sync.yaml');

  // Regression guard for dimagi-internal/ace#1066. `form-submit.yaml`
  // finalizes a plain Deliver form via its `nav_btn_next` auto-finalize
  // branch, which writes to the LOCAL OUTBOX and asserts nothing about the
  // server; only its score-gated branch (`form-nav-finish`, the Learn quiz)
  // asserts ".*form.*sent to server.*". So a Deliver leg that ends at
  // form-submit proves only "the form walked and finalized locally" — an
  // opportunity whose Deliver->Connect path was completely broken would
  // still pass. Observed live on bednet-spot-check/20260729-1239.

  // Regression guard for dimagi-internal/ace#1494. The back-walk climbs from
  // wherever form-submit left the device to StandardHomeActivity, where the
  // "Sync with Server" tile lives. A CASE-BOUND Deliver form sits one level
  // DEEPER than the shallow path: deliver-form-walk.yaml composes
  // deliver-case-select.yaml between the module row and the form row, whose
  // live-observed order is
  //   module row -> CASE LIST -> case detail -> CONTINUE -> FORM LIST -> form
  // (2.63.2, ace#1138). With only two backs the assert below fired on the
  // module grid, so the Deliver leg could never return `pass` on a multi-stage
  // opp — a blocks-e2e defect that looked like a flaky sync.
  //
  // Every back is guarded on `notVisible` the home tile, so over-provisioning
  // is a provable no-op on the shallow path: this count is a floor, not an
  // exact figure, and raising it cannot regress the shallow leg.
  it('walks back deep enough for a case-bound Deliver form (>= 4 guarded backs)', () => {
    const beforeAssert = yaml.slice(0, yaml.indexOf('assertVisible'));
    const guarded = [...beforeAssert.matchAll(/notVisible:/g)].length;
    expect(
      guarded,
      'deliver-sync.yaml must guard-walk back at least 4 levels before asserting the ' +
        'home sync tile — a case-bound Deliver form adds a case list + case detail ' +
        'above the form list (ace#1494).',
    ).toBeGreaterThanOrEqual(4);
  });

  it('makes every back conditional, so the extra depth is a no-op when already home', () => {
    // If a `back` were unguarded, over-provisioning the count would pop past
    // the home surface and break the shallow leg. The guard is what makes the
    // floor above safe.
    const backs = [...yaml.matchAll(/^\s*- back\s*$/gm)].length;
    const guards = [...yaml.matchAll(/notVisible:/g)].length;
    expect(backs).toBeGreaterThan(0);
    expect(guards, 'every `back` in deliver-sync must sit inside a guarded runFlow').toBeGreaterThanOrEqual(backs);
  });

  it('asserts the SERVER-DERIVED visit counter, not just the sync banner', () => {
    // The banner only says the sync call returned — it returns even with an
    // empty outbox (observed live: "Sync Successful" alongside the toast
    // "No forms sent to server!"). `Daily Visits` is 0/N until a visit
    // actually reaches Connect, so it is the only assertion here that can
    // fail the reported scenario.
    expect(yaml, 'expected the sync-result banner assertion').toMatch(
      /Sync Successful\|up to date/,
    );
    expect(yaml, 'expected the counter row to be asserted present').toContain(
      'text: "Daily Visits"',
    );
  });

  // --- ace#2100: the counter is EVIDENCE, not the GATE ------------------
  //
  // The three-part assertion above used to end in a ONE-SHOT
  // `assertNotVisible: "0/[0-9]+"`, evaluated the instant the sync banner
  // appeared. On bednet-check-2-visit/20260902-1555 that turned a
  // Connect-VERIFIED, payment-APPROVED delivery into `status: fail`:
  // Connect held `{delivered:1, approved:1, rejected:0}` while the device
  // chip still read `0/1` on the same screen as "Sync Successful!". Per
  // app-screenshot-capture § Step 5 (jjackson/ace#756) a failed recipe means
  // the leg's screenshots "do not exist", so a green end-to-end Deliver path
  // reported as a failure — on every ACE opp, since every Deliver journey
  // composes this palette.
  //
  // The filed remedy was "widen the wait". That is only half right: #2100
  // never OBSERVED the chip reach `1/1` (the dump taken after the failure
  // still read `0/1`), so a longer poll would most likely have re-failed the
  // same run more slowly. The chip's VALUE is a number Connect owns and the
  // device merely renders, and betting the leg on it is the predictive guard
  // CLAUDE.md forbids.

  it('polls the server-derived counter instead of reading it once', () => {
    // The genuine-race half of #2100: a chip that is merely LATE must get a
    // real window. A bare assertion gives it none.
    expect(
      yaml,
      'expected an extendedWaitUntil poll on the zero-counter, not a one-shot read',
    ).toMatch(/- extendedWaitUntil:\s*\n\s*notVisible:\s*\n\s*text: "0\/\[0-9\]\+"/);
  });

  it('cannot fail the leg on the counter — no top-level assertion on its value', () => {
    // THE regression guard for #2100. A top-level `assertNotVisible` (or a
    // non-optional `extendedWaitUntil`) on the counter aborts the recipe, and
    // aborting is what suppressed the authoritative read: the skill calls
    // `connect_get_deliver_progress` only AFTER the Deliver recipe passes.
    expect(
      yaml,
      'the one-shot `assertNotVisible: "0/[0-9]+"` must not return — it fails a ' +
        'Connect-verified delivery whenever the device chip has not refreshed (ace#2100)',
    ).not.toMatch(/^- assertNotVisible:\s*\n\s*text: "0\/\[0-9\]\+"/m);
    expect(
      yaml,
      'the counter poll must be `optional: true` so an exhausted window is a RESULT, ' +
        'routed to the evidence branch, rather than an abort',
    ).toMatch(
      /- extendedWaitUntil:\s*\n\s*notVisible:\s*\n\s*text: "0\/\[0-9\]\+"\s*\n\s*timeout: \d+\s*\n\s*optional: true/,
    );
  });

  it('keeps the positive N/M match paired with a zero-counter guard, so it cannot false-pass', () => {
    // Unchanged in substance from the pre-#2100 contract: a lone
    // `.*[1-9][0-9]*/[0-9]+.*` would match ANY unrelated "N/M" on the surface.
    // What changed is WHERE the pairing lives — the positive assert now sits
    // inside a `runFlow` guarded on `notVisible: "0/[0-9]+"`, so it still can
    // never run while a zero counter is on screen. Only its power to fail the
    // leg is gone.
    const hasPositive = /text: "\.\*\[1-9\]\[0-9\]\*\/\[0-9\]\+\.\*"/.test(yaml);
    expect(hasPositive, 'the positive N/M evidence assertion must survive').toBe(true);
    expect(yaml, 'the positive N/M match must be paired with the label assertion').toContain(
      'text: "Daily Visits"',
    );
    expect(
      yaml,
      'the positive N/M match must sit inside a runFlow guarded on the zero-counter ' +
        'being absent — otherwise it can match an unrelated N/M while 0/N is rendered',
    ).toMatch(
      /- runFlow:\s*\n\s*when:\s*\n\s*notVisible:\s*\n\s*text: "0\/\[0-9\]\+"\s*\n\s*commands:\s*\n\s*- assertVisible:\s*\n\s*text: "\.\*\[1-9\]\[0-9\]\*\/\[0-9\]\+\.\*"/,
    );
  });

  it('records the disagreement when the chip does NOT refresh, instead of hiding it', () => {
    // Standing down as the gate must not mean going quiet. If the device and
    // Connect disagree, the frame that shows it has to exist.
    expect(
      yaml,
      'expected a dedicated frame for the un-refreshed counter so the device/Connect ' +
        'disagreement is visible in the capture manifest',
    ).toMatch(
      /- runFlow:\s*\n\s*when:\s*\n\s*visible:\s*\n\s*text: "0\/\[0-9\]\+"\s*\n\s*commands:\s*\n\s*- takeScreenshot: "deliver-sync-counter-unrefreshed"/,
    );
  });

  it('retires the stale "no read-back atom exists" premise the header set for standing down', () => {
    // The header used to justify being the gate with "...still wants an atom
    // that does not exist yet. Until it does, this recipe is the gate."
    // `connect_get_deliver_progress` SHIPPED. Leaving that sentence in place is
    // what let three years of readers conclude the device chip was the only
    // available proof — the silent half of `probe-upstream-asks` (a granted
    // request breaks nothing, so nothing prompts a re-read of the premise).
    // Quoting the retired sentence is fine — annotating a stale citation is
    // exactly how `probe-upstream-asks` expects an acknowledged premise to be
    // retired. What must not survive is the claim standing UNannotated.
    const idx = yaml.indexOf('not exist yet');
    if (idx > -1) {
      expect(
        yaml.slice(Math.max(0, idx - 500), idx + 500),
        'if the header still quotes "...does not exist yet", it must mark the claim ' +
          'as retired — an unannotated one reads as a live constraint',
      ).toMatch(/PREMISE IS STALE/);
    }
    expect(
      yaml,
      'the header must name the atom that replaced it as the gate',
    ).toContain('connect_get_deliver_progress');
  });
});

// --- ace#2100 coupling preventer -----------------------------------------
//
// `deliver-sync.yaml` may only demote the on-device counter to non-fatal
// evidence BECAUSE an authoritative server-side gate exists downstream. That
// is a dependency between two files, and a dependency nothing checks is a
// dependency that gets deleted. If someone later relaxes
// `app-screenshot-capture` § Step 5's `delivered >= 1` — the assertion that
// actually catches the outbox-stranded visit ace#1066 reported — the Deliver
// leg would silently lose BOTH gates at once and go back to passing on a
// delivery that never reached Connect.
//
// So: assert the pair together. This is the sibling of
// test/skills/deliver-gate-duration-floor.advisory.test.ts, which pins the gate itself;
// this one pins the fact that deliver-sync is relying on it.
describe('deliver-sync stood down BECAUSE the Connect gate exists (ace#2100 / #1066)', () => {
  const recipe = readRecipe('deliver-sync.yaml');
  const SKILL_PATH = fileURLToPath(
    new URL('../../../skills/app-screenshot-capture/SKILL.md', import.meta.url),
  );

  it('keeps the authoritative `delivered >= 1` gate while the device counter is non-fatal', () => {
    const counterIsNonFatal = !/^- assertNotVisible:\s*\n\s*text: "0\/\[0-9\]\+"/m.test(recipe);
    expect(
      counterIsNonFatal,
      'precondition of this test: deliver-sync no longer hard-asserts the counter',
    ).toBe(true);

    const skill = readFileSync(SKILL_PATH, 'utf8');
    const begin = skill.indexOf('<!-- deliver-gate:begin');
    const end = skill.indexOf('<!-- deliver-gate:end -->');
    expect(begin, 'app-screenshot-capture must carry the delimited deliver-gate block').toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(begin);
    const gate = skill.slice(begin, end).replace(/\s+/g, ' ');

    expect(
      gate,
      'deliver-sync.yaml stood down as the Deliver gate on the strength of this ' +
        'assertion. `delivered >= 1` must stay HARD and unconditional, or the Deliver ' +
        'leg has no gate at all (ace#1066 reopens silently).',
    ).toMatch(/`delivered >= 1` — HARD, unconditional/);
  });

  it('makes deliver-sync name the gate it defers to, so the dependency is readable', () => {
    expect(
      recipe,
      'the recipe must point a reader at the assertion that replaced it',
    ).toContain('connect_get_deliver_progress');
    expect(recipe).toContain('app-screenshot-capture');
  });
});

describe('screenshot-name binding contract (dimagi-internal/ace#1033)', () => {
  // MEASURED MAESTRO PRECEDENCE (2.5.1, the pinned version): a flow's own
  // top-level `env:` block does NOT default under caller-passed env — it
  // OVERRIDES it. `MaestroFlowParser.parseFlow` prepends the subflow's
  // `env:` as a DefineVariablesCommand inside the subflow body;
  // `YamlFluentCommand.runFlow` prepends the CALLER's env in front of that;
  // `Orchestra.runSubFlow` runs both in list order and
  // `GraalJsEngine.putEnv` assigns unconditionally — so the subflow's block
  // writes LAST and wins. Live-corroborated on
  // bednet-spot-check/20260728-2222, where a caller passing
  // "journey-learn-result"/"journey-learn-submitted" got
  // `form-submit-pre.png`/`form-submit-post.png` on disk.
  //
  // Therefore the contract is: palette subflows carry NO screenshot-name
  // `env:` defaults, and EVERY call site binds every name it needs. These
  // invariants pin both halves so #852 cannot recur through a third file.

  const paletteFiles = readdirSync(STATIC_DIR).filter((n) => n.endsWith('.yaml'));

  /** `${SCREENSHOT_NAME}` / `${SCREENSHOT_NAME_PRE_SUBMIT}` / ... refs in a body. */
  function screenshotNameRefs(yaml: string): string[] {
    return [
      ...new Set(
        [...yaml.matchAll(/\$\{(SCREENSHOT_NAME[A-Z0-9_]*)\}/g)].map((m) => m[1]),
      ),
    ].sort();
  }

  it('the lint contract matches the palette — no drift in either direction', () => {
    // The lint rule (and therefore the authoring-time gate) is driven by a
    // hardcoded map. If a new palette file starts naming a screenshot from
    // env, or an existing one stops, the map must move with it — otherwise
    // the gate silently stops covering a file, which is exactly how #852
    // recurred through form-advance.yaml.
    //
    // ace#1668: a registered per-invocation DISCRIMINATOR counts too. It is a
    // suffix rather than the whole name, but it is unbound-able in exactly the
    // same way, and an unbound one renders as the literal `undefined` — which
    // is what shipped when #1651 declared it optional.
    const derived: Record<string, string[]> = {};
    for (const filename of paletteFiles) {
      const refs = screenshotNameRefs(readFileSync(`${STATIC_DIR}${filename}`, 'utf8'));
      const discriminator = PALETTE_INVOCATION_DISCRIMINATOR[filename];
      const keys = [...new Set([...refs, ...(discriminator ? [discriminator] : [])])].sort();
      if (keys.length > 0) derived[filename] = keys;
    }
    const declared = Object.fromEntries(
      Object.entries(PALETTE_REQUIRED_SCREENSHOT_ENV).map(([k, v]) => [k, [...v].sort()]),
    );
    expect(
      declared,
      'PALETTE_REQUIRED_SCREENSHOT_ENV in mcp/mobile/recipe-lint.ts must list exactly the palette files that reference ${SCREENSHOT_NAME*}, with exactly those keys',
    ).toEqual(derived);
  });

  it('no palette file declares an `env:` default for a screenshot name', () => {
    // A subflow `env:` default SHADOWS the caller (see the block comment
    // above), so a default here does not merely add a fallback — it
    // silently overrides every per-journey name the caller passed. This is
    // the defect the #852 fix introduced into form-submit.yaml.
    for (const filename of paletteFiles) {
      const yaml = readFileSync(`${STATIC_DIR}${filename}`, 'utf8');
      // Front-matter is everything before the first `---` separator line.
      const sepIdx = yaml.search(/^---\s*$/m);
      const frontMatter = sepIdx === -1 ? yaml : yaml.slice(0, sepIdx);
      const uncommented = frontMatter
        .split('\n')
        .filter((line) => !line.trimStart().startsWith('#'))
        .join('\n');
      expect(
        uncommented,
        `${filename}: front-matter must not set a SCREENSHOT_NAME* env default — a subflow env: block OVERRIDES caller-passed runFlow env in Maestro 2.5.1, so this silently defeats per-call-site naming (ace#1033)`,
      ).not.toMatch(/^\s*SCREENSHOT_NAME[A-Z0-9_]*\s*:/m);

      // ace#1668 — the same trap, one step further out. The obvious reading of
      // "an unbound ${WALK_LABEL} renders as `undefined`" is "give it an
      // `env:` default", and that fix is WRONG for the same measured reason:
      // the subflow block would clobber BOTH legs to the same value and
      // re-create the #1651 overwrite the discriminator exists to prevent.
      const discriminator = PALETTE_INVOCATION_DISCRIMINATOR[filename];
      if (discriminator) {
        expect(
          uncommented,
          `${filename}: front-matter must not set a ${discriminator} env default — a subflow env: block OVERRIDES caller-passed runFlow env (ace#1033), so a default would force every invocation to the SAME discriminator and silently restore the ace#1651 frame overwrite`,
        ).not.toMatch(new RegExp(`^\\s*${discriminator}\\s*:`, 'm'));
      }
    }
  });

  it('every screenshot-naming palette documents its names as caller-bound', () => {
    // The header comment is the contract surface a recipe author reads.
    // If it does not say the name is required at the call site, the next
    // author writes a bare `runFlow: { file: form-advance.yaml }` — which
    // is literally what produced `undefined.png` on 20260728-2222.
    for (const [filename, keys] of Object.entries(PALETTE_REQUIRED_SCREENSHOT_ENV)) {
      const yaml = readFileSync(`${STATIC_DIR}${filename}`, 'utf8');
      expect(
        yaml,
        `${filename}: header must state that the screenshot name(s) are REQUIRED AT EVERY CALL SITE`,
      ).toMatch(/REQUIRED AT EVERY CALL SITE/);
      for (const key of keys) {
        expect(yaml, `${filename}: header must name \${${key}}`).toContain(`\${${key}}`);
      }
    }
  });

  it('every palette-internal runFlow into a screenshot-naming palette binds its names', () => {
    // Today no palette file composes another screenshot-naming palette, so
    // this is a forward guard: the moment one does, the lint rule that
    // gates generated recipes must also hold for the palette itself.
    for (const filename of paletteFiles) {
      const yaml = readFileSync(`${STATIC_DIR}${filename}`, 'utf8');
      const unbound = lintRecipeText(yaml).violations.filter(
        (v) => v.rule === 'runFlow-unbound-screenshot-name',
      );
      expect(
        unbound.map((v) => `${filename}:${v.line} ${v.detail}`),
        `${filename}: unbound screenshot-name runFlow call site(s)`,
      ).toEqual([]);
    }
  });

  it('every documented call site in app-test-cases/SKILL.md binds its names', () => {
    // SKILL.md is the authoring template — the generated journey recipes
    // are copied from these examples. `journey-learn.yaml` emitted a bare
    // `runFlow: { file: form-advance.yaml }` on 20260728-2222 because
    // SKILL.md showed exactly that. Pin the examples so the prose cannot
    // teach the defect back in (same precedent as the deliver-sync
    // composition contract below).
    const md = readFileSync(
      fileURLToPath(new URL('../../../skills/app-test-cases/SKILL.md', import.meta.url)),
      'utf8',
    );
    const lines = md.split('\n');
    const failures: string[] = [];

    for (let i = 0; i < lines.length; i++) {
      // Shape (b): scalar shorthand `- runFlow: form-advance.yaml` — there
      // is nowhere to bind env at all, so it is always a violation.
      const scalar = lines[i].match(/^\s*-\s+runFlow:\s+([\w./-]+\.yaml)\s*(?:#.*)?$/);
      if (scalar) {
        const name = scalar[1].replace(/^.*\//, '');
        if (PALETTE_REQUIRED_SCREENSHOT_ENV[name]) {
          failures.push(
            `SKILL.md:${i + 1} scalar \`runFlow: ${name}\` cannot bind ${PALETTE_REQUIRED_SCREENSHOT_ENV[
              name
            ].join('/')} — use the mapping form with an \`env:\` block`,
          );
        }
        continue;
      }
      // Shape (a): `- runFlow:` / `    file: X.yaml` / `    env:` / keys.
      const fileLine = lines[i].match(/^(\s*)file:\s*([\w./-]+\.yaml)\s*(?:#.*)?$/);
      if (!fileLine) continue;
      const indent = fileLine[1].length;
      const name = fileLine[2].replace(/^.*\//, '');
      const required = PALETTE_REQUIRED_SCREENSHOT_ENV[name];
      if (!required) continue;

      // Collect the rest of this runFlow block: following lines that stay
      // at least as indented as the `file:` key. A shallower line (the next
      // list item, prose, or the closing fence) ends the block.
      const block: string[] = [];
      for (let j = i + 1; j < lines.length; j++) {
        const line = lines[j];
        if (line.trim() === '') break;
        const lineIndent = line.length - line.trimStart().length;
        if (lineIndent < indent) break;
        block.push(line);
      }
      const body = block.join('\n');
      const missing = required.filter((key) => !new RegExp(`^\\s*${key}\\s*:\\s*\\S`, 'm').test(body));
      if (missing.length > 0) {
        failures.push(
          `SKILL.md:${i + 1} runFlow into ${name} does not bind ${missing.join(' + ')}`,
        );
      }
    }

    expect(
      failures,
      'every SKILL.md runFlow example targeting a screenshot-naming palette must bind its ${SCREENSHOT_NAME*} keys with a per-call-site name (ace#1033)',
    ).toEqual([]);
  });
});

describe('app-test-cases composition contract', () => {
  // The recipe above is dead code unless every Deliver journey actually
  // composes it. `journey-deliver.yaml` is authored per-run by the
  // app-test-cases skill, so the contract lives in that SKILL.md — pin it
  // here so the requirement cannot quietly disappear from the prose.
  it('requires deliver-sync.yaml as the last step of a Deliver journey', () => {
    const skill = readFileSync(
      fileURLToPath(new URL('../../../skills/app-test-cases/SKILL.md', import.meta.url)),
      'utf8',
    );
    expect(skill, 'SKILL.md must compose deliver-sync.yaml').toContain(
      'runFlow: deliver-sync.yaml',
    );
    expect(skill, 'SKILL.md must state that it is mandatory').toMatch(
      /deliver-sync\.yaml` is MANDATORY/,
    );
  });
});

// ─────────────────────────────────────────────────────────────────────────
// CLASS-LEVEL PREVENTER — menu-container anchors must be display-mode-complete
//
// dimagi-internal/ace#1127. Two subsystems were each individually right and
// jointly broken: #1082/PR #1100 taught Phase 3 `app-hq-settings` to apply
// GRID menu display app-wide (correctly), while every Phase 6 menu anchor
// resolved to the LIST container `screen_suite_menu_list` alone. CommCare
// renders the SAME MenuActivity rows (`row_img` + `row_txt`) in either
// container — only the container's resource-id changes with the display
// setting — so the moment grid was applied, NO shipped palette recipe could
// execute. bednet-spot-check/20260731-1353: Learn halted at learn-launch's
// first menu assertion, Deliver walled the same way, Phase 6 wrote
// `verdict: blocked`. Blast radius was every ACE opportunity.
//
// The per-file edit is the instance fix. THIS is the fix: a display-mode
// change can no longer silently take out the palette, because any anchor
// naming one known menu container must name them all.
//
// Two rules, closing both the direct and the indirect path:
//
//   1. No palette file may hardcode a menu-container resource-id. The
//      indirection through the selector map is what makes "teach the palette
//      a new display mode" a ONE-LINE change. (deliver-form-walk.yaml had two
//      raw literals, which is precisely why the Deliver leg walled even
//      though its selector-map siblings could have been fixed centrally.)
//
//   2. Every selector-map row whose value mentions a menu container must
//      mention ALL of them. This is the rule the pre-fix map failed:
//      `learn-suite-menu` / `deliver-suite-menu` named only the ListView.
//
// Adding a third display mode = add its container id to KNOWN_MENU_CONTAINERS
// below; CI then goes red until every map row accepts it.
const KNOWN_MENU_CONTAINERS = [
  // ListView container — list menu display. Live-verified 2026-06-02
  // (2.63.0), bednet-spot-check/20260601-2009 Phase 6 Learn suite-root dump.
  'screen_suite_menu_list',
  // GridView container — grid menu display (what #1082 now applies app-wide).
  // Live-observed 2026-07-31 (2.63.0) in the FAILURE ui-dump of
  // bednet-spot-check/20260731-1353 Phase 6, quoted verbatim in that run's
  // app-screenshot-capture_verdict.yaml (Drive
  // 12dooLEt1CYS5XaKI8Y6PmOwAfQmvrBXyURVJxAApDj4): "Failure dump: container
  // is org.commcare.dalvik:id/grid_menu_grid (GridView)."
  'grid_menu_grid',
] as const;

/** Strip whole-line YAML comments — prose may legitimately name one container. */
function stripComments(yaml: string): string {
  return yaml
    .split('\n')
    .filter((l) => !l.trim().startsWith('#'))
    .join('\n');
}

describe('menu-container anchors are display-mode-complete (ace#1127)', () => {
  const paletteFiles = readdirSync(STATIC_DIR).filter((n) => n.endsWith('.yaml'));
  const selectorMapFiles = readdirSync(SELECTORS_DIR).filter((n) => n.endsWith('.yaml'));

  it('the palette is non-empty and the selector maps were found (sanity)', () => {
    expect(paletteFiles.length).toBeGreaterThan(0);
    expect(selectorMapFiles.length).toBeGreaterThan(0);
  });

  it.each(paletteFiles)(
    '%s hardcodes no menu-container resource-id (must go through the selector map)',
    (filename) => {
      const body = stripComments(readFileSync(`${STATIC_DIR}${filename}`, 'utf8'));
      const hits = KNOWN_MENU_CONTAINERS.filter((id) => body.includes(id));
      expect(
        hits,
        `${filename}: hardcodes menu container(s) ${hits.join(', ')}. Reference ` +
          '`${SELECTOR:learn-suite-menu}` / `${SELECTOR:deliver-suite-menu}` instead so a ' +
          'display-mode change is a one-line selector-map edit (ace#1127).',
      ).toEqual([]);
    },
  );

  it.each(selectorMapFiles)(
    '%s: every menu-container selector row accepts EVERY known display mode',
    (filename) => {
      const map = parseYaml(readFileSync(`${SELECTORS_DIR}${filename}`, 'utf8')) as {
        selectors?: Record<string, { value?: string }>;
      };
      const failures: string[] = [];
      for (const [name, entry] of Object.entries(map.selectors ?? {})) {
        const value = entry?.value ?? '';
        const named = KNOWN_MENU_CONTAINERS.filter((id) => value.includes(id));
        // A row that mentions no menu container is not a menu anchor.
        if (named.length === 0) continue;
        const missing = KNOWN_MENU_CONTAINERS.filter((id) => !value.includes(id));
        if (missing.length > 0) {
          failures.push(
            `${name} = ${JSON.stringify(value)} accepts only [${named.join(', ')}] — ` +
              `missing [${missing.join(', ')}]`,
          );
        }
      }
      expect(
        failures,
        `${filename}: menu-container anchors must be display-mode-agnostic. Maestro matches ` +
          '`id:` as a regex (Filters.idMatches), so use an alternation covering every ' +
          'container — e.g. "org.commcare.dalvik:id/(screen_suite_menu_list|grid_menu_grid)". ' +
          'A single-container anchor silently kills the whole Phase 6 palette the moment the ' +
          'app ships the other display mode (ace#1127).',
      ).toEqual([]);
    },
  );

  it('every palette menu anchor RESOLVES to a display-mode-complete matcher', () => {
    // The end-to-end statement: whatever a palette file writes, what Maestro
    // actually receives must accept both containers. Catches an anchor that
    // routes through some third selector row nobody thought to audit.
    const failures: string[] = [];
    for (const filename of paletteFiles) {
      const raw = readFileSync(`${STATIC_DIR}${filename}`, 'utf8');
      if (!/\$\{SELECTOR:[a-z0-9-]+\}/.test(raw)) continue;
      const resolved = stripComments(resolveSelectorsInYaml(raw, '2.63.0').yaml);
      for (const line of resolved.split('\n')) {
        const named = KNOWN_MENU_CONTAINERS.filter((id) => line.includes(id));
        if (named.length === 0) continue;
        const missing = KNOWN_MENU_CONTAINERS.filter((id) => !line.includes(id));
        if (missing.length > 0) {
          failures.push(`${filename}: ${line.trim()} — missing [${missing.join(', ')}]`);
        }
      }
    }
    expect(
      failures,
      'resolved palette menu anchors must accept every known menu container (ace#1127)',
    ).toEqual([]);
  });
});

// ─────────────────────────────────────────────────────────────────────────
// CLASS-LEVEL PREVENTER — a positional `row_txt` tap must be a GUARDED
// FALLBACK, never the unconditional path
//
// dimagi-internal/ace#1138. `deliver-form-walk.yaml` tapped the FIRST
// `row_txt` row at each of its two menu levels and documented the choice as
// a "SINGLE-MODULE SMOKE assumption". That assumption is false for every ACE
// Deliver app that registers an entity and then files repeat visits against
// it, because ONE FORM PER MODULE IS A LOAD-BEARING ACE PATTERN: Connect
// dedups deliver units by module slug, so a registration form plus a payable
// followup is multi-module BY CONSTRUCTION. On
// spark-facilitator/20260731-0656 the walk entered `CBF Registration` and
// never reached `Community Meeting Record`, so `app-test-cases` could not
// author `journey-deliver.yaml` at all — Phase 6 got zero Deliver
// screenshots.
//
// The per-file edit is the instance fix. THIS is the fix: a positional row
// tap can no longer be the thing a recipe does by default. It has to sit
// inside a `runFlow` whose `when:` guard references a row-name variable —
// i.e. it may only run as the "no name was bound" fallback. A future palette
// recipe that reaches for "just tap row 1" goes red here instead of shipping
// another silent wrong-row walk.
//
// Deliberately NOT a ban on positional taps: the legacy single-module
// callers still need one, and removing it would be a breaking change to
// every shipped Deliver journey. The invariant is about REACHABILITY, not
// existence.
const ROW_TXT_RE = /row_txt/;
const ROW_NAME_VAR_RE = /\$\{(MODULE_NAME|FORM_NAME)\}/;

type PaletteStep = Record<string, unknown>;

/** Parse a recipe's step list (everything after the `---` front-matter separator). */
function parseSteps(yamlText: string): PaletteStep[] {
  const sepIdx = yamlText.search(/^---\s*$/m);
  if (sepIdx === -1) return [];
  const body = yamlText.slice(yamlText.indexOf('\n', sepIdx) + 1);
  const parsed = parseYaml(body);
  return Array.isArray(parsed) ? (parsed as PaletteStep[]) : [];
}

/**
 * Every `pressKey: back` in a recipe, paired with whether it sits inside a
 * `runFlow` whose `when:` clause is `notVisible` the jobs-list container.
 * A bare top-level back (no enclosing guarded runFlow) is reported as
 * `guardedOnJobsList: false` — which is exactly the regression the
 * connect-resume-opp back-budget invariant is guarding against (ace#1848).
 *
 * Reads the RESOLVED yaml, so the guard is compared against the real
 * selector value rather than the `${SELECTOR:...}` token.
 */
const JOBS_LIST_ID = selectorMap('2.63.0').selectors['home-jobs-list'].value;

function collectGuardedBackFlows(
  steps: PaletteStep[],
): { guardedOnJobsList: boolean }[] {
  const out: { guardedOnJobsList: boolean }[] = [];

  const walk = (nodes: unknown, guarded: boolean): void => {
    if (!Array.isArray(nodes)) return;
    for (const step of nodes) {
      if (!step || typeof step !== 'object') continue;
      for (const [key, value] of Object.entries(step as Record<string, unknown>)) {
        if (key === 'pressKey' && value === 'back') {
          out.push({ guardedOnJobsList: guarded });
          continue;
        }
        if (key === 'runFlow' && value && typeof value === 'object') {
          const flow = value as Record<string, unknown>;
          const when = flow.when as Record<string, unknown> | undefined;
          const notVisible = when?.notVisible as Record<string, unknown> | undefined;
          const guardsJobsList = notVisible?.id === JOBS_LIST_ID;
          walk(flow.commands, guarded || guardsJobsList);
        }
      }
    }
  };

  walk(steps, false);
  return out;
}

/**
 * Walk the step tree collecting every POSITIONAL `row_txt` tap — a `tapOn`
 * matching the row TextView by resource-id with no `text:` scoping, i.e. "tap
 * whichever row Maestro finds first". `guarded` records whether the tap sits
 * inside a `runFlow` whose `when:` clause references ${MODULE_NAME} /
 * ${FORM_NAME}.
 */
function collectPositionalRowTaps(
  steps: PaletteStep[] | undefined,
  guarded: boolean,
  out: { guarded: boolean }[],
): void {
  for (const step of steps ?? []) {
    if (!step || typeof step !== 'object') continue;
    for (const [key, value] of Object.entries(step)) {
      if (key === 'tapOn') {
        const sel = value as Record<string, unknown> | string | undefined;
        if (
          sel &&
          typeof sel === 'object' &&
          typeof sel.id === 'string' &&
          ROW_TXT_RE.test(sel.id) &&
          sel.text === undefined
        ) {
          out.push({ guarded });
        }
      } else if (key === 'runFlow') {
        const rf = value as { when?: unknown; commands?: PaletteStep[] } | undefined;
        if (!rf || typeof rf !== 'object') continue;
        const nameGuarded =
          guarded || ROW_NAME_VAR_RE.test(JSON.stringify(rf.when ?? null));
        collectPositionalRowTaps(rf.commands, nameGuarded, out);
      }
    }
  }
}

describe('positional row taps are name-scoped fallbacks only (ace#1138)', () => {
  const paletteFiles = readdirSync(STATIC_DIR).filter((n) => n.endsWith('.yaml'));

  it.each(paletteFiles)(
    '%s never taps a menu row positionally outside a ${MODULE_NAME}/${FORM_NAME} guard',
    (filename) => {
      const taps: { guarded: boolean }[] = [];
      collectPositionalRowTaps(parseSteps(readRecipe(filename)), false, taps);
      const unguarded = taps.filter((t) => !t.guarded).length;
      expect(
        unguarded,
        `${filename}: ${unguarded} positional \`row_txt\` tap(s) run unconditionally. ` +
          'Tapping "whichever row is first" walks into the WRONG module the moment the ' +
          'app has more than one — which every registration+followup Deliver app does by ' +
          'construction (ace#1138). Wrap it in a `runFlow` whose `when:` guard references ' +
          '${MODULE_NAME} or ${FORM_NAME}, so it can only fire as the no-name-bound fallback.',
      ).toBe(0);
    },
  );

  it('a positional row tap is guarded POSITIVELY on the menu still being on screen', () => {
    // Regression guard for the live failure on 2026-08-01
    // (spark-facilitator/20260731-0656, ace#1138 Gap 2 validation).
    //
    // deliver-form-walk's two Level-1 branches were a bare `visible` /
    // `notVisible` pair on the SAME predicate, evaluated in sequence. The
    // named branch TAPS AND NAVIGATES AWAY — at which point the module row is
    // no longer below the menu, so the fallback's `notVisible` guard flips
    // TRUE and it fires on whatever screen the tap just opened. On a followup
    // module that screen is the case list, which has no `row_txt` at all, so
    // the walk died on `Element not found: row_txt` one step after a
    // successful module tap.
    //
    // It survived PR #1154's tests because a REGISTRATION module happens to
    // hold the guard false by luck: its form list still renders a row carrying
    // the module's own name (form name == module name).
    //
    // The fix is the same one connect-resume-opp.yaml already encodes in
    // "Branch B guards POSITIVELY, not on btn_resume absence": require a
    // positive `visible:` precondition that a successful prior tap destroys.
    // Here that is the menu container itself.
    // `hasPositive` accumulates down the tree: a positive precondition on ANY
    // enclosing runFlow is enough, because Maestro evaluates the outer guard
    // first and skips the whole subtree when it is false. (deliver-form-walk's
    // Level-2 fallback relies on exactly that — its innermost guard is
    // notVisible-only, but the outer branch already requires the menu.)
    const failures: string[] = [];
    for (const filename of paletteFiles) {
      const steps = parseSteps(readRecipe(filename));
      const walk = (list: PaletteStep[] | undefined, hasPositive: boolean): void => {
        for (const step of list ?? []) {
          if (!step || typeof step !== 'object') continue;
          for (const [key, value] of Object.entries(step)) {
            if (key === 'tapOn') {
              const sel = value as Record<string, unknown> | string | undefined;
              const positional =
                sel &&
                typeof sel === 'object' &&
                typeof sel.id === 'string' &&
                ROW_TXT_RE.test(sel.id) &&
                sel.text === undefined;
              if (positional && !hasPositive) {
                failures.push(
                  `${filename}: positional row_txt tap has no positive \`visible:\` ` +
                    'precondition anywhere in its guard chain — a `notVisible`-only guard flips ' +
                    'TRUE the moment the branch above it taps and navigates away (ace#1138)',
                );
              }
            } else if (key === 'runFlow') {
              const rf = value as { when?: unknown; commands?: PaletteStep[] } | undefined;
              if (!rf || typeof rf !== 'object') continue;
              const when = rf.when as { visible?: unknown } | undefined | null;
              walk(rf.commands, hasPositive || (when != null && when.visible !== undefined));
            }
          }
        }
      };
      walk(steps, false);
    }
    expect(failures, 'ace#1138 — positional fallbacks need a positive guard').toEqual([]);
  });

  it('a palette that keeps a positional fallback also offers a name-scoped path', () => {
    // The guard above is satisfiable by burying the positional tap under an
    // unrelated guard. This is the other half: if a file taps rows at all, it
    // must actually be able to tap them BY NAME — otherwise the multi-module
    // case is still unauthorable, which was the substance of #1138.
    const failures: string[] = [];
    for (const filename of paletteFiles) {
      const resolved = readRecipe(filename);
      const taps: { guarded: boolean }[] = [];
      collectPositionalRowTaps(parseSteps(resolved), false, taps);
      if (taps.length === 0) continue;
      if (!ROW_NAME_VAR_RE.test(stripComments(resolved))) {
        failures.push(
          `${filename}: has a positional row tap but no ${'${MODULE_NAME}'}/${'${FORM_NAME}'} ` +
            'scoped tap — a multi-module app cannot be walked at all',
        );
      }
    }
    expect(failures, 'ace#1138').toEqual([]);
  });
});

// ─────────────────────────────────────────────────────────────────────────
// CLASS-LEVEL PREVENTER — a case-list row tap must be NAME-MATCHED and
// CONTAINER-SCOPED, never positional and never unscoped
//
// dimagi-internal/ace#1138 Gap 2. `deliver-case-select.yaml` crosses
// CommCare's EntitySelectActivity, which a `followup` form renders between
// the module row and the form. Two traps live on that surface, both read
// straight off the live 2.63.2 ui-dump captured 2026-08-01:
//
//   1. The COLUMN-HEADER strip (`entity_select_header`) renders one
//      `entity_view_text` per column — the SAME resource-id the data rows
//      use — so an unscoped match can resolve to a non-clickable header cell.
//   2. The TOOLBAR carries the MODULE name (the ace#590 anti-toolbar class).
//
// And unlike a menu row, a WRONG case tap does not fail one screen later: the
// form opens and submits happily against the wrong entity, which for a payable
// deliver unit means a payment keyed to the wrong `entity_id`. Hence the rule
// here is strictly stronger than the `row_txt` one above — a positional tap is
// BANNED outright rather than merely required to be guarded.
//
// The case-list rows exist only from connect-2.63.2.yaml onward (that is the
// map that was calibrated live), so this block resolves against 2.63.2 rather
// than the 2.63.0 the older blocks use.
const CASE_LIST_APK = '2.63.2';

function readRecipeAt(name: string, apk: string): string {
  return resolveSelectorsInYaml(readFileSync(`${STATIC_DIR}${name}`, 'utf8'), apk).yaml;
}

/**
 * True when `yaml` contains a `tapOn` that matches the case-list cell id
 * WITHOUT scoping it to the case-list container — i.e. a tap that a column
 * header could satisfy. This is the predicate the invariant is built on; it is
 * exercised against a synthetic pre-fix recipe below so the assertion is
 * demonstrably non-vacuous.
 */
function hasUnscopedCaseCellTap(yaml: string, cellId: string, containerId: string): boolean {
  const steps = parseSteps(yaml);
  let found = false;
  const walk = (list: PaletteStep[] | undefined): void => {
    for (const step of list ?? []) {
      if (!step || typeof step !== 'object') continue;
      for (const [key, value] of Object.entries(step)) {
        if (key === 'tapOn') {
          const sel = value as Record<string, unknown> | string | undefined;
          if (!sel || typeof sel !== 'object') continue;
          const touchesCell =
            (typeof sel.id === 'string' && sel.id.includes(cellId)) ||
            typeof sel.text === 'string';
          if (!touchesCell) continue;
          const scope = JSON.stringify(sel.childOf ?? sel.below ?? null);
          if (!scope.includes(containerId)) found = true;
        } else if (key === 'runFlow') {
          const rf = value as { commands?: PaletteStep[] } | undefined;
          if (rf && typeof rf === 'object') walk(rf.commands);
        }
      }
    }
  };
  walk(steps);
  return found;
}

describe('deliver-case-select.yaml (ace#1138 Gap 2)', () => {
  const map = selectorMap(CASE_LIST_APK).selectors;
  const yaml = readRecipeAt('deliver-case-select.yaml', CASE_LIST_APK);

  it('the 2.63.2 map carries every live-calibrated case-list row', () => {
    // These four rows ARE the calibration. If one goes missing the recipe
    // silently stops resolving and the followup leg is unauthorable again.
    for (const name of [
      'case-list-container',
      'case-list-header',
      'case-list-row-cell',
      'case-list-detail-continue',
    ]) {
      expect(map[name], `connect-${CASE_LIST_APK}.yaml must define ${name}`).toBeDefined();
      expect(
        map[name].unverified,
        `${name} was captured from a live device dump — it must not be flagged unverified`,
      ).toBeUndefined();
    }
    // The header and the row cell genuinely share an id on this surface. That
    // collision is the whole reason the scoping rule exists, so pin it: if a
    // future APK separates them, this test should force a re-read of the rule
    // rather than let it quietly become cargo-cult.
    expect(map['case-list-row-cell'].value).toBe('org.commcare.dalvik:id/entity_view_text');
  });

  it('taps the case row BY NAME and scoped to the case-list container', () => {
    const containerId = map['case-list-container'].value;
    expect(yaml, 'expected a ${CASE_NAME}-matched tap scoped childOf the case-list body').toMatch(
      new RegExp(
        `- tapOn:\\s*\\n\\s*text: "\\$\\{CASE_NAME\\}"\\s*\\n\\s*childOf:\\s*\\n\\s*id: "${escapeRe(
          containerId,
        )}"`,
      ),
    );
  });

  it('never taps a case row positionally', () => {
    // Stronger than the row_txt rule: no guarded-fallback escape hatch. A
    // wrong-case tap is SILENT (the form opens against the wrong entity), and
    // the container also holds a trailing "SEARCH" action_card, so "the first
    // clickable child" is not even reliably a case.
    const steps = parseSteps(yaml);
    const positional: string[] = [];
    const walk = (list: PaletteStep[] | undefined): void => {
      for (const step of list ?? []) {
        if (!step || typeof step !== 'object') continue;
        for (const [key, value] of Object.entries(step)) {
          if (key === 'tapOn') {
            const sel = value as Record<string, unknown> | string | undefined;
            if (
              sel &&
              typeof sel === 'object' &&
              typeof sel.id === 'string' &&
              sel.id.includes(map['case-list-row-cell'].value) &&
              sel.text === undefined
            ) {
              positional.push(JSON.stringify(sel));
            }
          } else if (key === 'runFlow') {
            const rf = value as { commands?: PaletteStep[] } | undefined;
            if (rf && typeof rf === 'object') walk(rf.commands);
          }
        }
      }
    };
    walk(steps);
    expect(positional, 'a case row must never be tapped positionally (ace#1138)').toEqual([]);
  });

  it('crosses the case-DETAIL confirmation screen under a guard', () => {
    // Live-discovered 2026-08-01: tapping a case row does NOT open the form
    // when the module declares a case-list `details` block (every ACE-built
    // Deliver module does). CommCare shows a per-case detail screen whose
    // CONTINUE button is what proceeds. A recipe transcribed from a sibling
    // APK, or guessed, would stop dead here — which is exactly what ace#1138
    // meant by "needs live-device calibration".
    const continueId = map['case-list-detail-continue'].value;
    expect(yaml, 'expected a guarded tap on the detail CONTINUE button').toMatch(
      new RegExp(
        `when:\\s*\\n\\s*visible:\\s*\\n\\s*id: "${escapeRe(continueId)}"[\\s\\S]*?` +
          `- tapOn:\\s*\\n\\s*id: "${escapeRe(continueId)}"`,
      ),
    );
  });

  it('fails loud on a no-op tap by asserting the case list is GONE', () => {
    // And deliberately NOT by asserting any particular next screen: with a
    // `details` block the next screen is the module's form list, without one it
    // can be the form itself. An earlier draft asserted `nav_btn_next` here and
    // failed live against the form list.
    const containerId = map['case-list-container'].value;
    expect(yaml, 'expected a fail-loud notVisible assertion on the case list').toMatch(
      new RegExp(
        `- extendedWaitUntil:\\s*\\n\\s*notVisible:\\s*\\n\\s*id: "${escapeRe(containerId)}"`,
      ),
    );
    // Strip comments: the header legitimately NAMES nav_btn_next to explain
    // why asserting it here was wrong. It is the executable steps that must
    // not contain it.
    expect(
      stripComments(yaml),
      'the form assertion belongs to deliver-form-walk (after Level 2), not here — ' +
        'after CONTINUE the device is on the FORM LIST, not the form',
    ).not.toContain('nav_btn_next');
  });

  it('the scoping assertion is NON-VACUOUS — an unscoped tap is detected', () => {
    // Proves the rule has teeth rather than passing because nothing matches.
    // The shipped recipe is clean; the synthetic pre-fix shape is not.
    const containerId = map['case-list-container'].value;
    const cellId = map['case-list-row-cell'].value;

    expect(
      hasUnscopedCaseCellTap(yaml, cellId, containerId),
      'the shipped recipe must scope its case tap',
    ).toBe(false);

    const unscoped = [
      'appId: org.commcare.dalvik',
      '---',
      '- tapOn:',
      '    text: "${CASE_NAME}"',
      '',
    ].join('\n');
    expect(
      hasUnscopedCaseCellTap(unscoped, cellId, containerId),
      'a bare `tapOn: text: ${CASE_NAME}` must be REJECTED — it can resolve to a ' +
        'column-header cell or the toolbar title',
    ).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// The case list is UNBOUNDED, so it must be SCROLLED (dimagi-internal/ace#2226).
//
// `tapOn` does not scroll a ListView, and `childOf` only SCOPES the search —
// it does not extend it past the rendered viewport. Every /ace:run files new
// cases against the SAME Deliver app and the SAME `${ACE_E2E_PHONE}` test
// user and nothing prunes them, so a tap-only recipe fails on a schedule.
//
// Live on spark-facilitator/20260907-1120 (2026-09-08, APK 2.64.0): six
// `Chilanga - Thandiwe Banda` rows from prior runs filled the viewport, this
// run's own case was never rendered, and the tap failed
// `Element not found`. Leg B never ran, so the payable meeting was never filed
// and `connect_get_deliver_progress` stayed `delivered: 0`.
//
// The sibling tile lists got exactly this treatment in #1289; the case list
// never did. Pinned here so the two cannot diverge again the way #1289's two
// tile recipes did.
// ---------------------------------------------------------------------------

/** The budget run ON-DEVICE against the failing case list (ace#2226). */
const DEVICE_PROVEN_CASE_SCROLL = {
  direction: 'DOWN',
  speed: 30,
  timeout: 30000,
  visibilityPercentage: 30,
  centerElement: true,
} as const;

/** Every `scrollUntilVisible` body in a recipe, nested ones included. */
function collectScrolls(yamlText: string): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  const walk = (nodes: unknown): void => {
    if (!Array.isArray(nodes)) return;
    for (const step of nodes) {
      if (!step || typeof step !== 'object') continue;
      for (const [key, value] of Object.entries(step as Record<string, unknown>)) {
        if (key === 'scrollUntilVisible' && value && typeof value === 'object') {
          out.push(value as Record<string, unknown>);
        } else if (key === 'runFlow' && value && typeof value === 'object') {
          walk((value as { commands?: unknown }).commands);
        }
      }
    }
  };
  walk(parseSteps(yamlText));
  return out;
}

describe('deliver-case-select.yaml scrolls the unbounded case list (ace#2226)', () => {
  const map = selectorMap(CASE_LIST_APK).selectors;
  const yaml = readRecipeAt('deliver-case-select.yaml', CASE_LIST_APK);
  const containerId = map['case-list-container'].value;

  it('hunts ${CASE_NAME}, scoped to the case-list body like the tap it precedes', () => {
    const scrolls = collectScrolls(yaml);
    expect(
      scrolls.length,
      'deliver-case-select.yaml must scroll the case list — `tapOn` cannot reach a row ' +
        'below the fold, and the list grows one case per /ace:run (ace#2226)',
    ).toBe(1);

    const el = scrolls[0].element as Record<string, unknown> | undefined;
    expect(el?.text, 'the stop condition must hunt the caller-supplied ${CASE_NAME}').toBe(
      '${CASE_NAME}',
    );
    // Same scoping rule as the tap: the column-header strip renders the SAME
    // `entity_view_text` id the rows use, and the toolbar carries the MODULE
    // name. A looser stop condition than the tap that follows it would be a
    // second, weaker matcher for the same surface.
    expect(
      (el?.childOf as Record<string, unknown> | undefined)?.id,
      'the scroll stop condition must be scoped childOf the case-list container',
    ).toBe(containerId);
  });

  it('carries the device-proven budget, not the tile budget', () => {
    // The tile constant was proven on the opp-list surface and belongs to the
    // two tile recipes. This one was run on THIS screen (ace#2226 probe:
    // scroll COMPLETED, follow-up assertVisible on the target case COMPLETED).
    const s = collectScrolls(yaml)[0];
    expect({
      direction: s.direction,
      speed: s.speed,
      timeout: s.timeout,
      visibilityPercentage: s.visibilityPercentage,
      centerElement: s.centerElement,
    }).toEqual(DEVICE_PROVEN_CASE_SCROLL);
  });

  it('is NOT optional — an absent case must fail AT the scroll, naming it', () => {
    // The tile recipes make their primary scroll optional because each has a
    // fallback re-hunt to fall through to. There is nowhere to re-hunt from
    // here: the case list is freshly rendered at the top on entry, so the
    // target can never be ABOVE the start and a DOWN scroll that exhausts its
    // budget has walked the whole list.
    expect(collectScrolls(yaml)[0].optional ?? false).toBe(false);
  });

  it('scrolls BEFORE the row tap (a scroll after it is inert)', () => {
    const steps = parseSteps(yaml);
    const scrollIdx = steps.findIndex(
      (s) => s && typeof s === 'object' && 'scrollUntilVisible' in (s as object),
    );
    const tapIdx = steps.findIndex(
      (s) =>
        s &&
        typeof s === 'object' &&
        typeof (s as Record<string, unknown>).tapOn === 'object' &&
        ((s as Record<string, { text?: unknown }>).tapOn.text as unknown) === '${CASE_NAME}',
    );
    expect(scrollIdx, 'expected a top-level case scroll').toBeGreaterThan(-1);
    expect(tapIdx, 'expected the top-level ${CASE_NAME} tap').toBeGreaterThan(-1);
    expect(scrollIdx).toBeLessThan(tapIdx);
  });

  it('keeps the pre-scroll list screenshot, which is what diagnosed ace#2226', () => {
    // `deliver-case-select-list` records the list AS FIRST RENDERED. That
    // frame is what showed six prior-run rows filling the viewport; moving it
    // after the scroll would have hidden the cause.
    const steps = parseSteps(yaml);
    const shotIdx = steps.findIndex(
      (s) =>
        s &&
        typeof s === 'object' &&
        (s as Record<string, unknown>).takeScreenshot === 'deliver-case-select-list${CASE_SELECT_LABEL}',
    );
    const scrollIdx = steps.findIndex(
      (s) => s && typeof s === 'object' && 'scrollUntilVisible' in (s as object),
    );
    expect(shotIdx, 'expected the deliver-case-select-list frame').toBeGreaterThan(-1);
    expect(shotIdx).toBeLessThan(scrollIdx);
  });

  it('the invariant is NON-VACUOUS — the pre-fix tap-only shape is rejected', () => {
    const preFix = [
      'appId: org.commcare.dalvik',
      '---',
      '- extendedWaitUntil:',
      '    visible:',
      `      id: "${containerId}"`,
      '    timeout: 20000',
      '- tapOn:',
      '    text: "${CASE_NAME}"',
      '    childOf:',
      `      id: "${containerId}"`,
      '',
    ].join('\n');
    expect(
      collectScrolls(preFix).length,
      'the shipped-before-#2226 recipe had no scroll at all — the collector must see that',
    ).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Back cannot dismiss CommCare's "Exit Form?" (dimagi-internal/ace#2227).
//
// `connect-resume-opp.yaml` returns to the jobs list by pressing back in a
// guarded loop. CommCare's modal form-exit confirmation is raised PRECISELY to
// intercept the back that would discard form state, so back is the one gesture
// it is guaranteed to swallow: all five presses are absorbed, the jobs-list
// assert fails, and the Deliver leg is wedged.
//
// Live on spark-facilitator/20260907-1120 (2026-09-08, APK 2.64.0, dispatch
// 1788846422055-6u3mqf) — five backs, then a FAILURE dump holding a modal
// choice dialog and nothing else.
//
// It does not break the FIRST attempt; it breaks every retry after one, which
// is exactly when a Deliver leg is being repaired — and
// `skills/app-screenshot-capture` rightly forbids recovering with a cold boot
// (that resets the device PIN and destroys the post-Learn state). So the two
// rules together left a mid-form Deliver failure with no legal recovery path.
//
// The dismissal is asserted INSIDE every back flow, not once before the loop,
// because the dialog arrives two ways: left up by the previous dispatch (the
// #2227 case), or RAISED BY OUR OWN back press when the device sits in a form
// with no dialog yet — which is what the `form-exit-dialog-button` map row
// itself records. A pre-loop-only dismissal is a no-op in the second case, and
// backs #2-5 are then absorbed exactly as before.
// ---------------------------------------------------------------------------
describe('connect-resume-opp.yaml clears "Exit Form?" before every back (ace#2227)', () => {
  // Resolved at the RUNTIME default map, which is where the dialog row was
  // re-verified. The older blocks in this file resolve at 2.63.0, one map
  // behind, which predates this row (the same reason the case-list block
  // resolves at its own APK).
  const EXIT_APK = '2.64.0';
  const map = selectorMap(EXIT_APK).selectors;
  const yaml = readRecipeAt('connect-resume-opp.yaml', EXIT_APK);
  const EXIT_TEXT = 'EXIT WITHOUT SAVING';

  it('the runtime-default map carries a live-verified form-exit dialog row', () => {
    const row = map['form-exit-dialog-button'];
    expect(row, `connect-${EXIT_APK}.yaml must define form-exit-dialog-button`).toBeDefined();
    expect(
      row.unverified,
      'the dialog row was read off a live dump — it must not be flagged unverified',
    ).toBeUndefined();
  });

  const dialogId = map['form-exit-dialog-button'].value;

  /**
   * True when `cmd` is a CONDITIONAL dismissal of the form-exit dialog: a
   * runFlow guarded on the dialog being visible whose body taps it.
   *
   * Both the guard and the tap must carry `id` AND `text`. The id is shared by
   * BOTH buttons on that dialog with no numeric suffix — "STAY IN FORM" is the
   * other one — so an id-only matcher can resolve to the button that keeps us
   * exactly where we are stuck.
   */
  function isDialogDismissal(cmd: unknown): boolean {
    if (!cmd || typeof cmd !== 'object') return false;
    const flow = (cmd as Record<string, unknown>).runFlow as
      | { when?: { visible?: Record<string, unknown> }; commands?: unknown[] }
      | undefined;
    if (!flow || typeof flow !== 'object') return false;
    const vis = flow.when?.visible;
    if (!vis || vis.id !== dialogId || vis.text !== EXIT_TEXT) return false;
    return (flow.commands ?? []).some((c) => {
      const tap = (c as Record<string, unknown>)?.tapOn as Record<string, unknown> | undefined;
      return !!tap && tap.id === dialogId && tap.text === EXIT_TEXT;
    });
  }

  /** The `commands` list of every runFlow that directly presses back. */
  function backFlowBodies(yamlText: string): unknown[][] {
    const out: unknown[][] = [];
    const walk = (nodes: unknown): void => {
      if (!Array.isArray(nodes)) return;
      for (const step of nodes) {
        if (!step || typeof step !== 'object') continue;
        for (const [key, value] of Object.entries(step as Record<string, unknown>)) {
          if (key !== 'runFlow' || !value || typeof value !== 'object') continue;
          const cmds = (value as { commands?: unknown }).commands;
          if (
            Array.isArray(cmds) &&
            cmds.some((c) => (c as Record<string, unknown>)?.pressKey === 'back')
          ) {
            out.push(cmds);
          }
          walk(cmds);
        }
      }
    };
    walk(parseSteps(yamlText));
    return out;
  }

  it('every guarded back flow clears the dialog BEFORE it presses back', () => {
    const bodies = backFlowBodies(yaml);
    expect(bodies.length, 'expected the guarded back flows').toBe(5);

    const missing = bodies.filter((cmds) => {
      const backIdx = cmds.findIndex((c) => (c as Record<string, unknown>)?.pressKey === 'back');
      const dismissIdx = cmds.findIndex(isDialogDismissal);
      return dismissIdx === -1 || dismissIdx > backIdx;
    });
    expect(
      missing.length,
      'every `pressKey: back` must be preceded, in its OWN flow, by a conditional tap on ' +
        `"${EXIT_TEXT}". A dismissal placed only before the loop is a no-op when our own ` +
        'back press is what raises the dialog, and backs #2-5 are then absorbed (ace#2227).',
    ).toBe(0);
  });

  it('disambiguates the shared choice-dialog id by TEXT, never by id alone', () => {
    // Both buttons share `choice_dialog_panel` with no numeric suffix, so an
    // id-only tap can land on "STAY IN FORM" — which leaves us on the exact
    // surface the branch exists to escape, and does it silently.
    const steps = parseSteps(yaml);
    const idOnly: string[] = [];
    const walk = (nodes: unknown): void => {
      if (!Array.isArray(nodes)) return;
      for (const step of nodes) {
        if (!step || typeof step !== 'object') continue;
        for (const [key, value] of Object.entries(step as Record<string, unknown>)) {
          if (key === 'tapOn' && value && typeof value === 'object') {
            const sel = value as Record<string, unknown>;
            if (sel.id === dialogId && sel.text === undefined) idOnly.push(JSON.stringify(sel));
          } else if (key === 'runFlow' && value && typeof value === 'object') {
            walk((value as { commands?: unknown }).commands);
          }
        }
      }
    };
    walk(steps);
    expect(idOnly, 'a form-exit dialog button must always be matched by id AND text').toEqual([]);
  });

  it('the dismissal consumes no back — the ace#1848 budget is untouched', () => {
    // The flow that clears the dialog then presses back from the post-exit
    // landing, which reproduces byte-for-byte the sequence #2227 proved
    // on-device (dialog tapped away, then the 5-back prefix walked green).
    expect(collectGuardedBackFlows(parseSteps(yaml)).length).toBe(5);
  });

  it('the invariant is NON-VACUOUS — a bare back loop is rejected', () => {
    const preFix = [
      'appId: org.commcare.dalvik',
      '---',
      '- runFlow:',
      '    when:',
      '      notVisible:',
      `        id: "${map['home-jobs-list'].value}"`,
      '    commands:',
      '      - pressKey: back',
      '      - waitForAnimationToEnd:',
      '          timeout: 3000',
      '',
    ].join('\n');
    const bodies = backFlowBodies(preFix);
    expect(bodies.length, 'the collector must see the pre-fix back flow').toBe(1);
    expect(
      bodies[0].some(isDialogDismissal),
      'the pre-ace#2227 shape carried no dismissal — the predicate must say so',
    ).toBe(false);
  });
});

describe('deliver-form-walk.yaml composes the case list in the right ORDER (ace#1138)', () => {
  const yaml = readRecipeAt('deliver-form-walk.yaml', CASE_LIST_APK);

  it('hands off to deliver-case-select BEFORE the Level-2 form-row branches', () => {
    // CommCare collects the CASE BEFORE THE FORM:
    //   module row -> case list -> detail -> CONTINUE -> form list -> form
    // so the case handoff must sit between Level 1 and Level 2. Live-proven
    // 2026-08-01: with the handoff placed AFTER Level 2 the walk selected the
    // case correctly and then stalled on the untapped form list, because
    // Level 2 had already run and skipped (its `visible: <menu>` guard is
    // false while the case list is up).
    const handoffIdx = yaml.indexOf('file: deliver-case-select.yaml');
    expect(handoffIdx, 'expected deliver-form-walk to compose deliver-case-select').toBeGreaterThan(
      -1,
    );

    // Anchor on content rather than a comment: this screenshot is taken inside
    // Level-2 branch 2a, so it marks where the form-row handling begins.
    // Prefix match, not an exact one: the capture now carries the ace#1651
    // per-invocation discriminator (`...-form-list${WALK_LABEL}`).
    const level2Idx = yaml.indexOf('takeScreenshot: "deliver-form-walk-form-list');
    expect(level2Idx, 'expected the Level-2 form-list screenshot').toBeGreaterThan(-1);

    expect(
      handoffIdx,
      'the case-select handoff must precede the Level-2 form-row branches — CommCare ' +
        'shows the case list BEFORE the form list (ace#1138)',
    ).toBeLessThan(level2Idx);
  });

  it('guards the handoff so non-case (registration) modules are unaffected', () => {
    const containerId = selectorMap(CASE_LIST_APK).selectors['case-list-container'].value;
    expect(yaml).toMatch(
      new RegExp(
        `when:\\s*\\n\\s*visible:\\s*\\n\\s*id: "${escapeRe(containerId)}"[\\s\\S]*?` +
          'file: deliver-case-select\\.yaml',
      ),
    );
  });
});

/**
 * dimagi-internal/ace#1191 — the canonical two-leg Deliver sequence in
 * `app-test-cases` cannot execute, and nothing said so.
 *
 * This runs the chain linter over the REAL palette files rather than a
 * fixture, so the assertion tracks what is actually checked in. The palette
 * entry that fixes the gap (`deliver-home-reentry.yaml`) needs live-device
 * validation and is deliberately not in this change — what ships is the
 * preventer, so the SKILL cannot go back to teaching a sequence whose own
 * recipes do not meet.
 */
describe('two-leg Deliver chain continuity (#1191)', () => {
  const read = (name: string) => readFileSync(`${STATIC_DIR}${name}`, 'utf8');

  it('the un-bridged two-leg sequence does NOT connect', async () => {
    const { checkChainContinuity } = await import('../../../lib/recipe-state-contract.js');
    const r = checkChainContinuity([
      { recipe: 'deliver-form-walk.yaml', text: read('deliver-form-walk.yaml') },
      { recipe: 'form-submit.yaml', text: read('form-submit.yaml') },
      { recipe: 'deliver-form-walk.yaml', text: read('deliver-form-walk.yaml') },
    ]);
    expect(r.ok, 'if this ever passes un-bridged, the palette changed — re-read #1191').toBe(false);
  });

  it('form-submit is the step that cannot be shown to land anywhere', async () => {
    const { parseStateContract } = await import('../../../lib/recipe-state-contract.js');
    const c = parseStateContract(read('form-submit.yaml'));
    // Its header says "Post-state: depends on the form ... Deliver forms (TBD)".
    expect(c.postIsUndetermined).toBe(true);
  });

  it('deliver-form-walk requires the Deliver home, which is why the gap bites', async () => {
    const { parseStateContract, anchorsIn } = await import('../../../lib/recipe-state-contract.js');
    const c = parseStateContract(read('deliver-form-walk.yaml'));
    expect(anchorsIn(c.pre)).toEqual(expect.arrayContaining(['deliver-home-job-card']));
  });
});

/**
 * dimagi-internal/ace#1291 — `form-advance.yaml` tapped `nav_btn_next` and
 * THEN took its screenshot, so every frame was saved under the name of the
 * screen it had just LEFT while showing the one it advanced TO.
 *
 * Verified visually on bednet-check-2-visit/20260814-0357, Learn leg:
 *
 *   journey-learn-m1-intro.png        held the b1 question, not the intro
 *   journey-learn-m2-t2-payment.png   held t3, not t2
 *
 * — a systematic one-screen offset across all 8 teaching screens and every
 * `*-answered` step.
 *
 * It matters because the manifest is the input contract for
 * `training-flw-guide` and `training-deck-generate`, both of which caption
 * slides and steps BY STEP NAME. A deck built from that manifest asserts the
 * wrong screen for every advance-derived frame — the ace#866 class (presenting
 * frames as moments they are not), and invisible unless someone opens the
 * PNGs. Capturing first also means the FIRST screen of a form is finally
 * captured under its own name.
 */
describe('form-advance captures BEFORE it advances (#1291)', () => {
  const steps = () => {
    const text = readFileSync(`${STATIC_DIR}form-advance.yaml`, 'utf8');
    const body = text.split(/^---$/m).slice(1).join('---');
    return parseYaml(body) as Array<Record<string, unknown>>;
  };

  it('takeScreenshot is the FIRST step, before any tap', () => {
    const s = steps();
    expect(Object.keys(s[0])[0]).toBe('takeScreenshot');
  });

  it('the tap comes after the capture', () => {
    const s = steps();
    const shot = s.findIndex((x) => 'takeScreenshot' in x);
    const tap = s.findIndex((x) => 'tapOn' in x);
    expect(shot).toBeGreaterThanOrEqual(0);
    expect(tap).toBeGreaterThan(shot);
  });

  it('still binds the caller-supplied name (the ace#1033 guard is intact)', () => {
    const s = steps();
    expect(s[0].takeScreenshot).toBe('${SCREENSHOT_NAME}');
  });

  it('still advances via the resource-id selector, not a text match', () => {
    const raw = readFileSync(`${STATIC_DIR}form-advance.yaml`, 'utf8');
    expect(raw).toMatch(/\$\{SELECTOR:form-nav-next\}/);
  });
});

// ---------------------------------------------------------------------------
// Tile-discovery scroll budget parity (dimagi-internal/ace#1289).
//
// The defect #1289 names is DRIFT, not a wrong number. connect-claim-opp.yaml
// was recalibrated by #647 (2026-06-01) and again by #800; connect-resume-opp
// .yaml received neither and sat on the pre-#647 defaults (timeout 20000,
// visibilityPercentage 60, no explicit speed) for two and a half months. Two
// recipes that solve the same problem — find the target opp's tile in an
// unbounded, ever-growing list — silently diverged, and only the un-tuned one
// failed.
//
// So the invariant is not "the numbers are >= X" alone; it is "both recipes
// carry the SAME budget". A future tuner who raises one and forgets the other
// fails here.
//
// Direction note, because it is counter-intuitive and was got wrong once:
// raising `speed` does NOT buy depth. A faster fling overshoots the matcher
// between samples, so depth is bought with `timeout`. #1289 lowered speed
// 80 -> 40 and raised timeout 40000 -> 120000; that pair is the live-proven
// one (bednet-check-2-visit/20260814-0357).
// ---------------------------------------------------------------------------
// The live-proven tile-discovery budget. ONE constant, asserted by
// identity against every tile scroll in every tile-finding recipe.
//
// Parity used to be INFERRED (`new Set(budgets).size === 1`), which would
// have passed if a future tuner changed BOTH recipes to a non-proven pair.
// Naming the triple makes the budget structural: a change to it is a change
// to this line, reviewed as such, and has to cite its own device evidence.
//
// Provenance: run on-device 2026-08-14, bednet-check-2-visit/20260814-0357.
// The scroll reported COMPLETED, the assert COMPLETED, and the Learn leg
// then walked green (Connect: learn_complete: true).
const LIVE_PROVEN_TILE_BUDGET = { speed: 40, timeout: 120000, visibility: 30 };

describe('tile-discovery scroll budgets stay in lockstep (#1289)', () => {
  const RECIPES = ['connect-claim-opp.yaml', 'connect-resume-opp.yaml'];

  /**
   * Every `scrollUntilVisible` that hunts the run-id tile, with its budget.
   *
   * Split-on-keyword rather than one big lookahead regex. The original form
   * bounded each block with a fixed `[\s\S]{0,400}` window, which is a
   * silent-zero-match hazard the moment blocks get nested (the #1289
   * fallback re-hunt lives inside a `runFlow`, adding indentation and two
   * more keys) — and widening the window instead lets one block reach
   * FORWARD into the next block's matcher and mis-attribute a budget.
   * Splitting has neither failure mode, and the match count is asserted
   * explicitly below so an empty set can never read as a pass.
   */
  function tileScrolls(yamlText: string) {
    const out: { speed: number; timeout: number; visibility: number }[] = [];
    // Comment prose in these recipes legitimately quotes keys
    // (`# WHY `direction: UP` ...`, `# `optional: true` ...`), so strip it.
    const code = yamlText
      .split('\n')
      .filter((line) => !line.trimStart().startsWith('#'))
      .join('\n');

    for (const raw of code.split(/scrollUntilVisible:/).slice(1)) {
      // One block ends where the next step (`- ...`) or a column-0 line begins.
      const body: string[] = [];
      for (const line of raw.split('\n')) {
        if (/^\s*-\s/.test(line)) break;
        if (line.trim() !== '' && /^\S/.test(line)) break;
        body.push(line);
      }
      const blk = body.join('\n');
      // Only the run-id hunts. The fallback's section anchor
      // ("New Opportunities") is a different step with a different contract:
      // it deliberately omits `centerElement`, so it must not be judged here.
      if (!/text:\s*"\.\*\$\{OPP_RUN_ID\}\.\*"/.test(blk)) continue;
      out.push({
        speed: Number(blk.match(/speed:\s*(\d+)/)?.[1] ?? NaN),
        timeout: Number(blk.match(/timeout:\s*(\d+)/)?.[1] ?? NaN),
        visibility: Number(blk.match(/visibilityPercentage:\s*(\d+)/)?.[1] ?? NaN),
      });
    }
    return out;
  }

  it('every tile scroll declares an explicit budget (no silent Maestro defaults)', () => {
    // The pre-#647 resume recipe omitted `speed` entirely, which is how it
    // drifted invisibly — an absent key reads as "fine" in review.
    for (const r of RECIPES) {
      const scrolls = tileScrolls(readRecipe(r));
      expect(scrolls.length, `${r}: expected at least one run-id tile scroll`).toBeGreaterThan(0);
      scrolls.forEach((s, i) => {
        expect(s.speed, `${r} scroll ${i}: missing explicit speed`).not.toBeNaN();
        expect(s.timeout, `${r} scroll ${i}: missing explicit timeout`).not.toBeNaN();
        expect(s.visibility, `${r} scroll ${i}: missing explicit visibilityPercentage`).not.toBeNaN();
      });
    }
  });

  it('every tile scroll equals the ONE live-proven budget constant', () => {
    // Stronger than the parity check this replaces. Parity alone
    // (`new Set(budgets).size === 1`) would pass if a future tuner changed
    // BOTH recipes to a pair no device has ever run. Identity against a
    // single named constant makes the budget structural: it is one line,
    // and moving it is a reviewable act that must carry its own evidence.
    for (const r of RECIPES) {
      const scrolls = tileScrolls(readRecipe(r));
      expect(scrolls.length, `${r}: expected at least one run-id tile scroll`).toBeGreaterThan(0);
      scrolls.forEach((s, i) => {
        expect(
          s,
          `${r} scroll ${i}: every tile-finding scroll must carry LIVE_PROVEN_TILE_BUDGET. ` +
            `#1289: resume-opp missed the #647 recalibration entirely because nothing pinned ` +
            `the two recipes together, and nothing pinned either to a device-observed value.`,
        ).toEqual(LIVE_PROVEN_TILE_BUDGET);
      });
    }
  });

  it('every tile-finding recipe has a fallback re-hunt after its primary scroll', () => {
    // ace#1289 second clause. The primary scroll is O(unbounded invite
    // list) and the list grows one card per /ace:run — accepted
    // OpportunityAccess rows are unprunable (lib/invite-pruning.ts:88-91),
    // so a single fixed budget re-exhausts on a schedule. Each recipe
    // therefore gets a second, guarded pass.
    for (const r of RECIPES) {
      const yaml = readRecipe(r);
      const code = yaml
        .split('\n')
        .filter((line) => !line.trimStart().startsWith('#'))
        .join('\n');

      // (1) The PRIMARY run-id scroll is optional, so an exhausted budget
      //     reaches the fallback instead of aborting the flow.
      const primaryIdx = code.search(
        /-\s*scrollUntilVisible:\s*\n\s*element:\s*\n\s*text: "\.\*\$\{OPP_RUN_ID\}\.\*"/,
      );
      expect(primaryIdx, `${r}: expected a primary run-id scroll`).toBeGreaterThan(-1);
      const primaryBlock = code.slice(primaryIdx).split(/\n-\s/)[0];
      expect(
        primaryBlock,
        `${r}: the primary tile scroll must be \`optional: true\` — otherwise an exhausted ` +
          `budget aborts the flow and the fallback re-hunt is unreachable`,
      ).toMatch(/optional: true/);

      // (2) A runFlow guarded on the tile being ABSENT follows it.
      const fallbackIdx = code.indexOf('- runFlow:', primaryIdx);
      expect(fallbackIdx, `${r}: expected a fallback runFlow after the primary scroll`).toBeGreaterThan(-1);
      const fallback = code.slice(fallbackIdx).split(/\n#/)[0];
      expect(
        fallback,
        `${r}: the fallback must be guarded on \`notVisible\` of the run-id tile — ` +
          `an unguarded second scroll would run on the happy path and destroy the centering (#800)`,
      ).toMatch(/when:\s*\n\s*notVisible:\s*\n\s*text: "\.\*\$\{OPP_RUN_ID\}\.\*"/);

      // (3) …and it re-hunts the run-id tile inside that guard.
      expect(
        fallback.split(/commands:/)[1] ?? '',
        `${r}: the fallback body must contain a second run-id scrollUntilVisible`,
      ).toMatch(/scrollUntilVisible:[\s\S]*?text: "\.\*\$\{OPP_RUN_ID\}\.\*"/);
    }
  });

  it('the final run-id scroll is the last viewport-moving step before the branch guards', () => {
    // The #800 / 2026-07-29 invariant this change is closest to breaking:
    // whatever scrolls last must leave the whole card (title + CTA) in the
    // viewport, or the card-scoped `below:` / `childOf` guards evaluate
    // false and the recipe SKIPs on a perfectly claimable tile.
    for (const r of RECIPES) {
      const code = readRecipe(r)
        .split('\n')
        .filter((line) => !line.trimStart().startsWith('#'))
        .join('\n');

      // The first guard that scopes itself to this run's tile — i.e. the
      // start of the branch region the centering must survive into.
      let guardIdx = -1;
      for (const m of code.matchAll(/-\s*runFlow:/g)) {
        const when = code.slice(m.index!).split(/commands:/)[0];
        if (/\$\{OPP_RUN_ID\}/.test(when) && !/notVisible:/.test(when)) {
          guardIdx = m.index!;
          break;
        }
      }
      expect(guardIdx, `${r}: expected a card-scoped branch guard`).toBeGreaterThan(-1);

      const pre = code.slice(0, guardIdx);
      const lastScrollIdx = pre.lastIndexOf('scrollUntilVisible:');
      expect(lastScrollIdx, `${r}: expected a tile scroll before the branch guards`).toBeGreaterThan(-1);

      const lastScroll = pre.slice(lastScrollIdx);
      expect(
        lastScroll,
        `${r}: the last scroll before the branch guards must hunt the run-id tile`,
      ).toMatch(/text: "\.\*\$\{OPP_RUN_ID\}\.\*"/);
      expect(
        lastScroll,
        `${r}: the last scroll before the branch guards must set \`centerElement: true\` (#800)`,
      ).toMatch(/centerElement: true/);

      const after = pre.slice(lastScrollIdx + 'scrollUntilVisible:'.length);
      expect(
        after,
        `${r}: nothing may scroll/swipe between the centered run-id scroll and the branch guards`,
      ).not.toMatch(/(scrollUntilVisible|swipe|scroll):/);
    }
  });

  it('the budget is the live-proven one, and speed is not raised to buy depth', () => {
    const all = RECIPES.flatMap((r) => tileScrolls(readRecipe(r)));
    for (const s of all) {
      expect(
        s.timeout,
        'depth is bought with TIME: >=120s, live-proven on bednet-check-2-visit/20260814-0357',
      ).toBeGreaterThanOrEqual(120000);
      expect(
        s.speed,
        'a faster fling overshoots the matcher between samples — speed must stay <=40',
      ).toBeLessThanOrEqual(40);
      expect(
        s.visibility,
        'a wrapped multi-line title may never present 60% of itself; <=30 keeps it matchable',
      ).toBeLessThanOrEqual(30);
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────
// CLASS-LEVEL PREVENTER — a Learn finalize/re-entry PAIR must agree on the
// surface between them, and the skill must name the discriminator
//
// dimagi-internal/ace#1566 (the finalize half of #1071). `app-test-cases`
// carried two sibling sections that disagreed. § Suite re-entry between
// modules branched on `get_form().post_submit` (that was the #1071 fix);
// § Multi-screen content forms prescribed `content-form-finish.yaml`
// UNCONDITIONALLY. But `content-form-finish.yaml` guards its whole bounded
// advance loop on `notVisible: learn-home-start-tile` and terminates on
// `assertVisible: learn-home-start-tile` — a home-grid surface that is
// simply not where a `post_submit: previous` form (Nova's default) lands.
// It finalizes to the module's own form list, one level inside the suite.
//
// Cost: the walk burns its 12 bounded advance slots doing nothing and dies
// on `Assertion is false: "Start" is visible` — Learn never reaches 100%,
// Connect never unlocks Deliver, Phase 6 lands `verdict: blocked` with zero
// Deliver screenshots. Live on bednet-check-2-visit/20260820-0832 (2
// modules, 5 forms, all `previous`); the re-entry half of the same
// signature was live on spark-facilitator/20260728-1338 (#1071).
//
// The prose fix is the instance fix. THIS is the class fix, and it is
// DERIVED from the palette rather than restated:
//
//   1. A finalize recipe's EXIT anchor is its LAST ${SELECTOR:…}; a
//      re-entry recipe's ENTRY anchor is its FIRST. A composed pair is
//      correct iff those two anchors are the same surface. Any yaml block
//      in the skill that chains a mismatched pair is the #1071/#1566 bug,
//      whichever half is wrong.
//   2. The home-anchored finalize is only ever correct for one value of
//      `post_submit`, so any section prescribing it must name the field AND
//      name the counterpart recipe — otherwise an author reading that
//      section alone routes a `previous` app into a recipe that cannot
//      terminate, which is exactly what happened.
//
// Adding a third Learn shape = add its finalize/re-entry pair to the
// palette; the derivation picks it up and this stays honest.
// ─────────────────────────────────────────────────────────────────────────
describe('home-anchored finalize is post_submit-gated (ace#1566)', () => {
  const SKILL_PATH = fileURLToPath(
    new URL('../../../skills/app-test-cases/SKILL.md', import.meta.url),
  );
  const skill = readFileSync(SKILL_PATH, 'utf8');

  const FINALIZE_RECIPES = ['content-form-finish.yaml', 'content-form-finish-to-suite.yaml'];
  const REENTRY_RECIPES = ['learn-suite-reentry.yaml', 'learn-suite-reentry-from-module.yaml'];

  /** Every selector placeholder in a palette file, comments stripped, in order. */
  function selectorRefs(filename: string): string[] {
    const body = stripComments(readFileSync(`${STATIC_DIR}${filename}`, 'utf8'));
    return [...body.matchAll(/\$\{SELECTOR:([a-z0-9-]+)\}/g)].map((m) => m[1]);
  }

  /** Where the recipe leaves the device: its last selector reference. */
  const exitAnchor = (f: string) => selectorRefs(f).at(-1)!;
  /** What the recipe expects on entry: its first selector reference. */
  const entryAnchor = (f: string) => selectorRefs(f)[0];

  it('the two finalize recipes leave the device on DIFFERENT surfaces (sanity)', () => {
    expect(exitAnchor('content-form-finish.yaml')).toBe('learn-home-start-tile');
    expect(exitAnchor('content-form-finish-to-suite.yaml')).toBe('learn-suite-menu');
  });

  it('the two re-entry recipes expect DIFFERENT surfaces on entry (sanity)', () => {
    expect(entryAnchor('learn-suite-reentry.yaml')).toBe('learn-home-start-tile');
    expect(entryAnchor('learn-suite-reentry-from-module.yaml')).toBe('learn-suite-menu');
  });

  it('every finalize-to-re-entry pair the skill composes agrees on the surface between them', () => {
    const blocks = [...skill.matchAll(/```yaml\n([\s\S]*?)```/g)].map((m) => m[1]);
    const composed = (block: string, recipe: string) => block.includes(`file: ${recipe}`);

    let checked = 0;
    for (const block of blocks) {
      const finalize = FINALIZE_RECIPES.filter((r) => composed(block, r));
      const reentry = REENTRY_RECIPES.filter((r) => composed(block, r));
      if (finalize.length === 0 || reentry.length === 0) continue;

      expect(
        finalize.length,
        `a yaml block composes two finalize recipes (${finalize.join(', ')}) — one block, one shape`,
      ).toBe(1);
      expect(
        reentry.length,
        `a yaml block composes two re-entry recipes (${reentry.join(', ')}) — one block, one shape`,
      ).toBe(1);

      checked += 1;
      expect(
        entryAnchor(reentry[0]),
        `${finalize[0]} leaves the device on \`${exitAnchor(finalize[0])}\`, but the ` +
          `${reentry[0]} chained after it opens by waiting on ` +
          `\`${entryAnchor(reentry[0])}\`. That wait can never fire — this is the ` +
          'ace#1071 / ace#1566 hang. Pair the finalize and re-entry halves that share a ' +
          'surface, and pick BOTH from `get_form().post_submit`.',
      ).toBe(exitAnchor(finalize[0]));
    }

    expect(
      checked,
      'no yaml block in app-test-cases composes a finalize + re-entry pair — the ' +
        'per-module Learn loop template has moved or been deleted; re-point this rail',
    ).toBeGreaterThanOrEqual(2);
  });

  it('every section prescribing the home-anchored finalize names post_submit and its counterpart', () => {
    // Split on markdown headings of any depth; a "prescription" is a runFlow
    // composition (`file: <recipe>`), not a passing mention in a palette list.
    const sections = skill.split(/\n(?=#{2,6} )/);
    const prescribing = sections.filter((s) => s.includes('file: content-form-finish.yaml'));

    expect(
      prescribing.length,
      'no section composes content-form-finish.yaml — the rail has lost its target',
    ).toBeGreaterThan(0);

    for (const section of prescribing) {
      const heading = section.split('\n')[0].trim();
      expect(
        section,
        `${heading}: composes the home-anchored \`content-form-finish.yaml\` without naming ` +
          '`post_submit`. It only terminates on a `post_submit: module` app; on `previous` ' +
          "(Nova's default) the finalize lands on the module form list and the recipe's " +
          'terminal home assert cannot fire (ace#1566).',
      ).toContain('post_submit');
      expect(
        section,
        `${heading}: names the home-anchored finalize but not the \`previous\` counterpart ` +
          '`content-form-finish-to-suite.yaml`, so an author reading this section alone has ' +
          'nowhere to route a `post_submit: previous` app (ace#1566).',
      ).toContain('content-form-finish-to-suite.yaml');
    }
  });
});

describe('deliver-form-walk per-invocation frame names (dimagi-internal/ace#1651)', () => {
  // The palette is invoked TWICE in one recipe on every register-then-followup
  // Deliver smoke (the shape ace#1138 established as necessary for a
  // case-bound payable unit). Its three fixed captures used to write the same
  // three filenames on both legs, so leg B silently overwrote leg A's frames.
  //
  // Measured on bednet-check-2-visit/20260825-1310 (ACE 0.13.987, a PASSING
  // run): stdout reported all three captures COMPLETED in each leg, and
  // exactly one file of each name survived carrying leg B's `takenAt`. The
  // only frames that survived were the two whose names interpolate
  // `${MODULE_NAME}` — i.e. the ones that already had a discriminator.
  //
  // Per CLAUDE.md's device-truth vs unit-test split, this is the UNIT-TEST
  // side: the filename derivation is deterministic string handling, and
  // nothing here changes what is sent to, or matched against, the device.

  const raw = readFileSync(`${STATIC_DIR}deliver-form-walk.yaml`, 'utf8');

  /** Every `takeScreenshot:` NAME TEMPLATE in the recipe body, in order. */
  function screenshotTemplates(yaml: string): string[] {
    return yaml
      .split('\n')
      .filter((l) => !/^\s*#/.test(l))
      .map((l) => l.match(/^\s*-\s+takeScreenshot:\s*(?:"([^"]*)"|'([^']*)'|([^\s#]+))\s*$/))
      .filter((m): m is RegExpMatchArray => m !== null)
      .map((m) => m[1] ?? m[2] ?? m[3]);
  }

  /**
   * Maestro's REAL interpolation semantics: `${...}` is evaluated by a JS
   * engine, so an UNBOUND variable is the JS value `undefined` and
   * stringifies to the literal text `undefined` — NOT the empty string.
   *
   * This helper used to hardcode `?? ''`, i.e. it ASSERTED the assumption the
   * #1651 fix was built on instead of testing it. That is precisely why a
   * verified-looking fix shipped a live defect (ace#1668): every test below
   * agreed with the recipe because both were wrong in the same way. The
   * `undefined` here is corroborated twice over — by the frames on disk from
   * hh-poverty-targeting/20260824-1404, and by the independent Maestro-source
   * reading already recorded in `PALETTE_REQUIRED_SCREENSHOT_ENV`'s header.
   */
  const MAESTRO_UNBOUND = 'undefined';
  function expand(template: string, env: Record<string, string>): string {
    return template.replace(
      /\$\{([A-Z0-9_]+)\}/g,
      (_m, k: string) => env[k] ?? MAESTRO_UNBOUND,
    );
  }

  const templates = screenshotTemplates(raw);

  it('takes screenshots at all (the invariant below is non-vacuous)', () => {
    expect(templates.length).toBeGreaterThanOrEqual(4);
  });

  it('every capture carries the ${WALK_LABEL} discriminator', () => {
    for (const t of templates) {
      expect(t, `capture "${t}" has no per-invocation discriminator`).toContain('${WALK_LABEL}');
    }
  });

  it('two invocations with distinct WALK_LABELs produce DISJOINT frame names', () => {
    // The exact two legs of the run that surfaced this.
    const legA = templates.map((t) =>
      expand(t, { MODULE_NAME: 'Register household', WALK_LABEL: '-register' }),
    );
    const legB = templates.map((t) =>
      expand(t, { MODULE_NAME: 'Follow-up spot-check', WALK_LABEL: '-followup' }),
    );
    expect(new Set(legA).size).toBe(legA.length);
    expect(new Set(legB).size).toBe(legB.length);
    for (const name of legA) {
      expect(legB, `"${name}" is written by BOTH legs — leg B overwrites leg A`).not.toContain(
        name,
      );
    }
  });

  it('stays disjoint even when both legs walk the SAME module', () => {
    // WALK_LABEL, not MODULE_NAME, is what has to carry the distinction —
    // otherwise the module-row capture (which interpolates MODULE_NAME)
    // silently re-collides the moment two legs share a module.
    const legA = templates.map((t) => expand(t, { MODULE_NAME: 'Daily Visit', WALK_LABEL: '-first' }));
    const legB = templates.map((t) => expand(t, { MODULE_NAME: 'Daily Visit', WALK_LABEL: '-second' }));
    for (const name of legA) expect(legB).not.toContain(name);
  });

  it('an UNBOUND WALK_LABEL writes the literal string `undefined` (ace#1668)', () => {
    // THE REGRESSION TEST THAT WAS MISSING. #1651 shipped on the claim that an
    // unbound `${WALK_LABEL}` substitutes to the empty string, so a
    // single-invocation caller could keep binding nothing. The claim was
    // false, and nothing in the suite could tell — the only unbound case
    // tested went through an `expand()` helper that hardcoded that same
    // assumption. The next run's Deliver leg then wrote
    // `deliver-form-walk-form-listundefined.png` and three siblings
    // (hh-poverty-targeting/20260824-1404).
    //
    // This pins the real behaviour, so the ONLY way to get clean names is the
    // one the palette now mandates: bind it at every call site.
    const unbound = templates.map((t) => expand(t, { MODULE_NAME: 'Household poverty survey' }));
    expect(unbound).toEqual([
      'deliver-form-walk-module-listundefined',
      'deliver-form-walk-module-row-Household poverty surveyundefined',
      'deliver-form-walk-form-listundefined',
      'deliver-form-walk-form-questionundefined',
    ]);
  });

  it('is registered as a REQUIRED call-site binding, so unbound cannot ship', () => {
    // The consequence of the test above. An optional discriminator whose
    // unbound value is garbage is not optional — it is unenforced. The
    // palette-wide drift test pins the registry against the recipe; this pins
    // the specific entry that closes ace#1668.
    expect(PALETTE_INVOCATION_DISCRIMINATOR['deliver-form-walk.yaml']).toBe('WALK_LABEL');
    expect(PALETTE_REQUIRED_SCREENSHOT_ENV['deliver-form-walk.yaml']).toContain('WALK_LABEL');
  });

  it('every registered discriminator is also REQUIRED at the call site', () => {
    // Class-level preventer, not an instance fix. `PALETTE_INVOCATION_DISCRIMINATOR`
    // members are unbound-able env vars that land inside `takeScreenshot`
    // names; every one of them therefore renders as `undefined` when omitted,
    // and none of them can be defaulted in the subflow (ace#1033 precedence).
    // Registering a new discriminator without also requiring it at the call
    // site re-opens ace#1668 for the next palette.
    for (const [filename, key] of Object.entries(PALETTE_INVOCATION_DISCRIMINATOR)) {
      expect(
        PALETTE_REQUIRED_SCREENSHOT_ENV[filename] ?? [],
        `${filename}: \`${key}\` is a per-invocation discriminator but is not required at the call site — an omitted one interpolates to the literal \`undefined\` (ace#1668)`,
      ).toContain(key);
    }
  });

  it('a SINGLE-invocation caller gets clean names by binding one slug', () => {
    // The replacement for the retired "byte-identical when unbound" claim.
    // Nothing downstream pins the pre-#1651 literals (no skill, lib, manifest
    // schema or test outside this palette references them), so the contract
    // that matters is "no `undefined` in any frame name", and one bound slug
    // delivers it. The lint requires a NON-EMPTY binding, so `""` is not the
    // documented escape hatch — a slug is.
    const single = templates.map((t) =>
      expand(t, { MODULE_NAME: 'Household poverty survey', WALK_LABEL: '-deliver' }),
    );
    expect(single).toEqual([
      'deliver-form-walk-module-list-deliver',
      'deliver-form-walk-module-row-Household poverty survey-deliver',
      'deliver-form-walk-form-list-deliver',
      'deliver-form-walk-form-question-deliver',
    ]);
    for (const name of single) expect(name).not.toContain('undefined');
  });

  it('a bound WALK_LABEL never introduces a path separator into a frame name', () => {
    // `takeScreenshot` resolves its name as a file path, so a `/` becomes a
    // DIRECTORY (ace#1236). The collector flattens nested frames back into a
    // unique stepName, so nothing is lost — but the palette's own template
    // must not be the thing that introduces one.
    for (const name of templates.map((t) =>
      expand(t, { MODULE_NAME: 'Register household', WALK_LABEL: '-register' }),
    )) {
      expect(name).not.toContain('/');
      expect(name).not.toContain('\\');
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────
// CLASS-LEVEL PREVENTER — a widget-state-dependent LABEL anchor must cover
// EVERY state the widget actually ships
//
// dimagi-internal/ace#1879. `geopoint-record-location` was live-calibrated
// (#861) against an EMPTY geopoint field, where CommCare labels the capture
// button `RECORD LOCATION`. When the field already holds a value the SAME
// button reads `REPLACE LOCATION` — and a case-bound geopoint on a followup
// form is implicitly preloaded from the previous visit (ace#1809), so that
// is the normal state on every repeat visit to a longitudinal entity.
//
// Measured on spark-facilitator/20260828-0703 (2026-09-01, CommCare 2.63.2 /
// ACE_Pixel_API_34), journey `journey-deliver-followup-preload` — the 2nd
// meeting on case "Chilanga":
//
//   Scrolling DOWN until "RECORD LOCATION" is visible ... FAILED
//   No visible element found: "RECORD LOCATION"
//
// while the failure ui-dump carried
// `text="REPLACE LOCATION" class="android.widget.Button" ...
//  bounds="[49,1814][1031,1940]"` with no taps performed.
//
// Same shape as ace#1127 (menu containers anchored on one of two display
// modes), and the fix is the same: an alternation, which Maestro accepts
// because it matches `text:` as a regex. Widening is strictly non-narrowing
// — the RECORD branch matches exactly as it did before.
//
// This is the UNIT-TEST side of the CLAUDE.md device-truth split: the
// on-device truth (that the second label exists, and that the alternation
// taps it) was established live and is recorded in the row's `purpose:`;
// what is asserted here is that the map's value keeps covering both, which
// is deterministic string matching.

describe('geopoint capture-button anchors cover BOTH widget states (ace#1879)', () => {
  const selectorMapFiles = readdirSync(SELECTORS_DIR).filter((n) => n.endsWith('.yaml'));

  /** Every label CommCare has been OBSERVED to render on the geopoint capture button. */
  const KNOWN_GEOPOINT_LABELS = [
    'RECORD LOCATION', // empty field — live-calibrated 2026-07-13 (#861)
    'REPLACE LOCATION', // field already holds a value — live-captured 2026-09-01 (#1879)
  ];

  const GEOPOINT_ROW = 'geopoint-record-location';

  it('the runtime-default map (2.63.2) still carries the geopoint row', () => {
    // Guards the trivially-green failure mode: a renamed/deleted row would
    // make every assertion below vacuous.
    const map = selectorMap('2.63.2');
    expect(
      map.selectors[GEOPOINT_ROW],
      `connect-2.63.2.yaml must define ${GEOPOINT_ROW} — every generated Deliver journey ` +
        'with a required geopoint field taps it (skills/app-test-cases § 4.5).',
    ).toBeDefined();
  });

  it.each(selectorMapFiles)(
    '%s: the geopoint capture-button matcher accepts every observed widget label',
    (filename) => {
      const map = parseYaml(readFileSync(`${SELECTORS_DIR}${filename}`, 'utf8')) as {
        selectors?: Record<string, { type?: string; value?: string }>;
      };
      const entry = map.selectors?.[GEOPOINT_ROW];
      // Not every APK map carries the row (2.62.0 predates #861). Nothing to
      // assert where the row does not exist.
      if (!entry) return;

      expect(
        entry.type,
        `${filename}: ${GEOPOINT_ROW} must stay a text matcher — the Button carries no ` +
          'resource-id, so a label alternation is the only anchor available.',
      ).toBe('text');

      // Maestro matches `text:` as a regex and requires a FULL match, so
      // assert the way Maestro would rather than by substring.
      const re = new RegExp(`^(?:${entry.value ?? ''})$`);
      const missing = KNOWN_GEOPOINT_LABELS.filter((label) => !re.test(label));

      expect(
        missing,
        `${filename}: ${GEOPOINT_ROW} = ${JSON.stringify(entry.value)} does not match ` +
          `[${missing.join(', ')}]. CommCare relabels the SAME button depending on whether ` +
          'the geopoint field already holds a value, and a case-bound geopoint on a followup ' +
          'form arrives preloaded from the previous visit (ace#1809) — so a single-label ' +
          'anchor passes on the first walk against a case and kills every walk after it ' +
          '(ace#1879). Use an alternation, e.g. "(RECORD|REPLACE) LOCATION".',
      ).toEqual([]);
    },
  );

  it.each(selectorMapFiles)(
    '%s: the geopoint matcher has not been widened into a catch-all',
    (filename) => {
      const map = parseYaml(readFileSync(`${SELECTORS_DIR}${filename}`, 'utf8')) as {
        selectors?: Record<string, { value?: string }>;
      };
      const entry = map.selectors?.[GEOPOINT_ROW];
      if (!entry) return;

      // The cheap way to satisfy the assertion above would be `.*`, which
      // would tap the first button on the screen. Pin the negative side:
      // unrelated on-screen labels from the same Evidence surface must NOT
      // match. (All four were present in the #1879 failure ui-dump.)
      const re = new RegExp(`^(?:${entry.value ?? ''})$`);
      const mustNotMatch = [
        'Capture the location of the meeting',
        'Location accuracy is good.',
        'TAKE PICTURE',
        'Community meeting record',
      ];
      const overmatched = mustNotMatch.filter((label) => re.test(label));
      expect(
        overmatched,
        `${filename}: ${GEOPOINT_ROW} = ${JSON.stringify(entry.value)} also matches ` +
          `[${overmatched.join(', ')}] — the anchor must name the button's labels, not ` +
          'everything on the Evidence screen.',
      ).toEqual([]);
    },
  );
});

// ─────────────────────────────────────────────────────────────────────────
// dimagi-internal/ace#2797 — deliver-form-walk on a MIXED module
//
// A module that holds a REGISTRATION form and a FOLLOWUP form (`Groups` =
// `Register group` + `Add member`, group-payment-test/20261007-1700, APK
// 2.64.0) walks: module row -> the module's own form grid (a SECOND
// MenuActivity) -> followup form row -> case list -> form. Two defects broke
// it: the Level-1 positional fallback fired on the form grid (the menu was
// still up and the module name was only in the action bar) and tapped
// `Register group`; and the only case-list handoff sat BEFORE the form row.
//
// The screen order below is the one OBSERVED on device by the recovery
// recipe on that run (tap Groups -> tap Add member by name below the menu ->
// deliver-case-select -> form-nav-next visible), not inferred. What this
// block proves is the deterministic part downstream of that: given those
// screens, does the palette's guard logic tap the right things in the right
// order? It does that by EXECUTING the parsed step tree against a screen
// model, with Maestro's `when:` semantics (visible AND notVisible must both
// hold; text is a full-match regex; an unbound ${VAR} is the literal
// `undefined`, ace#1668).
// ─────────────────────────────────────────────────────────────────────────

type SimRow = { label: string; to: string };
type SimScreen = {
  menu?: boolean;
  rows?: SimRow[];
  buttons?: Record<string, string>;
  /** Present when the case list is on screen: the screen a case select lands on. */
  caseListTo?: string;
  /** Present when a form question is on screen: the form's title. */
  form?: string;
};

const SIM_MENU = '${SELECTOR:deliver-suite-menu}';
const SIM_CASE_LIST = '${SELECTOR:case-list-container}';
const SIM_FORM_NEXT = '${SELECTOR:form-nav-next}';

type SimFlow = {
  when?: Record<string, Record<string, unknown>>;
  commands?: PaletteStep[];
  file?: string;
};

function simulateDeliverWalk(
  steps: PaletteStep[],
  screens: Record<string, SimScreen>,
  start: string,
  env: Record<string, string>,
): { screen: string; caseSelects: number } {
  let cur = start;
  let caseSelects = 0;
  const sub = (s: string) =>
    s.replace(/\$\{([A-Z_]+)\}/g, (_m, k: string) => env[k] ?? 'undefined');
  const full = (pattern: string, label: string) => new RegExp(`^(?:${pattern})$`).test(label);
  const scr = () => screens[cur];

  const holds = (sel: Record<string, unknown>): boolean => {
    const s = scr();
    if (typeof sel.id === 'string') {
      if (sel.id === SIM_MENU) return !!s.menu;
      if (sel.id === SIM_CASE_LIST) return s.caseListTo !== undefined;
      if (sel.id === SIM_FORM_NEXT) return s.form !== undefined;
      throw new Error(`simulator: unmodelled id ${sel.id}`);
    }
    const text = sub(String(sel.text));
    const below = (sel.below as { id?: string } | undefined)?.id;
    if (below !== undefined) {
      if (below !== SIM_MENU) throw new Error(`simulator: unmodelled below ${below}`);
      return !!s.menu && (s.rows ?? []).some((r) => full(text, r.label));
    }
    return (
      (s.rows ?? []).some((r) => full(text, r.label)) ||
      Object.keys(s.buttons ?? {}).some((b) => full(text, b))
    );
  };

  const tap = (sel: Record<string, unknown>): void => {
    const s = scr();
    if (typeof sel.id === 'string' && /row_txt/.test(sel.id) && sel.text === undefined) {
      const first = (s.rows ?? [])[0];
      if (!first) throw new Error(`simulator: Element not found: row_txt on ${cur}`);
      cur = first.to;
      return;
    }
    const text = sub(String(sel.text));
    const row = (s.rows ?? []).find((r) => full(text, r.label));
    if (row) {
      cur = row.to;
      return;
    }
    const btn = Object.entries(s.buttons ?? {}).find(([b]) => full(text, b));
    if (!btn) throw new Error(`simulator: Element not found: "${text}" on ${cur}`);
    cur = btn[1];
  };

  const run = (list: PaletteStep[] | undefined): void => {
    for (const step of list ?? []) {
      const [key, value] = Object.entries(step)[0];
      if (key === 'takeScreenshot' || key === 'waitForAnimationToEnd') continue;
      if (key === 'tapOn') {
        tap(value as Record<string, unknown>);
      } else if (key === 'extendedWaitUntil') {
        const v = (value as { visible: Record<string, unknown> }).visible;
        if (!holds(v)) {
          throw new Error(`simulator: timed out waiting for ${JSON.stringify(v)} on ${cur}`);
        }
      } else if (key === 'runFlow') {
        const rf = value as SimFlow;
        if (rf.when) {
          if (rf.when.visible && !holds(rf.when.visible)) continue;
          if (rf.when.notVisible && holds(rf.when.notVisible)) continue;
        }
        if (rf.file === 'deliver-case-select.yaml') {
          const to = scr().caseListTo;
          if (to === undefined) throw new Error(`simulator: case select with no case list on ${cur}`);
          if (!env.CASE_NAME) throw new Error('simulator: case select with CASE_NAME unbound');
          caseSelects++;
          cur = to;
        } else if (rf.file) {
          throw new Error(`simulator: unmodelled subflow ${rf.file}`);
        } else {
          run(rf.commands);
        }
      } else {
        throw new Error(`simulator: unmodelled command ${key}`);
      }
    }
  };

  run(steps);
  return { screen: cur, caseSelects };
}

/** The group-payment-test/20261007-1700 Deliver app, as observed on device. */
const MIXED_APP: Record<string, SimScreen> = {
  home: { buttons: { Start: 'modules' } },
  modules: {
    menu: true,
    rows: [
      { label: 'Groups', to: 'groupsGrid' },
      { label: 'Variant A sessions', to: 'varACases' },
    ],
  },
  // The SECOND MenuActivity: the module's own form grid. `Groups` is now only
  // in the action bar, so it is not a row below the menu.
  groupsGrid: {
    menu: true,
    rows: [
      { label: 'Register group', to: 'formRegisterGroup' },
      { label: 'Add member', to: 'addMemberCases' },
    ],
  },
  addMemberCases: { caseListTo: 'formAddMember' },
  varACases: { caseListTo: 'varAForms' },
  varAForms: { menu: true, rows: [{ label: 'Group session (A)', to: 'formSessionA' }] },
  formRegisterGroup: { form: 'Register group' },
  formAddMember: { form: 'Add member' },
  formSessionA: { form: 'Group session (A)' },
};

describe('deliver-form-walk reaches a followup form in a MIXED module (ace#2797)', () => {
  const steps = parseSteps(readFileSync(`${STATIC_DIR}deliver-form-walk.yaml`, 'utf8'));
  const walk = (
    s: PaletteStep[],
    screens: Record<string, SimScreen>,
    env: Record<string, string>,
  ) => simulateDeliverWalk(s, screens, 'home', { WALK_LABEL: '', ...env });
  const mixedFollowup = {
    MODULE_NAME: 'Groups',
    FORM_NAME: 'Add member',
    CASE_NAME: 'Test group A .*',
  };

  it('opens Add member (not Register group) and crosses the case list after the form row', () => {
    const r = walk(steps, MIXED_APP, mixedFollowup);
    expect(r.screen).toBe('formAddMember');
    expect(r.caseSelects).toBe(1);
  });

  it('still opens the registration form of the same mixed module by name', () => {
    const r = walk(steps, MIXED_APP, { MODULE_NAME: 'Groups', FORM_NAME: 'Register group' });
    expect(r.screen).toBe('formRegisterGroup');
    expect(r.caseSelects).toBe(0);
  });

  it('a followup-only module still crosses its case list exactly once, before the form row', () => {
    const r = walk(steps, MIXED_APP, {
      MODULE_NAME: 'Variant A sessions',
      FORM_NAME: 'Group session .A.',
      CASE_NAME: 'Test group A .*',
    });
    expect(r.screen).toBe('formSessionA');
    expect(r.caseSelects).toBe(1);
  });

  it('legacy shapes are unchanged: unbound names, auto-skip, same-name form', () => {
    const legacy: Record<string, SimScreen> = {
      home: { buttons: { Start: 'modules' } },
      modules: {
        menu: true,
        rows: [
          { label: 'CBF Registration', to: 'formReg' },
          { label: 'Community Meeting Record', to: 'cmrForms' },
        ],
      },
      cmrForms: { menu: true, rows: [{ label: 'Community Meeting Record', to: 'formCmr' }] },
      formReg: { form: 'CBF Registration' },
      formCmr: { form: 'Community Meeting Record' },
    };
    expect(walk(steps, legacy, {}).screen, 'unbound -> first row, positionally').toBe('formReg');
    expect(walk(steps, legacy, { MODULE_NAME: 'CBF Registration' }).screen, 'auto-skip').toBe(
      'formReg',
    );
    expect(
      walk(steps, legacy, { MODULE_NAME: 'Community Meeting Record' }).screen,
      'same-name one-row form list',
    ).toBe('formCmr');
  });

  // Non-vacuity: undo each half of the fix on the REAL step tree and show the
  // simulator reproduces the device failure the issue was filed for.
  const unwrapLevel1Guard = (s: PaletteStep[]): PaletteStep[] =>
    s.map((step) => {
      const rf = (step as { runFlow?: SimFlow }).runFlow;
      const only = rf?.commands?.length === 1 ? rf.commands[0] : undefined;
      const inner = (only as { runFlow?: SimFlow } | undefined)?.runFlow;
      const innerText = JSON.stringify(inner?.commands ?? []);
      if (
        rf &&
        inner?.when?.notVisible?.text === '${FORM_NAME}' &&
        innerText.includes('row_txt') &&
        !innerText.includes('runFlow')
      ) {
        return { runFlow: { ...rf, commands: inner.commands } } as PaletteStep;
      }
      return step;
    });
  const dropLevel25 = (s: PaletteStep[]): PaletteStep[] => {
    const level2 = s.findIndex((st) => JSON.stringify(st).includes('deliver-form-walk-form-list'));
    return s.filter(
      (st, i) => !(i > level2 && JSON.stringify(st).includes('deliver-case-select.yaml')),
    );
  };

  it('control: without the Level-1 FORM_NAME guard the walk opens Register group (the device failure)', () => {
    const pre = unwrapLevel1Guard(steps);
    expect(JSON.stringify(pre)).not.toEqual(JSON.stringify(steps));
    expect(walk(pre, MIXED_APP, mixedFollowup).screen).toBe('formRegisterGroup');
  });

  it('control: without the Level-2.5 handoff the walk stalls on the case list', () => {
    const pre = dropLevel25(steps);
    expect(pre.length).toBe(steps.length - 1);
    expect(() => walk(pre, MIXED_APP, mixedFollowup)).toThrow(/timed out waiting/);
  });
});

describe('every fixed-name capturing palette is discriminated or single-invocation (ace#2182)', () => {
  // ace#1651 registered ONE palette (deliver-form-walk) in
  // PALETTE_INVOCATION_DISCRIMINATOR; the learn-suite-reentry pair and
  // deliver-case-select kept fixed names and an 18-invocation Learn walk kept
  // 1 frame of 18. This closes the SHAPE: a palette that captures a frame whose
  // name has no `${...}` interpolation must either be registered (so the lint
  // forces a distinct per-call suffix) or be declared here as invoked at most
  // once per journey recipe, with the reason. A new palette fails until it
  // picks one.
  const SINGLE_INVOCATION: Record<string, string> = {
    'connect-login.yaml': 'session sign-in, once at the top of a journey',
    'connect-claim-opp.yaml': 'claims the opp once per journey',
    'connect-resume-opp.yaml': 'opp-list -> Resume, once at the top of the Deliver journey',
    'learn-launch.yaml': 'the FIRST suite entry; between-module re-entry is learn-suite-reentry*',
    'deliver-launch.yaml': 'certificate -> Deliver home, once per Deliver journey',
    'deliver-sync.yaml': 'MANDATORY LAST step of a Deliver journey (app-test-cases)',
    'connect-messaging-open.yaml': 'opens the messaging channel once per messaging journey',
    'connect-messaging-reply.yaml': 'one reply per messaging journey',
    'connect-messaging-await.yaml': 'one await per messaging journey',
    // ace#3348: standalone Chrome journeys, each run once per field-page leg.
    'labs-field-page-count.yaml': 'one count per field-page journey (clearState Chrome)',
    'labs-field-page-offline.yaml': 'the offline leg, once per journey',
    'labs-field-page-offline-entry.yaml': 'the offline leg on images with no Airplane tile, once per journey',
    'labs-field-page-reconnect-entry.yaml': 'the reconnect leg on images with no Airplane tile, once per journey',
    'labs-field-page-photo.yaml': 'one photo count per journey (the camera app round trip)',
    'labs-field-page-reconnect.yaml': 'the reconnect leg, once per journey',
  };

  const files = readdirSync(STATIC_DIR).filter((n) => n.endsWith('.yaml'));

  /** Every takeScreenshot name in a palette, comment lines excluded. */
  function shots(yaml: string): string[] {
    return yaml
      .split('\n')
      .filter((l) => !l.trimStart().startsWith('#'))
      .map((l) => l.match(/takeScreenshot:\s*"?([^"\s#]+)"?/)?.[1])
      .filter((n): n is string => !!n);
  }

  it('no unregistered, undeclared palette captures a fixed-name frame', () => {
    const offenders = files.filter(
      (f) =>
        shots(readFileSync(`${STATIC_DIR}${f}`, 'utf8')).some((n) => !n.includes('${')) &&
        !PALETTE_INVOCATION_DISCRIMINATOR[f] &&
        !SINGLE_INVOCATION[f],
    );
    expect(
      offenders,
      'palette(s) capture fixed-name frames but are neither registered in PALETTE_INVOCATION_DISCRIMINATOR ' +
        '(mcp/mobile/recipe-lint.ts) nor declared SINGLE_INVOCATION here — a repeat invocation would silently overwrite frames',
    ).toEqual([]);
  });

  it('every registered palette suffixes EVERY capture with its discriminator', () => {
    for (const [f, key] of Object.entries(PALETTE_INVOCATION_DISCRIMINATOR)) {
      const names = shots(readFileSync(`${STATIC_DIR}${f}`, 'utf8'));
      expect(names.length, `${f} captures nothing`).toBeGreaterThan(0);
      for (const n of names) expect(n, `${f}: capture lacks \${${key}}`).toContain(`\${${key}}`);
    }
  });

  it('the declared single-invocation ledger has no stale entries', () => {
    for (const f of Object.keys(SINGLE_INVOCATION)) {
      expect(files, `${f} no longer exists — drop it from SINGLE_INVOCATION`).toContain(f);
      expect(PALETTE_INVOCATION_DISCRIMINATOR[f], `${f} is registered — drop it from SINGLE_INVOCATION`).toBeUndefined();
    }
  });

  it('deliver-form-walk threads its WALK_LABEL into BOTH nested case-select calls, distinctly', () => {
    const raw = readFileSync(`${STATIC_DIR}deliver-form-walk.yaml`, 'utf8');
    const labels = [
      ...raw.matchAll(/file: deliver-case-select\.yaml\s*\n\s*env:\s*\n\s*CASE_SELECT_LABEL:\s*"([^"]+)"/g),
    ].map((m) => m[1]);
    expect(labels.length).toBe(2);
    for (const l of labels) expect(l).toContain('${WALK_LABEL}');
    expect(new Set(labels).size).toBe(2);
  });
});
