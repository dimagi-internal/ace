import { describe, it, expect, vi, beforeEach } from 'vitest';
import { handleDocsBatchUpdate } from '../../../mcp/google-drive-server.js';

/** A delivered doc that a person has since changed is not ACE's to edit silently. */
const requests = [{ replaceAllText: { containsText: { text: 'a' }, replaceText: 'b' } }];
const batchUpdate = vi.fn();
const get = vi.fn();
const docs = { documents: { batchUpdate } } as any;
const drive = { files: { get } } as any;
const run = (extra = {}) =>
  handleDocsBatchUpdate({ documentId: 'doc-1', requests, ...extra }, docs, drive);
const lastEditor = (emailAddress?: string) =>
  get.mockResolvedValue({ data: emailAddress ? { lastModifyingUser: { displayName: 'X', emailAddress } } : {} });

beforeEach(() => {
  get.mockReset();
  batchUpdate.mockReset();
  batchUpdate.mockResolvedValue({ data: { documentId: 'doc-1', replies: [{}] } });
});

describe('docs_batch_update leaves a doc somebody else changed last alone', () => {
  it('refuses, writes nothing, and names the way forward', async () => {
    lastEditor('reader@example.org');
    await expect(run()).rejects.toThrow(/NOT EDITED.*canopy gdoc suggest.*editOverOthers/s);
    expect(batchUpdate).not.toHaveBeenCalled();
  });

  it('edits it when the caller says a person asked', async () => {
    lastEditor('reader@example.org');
    await run({ editOverOthers: true });
    expect(batchUpdate).toHaveBeenCalledOnce();
  });

  it.each(['ace@dimagi-ai.com', 'ACE@Dimagi-AI.com', 'ace-sa@x.iam.gserviceaccount.com'])(
    'edits a doc ACE changed last (%s)', async (email) => {
      lastEditor(email);
      await run();
      expect(batchUpdate).toHaveBeenCalledOnce();
    });

  it('edits when Drive names nobody, or cannot be asked', async () => {
    lastEditor();
    await run();
    get.mockRejectedValue(new Error('403'));
    await run();
    expect(batchUpdate).toHaveBeenCalledTimes(2);
  });
});
