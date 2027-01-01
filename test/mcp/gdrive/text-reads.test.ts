import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_INLINE_MAX_CHARS,
  handleDocsGetText,
  handleDriveSearch,
  handleReadFile,
  handleSlidesGetText,
} from '../../../mcp/google-drive-server.js';
import { ok } from '../../../mcp/lib/tool-error.js';

const run = (content: string, extra = {}) => ({ textRun: { content, ...extra } });
const shape = (content: string, type?: string, objectId?: string) => ({
  objectId,
  shape: { text: { textElements: [{ paragraphMarker: {} }, run(content)] }, ...(type ? { placeholder: { type } } : {}) },
});
/** What the caller gets: the whole answer as the tool prints it. */
const printed = (r: unknown) => ok(r).content[0].text.length;
const para = (...elements: any[]) => ({ paragraph: { elements } });

/** A Drive client whose every id is a plain file, except `shortcut` → `target`. */
const driveClient = (files: any = {}) =>
  ({
    files: {
      get: vi.fn(async ({ fileId }: any) => ({
        data:
          fileId === 'shortcut'
            ? { mimeType: 'application/vnd.google-apps.shortcut', shortcutDetails: { targetId: 'target' } }
            : { mimeType: 'application/vnd.google-apps.presentation', name: 'Deck' },
      })),
      ...files,
    },
  }) as any;

describe('slides_get_text', () => {
  const deck = {
    title: 'Plan',
    slides: [
      {
        pageElements: [
          shape('First\u000btitle\n', 'TITLE'),
          { elementGroup: { children: [shape('in a group\n'), { elementGroup: { children: [shape('in a nested group\n')] } }] } },
          {
            table: {
              tableRows: [
                { tableCells: [{ text: { textElements: [run('Country\n')] } }, { text: { textElements: [run('Cost\n')] } }] },
                { tableCells: [{ text: { textElements: [run('Mali\n')] } }, {}] },
              ],
            },
          },
          { wordArt: { renderedText: 'word art' } },
          { image: {} },
        ],
        slideProperties: {
          notesPage: {
            notesProperties: { speakerNotesObjectId: 'n1' },
            pageElements: [shape('not the notes\n', 'BODY', 'x'), shape('Say this\n', 'BODY', 'n1')],
          },
        },
      },
      { slideProperties: { isSkipped: true } },
    ],
  };
  const client = (d: any) => ({ presentations: { get: vi.fn(async () => ({ data: d })) } }) as any;

  it('gives number, title, text in groups and tables, and speaker notes, and reads the shortcut target', async () => {
    const slides = client(deck);
    const r: any = await handleSlidesGetText({ presentationId: 'shortcut' }, slides, driveClient());
    expect(r.text).toBe(
      '## Slide 1: First title\nin a group\nin a nested group\nCountry | Cost\nMali | \nword art\n[1 picture or chart]\n' +
        'Speaker notes:\nSay this\n\n## Slide 2 (skipped)',
    );
    expect(r).toMatchObject({ title: 'Plan', slide_count: 2, has_more: false, presentationId: 'target', shortcut_resolved: true });
    const asked = slides.presentations.get.mock.calls[0][0];
    expect(asked.presentationId).toBe('target');
    expect(asked.fields).not.toMatch(/masters|layouts/);
  });

  it('bounds the answer, and next_offset walks to the end without losing a character', async () => {
    const big = { slides: [{ pageElements: [shape('😀'.repeat(DEFAULT_INLINE_MAX_CHARS) + 'end')] }] };
    let offset: number | undefined = 0;
    let all = '';
    while (offset !== undefined) {
      const r: any = await handleSlidesGetText({ presentationId: 'd', offset }, client(big), driveClient());
      expect(r.text.length).toBeLessThanOrEqual(DEFAULT_INLINE_MAX_CHARS);
      expect(r.text).not.toMatch(/^[\uDC00-\uDFFF]/);
      all += r.text;
      offset = r.next_offset;
    }
    expect(all).toBe(`## Slide 1\n${'😀'.repeat(DEFAULT_INLINE_MAX_CHARS)}end`);
  });

  it('bounds the whole answer, also when every character is written as two or more', async () => {
    const words = `${'"\n\\\u0001'.repeat(20_000)}end`;
    const big = { title: 'A "deck"', slides: [{ pageElements: [shape(words)] }] };
    let offset: number | undefined = 0;
    let all = '';
    while (offset !== undefined) {
      const r: any = await handleSlidesGetText({ presentationId: 'd', offset }, client(big), driveClient());
      expect(printed(r)).toBeLessThanOrEqual(DEFAULT_INLINE_MAX_CHARS);
      if (r.has_more) expect(printed(r)).toBeGreaterThan(DEFAULT_INLINE_MAX_CHARS - 50);
      all += r.text;
      offset = r.next_offset;
    }
    expect(all).toBe(`## Slide 1\n${words}`);
  });

  it('writes the whole text to a file and returns none of it', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'deck-text-'));
    try {
      const p = join(dir, 'sub', 'deck.txt');
      const r: any = await handleSlidesGetText({ presentationId: 'd', writeToPath: p }, client(deck), driveClient());
      expect(r.text).toBeUndefined();
      expect(readFileSync(p, 'utf8')).toHaveLength(r.total_length);
      const bad = (a: any) => handleSlidesGetText({ presentationId: 'd', ...a }, client(deck), driveClient());
      await expect(bad({ writeToPath: p, limit: 5 })).rejects.toThrow('conflicting_args');
      await expect(bad({ writeToPath: 'deck.txt' })).rejects.toThrow('writeToPath_not_absolute');
      await expect(bad({ writeToPath: join(dir, '.env') })).rejects.toThrow();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('drive_read_file names it when refusing a deck', async () => {
    await expect(handleReadFile({ fileId: 'd' }, driveClient())).rejects.toThrow('slides_get_text');
  });
});

