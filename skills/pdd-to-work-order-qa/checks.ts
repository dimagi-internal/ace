/**
 * Static QA checks for `pdd-to-work-order-qa`.
 *
 * Operates on the work-order markdown body. Some checks take additional
 * inputs (the decisions.yaml string, the declared archetype) — they're
 * separate exported functions, all of them pure.
 *
 * Imported by:
 *   - The skill body at runtime via the QA runner
 *   - Per-skill tests under `test/skills/pdd-to-work-order-qa/`
 *
 * The `CHECKS` array is the canonical ordering. Static checks that need
 * supplementary context (decisions.yaml, archetype) receive it via
 * `QACheckContext` — see qa-types.ts for the shape.
 */
import type { QACheck, QACheckContext, QACheckResult } from '../../lib/qa-types';
import { normalizeDriveExport } from '../../lib/drive-export';
import { classifyGrainRelation, readProgramParameter } from '../../lib/payment-grain';
import { compareCommercialTerms } from '../../lib/commercial-terms-consistency';
import { COUNTRY_CURRENCY } from '../../lib/program-locale';
import { checkTextAgainstDenyList, parseConfidentialityYaml } from '../../lib/llo-facing-deny-list';

/**
 * The 11 required headings in a complete work order. Matched against
 * `##` and `###` lines, tolerant of leading numeric prefixes (`## 1.`,
 * `### 4.1`) and bold-wrapping (`## **Background**`).
 *
 * A slot may be a single heading name, or a LIST of accepted alternatives —
 * the slot is satisfied when ANY alternative is present, and the FIRST entry
 * is the canonical name the failure detail and auto-fix hint name.
 *
 * ## Why § 5 has two names
 *
 * Operator ruling 2026-11-25 retired the week-by-week schedule and renamed the
 * section: *"a better design will be to not create a week by week plan. Let the
 * partners decide how they want to plan it."* Commit 05106091 carried the
 * rename through `templates/work-order-template.md` (the renderer's source),
 * `skills/pdd-to-work-order/SKILL.md`, the playbook and the token-contract test
 * — but not through this constant, which kept demanding `Timeline and
 * Milestones`.
 *
 * That left two checks in this very file contradicting each other. The template
 * renders `## 5. Deliverables and Deadlines`, so the ONLY way to satisfy
 * `all_required_sections_present` was to hand-add a heading the template does
 * not carry — which is the improvisation `rendered_from_template` exists to
 * forbid. Every correctly-rendered work order failed QA, and a passing one
 * would have had to be wrongly rendered. Live: opp `accra-vendor-survey`, run
 * `20261125-1637`, halted `incomplete` on this twice.
 *
 * Both names stay accepted deliberately — work orders rendered before the
 * ruling are still valid contracts and must not start failing QA.
 *
 * *Enforced:* `test/skills/pdd-to-work-order-qa/required-sections-match-template.test.ts`
 * fails CI if any slot names no heading `templates/work-order-template.md`
 * actually renders, so this constant cannot drift away from the template again.
 */
export const REQUIRED_SECTIONS: Array<string | string[]> = [
  'Background',
  'Scope of Work',
  'Geographic Coverage',
  'Deliverables and Verification',
  ['Deliverables and Deadlines', 'Timeline and Milestones'],
  'Payment Terms',
  'Roles and Responsibilities',
  'Permissions, Ethics, and Compliance',
  'Data Handling',
  'Signatures',
  'Annexures',
];

const REQUIRED_WO_DECISION_IDS = [
  'wo-number',
  'wo-period-of-performance',
  'wo-total-not-to-exceed-usd',
  'wo-payment-schedule-split',
];

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Drive-export escape normalisation. Lives in `lib/drive-export.ts` because
 * `idea-to-pdd-qa` hit the identical class through its own read path
 * (dimagi-internal/ace#1617) — see that module for the full mechanism. Applied
 * at the entry of every body check below so the reader's `exportAs` is never
 * load-bearing: `SKILL.md` § Process step 1 mandates `text/plain` here, its
 * sibling mandates `text/markdown`, and both must score the same document
 * identically (dimagi-internal/ace#1609).
 *
 * Re-exported so callers and tests that already import it from this module
 * keep working.
 */
export { normalizeDriveExport } from '../../lib/drive-export';

/**
 * Check 1: All 11 required work-order sections are present.
 *
 * Heading-match tolerance (intentional — real work orders vary):
 *   ✓ numbered prefix:  `## 1. Background`, `### 4.1 Primary Deliverable`
 *   ✓ bold-wrapped:     `## **Background**`
 *   ✓ trailing context: `## Background — context`
 *   ✓ case variation:   `## background`
 *   ✗ truncated:        `## Backgrd`
 *
 * A slot carrying ALTERNATIVE names (see `REQUIRED_SECTIONS`) is satisfied by
 * any one of them; only the first — the canonical name — is reported when the
 * slot is missing entirely.
 */
export function checkAllRequiredSectionsPresent(raw: string): QACheckResult {
  const wo = normalizeDriveExport(raw);
  const missing: string[] = [];
  for (const slot of REQUIRED_SECTIONS) {
    const accepted = Array.isArray(slot) ? slot : [slot];
    // Match a section-heading line. Accepts BOTH:
    //   - markdown source (`## 1. Background`, `### 4.1 Primary Deliverable`, `## **Background**`)
    //   - Google Docs plain-text export (`1. Background`, `4.1 Primary Deliverable`, `Signatures`)
    // The `##`/`###` prefix is optional so the same check works against either source.
    const present = accepted.some((section) =>
      new RegExp(
        // Tolerate leading whitespace — gdoc plain-text export tab-indents
        // section headings that abut a preceding table (sections 1, Signatures,
        // Annexures in the work-order template).
        `^\\s*(?:#{2,3}\\s+)?(?:\\*\\*)?(?:\\d+(?:\\.\\d+)?\\.?\\s+)?(?:\\*\\*)?${escapeRegExp(section)}\\b`,
        'mi',
      ).test(wo),
    );
    if (!present) {
      missing.push(accepted[0]);
    }
  }
  if (missing.length === 0) return { pass: true };
  return {
    pass: false,
    detail: `missing required section(s): ${missing.map((s) => `§ ${s}`).join(', ')}`,
    auto_fix_hint:
      `regenerate the work order with explicit instructions to include each missing section. ` +
      `Missing: ${missing.join(', ')}. ` +
      `Heading match tolerates numbered prefixes (\`## 1.\`, \`### 4.1\`), bold wrapping (\`## **X**\`), ` +
      `the bare gdoc-plain-text form (\`1. Background\`, \`Signatures\`), ` +
      `and trailing context after the section name. The full required-section list is in ` +
      `templates/work-order-template.md.`,
  };
}

/**
 * Check 2: All four required `wo-*` decision rows are present in decisions.yaml.
 *
 * Parses the YAML structure looking for `id: <name>` entries — robust to row order.
 * Doesn't fully validate the schema (that's decisions-schema.ts's job); just confirms
 * the four IDs exist somewhere in the document.
 */
export function checkRequiredWoDecisionsPresent(decisionsYaml: string): QACheckResult {
  const missing: string[] = [];
  for (const id of REQUIRED_WO_DECISION_IDS) {
    // Match `id: <name>` (with optional quoting) on its own line in the YAML.
    const re = new RegExp(`^\\s*-?\\s*id:\\s*['"]?${escapeRegExp(id)}['"]?\\s*$`, 'm');
    if (!re.test(decisionsYaml)) {
      missing.push(id);
    }
  }
  if (missing.length === 0) return { pass: true };
  return {
    pass: false,
    detail: `decisions.yaml missing required wo-* row(s): ${missing.join(', ')}`,
    auto_fix_hint:
      `add the following decision rows to decisions.yaml under \`decisions:\`, each with phase=1-design, ` +
      `skill=pdd-to-work-order, status=ai-default, and an appropriate question/ai-default/source/options: ` +
      missing.join(', '),
  };
}

/**
 * Check 3: Period of Performance has both start + end dates (`YYYY-MM-DD to YYYY-MM-DD`)
 * OR an explicit `[...]` placeholder. Scaffolding `{{...}}` markers fail.
 */
export function checkPeriodOfPerformanceComplete(raw: string): QACheckResult {
  const wo = normalizeDriveExport(raw);
  // Find the Period of Performance value. Tries two layouts:
  //   - markdown table:  `| Period of Performance | 2026-05-22 to 2026-07-31 |`
  //   - gdoc plain text: `Period of Performance\n\t2026-05-22 to 2026-07-31` (label
  //     and value on separate lines; cell prefix may be tab or whitespace).
  const mdMatch = wo.match(/\|\s*Period of Performance\s*\|\s*([^|\n]+?)\s*\|/i);
  const gdocMatch = wo.match(/Period of Performance[\s\r\n]*?[\t ]+([^\r\n]+)/i);
  const m = mdMatch ?? gdocMatch;
  if (!m) {
    return {
      pass: false,
      detail: 'no Period of Performance row found in the header table',
      auto_fix_hint:
        'add a `| Period of Performance | YYYY-MM-DD to YYYY-MM-DD |` row to the header table (or `[TBD]` if dates are still being finalized)',
    };
  }
  const value = m[1].trim();
  const explicitRange = /\d{4}-\d{2}-\d{2}\s+to\s+\d{4}-\d{2}-\d{2}/.test(value);
  // Prose date ranges are house style for the work-order producer
  // (e.g. "May 22, 2026 to July 31, 2026", "Jul 31 2026"). Accept a full or
  // 3-letter month name (optional trailing period, optional comma) on BOTH
  // sides of "to" — a faithful prose render must not trigger an auto-fix loop
  // every run. (jjackson/ace#733)
  const proseRange =
    /[A-Z][a-z]+\.?\s+\d{1,2},?\s+\d{4}\s+to\s+[A-Z][a-z]+\.?\s+\d{1,2},?\s+\d{4}/.test(value);
  const explicitPlaceholder = /^\[[^\]]+\]$/.test(value);
  if (explicitRange || proseRange || explicitPlaceholder) return { pass: true, detail: value };
  return {
    pass: false,
    detail: `Period of Performance value '${value}' is incomplete (need a start and end date: 'YYYY-MM-DD to YYYY-MM-DD', 'Mon DD, YYYY to Mon DD, YYYY', or '[TBD]')`,
    auto_fix_hint:
      'fill the Period of Performance cell with both a start and end date — ISO `YYYY-MM-DD to YYYY-MM-DD` or prose `Mon DD, YYYY to Mon DD, YYYY` — ' +
      'or a single bracketed placeholder spanning the whole cell, e.g. `[TBD]` or `[Start and end dates set at award]`: ' +
      'one pair of brackets, no nested `]` — NOT two bracketed spans joined by "to". ' +
      'Scaffolding `{{...}}` markers must not leak through.',
  };
}

/**
 * Check 4: Payment schedule percentages in § 6.2 sum to exactly 100.
 *
 * Extracts the section body between `## 6.2` (or `### 6.2`) and the next `##` /`###`
 * heading, finds all `\d+%` matches, sums them. Tolerates table cells, prose, or
 * mixed. Section 6.2 might be `### 6.2 Payment Schedule` (subsection of § 6) so
 * the extractor matches either heading level.
 */
/**
 * The percentages in § 6.2 that are actually MILESTONE SHARES.
 *
 * ## Why this is not a blind scrape (dimagi-internal/ace#2270)
 *
 * This used to be `body.match(/(\d{1,3})\s*%/g)` over the whole § 6.2 body,
 * summing every percentage it found. That treats any percentage appearing
 * anywhere in the section as a milestone share, and § 6.2 legitimately carries
 * others: a Trigger cell naming the Learn gate ("has completed the Connect
 * Learn app at 100%"), or closing prose stating a quality threshold ("a field
 * worker below 80% back-check agreement is coached"). Both are ordinary
 * contract language, and both made a CORRECT 40/60 split read as 200% / 180%.
 *
 * Measured on bednet-check-2-visit/20260908-1544: QA returned 13/14 with the
 * milestone split correct on both attempts, and the `auto_fix_hint` told the
 * producer to "adjust the milestone percentages" — pointing at the two numbers
 * that were already right. The failure is worse than noise because the hint
 * misdirects the auto-fix loop away from the actual cause.
 *
 * A milestone share occupies its OWN table cell, so it is a cell whose entire
 * content is a percentage. Cells arrive in two shapes and both are handled:
 * a gdoc plain-text export puts each cell on its own tab-prefixed line, while
 * markdown source puts them pipe-delimited on one line.
 *
 * **Falls back to the blind scrape when no percentage-only cell exists**, so a
 * schedule written as prose ("40% on mobilization, 60% on reconciliation")
 * keeps working — the docstring above promises tolerance of "table cells,
 * prose, or mixed", and narrowing to cells alone would have broken the prose
 * form to fix the table one.
 */
function milestonePercentages(body: string): string[] {
  const PCT_ONLY = /^(\d{1,3})(?:\.\d+)?\s*%$/;
  const cells: string[] = [];
  for (const line of body.split(/\r?\n/)) {
    // Markdown table row → pipe-delimited cells; anything else → one cell.
    const parts = line.includes('|') ? line.split('|') : [line];
    for (const part of parts) cells.push(part.trim());
  }
  const cellShares = cells.filter((c) => PCT_ONLY.test(c));
  if (cellShares.length > 0) return cellShares;
  return body.match(/(\d{1,3})\s*%/g) ?? [];
}

export function checkPaymentScheduleSumsTo100(raw: string): QACheckResult {
  const wo = normalizeDriveExport(raw);
  const body = extractNumberedSection(wo, '6.2');
  if (body === null) {
    return {
      pass: false,
      detail: 'missing § 6.2 Payment Schedule section',
      auto_fix_hint:
        'add a `### 6.2 Payment Schedule` section with a table of milestones, each row showing % of total; percentages must sum to 100',
    };
  }
  const matches = milestonePercentages(body);
  if (matches.length === 0) {
    return {
      pass: false,
      detail: '§ 6.2 Payment Schedule has no `%` percentages',
      auto_fix_hint:
        'populate § 6.2 with a milestone table whose `% of Total` column contains percentages summing to 100',
    };
  }
  const total = matches.reduce((sum, m) => sum + parseInt(m, 10), 0);
  if (total === 100) return { pass: true, detail: `${matches.length} milestone(s) sum to 100%` };
  return {
    pass: false,
    detail: `§ 6.2 Payment Schedule milestones sum to ${total}% (need 100%)`,
    auto_fix_hint:
      `adjust the milestone percentages in § 6.2 so they sum to exactly 100. Current values: ${matches.join(', ')} = ${total}%.`,
  };
}

// ── Currency ───────────────────────────────────────────────────────

/**
 * The ISO-4217 codes ACE recognises when it meets one in a contract, taken
 * from `lib/program-locale.ts`'s country→currency table — the same table
 * `idea-to-pdd-qa § launch_parameters_present` validates a PDD's
 * `opportunity_currency` against. Sharing the source is the point: the PDD and
 * the Work Order cannot disagree about what counts as a currency.
 */
const KNOWN_CURRENCY_CODES: ReadonlySet<string> = new Set(Object.values(COUNTRY_CURRENCY));

/** Only used when no programme currency reaches this QA at all. */
const DEFAULT_CURRENCY = 'USD';

/**
 * Which currency is this Work Order's money denominated in?
 *
 * The programme currency is not this check's to invent — it is declared once,
 * in the PDD's § Program Parameters `opportunity_currency` row, and
 * `idea-to-pdd-qa § launch_parameters_present` already gates it against
 * `opportunity_country` (**"Never default to USD"**,
 * `templates/pdd-template.md:255`). This reads that row; it does not guess, and
 * it never converts.
 *
 * Order: `ctx.currency` (explicit) → the PDD body via `--pdd` → `USD`.
 *
 * The USD fallback is the NO-CONTEXT case, not a default for the programme: a
 * QA invoked without `--pdd` scores exactly as it did before currency entered
 * this file, so a USD run and a context-free run are both unchanged.
 * `[PROPOSED]` / `[TBD]` markers are stripped — an unsettled currency is still
 * a declared one (same treatment as `idea-to-pdd-qa`).
 */
export function resolveWorkOrderCurrency(ctx?: QACheckContext): { code: string; source: string } {
  const explicit = (ctx?.currency as string | undefined)?.trim();
  if (explicit && /^[A-Za-z]{3}$/.test(explicit)) {
    return { code: explicit.toUpperCase(), source: 'ctx.currency' };
  }

  const pddText = (ctx?.pddText as string | undefined) ?? '';
  for (const key of ['opportunity_currency', 'currency', 'payment_rate_currency']) {
    const raw = readProgramParameter(pddText, key);
    if (!raw) continue;
    const code = raw.replace(/\[[^\]]*\]/g, '').trim().toUpperCase();
    if (/^[A-Z]{3}$/.test(code)) {
      return { code, source: `PDD § Program Parameters \`${key}\`` };
    }
  }

  return { code: DEFAULT_CURRENCY, source: 'default (no opportunity_currency reached this QA)' };
}

