/**
 * A simulation step's numbers as data, for the generic Labs report
 * (templates/labs/simulation-state.jsx; skills/simulation-build).
 *
 * A simulation of any program freezes one Labs saved run per step. Before this, each simulation
 * needed a hand-written report (render code that knew its program's fields). Now the step's model
 * writes a `SimState` (header tiles + sections of text, tiles, line charts, tables and small maps) and
 * scripts/simulation-freeze.ts saves it as a run of one generic workflow per program.
 */

export type Tone = 'a' | 'b' | 'c' | 'd' | 'muted' | 'good' | 'bad' | 'ink';

export interface Tile {
  label: string;
  value: string | number;
  note?: string;
  tone?: Tone;
}

export interface Series {
  name: string;
  values: (number | null)[];
  tone?: Tone;
  style?: 'solid' | 'dashed' | 'dotted';
}

export interface Chart {
  title: string;
  y?: { min?: number; max?: number; unit?: string };
  series: Series[];
}

export interface TableBlock {
  title?: string;
  columns?: string[];
  rows: (string | number | null)[][];
  align?: ('left' | 'right')[];
  footnote?: string;
  /** Cells to colour, as [row, column, tone]: a value over its limit, a decision made. */
  marks?: [number, number, Tone][];
}

export type LonLat = [number, number];

/** One small map: an optional outline (a ward), filled shapes (work areas, buildings) and points. */
export interface SimMap {
  title: string;
  note?: string;
  outline?: LonLat[];
  shapes?: { ring: LonLat[]; key: string }[];
  points?: { at: LonLat; key: string; label?: string }[];
}

export type Section =
  | { kind: 'text'; title?: string; note?: string; body: string | string[] }
  | { kind: 'tiles'; title?: string; note?: string; tiles: Tile[] }
  | { kind: 'charts'; title?: string; note?: string; x: string[]; charts: Chart[]; wide_last?: boolean }
  | ({ kind: 'table'; note?: string } & TableBlock)
  | { kind: 'tables'; title?: string; note?: string; tables: TableBlock[] }
  | {
      kind: 'maps';
      title?: string;
      note?: string;
      /** What each `key` on the maps means, drawn once above them. */
      legend: { key: string; label: string; tone: Tone; hollow?: boolean }[];
      maps: SimMap[];
    };

export interface SimState {
  /** Small line above the heading: the program, the study. */
  kicker?: string;
  /** "Day 34: Code Round 1". */
  heading: string;
  subtitle?: string;
  tiles?: Tile[];
  sections: Section[];
  footer?: string;
}

/** Labs stores run state as JSON on the run row; keep a step's state well under a megabyte. */
export const MAX_STATE_BYTES = 1_500_000;

const TONES = new Set(['a', 'b', 'c', 'd', 'muted', 'good', 'bad', 'ink']);

function text(v: unknown, at: string): void {
  if (typeof v !== 'string' || !v.trim()) throw new Error(`${at}: needs text`);
}

function tiles(ts: unknown, at: string): void {
  if (!Array.isArray(ts)) throw new Error(`${at}: tiles must be a list`);
  ts.forEach((t, i) => {
    text(t?.label, `${at} tile ${i + 1} label`);
    if (typeof t.value !== 'string' && typeof t.value !== 'number') throw new Error(`${at} tile ${i + 1}: value is text or a number`);
    if (t.tone !== undefined && !TONES.has(t.tone)) throw new Error(`${at} tile ${i + 1}: unknown tone ${t.tone}`);
  });
}

function table(t: TableBlock, at: string): void {
  if (!Array.isArray(t.rows)) throw new Error(`${at}: rows must be a list`);
  const width = t.columns?.length;
  t.rows.forEach((r, i) => {
    if (!Array.isArray(r)) throw new Error(`${at} row ${i + 1}: not a list`);
    if (width !== undefined && r.length !== width) throw new Error(`${at} row ${i + 1}: ${r.length} cells for ${width} columns`);
  });
  (t.marks ?? []).forEach(([r, c, tone]) => {
    if (t.rows[r]?.[c] === undefined) throw new Error(`${at}: mark [${r}, ${c}] is outside the table`);
    if (!TONES.has(tone)) throw new Error(`${at}: unknown mark tone ${tone}`);
  });
}

