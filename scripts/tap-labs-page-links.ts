#!/usr/bin/env -S ace-tsx
/**
 * Tap every link on a labs page, as a phone would, and say which ones labs refuses.
 *
 *   ace-tsx scripts/tap-labs-page-links.ts https://labs.connect.dimagi.com/labs/p/user/ace/demo/
 *
 * Run it after writing or changing a labs page's render code (`personal_page_update`,
 * the demo launcher), and before telling anyone to tap something on it. It exits 1 if
 * any link was refused or did nothing. Why a fetch is not enough, and why ACE taps
 * instead of copying labs' allowlist: `lib/labs-page-taps.ts` (ace#3680).
 *
 * Signs in to labs as ACE first, every run (`restoreLabsSession`, the same restore
 * Phase 7 uses), then reads `~/.ace/labs-session.json`. `--session <file>` skips the
 * sign-in and uses that saved session instead. Each link is tapped on a fresh load of
 * the page, so one tap cannot hide the next.
 */
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { restoreLabsSession } from './browser-sessions';
import {
  REFUSED_MARKER,
  allOpened,
  classifyTap,
  isTappable,
  type TapResult,
} from '../lib/labs-page-taps';
import { safeErrorReport } from '../lib/safe-error.js';

const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright') as typeof import('playwright');

const FRAME_MARK = '/sandbox/render';
/** How long a tap may take to leave the page before it counts as doing nothing. A busy
 * labs page has taken over 5s to open a link that does open. */
const WAIT_MS = 15000;
const POLL_MS = 500;

function args(): { url: string; session: string } {
  const a = process.argv.slice(2);
  const i = a.indexOf('--session');
  const url = a.find((x, j) => !x.startsWith('--') && (i < 0 || j !== i + 1));
  if (!url) {
    console.error('usage: tap-labs-page-links.ts <labs page url> [--session <storageState.json>]');
    process.exit(2);
  }
  let session: string;
  if (i >= 0) {
    session = a[i + 1];
  } else {
    restoreLabsSession();
    session = join(homedir(), '.ace', 'labs-session.json');
  }
  if (!existsSync(session)) {
    console.error(`no labs session at ${session}: the labs sign-in did not write it`);
    process.exit(2);
  }
  return { url, session };
}

async function main(): Promise<void> {
  const { url, session } = args();
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['Pixel 7'], storageState: session });

  async function openFrame(page: import('playwright').Page) {
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    for (let i = 0; i < 60; i++) {
      const f = page.frames().find((fr) => fr.url().includes(FRAME_MARK));
      if (f && (await f.locator('a[href]').count()) > 0) return f;
      await page.waitForTimeout(500);
    }
    return page.frames().find((fr) => fr.url().includes(FRAME_MARK));
  }

  const first = await ctx.newPage();
  const frame = await openFrame(first);
  if (!frame) {
    console.error(`no sandboxed render frame on ${first.url()}: is this a labs page, and is the session signed in?`);
    await browser.close();
    process.exit(1);
  }
  const hrefs: string[] = await frame
    .locator('a[href]')
    .evaluateAll((els) => els.map((e) => e.getAttribute('href') || ''));
  await first.close();

  const results: TapResult[] = [];
  for (let i = 0; i < hrefs.length; i++) {
    const href = hrefs[i];
    if (!isTappable(href)) continue;
    const page = await ctx.newPage();
    const lines: string[] = [];
    const f = await openFrame(page);
    const startUrl = page.url();
    page.on('console', (m) => lines.push(m.text()));
    if (!f) {
      results.push({ href, verdict: 'stayed', endUrl: startUrl, detail: 'the page did not render this time' });
      await page.close();
      continue;
    }
    await f.locator('a[href]').nth(i).tap();
    for (let t = 0; t < WAIT_MS; t += POLL_MS) {
      if (page.url() !== startUrl || lines.some((l) => l.includes(REFUSED_MARKER))) break;
      await page.waitForTimeout(POLL_MS);
    }
    results.push(classifyTap({ href, startUrl, endUrl: page.url(), consoleLines: lines }));
    await page.close();
  }
  await browser.close();

  for (const r of results) {
    const tail = r.verdict === 'opened' ? `-> ${r.endUrl}` : r.detail;
    console.log(`${r.verdict.padEnd(7)} ${r.href}  ${tail}`);
  }
  console.log(`${results.filter((r) => r.verdict === 'opened').length}/${results.length} links opened`);
  process.exit(allOpened(results) ? 0 : 1);
}

main().catch((e) => {
  console.error(safeErrorReport(e));
  process.exit(1);
});
