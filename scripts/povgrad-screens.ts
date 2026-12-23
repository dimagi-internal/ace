#!/usr/bin/env npx tsx
/**
 * Screenshot the PovGrad library bundle in headless Chromium through the dev harness
 * (apps/povgrad-library/dev/: a stub `window.canopy` over data/*.json), at 1440×900, 1024×768 and 390×844,
 * light, and canopy's dark theme for the main screens (`-dark`).
 *
 *   npx tsx scripts/povgrad-build.ts          # build the bundle first
 *   npx tsx scripts/povgrad-screens.ts        # → apps/povgrad-library/dev/screenshots/*.png
 *   npx tsx scripts/povgrad-screens.ts --only builder --serve   # one shot; --serve keeps the server up
 */
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { chromium, type Page } from 'playwright';
import { APP_DIR } from './povgrad/lib.js';
import { safeErrorText } from '../lib/safe-error.js';

const OUT = join(APP_DIR, 'dev', 'screenshots');
const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.txt': 'text/plain' };

export function serve(port = 0): Promise<{ url: string; close: () => void }> {
  const server = createServer(async (req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url || '/', 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
    try {
      const body = await readFile(join(APP_DIR, path));
      res.writeHead(200, { 'content-type': TYPES[extname(path)] || 'application/octet-stream' });
      res.end(body);
    } catch {
      res.writeHead(404); res.end('not found');
    }
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => {
    const a = server.address();
    resolve({ url: `http://127.0.0.1:${typeof a === 'object' && a ? a.port : port}`, close: () => server.close() });
  }));
}

interface Shot { name: string; query: string; wait: string; act?: (p: Page) => Promise<void>; full?: boolean }

const scrollTo = (id: string) => async (p: Page) => {
  await p.evaluate((x) => { const el = document.getElementById(x); if (el) window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 140); }, id);
  await p.waitForTimeout(300);
};

const SHOTS: Shot[] = [
  { name: 'home', query: 'page=programs', wait: '.program-card', full: true },
  { name: 'builder', query: 'page=program&program=smallholder-seasonal-v07', wait: '.comp-card' },
  { name: 'builder-full', query: 'page=program&program=smallholder-seasonal-v07&details=1', wait: '.comp-card' },
  {
    // simple by default: one component's "Adjust settings (optional)" open
    name: 'builder-adjust', query: 'page=program&program=smallholder-seasonal-v07', wait: '.comp-row',
    act: async (p) => { await p.locator('#comp-savings .adjust-btn').click(); await p.waitForSelector('#adj-savings'); await scrollTo('comp-savings')(p); },
  },
  {
    // the Show Details switch restores the full view without a page load
    name: 'builder-show-details', query: 'page=program&program=smallholder-seasonal-v07', wait: '.comp-row',
    act: async (p) => { await p.locator('.details-toggle [role=switch]').click(); await p.waitForSelector('.comp-body'); },
  },
  { name: 'builder-settings', query: 'page=program&program=smallholder-seasonal-v07&details=1', wait: '.comp-card', act: scrollTo('comp-savings') },
  { name: 'builder-scratch', query: 'page=program&program=scratch-demo&scratch=1', wait: '.comp-card' },
  { name: 'builder-scratch-graduation', query: 'page=program&program=scratch-demo&scratch=1&details=1', wait: '.comp-card',
    act: async (p) => { await p.locator('#comp-graduation [role=switch]').click(); await p.waitForTimeout(200); await scrollTo('comp-graduation')(p); } },
  { name: 'preview-scratch', query: 'page=program&program=scratch-demo&scratch=1&view=preview&doc=pdd', wait: '.doc' },
  { name: 'builder-program-settings', query: 'page=program&program=smallholder-seasonal-v07', wait: '.comp-card', act: scrollTo('phase-settings') },
  { name: 'builder-criteria', query: 'page=program&program=smallholder-seasonal-v07&details=1', wait: '.comp-card', act: scrollTo('comp-graduation') },
  { name: 'builder-specifics', query: 'page=program&program=smallholder-seasonal-v07&details=1', wait: '.comp-card', act: scrollTo('phase-specifics') },
  {
    name: 'builder-details', query: 'page=program&program=smallholder-seasonal-v07&details=1', wait: '.comp-card',
    act: async (p) => { await p.locator('#comp-household-id .flag').first().click(); await p.waitForSelector('.drawer'); await p.waitForTimeout(200); },
  },
  { name: 'builder-viewer', query: 'page=program&program=kaduna-adjacent-v05&role=viewer', wait: '.comp-card' },
  { name: 'preview', query: 'page=program&program=smallholder-seasonal-v07&view=preview&doc=summary', wait: '.doc-paper' },
  {
    name: 'preview-how-builds-start', query: 'page=program&program=smallholder-seasonal-v07&view=preview&doc=summary', wait: '.doc-paper',
    act: async (p) => { await p.locator('button:has-text("How builds start")').click(); await p.waitForSelector('.how-line'); },
  },
  { name: 'preview-framed', query: 'page=program&program=smallholder-seasonal-v07&view=preview&doc=pdd&host=1', wait: '.doc-paper' },
  // framed by ace-web's Program design tab (host=1), the opp linked to v0.7
  { name: 'programs-framed', query: 'page=programs&host=1&linked=smallholder-seasonal-v07&scratch=1', wait: '.program-card', full: true },
  {
    // Use This Program: the link-program host event, then the builder, in the same frame (no page load)
    name: 'framed-use-program', query: 'page=programs&host=1&linked=smallholder-seasonal-v07', wait: '.program-card',
    act: async (p) => {
      await p.evaluate(() => { (window as any).__samePage = true; });
      await p.locator('.program-card').first().locator('button:has-text("Use This Program")').click();
      await p.waitForSelector('.comp-card');
      const r = await p.evaluate(() => ({ same: !!(window as any).__samePage, calls: ((window as any).__canopyCalls || []).filter((c: any) => c.type === 'host-emit') }));
      if (!r.same) throw new Error('Use This Program reloaded the frame');
      if (!r.calls.length || r.calls[0].name !== 'link-program' || !r.calls[0].payload.program_name) throw new Error('no link-program event: ' + JSON.stringify(r.calls));
    },
  },
  { name: 'builder-framed-other',query: 'page=program&program=scratch-demo&scratch=1&host=1&linked=smallholder-seasonal-v07', wait: '.comp-card' },
  { name: 'preview-framed-scratch', query: 'page=program&program=scratch-demo&scratch=1&view=preview&doc=pdd&host=1&linked=scratch-demo', wait: '.doc-paper' },
  {
    name: 'preview-framed-scratch-open', query: 'page=program&program=scratch-demo&scratch=1&view=preview&doc=pdd&host=1&linked=scratch-demo', wait: '.doc-paper',
    act: async (p) => { await p.locator('button:has-text("Show what is on default")').click(); await p.waitForSelector('.ready-left-list'); },
  },
  { name: 'preview-json',query: 'page=program&program=smallholder-seasonal-v07&view=preview&doc=json', wait: '.doc-paper' },
  { name: 'library', query: 'page=library', wait: '.block-row' },
  {
    name: 'library-drawer', query: 'page=library', wait: '.block-row',
    act: async (p) => { await p.locator('.chip:has-text("Shared sections")').click(); await p.locator('.block-row').first().click(); await p.waitForSelector('.drawer'); },
  },
  {
    name: 'library-edit', query: 'page=library', wait: '.block-row',
    act: async (p) => { await p.locator('.block-row').first().click(); await p.locator('button:has-text("Edit Text")').click(); await p.waitForSelector('.block-editor'); },
  },
  { name: 'library-components', query: 'page=library&tab=components', wait: '.cat-card' },
  { name: 'library-questions', query: 'page=library&tab=questions', wait: '.q-row' },
  {
    name: 'new-program', query: 'page=programs', wait: '.program-card',
    act: async (p) => { await p.locator('button:has-text("New Program")').first().click(); await p.waitForSelector('.modal'); },
  },
  { name: 'standalone', query: 'page=programs&standalone=1', wait: '.program-card' },
];

