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
 *   - a link that opened on the wrong page or not at all
 *   - (warning) the same capture twice for one surface in different steps: a stale page
 */
import { simDate, simDay } from './simulation-time.js';

export interface PanelFacts {
  surface: string;
  title?: string;
  caption?: string;
  shown_on?: string;
  captured_at?: string;
  played_by?: string;
  signed_in_as?: string;
  links?: { label: string; url: string; status?: string }[];
  snapshot?: { url: string; status?: string };
}

export interface FrameFacts {
  dir: string;
  as_of: string;
  label: string;
  ran_for_real?: string;
  panels: PanelFacts[];
  manage_links?: { label: string; url: string; status?: string }[];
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
const BAD_LINK = new Set(['wrong_page', 'not_found', 'error']);

export function checkSimulation(
  sim: { calendar?: { day1?: string }; period?: { start?: string } },
  frames: FrameFacts[],
  today = new Date(),
): CheckResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  let lastDay = -Infinity;
  const seen = new Map<string, string>(); // surface|hash -> frame dir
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
        const key = `${p.surface}|${n}|${h}`;
        const prev = seen.get(key);
        if (prev) warnings.push(`${at}: ${n} is identical to ${prev}'s; is the page stale?`);
        else seen.set(key, f.dir);
      }
      for (const l of [...(p.links ?? []), ...(p.snapshot ? [{ label: 'saved run', ...p.snapshot }] : [])]) {
        if (l.status && BAD_LINK.has(l.status)) errors.push(`${at}: link "${l.label}" is ${l.status} (${l.url})`);
        else if (l.status && l.status !== 'ok') warnings.push(`${at}: link "${l.label}" is ${l.status}; say who can open it in access`);
        else if (!l.status) warnings.push(`${at}: link "${l.label}" was never checked (simulation-check-links --write)`);
      }
    }
    for (const l of f.manage_links ?? []) {
      if (l.status && BAD_LINK.has(l.status)) errors.push(`${f.dir}: manage link "${l.label}" is ${l.status} (${l.url})`);
    }
  }
  return { ok: errors.length === 0, errors, warnings };
}
