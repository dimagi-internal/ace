/**
 * Unit tests for static QA checks in skills/pdd-to-work-order-qa/checks.ts.
 *
 * Each check is a pure function. Tests use the fixture files under
 * test/skills/pdd-to-work-order-qa/fixtures/ for realistic full-document
 * coverage, plus small inline strings to exercise individual branches.
 */

import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import {
  checkAllRequiredSectionsPresent,
  checkRequiredWoDecisionsPresent,
  checkPeriodOfPerformanceComplete,
  checkPaymentScheduleSumsTo100,
  checkTotalNtePresent,
  checkSignatureBlocksPresent,
  checkArchetypeAppropriateScope,
  checkNoScaffoldingMarkers,
  checkDatesInsidePeriodOfPerformance,
  checkCrossReferencesResolve,
  checkNoRendererInstructions,
  checkPaymentUnitMatchesEntityGrain,
  checkAdvanceContingentWhenCapUnresolved,
  checkPaymentModelsReconciled,
  checkDeclaredCapReachesContract,
  checkAcceptanceDefined,
  checkRenderedFromTemplate,
  checkCommercialTermsMatchSolicitation,
  resolveWorkOrderCurrency,
  normalizeDriveExport,
  CHECKS,
  checkAnnexuresExcludeInternalDocuments,
  checkNoDenyListedParty,
  checkApprovalsStayGeneric,
} from '../../../skills/pdd-to-work-order-qa/checks';

const __dirname = dirname(fileURLToPath(import.meta.url));
const FIXTURES = join(__dirname, 'fixtures');

const GOOD_WO = readFileSync(join(FIXTURES, 'good-work-order.md'), 'utf8');
const MISSING_SECTIONS_WO = readFileSync(join(FIXTURES, 'missing-sections.md'), 'utf8');
const BAD_PAYMENT_WO = readFileSync(join(FIXTURES, 'bad-payment-schedule.md'), 'utf8');
const GOOD_DECISIONS = readFileSync(join(FIXTURES, 'good-decisions.yaml'), 'utf8');
const MISSING_WO_DECISIONS = readFileSync(join(FIXTURES, 'missing-wo-decisions.yaml'), 'utf8');

// Real gdoc-as-plain-text exports — what Drive returns at runtime for the
// work-order doc and decisions.yaml after the skill renders them.
// Captured 2026-05-21 from malaria-itn-app/20260521-1025. Lines use \r\n
// endings; headings have no `##` prefix; tables use tab separators.
const GDOC_WO = readFileSync(join(FIXTURES, 'gdoc-work-order.txt'), 'utf8');

// The SAME work order as a `text/markdown` gdoc export — Drive's markdown
// exporter escapes markdown-significant punctuation and renders tables as
// pipe tables. Captured 2026-08-23 from the live artifact
// `1_Dzp2ND_qDI2m9hMr_q2qf2VIIUsbR11ElM4cNRHQww` (revision 11) named in
// dimagi-internal/ace#1609 — real ground truth, not a hand-written
// approximation of Drive's escaping rules.
const GDOC_WO_MARKDOWN = readFileSync(join(FIXTURES, 'gdoc-work-order-markdown.txt'), 'utf8');

// The SAME document again, via the `text/plain` export the skill mandates —
// the paired half of the fixture above. Both were captured from revision 11
// in the same breath, so any check that disagrees between the two is
// disagreeing about the EXPORT, never about the content.
const GDOC_WO_PLAIN = readFileSync(join(FIXTURES, 'gdoc-work-order-plain.txt'), 'utf8');
const GDOC_DECISIONS = readFileSync(join(FIXTURES, 'gdoc-decisions.txt'), 'utf8');

describe('checkAllRequiredSectionsPresent', () => {
  test('passes for the good fixture (all 11 sections)', () => {
    const r = checkAllRequiredSectionsPresent(GOOD_WO);
    expect(r.pass).toBe(true);
  });

  test('fails for missing-sections fixture (payment terms removed)', () => {
    const r = checkAllRequiredSectionsPresent(MISSING_SECTIONS_WO);
    expect(r.pass).toBe(false);
    expect(r.detail).toMatch(/Payment Terms|Total Not-to-Exceed|Payment Schedule/i);
    expect(r.auto_fix_hint).toBeTruthy();
  });
});

describe('checkRequiredWoDecisionsPresent', () => {
  test('passes for good-decisions.yaml (all four wo-* rows)', () => {
    const r = checkRequiredWoDecisionsPresent(GOOD_DECISIONS);
    expect(r.pass).toBe(true);
  });

  test('fails when wo-total-not-to-exceed-usd and wo-payment-schedule-split missing', () => {
    const r = checkRequiredWoDecisionsPresent(MISSING_WO_DECISIONS);
    expect(r.pass).toBe(false);
    expect(r.detail).toContain('wo-total-not-to-exceed-usd');
    expect(r.detail).toContain('wo-payment-schedule-split');
    expect(r.auto_fix_hint).toBeTruthy();
  });
});

describe('checkPeriodOfPerformanceComplete', () => {
  test('passes for explicit "2026-05-22 to 2026-07-31"', () => {
    const r = checkPeriodOfPerformanceComplete(GOOD_WO);
    expect(r.pass).toBe(true);
  });

  test('passes for [TBD] placeholder', () => {
    const wo = GOOD_WO.replace('2026-05-22 to 2026-07-31', '[TBD]');
    expect(checkPeriodOfPerformanceComplete(wo).pass).toBe(true);
  });

  test('fails when scaffolding marker remains', () => {
    const wo = GOOD_WO.replace('2026-05-22 to 2026-07-31', '{{wo_period_of_performance}}');
    const r = checkPeriodOfPerformanceComplete(wo);
    expect(r.pass).toBe(false);
    expect(r.auto_fix_hint).toBeTruthy();
  });

  test('fails when only one date is present', () => {
    const wo = GOOD_WO.replace('2026-05-22 to 2026-07-31', '2026-05-22');
    const r = checkPeriodOfPerformanceComplete(wo);
    expect(r.pass).toBe(false);
  });
});

describe('checkPaymentScheduleSumsTo100', () => {
  test('passes when 40% + 60% sum to 100', () => {
    const r = checkPaymentScheduleSumsTo100(GOOD_WO);
    expect(r.pass).toBe(true);
  });

  test('fails when 40% + 50% sum to 90', () => {
    const r = checkPaymentScheduleSumsTo100(BAD_PAYMENT_WO);
    expect(r.pass).toBe(false);
    expect(r.detail).toContain('90');
    expect(r.auto_fix_hint).toBeTruthy();
  });

  test('fails when payment schedule section is missing', () => {
    const r = checkPaymentScheduleSumsTo100(MISSING_SECTIONS_WO);
    expect(r.pass).toBe(false);
  });

  // ace#2270: a percentage that is not a milestone share must not be summed as
  // one. Both controls below carry a CORRECT 40/60 split; only the surrounding
  // prose differs. Measured on bednet-check-2-visit/20260908-1544, where the
  // first shape produced "milestones sum to 200%" and an auto_fix_hint pointing
  // at the two percentages that were already right.
  const SCHEDULE_40_60 = (trigger: string, closing: string) => `
## 6. Payment Terms

### 6.2 Payment Schedule

| # | Milestone | % of Cap | Amount (USD) | Trigger / Deliverable | Expected Timing |
|---|---|---|---|---|---|
| 1 | Mobilization advance | 40% | [Amount derived from the agreed cap] | ${trigger} | Within 15 days |
| 2 | Final reconciliation | 60% | [Amount derived from the agreed cap] | Acceptance of the report. | Within 30 days |

${closing}

## 7. Roles and Responsibilities
`;

  test('ignores a percentage inside a Trigger cell (ace#2270)', () => {
    const r = checkPaymentScheduleSumsTo100(
      SCHEDULE_40_60(
        'Contract execution, and confirmation that every field worker has completed the Connect Learn app at 100%.',
        'The payable unit is a verified follow-up day.',
      ),
    );
    expect(r.pass).toBe(true);
    expect(r.detail).toContain('100%');
  });

  test('ignores a quality threshold in § 6.2 closing prose (ace#2270)', () => {
    const r = checkPaymentScheduleSumsTo100(
      SCHEDULE_40_60(
        'Contract execution.',
        'A field worker below 80% back-check agreement is coached before further units accrue.',
      ),
    );
    expect(r.pass).toBe(true);
  });

  test('still catches a genuinely wrong split when prose percentages are present', () => {
    const r = checkPaymentScheduleSumsTo100(
      SCHEDULE_40_60('Contract execution.', 'Coaching applies below 80% agreement.').replace(
        '| 60% |',
        '| 50% |',
      ),
    );
    expect(r.pass).toBe(false);
    expect(r.detail).toContain('90');
  });

  test('falls back to a prose-only schedule with no percentage-only cell', () => {
    const prose = `
## 6. Payment Terms

### 6.2 Payment Schedule

Dimagi will pay 40% on mobilization and 60% on acceptance of the final report.

## 7. Roles and Responsibilities
`;
    expect(checkPaymentScheduleSumsTo100(prose).pass).toBe(true);

    const broken = prose.replace('60% on acceptance', '50% on acceptance');
    const r = checkPaymentScheduleSumsTo100(broken);
    expect(r.pass).toBe(false);
    expect(r.detail).toContain('90');
  });
});

describe('checkTotalNtePresent', () => {
  test('passes for "USD 2500" in section 6.1', () => {
    expect(checkTotalNtePresent(GOOD_WO).pass).toBe(true);
  });

  test('passes for "USD [TBD]" placeholder', () => {
    const wo = GOOD_WO.replace('USD 2500', 'USD [TBD]');
    expect(checkTotalNtePresent(wo).pass).toBe(true);
  });

  test('fails when section is missing entirely', () => {
    const r = checkTotalNtePresent(MISSING_SECTIONS_WO);
    expect(r.pass).toBe(false);
    expect(r.auto_fix_hint).toBeTruthy();
  });

  test('fails when USD has no value or placeholder', () => {
    const wo = GOOD_WO.replace('USD 2500', 'USD ');
    const r = checkTotalNtePresent(wo);
    expect(r.pass).toBe(false);
  });
});

describe('checkSignatureBlocksPresent', () => {
  test('passes when both Subcontractor and Dimagi blocks present', () => {
    expect(checkSignatureBlocksPresent(GOOD_WO).pass).toBe(true);
  });

  test('fails when Subcontractor block missing', () => {
    const wo = GOOD_WO.replace('**Subcontractor**', '');
    const r = checkSignatureBlocksPresent(wo);
    expect(r.pass).toBe(false);
    expect(r.detail).toMatch(/Subcontractor/i);
  });

  test('fails when Dimagi block missing', () => {
    const wo = GOOD_WO.replace('**Dimagi, Inc.**', '');
    const r = checkSignatureBlocksPresent(wo);
    expect(r.pass).toBe(false);
    expect(r.detail).toMatch(/Dimagi/i);
  });

  // Regression for jjackson/ace#706: the work-order template's Signatures
  // section is a 2-col Google Docs table whose two column headers live in the
  // SAME table row, so the gdoc plain-text export renders BOTH labels on ONE
  // tab-separated line. The old `^\s*X\s*$` (alone-on-a-line) alternative failed
  // on this shape and falsely reported both blocks missing.
  test('passes when both labels share one tab-separated row (gdoc 2-col header export, ace#706)', () => {
    const wo =
      'IN WITNESS WHEREOF, the parties hereto have caused this Work Order to be executed.\n\n' +
      'Subcontractor\tDimagi, Inc.\n' +
      'By: __________________________\tBy: __________________________\n' +
      'Name: [Partner Name]\tName: Lucina Tse\n';
    const r = checkSignatureBlocksPresent(wo);
    expect(r.pass).toBe(true);
  });
});

