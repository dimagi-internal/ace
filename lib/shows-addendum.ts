/**
 * Merge path for the run's shows addendum (ace#3235).
 *
 * `<N>-<phase>/app-screenshot-capture_shows-addendum.yaml` has SEVERAL writers
 * by design: every illustrated Phase 6 producer that opens a `no-shows` frame
 * records its line there (ace#2902), and Phase 6 runs those producers in
 * parallel. Until this module the only write path the skills named was a
 * whole-file upload, whose find-or-create REPLACES the bytes. On
 * bednet-check-2-visit/20261018-0554 `training-deck-generate` uploaded its 5
 * entries over `training-flw-guide`'s 12 (Drive revisions 3,537 → 2,016 bytes)
 * and the guide's evidence was gone until someone noticed `reused: true`.
 *
 * So a writer never writes the file; it MERGES into it:
 *
 *   read current (+ its revisionVersion) → `mergeShowsAddendum` → write with
 *   `ifMatchRevisionId` → re-read → `missingShowsEntries` must be empty.
 *
 * The merge can only ADD or REPLACE the writer's own entries; every other
 * entry survives untouched. The read-back check closes the one window CAS
 * cannot: two writers that both find the file absent and both create it.
 * Each then sees its own entries missing and merges again on top of the
 * survivor. CLI: `scripts/merge-shows-addendum.ts`.
 */
import YAML from 'yaml';
import { readShowsAddendum, type ShowsAddendumEntry } from './caption-backing.js';
import { stringifyDriveYaml } from './yaml-ambiguous-scalars.js';

export interface ShowsAddendumMerge {
  /** The file to write: `{shows: [...]}`, existing entries first, in order. */
  merged: { shows: ShowsAddendumEntry[] };
  /** Entries already in the file that this write did not touch. */
  kept: number;
  /** Incoming entries that matched no existing entry and were appended. */
  added: number;
  /** Existing entries an incoming entry replaced (same frame, new text). */
  replaced: number;
}

/**
 * Two entries describe the same frame when their `file_id`s agree, or — when
 * at least one side carries no `file_id` — their `step`s agree. Two entries
 * with DIFFERENT file_ids are different frames even under the same step name
 * (a crop and its source, or a re-capture), so both are kept.
 */
function sameFrame(a: ShowsAddendumEntry, b: ShowsAddendumEntry): boolean {
  if (a.file_id !== undefined && b.file_id !== undefined && a.file_id === b.file_id) return true;
  if (a.file_id !== undefined && b.file_id !== undefined) return false;
  return a.step !== undefined && b.step !== undefined && a.step === b.step;
}

/**
 * The map form (`shows: {<key>: <text>}`) reads back with the key as BOTH step
 * and file_id. Write it as `step` only, which the gate matches against both
 * columns anyway, rather than inventing a file_id.
 */
function normalise(e: ShowsAddendumEntry): ShowsAddendumEntry {
  if (e.step !== undefined && e.step === e.file_id) return { step: e.step, shows: e.shows };
  return e;
}

/**
 * Merge `incoming` (one writer's entries) into `existing` (the addendum as
 * currently on Drive, parsed — `null`/absent for a file that does not exist
 * yet). Both accept either addendum shape `readShowsAddendum` reads.
 */
export function mergeShowsAddendum(existing: unknown, incoming: unknown): ShowsAddendumMerge {
  const out = readShowsAddendum(existing).map(normalise);
  const touched = new Set<number>();
  let added = 0;
  let replaced = 0;
  for (const raw of readShowsAddendum(incoming)) {
    const e = normalise(raw);
    const i = out.findIndex((x) => sameFrame(x, e));
    if (i === -1) {
      out.push(e);
      touched.add(out.length - 1);
      added++;
      continue;
    }
    // Keep whichever identifiers either side knew: a step-only line upgraded
    // with its file_id must not lose the step, and vice versa.
    const prev = out[i];
    const step = e.step ?? prev.step;
    const fileId = e.file_id ?? prev.file_id;
    out[i] = { ...(step !== undefined ? { step } : {}), ...(fileId !== undefined ? { file_id: fileId } : {}), shows: e.shows };
    if (!touched.has(i)) {
      touched.add(i);
      replaced++;
    }
  }
  return { merged: { shows: out }, kept: out.length - touched.size, added, replaced };
}

/**
 * The writer's entries the CURRENT file does not carry with the same text.
 * Empty = this writer's lines survived; anything else = another writer
 * replaced the file after ours, so merge again on top of what is there now.
 */
export function missingShowsEntries(current: unknown, mine: unknown): ShowsAddendumEntry[] {
  const have = readShowsAddendum(current).map(normalise);
  return readShowsAddendum(mine)
    .map(normalise)
    .filter((e) => !have.some((x) => sameFrame(x, e) && x.shows === e.shows));
}

/** Parse addendum text; empty or whitespace-only is an absent addendum. */
export function parseShowsAddendumText(text: string): unknown {
  return text.trim() ? YAML.parse(text) : null;
}

export function renderShowsAddendumYaml(merged: { shows: ShowsAddendumEntry[] }): string {
  // YAML-1.1-safe like every other Drive YAML writer (ace#2296).
  return stringifyDriveYaml(merged);
}
