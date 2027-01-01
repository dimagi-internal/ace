/**
 * The words of a Google Slides deck or Google Doc as plain text, and the Drive
 * search query. Pure: API JSON in, text out. The atoms are `slides_get_text`,
 * `docs_get_text` and `drive_search` in `mcp/google-drive-server.ts`.
 *
 * The raw API answers carry every style and geometry field: a picture-heavy deck
 * is millions of characters of JSON around a few pages of words.
 */

// ---------------------------------------------------------------- paging

export interface TextPage {
  total_length: number;
  offset: number;
  returned_length: number;
  has_more: boolean;
  /** Pass as `offset` for the next part. Absent on the last part. */
  next_offset?: number;
  text: string;
}

/**
 * One part of `text`: at most `limit` characters, and at most `room` once printed as JSON, where a
 * quote or a line break takes two. Never cut inside a character, and never empty before the end.
 */
export function pageText(text: string, offset: number, limit: number, room = Infinity): TextPage {
  let end = offset;
  let printed = 0;
  while (end < text.length) {
    const ch = String.fromCodePoint(text.codePointAt(end)!);
    printed += JSON.stringify(ch).length - 2;
    if (end > offset && (end + ch.length - offset > limit || printed > room)) break;
    end += ch.length;
  }
  const part = text.slice(offset, end);
  const has_more = offset + part.length < text.length;
  return {
    total_length: text.length,
    offset,
    returned_length: part.length,
    has_more,
    ...(has_more ? { next_offset: offset + part.length } : {}),
    text: part,
  };
}

// ---------------------------------------------------------------- slides

/** What `presentations.get` must return for `deckToText`: no masters, layouts or thumbnails. */
export const DECK_TEXT_FIELDS =
  'presentationId,title,slides(objectId,pageElements,slideProperties(isSkipped,notesPage(notesProperties,pageElements)))';

/** Slides writes a soft line break as a vertical tab. */
function tidy(s: string): string {
  return s.replace(/\u000b/g, '\n').replace(/[ \t]+\n/g, '\n').trim();
}

function slideRunsToText(text: any): string {
  let out = '';
  for (const el of text?.textElements ?? []) {
    if (el?.paragraphMarker?.bullet) out += `${'  '.repeat(el.paragraphMarker.bullet.nestingLevel ?? 0)}- `;
    out += el?.textRun?.content ?? el?.autoText?.content ?? '';
  }
  return tidy(out);
}

/** Every element, with the children of groups (at any depth) in place of the group. */
function flatten(elements: any[] | undefined): any[] {
  return (elements ?? []).flatMap((el) => (el?.elementGroup ? flatten(el.elementGroup.children) : [el]));
}

function rowsToText(rows: string[][]): string {
  return rows
    .filter((cells) => cells.some(Boolean))
    .map((cells) => cells.join(' | '))
    .join('\n');
}

function slideElementToText(el: any): string {
  if (el?.shape) return slideRunsToText(el.shape.text);
  if (el?.wordArt) return tidy(el.wordArt.renderedText ?? '');
  if (el?.table) {
    return rowsToText(
      (el.table.tableRows ?? []).map((r: any) => (r.tableCells ?? []).map((c: any) => slideRunsToText(c?.text))),
    );
  }
  return '';
}

const TITLE_PLACEHOLDERS = new Set(['TITLE', 'CENTERED_TITLE']);

function notesToText(notesPage: any): string {
  const els = flatten(notesPage?.pageElements);
  const id = notesPage?.notesProperties?.speakerNotesObjectId;
  const box =
    els.find((e) => id && e?.objectId === id) ?? els.find((e) => e?.shape?.placeholder?.type === 'BODY');
  return box ? slideElementToText(box) : '';
}

