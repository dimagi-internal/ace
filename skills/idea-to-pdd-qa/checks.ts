/**
 * Static QA checks for `idea-to-pdd-qa`.
 *
 * Each check takes the PDD text (utf-8 markdown) and returns a `QACheckResult`.
 * Checks are pure functions, no LLM, fast (<1ms per check on a typical PDD).
 *
 * Imported by:
 * - The skill body via `scripts/qa-run.ts` at runtime (orchestrator dispatch)
 * - Per-skill tests under `test/skills/idea-to-pdd-qa/` (vitest)
 *
 * The `CHECKS` array is the canonical ordering — both runtime and tests
 * iterate it. Add a check by appending to the array; surface in the SKILL.md
 * `## Checks` table simultaneously.
 */

import type { QACheck, QACheckContext, QACheckResult } from '../../lib/qa-types';
import { classifyGrainRelation } from '../../lib/payment-grain';
import { normalizeDriveExport } from '../../lib/drive-export';
import { parseStateTaxonomy } from '../../lib/entity-state-taxonomy';
import { parseFollowedEntityCaseType, followedEntityIdField } from '../../lib/followed-entity-id';
import { ARCHETYPES } from '../../lib/decisions-archetype-consistency';
import { checkProgramLocale, resolveProgramLocale, COUNTRY_DEFAULT_CONFIRM_REASON } from '../../lib/program-locale';
import {
  checkPlatformConstraints as evaluatePlatformConstraints,
  describeFinding,
} from '../../lib/platform-constraints';
import {
  auditPddDescription,
  describePlainLanguageIssues,
} from '../../lib/pdd-description-plain-language';
import { findUkSpellings, describeUkSpellings } from '../../lib/us-spelling';

export const REQUIRED_SECTIONS = [
  'Archetype',
  'Problem Statement',
  'Intervention Design',
  'Learn App Specification',
  'Deliver App Specification',
  'Target Population',
  'FLW Requirements',
  'LLO Preference',
  'Success Metrics',
  'Evidence Model',
  'Timeline',
  'Program Parameters',
] as const;

/**
 * Per-section purpose strings, mirrored from `skills/idea-to-pdd/SKILL.md § Process step 4`.
 *
 * Used in the auto_fix_hint when a section is missing — so a producer
 * regenerating the PDD knows what content the section should contain,
 * not just what heading text to add. Without this, the static check
 * could be satisfied by a stub paragraph under the right heading.
 *
 * Keep in sync with `skills/idea-to-pdd/SKILL.md`. Out-of-sync rows are
 * a doc-drift class detectable by future audits — see
 * `docs/learnings/2026-04-28-mcp-vs-skill-doc-drift.md` for the broader
 * pattern.
 */
const SECTION_PURPOSES: Record<(typeof REQUIRED_SECTIONS)[number], string> = {
  'Archetype': 'declared in frontmatter, repeated as the first heading; one of {atomic-visit, longitudinal-visits, focus-group, multi-stage}',
  'Problem Statement': 'what problem this opportunity solves',
  'Intervention Design': 'how the intervention works end-to-end',
  'Learn App Specification': 'what FLWs need to learn (data collection, facilitation, etc., depending on archetype)',
  'Deliver App Specification': 'what FLWs deliver (forms, sessions, etc., depending on archetype)',
  'Target Population': 'beneficiary criteria, geographic scope, expected reach',
  'FLW Requirements': 'number of FLWs, skills needed, geographic distribution',
  'LLO Preference': 'preferred or known LLOs to execute, from the LLO Directory',
  'Success Metrics': 'how to measure if the intervention worked — populated table with Metric / Target / Method / Layer columns',
  'Evidence Model': 'Layer A (delivery proof), Layer B (content proof), Layer C (cross-delivery quality) verification plan',
  'Timeline': 'expected duration of the opportunity, key milestones',
  'Program Parameters': 'a `| key | value |` table of the PDD decisions a LATER phase must apply verbatim (learn_passing_score, payment_rate_*, caps, entity_id_grain) — the canonical key vocabulary and per-key guidance is `## Program Parameters` in templates/pdd-template.md; see checkProgramParametersCoherent for the coherence rules',
};

/**
 * The archetype vocabulary — DERIVED, never restated (ace#2312).
 *
 * This was a second literal list of the same closed set that
 * `DECISION_VOCABULARIES['archetype-selection'].options` already declares, which made the
 * repo's guard against "one fact enumerated in many places" itself one fact in two places.
 * The two lists happened to agree, but nothing made them: `longitudinal-visits` landed in the
 * vocabulary on 2026-08-17 and the resulting stale-surface class has recurred six times
 * (ace#1486 -> #1541 -> #1630 -> #1784 -> #2128 -> #2294).
 *
 * `test/skills/archetype-enum-drift.test.ts` used to REGEX-PARSE the literal out of this file
 * to avoid restating it a third time — a reasonable move that made a source of truth depend on
 * a source line's syntax. It now imports `ARCHETYPES` directly, like its sibling
 * `test/lib/archetype-enum-docs.test.ts` always has, so both drift tests read one enum.
 */
