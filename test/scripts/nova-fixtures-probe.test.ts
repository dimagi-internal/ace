import { describe, expect, it } from 'vitest';
import {
  classifyFixtureProbe,
  cleanUpProbeArtifacts,
  exitCodeFor,
  findTableRevision,
  remedyFor,
} from '../../scripts/probe-nova-fixtures.js';

/**
 * The probe's network half is gated behind NOVA_API_KEY; its verdict logic is
 * not, and the verdict is what tells a run whether Step 4f can still finish a
 * partner register on its own. These pin the one distinction that matters: a
 * capability that EXISTS is not a capability that WORKS.
 *
 * The direction reversed on 2026-09-06 (ace#1886). `both` was the adoption
 * signal; it is now the expected steady state, and `create-only` — once
 * "today" — is a regression.
 */
describe('classifyFixtureProbe', () => {
  it('create + bind → both (expected since 2026-09-06)', () => {
    expect(classifyFixtureProbe({ canCreateTable: true, canBindSelect: true })).toBe('both');
  });

  it('create without bind → create-only (the state observed 2026-09-01, now a regression)', () => {
    expect(
      classifyFixtureProbe({
        canCreateTable: true,
        canBindSelect: false,
        bindError: 'its Project lookup definitions are unavailable',
      }),
    ).toBe('create-only');
  });

  /**
   * The bind failure that has no error attached. Until 2026-09-06 the probe
   * scored the bind as "the write returned no error", and a correctly bound
   * field comes back from `add_fields` with `options: []` and no source — so
   * the write response cannot tell a landed bind from a missing one in either
   * direction. `canBindSelect` now means "read back as a lookup source".
   */
  it('an ACCEPTED write whose read-back did not confirm is NOT a bind', () => {
    expect(
      classifyFixtureProbe({
        canCreateTable: true,
        canBindSelect: false,
        bindAccepted: true,
        bindReadBackIssue: 'field reads back with options source kind "absent", not "lookup"',
      }),
    ).toBe('create-only');
  });

  it('no create atom → none, whatever the bind says', () => {
    expect(classifyFixtureProbe({ canCreateTable: false, canBindSelect: false })).toBe('none');
    expect(classifyFixtureProbe({ canCreateTable: false, canBindSelect: true })).toBe('none');
  });

  it('never reports a transient arm — Nova’s "retry" wording is misleading', () => {
    // Reproduced across separate apps, tables and minutes. If a future reader
    // adds a 'transient' verdict, this is the evidence they must overturn.
    const verdicts = new Set(
      [true, false].flatMap((c) => [true, false].map((b) => classifyFixtureProbe({ canCreateTable: c, canBindSelect: b }))),
    );
    expect([...verdicts].sort()).toEqual(['both', 'create-only', 'none']);
  });
});

describe('remedyFor', () => {
  it('both is the expected state and authorises the autonomous register', () => {
    const remedy = remedyFor('both');
    expect(remedy).toMatch(/EXPECTED/);
    expect(remedy).toMatch(/creates, populates AND binds/i);
  });

  /**
   * The whole point of keeping this probe after the adoption. If the bind
   * regresses, a build must go back to halting — shipping invented options
   * instead is the ace#1621 defect, which has no downstream symptom.
   */
  it('create-only now reads as a REGRESSION that restores the halt', () => {
    const remedy = remedyFor('create-only');
    expect(remedy).toMatch(/REGRESSION/);
    expect(remedy).toMatch(/must HALT/);
    expect(remedy).toMatch(/upstream-regression-triage/);
  });

  it('every failing verdict routes to upstream-regression-triage at the right repo', () => {
    for (const v of ['create-only', 'none'] as const) {
      expect(remedyFor(v)).toMatch(/voidcraft-labs\/commcare-nova/);
    }
  });
});

/**
 * ace#3126: the probe's teardown only warned, and four `ACE fixture probe`
 * tables sat in the Nova Project every ACE build shares. Live on 2026-12-01
 * the catalog held 88 tables and answered the first page with
 * `complete: false` + `nextCursor`, so the old first-page-only revision lookup
 * could not find a fresh table at all. A mock Nova client stands in for the
 * network; the paging shape is the one observed live.
 */
