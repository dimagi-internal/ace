import { describe, it, expect, vi } from 'vitest';
import {
  readGoogleDocText,
  isCannotExportError,
  docsDocumentToText,
  GOOGLE_DOC_MIME,
} from '../../lib/drive-doc-text.js';

// The 403 exactly as observed on kaduna-graduation/20261112-2119 (ace#3414).
function cannotExport403() {
  const err: any = new Error('This file cannot be exported by the user.');
  err.code = 403;
  err.errors = [{ reason: 'cannotExportFile', message: 'This file cannot be exported by the user.' }];
  return err;
}

const DOC = {
  body: {
    content: [
      { sectionBreak: {} },
      { paragraph: { elements: [{ textRun: { content: 'schema_version: 1\n' } }] } },
      { paragraph: { elements: [{ textRun: { content: 'rulings:\n' } }, { textRun: { content: '' } }] } },
      {
        table: {
          tableRows: [
            { tableCells: [{ content: [{ paragraph: { elements: [{ textRun: { content: '  - id: r1\n' } }] } }] }] },
          ],
        },
      },
    ],
  },
};

describe('readGoogleDocText (ace#3414)', () => {
  it('returns the export when export succeeds (no Docs call)', async () => {
    const driveClient = { files: { export: vi.fn(async () => ({ data: 'a: 1\n' })) } };
    const docsClient = { documents: { get: vi.fn() } };
    const text = await readGoogleDocText({ fileId: 'f1', mimeType: GOOGLE_DOC_MIME, driveClient, docsClient });
    expect(text).toBe('a: 1\n');
    expect(docsClient.documents.get).not.toHaveBeenCalled();
  });

  it('falls back to documents.get text runs on a 403 cannotExportFile', async () => {
    const driveClient = { files: { export: vi.fn(async () => { throw cannotExport403(); }) } };
    const docsClient = { documents: { get: vi.fn(async () => ({ data: DOC })) } };
    const text = await readGoogleDocText({ fileId: 'f1', mimeType: GOOGLE_DOC_MIME, driveClient, docsClient });
    expect(text).toBe('schema_version: 1\nrulings:\n  - id: r1\n');
    expect(docsClient.documents.get).toHaveBeenCalledWith({ documentId: 'f1' });
  });

  it('names the file and the restriction when both export and Docs fail', async () => {
    const driveClient = { files: { export: vi.fn(async () => { throw cannotExport403(); }) } };
    const docsClient = { documents: { get: vi.fn(async () => { throw new Error('Docs 403'); }) } };
    await expect(
      readGoogleDocText({ fileId: 'f1', mimeType: GOOGLE_DOC_MIME, name: 'operator-rulings.yaml', driveClient, docsClient }),
    ).rejects.toThrow(/doc_export_restricted.*"operator-rulings\.yaml" \(f1\).*cannotExportFile.*Docs 403/s);
  });

  it('does not fall back for a non-Docs mimeType — original error propagates', async () => {
    const orig = cannotExport403();
    const driveClient = { files: { export: vi.fn(async () => { throw orig; }) } };
    const docsClient = { documents: { get: vi.fn() } };
    await expect(
      readGoogleDocText({ fileId: 'f1', mimeType: 'application/vnd.google-apps.spreadsheet', driveClient, docsClient }),
    ).rejects.toBe(orig);
    expect(docsClient.documents.get).not.toHaveBeenCalled();
  });

  it('does not fall back for an unrelated export error', async () => {
    const orig: any = new Error('Not Found');
    orig.code = 404;
    const driveClient = { files: { export: vi.fn(async () => { throw orig; }) } };
    const docsClient = { documents: { get: vi.fn() } };
    await expect(
      readGoogleDocText({ fileId: 'f1', mimeType: GOOGLE_DOC_MIME, driveClient, docsClient }),
    ).rejects.toBe(orig);
    expect(docsClient.documents.get).not.toHaveBeenCalled();
  });
});

describe('isCannotExportError', () => {
  it('recognises the JSON-body message form from the issue', () => {
    expect(
      isCannotExportError(new Error('{"error":{"code":403,"message":"This file cannot be exported by the user.","reason":"cannotExportFile"}}')),
    ).toBe(true);
  });
  it('recognises gaxios response.data reasons', () => {
    expect(
      isCannotExportError({ response: { status: 403, data: { error: { errors: [{ reason: 'cannotExportFile' }] } } } }),
    ).toBe(true);
  });
  it('rejects a plain 403 permission error', () => {
    expect(isCannotExportError({ code: 403, message: 'insufficientFilePermissions' })).toBe(false);
  });
});

describe('docsDocumentToText', () => {
  it('reads the first tab when body is absent (includeTabsContent shape)', () => {
    expect(docsDocumentToText({ tabs: [{ documentTab: DOC }] })).toBe('schema_version: 1\nrulings:\n  - id: r1\n');
  });
});
