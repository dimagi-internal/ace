// mcp/mobile/recipe-sanity-probe.ts
//
// Static pre-flight: compare what a smoke recipe EXPECTS against what
// the live Nova app + Connect opportunity actually have, before booting
// the AVD or running any recipe. The probe is pure-data — callers pass
// in already-fetched Nova / Connect responses; this module compares
// them against parsed recipe parameters and returns a structured
// verdict the skill (or operator) can act on.
//
// Why: today's Phase 6 retry loop (turmeric 20260515-0536) surfaced 8
// distinct failure classes one-at-a-time, each costing ~10-12 min
// wall-clock per attempt. A static probe would have caught attempts
// #5 (wrong-opp-claimed) and #7 (module-name == form-name) at attempt
// #1. The recipe-error → failure-mode table in
// `skills/app-screenshot-capture/SKILL.md § Step 5` is the runtime
// second-line classifier; this is the pre-flight first-line one.
//
// Scope discipline:
//   * Pure data in, structured verdict out — NO MCP calls, NO process
//     side-effects. The skill (or its caller) is responsible for
//     fetching the Nova app + Connect opp via `nova_get_app` /
//     `connect_get_opportunity` and passing them in.
//   * No tile-list classification yet — the probe accepts an OPTIONAL
//     pre-captured tile list (from `mobile_capture_ui_dump` after a
//     quick login) and checks for prefix collisions. Skipping the
//     ui-dump just means the `tile-name-collision` class isn't
//     surfaced; everything else still runs.
//   * Detection only, no remediation execution. The verdict names the
//     remediation command per failure class; the operator runs it.

import { parseAllDocuments } from 'yaml';
import { evaluateValidateWithTodayDefault } from '../../lib/date-default-validate.js';
import { renderMarkdownLabel } from '../../lib/choice-label-integrity.js';

/** Failure classes the probe can surface. Stable strings — telemetry
 * and the SKILL.md remediation table reference them by name. */
export type SanityFailureClass =
  | 'expected-module-not-in-app'
  | 'expected-form-not-in-module'
  | 'tile-name-collision'
  | 'opp-name-mismatch'
  | 'form-advance-without-answer-tap'
  | 'answer-tap-before-leading-label-advance'
  | 'group-field-list-per-question-walk'
  | 'nested-group-pages-walked-as-one-screen'
  | 'score-gated-quiz-over-advance'
  | 'content-form-finish-overrun'
  | 'brief-label-drift'
  | 'inputtext-geopoint-as-string'
  | 'markdown-eaten-option-matcher'
  | 'option-matcher-misses-label-suffix'
  | 'case-name-wildcard'
  | 'unguarded-option-tap-below-long-label'
  | 'input-anchor-skips-hint'
  | 'input-focus-scroll-is-guarded'
  | 'option-tap-guard-is-unscoped'
  | 'input-without-erase'
  | 'deliver-smoke-rewalks-learn';

/** Non-blocking caveat classes. A warning NEVER flips `ok` — it names a
 * check that could not RUN, so a clean verdict isn't read as a clean
 * app. Same "configured vs configured *correctly*" gap the
 * `field_data_supplied` flag closes for the screen-shape checks. */
export type SanityWarningClass =
  | 'module-form-checks-not-run'
  /** MODULE_NAME == FORM_NAME. Structurally HANDLED by learn-tap-module's
   * Branch B since v0.13.255 (PR #331); demoted from a failure to a caveat
   * in 0.13.99x (ace#1649). It was a failure to flag recipes authored against
   * an OLDER palette — but a recipe and the palette it runs against ship in
   * the SAME plugin version, so the un-handled state it guarded is not
   * reachable, and on bednet-check-2-visit/20260825-1310 it contributed three
   * of the four `failures[]` entries that halted Phase 6 on a recipe which
   * then walked green end to end. */
  | 'module-name-equals-form-name';

export interface SanityFailure {
  class: SanityFailureClass;
  /** Human-readable detail. Stable enough to grep for. */
  detail: string;
  /** Single canonical remediation command/action. */
  remediation: string;
  /** Which recipe + parameter triggered the failure (when applicable). */
  recipe?: string;
  parameter?: string;
  value?: string;
}

export interface SanityWarning {
  class: SanityWarningClass;
  /** Human-readable detail naming the checks that did NOT run. */
  detail: string;
  /** How to make the un-run check actually run. */
  remediation: string;
  /** Which recipe the caveat applies to (when applicable). */
  recipe?: string;
}

export interface SanityVerdict {
  /** Overall pass/fail. Pass iff `failures` is empty. Warnings do NOT
   * flip it — they qualify a pass, they don't deny one. */
  ok: boolean;
  /** Each failure carries its class + canonical remediation. */
  failures: SanityFailure[];
  /** Non-blocking caveats: checks that were INERT for these inputs.
   * Read them before reporting an unqualified pass (ace#1068). */
  warnings: SanityWarning[];
  /** Echo of what the probe found, for the verdict YAML. */
  observed: {
    /** Distinct module names referenced across all parsed recipes. */
    recipe_module_names: string[];
    /** Distinct form names referenced across all parsed recipes. */
    recipe_form_names: string[];
    /** Canonical OPP_NAME from connect_get_opportunity (or null). */
    live_opp_name: string | null;
    /** OPP_NAME the recipe expects (from envVars / parameters). */
    recipe_opp_name: string | null;
    /** Whether ANY supplied form carried `fields[]`.
     *
     * **Read this before trusting a clean verdict.** When false, the two
     * screen-shape checks did NOT run: the form-advance chain check is
     * field-blind (and false-positives on label-heavy Learn apps), and
     * `group-field-list-per-question-walk` cannot fire at all. A verdict
     * is otherwise byte-identical whether those checks ran or were inert,
     * which is exactly the "configured vs configured *correctly*" gap
     * CLAUDE.md names — so it gets recorded in the verdict YAML. */
    field_data_supplied: boolean;
    /** Longest run of consecutive `label` screens found (0 without field
     * data). The form-advance chain threshold is this + 2. */
    max_label_screen_run: number;
    /** How many Nova `group` field-lists were seen (0 without field
     * data). Zero on an app that HAS groups means the caller passed
     * `fields` without `children[]`. */
    nova_groups_seen: number;
    /** Whether ANY recipe bound a MODULE_NAME the probe could read.
     *
     * **Read this before trusting a clean verdict** — same contract as
     * `field_data_supplied`. When false, `expected-module-not-in-app`
     * and `expected-form-not-in-module` did NOT run for any recipe, and
     * the verdict is byte-identical to one where they ran and passed
     * (ace#1068). The matching `module-form-checks-not-run` warning
     * names the recipe(s). */
    module_form_checks_ran: boolean;
    /** Whether ANY supplied field carried a non-blank `hint`.
     *
     * **Read this before trusting a clean verdict** — same contract as
     * `field_data_supplied` and `module_form_checks_ran`. When false,
     * `input-anchor-skips-hint` did NOT run, and the verdict is
     * byte-identical to one where it ran and passed (ace#1554).
     *
     * Deliberately NOT a warning: unlike `module_form_checks_ran`, a
     * false here is ambiguous between "the caller did not supply hints"
     * and "no question in this app HAS a hint", and the latter is a
     * common, legitimately clean state. A warning that fires on every
     * hint-free app is noise, and noise is how the caveats that matter
     * stop being read. */
    hint_data_supplied: boolean;
  };
}

/** Minimal Nova FIELD shape the probe consumes — the subset of
 * `nova_get_form().form.fields[]` that determines SCREEN SHAPE.
 *
 * Only three kinds change how CommCare renders a form, and every
 * field-aware check here turns on that distinction:
 *
 * - `hidden`   → renders NO screen at all (calculates only).
 * - `label`    → renders a screen with NOTHING to answer. The only way
 *                past it is a nav-next tap, so consecutive labels
 *                legitimately produce consecutive form-advances.
 * - `group`    → compiles to a CommCare **field-list**: ALL children
 *                (labels + questions) render on ONE scrollable screen,
 *                answered together, then ONE trailing form-advance.
 *
 * Everything else (`single_select`, `text`, `int`, `image`, `geopoint`,
 * …) is one answerable screen each. */
export interface NovaFieldSlice {
  id: string;
  /** Nova field kind verbatim — `label` / `group` / `hidden` /
   * `single_select` / `text` / `int` / `image` / `geopoint` / … */
  kind: string;
  /** Question/label text as it renders on-screen. */
  label?: string;
  /** The question's HINT text as it renders on-screen, when it has one.
   *
   * Load-bearing for `input-anchor-skips-hint` (ace#1554/#1299). CommCare
   * renders a question as `label TextView -> optional hint TextView ->
   * EditText`, so the element IMMEDIATELY above the input is the hint when
   * one exists and the question label when it does not — and `tapOn:
   * below: <question label>` on a hint-carrying field therefore resolves
   * to the hint TextView, which is not focusable. The tap reports success,
   * focus never moves, and the value appends into whatever was focused
   * before (live: `cbf_name = "Thandiwe Banda0991234567"` with a required
   * `phone_number` empty).
   *
   * Nova exposes it as a structured `hint` expression on the field; the
   * Step 2.6 caller flattens it to its rendered text the same way `label`
   * is flattened.
   *
   * **OMIT the key when the field has no hint — never pass `''` to mean
   * "none".** The check is silent for every field whose `hint` is absent
   * or blank, so under-supplying degrades to a no-op rather than to a
   * false "this field has no hint" conclusion. That asymmetry is the whole
   * reason ace#1554 shipped separately from ace#1553: a false positive in
   * this probe halts Phase 3 with an `incomplete` re-author loop. */
  hint?: string;
  /** Select options, when the kind carries them. */
  options?: { label?: string }[];
  /** Relevance condition verbatim, when the field carries one. The probe
   * only reads its PRESENCE (a trailing relevant-gated `label` pair is
   * the score-gated-quiz signature, #569/#1118); it never parses it. */
  relevant?: string;
  /** Present iff `kind === 'group'` — the field-list's children. */
  children?: NovaFieldSlice[];
  /** Whether the question is required, when the caller supplies it.
   * Informational: a `kind: date` screen is judged on its `validate`
   * alone (ace#2483). */
  required?: boolean;
  /** The field's `validate` (constraint) expression verbatim, when it has
   * one. Read only for `kind: date` — a date whose widget default (today)
   * satisfies it (or that has none) is crossed by a bare form-advance per
   * app-test-cases answer-tap rule 4.7, so it lengthens the licensed
   * advance chain like a label (ace#2483). */
  validate?: string;
}

/** Minimal Nova app shape the probe consumes. Matches the relevant
 * subset of what `nova_get_app` returns. Keeping it minimal so the
 * probe doesn't get coupled to Nova's full app schema. */
export interface NovaAppSlice {
  app_id: string;
  modules: {
    module_name: string;
    forms: {
      form_name: string;
      /** Optional. When supplied (from `nova_get_form`), the
       * form-advance-chain check becomes label-aware and the
       * `group-field-list-per-question-walk` check switches on. When
       * absent, both degrade to their prior field-blind behaviour —
       * so existing callers keep working unchanged. */
      fields?: NovaFieldSlice[];
    }[];
  }[];
}

/** Minimal Connect opportunity shape the probe consumes. */
export interface ConnectOpportunitySlice {
  /** Display-name the user sees on their Connect tile list. */
  display_name: string;
}

export interface RecipeText {
  /** Recipe identifier (e.g. "J1a.yaml") used in failure reports. */
  name: string;
  /** Raw YAML text. */
  text: string;
}

export interface ProbeInputs {
  /** Smoke recipes parsed for parameter extraction. */
  recipes: RecipeText[];
  /** The Nova app(s) the recipes target. Keyed by some operator-known
   * label (e.g. "learn" / "deliver") — the probe doesn't care what the
   * keys are, only that every recipe-referenced module/form lives in
   * at least one of them. */
  novaApps: NovaAppSlice[];
  /** Live Connect opp (from `connect_get_opportunity`). */
  connectOpp: ConnectOpportunitySlice;
  /** OPP_NAME the recipe was authored against (from the recipe's
   * envVars block or app-test-cases.yaml). If null, opp-name-mismatch
   * detection is skipped. */
  recipeOppName?: string | null;
  /** Optional: display names of the test user's currently-visible
   * tiles (from `mobile_capture_ui_dump` after login). If absent,
   * tile-name-collision detection is skipped. */
  visibleTiles?: string[];
}

/**
 * Static pre-flight probe. Pure function — same inputs always produce
 * the same verdict. No MCP calls, no env reads, no fs access.
 */
