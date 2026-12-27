/**
 * What a person must see for themselves before a simulation is uploaded: that each step's pictures
 * show what its words say (scripts/simulation-check.ts `--reads`, scripts/simulation-upload.ts).
 *
 * lib/simulation-check.ts finds what a file can show. It cannot tell that a picture holds one
 * worker where the step names several, or counts from a later day. So the author opens each picture
 * and writes down what is on it: who, how many, which day. `reads.json` in the simulation folder
 * keeps that with a digest of the step's words and pictures, and the upload refuses a step that was
 * never read, or changed since.
 *
 * Pure: takes the parsed steps and returns verdicts.
 */
import crypto from 'node:crypto';

import type { FrameFacts } from './simulation-check.js';

/** A step as frame.yaml has it, with its files. */
export type ReadableFrame = FrameFacts & { summary?: string; numbers?: { label?: string; value?: unknown }[] };
export type Shows = Record<string, string>;
export type Reads = Record<string, { of: string; read_at: string; shows: Shows }>;

const LEAST = 40;

const words = (f: ReadableFrame) => [f.as_of, f.label, f.summary, f.numbers, f.ran_for_real, f.panels.map((p) => [p.surface, p.title, p.caption])];

/** The step's words and pictures: when either moves, the step is read again. */
export function readDigest(f: ReadableFrame): string {
  const pictures = f.panels.flatMap((p) => [`${p.surface}.png`, `${p.surface}.phone.png`]).map((n) => f.hashes[n] ?? '');
  return crypto.createHash('sha256').update(JSON.stringify([words(f), pictures])).digest('hex').slice(0, 16);
}

/** Notes what the author saw, or throws saying what is not a reading. */
export function noteReads(frames: ReadableFrame[], reads: Reads, given: Record<string, Shows>, now: string): Reads {
  const out: Reads = { ...reads };
  const wrong: string[] = [];
  for (const [dir, shows] of Object.entries(given)) {
    const f = frames.find((x) => x.dir === dir);
    if (!f) {
      wrong.push(`${dir}: no such step`);
      continue;
    }
    for (const p of f.panels) {
      const said = String(shows?.[p.surface] ?? '').trim();
      const at = `${dir} / ${p.surface}`;
      if (said.length < LEAST) wrong.push(`${at}: say what the picture shows, with the people, counts and dates on it (${LEAST} characters or more)`);
      else if ([p.caption, p.title, f.summary].some((t) => t?.trim() === said)) wrong.push(`${at}: that is the step's own wording; say what is on the picture`);
      else if (Object.entries(given).some(([d, s]) => Object.entries(s ?? {}).some(([k, t]) => (d !== dir || k !== p.surface) && String(t).trim() === said))) {
        wrong.push(`${at}: the same words as for another picture; say what is on this one`);
      }
    }
    out[dir] = { of: readDigest(f), read_at: now, shows };
  }
  if (wrong.length) throw new Error(wrong.join('\n'));
  return out;
}

export interface ToRead {
  step: string;
  why: 'never read' | 'changed since it was read';
  pictures: string[];
  /** Names and figures in the step's words that no picture's page text holds: look for these first. */
  not_on_any_page?: string[];
}

/** Capitalised words that are not the first of a sentence, and figures. */
function named(text: string): string[] {
  const names = [...text.matchAll(/(?<=[a-z,;:)] )\p{Lu}[\p{Ll}'’-]{2,}(?: \p{Lu}[\p{Ll}'’-]+)*/gu)].map((m) => m[0]);
  const figures = (text.match(/\d[\d,.]*/g) ?? []).map((x) => x.replace(/[,.]+$/, ''));
  return [...new Set([...names, ...figures])];
}

/** The steps still to read. `pageText` is what the capture saved beside each picture, when it did. */
export function stepsToRead(frames: ReadableFrame[], reads: Reads, pageText: (dir: string, surface: string) => string | undefined = () => undefined): ToRead[] {
  return frames.filter((f) => reads[f.dir]?.of !== readDigest(f)).map((f) => {
    const pages = f.panels.map((p) => pageText(f.dir, p.surface));
    const seen = pages.filter((t) => t !== undefined).join('\n').toLowerCase();
    const missing = seen ? named([f.summary, ...(f.numbers ?? []).map((n) => `: ${n.value}`)].filter(Boolean).join('. ')).filter((x) => !seen.includes(x.toLowerCase())) : [];
    return {
      step: f.dir,
      why: reads[f.dir] ? 'changed since it was read' as const : 'never read' as const,
      pictures: f.panels.flatMap((p) => [`${p.surface}.png`, `${p.surface}.phone.png`]).filter((n) => f.files.includes(n)),
      ...(missing.length ? { not_on_any_page: missing } : {}),
    };
  });
}
