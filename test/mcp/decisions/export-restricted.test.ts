import { describe, it, expect, vi } from 'vitest';

import { handleAppendRows, findDecisionsFile } from '../../../mcp/decisions-server.js';

/**
 * ace#3414 — an export-restricted Google Doc (Drive 403 cannotExportFile) in
 * the run folder or the opp's inputs/ must not block every decisions write.
 * The reader falls back to the Docs API; when that fails too it names the
 * file instead of surfacing an opaque Drive error.
 */
function makeFakeDrive() {
  const listQueue: Array<() => any> = [];
  const getQueue: Array<() => any> = [];
  const exportQueue: Array<() => any> = [];
  const createQueue: Array<(args: any) => any> = [];
  const take = (q: Array<(a?: any) => any>, what: string) => async (a?: any) => {
    const fn = q.shift();
    if (!fn) throw new Error(`${what} called more times than queued`);
    return fn(a);
  };
  return {
    queueList(fn: () => any) { listQueue.push(fn); },
    queueGet(fn: () => any) { getQueue.push(fn); },
    queueExport(fn: () => any) { exportQueue.push(fn); },
    queueCreate(fn: (args: any) => any) { createQueue.push(fn); },
    files: {
      list: vi.fn(take(listQueue, 'files.list')),
      get: vi.fn(take(getQueue, 'files.get')),
      export: vi.fn(take(exportQueue, 'files.export')),
      update: vi.fn(async () => { throw new Error('files.update not expected'); }),
      create: vi.fn(take(createQueue, 'files.create')),
    },
  };
}

function cannotExport403() {
  const err: any = new Error('This file cannot be exported by the user.');
  err.code = 403;
  err.errors = [{ reason: 'cannotExportFile' }];
  return err;
}

function docsReturning(text: string) {
  return {
    documents: {
      get: vi.fn(async () => ({
        data: { body: { content: [{ paragraph: { elements: [{ textRun: { content: text } }] } }] } },
      })),
    },
  };
}

const GDOC = 'application/vnd.google-apps.document';
const PINNED_NOW = () => '2026-05-25T20:13:04Z';

const OVERRIDES_YAML = `
schema_version: 1
kind: decision-overrides
opp: bednet-spot-check
updated_at: 2026-07-24T15:02:11Z
overrides:
  - id: archetype-selection
    phase: idea-to-design
    question: Which delivery archetype best fits the intervention?
    ai_default: atomic-visit
    override: focus-group
    override_reasoning: Village-level enrollment; atomic-visit triples FLW days.
    decided_by: expert@partner.org
    decided_at: 2026-07-24T14:58:02Z
    source_run_id: 20260722-1341
`;

const ROW_1 = {
  id: 'archetype-selection',
  phase: '1-design',
  skill: 'idea-to-pdd',
  question: 'Which delivery archetype best fits the intervention?',
  'ai-default': 'atomic-visit',
  options: ['atomic-visit', 'focus-group', 'multi-stage'],
  source: 'idea.md §1',
  status: 'ai-default' as const,
  evidence_basis: 'stated' as const,
  value_set_by: 'ace' as const,
  plain: 'A plain line for a reviewer.',
};

const ARGS = { runFolderId: 'run-folder-id', opportunity: 'bednet-spot-check', run_id: '20260525-2013', rows: [ROW_1] };

function queueInputsFolder(fake: ReturnType<typeof makeFakeDrive>) {
  fake.queueGet(() => ({ data: { parents: ['runs-folder-id'] } }));
  fake.queueGet(() => ({ data: { parents: ['opp-folder-id'] } }));
  fake.queueList(() => ({ data: { files: [{ id: 'inputs-folder-id' }] } }));
}

describe('export-restricted Google Docs fall back to the Docs API (ace#3414)', () => {
  it('findDecisionsFile reads an unexportable decisions.yaml via documents.get', async () => {
    const fake = makeFakeDrive();
    fake.queueList(() => ({ data: { files: [{ id: 'dec-id', name: 'decisions.yaml', mimeType: GDOC }] } }));
    fake.queueExport(() => { throw cannotExport403(); });
    const docs = docsReturning('schema_version: 4\n');
    const r = await findDecisionsFile(fake as any, 'run-folder-id', docs as any);
    expect(r?.content).toBe('schema_version: 4\n');
    expect(docs.documents.get).toHaveBeenCalledWith({ documentId: 'dec-id' });
  });

  it('handleAppendRows binds an override read from an unexportable inputs Doc', async () => {
    const fake = makeFakeDrive();
    fake.queueList(() => ({ data: { files: [] } })); // no decisions.yaml yet
    queueInputsFolder(fake);
    fake.queueList(() => ({
      data: { files: [{ id: 'overrides-file-id', name: 'decision-overrides.yaml', mimeType: GDOC }] },
    }));
    fake.queueExport(() => { throw cannotExport403(); });
    fake.queueList(() => ({ data: { files: [] } })); // no operator-rulings.yaml
    fake.queueCreate(() => ({ data: { id: 'new-file-id', modifiedTime: 't', version: '1' } }));

    const r = await handleAppendRows(ARGS, fake as any, {
      now: PINNED_NOW,
      docsClient: docsReturning(OVERRIDES_YAML) as any,
    });
    expect(r.overridesApplied).toEqual(['archetype-selection']);
    expect(r.added).toBe(1);
  });

  it('names the inputs file when both export and the Docs API refuse it', async () => {
    const fake = makeFakeDrive();
    fake.queueList(() => ({ data: { files: [] } }));
    queueInputsFolder(fake);
    fake.queueList(() => ({ data: { files: [] } })); // no decision-overrides.yaml
    fake.queueList(() => ({
      data: { files: [{ id: 'rulings-id', name: 'operator-rulings.yaml', mimeType: GDOC }] },
    }));
    fake.queueExport(() => { throw cannotExport403(); });
    const docs = { documents: { get: vi.fn(async () => { throw new Error('Docs API 403'); }) } };
    await expect(
      handleAppendRows(ARGS, fake as any, { now: PINNED_NOW, docsClient: docs as any }),
    ).rejects.toThrowError(/doc_export_restricted.*operator-rulings\.yaml.*rulings-id/s);
  });
});