export function probeRecipeSanity(inputs: ProbeInputs): SanityVerdict {
  const failures: SanityFailure[] = [];
  const warnings: SanityWarning[] = [];
  const recipeModuleNames = new Set<string>();
  const recipeFormNames = new Set<string>();

  // Screen-shape facts derived once from the Nova structures. All are
  // inert when callers don't supply `fields` (see NovaAppSlice).
  const maxLabelRun = maxConsecutiveLabelScreens(inputs.novaApps);
  const groupScreens = collectGroupScreens(inputs.novaApps);
  const nestedGroupPages = collectNestedGroupPages(inputs.novaApps);
  const formShapes = collectFormShapes(inputs.novaApps);
  const anchorFields = collectAnchorFields(inputs.novaApps);
  const markdownEatenOptions = collectMarkdownEatenOptions(inputs.novaApps);
  const optionLabelIndex = collectOptionLabelIndex(inputs.novaApps);
  const hintDataSupplied = anchorFields.some((f) => !!f.hint && f.hint.trim() !== '');
  const fieldDataSupplied = inputs.novaApps.some((app) =>
    app.modules.some((mod) => mod.forms.some((form) => form.fields !== undefined)),
  );

  for (const recipe of inputs.recipes) {
    const params = extractRecipeParameters(recipe);

    for (const moduleName of params.moduleNames) {
      recipeModuleNames.add(moduleName);
    }
    for (const formName of params.formNames) {
      recipeFormNames.add(formName);
    }

    // 6. form-advance-without-answer-tap → consecutive form-advance
    // steps (runFlow: form-advance.yaml OR form-nav-next selector tap
    // OR id: nav_btn_next tap) with no answer step (tapOn:text/index/
    // id, inputText) between them. Catches the malaria-rdt 20260522
    // class where required-input quiz questions were skipped, stalling
    // the recipe on `warning_root` ("Sorry, this response is required").
    // Single form-advance with no preceding answer is legitimate (info
    // screens) — only flag chains of ≥ 2 where the antipattern is
    // unambiguous.
    //
    // LABEL CARVE-OUT (#858). `label` screens have nothing to answer and
    // can ONLY be crossed by consecutive nav-next taps, so a content-rich
    // Learn app makes a correct recipe look like the antipattern. A walk
    // over N consecutive label screens legitimately reads as a chain of
    // N+1: the advance that LEAVES the last answered screen, then one per
    // label. So the flag threshold is (longest label run) + 2.
    //
    // Deliberate bias: this trades a little recall for precision. A
    // missed chain still fails loud on-device with forensics at the Learn
    // leg; a false positive demands an `incomplete` halt + re-author
    // (SKILL.md Step 2.6) whose remediation is a no-op for label screens,
    // so it loops forever. Blocking beats leaky here.
    //
    // With no field data supplied, maxLabelRun is 0 → threshold 2 →
    // byte-identical to the pre-#858 behaviour.
    const advanceChain = findFormAdvanceChain(recipe.text, maxLabelRun + 2);
    if (advanceChain) {
      failures.push({
        class: 'form-advance-without-answer-tap',
        detail: `recipe ${recipe.name} chains ${advanceChain.count} consecutive form-advance steps starting at line ${advanceChain.firstLine} with no answer-selection step (tapOn:text/index/id or inputText) between them — required-input questions will stall on warning_root${maxLabelRun > 0 ? ` (longest label-screen run in the supplied Nova structure is ${maxLabelRun}, so chains up to ${maxLabelRun + 1} are treated as legitimate label traversal)` : ''}`,
        remediation: `for each required field between these advances, read its label/options via Nova get_form and emit a tapOn:text:"<literal option label>" (or inputText for kind:text/decimal, photo-capture sequence for kind:image) BEFORE the form-advance step`,
        recipe: recipe.name,
        parameter: 'form-advance-chain',
        value: String(advanceChain.count),
      });
    }

    // 6.5 group-field-list-per-question-walk → a Nova `group` compiles
    // to a CommCare field-list: every child renders on ONE scrollable
    // screen. A recipe that advances the form BETWEEN two children of
    // the same group is therefore structurally wrong — it taps nav-next
    // on a screen whose other required children are still unanswered,
    // tripping `warning_root` ("Sorry, this response is required!"), and
    // reaches for options that may be above/below the fold (#862).
    //
    // The signal is deliberately narrow: an advance strictly BETWEEN two
    // matched children of the SAME group. That cannot be legitimate —
    // they are on one screen, so there is nothing to advance to. Counting
    // advances against a screen budget was the wider alternative and was
    // rejected: recipes that walk a form twice (multi-visit Deliver
    // smokes) would false-positive, and #858 is precisely the cost of a
    // careless false positive here.
    const groupWalk = findGroupInternalAdvance(recipe.text, groupScreens);
    if (groupWalk) {
      failures.push({
        class: 'group-field-list-per-question-walk',
        detail: `recipe ${recipe.name} advances the form at line ${groupWalk.line} between two children of the Nova group "${groupWalk.groupId}" ("${groupWalk.firstMatch}" then "${groupWalk.secondMatch}") — a group compiles to a CommCare field-list, so both render on ONE screen and the advance fires with required children still unanswered (warning_root)`,
        remediation: `re-author the group as a single-screen field-list walk via /ace:step app-test-cases: answer every REQUIRED child on the one screen (scrollUntilVisible + tap per select; for label-less EditTexts the FIRST input is autofocused (bare inputText); each later one needs an unconditional centring scrollUntilVisible at speed 30 onto the element immediately above it (its hint when it has one, else the question label) then tapOn: below: that anchor, then inputText (ace#1299)), then emit exactly ONE trailing form-advance — never a per-child advance`,
        recipe: recipe.name,
        parameter: 'group-field-list',
        value: groupWalk.groupId,
      });
    }

    // 6.55 nested-group-pages-walked-as-one-screen → the inverse of 6.5,
    // for a group that holds another group (dimagi-internal/ace#3387).
    // Such a group is NOT one field-list screen: each of its non-group
    // children renders as its own page, and each innermost group is one
    // page. Live on kaduna-graduation/20261105-1840 (mentor Deliver,
    // "Enrollment visit"): the recipe answered "Has anything changed…"
    // and then scrolled for "Name of the woman…" with no advance between
    // — the name is two pages later, so the scroll died on page 1.
    const nestedWalk = findNestedGroupPagesWithoutAdvance(recipe.text, nestedGroupPages);
    if (nestedWalk) {
      failures.push({
        class: 'nested-group-pages-walked-as-one-screen',
        detail: `recipe ${recipe.name} reaches "${nestedWalk.secondMatch}" (line ${nestedWalk.line}) right after "${nestedWalk.firstMatch}" with no form-advance between them — both sit under the Nova group "${nestedWalk.groupId}", which holds another group, so CommCare renders them on DIFFERENT pages (only an innermost group is a one-screen field-list)`,
        remediation: `re-author the nested group as a per-page walk via /ace:step app-test-cases (§ Nested groups are paginated): one slot per page — the guarded answer steps for the question(s) that page can show, then a form-advance — with the slot count taken from the form's page count, never a fixed number`,
        recipe: recipe.name,
        parameter: 'nested-group-pages',
        value: nestedWalk.groupId,
      });
    }

    // 6.6 unguarded-option-tap-below-long-label → an answer tap on a
    // REQUIRED select sharing a field-list screen with a long read-aloud
    // label, with no scroll guard. The label pushes the options below the
    // fold and the bare tap dies `selector-not-found`. Live:
    // bednet-check-2-visit/20260814-0856 Deliver leg — an ~840-char consent
    // script above `consent_given`, killed the whole leg on its first answer.
    // Field-gated like its siblings: needs `fields` supplied.
    const unguarded = findUnguardedOptionTapBelowLongLabel(recipe.text, groupScreens);
    if (unguarded) {
      failures.push({
        class: 'unguarded-option-tap-below-long-label',
        detail: `recipe ${recipe.name} taps option "${unguarded.matcher}" at line ${unguarded.line} with no preceding scrollUntilVisible — it shares the Nova group "${unguarded.groupId}" (a CommCare field-list, so ONE screen) with a ${unguarded.labelChars}-character label, which pushes the options below the fold`,
        remediation: `scroll to the OPTION, scoped below the question label, before the tap — per skills/app-test-cases § group-field-list walk item 2: a scrollUntilVisible whose element is the option text with \`below:\` the question label, visibilityPercentage: 100, centerElement: false, then the tapOn with the SAME below: anchor (ace#2186). A scroll to the question label alone is NOT a guard: the label can stop flush at the pane bottom with every option still below the fold (MILK, question 3 of 4 on poverty-graduation/20260905-1345), and no centerElement choice fixes that. Do not stack an option-centring scroll (centerElement: true) on a below:-anchored tap either: on a long option list centring the option evicts its question label off the top and the anchor resolves to nothing`,
        recipe: recipe.name,
        parameter: 'unguarded-option-tap',
        value: unguarded.matcher,
      });
    }

    // 6.7 input-anchor-skips-hint → a field-list input focus tap anchored
    // on the question LABEL of a field that carries a HINT. CommCare's
    // calibrated layout order is `label TextView -> optional hint TextView
    // -> EditText`, so `below: <question label>` resolves to the hint
    // TextView, and tapping a TextView moves no focus. The tap reports
    // success and the value appends into whatever was focused before —
    // silent data corruption, not a failed leg (live:
    // spark-facilitator/20260813-2126, `cbf_name` =
    // "Thandiwe Banda0991234567" with a required `phone_number` empty).
    // 3 of that run's 14 inputs were wrong exactly this way, and all 3
    // were hint-carrying fields anchored on their label (ace#1299 § 1).
    //
    // Hint-gated, and that gate is the point (ace#1554): the check reads
    // ONLY fields that positively carry a hint, so a caller that has not
    // been taught to supply `hint` gets a no-op instead of an assumed
    // "no hint". Under-supplying loses recall; assuming would manufacture
    // a Phase 3 halt whose remediation is a no-op — the #858 tax.
    const anchorMiss = findInputAnchorSkipsHint(recipe.text, anchorFields);
    if (anchorMiss) {
      failures.push({
        class: 'input-anchor-skips-hint',
        detail: `recipe ${recipe.name} focuses the input for "${anchorMiss.fieldId}" at line ${anchorMiss.line} by anchoring on its QUESTION LABEL ("${anchorMiss.anchor}"), but that field carries a hint ("${anchorMiss.hint}") — CommCare renders label -> hint -> EditText, so below:<question label> resolves to the hint TextView, the tap moves no focus, and the value appends into whichever field was already focused (ace#1299)`,
        remediation: `anchor the focus tap on the element IMMEDIATELY above the EditText — this field's hint, "${anchorMiss.hint}" — in BOTH the centring scrollUntilVisible and the tapOn: below:, per skills/app-test-cases/SKILL.md § group-field-list walk item 3 (ace#1299); re-author via /ace:step app-test-cases`,
        recipe: recipe.name,
        parameter: 'input-focus-anchor',
        value: anchorMiss.fieldId,
      });
    }

    // 6.8 input-focus-scroll-is-guarded → the centring scroll onto a
    // field-list input's focus anchor wrapped in `when: notVisible:
    // <the same anchor>`. Per ace#1299 § 2 this is "the more important
    // half of the bug": the real failure mode is "anchor VISIBLE, its
    // EditText still below the fold", which `notVisible: <anchor>` is
    // structurally blind to — so the guard suppresses the one scroll that
    // was needed. It affected all 14 inputs of that run, wrong-anchored or
    // not.
    //
    // The discriminator SKILL.md states is whether the anchor IS the tap
    // target: guarded when it is (ace#1070 — an unconditional scroll on an
    // already-visible option reads as backward form nav), unconditional
    // when it is not. A `tapOn: below: <anchor>` + `inputText` pair is by
    // construction the "anchor is a DIFFERENT element" case, which is why
    // the check keys on that exact shape and never on an option tap.
    //
    // No field data needed — the defect is pure recipe shape. Three
    // silence guards keep it narrow: the guard step must scroll to the
    // SAME anchor literal the tap uses, the guarded scroll must be the
    // only scroll for that anchor before the tap, and a recipe with no
    // scroll at all is left alone (that is a different class).
    const guardedFocus = findGuardedInputFocusScroll(recipe.text);
    if (guardedFocus) {
      failures.push({
        class: 'input-focus-scroll-is-guarded',
        detail: `recipe ${recipe.name} wraps the centring scroll for input anchor "${guardedFocus.anchor}" (line ${guardedFocus.guardLine}) in a when: notVisible guard on that same anchor, then taps below: it at line ${guardedFocus.line} — the failure mode is "anchor visible, its EditText still below the fold", which notVisible:<anchor> cannot detect, so no scroll fires and the tap lands off-target (ace#1299 § 2: this half affected all 14 inputs of spark-facilitator/20260813-2126)`,
        remediation: `make the centring scrollUntilVisible UNCONDITIONAL (drop the runFlow when: notVisible wrapper; keep speed: 30 + centerElement: true), per skills/app-test-cases/SKILL.md § group-field-list walk item 3 — guarded scrolls stay correct only where the anchor IS the tap target, e.g. an option label (ace#1070); re-author via /ace:step app-test-cases`,
        recipe: recipe.name,
        parameter: 'input-focus-scroll',
        value: guardedFocus.anchor,
      });
    }

    // 6.8b option-tap-guard-is-unscoped → the OPTION-TAP sibling of 6.8,
    // and the half `input-focus-scroll-is-guarded` is structurally blind
    // to (ace#2426).
    //
    // 6.8 keys on the input-focus idiom and deliberately never fires on an
    // option tap, because for a BARE option tap the anchor IS the tap
    // target and the guard is correct (ace#1070). That reasoning holds
    // only while the tap is bare. The moment the tap is `below:`-SCOPED —
    // which is exactly what the field-list walk emits, since one screen
    // carries several identically-labelled Yes/No questions — a GLOBAL
    // guard is evaluating a strictly weaker predicate than the tap it is
    // nominally protecting.
    //
    // Maestro's own model settles this without a device: a `when:`
    // condition owns its OWN `ElementSelector` (`Condition.visible` /
    // `Condition.notVisible`), `below` is a property OF an
    // `ElementSelector`, and it compiles to a `Filters.below(...)` stage
    // `intersect`ed into that selector's filter chain
    // (`Orchestra.buildFilter`) — i.e. it strictly NARROWS the candidate
    // set. So `notVisible: {text: "No"}` asks "is there no `No` ANYWHERE",
    // while the tap asks "is there a `No` BELOW my question". In a
    // field-list of four Yes/No questions a bare `No` is essentially
    // always on screen, the guard no-ops, the scroll never fires, and the
    // tap dies the moment ITS OWN options are below the fold.
    //
    // Live: poverty-graduation/20260915-1518 `journey-deliver`,
    // `Element not found: Text matching regex: No, Below: ...MILK...` on
    // screen 11/14 — the MILK anchor VISIBLE at [42,2214][1038,2337] with
    // its options off the bottom, while BREAD's `No` sat visible at
    // [42,1121][1038,1205]. Scoping all 13 guard/scroll pairs with the
    // tap's own anchor took the leg from `selector-not-found` to `pass`
    // (43 screenshots, 0 failures).
    //
    // Pure recipe shape — no field data, so it runs unconditionally.
    // Three silence guards keep the #858 tax at zero:
    //   * the tap must be `below:`-SCOPED (a bare option tap with a global
    //     guard is the ace#1070 shape and is correct);
    //   * the guard step must itself scroll to the SAME option literal and
    //     name it in its `when:` — a guard about some other element is not
    //     this class;
    //   * a guard step that carries ANY `below:` is left alone, and an
    //     unconditional scroll for the option anywhere earlier clears it —
    //     under either, the needed scroll is not being suppressed.
    const unscopedGuard = findUnscopedGuardForScopedOptionTap(recipe.text);
    if (unscopedGuard) {
      failures.push({
        class: 'option-tap-guard-is-unscoped',
        detail: `recipe ${recipe.name} guards the pre-scroll for option "${unscopedGuard.option}" (line ${unscopedGuard.guardLine}) on a GLOBAL when: notVisible with no below: anchor, then taps that option at line ${unscopedGuard.line} SCOPED below: "${unscopedGuard.anchor}" — the guard asks "is there no \\"${unscopedGuard.option}\\" anywhere on screen" while the tap needs one below its own question, so on a field-list holding several identically-labelled questions the guard is a runtime no-op, the scroll never fires, and the tap fails selector-not-found as soon as its own options are below the fold (ace#2426, the option-tap sibling of ace#1299 § 2)`,
        remediation: `scope the guard AND its scrollUntilVisible with the SAME below: anchor the tap uses ("${unscopedGuard.anchor}") — a guard must never evaluate a wider region than the tap it protects, per skills/app-test-cases/SKILL.md § A guard must carry the same scope as the tap it protects; re-author via /ace:step app-test-cases`,
        recipe: recipe.name,
        parameter: 'option-tap-guard-scope',
        value: unscopedGuard.option,
      });
    }

    // 6.9 input-without-erase → an `inputText` step with no `eraseText`
    // immediately before it. Maestro's `inputText` APPENDS at the cursor;
    // it does not replace the field's contents. So any field that already
    // carries a value — a Nova casedb preload (ace#1809), an XForm
    // default, a stray character from an earlier mis-aimed tap — gets the
    // recipe's value CONCATENATED onto the existing one.
    //
    // Live: spark-facilitator/20260828-0703 Phase 6 (ACE 0.13.1080, APK
    // 2.63.2). The recipe typed `40` into `hh_represented_at_the_meeting`;
    // the field ended up holding `140`; the form's cross-field constraint
    // ("no more than the number of households recorded for this
    // community", 80 at enrolment) correctly refused to advance, and the
    // leg then died two screens later on a Participation scroll — which
    // reads as a selector fault and is not one. Re-running the identical
    // leg with `eraseText` before each of the 6 `inputText` calls passed
    // end-to-end (Connect returned {delivered: 1, approved: 1,
    // rejected: 0}). ace#1844.
    //
    // The corruption is SILENT wherever it does not happen to trip a
    // constraint — the leg reports `pass` having submitted wrong data —
    // which is why this is a static check and not something the runtime
    // classifier could ever catch.
    //
    // Pure recipe shape, like `input-focus-scroll-is-guarded`: it needs
    // no Nova field data, so it runs UNCONDITIONALLY and is never gated
    // behind `fields` / `hint_data_supplied`. And unlike its siblings
    // there is no false-positive tax to pay for: a redundant `eraseText`
    // on an already-empty field is a runtime no-op, so the remediation is
    // always safe to apply.
    const noErase = findInputWithoutErase(recipe.text);
    if (noErase) {
      failures.push({
        class: 'input-without-erase',
        detail: `recipe ${recipe.name} issues an inputText at line ${noErase.line} (${noErase.value}) with no eraseText immediately before it — Maestro's inputText APPENDS at the cursor rather than replacing, so a field carrying a Nova casedb preload, an XForm default, or a stray character receives the two values concatenated (live: spark-facilitator/20260828-0703 typed "40" into hh_represented_at_the_meeting and submitted "140", tripping the form's cross-field constraint; the corruption is SILENT wherever it does not happen to trip one)`,
        remediation: `emit "- eraseText" before every "- inputText" (a redundant erase on an empty field is a runtime no-op, so it is always safe); re-author via /ace:step app-test-cases <opp>/<run-id> (ace#1844)`,
        recipe: recipe.name,
        parameter: 'input-erase',
        value: noErase.value,
      });
    }

    // 6.6 answer-tap-before-leading-label-advance → the INVERSE of the
    // #858 carve-out above, and the static enforcement of the #710/#684
    // prose rule (skills/app-test-cases/SKILL.md § Quiz / required-input
    // answer-tap rule → "Leading (and interior) display/label screens").
    //
    // A `kind: label` node renders as its OWN screen with nothing to
    // answer. So a form whose field list OPENS with N label nodes
    // (`hidden` nodes render nothing and don't count) needs N bare
    // form-advance steps between the menu-walk entry step
    // (learn-tap-module / deliver-form-walk) and the first answer tap.
    // Emit fewer and the answer tap fires while the intro screen is
    // still up: `selector-not-found`, the Learn leg dies, learn_progress
    // never reaches 100%, Deliver stays locked, Phase 6 cannot complete
    // (ace#1045, live on bednet-spot-check/20260729-0002).
    //
    // #858's threshold made the probe label-aware in the PERMISSIVE
    // direction only (don't flag a legitimate label traversal). This is
    // the restrictive direction — and the two cannot conflict, because
    // this one only fires on an advance count BELOW what the form's own
    // leading labels require, while #858's only fires ABOVE.
    //
    // Precision guards (the #858/#860 false-positive tax is the reason):
    //   * the answer step must resolve to a REAL answerable matcher of
    //     the walked form (question label or option label) — a
    //     navigation tap can't trigger it;
    //   * when the entry step doesn't name a FORM_NAME (deliver-form-walk
    //     takes none), every supplied form is a candidate and the
    //     requirement is the MINIMUM across the ones the tap matched;
    //   * inert when the caller supplies no `fields` (same contract as
    //     group-field-list-per-question-walk).
    const labelMiss = findAnswerTapBeforeLeadingLabelAdvance(
      recipe.text,
      formShapes,
      params.formNames,
    );
    if (labelMiss) {
      failures.push({
        class: 'answer-tap-before-leading-label-advance',
        detail: `recipe ${recipe.name} taps an answer ("${labelMiss.matched}", line ${labelMiss.line}) after only ${labelMiss.found} bare form-advance step(s), but form "${labelMiss.formName}" opens with ${labelMiss.expected} leading kind:label screen(s) (${labelMiss.leadingLabels.join(', ')}) — each renders as its own screen, so the answer selector is not present yet and the tap fails selector-not-found`,
        remediation: `emit ${labelMiss.expected} bare form-advance step(s) (no answer tap) between the menu-walk entry step and the first answer tap, one per leading label node, per skills/app-test-cases/SKILL.md § Quiz / required-input answer-tap rule → Leading (and interior) display/label screens (ace#710); re-author via /ace:step app-test-cases`,
        recipe: recipe.name,
        parameter: 'leading-label-advances',
        value: `expected=${labelMiss.expected},found=${labelMiss.found}`,
      });
    }

    // 6.7 score-gated-quiz-over-advance → on a SCORE-GATED quiz (#569:
    // trailing relevant-gated result labels, FINISH-only finalize),
    // form-submit.yaml performs the answer→result-label advance ITSELF.
    // An explicit form-advance chained between the last answer and
    // form-submit consumes that advance, leaving form-submit tapping a
    // nav_btn_next the result screen does not render (ace#1118, carved
    // out of #1045; same golden recipe, bednet-spot-check Learn app).
    //
    // Precision guards (same tax as 6.5/6.6):
    //   * armed only when a candidate form's trailing label run carries
    //     a `relevant`-gated label — an auto-finalize quiz legitimately
    //     advances into nav_btn_next, so it must never fire there;
    //   * every UNGATED label in the trailing run renders as its own
    //     unconditional screen and licenses one bare advance — only
    //     advances BEYOND that budget are flagged;
    //   * ambiguous candidates: fires only when EVERY candidate form is
    //     score-gated, against the most permissive budget among them;
    //   * inert when the caller supplies no `fields`.
    const overAdvance = findScoreGatedQuizOverAdvance(
      recipe.text,
      formShapes,
      params.formNames,
    );
    if (overAdvance) {
      failures.push({
        class: 'score-gated-quiz-over-advance',
        detail: `recipe ${recipe.name} chains ${overAdvance.found} bare form-advance step(s) between the last answer tap and form-submit (last advance at line ${overAdvance.line}), but form "${overAdvance.formName}" is score-gated (${overAdvance.gatedLabels.join(', ')} are relevant-gated result labels) — form-submit.yaml performs the answer→result advance itself (#569), so the extra advance leaves it tapping nav_btn_next on the FINISH-only result screen${overAdvance.expected > 0 ? ` (${overAdvance.expected} advance(s) are licensed by ungated trailing label screens; found ${overAdvance.found})` : ''}`,
        remediation: `remove the explicit form-advance between the last required answer and the form-submit runFlow — on a score-gated quiz form-submit.yaml owns that advance (skills/app-test-cases/SKILL.md § Quiz / required-input answer-tap rule, ace#569/#1118); re-author via /ace:step app-test-cases`,
        recipe: recipe.name,
        parameter: 'post-answer-advances',
        value: `expected<=${overAdvance.expected},found=${overAdvance.found}`,
      });
    }

    // 6.8 content-form-finish-overrun → `content-form-finish*.yaml` is an
    // UNROLLED loop of guarded nav_btn_next taps with a fixed slot count
    // (CONTENT_FORM_FINISH_SLOTS). A content form with more screens than
    // the bare advances in front of the call plus those slots never
    // finalizes: the terminal anchor assert fails, the form's learn_module
    // never registers, Learn stays <100% and Deliver stays locked (ace#2574,
    // live spark-facilitator/20261001-2208: Nova lessons of 14/15/20 label
    // screens against the 14-slot -to-suite loop).
    //
    // Precision guards (same tax as 6.5-6.7):
    //   * the screen count is a LOWER bound — `hidden` fields and any field
    //     carrying a `relevant` condition are not counted (they may not
    //     render), a `group` counts once (one field-list screen);
    //   * ambiguous candidates (no FORM_NAME) → judged against the FEWEST
    //     screens, so it fires only when every candidate overruns;
    //   * inert when the caller supplies no `fields`.
    const overrun = findContentFormFinishOverrun(recipe.text, formShapes, params.formNames);
    if (overrun) {
      failures.push({
        class: 'content-form-finish-overrun',
        detail: `recipe ${recipe.name} finalizes form "${overrun.formName}" with ${overrun.finishRecipe} at line ${overrun.line}, but that form renders at least ${overrun.screens} screen(s) and only ${overrun.found} bare form-advance step(s) precede the call — ${overrun.screens - overrun.found} screen(s) remain against the recipe's ${overrun.slots} nav_btn_next slots, so the loop runs out of taps, the form never finalizes, its learn_module never registers and Deliver stays locked (ace#2574)`,
        remediation: `emit at least ${overrun.screens - overrun.found - overrun.slots} more bare form-advance step(s) (one per label screen, no answer tap) between the entry step and the ${overrun.finishRecipe} call, so at most ${overrun.slots} screens are left for its bounded loop — per skills/app-test-cases/SKILL.md § Multi-screen content forms → The loop is bounded; re-author via /ace:step app-test-cases`,
        recipe: recipe.name,
        parameter: 'content-form-finish-screens',
        value: `screens=${overrun.screens},advances=${overrun.found},slots=${overrun.slots}`,
      });
    }

    // 7. brief-label-drift → a tapOn:text matcher uses a PDD brief-
    // style prefix (L<n>, F<n>, M<n>, Stage <n> followed by a dash)
    // that Nova rewrites into a different live label during autobuild.
    // Catches the #115 finding-2 class deterministically.
    const briefLabels = findBriefStyleTapOnLabels(recipe.text);
    for (const { label, line } of briefLabels) {
      failures.push({
        class: 'brief-label-drift',
        detail: `recipe ${recipe.name} has tapOn:text:"${label}" (line ${line}) which matches a PDD-brief naming pattern (^[LFM]\\d+ or ^Stage \\d+) — Nova's autobuild rewrites these labels and the matcher will not resolve on the live screen`,
        remediation: `read the live label from Nova get_form/get_module and use it verbatim in the matcher (per skills/app-test-cases/SKILL.md § Use live labels from Nova)`,
        recipe: recipe.name,
        parameter: 'tapOn:text',
        value: label,
      });
    }

    // 7.5 inputtext-geopoint-as-string → the recipe types a GPS
    // "lat lon alt accuracy" string into a question. A native CommCare
    // geopoint is a Capture-button widget, NOT a free-text field: the
    // string can't be entered as multiple space-separated tokens, so the
    // form's `selected-at(<gps>, 1)` calc throws `Calculation Error …
    // list with only 1 element` at runtime (jjackson/ace#686). The
    // signature is unambiguous: an inputText value of two (or more)
    // space/`%s`-separated signed decimals = a lat/lon pair. The correct
    // capture path is a mock-location fix + Capture-button tap (see
    // skills/app-test-cases/SKILL.md Step 3 item 4.5).
    const geoInputs = findGeopointStringInputs(recipe.text);
    for (const { value, line } of geoInputs) {
      failures.push({
        class: 'inputtext-geopoint-as-string',
        detail: `recipe ${recipe.name} types a GPS coordinate string via inputText "${value}" (line ${line}) — a native CommCare geopoint is a Capture-button widget, not a free-text field; the typed value collapses to one token and selected-at(<gps>,1) throws "Calculation Error … list with only 1 element" at runtime`,
        remediation: `drive the geopoint via its Capture flow instead: set an emulator mock location (mobile_set_location / cold-boot mock-loc baseline), then tap the live-calibrated geopoint Capture-button selector — never inputText a "lat lon alt accuracy" string (skills/app-test-cases/SKILL.md Step 3 item 4.5)`,
        recipe: recipe.name,
        parameter: 'inputText',
        value,
      });
    }

    // 7.6 markdown-eaten-option-matcher → a `text:` matcher written
    // against an option label CommCare will NOT display verbatim (ace#1689,
    // ace#2876). Nova emits every choice label with a `form="markdown"`
    // twin and CommCare renders it, so an authored `25. At most 25 surveys
    // a day are paid` is an ordered-list item and the RadioButton reads
    // `At most 25 surveys a day are paid`. A matcher that full-matches the
    // AUTHORED label but not the RENDERED one can never resolve on-device.
    // `lib/choice-label-integrity.ts` modelled the renderer for #1689 and
    // nothing called it — smallholder-seasonal/20261012-1549 died on exactly
    // this at Learn Module 3 q4 with `recipe_sanity_probe: pass`.
    //
    // Precision: fires only when the matcher matches the authored label AND
    // misses the rendered one, so a matcher composed against the rendered
    // text (or one tolerating both, `.*At most …`) is never flagged. Inert
    // without `fields` carrying `options`.
    for (const hit of findMarkdownEatenOptionMatchers(recipe.text, markdownEatenOptions)) {
      failures.push({
        class: 'markdown-eaten-option-matcher',
        detail: `recipe ${recipe.name} matches text "${hit.matcher}" (line ${hit.line}), written against the authored option label "${hit.authored}"${hit.field ? ` of "${hit.field}"` : ''} — CommCare renders choice labels as markdown, so the ${hit.construct} marker is consumed and the device shows "${hit.rendered}", which this matcher cannot match (ace#1689)`,
        remediation: `compose the matcher from the RENDERED label — renderMarkdownLabel(label).rendered in lib/choice-label-integrity.ts, i.e. "${hit.rendered}" (regex metacharacters replaced by ".") — per skills/app-test-cases/SKILL.md § Option matchers use the RENDERED label; re-author via /ace:step app-test-cases`,
        recipe: recipe.name,
        parameter: 'text',
        value: hit.matcher,
      });
    }

    // 7.7 option-matcher-misses-label-suffix → a `text:` matcher that is a
    // strict PREFIX of a supplied option label but full-matches no option
    // (ace#3350). Maestro's `text:` is a full-match regex, so
    // `"SIM registered to own ID number"` never resolves against a
    // RadioButton reading `SIM registered to own ID number (star 197 hash)`
    // (connect-fi/20261030-0315, journey-deliver-FAILURE.xml) — the option
    // is on screen and the step dies with `No visible element found`.
    //
    // Precision: silent when the matcher full-matches ANY option label
    // (authored or rendered) or any question label — so `"<label>.*"`, a
    // full escaped label, and a label anchor are never flagged. Inert
    // without `fields` carrying `options`.
    for (const hit of findOptionMatchersMissingSuffix(recipe.text, optionLabelIndex)) {
      failures.push({
        class: 'option-matcher-misses-label-suffix',
        detail: `recipe ${recipe.name} matches text "${hit.matcher}" (line ${hit.line}), which is only a PREFIX of the option label "${hit.option}"${hit.field ? ` of "${hit.field}"` : ''} — Maestro text: is a full-match regex, so this matcher cannot resolve on a screen that shows the option (ace#3350)`,
        remediation: `prefix-match the option: "${hit.matcher}.*" (or the full rendered label with regex metacharacters replaced by "."), per skills/app-test-cases/SKILL.md § Text-matcher shape; re-author via /ace:step app-test-cases`,
        recipe: recipe.name,
        parameter: 'text',
        value: hit.matcher,
      });
    }

    // 7.8 case-name-wildcard → a `CASE_NAME` bound to a pattern with no
    // literal text (`".+"`, `".*"`), which picks whichever case-list row comes
    // first (ace#3341). The Phase 6 test worker shares an HQ location with
    // other runs, so its case lists carry their seeded cases too
    // (`TEST v0.4 - Dorcas`, …) and a positional pick can submit a form
    // against another run's case. CASE_NAME must name THIS run's seeded case.
    for (const hit of findWildcardCaseNames(recipe.text)) {
      failures.push({
        class: 'case-name-wildcard',
        detail: `recipe ${recipe.name} binds CASE_NAME "${hit.value}" (line ${hit.line}), a pattern with no literal text — it matches the first row of the case list, and the shared test worker's lists also hold other runs' seeded cases, so the walk can submit against a case this run never created (ace#3341)`,
        remediation: `bind CASE_NAME to the case_name this run typed or seeded, as a literal prefix plus ".*" (e.g. "Test Zainab Musa.*"), per skills/app-test-cases/SKILL.md § CASE_NAME; re-author via /ace:step app-test-cases`,
        recipe: recipe.name,
        parameter: 'CASE_NAME',
        value: hit.value,
      });
    }

    // 1. module-name == form-name → the intermediate-list edge case
    // PR #331 handled in v0.13.255. Recipes authored before that fix
    // are flagged so the operator knows to re-run with a current
    // palette or accept the (now-handled) intermediate list.
    for (const moduleName of params.moduleNames) {
      if (params.formNames.has(moduleName)) {
        warnings.push({
          class: 'module-name-equals-form-name',
          detail: `recipe ${recipe.name} parameterizes both MODULE_NAME and FORM_NAME with "${moduleName}" — CommCare renders an intermediate one-row form list when the names collide, which learn-tap-module.yaml Branch B (and deliver-form-walk.yaml branch 2b) cross on their own`,
          remediation: `no action — the intermediate list is handled by the palette that ships with this recipe. Only re-author (/ace:step app-test-cases) if the walk actually stalls on a one-row form list carrying the module's own name.`,
          recipe: recipe.name,
        });
      }
    }

    // 2. expected-module-not-in-app → recipe references a module name
    // that doesn't exist in any of the provided Nova apps.
    const allModuleNames = new Set<string>();
    const moduleToForms = new Map<string, Set<string>>();
    for (const app of inputs.novaApps) {
      for (const mod of app.modules) {
        allModuleNames.add(mod.module_name);
        if (!moduleToForms.has(mod.module_name)) {
          moduleToForms.set(mod.module_name, new Set());
        }
        const formSet = moduleToForms.get(mod.module_name)!;
        for (const f of mod.forms) {
          formSet.add(f.form_name);
        }
      }
    }

    // `MODULE_NAME` names ANY SUITE ROW, not necessarily a module (ace#1649).
    //
    // `learn-tap-module.yaml` says so in its own header: *"the recipe is called
    // learn-tap-module for historical reasons (the original recipe assumed a
    // flat module list). With the atlas-corrected suite-tree understanding, the
    // same recipe drills any level of the tree — module OR form — by row
    // text"*, and its `${MODULE_NAME}` parameter doc reads "the visible label of
    // the row to tap". Branch A of that recipe is precisely the tapped-a-form-row
    // case. So a recipe that drills to a form row by its own label — exactly as
    // the palette documents — is CORRECT, and checking the name against modules
    // alone reports it as live-structure drift.
    //
    // Live false positive: bednet-check-2-visit/20260825-1310 (ACE 0.13.987).
    // `journey-learn.yaml` bound MODULE_NAME "Final check", the FORM inside
    // module "Spot-check training", after a guarded drill-back into that module.
    // The probe returned ok:false; the walk then went green end to end.
    //
    // Surfaced only because ace#1068 correctly turned this check ON for the
    // first time (it was blind to nested `runFlow.env`). #1068 is right; this
    // check's premise is what had to catch up. The check still has teeth: a name
    // matching NEITHER a module NOR a form anywhere in the app is still drift.
    const allFormNames = new Set<string>();
    for (const app of inputs.novaApps) {
      for (const mod of app.modules) {
        for (const f of mod.forms) allFormNames.add(f.form_name);
      }
    }

    // Names are compared the way Maestro will compare them on device — as a
    // `text:` selector, i.e. a full-match regex — never by string equality
    // (ace#2792). A label with regex metacharacters ("Group session (A)")
    // FORCES the recipe to bind a regex ("Group session .A."), and equality
    // then reported that correct recipe as drift.
    for (const moduleName of params.moduleNames) {
      const matchesAny = (names: Set<string>) =>
        [...names].some((n) => maestroTextMatches(moduleName, n));
      if (!matchesAny(allModuleNames) && !matchesAny(allFormNames)) {
        failures.push({
          class: 'expected-module-not-in-app',
          detail: `recipe ${recipe.name} references MODULE_NAME "${moduleName}" but no Nova app has a module OR a form with that name — MODULE_NAME is the visible label of the suite row to tap, which may be either (apps checked: ${inputs.novaApps.map(a => a.app_id).join(', ')})`,
          remediation: `recipe needs re-author via /ace:step app-test-cases — the live app structure has drifted from what the recipe expects`,
          recipe: recipe.name,
          parameter: 'MODULE_NAME',
          value: moduleName,
        });
      }
    }

    // 3. expected-form-not-in-module → recipe binds a FORM_NAME alongside
    // a MODULE_NAME in the SAME env block, but that form is not in that
    // module. Only check when MODULE_NAME resolves to a known module.
    //
    // Iterate the PAIRS, never the cross product of the two flat sets.
    // The cross product emits M x (M-1) failures on a recipe that walks M
    // modules with one form each — every message individually true, every
    // conclusion false, because the recipe never bound that pair. That made
    // multi-module Learn smokes un-passable at Phase 6 pre-flight, and
    // one-form-per-module is a load-bearing ACE pattern, so multi-module is
    // the normal shape (ace#1235). A pair with no FORM_NAME is skipped:
    // the palette derives the form name from the module there, so "no form
    // bound" is not "form missing".
    for (const { moduleName, formName } of params.modulePairs) {
      if (formName === null) continue;
      // MODULE_NAME is a Maestro pattern too, so it can select more than one
      // module; the form may live in any of them (ace#2792). An exact-key
      // lookup here silently SKIPPED the check for every regex MODULE_NAME.
      const knownForms = new Set<string>();
      let moduleResolved = false;
      for (const [modName, forms] of moduleToForms) {
        if (!maestroTextMatches(moduleName, modName)) continue;
        moduleResolved = true;
        for (const f of forms) knownForms.add(f);
      }
      if (!moduleResolved) continue;
      if (![...knownForms].some((f) => maestroTextMatches(formName, f))) {
        failures.push({
          class: 'expected-form-not-in-module',
          detail: `recipe ${recipe.name} references FORM_NAME "${formName}" inside module "${moduleName}" but that form is not present in the module (forms in module: ${[...knownForms].join(', ')})`,
          remediation: `recipe needs re-author via /ace:step app-test-cases — module/form structure has drifted`,
          recipe: recipe.name,
          parameter: 'FORM_NAME',
          value: formName,
        });
      }
    }

    // 3.5 module-form-checks-not-run (WARN, never a failure) → checks 2
    // and 3 are driven entirely by the MODULE_NAME/FORM_NAME the recipe
    // binds. A recipe that composes palette steps but binds neither
    // silently skips both, and the verdict is byte-identical to one where
    // they ran and passed. Name the inert checks instead (ace#1068) —
    // same caveat contract as `field_data_supplied` for the screen-shape
    // checks. Deliver smokes legitimately land here: `deliver-form-walk`
    // taps the first row at each menu level and takes no env, so the WARN
    // is the honest answer, not a defect to suppress.
    if (params.moduleNames.size === 0 && /^\s*-?\s*runFlow:/m.test(recipe.text)) {
      warnings.push({
        class: 'module-form-checks-not-run',
        detail: `recipe ${recipe.name} composes runFlow steps but binds no MODULE_NAME in any env block (top-level or nested runFlow.env), so expected-module-not-in-app and expected-form-not-in-module did NOT run for it — a clean verdict here does not mean the recipe's module/form names exist in the live app`,
        remediation: `pass MODULE_NAME (and FORM_NAME) in the entry step's runFlow env — e.g. runFlow: {file: learn-tap-module.yaml, env: {MODULE_NAME: "<live module>", FORM_NAME: "<live form>"}} — or, for a palette step that takes no env (deliver-form-walk), verify the module/form names by hand against nova_get_app and record that in the verdict`,
        recipe: recipe.name,
      });
    }

    // 8. deliver-smoke-rewalks-learn → a journey-deliver recipe that
    // re-walks Learn. Post-decoupling the journey-learn leg walks Learn
    // to completion and unlocks Deliver; the Deliver leg must only
    // resume from the unlocked state (connect-resume-opp ->
    // deliver-launch). A Deliver recipe that re-walks Learn is the
    // pre-decoupling monolith antipattern (the leep 20260527 J2 class).
    // Match only non-comment lines — composed recipes carry header
    // comments (and commented-out steps) that may reference
    // learn-launch / learn-tap-module descriptively; a commented mention
    // is not a re-walk. Mirrors the `^\s*#` skipping the
    // brief-label-drift + form-advance-chain checks already use.
    if (/^journey-deliver/.test(recipe.name)) {
      const stepLines = recipe.text
        .split('\n')
        .filter((l) => !/^\s*#/.test(l));
      const learnLaunches = stepLines.filter((l) => /file:\s*learn-launch\.yaml/.test(l)).length;
      const learnTaps = stepLines.filter((l) => /file:\s*learn-tap-module\.yaml/.test(l)).length;
      if (learnLaunches > 0 || learnTaps >= 2) {
        failures.push({
          class: 'deliver-smoke-rewalks-learn',
          detail: `deliver recipe ${recipe.name} contains a Learn walk (learn-launch x${learnLaunches}, learn-tap-module x${learnTaps}) — post-decoupling the journey-learn leg completes Learn; the Deliver leg must resume from the unlocked state via deliver-launch.yaml only`,
          remediation: `re-compose the Deliver smoke as: connect-resume-opp -> runFlow deliver-launch.yaml -> first Deliver form. Remove the Learn-walk steps (journey-learn handles Learn completion).`,
          recipe: recipe.name,
          parameter: 'learn-walk-in-deliver',
          value: `learn-launch=${learnLaunches},learn-tap-module=${learnTaps}`,
        });
      }
    }
  }

  // 4. opp-name-mismatch → recipe was authored against a synthesized
  // OPP_NAME that doesn't match the live Connect opp's display_name.
  // Only check when the caller provided a recipeOppName.
  const recipeOppName = inputs.recipeOppName ?? null;
  if (recipeOppName !== null && recipeOppName !== inputs.connectOpp.display_name) {
    failures.push({
      class: 'opp-name-mismatch',
      detail: `recipe expects OPP_NAME "${recipeOppName}" but Connect opp display_name is "${inputs.connectOpp.display_name}"`,
      remediation: `pass OPP_NAME="${inputs.connectOpp.display_name}" explicitly in envVars, OR resolve from connect_get_opportunity at recipe-run time`,
      parameter: 'OPP_NAME',
      value: recipeOppName,
    });
  }

  // 5. tile-name-collision → multiple visible tiles share a prefix
  // with the target opp name. Only check when caller passed
  // visibleTiles. "Shares a prefix" = first 8 chars match (Connect's
  // tile labels truncate visually around there).
  if (inputs.visibleTiles && inputs.visibleTiles.length > 0) {
    const targetName = inputs.connectOpp.display_name;
    const targetPrefix = targetName.slice(0, 8).toLowerCase();
    const collisions = inputs.visibleTiles.filter(
      (t) => t !== targetName && t.slice(0, 8).toLowerCase() === targetPrefix,
    );
    if (collisions.length > 0) {
      failures.push({
        class: 'tile-name-collision',
        detail: `${collisions.length} other tile(s) share the first-8-char prefix "${targetPrefix}" with target opp "${targetName}": ${collisions.join(', ')}`,
        remediation: `clean up prior-run invites from the test user OR ensure the recipe uses the Resume-branch (claims the opp by exact match, not prefix scan)`,
      });
    }
  }

  return {
    ok: failures.length === 0,
    failures,
    warnings,
    observed: {
      recipe_module_names: [...recipeModuleNames].sort(),
      recipe_form_names: [...recipeFormNames].sort(),
      live_opp_name: inputs.connectOpp.display_name,
      recipe_opp_name: recipeOppName,
      field_data_supplied: fieldDataSupplied,
      max_label_screen_run: maxLabelRun,
      nova_groups_seen: groupScreens.length,
      module_form_checks_ran: recipeModuleNames.size > 0,
      hint_data_supplied: hintDataSupplied,
    },
  };
}

/** `CASE_NAME:` bindings whose value has no literal character — only regex
 * wildcards/quantifiers — so they match any case-list row (ace#3341). */
export function findWildcardCaseNames(text: string): Array<{ value: string; line: number }> {
  const out: Array<{ value: string; line: number }> = [];
  text.split('\n').forEach((raw, i) => {
    const m = raw.match(/^\s*-?\s*CASE_NAME:\s*(?:"([^"]*)"|'([^']*)'|([^\s#][^#\n]*?))\s*(?:#.*)?$/);
    if (!m) return;
    const value = (m[1] ?? m[2] ?? m[3] ?? '').trim();
    if (!value || value.startsWith('${')) return; // unbound, or passed through from a caller's env
    if (!/[^.*+?^$()[\]{}|\\\s]/.test(value)) out.push({ value, line: i + 1 });
  });
  return out;
}

/** Extract the MODULE_NAME / FORM_NAME values a recipe binds — from the
 * recipe's top-level `env:`/`params:` block AND from every NESTED
 * `runFlow.env` map, at any depth. Returns sets — a single recipe may
 * bind multiple module/form names across its steps.
 *
 * The nested form is the one Phase 3 actually emits:
 *
 * ```yaml
 * - runFlow:
 *     file: learn-tap-module.yaml
 *     env:
 *       MODULE_NAME: "Connect Basics"
 *       FORM_NAME: "Connect Basics"
 * ```
 *
 * Reading only the top-level block returned EMPTY sets for that shape,
 * which made `expected-module-not-in-app` and `expected-form-not-in-module`
 * structurally unable to fire while the verdict still read `ok: true`
 * (ace#1068). */
export function extractRecipeParameters(recipe: RecipeText): {
  moduleNames: Set<string>;
  formNames: Set<string>;
  /** Each env/params block that bound a MODULE_NAME, paired with the
   * FORM_NAME bound ALONGSIDE it in that same block (null when the block
   * bound no form).
   *
   * The flat sets above cannot express this. Checking every form name
   * against every module name is a cross product: for a recipe walking M
   * modules with one form each it emits M x (M-1) failures whose detail
   * text is individually true and whose conclusion is false, because the
   * recipe never bound that pair (ace#1235). One-form-per-module is a
   * deliberate, load-bearing ACE pattern — Connect dedups deliver units by
   * module slug — so multi-module is the NORMAL shape, and the cross
   * product made every multi-module Learn smoke un-passable at Phase 6
   * pre-flight. `expected-module-not-in-app` stays on the flat set; it is
   * correct there. */
  modulePairs: { moduleName: string; formName: string | null }[];
} {
  const moduleNames = new Set<string>();
  const formNames = new Set<string>();
  const modulePairs: { moduleName: string; formName: string | null }[] = [];

  // Parse the YAML. Maestro recipes ALMOST ALWAYS use multi-document
  // form (`appId + env` as doc 1, step list as doc 2 after `---`), so
  // we must use `parseAllDocuments`. The top-level env block lives in
  // the first document; the step lists in later docs carry the nested
  // `runFlow.env` maps, so BOTH are walked.
  let docs: ReturnType<typeof parseAllDocuments>;
  try {
    docs = parseAllDocuments(recipe.text);
  } catch {
    return { moduleNames, formNames, modulePairs };
  }

  /** Read one env/params map. Unresolved `${...}` placeholders are NOT
   * names — recording them would make `expected-module-not-in-app` fire
   * on a template. */
  const readEnvMap = (candidate: unknown): void => {
    if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) return;
    const envMap = candidate as Record<string, unknown>;
    const module = envMap.MODULE_NAME;
    const form = envMap.FORM_NAME;
    const moduleOk =
      typeof module === 'string' && module.trim() !== '' && !module.includes('${');
    const formOk = typeof form === 'string' && form.trim() !== '' && !form.includes('${');
    if (moduleOk) {
      moduleNames.add(module as string);
    }
    if (formOk) {
      formNames.add(form as string);
    }
    // Record the PAIRING, not just the membership. A block binding a
    // module and no form yields formName null and must be SKIPPED by the
    // form check — not reported as a missing form (the same-name Branch B
    // case, where the palette derives the form name from the module).
    if (moduleOk) {
      modulePairs.push({
        moduleName: module as string,
        formName: formOk ? (form as string) : null,
      });
    }
  };

  const walk = (node: unknown, depth: number): void => {
    if (depth > 24 || node === null || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const item of node) walk(item, depth + 1);
      return;
    }
    const map = node as Record<string, unknown>;
    readEnvMap(map.env);
    readEnvMap(map.params);
    for (const value of Object.values(map)) walk(value, depth + 1);
  };

  for (const doc of docs) {
    walk(doc.toJS(), 0);
  }

  return { moduleNames, formNames, modulePairs };
}