/** Dark (canopy's dark theme) for the main screens. */
const DARK = ['home', 'builder', 'builder-adjust', 'builder-details', 'preview', 'library', 'library-drawer'];

const SIZES = [{ w: 1440, h: 900 }, { w: 1024, h: 768 }, { w: 390, h: 844 }];

async function main() {
  const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1] : '';
  await mkdir(OUT, { recursive: true });
  const srv = await serve(Number(process.env.PORT || 0));
  const browser = await chromium.launch();
  const errors: string[] = [];
  try {
    for (const size of SIZES) {
      const runs = SHOTS.flatMap((x) => [{ ...x, theme: '' }, ...(DARK.includes(x.name) ? [{ ...x, theme: 'dark' }] : [])]);
      for (const s of runs.filter((x) => !only || x.name === only)) {
        const page = await browser.newPage({ viewport: { width: size.w, height: size.h }, deviceScaleFactor: 1 });
        const tag = `${s.name}${s.theme ? '-dark' : ''}@${size.w}`;
        page.on('pageerror', (e) => errors.push(`${tag}: ${safeErrorText(e)}`));
        page.on('console', (m) => { if (m.type() === 'error') errors.push(`${tag}: ${m.text()}`); });
        await page.goto(`${srv.url}/dev/index.html?${s.query}${s.theme ? '&theme=dark' : ''}`);
        await page.waitForSelector(s.wait, { timeout: 20000 });
        await page.evaluate(() => document.fonts.ready);
        if (s.act) await s.act(page);
        await page.waitForTimeout(150);
        const file = join(OUT, `${s.name}${s.theme ? '-dark' : ''}-${size.w}.png`);
        await page.screenshot({ path: file, fullPage: !!s.full && size.w > 400 });
        console.log('wrote', file);
        await page.close();
      }
    }
  } finally {
    await browser.close();
    if (!process.argv.includes('--serve')) srv.close();
    else console.log('serving', `${srv.url}/dev/index.html`);
  }
  if (errors.length) { console.error(errors.join('\n')); process.exitCode = 1; }
}

if (import.meta.url === `file://${process.argv[1]}`) main();
