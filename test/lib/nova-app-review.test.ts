/**
 * Phase 3 post-build app review (P12 / T71). Pins (1) each code check fires on
 * the real fixture shape it was written from and stays quiet where the app is
 * right, (2) every builder finding the code emits is a known, tracked catalog
 * item, so nothing new reaches commcare-nova without hal's §6 verification,
 * and (3) the review reads only the snapshot: no Nova client in the script.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { NovaAppBundle } from '../../lib/nova-app-bundle';
import { LONG_LABEL, listLabelDefaults, renderReview, reviewApp, reviewApps } from '../../lib/nova-app-review';
import { REPO_ROOT as ROOT } from '../helpers/repo';

const read = (p: string) => readFileSync(join(ROOT, p), 'utf8');
const fixture = (n: string): NovaAppBundle => JSON.parse(read(`test/fixtures/nova/lint/${n}.json`));

const checks = (fs: { check: string }[]) => [...new Set(fs.map((f) => f.check))].sort();

/** A one-module, one-form bundle around the given fields. */
function bundle(fields: any[], opts: { caseType?: string; type?: string; caseOperations?: any[] } = {}): NovaAppBundle {
  const m = { uuid: 'm1', name: 'M', caseType: opts.caseType, forms: [{ uuid: 'f1', name: 'F', type: opts.type ?? 'survey' }] };
  return {
    appId: 'app-1',
    app: { name: 'T', modules: [m], languages: { available: [{ language: 'eng' }] } },
    modules: [{ uuid: 'm1', case_list_config: { columns: [], searchInputs: [] }, case_search_config: null }],
    forms: [{ moduleUuid: 'm1', formUuid: 'f1', form: { name: 'F', fields, caseOperations: opts.caseOperations } }],
    tables: {},
    readErrors: [],
  };
}

describe('real fixtures', () => {
  it('Kaduna Deliver: write-only child types, imported types, no search, other-twins', () => {
    const fs = reviewApp(fixture('kaduna-deliver-6dc21bc3'), 'deliver');
    expect(checks(fs)).toEqual(['case-list-no-search', 'case-list-reads-unwritten-property', 'case-type-never-created', 'case-type-never-opened', 'other-paired-text']);
    const neverOpened = fs.filter((f) => f.check === 'case-type-never-opened').map((f) => f.message.match(/"(\w+)"/)![1]).sort();
    expect(neverOpened).toEqual(['escalation', 'home_visit', 'round']);
  });

  it('Smallholder Deliver: a child type updated per roster row is NOT write-only', () => {
    const fs = reviewApp(fixture('smallholder-deliver-199d63dc'), 'deliver');
    const neverOpened = fs.filter((f) => f.check === 'case-type-never-opened').map((f) => f.message.match(/"(\w+)"/)![1]).sort();
    expect(neverOpened).toEqual(['harvest_cycle', 'session']);
    expect(fs.find((f) => f.check === 'hand-built-gps-accuracy')?.fields).toEqual(['gps_accuracy_m']);
  });

  it('Kaduna Learn: the 21-field hand-rolled scorer is the known §9-C item', () => {
    const fs = reviewApp(fixture('kaduna-learn-56057841'), 'learn');
    const s = fs.find((f) => f.check === 'hand-rolled-scoring');
    expect(s?.fields).toContain('user_score');
    expect(s?.knownIssue).toMatch(/commcare-nova\/issues\/372$/);
  });

  it('every code-emitted builder finding is already tracked, so nothing goes to Nova unverified', () => {
    for (const [n, kind] of [['kaduna-deliver-6dc21bc3', 'deliver'], ['kaduna-learn-56057841', 'learn'], ['smallholder-deliver-199d63dc', 'deliver']] as const) {
      const r = reviewApps({ [kind]: fixture(n) });
      for (const f of r.findings.filter((x) => x.layer === 'builder')) {
        expect(f.knownIssue, `${n} ${f.check}`).toBeTruthy();
        expect(f.category, `${n} ${f.check}`).toBeTruthy();
      }
      expect(r.forVerification).toEqual([]);
    }
  });

  it('renders the shape table and groups findings by layer', () => {
    const md = renderReview(reviewApps({ learn: fixture('kaduna-learn-56057841'), deliver: fixture('kaduna-deliver-6dc21bc3') }));
    expect(md).toContain('| deliver | Kaduna Graduation Deliver app | 7 | 7 |');
    expect(md.indexOf('### Builder (Nova)')).toBeLessThan(md.indexOf('### Brief (ACE)'));
  });
});