/** Step-kind classification for the form-advance-chain walker. */
type StepKind =
  | 'form-advance'   // any of: runFlow form-advance.yaml | tapOn form-nav-next selector | tapOn nav_btn_next id
  | 'answer'         // tapOn:text/index/id OR inputText
  | 'other';         // launchApp, runFlow other, takeScreenshot, extendedWaitUntil, etc.

/** Classify a single step's first non-blank, non-comment line text.
 * Conservative — anything ambiguous returns 'other'. */
function classifyStepBlock(stepText: string): StepKind {
  const lower = stepText.toLowerCase();
  // form-advance forms (these are mutually exclusive with answer steps,
  // and chaining them is the documented antipattern).
  if (/file:\s*form-advance\.yaml/.test(stepText)) return 'form-advance';
  if (/\$\{selector:form-nav-next\}/i.test(stepText)) return 'form-advance';
  if (/id:\s*["']?[^"'\n]*:id\/nav_btn_next["']?/.test(stepText)) return 'form-advance';
  // answer steps — tapOn (text/index/id, but NOT form-advance forms
  // already caught above) OR inputText (scalar or mapping form).
  if (/^\s*-\s+tapOn:/m.test(stepText)) return 'answer';
  if (/^\s*-\s+inputText:/m.test(stepText)) return 'answer';
  return 'other';
}