type Call = { tool: string; args: Record<string, unknown> };
function mockNova(opts: { pages: any[]; failSave?: boolean; failRemoveTable?: boolean }) {
  const calls: Call[] = [];
  const call = async (tool: string, args: Record<string, unknown>) => {
    calls.push({ tool, args });
    if (tool === 'get_lookup_tables') {
      const i = args.cursor ? Number(args.cursor) : 0;
      return opts.pages[i];
    }
    return { ok: true };
  };
  const work = {
    workId: '01900000-0000-7000-8000-000000000000',
    stage: async (tool: string, args: Record<string, unknown>) => {
      calls.push({ tool, args });
      if (tool === 'remove_lookup_table' && opts.failRemoveTable) throw new Error('referenced');
      return { ok: true };
    },
    save: async () => {
      calls.push({ tool: 'save_work', args: {} });
      if (opts.failSave) throw new Error('save_work refused');
      return { kind: 'saved', appId: 'app-1', savedRevision: 2 } as const;
    },
    discard: async () => void calls.push({ tool: 'discard_work', args: {} }),
  };
  return { calls, call, work };
}
const table = (id: string, rev: string) => ({ id, name: 'x', tag: id, tableRevision: rev });
const ids = { appId: 'app-1', moduleUuid: 'm', formUuid: 'f', fieldUuid: 'fld', tableId: 'T-new' };

describe('findTableRevision (ace#3126)', () => {
  it('pages to the end to find a table past the first page', async () => {
    const { call } = mockNova({
      pages: [
        { tables: [table('a', '1')], complete: false, nextCursor: '1' },
        { tables: [table('T-new', '7')], complete: true },
      ],
    });
    expect(await findTableRevision(call, { app_id: 'app-1' }, 'T-new')).toBe('7');
  });

  it('a table not in the catalog is undefined, not a guessed revision', async () => {
    const { call } = mockNova({ pages: [{ tables: [table('a', '1')], complete: true }] });
    expect(await findTableRevision(call, { app_id: 'app-1' }, 'T-new')).toBeUndefined();
  });
});

describe('cleanUpProbeArtifacts (ace#3126)', () => {
  it('runs remove_field, save, re-read, remove_lookup_table, delete_app in that order, and reports clean', async () => {
    const m = mockNova({
      pages: [
        { tables: [table('a', '1')], complete: false, nextCursor: '1' },
        { tables: [table('T-new', '9')], complete: true },
      ],
    });
    const leaked = await cleanUpProbeArtifacts({ call: m.call, work: m.work as any, ...ids });
    expect(leaked).toEqual([]);
    expect(m.calls.map((c) => c.tool)).toEqual([
      'remove_field',
      'save_work',
      'get_lookup_tables',
      'get_lookup_tables',
      'remove_lookup_table',
      'delete_app',
    ]);
    expect(m.calls.find((c) => c.tool === 'remove_lookup_table')!.args).toMatchObject({
      tableId: 'T-new',
      expectedTableRevision: '9',
    });
  });

  it('a field that cannot be unbound leaks the table too, and says so; the table removal is not attempted', async () => {
    const m = mockNova({ pages: [{ tables: [table('T-new', '3')], complete: true }], failSave: true });
    const leaked = await cleanUpProbeArtifacts({ call: m.call, work: m.work as any, ...ids });
    expect(leaked).toHaveLength(2);
    expect(leaked[0]).toMatch(/field fld still bound/);
    expect(leaked[1]).toMatch(/lookup table T-new/);
    expect(m.calls.some((c) => c.tool === 'remove_lookup_table')).toBe(false);
  });

  it('a refused table removal is reported as a leak, not swallowed', async () => {
    const m = mockNova({ pages: [{ tables: [table('T-new', '3')], complete: true }], failRemoveTable: true });
    const leaked = await cleanUpProbeArtifacts({ call: m.call, work: m.work as any, ...ids });
    expect(leaked).toEqual([expect.stringMatching(/lookup table T-new \(referenced\)/)]);
  });

  it('a table missing from the catalog is a leak (the revision is never guessed)', async () => {
    const m = mockNova({ pages: [{ tables: [], complete: true }] });
    const leaked = await cleanUpProbeArtifacts({ call: m.call, work: m.work as any, ...ids });
    expect(leaked).toEqual([expect.stringMatching(/not found in the Project catalog/)]);
  });
});

describe('exitCodeFor (ace#3126)', () => {
  it('a leak turns a clean pass into exit 4', () => {
    expect(exitCodeFor('both', [])).toBe(0);
    expect(exitCodeFor('both', ['lookup table T'])).toBe(4);
  });
  it('a capability regression keeps its own code whether or not something leaked', () => {
    expect(exitCodeFor('create-only', ['x'])).toBe(2);
    expect(exitCodeFor('none', [])).toBe(3);
  });
});
