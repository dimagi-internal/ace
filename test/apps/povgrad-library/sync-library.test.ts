// scripts/povgrad-sync-library.ts: a live app's library records brought up to the repo by key; programs untouched.
import { describe, it, expect } from 'vitest';
import { LIBRARY, planSync } from '../../../scripts/povgrad-sync-library.js';
import { PROGRAM_COLLECTIONS } from '../../../scripts/povgrad/manifest-spec.js';

describe('syncing the library into a live app', () => {
  it('never writes a program\'s own records', () => {
    for (const c of [...PROGRAM_COLLECTIONS, 'programs']) expect(LIBRARY).not.toContain(c);
  });

  it('creates what is missing and updates only the fields that differ (json by content, absent = empty)', () => {
    const repo = [
      { key: 'sessions', code: 'b11', name: 'Group sessions', pdd_name: 'Training and coaching sessions', required: false },
      { key: 'learn', code: '', name: 'Learn', pdd_name: '', required: true },
    ];
    const live = [{ id: 7, key: 'sessions', code: 'b11', name: 'Training and coaching sessions' }];
    const steps = planSync('components', repo, live);
    expect(steps).toEqual([
      { action: 'update_components', record: 7, input: { name: 'Group sessions', pdd_name: 'Training and coaching sessions' }, key: 'sessions' },
      { action: 'create_components', input: repo[1], key: 'learn' },
    ]);
    const v = [{ key: 'x.y', component: 'x', name: 'Y', adds: { forms: [], roles: ['coach'] } }];
    expect(planSync('variants', v, [{ id: 1, key: 'x.y', component: 'x', name: 'Y', adds: { roles: ['coach'], forms: [] } }])).toEqual([]);
  });
});
