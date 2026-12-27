#!/usr/bin/env -S ace-tsx
/**
 * Build a time-based simulation's frames from a plan file (skills/simulation-build).
 *
 *   ace-tsx scripts/simulation-capture.ts --plan <sim-plan.yaml> --out <dir> [--only 03-first-visits] [--parallel 4]
 *
 * Writes `<out>/<sim-id>/simulation.yaml` and `frames/<dir>/{frame.yaml, <surface>.png,
 * <surface>.phone.png, <surface>.json}` — the layout ace-web's simulation viewer reads
 * (ace-web docs/specs/2026-12-08-time-based-simulation-design.md). Upload it with
 * scripts/simulation-upload.ts.
 *
 * Run it ONE FRAME AT A TIME (`--only <dir>`), right after the simulation has been stepped to
 * that frame: a capture shows the page as it is when the simulation reached it.
 *
 * Without `--only` every step is captured, `--parallel` at once (default 4): for a programme that is
 * already in its final state. A refused step does not stop the others; all refusals are listed at the end.
 *
 * With a `program_id`, each step records what the programme held in Labs when it was captured
 * (`programme:` in frame.yaml), so scripts/simulation-programme.ts can say when it is out of date.
 *
 * A panel is one of:
 *   - `url:` a page to capture at 1280x800 (full page) and, with `phone: true`, at 390px. For the
 *     monitor this is the frame's Labs workflow SAVED RUN (`…/labs/workflow/<def>/run/?run_id=<run>`),
 *     frozen when the frame was reached; give it as `snapshot:` too. Any other page is live.
 *   - `image:` / `phone_image:` existing local captures to copy (e.g. a device screenshot taken
 *     when the simulation reached that state — say so in `capture_note`).
 * `data:` copies a local JSON file (the numbers the panel shows) as `<surface>.json`.
 * Every panel must carry `provenance: real | synthetic | simulated` (no default), and every link
 * one too (lib/simulation-links.ts). `snapshot:` is only ever a Labs workflow saved run.
 * and `figures_from: product | product_run | typed` (no default): `typed` is anything made up for the
 * simulation that the product did not produce, and the panel's `source` must then say "typed in".
 * `{name}` in a URL, caption or data path is filled from `vars` (and `{date}`, the frame's
 * anchor-calendar date).
 *
 * A frame's `gallery:` lists every OTHER page a reviewer might click into from the step (the key,
 * the firm's list, Connect's work-area and visits pages, the call's responses, the dataset), each
 * captured at the same moment as the step: a page as a screenshot (`g-NN.png`), a download as a
 * preview of the rows it held at this step (`csv_file:`, written by whoever stepped the
 * simulation). Never capture a page whose state has moved on since the step; leave it out.
 *
 * Captures run through canopy's still-capture command (lib/simulation-shots.ts): the same guards
 * as canopy's DDD recorder. A shot that lands on a sign-in page, an HTTP error, a blank page, a
 * known empty state ("Please select an opportunity…") or misses its `expect_text` fails the frame
 * and writes nothing. Labs workflow URLs get the plan's `program_id` added. The browser uses a
 * Playwright storage state (default ~/.ace/labs-session.json, signed in as ace@).
 *
 * Every panel says what the reader is looking at (lib/simulation-shots.ts `screenLabel`):
 * `shown_on: device | browser`, `screen`, `signed_in_as`, `played_by`, and when it was really
 * captured. A panel copied from a file must give `shown_on` and `captured_on`.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { spawn } from 'node:child_process';

import { parse as parseYaml, stringify as toYaml } from 'yaml';

import { assertFiguresFrom } from '../lib/simulation-check.js';
import { assertGalleryPlan, csvPreview, galleryImageName, type GalleryPlan } from '../lib/simulation-gallery.js';
import { loadPluginEnv } from '../lib/load-plugin-env.js';
import { makeLabsCall } from '../lib/labs-rpc.js';
import { runPool } from '../lib/run-pool.js';
import { parseLinks, parseSnapshot } from '../lib/simulation-links.js';
import { readProgramme, type ProgrammeRecord } from '../lib/simulation-programme.js';
import {
  assertRealStepNamesActors,
  assertShotsOk,
  buildShot,
  frameTakenAt,
  canopyStillCommand,
  expandHome,
  screenLabel,
  withProgram,
  type CaptureOptions,
  type Shot,
} from '../lib/simulation-shots.js';
import { assertProvenance, fillTemplate, simDate } from '../lib/simulation-time.js';
import { safeErrorText } from '../lib/safe-error.js';

loadPluginEnv(import.meta.url);

interface PanelPlan {
  surface: string;
  title: string;
  provenance: string;
  provenance_note?: string;
  /** Provenance in words: "Real Labs page · simulated data (…)". */
  source?: string;
  url?: string;
  phone?: boolean;
  image?: string;
  phone_image?: string;
  data?: string;
  wait_for?: string;
  /** A different Playwright storage state for this panel (e.g. ~/.ace/connect-session.json). */
  storage_state?: string;
  /** Capture only this element (e.g. `section[aria-label="Back checks"]`); its absence fails. */
  selector?: string;
  wait_ms?: number;
  full_page?: boolean;
  /** Click this element first, if present (e.g. a menu's "Hide menu" button). */
  click?: string;
  /** Desktop viewport width (default 1280). */
  width?: number;
  /** Viewport height (with full_page: false, the capture is exactly this tall). */
  height?: number;
  /** Crop a long page between two texts (one conversation out of a chat page). */
  clip?: { from_text: string; to_text: string; pad?: number; last?: boolean };
  /** Text that must be on the page, and text that must not (added to the host's empty states). */
  expect_text?: string[];
  forbid_text?: string[];
  allow_missing_pictures?: boolean;
  /** What the reader is looking at (lib/simulation-shots.ts). */
  shown_on?: 'device' | 'browser';
  screen?: string;
  signed_in_as?: string;
  played_by?: string;
  /** For `image:`/`phone_image:` panels: the real date it was captured (YYYY-MM-DD). */
  captured_on?: string;
  caption?: string;
  capture_note?: string;
  /** Why this picture is also shown on another screen, or is another Labs programme's page: without
   * it scripts/simulation-check.ts refuses either. */
  same_picture?: string;
  other_programme?: string;
  /** Why it is right that this live page was captured after the same page on a later step. */
  later_state?: string;
  /** Required: `product`, `product_run` or `typed` (lib/simulation-check.ts FIGURES_FROM). */
  figures_from?: string;
  highlights?: string[];
  /** The live objects this panel shows, each with its provenance (lib/simulation-links.ts). */
  links?: { label: string; url: string; provenance: string; access?: string; other_programme?: string }[];
  /** The frozen copy: a Labs workflow saved run only. */
  snapshot?: { url: string; label?: string; other_programme?: string };
}