/** Split a recipe into top-level list items by scanning lines for `- `
 * at the same indent as the first list-item dash. The static palette
 * uses 0-indent dashes; recipes follow suit. */
function splitTopLevelSteps(
  yaml: string,
): { text: string; startLine: number }[] {
  const lines = yaml.split('\n');
  let dashIndent = -1;
  const items: { text: string; startLine: number }[] = [];
  let current: { text: string; startLine: number } | null = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*#/.test(line)) continue;
    const dashMatch = line.match(/^(\s*)-\s/);
    if (dashMatch) {
      const indent = dashMatch[1].length;
      if (dashIndent === -1) dashIndent = indent;
      if (indent === dashIndent) {
        if (current) items.push(current);
        current = { text: line, startLine: i + 1 };
        continue;
      }
    }
    if (current) current.text += '\n' + line;
  }
  if (current) items.push(current);
  return items;
}

/** Does this field render a screen that a bare form-advance legitimately
 * crosses — a screen with nothing to tap (ace#2483)?
 *
 * - `label` — nothing to answer (#858).
 * - `date` whose `validate` is absent or statically SATISFIED by the
 *   widget default (today) — app-test-cases answer-tap rule 4.7 emits a
 *   plain `form-advance.yaml` for it. A `violated` or `unverifiable`
 *   constraint is NOT carried by the default, so it stays answerable.
 * - `group` whose VISIBLE (non-`hidden`) children are all no-interaction
 *   by this same rule — a display-only field-list screen. A group holding
 *   any real input is one ANSWERABLE screen, however many labels it has.
 *
 * Everything else, including an empty group, is answerable — which keeps
 * the threshold where it was. */
