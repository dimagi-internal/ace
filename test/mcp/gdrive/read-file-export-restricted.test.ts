import { describe, it, expect, vi } from 'vitest';
import { handleReadFile } from '../../../mcp/google-drive-server.js';

/**
 * ace#3414 — drive_read_file on an export-restricted Google Doc (Drive 403
 * cannotExportFile, seen on smallholder-seasonal opp.yaml 2026-11-18) falls
 * back to the Docs API instead of failing, and fails with the file named when
 * the fallback is refused too.
 */
function makeFakeDrive(exportImpl: () => any) {
  return {
    files: {
      get: vi.fn(async () => ({
        data: { mimeType: 'application/vnd.google-apps.document', name: 'opp.yaml', version: '9' },
      })),
      export: vi.fn(async () => exportImpl()),
    },
  };
}

function cannotExport403(): never {
  const err: any = new Error('This file cannot be exported by the user.');
  err.code = 403;
  err.errors = [{ reason: 'cannotExportFile' }];
  throw err;
}

const sleep = () => Promise.resolve();

describe('drive_read_file: export-restricted Google Doc (ace#3414)', () => {
  it('falls back to the Docs API when export answers 403 cannotExportFile', async () => {
    const fake = makeFakeDrive(cannotExport403);
    const docsClient = {
      documents: {
        get: vi.fn(async () => ({
          data: { body: { content: [{ paragraph: { elements: [{ textRun: { content: 'slug: x\n' } }] } }] } },
        })),
      },
    };
    const r = await handleReadFile({ fileId: 'f1' }, fake as any, { sleep, docsClient: docsClient as any });
    expect(r.content).toBe('slug: x\n');
    expect(r.name).toBe('opp.yaml');
    expect(docsClient.documents.get).toHaveBeenCalledWith({ documentId: 'f1' });
  });

  it('names the file when the Docs API refuses too', async () => {
    const fake = makeFakeDrive(cannotExport403);
    const docsClient = { documents: { get: vi.fn(async () => { throw new Error('nope'); }) } };
    await expect(
      handleReadFile({ fileId: 'f1' }, fake as any, { sleep, docsClient: docsClient as any }),
    ).rejects.toThrow(/doc_export_restricted.*"opp\.yaml" \(f1\)/s);
  });
});
