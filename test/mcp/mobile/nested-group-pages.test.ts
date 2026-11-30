/**
 * Class-level preventer for dimagi-internal/ace#3387.
 *
 * A Nova `group` that holds another group is NOT one CommCare field-list
 * screen. Each of its non-group children renders as its own page, and only
 * an innermost group (no group children) is a one-screen field-list.
 *
 * Live: kaduna-graduation/20261105-1840, mentor Deliver "Enrollment visit",
 * 2.64.0 lease, 2026-11-06. The recipe walked the whole `Visit` group as one
 * scrollable screen; on the phone page 1 held only "Has anything changed…",
 * and the scroll for "Name of the woman you are asking now" (two pages
 * later) failed. A per-page loop (guarded answer, then nav_btn_next)
 * completed the form.
 *
 * Both fixtures are captured, not invented:
 * - `test/fixtures/nested-group-pages/kaduna-graduation-20261105-1840-journey-deliver.yaml`
 *   is that run's `3-commcare/recipes/journey-deliver.yaml`, verbatim.
 * - `…-enrollment-visit-fields.json` is Nova `get_form` for that form,
 *   trimmed to the probe's NovaFieldSlice shape (see its `_provenance`).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  probeRecipeSanity,
  type NovaAppSlice,
} from '../../../mcp/mobile/recipe-sanity-probe.js';

const FIX = (f: string) =>
  fileURLToPath(new URL(`../../fixtures/nested-group-pages/${f}`, import.meta.url));

const app = JSON.parse(
  readFileSync(FIX('kaduna-graduation-20261105-1840-enrollment-visit-fields.json'), 'utf8'),
) as NovaAppSlice & { _provenance?: string };
const liveRecipe = readFileSync(FIX('kaduna-graduation-20261105-1840-journey-deliver.yaml'), 'utf8');

const probe = (text: string, apps: NovaAppSlice[] = [app]) =>
  probeRecipeSanity({
    recipes: [{ name: 'journey-deliver.yaml', text }],
    novaApps: apps,
    connectOpp: { display_name: 'x' },
    recipeOppName: null,
  });

const classes = (text: string, apps?: NovaAppSlice[]) =>
  probe(text, apps).failures.map((f) => f.class);

const HEAD = 'appId: org.commcare.dalvik\n---\n';
const advance = (n: string) =>
  `- runFlow:\n    file: form-advance.yaml\n    env:\n      SCREENSHOT_NAME: "${n}"\n`;
const tapBelow = (opt: string, q: string) =>
  `- tapOn:\n    text: "${opt}"\n    below:\n      text: "[\\\\s\\\\S]*${q}[\\\\s\\\\S]*"\n`;
const guardedTap = (q: string, opt: string) =>
  `- runFlow:\n    when:\n      visible:\n        text: "[\\\\s\\\\S]*${q}[\\\\s\\\\S]*"\n    commands:\n` +
  `      - tapOn:\n          text: "${opt}"\n          below:\n            text: "[\\\\s\\\\S]*${q}[\\\\s\\\\S]*"\n`;
const input = (q: string, v: string) =>
  `- tapOn:\n    below:\n      text: "[\\\\s\\\\S]*${q}[\\\\s\\\\S]*"\n- eraseText\n- inputText: "${v}"\n`;

describe('nested Nova groups are paginated, not one field-list (ace#3387)', () => {
  it('the fixture really is the nested shape (sanity)', () => {
    const visit = app.modules[0].forms[0].fields!.find((f) => f.id === 'grp_visit')!;
    expect(visit.kind).toBe('group');
    expect(visit.children!.some((c) => c.kind === 'group')).toBe(true);
  });

  it('FAILS the live recipe at the "Name of the woman" scroll', () => {
    const v = probe(liveRecipe);
    const hit = v.failures.find((f) => f.class === 'nested-group-pages-walked-as-one-screen');
    expect(hit, JSON.stringify(v.failures, null, 2)).toBeDefined();
    expect(hit!.value).toBe('grp_visit');
    expect(hit!.detail).toContain('Has anything changed in this household sin');
    expect(hit!.detail).toContain('Name of the woman you are asking now');
  });

  it('passes the per-page walk: one slot per page, advance between pages', () => {
    const text =
      HEAD +
      tapBelow('No, nothing has changed', 'Has anything changed in this household sin') +
      advance('enrol-p1-changed') +
      advance('enrol-p2-who-rule') +
      input('Name of the woman you are asking now', 'Test Woman') +
      advance('enrol-p3-name') +
      tapBelow('Yes', 'Is she an adult woman who eats from the sa') +
      advance('enrol-p4-adult');
    expect(classes(text)).not.toContain('nested-group-pages-walked-as-one-screen');
    expect(classes(text)).not.toContain('group-field-list-per-question-walk');
  });

  it('ignores GUARDED handlers — a slot may carry several pages’ guarded answers', () => {
    const text =
      HEAD +
      guardedTap('Has anything changed in this household sin', 'No, nothing has changed') +
      guardedTap('Is she an adult woman who eats from the sa', 'Yes') +
      advance('enrol-slot-1') +
      guardedTap('Has anything changed in this household sin', 'No, nothing has changed') +
      guardedTap('Is she an adult woman who eats from the sa', 'Yes') +
      advance('enrol-slot-2');
    expect(classes(text)).not.toContain('nested-group-pages-walked-as-one-screen');
  });

  it('an innermost group is still ONE screen: walking it without advances passes', () => {
    const text =
      HEAD +
      tapBelow('Yes, she can come', 'Can she come to the weekly group sessions') +
      tapBelow('Yes', 'Does she have a national ID number') +
      advance('enrol-her-details');
    expect(classes(text)).not.toContain('nested-group-pages-walked-as-one-screen');
  });

  it('an innermost group still fails group-field-list-per-question-walk when advanced mid-screen', () => {
    const text =
      HEAD +
      tapBelow('Yes, she can come', 'Can she come to the weekly group sessions') +
      advance('enrol-her-details-wrong') +
      tapBelow('Yes', 'Does she have a national ID number');
    expect(classes(text)).toContain('group-field-list-per-question-walk');
  });

  it('a group-holding group is NOT a field-list: advancing between its own pages is not flagged', () => {
    // changed_since and changes_note are direct children of grp_visit — two
    // pages on the device, so the advance between them is correct.
    const text =
      HEAD +
      tapBelow('Yes, something has changed', 'Has anything changed in this household sin') +
      advance('enrol-p1-changed') +
      input('What has changed', 'Someone moved out');
    expect(classes(text)).not.toContain('group-field-list-per-question-walk');
  });

  it('is inert without field data', () => {
    const bare: NovaAppSlice = {
      app_id: app.app_id,
      modules: [{ module_name: 'Enrollment and onboarding', forms: [{ form_name: 'Enrollment visit' }] }],
    };
    expect(classes(liveRecipe, [bare])).not.toContain('nested-group-pages-walked-as-one-screen');
  });
});
