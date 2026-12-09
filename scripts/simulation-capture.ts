#!/usr/bin/env -S ace-tsx
/**
 * Build a time-based simulation's frames from a plan file (skills/simulation-build).
 *
 *   ace-tsx scripts/simulation-capture.ts --plan <sim-plan.yaml> --out <dir> [--only 03-first-visits]
 *
 * Writes `<out>/<sim-id>/simulation.yaml` and `frames/<dir>/{frame.yaml, <surface>.png,
 * <surface>.phone.png, <surface>.json}` — the layout ace-web's simulation viewer reads
 * (ace-web docs/specs/2026-12-08-time-based-simulation-design.md). Upload it with
 * scripts/simulation-upload.ts.
 *
 * Run it ONE FRAME AT A TIME (`--only <dir>`), right after the simulation has been stepped to
 * that frame: a capture shows the page as it is when the simulation reached it.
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
 * `{name}` in a URL, caption or data path is filled from `vars` (and `{date}`, the frame's
 * anchor-calendar date).
 *
 * A frame's `gallery:` lists every OTHER page a reviewer might click into from the step (the key,
 * the firm's list, Connect's work-area and visits pages, the call's responses, the dataset), each
 * captured at the same moment as the step: a page as a screenshot (`g-NN.png`), a download as a
 * preview of the rows it held at this step (`csv_file:`, written by whoever stepped the
 * simulation). Never capture a page whose state has moved on since the step; leave it out.
 *
 * The browser uses a Playwright storage state (default ~/.ace/labs-session.json, signed in as
 * ace@). A page that lands on a login screen fails the capture loudly.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { chromium, type Browser } from 'playwright';
import { parse as parseYaml, stringify as toYaml } from 'yaml';

import { assertGalleryPlan, csvPreview, galleryImageName, type GalleryPlan } from '../lib/simulation-gallery.js';
import { parseLinks, parseSnapshot } from '../lib/simulation-links.js';
import { assertProvenance, fillTemplate, simDate } from '../lib/simulation-time.js';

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
  caption?: string;
  capture_note?: string;
  highlights?: string[];
  /** The live objects this panel shows, each with its provenance (lib/simulation-links.ts). */
  links?: { label: string; url: string; provenance: string; access?: string }[];
  /** The frozen copy: a Labs workflow saved run only. */
  snapshot?: { url: string; label?: string };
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
  manage_links?: { label: string; url: string; access?: string; blocked?: string }[];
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
  vars?: Record<string, string | number>;
  storage_state?: string;
  surfaces: string[];
  /** Every link worth clicking, grouped (Labs, Connect, CommCare HQ, …). */
  links?: { group: string; label: string; url: string; provenance: string; access?: string; note?: string }[];
  frames: FramePlan[];
  events?: { at: string; surface: string; text: string; provenance: string; frame?: string }[];
}

