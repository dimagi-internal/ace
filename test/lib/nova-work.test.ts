/**
 * lib/nova-work.ts — the private-work lifecycle (voidcraft-labs/commcare-nova#693, ace#2526).
 *
 * Every response shape below is VERBATIM from a live run against
 * mcp.commcare.app on 2026-09-28 (throwaway app "ACE probe work-lifecycle",
 * deleted afterwards), trimmed only of fields the code does not read.
 */
import { describe, it, expect } from 'vitest';
import { NovaWork, classifySaveResult, refusalOf, newRequestId } from '../../lib/nova-work.js';

const SAVED = {
  app_id: '1e1f5c59-aed9-46fa-bebe-0bb2e60a2dc4',
  saved: true,
  work_id: 'd7a8fa76-aced-470a-9359-a9b4f9b014b7',
  batchId: 'genesis:1e1f5c59-aed9-46fa-bebe-0bb2e60a2dc4',
  success: true,
  revision: null,
  saved_revision: 1,
};
const STALE = {
  kind: 'stale-base',
  saved: false,
  baseSeq: 1,
  message:
    'The saved app changed after this work began. Your pending work is preserved. Inspect it, then discard and restart from the current app.',
  success: false,
  currentSeq: 2,
};
const STAGED = {
  ok: true,
  saved: false,
  work_id: 'd7a8fa76-aced-470a-9359-a9b4f9b014b7',
  revision: 'e1106e97-03f8-405e-b06d-6953b93c7b17:4',
  diagnostics: { canCommit: true, findingCount: 0 },
};
const REFERENCED = {
  code: 'referenced',
  error: 'One or more apps still reference this lookup resource.',
  blockingApps: [{ appId: '1e1f5c59-aed9-46fa-bebe-0bb2e60a2dc4', deleted: false }],
};

// add_fields refusing a field, returned as DATA (not isError) — verbatim from
// smallholder-seasonal/20261118-1344, 2026-11-23 (ace#3451). No success/code/ok.
const ADD_FIELDS_REFUSED = {
  error:
    'No fields were added to "Farm plan" — 1 of 1 field(s) could not be assembled:\n- "63751633-...": the insertion anchor must name an existing sibling in the insertion parent.\nFix the listed field(s) and re-issue the call.',
  saved: false,
  work_id: '2369bb99-...',
  revision: null,
};

describe('classifySaveResult', () => {
  it('a real save', () => {
    expect(classifySaveResult(SAVED)).toEqual({ kind: 'saved', appId: SAVED.app_id, savedRevision: 1 });
  });

  it('a stale-base refusal — returned as DATA, no isError — is not a save', () => {
    expect(classifySaveResult(STALE)).toEqual({ kind: 'stale', message: STALE.message });
  });

  it('a staged mutation receipt is not a save, even though ok:true', () => {
    expect(classifySaveResult(STAGED).kind).toBe('refused');
  });

  it('garbage is not a save', () => {
    expect(classifySaveResult(undefined).kind).toBe('refused');
    expect(classifySaveResult({ saved: true }).kind).toBe('refused'); // no app_id
  });
});

describe('refusalOf', () => {
  it('names refusals Nova returns as data', () => {
    expect(refusalOf(STALE)).toMatch(/saved app changed/);
    expect(refusalOf(REFERENCED)).toMatch(/^referenced:/);
  });

  it('names an add_fields refusal shaped {error, saved:false, revision:null} (ace#3451)', () => {
    expect(refusalOf(ADD_FIELDS_REFUSED)).toMatch(/No fields were added/);
  });

  it('passes a staged receipt and a save', () => {
    expect(refusalOf(STAGED)).toBeNull();
    expect(refusalOf(SAVED)).toBeNull();
  });
});

describe('newRequestId', () => {
  it('is unique per call — a reused id with changed input is refused upstream', () => {
    expect(newRequestId('x')).not.toBe(newRequestId('x'));
  });
});

/** A fake Nova that mimics the observed lifecycle. */
function fakeNova(opts: { staleOnSave?: boolean; emptyCandidate?: boolean } = {}) {
  const calls: Array<{ name: string; args: Record<string, unknown> }> = [];
  let seq = 0;
  // emptyCandidate: a content-refused stage still opens a candidate — a
  // revision with ZERO steps (observed live 2026-09-28, ace#2536).
  let revision: string | null = opts.emptyCandidate ? 'R:0' : null;
  const call = async (name: string, args: Record<string, unknown>) => {
    calls.push({ name, args });
    switch (name) {
      case 'begin_work':
        return { work_id: 'W', project_id: 'P', app_id: (args.app_id as string) ?? null };
      case 'get_work':
        return {
          work_id: 'W',
          revision,
          pending_changes: revision && revision !== 'R:0' ? 1 : 0,
          stale: !!opts.staleOnSave,
        };
      case 'save_work':
        if (revision === 'R:0') {
          return { success: false, saved: false, error_type: 'invalid_input', message: 'This change set has no staged steps, so there is nothing to commit.' };
        }
        if (args.expected_revision !== revision) {
          throw new Error('Nova save_work rejected the call: Read the work and use its current revision');
        }
        if (opts.staleOnSave) return STALE;
        revision = null;
        return SAVED;
      case 'discard_work':
        revision = null;
        return { success: true, discarded: true };
      default:
        revision = `R:${++seq}`;
        return { ...STAGED, revision };
    }
  };
  return { call, calls };
}