const VALID_ARCHETYPES: readonly string[] = ARCHETYPES;

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Optional leading ordinal on an H2 — `1. `, `4.2 `, `13.`.
 *
 * Numbered headings are the NORMAL output here, not an anomaly: source PDDs
 * carry numbered sections (Neal's `[FIXED]`/`[ACE]` doc is §1–§13 + annexes),
 * so a producer synthesising from one mirrors that structure. Before this was
 * tolerated, a structurally-complete PDD failed 5 of 6 checks from this single
 * cause — and reported "missing required section(s)" for sections plainly
 * present, sending the auto-fixer looking in the wrong place
 * (dimagi-internal/ace#991, hh-poverty-targeting/20260727-1406 Phase 1).
 *
 * Shared by `checkAllRequiredSectionsPresent` and `extractSection` because
 * they anchor the same way; fixing only one leaves the secondary failures.
 *
 * The backslash slots (`\\?` in the regex source) tolerate Drive's
 * markdown-export ESCAPING of the ordinal's periods: `## 1. Archetype` is
 * exported as `## 1\. Archetype`, because a bare `1.` at line start would
 * otherwise read as an ordered-list marker. `normalizeDriveExport` already
 * strips that at every check's entry; this is the second line of defence, so
 * the heading matcher stays correct on raw export bytes and neither mechanism
 * can silently become the only one (dimagi-internal/ace#1617 — the #991 class
 * reintroduced through the export read path; on
 * hh-poverty-targeting/20260824-1404 Phase 1 the same PDD scored 9/9 from
 * local markdown and 4/9 after a Drive round-trip, halting the phase).
 * Only a TRAILING period is escaped — `### 6.1` comes back unescaped — but
 * both positions are tolerated rather than relying on that staying true.
 */
const ORDINAL_PREFIX = '(?:\\d+(?:\\\\?\\.\\d+)*\\\\?\\.?\\s+)?';

/**
 * Optional leading appendix label on an H2 — `Appendix C — `, `Appendix B: `.
 *
 * An appendix IS the canonical placement for some required content (SKILL.md
 * § Process step 6 puts the stress test in an appendix), so the checker must
 * not reject the placement its own producer doc prescribes
 * (dimagi-internal/ace#1227, hh-poverty-targeting/20260813-1612 Phase 1).
 */
const APPENDIX_PREFIX = '(?:Appendix\\s+[A-Z0-9]+\\s*(?:[—–:-])\\s*)?';

/**
 * The full heading-prefix tolerance every heading matcher shares: an optional
 * appendix label, then an optional ordinal. #991 fixed the ordinal at 3 of 5
 * call sites and the other two drifted (#1227) — every heading regex in this
 * file MUST anchor through this constant rather than re-deriving its own.
 */
const HEADING_PREFIX = `${APPENDIX_PREFIX}${ORDINAL_PREFIX}`;

/**
 * Check 1: All 11 required PDD sections are present (as `## Section Name` headings).
 *
 * Heading-match tolerance (intentional — real PDDs vary):
 *   ✓ canonical:        `## Target Population`
 *   ✓ case variants:    `## target population`, `## TARGET POPULATION`  (i flag)
 *   ✓ bold-wrapped:     `## **Target Population**`                      (`(?:\\*\\*)?`)
 *   ✓ trailing notes:   `## Target Population (TBD)`                    (`\\b` ends after the section name)
 *   ✓ trailing context: `## Target Population — addressing comment [a]`
 *   ✓ numbered:         `## 4. Target Population`, `## 4.2 Target Population`  (ORDINAL_PREFIX)
 *   ✗ truncated:        `## Target Pop`                                 (no word boundary at the right place)
 *   ✗ synonyms:         `## Target Audience`                            (different word entirely)
 *
 * Skips matching inside YAML frontmatter so "title:" lines etc. don't false-positive.
 * Tolerance is documented in the auto_fix_hint so producers know what counts.
 */
export function checkAllRequiredSectionsPresent(raw: string): QACheckResult {
  const body = stripFrontmatter(normalizeDriveExport(raw));
  const missing: (typeof REQUIRED_SECTIONS)[number][] = [];
  for (const section of REQUIRED_SECTIONS) {
    // Match `##\s+(optional ordinal)(optional **)<section>` at line start, case-insensitive.
    const re = new RegExp(
      `^##\\s+${HEADING_PREFIX}(?:\\*\\*)?${escapeRegExp(section)}\\b`,
      'mi',
    );
    if (!re.test(body)) {
      missing.push(section);
    }
  }
  if (missing.length === 0) return { pass: true };
  const purposeLines = missing
    .map((s) => `  • § ${s} — ${SECTION_PURPOSES[s]}`)
    .join('\n');
  return {
    pass: false,
    detail: `missing required section(s): ${missing.map((s) => `§ ${s}`).join(', ')}`,
    auto_fix_hint:
      `regenerate the PDD with explicit instructions to include each missing section. ` +
      `For each section, write substantive content matching its purpose — a stub paragraph ` +
      `under the correct heading would satisfy this static check but fail the eval's quality grade. ` +
      `Missing sections + their required content:\n${purposeLines}\n` +
      `Heading match tolerates case variation, bold wrapping (\`## **X**\`), and trailing parentheticals (\`## X (notes)\`); ` +
      `the section name itself must appear intact (no truncation, no synonyms). ` +
      `The full required-section list is in skills/idea-to-pdd/SKILL.md § Process step 4.`,
  };
}

/**
 * Extract the archetype a PDD declares, without judging it.
 *
 * Shared by `checkArchetypeDeclared` (which validates it against the enum)
 * and by every archetype-CONDITIONAL check, so a PDD cannot read as one
 * archetype to the validator and another to a gate. Returns the raw declared
 * string — the caller decides whether an unrecognised value is its problem.
 *
 * Frontmatter WINS over the body form, matching the order below: a fixture or
 * PDD carrying both must not read one way here and another way downstream.
 */
export function extractArchetype(raw: string): string | undefined {
  const pdd = normalizeDriveExport(raw);

  // Frontmatter form: `archetype: <value>`
  const frontmatter = pdd.match(/^---\s*\n([\s\S]*?)\n---/);
  if (frontmatter) {
    const m = frontmatter[1].match(/^archetype:\s*(\S+)/m);
    if (m) return m[1];
  }

  // Body form: `**Archetype:** <value>` or `Archetype: <value>` near the top.
  const m = pdd.match(/Archetype[:\s]*\*{0,2}\s*(atomic-visit|longitudinal-visits|focus-group|multi-stage)\b/im);
  if (m) return m[1];

  return undefined;
}

/**
 * Check 2: Archetype is declared (frontmatter or body) and value is in the valid enum.
 */
export function checkArchetypeDeclared(raw: string): QACheckResult {
  const archetype = extractArchetype(raw);

  if (!archetype) {
    return {
      pass: false,
      detail: 'no archetype declared in frontmatter or body',
      auto_fix_hint:
        'add a `**Archetype:** <atomic-visit|longitudinal-visits|focus-group|multi-stage>` line to the PDD\'s top metadata block. ' +
        '(A `---` YAML frontmatter block also satisfies this check, but PDDs are rendered Google Docs — ' +
        'raw frontmatter renders as a horizontal rule plus key:value noise, so the body form is preferred.)',
    };
  }
  if (!(VALID_ARCHETYPES as readonly string[]).includes(archetype)) {
    return {
      pass: false,
      detail: `archetype '${archetype}' is not one of: ${VALID_ARCHETYPES.join(', ')}`,
      auto_fix_hint: `change archetype to one of: ${VALID_ARCHETYPES.join(', ')}`,
    };
  }
  return { pass: true, detail: archetype };
}

/**
 * Check 3: PDD has a `## Stress Test Results` appendix at the bottom.
 *
 * Required by skills/idea-to-pdd/SKILL.md § Process step 6. Downstream review
 * tooling expects to find it.
 */
export function checkStressTestAppendixPresent(raw: string): QACheckResult {
  const pdd = normalizeDriveExport(raw);
  if (new RegExp(`^##\\s+${HEADING_PREFIX}(?:\\*\\*)?Stress[\\s-]?Test\\s+Results\\b`, 'im').test(pdd)) {
    return { pass: true };
  }
  return {
    pass: false,
    detail: 'missing § Stress Test Results appendix',
    auto_fix_hint:
      'add a `## Stress Test Results` section at the bottom of the PDD with the 5-question rubric grades (per skills/idea-to-pdd/SKILL.md § Process step 6)',
  };
}

/**
 * Check 4: `## Success Metrics` section contains a populated markdown table
 * (header row + at least one data row).
 */
export function checkSuccessMetricsTablePopulated(raw: string): QACheckResult {
  const body = extractSection(normalizeDriveExport(raw), 'Success Metrics');
  if (body === null) {
    return {
      pass: false,
      detail: 'missing § Success Metrics section',
      auto_fix_hint:
        'add a `## Success Metrics` section with a table whose columns are at least: Metric, Target, Measurement Method, Layer',
    };
  }
  const dataRowCount = countTableDataRows(body);
  if (dataRowCount < 1) {
    return {
      pass: false,
      detail: 'Success Metrics section has no populated data rows',
      auto_fix_hint:
        'fill the Success Metrics section with a markdown table containing at least one metric row (Metric | Target | Measurement Method | Layer)',
    };
  }
  return { pass: true, detail: `${dataRowCount} metric row(s) found` };
}

/**
 * Check 5: `## Evidence Model` section references all three layers (A, B, C).
 *
 * Tolerates both heading styles seen in production PDDs:
 *   - `Layer A`, `Layer B`, `Layer C` (turmeric-style explicit)
 *   - `**A — Delivery proof**`, `**B — Content proof**`, `**C — Cross-delivery**`
 *     (leep-style table-row prefix)
 */
export function checkEvidenceModelLayered(raw: string): QACheckResult {
  const body = extractSection(normalizeDriveExport(raw), 'Evidence Model');
  if (body === null) {
    return {
      pass: false,
      detail: 'missing § Evidence Model section',
      auto_fix_hint:
        'add a `## Evidence Model` section with rows for Layer A (delivery proof), Layer B (content proof), Layer C (cross-delivery quality)',
    };
  }
  const missing: string[] = [];
  if (!hasLayerRef(body, 'A')) missing.push('Layer A');
  if (!hasLayerRef(body, 'B')) missing.push('Layer B');
  if (!hasLayerRef(body, 'C')) missing.push('Layer C');
  if (missing.length > 0) {
    return {
      pass: false,
      detail: `Evidence Model missing layer(s): ${missing.join(', ')}`,
      auto_fix_hint: `populate the Evidence Model section with rows for each layer: ${missing.join(', ')}`,
    };
  }
  return { pass: true };
}

/** Match `Layer X` OR `**X —` / `**X –` / `**X -` / `**X:` table-row prefix styles. */
function hasLayerRef(body: string, letter: string): boolean {
  const explicit = new RegExp(`Layer\\s+${letter}\\b`, 'i');
  const tableRow = new RegExp(`\\*\\*\\s*${letter}\\s*(?:[—–\\-]|:)`, 'i');
  return explicit.test(body) || tableRow.test(body);
}

/**
 * Check 6: If reviewer comments are referenced (markers like [a], [b], [c], or a
 * `## Reviewer Comments` section), the disposition table must exist with rows.
 *
 * No-op when the source pack is clean (no markers, no section). The eval grades
 * whether dispositions are *concrete* (semantic); QA only checks they exist.
 */
export function checkReviewerCommentTableIfReferenced(raw: string): QACheckResult {
  const body = stripFrontmatter(normalizeDriveExport(raw));
  const hasMarkers = /\[(?:[a-z])\]/i.test(body);
  const hasSection = new RegExp(`^##\\s+${HEADING_PREFIX}(?:\\*\\*)?Reviewer\\s+Comments?\\b`, 'im').test(body);

  if (!hasMarkers && !hasSection) {
    return { pass: true, detail: 'no reviewer comments referenced (clean source pack)' };
  }
  if (hasMarkers && !hasSection) {
    return {
      pass: false,
      detail: 'PDD references reviewer comment markers but has no Reviewer Comments — Disposition section',
      auto_fix_hint:
        'add a `## Reviewer Comments — Disposition` section with a row per reviewer comment marker [a], [b], etc., each with a concrete disposition citing where in the PDD it was addressed',
    };
  }
  // Section exists. Verify it has data rows.
  const sectionBody = extractSection(body, 'Reviewer Comments?(?:\\s+[—–-]\\s+Disposition)?');
  if (sectionBody === null) {
    // The header parsed via the lighter regex above but our extractor missed it.
    // Defensive — fall back to "section present, content unknown".
    return { pass: true, detail: 'Reviewer Comments section present (table parse skipped)' };
  }
  const dataRowCount = countTableDataRows(sectionBody);
  if (dataRowCount < 1) {
    return {
      pass: false,
      detail: 'Reviewer Comments — Disposition section has no populated table rows',
      auto_fix_hint:
        'fill the Reviewer Comments — Disposition section with one row per source-idea reviewer comment, each row citing the PDD section that addressed it',
    };
  }
  return { pass: true, detail: `${dataRowCount} disposition row(s)` };
}

// ── Helpers ────────────────────────────────────────────────────────

function stripFrontmatter(pdd: string): string {
  const m = pdd.match(/^---\s*\n[\s\S]*?\n---\s*\n/);
  return m ? pdd.slice(m[0].length) : pdd;
}

/**
 * Extract the body of a `## <heading>` section (everything until the next `## `
 * heading or end-of-file). Returns null if the section isn't present.
 *
 * `headingPattern` is a regex source string (un-anchored); used inside a
 * case-insensitive multi-line regex.
 *
 * Implemented as a two-step match (find heading, find next heading or EOF)
 * because JS regex has no `\Z` end-of-string anchor and lookahead-to-EOF is
 * fiddly across engines.
 */
function extractSection(pdd: string, headingPattern: string): string | null {
  const headingRe = new RegExp(
    `^##\\s+${HEADING_PREFIX}${headingPattern}[^\\n]*$`,
    'im',
  );
  const headingMatch = pdd.match(headingRe);
  if (!headingMatch || headingMatch.index === undefined) return null;
  const bodyStart = headingMatch.index + headingMatch[0].length;
  const tail = pdd.slice(bodyStart);
  const nextHeadingMatch = tail.match(/^##\s/m);
  const bodyEnd =
    nextHeadingMatch && nextHeadingMatch.index !== undefined
      ? bodyStart + nextHeadingMatch.index
      : pdd.length;
  return pdd.slice(bodyStart, bodyEnd);
}

/**
 * Count "data" rows in a markdown table inside a section body.
 *
 * A data row is `| col | col |` style and NOT the header separator (`|---|---|`).
 * We exclude the header row itself from the count, so the result is the number
 * of populated rows under the header. Returns 0 if no table is present.
 */
function countTableDataRows(sectionBody: string): number {
  const lines = sectionBody.split('\n');
  let separatorSeen = false;
  let dataRows = 0;
  for (const line of lines) {
    const isTableLine = /^\s*\|.*\|/.test(line);
    if (!isTableLine) continue;
    const isSeparator = /^\s*\|[\s|:-]+\|\s*$/.test(line);
    if (isSeparator) {
      separatorSeen = true;
      continue;
    }
    if (separatorSeen) {
      // Lines after the separator and before any non-table line are data rows.
      // (Tolerates blank lines mid-table by relying on continuous `|...|` pattern.)
      dataRows++;
    }
  }
  return dataRows;
}

/** The mimeType a native Google Doc carries in Drive. */
const GOOGLE_DOC_MIMETYPE = 'application/vnd.google-apps.document';

/**
 * Check 7: the PDD artifact is a NATIVE Google Doc, not a text/* upload
 * (dimagi-internal/ace#1061).
 *
 * The PDD is the only artifact in the pipeline whose purpose is to be argued
 * with by a human — the whole feedback → ledger → next-run loop starts with a
 * domain expert leaving ANCHORED comments on it. A `text/markdown` upload
 * renders in Drive's plain-text previewer: no comment gutter, no suggesting
 * mode, no way to anchor to a section. It regressed exactly that way between
 * two runs of the same opp six days apart (9 anchored comments → none), and
 * nothing caught it because every CONTENT check still passed.
 *
 * Format is checked from Drive metadata, not from the bytes: an exported Doc
 * and a markdown upload are indistinguishable as text, so the caller must
 * supply the artifact's mimeType (`qa-run.ts --artifact-mime-type`).
 *
 * A MISSING mimeType fails rather than passes. "Nobody verified the format" is
 * precisely how this shipped; a silent pass would rebuild the hole. The hint
 * for that case points at the QA invocation, not at the PDD's content, so the
 * orchestrator does not spend an auto-fix attempt rewriting a healthy document.
 */
export function checkPddIsNativeGoogleDoc(ctx?: QACheckContext): QACheckResult {
  const mime = ctx?.artifactMimeType;
  if (typeof mime !== 'string' || mime.trim() === '') {
    return {
      pass: false,
      detail:
        'artifact mimeType was not supplied, so the PDD format could not be verified',
      auto_fix_hint:
        'do NOT regenerate the PDD for this failure — it is a QA-invocation gap, not a content defect. ' +
        'Re-run the QA passing the artifact\'s Drive mimeType: ' +
        '`npx tsx scripts/qa-run.ts --skill idea-to-pdd-qa --artifact <local.md> --artifact-mime-type <mimeType from drive_read_file/drive_list_folder> ...`.',
    };
  }
  if (mime === GOOGLE_DOC_MIMETYPE) {
    return { pass: true, detail: mime };
  }
  return {
    pass: false,
    detail: `PDD artifact is '${mime}', not a native Google Doc (${GOOGLE_DOC_MIMETYPE}) — reviewers get no comment gutter, so it cannot be commented on`,
    auto_fix_hint:
      'rewrite the PDD as a NATIVE Google Doc with `drive_create_doc_from_markdown` ' +
      '(NOT `drive_create_file` with a text/* mimeType), then update ' +
      '`run_state.yaml` `phases.design.products.pdd.file_id` to the new fileId. ' +
      'The PDD is the artifact a domain expert comments on; a text/* upload has no ' +
      'comment gutter, no suggesting mode, and no way to anchor a comment to a section ' +
      '(dimagi-internal/ace#1061).',
  };
}

/**
 * `products.pdd.description` reads as plain language.
 *
 * ace-web renders that one-liner as the OPENING paragraph of the public
 * run-summary page, so it is the first thing an outside partner reads. On
 * spark-facilitator/20261001-2208 it carried "meeting_conducted = yes AND
 * meeting_type = community_meeting", and the page failed its outsider review.
 * The scan rules (and why each shape has no innocent reading) live in
 * `lib/pdd-description-plain-language.ts`.
 *
 * Reads `ctx.pddDescription` (`--pdd-description`). A MISSING description fails
 * rather than passes, for the same reason `pdd_is_native_google_doc` does: a
 * gate that skips when its input is absent reports "fine" for an invocation
 * nobody checked.
 */
export function checkPddDescriptionPlainLanguage(ctx?: QACheckContext): QACheckResult {
  const desc = ctx?.pddDescription;
  if (typeof desc !== 'string' || desc.trim() === '') {
    return {
      pass: false,
      detail:
        'products.pdd.description was not supplied, so whether the run-summary page opens in plain language was not verified',
      auto_fix_hint:
        'if run_state.yaml phases.idea-to-design.products.pdd.description is EMPTY, write it (idea-to-pdd step 7.5). ' +
        'If it is set, this is a QA-invocation gap, not a content defect — re-run the QA passing it: ' +
        '`npx tsx scripts/qa-run.ts --skill idea-to-pdd-qa ... --pdd-description "<products.pdd.description>"`.',
    };
  }
  const issues = auditPddDescription(desc);
  if (issues.length === 0) return { pass: true, detail: 'description reads as plain language' };
  return {
    pass: false,
    detail:
      `products.pdd.description carries engineer-facing text: ${describePlainLanguageIssues(issues)}. ` +
      'It is the opening paragraph of the public run-summary page an outside partner reads first',
    auto_fix_hint:
      'rewrite run_state.yaml phases.idea-to-design.products.pdd.description (idea-to-pdd step 7.5) in plain ' +
      'language for an outside partner: say what the programme does, for whom, and what Connect pays for, in ' +
      'words — no form field names, code values, `=`/AND expressions, snake_case identifiers or run ids. ' +
      'e.g. "paid per community meeting the facilitator confirms took place", not ' +
      '"meeting_conducted = yes AND meeting_type = community_meeting". Only the description is rewritten; ' +
      'the PDD body keeps its identifiers.',
  };
}

// ── Canonical CHECKS array ────────────────────────────────

/**
 * Ordered list of static checks idea-to-pdd-qa runs against a PDD artifact.
 * The `id` of each check matches the row in skills/idea-to-pdd-qa/SKILL.md
 * `## Checks` table.
 */
/**
 * Keys the `## Program Parameters` table may carry.
 *
 * This is a typed handoff, not prose: these are decisions Phase 1 makes that a
 * LATER phase must apply verbatim, and that cannot be applied in the artifact
 * Phase 1 produces. The canonical example is `learn_passing_score` — Nova's
 * `connect.assessment` exposes only `{id, user_score}`, so a PDD gate of 100%
 * is unsettable app-side and must reach Phase 4's
 * `connect_create_opportunity.learn_app.passing_score`. On
 * `bednet-check-2-visit/20260813-2313` it survived only because the
 * orchestrator hand-carried it through a residual; prose is not a handoff.
 *
 * Unknown keys are allowed (forward-compatible); known keys are type-checked.
 */
const PROGRAM_PARAM_NUMERIC = [
  'learn_passing_score',
  'assessment_items',
  'payment_rate_min',
  'payment_rate_max',
  'daily_cap_per_flw',
  'total_cap_per_flw',
  'flw_count_min',
  'flw_count_max',
  'expected_reach_min',
  'expected_reach_max',
] as const;

function parseProgramParameters(body: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const raw of body.split('\n')) {
    const line = raw.trim();
    if (!line.startsWith('|')) continue;
    if (/^\|[\s:|-]+\|?$/.test(line)) continue; // separator row
    const cells = line.split('|').slice(1, -1).map((c) => c.trim());
    if (cells.length < 2) continue;
    const key = cells[0].replace(/`/g, '').trim();
    if (!/^[a-z][a-z0-9_]*$/.test(key)) continue; // skips the header row too
    out.set(key, cells[1].replace(/`/g, '').trim());
  }
  return out;
}

function numParam(params: Map<string, string>, key: string): number | null {
  const raw = params.get(key);
  if (raw === undefined) return null;
  const m = raw.match(/-?\d+(?:\.\d+)?/);
  if (!m) return null;
  const n = Number(m[0]);
  return Number.isFinite(n) ? n : null;
}

/**
 * Verify the Program Parameters table exists and its numbers do not contradict
 * each other.
 *
 * Deliberately conservative: QA is binary with no warn tier, so every rule here
 * fires ONLY on an unambiguous contradiction, and every rule skips silently
 * when either operand is absent. Judgement calls belong in the eval.
 *
 * Rules:
 *  1. The section exists and carries at least one `| key | value |` row.
 *  2. `learn_passing_score` is within 0–100.
 *  3. **Attainability** — with N scored items, the attainable score set is
 *     `k*100/N`. If the stated threshold is only reachable at k = N while being
 *     written as something below 100, the gate silently means "all correct" and
 *     every downstream document misstates it.
 *  4. `payment_rate_min <= payment_rate_max`.
 *  5. **A cap that can never bind** must be acknowledged. If
 *     `flw_count_min * total_cap_per_flw` exceeds `expected_reach_max`, the cap
 *     is inert; that may be deliberate, so the fix is a `cap_rationale` row
 *     rather than a particular number. Picking the value is a program decision;
 *     noticing the incoherence is ACE's job.
 */
/**
 * ace#1420. A PDD can state a per-VISIT payment unit while pinning an
 * `entity_id` grain that makes the payable unit a worker-DAY. Connect resolves
 * payable units by `entity_id`, so the grain wins and the stated unit holds
 * only at exactly one event per worker per day — the two agree in a single
 * edge case and disagree everywhere else.
 *
 * Both statements then flow into the rate, the caps, the worker economics, the
 * Work Order's commercial terms and the Phase 4 payment unit. On
 * bednet-check-2-visit/20260814-2019 the first draft quoted USD 1.50-2.50 per
 * visit with a daily cap of 6 and "gross earnings per working day at the cap:
 * 6 x USD 1.50-2.50" — every money number wrong by ~6x, because a worker's six
 * same-day follow-ups are ONE payment entity.
 *
 * It survived the 5-question stress test (Resource realism: pass, with a full
 * effective-earnings walkthrough built on the wrong unit — internally
 * consistent and externally meaningless), this file's own
 * `program_parameters_coherent` (which checks min <= max and the cap-vs-reach
 * rule, but has no notion of what the rate is PER), and
 * `idea-to-pdd-eval`'s `source_conflict_honesty` at 9.5. It was caught while
 * drafting the Work Order, because pricing a contractual unit forces you to
 * name what the unit is.
 *
 * Directed rather than open-ended on purpose. `source_conflict_honesty` asks
 * for a scan for "material disagreements", which is the right general
 * instruction and is exactly what failed: an open-ended scan finds the SALIENT
 * conflict, not necessarily the load-bearing one. This pair is enumerable,
 * present in every paid-delivery PDD, and the only conflict that silently
 * multiplies every money number in three downstream documents.
 */

// The term lists and the comparison itself live in `lib/payment-grain.ts`
// because the identical invariant now gates the WORK ORDER too — catching it
// only in the PDD is how it re-entered the signed document one step
// downstream (ace#1946). One implementation, two callers.

export function checkPaymentUnitMatchesEntityGrain(raw: string): QACheckResult {
  const body = extractSection(normalizeDriveExport(raw), 'Program Parameters');
  if (body === null) return { pass: true, detail: 'no § Program Parameters — covered by program_parameters_coherent' };

  const params = parseProgramParameters(body);
  const unit = (params.get('payment_rate_unit') ?? '').trim();
  const grain = (params.get('entity_id_grain') ?? '').trim();

  // Skip silently when either operand is absent, per this file's binary-QA
  // convention — an unpaid or undecided PDD is not in scope for this check.
  if (!unit || !grain) {
    return { pass: true, detail: 'payment_rate_unit and/or entity_id_grain not declared — not applicable' };
  }

  const relation = classifyGrainRelation(unit, grain);

  // If the rate unit is ITSELF day-scoped ("per verified follow-up day"),
  // it already matches a day grain no matter what else it names.
  if (relation.kind === 'unit-day-scoped') {
    return { pass: true, detail: `payment_rate_unit is day-scoped ("${unit}"), consistent with grain "${grain}"` };
  }

  if (relation.kind === 'mismatch') {
    const { unitEvent } = relation;
    return {
      pass: false,
      detail:
        `payment_rate_unit is per-${unitEvent} ("${unit}") but entity_id_grain is day-scoped ` +
        `("${grain}"): Connect groups visits by entity_id, so several same-${unitEvent}s ` +
        `by one worker on one day collapse into ONE payment entity. The two statements agree only ` +
        `when there is exactly one ${unitEvent} per worker per day. (That entity row is not a single ` +
        `payment — Connect pays a repeated key again unless max_daily or a verification rule stops ` +
        `it, ace#2512 — so a per-day quote must also name that stop.)`,
      auto_fix_hint:
        `The payable unit is the GRAIN, not the stated unit. Either quote the rate per that grain ` +
        `(e.g. "per verified follow-up day", with the band multiplied by the expected events per ` +
        `worker-day and daily_cap_per_flw restated in those units), or narrow entity_id_grain so ` +
        `each ${unitEvent} is its own entity. Whichever you choose, re-derive payment_rate_min/max, ` +
        `daily_cap_per_flw, total_cap_per_flw and any worker-economics prose — a mismatch here ` +
        `multiplies every money number in the PDD, the Work Order and the Phase 4 payment unit ` +
        `(ace#1420).`,
    };
  }

  return {
    pass: true,
    detail: `payment_rate_unit ("${unit}") is consistent with entity_id_grain ("${grain}")`,
  };
}

export function checkProgramParametersCoherent(raw: string): QACheckResult {
  const body = extractSection(normalizeDriveExport(raw), 'Program Parameters');
  if (body === null) {
    return {
      pass: false,
      detail: 'no § Program Parameters section',
      auto_fix_hint:
        'Add a `## Program Parameters` section containing a `| Key | Value |` markdown table of the decisions a later phase must apply verbatim — at minimum `learn_passing_score` and `assessment_items` when the PDD declares a gating assessment, plus `payment_rate_min`/`payment_rate_max`, `daily_cap_per_flw`, `total_cap_per_flw` and `entity_id_grain` where the PDD decides them. Prose elsewhere in the PDD is not a handoff: a later phase has to notice it, and when it does not the value silently falls back to a skill default.',
    };
  }

  const params = parseProgramParameters(body);
  if (params.size === 0) {
    return {
      pass: false,
      detail: '§ Program Parameters has no parseable `| key | value |` rows',
      auto_fix_hint:
        'Populate the Program Parameters table with `| key | value |` rows using snake_case keys (e.g. `| learn_passing_score | 100 |`). Header and separator rows are ignored; at least one data row is required.',
    };
  }

  const problems: string[] = [];

  const pass_ = numParam(params, 'learn_passing_score');
  if (pass_ !== null && (pass_ < 0 || pass_ > 100)) {
    problems.push(
      `learn_passing_score is ${pass_}; Connect's passing score is a percentage on a 0-100 scale`,
    );
  }

  const items = numParam(params, 'assessment_items');
  if (pass_ !== null && items !== null && items > 0 && pass_ >= 0 && pass_ <= 100) {
    // Smallest k whose percentage clears the threshold.
    let k = 0;
    while (k <= items && (k * 100) / items < pass_) k++;
    if (k === items && pass_ < 100 && pass_ > 0) {
      problems.push(
        `learn_passing_score ${pass_} with ${items} items is only reachable by scoring all ${items} ` +
          `(next lowest is ${(((items - 1) * 100) / items).toFixed(1)}), so the gate is effectively 100% ` +
          `but is written as ${pass_} — every downstream document will misstate it`,
      );
    }
  }

  const rmin = numParam(params, 'payment_rate_min');
  const rmax = numParam(params, 'payment_rate_max');
  if (rmin !== null && rmax !== null && rmin > rmax) {
    problems.push(`payment_rate_min (${rmin}) exceeds payment_rate_max (${rmax})`);
  }

  const flwMin = numParam(params, 'flw_count_min');
  const totalCap = numParam(params, 'total_cap_per_flw');
  const reachMax = numParam(params, 'expected_reach_max');
  const hasRationale = (params.get('cap_rationale') ?? '').length > 0;
  if (
    flwMin !== null &&
    totalCap !== null &&
    reachMax !== null &&
    flwMin > 0 &&
    totalCap > 0 &&
    reachMax > 0 &&
    flwMin * totalCap > reachMax &&
    !hasRationale
  ) {
    problems.push(
      `total_cap_per_flw ${totalCap} across ${flwMin} FLWs permits ${flwMin * totalCap} units against an ` +
        `expected_reach_max of ${reachMax}, so the cap can never bind — add a \`cap_rationale\` row saying ` +
        `why it is deliberately non-binding, or correct the numbers`,
    );
  }

  if (problems.length > 0) {
    return {
      pass: false,
      detail: `Program Parameters incoherent: ${problems.join('; ')}`,
      auto_fix_hint:
        `Resolve each contradiction in the Program Parameters table and in the PDD prose that states the same numbers, so the two agree: ${problems.join('; ')}. ` +
        'Where the number is a program decision rather than an error, keep it and add the row the check asks for — noticing the incoherence is the requirement, not picking a particular value.',
    };
  }

  return { pass: true, detail: `${params.size} program parameters, no contradictions` };
}

/**
 * Check: a `longitudinal-visits` or `multi-stage` PDD declares the followed
 * entity's case type in § Program Parameters (`followed_entity_case_type`).
 *
 * Why (dimagi-internal/ace#2889). A paid form must record the id of the
 * person (or thing) it serves; on smallholder-seasonal/20261012-1549 the paid
 * "Harvest visit" named only the crop cycle, so no reporting layer could attach
 * the visit to the woman. A static check on the released app cannot tell a case
 * id that names the woman from one that names her crop cycle, so the case type
 * is DECLARED here and threaded to `pdd-to-deliver-app` (which records
 * `<case_type>_case_id` on every paid form) and `app-release-qa § Step 4.9`
 * (which checks it). Operator decision 2026-10-16.
 *
 * `longitudinal-visits` follows an entity by definition, so it must name a
 * case type. A `multi-stage` programme may follow none — `none (<reason>)`.
 * Other archetypes: not applicable. Defers to `program_parameters_coherent`
 * when the section is absent.
 */
export function checkFollowedEntityCaseTypeDeclared(raw: string): QACheckResult {
  const archetype = extractArchetype(raw);
  if (archetype !== 'longitudinal-visits' && archetype !== 'multi-stage') {
    return {
      pass: true,
      detail: `not applicable (archetype ${archetype ? `\`${archetype}\`` : 'not declared'})`,
    };
  }
  const body = extractSection(normalizeDriveExport(raw), 'Program Parameters');
  if (body === null) {
    return {
      pass: true,
      detail: 'not applicable (no § Program Parameters — see program_parameters_coherent)',
    };
  }
  const parsed = parseFollowedEntityCaseType(
    parseProgramParameters(body).get('followed_entity_case_type'),
  );
  const REMEDIATION =
    'Add `| followed_entity_case_type | <case_type> | <provenance> |` to § Program Parameters — the CommCare case type ' +
    'of the entity a paid visit SERVES (e.g. `participant`, `household`), as the PDD\'s § Entity Lifecycle / Deliver spec ' +
    'already names it. On a child-case design (crop cycles under a participant) name the PARENT the programme follows. ' +
    'Phase 3 records `<case_type>_case_id` on every paid form from it, and app-release-qa fails a paid form that does not ' +
    '(ace#2889).' +
    (archetype === 'multi-stage'
      ? ' A multi-stage programme whose stages follow no entity writes `none (<reason>)`.'
      : '');
  if (!parsed.declared) {
    return {
      pass: false,
      detail:
        `archetype is \`${archetype}\` but § Program Parameters declares no parseable \`followed_entity_case_type\`` +
        (parsed.problems.length ? `: ${parsed.problems.join('; ')}` : ''),
      auto_fix_hint: REMEDIATION,
    };
  }
  if (parsed.none) {
    if (archetype === 'longitudinal-visits') {
      return {
        pass: false,
        detail:
          '`followed_entity_case_type` is `none`, but a `longitudinal-visits` design follows an entity by definition',
        auto_fix_hint: REMEDIATION,
      };
    }
    return { pass: true, detail: `followed_entity_case_type: none (${parsed.reason})` };
  }
  return {
    pass: true,
    detail:
      `followed entity is \`${parsed.caseType}\` — every paid form records ` +
      `\`${followedEntityIdField(parsed.caseType!)}\``,
  };
}