// Labs signs in at /labs/login/ (seen 9 Dec: an expired labs session captured the sign-in page as a step).
const LOGIN_MARKERS = [/\/accounts\/login/, /\/auth\/login/, /\/oauth\/authorize/, /\/labs\/login\//];

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function expand(p: string): string {
  return p.startsWith('~') ? path.join(os.homedir(), p.slice(1)) : p;
}

async function capture(
  browser: Browser,
  storage: string,
  url: string,
  file: string,
  width: number,
  panel: PanelPlan,
): Promise<string> {
  const context = await browser.newContext({
    storageState: storage,
    viewport: { width, height: panel.height ? (width < 500 ? Math.round(panel.height * 1.6) : panel.height) : width < 500 ? 844 : 800 },
    deviceScaleFactor: width < 500 ? 2 : 1,
    isMobile: width < 500,
    hasTouch: width < 500,
  });
  const page = await context.newPage();
  try {
    const resp = await page.goto(url, { waitUntil: 'networkidle', timeout: 90_000 });
    const landed = page.url();
    if (LOGIN_MARKERS.some((re) => re.test(landed))) {
      throw new Error(`${url} landed on a login page (${landed}); refresh the storage state`);
    }
    if (resp && resp.status() >= 400) throw new Error(`${url} returned ${resp.status()}`);
    // A Labs workflow page (a saved run) draws in a sandboxed iframe: look in every frame.
    const inAnyFrame = async (sel: string) => {
      for (const f of page.frames()) {
        const el = await f.$(sel).catch(() => null);
        if (el) return el;
      }
      return null;
    };
    if (panel.wait_for) {
      const deadline = Date.now() + 60_000;
      while (!(await inAnyFrame(panel.wait_for))) {
        if (Date.now() > deadline) throw new Error(`${url}: ${panel.wait_for} never appeared`);
        await page.waitForTimeout(500);
      }
    }
    if (panel.click) {
      const target = await page.$(panel.click);
      if (target && (await target.isVisible())) await target.click();
    }
    // Park the pointer away from side rails: at (0,0) it hovers a nav rail and opens its flyout.
    await page.mouse.move(width - 10, (width < 500 ? 844 : 800) - 10);
    await page.waitForTimeout(panel.wait_ms ?? 1500);
    if (panel.selector) {
      const el = await inAnyFrame(panel.selector);
      if (!el) throw new Error(`${url}: no element matches ${panel.selector}`);
      await el.screenshot({ path: file });
    } else {
      await page.screenshot({ path: file, fullPage: panel.full_page ?? true });
    }
    return landed;
  } finally {
    await context.close();
  }
}

async function main() {
  const planPath = arg('plan');
  const out = arg('out');
  const only = arg('only');
  if (!planPath || !out) {
    console.error('usage: simulation-capture.ts --plan <sim-plan.yaml> --out <dir> [--only <frame dir>]');
    process.exit(2);
  }
  const planDir = path.dirname(path.resolve(planPath));
  const local = (p: string) => (path.isAbsolute(expand(p)) ? expand(p) : path.join(planDir, p));
  const plan = parseYaml(fs.readFileSync(planPath, 'utf8')) as SimPlan;
  const root = path.join(path.resolve(out), plan.id);
  fs.mkdirSync(path.join(root, 'frames'), { recursive: true });
  const storage = expand(plan.storage_state ?? '~/.ace/labs-session.json');
  if (!fs.existsSync(storage)) throw new Error(`no storage state at ${storage}`);

  const browser = await chromium.launch();
  const report: Record<string, string[]> = {};
  try {
    for (const frame of plan.frames) {
      if (only && frame.dir !== only) continue;
      const date = simDate(frame.as_of, plan.calendar.day1);
      const vars = { ...(plan.vars ?? {}), date };
      const dir = path.join(root, 'frames', frame.dir);
      fs.mkdirSync(dir, { recursive: true });
      const takenAt = new Date().toISOString();
      const panels = [];
      report[frame.dir] = [];
      for (const p of frame.panels) {
        const where = `${frame.dir} / ${p.surface}`;
        const provenance = assertProvenance(p.provenance, where);
        const entry: Record<string, unknown> = {
          surface: p.surface,
          title: p.title,
          provenance,
          ...(p.provenance_note ? { provenance_note: p.provenance_note } : {}),
          // Provenance in words, shown on the panel instead of a badge (ace-web#951).
          ...(p.source ? { source: p.source } : {}),
          caption: p.caption ? fillTemplate(p.caption, vars) : '',
          ...(p.capture_note ? { capture_note: fillTemplate(p.capture_note, vars) } : {}),
          ...(p.highlights ? { highlights: p.highlights } : {}),
          links: parseLinks(
            (p.links ?? []).map((l) => ({ ...l, url: fillTemplate(l.url, vars) })),
            where,
          ),
          captured_at: new Date().toISOString(),
        };
        const snapshot = parseSnapshot(
          p.snapshot ? { ...p.snapshot, url: fillTemplate(p.snapshot.url, vars), taken_at: takenAt } : undefined,
          where,
        );
        if (snapshot) entry.snapshot = snapshot;
        if (p.url) {
          const url = fillTemplate(p.url, vars);
          const state = p.storage_state ? expand(p.storage_state) : storage;
          await capture(browser, state, url, path.join(dir, `${p.surface}.png`), p.width ?? 1280, p);
          report[frame.dir].push(`${p.surface}: ${url}`);
          if (p.phone) await capture(browser, state, url, path.join(dir, `${p.surface}.phone.png`), 390, p);
        }
        if (p.image) fs.copyFileSync(local(p.image), path.join(dir, `${p.surface}.png`));
        if (p.phone_image) fs.copyFileSync(local(p.phone_image), path.join(dir, `${p.surface}.phone.png`));
        if (p.data) fs.copyFileSync(local(fillTemplate(p.data, vars)), path.join(dir, `${p.surface}.json`));
        if (!p.url && !p.image && !p.phone_image) throw new Error(`${where}: a panel needs url or image`);
        panels.push(entry);
      }
      const gallery = [];
      for (const [i, g] of (frame.gallery ?? []).entries()) {
        const where = `${frame.dir} gallery ${i + 1}`;
        assertGalleryPlan(g, where);
        const url = g.url ? fillTemplate(g.url, vars) : undefined;
        const item: Record<string, unknown> = {
          title: g.title,
          kind: g.kind ?? 'page',
          ...(url ? { url } : {}),
          ...(g.note ? { note: fillTemplate(g.note, vars) } : {}),
          ...(g.blocked ? { blocked: g.blocked } : {}),
        };
        if ((g.kind ?? 'page') === 'csv') {
          item.preview = csvPreview(fs.readFileSync(local(fillTemplate(g.csv_file!, vars)), 'utf8'));
        } else {
          const name = galleryImageName(i);
          if (g.image) {
            fs.copyFileSync(local(g.image), path.join(dir, name));
          } else {
            const state = g.storage_state ? expand(g.storage_state) : storage;
            await capture(browser, state, url!, path.join(dir, name), g.width ?? 1280, {
              surface: name, title: g.title, provenance: 'simulated',
              full_page: g.full_page ?? false, height: g.height ?? 1400,
              click: g.click, wait_ms: g.wait_ms, wait_for: g.wait_for, selector: g.selector,
            });
            report[frame.dir].push(`gallery ${name}: ${url}`);
          }
          item.image = name;
        }
        gallery.push(item);
      }
      fs.writeFileSync(
        path.join(dir, 'frame.yaml'),
        toYaml({
          as_of: frame.as_of,
          label: frame.label,
          summary: frame.summary ?? '',
          taken_at: takenAt,
          ...(frame.ran_for_real ? { ran_for_real: frame.ran_for_real } : {}),
          ...(frame.manage_links?.length ? { manage_links: frame.manage_links } : {}),
          ...(gallery.length ? { gallery } : {}),
          numbers: frame.numbers ?? [],
          changes: (frame.changes ?? []).map((c) => ({
            ...c,
            provenance: assertProvenance(c.provenance, `${frame.dir} change "${c.text}"`),
          })),
          panels,
        }),
      );
    }
  } finally {
    await browser.close();
  }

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
      surfaces: plan.surfaces,
      links: parseLinks(plan.links, 'simulation.yaml', { group: true }),
      frames: plan.frames.map((f) => ({ dir: f.dir, as_of: f.as_of, label: f.label })),
      events: plan.events ?? [],
    }),
  );
  console.log(JSON.stringify({ out: root, captured: report }, null, 2));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