// ace#3329 / ace#3341: a case list that filters on or shows a property no form
// in the app writes. Negative controls re-apply the two recorded shapes onto
// the real Smallholder fixture: smallholder-seasonal/20261028-1636's Enroll
// households list showing `replacement` (PDD 6.4: the app marks the next
// waiting-list household when an enrollment ends Not enrolled; no form wrote
// it), and smallholder-seasonal/20261029-1243's Market checks list filtered on
// `assigned_coach = session('userid')`, which nothing wrote (empty on device).
describe('§3 case list reads a property no form writes (ace#3329, ace#3341)', () => {
  const unwritten = (b: NovaAppBundle) => reviewApp(b, 'deliver').filter((f) => f.check === 'case-list-reads-unwritten-property');
  const smallholder = () => fixture('smallholder-deliver-199d63dc') as any;

  it('positive control: every property Smallholder\'s lists read is written by a form', () => {
    expect(unwritten(smallholder())).toEqual([]);
  });

  it('Kaduna: the census-imported household properties surface for the §3 judgment pass', () => {
    const fs = unwritten(fixture('kaduna-deliver-6dc21bc3'));
    const hh = fs.find((f) => f.message.includes('"household"'));
    expect(hh?.fields).toEqual(['register_id', 'selected']);
    expect(hh?.layer).toBe('brief');
    // `children('trigger', 'parent')` reads the CHILD's #case/trigger_status — never attributed to the list.
    expect(fs.flatMap((f) => f.fields ?? [])).not.toContain('trigger_status');
  });

  it('ace#3329 shape: a shown mark no form writes fires; a form that writes it clears it', () => {
    const b = smallholder();
    const groups = b.modules.find((m: any) => m.name === 'Groups');
    groups.case_list_config.columns.push({ uuid: 'c-r', kind: 'id-mapping', field: 'replacement', header: 'Replacement', mapping: [{ value: 'yes', label: 'Replacement' }] });
    expect(unwritten(b).map((f) => f.fields)).toEqual([['replacement']]);
    const op = b.forms.flatMap((fr: any) => fr.form.caseOperations ?? []).find((o: any) => o.caseType === 'group');
    op.writes.push({ property: 'replacement', value: "'yes'" });
    expect(unwritten(b)).toEqual([]);
  });

  it('the skill tells the §3 pass a PDD-stated transition with no writer is a brief defect, not a clearance', () => {
    const skill = read('skills/app-review/SKILL.md');
    expect(skill).toContain('case-list-reads-unwritten-property');
    expect(skill).toMatch(/requirement that was never built[\s\S]{0,40}\*\*brief\*\* defect/);
  });

  it('ace#3341 shape: a filter clause on an unwritten property fires', () => {
    const b = smallholder();
    b.modules.find((m: any) => m.name === 'Groups').case_list_config.filter = "(#case/meeting_day = 'monday' and #case/assigned_coach = session('userid'))";
    const fs = unwritten(b);
    expect(fs.map((f) => f.fields)).toEqual([['assigned_coach']]);
    expect(fs[0].module).toBe('Groups');
  });
});

// ace#3341 item 2: smallholder-seasonal/20261029-1243's Visits due "What is
// due" column ended its if() chain in the literal 'Farm plan', so every row
// matching none of its conditions read "Farm plan" on the device. Whether a
// trailing literal is a neutral fallback ('Low', 'Not yet worked out') or a
// real category is judgment, so the code only LISTS such columns for the §3
// pass; it never makes them findings. The fixture is that run's app as saved.
describe('§3 calculated labels that fall through to a literal (ace#3341)', () => {
  const coach = () => fixture('smallholder-coach-deliver-0d6e37c2');

  it('lists the real "What is due" column with its Farm plan default, and its legitimate siblings', () => {
    const ds = listLabelDefaults(coach(), 'deliver');
    const byHeader = Object.fromEntries(ds.map((d) => [d.header, d]));
    expect(byHeader['What is due']).toMatchObject({ module: 'Visits due', default: 'Farm plan', branches: 3 });
    expect(byHeader['Late?']).toMatchObject({ module: 'Harvest visits', default: 'On time', branches: 2 });
    expect(byHeader['Graduation result']).toMatchObject({ module: 'All participants', default: 'Not yet worked out', branches: 3 });
  });

  it('negative controls: a single if(), an empty default, a numeric default and a property default are not listed', () => {
    const headers = listLabelDefaults(coach(), 'deliver').map((d) => d.header).sort();
    // Plan: one if() (a yes/no, not a fall-through). Meets today: '' default.
    // Order: numeric default. Criteria met at midline: ends in #case/....
    expect(headers).toEqual(['Graduation result', 'Late?', 'What is due']);
  });

  it('reads cond() as a chain too, and ignores a nested if() inside a condition', () => {
    const b = coach() as any;
    const cols = b.modules.find((m: any) => m.name === 'Visits due').case_list_config.columns;
    cols.splice(0, cols.length,
      { uuid: 'a', kind: 'calculated', header: 'Band', expression: "cond(#case/s > 10, 'High', #case/s > 5, 'Medium', 'Low')" },
      { uuid: 'b', kind: 'calculated', header: 'Odd', expression: "if(if(#case/a = 'x', 1, 0) = 1, 'A', #case/b)" });
    expect(listLabelDefaults(b, 'deliver').filter((d) => d.module === 'Visits due'))
      .toEqual([expect.objectContaining({ header: 'Band', default: 'Low', branches: 2 })]);
  });

  it('flows into the review and the markdown, never into findings', () => {
    const r = reviewApps({ deliver: coach() });
    expect(r.labelDefaults.map((d) => d.header)).toContain('What is due');
    expect(r.findings.map((f) => f.check)).not.toContain('label-default');
    expect(renderReview(r)).toMatch(/What is due[^\n]*Farm plan/);
  });

  it('the skill tells the §3 pass to judge each listed default and route a mislabel to the brief', () => {
    const skill = read('skills/app-review/SKILL.md');
    expect(skill).toContain('labelDefaults');
    expect(skill).toMatch(/legitimate fallback[\s\S]{0,400}\*\*brief\*\*/);
  });
});