/**
 * Check: a `longitudinal-visits` PDD carries a PARSEABLE
 * `entity_state_taxonomy` row in § Program Parameters.
 *
 * Why this is a Phase-1 gate (dimagi-internal/ace#1783). ace#1564 moved the
 * followed entity's state model out of § Entity Lifecycle prose and into a
 * typed § Program Parameters row, and made its absence a **HALT** in Phase 3
 * — `pdd-to-learn-app` and `pdd-to-deliver-app` both parse
 * `program_parameters.entity_state_taxonomy` with `parseStateTaxonomy` before
 * composing the Nova brief, and `declared: false` or a non-empty `problems`
 * list stops the build rather than licensing the architect to invent the
 * partner's own phase names. It did **not** add the matching Phase-1
 * requirement, so a PDD with no row passed `idea-to-pdd-qa` and only died in
 * Phase 3.
 *
 * On `bednet-check-2-visit/20260828-0629` that is exactly what happened: 9/9
 * in Phase 1, then a `[BLOCKER]` at Phase 3 Step 1 — after two clean phases,
 * at the most expensive point in the run — for a gap that is a one-line edit
 * at authoring time. This check moves the failure to where the fix is cheap.
 *
 * Two deliberate design choices:
 *
 *  1. **Archetype-conditional, matching the halt's own trigger.** The Phase-3
 *     component fires "always for `archetype: longitudinal-visits`" and only
 *     there — an `atomic-visit` PDD has no followed entity to have states, so
 *     requiring the row everywhere would be a new false gate.
 *  2. **It reuses `parseStateTaxonomy`, the SAME parser Phase 3 halts on.**
 *     Re-implementing "is it declared?" here is how the two skills disagreed
 *     in the first place. Sharing the parser makes agreement structural: any
 *     value that would HALT Phase 3 fails Phase 1, and nothing else does.
 */
