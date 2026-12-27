/**
 * Mechanical checks over a BUILT simulation folder, before it is uploaded or shown to anyone
 * (scripts/simulation-check.ts; skills/simulation-build step 4). Pure: it takes the parsed YAML
 * and file facts, so it is tested without a browser or Drive.
 *
 * Errors are what would mislead a reader; warnings are what a person should look at.
 *   - steps out of order, or dated after today (a simulation never shows the future)
 *   - a screen that does not say where and when it was captured (shown_on, captured_at)
 *   - a browser capture captioned as a phone ("Maryam's phone" on Connect Web, 10 Dec 2026)
 *   - a step that ran for real without saying who played whom
 *   - a missing capture file
 *   - a link that opened on the wrong page or not at all, wherever it is: a screen, a management
 *     page, a step's gallery or the simulation's all-links list
 *   - (warning) a link nobody has opened yet
 *   - one picture shown twice, in one step or two: a stale page, or the wrong capture
 *   - a Labs link or screen of another programme than the simulation's own
 *   - a live page captured for an earlier step after it was captured for a later one, so it shows a
 *     later state than the step it illustrates
 *   - figures typed in for the simulation on a screen whose words do not say so (`figures_from`)
 * All but the last are sometimes right, and then the plan says why: `same_picture: <why>` or
 * `later_state: <why>` on the panel, `other_programme: <why>` on the panel, link, saved run or
 * gallery page.
 *
 * NOT checked: whether a picture shows what the step's words say (one worker where they name
 * several, counts of a later day on a page captured only once). lib/simulation-read.ts has the
 * author read each picture and record it, and the upload refuses without that.
 */
import { otherProgramme } from './simulation-links.js';
import { simDate, simDay } from './simulation-time.js';

/** Where a screen's figures and pictures came from. */
export const FIGURES_FROM = {
  product: 'data the product holds from real use',
  product_run: 'the product, run on simulated data',
  typed: 'typed in for this simulation, on a page or image the product did not make',
} as const;
export type FiguresFrom = keyof typeof FIGURES_FROM;
export function assertFiguresFrom(v: unknown, where: string): FiguresFrom {
  if (typeof v === 'string' && v in FIGURES_FROM) return v as FiguresFrom;
  throw new Error(`${where}: say where its figures came from, figures_from: ${Object.entries(FIGURES_FROM).map(([k, t]) => `${k} (${t})`).join(', ')}`);
}

export interface LinkFacts {
  label: string;
  url: string;
  status?: string;
  /** Says why the reader cannot open it, so it is not one to check. */
  blocked?: string;
  /** Why it is right that this is another programme's page. */
  other_programme?: string;
}

export interface PanelFacts {
  surface: string;
  title?: string;
  caption?: string;
  shown_on?: string;
  captured_at?: string;
  played_by?: string;
  signed_in_as?: string;
  links?: LinkFacts[];
  snapshot?: { url: string; status?: string; other_programme?: string };
  /** The page a panel captured by URL was taken from. */
  captured_url?: string;
  /** Why it is right that this picture is also shown elsewhere. */
  same_picture?: string;
  /** Why it is right that this page was captured after the same page on a later step. */
  later_state?: string;
  other_programme?: string;
  figures_from?: string;
  /** Provenance in words, as the reader sees it. */
  source?: string;
  capture_note?: string;
}

export interface FrameFacts {
  dir: string;
  as_of: string;
  label: string;
  ran_for_real?: string;
  panels: PanelFacts[];
  manage_links?: LinkFacts[];
  gallery?: { title: string; url?: string; status?: string; blocked?: string; other_programme?: string; note?: string; image?: string; figures_from?: string }[];
  /** Files present in the frame folder. */
  files: string[];
  /** sha256 of each panel image, keyed by file name. */
  hashes: Record<string, string>;
}

export interface CheckResult {
  ok: boolean;
  errors: string[];
  warnings: string[];
}

const PHONE_WORDS = /\b(phone|handset|mobile device)\b/i;
/** Screens captured within ten minutes are one sitting: which came first says nothing. */
const SAME_SITTING = 600_000;
const BAD_LINK = /^(wrong_page|not_found|error|http_\d+)$/;