/**
 * Does the § 6 body state how a USD figure and the local currency relate?
 *
 * The escape hatch for the one legitimate non-USD shape that is NOT "state the
 * cap in the local currency": a USD cap with a stated conversion rule, which is
 * what ace#2583's own "Fix lands here" offers as the alternative and what
 * `spark-facilitator/20261001-2208` actually rendered ("converted to USD at the
 * exchange rate the parties agree", graded 10/10 by `pdd-to-work-order-eval`).
 * Both halves are required — a bare mention of the local code next to a USD cap
 * is the defect, not the cure.
 */
function conversionRuleStated(section: string, localCode: string): boolean {
  const mentionsLocal = new RegExp(`\\b${escapeRegExp(localCode)}\\b`).test(section);
  const rule =
    /\b(?:exchange rate|conversion rate|rate of exchange|converted (?:to|at|into)|convertible at)\b/i.test(
      section,
    );
  return mentionsLocal && rule;
}

/**
 * Is the § 6.1 cap a real number, or a bracketed placeholder?
 *
 * Answers from the TEXT, never from whether `checkTotalNtePresent` matched —
 * the cascade is what made a correct GHS cap read as unresolved (ace#2583).
 * A currency code followed by digits is a resolved cap for ANY code ACE
 * recognises, plus the programme's own resolved code, so this cannot be
 * wrong-footed by a currency the country table does not list.
 */
function capIsResolved(nte: string, ctx?: QACheckContext): boolean {
  const { code: cur } = resolveWorkOrderCurrency(ctx);
  if (new RegExp(`\\b${escapeRegExp(cur)}\\s+\\d`).test(nte)) return true;
  for (const m of nte.matchAll(/\b([A-Z]{3})\s+\d/g)) {
    if (KNOWN_CURRENCY_CODES.has(m[1])) return true;
  }
  return false;
}

/**
 * Check 5: § 6.1 Total Not-to-Exceed states a cap, in the programme's own
 * currency, as either an amount or an explicit placeholder.
 *
 * Accepts `GHS 11,000`, `USD 2,500`, `INR [TBD]` — the currency being whatever
 * `resolveWorkOrderCurrency` resolves. Rejects a bare code with nothing after.
 *
 * ## Why this is not hardcoded USD any more (ace#2583)
 *
 * It was, and that made the gate UN-PASSABLE for a correct contract. Phase 1 of
 * `turmeric-market-study-ghana/20261012-1749` designed a Ghana programme with
 * `opportunity_currency: GHS` and a fully-resolved cap of GHS 11,000. The
 * document said so, correctly. This check demanded the literal string `USD`
 * followed by a digit, so the only way to satisfy it was to write
 * `USD 11,000` — a ~15x overstatement (GHS runs ~12-15/USD) in a document that
 * gets SIGNED. `advance_contingent_when_cap_unresolved` then cascaded off the
 * same miss and instructed the producer to declare the cap unresolved, which
 * was the opposite of the truth. The run refused both and halted at 14/16 with
 * every substantive check passing.
 *
 * The INR repro in the issue body hid the severity: it left the cap as
 * `USD [Set at contract execution]`, which passed via the `[` branch, so the
 * defect read as prose/readability rather than as a blocked gate. Only a
 * RESOLVED non-USD cap trips it.
 *
 * Never instruct a producer to convert. An exchange rate is not ACE's to pick,
 * and the PDD's figure is already denominated correctly.
 */