export function checkEntityStateTaxonomyForLongitudinal(raw: string): QACheckResult {
  const archetype = extractArchetype(raw);
  if (archetype !== 'longitudinal-visits') {
    return {
      pass: true,
      detail: `not applicable (archetype ${archetype ? `\`${archetype}\`` : 'not declared'})`,
    };
  }

  const body = extractSection(normalizeDriveExport(raw), 'Program Parameters');
  if (body === null) {
    // A missing section is `program_parameters_coherent`'s failure to report;
    // two checks failing on one cause reads as two defects.
    return {
      pass: true,
      detail: 'not applicable (no § Program Parameters — see program_parameters_coherent)',
    };
  }

  const params = parseProgramParameters(body);
  const parsed = parseStateTaxonomy(params.get('entity_state_taxonomy'));

  const REMEDIATION =
    'Add an `| entity_state_taxonomy | ... |` row to § Program Parameters using the one-line grammar ' +
    '`<value>=<label> (steps <a>-<b>); <value>=<label> ... [source: <doc>]` — e.g. ' +
    '`| entity_state_taxonomy | 1=Planning (steps 1-14); 2=Delivery (steps 15-22); 3=Transition (steps 23-24) [source: FCAP Structure guide.pdf] |`. ' +
    'The `(steps ...)` clause is optional per state and the trailing `[source: ...]` is optional for the taxonomy; ' +
    "name a source document when the states come from one in the run's `inputs/`, and the build will brief from THAT file. " +
    'Take the values, labels and partition from what the PDD already says in § Entity Lifecycle — this is a transcription, not a new decision. ' +
    'If the followed entity genuinely has NO states (every visit is the same activity and nothing progresses), write ' +
    '`| entity_state_taxonomy | stateless [source: <doc>] |` instead — `none` / `n/a` read as an unfilled row (ace#2774). ' +
    'Prose is not a handoff: Phase 3 reads only this row (`parseStateTaxonomy`), so without it `pdd-to-learn-app` and ' +
    "`pdd-to-deliver-app` both HALT rather than invent the partner's own phase names (ace#1564, ace#1783).";

  if (!parsed.declared) {
    return {
      pass: false,
      detail:
        'archetype is `longitudinal-visits` but § Program Parameters declares no parseable ' +
        '`entity_state_taxonomy`; Phase 3 HALTs on exactly this (`declared: false`)',
      auto_fix_hint: REMEDIATION,
    };
  }

  if (parsed.problems.length > 0) {
    return {
      pass: false,
      detail:
        `archetype is \`longitudinal-visits\` and entity_state_taxonomy is malformed: ` +
        `${parsed.problems.join('; ')} — Phase 3 HALTs on a non-empty \`problems\` list just as ` +
        'it does on an absent row',
      auto_fix_hint: REMEDIATION,
    };
  }

  if (parsed.stateless) {
    // ace#2774: an explicit `stateless [source: ...]` is a positive declaration
    // that the repeated-visit entity has no state model. It passes; Phase 3
    // builds no state field. `none` / `n/a` stay absent and still fail above.
    return {
      pass: true,
      detail:
        'entity_state_taxonomy declares the followed entity `stateless` (zero states' +
        (parsed.source ? `, source: ${parsed.source}` : '') +
        ') — Phase 3 builds no state field',
    };
  }

  return {
    pass: true,
    detail: `entity_state_taxonomy declares ${parsed.states.length} state(s), parses clean`,
  };
}

