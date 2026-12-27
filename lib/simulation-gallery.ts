/**
 * A simulation step's gallery (skills/simulation-build): every page a reviewer might click into
 * from the step, captured when the simulation reached it (Jon, 2026-12-09: "wouldn't it make sense
 * to have a screen shot of anything we might want to click in to as well"). A web page is a
 * screenshot; a download (CSV) is a preview of its first rows instead, built here.
 *
 * ace-web reads frame.yaml `gallery: [{title, url, kind: page|csv, image, preview, note, blocked}]`
 * (apps/opps/simulations.py `_gallery`; it keeps at most 12 rows and 12 columns of a preview).
 */

export const PREVIEW_ROWS = 12;
export const PREVIEW_COLS = 12;

export interface CsvPreview {
  columns: string[];
  rows: string[][];
  total_rows: number;
  note: string;
}

/** RFC 4180-ish CSV: quoted fields, doubled quotes, CRLF or LF. */
export function parseCsv(text: string): string[][] {
  const out: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') {
        quoted = false;
      } else {
        field += c;
      }
    } else if (c === '"') {
      quoted = true;
    } else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      out.push(row);
      row = [];
      field = '';
    } else {
      field += c;
    }
  }
  if (field !== '' || row.length) {
    row.push(field);
    out.push(row);
  }
  return out.filter((r) => !(r.length === 1 && r[0] === ''));
}

/** The first rows of a CSV, bounded, with the true row count. A CSV with only a header (or
 *  nothing) previews as no rows, never as an error: "nothing issued yet" is a real state. */
export function csvPreview(text: string, note = ''): CsvPreview {
  const [header = [], ...body] = parseCsv(text);
  const columns = header.slice(0, PREVIEW_COLS);
  return {
    columns,
    rows: body.slice(0, PREVIEW_ROWS).map((r) => columns.map((_, j) => r[j] ?? '')),
    total_rows: body.length,
    note,
  };
}

export interface GalleryPlan {
  title: string;
  /** The live page or download a reader can open. */
  url?: string;
  kind?: 'page' | 'csv';
  /** csv: a local file holding the rows as they were at this step (relative to the plan). */
  csv_file?: string;
  note?: string;
  /** A short tag shown only when the reader can NOT open it ("needs an HQ login"). */
  blocked?: string;
  /** Why this is another Labs programme's page (lib/simulation-check.ts). */
  other_programme?: string;
  /** `product`, `product_run` or `typed` (lib/simulation-check.ts FIGURES_FROM). */
  figures_from?: string;
  /** page: capture options, as a panel's. */
  storage_state?: string;
  width?: number;
  height?: number;
  full_page?: boolean;
  click?: string;
  wait_ms?: number;
  wait_for?: string;
  selector?: string;
  /** page: text that must, or must not, be on it (lib/simulation-shots.ts). */
  expect_text?: string[];
  forbid_text?: string[];
  /** page: an existing local capture to use instead of capturing `url` (say when in `note`). */
  image?: string;
}

/** A gallery entry's image file name in the frame folder: g-01.png, g-02.png, … */
export function galleryImageName(i: number): string {
  return `g-${String(i + 1).padStart(2, '0')}.png`;
}

/** Checks one planned gallery entry; throws with where it is. */
export function assertGalleryPlan(g: GalleryPlan, where: string): void {
  if (!g || typeof g.title !== 'string' || !g.title.trim()) throw new Error(`${where}: a gallery entry needs a title`);
  const kind = g.kind ?? 'page';
  if (kind !== 'page' && kind !== 'csv') throw new Error(`${where} (${g.title}): kind is page or csv`);
  if (g.url !== undefined && !/^https:\/\//.test(g.url)) throw new Error(`${where} (${g.title}): url must be https`);
  if (kind === 'csv' && !g.csv_file) throw new Error(`${where} (${g.title}): a csv entry needs csv_file (its rows at this step)`);
  if (kind === 'page' && !g.url && !g.image) throw new Error(`${where} (${g.title}): a page entry needs url or image`);
}