/** `## Slide 3: <title>`, the slide's words, then `Speaker notes:`, for every slide. */
export function deckToText(deck: any): string {
  return (deck?.slides ?? [])
    .map((slide: any, i: number) => {
      const els = flatten(slide?.pageElements);
      const titleEl = els.find((e) => TITLE_PLACEHOLDERS.has(e?.shape?.placeholder?.type) && slideElementToText(e));
      const title = titleEl ? slideElementToText(titleEl).replace(/\s*\n\s*/g, ' ') : '';
      const skipped = slide?.slideProperties?.isSkipped ? ' (skipped)' : '';
      const parts = [`## Slide ${i + 1}${skipped}${title ? `: ${title}` : ''}`];
      for (const el of els) {
        const text = el === titleEl ? '' : slideElementToText(el);
        if (text) parts.push(text);
      }
      // Words drawn into a picture or chart are not in the API's text: say there is one.
      const pictures = els.filter((e) => e?.image || e?.sheetsChart).length;
      if (pictures) parts.push(`[${pictures} picture${pictures > 1 ? 's' : ''} or chart${pictures > 1 ? 's' : ''}]`);
      const notes = notesToText(slide?.slideProperties?.notesPage);
      if (notes) parts.push(`Speaker notes:\n${notes}`);
      return parts.join('\n');
    })
    .join('\n\n');
}

// ---------------------------------------------------------------- docs

function docElementToText(pe: any): string {
  const chip =
    pe?.person?.personProperties?.name ??
    pe?.person?.personProperties?.email ??
    pe?.richLink?.richLinkProperties?.title ??
    pe?.richLink?.richLinkProperties?.uri ??
    pe?.dateElement?.dateElementProperties?.displayText;
  if (chip !== undefined) return chip;
  if (pe?.footnoteReference) return `[^${pe.footnoteReference.footnoteNumber ?? ''}]`;
  if (pe?.inlineObjectElement) return '[picture]';
  const run = pe?.textRun;
  const text = run?.content ?? '';
  if (!text.trim()) return text;
  if (run.suggestedDeletionIds?.length) return `[suggested deletion: ${text}]`;
  if (run.suggestedInsertionIds?.length) return `[suggested insertion: ${text}]`;
  return text;
}

function docContentToText(content: any[] | undefined): string {
  let out = '';
  for (const el of content ?? []) {
    if (el?.paragraph) {
      if (el.paragraph.bullet) out += `${'  '.repeat(el.paragraph.bullet.nestingLevel ?? 0)}- `;
      out += (el.paragraph.elements ?? []).map(docElementToText).join('');
    } else if (el?.table) {
      const rows = (el.table.tableRows ?? []).map((r: any) =>
        (r.tableCells ?? []).map((c: any) => tidy(docContentToText(c.content))),
      );
      out += `${rowsToText(rows)}\n`;
    } else if (el?.tableOfContents) {
      out += docContentToText(el.tableOfContents.content);
    }
  }
  return out;
}

function docTabToText(tab: any): string {
  const t = tab?.documentTab;
  const around = (o: any) =>
    Object.values(o ?? {})
      .map((x: any) => tidy(docContentToText(x?.content)))
      .filter(Boolean);
  const notes = new Map<string, string>();
  const collect = (els: any[] | undefined) => {
    for (const el of els ?? []) {
      for (const pe of el?.paragraph?.elements ?? []) {
        const ref = pe?.footnoteReference;
        if (ref) notes.set(ref.footnoteId, `[^${ref.footnoteNumber ?? ''}]: `);
      }
      for (const row of el?.table?.tableRows ?? []) for (const cell of row.tableCells ?? []) collect(cell.content);
    }
  };
  collect(t?.body?.content);
  const footnotes = [...notes]
    .map(([id, label]) => label + tidy(docContentToText(t?.footnotes?.[id]?.content)))
    .join('\n');
  return [...around(t?.headers), tidy(docContentToText(t?.body?.content)), footnotes, ...around(t?.footers)]
    .filter(Boolean)
    .join('\n\n');
}