/**
 * Every parameter Phase 3 (app build) and Phase 4 (opportunity creation) needs
 * must be DECIDED in the PDD, not discovered at setup time.
 *
 * ## Why this is mandatory rather than best-effort
 *
 * Operator decision 2026-09-09: PDD review must verify these, propose values
 * when the human does not supply them, and not proceed until they are settled.
 *
 * `program_parameters_coherent` (the sibling check) validates the numbers that
 * ARE present — min ≤ max, a reachable passing score, cap vs reach. It cannot
 * fail a PDD for staying silent, and its own fix hint says these keys are
 * wanted only "where the PDD decides them". So a PDD could pass every gate
 * with no payment rate, no caps, no dates and no verification flags, leaving
 * `connect-opp-setup` to invent them mid-run from prose — or to fall back to a
 * skill default nobody chose.
 *
 * ## The org_amount gap this closes
 *
 * `connect_create_payment_unit` takes BOTH `amount` (FLW pay per unit) and
 * `org_amount` (LLO pay per unit), and `org_amount` is **required for managed
 * opportunities** — the API rejects the create without it. The PDD vocabulary
 * had a key for the FLW side (`payment_rate_min`/`max`) and none at all for
 * the LLO side, so the number that reaches Connect for half the payment model
 * was never a decision anyone recorded. `llo_payment_per_visit` fixes that.
 *
 * ## Mapping to the atoms
 *
 * | PDD key | Connect field |
 * |---|---|
 * | `payment_rate_min` / `payment_rate_max` (or `flw_payment_per_visit`) | `amount` |
 * | `llo_payment_per_visit` | `org_amount` |
 * | `daily_cap_per_flw` | `max_daily` |
 * | `total_cap_per_flw` | `max_total` |
 * | `campaign_target_visits` | campaign sizing / `number_of_users` derivation |
 * | `total_budget_usd` | `total_budget` |
 * | `opportunity_start_date` / `opportunity_end_date` | `start_date` / `end_date` |
 * | `verification_flags` | `connect_set_verification_flags` |
 *
 * A value may legitimately be a proposal rather than a settled figure — that
 * is what auto mode produces. `[PROPOSED]`/`[TBD]` markers are ACCEPTED here
 * on purpose: this check enforces that the parameter was CONSIDERED and
 * written down where Phase 4 will look, not that a human has signed it off.
 * Sign-off is tracked in `decisions.yaml` via `evidence_basis` and surfaced by
 * the phase summary.
 */
