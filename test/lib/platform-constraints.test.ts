/**
 * The day-1 Connect platform-constraint check (ace#3036 follow-up).
 *
 * The kaduna fixture is a VERBATIM excerpt of the real Phase 1 PDD of
 * kaduna-graduation/20261015-1411 — the run whose role-gated Learn app (9 FLW +
 * 5 enumerator modules) Connect could never complete. It must FAIL at Phase 1.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { DecisionRowStrictSchema } from '../../lib/decisions-schema';
import {
  checkPlatformConstraints,
  deriveFacts,
  findingToDecisionRow,
  loadPlatformConstraints,
  parseDeliverUnitMap,
  validatePlatformConstraints,
  type PlatformConstraintsConfig,
} from '../../lib/platform-constraints';
import { findUkSpellings } from '../../lib/us-spelling';
import { extractArchetype, programParametersFromPdd } from '../../skills/idea-to-pdd-qa/checks';

const KADUNA = readFileSync(
  fileURLToPath(new URL('../fixtures/platform-constraints/kaduna-graduation-20261015-1411-pdd.md', import.meta.url)),
  'utf8',
);
const CLEAN = readFileSync(fileURLToPath(new URL('../fixtures/ACE-PDD-Pass-001/pdd.md', import.meta.url)), 'utf8');

function params(rows: Record<string, string>): Map<string, string> {
  return new Map(Object.entries(rows));
}

const ids = (m: Map<string, string>, archetype?: string) => checkPlatformConstraints(m, archetype).map((f) => f.rule.id);

describe('config/platform-constraints.yaml', () => {
  const cfg = loadPlatformConstraints();

  it('is structurally valid and every rule cites Connect at the pinned sha', () => {
    expect(() => validatePlatformConstraints(cfg)).not.toThrow();
    for (const r of cfg.rules) {
      for (const s of r.source) expect(s).toMatch(new RegExp(`^dimagi/commcare-connect@${cfg.connect_sha}:commcare_connect/\\S+\\.py:\\d+(-\\d+)?$`));
    }
  });

  it('encodes the brief\'s platform facts', () => {
    expect(cfg.rules.map((r) => r.id)).toEqual(
      expect.arrayContaining([
        'learn-completion-counts-every-module',
        'learn-modules-never-deleted',
        'one-active-opportunity-per-app',
        'deliver-unit-needs-payment-unit',
        'optional-only-payment-unit-never-completes',
        'daily-cap-per-payment-unit',
        'visits-before-start-are-trial',
        'repeat-visit-same-entity-is-duplicate',
        'budget-funds-claims-in-order',
        'passing-score-is-per-app',
        'verification-flags-off-under-auto-verify',
      ]),
    );
  });

  it('writes every human-read field in US spelling (ace#3558; skills/_terminology.md)', () => {
    const hits: string[] = [];
    for (const r of cfg.rules) {
      const fields = { fact: r.fact, question: r.question, plain_question: r.plain_question, plain: r.plain, remedy: r.remedy, options: r.options.join('\n') };
      for (const [k, v] of Object.entries(fields)) {
        for (const f of findUkSpellings(v)) hits.push(`${r.id}.${k}: ${f.word} -> ${f.suggestion}`);
      }
    }
    expect(hits).toEqual([]);
  });

  it('rejects a recommended_when outside options or over an unknown fact', () => {
    const rule = cfg.rules[0];
    const bad: PlatformConstraintsConfig = {
      connect_sha: 'c7409bd35',
      rules: [{ ...rule, recommended_when: [{ when: { fact: 'made_up', op: 'truthy' }, recommended: 'nope' }] }],
    };
    expect(() => validatePlatformConstraints(bad)).toThrow(/recommended_when\[0\] unknown fact "made_up".*\n.*recommended_when\[0\] recommended must be one of options/s);
  });

  it('rejects an uncited rule, an unknown fact and a recommended outside options', () => {
    const bad: PlatformConstraintsConfig = {
      connect_sha: 'c7409bd35',
      rules: [{ ...cfg.rules[0], source: ['models.py says so'], recommended: 'nope', when: { fact: 'made_up', op: 'truthy' } }],
    };
    expect(() => validatePlatformConstraints(bad)).toThrow(/not <owner>\/<repo>@<sha>.*\n.*recommended.*\n.*unknown fact "made_up"/s);
  });
});


describe('the real PDDs', () => {
  it('kaduna (verbatim Program Parameters) trips the multi-role Learn rule', () => {
    const findings = checkPlatformConstraints(programParametersFromPdd(KADUNA), extractArchetype(KADUNA));
    expect(findings.map((f) => f.rule.id)).toContain('learn-module-visibility-undeclared-multi-role');
    expect(findings.map((f) => f.severity)).toContain('blocker');
  });

  it('the clean PDD has no blocker; its only finding is the verification-flags warn it genuinely earns', () => {
    // Pass-001 asks for `photo_required, gps_within_radius` — both are checks
    // Connect clears under automatic visit verification (ace#3138).
    const findings = checkPlatformConstraints(programParametersFromPdd(CLEAN), extractArchetype(CLEAN));
    expect(findings.map((f) => f.rule.id)).toEqual(['verification-flags-off-under-auto-verify']);
    expect(findings.every((f) => f.severity === 'warn')).toBe(true);
  });
});

describe('each rule fires on its predicate and only there', () => {
  it('fractional payment amounts', () => {
    expect(ids(params({ payment_rate_min: '1.50 [PROPOSED]' }))).toContain('payment-amounts-whole-units');
    expect(ids(params({ payment_rate_min: '1,500 [PROPOSED]' }))).not.toContain('payment-amounts-whole-units');
  });

  it('daily cap of zero / per payment unit', () => {
    expect(ids(params({ daily_cap_per_flw: '0' }))).toContain('daily-cap-at-least-one');
    expect(ids(params({ daily_cap_per_flw: '5', payment_unit_count: '3' }))).toContain('daily-cap-per-payment-unit');
    expect(ids(params({ daily_cap_per_flw: '5' }))).toEqual([]);
  });

  it('optional deliver units', () => {
    expect(parseDeliverUnitMap('visit: hh_visit, photo?; followup: fu?')).toEqual(
      new Map([
        ['visit', [{ form: 'hh_visit', optional: false }, { form: 'photo', optional: true }]],
        ['followup', [{ form: 'fu', optional: true }]],
      ]),
    );
    const found = ids(params({ deliver_unit_map: 'visit: hh_visit, photo?; followup: fu?' }));
    expect(found).toContain('optional-only-payment-unit-never-completes');
    expect(found).toContain('optional-deliver-units-are-any-of');
  });

  it('unpaid deliver forms', () => {
    expect(ids(params({ unpaid_deliver_forms: 'group formation, referral' }))).toContain('deliver-unit-needs-payment-unit');
    expect(ids(params({ unpaid_deliver_forms: 'none' }))).toEqual([]);
  });

  it('repeat visits to one entity id on a longitudinal PDD', () => {
    expect(ids(params({ entity_id_grain: 'household id' }), 'longitudinal-visits')).toContain('repeat-visit-same-entity-is-duplicate');
    expect(ids(params({ entity_id_grain: 'participant id + scheduled month' }), 'longitudinal-visits')).toEqual([]);
    expect(ids(params({ entity_id_grain: 'household id' }), 'atomic-visit')).toEqual([]);
  });

  it('paid work before the start date', () => {
    expect(ids(params({ opportunity_start_date: '2026-11-01', payment_unit_start_date: '2026-12-01' }))).toContain('visits-before-start-are-trial');
    expect(ids(params({ paid_work_before_start: 'yes' }))).toContain('visits-before-start-are-trial');
  });

  it('budget below the cohort\'s reserved claims', () => {
    expect(ids(params({ total_budget: '1000', flw_payment_per_visit: '100', llo_payment_per_visit: '10', campaign_target_visits: '20' }))).toContain(
      'budget-funds-claims-in-order',
    );
    // kaduna's own arithmetic: 2132 x (1000 + 100) = 2345200 exactly
    expect(ids(params({ total_budget: '2345200', flw_payment_per_visit: '1000', llo_payment_per_visit: '100', campaign_target_visits: '2132' }))).toEqual([]);
  });

  it('a pass mark per role', () => {
    expect(ids(params({ learn_passing_score: '80 for FLWs, 70 for enumerators' }))).toContain('passing-score-is-per-app');
    expect(ids(params({ learn_passing_score: '80' }))).toEqual([]);
  });

  it('reused Learn app', () => {
    expect(ids(params({ learn_app_source: 'reuse the 2025 cohort app' }))).toContain('learn-modules-never-deleted');
  });

  it('a Connect GPS / duplicate / distance / photo check under automatic visit verification (ace#3138)', () => {
    const rule = 'verification-flags-off-under-auto-verify';
    // bednet-check-2-visit/20261018-0554, verbatim § Program Parameters value.
    const bednet =
      'form_field_rules: consent_confirmed = yes on the Follow-Up Visit deliver unit (R3); gps: attempt per brief, ' +
      'expected to be refused under automatic visit verification (not reported as configured); no photo or attachment check';
    expect(ids(params({ verification_flags: bednet }))).toContain(rule);
    expect(ids(params({ verification_flags: 'photo_required, gps_within_radius' }))).toContain(rule);
    expect(ids(params({ verification_flags: 'duplicate flag on; minimum distance 100 m' }))).toContain(rule);
    expect(ids(params({ verification_flags: 'check attachments on the visit unit' }))).toContain(rule);
    // No fire: form-field rules and duration survive automatic verification;
    // a self-negating clause declares the check off; an absent row is no request.
    expect(ids(params({ verification_flags: 'form_field_rules: consent_confirmed = yes' }))).not.toContain(rule);
    expect(ids(params({ verification_flags: 'no photo check' }))).not.toContain(rule);
    expect(ids(params({ verification_flags: 'no photo or attachment check; duplicate flag off' }))).not.toContain(rule);
    expect(ids(params({ verification_flags: 'form_field_rules: household_location_captured = yes; duration 5 min' }))).not.toContain(rule);
    expect(ids(params({ verification_flags: 'none' }))).not.toContain(rule);
    expect(deriveFacts(params({})).verification_flags_request_auto_verify_cleared).toBeUndefined();
  });

  it('derives two roles from a role property even without worker_roles', () => {
    expect(deriveFacts(params({ role_property: 'worker role on the HQ user' })).worker_role_count).toBe(2);
    expect(deriveFacts(params({})).worker_role_count).toBe(1);
  });
});

describe('the repeat-visit default follows the design (ace#3558)', () => {
  const RULE = 'repeat-visit-same-entity-is-duplicate';
  const ONCE = 'One paid visit per entity, stopped in the app or by a form rule';
  const PERIOD_KEY = 'Add a period or visit number to the key';
  const aiDefault = (rows: Record<string, string>) => {
    const f = checkPlatformConstraints(params(rows), 'longitudinal-visits').find((x) => x.rule.id === RULE);
    expect(f, 'rule should fire').toBeDefined();
    return findingToDecisionRow(f!)['ai-default'];
  };
  // bednet-check-2-visit/20261202-1251, verbatim grain: one paid follow-up per
  // household, repeats stopped by closing the case.
  const BEDNET_GRAIN = 'household case id (read into the follow-up form via case-ref)';

  it('a once-per-entity design defaults to the one-paid-visit stop, not a period key', () => {
    expect(aiDefault({ entity_id_grain: BEDNET_GRAIN, payment_unit_count: '1', paid_visits_per_entity: '1' })).toBe(ONCE);
    expect(aiDefault({ entity_id_grain: BEDNET_GRAIN, paid_visits_per_entity: 'once (case closes on the paid follow-up)' })).toBe(ONCE);
    expect(aiDefault({ entity_id_grain: BEDNET_GRAIN, payment_rate_unit: 'verified follow-up, paid once per household' })).toBe(ONCE);
  });

  it('a pay-every-repeat design, or one the PDD leaves unsettled, keeps the period-key default', () => {
    expect(aiDefault({ entity_id_grain: 'participant id', paid_visits_per_entity: 'every' })).toBe(PERIOD_KEY);
    expect(aiDefault({ entity_id_grain: 'participant id', paid_visits_per_entity: '6' })).toBe(PERIOD_KEY);
    expect(aiDefault({ entity_id_grain: 'participant id', payment_rate_unit: 'once per participant per month' })).toBe(PERIOD_KEY);
    // payment_unit_count = 1 is NOT a once-per-entity signal: one unit paid monthly is common.
    expect(aiDefault({ entity_id_grain: BEDNET_GRAIN, payment_unit_count: '1' })).toBe(PERIOD_KEY);
  });

  it('derives pays_once_per_entity only when the PDD says so', () => {
    expect(deriveFacts(params({})).pays_once_per_entity).toBeUndefined();
    expect(deriveFacts(params({ paid_visits_per_entity: '1' })).pays_once_per_entity).toBe(true);
    expect(deriveFacts(params({ paid_visits_per_entity: 'every repeat visit' })).pays_once_per_entity).toBe(false);
  });
});

describe('findings become decision rows', () => {
  it('every rule\'s row is a valid strict decision row, already resolved from source', () => {
    for (const rule of loadPlatformConstraints().rules) {
      const row = findingToDecisionRow({ rule, severity: rule.severity, evidence: {} });
      const parsed = DecisionRowStrictSchema.safeParse(row);
      expect(parsed.success, `${rule.id}: ${parsed.success ? '' : JSON.stringify(parsed.error.issues)}`).toBe(true);
      expect(row).toMatchObject({ kind: 'platform-behaviour', resolved_by: 'source', options: rule.options, 'ai-default': rule.recommended });
      expect(row.review_ask).toBe(rule.severity === 'blocker' ? 'required-before' : 'recommended-confirmation');
    }
  });
});

