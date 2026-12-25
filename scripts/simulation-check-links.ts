#!/usr/bin/env -S ace-tsx
/**
 * Open every link in a built simulation as ACE and record what it showed
 * (skills/simulation-build, step 4).
 *
 *   ace-tsx scripts/simulation-check-links.ts --dir <local sim folder> [--write]
 *   ace-tsx scripts/simulation-check-links.ts --slides <folder of slide .html files> [--program <id>]
 *
 * `--slides` checks a deck's links instead, a deck made by hand included. Links that name another
 * Labs programme than the simulation's (or `--program`) are listed under `other_programme`.
 *
 * Reads simulation.yaml's `links` registry and every frame's panel `links` and `snapshot`, its
 * `manage_links` and its gallery pages. Each
 * unique URL is opened once in a real browser with the session for its host (labs:
 * ~/.ace/labs-session.json; Connect and CommCare HQ: ~/.ace/connect-session.json; anything else,
 * e.g. GitHub or Drive, with none: an anonymous visitor). `--write` stamps `status` and
 * `checked_at` back onto each link. Prints the URLs by status. A link that opens but shows a
 * known empty state or error (lib/simulation-shots.ts EMPTY_STATE_TEXT, e.g. a Labs run without
 * its program: "Please select an opportunity…") is `wrong_page`, not `ok`.
 *
 * ACE opening a link is NOT the reader opening it: a page ACE reaches through its own org
 * membership may be closed to the reader. Name who can open each link in its `access` note.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { chromium } from 'playwright';
import { parse as parseYaml, stringify as toYaml } from 'yaml';

import { classifyLanding, otherProgramme, slideLinks, storageFor, type LinkStatus } from '../lib/simulation-links.js';
import { defaultForbidText } from '../lib/simulation-shots.js';
import { safeErrorText } from '../lib/safe-error.js';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const SESSIONS = {
  labs: path.join(os.homedir(), '.ace/labs-session.json'),
  connect: path.join(os.homedir(), '.ace/connect-session.json'),
};

type Doc = Record<string, unknown>;
interface Holder {
  url: string;
}

function collect(doc: Doc, out: Holder[]) {
  for (const l of (doc.links as Holder[] | undefined) ?? []) out.push(l);
  for (const l of (doc.manage_links as Holder[] | undefined) ?? []) out.push(l);
  for (const g of (doc.gallery as Partial<Holder>[] | undefined) ?? []) if (g.url) out.push(g as Holder);
  for (const p of (doc.panels as Doc[] | undefined) ?? []) {
    for (const l of (p.links as Holder[] | undefined) ?? []) out.push(l);
    if (p.snapshot) out.push(p.snapshot as Holder);
  }
}

async function main() {
  const dir = arg('dir');
  const slides = arg('slides');
  if (Boolean(dir) === Boolean(slides)) {
    console.error('usage: simulation-check-links.ts --dir <local sim folder> [--write] | --slides <folder of slides> [--program <id>]');
    process.exit(2);
  }
  const write = Boolean(dir) && process.argv.includes('--write');
  const files = dir ? [path.join(dir, 'simulation.yaml')] : [];
  const framesDir = path.join(dir ?? '', 'frames');
  for (const f of dir && fs.existsSync(framesDir) ? fs.readdirSync(framesDir).sort() : []) {
    const y = path.join(framesDir, f, 'frame.yaml');
    if (fs.existsSync(y)) files.push(y);
  }
  const docs = files.map((f) => ({ file: f, doc: parseYaml(fs.readFileSync(f, 'utf8')) as Doc }));
  const holders: Holder[] = [];
  for (const { doc } of docs) collect(doc, holders);
  const urls = slides
    ? [...new Set(fs.readdirSync(slides).filter((f) => f.endsWith('.html')).flatMap((f) => slideLinks(fs.readFileSync(path.join(slides, f), 'utf8'))))]
    : [...new Set(holders.map((h) => h.url))];
  if (!urls.length) throw new Error(`no links found in ${slides ?? dir}`);
  const programme = arg('program') ?? (docs[0]?.doc.program_id as number | undefined);

  const browser = await chromium.launch();
  const results = new Map<string, { status: LinkStatus; landed: string }>();
  try {
    const check = async (url: string) => {
      const kind = storageFor(url);
      const storageState = kind === 'none' ? undefined : SESSIONS[kind];
      if (storageState && !fs.existsSync(storageState)) throw new Error(`no ${kind} session at ${storageState}`);
      const context = await browser.newContext({ storageState, viewport: { width: 1280, height: 800 } });
      const page = await context.newPage();
      let status: LinkStatus = 'error';
      let landed = url;
      try {
        const resp = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60_000 });
        landed = page.url();
        status = classifyLanding(resp ? resp.status() : null, landed);
        if (status === 'ok') {
          const forbid = defaultForbidText(url);
          if (forbid.length) {
            await page.waitForTimeout(1500);
            const text = await page.evaluate(() => document.body?.innerText ?? '').catch(() => '');
            const hit = forbid.find((t) => text.includes(t));
            if (hit) {
              status = 'wrong_page';
              landed = `${landed} (shows "${hit}")`;
            }
          }
        }
      } catch (e) {
        landed = safeErrorText(e).split('\n')[0];
        // A file link (a CSV) answers with a download, not a page: that is the link working.
        if (/Download is starting/.test(landed)) status = 'ok';
      } finally {
        await context.close();
      }
      results.set(url, { status, landed });
    };
    // Four at a time: one after another, a 20-step simulation took minutes.
    const waiting = [...urls];
    await Promise.all(Array.from({ length: 4 }, async () => {
      for (let url = waiting.shift(); url; url = waiting.shift()) await check(url);
    }));
  } finally {
    await browser.close();
  }

  const checkedAt = new Date().toISOString();
  if (write) {
    for (const { file, doc } of docs) {
      const hs: Holder[] = [];
      collect(doc, hs);
      for (const h of hs) {
        const r = results.get(h.url);
        if (r) Object.assign(h, { status: r.status, checked_at: checkedAt });
      }
      fs.writeFileSync(file, toYaml(doc));
    }
  }
  const byStatus: Record<string, { url: string; landed: string }[]> = {};
  for (const [url, r] of results) (byStatus[r.status] ??= []).push({ url, landed: r.landed });
  const other = otherProgramme(urls, programme);
  console.log(JSON.stringify({ checked: urls.length, ...(other.length ? { other_programme: other } : {}), by_status: byStatus }, null, 2));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => {
    console.error(safeErrorText(e));
    process.exit(1);
  });
}