export function checkSimulation(
  sim: { program_id?: number; calendar?: { day1?: string }; period?: { start?: string }; links?: LinkFacts[] },
  frames: FrameFacts[],
  today = new Date(),
): CheckResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const ownProgramme = (where: string, url: string, why?: string) => {
    if (why?.trim() || !url.startsWith('https://labs.connect.dimagi.com/')) return;
    if (otherProgramme([url], sim.program_id).length) {
      errors.push(`${where} is of another Labs programme than this simulation's (${sim.program_id}): ${url}. Relink it, or say why in other_programme`);
    }
  };
  const checkLink = (where: string, l: LinkFacts) => {
    ownProgramme(`${where} "${l.label}"`, l.url, l.other_programme);
    if (l.status && BAD_LINK.test(l.status)) errors.push(`${where} "${l.label}" is ${l.status} (${l.url})`);
    else if (l.blocked) return;
    else if (!l.status) warnings.push(`${where} "${l.label}" was never checked (simulation-check-links --write)`);
    else if (l.status !== 'ok') warnings.push(`${where} "${l.label}" is ${l.status}; say who can open it in access`);
  };
  const checkFigures = (where: string, from: string | undefined, said: (string | undefined)[], field: string) => {
    if (from === undefined) return;
    if (!(from in FIGURES_FROM)) errors.push(`${where}: figures_from ${from}: use ${Object.keys(FIGURES_FROM).join(', ')}`);
    else if (from !== 'typed') return;
    else if (!/\btyped in\b/i.test(said.join(' '))) errors.push(`${where}: its figures were typed in, and a reader takes them for the product's. Capture the product's own page, or say "typed in" in its ${field}`);
    else warnings.push(`${where}: still shows figures that were typed in (and says so)`);
  };
  const unrecorded: string[] = [];
  const live = new Map<string, { at: string; when: number }[]>(); // page -> its captures so far, in step order
  for (const l of sim.links ?? []) checkLink('all links:', l);
  let lastDay = -Infinity;
  const seen = new Map<string, string>(); // hash -> the screen that showed it first
  // period.start is a label ("day 1") in older plans; only a real date anchors the calendar.
  const anchor = sim.calendar?.day1 ?? sim.period?.start;
  const day1 = anchor && /^\d{4}-\d{2}-\d{2}$/.test(anchor) ? anchor : undefined;
  for (const f of frames) {
    const day = simDay(f.as_of);
    if (day === null) {
      errors.push(`${f.dir}: as_of ${JSON.stringify(f.as_of)} is not a simulated time ("Day N" or "W<n> D<n>")`);
    } else {
      // Two steps on one day are ordinary (Labs draws in the morning, the organisation assigns after lunch).
      if (day < lastDay) errors.push(`${f.dir}: ${f.as_of} is before the step before it`);
      lastDay = day;
      if (day1) {
        const date = simDate(f.as_of, day1);
        if (date > today.toISOString().slice(0, 10)) errors.push(`${f.dir}: ${f.as_of} is ${date}, after today`);
      }
    }
    if (f.ran_for_real && !f.panels.some((p) => p.played_by || p.signed_in_as)) {
      errors.push(`${f.dir}: ran for real but no screen says who played whom (signed_in_as / played_by)`);
    }
    for (const p of f.panels) {
      const at = `${f.dir} / ${p.surface}`;
      if (!p.shown_on) errors.push(`${at}: does not say shown_on (device or browser)`);
      if (!p.captured_at) errors.push(`${at}: does not say when it was captured`);
      if (p.shown_on === 'browser' && PHONE_WORDS.test(`${p.title ?? ''} ${p.caption ?? ''}`)) {
        errors.push(`${at}: captioned as a phone ("${p.title}") but captured in a browser; say what it is (e.g. "Connect Web")`);
      }
      const images = [`${p.surface}.png`, `${p.surface}.phone.png`].filter((n) => f.files.includes(n));
      if (!images.length) errors.push(`${at}: no capture file (${p.surface}.png or ${p.surface}.phone.png)`);
      for (const n of images) {
        const h = f.hashes[n];
        if (!h) continue;
        const prev = seen.get(h);
        if (!prev) seen.set(h, at);
        else if (!p.same_picture?.trim()) errors.push(`${at}: ${n} is the same picture as ${prev}. Capture it again, or say why it repeats in same_picture`);
      }
      if (p.captured_url) ownProgramme(`${at}: the screen`, p.captured_url, p.other_programme);
      if (p.figures_from === undefined) unrecorded.push(at);
      checkFigures(at, p.figures_from, [p.source, p.capture_note], 'source');
      // A saved run is frozen, so when it was captured says nothing.
      const when = Date.parse(p.captured_at ?? '');
      if (p.captured_url && !/[?&]run_id=/.test(p.captured_url) && Number.isFinite(when)) {
        const before = live.get(p.captured_url) ?? [];
        if (!p.same_picture?.trim()) for (const b of before) {
          if (b.when - when > SAME_SITTING) errors.push(`${b.at}: captured after ${at}, which is a later step of the same live page, so it shows a later state than its step. Use a saved run, or say why it is right in later_state`);
        }
        if (!p.later_state?.trim() && !p.same_picture?.trim()) live.set(p.captured_url, [...before, { at, when }]);
      }
      for (const l of [...(p.links ?? []), ...(p.snapshot ? [{ label: 'saved run', ...p.snapshot }] : [])]) {
        checkLink(`${at}: link`, l);
      }
    }
    for (const l of f.manage_links ?? []) checkLink(`${f.dir}: manage link`, l);
    for (const g of f.gallery ?? []) checkFigures(`${f.dir}: gallery page "${g.title}"`, g.figures_from, [g.note], 'note');
    for (const g of f.gallery ?? []) if (g.url) checkLink(`${f.dir}: gallery page`, { ...g, label: g.title, url: g.url });
  }
  if (unrecorded.length) warnings.push(`figures_from is not recorded for ${unrecorded.length} screen(s), so nothing says whether their figures are the product's: ${unrecorded.slice(0, 5).join(', ')}${unrecorded.length > 5 ? ', …' : ''}`);
  return { ok: errors.length === 0, errors, warnings };
}