describe('checkArchetypeAppropriateScope', () => {
  // ── longitudinal-visits (ace#1462) ──────────────────────────────
  //
  // The archetype exists because a longitudinal programme can produce a
  // work order that reads exactly like an atomic-visit one — visits,
  // photos, GPS — while saying nothing about the entity being followed.
  // That is precisely what shipped for spark-facilitator: the PDD prose
  // was longitudinal-aware and the payment predicate was not. So the
  // gate has to REJECT an atomic-visit-shaped scope under this
  // archetype, not merely accept a good one.
  const LONGITUDINAL_SCOPE = (body: string) =>
    `## 2. Scope of Work\n\n${body}\n\n## 3. Deliverables\n`;

  test('rejects a scope that is indistinguishable from atomic-visit', () => {
    const wo = LONGITUDINAL_SCOPE(
      'The Subcontractor shall complete one visit per site, capturing a photo and GPS coordinate at each visit.',
    );
    const r = checkArchetypeAppropriateScope(wo, 'longitudinal-visits');
    expect(r.pass).toBe(false);
    expect(r.detail).toMatch(/longitudinal marker/i);
  });

  test('accepts a scope naming the followed entity', () => {
    const wo = LONGITUDINAL_SCOPE(
      'The Subcontractor shall complete one visit per community meeting, capturing a photo and GPS ' +
      'coordinate, against each registered community case over the engagement.',
    );
    expect(checkArchetypeAppropriateScope(wo, 'longitudinal-visits').pass).toBe(true);
  });

  test('accepts a scope naming the sequence instead of the entity', () => {
    const wo = LONGITUDINAL_SCOPE(
      'Each visit records a photo and GPS fix; visits follow the published phase sequence and ' +
      'the follow-up cadence defined in the design document.',
    );
    expect(checkArchetypeAppropriateScope(wo, 'longitudinal-visits').pass).toBe(true);
  });

  test('still requires visit phrasing, not just a longitudinal word', () => {
    const wo = LONGITUDINAL_SCOPE(
      'The Subcontractor shall track each household case through its phases and report monthly.',
    );
    const r = checkArchetypeAppropriateScope(wo, 'longitudinal-visits');
    expect(r.pass).toBe(false);
    expect(r.detail).toMatch(/visit/i);
  });

  // ── evidence mechanism is NOT an archetype property (ace#1771) ────
  //
  // The check used to require /photo|gps/ for both visit archetypes. The
  // regex had no polarity, so it failed in both directions on the SAME
  // document — verified live against bednet-check-2-visit/20260828-0629,
  // whose § 2 mentions photo/GPS exactly once, inside "The partner will
  // not:".
  //
  // (a) FALSE PASS — an exclusion satisfied the requirement, so QA
  //     asserted the contract carried photo/GPS evidence while the
  //     contract prohibited it.
  // (b) FALSE FAIL — delete that one exclusion bullet (a legitimate
  //     drafting choice) and the same contract FAILED, with an
  //     auto_fix_hint telling the producer to add photo/GPS language to a
  //     programme whose PDD puts photo/GPS out of scope. That is a checker
  //     instructing a producer to contradict its own design document.
  //
  // Both are now non-findings: the archetype check tests SHAPE only.

  const EXCLUSION_ONLY_SCOPE =
    'The Subcontractor shall complete one follow-up visit against each registered household case, ' +
    'recording the consent re-affirmation answer at the visit.\n\nThe partner will not:\n\n' +
    '* Collect photographs, GPS coordinates, or any biometric identifier.';

  test('(a) the verdict does not depend on an exclusion-bullet photo/GPS mention', () => {
    // The discriminator for the false PASS: the only difference between
    // these two documents is a prohibition bullet. A polarity-free
    // /photo|gps/ test reads that prohibition as satisfaction, so the two
    // verdicts diverge (pass vs fail) on a difference that changes nothing
    // about the archetype. They must now be identical.
    const withExclusion = LONGITUDINAL_SCOPE(EXCLUSION_ONLY_SCOPE);
    const withoutExclusion = LONGITUDINAL_SCOPE(
      EXCLUSION_ONLY_SCOPE.replace(/\n\nThe partner will not:[\s\S]*$/, ''),
    );
    expect(withExclusion).toMatch(/photographs/i);
    expect(withoutExclusion).not.toMatch(/photo|gps/i);

    const a = checkArchetypeAppropriateScope(withExclusion, 'longitudinal-visits');
    const b = checkArchetypeAppropriateScope(withoutExclusion, 'longitudinal-visits');
    expect(a).toEqual(b);
    expect(a.pass).toBe(true);
    // And the passing verdict must not cite photo/GPS as the reason.
    expect(JSON.stringify(a)).not.toMatch(/photo|gps/i);
  });

  test('(b) a photo-free programme passes, and is never told to add photo/GPS', () => {
    // Same scope with the exclusion bullet removed: a visit-shaped,
    // consent-attested programme that simply never mentions photo or GPS.
    const photoFree = EXCLUSION_ONLY_SCOPE.replace(
      /\n\nThe partner will not:[\s\S]*$/,
      '',
    );
    expect(photoFree).not.toMatch(/photo|gps/i);
    const r = checkArchetypeAppropriateScope(LONGITUDINAL_SCOPE(photoFree), 'longitudinal-visits');
    expect(r.pass).toBe(true);
    expect(r.auto_fix_hint ?? '').not.toMatch(/Missing markers.*photo/i);
  });

  test('(b) atomic-visit likewise passes a photo-free scope', () => {
    const wo = LONGITUDINAL_SCOPE(
      'The Subcontractor shall complete one household visit per registered household, recording the ' +
      'consent answer and the two bednet-use observations at the visit.',
    );
    expect(wo).not.toMatch(/photo|gps/i);
    expect(checkArchetypeAppropriateScope(wo, 'atomic-visit').pass).toBe(true);
  });

  test('the auto_fix_hint never instructs a producer to add photo/GPS evidence', () => {
    // A scope that genuinely fails (no visit-shaped unit at all) must not
    // recover by being told to bolt on an evidence mechanism the PDD may
    // put out of scope.
    const wo = LONGITUDINAL_SCOPE(
      'The Subcontractor shall track each household case through its phases and report monthly.',
    );
    const r = checkArchetypeAppropriateScope(wo, 'longitudinal-visits');
    expect(r.pass).toBe(false);
    expect(r.auto_fix_hint).toBeTruthy();
    expect(r.auto_fix_hint!).not.toMatch(/needs .*photo\/GPS/i);
    expect(r.detail!).not.toMatch(/missing.*photo or GPS/i);
  });

  test('names all four archetypes when the value is unknown', () => {
    const r = checkArchetypeAppropriateScope(GOOD_WO, 'nonsense-archetype');
    expect(r.pass).toBe(false);
    expect(r.detail).toContain('longitudinal-visits');
  });

  test('atomic-visit passes when scope mentions per-visit + photo/GPS', () => {
    const r = checkArchetypeAppropriateScope(GOOD_WO, 'atomic-visit');
    expect(r.pass).toBe(true);
  });

  test('atomic-visit fails when scope lacks any visit-shaped unit-of-work phrasing', () => {
    // Strip every form of "visit" out of the scope section so the check
    // sees no atomic-visit signal at all. The check loosened over time:
    // it used to require exactly "per visit"; now it accepts any usage of
    // "visit" as the unit-of-work, differentiating from focus-group by
    // absence of session/attestation/gdoc language. To force a failure we
    // have to remove every visit appearance.
    const wo = GOOD_WO.replace(/visits?\b/gi, 'engagements');
    const r = checkArchetypeAppropriateScope(wo, 'atomic-visit');
    expect(r.pass).toBe(false);
    expect(r.auto_fix_hint).toBeTruthy();
  });

  test('focus-group passes when scope mentions per-session + gdoc', () => {
    const wo = GOOD_WO.replace(
      /## 2. Scope of Work[\s\S]*?## 3\./,
      `## 2. Scope of Work\n\nThe Partner facilitates one focus-group session per session, capturing notes in a gdoc and ending with an attestation form.\n\n## 3.`,
    );
    const r = checkArchetypeAppropriateScope(wo, 'focus-group');
    expect(r.pass).toBe(true);
  });

  test('focus-group fails when no per-session/attestation phrasing', () => {
    const r = checkArchetypeAppropriateScope(GOOD_WO, 'focus-group');
    expect(r.pass).toBe(false);
  });

  test('multi-stage passes when scope mentions stages', () => {
    const wo = GOOD_WO.replace(
      /## 2. Scope of Work[\s\S]*?## 3\./,
      `## 2. Scope of Work\n\nThe intervention runs across stage 1, stage 2, and stage 3 of the care pathway, with one form per stage.\n\n## 3.`,
    );
    const r = checkArchetypeAppropriateScope(wo, 'multi-stage');
    expect(r.pass).toBe(true);
  });

  test('multi-stage fails when no stage phrasing', () => {
    const r = checkArchetypeAppropriateScope(GOOD_WO, 'multi-stage');
    expect(r.pass).toBe(false);
  });
});

describe('checkNoScaffoldingMarkers', () => {
  test('passes when no <<...>> markers remain', () => {
    expect(checkNoScaffoldingMarkers(GOOD_WO).pass).toBe(true);
  });

  test('fails when a <<placeholder>> marker leaked through', () => {
    const wo = GOOD_WO + '\n\n<<unfilled_placeholder>> leaked here.\n';
    const r = checkNoScaffoldingMarkers(wo);
    expect(r.pass).toBe(false);
    expect(r.detail).toContain('<<unfilled_placeholder>>');
    expect(r.auto_fix_hint).toBeTruthy();
  });

  test('lists deduplicated markers when several appear', () => {
    const wo = GOOD_WO + '\n\n<<a>> and <<a>> and <<b>>.\n';
    const r = checkNoScaffoldingMarkers(wo);
    expect(r.pass).toBe(false);
    expect(r.detail).toContain('<<a>>');
    expect(r.detail).toContain('<<b>>');
    // dedup: <<a>> appears once in detail
    expect((r.detail!.match(/<<a>>/g) || []).length).toBe(1);
  });

  test('fails when an unfilled {{...}} template token leaked through (jjackson/ace#833)', () => {
    const wo = GOOD_WO + '\n\nEthics: {{ethics_body}} to be observed.\n';
    const r = checkNoScaffoldingMarkers(wo);
    expect(r.pass).toBe(false);
    expect(r.detail).toContain('{{ethics_body}}');
    expect(r.auto_fix_hint).toBeTruthy();
  });

  test('flags both marker families together', () => {
    const wo = GOOD_WO + '\n\n<<producer_note>> and {{scope_will_body}} both leaked.\n';
    const r = checkNoScaffoldingMarkers(wo);
    expect(r.pass).toBe(false);
    expect(r.detail).toContain('<<producer_note>>');
    expect(r.detail).toContain('{{scope_will_body}}');
  });
});