function isNoInteractionScreen(field: NovaFieldSlice, depth = 0): boolean {
  if (field.kind === 'label') return true;
  if (field.kind === 'date') {
    const validate = field.validate?.trim();
    if (!validate) return true;
    return evaluateValidateWithTodayDefault(validate).verdict === 'satisfied';
  }
  if (field.kind === 'group') {
    if (depth > 8) return false;
    const visible = (field.children ?? []).filter((c) => c.kind !== 'hidden');
    return visible.length > 0 && visible.every((c) => isNoInteractionScreen(c, depth + 1));
  }
  return false;
}

/** Longest run of consecutive NO-INTERACTION screens (see
 * `isNoInteractionScreen`) in any single form across the supplied apps.
 *
 * `hidden` fields render no screen, so they don't break a run. A `group`
 * holding any real input DOES break it: the whole field-list is one
 * answerable screen no matter how many labels sit inside it, so its label
 * children never raise the allowance. A group whose visible children are
 * ALL labels (or default-accepted dates) counts as ONE screen in the run,
 * and so does a default-accepted date (ace#2483). Returns 0 when no
 * caller supplied field data. */
function maxConsecutiveLabelScreens(apps: NovaAppSlice[]): number {
  let max = 0;
  for (const app of apps) {
    for (const mod of app.modules) {
      for (const form of mod.forms) {
        if (!form.fields) continue;
        let run = 0;
        for (const field of form.fields) {
          if (field.kind === 'hidden') continue;
          if (isNoInteractionScreen(field)) {
            run++;
            if (run > max) max = run;
          } else {
            run = 0;
          }
        }
      }
    }
  }
  return max;
}

/** One supplied form reduced to the two facts the leading-label check
 * needs: how many `label` screens it OPENS with, and which on-screen
 * strings count as ANSWERING it. */
interface FormShape {
  formName: string;
  /** Count of leading `kind: label` fields, skipping `hidden` (which
   * render no screen). Stops at the first answerable field. */
  leadingLabelCount: number;
  /** Ids of those leading label fields, for the failure detail. */
  leadingLabels: string[];
  /** Question labels + select-option labels of every ANSWERABLE field
   * (group children included). Excludes `label`/`hidden` fields — their
   * text is display-only, so tapping it is never an answer. */
  answerMatchers: string[];
  /** Ids of the relevant-gated `label` fields in the form's TRAILING
   * label run (skipping `hidden`). Non-empty = the #569 score-gated
   * finalize signature: the result screen is FINISH-only, and
   * form-submit.yaml performs the answer→result advance itself. */
  trailingGatedLabels: string[];
  /** Count of UNGATED `label` fields in that same trailing run. Each
   * renders unconditionally as its own screen, so each licenses one
   * bare form-advance between the last answer and form-submit. */
  trailingUngatedLabelBudget: number;
  /** LOWER bound on the screens the form renders: top-level fields that
   * are neither `hidden` nor `relevant`-gated, a `group` counting once
   * (one field-list screen). Read by `content-form-finish-overrun`. */
  minRenderedScreens: number;
}

/** One FormShape per supplied form. Empty when no caller passed
 * `fields`, which is what makes the leading-label check inert by
 * default (same contract as `group-field-list-per-question-walk`). */
function collectFormShapes(apps: NovaAppSlice[]): FormShape[] {
  const out: FormShape[] = [];
  for (const app of apps) {
    for (const mod of app.modules) {
      for (const form of mod.forms) {
        if (!form.fields) continue;
        let leadingLabelCount = 0;
        const leadingLabels: string[] = [];
        let stillLeading = true;
        const answerMatchers: string[] = [];
        for (const field of form.fields) {
          if (field.kind === 'hidden') continue;
          if (field.kind === 'label') {
            if (stillLeading) {
              leadingLabelCount++;
              leadingLabels.push(field.id);
            }
            continue;
          }
          stillLeading = false;
          if (field.kind === 'group') {
            for (const child of field.children ?? []) {
              if (child.kind === 'hidden' || child.kind === 'label') continue;
              if (child.label) answerMatchers.push(child.label);
              for (const opt of child.options ?? []) {
                if (opt.label) answerMatchers.push(opt.label);
              }
            }
            continue;
          }
          if (field.label) answerMatchers.push(field.label);
          for (const opt of field.options ?? []) {
            if (opt.label) answerMatchers.push(opt.label);
          }
        }
        // Trailing label run, scanned from the end (hidden renders no
        // screen and is skipped; stop at the first answerable field).
        const trailingGatedLabels: string[] = [];
        let trailingUngatedLabelBudget = 0;
        for (let i = form.fields.length - 1; i >= 0; i--) {
          const field = form.fields[i];
          if (field.kind === 'hidden') continue;
          if (field.kind !== 'label') break;
          if (field.relevant) trailingGatedLabels.unshift(field.id);
          else trailingUngatedLabelBudget++;
        }
        const minRenderedScreens = form.fields.filter(
          (f) => f.kind !== 'hidden' && !(f.relevant && f.relevant.trim()),
        ).length;
        out.push({
          formName: form.form_name,
          minRenderedScreens,
          leadingLabelCount,
          leadingLabels,
          answerMatchers,
          trailingGatedLabels,
          trailingUngatedLabelBudget,
        });
      }
    }
  }
  return out;
}

/** Menu-walk entry steps — the palette recipes that land the device on a
 * form's FIRST screen. Everything between one of these and the first
 * answer tap is the leading-label budget. */
const ENTRY_STEP_RE = /file:\s*(?:learn-tap-module|deliver-form-walk)\.yaml/;

/** Find the first answer tap that fires with fewer bare form-advance
 * steps behind it than the walked form's leading `label` screens require
 * — the #710/#684 class, statically (ace#1045). Returns null when no
 * field data was supplied, no entry step is present, or every segment
 * clears its budget. */
function findAnswerTapBeforeLeadingLabelAdvance(
  yaml: string,
  shapes: FormShape[],
  recipeFormNames: Set<string>,
): {
  formName: string;
  expected: number;
  found: number;
  line: number;
  matched: string;
  leadingLabels: string[];
} | null {
  if (!shapes.length) return null;
  if (!ENTRY_STEP_RE.test(yaml)) return null;

  const items = splitTopLevelSteps(yaml);
  let candidates: FormShape[] | null = null;
  let advances = 0;

  for (const item of items) {
    if (ENTRY_STEP_RE.test(item.text)) {
      // A new form walk starts here. Prefer the FORM_NAME the entry step
      // itself binds; fall back to the recipe's single bound form name;
      // otherwise every supplied form is a candidate (deliver-form-walk
      // takes no env at all).
      const named = readStepFormName(item.text);
      const fallback =
        named === null && recipeFormNames.size === 1 ? [...recipeFormNames][0] : named;
      const resolved = fallback === null ? shapes : shapes.filter((s) => s.formName === fallback);
      candidates = resolved.length ? resolved : null;
      advances = 0;
      continue;
    }
    if (!candidates) continue;

    const kind = classifyStepBlock(item.text);
    if (kind === 'form-advance') {
      advances++;
      continue;
    }
    if (kind !== 'answer') continue;

    // Only a tap/inputText that resolves to a REAL answerable matcher of
    // a candidate form counts — navigation taps must not trigger this.
    const matchers = stepTextMatchers(item.text);
    if (!matchers.length) continue;
    const matchedShapes: FormShape[] = [];
    let matchedText = '';
    for (const shape of candidates) {
      for (const matcher of matchers) {
        if (shape.answerMatchers.some((c) => c === matcher || c.startsWith(matcher))) {
          matchedShapes.push(shape);
          if (!matchedText) matchedText = matcher;
          break;
        }
      }
    }
    if (!matchedShapes.length) continue;

    // Ambiguous match (shared option labels across forms) → require the
    // MINIMUM, i.e. flag only when every candidate would still be short.
    const worstCase = matchedShapes.reduce((min, s) =>
      s.leadingLabelCount < min.leadingLabelCount ? s : min,
    );
    if (advances < worstCase.leadingLabelCount) {
      return {
        formName: worstCase.formName,
        expected: worstCase.leadingLabelCount,
        found: advances,
        line: item.startLine,
        matched: matchedText,
        leadingLabels: worstCase.leadingLabels,
      };
    }
    // Budget cleared — this segment is done.
    candidates = null;
  }
  return null;
}

/** Find a bare form-advance chained between the last answer tap and a
 * form-submit palette call on a score-gated quiz — the #569 over-advance,
 * statically (ace#1118). Returns null when no field data was supplied, no
 * entry step is present, no candidate is score-gated, or the advance count
 * stays within the ungated-trailing-label budget. */
function findScoreGatedQuizOverAdvance(
  yaml: string,
  shapes: FormShape[],
  recipeFormNames: Set<string>,
): {
  formName: string;
  expected: number;
  found: number;
  line: number;
  gatedLabels: string[];
} | null {
  if (!shapes.length) return null;
  if (!ENTRY_STEP_RE.test(yaml)) return null;

  const items = splitTopLevelSteps(yaml);
  let candidates: FormShape[] | null = null;
  let sawAnswer = false;
  let advancesSinceAnswer = 0;
  let lastAdvanceLine = 0;

  for (const item of items) {
    if (ENTRY_STEP_RE.test(item.text)) {
      const named = readStepFormName(item.text);
      const fallback =
        named === null && recipeFormNames.size === 1 ? [...recipeFormNames][0] : named;
      const resolved = fallback === null ? shapes : shapes.filter((s) => s.formName === fallback);
      candidates = resolved.length ? resolved : null;
      sawAnswer = false;
      advancesSinceAnswer = 0;
      continue;
    }
    if (!candidates) continue;

    if (/file:\s*form-submit\.yaml/.test(item.text)) {
      if (sawAnswer && advancesSinceAnswer > 0) {
        // Fire only when EVERY candidate is score-gated — if any candidate
        // auto-finalizes, the advance could be legitimate for it.
        const armed = candidates.filter((s) => s.trailingGatedLabels.length > 0);
        if (armed.length === candidates.length) {
          // Most permissive budget across candidates — flag only when the
          // recipe over-advances against ALL of them.
          const budget = Math.max(...armed.map((s) => s.trailingUngatedLabelBudget));
          if (advancesSinceAnswer > budget) {
            const shape = armed.reduce((max, s) =>
              s.trailingUngatedLabelBudget > max.trailingUngatedLabelBudget ? s : max,
            );
            return {
              formName: shape.formName,
              expected: budget,
              found: advancesSinceAnswer,
              line: lastAdvanceLine,
              gatedLabels: shape.trailingGatedLabels,
            };
          }
        }
      }
      // This form walk is finalized — a later entry step starts the next.
      candidates = null;
      continue;
    }

    const kind = classifyStepBlock(item.text);
    if (kind === 'answer') {
      sawAnswer = true;
      advancesSinceAnswer = 0;
      continue;
    }
    if (kind === 'form-advance' && sawAnswer) {
      advancesSinceAnswer++;
      lastAdvanceLine = item.startLine;
    }
  }
  return null;
}

/** Guarded `nav_btn_next` slots in each bounded content-form finalize
 * recipe under `mcp/mobile/recipes/static/`. Each slot advances one
 * screen; the slot on the last screen finalizes it (or the FINISH
 * handler does, on a score-gated form). The probe is pure-data and
 * cannot read the palette, so these are pinned here and locked to the
 * real files by test/mcp/mobile/recipe-sanity-probe.test.ts — change a
 * recipe's slot count and that test fails until this map follows. */
export const CONTENT_FORM_FINISH_SLOTS: Readonly<Record<string, number>> = {
  'content-form-finish.yaml': 12,
  'content-form-finish-to-suite.yaml': 14,
};

const CONTENT_FORM_FINISH_RE = /file:\s*(content-form-finish(?:-to-suite)?\.yaml)/;

/** Find a `content-form-finish*` call whose walked form has more screens
 * left than the recipe's bounded loop can tap (ace#2574). Counts the bare
 * form-advance steps between the entry step and the call; returns null
 * when no field data was supplied, the form can't be resolved, or every
 * call fits its loop. */
function findContentFormFinishOverrun(
  yaml: string,
  shapes: FormShape[],
  recipeFormNames: Set<string>,
): {
  formName: string;
  finishRecipe: string;
  slots: number;
  screens: number;
  found: number;
  line: number;
} | null {
  if (!shapes.length) return null;
  if (!ENTRY_STEP_RE.test(yaml) || !CONTENT_FORM_FINISH_RE.test(yaml)) return null;

  const items = splitTopLevelSteps(yaml);
  let candidates: FormShape[] | null = null;
  let advances = 0;

  for (const item of items) {
    if (ENTRY_STEP_RE.test(item.text)) {
      const named = readStepFormName(item.text);
      const fallback =
        named === null && recipeFormNames.size === 1 ? [...recipeFormNames][0] : named;
      const resolved = fallback === null ? shapes : shapes.filter((s) => s.formName === fallback);
      candidates = resolved.length ? resolved : null;
      advances = 0;
      continue;
    }
    if (!candidates) continue;

    const finish = item.text.match(CONTENT_FORM_FINISH_RE);
    if (finish) {
      const finishRecipe = finish[1];
      const slots = CONTENT_FORM_FINISH_SLOTS[finishRecipe];
      // Fewest screens across candidates — fire only when EVERY one overruns.
      const shape = candidates.reduce((min, s) =>
        s.minRenderedScreens < min.minRenderedScreens ? s : min,
      );
      if (slots !== undefined && shape.minRenderedScreens - advances > slots) {
        return {
          formName: shape.formName,
          finishRecipe,
          slots,
          screens: shape.minRenderedScreens,
          found: advances,
          line: item.startLine,
        };
      }
      // This form walk is finalized — a later entry step starts the next.
      candidates = null;
      continue;
    }

    if (classifyStepBlock(item.text) === 'form-advance') advances++;
  }
  return null;
}

/** Read a `FORM_NAME:` binding out of one step block (the nested
 * `runFlow.env` shape). Returns null when the step binds none. */
function readStepFormName(stepText: string): string | null {
  const m = stepText.match(/^\s*FORM_NAME:\s*(?:"([^"]*)"|'([^']*)'|([^\s#][^#\n]*?))\s*$/m);
  if (!m) return null;
  const raw = (m[1] ?? m[2] ?? m[3] ?? '').trim();
  if (!raw || raw.includes('${')) return null;
  return raw;
}

/** A Nova group flattened to the on-screen strings a recipe could match
 * against — child question labels plus every select option label. */
interface GroupScreen {
  groupId: string;
  matchers: string[];
  /**
   * Longest LABEL-kind child on this screen, in characters. A group is a
   * CommCare field-list, so a long read-aloud passage (consent script,
   * behaviour-change segment) shares the screen with the questions it
   * governs and pushes their options below the fold.
   */
  longestLabelChars: number;
  /** Option labels belonging to REQUIRED select children of this group. */
  requiredOptionMatchers: string[];
}

/**
 * Character budget above which a label child is assumed to push its
 * screen-mates below the fold on a 1080x2400 device.
 *
 * Calibrated from the live failure (bednet-check-2-visit/20260814-0856): an
 * ~840-char consent script put the Yes/No radios of the SAME field-list off
 * screen, and the recipe's bare `tapOn` died `selector-not-found`. 400 is
 * deliberately well below that — the cost of a false positive here is one
 * redundant guarded scroll, which is a no-op when the option is already
 * visible; the cost of a false negative is a dead Phase 6 leg.
 */