export function checkLaunchParametersPresent(raw: string): QACheckResult {
  const body = extractSection(normalizeDriveExport(raw), 'Program Parameters');
  if (body === null) {
    return {
      pass: false,
      detail: 'no § Program Parameters section — launch parameters cannot be declared',
      auto_fix_hint:
        'Add a `## Program Parameters` section with a `| Key | Value |` table (see program_parameters_coherent).',
    };
  }

  const params = parseProgramParameters(body);

  // Each entry: the canonical key, any accepted aliases, and what it feeds.
  const required: Array<{ keys: string[]; feeds: string }> = [
    { keys: ['payment_rate_min', 'flw_payment_per_visit'], feeds: 'payment unit `amount` (FLW pay per visit)' },
    { keys: ['llo_payment_per_visit', 'org_payment_per_visit'], feeds: 'payment unit `org_amount` (LLO pay per visit — REQUIRED for managed opps)' },
    { keys: ['daily_cap_per_flw'], feeds: 'payment unit `max_daily` (daily target)' },
    { keys: ['total_cap_per_flw'], feeds: 'payment unit `max_total` (per-FLW campaign cap)' },
    { keys: ['campaign_target_visits', 'expected_reach_max'], feeds: 'campaign target / opportunity sizing' },
    // `total_budget_usd` is the legacy spelling and is currency-misleading on a
    // non-USD programme; `total_budget` is the correct key. Both accepted.
    { keys: ['total_budget', 'total_budget_usd'], feeds: 'opportunity `total_budget`' },
    { keys: ['opportunity_start_date'], feeds: 'opportunity `start_date`' },
    { keys: ['opportunity_end_date'], feeds: 'opportunity `end_date`' },
    { keys: ['verification_flags'], feeds: '`connect_set_verification_flags`' },
    // The three program-shell fields below are IMMUTABLE once
    // `connect_create_program` has run (`connect_update_program` accepts only
    // name/description/budget/start_date/end_date), so they are settled at
    // design time or not at all. Measured on `ai-demo-space` 2026-09-16, with
    // none of them declared: seven of eleven live turmeric programs carry
    // delivery type "Interview" for a market survey, and `country: IND` with
    // `currency: USD`.
    {
      keys: ['connect_delivery_type', 'delivery_type'],
      feeds: 'program `delivery_type` — a slug from `connect_list_delivery_types`',
    },
    {
      keys: ['opportunity_country', 'country'],
      feeds: 'program `country`',
    },
    {
      keys: ['opportunity_currency', 'currency', 'payment_rate_currency'],
      feeds: 'program `currency` — must be the LOCAL currency of `opportunity_country`',
    },
  ];

  const missing = required.filter(
    (r) => !r.keys.some((k) => (params.get(k) ?? '').trim().length > 0),
  );

  if (missing.length > 0) {
    return {
      pass: false,
      detail:
        `§ Program Parameters is missing ${missing.length} launch parameter(s): ` +
        missing.map((m) => `${m.keys[0]} (-> ${m.feeds})`).join('; '),
      auto_fix_hint:
        'Add a row per missing key to the § Program Parameters table. These are not optional: Phase 3 builds ' +
        'the apps from them and Phase 4 passes them straight to `connect_create_opportunity` / ' +
        '`connect_create_payment_unit` / `connect_set_verification_flags`, so a missing value is either ' +
        'invented mid-run or silently defaulted. If a figure is not settled, WRITE THE PROPOSAL — ' +
        '`| llo_payment_per_visit | 150 [PROPOSED] |` is a valid row and is what auto mode should emit, with a ' +
        'matching decisions.yaml row carrying `evidence_basis: inferred`. Leaving the row out is the only ' +
        'wrong answer. If the design names no country, write `opportunity_country | NGA` and ' +
        '`opportunity_currency | NGN` (the owner default, `resolveProgramLocale` in lib/program-locale.ts, ' +
        'ace#3618) with a `recommended-confirmation` decision row — never a placeholder country. ' +
        'Accepted aliases: ' +
        missing.map((m) => m.keys.join(' | ')).join(' ;; '),
    };
  }

  // Declared is not the same as coherent. A PDD may name both a country and a
  // currency and still pair India with USD — which is the live defect, not a
  // hypothetical one. The pair is unfixable after `connect_create_program`, so
  // catching it here is the only cheap opportunity.
  // A marker may carry a note — `USA [PROPOSED — placeholder; …]` — and is
  // still a marker: strip the whole bracket, not just the bare token, or the
  // note is read as part of the value (ace#2775). `\b` keeps a non-marker
  // bracket such as `[see appendix]` or `[PROPOSEDX]` in place.
  const MARKER = /\[(?:PROPOSED|TBD)\b[^\]]*\]/gi;
  const readParam = (keys: string[]): string | null => {
    for (const k of keys) {
      const v = (params.get(k) ?? '').trim();
      if (v.length > 0) return v.replace(MARKER, '').trim();
    }
    return null;
  };

  // A country cell that is a placeholder for "no country" is not a country
  // (ace#3618): the owner default is Nigeria, and the PDD must SAY so, because
  // every later phase reads this table and the program's country is
  // create-time only. bednet-check-2-visit/20261202-1251 carried a USA/USD
  // placeholder into Connect.
  const rawParam = (keys: string[]): string | null => {
    for (const k of keys) {
      const v = (params.get(k) ?? '').trim();
      if (v.length > 0) return v;
    }
    return null;
  };
  const resolved = resolveProgramLocale({
    country: rawParam(['opportunity_country', 'country']),
    currency: rawParam(['opportunity_currency', 'currency', 'payment_rate_currency']),
  });
  if (resolved.source === 'default') {
    return {
      pass: false,
      detail:
        '§ Program Parameters `opportunity_country` is a placeholder — the design names no country, ' +
        'so the owner default applies and the table must carry it.',
      auto_fix_hint:
        'Write `| opportunity_country | NGA |` and `| opportunity_currency | NGN |` (owner default ' +
        '2026-12-02, `resolveProgramLocale` in lib/program-locale.ts, ace#3618), re-denominate every ' +
        'payment figure in NGN, and add the decisions.yaml row `countryDefaultDecisionRow` builds: ' +
        `\`review_ask: recommended-confirmation\`, confirm_reason "${COUNTRY_DEFAULT_CONFIRM_REASON}". ` +
        'Never a placeholder country, and never `required-before` — it would block the award. ' +
        'Default only the country and currency; infer nothing else about Nigeria.',
    };
  }

  const locale = checkProgramLocale({
    country: readParam(['opportunity_country', 'country']),
    currency: readParam(['opportunity_currency', 'currency', 'payment_rate_currency']),
  });

  if (!locale.ok) {
    return {
      pass: false,
      detail: `§ Program Parameters country/currency incoherent — ${locale.detail}`,
      auto_fix_hint:
        'An opportunity pays in the local currency of its country. Set `opportunity_currency` to ' +
        (locale.expected
          ? `\`${locale.expected}\` (the currency of ${locale.country}), or correct \`opportunity_country\` if the geography is what is wrong. `
          : 'the local currency once `opportunity_country` names a country ACE recognises. ') +
        'Do NOT resolve this by defaulting to USD. Note `connect_update_program` cannot change ' +
        'country or currency after create, so a wrong pair here can only be undone by creating a ' +
        'replacement program.',
    };
  }

  const proposed = required
    .map((r) => r.keys.find((k) => (params.get(k) ?? '').trim().length > 0)!)
    .filter((k) => /\[(?:PROPOSED|TBD)\b[^\]]*\]/i.test(params.get(k) ?? ''));

  return {
    pass: true,
    detail:
      `all ${required.length} launch parameters declared; ` +
      `locale coherent (${locale.country}/${locale.expected})` +
      (proposed.length > 0
        ? ` (${proposed.length} still marked proposed/TBD: ${proposed.join(', ')} — needs LLO or operator sign-off before Phase 4)`
        : ''),
  };
}

