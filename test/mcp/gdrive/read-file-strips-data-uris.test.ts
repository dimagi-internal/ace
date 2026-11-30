import { describe, it, expect, vi } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { handleReadFile, handleReadFileToDisk } from '../../../mcp/google-drive-server.js';
import { omitDataUrisForInlineRead } from '../../../lib/inline-data-uri.js';

/**
 * dimagi-internal/ace#3278 — a Drive markdown export embeds every image as a
 * base64 `data:` URI. The live specimen (thread 1a1691a41973d718, an
 * inline-chlorination demo brief) was 163,449 characters of which 4,998 were
 * prose: three screenshots in Drive's reference-definition form. Inline reads
 * must return the prose and SAY images were dropped; `writeToPath` stays
 * verbatim as the way to keep them.
 *
 * Shape transcribed from the real export (see test/lib/inline-data-uri.test.ts
 * for the captured specimen): `![][imageN]` usages, `[imageN]: <data:...>`
 * definitions at the end, empty alt text.
 */
const B64 = (c: string) => 'iVBORw0KGgoAAAANSUhEUgAA' + c.repeat(18_000) + '=';
const PROSE = [
  '# Inline chlorination demo brief',
  '',
  'The dashboard opens on the **chlorine residual** panel — [labs page](https://labs.connect.dimagi.com/x).',
  '',
  '![][image1]',
  '',
  'Then the worker list, filtered to the flagged visits.',
  '',
  '![][image2]',
  '',
  '![][image3]',
  '',
].join('\n');
const EXPORT = PROSE + [
  `[image1]: <data:image/png;base64,${B64('A')}>`,
  '',
  `[image2]: <data:image/png;base64,${B64('B')}>`,
  '',
  `[image3]: <data:image/jpeg;base64,${B64('C')}>`,
  '',
].join('\n');

function fakeDoc(body: string) {
  return {
    files: {
      get: vi.fn(async () => ({
        data: { mimeType: 'application/vnd.google-apps.document', name: 'brief', version: '4' },
      })),
      export: vi.fn(async () => ({ data: body })),
    },
  };
}
const sleep = () => Promise.resolve();

describe('omitDataUrisForInlineRead', () => {
  it('drops the payloads, keeps the prose, and reports what it dropped', () => {
    const r = omitDataUrisForInlineRead(EXPORT, 'Use X to keep them.');
    expect(EXPORT.length).toBeGreaterThan(40_000);
    expect(r.content).not.toContain('base64,');
    expect(r.content.length).toBeLessThan(1_000);
    expect(r.content).toContain('**chlorine residual**');
    expect(r.content).toContain('[labs page](https://labs.connect.dimagi.com/x)');
    expect(r.content.match(/\[screenshot\]/g)).toHaveLength(3);
    expect(r.images_omitted).toMatchObject({ count: 3, chars_before: EXPORT.length });
    expect(r.images_omitted!.mime_types.sort()).toEqual(['image/jpeg', 'image/png']);
    expect(r.images_omitted!.chars_removed).toBe(EXPORT.length - r.content.length);
    expect(r.images_omitted!.note).toContain('Use X to keep them.');
  });

  it('is a no-op (no images_omitted key) on a document with no data URIs', () => {
    const r = omitDataUrisForInlineRead(PROSE, 'unused');
    expect(r.content).toBe(PROSE);
    expect(r).not.toHaveProperty('images_omitted');
  });
});

describe('drive_read_file inline markdown read strips embedded images (ace#3278)', () => {
  it('returns a screenshot-heavy doc inline instead of refusing it as oversized', async () => {
    const fake = fakeDoc(EXPORT);
    const r = await handleReadFile(
      { fileId: 'f1', exportAs: 'text/markdown', maxChars: 40_000 },
      fake as any,
      { sleep },
    );
    expect(r.content).not.toContain('base64,');
    expect(r.content).toContain('# Inline chlorination demo brief');
    expect(r.total_length).toBe(r.content.length);
    expect(r.images_omitted?.count).toBe(3);
    expect(r.images_omitted?.note).toContain('writeToPath');
  });

  it('leaves a text/plain read untouched (no images_omitted)', async () => {
    const fake = fakeDoc('plain prose');
    const r = await handleReadFile({ fileId: 'f1' }, fake as any, { sleep });
    expect(r.content).toBe('plain prose');
    expect(r.images_omitted).toBeUndefined();
  });

  it('writeToPath stays verbatim — it is the way to keep the images', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ace-3278-'));
    const out = path.join(dir, 'brief.md');
    await handleReadFileToDisk({ fileId: 'f1', writeToPath: out, exportAs: 'text/markdown' }, fakeDoc(EXPORT) as any, { sleep });
    expect(fs.readFileSync(out, 'utf8')).toBe(EXPORT);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