function lonLat(p: unknown, at: string): void {
  const [lon, lat] = Array.isArray(p) ? p : [];
  if (!Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lon) > 180 || Math.abs(lat) > 90) {
    throw new Error(`${at}: ${JSON.stringify(p)} is not a [longitude, latitude] pair`);
  }
}

function maps(sec: Extract<Section, { kind: 'maps' }>, at: string): void {
  if (!Array.isArray(sec.legend) || !sec.legend.length) throw new Error(`${at}: maps need a legend`);
  sec.legend.forEach((l) => {
    text(l.label, `${at} legend label`);
    if (!TONES.has(l.tone)) throw new Error(`${at} legend "${l.label}": unknown tone ${l.tone}`);
  });
  const keys = new Set(sec.legend.map((l) => l.key));
  sec.maps.forEach((m) => {
    text(m.title, `${at} map title`);
    const where = `${at} map "${m.title}"`;
    if (!m.shapes?.length && !m.points?.length) throw new Error(`${where}: nothing to draw`);
    (m.outline ?? []).forEach((p) => lonLat(p, `${where} outline`));
    [...(m.shapes ?? []), ...(m.points ?? [])].forEach((x) => {
      if (!keys.has(x.key)) throw new Error(`${where}: "${x.key}" is not in the legend`);
    });
    (m.shapes ?? []).forEach((s) => s.ring.forEach((p) => lonLat(p, `${where} shape`)));
    (m.points ?? []).forEach((p) => lonLat(p.at, `${where} point`));
  });
}

/** Checks a step's state before it is frozen; throws with where the problem is. */
export function assertSimState(s: unknown): SimState {
  const st = s as SimState;
  if (!st || typeof st !== 'object') throw new Error('sim state: not an object');
  text(st.heading, 'sim state heading');
  if (st.tiles !== undefined) tiles(st.tiles, 'header');
  if (!Array.isArray(st.sections)) throw new Error('sim state: sections must be a list');
  st.sections.forEach((sec, i) => {
    const at = `section ${i + 1}${'title' in sec && sec.title ? ` (${sec.title})` : ''}`;
    switch (sec.kind) {
      case 'text':
        if (Array.isArray(sec.body)) sec.body.forEach((b, j) => text(b, `${at} paragraph ${j + 1}`));
        else text(sec.body, at);
        break;
      case 'tiles':
        tiles(sec.tiles, at);
        break;
      case 'charts':
        if (!Array.isArray(sec.x) || !sec.x.length) throw new Error(`${at}: charts need an x axis`);
        sec.charts.forEach((c, j) => {
          text(c.title, `${at} chart ${j + 1} title`);
          c.series.forEach((sr) => {
            text(sr.name, `${at} chart "${c.title}" series name`);
            if (sr.values.length !== sec.x.length) {
              throw new Error(`${at} chart "${c.title}" series "${sr.name}": ${sr.values.length} values for ${sec.x.length} x labels`);
            }
          });
        });
        break;
      case 'table':
        table(sec, at);
        break;
      case 'tables':
        sec.tables.forEach((t, j) => table(t, `${at} table ${j + 1}`));
        break;
      case 'maps':
        maps(sec, at);
        break;
      default:
        throw new Error(`${at}: unknown kind ${JSON.stringify((sec as { kind?: unknown }).kind)}`);
    }
  });
  const bytes = Buffer.byteLength(JSON.stringify(st));
  if (bytes > MAX_STATE_BYTES) throw new Error(`sim state is ${bytes} bytes; keep a step under ${MAX_STATE_BYTES} (trim tables)`);
  return st;
}

/** The Labs page of a saved run, with the program it needs to open (lib/simulation-shots.ts). */
export function savedRunUrl(workflowId: number, runId: number, programId: number): string {
  return `https://labs.connect.dimagi.com/labs/workflow/${workflowId}/run/?run_id=${runId}&program_id=${programId}`;
}