describe('docs_get_text', () => {
  const tab = (tabId: string, title: string, content: any[], rest: any = {}) => ({
    tabProperties: { tabId, title },
    documentTab: { body: { content }, ...rest.documentTab },
    childTabs: rest.childTabs,
  });
  const doc = {
    title: 'Doc',
    tabs: [
      tab('t.0', 'Main', [
        para(run('Hello '), { person: { personProperties: { name: 'A. Person' } } }, { footnoteReference: { footnoteId: 'f', footnoteNumber: '1' } }, run('\n')),
        {
          table: {
            tableRows: [
              { tableCells: [{ content: [para(run('a\n'))] }, { content: [{ table: { tableRows: [{ tableCells: [{ content: [para(run('inner\n'))] }] }] } }] }] },
            ],
          },
        },
        para(run('old', { suggestedDeletionIds: ['s'] }), run('new', { suggestedInsertionIds: ['s'] }), run('\n')),
      ], {
        documentTab: { footnotes: { f: { content: [para(run('a note\n'))] } }, headers: { h: { content: [para(run('Head\n'))] } } },
        childTabs: [tab('t.1', 'Child', [para(run('child words\n'))], { childTabs: [tab('t.2', 'Deep', [para(run('deep words\n'))])] })],
      }),
      tab('t.3', 'Child', [para(run('other\n'))]),
    ],
  };
  const docs = { documents: { get: vi.fn(async () => ({ data: doc })) } } as any;
  const read = (a: any = {}) => handleDocsGetText({ documentId: 'd', ...a }, docs, driveClient()) as Promise<any>;

  it('lists nested tabs and reads one by id or title', async () => {
    const r = await read({ tab: 't.2' });
    expect(r.text).toBe('deep words');
    expect(r.tabs.map((t: any) => [t.tab_id, t.level])).toEqual([['t.0', 0], ['t.1', 1], ['t.2', 2], ['t.3', 0]]);
    expect((await read({ tab: 'deep' })).tab_read).toBe('t.2');
    await expect(read({ tab: 'Child' })).rejects.toThrow('tab_ambiguous');
    await expect(read({ tab: 't.9' })).rejects.toThrow(/tab_not_found.*t\.2/);
  });

  it('reads tables in tables, chips, footnotes, headers and suggestions; no tab means all', async () => {
    const r = await read();
    expect(r.text).toBe(
      '# Tab: Main (t.0)\nHead\n\nHello A. Person[^1]\na | inner\n[suggested deletion: old][suggested insertion: new]\n\n[^1]: a note\n\n' +
        '# Tab: Child (t.1)\nchild words\n\n# Tab: Deep (t.2)\ndeep words\n\n# Tab: Child (t.3)\nother',
    );
    expect((await read({ limit: 5 })).next_offset).toBe(5);
  });

  it('bounds the answer of a Doc with very many tabs, and says that the list is cut', async () => {
    const many = { title: 'Doc', tabs: Array.from({ length: 600 }, (_, i) => tab(`t.${i}`, 'A "tab"', [para(run('word '.repeat(30)))])) };
    const big = { documents: { get: async () => ({ data: many }) } } as any;
    const get = (a: any = {}) => handleDocsGetText({ documentId: 'd', ...a }, big, driveClient()) as Promise<any>;
    let offset: number | undefined = 0;
    let all = '';
    while (offset !== undefined) {
      const r: any = await get({ offset });
      expect(printed(r)).toBeLessThanOrEqual(DEFAULT_INLINE_MAX_CHARS);
      expect(r.tabs.length).toBeGreaterThan(50);
      expect(r.tabs_note).toMatch(/of 600 tabs/);
      all += r.text;
      offset = r.next_offset;
    }
    // The ids the list leaves out are in the headings.
    expect(all).toContain('# Tab: A "tab" (t.599)');
    expect((await get({ tab: 't.599' })).tab_read).toBe('t.599');
    for (const wanted of ['none', 'A "tab"']) {
      const e: Error = await get({ tab: wanted }).then(() => { throw new Error('read'); }, (x) => x);
      expect(e.message).toMatch(/^tab_(not_found|ambiguous)/);
      expect(e.message.length).toBeLessThan(DEFAULT_INLINE_MAX_CHARS);
    }
    expect((await read()).tabs_note).toBeUndefined();
  });
});