const BELOW_FOLD_LABEL_CHARS = 400;

/** A group that holds another group. CommCare does not render it as one
 * field-list: each non-group child is its own page and each child group
 * recurses (dimagi-internal/ace#3387, observed on the 2.64.0 lease for
 * kaduna-graduation/20261105-1840's Enrollment visit). */
function isPaginatedGroup(field: NovaFieldSlice): boolean {
  return field.kind === 'group' && (field.children ?? []).some((c) => c.kind === 'group');
}

/** Every field-list group in a field tree: the innermost groups, found by
 * descending through paginated (group-holding) groups at any depth. */
function fieldListGroups(fields: NovaFieldSlice[] | undefined): NovaFieldSlice[] {
  const out: NovaFieldSlice[] = [];
  for (const field of fields ?? []) {
    if (field.kind !== 'group') continue;
    if (isPaginatedGroup(field)) out.push(...fieldListGroups(field.children));
    else out.push(field);
  }
  return out;
}

/** Collect one GroupScreen per field-list group (an innermost `kind: group`,
 * at any depth) across the supplied apps. A group that holds another group
 * is paginated, not one screen, so it contributes no GroupScreen of its own
 * (ace#3387). Hidden children contribute nothing (they never render). */
function collectGroupScreens(apps: NovaAppSlice[]): GroupScreen[] {
  const out: GroupScreen[] = [];
  for (const app of apps) {
    for (const mod of app.modules) {
      for (const form of mod.forms) {
        for (const field of fieldListGroups(form.fields)) {
          if (!field.children?.length) continue;
          const matchers: string[] = [];
          const requiredOptionMatchers: string[] = [];
          let longestLabelChars = 0;
          for (const child of field.children) {
            if (child.kind === 'hidden') continue;
            if (child.label) matchers.push(child.label);
            if (child.kind === 'label' && child.label) {
              longestLabelChars = Math.max(longestLabelChars, child.label.length);
            }
            // `NovaFieldSlice` carries no `required` flag, so every select on
            // the screen counts. That is the right side to err on here: an
            // OPTIONAL select below the fold is equally untappable, and the
            // remediation (a guarded scroll) is a runtime no-op when the
            // option is already visible.
            const isSelect = child.kind === 'single_select' || child.kind === 'multi_select';
            for (const opt of child.options ?? []) {
              if (!opt.label) continue;
              matchers.push(opt.label);
              if (isSelect) requiredOptionMatchers.push(opt.label);
            }
          }
          if (matchers.length) {
            out.push({ groupId: field.id, matchers, longestLabelChars, requiredOptionMatchers });
          }
        }
      }
    }
  }
  return out;
}

/**
 * An answer tap on a REQUIRED select whose field-list screen also carries a
 * long read-aloud label, with no scroll guard for that option anywhere
 * earlier in the recipe.
 *
 * This is the `bednet-check-2-visit/20260814-0856` Deliver-leg failure. The
 * Register Household `Consent` group is one field-list holding an ~840-char
 * consent script plus `consent_given` (Yes/No). The authored recipe tapped
 * "Yes" bare and died `selector-not-found` — the radios were below the fold.
 *
 * The asymmetry that makes this worth enforcing rather than documenting: the
 * SAME authoring pass produced a Learn recipe with a guarded scroll on all
 * ten of its option taps and a Deliver recipe with none. The rule was
 * already written down (§ group-field-list remediation says "scrollUntilVisible
 * + tap per select") and was still missed, which is the definition of a rule
 * that needs a check behind it.
 *
 * Narrow by construction, per the #858 false-positive lesson: it fires only
 * when the screen has BOTH a label over the character budget AND a required
 * select, and only when NO scroll targeting that option appears earlier.
 * A guarded scroll that is unnecessary is a no-op at runtime, so the
 * remediation is always safe to apply.
 *
 * Only a scroll whose matchers reach the OPTION counts as its guard; a scroll
 * to the question label does not (ace#2186). The label can land flush at the
 * pane bottom with every option still below the fold — live on
 * poverty-graduation/20260905-1345 (MILK, question 3 of 4) and
 * smallholder-seasonal/20261012-1549 — and both legs passed once each tap was
 * preceded by a scroll to the option itself, scoped `below:` its label.
 *
 * Attribution follows the ace#1548 evidence rules (ace#2648). A tap counts
 * against a risky group only when (a) its OWN `text:` matches one of that
 * group's options under the recipe's own wildcards — Maestro matches the
 * whole string, so a bare `"No"` is NOT the option `"No, the contact does
 * not agree"`; the old two-way prefix test blamed every bare Yes/No tap in a
 * recipe on whichever long-label group owned a `No, …` option — and (b) the
 * evidence places the tap on that group's screen: its relative anchor
 * (`below:` …) names a label in that group and no other, or, with no anchor,
 * its option text belongs to that group alone. Ambiguous evidence
 * attributes to nothing.
 */
function findUnguardedOptionTapBelowLongLabel(
  recipeText: string,
  groupScreens: GroupScreen[],
): { line: number; groupId: string; matcher: string; labelChars: number } | null {
  const risky = groupScreens.filter(
    (g) => g.longestLabelChars >= BELOW_FOLD_LABEL_CHARS && g.requiredOptionMatchers.length > 0,
  );
  if (risky.length === 0) return null;

  const lines = recipeText.split('\n');
  const blockAt = (start: number): string => {
    const block = [lines[start]];
    for (let j = start + 1; j < lines.length && !/^\s*-\s+\S/.test(lines[j]); j++) block.push(lines[j]);
    return block.join('\n');
  };
  const matches = (a: string, b: string): boolean =>
    a.length > 0 && b.length > 0 && (a.startsWith(b) || b.startsWith(a));

  // Every scroll guard in the recipe, with the line it starts on. A guard
  // hoisted into a `when: notVisible` runFlow still counts — what matters is
  // that a scroll targeting this option happens before the tap.
  const guards: { line: number; matchers: string[] }[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (!/scrollUntilVisible/.test(lines[i])) continue;
    guards.push({ line: i, matchers: stepTextMatchers(blockAt(i)) });
  }

  // The groups (across ALL group screens, not only risky ones) whose labels
  // satisfy one recipe matcher under the recipe's own wildcards.
  const groupsHit = (spec: StepTextMatcherSpec, labelsOf: (g: GroupScreen) => string[]): Set<string> => {
    const hits = new Set<string>();
    for (const g of groupScreens) {
      if (labelsOf(g).some((c) => candidateMatchesSpec(c, spec))) hits.add(g.groupId);
    }
    return hits;
  };
  const uniqueGroup = (
    specs: StepTextMatcherSpec[],
    labelsOf: (g: GroupScreen) => string[],
  ): string | null => {
    for (const spec of [...specs].sort((a, b) => b.text.length - a.text.length)) {
      const hits = groupsHit(spec, labelsOf);
      if (hits.size === 1) return [...hits][0];
    }
    return null;
  };

  for (let i = 0; i < lines.length; i++) {
    if (!/^\s*-\s+tapOn:/.test(lines[i])) continue;
    const { own, anchors } = splitAnchorSpecs(blockAt(i));
    if (own.length === 0) continue;

    // Which screen does the EVIDENCE put this tap on (ace#2648, ace#1548)?
    // An anchor names the screen, so it decides when present; otherwise the
    // option text must be unambiguous across every group. Ambiguous → none.
    const attributed =
      anchors.length > 0
        ? uniqueGroup(anchors, (g) => g.matchers)
        : uniqueGroup(own, (g) => g.requiredOptionMatchers);
    if (!attributed) continue;

    for (const g of risky) {
      if (g.groupId !== attributed) continue;
      for (const opt of g.requiredOptionMatchers) {
        if (!own.some((spec) => candidateMatchesSpec(opt, spec))) continue;
        const guarded = guards.some(
          (guard) => guard.line < i && guard.matchers.some((t) => matches(opt, t)),
        );
        if (!guarded) {
          return { line: i + 1, groupId: g.groupId, matcher: opt, labelChars: g.longestLabelChars };
        }
      }
    }
  }
  return null;
}

/** Maestro's relative-position keys: a `text:` nested under one of these
 * names an ANCHOR element, not the element the step acts on. */
const RELATIVE_ANCHOR_KEY_RE =
  /^(\s*)(?:below|above|leftOf|rightOf|childOf|containsChild|containsDescendants):\s*$/;

/** Split a step block's `text:` matchers into the step's OWN target and the
 * ANCHORS nested under a relative-position key (`below:` etc.). Indentation
 * decides nesting: a line belongs to an anchor while it is indented deeper
 * than the key that opened it (ace#2648). */
function splitAnchorSpecs(stepText: string): {
  own: StepTextMatcherSpec[];
  anchors: StepTextMatcherSpec[];
} {
  const own: string[] = [];
  const anchors: string[] = [];
  let anchorIndent = -1;
  for (const line of stepText.split('\n')) {
    if (!line.trim()) continue;
    const indent = line.length - line.trimStart().length;
    if (anchorIndent >= 0 && indent <= anchorIndent) anchorIndent = -1;
    const key = RELATIVE_ANCHOR_KEY_RE.exec(line);
    if (key && anchorIndent < 0) {
      anchorIndent = key[1].length;
      continue;
    }
    (anchorIndent >= 0 ? anchors : own).push(line);
  }
  return {
    own: stepTextMatcherSpecs(own.join('\n')),
    anchors: stepTextMatcherSpecs(anchors.join('\n')),
  };
}

/** Extract the `text:` matchers a step selects on, normalised for
 * comparison against live Nova labels. Recipes commonly use a literal
 * PREFIX plus `.*` to dodge regex metacharacters in question labels
 * (see #862), so a trailing `.*` is stripped and matching is
 * prefix-based. */
function stepTextMatchers(stepText: string): string[] {
  const out: string[] = [];
  const re = /text:\s*(?:"([^"]*)"|'([^']*)'|([^\s{}[\],]+))/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(stepText)) !== null) {
    const raw = (m[1] ?? m[2] ?? m[3] ?? '').trim();
    if (!raw) continue;
    out.push(raw.replace(/\.\*$/, '').trim());
  }
  return out;
}

/**
 * The wildcard idioms a recipe uses to say "anything may sit here":
 * the trailing `.*` of the literal-prefix idiom (#862) and the
 * `[\s\S]*` an authored `below:` anchor wraps a question label in so
 * regex metacharacters and line breaks in the label can't break it.
 *
 * BOTH backslash spellings are recognised, and the two-backslash one is
 * the load-bearing case (ace#1583). The probe reads RAW recipe bytes, and
 * `\s` is not a legal escape in a YAML double-quoted scalar — `js-yaml`
 * rejects `text: "[\s\S]*…"` with `unknown escape sequence`. So the idiom
 * `skills/app-test-cases/SKILL.md` mandates, and every authored journey
 * recipe carries on disk, is `text: "[\\s\\S]*<anchor>[\\s\\S]*"`. While
 * only the one-backslash form was recognised, the wildcard was never
 * stripped, the literal never matched a live Nova label, and
 * `group-field-list-per-question-walk` (#862) was silent on precisely the
 * anchoring style the skill mandates: a rail that shipped green and
 * enforced nothing. The one-backslash form stays recognised because it is
 * legal inside a single-quoted scalar.
 */
const RECIPE_WILDCARD_SRC = String.raw`(?:\.\*|\[\\{1,2}s\\{1,2}S\]\*|\[\^\]\*)`;
const LEADING_WILDCARD_RE = new RegExp(`^(?:${RECIPE_WILDCARD_SRC})+`);
const TRAILING_WILDCARD_RE = new RegExp(`(?:${RECIPE_WILDCARD_SRC})+$`);

/** One `text:` matcher from a step, split into its literal text and
 * whether the recipe left either side open with a wildcard. */
interface StepTextMatcherSpec {
  /** Literal text, with any leading/trailing wildcard stripped. */
  text: string;
  /** The recipe allowed anything BEFORE / AFTER the literal. */
  openLeft: boolean;
  openRight: boolean;
}

/** Every `text:` matcher in a step block, with its wildcard shape kept.
 * `stepTextMatchers` is the text-only view of the same scan. */
function stepTextMatcherSpecs(stepText: string): StepTextMatcherSpec[] {
  const out: StepTextMatcherSpec[] = [];
  const re = /text:\s*(?:"([^"]*)"|'([^']*)'|([^\s{}[\],]+))/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(stepText)) !== null) {
    const raw = (m[1] ?? m[2] ?? m[3] ?? '').trim();
    if (!raw) continue;
    const openLeft = LEADING_WILDCARD_RE.test(raw);
    const openRight = TRAILING_WILDCARD_RE.test(raw);
    const text = raw.replace(LEADING_WILDCARD_RE, '').replace(TRAILING_WILDCARD_RE, '').trim();
    if (!text) continue;
    out.push({ text, openLeft, openRight });
  }
  return out;
}

/** Does a live Nova label satisfy one recipe matcher? The recipe's own
 * wildcards decide: a bare matcher must match the label EXACTLY, and
 * only the sides the recipe left open may absorb extra characters. */
function candidateMatchesSpec(candidate: string, spec: StepTextMatcherSpec): boolean {
  if (!candidate || !spec.text) return false;
  if (spec.openLeft && spec.openRight) return candidate.includes(spec.text);
  if (spec.openRight) return candidate.startsWith(spec.text);
  if (spec.openLeft) return candidate.endsWith(spec.text);
  return candidate === spec.text;
}

/**
 * Which group (if any) a step's matchers point at. Returns the group id
 * and the matched string, or null.
 *
 * Attribution is EVIDENCE-driven, not iteration-order-driven (ace#1548).
 * Two rules, both learned from the false positive that made a
 * correctly-composed recipe unpassable:
 *
 * 1. **Most specific matcher first.** An answer step usually carries a
 *    `below:` anchor naming its question; that anchor identifies the
 *    screen, while the option text ("Yes") does not. Ranking by literal
 *    length asks the anchor before the option.
 * 2. **An AMBIGUOUS matcher attributes to nothing.** When a matcher hits
 *    more than one group — the normal shape when a form carries two
 *    Yes/No field-lists — there is no evidence which screen the step is
 *    on, so the probe declines to guess and moves to the next matcher.
 *    Previously the first group in enumeration order won, which made the
 *    reported group an artefact of field ordering.
 *
 * Consequence: a step whose every matcher is ambiguous is not attributed
 * at all, so `group-field-list-per-question-walk` goes inert for it. That
 * is the correct direction for a false-positive class — the check is
 * narrow by construction (#858), and a recipe that anchors its taps
 * (what `app-test-cases` emits) is still fully covered.
 */
function matchGroupForStep(
  stepText: string,
  groups: GroupScreen[],
): { groupId: string; matched: string } | null {
  const specs = stepTextMatcherSpecs(stepText);
  if (!specs.length) return null;
  const ranked = [...specs].sort((a, b) => b.text.length - a.text.length);
  for (const spec of ranked) {
    const hits = new Set<string>();
    for (const group of groups) {
      if (group.matchers.some((candidate) => candidateMatchesSpec(candidate, spec))) {
        hits.add(group.groupId);
      }
    }
    if (hits.size === 1) {
      return { groupId: [...hits][0], matched: spec.text };
    }
  }
  return null;
}

/** Find the first form-advance that sits strictly BETWEEN two matched
 * children of the SAME Nova group — the #862 antipattern. Returns null
 * when no group data was supplied or no such advance exists. */
function findGroupInternalAdvance(
  yaml: string,
  groups: GroupScreen[],
): { groupId: string; line: number; firstMatch: string; secondMatch: string } | null {
  if (!groups.length) return null;
  const items = splitTopLevelSteps(yaml);
  let pendingGroup: string | null = null;
  let pendingMatch = '';
  let advanceLine = -1;
  for (const item of items) {
    const kind = classifyStepBlock(item.text);
    if (kind === 'form-advance') {
      // Only the FIRST advance after a group match matters; later ones
      // in the same run would report the same defect twice.
      if (pendingGroup && advanceLine === -1) advanceLine = item.startLine;
      continue;
    }
    const hit = matchGroupForStep(item.text, groups);
    if (!hit) continue;
    if (pendingGroup === hit.groupId && advanceLine !== -1) {
      return {
        groupId: hit.groupId,
        line: advanceLine,
        firstMatch: pendingMatch,
        secondMatch: hit.matched,
      };
    }
    pendingGroup = hit.groupId;
    pendingMatch = hit.matched;
    advanceLine = -1;
  }
  return null;
}

