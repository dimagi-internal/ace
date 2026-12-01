/**
 * `lib/test-seed-plan.ts` — reading the Phase 3 test seed plan and turning an
 * HQ read-back into the Phase 6 pre-boot verdict (ace#3386).
 *
 * The fixture is the REAL plan from kaduna-graduation/20261105-1840
 * (`3-commcare/test-seed-plan.md`, read from Drive 2026-12-01), the run whose
 * Deliver smoke booted a device and died looking for `… TEST HH 1A-5`, a case
 * nothing had created.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  buildCaseV2Create,
  parseTestSeedPlan,
  planSeedWaves,
  resolveSeedPresence,
  splitCsvLine,
} from '../../lib/test-seed-plan.js';

const REAL = readFileSync(
  join(__dirname, '..', 'fixtures', 'test-seed-plan', 'kaduna-graduation-20261105-1840.md'),
  'utf8',
);

describe('parseTestSeedPlan on the real kaduna-graduation plan', () => {
  const plan = parseTestSeedPlan(REAL);
  const ids = plan.cases.map((c) => c.external_id);

  it('reads every creation row and only creation rows', () => {
    expect(ids).toEqual([
      'KG2-C-1A-1', 'KG2-C-1A-2', 'KG2-C-1B-1',
      'KG2-HH-1A-3', 'KG2-HH-1A-5', 'KG2-HH-1B-5',
      'KG2-HH-1A-6-P1', 'KG2-HH-1A-6-P2', 'KG2-HH-2A-1-P1',
      'KG2-G-1A-1', 'KG2-G-1A-2', 'KG2-G-1B-1',
      'KG2-B-1A-1', 'KG2-B-1A-2', 'KG2-B-1B-1',
      'KG2-T-P1-1', 'KG2-T-P2-1', 'KG2-T-P2-2',
    ]);
  });

  it('skips the blank import template (not an `## Import N:` section)', () => {
    expect(plan.cases.some((c) => c.section.toLowerCase().includes('template'))).toBe(false);
  });

  it('assigns case types from the heading, in order, for a two-block section', () => {
    const byId = new Map(plan.cases.map((c) => [c.external_id, c]));
    expect(byId.get('KG2-HH-1A-5')!.case_type).toBe('household');
    expect(byId.get('KG2-HH-1A-6-P1')!.case_type).toBe('participant');
    expect(byId.get('KG2-G-1A-1')!.case_type).toBe('group');
    expect(byId.get('KG2-B-1A-1')!.case_type).toBe('business_group');
    expect(byId.get('KG2-T-P1-1')!.case_type).toBe('transfer');
  });

  it('keeps the smoke household the recipe selects, with its owner and parentage', () => {
    const hh = plan.cases.find((c) => c.external_id === 'KG2-HH-1A-5')!;
    expect(hh.case_name).toBe('Kaduna graduation v0.2 TEST HH 1A-5');
    expect(hh.owner_id).toBe('8e92fcbab72b46768780d3dba355adb0');
    expect(hh.properties).toMatchObject({ selected: 'yes', household_status: 'eligibility_done' });
    expect(hh.properties).not.toHaveProperty('name');
    expect(hh.properties).not.toHaveProperty('owner_id');
    expect(hh.properties).not.toHaveProperty('enrollment_household_done'); // empty cell → not sent
    const p = plan.cases.find((c) => c.external_id === 'KG2-HH-1A-6-P1')!;
    expect(p.parent_external_id).toBe('KG2-HH-1A-6');
    expect(p.relationship).toBe('child');
    expect(p.properties).not.toHaveProperty('parent_external_id');
  });

  it('lists the update-only blocks (selected flag, account details, tranche, outcome) as not seeded', () => {
    expect(plan.update_blocks.map((b) => b.header.slice(0, 2).join(','))).toEqual([
      'external_id,selected',
      'external_id,bank_name',
      'external_id,tranche1_date_sent',
      'external_id,tranche1_received_confirmed',
      'external_id,baseline_done',
    ]);
  });

  it('orders parents before children: groups before business groups', () => {
    const waves = planSeedWaves(plan.cases).map((w) => w.map((c) => c.external_id));
    expect(waves[0]).toContain('KG2-G-1A-1');
    expect(waves[1]).toEqual(['KG2-B-1A-1', 'KG2-B-1A-2', 'KG2-B-1B-1']);
    // The participants' parent KG2-HH-1A-6 is described only in prose, so it
    // is not a plan row; the participants sit in wave 0 and the seeder blocks them.
    expect(waves[0]).toContain('KG2-HH-1A-6-P1');
  });
});

describe('planSeedWaves', () => {
  const mk = (external_id: string, parent?: string) => ({
    external_id, case_type: parent ? 'participant' : 'household', case_name: external_id, owner_id: 'loc',
    properties: {}, section: 's', ...(parent ? { parent_external_id: parent, relationship: 'child' as const } : {}),
  });

  it('puts households first even when the plan lists children first', () => {
    const waves = planSeedWaves([mk('P1', 'H1'), mk('H1'), mk('X1', 'P1')]);
    expect(waves.map((w) => w.map((c) => c.external_id))).toEqual([['H1'], ['P1'], ['X1']]);
  });

  it('refuses a parent cycle', () => {
    expect(() => planSeedWaves([mk('A', 'B'), mk('B', 'A')])).toThrow(/cycle/);
  });
});

describe('buildCaseV2Create', () => {
  it('builds the exact item shape the Case API v2 took on kaduna-graduation', () => {
    const plan = parseTestSeedPlan(REAL);
    const p = plan.cases.find((c) => c.external_id === 'KG2-HH-1A-6-P1')!;
    const item = buildCaseV2Create(p, { case_id: 'hh-case-1', case_type: 'household' });
    expect(Object.keys(item).sort()).toEqual(['case_name', 'case_type', 'create', 'external_id', 'indices', 'owner_id', 'properties']);
    expect(item.create).toBe(true);
    expect(item.indices).toEqual({ parent: { case_id: 'hh-case-1', case_type: 'household', relationship: 'child' } });
    for (const v of Object.values(item.properties)) expect(typeof v).toBe('string');
  });

  it('refuses a child with no resolved parent rather than creating an orphan', () => {
    const plan = parseTestSeedPlan(REAL);
    const p = plan.cases.find((c) => c.external_id === 'KG2-HH-1A-6-P1')!;
    expect(() => buildCaseV2Create(p)).toThrow(/no parent case_id/);
  });
});

describe('resolveSeedPresence — the pre-boot verdict', () => {
  const plan = parseTestSeedPlan(REAL);

  it('is seed-missing, naming the smoke household, when nothing was loaded (the observed run)', () => {
    const r = resolveSeedPresence(plan, []);
    expect(r.status).toBe('incomplete');
    if (r.status !== 'incomplete') return;
    expect(r.reason).toBe('seed-missing');
    expect(r.missing).toHaveLength(plan.cases.length);
    expect(r.remediation).toContain('KG2-HH-1A-5');
    expect(r.remediation).toContain('Kaduna graduation v0.2 TEST HH 1A-5');
    expect(r.remediation).toContain('commcare_seed_cases');
  });

  it('names only the cases still absent', () => {
    const present = plan.cases.map((c) => c.external_id).filter((id) => !id.startsWith('KG2-HH-1A-6-P'));
    const r = resolveSeedPresence(plan, present);
    expect(r.status === 'incomplete' && r.missing.map((m) => m.external_id)).toEqual(['KG2-HH-1A-6-P1', 'KG2-HH-1A-6-P2']);
  });

  it('is ok when every planned case is present', () => {
    expect(resolveSeedPresence(plan, plan.cases.map((c) => c.external_id))).toEqual({ status: 'ok', checked: plan.cases.length });
  });
});

describe('parse edge cases', () => {
  it('splits quoted CSV cells', () => {
    expect(splitCsvLine('a,"b, c","d ""e"""')).toEqual(['a', 'b, c', 'd "e"']);
  });

  it('refuses a creation block in a section that names no case type', () => {
    const md = '## Import 1: households\n\n```\nexternal_id,name,owner_id\nH1,HH 1,loc\n```\n';
    expect(() => parseTestSeedPlan(md)).toThrow(/names no `case type`/);
  });

  it('refuses a duplicated external_id', () => {
    const md = '## Import 1: households (case type `household`)\n\n```\nexternal_id,name,owner_id\nH1,HH 1,loc\nH1,HH 1b,loc\n```\n';
    expect(() => parseTestSeedPlan(md)).toThrow(/appears twice/);
  });
});