describe('drive_search', () => {
  const search = async (args: any, data: any = { files: [] }) => {
    const list = vi.fn(async () => ({ data }));
    const r: any = await handleDriveSearch(args, driveClient({ list }));
    return { r, asked: (list.mock.calls as any)[0][0] };
  };

  it('matches each word of the name, quoted safely, and pages', async () => {
    const { r, asked } = await search({ name: "sam's  plan" }, { files: [{ id: '1' }], nextPageToken: 'n' });
    expect(asked.q).toBe("name contains 'sam\\'s' and name contains 'plan' and trashed = false");
    expect(r).toMatchObject({ has_more: true, next_page_token: 'n' });
    const next = await search({ name: 'plan', pageToken: 'n', pageSize: 10 });
    expect(next.asked).toMatchObject({ pageToken: 'n', pageSize: 10 });
  });

  it('takes a name in double quotes as its words', async () => {
    const q = async (name: string) => (await search({ name })).asked.q.replace(' and trashed = false', '');
    const words = "name contains 'annual' and name contains 'report'";
    expect(await q('"annual report"')).toBe(words);
    expect(await q(' “annual report” ')).toBe(words);
    expect(await q('"annual report" 2026')).toBe(`${words} and name contains '2026'`);
    expect(await q('12" pipe')).toBe(`name contains '12"' and name contains 'pipe'`);
    await expect(search({ name: '""' })).rejects.toThrow('search_needs_a_term');
  });

  it('searches what ACE may already open, never the whole organisation', async () => {
    const { asked } = await search({ name: 'x' });
    expect(asked.corpora).toBe('allDrives');
    expect(asked.useDomainAdminAccess).toBeUndefined();
  });

  it('takes an exact name, words inside, a folder and a type, and refuses an empty search', async () => {
    const { asked } = await search({ exactName: 'a b', text: 'w', folderId: 'F', mimeType: 'application/pdf' });
    expect(asked.q).toBe("name = 'a b' and fullText contains 'w' and 'F' in parents and mimeType = 'application/pdf' and trashed = false");
    // Drive answers 400 to an order on a full-text search.
    expect(asked.orderBy).toBeUndefined();
    await expect(search({ name: ' ', mimeType: 'application/pdf' })).rejects.toThrow('search_needs_a_term');
  });

  it('says when Drive did not search everything', async () => {
    expect((await search({ name: 'x' }, { files: [], incompleteSearch: true })).r.warning).toMatch(/may be missing/);
  });
});