describe('NovaWork', () => {
  it('stages with work_id + a fresh request_id, then saves with the latest revision', async () => {
    const nova = fakeNova();
    const w = await NovaWork.begin({ newApp: { name: 'x' } }, { call: nova.call });
    await w.stage('create_module', { name: 'M' });
    await w.stage('create_form', { moduleUuid: 'M', name: 'F', type: 'survey' });
    const out = await w.save();
    expect(out).toMatchObject({ kind: 'saved', appId: SAVED.app_id });
    expect(w.appId).toBe(SAVED.app_id);

    const staged = nova.calls.filter((c) => c.name.startsWith('create_'));
    for (const c of staged) {
      expect(c.args.work_id).toBe('W');
      expect(typeof c.args.request_id).toBe('string');
    }
    expect(staged[0].args.request_id).not.toBe(staged[1].args.request_id);
    expect(nova.calls.find((c) => c.name === 'save_work')!.args.expected_revision).toBe('R:2');
  });

  it('begin on an existing app passes app_id; new_app carries project_id only when given', async () => {
    const nova = fakeNova();
    await NovaWork.begin({ appId: 'A' }, { call: nova.call });
    await NovaWork.begin({ newApp: { name: 'n', projectId: 'P' } }, { call: nova.call });
    await NovaWork.begin({ newApp: { name: 'n' } }, { call: nova.call });
    const begins = nova.calls.filter((c) => c.name === 'begin_work').map((c) => c.args);
    expect(begins[0].app_id).toBe('A');
    expect(begins[1].new_app).toEqual({ name: 'n', project_id: 'P' });
    expect(begins[2].new_app).toEqual({ name: 'n' });
  });

  it('refuses to stage a mutation that still carries app_id', async () => {
    const nova = fakeNova();
    const w = await NovaWork.begin({ appId: 'A' }, { call: nova.call });
    await expect(w.stage('add_fields', { app_id: 'A', formUuid: 'F', fields: [] })).rejects.toThrow(/work_id, not app_id/);
  });

  it('THROWS on a stale save rather than reporting success', async () => {
    const nova = fakeNova({ staleOnSave: true });
    const w = await NovaWork.begin({ appId: 'A' }, { call: nova.call });
    await w.stage('edit_field', { fieldUuid: 'f', updates: { label: 'x' } });
    await expect(w.save()).rejects.toThrow(/stale/);
  });

  it('save with nothing pending is a no-op, not a call', async () => {
    const nova = fakeNova();
    const w = await NovaWork.begin({ appId: 'A' }, { call: nova.call });
    expect(await w.save()).toEqual({ kind: 'nothing-pending' });
    expect(nova.calls.some((c) => c.name === 'save_work')).toBe(false);
  });

  it('an EMPTY candidate (revision, zero steps) is nothing-pending, and is discarded rather than saved (ace#2536)', async () => {
    // Live: three content-refused add_fields left get_work at
    // {revision: "…:0", pending_changes: 0}; save() then called save_work and threw
    // "refused … no staged steps" — the right direction, the wrong cause.
    const nova = fakeNova({ emptyCandidate: true });
    const w = await NovaWork.begin({ appId: 'A' }, { call: nova.call });
    expect(await w.save()).toEqual({ kind: 'nothing-pending' });
    expect(nova.calls.some((c) => c.name === 'save_work')).toBe(false);
    const discard = nova.calls.find((c) => c.name === 'discard_work');
    expect(discard?.args.expected_revision).toBe('R:0');
    expect(w.revision).toBeNull();
  });

  it('a refusal returned as data from a stage() throws', async () => {
    const call = async (name: string) => (name === 'begin_work' ? { work_id: 'W' } : REFERENCED);
    const w = await NovaWork.begin({ appId: 'A' }, { call });
    await expect(w.stage('remove_lookup_table', { tableId: 't', expectedTableRevision: '1' })).rejects.toThrow(
      /referenced/,
    );
  });

  it('an add_fields refusal returned as data throws from stage() instead of passing as staged (ace#3451)', async () => {
    const call = async (name: string) => (name === 'begin_work' ? { work_id: 'W' } : ADD_FIELDS_REFUSED);
    const w = await NovaWork.begin({ appId: 'A' }, { call });
    await expect(w.stage('add_fields', { formUuid: 'F', fields: [] })).rejects.toThrow(/add_fields refused: No fields were added/);
    expect(w.revision).toBeNull();
  });
});