describe('CHECKS array', () => {
  test('exports twenty-one checks in canonical order', () => {
    expect(CHECKS).toHaveLength(21);
    const ids = CHECKS.map((c) => c.id);
    expect(ids).toEqual([
      // First deliberately: "this is not a template render" explains every
      // other check's result, so it must not be buried at position 15.
      'rendered_from_template',
      'all_required_sections_present',
      'required_wo_decisions_present',
      'period_of_performance_complete',
      'payment_schedule_sums_to_100',
      'total_nte_present',
      'signature_blocks_present',
      'archetype_appropriate_scope',
      'no_renderer_instructions',
      // Internal-consistency pair (tekzal Round 1). Both ask whether the
      // document agrees with ITSELF — its dates against its own stated period,
      // its cross-references against its own headings — rather than reading one
      // field in isolation, which is why they sit together here.
      'dates_inside_period_of_performance',
      'cross_references_resolve',
      'no_scaffolding_markers',
      'advance_contingent_when_cap_unresolved',
      'payment_models_reconciled',
      'declared_cap_reaches_contract',
      'acceptance_defined',
      'payment_unit_matches_entity_grain',
      'commercial_terms_match_solicitation',
      'annexures_exclude_internal_documents',
      'no_deny_listed_party',
      'approvals_stay_generic',
    ]);
  });
});

// ─── Gdoc-as-plain-text regression suite ────────────────────────────
// Why this exists: the markdown-fixture tests above all pass with the
// regexes that require `##` heading prefixes and `|` table separators.
// But at runtime the skill reads its artifacts as Drive plain-text exports
// (no `##`, tab-separated tables, bare signature headings). The first
// live-artifact smoke test surfaced 5 of 8 checks falsely failing because
// the regexes were too strict. These tests pin both forms.

