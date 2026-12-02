import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { lintLabel, lintRegistryLabels, registryLabelSites, yesNoFields } from '../../lib/registry-label-clarity';
import { checkRegistryAuthoring, registryQAOutcomes, type RegistryDocs } from '../../lib/semantic-registry-authoring';

// ace#3619 (evidence in ace#3615) — bednet-check-2-visit/20261202-1251. The
// fixture is that run's 7-synthetic/semantic-registry-author_registry.json,
// verbatim from Drive. Its QA passed 14/14, then canopy's DDD judge held scene
// clarity down on "Still agrees" (the consent flag) and "Gap under 3 days"
// (findings s3.clarity.1, s1.clarity.3) and the loop stopped without converging.

const fixture = (name: string) =>
  JSON.parse(readFileSync(join(__dirname, `../fixtures/cascade/${name}.json`), 'utf8')) as RegistryDocs;
const BEDNET = 'bednet-check-2-visit-20261202-1251-registry';

describe('lintRegistryLabels on the real bednet registry', () => {
  const r = lintRegistryLabels(fixture(BEDNET));

  it('flags exactly the labels the DDD judge held down — 4 of 28, no others', () => {
    expect(r.checked).toBe(28);
    expect(r.findings.map((f) => `${f.path} ${f.rule}`).sort()).toEqual(
      [
        'display.case_fields[1].label flag-off-subject',
        'indicator BN_GAP meta.label gap-without-events',
        'properties_doc.aggregates[7].label gap-without-events',
        'properties_doc.properties[5].label gap-without-events',
      ].sort(),
    );
    expect(r.findings.find((f) => f.rule === 'flag-off-subject')).toMatchObject({ label: 'Still agrees', field: 'consent_confirmed' });
  });

  it('passes the same registry\'s good labels (negative controls)', () => {
    const flagged = new Set(r.findings.map((f) => f.path));
    const good = registryLabelSites(fixture(BEDNET)).filter((s) => !flagged.has(s.path)).map((s) => s.label);
    expect(good).toEqual(
      expect.arrayContaining(['Consent re-affirmed', 'Consent withdrawn', 'Net seen hanging', 'Slept under net', 'Net hanging', 'Slept under it', 'Days since registration', 'Spot-checked on', 'Said versus seen', 'Sent to review', 'GPS accuracy']),
    );
  });

  it('reads consent_confirmed as a yes/no field from the registry\'s own SQL', () => {
    const flags = yesNoFields(fixture(BEDNET).properties_doc);
    expect(flags.has('consent_confirmed')).toBe(true);
    expect(flags.has('net_hanging')).toBe(true);
    expect(flags.has('days_since_registration')).toBe(false);
  });

  it('passes the registry once the labels follow semantic-registry-author § 3', () => {
    const fixed = structuredClone(fixture(BEDNET));
    const props = fixed.properties_doc as { aggregates: Array<Record<string, unknown>>; properties: Array<Record<string, unknown>> };
    props.aggregates[7].label = 'Follow-ups less than 3 days after registration';
    props.properties[5].label = 'Short gap from registration to follow-up';
    const display = fixed.indicators_doc.display as { case_fields: Array<Record<string, unknown>> };
    display.case_fields[1].label = 'Consent confirmed';
    const gap = (fixed.indicators_doc.measures as Array<{ meta?: Record<string, unknown> }>).find((m) => m.meta?.indicator === 'BN_GAP')!;
    gap.meta!.label = 'Early follow-ups';
    expect(lintRegistryLabels(fixed).findings).toEqual([]);
  });
});

describe('lintLabel — each rule fires on a known-bad label', () => {
  const site = (label: string, extra: Partial<Parameters<typeof lintLabel>[0]> = {}) => ({ path: 'p', label, flag: false, date: false, ...extra });
  it.each([
    ['Over target', 'bare-threshold'],
    ['Under 3 days', 'bare-threshold'],
    ['At least 70%', 'bare-threshold'],
    ['Gap under 3 days', 'gap-without-events'],
    ['Delay', 'gap-without-events'],
  ])('%j → %s', (label, rule) => {
    expect(lintLabel(site(label))).toContain(rule);
  });

  it('flag-off-subject: a yes/no label that shares no word with its field', () => {
    expect(lintLabel(site('Still agrees', { field: 'consent_confirmed', flag: true }))).toEqual(['flag-off-subject']);
    expect(lintLabel(site('Consent confirmed', { field: 'consent_confirmed', flag: true }))).toEqual([]);
  });

  it('label-off-source: shares no word with its field or description', () => {
    expect(lintLabel(site('Good households', { field: 'withdrawn_visits', description: 'Follow-ups with consent withdrawn.' }))).toEqual(['label-off-source']);
    // a bare display column with no description is not judged from its name alone
    expect(lintLabel(site('Women who spoke', { field: 'female_participants' }))).toEqual([]);
  });

  it.each([
    'Days from registration to follow-up',
    'Said versus seen gap',
    'Tests at or above 0.2 mg/L',
    'Step 7 within 15 weeks',
    'Days since registration',
  ])('passes %j', (label) => {
    expect(lintLabel(site(label))).toEqual([]);
  });
});

describe('controls: registries whose labels the DDD judge accepted', () => {
  it.each(['chlorine-registry', 'spark-facilitator-registry'])('%s has no label findings', (name) => {
    const r = lintRegistryLabels(fixture(name));
    expect(r.checked).toBeGreaterThan(30);
    expect(r.findings).toEqual([]);
  });
});

describe('semantic-registry-author-qa reports it', () => {
  it('as display-text WARNINGS that do not fail the gate', () => {
    const report = checkRegistryAuthoring(fixture(BEDNET));
    const warns = report.findings.filter((f) => f.check === 'display-text');
    expect(warns).toHaveLength(4);
    expect(warns.every((f) => f.severity === 'warn')).toBe(true);
    expect(warns.map((f) => f.detail).join(' ')).toMatch(/Still agrees.*consent_confirmed.*Consent confirmed/);
    const row = registryQAOutcomes(report, { valid: true }, {}).find((o) => o.check === 'display-text')!;
    expect(row.result.pass).toBe(true);
    expect(row.result.detail).toMatch(/pass with 4 warning\(s\)/);
  });

  it('the author skill states the label rule with the run\'s real labels', () => {
    const skill = readFileSync(join(__dirname, '../../skills/semantic-registry-author/SKILL.md'), 'utf8');
    expect(skill).toMatch(/\*\*Labels name the thing measured/);
    expect(skill).toMatch(/\| Still agrees \| Consent confirmed \|/);
    expect(skill).toMatch(/\| Gap under 3 days \| Early follow-ups \|/);
    expect(skill).toContain('lib/registry-label-clarity.ts');
  });
});