/** One page inside a paginated (group-holding) group: a single non-group
 * child, or a whole innermost group (one field-list screen). */
interface NestedGroupPage {
  /** The paginated group this page sits under (outermost one). */
  groupId: string;
  pageId: string;
  matchers: string[];
}

function pageMatchers(field: NovaFieldSlice): string[] {
  const out: string[] = [];
  const visit = (f: NovaFieldSlice) => {
    if (f.kind === 'hidden') return;
    if (f.kind !== 'group' && f.label) out.push(f.label);
    for (const opt of f.options ?? []) if (opt.label) out.push(opt.label);
    for (const c of f.children ?? []) visit(c);
  };
  visit(field);
  return out;
}

/** Every page under every OUTERMOST paginated group across the apps. Empty
 * unless a caller supplied `fields` with nested `children[]`. */
function collectNestedGroupPages(apps: NovaAppSlice[]): NestedGroupPage[] {
  const out: NestedGroupPage[] = [];
  const pagesOf = (group: NovaFieldSlice, rootId: string) => {
    for (const child of group.children ?? []) {
      if (child.kind === 'hidden') continue;
      if (isPaginatedGroup(child)) {
        pagesOf(child, rootId);
        continue;
      }
      const matchers = pageMatchers(child);
      if (matchers.length) out.push({ groupId: rootId, pageId: child.id, matchers });
    }
  };
  const walk = (fields: NovaFieldSlice[] | undefined) => {
    for (const field of fields ?? []) {
      if (isPaginatedGroup(field)) pagesOf(field, field.id);
      else if (field.kind === 'group') walk(field.children);
    }
  };
  for (const app of apps) for (const mod of app.modules) for (const form of mod.forms) walk(form.fields);
  return out;
}

/** Which nested-group page a step's matchers point at — the longest
 * matcher that hits exactly ONE page wins; an ambiguous matcher
 * attributes nothing (the ace#1548 rule, as in matchGroupForStep). */
function matchNestedPageForStep(
  stepText: string,
  pages: NestedGroupPage[],
): { page: NestedGroupPage; matched: string } | null {
  const specs = [...stepTextMatcherSpecs(stepText)].sort((a, b) => b.text.length - a.text.length);
  for (const spec of specs) {
    const hits = pages.filter((p) => p.matchers.some((c) => candidateMatchesSpec(c, spec)));
    if (hits.length === 1) return { page: hits[0], matched: spec.text };
  }
  return null;
}

/** A `runFlow` whose `when:` makes it conditional. Its matchers say what
 * MIGHT be on screen, not what is, so the page walk ignores it — that is
 * the per-page guarded loop the skill prescribes. */
const GUARDED_STEP_RE = /^\s*-\s+runFlow:\s*\n\s+when:/;

/** First pair of consecutive UNGUARDED steps that land on two different
 * pages of the same paginated group with no form-advance between them
 * (ace#3387). Null when no field data with nested groups was supplied. */
function findNestedGroupPagesWithoutAdvance(
  yaml: string,
  pages: NestedGroupPage[],
): { groupId: string; line: number; firstMatch: string; secondMatch: string } | null {
  if (!pages.length) return null;
  let last: { page: NestedGroupPage; matched: string } | null = null;
  for (const item of splitTopLevelSteps(yaml)) {
    if (FORM_BOUNDARY_STEP_RE.test(item.text) || classifyStepBlock(item.text) === 'form-advance') {
      last = null;
      continue;
    }
    if (GUARDED_STEP_RE.test(item.text)) continue;
    const hit = matchNestedPageForStep(item.text, pages);
    if (!hit) continue;
    if (last && last.page.groupId === hit.page.groupId && last.page.pageId !== hit.page.pageId) {
      return {
        groupId: hit.page.groupId,
        line: item.startLine,
        firstMatch: last.matched,
        secondMatch: hit.matched,
      };
    }
    last = hit;
  }
  return null;
}

/** Palette runFlows that ENTER a form (menu walk / case select / suite
 * launch or re-entry) or LEAVE one (finalize). No form-advance chain can
 * legitimately span one of these, so findFormAdvanceChain resets on them
 * (ace#2575). Broader than ENTRY_STEP_RE, which marks only the steps that
 * land on a form's FIRST screen. */
const FORM_BOUNDARY_STEP_RE =
  /file:\s*(?:learn-tap-module|learn-launch|learn-suite-reentry(?:-from-module)?|deliver-form-walk|deliver-case-select|deliver-launch|content-form-finish(?:-to-suite)?|form-submit)\.yaml/;

/** Walk a recipe's step list and return the first chain of `minChain`+
 * consecutive form-advance steps with no answer step between them.
 * Returns null when no such chain exists. */
function findFormAdvanceChain(
  yaml: string,
  minChain = 2,
): { count: number; firstLine: number } | null {
  const items = splitTopLevelSteps(yaml);

  // Walk items, tracking consecutive form-advance runs. Reset on any
  // 'answer' kind. 'other' kinds (launchApp, takeScreenshot,
  // extendedWaitUntil, runFlow-not-form-advance) are pass-through —
  // they don't reset the chain (an extendedWaitUntil between two
  // chained form-advances is still the antipattern). The chain breaks
  // only on an explicit answer step.
  //
  // A FORM BOUNDARY also resets it (ace#2575). The threshold the caller
  // passes is derived PER FORM (longest label run in one form + 2), so a
  // chain must never span two forms — otherwise bare advances across
  // several consecutive label-only lessons add up into one "chain" and
  // fire on a correct walk. A boundary step is a palette runFlow that
  // enters a form or leaves one (FORM_BOUNDARY_STEP_RE).
  let chainCount = 0;
  let chainStartLine = -1;
  for (const item of items) {
    if (FORM_BOUNDARY_STEP_RE.test(item.text)) {
      chainCount = 0;
      chainStartLine = -1;
      continue;
    }
    const kind = classifyStepBlock(item.text);
    if (kind === 'form-advance') {
      if (chainCount === 0) chainStartLine = item.startLine;
      chainCount++;
      if (chainCount >= minChain) {
        return { count: chainCount, firstLine: chainStartLine };
      }
    } else if (kind === 'answer') {
      chainCount = 0;
      chainStartLine = -1;
    }
  }
  return null;
}

/** Find `tapOn: text: "..."` matchers whose text matches a known PDD-
 * brief naming pattern that Nova rewrites during autobuild. The
 * specific patterns are documented in skills/app-test-cases/SKILL.md
 * § Use live labels from Nova's `get_form` response. */
function findBriefStyleTapOnLabels(
  yaml: string,
): { label: string; line: number }[] {
  const out: { label: string; line: number }[] = [];
  const lines = yaml.split('\n');
  // Match either:
  //   - tapOn: { text: "X" }
  //   - tapOn:
  //       text: "X"
  // We look for `text: "X"` lines that appear after a `tapOn:` opener.
  // Single regex sweep over the whole file is enough for the static-
  // text case (no $vars allowed — those are resolved later).
  const briefPatterns: RegExp[] = [
    /^[LFM]\d+\s*[—\-]\s+\S/, // L0 — Why this matters, F1 - Shop Registration, M1 — Module
    /^Stage\s+\d+\s*[—\-]\s+\S/i, // Stage 1 — Market Analysis
  ];
  let inTapOnBlock = false;
  let tapOnIndent = -1;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*#/.test(line)) continue;
    // Inline mapping form: `- tapOn: { text: "..." }` (one line)
    const inline = line.match(/tapOn:\s*\{[^}]*text:\s*["']([^"']+)["']/);
    if (inline) {
      const label = inline[1];
      if (briefPatterns.some((p) => p.test(label))) {
        out.push({ label, line: i + 1 });
      }
      continue;
    }
    // Mapping-form opener: `<indent>- tapOn:` or `<indent>tapOn:` with
    // no value on the same line.
    const tapOnOpen = line.match(/^(\s*)(?:-\s+)?tapOn:\s*$/);
    if (tapOnOpen) {
      inTapOnBlock = true;
      tapOnIndent = tapOnOpen[1].length;
      continue;
    }
    if (inTapOnBlock) {
      // Continue while we're inside the tapOn mapping (deeper indent
      // than the opener). Exit on a shallower-or-equal line.
      const indentMatch = line.match(/^(\s*)/);
      const indent = indentMatch ? indentMatch[1].length : 0;
      if (line.trim() === '' ) continue;
      if (indent <= tapOnIndent) {
        inTapOnBlock = false;
        // Fall through to re-check this line as a possible new opener.
        i--;
        continue;
      }
      const textMatch = line.match(/^\s*text:\s*["']([^"']+)["']/);
      if (textMatch) {
        const label = textMatch[1];
        if (briefPatterns.some((p) => p.test(label))) {
          out.push({ label, line: i + 1 });
        }
      }
    }
  }
  return out;
}

// ─────────────────────────────────────────────────────────────────────────
// ace#1689 / ace#2876 — option matchers written against markdown-eaten labels.

interface MarkdownEatenOption {
  authored: string;
  rendered: string;
  construct: string;
  field?: string;
}

/** Every supplied option label whose DISPLAYED text differs from its
 * authored text under CommCare's markdown rendering. */
function collectMarkdownEatenOptions(apps: NovaAppSlice[]): MarkdownEatenOption[] {
  const out: MarkdownEatenOption[] = [];
  const visit = (field: NovaFieldSlice, depth: number): void => {
    if (depth > 8) return;
    for (const opt of field.options ?? []) {
      const authored = opt.label?.trim();
      if (!authored) continue;
      const { rendered, construct } = renderMarkdownLabel(authored);
      if (construct && rendered !== authored) {
        out.push({ authored, rendered, construct, field: field.label });
      }
    }
    for (const child of field.children ?? []) visit(child, depth + 1);
  };
  for (const app of apps) {
    for (const mod of app.modules) {
      for (const form of mod.forms) {
        for (const field of form.fields ?? []) visit(field, 0);
      }
    }
  }
  return out;
}

/** Unescape a YAML double-quoted scalar body for the escapes recipes
 * actually use: `\\` -> `\` and `\"` -> `"`. */
function unescapeDoubleQuoted(raw: string): string {
  return raw.replace(/\\(["\\])/g, '$1');
}

/**
 * Every `text:` matcher (outside an `inputText` step, whose `text:` is a
 * typed VALUE, not a selector) that full-matches an authored markdown-eaten
 * option label but NOT the label CommCare actually renders.
 */
function findMarkdownEatenOptionMatchers(
  yaml: string,
  options: MarkdownEatenOption[],
): ({ matcher: string; line: number } & MarkdownEatenOption)[] {
  if (options.length === 0) return [];
  const out: ({ matcher: string; line: number } & MarkdownEatenOption)[] = [];
  const lines = yaml.split('\n');
  let inInputText = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*#/.test(line)) continue;
    // A new list item resets the step context.
    const item = line.match(/^\s*-\s+([A-Za-z]+)/);
    if (item) inInputText = item[1] === 'inputText';
    if (inInputText) continue;
    const m = line.match(/(?:^|[\s{,])text:\s*(?:"((?:[^"\\]|\\.)*)"|'([^']*)')/);
    if (!m) continue;
    const matcher = m[1] !== undefined ? unescapeDoubleQuoted(m[1]) : m[2];
    if (!matcher) continue;
    for (const opt of options) {
      if (
        maestroTextMatches(matcher, opt.authored) &&
        !maestroTextMatches(matcher, opt.rendered)
      ) {
        out.push({ matcher, line: i + 1, ...opt });
        break;
      }
    }
  }
  return out;
}

/** Every `text:` matcher in a recipe, outside comments and outside an
 * `inputText` step (whose `text:` is a typed VALUE, not a selector). */
function recipeTextMatchers(yaml: string): { matcher: string; line: number }[] {
  const out: { matcher: string; line: number }[] = [];
  const lines = yaml.split('\n');
  let inInputText = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*#/.test(line)) continue;
    const item = line.match(/^\s*-\s+([A-Za-z]+)/);
    if (item) inInputText = item[1] === 'inputText';
    if (inInputText) continue;
    const m = line.match(/(?:^|[\s{,])text:\s*(?:"((?:[^"\\]|\\.)*)"|'([^']*)')/);
    if (!m) continue;
    const matcher = m[1] !== undefined ? unescapeDoubleQuoted(m[1]) : m[2];
    if (matcher) out.push({ matcher, line: i + 1 });
  }
  return out;
}

interface OptionLabelIndex {
  /** Every option label as authored AND as rendered, with its question. */
  options: { label: string; field?: string }[];
  /** Every question label — a matcher equal to one is a label anchor. */
  questionLabels: string[];
}

function collectOptionLabelIndex(apps: NovaAppSlice[]): OptionLabelIndex {
  const options: { label: string; field?: string }[] = [];
  const questionLabels: string[] = [];
  const visit = (field: NovaFieldSlice, depth: number): void => {
    if (depth > 8) return;
    if (field.label?.trim()) questionLabels.push(field.label.trim());
    for (const opt of field.options ?? []) {
      const authored = opt.label?.trim();
      if (!authored) continue;
      options.push({ label: authored, field: field.label });
      const { rendered } = renderMarkdownLabel(authored);
      if (rendered && rendered !== authored) options.push({ label: rendered, field: field.label });
    }
    for (const child of field.children ?? []) visit(child, depth + 1);
  };
  for (const app of apps) {
    for (const mod of app.modules) {
      for (const form of mod.forms) {
        for (const field of form.fields ?? []) visit(field, 0);
      }
    }
  }
  return { options, questionLabels };
}

/**
 * Every `text:` matcher that full-matches no supplied option or question
 * label but IS a strict prefix-match of an option label (ace#3350).
 */
function findOptionMatchersMissingSuffix(
  yaml: string,
  index: OptionLabelIndex,
): { matcher: string; line: number; option: string; field?: string }[] {
  if (index.options.length === 0) return [];
  const out: { matcher: string; line: number; option: string; field?: string }[] = [];
  for (const { matcher, line } of recipeTextMatchers(yaml)) {
    if (index.options.some((o) => maestroTextMatches(matcher, o.label))) continue;
    if (index.questionLabels.some((l) => maestroTextMatches(matcher, l))) continue;
    const prefixed = `(?:${matcher}).*`;
    const hit = index.options.find((o) => maestroTextMatches(prefixed, o.label));
    if (hit) out.push({ matcher, line, option: hit.label, field: hit.field });
  }
  return out;
}

/**
 * Find inputText steps whose value is a GPS coordinate string — the
 * broken "type a geopoint as text" pattern (jjackson/ace#686). A native
 * CommCare geopoint is a Capture-button widget; typing a
 * "lat lon [alt accuracy]" string collapses to one token (spaces don't
 * survive entry into the field) and makes the form's
 * `selected-at(<gps>, 1)` calc throw `Calculation Error … list with only
 * 1 element` at runtime. The signature is unambiguous: a value that
 * starts with two space- or `%s`-separated signed decimals (a lat/lon
 * pair) — a real form option label or text answer never looks like that.
 * Matches scalar `inputText: "..."` and a mapping-form `text: "..."`,
 * including adb-style `%s`/`%20`-escaped spaces.
 */
function findGeopointStringInputs(
  yaml: string,
): { value: string; line: number }[] {
  const out: { value: string; line: number }[] = [];
  const lines = yaml.split('\n');
  const geoSig = /^\s*-?\d{1,3}\.\d+(?:\s+|%s|%20)-?\d{1,3}\.\d+/;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*#/.test(line)) continue;
    // scalar form: `- inputText: "12.0 8.5 500 10"` (quotes optional).
    // Requires a non-empty value, so a bare `inputText:` mapping opener
    // (no value on the line) is not matched here.
    const scalar = line.match(/\binputText:\s*["']?([^"'\n]+?)["']?\s*$/);
    if (scalar && geoSig.test(scalar[1])) {
      out.push({ value: scalar[1].trim(), line: i + 1 });
      continue;
    }
    // mapping form: a `text: "..."` value line (under an inputText block).
    const textVal = line.match(/^\s*text:\s*["']?([^"'\n]+?)["']?\s*$/);
    if (textVal && geoSig.test(textVal[1])) {
      out.push({ value: textVal[1].trim(), line: i + 1 });
    }
  }
  return out;
}