export function checkTotalNtePresent(raw: string, ctx?: QACheckContext): QACheckResult {
  const wo = normalizeDriveExport(raw);
  const { code: cur, source } = resolveWorkOrderCurrency(ctx);
  const body = extractNumberedSection(wo, '6.1');
  if (body === null) {
    return {
      pass: false,
      detail: 'missing § 6.1 Total Not-to-Exceed section',
      auto_fix_hint:
        `add a \`### 6.1 Total Not-to-Exceed\` section stating \`${cur} <amount>\` or \`${cur} [TBD]\` ` +
        `if the cap is still being finalized (${cur} is this programme's currency, from ${source})`,
    };
  }

  // Match the programme's currency code followed by whitespace then either a
  // digit or `[`.
  const stated = new RegExp(`\\b${escapeRegExp(cur)}\\s+[\\d\\[]`).test(body);
  if (stated) {
    return {
      pass: true,
      detail:
        cur === DEFAULT_CURRENCY
          ? undefined
          : `cap stated in ${cur} (the programme currency, from ${source})`,
    };
  }

  // A USD cap on a non-USD programme is acceptable ONLY with a stated
  // conversion rule; otherwise it is the ace#2583 defect, and silence about
  // the rate is exactly what the issue was filed for.
  if (cur !== DEFAULT_CURRENCY && /\bUSD\s+[\d\[]/.test(body)) {
    const payment = extractNumberedSection(wo, '6') ?? wo;
    if (conversionRuleStated(payment, cur)) {
      return {
        pass: true,
        detail: `cap stated in USD with a conversion rule covering ${cur} (programme currency, from ${source})`,
      };
    }
    return {
      pass: false,
      detail:
        `§ 6.1 states the cap in USD, but this programme's money is denominated in ${cur} ` +
        `(from ${source}), and § 6 states no conversion rule. A USD figure beside ${cur} rates is ` +
        `either a mislabelled cap or an unstated exchange rate — both unsignable.`,
      auto_fix_hint:
        `restate the § 6.1 cap in ${cur} — the PDD's budget figure is ALREADY denominated in ${cur}, ` +
        `so this is a relabel, not a conversion. Do NOT invent an exchange rate and do NOT write the ` +
        `${cur} number after the letters \`USD\`: on a GHS programme that overstates the cap ~15x in a ` +
        `document that gets signed (ace#2583). Also relabel the § 6.2 \`Amount (USD)\` column header. ` +
        `If the cap genuinely must be capped in USD, keep it and add the conversion rule to § 6 ` +
        `(the rate source and the date it is struck), naming ${cur} explicitly.`,
    };
  }

  return {
    pass: false,
    detail:
      `§ 6.1 has no \`${cur} <amount>\` (need a digit or \`[TBD]\` placeholder after \`${cur}\`, ` +
      `the programme currency from ${source})`,
    auto_fix_hint:
      `in § 6.1, state Dimagi's commitment as \`${cur} <amount>\` (numeric, e.g. \`${cur} 2500\`) or ` +
      `\`${cur} [TBD]\` if pending. Use the ISO code, not a symbol.`,
  };
}

/**
 * Check 6: Both signature blocks present (`**Subcontractor**` + `**Dimagi, Inc.**`).
 *
 * The bold-marker pattern is the canonical template form. Flexible to allow
 * `## Subcontractor` style headings as well.
 */
export function checkSignatureBlocksPresent(raw: string): QACheckResult {
  const wo = normalizeDriveExport(raw);
  // Accept four forms for each label:
  //   - bold form           `**Subcontractor**`
  //   - markdown heading     `## Subcontractor`
  //   - bare, alone on line  `Subcontractor`
  //   - TAB/CELL-DELIMITED   `Subcontractor\tDimagi, Inc.`
  // The last is the load-bearing case: the work-order template's Signatures
  // section is a 2-col Google Docs table whose two column headers live in the
  // SAME table row, so the gdoc plain-text export (what drive_read_file returns
  // and what this QA reads) renders both labels on ONE tab-separated line —
  // `"Subcontractor\tDimagi, Inc."`. The bare `^\s*X\s*$` alternative fails on
  // that line (the trailing tab + the other label aren't whitespace-then-EOL),
  // so we match each label as a standalone token bounded by line-start-or-tab on
  // the left and tab-or-line-end on the right. See jjackson/ace#706.
  //
  // `|` joins `\t` as a cell delimiter so the markdown export of that same
  // table (`| Subcontractor | Dimagi, Inc. |`) matches too — the doc is the
  // same, only `exportAs` differs (dimagi-internal/ace#1609).
  //
  // The CELL-delimited Dimagi alternative requires the full `Dimagi, Inc.`
  // legal name, unlike the bold/heading ones. Allowing bare `Dimagi` in a
  // table cell made the Roles and Responsibilities header row
  // (`| Activity | Partner | Dimagi |`) read as a signature block, so a work
  // order with its signature section deleted still passed. A signature block
  // names the legal entity; a responsibilities column header does not.
  const hasSub =
    /\*\*\s*Subcontractor\s*\*\*|^#{1,3}\s+Subcontractor\b|(?:^|\t|\|)[ \t]*Subcontractor[ \t]*(?:\t|\||$)/im.test(
      wo,
    );
  const hasDimagi =
    /\*\*\s*Dimagi(?:,\s*Inc\.?)?\s*\*\*|^#{1,3}\s+Dimagi(?:,\s*Inc\.?)?\b|(?:^|\t|\|)[ \t]*Dimagi,\s*Inc\.?[ \t]*(?:\t|\||$)/im.test(
      wo,
    );
  const missing: string[] = [];
  if (!hasSub) missing.push('Subcontractor');
  if (!hasDimagi) missing.push('Dimagi, Inc.');
  if (missing.length === 0) return { pass: true };
  return {
    pass: false,
    detail: `missing signature block(s): ${missing.join(', ')}`,
    auto_fix_hint:
      `add a Signatures section with both blocks: \`**Subcontractor**\` (Partner side) and \`**Dimagi, Inc.**\` (Dimagi side), ` +
      `each with By/Name/Title/Date/Address lines. See templates/work-order-template.md.`,
  };
}

/**
 * Check 7: Scope of Work language matches the declared archetype.
 *
 * Branches on the `archetype` argument:
 *   - atomic-visit:        requires visit phrasing as the unit of work
 *   - longitudinal-visits: requires visit phrasing AND a longitudinal marker
 *                          (the entity being followed, or its sequence/phase)
 *   - focus-group:         requires /per[- ]session|attestation/ AND /gdoc|google doc/
 *   - multi-stage:         requires /stage\s*\d|per stage/
 *
 * This check tests ARCHETYPE SHAPE ONLY. It deliberately says nothing about
 * the evidence mechanism (photo, GPS, consent attestation, case state,
 * observation). Photo/GPS is one possible Layer A mechanism, not a property
 * of any archetype — a perfectly valid visit-shaped programme can exclude it,
 * and bednet-check-2-visit does, at source. A bare `/photo|gps/` test was
 * required here until ace#1771 and failed in both directions: it has no
 * polarity, so it PASSED a contract whose only § 2 mention of photo/GPS was
 * an exclusion bullet ("The partner will not: Collect photographs, GPS
 * coordinates..."), and it would have FAILED the same contract had that
 * exclusion simply been omitted — then told the producer, via auto_fix_hint,
 * to add photo/GPS language contradicting its own PDD. Evidence-mechanism
 * coverage, if ever wanted, belongs in a separate check driven by what the
 * PDD's Evidence Model Layer A actually declares, with polarity, not
 * assumed from the archetype.
 *
 * Pass `null`/`undefined` to skip the check entirely (returns pass with a note).
 */
export function checkArchetypeAppropriateScope(
  raw: string,
  archetype?: string | null,
): QACheckResult {
  if (!archetype) {
    return { pass: true, detail: 'archetype not provided; skip' };
  }
  const wo = normalizeDriveExport(raw);
  const scope = extractNumberedSection(wo, '2') ?? wo;
  const missing: string[] = [];
  if (archetype === 'atomic-visit') {
    // Accept any visit-shaped phrasing — "per visit", "per-visit", "each
    // visit", "household visit", "household-level visit", or just the noun
    // "visit" used as the unit. Differentiation from focus-group comes from
    // the absence of session/attestation/gdoc language, not from a single
    // canonical phrase.
    if (!/\bvisit(?:s|-|\b)/i.test(scope)) missing.push('"visit" phrasing as the unit of work');
  } else if (archetype === 'longitudinal-visits') {
    // Same visit-shaped unit as atomic-visit — the paid thing is still one
    // visit producing one record. What must ALSO be present is evidence the
    // scope describes work against a followed entity over time, because that
    // is the whole distinction. A work order that reads identically to an
    // atomic-visit one has lost the longitudinal half somewhere between the
    // PDD and the contract, which is exactly how ace#1462 happened: the PDD
    // prose was longitudinal-aware and the payment predicate was not.
    if (!/\bvisit(?:s|-|\b)/i.test(scope)) missing.push('"visit" phrasing as the unit of work');
    if (!/\b(case|cases|household|community|participant|enrol|enroll|register|registered|cohort|longitudinal|over time|follow[- ]?up|repeat|phase|sequence|milestone|visit\s*\d)\b/i.test(scope)) {
      missing.push('a longitudinal marker (the followed entity, or its phase/sequence/follow-up cadence)');
    }
  } else if (archetype === 'focus-group') {
    if (!/per[- ]session|session|attestation/i.test(scope)) missing.push('"session" or attestation phrasing');
    if (!/gdoc|google\s+doc/i.test(scope)) missing.push('gdoc reference');
  } else if (archetype === 'multi-stage') {
    if (!/stage\s*\d|per stage/i.test(scope)) missing.push('stage phrasing');
  } else {
    return {
      pass: false,
      detail: `unknown archetype '${archetype}' (expected atomic-visit | longitudinal-visits | focus-group | multi-stage)`,
      auto_fix_hint:
        'archetype must be one of atomic-visit, longitudinal-visits, focus-group, multi-stage; verify the PDD frontmatter',
    };
  }
  if (missing.length === 0) return { pass: true, detail: `scope matches ${archetype} archetype` };
  return {
    pass: false,
    detail: `scope of work does not match ${archetype} archetype: missing ${missing.join(', ')}`,
    auto_fix_hint:
      `rewrite § 2 Scope of Work to match the ${archetype} archetype's expected language. ` +
      `Missing markers: ${missing.join(', ')}. ` +
      `atomic-visit needs visit phrasing as the unit of work; longitudinal-visits needs that PLUS the followed ` +
      `entity (case/household/community) or its phase/sequence; focus-group needs "per session"/attestation + gdoc; ` +
      `multi-stage needs stage references. Do NOT add evidence-mechanism language (photo, GPS) to satisfy this ` +
      `check — the archetype does not determine the evidence model, and the PDD may put those out of scope.`,
  };
}

/**
 * Check 8: No leaked template markers in the final artifact.
 *
 * Two marker families must both be absent from a rendered work order:
 *  - `<<...>>` — intermediate scaffolding / producer notes that must be
 *    stripped before ship.
 *  - `{{...}}` — the template's fill-in tokens (e.g. `{{scope_will_body}}`).
 *    Every one is supposed to be substituted during render; a surviving
 *    `{{...}}` means a fill-in was never populated. This is exactly as
 *    regen-blocking as a leaked `<<...>>` and previously slipped through
 *    because only `<<...>>` was matched (jjackson/ace#833).
 */
export function checkNoScaffoldingMarkers(raw: string): QACheckResult {
  const wo = normalizeDriveExport(raw);
  const matches = [...(wo.match(/<<[^>]*>>/g) || []), ...(wo.match(/\{\{[^}]*\}\}/g) || [])];
  if (matches.length === 0) return { pass: true };
  const dedup = Array.from(new Set(matches));
  return {
    pass: false,
    detail: `found ${matches.length} leaked template marker(s): ${dedup.join(', ')}`,
    auto_fix_hint:
      `strip all leaked \`<<...>>\` scaffolding markers and unfilled \`{{...}}\` template tokens from the work order — ` +
      `they're producer scaffolding / un-substituted fill-ins, not final content. ` +
      `Replace each with the concrete value it represents, or remove the surrounding phrase if no longer applicable. ` +
      `Markers found: ${dedup.join(', ')}.`,
  };
}

/**
 * Renderer instructions that survived templating into the delivered contract.
 *
 * The class the existing preventers were built for but do not cover:
 * **scaffolting that does not look like scaffolding** (ace#1004). The live
 * WORK_ORDER_TEMPLATE_ID ended § 6.2 with
 *
 * > "…at the per-visit (or per-session, per archetype) rate proposed in the
 * > partner's solicitation response."
 *
 * `(or per-session, per archetype)` tells the RENDERER which archetype branch
 * to pick, and it rendered verbatim into a signed contract — a partner reading
 * their own work order saw a parenthetical about an "archetype" defined
 * nowhere in the document. It is not a `{{token}}` and not a `<<marker>>`, so
 * `no_scaffolding_markers` passed it, and the skill's own token-coverage scan
 * (§ Process step 5, the ace#819 preventer) looks only for surviving `{{`.
 * QA returned 8/8 with the defect present.
 *
 * Kept HIGH-PRECISION on purpose. A work order is full of legitimate
 * parentheticals ("(see § 4.1)", "(or quarterly, at their discretion)"), so a
 * broad "flag alternation" rule would be the always-fires class and would be
 * routed around within a run. Three narrow triggers only:
 *
 *  1. the literal renderer tell `per archetype` / `by archetype`;
 *  2. a parenthetical alternation between two PAYMENT-UNIT nouns — the choice
 *     the archetype branch exists to make;
 *  3. an unresolved authoring marker (TODO / TBD / FIXME) addressed to whoever
 *     renders the document.
 */