export interface DocTabText {
  tab_id: string;
  title: string;
  /** 0 for a top tab, 1 for a tab inside it, and so on. */
  level: number;
  text: string;
}

/** Every tab, nested ones right after the tab that holds them (the order the Doc shows). */
export function docTabs(doc: any): DocTabText[] {
  const walk = (tabs: any[] | undefined, level: number): DocTabText[] =>
    (tabs ?? []).flatMap((t) => [
      {
        tab_id: t?.tabProperties?.tabId ?? '',
        title: t?.tabProperties?.title ?? '',
        level,
        text: docTabToText(t),
      },
      ...walk(t?.childTabs, level + 1),
    ]);
  return walk(doc?.tabs, 0);
}

/** The first `items` that take at most `room` characters as `print` writes them. */
export function firstThatFit<T>(items: T[], room: number, print: (item: T) => string): T[] {
  let used = 0;
  const end = items.findIndex((item) => (used += print(item).length) > room);
  return end < 0 ? items : items.slice(0, end);
}

/** Room for the names of tabs in an error. */
const TABS_IN_ERROR = 5_000;

/** The tab named by its id (`t.abc`, as in `?tab=t.abc`) or its exact title. */
export function pickTab(tabs: DocTabText[], wanted: string): DocTabText {
  const byId = tabs.find((t) => t.tab_id === wanted);
  if (byId) return byId;
  const byTitle = tabs.filter((t) => t.title.trim().toLowerCase() === wanted.trim().toLowerCase());
  if (byTitle.length === 1) return byTitle[0];
  const say = (t: DocTabText) => `${t.tab_id} "${t.title}", `;
  const choice = byTitle.length ? byTitle : tabs;
  const shown = firstThatFit(choice, TABS_IN_ERROR, say);
  const list = shown.map(say).join('').slice(0, -2)
    + (shown.length < choice.length ? ` and ${choice.length - shown.length} more; read the Doc without \`tab\`, each heading has its id` : '');
  throw new Error(
    byTitle.length > 1
      ? `tab_ambiguous: ${byTitle.length} tabs are called "${wanted}"; pass the tab id. Tabs: ${list}`
      : `tab_not_found: no tab "${wanted}". Tabs: ${list}`,
  );
}

/** All tabs as one text, each under its own heading when there is more than one. */
export function tabsToText(tabs: DocTabText[]): string {
  if (tabs.length === 1) return tabs[0].text;
  return tabs.map((t) => `# Tab: ${t.title} (${t.tab_id})\n${t.text}`).join('\n\n');
}

// ---------------------------------------------------------------- search

const quote = (s: string) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;

export interface DriveSearchArgs {
  name?: string;
  exactName?: string;
  text?: string;
  folderId?: string;
  mimeType?: string;
}

/**
 * The Drive `q` for a search. `name` matches every word in any order: Drive's
 * `name contains` matches the START of a word, so one clause per word finds
 * "Report, March" from "march report".
 */
export function driveSearchQuery(args: DriveSearchArgs): string {
  // A name contains words, not a phrase: quote marks around some of them would be searched for.
  const words = (args.name ?? '').replace(/(^|\s)["“]([^"“”]*)["”](?=\s|$)/g, '$1$2').split(/\s+/).filter(Boolean);
  const clauses = [
    ...words.map((w) => `name contains ${quote(w)}`),
    ...(args.exactName?.trim() ? [`name = ${quote(args.exactName)}`] : []),
    ...(args.text?.trim() ? [`fullText contains ${quote(args.text.trim())}`] : []),
    ...(args.folderId?.trim() ? [`${quote(args.folderId.trim())} in parents`] : []),
  ];
  if (!clauses.length) {
    throw new Error('search_needs_a_term: pass at least one of name, exactName, text or folderId.');
  }
  if (args.mimeType?.trim()) clauses.push(`mimeType = ${quote(args.mimeType.trim())}`);
  return [...clauses, 'trashed = false'].join(' and ');
}
