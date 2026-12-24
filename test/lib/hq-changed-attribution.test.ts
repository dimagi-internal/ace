/**
 * dimagi-internal/ace#3409 — Nova's `upload_app_to_hq` refuses a re-upload
 * with `hq_changed` after ACE's own app-hq-settings pass edited the HQ draft.
 * The classifier decides discard (ours) vs halt (anyone else's).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { classifyHqChanged, type HqRemoteChange } from '../../lib/hq-changed-attribution.js';
import { REPO_ROOT } from '../helpers/repo';

// The refusal observed on HQ app a2e3f3f6afa7439c951e4aef7cb223f2 (issue body).
// The ids are placeholders: the issue quotes `parts`, not the digests.
const observed = (): HqRemoteChange => ({
  kind: 'app',
  nova_resource_id: 'nova-app-1',
  observed_digest: 'digest-1',
  name: 'Inline chlorination Deliver',
  baseline_known: true,
  parts: [
    'The menu “Register a water point”',
    'The form “Register water point” …',
    'The menu “Follow-up visit”',
    'The form “Follow-up visit” …',
  ],
});

const footprint = {
  menus: ['Register a water point', 'Follow-up visit'],
  photoForms: ['Register water point', 'Follow-up visit'],
};

describe('classifyHqChanged', () => {
  it('the issue’s quoted refusal is ACE’s own settings pass → discard with the schema shape', () => {
    expect(classifyHqChanged([observed()], footprint)).toEqual({
      action: 'discard',
      discard_hq_changes: [{ kind: 'app', nova_resource_id: 'nova-app-1', observed_digest: 'digest-1' }],
    });
  });

  it('empty remote_changes (app changed mid-publish) → retry, not discard', () => {
    expect(classifyHqChanged([], footprint)).toEqual({ action: 'retry' });
  });

  it('a form with no photo upload is not ours → halt', () => {
    const c = observed();
    c.parts = ['The form “Household roster” …'];
    const v = classifyHqChanged([c], footprint);
    expect(v.action).toBe('halt');
  });

  it('a menu the settings pass does not know → halt', () => {
    const c = observed();
    c.parts = ['The menu “Someone else’s menu”'];
    expect(classifyHqChanged([c], footprint).action).toBe('halt');
  });

  it('an unknown part shape (e.g. app-level) → halt, never guessed', () => {
    const c = observed();
    c.parts = [...(c.parts as string[]), 'The app’s settings'];
    expect(classifyHqChanged([c], footprint).action).toBe('halt');
  });

  it('a lookup table or place change → halt', () => {
    const c = { ...observed(), kind: 'lookup-table' };
    expect(classifyHqChanged([c], footprint).action).toBe('halt');
  });

  it('baseline unknown → halt', () => {
    expect(classifyHqChanged([{ ...observed(), baseline_known: false }], footprint).action).toBe('halt');
  });

  it('changes since a bring-in are not the settings pass → halt', () => {
    expect(classifyHqChanged([{ ...observed(), since: 'brought-in' }], footprint).action).toBe('halt');
    expect(classifyHqChanged([{ ...observed(), since: { kind: 'published' } }], footprint).action).toBe(
      'discard',
    );
  });

  it('missing digest → halt (cannot build discard_hq_changes)', () => {
    const c = observed();
    delete c.observed_digest;
    expect(classifyHqChanged([c], footprint).action).toBe('halt');
  });

  it('one foreign entry halts the whole upload', () => {
    const other = { ...observed(), nova_resource_id: 'x', parts: ['The form “Roster” …'] };
    const v = classifyHqChanged([observed(), other], footprint);
    expect(v.action).toBe('halt');
  });
});

describe('the settings pass’s app-level write (ace#3728)', () => {
  // trickleup-povgrad/20261217-0038 Coach Deliver: 18 menus + the app-level
  // part Nova reports for `commcare_set_app_menu_display`.
  const menus = Array.from({ length: 18 }, (_, i) => `Module ${i + 1}`);
  const coach = (): HqRemoteChange => ({
    kind: 'app',
    nova_resource_id: '0106a2fc-75b9-4ad3-8823-59c30cbe7314',
    observed_digest: 'digest-coach',
    name: 'Smallholder Seasonal (from scratch) — Coach Deliver app',
    baseline_known: true,
    since: { kind: 'published' },
    parts: [...menus.map((m) => `The menu “${m}”`), 'A setting this app writes'],
  });

  it('app menu flags applied → the app-level part is ours → discard', () => {
    expect(classifyHqChanged([coach()], { menus, photoForms: [], appSettings: true })).toEqual({
      action: 'discard',
      discard_hq_changes: [
        { kind: 'app', nova_resource_id: '0106a2fc-75b9-4ad3-8823-59c30cbe7314', observed_digest: 'digest-coach' },
      ],
    });
  });

  it('app menu flags not applied (or unknown) → the app-level part still halts', () => {
    expect(classifyHqChanged([coach()], { menus, photoForms: [] }).action).toBe('halt');
    expect(classifyHqChanged([coach()], { menus, photoForms: [], appSettings: false }).action).toBe('halt');
  });

  it('appSettings never admits any other unshaped part', () => {
    const c = coach();
    c.parts = [...(c.parts as string[]), 'The app’s settings', 'A setting someone else writes'];
    expect(classifyHqChanged([c], { menus, photoForms: [], appSettings: true }).action).toBe('halt');
  });
});

it('app-deploy names the appSettings footprint field (ace#3728)', () => {
  const src = readFileSync(join(__dirname, '..', '..', 'skills/app-deploy/SKILL.md'), 'utf8');
  expect(src).toMatch(/appSettings/);
});

describe('skills wire the hq_changed branch (ace#3409)', () => {
  const REPO = REPO_ROOT;
  const read = (p: string) => readFileSync(join(REPO, p), 'utf8');

  it('app-deploy handles hq_changed with discard_hq_changes via the classifier', () => {
    const src = read('skills/app-deploy/SKILL.md');
    expect(src).toMatch(/hq_changed/);
    expect(src).toMatch(/discard_hq_changes/);
    expect(src).toMatch(/classifyHqChanged/);
  });

  it('app-modify and app-hq-settings require re-running the settings pass after a discard', () => {
    expect(read('skills/app-modify/SKILL.md')).toMatch(/hq_changed/);
    expect(read('skills/app-hq-settings/SKILL.md')).toMatch(/hq_changed/);
  });
});