const UNIT_NOUNS = ['visit', 'session', 'meeting', 'household', 'group', 'participant', 'form', 'delivery'];

const UNIT_RE = new RegExp(`per[- ](?:${UNIT_NOUNS.join('|')})s?\\b`, 'i');

/**
 * A parenthetical is a renderer instruction when it names a payment UNIT and
 * is offering it as an ALTERNATIVE — either it opens with "or" (the
 * alternative to the unit stated outside the parens) or it names a second unit
 * inside. Everything else — "(see § 4.1)", "(or quarterly, at their
 * discretion)" — is ordinary contract prose and must not fire.
 */
function unrenderedUnitAlternation(wo: string): string | null {
  for (const m of wo.matchAll(/\(([^)]*)\)/g)) {
    const inner = m[1];
    const units = [...inner.matchAll(new RegExp(UNIT_RE.source, 'gi'))];
    if (units.length === 0) continue;
    const opensWithOr = /^\s*or\b/i.test(inner);
    if (opensWithOr || units.length >= 2) return m[0];
  }
  return null;
}

const RENDERER_TELLS: Array<{ find: (wo: string) => string | null; why: string }> = [
  {
    find: (wo) => /\b(?:per|by)\s+archetype\b/i.exec(wo)?.[0] ?? null,
    why: '"per archetype" is an instruction to the renderer — the partner has no idea what an archetype is',
  },
  {
    find: unrenderedUnitAlternation,
    why: 'a parenthetical offering an alternative payment UNIT is the archetype branch left unrendered — pick one',
  },
  {
    // `[TBD]` — a bare TBD alone inside brackets — is the placeholder checks 3
    // and 5 explicitly instruct the producer to write, so it must NOT read as a
    // renderer tell. Before ace#1484 it did: check 5's auto_fix_hint said "state
    // `USD [TBD]` if pending" and this rule then failed the document for saying
    // exactly that, so a producer following the hint could never satisfy both
    // checks and the Phase-1 loop oscillated until it halted `incomplete`.
    //
    // Everything else still fails, because everything else IS addressed to a
    // renderer rather than to the counterparty: bare `TBD` in prose, `TODO:`,
    // `FIXME`, and `[TBD-by-renderer]` (bracketed, but naming the renderer —
    // the brackets don't launder it).
    find: (wo) =>
      /\b(?:TODO|TBD(?:-by-\w+)?|FIXME)\b/i.exec(wo.replace(/\[TBD\]/gi, '[…]'))?.[0] ?? null,
    why: 'an authoring marker addressed to whoever renders the document',
  },
];

export function checkNoRendererInstructions(raw: string): QACheckResult {
  const wo = normalizeDriveExport(raw);
  const findings: string[] = [];
  for (const { find, why } of RENDERER_TELLS) {
    const hit = find(wo);
    if (hit) findings.push(`"${hit.trim()}" — ${why}`);
  }
  if (findings.length === 0) return { pass: true };
  return {
    pass: false,
    detail: `found ${findings.length} renderer instruction(s) in the delivered contract: ${findings.join('; ')}`,
    auto_fix_hint:
      'Resolve each to the single value this opportunity actually uses, in the TEMPLATE rather than by ' +
      'hand-editing the rendered doc — a hardcoded sentence outside the token system is one the producing ' +
      'skill cannot influence, which is how it reached a signed contract. § 6.2\'s closing sentence is ' +
      '`{{payment_unit_closing}}`; emit the archetype-appropriate wording for it. Do NOT regenerate the ' +
      'PDD (dimagi-internal/ace#1004).',
  };
}

// ── Helpers ────────────────────────────────────────────────────────

/**
 * Extract the body of a numbered section like `## 6.1 Total Not-to-Exceed` or
 * `### 6.2 Payment Schedule` (everything until the next heading of equal or
 * higher level, or EOF).
 *
 * For top-level numbers (e.g. `6`), matches `## 6.` style; for sub-sections
 * (e.g. `6.1`), matches `### 6.1` style. Returns null if not found.
 */
function extractNumberedSection(wo: string, number: string): string | null {
  // Determine heading depth from the number's dot-count.
  const depth = number.includes('.') ? 3 : 2;
  const hashes = '#'.repeat(depth);
  // Accept BOTH markdown source (`### 6.1 …`) and gdoc plain-text (`6.1 …`).
  // The `##`/`###` prefix is optional.
  //
  // A HEADING MUST CARRY A TITLE, AND THE WHOLE MATCH MUST STAY ON ONE LINE
  // (dimagi-internal/ace#2124). The original `^\s*…${number}(?:\.|\s)[^\n]*$`
  // did neither: `^\s*` let a match start at a tab-indented table cell, and the
  // `\s` alternation matched the `\r` ending a bare cell value. `.match()`
  // returns the FIRST hit, so the Timeline table's row-number cell `6` shadowed
  // `6. Payment Terms` 723 characters later, and `payment_unit_matches_entity_grain`
  // (ace#1946) plus `declared_cap_reaches_contract` both went silently inert on a
  // real work order while QA reported 14/14. The live template's Timeline table
  // has cells 1–8, so every numbered section but § 9 was shadowable.
  //
  // Three constraints, each load-bearing:
  //
  //  1. `HS` — HORIZONTAL whitespace only, never `\s`. `\s` matches `\r` and
  //     `\n`, so it walks off the end of a cell and onto the next line. The
  //     obvious repair of merely appending `[A-Za-z]` does NOT close this: on
  //     `"\n\t6\r\n\tWeeks 13–16\r"` the `\s+` crosses the newline and the
  //     letter requirement is satisfied by the NEXT cell's `W`.
  //  2. `[A-Za-z]` — a title must follow. A bare numeric cell has no letter on
  //     its own line, and it also stops `6.2 Payment Schedule` from answering a
  //     request for section `6` (the digit `2` is not a letter).
  //  3. The dotless form (`6 Payment Terms`) requires a literal SPACE, not any
  //     horizontal whitespace. `6\tWeeks 13–16` — a tab-separated table row — is
  //     otherwise indistinguishable from a dotless heading. The trade is that a
  //     heading written as `6<TAB>Payment Terms` is no longer recognised; a
  //     numbered heading whose separator is a bare tab is not a form ACE emits,
  //     and admitting it re-opens the class. `6.\tPayment Terms` still works —
  //     the restriction is only on the DOTLESS branch.
  const HS = '[^\\S\\r\\n]';
  const headingRe = new RegExp(
    // Tolerate leading horizontal whitespace (gdoc plain-text export indents
    // some headings with `\t` when they abut a table).
    `^${HS}*(?:${hashes}${HS}+)?(?:\\*\\*)?${escapeRegExp(number)}` +
      `(?:\\.${HS}*|[ \\u00a0]+)[A-Za-z][^\\n]*$`,
    'mi',
  );
  const headingMatch = wo.match(headingRe);
  if (!headingMatch || headingMatch.index === undefined) return null;
  const bodyStart = headingMatch.index + headingMatch[0].length;
  const tail = wo.slice(bodyStart);
  // Stop at the next equal-or-higher heading. Accepts BOTH markdown form
  // (`^#{1,depth}\s`) AND gdoc plain-text numbered form (e.g. when extracting
  // `6.1` at depth 3, stop on the next subsection `6.2 …` or top-level `7. …`;
  // when extracting `6` at depth 2, stop on the next top-level `7. …`).
  // The numbered alternative matches a digit-prefixed heading at depth-or-higher.
  const stopAlternatives = [
    // markdown heading — narrow to `##` (depth 2) or `###` (depth 3) since
    // standalone `#` characters appear inside table cells (e.g. the `#`
    // column header of section 6.2's payment table) and would otherwise
    // truncate the extracted body.
    `#{2,${depth}}\\s`,
    // numbered plain-text heading at depth-or-higher:
    //   depth=2 (top-level): `^\d+\.\s` (matches `7. …`)
    //   depth=3 (subsection): `^\d+\.\d+\s` OR `^\d+\.\s` (matches `6.2 …` or `7. …`)
    depth === 3 ? `\\d+\\.\\d+\\s|\\d+\\.\\s` : `\\d+\\.\\s`,
  ];
  const stopRe = new RegExp(`^\\s*(?:\\*\\*)?(?:${stopAlternatives.join('|')})`, 'm');
  const nextHeadingMatch = tail.match(stopRe);
  const bodyEnd =
    nextHeadingMatch && nextHeadingMatch.index !== undefined
      ? bodyStart + nextHeadingMatch.index
      : wo.length;
  return wo.slice(bodyStart, bodyEnd);
}

// ── Canonical CHECKS array ────────────────────────────────────────

/**
 * Ordered list of static checks pdd-to-work-order-qa runs against a work-order
 * artifact. The `id` of each check matches the row in
 * skills/pdd-to-work-order-qa/SKILL.md `## Checks` table.
 *
 * Context expected:
 *   - `decisionsYaml: string` — the decisions.yaml file contents (for check 2)
 *   - `archetype: string` — the PDD-declared archetype (for check 7)
 */
/**
 * Check 10: the rate unit the Work Order quotes is not finer than the
 * `entity_id` grain that actually resolves payable units (ace#1946).
 *
 * The PDD-side counterpart is `idea-to-pdd-qa § payment_unit_matches_entity_grain`
 * (ace#1420) and the comparison logic is shared via `lib/payment-grain.ts`, so
 * the two documents cannot disagree about what a payable unit is.
 *
 * Why the PDD-side check is not enough: it gates the PDD, and the error can
 * re-enter one step downstream in the document that actually gets SIGNED.
 * That is exactly what happened on bednet-check-2-visit/20260902-1555 —
 * `idea-to-pdd-qa` caught the per-visit/per-worker-day mismatch, the PDD was
 * corrected, and then `pdd-to-work-order`'s own archetype template put the
 * per-visit sentence back into § 6.2 while this QA returned 9/9. It was caught
 * only by a downstream eval dimension reading the paragraph. On that opp the
 * overstatement was up to 6x.
 *
 * Grain sources, in order:
 *   1. `ctx.entityIdGrain` — an explicitly supplied grain string.
 *   2. `ctx.pddText` — the PDD body's `| entity_id_grain | ... |` row
 *      (the skill passes it via `--pdd`).
 *   3. The Work Order's OWN payable-unit declaration, when it carries one.
 *      This is the self-contradiction case and needs no context at all: the
 *      rendered § 6.2 on that run said both "at the per-visit rate" and "the
 *      payable unit under this Work Order is a worker-day, not an individual
 *      visit".
 *
 * Skips silently (pass) when no grain is available from any source — an
 * undecided grain is not in scope, per the binary-QA convention.
 */