interface FramePlan {
  dir: string;
  as_of: string;
  label: string;
  summary?: string;
  numbers?: { label: string; value: string }[];
  /** What genuinely ran through a real system at this step, in one line ("Ran for real on 5 Dec: ..."). */
  ran_for_real?: string;
  /** Where a person does or watches this step's work (Connect's work-area, assignment and visits
   * pages; the Labs monitor run), shown prominently in the step. */
  manage_links?: { label: string; url: string; access?: string; blocked?: string; other_programme?: string }[];
  /** Every page a reviewer might click into from this step, captured now (lib/simulation-gallery.ts):
   * pages as screenshots (g-NN.png), downloads as a preview of the rows they held at this step. */
  gallery?: GalleryPlan[];
  changes?: { surface: string; text: string; provenance: string }[];
  panels: PanelPlan[];
}

interface SimPlan {
  id: string;
  title: string;
  summary?: string;
  /** One line saying the whole thing is a simulation. */
  banner?: string;
  opp: string;
  period: { start: string; weeks: number };
  calendar: { day1: string };
  /** The Labs program: added to every Labs workflow URL that lacks a program/opportunity. */
  program_id?: number;
  vars?: Record<string, string | number>;
  storage_state?: string;
  surfaces: string[];
  /** Every link worth clicking, grouped (Labs, Connect, CommCare HQ, …). */
  links?: { group: string; label: string; url: string; provenance: string; access?: string; note?: string; other_programme?: string }[];
  frames: FramePlan[];
  events?: { at: string; surface: string; text: string; provenance: string; frame?: string }[];
}

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

/** Runs canopy's still-capture for one frame's shots; throws naming any refused shot. */
async function runShots(shots: Shot[], dir: string): Promise<void> {
  if (!shots.length) return;
  const shotsFile = path.join(dir, '.shots.json');
  const reportFile = path.join(dir, '.shots-report.json');
  fs.writeFileSync(shotsFile, JSON.stringify(shots, null, 2));
  fs.rmSync(reportFile, { force: true });
  const code = await new Promise<number | null>((resolve, reject) => {
    spawn('/bin/bash', ['-c', canopyStillCommand(shotsFile, reportFile)], { stdio: ['ignore', 'inherit', 'inherit'] })
      .on('error', reject).on('close', resolve);
  });
  if (!fs.existsSync(reportFile)) throw new Error(`${path.basename(dir)}: canopy still-capture failed before reporting (exit ${code})`);
  assertShotsOk(JSON.parse(fs.readFileSync(reportFile, 'utf8')));
}