/**
 * Every § Program Parameters row says where its value came from (ace#2364).
 *
 * Downstream phases read the table, not the prose, so a value ACE derived
 * reached them stated exactly like one an author wrote. On
 * poverty-graduation/20260908-0510 `assessment_items: 30` /
 * `pre_assessment_items: 20` appeared in no input (the author: "My Learn annex
 * has two parameters, languages and the pass mark. No item counts."), ACE's
 * email then called them "your Annex's 30 and 20", and no decision row ever
 * recorded where the numbers came from, so the author could not find it.
 *
 * Rules (binary, conservative):
 *  1. The table has a `Provenance` column, and every row's cell is one of
 *     `read: <ref>`, `derived: <ref>[, <ref>…]`, `borrowed: <source>`, each
 *     with a non-empty reference.
 *  2. Every identifier a `derived:` cell names resolves: to a `decisions.yaml`
 *     row id (the choice a reviewer can challenge), or to another key of the
 *     same table (a purely mechanical derivation, which needs no row of its
 *     own). An unresolvable name is exactly the poverty-graduation hole: a
 *     marker pointing at a decision that was never written.
 *  3. When a `derived:` cell names a non-table identifier and `decisions.yaml`
 *     was NOT supplied, the check fails as a QA-invocation gap. A gate that
 *     skips on missing input reports "fine" for a run nobody checked.
 *
 * No § Program Parameters → pass here; `program_parameters_coherent` owns it.
 */
const PROVENANCE_RE = /^(read|derived|borrowed)\s*:\s*(\S.*)$/i;
const IDENT_RE = /[a-z0-9]+(?:[-_][a-z0-9]+)+/g;