export function checkPaymentUnitMatchesEntityGrain(
  raw: string,
  ctx?: QACheckContext,
): QACheckResult {
  const wo = normalizeDriveExport(raw);

  const rate = extractQuotedRateUnit(wo);
  if (rate === null) {
    return { pass: true, detail: 'no "per-<unit> rate" phrasing found in the work order — not applicable' };
  }

  const grain = resolveEntityIdGrain(wo, ctx);
  if (grain === null) {
    return {
      pass: true,
      detail:
        `work order quotes a "${rate}" rate, but no entity_id_grain is available ` +
        `(pass the PDD body via --pdd, or ctx.entityIdGrain) — not applicable`,
    };
  }

  const relation = classifyGrainRelation(rate, grain.value);
  if (relation.kind !== 'mismatch') {
    return {
      pass: true,
      detail: `work-order rate unit ("${rate}") is consistent with entity_id_grain ("${grain.value}", from ${grain.source})`,
    };
  }

  return {
    pass: false,
    detail:
      `the work order quotes a per-${relation.unitEvent} rate ("${rate}") but the payable unit is ` +
      `day-scoped ("${grain.value}", from ${grain.source}): Connect groups visits by ` +
      `entity_id, so several same-day ${relation.unitEvent}s by one worker share ONE entity row. ` +
      `This is a contractual document — the rate unit and the payable unit must agree, and the ` +
      `per-day unit needs a named stop (max_daily = 1 or a verification rule), because Connect ` +
      `pays a repeated key again without one (ace#2512).`,
    auto_fix_hint:
      `Re-derive § 6 Payment Terms against the GRAIN, not the archetype. Quote the rate per the ` +
      `payable unit the opportunity actually resolves (e.g. "…at the per-day rate proposed in the ` +
      `partner's solicitation response, for each verified follow-up day"), with the band multiplied ` +
      `by the expected ${relation.unitEvent}s per worker-day, and restate any caps and the ` +
      `not-to-exceed total in those same units. Do NOT take the sentence from the archetype: ` +
      `\`pdd-to-work-order\` § Process step 5 derives \`{{payment_unit_closing}}\` from the PDD's ` +
      `\`entity_id_grain\` / \`payment_rate_unit\`, because the archetype does not determine the ` +
      `grain — the opportunity does (ace#1946, ace#1420).`,
  };
}

/**
 * Pull the unit out of the Work Order's quoted rate — the "<unit>" in
 * "at the per-<unit> rate". Matches the § 6 Payment Terms body when it can be
 * isolated, else the whole document.
 *
 * Returns the FIRST per-event unit found if there is one (a mixed multi-stage
 * work order should be judged on the finest unit it quotes), else the first
 * unit found at all.
 */
function extractQuotedRateUnit(wo: string): string | null {
  const body = extractNumberedSection(wo, '6') ?? wo;
  // `per-visit rate`, `per visit rate`, `per verified follow-up day rate`.
  const re = /\bper[-\s]((?:[A-Za-z][A-Za-z-]*)(?:\s+[A-Za-z][A-Za-z-]*){0,3}?)\s+rates?\b/gi;
  const units: string[] = [];
  for (const m of body.matchAll(re)) units.push(`per-${m[1].trim().toLowerCase()}`);
  if (units.length === 0) return null;
  for (const u of units) {
    if (classifyGrainRelation(u, 'day').kind === 'mismatch') return u;
  }
  return units[0];
}

/**
 * Resolve the `entity_id` grain from context, or from the work order's own
 * payable-unit declaration.
 *
 * The self-declaration branch is deliberately narrow: it reads only a sentence
 * naming the "payable unit" / "payment unit", and only accepts a day term used
 * as the unit NOUN (`a worker-day`, `each calendar day`, `per day`). Without
 * that shape a settlement window ("within 30 days of invoice receipt") in the
 * same sentence would read as a day-scoped grain and fail a sound contract.
 */
function resolveEntityIdGrain(
  wo: string,
  ctx?: QACheckContext,
): { value: string; source: string } | null {
  const explicit = (ctx?.entityIdGrain as string | undefined)?.trim();
  if (explicit) return { value: explicit, source: 'ctx.entityIdGrain' };

  const pddText = (ctx?.pddText as string | undefined) ?? '';
  const fromPdd = readProgramParameter(pddText, 'entity_id_grain');
  if (fromPdd) return { value: fromPdd, source: 'PDD § Program Parameters' };

  // Collapse soft line-wraps first: a rendered paragraph is one SENTENCE but
  // several lines, so a newline is not a boundary here — the period is.
  const flat = wo.replace(/\s+/g, ' ');
  for (const m of flat.matchAll(/(?:payable|payment)\s+unit\b[^.]{0,200}/gi)) {
    const sentence = m[0];
    if (/\b(?:a|an|the|per|each|one)\s+(?:[A-Za-z]+[-\s])?(?:day|date)\b/i.test(sentence)) {
      return { value: sentence.trim(), source: 'the work order’s own payable-unit declaration' };
    }
  }
  return null;
}

/**
 * Check 11: a committed advance percentage against an UNRESOLVED not-to-exceed
 * must say that nothing is payable until the cap is fixed (ace#2007).
 *
 * `checkTotalNtePresent` deliberately accepts `USD [TBD]` — a work order drafted
 * before a partner is selected is the normal Phase 1 case, and the cap is set by
 * the solicitation. What is NOT normal is pairing that placeholder with a
 * milestone table that reads as a commitment: "40% mobilization advance", amount
 * cell "[Amount derived from the agreed cap]". A percentage of an undefined base
 * is not a signable commitment, and on poverty-graduation/20260905-0924 the
 * `commercial_realism` judge scored it strike 1 of 3 and called it sufficient on
 * its own to make the draft unsignable.
 *
 * The fix is NOT to remove the split — a 40/60 structure pending a cap is an
 * ordinary pre-award shape, and `checkPaymentScheduleSumsTo100` requires the
 * percentages to remain readable. It is to make the contingency EXPLICIT in the
 * document, which costs one sentence and no legal drafting.
 *
 * Scope note: this deliberately does NOT police termination / liability / IP /
 * governing-law clauses. Those are absent from the work-order body by design —
 * it is annexed to an MSA (`templates/work-order-template.md:147`), which is
 * where they live. ace#1481 asserted otherwise and was closed NOT_PLANNED with
 * the premise disproved; do not re-add that check.
 */
export function checkAdvanceContingentWhenCapUnresolved(
  raw: string,
  ctx?: QACheckContext,
): QACheckResult {
  const wo = normalizeDriveExport(raw);
  const nte = extractNumberedSection(wo, '6.1');
  const schedule = extractNumberedSection(wo, '6.2');
  // Either section missing is already reported by its own check; do not
  // double-report it here.
  if (nte === null || schedule === null) return { pass: true };

  // Is the cap a real number, or a bracketed placeholder?
  //
  // This reads the AMOUNT, independently of what `checkTotalNtePresent`
  // matched. It used to test `/USD\s+\d/` — i.e. it cascaded off that check's
  // hardcoded USD, so a fully-resolved `GHS 11,000` cap read as a placeholder
  // and this check told the producer to write "no amount is payable until the
  // cap is fixed at contract execution" into a contract whose cap WAS fixed.
  // Stating the opposite of the truth in a signable document is a worse
  // outcome than the one the check exists to prevent (ace#2583).
  if (capIsResolved(nte, ctx)) return { pass: true };

  // Cap is unresolved. Does the schedule state that nothing is owed yet?
  const contingencyStated =
    /no (?:payment|amount|sum)[^.\n]{0,80}(?:due|owed|payable)/i.test(schedule) ||
    /(?:not|no)[^.\n]{0,40}(?:payable|due|owed)[^.\n]{0,80}until[^.\n]{0,80}cap/i.test(schedule) ||
    /indicative[^.\n]{0,120}(?:until|pending|upon)/i.test(schedule) ||
    /percentages?[^.\n]{0,120}(?:structural|indicative|not a commitment)/i.test(schedule);

  if (contingencyStated) return { pass: true };

  return {
    pass: false,
    detail:
      '\u00a7 6.1 states the not-to-exceed as a placeholder rather than a number, but \u00a7 6.2 ' +
      'presents the milestone percentages as a commitment with no statement that nothing is ' +
      'payable until the cap is fixed. A percentage of an undefined base is not a signable ' +
      'commitment.',
    auto_fix_hint:
      'keep the percentage split (it is an ordinary pre-award structure and payment_schedule_sums_to_100 ' +
      'requires it), and add one sentence to \u00a7 6.2 such as: "These percentages are indicative of the ' +
      'agreed split only. No amount is payable under this schedule until the total not-to-exceed in ' +
      '\u00a7 6.1 is fixed at contract execution."',
  };
}

/**
 * Check 12: a milestone schedule and a per-unit rate in the same § 6.2 must say
 * how they relate (ace#2023, strike 1).
 *
 * These are two different payment models. A 40/60 milestone split pays against
 * the cap; a per-verified-unit rate pays against delivery. Both are legitimate,
 * and real contracts carry both — but only when one says whether the advance is
 * RECOVERABLE against accrued units or is a separate stream. Silence there is
 * what a contracts reviewer cannot sign, and neither
 * `payment_schedule_sums_to_100` (which only sums percentages) nor
 * `payment_unit_matches_entity_grain` (which compares the rate unit to the
 * entity grain) can see it.
 */
export function checkPaymentModelsReconciled(raw: string): QACheckResult {
  const wo = normalizeDriveExport(raw);
  const schedule = extractNumberedSection(wo, '6.2');
  if (schedule === null) return { pass: true }; // owned by payment_schedule_sums_to_100

  const hasMilestones = /\d{1,3}\s*%/.test(schedule);
  const hasPerUnit = /per[- ](?:verified[- ])?unit|per verified unit|rate per/i.test(schedule);
  if (!hasMilestones || !hasPerUnit) return { pass: true }; // only one model — nothing to reconcile

  const reconciled =
    /recoverab|recouped|offset against|credited against|deducted from|drawn down|reconcile[sd]? against/i.test(
      schedule,
    );
  if (reconciled) return { pass: true };

  return {
    pass: false,
    detail:
      '\u00a7 6.2 states BOTH a milestone percentage schedule and a per-unit rate without saying how ' +
      'they relate \u2014 whether the advance is recoverable against accrued units or is a separate ' +
      'stream. A reviewer cannot tell what is owed when both apply.',
    auto_fix_hint:
      'add one clause to \u00a7 6.2 stating the relationship, e.g. "The mobilization advance is ' +
      'recoverable: verified units accrue against it until it is fully drawn down, after which units ' +
      'are paid at the agreed rate." Keep both models; state the link.',
  };
}

/**
 * Check 13: a per-FLW cap the PDD DECLARES must reach the contract (ace#2023,
 * strike 2).
 *
 * `daily_cap_per_flw` is an anti-skimming control. It only controls anything if
 * the party bound by it can read it, and with a per-unit rate against an
 * unresolved NTE it is the only volume bound the contract has.
 *
 * Reads the cap BY KEY from decisions.yaml. It does NOT infer a cap from any
 * other numeric row: on poverty-graduation/20260905-1345 the eval judge read
 * `expected_reach_min: 300` as a `total_cap_per_flw` that does not exist
 * anywhere in the PDD, and struck the work order for omitting it. Absence of a
 * declared cap is a PASS here — this check enforces transmission, never
 * invention.
 */