// ─────────────────────────────────────────────────────────────────────────
// ace#1554 / ace#1299 — the two field-list INPUT defects.
//
// Both key on ONE recognised shape, the focus-tap idiom
// `skills/app-test-cases/SKILL.md § group-field-list walk` item 3 emits:
//
//     - scrollUntilVisible: {element: {text: <anchor>}, centerElement: true}
//     - tapOn: {below: {text: <anchor>}}
//     - inputText: "<value>"
//
// Everything here is pure set/string logic over the recipe text plus the
// Nova fields already in hand — unit-test class per CLAUDE.md, not
// device-truth (precedent ace#1235).

/** A field flattened for focus-anchor resolution: one rendered question
 * label, plus the hint that renders between it and the EditText. Group
 * children are lifted to the top level — a group is one field-list
 * screen, and its children are the things a recipe anchors on. */
interface AnchorField {
  id: string;
  label: string;
  hint?: string;
}

/** Every label-bearing field across the supplied apps, group children
 * included. `hidden` fields render nothing, so they are skipped. */
function collectAnchorFields(apps: NovaAppSlice[]): AnchorField[] {
  const out: AnchorField[] = [];
  const visit = (field: NovaFieldSlice, depth: number): void => {
    if (depth > 8 || field.kind === 'hidden') return;
    if (field.label && field.label.trim()) {
      out.push({ id: field.id, label: field.label, hint: field.hint });
    }
    for (const child of field.children ?? []) visit(child, depth + 1);
  };
  for (const app of apps) {
    for (const mod of app.modules) {
      for (const form of mod.forms) {
        for (const field of form.fields ?? []) visit(field, 0);
      }
    }
  }
  return out;
}

/** One recognised input focus tap: a `tapOn:` carrying a `below:` anchor
 * whose IMMEDIATELY following step is an `inputText`. */
interface InputFocusStep {
  /** 1-based line the tapOn step starts on. */
  line: number;
  /** Index into `splitTopLevelSteps` — everything before it is "earlier". */
  stepIndex: number;
  /** The anchor matchers read out of the `below:` block only. */
  anchorSpecs: StepTextMatcherSpec[];
}

/**
 * Pull the block of a step belonging to one key — `below:`, `when:` — as
 * raw text. Returns the inline remainder for the flow form
 * (`below: {text: "x"}`) and the indented sub-block otherwise. Null when
 * the key is absent.
 */
function extractKeyBlock(stepText: string, key: string): string | null {
  const lines = stepText.split('\n');
  const keyRe = new RegExp(`^(\\s*)(-\\s+)?${key}:(.*)$`);
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(keyRe);
    if (!m) continue;
    if (m[3].trim()) return m[3];
    // A `- key:` line's children are indented past the dash, not past the
    // whitespace before it.
    const indent = m[1].length + (m[2] ? m[2].length : 0);
    const block: string[] = [];
    for (let j = i + 1; j < lines.length; j++) {
      if (lines[j].trim() === '') continue;
      const childIndent = lines[j].match(/^(\s*)/)![1].length;
      if (childIndent <= indent) break;
      block.push(lines[j]);
    }
    return block.join('\n');
  }
  return null;
}

/**
 * Every input focus tap in a recipe.
 *
 * Requiring the `inputText` to be the very next top-level step is the
 * narrowing that keeps this off everything else a `below:` anchor is used
 * for — `connect-claim-opp.yaml` scopes a View-Opportunity button that
 * way, and an option addressed by `below:` is not an input. Anything
 * between the tap and the text is evidence we are not looking at the
 * focus idiom, so the probe declines.
 */
function findInputFocusSteps(yaml: string): InputFocusStep[] {
  const items = splitTopLevelSteps(yaml);
  const out: InputFocusStep[] = [];
  for (let i = 0; i < items.length; i++) {
    if (!/^\s*-\s+tapOn:/.test(items[i].text)) continue;
    const below = extractKeyBlock(items[i].text, 'below');
    if (!below) continue;
    // An `eraseText` may sit between the focus tap and the text — that is
    // the sanctioned shape since ace#1844 (inputText appends, so every
    // input is erased first), and it is still the focus idiom. Nothing
    // else is tolerated between them.
    const next = items[i + 1];
    if (!next) continue;
    const textStep = /^\s*-\s+eraseText\b/.test(next.text) ? items[i + 2] : next;
    if (!textStep || !/^\s*-\s+inputText:/.test(textStep.text)) continue;
    const anchorSpecs = stepTextMatcherSpecs(below);
    if (!anchorSpecs.length) continue;
    out.push({ line: items[i].startLine, stepIndex: i, anchorSpecs });
  }
  return out;
}

/**
 * An input focus tap anchored on the QUESTION LABEL of a field that
 * carries a HINT (ace#1299 § 1).
 *
 * Four silence guards, in the order they fire. Each one exists because
 * flagging under that uncertainty would halt Phase 3 on a recipe the
 * re-author would emit again:
 *
 *   1. **No hint anywhere → return immediately.** Absent `hint` data is
 *      indistinguishable from a hint-free app, and assuming the latter is
 *      how a missing-data case becomes a blocking failure (ace#1554).
 *   2. **The anchor matches SOME field's hint → the step is fine.** That
 *      is the sanctioned idiom, however the recipe wrote it.
 *   3. **An ambiguous anchor attributes to nothing** — the ace#1548 rule.
 *      More than one field's label satisfying the matcher is no evidence
 *      about which field this is, so the probe does not pick one by
 *      enumeration order.
 *   4. **A resolved field with no hint is CORRECT** — #1299's own table:
 *      8 of 14 inputs had no hint and rightly anchored on the label,
 *      because there the label IS the element directly above the input.
 */
function findInputAnchorSkipsHint(
  yaml: string,
  anchorFields: AnchorField[],
): { line: number; fieldId: string; anchor: string; hint: string } | null {
  const hasHint = (f: AnchorField): boolean => !!f.hint && f.hint.trim() !== '';
  if (!anchorFields.some(hasHint)) return null;

  for (const step of findInputFocusSteps(yaml)) {
    const anchorsAHint = step.anchorSpecs.some((spec) =>
      anchorFields.some((f) => hasHint(f) && candidateMatchesSpec(f.hint!, spec)),
    );
    if (anchorsAHint) continue;

    for (const spec of step.anchorSpecs) {
      const hits = anchorFields.filter((f) => candidateMatchesSpec(f.label, spec));
      const ids = new Set(hits.map((f) => f.id));
      if (ids.size !== 1) continue;
      const field = hits[0];
      if (!hasHint(field)) continue;
      return { line: step.line, fieldId: field.id, anchor: spec.text, hint: field.hint! };
    }
  }
  return null;
}

/**
 * A `below:`-SCOPED option tap whose preceding guarded pre-scroll is
 * GLOBAL — the option-tap sibling of `findGuardedInputFocusScroll`
 * (ace#2426).
 *
 * `findGuardedInputFocusScroll` deliberately never fires on an option tap,
 * because for a BARE option tap the anchor IS the tap target and the guard
 * is correct (ace#1070). That is true only while the tap is bare. A
 * `below:`-scoped tap addresses a strictly NARROWER region than a global
 * `notVisible` on the same literal — `below` is a per-`ElementSelector`
 * property compiled into a `Filters.below(...)` stage, and a `when:`
 * condition carries its own selector — so the guard can be false while the
 * tap's own region holds nothing, which is precisely the state that needs
 * the scroll.
 *
 * Silence guards, in firing order. Each is the difference between a rail
 * and a Phase 3 halt whose remediation is a no-op (the #858 tax):
 *
 *   1. **The tap must carry a `below:`.** A bare option tap under a global
 *      guard is the sanctioned ace#1070 shape.
 *   2. **The tap must not be the input-focus idiom** — that is 6.8's
 *      class, and double-reporting one defect is not a second finding.
 *   3. **Exactly one non-anchor `text:` matcher**, else there is no
 *      evidence which literal is the option (the ace#1548 rule).
 *   4. **The guard must scroll to that same option literal and name it in
 *      its own `when:`** — a guard about some other element is not this.
 *   5. **A guard step carrying ANY `below:` is left alone**, and an
 *      unconditional scroll for the option anywhere earlier clears the
 *      tap. Under either, the needed scroll is not being suppressed, and
 *      a wrong-anchor guard is a claim this check has no evidence for.
 */
function findUnscopedGuardForScopedOptionTap(
  yaml: string,
): { line: number; guardLine: number; option: string; anchor: string } | null {
  const items = splitTopLevelSteps(yaml);
  const focusTapLines = new Set(findInputFocusSteps(yaml).map((s) => s.line));

  for (let i = 0; i < items.length; i++) {
    const text = items[i].text;
    if (!/^\s*-\s+tapOn:/.test(text)) continue;
    if (focusTapLines.has(items[i].startLine)) continue; // guard 2

    const below = extractKeyBlock(text, 'below'); // guard 1
    if (!below) continue;
    const anchorSpecs = stepTextMatcherSpecs(below);
    if (!anchorSpecs.length) continue;
    const anchorTexts = new Set(anchorSpecs.map((s) => s.text));

    const optionSpecs = stepTextMatcherSpecs(text).filter((s) => !anchorTexts.has(s.text));
    if (optionSpecs.length !== 1) continue; // guard 3
    const option = optionSpecs[0].text;

    let guardLine = -1;
    let cleared = false;
    for (let j = 0; j < i; j++) {
      const g = items[j].text;
      if (!/scrollUntilVisible/.test(g)) continue;
      if (!stepTextMatcherSpecs(g).some((s) => s.text === option)) continue; // guard 4
      if (!isGuardedScrollStep(g)) {
        cleared = true; // an unconditional scroll for the option already fires
        continue;
      }
      const when = extractKeyBlock(g, 'when') ?? '';
      if (!stepTextMatcherSpecs(when).some((s) => s.text === option)) continue; // guard 4
      if (extractKeyBlock(g, 'below') !== null) {
        cleared = true; // guard 5 — already scoped (or scoped to something
        continue; //      else, which this check has no evidence about)
      }
      if (guardLine === -1) guardLine = items[j].startLine;
    }

    if (guardLine !== -1 && !cleared) {
      return { line: items[i].startLine, guardLine, option, anchor: anchorSpecs[0].text };
    }
  }
  return null;
}

/**
 * An `inputText` step with no `eraseText` immediately before it
 * (ace#1844).
 *
 * Maestro's `inputText` APPENDS at the cursor. A field holding a Nova
 * casedb preload, an XForm default, or a stray character therefore ends
 * up with both values concatenated, and the leg either dies somewhere
 * downstream of a cross-field constraint (reading as a selector fault) or
 * — worse — reports `pass` on wrong data.
 *
 * Deliberately the WIDEST of this file's checks, and it can afford to be:
 * every other class here pays the #858 false-positive tax (a wrong flag
 * halts Phase 3 in an `incomplete` re-author loop whose remediation is a
 * no-op), but a redundant `eraseText` on an already-empty field is a
 * runtime no-op, so "flag it" is never the expensive answer. It reads raw
 * lines rather than only top-level steps so an `inputText` nested inside a
 * `runFlow: commands:` block is covered too; "immediately before" means
 * the previous SIBLING step at the same indent, which is where a
 * `- eraseText` has to be to apply to this input.
 *
 * An `inputText` that opens its block has no preceding sibling and IS
 * flagged — CommCare autofocuses the first input of a field-list, and a
 * preloaded first field is exactly the live ace#1844 case.
 */
function findInputWithoutErase(yaml: string): { line: number; value: string } | null {
  const lines = yaml.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^(\s*)-\s+inputText:(.*)$/);
    if (!m) continue;
    const indent = m[1].length;
    let prev: string | null = null;
    for (let j = i - 1; j >= 0; j--) {
      const line = lines[j];
      if (line.trim() === '' || /^\s*#/.test(line)) continue;
      const lead = line.match(/^(\s*)/)![1].length;
      // Deeper than us → a continuation of an earlier sibling; keep going.
      if (lead > indent) continue;
      // Same indent AND a step dash → the previous sibling step.
      if (lead === indent && /^\s*-\s/.test(line)) prev = line;
      break;
    }
    if (prev && /^\s*-\s+eraseText\b/.test(prev)) continue;
    return { line: i + 1, value: m[2].trim() };
  }
  return null;
}

/** Does a step both carry a `when: notVisible` condition and issue a
 * scroll? The guarded shape ace#1299 § 2 indicts. */
function isGuardedScrollStep(stepText: string): boolean {
  if (!/scrollUntilVisible/.test(stepText)) return false;
  const when = extractKeyBlock(stepText, 'when');
  return when !== null && /notVisible/.test(when);
}

/**
 * A centring scroll onto an input focus anchor that is wrapped in
 * `when: notVisible: <that same anchor>` (ace#1299 § 2 — "the more
 * important half of the bug").
 *
 * The guard cannot see the failure it is nominally guarding against: the
 * real one is "anchor VISIBLE, its EditText still below the fold", so
 * `notVisible: <anchor>` evaluates false and the scroll never runs.
 *
 * Narrow by construction, per the #858 tax:
 *
 *   * only fires on the input focus idiom (`tapOn: below:` + `inputText`),
 *     never on an option tap — there the anchor IS the tap target and the
 *     guard is CORRECT (ace#1070), which is exactly the discriminator
 *     SKILL.md states;
 *   * the guard step must name the same anchor literal in BOTH its
 *     `notVisible` condition and its scroll target, so a guard on some
 *     other element is left alone;
 *   * an unconditional scroll for the same anchor anywhere earlier clears
 *     the tap — the needed scroll does fire, so there is no defect;
 *   * a recipe with NO scroll for the anchor is not this class and is not
 *     flagged here.
 */
function findGuardedInputFocusScroll(
  yaml: string,
): { line: number; guardLine: number; anchor: string } | null {
  const items = splitTopLevelSteps(yaml);
  for (const step of findInputFocusSteps(yaml)) {
    for (const spec of step.anchorSpecs) {
      let guardLine = -1;
      let unconditional = false;
      for (let i = 0; i < step.stepIndex; i++) {
        const text = items[i].text;
        if (!/scrollUntilVisible/.test(text)) continue;
        const targets = stepTextMatcherSpecs(text).map((s) => s.text);
        if (!targets.includes(spec.text)) continue;
        if (isGuardedScrollStep(text)) {
          const when = extractKeyBlock(text, 'when') ?? '';
          if (!stepTextMatcherSpecs(when).some((s) => s.text === spec.text)) continue;
          if (guardLine === -1) guardLine = items[i].startLine;
        } else {
          unconditional = true;
        }
      }
      if (guardLine !== -1 && !unconditional) {
        return { line: step.line, guardLine, anchor: spec.text };
      }
    }
  }
  return null;
}

/**
 * Would a Maestro `text: "<pattern>"` selector match a row labelled `label`?
 *
 * Mirrors Maestro's own matcher rather than guessing at it (ace#2792).
 * `maestro.Filters.textMatches` (maestro-client.jar) keeps a node when
 * `regex.matches(text.replace('\n', ' ')) || regex.pattern == text`, and
 * `maestro.orchestra.Orchestra.REGEX_OPTIONS` builds that regex with
 * IGNORE_CASE + DOT_MATCHES_ALL + MULTILINE. `Regex.matches` is a FULL match,
 * so MULTILINE cannot loosen it; JS gets the same semantics from an anchored
 * non-capturing group with the `i` and `s` flags (no `m`, which in JS would
 * let `^`/`$` match at line breaks). A pattern that is not a valid regex can
 * still match by the literal-equality arm.
 */
export function maestroTextMatches(pattern: string, label: string): boolean {
  if (pattern === label) return true;
  let re: RegExp;
  try {
    re = new RegExp(`^(?:${pattern})$`, 'is');
  } catch {
    return false;
  }
  return re.test(label.replace(/\n/g, ' '));
}