describe('synthetic shapes', () => {
  it('§2 long question, but a long teaching label is not a question', () => {
    const long = 'x'.repeat(LONG_LABEL + 1);
    const fs = reviewApp(bundle([
      { id: 'q', kind: 'text', label: long },
      { id: 'teach', kind: 'label', label: long },
    ]), 'deliver');
    expect(fs.find((f) => f.check === 'long-question')?.fields).toEqual(['q']);
  });

  it('§9-A inlined languages route to the brief', () => {
    const fs = reviewApp(bundle([{ id: 'd', kind: 'date', label: '**EN.** Date **Chichewa.** Tsiku' }]), 'deliver');
    expect(fs.find((f) => f.check === 'inlined-languages')?.layer).toBe('brief');
  });

  it('§4 self-attestation and module-as-scroll fire on Learn only', () => {
    const fields = [
      ...Array.from({ length: 12 }, (_, i) => ({ id: `l${i}`, kind: 'label', label: 'teach' })),
      { id: 'done', kind: 'single_select', label: 'Have you read this module through?' },
    ];
    expect(checks(reviewApp(bundle(fields), 'learn'))).toEqual(['module-as-scroll', 'self-attestation']);
    expect(reviewApp(bundle(fields), 'deliver')).toEqual([]);
  });

  it('§3 a registration-only module is never opened', () => {
    const fs = reviewApp(bundle([{ id: 'n', kind: 'text', label: 'Name' }], { caseType: 'household', type: 'registration' }), 'deliver');
    expect(checks(fs)).toEqual(['case-type-never-opened']);
  });
});

describe('reads only the snapshot', () => {
  it('the CLI imports no Nova client', () => {
    const src = read('scripts/nova-app-review.ts');
    expect(src).not.toMatch(/nova-rpc|novaCall|withNovaRetry/);
  });

  it('the skill checks freshness once, reads forms from the snapshot, and never files on commcare-nova', () => {
    const skill = read('skills/app-review/SKILL.md');
    expect(skill).toContain('nova-app-snapshot.ts');
    expect(skill).toContain('--check');
    expect(skill).toContain('scripts/nova-app-review.ts');
    expect(skill).not.toMatch(/gh issue create[^\n]*commcare-nova/);
    expect(skill).toMatch(/hal/);
  });
});

// ace#3574: the current Nova snapshot shape. Case ops are `{uuid, id, action:
// 'own', writes}` with NO caseType (it lives in operationSemantics and in each
// field's caseWrites[]), answerWrites[] carry writes[], and the follow-up form
// is `type: close`. Read as the old shape, this correct app produced a false
// case-type-never-opened and a false case-list-reads-unwritten-property, and
// skipped case-list-no-search. Fixture: bednet-check-2-visit/20261202-1251.
describe('current Nova case-operations shape (ace#3574)', () => {
  const b = fixture('bednet-deliver-ff514b8c-current-shape');

  it('a close form on a selected record opens the type; registration writes satisfy the case list', () => {
    const fs = reviewApp(b, 'deliver');
    expect(fs.find((f) => f.check === 'case-type-never-opened')).toBeUndefined();
    expect(fs.find((f) => f.check === 'case-list-reads-unwritten-property')).toBeUndefined();
    expect(fs.find((f) => f.check === 'case-type-never-created')).toBeUndefined();
  });

  it('the follow-up list with no search inputs is evaluated, not skipped', () => {
    const fs = reviewApp(b, 'deliver');
    expect(fs.find((f) => f.check === 'case-list-no-search')?.module).toBe('Follow-up visits');
  });

  it('the shape reads the case type from operationSemantics', () => {
    expect(reviewApps({ deliver: b }).shapes[0].caseTypes).toEqual(['household']);
  });

  it('negative control: drop the registration writes and the unwritten-property finding returns', () => {
    const stripped = JSON.parse(JSON.stringify(b));
    const reg = stripped.forms[0];
    reg.form.caseOperations[0].writes = [];
    reg.answerWrites = [];
    const strip = (fs: any[]) => fs.forEach((f) => { delete f.caseWrites; strip(f.children ?? []); });
    strip(reg.form.fields);
    const f = reviewApp(stripped, 'deliver').find((x) => x.check === 'case-list-reads-unwritten-property');
    expect(f?.fields).toEqual(['bednet_date', 'registration_date']);
  });
});