describe('runtime gdoc-as-plain-text exports', () => {
  test('checkAllRequiredSectionsPresent passes against the real gdoc export', () => {
    const r = checkAllRequiredSectionsPresent(GDOC_WO);
    expect(r.pass).toBe(true);
  });

  test('checkRequiredWoDecisionsPresent passes against the real decisions.yaml gdoc export', () => {
    const r = checkRequiredWoDecisionsPresent(GDOC_DECISIONS);
    expect(r.pass).toBe(true);
  });

  test('checkPeriodOfPerformanceComplete passes against the real gdoc export', () => {
    const r = checkPeriodOfPerformanceComplete(GDOC_WO);
    expect(r.pass).toBe(true);
  });

  test('checkPaymentScheduleSumsTo100 passes against the real gdoc export', () => {
    const r = checkPaymentScheduleSumsTo100(GDOC_WO);
    expect(r.pass).toBe(true);
  });

  test('checkTotalNtePresent passes against the real gdoc export', () => {
    const r = checkTotalNtePresent(GDOC_WO);
    expect(r.pass).toBe(true);
  });

  test('checkSignatureBlocksPresent passes against the real gdoc export', () => {
    const r = checkSignatureBlocksPresent(GDOC_WO);
    expect(r.pass).toBe(true);
  });

  test('checkArchetypeAppropriateScope passes against the real gdoc export (atomic-visit)', () => {
    const r = checkArchetypeAppropriateScope(GDOC_WO, 'atomic-visit');
    expect(r.pass).toBe(true);
  });

  test('checkNoScaffoldingMarkers passes against the real gdoc export', () => {
    const r = checkNoScaffoldingMarkers(GDOC_WO);
    expect(r.pass).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// dimagi-internal/ace#1092 — the period_of_performance auto_fix_hint must
// describe a placeholder form that actually passes the check. The pre-#1092
// hint said "use an explicit `[TBD]` placeholder", which read naturally as
// inviting `[Start date TBD] to [End date TBD]` — a form the whole-cell
// single-bracket regex rejects, burning a second auto-fix cycle on a hint
// the producer followed.
// ---------------------------------------------------------------------------

describe('period_of_performance auto_fix_hint is actionable (#1092)', () => {
  const failing = () => {
    const wo = GOOD_WO.replace('2026-05-22 to 2026-07-31', '14 weeks from contract execution');
    const res = checkPeriodOfPerformanceComplete(wo);
    expect(res.pass).toBe(false);
    return res;
  };

  test('the hint states the accepted placeholder form: one pair of brackets spanning the whole cell', () => {
    const res = failing();
    expect(res.auto_fix_hint).toMatch(/one pair of brackets|single bracketed placeholder/i);
  });

  test('every bracketed exemplar quoted in the hint itself passes the check', () => {
    // A hint that quotes an exemplar the checker rejects is always a bug —
    // this pins hint and checker together so they cannot drift.
    const res = failing();
    const exemplars = [...res.auto_fix_hint!.matchAll(/`(\[[^`]+\])`/g)].map((m) => m[1]);
    expect(exemplars.length).toBeGreaterThan(0);
    for (const ex of exemplars) {
      const fixed = GOOD_WO.replace('2026-05-22 to 2026-07-31', ex);
      expect(checkPeriodOfPerformanceComplete(fixed).pass).toBe(true);
    }
  });

  test('the compositional form the old hint invited still fails (interior `]`)', () => {
    const wo = GOOD_WO.replace('2026-05-22 to 2026-07-31', '[Start date TBD] to [End date TBD]');
    expect(checkPeriodOfPerformanceComplete(wo).pass).toBe(false);
  });
});

/**
 * dimagi-internal/ace#1004 — scaffolding that does not LOOK like scaffolding.
 *
 * The live WORK_ORDER_TEMPLATE_ID ended § 6.2 Payment Schedule with a
 * hardcoded, non-tokenized sentence:
 *
 *   "Dimagi will pay only for verified units at the per-visit (or per-session,
 *    per archetype) rate proposed in the partner's solicitation response."
 *
 * "(or per-session, per archetype)" is an instruction to the RENDERER about
 * which archetype branch to pick, and it rendered verbatim into a signed
 * contract. A partner reading their own work order saw a parenthetical telling
 * them their payment unit depends on an "archetype" defined nowhere in the
 * document.
 *
 * Every existing preventer passed it, and for the same reason: it is not a
 * `{{token}}` and not a `<<marker>>`. `no_scaffolding_markers` matches only
 * those two forms; the skill's own token-coverage check (§ Process step 5, the
 * ace#819 preventer) scans for surviving `{{` only. QA returned 8/8 pass with
 * the defect present, on run hh-poverty-targeting/20260728-0705.
 *
 * The template half is fixed (the sentence is now `{{payment_unit_closing}}`);
 * this is the half that keeps it fixed. Closing an issue deletes its memory —
 * a test does not.
 */
describe('no renderer instructions in the delivered contract (#1004)', () => {
  const wrap = (s: string) => `## 6. Payment\n\n### 6.2 Payment Schedule\n\n${s}\n`;

  test('catches the live sentence', () => {
    const r = checkNoRendererInstructions(
      wrap(
        "Dimagi will pay only for verified units at the per-visit (or per-session, per archetype) " +
          "rate proposed in the partner's solicitation response.",
      ),
    );
    expect(r.pass).toBe(false);
    expect(r.detail).toMatch(/per archetype/i);
    expect(r.auto_fix_hint).toBeTruthy();
  });

  test('catches an archetype-alternation parenthetical without the word "archetype"', () => {
    const r = checkNoRendererInstructions(
      wrap('Payment is made per visit (or per session) on verification.'),
    );
    expect(r.pass).toBe(false);
  });

  test('catches renderer TODOs that survived templating', () => {
    for (const s of ['TBD-by-renderer', 'TODO: pick one', 'FIXME before sending']) {
      expect(checkNoRendererInstructions(wrap(s)).pass, s).toBe(false);
    }
  });

  // ace#1484 — cross-check contradiction. Checks 3 and 5 tell the producer to
  // write `[TBD]`; check 9 used to fail the document for containing it, so
  // following one check's own auto_fix_hint guaranteed the other's blocker and
  // the Phase-1 loop oscillated until it halted `incomplete`. These assertions
  // pin BOTH directions so the two checks can't drift apart again.
  test('accepts [TBD] — the placeholder checks 3 and 5 recommend', () => {
    for (const s of ['USD [TBD]', 'Period of Performance | [TBD]', 'the cap is [tbd]']) {
      expect(checkNoRendererInstructions(wrap(s)).pass, s).toBe(true);
    }
  });

  test('still rejects a bare TBD, and brackets do not launder a renderer tell', () => {
    for (const s of ['TBD', 'rate is TBD', '[TBD-by-renderer]', '[TODO: pick one]']) {
      expect(checkNoRendererInstructions(wrap(s)).pass, s).toBe(false);
    }
  });

  test("check 5's auto_fix_hint does not recommend a string check 9 rejects", () => {
    // The literal cross-check: take every placeholder check 5 hands the
    // producer and run it through check 9. Any hint that fails here is the
    // ace#1484 defect reappearing.
    const missing = checkTotalNtePresent(MISSING_SECTIONS_WO);
    expect(missing.auto_fix_hint).toBeTruthy();
    const recommended = [...(missing.auto_fix_hint ?? '').matchAll(/`([^`]*TBD[^`]*)`/gi)].map(
      (m) => m[1],
    );
    expect(recommended.length).toBeGreaterThan(0);
    for (const s of recommended) {
      expect(checkNoRendererInstructions(wrap(s)).pass, `check 5 recommends "${s}"`).toBe(true);
    }
  });

  test('passes the corrected single-unit sentence', () => {
    const r = checkNoRendererInstructions(
      wrap(
        "Dimagi will pay only for verified units at the per-visit rate proposed in the partner's " +
          'solicitation response.',
      ),
    );
    expect(r.pass).toBe(true);
  });

  test('does not fire on an ordinary parenthetical', () => {
    for (const s of [
      'Payment is made per verified visit (see § 4.1 for the verification criteria).',
      'The partner may invoice monthly (or quarterly, at their discretion).',
      'Each household visit is one unit.',
    ]) {
      expect(checkNoRendererInstructions(wrap(s)).pass, s).toBe(true);
    }
  });

  test('passes the good fixture — this must not become the always-fires check', () => {
    expect(checkNoRendererInstructions(GOOD_WO).pass).toBe(true);
  });
});

// ── Export-format independence (dimagi-internal/ace#1609) ──────────
//
// `SKILL.md` § Process step 1 mandates `exportAs: 'text/plain'`. Its sibling
// QA skill `idea-to-pdd-qa` mandates the OPPOSITE (`text/markdown`, REQUIRED),
// and both run in the same Phase 1 — so an agent carrying the sibling's
// convention across reads the work order as markdown.
//
// When it did, this document — which is CORRECT and scores 9/9 on the
// text/plain export — scored 4/9, and the five spurious failures' auto_fix
// hints instructed the producer to regenerate a sound contract to fix a
// reader bug. These tests pin the CLASS: the checks must agree on the same
// document regardless of which export the caller used.
describe('export-format independence (ace#1609)', () => {
  const ctx = { decisionsYaml: GDOC_DECISIONS, archetype: 'longitudinal-visits' };

  test('normalizeDriveExport strips markdown-export punctuation escaping', () => {
    expect(normalizeDriveExport('## **1\\. Background**')).toBe('## **1. Background**');
    expect(normalizeDriveExport('\\[Start\\] to \\[End \\+ 8 weeks\\]')).toBe(
      '[Start] to [End + 8 weeks]',
    );
    expect(normalizeDriveExport('run\\_id')).toBe('run_id');
  });

  test('leaves a non-punctuation escape alone (not a markdown escape)', () => {
    expect(normalizeDriveExport('a\\nb')).toBe('a\\nb');
  });

  test('the markdown export of a healthy work order passes every check', async () => {
    const failures: string[] = [];
    for (const check of CHECKS) {
      // Captured 2026-08-23, before the 2026-11-25 approvals ruling: its § 8.1
      // is the old "including:" list of named permissions, which the ruling
      // now forbids. That is a content verdict, not an export artefact, so it
      // is pinned separately below (ace#3557).
      if (check.id === 'approvals_stay_generic') continue;
      if (!(await check.run(GDOC_WO_MARKDOWN, ctx)).pass) failures.push(check.id);
    }
    expect(failures).toEqual([]);
  });

  test('the pre-ruling § 8.1 fails approvals_stay_generic on both exports (ace#3557)', () => {
    expect(checkApprovalsStayGeneric(GDOC_WO_MARKDOWN).pass).toBe(false);
    expect(checkApprovalsStayGeneric(GDOC_WO_PLAIN).pass).toBe(false);
  });

  test('markdown and plain-text exports of the same document agree check-for-check', async () => {
    for (const check of CHECKS) {
      expect(
        (await check.run(GDOC_WO_MARKDOWN, ctx)).pass,
        `${check.id} disagrees between the markdown and plain-text exports`,
      ).toBe((await check.run(GDOC_WO_PLAIN, ctx)).pass);
    }
  });

  test.each([
    ['all_required_sections_present', checkAllRequiredSectionsPresent],
    ['period_of_performance_complete', checkPeriodOfPerformanceComplete],
    ['payment_schedule_sums_to_100', checkPaymentScheduleSumsTo100],
    ['total_nte_present', checkTotalNtePresent],
    ['signature_blocks_present', checkSignatureBlocksPresent],
  ] as const)(
    '%s passes on the markdown export (was a spurious blocker pre-fix)',
    (_id, fn) => {
      expect(fn(GDOC_WO_MARKDOWN).pass).toBe(true);
    },
  );

  // The pipe-cell tolerance added for the markdown signature table must not
  // turn the Roles and Responsibilities header row (`| Activity | Partner |
  // Dimagi |`) into a signature block.
  test('a pipe-table cell naming bare "Dimagi" is not a signature block', () => {
    const r = checkSignatureBlocksPresent(
      '## Roles and Responsibilities\n| Activity | Partner | Dimagi |\n| Recruit | Yes | No |\n',
    );
    expect(r.pass).toBe(false);
    expect(r.detail).toMatch(/Dimagi/i);
  });
});

// ─── payment_unit_matches_entity_grain (dimagi-internal/ace#1946) ────
// The PDD-side counterpart is `idea-to-pdd-qa § payment_unit_matches_entity_grain`
// (ace#1420). That check gates the PDD; nothing gated the Work Order, so the
// producer skill's own archetype template could — and did — put the per-visit
// wording back into the document that actually gets signed, and this QA
// returned 9/9 with the contradiction present
// (bednet-check-2-visit/20260902-1555).

// A § 6.2 closing sentence quoting a per-VISIT rate. Verbatim shape of the
// defect as rendered on that run.
const WO_PER_VISIT_RATE = `
## 6. Payment Terms

### 6.2 Payment Schedule

Dimagi will pay only for verified units at the per-visit rate proposed in the
partner's solicitation response.
`;

// The same sentence re-derived per worker-day, as it was corrected in-run.
const WO_PER_DAY_RATE = `
## 6. Payment Terms

### 6.2 Payment Schedule

Dimagi will pay only for verified units at the per-day rate proposed in the
partner's solicitation response, for each verified follow-up day.
`;

// A PDD whose § Program Parameters pins entity_id to worker + encounter date,
// so Connect resolves ONE payable unit per worker-day.
const PDD_DAY_GRAIN = `
## Program Parameters

| Key | Value |
|---|---|
| payment_rate_min | 2.00 |
| payment_rate_max | 4.00 |
| entity_id_grain | worker username + encounter date |
`;

// A PDD whose entity_id resolves one payable unit per visit.
const PDD_VISIT_GRAIN = `
## Program Parameters

| Key | Value |
|---|---|
| entity_id_grain | one entity per household visit |
`;

describe('checkPaymentUnitMatchesEntityGrain (work order)', () => {
  test('FAILS a per-visit rate sentence against a per-worker-day entity_id_grain', () => {
    const r = checkPaymentUnitMatchesEntityGrain(WO_PER_VISIT_RATE, {
      pddText: PDD_DAY_GRAIN,
    });
    expect(r.pass).toBe(false);
    expect(r.detail).toMatch(/visit/i);
    expect(r.detail).toMatch(/day/i);
    expect(r.auto_fix_hint).toBeTruthy();
  });

  test('passes once the rate sentence is re-derived per worker-day', () => {
    const r = checkPaymentUnitMatchesEntityGrain(WO_PER_DAY_RATE, {
      pddText: PDD_DAY_GRAIN,
    });
    expect(r.pass).toBe(true);
  });

  test('passes a per-visit rate when the grain really is per-visit', () => {
    const r = checkPaymentUnitMatchesEntityGrain(WO_PER_VISIT_RATE, {
      pddText: PDD_VISIT_GRAIN,
    });
    expect(r.pass).toBe(true);
  });

  test('accepts an explicit ctx.entityIdGrain without a PDD body', () => {
    const r = checkPaymentUnitMatchesEntityGrain(WO_PER_VISIT_RATE, {
      entityIdGrain: 'worker username + encounter date',
    });
    expect(r.pass).toBe(false);
  });

  test('catches the contradiction from the work order alone, with no PDD context', () => {
    // The rendered § 6.2 carried BOTH statements. No --pdd needed to see it.
    const selfContradicting = `${WO_PER_VISIT_RATE}
For the avoidance of doubt, the payable unit under this Work Order is a
worker-day, not an individual visit.
`;
    const r = checkPaymentUnitMatchesEntityGrain(selfContradicting);
    expect(r.pass).toBe(false);
  });

  test('skips silently when no grain is available anywhere', () => {
    const r = checkPaymentUnitMatchesEntityGrain(WO_PER_VISIT_RATE);
    expect(r.pass).toBe(true);
    expect(r.detail).toMatch(/not applicable|no entity_id_grain/i);
  });

  test('does not read an invoice payment window as a day-scoped grain', () => {
    const wo = `${WO_PER_VISIT_RATE}
Dimagi will settle each approved payable unit within 30 days of invoice receipt.
`;
    const r = checkPaymentUnitMatchesEntityGrain(wo);
    expect(r.pass).toBe(true);
  });

  test('passes the good fixture (no rate-unit/grain conflict)', () => {
    const r = checkPaymentUnitMatchesEntityGrain(GOOD_WO, { pddText: PDD_VISIT_GRAIN });
    expect(r.pass).toBe(true);
  });

  test('passes the real gdoc plain-text export', () => {
    const r = checkPaymentUnitMatchesEntityGrain(GDOC_WO_PLAIN, { pddText: PDD_VISIT_GRAIN });
    expect(r.pass).toBe(true);
  });

  // ── dimagi-internal/ace#2398 ──────────────────────────────────────
  // Every fixture above hands the check a HAND-WRITTEN markdown table, and
  // that is why ace#1946 shipped inert a second time. At runtime `--pdd` is a
  // Drive export of a NATIVE Google Doc (every PDD since ace#1061), and
  // neither export produces `| entity_id_grain |`:
  //
  //   text/markdown -> keeps the pipes, escapes the key: `| entity\_id\_grain |`
  //   text/plain    -> drops the table entirely: `\tentity_id_grain\r`
  //
  // `readProgramParameter` matched the literal row, so BOTH returned null, the
  // check reported "not applicable" and PASSED — on every run, with `--pdd`
  // correctly supplied. Measured on poverty-graduation/20260915-1518.
  const PDD_DAY_GRAIN_MD_EXPORT = String.raw`
## Program Parameters

| Key | Value |
|---|---|
| payment\_rate\_min | 2\.00 |
| entity\_id\_grain | worker username \+ encounter date |
`;

  test('reads entity_id_grain from a Drive MARKDOWN export, whose keys are backslash-escaped', () => {
    const r = checkPaymentUnitMatchesEntityGrain(WO_PER_VISIT_RATE, {
      pddText: PDD_DAY_GRAIN_MD_EXPORT,
    });
    // The whole point: this must be a real FAILURE, never "not applicable".
    expect(r.pass).toBe(false);
    expect(r.detail).not.toMatch(/not applicable|no entity_id_grain/i);
    expect(r.detail).toMatch(/visit/i);
    expect(r.detail).toMatch(/day/i);
  });

  test('a markdown-exported PDD whose grain agrees with the rate still passes', () => {
    const pdd = String.raw`
## Program Parameters

| Key | Value |
|---|---|
| entity\_id\_grain | one entity per household visit |
`;
    const r = checkPaymentUnitMatchesEntityGrain(WO_PER_VISIT_RATE, { pddText: pdd });
    expect(r.pass).toBe(true);
    expect(r.detail).not.toMatch(/not applicable|no entity_id_grain/i);
  });
});

// ace#2007 — poverty-graduation/20260905-0924's work order paired a `USD [TBD]`
// cap with a committed "40% mobilization advance". `commercial_realism` scored
// that strike 1 of 3 and said it alone made the draft unsignable, but nothing
// STRUCTURAL prevented the next render — the same gap ace#1481 noted about
// template-resident defects being invisible to every mechanical check.
describe('checkAdvanceContingentWhenCapUnresolved (ace#2007)', () => {
  const schedule = (extra: string) => `
### 6.1 Total Not-to-Exceed

Dimagi's total financial commitment under this Work Order is USD [TBD], not-to-exceed.

### 6.2 Payment Schedule

| # | Milestone | % of Cap | Amount (USD) | Trigger | Timing |
|---|---|---|---|---|---|
| 1 | Mobilization advance | 40% | [Amount derived from the agreed cap] | Signature | On execution |
| 2 | Final reconciliation | 60% | [Amount derived from the agreed cap] | Final verified unit | On acceptance |
${extra}

## 7. Roles and Responsibilities
`;

  test('fails a committed percentage against an unresolved cap', () => {
    const r = checkAdvanceContingentWhenCapUnresolved(schedule(''));
    expect(r.pass).toBe(false);
    expect(r.detail).toMatch(/not a signable commitment/);
    expect(r.auto_fix_hint).toMatch(/indicative/);
  });

  test('passes once the schedule says nothing is payable until the cap is fixed', () => {
    const r = checkAdvanceContingentWhenCapUnresolved(
      schedule(
        '\nThese percentages are indicative of the agreed split only. No amount is payable ' +
          'under this schedule until the total not-to-exceed in § 6.1 is fixed at contract execution.',
      ),
    );
    expect(r.pass).toBe(true);
  });

  test('passes when the cap is a real number — the contingency sentence is then unnecessary', () => {
    const withCap = schedule('').replace('USD [TBD]', 'USD 42500');
    const r = checkAdvanceContingentWhenCapUnresolved(withCap);
    expect(r.pass).toBe(true);
  });

  test('does not double-report a missing section another check already owns', () => {
    expect(checkAdvanceContingentWhenCapUnresolved('## 7. Roles\n').pass).toBe(true);
  });

  test('does NOT police termination / liability / IP — those live in the annexed MSA', () => {
    // ace#1481 asserted the opposite and was closed NOT_PLANNED with the premise
    // disproved (the MSA annexation clause is at work-order-template.md:147).
    // A clean document carrying none of those words must still pass.
    const clean = schedule(
      '\nNo amount is payable under this schedule until the cap in § 6.1 is fixed at execution.',
    );
    expect(/terminat|liabilit|indemnif|intellectual/i.test(clean)).toBe(false);
    expect(checkAdvanceContingentWhenCapUnresolved(clean).pass).toBe(true);
  });

  test('is registered in CHECKS', () => {
    expect(CHECKS.map((c) => c.id)).toContain('advance_contingent_when_cap_unresolved');
  });
});

// ace#2023 — the three commercial_realism strikes that survived ace#2007. All
// three live in § 6 and none was visible to any mechanical check, which is the
// same shape as ace#1004: a defect spanning sections rather than sitting in a
// token.
describe('checkPaymentModelsReconciled (ace#2023)', () => {
  const both = `
### 6.2 Payment Schedule

| # | Milestone | % of Cap | Trigger |
|---|---|---|---|
| 1 | Mobilization advance | 40% | Execution |
| 2 | Final reconciliation | 60% | Acceptance |

Dimagi will pay only for verified units, at the per-verified-unit rate proposed in the response.

## 7. Roles
`;

  test('fails when a milestone schedule and a per-unit rate sit unreconciled', () => {
    const r = checkPaymentModelsReconciled(both);
    expect(r.pass).toBe(false);
    expect(r.detail).toMatch(/without saying how/);
  });

  test('passes once the advance is stated recoverable', () => {
    const fixed = both.replace(
      'Dimagi will pay only',
      'The mobilization advance is recoverable: verified units accrue against it until drawn down. Dimagi will pay only',
    );
    expect(checkPaymentModelsReconciled(fixed).pass).toBe(true);
  });

  test('passes when only ONE model is present — nothing to reconcile', () => {
    const milestonesOnly = both.replace(/Dimagi will pay only[^\n]*\n/, '');
    expect(checkPaymentModelsReconciled(milestonesOnly).pass).toBe(true);
  });
});

describe('checkDeclaredCapReachesContract (ace#2023)', () => {
  const wo = `
## 6. Payment Terms

### 6.1 Total Not-to-Exceed

USD [TBD], not-to-exceed.

### 6.2 Payment Schedule

| 1 | Advance | 40% | Execution |

## 7. Roles
`;

  test('fails when the design declares a daily cap the contract never states', () => {
    const r = checkDeclaredCapReachesContract(wo, { decisionsYaml: 'daily_cap_per_flw: 25\n' });
    expect(r.pass).toBe(false);
    expect(r.detail).toMatch(/daily cap of 25/);
  });

  test('passes once the cap is stated in § 6', () => {
    const fixed = wo.replace('USD [TBD], not-to-exceed.', 'USD [TBD], not-to-exceed. No more than 25 verified units per field worker per day are payable.');
    expect(checkDeclaredCapReachesContract(fixed, { decisionsYaml: 'daily_cap_per_flw: 25\n' }).pass).toBe(true);
  });

  // The half of strike 2 that was WRONG: the eval judge read `expected_reach_min:
  // 300` as a `total_cap_per_flw` that exists nowhere in the PDD. This check
  // enforces TRANSMISSION of a declared cap, never INVENTION of one.
  test('never invents a cap from a neighbouring numeric row', () => {
    const r = checkDeclaredCapReachesContract(wo, {
      decisionsYaml: 'expected_reach_min: 300\nexpected_reach_max: 500\nflw_count_min: 8\n',
    });
    expect(r.pass).toBe(true);
  });

  test('passes when there is no decisions context at all', () => {
    expect(checkDeclaredCapReachesContract(wo).pass).toBe(true);
  });
});

describe('checkAcceptanceDefined (ace#2023)', () => {
  const wo = `
### 6.2 Payment Schedule

| 2 | Final reconciliation | 60% | Acceptance of the final dataset | Within 30 days of acceptance |

## 7. Roles
`;

  // "Within 30 days OF ACCEPTANCE" is a payment term, not a definition of
  // acceptance. The first cut of this check treated any nearby day-count as a
  // definition and false-passed the real poverty-graduation/20260905-1345
  // document, which contains exactly that cell.
  test('fails on a window measured FROM acceptance — that defines nothing', () => {
    const r = checkAcceptanceDefined(wo);
    expect(r.pass).toBe(false);
    expect(r.detail).toMatch(/not objectively determinable/);
  });

  test('passes on a window measured from SUBMISSION plus a deemed default', () => {
    const fixed = wo + '\nDimagi will review within 15 business days of submission; absent written rejection, the submission is deemed accepted.\n';
    expect(checkAcceptanceDefined(fixed).pass).toBe(true);
  });

  test('passes when no milestone pays on acceptance', () => {
    expect(checkAcceptanceDefined('### 6.2 Payment Schedule\n\n| 1 | Advance | 40% | On execution |\n\n## 7. Roles\n').pass).toBe(true);
  });
});

// ─── extractNumberedSection binding (dimagi-internal/ace#2124) ───────
//
// `extractNumberedSection(wo, '6')` bound to the TIMELINE TABLE's bare
// row-number cell `6`, 723 characters ahead of the real `6. Payment Terms`
// heading, on the work order rendered by `spark-facilitator/20260906-2233`
// (doc 123vEEc_RCA9gNKUQFELSHhWgEUpK-Imn4m4aaXNFxoI, read as text/plain):
//
//   BOUND TO     : "\n\t6\r" offset 9783
//   REAL HEADING : "6. Payment Terms" at offset 10506  -> 723 chars EARLY
//   per-<unit> rate matches in the WHOLE doc: 5x "per-meeting rate"
//
// In the old regex `^\s*…6(?:\.|\s)[^\n]*$`, `^\s*` lets a match start at a
// tab-indented table cell and the `\s` alternation matches the `\r` that ends
// a bare cell value. `String.prototype.match` returns the FIRST hit, so any
// table with a bare integer cell equal to the section number shadows the real
// heading. The live template's Timeline table has row-number cells 1–8, so
// every numbered section except § 9 was shadowable.
//
// Two checks read section 6 and BOTH degraded toward a FALSE PASS:
// `payment_unit_matches_entity_grain` (the ace#1946 check) reported "no
// per-<unit> rate phrasing found — not applicable" against a document quoting
// one five times, and `declared_cap_reaches_contract` tested Timeline prose for
// its `\b<cap>\b` needle instead of § 6. QA returned 14/14 with both inert.
//
// Whitespace matters here in a way that is easy to get wrong, so these fixtures
// use the REAL `\r\n\t` gdoc-export shape rather than tidy markdown — the point
// of the test is the whitespace. The filed remedy
// (`(?:\.\s*|\s+)[A-Za-z]`) still matched `"\n\t6\r\n\tWeeks 13–16\r"`,
// because `\s+` crosses the newline and picks up the NEXT cell's first letter.
// Only a horizontal-whitespace class closes it.

// A gdoc plain-text export: § 5 Timeline table with bare row-number cells,
// then the real § 6. The `\t`-indented cells and `\r\n` line endings are what
// Drive actually emits.
const GDOC_TIMELINE_SHADOW = [
  '5. Timeline and Milestones',
  '\tWeek\r',
  '\tDates\r',
  '\tActivities\r',
  '\t5\r',
  '\tWeeks 9–12\r',
  '\tSupervisor review continues at no less than 20 percent of records.\r',
  '\t6\r',
  '\tWeeks 13–16\r',
  '\tFCAP Goal Setting starts; cohort target is 25 facilitators.\r',
  '6. Payment Terms',
  '6.1 Total Not-to-Exceed',
  "Dimagi's total financial commitment under this Work Order is USD 12,000.",
  '6.2 Payment Schedule',
  "Dimagi will pay only for verified units at the per-meeting rate proposed in the partner's solicitation response.",
  '7. Roles and Responsibilities',
].join('\r\n');

// The same document with the timeline row TAB-separated onto one line instead
// of newline-separated. Both shapes are plausible plain-text exports and both
// shadowed; the filed remedy closed neither.
const GDOC_TIMELINE_SHADOW_TABBED = GDOC_TIMELINE_SHADOW.replace(
  '\t6\r\n\tWeeks 13–16\r\n\tFCAP Goal Setting starts; cohort target is 25 facilitators.\r',
  '\t6\tWeeks 13–16\tFCAP Goal Setting starts; cohort target is 25 facilitators.\r',
);

describe('extractNumberedSection does not bind to a bare table-cell number (ace#2124)', () => {
  test.each([
    ['newline-separated cells', GDOC_TIMELINE_SHADOW],
    ['tab-separated row', GDOC_TIMELINE_SHADOW_TABBED],
  ])(
    'payment_unit_matches_entity_grain SEES the quoted rate in § 6.2 (%s)',
    (_label, wo) => {
      // The false pass: with the old regex the extracted "section 6" was
      // Timeline prose, so no rate was found and the check excused itself.
      const r = checkPaymentUnitMatchesEntityGrain(wo, { pddText: PDD_DAY_GRAIN });
      expect(r.detail).not.toMatch(/not applicable/);
      expect(r.pass).toBe(false);
      expect(r.detail).toMatch(/per-meeting/);
    },
  );

  test.each([
    ['newline-separated cells', GDOC_TIMELINE_SHADOW],
    ['tab-separated row', GDOC_TIMELINE_SHADOW_TABBED],
  ])(
    'declared_cap_reaches_contract tests § 6, not the timeline table (%s)',
    (_label, wo) => {
      // `25` appears ONLY in the Timeline activities cell. A check that finds
      // it there is reading the wrong slice: the cap has not reached § 6, which
      // is the whole question.
      const r = checkDeclaredCapReachesContract(wo, {
        decisionsYaml: 'daily_cap_per_flw: 25\n',
      });
      expect(r.pass).toBe(false);
      expect(r.detail).toMatch(/does not appear in § 6/);
    },
  );

  test('a cap actually stated in § 6 still passes', () => {
    const wo = GDOC_TIMELINE_SHADOW.replace(
      'Dimagi will pay only for verified units',
      'No more than 25 verified units per field worker per day are payable. Dimagi will pay only for verified units',
    );
    expect(
      checkDeclaredCapReachesContract(wo, { decisionsYaml: 'daily_cap_per_flw: 25\n' }).pass,
    ).toBe(true);
  });

  // The extractor is SHARED — `checks.ts` calls it for '2', '6', '6.1' and
  // '6.2' — so the same shadowing was live on every one of them and one fix
  // covers all four. Section 2 escaped on the real document only by ordering
  // luck: `2. Scope of Work` happens to sit above the Timeline table. Put a
  // bare `2` cell above it — a header-table row number does it — and the
  // archetype scope check reads the header cell as § 2 and reports the scope
  // missing from a document that states it. That direction is a false FAIL, so
  // it would at least have been noticed; the § 6 pair failed the other way.
  test('section 2 was exposed to the same shadowing, and one fix covers both', () => {
    const wo = [
      'Work Order Number',
      '\t2\r',
      '2. Scope of Work',
      'For each engagement, the partner will conduct one household visit and record it.',
      '3. Geographic Coverage',
    ].join('\r\n');
    const r = checkArchetypeAppropriateScope(wo, 'atomic-visit');
    expect(r.pass, JSON.stringify(r)).toBe(true);
  });

  // Positive controls. The fix requires a LETTER after the number, and for the
  // dotless form requires a literal SPACE rather than any whitespace — a tab
  // between a number and a title is a table cell, not a heading. Every heading
  // form the extractor is documented to accept must survive that.
  test.each([
    ['markdown h2', '## 6. Payment Terms'],
    ['bold markdown', '**6. Payment Terms**'],
    ['gdoc plain text', '6. Payment Terms'],
    ['tab-indented gdoc heading', '\t6. Payment Terms'],
    ['dotless', '6 Payment Terms'],
    ['dot then tab', '6.\tPayment Terms'],
  ])('§ 6 is still found when the heading is %s', (_label, heading) => {
    const wo = [
      '5. Timeline and Milestones',
      '\t6\r',
      '\tWeeks 13–16\r',
      heading,
      '6.2 Payment Schedule',
      "Dimagi will pay at the per-meeting rate proposed in the partner's response.",
      '7. Roles and Responsibilities',
    ].join('\r\n');
    const r = checkPaymentUnitMatchesEntityGrain(wo, { pddText: PDD_DAY_GRAIN });
    expect(r.detail).not.toMatch(/not applicable/);
    expect(r.detail).toMatch(/per-meeting/);
  });
});

// ---------------------------------------------------------------------------
// checkRenderedFromTemplate
//
// Regression fixture is the REAL failure: turmeric-market-study/20260828-1108
// shipped a plain synthesized Google Doc as its work order and this suite
// returned `verdict: pass`, 8/8, with the degradation recorded only as prose.
// The excerpt below is verbatim from that artifact.
// ---------------------------------------------------------------------------

/** Verbatim head of the plain doc that shipped on turmeric-market-study. */
const SYNTHESIZED_WO = [
  'WORK ORDER',
  '',
  'WO Number:        [WO Number — to be assigned under MSA]',
  'Opportunity:        Turmeric Market Survey',
  'Date:        2026-08-08',
  'Period of Performance        2026-08-11 to 2026-09-08',
  '',
  'This Work Order is annexed to the Master Services Agreement (MSA) between Dimagi, Inc. ' +
    '("Dimagi") and [Partner Name] (henceforth, referred to as "partner").',
  '',
  'NOTE (render provenance): This Work Order was generated by ACE Phase 1 (pdd-to-work-order) ' +
    'during an autonomous run. The styled Google Docs template (WORK_ORDER_TEMPLATE_ID) was not ' +
    'accessible to the service account at render time, so this document was produced directly ' +
    'from the synthesized contractual content rather than the branded template. Content is ' +
    'complete and reviewable; visual styling (branded tables, bullet formatting) should be ' +
    're-applied when the template is restored.',
  '',
  '1. Background',
].join('\r\n');

/** A template-rendered work order carries boilerplate with no tokens behind it. */
const TEMPLATE_RENDERED_WO = [
  'Work Order Agreement #WO-2026-014',
  'Turmeric Market Survey',
  'Work Order Number',
  '\tWO-2026-014',
  '10. Signatures',
  "IN WITNESS WHEREOF, the parties hereto have caused this Work Order to be executed by their " +
    "authorized agents as of the date first above written, and annexed to the parties' Master " +
    'Services Agreement (MSA) dated __________________.',
  'Subcontractor\tDimagi, Inc.',
  'Name: Amara Okafor\tName: Lucina Tse',
  'Title: Director\tTitle: COO Dimagi, Inc.',
  '245 Main Street, 2nd Floor,',
  'Cambridge, MA 02142',
  '(617) 649-2214; legal@dimagi.com',
  'Cambridge, Massachusetts, USA ｜ Cape Town, South Africa ｜ New Delhi, India ｜ www.dimagi.com',
].join('\r\n');

describe('checkRenderedFromTemplate', () => {
  test('passes a template-rendered work order', () => {
    const r = checkRenderedFromTemplate(TEMPLATE_RENDERED_WO);
    expect(r.pass).toBe(true);
  });

  test('FAILS the real turmeric plain doc that previously scored 8/8', () => {
    const r = checkRenderedFromTemplate(SYNTHESIZED_WO);
    expect(r.pass).toBe(false);
    expect(r.detail).toMatch(/NOT rendered from the branded template/);
  });

  test('names the confession it found', () => {
    const r = checkRenderedFromTemplate(SYNTHESIZED_WO);
    expect(r.detail).toMatch(/render provenance/i);
    expect(r.detail).toMatch(/service-account access excuse/);
  });

  test('tells the fixer NOT to just delete the note', () => {
    // The tempting wrong fix: strip the provenance paragraph and re-run QA
    // green while the document is still an unbranded plain doc.
    const r = checkRenderedFromTemplate(SYNTHESIZED_WO);
    expect(r.auto_fix_hint).toMatch(/do NOT edit the note out/);
    expect(r.auto_fix_hint).toMatch(/the note is a symptom/);
  });

  test('catches a SILENT fallback — one that does not confess', () => {
    // The durable half. Strip every confession phrase from the plain doc and
    // it must still fail, on missing template boilerplate alone. Without this,
    // the check would only ever catch a fallback honest enough to admit itself.
    const silent = SYNTHESIZED_WO.split('\r\n')
      .filter((l) => !l.startsWith('NOTE (render provenance)'))
      .join('\r\n');
    expect(/render\s+provenance/i.test(silent)).toBe(false);
    const r = checkRenderedFromTemplate(silent);
    expect(r.pass).toBe(false);
    expect(r.detail).toMatch(/template-only element/);
  });

  test('lists which template elements are missing', () => {
    const r = checkRenderedFromTemplate('1. Background\r\nSome prose.\r\n10. Signatures');
    expect(r.pass).toBe(false);
    expect(r.detail).toMatch(/Dimagi signatory block/);
    expect(r.detail).toMatch(/Dimagi legal contact line/);
  });

  test('stays export-format independent — the suite invariant (ace#1609)', () => {
    // The office footer was rejected as a fingerprint because it is present in
    // the plain-text fixture and absent from the markdown export of the SAME
    // document. This pins that reasoning: the two chosen fingerprints must
    // agree across both export shapes of a signatures table.
    const plain = 'Subcontractor\tDimagi, Inc.\r\nName: Lucina Tse\r\n(617) 649-2214; legal@dimagi.com';
    const markdown = '| Subcontractor | Dimagi, Inc. |\n| Name: Lucina Tse | (617) 649-2214; legal@dimagi.com |';
    expect(checkRenderedFromTemplate(plain).pass).toBe(true);
    expect(checkRenderedFromTemplate(markdown).pass).toBe(true);
  });

  test('points at the doctor probe rather than guessing at the cause', () => {
    const r = checkRenderedFromTemplate(SYNTHESIZED_WO);
    expect(r.auto_fix_hint).toMatch(/work_order_template_copyable/);
  });

  test('is registered in CHECKS and runs first', () => {
    // Ordering matters for the operator reading a failure: "this is not a
    // template render" explains every other check's result, so it should not
    // be buried at position 14.
    expect(CHECKS[0].id).toBe('rendered_from_template');
  });
});

// ─── commercial_terms_match_solicitation ────────────────────────────
// Real texts from spark-facilitator/20261001-2208: the work order gdoc
// (1BqfZJUc1_Y90Q-5WfMC5whZPeZkt4XN3tQn-jDWXF_s, plain export) and the
// solicitation rows of its decisions.yaml, copied verbatim.
const SPARK_WO = readFileSync(join(FIXTURES, 'spark-20261001-2208-work-order.txt'), 'utf8');
const SPARK_DECISIONS = readFileSync(join(FIXTURES, 'spark-20261001-2208-decisions.yaml'), 'utf8');
const SPARK_DEVICE_CLAUSE =
  'Where a CBF does not, the partner will cost device provision separately in its solicitation response; ' +
  'devices are funded under this Work Order only if Dimagi agrees that cost at contract execution, in addition ' +
  'to the not-to-exceed in section 6.1.';

describe('checkCommercialTermsMatchSolicitation', () => {
  test('FAILS on the real spark work order vs its all-in solicitation row, naming both', () => {
    expect(SPARK_WO).toContain(SPARK_DEVICE_CLAUSE);
    const r = checkCommercialTermsMatchSolicitation(SPARK_WO, { decisionsYaml: SPARK_DECISIONS });
    expect(r.pass).toBe(false);
    expect(r.detail).toContain('cost device provision separately');
    expect(r.detail).toContain('sol-devices-and-system-of-record-2208');
    expect(r.detail).toContain('rate all-in');
    // the superseded row is history; the live row governs
    expect(r.detail).not.toContain('`solicitation-all-in-rate-and-devices`');
    expect(r.auto_fix_hint).toMatch(/all-in/);
  });

  test('passes once the work order follows the solicitation (device clause made all-in)', () => {
    const fixed = SPARK_WO.replace(
      SPARK_DEVICE_CLAUSE,
      'Any device or connectivity cost sits inside the all-in per-meeting rate the partner proposes; there is no separately-funded line.',
    );
    const r = checkCommercialTermsMatchSolicitation(fixed, { decisionsYaml: SPARK_DECISIONS });
    expect(r.pass).toBe(true);
    expect(r.detail).toContain('sol-devices-and-system-of-record-2208');
  });

  test('not applicable (pass) when no solicitation row fixes rate framing or devices yet', () => {
    const r = checkCommercialTermsMatchSolicitation(SPARK_WO, { decisionsYaml: GOOD_DECISIONS });
    expect(r.pass).toBe(true);
    expect(r.detail).toMatch(/not applicable/);
  });

  test('inverse: solicitation says devices costed separately, work order says all-in -> fails', () => {
    const decisions = [
      'schema_version: 6',
      'decisions:',
      '  - id: sol-devices',
      '    ai-default: "Devices costed separately (work order \u00a72)"',
    ].join('\n');
    const wo = 'Payment Terms\nThe rate is all-in: devices and connectivity are included in the per-visit rate.';
    const r = checkCommercialTermsMatchSolicitation(wo, { decisionsYaml: decisions });
    expect(r.pass).toBe(false);
    expect(r.detail).toContain('sol-devices');
  });

  test('"all in-country permissions" is not read as an all-in rate statement', () => {
    const decisions = 'decisions:\n  - id: sol-devices\n    ai-default: "Devices costed separately"\n';
    const r = checkCommercialTermsMatchSolicitation(
      'The partner is responsible for securing all in-country permissions required.',
      { decisionsYaml: decisions },
    );
    expect(r.pass).toBe(true);
  });

  test('is wired into CHECKS and fails the real spark pair through the runner shape', async () => {
    const c = CHECKS.find((x) => x.id === 'commercial_terms_match_solicitation')!;
    expect((await c.run(SPARK_WO, { decisionsYaml: SPARK_DECISIONS })).pass).toBe(false);
  });
});

// ─── currency-aware cap checks (dimagi-internal/ace#2583) ────────────
//
// `total_nte_present` matched the literal string `USD`, so a work order whose
// cap was correctly denominated in the programme's own currency could not
// pass. On `turmeric-market-study-ghana/20261012-1749` (GHS, cap GHS 11,000,
// fully resolved) the only way to satisfy the check was to write `USD 11,000`
// — a ~15x overstatement in a document that gets SIGNED — and
// `advance_contingent_when_cap_unresolved` cascaded off the same miss,
// instructing the producer to declare the resolved cap unresolved. The run
// refused both and halted at 14/16 with every substantive check passing.
//
// The INR repro in the issue body hid the severity: `USD [Set at contract
// execution]` passes via the `[` branch, so only a RESOLVED non-USD cap trips
// it.

/** A PDD § Program Parameters table declaring the programme's currency. */
const pddWithCurrency = (code: string) => `
## Program Parameters

| Parameter | Value |
|---|---|
| opportunity_country | ${code === 'GHS' ? 'GHA' : code === 'INR' ? 'IND' : 'USA'} |
| opportunity_currency | ${code} |
`;

describe('checkTotalNtePresent is currency-aware (ace#2583)', () => {
  const ghana = { pddText: pddWithCurrency('GHS') };

  test('a RESOLVED cap in the programme currency passes — the blocked case', () => {
    const wo = GOOD_WO.replace('USD 2500', 'GHS 11,000');
    const r = checkTotalNtePresent(wo, ghana);
    expect(r.pass).toBe(true);
  });

  test('an UNRESOLVED placeholder in the programme currency still passes', () => {
    const wo = GOOD_WO.replace('USD 2500', 'GHS [Set at contract execution]');
    expect(checkTotalNtePresent(wo, ghana).pass).toBe(true);
  });

  test('a USD work order with no context is unchanged', () => {
    expect(checkTotalNtePresent(GOOD_WO).pass).toBe(true);
    expect(checkTotalNtePresent(GOOD_WO.replace('USD 2500', 'USD [TBD]')).pass).toBe(true);
    expect(checkTotalNtePresent(GOOD_WO.replace('USD 2500', 'USD ')).pass).toBe(false);
  });

  test('a USD work order on a declared USD programme is unchanged', () => {
    const usd = { pddText: pddWithCurrency('USD') };
    expect(checkTotalNtePresent(GOOD_WO, usd).pass).toBe(true);
    expect(checkTotalNtePresent(GOOD_WO.replace('USD 2500', 'USD [TBD]'), usd).pass).toBe(true);
  });

  test('a USD cap on a GHS programme FAILS, and the hint never says to write USD', () => {
    const r = checkTotalNtePresent(GOOD_WO, ghana);
    expect(r.pass).toBe(false);
    expect(r.detail).toMatch(/GHS/);
    expect(r.auto_fix_hint).toMatch(/restate the § 6.1 cap in GHS/);
    // The old hint told the producer to state the commitment as `USD <amount>`.
    // Following it on this run would have written `USD 11,000` for GHS 11,000.
    expect(r.auto_fix_hint).not.toMatch(/state Dimagi's commitment as `USD/);
  });

  test('the original INR repro — `USD [placeholder]` beside INR rates — now FAILS', () => {
    const wo = GOOD_WO.replace('USD 2500', 'USD [Set at contract execution]');
    const r = checkTotalNtePresent(wo, { pddText: pddWithCurrency('INR') });
    expect(r.pass).toBe(false);
    expect(r.detail).toMatch(/no conversion rule/);
  });

  test('a USD cap WITH a stated conversion rule passes (spark-facilitator shape)', () => {
    const wo = GOOD_WO.replace(
      'USD 2500',
      'USD 2500 (MWK amounts converted to USD at the exchange rate the parties agree on the ' +
        'date of each invoice)',
    );
    const r = checkTotalNtePresent(wo, { pddText: pddWithCurrency('MWK') });
    expect(r.pass).toBe(true);
  });

  test('ctx.currency beats the PDD, and an absent/garbled value falls back to USD', () => {
    expect(resolveWorkOrderCurrency({ currency: 'ngn', pddText: pddWithCurrency('GHS') }).code).toBe(
      'NGN',
    );
    expect(resolveWorkOrderCurrency({ pddText: pddWithCurrency('GHS') }).code).toBe('GHS');
    expect(resolveWorkOrderCurrency({}).code).toBe('USD');
    expect(resolveWorkOrderCurrency({ currency: 'rupees' }).code).toBe('USD');
  });

  test('a [PROPOSED] marker on the currency row is stripped, not read as the value', () => {
    const pddText = pddWithCurrency('GHS').replace('| GHS |', '| GHS [PROPOSED] |');
    expect(resolveWorkOrderCurrency({ pddText }).code).toBe('GHS');
  });
});

describe('checkAdvanceContingentWhenCapUnresolved does not cascade off USD (ace#2583)', () => {
  const schedule = (cap: string, extra = '') => `
### 6.1 Total Not-to-Exceed

Dimagi's total financial commitment under this Work Order is ${cap}, not-to-exceed.

### 6.2 Payment Schedule

| # | Milestone | % of Cap | Amount | Trigger | Timing |
|---|---|---|---|---|---|
| 1 | Mobilization advance | 40% | [Amount derived from the agreed cap] | Signature | On execution |
| 2 | Final reconciliation | 60% | [Amount derived from the agreed cap] | Final verified unit | On delivery |
${extra}

## 7. Roles and Responsibilities
`;

  test('a RESOLVED cap in a non-USD currency is resolved — no contingency sentence needed', () => {
    expect(checkAdvanceContingentWhenCapUnresolved(schedule('GHS 11,000')).pass).toBe(true);
    expect(
      checkAdvanceContingentWhenCapUnresolved(schedule('GHS 11,000'), {
        pddText: pddWithCurrency('GHS'),
      }).pass,
    ).toBe(true);
  });

  test('an unrecognised code still resolves when the PDD declares it', () => {
    // `XYZ` is in no country table, so only the programme-currency branch can
    // see it — which is why this check reads that branch as well as the table.
    expect(
      checkAdvanceContingentWhenCapUnresolved(schedule('XYZ 11,000'), { currency: 'XYZ' }).pass,
    ).toBe(true);
  });

  test('an UNRESOLVED non-USD cap with no contingency sentence still fails', () => {
    const r = checkAdvanceContingentWhenCapUnresolved(schedule('GHS [Set at contract execution]'), {
      pddText: pddWithCurrency('GHS'),
    });
    expect(r.pass).toBe(false);
    expect(r.detail).toMatch(/not a signable commitment/);
  });

  test('the USD cases are unchanged', () => {
    expect(checkAdvanceContingentWhenCapUnresolved(schedule('USD 42500')).pass).toBe(true);
    expect(checkAdvanceContingentWhenCapUnresolved(schedule('USD [TBD]')).pass).toBe(false);
    expect(
      checkAdvanceContingentWhenCapUnresolved(
        schedule(
          'USD [TBD]',
          '\nThese percentages are indicative of the agreed split only. No amount is payable ' +
            'under this schedule until the total not-to-exceed in § 6.1 is fixed at contract execution.',
        ),
      ).pass,
    ).toBe(true);
  });
});

describe('a correct GHS work order clears the cap checks through the runner shape (ace#2583)', () => {
  test('both cap checks pass via CHECKS with the PDD in ctx', async () => {
    const wo = GOOD_WO.replace('USD 2500', 'GHS 11,000');
    const ctx = {
      decisionsYaml: GOOD_DECISIONS,
      archetype: 'atomic-visit',
      pddText: pddWithCurrency('GHS'),
    };
    for (const id of ['total_nte_present', 'advance_contingent_when_cap_unresolved']) {
      const c = CHECKS.find((x) => x.id === id)!;
      expect((await c.run(wo, ctx)).pass, `${id} failed on a correct GHS work order`).toBe(true);
    }
  });
});

// ─── annexures_exclude_internal_documents (ace#2906) ────────────────
// The work order is the ONE artifact in a run that is sent to the partner.
// Until 2026-10-14 the template hardcoded
// `Annexure A: Program Design Document — see {{pdd_link}}`, so every work
// order ACE had ever rendered carried a live link to its own internal PDD.
// Caught on tekzal/20261013-2314 — after one had been mailed to a real partner.
describe('checkAnnexuresExcludeInternalDocuments', () => {
  const withAnnexures = (body: string) =>
    ['## Signatures', '', 'signed', '', '## Annexures', '', body, ''].join('\n');

  test('passes on N/A — the sanctioned empty form', () => {
    expect(checkAnnexuresExcludeInternalDocuments(withAnnexures('N/A')).pass).toBe(true);
  });

  test('passes on a legitimate partner-facing annexure', () => {
    expect(
      checkAnnexuresExcludeInternalDocuments(
        withAnnexures("- Annexure A: The partner's costed solicitation response"),
      ).pass,
    ).toBe(true);
  });

  test('fails the exact line the old template hardcoded', () => {
    const r = checkAnnexuresExcludeInternalDocuments(
      withAnnexures(
        '- Annexure A: Program Design Document — see https://docs.google.com/document/d/abc123/edit',
      ),
    );
    expect(r.pass).toBe(false);
    expect(r.detail).toMatch(/Program Design Document/);
    // Must not tell the producer to delete the section — check 1 requires the heading.
    expect(r.auto_fix_hint).toMatch(/do NOT delete the section/i);
  });

  test('fails on the TITLE alone, with no link', () => {
    expect(
      checkAnnexuresExcludeInternalDocuments(
        withAnnexures('- Annexure A: Program Design Document (provided separately)'),
      ).pass,
    ).toBe(false);
  });

  test('fails on a bare Drive link under an innocuous title', () => {
    const r = checkAnnexuresExcludeInternalDocuments(
      withAnnexures('- Annexure A: Reference pack — https://drive.google.com/file/d/xyz/view'),
    );
    expect(r.pass).toBe(false);
    expect(r.detail).toMatch(/live Drive link/);
  });

  test.each([
    ['PDD acronym', '- Annexure A: PDD'],
    ['design document', '- Annexure A: Internal design document'],
    ['technical spec', '- Annexure A: Technical specification'],
    ['run_state', '- Annexure A: run_state.yaml'],
    ['decisions log', '- Annexure A: decisions.yaml'],
    ['eval verdict', '- Annexure A: pdd-to-work-order-eval_verdict.yaml'],
  ])('fails on %s', (_label, line) => {
    expect(checkAnnexuresExcludeInternalDocuments(withAnnexures(line)).pass).toBe(false);
  });

  test('does NOT fire on body prose outside the Annexures section', () => {
    // A contract may legitimately describe the design in its own words; what it
    // must not do is PROMISE to hand the internal document over.
    const wo = [
      '## 1. Background',
      '',
      'The protocol follows the Program Design Document agreed by the parties.',
      '',
      '## Annexures',
      '',
      'N/A',
    ].join('\n');
    expect(checkAnnexuresExcludeInternalDocuments(wo).pass).toBe(true);
  });

  test('stays silent when the heading is absent — that is check 1, not this one', () => {
    // Double-reporting one defect as two blockers sends the producer chasing
    // the wrong fix.
    expect(
      checkAnnexuresExcludeInternalDocuments('## 1. Background\n\nNo annexures heading.').pass,
    ).toBe(true);
  });

  test('scans the gdoc plain-text export shape too', () => {
    const wo = [
      '\tAnnexures',
      '* Annexure A: Program Design Document — see https://docs.google.com/document/d/x/edit',
    ].join('\n');
    expect(checkAnnexuresExcludeInternalDocuments(wo).pass).toBe(false);
  });

  test('is registered in CHECKS', () => {
    expect(CHECKS.map((c) => c.id)).toContain('annexures_exclude_internal_documents');
  });

  // ─── Negative control: the REAL document that caused this check ───
  // Not a literal typed beside the assertion — these two files are the
  // plain-text Drive exports of the two revisions of the work order on run
  // `tekzal/20261013-2314`, captured 2026-10-14.
  //
  //   rev1 — rendered from the pre-fix template, MAILED to the partner at
  //          hello@tekzal.com, carrying a live link to ACE's internal PDD.
  //   rev2 — regenerated after the operator struck the line in review
  //          ("this doesn't need to be shared with the implementing partner.
  //          This is Dimagi internal only").
  describe('against the real tekzal/20261013-2314 exports', () => {
    const fixture = (n: string) => readFileSync(join(FIXTURES, n), 'utf8');

    test('rev1 — the mailed document — is caught', () => {
      const r = checkAnnexuresExcludeInternalDocuments(
        fixture('tekzal-20261013-2314-work-order-rev1-leaked.txt'),
      );
      expect(r.pass).toBe(false);
      expect(r.detail).toMatch(/Program Design Document/);
      expect(r.detail).toMatch(/live Drive link/);
    });

    test('rev2 — section DELETED — is check 1’s failure, not this one', () => {
      // rev2 removed the whole § Annexures section, which is why the run
      // showed pdd-to-work-order-qa 15/16 "missing required section(s):
      // § Annexures" on a document that was otherwise correct. That
      // collision is the reason the sanctioned empty form is the single
      // line `N/A` with the heading kept, rather than deletion.
      const wo = fixture('tekzal-20261013-2314-work-order-rev2-fixed.txt');
      expect(checkAnnexuresExcludeInternalDocuments(wo).pass).toBe(true);
      expect(checkAllRequiredSectionsPresent(wo).pass).toBe(false);
      expect(checkAllRequiredSectionsPresent(wo).detail).toMatch(/Annexures/);
    });

    test('the same document with the heading restored and N/A passes BOTH', () => {
      const wo =
        fixture('tekzal-20261013-2314-work-order-rev2-fixed.txt') + '\n\tAnnexures\nN/A\n';
      expect(checkAnnexuresExcludeInternalDocuments(wo).pass).toBe(true);
      expect(checkAllRequiredSectionsPresent(wo).pass).toBe(true);
    });
  });
});

describe('checkNoDenyListedParty (ace#3190)', () => {
  const confidentialityYaml = 'llo_facing_deny_list: [GiveDirectly, Give Directly, GD]\n';

  test('negative control: a work order lifting the PDD funder paragraph fails', () => {
    const wo = GOOD_WO + '\nThis programme is funded by Give Directly through Dimagi.\n';
    const r = checkNoDenyListedParty(wo, { confidentialityYaml });
    expect(r.pass).toBe(false);
    expect(r.detail).toContain('Give Directly');
  });

  test('positive control: the good fixture passes against the connect-fi deny list', () => {
    expect(checkNoDenyListedParty(GOOD_WO, { confidentialityYaml }).pass).toBe(true);
  });

  test('positive control: "budget" and "GDP" do not trip the GD token', () => {
    const wo = '6. Payment Terms\nThe budget is fixed; GDP figures are context only.\n';
    expect(checkNoDenyListedParty(wo, { confidentialityYaml }).pass).toBe(true);
  });

  test('no confidentiality.yaml in ctx is a no-op pass', () => {
    const r = checkNoDenyListedParty('funded by GiveDirectly', {});
    expect(r.pass).toBe(true);
    expect(r.detail).toMatch(/not applicable/);
  });

  test('is registered in CHECKS and reads ctx.confidentialityYaml', () => {
    const c = CHECKS.find((x) => x.id === 'no_deny_listed_party');
    expect(c).toBeDefined();
    expect((c!.run('funded by GiveDirectly', { confidentialityYaml }) as { pass: boolean }).pass).toBe(false);
  });
});

// ─── tekzal Round 1 internal-consistency checks ──────────────────────
//
// Both fixtures below reproduce the defect the partner logged, with the real
// numbers. A check that passes the document which caused the blocker is not
// checking anything.

describe('dates_inside_period_of_performance (tekzal Round 1 item 2)', () => {
  const header = (period: string) =>
    `| Work Order Number | 1 |\n|---|---|\n| Period of Performance | ${period} |\n\n`;

  test('fails when a committed date falls after the period ends', () => {
    // Round 1: the period ended 2026-11-13; fifteen business days of review
    // from the Week 3 submission closed 2026-11-23, and the advance was not
    // payable until 2026-12-09.
    const wo =
      header('2026-10-13 to 2026-11-13') +
      '## 1. Background\n\nBody.\n\n' +
      '## 5. Deliverables and Deadlines\n\n| Deliverable | Due |\n|---|---|\n' +
      '| Final reconciliation | 2026-11-23 |\n| Advance payable | 2026-12-09 |\n';
    const r = checkDatesInsidePeriodOfPerformance(wo);
    expect(r.pass).toBe(false);
    expect(r.detail).toMatch(/2026-11-23/);
    expect(r.detail).toMatch(/2026-12-09/);
  });

  test('passes when every committed date is inside the period', () => {
    const wo =
      header('2026-10-13 to 2026-12-31') +
      '## 1. Background\n\nBody.\n\n' +
      '## 5. Deliverables and Deadlines\n\n| Deliverable | Due |\n|---|---|\n' +
      '| Final reconciliation | 2026-11-23 |\n';
    expect(checkDatesInsidePeriodOfPerformance(wo).pass).toBe(true);
  });

  test('ignores the header, so a Work Order Date before the period is fine', () => {
    // The contract is drawn before the work starts. Flagging that would fail
    // every work order ever written.
    const wo =
      '| Work Order Date | 2026-10-01 |\n|---|---|\n' +
      '| Period of Performance | 2026-10-13 to 2026-11-13 |\n\n' +
      '## 1. Background\n\nNo dates here.\n';
    expect(checkDatesInsidePeriodOfPerformance(wo).pass).toBe(true);
  });

  test('ignores the header on the mandated text/plain export too (ace#3556)', () => {
    // Shape captured from bednet-check-2-visit/20261202-1251 (`cat -A`): a Drive
    // plain-text export has no `#` markers, the § 1 heading arrives as
    // `\t1. Background`, and lines end in CRLF. The `#`-only body-start search
    // missed it, so the header's Work Order Date was scanned and failed QA.
    const wo =
      '\tWork Order Date\r\n\t2026-12-02\r\n' +
      '\tPeriod of Performance\r\n\t2026-12-07 to 2027-01-17\r\n' +
      '\t1. Background\r\nNo dates here.\r\n' +
      '\t5. Deliverables and Deadlines\r\nFinal report due 2027-01-15.\r\n';
    const r = checkDatesInsidePeriodOfPerformance(wo);
    expect(r.detail).toMatch(/2026-12-07\.\.2027-01-17/);
    expect(r.pass).toBe(true);
  });

  test('still scans the plain-text body for dates outside the period (ace#3556)', () => {
    const wo =
      '\tWork Order Date\r\n\t2026-12-02\r\n' +
      '\tPeriod of Performance\r\n\t2026-12-07 to 2027-01-17\r\n' +
      '\t1. Background\r\nBody.\r\n' +
      '\t5. Deliverables and Deadlines\r\nFinal report due 2027-02-01.\r\n';
    const r = checkDatesInsidePeriodOfPerformance(wo);
    expect(r.pass).toBe(false);
    expect(r.detail).toMatch(/2027-02-01/);
    expect(r.detail).not.toMatch(/2026-12-02/);
  });

  test('no-ops on the sanctioned bracketed period rather than inventing a range', () => {
    const wo =
      header('[Start and end dates set at award]') +
      '## 1. Background\n\nDelivery due 2027-03-01.\n';
    const r = checkDatesInsidePeriodOfPerformance(wo);
    expect(r.pass, 'a pre-partner draft has no range to compare against').toBe(true);
  });
});

describe('cross_references_resolve (tekzal Round 1 item 7)', () => {
  test('fails on a reference to a section the document does not have', () => {
    const wo = '## 4. Deliverables\n\nSee Section 12.4 for the schedule.\n';
    const r = checkCrossReferencesResolve(wo);
    expect(r.pass).toBe(false);
    expect(r.detail).toMatch(/12\.4/);
  });

  test('accepts a reference to a parent section satisfied by a subsection', () => {
    // "§ 6" is a real reference when the document has § 6.1 and § 6.2 but no
    // bare "## 6." heading. Treating that as dangling would fire on the
    // commonest citation form in the template.
    const wo = '## 6.1 Total\n\nText.\n\n## 6.2 Schedule\n\nAs set out in Section 6.\n';
    expect(checkCrossReferencesResolve(wo).pass).toBe(true);
  });

  test('accepts § notation and resolves it the same way', () => {
    const wo = '## 4.1 Primary\n\nText.\n\n## 6. Payment\n\nPer § 4.1 above.\n';
    expect(checkCrossReferencesResolve(wo).pass).toBe(true);
  });
});

// ─── Grounded controls: the captured Round 1 work order ──────────────
//
// `test/fixtures/tekzal-round-1/work-order.txt` is the real Drive export of the
// contract tekzal was asked to sign. It is here because the two checks below
// behaved differently against it than against literals typed beside them:
// `cross_references_resolve` found ZERO headings in it and returned a clean pass
// over the whole document, because the plain-text export carries no `##` markers
// at all (the ace#1609 class). The literal fixtures agreed with the bug.

describe('the two internal-consistency checks against the real Round 1 export', () => {
  const REAL_WO = readFileSync(
    join(__dirname, '..', '..', 'fixtures', 'tekzal-round-1', 'work-order.txt'),
    'utf8',
  );

  test('cross_references_resolve finds the plain-text export’s headings', () => {
    const r = checkCrossReferencesResolve(REAL_WO);
    // The ratchet: if a future edit reintroduces a `#`-only heading pattern this
    // drops back to "no numbered headings found" and passes everything.
    expect(r.detail).toMatch(/\d+ sections/);
    expect(r.detail).not.toMatch(/no numbered headings/);
    expect(r.pass).toBe(true);
  });

  test('dates_inside_period_of_performance reads the real period and passes it', () => {
    // Documents the LIMIT rather than claiming a catch: Round 1's deadline
    // defect was derived (a review window counted forward), not written, so a
    // literal scan cannot see it. What this asserts is that the check parsed the
    // real period instead of silently skipping.
    const r = checkDatesInsidePeriodOfPerformance(REAL_WO);
    expect(r.detail).toMatch(/2026-10-13\.\.2026-11-13/);
    expect(r.pass).toBe(true);
  });
});

// ─── approvals_stay_generic (ace#3557) ───────────────────────────────

describe('checkApprovalsStayGeneric (ace#3557)', () => {
  const GENERIC = 'The partner will take all required approvals from respective authorities for smooth deployment.';

  test('fails the verbatim bednet-check-2-visit/20261202-1251 render', () => {
    const wo = [
      '8.1 Permissions',
      'The partner is responsible for securing all in-country permissions required to conduct the field activities, including:',
      `* ${GENERIC}`,
      'The partner will provide Dimagi with copies of all written permissions or notifications obtained.',
      '8.2 Ethics',
      'Ethics text.',
    ].join('\n');
    const r = checkApprovalsStayGeneric(wo);
    expect(r.pass).toBe(false);
    expect(r.detail).toContain('copies');
    expect(r.detail).toContain('including:');
  });

  test('passes the hand-fixed render (generic line, no copies, no including:)', () => {
    const wo = ['8.1 Permissions', 'The partner owns the approvals process for this work:', `* ${GENERIC}`, '8.2 Ethics', 'x'].join('\n');
    expect(checkApprovalsStayGeneric(wo).pass).toBe(true);
  });

  test('fails a list of named permissions', () => {
    const wo = ['### 8.1 Permissions', '', '* Market permission from the district', '* Police clearance', '', '### 8.2 Ethics'].join('\n');
    const r = checkApprovalsStayGeneric(wo);
    expect(r.pass).toBe(false);
    expect(r.detail).toContain('2 items');
  });

  test('scope stops at § 8.2: a copies sentence elsewhere does not fire', () => {
    const wo = ['8.1 Permissions', `* ${GENERIC}`, '8.2 Ethics', 'Keep copies of approvals on file.'].join('\n');
    expect(checkApprovalsStayGeneric(wo).pass).toBe(true);
  });

  test('no § 8.1 heading is a pass (all_required_sections_present owns it)', () => {
    expect(checkApprovalsStayGeneric('Background\nnothing').pass).toBe(true);
  });

  test('the repo template mirror § 8.1, rendered with the generic line, passes', () => {
    const tpl = readFileSync(join(__dirname, '../../../templates/work-order-template.md'), 'utf8');
    expect(tpl).not.toMatch(/copies of all written permissions/i);
    expect(tpl).not.toMatch(/in-country permissions required to conduct the field activities, including:/i);
    expect(checkApprovalsStayGeneric(tpl.replace('{{permissions_body}}', `* ${GENERIC}`)).pass).toBe(true);
  });
});
