/**
 * ace#3563 — Nova #949 (voidcraft-labs/commcare-nova, merged 2026-11-27)
 * moved Connect into `connect_activity` FIELDS and `app.connectRoles`.
 *
 * Both fixtures are real snapshots written by
 * `scripts/nova-app-lint.ts --snapshot-out` on 2026-12-02 (stamp inside each
 * file). Before the fix the lint read both as FAIL — connect-type "absent"
 * and zero markers — so the Phase 3 Step 1.4 gate could never open on a
 * correctly built app. The legacy `form.connect` shape stays covered by
 * `nova-app-lint.test.ts` (kaduna / smallholder fixtures).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { NovaAppBundle } from '../../lib/nova-app-bundle';
import { lintNovaApp } from '../../lib/nova-app-lint';
import { snapshotOutline } from '../../lib/nova-app-snapshot';
import { appConnectRoles, formConnectMarkers } from '../../lib/nova-connect-activity';
import { checkLearnModuleDisplayGatingFromBlueprint } from '../../lib/learn-module-display-gating';

const FIX = join(__dirname, '../fixtures/nova/lint');
const load = (name: string): NovaAppBundle => JSON.parse(readFileSync(join(FIX, name), 'utf8'));
const chlor = () => load('chlor-deliver-112e88d0-connect-activity.json');
const coachLearn = () => load('smallholder-coach-learn-e6bbc15e-connect-activity.json');

type J = Record<string, any>;
function allFields(b: NovaAppBundle): J[] {
  const out: J[] = [];
  const walk = (fs: J[] | undefined) => (fs ?? []).forEach((f) => (out.push(f), walk(f.children)));
  b.forms.forEach((fr) => walk(fr.form.fields));
  return out;
}
const activity = (b: NovaAppBundle, id: string) => allFields(b).find((f) => f.kind === 'connect_activity' && f.id === id)!;
const byRule = (r: ReturnType<typeof lintNovaApp>, rule: string) => r.findings.filter((f) => f.rule === rule);
const stripActivities = (fs: J[]): J[] =>
  fs.filter((f) => f.kind !== 'connect_activity').map((f) => (f.children ? { ...f, children: stripActivities(f.children) } : f));

describe('the live fixtures are the post-#949 shape', () => {
  it('no legacy connect anywhere; connectRoles present; activities as get_form serves them', () => {
    for (const b of [chlor(), coachLearn()]) {
      expect(b.app.connect).toBeUndefined();
      expect(Array.isArray(b.app.connectRoles)).toBe(true);
      expect(b.forms.every((fr) => fr.form.connect === undefined)).toBe(true);
    }
    expect(activity(chlor(), 'chlor_visit').activity).toEqual({
      kind: 'delivery',
      name: 'Follow-up visit',
      entityId: '#form/entity_key',
      entityName: '#form/entity_label',
    });
    expect(activity(coachLearn(), 'final_quiz').activity).toEqual({ kind: 'assessment', score: '#form/user_score' });
    expect(activity(coachLearn(), 'm01_program').activity).toEqual({
      kind: 'learning-module',
      name: 'The program and your role',
      description: 'Lesson: The program and your role',
      estimatedHours: 1,
    });
  });
});

describe('nova-connect-activity readers', () => {
  it('appConnectRoles reads connectRoles, else the legacy connect type', () => {
    expect(appConnectRoles({ connectRoles: ['deliver'] })).toEqual(['deliver']);
    expect(appConnectRoles({ connectRoles: ['learn', 'deliver'] })).toEqual(['learn', 'deliver']);
    expect(appConnectRoles({ connect: 'learn' })).toEqual(['learn']);
    expect(appConnectRoles({})).toEqual([]);
  });

  it('formConnectMarkers reads nested activity fields and the legacy block', () => {
    const form = {
      fields: [{ id: 'g', kind: 'group', children: [{ id: 'v', kind: 'connect_activity', activity: { kind: 'delivery', name: 'Visit', entityId: 'a', entityName: 'b' } }] }],
      connect: { assessment: { id: 'post', user_score: '#form/s' } },
    };
    const m = formConnectMarkers(form);
    expect(m.map((x) => [x.kind, x.id, x.source])).toEqual([
      ['deliver_unit', 'v', '#form/g/v'],
      ['assessment', 'post', 'form.connect.assessment'],
    ]);
    expect(m[1].score).toBe('#form/s');
  });
});

describe('lint on the post-#949 shape', () => {
  it('Deliver: connectRoles + a delivery activity pass connect-type and connect-markers', () => {
    const r = lintNovaApp(chlor(), { appType: 'deliver' });
    expect(byRule(r, 'connect-type')).toHaveLength(0);
    expect(byRule(r, 'connect-markers')).toHaveLength(0);
    expect(lintNovaApp(chlor()).appType).toBe('deliver');
  });

  it('Learn: learning-module activities + one assessment pass connect-type and connect-markers', () => {
    const r = lintNovaApp(coachLearn(), { appType: 'learn' });
    expect(byRule(r, 'connect-type')).toHaveLength(0);
    expect(byRule(r, 'connect-markers')).toHaveLength(0);
    expect(lintNovaApp(coachLearn()).appType).toBe('learn');
  });

  it('wrong role, no role, and both roles', () => {
    expect(byRule(lintNovaApp(chlor(), { appType: 'learn' }), 'connect-type')[0].message).toContain('[deliver]');
    const none = chlor();
    none.app.connectRoles = [];
    expect(byRule(lintNovaApp(none, { appType: 'deliver' }), 'connect-type')).toHaveLength(1);
    expect(lintNovaApp(none).verdict).toBe('incomplete');
    const both = chlor();
    both.app.connectRoles = ['learn', 'deliver'];
    expect(byRule(lintNovaApp(both, { appType: 'deliver' }), 'connect-type')).toHaveLength(0);
    expect(lintNovaApp(both).appType).toBeNull();
  });

  it('a delivery with no entityId is a blocker; no delivery activity at all is a blocker', () => {
    const b = chlor();
    delete activity(b, 'chlor_visit').activity.entityId;
    expect(byRule(lintNovaApp(b, { appType: 'deliver' }), 'connect-markers')[0].message).toContain('empty entityId');
    const gone = chlor();
    for (const fr of gone.forms) fr.form.fields = stripActivities(fr.form.fields ?? []);
    expect(byRule(lintNovaApp(gone, { appType: 'deliver' }), 'connect-markers')[0].message).toContain('zero deliver units');
  });

  it('a delivery activity nested inside a group is still found', () => {
    const b = chlor();
    const fr = b.forms.find((x) => (x.form.fields ?? []).some((f: J) => f.id === 'chlor_visit'))!;
    const act = fr.form.fields.find((f: J) => f.id === 'chlor_visit');
    fr.form.fields = [...fr.form.fields.filter((f: J) => f !== act), { uuid: 'grp-1', id: 'wrap', kind: 'group', label: '', children: [act] }];
    expect(byRule(lintNovaApp(b, { appType: 'deliver' }), 'connect-markers')).toHaveLength(0);
  });

  it('a learning-module without estimatedHours, and a second assessment, are blockers', () => {
    const b = coachLearn();
    delete activity(b, 'm01_program').activity.estimatedHours;
    const fr = b.forms.find((x) => (x.form.fields ?? []).some((f: J) => f.id === 'm01_program'))!;
    fr.form.fields.push({ uuid: 'pre-1', id: 'pre_quiz', kind: 'connect_activity', activity: { kind: 'assessment', score: '#form/pre' } });
    const m = byRule(lintNovaApp(b, { appType: 'learn' }), 'connect-markers');
    expect(m.some((f) => f.message.includes('estimatedHours'))).toBe(true);
    expect(m.some((f) => f.message.includes('2 assessment activities'))).toBe(true);
  });

  it('learn-display-gating sees learning-module activities', () => {
    const b = coachLearn();
    const fr = b.forms.find((x) => (x.form.fields ?? []).some((f: J) => f.id === 'm01_program'))!;
    const mod = b.modules.find((m) => m.uuid === fr.moduleUuid) ?? b.modules[0];
    mod.display_condition = "#user/role = 'coach'";
    const r = lintNovaApp(b, { appType: 'learn' });
    expect(r.checks.find((c) => c.rule === 'learn-display-gating')).toMatchObject({ status: 'checked' });
    expect(byRule(r, 'learn-display-gating').length).toBeGreaterThan(0);
  });
});

describe('other readers', () => {
  it('snapshotOutline lists marker kinds from activity fields', () => {
    const o = snapshotOutline(chlor());
    expect(o.some((f) => f.connect.includes('deliver_unit'))).toBe(true);
    const l = snapshotOutline(coachLearn());
    expect(l.filter((f) => f.connect.includes('assessment'))).toHaveLength(1);
  });

  it('checkLearnModuleDisplayGatingFromBlueprint reads a learning-module activity', () => {
    const out = checkLearnModuleDisplayGatingFromBlueprint({
      modules: [{ uuid: 'a', display_condition: "#user/role = 'x'", forms: [{ uuid: 'f', fields: [{ id: 'm1', kind: 'connect_activity', activity: { kind: 'learning-module', name: 'M', description: 'd', estimatedHours: 1 } }] }] } as any],
    });
    expect(JSON.stringify(out)).toContain('m1');
  });
});