function decisionIds(decisionsYaml: string): Set<string> {
  const ids = new Set<string>();
  for (const m of decisionsYaml.matchAll(/^\s*-?\s*id:\s*['"]?([A-Za-z0-9_.-]+)['"]?\s*$/gm)) ids.add(m[1]);
  return ids;
}

export function checkProgramParametersProvenance(raw: string, ctx?: QACheckContext): QACheckResult {
  const body = extractSection(normalizeDriveExport(raw), 'Program Parameters');
  if (body === null) return { pass: true, detail: 'no § Program Parameters — covered by program_parameters_coherent' };

  const rows = body
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.startsWith('|') && !/^\|[\s:|-]+\|?$/.test(l))
    .map((l) => l.split('|').slice(1, -1).map((c) => c.replace(/`/g, '').trim()));
  const header = rows.find((c) => /^key$/i.test(c[0] ?? ''));
  const col = header ? header.findIndex((c) => /^provenance$/i.test(c)) : -1;
  const hint =
    'Give § Program Parameters a third `Provenance` column (`| Key | Value | Provenance |`) and fill it on EVERY row ' +
    'with `read: <author document § ref>`, `derived: <decisions.yaml row id>` (or, for a purely mechanical value, ' +
    'the table keys it is computed from) or `borrowed: <source about a different programme>`. A value ACE chose ' +
    'needs a decisions.yaml row recording the choice: write the row, then name it. See templates/pdd-template.md ' +
    '§ Program Parameters (ace#2364).';
  if (col < 0) {
    return { pass: false, detail: '§ Program Parameters has no Provenance column', auto_fix_hint: hint };
  }

  const dataRows = rows.filter((c) => c !== header && /^[a-z][a-z0-9_]*$/.test(c[0] ?? ''));
  const keys = new Set(dataRows.map((c) => c[0]));
  const ids = typeof ctx?.decisionsYaml === 'string' ? decisionIds(ctx.decisionsYaml) : null;
  const problems: string[] = [];
  let needsDecisions = false;
  for (const c of dataRows) {
    const key = c[0];
    const cell = (c[col] ?? '').trim();
    const m = cell.match(PROVENANCE_RE);
    if (!m) {
      problems.push(`${key}: provenance ${cell ? `"${cell}" is not read:/derived:/borrowed:` : 'is empty'}`);
      continue;
    }
    if (m[1].toLowerCase() !== 'derived') continue;
    const refs = [...m[2].toLowerCase().matchAll(IDENT_RE)].map((x) => x[0]);
    if (refs.length === 0) {
      problems.push(`${key}: derived: names no decision row or table key`);
      continue;
    }
    for (const ref of refs) {
      if (keys.has(ref)) continue;
      if (ids === null) needsDecisions = true;
      else if (!ids.has(ref)) problems.push(`${key}: derived: "${ref}" is not a decisions.yaml row id or a table key`);
    }
  }
  if (problems.length > 0) {
    return { pass: false, detail: problems.join('; '), auto_fix_hint: hint };
  }
  if (needsDecisions) {
    return {
      pass: false,
      detail: 'a derived: provenance names a decision row, but decisions.yaml was not supplied, so it could not be resolved',
      auto_fix_hint:
        'do NOT regenerate the PDD for this failure; it is a QA-invocation gap. Re-run the QA with ' +
        "`--decisions <local copy of the run's decisions.yaml>`.",
    };
  }
  return { pass: true, detail: `${dataRows.length} rows carry provenance` };
}

/** A key cell, as `parseProgramParameters` accepts it (also skips header cells like `Key`/`Value`). */
const PARAM_KEY_RE = /^[a-z][a-z0-9_]*$/;

/**
 * Parse the FIRST table in `lines` as written by Drive's `text/plain` export of
 * a native Google Doc (ace#3337, ace#3441). That export has no pipes. Observed
 * on kaduna-graduation/20261110-2209 (fixture
 * `test/fixtures/program-parameters-plain/`): every cell is its own line, every
 * cell after the table's very first is prefixed with a tab, and the table ends
 * at the first line that is not:
 *
 *     Key
 *     <TAB>Value
 *     <TAB>Provenance
 *     <TAB>worker_roles
 *     <TAB>mentor, enumerator
 *     <TAB>read: v0.3 design § 1
 *
 * The row width is read off the header (`Key` plus the non-key-shaped cells
 * after it). A one-line tab-separated row form (`worker_roles<TAB>mentor,
 * enumerator<TAB>…`) is accepted too. Rows whose first cell is not key-shaped
 * are skipped, as in the pipe parser.
 */
function parsePlainTextParameterTable(lines: string[]): Map<string, string> {
  const out = new Map<string, string>();
  const clean = (c: string) => c.replace(/`/g, '').trim();
  let i = 0;
  while (i < lines.length && lines[i].trim() === '') i++;
  if (i >= lines.length) return out;

  // One-line rows: `Key<TAB>Value<TAB>Provenance`, then one row per line.
  if (lines[i].replace(/^\t+/, '').includes('\t')) {
    for (; i < lines.length; i++) {
      const cells = lines[i].replace(/^\t+/, '').split('\t').map(clean);
      if (cells.length < 2) break;
      if (PARAM_KEY_RE.test(cells[0])) out.set(cells[0], cells[1]);
    }
    return out;
  }

  // One cell per line: the first cell bare, every later cell tab-prefixed.
  const cells = [clean(lines[i])];
  for (i++; i < lines.length && lines[i].startsWith('\t'); i++) cells.push(clean(lines[i]));
  let width = 1;
  while (width < cells.length && !PARAM_KEY_RE.test(cells[width])) width++;
  if (PARAM_KEY_RE.test(cells[0]) || width < 2) return out; // no header row: the width is unknowable
  for (let r = width; r + 1 < cells.length; r += width) {
    if (PARAM_KEY_RE.test(cells[r])) out.set(cells[r], cells[r + 1]);
  }
  return out;
}

/**
 * The PDD's § Program Parameters, from either Drive export of the PDD:
 * `text/markdown` (a `## Program Parameters` heading over a pipe table) or the
 * default `text/plain` (a bare `Program Parameters` line over a one-cell-per-
 * line table, ace#3337). `section_found` says whether the heading exists at
 * all, so a caller can tell "the PDD declares no parameters" from "the section
 * is there and nothing in it parsed". The second is a reader failure; reading
 * it as an empty table is how the Phase 4 role guard passed vacuously.
 */
export function readProgramParameters(raw: string): { section_found: boolean; params: Map<string, string> } {
  const text = normalizeDriveExport(raw).replace(/\r\n?/g, '\n');
  const body = extractSection(text, 'Program Parameters');
  if (body !== null) {
    const params = parseProgramParameters(body);
    return { section_found: true, params: params.size > 0 ? params : parsePlainTextParameterTable(body.split('\n')) };
  }
  const heading = new RegExp(`^${HEADING_PREFIX}Program Parameters\\s*$`, 'i');
  const lines = text.split('\n');
  const at = lines.findIndex((l) => heading.test(l.trim()));
  if (at < 0) return { section_found: false, params: new Map() };
  return { section_found: true, params: parsePlainTextParameterTable(lines.slice(at + 1)) };
}

/**
 * The PDD's § Program Parameters as a key → value map (empty when the section
 * is absent). Reads either Drive export (`readProgramParameters`). Exported for
 * `scripts/platform-constraints.ts`, which turns the same findings into
 * decision rows, and for `scripts/worker-roles.ts`.
 */
export function programParametersFromPdd(raw: string): Map<string, string> {
  return readProgramParameters(raw).params;
}

/**
 * Check: the PDD does not contradict how Connect BEHAVES
 * (config/platform-constraints.yaml, lib/platform-constraints.ts).
 *
 * ace#3036: kaduna-graduation/20261015-1411's PDD role-gated its Learn modules
 * and parked "does Connect count every module?" (its Flag F3) for a device
 * walk. Connect's source answered it — completion is completed / ALL modules,
 * and only 100% completes — but the walk came three phases later. Every rule is
 * a cited source fact, evaluated over the parsed parameter table in well under
 * a millisecond, so it runs here, before `idea-to-pdd-eval`.
 *
 * Binary like every QA check: a `blocker` finding fails it; `warn` findings
 * pass and are listed in `detail`. Either way each finding becomes a
 * `kind: platform-behaviour` decision row (`scripts/platform-constraints.ts
 * --rows`) carrying the rule's remedy options.
 */
export function checkPlatformConstraints(raw: string): QACheckResult {
  const params = programParametersFromPdd(raw);
  if (params.size === 0) return { pass: true, detail: 'no § Program Parameters — covered by program_parameters_coherent' };
  const findings = evaluatePlatformConstraints(params, extractArchetype(raw));
  const blockers = findings.filter((f) => f.severity === 'blocker');
  const warns = findings.filter((f) => f.severity === 'warn');
  const rowsHint =
    'Turn every finding into its decision row with `scripts/platform-constraints.ts --pdd <file> --rows` and ' +
    'append them via `decisions_append_rows` (ids `platform-<rule>`; each is `kind: platform-behaviour`, ' +
    '`resolved_by: source` with the Connect citation, options = the remedy options).';
  if (blockers.length > 0) {
    return {
      pass: false,
      detail:
        `${blockers.length} Connect platform constraint(s) contradicted: ` +
        blockers.map(describeFinding).join(' | ') +
        (warns.length ? ` (+${warns.length} warn: ${warns.map((w) => w.rule.id).join(', ')})` : ''),
      auto_fix_hint:
        blockers.map((b) => `${b.rule.id}: ${b.rule.remedy.trim()}`).join(' ;; ') +
        ' ;; Pick the remedy in § Program Parameters (do not leave the contradiction for a device walk — the ' +
        'behaviour is already read from Connect source) and record the choice. ' + rowsHint,
    };
  }
  return {
    pass: true,
    detail:
      findings.length === 0
        ? 'no Connect platform constraint contradicted'
        : `no blocker; ${warns.length} platform behaviour(s) to confirm: ${warns.map(describeFinding).join(' | ')} — ${rowsHint}`,
  };
}

export const CHECKS: QACheck[] = [
  {
    id: 'launch_parameters_present',
    type: 'static',
    description:
      'Every Phase 3 / Phase 4 launch parameter is declared in § Program Parameters',
    run: checkLaunchParametersPresent,
  },
  {
    id: 'platform_constraints',
    type: 'static',
    description:
      'The PDD does not contradict a cited Connect platform behaviour (config/platform-constraints.yaml)',
    run: checkPlatformConstraints,
  },
  {
    id: 'pdd_is_native_google_doc',
    type: 'static',
    description: 'PDD artifact is a native Google Doc (reviewers can comment on it)',
    run: (_pdd: string, ctx?: QACheckContext) => checkPddIsNativeGoogleDoc(ctx),
  },
  {
    id: 'pdd_description_plain_language',
    type: 'static',
    description:
      'products.pdd.description (the run-summary page opening paragraph) carries no field names, code values, expressions or run ids',
    run: (_pdd: string, ctx?: QACheckContext) => checkPddDescriptionPlainLanguage(ctx),
  },
  {
    id: 'all_required_sections_present',
    type: 'static',
    description: '11 required PDD sections all present',
    run: checkAllRequiredSectionsPresent,
  },
  {
    id: 'archetype_declared_and_valid',
    type: 'static',
    description: 'Archetype declared in frontmatter or body; value in valid enum',
    run: checkArchetypeDeclared,
  },
  {
    id: 'stress_test_appendix_present',
    type: 'static',
    description: 'PDD has a § Stress Test Results appendix',
    run: checkStressTestAppendixPresent,
  },
  {
    id: 'success_metrics_table_populated',
    type: 'static',
    description: 'Success Metrics section contains a populated markdown table',
    run: checkSuccessMetricsTablePopulated,
  },
  {
    id: 'evidence_model_layered',
    type: 'static',
    description: 'Evidence Model section references all three layers (A, B, C)',
    run: checkEvidenceModelLayered,
  },
  {
    id: 'program_parameters_coherent',
    type: 'static',
    description:
      'Program Parameters table present and its numbers do not contradict each other',
    run: checkProgramParametersCoherent,
  },
  {
    id: 'program_parameters_provenance',
    type: 'static',
    description:
      'Every § Program Parameters row carries read:/derived:/borrowed: provenance, and each derived: names an existing decisions.yaml row (or table key)',
    run: (pdd: string, ctx?: QACheckContext) => checkProgramParametersProvenance(pdd, ctx),
  },
  {
    id: 'payment_unit_matches_entity_grain',
    type: 'static',
    description:
      'Declared payment unit is not finer than the entity_id grain that actually resolves payable units',
    run: checkPaymentUnitMatchesEntityGrain,
  },
  {
    id: 'entity_state_taxonomy_declared_for_longitudinal',
    type: 'static',
    description:
      'A longitudinal-visits PDD carries a parseable entity_state_taxonomy row in § Program Parameters — the row Phase 3 HALTs on',
    run: checkEntityStateTaxonomyForLongitudinal,
  },
  {
    id: 'followed_entity_case_type_declared',
    type: 'static',
    description:
      'A longitudinal-visits / multi-stage PDD declares followed_entity_case_type in § Program Parameters — the case type whose id every paid form records',
    run: checkFollowedEntityCaseTypeDeclared,
  },
  {
    id: 'reviewer_comment_table_if_referenced',
    type: 'static',
    description:
      'If reviewer comments are referenced (markers or section header), the disposition table is populated',
    run: checkReviewerCommentTableIfReferenced,
  },
  {
    id: 'us_spelling',
    type: 'static',
    description:
      'PDD prose uses US spelling (program, enrollment, organization) — app labels and training quote it verbatim',
    run: checkUsSpelling,
  },
];

/**
 * `us_spelling` — the PDD is written in US English (`skills/_terminology.md`
 * § US spelling, always; owner decision 2026-10-20, ace#3232). The PDD is
 * upstream of every app label, lesson title and training artifact, and those
 * quote it verbatim, so a UK spelling here ships to workers: connect-fi/
 * 20261018-1440 carried `programme` x12 / `enrolment` x34 into "Enrol adults"
 * and "Adult Enrolment" on-device. Identifiers (code spans, snake_case, slugs)
 * are skipped — `lib/us-spelling.ts`. A lower-case UK spelling fails; a
 * capitalized one may be an organization's registered name and is listed only.
 */
export function checkUsSpelling(raw: string): QACheckResult {
  const findings = findUkSpellings(normalizeDriveExport(raw));
  const hard = findings.filter((f) => !f.capitalized);
  const soft = findings.filter((f) => f.capitalized);
  const softNote =
    soft.length > 0
      ? ` Capitalized (rewrite unless a proper name, e.g. an organization's registered name): ${describeUkSpellings(soft)}.`
      : '';
  if (hard.length === 0) {
    return {
      pass: true,
      detail: soft.length === 0 ? 'no UK spellings' : `no lower-case UK spellings.${softNote}`,
    };
  }
  return {
    pass: false,
    detail: `UK spellings in PDD prose: ${describeUkSpellings(hard)}.${softNote}`,
    auto_fix_hint:
      'rewrite each to US spelling (program, enrollment, enroll, organization, behavior, center, …) per ' +
      'skills/_terminology.md § US spelling, always — capitalized headings and labels too. ' +
      "Do NOT touch identifiers (code spans, snake_case case properties, slugs) or an organization's registered name.",
  };
}