async function main() {
  const planPath = arg('plan');
  const out = arg('out');
  const only = arg('only');
  if (!planPath || !out) {
    console.error('usage: simulation-capture.ts --plan <sim-plan.yaml> --out <dir> [--only <frame dir>] [--parallel <n>]');
    process.exit(2);
  }
  const planDir = path.dirname(path.resolve(planPath));
  const local = (p: string) => (path.isAbsolute(expandHome(p)) ? expandHome(p) : path.join(planDir, p));
  // merge: true so a plan can reuse a panel with `<<: *anchor` (YAML 1.2 leaves `<<` a plain key).
  const plan = parseYaml(fs.readFileSync(planPath, 'utf8'), { merge: true }) as SimPlan;
  const root = path.join(path.resolve(out), plan.id);
  fs.mkdirSync(path.join(root, 'frames'), { recursive: true });
  const storage = expandHome(plan.storage_state ?? '~/.ace/labs-session.json');
  const prog = (u: string) => withProgram(u, plan.program_id);
  if (!fs.existsSync(storage)) throw new Error(`no storage state at ${storage}`);

  const report: Record<string, string[]> = {};
  const frames = plan.frames.filter((f) => !only || f.dir === only);
  if (!frames.length) throw new Error(`no step ${only} in ${planPath}`);
  let programme: ProgrammeRecord | undefined;
  if (plan.program_id) {
    try {
      programme = await readProgramme(makeLabsCall(), plan.program_id);
    } catch (e) {
      console.error(`The programme's counts were not recorded, so nothing will say when this simulation is out of date: ${safeErrorText(e)}`);
    }
  }
  const captureFrame = async (frame: FramePlan) => {
    const date = simDate(frame.as_of, plan.calendar.day1);
    const vars = { ...(plan.vars ?? {}), date };
    const dir = path.join(root, 'frames', frame.dir);
    fs.mkdirSync(dir, { recursive: true });
    const takenAt = new Date().toISOString();
    const panels: Record<string, unknown>[] = [];
    const shots: Shot[] = [];
    const copies: [string, string][] = [];
    report[frame.dir] = [];

    // 1. Check the whole frame first: nothing is captured for a frame that will not validate.
    for (const p of frame.panels) {
      const where = `${frame.dir} / ${p.surface}`;
      const provenance = assertProvenance(p.provenance, where);
      if (!p.url && !p.image && !p.phone_image) throw new Error(`${where}: a panel needs url or image`);
      const entry: Record<string, unknown> = {
        surface: p.surface,
        title: p.title,
        provenance,
        figures_from: assertFiguresFrom(p.figures_from, where),
        ...(p.provenance_note ? { provenance_note: p.provenance_note } : {}),
        // Provenance in words, shown on the panel instead of a badge (ace-web#951).
        ...(p.source ? { source: p.source } : {}),
        caption: p.caption ? fillTemplate(p.caption, vars) : '',
        ...(p.capture_note ? { capture_note: fillTemplate(p.capture_note, vars) } : {}),
        ...(p.same_picture ? { same_picture: p.same_picture } : {}),
        ...(p.other_programme ? { other_programme: p.other_programme } : {}),
        ...(p.later_state ? { later_state: p.later_state } : {}),
        ...(p.highlights ? { highlights: p.highlights } : {}),
        ...screenLabel(p, where, takenAt),
        links: parseLinks(
          (p.links ?? []).map((l) => ({ ...l, url: prog(fillTemplate(l.url, vars)) })),
          where,
        ),
      };
      const snapshot = parseSnapshot(
        p.snapshot ? { ...p.snapshot, url: prog(fillTemplate(p.snapshot.url, vars)), taken_at: takenAt } : undefined,
        where,
      );
      if (snapshot) entry.snapshot = snapshot;
      if (p.url) {
        const url = prog(fillTemplate(p.url, vars));
        entry.captured_url = url;
        const opts: CaptureOptions = { ...p, url };
        shots.push(buildShot(where, opts, path.join(dir, `${p.surface}.png`),
          p.phone ? path.join(dir, `${p.surface}.phone.png`) : undefined, storage));
        report[frame.dir].push(`${p.surface}: ${url}`);
      }
      if (p.image) copies.push([local(p.image), path.join(dir, `${p.surface}.png`)]);
      if (p.phone_image) copies.push([local(p.phone_image), path.join(dir, `${p.surface}.phone.png`)]);
      if (p.data) copies.push([local(fillTemplate(p.data, vars)), path.join(dir, `${p.surface}.json`)]);
      panels.push(entry);
    }
    assertRealStepNamesActors({ ran_for_real: frame.ran_for_real, panels: panels as { played_by?: string; signed_in_as?: string }[] }, frame.dir);

    const gallery: Record<string, unknown>[] = [];
    for (const [i, g] of (frame.gallery ?? []).entries()) {
      const where = `${frame.dir} gallery ${i + 1}`;
      assertGalleryPlan(g, where);
      const url = g.url ? prog(fillTemplate(g.url, vars)) : undefined;
      const item: Record<string, unknown> = {
        title: g.title,
        kind: g.kind ?? 'page',
        ...(url ? { url } : {}),
        ...(g.note ? { note: fillTemplate(g.note, vars) } : {}),
        ...(g.blocked ? { blocked: g.blocked } : {}),
        ...(g.other_programme ? { other_programme: g.other_programme } : {}),
        ...(g.figures_from ? { figures_from: assertFiguresFrom(g.figures_from, where) } : {}),
      };
      if ((g.kind ?? 'page') === 'csv') {
        item.preview = csvPreview(fs.readFileSync(local(fillTemplate(g.csv_file!, vars)), 'utf8'));
      } else {
        const name = galleryImageName(i);
        if (g.image) {
          copies.push([local(g.image), path.join(dir, name)]);
        } else {
          shots.push(buildShot(where, {
            url: url!, storage_state: g.storage_state, width: g.width, height: g.height ?? 1400,
            full_page: g.full_page ?? false, click: g.click, wait_ms: g.wait_ms, wait_for: g.wait_for,
            selector: g.selector, expect_text: g.expect_text, forbid_text: g.forbid_text,
          }, path.join(dir, name), undefined, storage));
          report[frame.dir].push(`gallery ${name}: ${url}`);
        }
        item.image = name;
      }
      gallery.push(item);
    }
    for (const [from] of copies) if (!fs.existsSync(from)) throw new Error(`${frame.dir}: no file at ${from}`);

    // 2. Capture (canopy still-capture), then copy files; a refused shot stops before frame.yaml.
    await runShots(shots, dir);
    for (const [from, to] of copies) fs.copyFileSync(from, to);

    fs.writeFileSync(
      path.join(dir, 'frame.yaml'),
      toYaml({
        as_of: frame.as_of,
        label: frame.label,
        summary: frame.summary ?? '',
        // When the step's screens were captured: the latest panel's captured_at, not when this
        // frame was rebuilt (a step of copied 10 Dec screens rebuilt on 14 Dec read "captured 14 Dec").
        taken_at: frameTakenAt(panels.map((p) => p.captured_at), takenAt),
        ...(programme ? { programme } : {}),
        ...(frame.ran_for_real ? { ran_for_real: frame.ran_for_real } : {}),
        ...(frame.manage_links?.length
          ? { manage_links: frame.manage_links.map((l) => ({ ...l, url: prog(fillTemplate(l.url, vars)) })) }
          : {}),
        ...(gallery.length ? { gallery } : {}),
        numbers: frame.numbers ?? [],
        changes: (frame.changes ?? []).map((c) => ({
          ...c,
          provenance: assertProvenance(c.provenance, `${frame.dir} change "${c.text}"`),
        })),
        panels,
      }, { aliasDuplicateObjects: false }),
    );
  };
  await runPool(frames, Number(arg('parallel') ?? 4), captureFrame);

  for (const ev of plan.events ?? []) assertProvenance(ev.provenance, `event "${ev.text}"`);
  fs.writeFileSync(
    path.join(root, 'simulation.yaml'),
    toYaml({
      id: plan.id,
      title: plan.title,
      // One line at the top of the viewer saying the whole thing is a simulation (ace-web#951).
      ...(plan.banner ? { banner: plan.banner } : {}),
      summary: plan.summary ?? '',
      opp: plan.opp,
      period: plan.period,
      // The real date of Day 1: lets scripts/simulation-check.ts refuse a step dated after today.
      calendar: plan.calendar,
      ...(plan.program_id ? { program_id: plan.program_id } : {}),
      surfaces: plan.surfaces,
      links: parseLinks((plan.links ?? []).map((l) => ({ ...l, url: prog(l.url) })), 'simulation.yaml', { group: true }),
      frames: plan.frames.map((f) => ({ dir: f.dir, as_of: f.as_of, label: f.label })),
      events: plan.events ?? [],
    }, { aliasDuplicateObjects: false }),
  );
  console.log(JSON.stringify({ out: root, captured: report }, null, 2));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => {
    console.error(safeErrorText(e));
    process.exit(1);
  });
}