export function checkDeclaredCapReachesContract(
  raw: string,
  ctx?: QACheckContext,
): QACheckResult {
  const decisions = (ctx?.decisionsYaml as string) ?? '';
  // `daily_cap_per_flw: 25`, or the decisions-row form with the value on its
  // own line beneath the id.
  const m =
    decisions.match(/daily_cap_per_flw["']?\s*:\s*["']?(\d+)/i) ??
    decisions.match(/daily[-_]cap[-_]per[-_]flw[\s\S]{0,120}?["']?ai-default["']?\s*:\s*["']?(\d+)/i);
  if (!m) return { pass: true }; // no declared cap — nothing to transmit

  const cap = m[1];
  const wo = normalizeDriveExport(raw);
  const payment = extractNumberedSection(wo, '6');
  const body = payment ?? wo;
  if (new RegExp(`\\b${cap}\\b`).test(body)) return { pass: true };

  return {
    pass: false,
    detail:
      `the design declares a per-FLW daily cap of ${cap}, but it does not appear in \u00a7 6 Payment ` +
      'Terms. A cap the paying party never states is not a control, and with a per-unit rate it is the ' +
      'only volume bound the contract carries.',
    auto_fix_hint:
      `state the cap in \u00a7 6, e.g. "No more than ${cap} verified units per field worker per day are ` +
      'payable." Transmit only caps the design actually declares \u2014 do NOT invent a programme-wide ' +
      'total from a neighbouring figure such as expected reach (ace#2023).',
  };
}

/**
 * Check 14: a milestone that pays on "acceptance" must define acceptance
 * (ace#2023, strike 3).
 *
 * The rubric's own named failure mode is "payment triggers that aren't tied to
 * an objectively determinable event". "Acceptance of the final verified dataset"
 * with no criteria, no window and no deemed-acceptance default is exactly that:
 * the paying party can withhold indefinitely by not accepting.
 */
export function checkAcceptanceDefined(raw: string): QACheckResult {
  const wo = normalizeDriveExport(raw);
  const schedule = extractNumberedSection(wo, '6.2');
  if (schedule === null) return { pass: true };

  if (!/accept(?:ance|ed|s)?\b/i.test(schedule)) return { pass: true }; // no acceptance trigger to define

  // The window must run from SUBMISSION/DELIVERY/RECEIPT, i.e. from the event
  // that starts the acceptance clock. A window measured FROM acceptance is a
  // payment term, not a definition of acceptance — "Within 30 days of
  // acceptance" tells you when money moves once acceptance has happened, and
  // says nothing about when or whether it happens. Measured on
  // poverty-graduation/20260905-1345, whose milestone-2 timing cell reads
  // exactly that and false-passed the first cut of this check.
  const defined =
    /deemed[- ]accept/i.test(wo) ||
    /accept(?:ance)?\s+criteria/i.test(wo) ||
    /within\s+\d+\s+(?:business\s+)?days?\s+(?:of|after|from)\s+(?:the\s+|each\s+|final\s+)*(?:submission|delivery|receipt|submitted|delivered)/i.test(
      wo,
    );
  if (defined) return { pass: true };

  return {
    pass: false,
    detail:
      '\u00a7 6.2 pays on "acceptance" but the document defines no acceptance criteria, no review ' +
      'window, and no deemed-acceptance default \u2014 so the trigger is not objectively determinable ' +
      'and payment can be withheld indefinitely by not accepting.',
    auto_fix_hint:
      'define acceptance once and reference it: state a review window and a deemed-acceptance default, ' +
      'e.g. "Dimagi will review within 15 business days of submission; absent written rejection ' +
      'identifying the deficient units, the submission is deemed accepted."',
  };
}

/**
 * Was this work order actually rendered from the branded template?
 *
 * ## The failure this exists for
 *
 * On `turmeric-market-study/20260828-1108` the work order shipped as a PLAIN
 * Google Doc — no tables, no branding, no styling — and this QA suite returned
 * `verdict: pass`, 8/8. The artifact explained why in its own body:
 *
 *   "NOTE (render provenance): ... The styled Google Docs template
 *    (WORK_ORDER_TEMPLATE_ID) was not accessible to the service account at
 *    render time, so this document was produced directly from the synthesized
 *    contractual content rather than the branded template."
 *
 * `docs_copy_template` failed transiently, the skill mandated no behaviour for
 * that case, so the producer improvised: it synthesized the prose and wrote it
 * to a blank doc. The degradation was recorded only as PROSE — a `note:` field
 * on the verdict and a paragraph inside the contract — and prose is not a gate,
 * so the run reported success and a plain document went out as a contractual
 * deliverable.
 *
 * ## Why no existing check caught it, and why that was not a bug
 *
 * Every other check here is deliberately FORMAT-AGNOSTIC: `normalizeDriveExport`
 * plus dual markdown/gdoc matching exists precisely so the same document scores
 * identically whether read as `text/plain` or `text/markdown` (jjackson/ace#706,
 * dimagi-internal/ace#1609). That is correct and must stay. The consequence is
 * that a plain synthesized doc satisfies all of them — it has the 11 sections,
 * a period of performance, milestones summing to 100, and signature labels.
 *
 * So provenance needed its own check. This is the work order's missing
 * counterpart to `idea-to-pdd`'s `pdd_is_native_google_doc` backstop.
 *
 * ## How it discriminates
 *
 * Two independent signals, either of which fails the check:
 *
 * 1. **A degradation confession.** The observed fallback announced itself. Cheap
 *    to detect and catches the exact recurrence.
 * 2. **Missing template boilerplate.** Content the TEMPLATE supplies and the
 *    skill has no token for, so a synthesizer has no reason to produce it: the
 *    hardcoded Dimagi signatory cell (`SKILL.md` § step 5: "Dimagi cell is
 *    hardcoded in the template ... no tokens for the right cell"), the office
 *    contact line, and the office footer with its full-width `｜` separators.
 *
 * Signal 2 is the durable half — it holds whether or not a future fallback is
 * honest about itself. It is not cryptographic proof of provenance: a
 * sufficiently determined producer could copy the boilerplate out of
 * `templates/work-order-template.md`. It is a gate against IMPROVISATION, which
 * is the failure that actually happened, and it is far stronger than the
 * nothing that was there before.
 */
export function checkRenderedFromTemplate(raw: string): QACheckResult {
  const wo = normalizeDriveExport(raw);

  // Signal 1 — the artifact admits it was not rendered from the template.
  const confessions: Array<[RegExp, string]> = [
    [/render\s+provenance/i, 'a "render provenance" note'],
    [/not\s+accessible\s+to\s+the\s+service\s+account/i, 'a service-account access excuse'],
    [/rather\s+than\s+the\s+branded\s+template/i, 'an admission it bypassed the branded template'],
    [/produced\s+directly\s+from\s+the\s+synthesized/i, 'an admission it was synthesized directly'],
    [/(visual\s+styling|branded\s+tables).{0,80}(re-?applied|restored)/i, 'a "styling to be re-applied later" note'],
  ];
  const confessed = confessions.filter(([re]) => re.test(wo)).map(([, label]) => label);
  if (confessed.length > 0) {
    return {
      pass: false,
      detail:
        `the work order states it was NOT rendered from the branded template (${confessed.join('; ')}) — ` +
        `it is a synthesized plain document, not a contractual artifact`,
      auto_fix_hint:
        'do NOT edit the note out — the note is a symptom, the plain document is the defect. Re-render via ' +
        '`docs_copy_template(templateDocId=<WORK_ORDER_TEMPLATE_ID>, ...)` and discard this doc. If the copy ' +
        'fails, HALT and report it: publishing a synthesized substitute is forbidden ' +
        '(`skills/pdd-to-work-order/SKILL.md` § The render path is not optional). Check the template is ' +
        'reachable and copyable first — `/ace:doctor` probes exactly this as `work_order_template_copyable`.',
    };
  }

  // Signal 2 — boilerplate only the template carries.
  //
  // Both fingerprints live in the Signatures TABLE, which is why they were
  // chosen: they survive both export formats identically, so this check keeps
  // the suite's export-format independence (ace#1609). The office footer
  // (`Cape Town`, the full-width `｜` separators) was a candidate and was
  // REJECTED for exactly that reason — it is present in
  // `fixtures/gdoc-work-order-plain.txt` and absent from
  // `fixtures/gdoc-work-order-markdown.txt`, i.e. it does not survive the
  // markdown export of the same document. Including it would have made this
  // the one check in the file whose verdict depends on the reader's `exportAs`.
  const fingerprints: Array<[RegExp, string]> = [
    [/Lucina\s+Tse/i, 'Dimagi signatory block (hardcoded in the template)'],
    [/legal@dimagi\.com/i, 'Dimagi legal contact line'],
  ];
  const missing = fingerprints.filter(([re]) => !re.test(wo)).map(([, label]) => label);
  if (missing.length > 0) {
    return {
      pass: false,
      detail:
        `missing ${missing.length} of ${fingerprints.length} template-only element(s): ${missing.join('; ')} — ` +
        `the document was probably not copied from WORK_ORDER_TEMPLATE_ID`,
      auto_fix_hint:
        'render via `docs_copy_template(templateDocId=<WORK_ORDER_TEMPLATE_ID>, ...)` rather than composing the ' +
        'document. These elements are template boilerplate with no tokens, so their absence means the copy never ' +
        'happened (or the live template has been edited — confirm with ' +
        '`npx tsx scripts/probe-work-order-template-drift.ts` before assuming the producer is at fault).',
    };
  }

  return { pass: true, detail: 'rendered from the branded template (boilerplate intact, no degradation note)' };
}

/**
 * Check 16: the Work Order's commercial terms on rate framing and devices agree
 * with the solicitation's recorded decision rows (`sol-*` / `solicitation-*`).
 *
 * On spark-facilitator/20261001-2208 the Work Order § 2 invited device costs
 * "separately ... in addition to the not-to-exceed" while the live solicitation
 * row `sol-devices-and-system-of-record-2208` recorded an all-in rate with
 * devices inside it. Both documents reach the same partner. Logic lives in
 * `lib/commercial-terms-consistency.ts`.
 *
 * No solicitation row on rate framing or devices yet (the normal Phase 1 order,
 * where the work order is drafted before Phase 8) is a PASS: there is nothing
 * to disagree with. The check bites on any later re-run of this QA — a
 * re-render, a clone, a release-readiness pass.
 */
export function checkCommercialTermsMatchSolicitation(
  raw: string,
  ctx?: QACheckContext,
): QACheckResult {
  const decisions = (ctx?.decisionsYaml as string) ?? '';
  const finding = compareCommercialTerms(normalizeDriveExport(raw), decisions);
  if (finding.status === 'n/a') {
    return {
      pass: true,
      detail: 'not applicable: no live sol-*/solicitation-* decision row fixes rate framing or devices yet',
    };
  }
  const governing = finding.solicitation[finding.solicitation.length - 1];
  if (finding.status === 'agree') {
    return {
      pass: true,
      detail: `work order agrees with \`${governing.id}\` (${governing.stance})`,
    };
  }
  const quoted = finding.conflicts.map((c) => `"${c.sentence}"`).join(' / ');
  const want =
    governing.stance === 'all-in'
      ? 'an all-in per-unit rate with devices, connectivity and supervision inside it (no separately-funded line)'
      : 'device provision costed separately from the per-unit rate';
  return {
    pass: false,
    detail:
      `Work Order and solicitation disagree on commercial terms. Work Order says: ${quoted}. ` +
      `Solicitation decision row \`${governing.id}\` records: "${governing.text}" (${governing.stance}).`,
    auto_fix_hint:
      `re-render the work order so its rate framing and device terms follow \`${governing.id}\`: ${want}. ` +
      'The solicitation row governs (pdd-to-work-order § Commercial terms follow the solicitation); do not ' +
      'defer the reconciliation to contract execution.',
  };
}

/**
 * Internal-document tells, matched inside the § Annexures section only.
 *
 * Title-based, not just link-based: "Annexure A: Program Design Document"
 * leaks what we annex even with the URL stripped, and a partner who is told
 * a PDD exists will reasonably ask for it.
 */
const INTERNAL_ANNEXURE_PATTERNS: Array<{ re: RegExp; label: string }> = [
  { re: /\bprogram(?:me)?\s+design\s+document\b/i, label: 'the Program Design Document' },
  { re: /\bPDD\b/, label: 'the PDD' },
  { re: /\bdesign\s+document\b/i, label: 'an internal design document' },
  { re: /\btechnical\s+(?:document|design|spec(?:ification)?)\b/i, label: 'an internal technical document' },
  { re: /\brun_state(?:\.yaml)?\b/i, label: "the run's run_state.yaml" },
  { re: /\bdecisions\.yaml\b/i, label: "the run's decisions log" },
  { re: /\b(?:eval_verdict|qa_result)\b/i, label: 'an internal QA/eval verdict' },
];

/** A live Google Docs / Drive URL anywhere in the annexure list. */
const DRIVE_URL_RE = /https?:\/\/(?:docs|drive)\.google\.com\/\S+/i;

/**
 * Check 17: the § Annexures section must not annex a Dimagi-internal document.
 *
 * The work order is the one artifact in the run that is SENT to the partner,
 * so whatever the annexure list names, they get. Until 2026-10-14
 * `templates/work-order-template.md` hardcoded
 * `Annexure A: Program Design Document — see {{pdd_link}}`, which meant every
 * work order ACE had ever rendered carried a live link to its own internal
 * PDD. Caught on `tekzal/20261013-2314` by the operator in review, AFTER a
 * work order had already been mailed to a real partner.
 *
 * Scope is deliberately the Annexures SECTION, not the whole document: a body
 * sentence citing the design rationale is normal contract prose, whereas the
 * annexure list is a promise to hand the document over.
 *
 * An absent § Annexures heading is NOT this check's failure — that belongs to
 * `all_required_sections_present`, and double-reporting one defect as two
 * blockers sends the producer chasing the wrong fix. `N/A` passes: it is the
 * sanctioned way to render an empty annexure list without deleting the
 * section (ace#2906).
 */
export function checkAnnexuresExcludeInternalDocuments(raw: string): QACheckResult {
  const wo = normalizeDriveExport(raw);
  const lines = wo.split('\n');
  const headingRe =
    /^\s*(?:#{2,3}\s+)?(?:\*\*)?(?:\d+(?:\.\d+)?\.?\s+)?(?:\*\*)?Annexures\b/i;
  const start = lines.findIndex((l) => headingRe.test(l));
  // No Annexures heading at all → all_required_sections_present owns it.
  if (start === -1) return { pass: true };

  // The template puts Annexures last, but don't assume it: stop at the next
  // heading-looking line so a future reordering cannot silently widen scope.
  const nextHeadingRe = /^\s*(?:#{2,3}\s+)(?:\*\*)?\S/;
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (nextHeadingRe.test(lines[i])) {
      end = i;
      break;
    }
  }
  const section = lines.slice(start + 1, end).join('\n');

  const hits: string[] = [];
  for (const { re, label } of INTERNAL_ANNEXURE_PATTERNS) {
    if (re.test(section)) hits.push(label);
  }
  const url = section.match(DRIVE_URL_RE);
  if (url) hits.push(`a live Drive link (${url[0]})`);

  if (hits.length === 0) return { pass: true };
  const unique = [...new Set(hits)];
  return {
    pass: false,
    detail:
      `§ Annexures annexes Dimagi-internal material: ${unique.join(', ')}. ` +
      `The work order is sent to the partner, so anything listed there is handed over.`,
    auto_fix_hint:
      `Remove the internal entries from § Annexures — do NOT delete the section itself ` +
      `(all_required_sections_present requires all 11 headings). Annex only documents the ` +
      `partner is a party to or must act on: their costed solicitation response, a sampling ` +
      `protocol they follow, a data-sharing agreement. If nothing qualifies, render the ` +
      `section as the single line "N/A". The PDD, internal design and technical documents, ` +
      `run_state.yaml, decisions.yaml and QA/eval verdicts are never annexed, by link or by ` +
      `title. See pdd-to-work-order § {{annexures_body}}.`,
  };
}

/**
 * Check 17: the work order names no party on the opp's LLO-facing deny list
 * (dimagi-internal/ace#3190). The work order goes to the implementing partner,
 * while the PDD may legitimately name a funder the partner must never see; a
 * render that lifts a PDD paragraph would otherwise pass every other check.
 *
 * `ctx.confidentialityYaml` is the TEXT of the opp's
 * `inputs/confidentiality.yaml` (`qa-run.ts --confidentiality`). Absent → the
 * opp declared nothing, a no-op pass that says so. Matching is shared with the
 * Phase 8 skills via `lib/llo-facing-deny-list.ts` (whole words, so `GD` does
 * not fire inside "budget").
 */
export function checkNoDenyListedParty(raw: string, ctx?: QACheckContext): QACheckResult {
  const yamlText = ctx?.confidentialityYaml;
  const denyList = typeof yamlText === 'string' ? parseConfidentialityYaml(yamlText) : null;
  return checkTextAgainstDenyList(normalizeDriveExport(raw), denyList, 'The work order');
}

/**
 * Check 18: § 8.1 Permissions stays generic (dimagi-internal/ace#3557).
 *
 * Operator ruling 2026-11-25 (`pdd-to-work-order § Approvals stay generic`):
 * § 8.1 is ONE generic approvals line. It never names a permission and never
 * requires the partner to send Dimagi copies of permissions obtained. The
 * template wrapped that line in an "including:" lead-in (turning it into an
 * item in a list of permissions) and closed with a hardcoded "copies of all
 * written permissions" sentence, so every rendered work order shipped the
 * obligation the ruling removed while QA passed 20/20
 * (bednet-check-2-visit/20261202-1251).
 *
 * Fails when § 8.1 requires copies of permissions/approvals, introduces its
 * content with an "including:" lead-in, or lists more than one bullet (a list
 * of named permissions). An absent § 8.1 heading is not this check's failure.
 */
export function checkApprovalsStayGeneric(raw: string): QACheckResult {
  const wo = normalizeDriveExport(raw);
  const lines = wo.split('\n');
  const headingRe = /^\s*(?:#{2,4}\s+)?(?:\*\*)?8\.1\.?\s+Permissions\b/i;
  const start = lines.findIndex((l) => headingRe.test(l));
  if (start === -1) return { pass: true, detail: 'no § 8.1 Permissions heading found' };

  // Stop at the next numbered heading (8.2 Ethics in the template).
  const nextHeadingRe = /^\s*(?:#{2,4}\s+)?(?:\*\*)?\d+(?:\.\d+)?\.?\s+[A-Z]/;
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (nextHeadingRe.test(lines[i])) {
      end = i;
      break;
    }
  }
  const section = lines.slice(start + 1, end).filter((l) => !/<<<BULLETS_/.test(l));
  const body = section.join('\n');

  const problems: string[] = [];
  if (/\bcop(?:y|ies)\b[^.\n]*\b(?:permissions?|approvals?|notifications?|licen[cs]es?)\b/i.test(body)) {
    problems.push('requires the partner to provide Dimagi copies of permissions obtained');
  }
  if (/\bincluding\s*:/i.test(body)) {
    problems.push('introduces the approvals line with an "including:" lead-in, framing it as a list of permissions');
  }
  const bullets = section.filter((l) => /^\s*(?:[*\-•●]|\d+[.)])\s+\S/.test(l));
  if (bullets.length > 1) {
    problems.push(`lists ${bullets.length} items where the ruling allows one generic approvals line`);
  }

  if (problems.length === 0) return { pass: true };
  return {
    pass: false,
    detail: `§ 8.1 Permissions ${problems.join('; ')} (operator ruling 2026-11-25).`,
    auto_fix_hint:
      'Render § 8.1 as exactly the one generic approvals line: "The partner will take all ' +
      'required approvals from respective authorities for smooth deployment." Never name a ' +
      'permission, authority, fee or lead time, and never require copies of permissions. ' +
      'If the text comes from the template rather than {{permissions_body}}, fix the live ' +
      'template gdoc and templates/work-order-template.md. See pdd-to-work-order § Approvals stay generic.',
  };
}

// ── Dates inside the period of performance (tekzal Round 1, item 2) ──

/**
 * Every date the document commits to must fall inside its own Period of
 * Performance.
 *
 * tekzal Round 1 blocker: the period ended 13 November, and fifteen business
 * days of review from the Week 3 submission window closed on 17 or 23 November.
 * So if Dimagi took its full review window the partner's resubmission right
 * expired before it could be used, and the mobilization advance was not payable
 * until 9 December — nearly a month after the engagement it was meant to
 * mobilize. The partner's summary: "The document's own deadlines fall outside
 * its period of performance."
 *
 * SCOPE: the header table is excluded. The Work Order Date legitimately
 * predates the period (that is when the contract was drawn), and the Period of
 * Performance row is the thing being compared against, not a date inside it.
 * A bracketed period — the sanctioned pre-partner form — passes: there is no
 * range to compare against, and inventing one would fail every pre-award draft.
 *
 * LIMIT, stated because the captured Round 1 work order PASSES this check:
 * it catches dates WRITTEN in the document. Round 1's actual defect was a
 * DERIVED one — fifteen business days of review counted from a submission
 * window, landing on 17 or 23 November against a period ending the 13th. That
 * date appears nowhere in the text, so no literal scan can see it. Catching it
 * needs the review window and the cadences modelled, not matched. Until then
 * this check is the cheap half, and the § 5 deadline table is the structural
 * fix: the template now asserts every date in it falls inside the period.
 */
export function checkDatesInsidePeriodOfPerformance(raw: string): QACheckResult {
  const wo = normalizeDriveExport(raw);

  const mdMatch = wo.match(/\|\s*Period of Performance\s*\|\s*([^|\n]+?)\s*\|/i);
  const gdocMatch = wo.match(/Period of Performance[\s\r\n]*?[\t ]+([^\r\n]+)/i);
  const periodCell = (mdMatch ?? gdocMatch)?.[1]?.trim();
  if (!periodCell) {
    return { pass: true, detail: 'no Period of Performance row; period_of_performance_complete owns that failure' };
  }
  if (/^\[[^\]]+\]$/.test(periodCell)) {
    return { pass: true, detail: 'period is a bracketed placeholder; no range to compare against' };
  }

  const bounds = [...periodCell.matchAll(/(\d{4})-(\d{2})-(\d{2})/g)].map((m) => m[0]);
  if (bounds.length < 2) {
    return { pass: true, detail: `period "${periodCell}" is not ISO; comparison skipped` };
  }
  const [start, end] = [bounds[0], bounds[bounds.length - 1]].sort();

  // Skip the header table — everything before § 1 Background. The heading
  // arrives as `## 1. Background` in markdown but as `\t1. Background` (no `#`)
  // in the mandated text/plain Drive export (ace#1609), so the marker is
  // optional — same shape `checkCrossReferencesResolve` matches (ace#3556).
  const bodyStart = wo.search(/^#{0,3}[ \t]*1\.[ \t]+[A-Z]/m);
  const body = bodyStart === -1 ? wo : wo.slice(bodyStart);

  const outside: string[] = [];
  for (const m of body.matchAll(/\b(\d{4}-\d{2}-\d{2})\b/g)) {
    const d = m[1];
    if (d < start || d > end) outside.push(d);
  }

  if (outside.length === 0) return { pass: true, detail: `all body dates inside ${start}..${end}` };
  const dedup = [...new Set(outside)];
  return {
    pass: false,
    detail: `${dedup.length} date(s) outside the Period of Performance ${start}..${end}: ${dedup.join(', ')}`,
    auto_fix_hint:
      `Bring every committed date inside the Period of Performance ${start}..${end}, or widen the ` +
      `period. Check the review window and the payment timing in particular: a review window that ` +
      `closes after the period ends makes the partner's resubmission right unusable, and an advance ` +
      `payable after the engagement finishes cannot mobilize it. Dates outside: ${dedup.join(', ')}.`,
  };
}

// ── Cross-references resolve (tekzal Round 1, item 7) ───────────────

/**
 * Every "Section N" / "§ N" the document cites must exist as a heading in it.
 *
 * tekzal Round 1: "Section 6.2 cites itself four times, once wrongly for
 * deliverables that live in Section 4.1." A reader following a reference to a
 * section that does not say what the citation claims loses the thread of a
 * contract they are being asked to sign.
 *
 * SCOPE: existence only. Whether § 6.2's citation of § 4.1 is SEMANTICALLY
 * right is not decidable statically, and a check that guesses would be the
 * always-fires kind. A dangling pointer is decidable, and it is the half that
 * can be fixed mechanically.
 */
export function checkCrossReferencesResolve(raw: string): QACheckResult {
  const wo = normalizeDriveExport(raw);

  const headings = new Set<string>();
  // Headings arrive in THREE shapes and all three have to match, because this
  // check runs on a Drive plain-text export at runtime, not on the markdown
  // mirror (the ace#1609 class). Measured against the captured Round 1 work
  // order: with a `^#{1,4}` requirement it found ZERO headings and returned a
  // clean pass over every reference in the document.
  //
  //   `## 4. Deliverables`                  markdown source, trailing dot
  //   `### 4.2 Definition of a Verified Unit`  markdown source, no dot
  //   `4.2 Definition of a Verified Unit`      plain-text export, no marker
  //
  // Requiring a capital after the number, and no sentence-ending period on the
  // line, keeps enumerated conditions out — "1. started between 07:00 and 19:00
  // Ghana time;" is lower-case, and "1. Greet. Introduce yourself." has interior
  // periods. A list item wrongly read as a heading would only make references
  // resolve more readily, so the residual error is in the quiet direction.
  for (const m of wo.matchAll(/^#{0,4}[ \t]*(\d+(?:\.\d+)?)\.?[ \t]+[A-Z][^.\n]*$/gm)) {
    headings.add(m[1]);
  }
  if (headings.size === 0) return { pass: true, detail: 'no numbered headings found' };

  const dangling = new Set<string>();
  for (const m of wo.matchAll(/(?:§\s*|Section\s+)(\d+(?:\.\d+)?)\b/g)) {
    const ref = m[1];
    // A reference to § 6 is satisfied by § 6 OR by any § 6.x subsection.
    const ok = headings.has(ref) || [...headings].some((h) => h.startsWith(ref + '.'));
    if (!ok) dangling.add(ref);
  }

  if (dangling.size === 0) return { pass: true, detail: `${headings.size} sections, all references resolve` };
  return {
    pass: false,
    detail: `reference(s) to section(s) that do not exist: ${[...dangling].sort().join(', ')}`,
    auto_fix_hint:
      `Point each reference at a section the document actually has, or add the section. ` +
      `Sections present: ${[...headings].sort().join(', ')}. Dangling: ${[...dangling].sort().join(', ')}.`,
  };
}

export const CHECKS: QACheck[] = [
  {
    id: 'rendered_from_template',
    type: 'static',
    description: 'Rendered via docs_copy_template, not synthesized into a plain doc',
    run: (wo: string) => checkRenderedFromTemplate(wo),
  },
  {
    id: 'all_required_sections_present',
    type: 'static',
    description: '11 required work-order sections all present',
    run: (wo: string) => checkAllRequiredSectionsPresent(wo),
  },
  {
    id: 'required_wo_decisions_present',
    type: 'static',
    description: 'All four required wo-* decision rows present in decisions.yaml',
    run: (_wo: string, ctx?: QACheckContext) =>
      checkRequiredWoDecisionsPresent(((ctx?.decisionsYaml as string) ?? '')),
  },
  {
    id: 'period_of_performance_complete',
    type: 'static',
    description: 'Period of Performance has both start + end dates (or [TBD])',
    run: (wo: string) => checkPeriodOfPerformanceComplete(wo),
  },
  {
    id: 'payment_schedule_sums_to_100',
    type: 'static',
    description: 'Milestone percentages in § 6.2 sum to exactly 100',
    run: (wo: string) => checkPaymentScheduleSumsTo100(wo),
  },
  {
    id: 'total_nte_present',
    type: 'static',
    description:
      '§ 6.1 has `<CUR> <amount>` (numeric) or `<CUR> [TBD]` placeholder, where `<CUR>` is the ' +
      'programme currency from the PDD’s `opportunity_currency` — never a hardcoded USD ' +
      '(dimagi-internal/ace#2583)',
    run: (wo: string, ctx?: QACheckContext) => checkTotalNtePresent(wo, ctx),
  },
  {
    id: 'signature_blocks_present',
    type: 'static',
    description: 'Both Subcontractor and Dimagi, Inc. signature blocks present',
    run: (wo: string) => checkSignatureBlocksPresent(wo),
  },
  {
    id: 'archetype_appropriate_scope',
    type: 'static',
    description: 'Scope of Work language matches the declared archetype',
    run: (wo: string, ctx?: QACheckContext) =>
      checkArchetypeAppropriateScope(wo, (ctx?.archetype as string | undefined) ?? null),
  },
  {
    id: 'no_renderer_instructions',
    type: 'static',
    description:
      'No renderer instructions survived into the delivered contract — "per archetype", an unrendered ' +
      'payment-unit alternation, or a TODO/TBD/FIXME marker (dimagi-internal/ace#1004)',
    run: (wo: string) => checkNoRendererInstructions(wo),
  },
  {
    id: 'dates_inside_period_of_performance',
    type: 'static',
    description:
      'Every date in the body falls inside the header Period of Performance. tekzal Round 1: the ' +
      'review window closed after the period ended, so the resubmission right expired before it ' +
      'could be used, and the advance was not payable until a month after the engagement.',
    run: (wo: string) => checkDatesInsidePeriodOfPerformance(wo),
  },
  {
    id: 'cross_references_resolve',
    type: 'static',
    description:
      'Every "Section N" / "§ N" cited exists as a heading. Existence only — whether a citation ' +
      'is semantically right is not statically decidable (tekzal Round 1, item 7).',
    run: (wo: string) => checkCrossReferencesResolve(wo),
  },
  {
    id: 'no_scaffolding_markers',
    type: 'static',
    description: 'No leaked `<<...>>` scaffolding markers or unfilled `{{...}}` template tokens from intermediate generation',
    run: (wo: string) => checkNoScaffoldingMarkers(wo),
  },
  {
    id: 'advance_contingent_when_cap_unresolved',
    type: 'static',
    description:
      'A milestone percentage stated against an unresolved \u00a7 6.1 cap must say that nothing is ' +
      'payable until the cap is fixed (dimagi-internal/ace#2007). "Resolved" is read from the ' +
      'amount itself, in any currency — it does not cascade off `total_nte_present` ' +
      '(dimagi-internal/ace#2583)',
    run: (wo: string, ctx?: QACheckContext) => checkAdvanceContingentWhenCapUnresolved(wo, ctx),
  },
  {
    id: 'payment_models_reconciled',
    type: 'static',
    description:
      'A milestone schedule and a per-unit rate in the same \u00a7 6.2 state how they relate ' +
      '(dimagi-internal/ace#2023)',
    run: (wo: string) => checkPaymentModelsReconciled(wo),
  },
  {
    id: 'declared_cap_reaches_contract',
    type: 'static',
    description:
      'A per-FLW daily cap the design DECLARES appears in \u00a7 6 Payment Terms; a cap the design ' +
      'does not declare is never invented (dimagi-internal/ace#2023)',
    run: (wo: string, ctx?: QACheckContext) => checkDeclaredCapReachesContract(wo, ctx),
  },
  {
    id: 'acceptance_defined',
    type: 'static',
    description:
      'A milestone paying on "acceptance" defines criteria, a review window, or a deemed-acceptance ' +
      'default (dimagi-internal/ace#2023)',
    run: (wo: string) => checkAcceptanceDefined(wo),
  },
  {
    id: 'payment_unit_matches_entity_grain',
    type: 'static',
    description:
      'The rate unit quoted in \u00a7 6 Payment Terms is not finer than the entity_id grain that ' +
      'actually resolves payable units (dimagi-internal/ace#1946; PDD-side counterpart ace#1420)',
    run: (wo: string, ctx?: QACheckContext) => checkPaymentUnitMatchesEntityGrain(wo, ctx),
  },
  {
    id: 'commercial_terms_match_solicitation',
    type: 'static',
    description:
      'Rate framing and device terms in the work order agree with the live sol-*/solicitation-* ' +
      'decision rows (spark-facilitator/20261001-2208)',
    run: (wo: string, ctx?: QACheckContext) => checkCommercialTermsMatchSolicitation(wo, ctx),
  },
  {
    id: 'annexures_exclude_internal_documents',
    type: 'static',
    description:
      '§ Annexures does not annex the PDD or any other Dimagi-internal document, by link ' +
      'or by title (ace#2906; tekzal/20261013-2314)',
    run: (wo: string) => checkAnnexuresExcludeInternalDocuments(wo),
  },
  {
    id: 'no_deny_listed_party',
    type: 'static',
    description:
      'The LLO-facing work order names no party on the opp\u2019s inputs/confidentiality.yaml ' +
      'llo_facing_deny_list (whole-word, case-insensitive; ace#3190)',
    run: (wo: string, ctx?: QACheckContext) => checkNoDenyListedParty(wo, ctx),
  },
  {
    id: 'approvals_stay_generic',
    type: 'static',
    description:
      '\u00a7 8.1 Permissions is the one generic approvals line: no "including:" list lead-in, ' +
      'no named permissions, no requirement to send Dimagi copies (ruling 2026-11-25; ace#3557)',
    run: (wo: string) => checkApprovalsStayGeneric(wo),
  },
];
