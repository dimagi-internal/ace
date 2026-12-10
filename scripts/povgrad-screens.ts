#!/usr/bin/env npx tsx
/**
 * Screenshot the PovGrad library bundle in headless Chromium through the dev harness
 * (apps/povgrad-library/dev/: a stub `window.canopy` over data/*.json), at 1440×900 and 1024×768.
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

const SHOTS: Shot[] = [
  { name: 'home', query: 'page=programs', wait: '.program-card', full: true },
  { name: 'builder', query: 'page=program&program=smallholder-seasonal-v07', wait: '.comp-card' },
  {
    name: 'builder-choices', query: 'page=program&program=smallholder-seasonal-v07', wait: '.comp-card',
    act: async (p) => {
      await p.locator('#comp-savings').scrollIntoViewIfNeeded();
      await p.locator('#comp-savings button:has-text("Edit Choices")').click();
      await p.evaluate(() => { const el = document.getElementById('comp-savings'); if (el) window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 160); });
      await p.waitForTimeout(300);
    },
  },
  {
    name: 'builder-changes', query: 'page=program&program=smallholder-seasonal-v07', wait: '.comp-card',
    act: async (p) => {
      const card = p.locator('#comp-household-id');
      await card.locator('button:has-text("What changed since")').click();
      await p.evaluate(() => { const el = document.getElementById('comp-household-id'); if (el) window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 160); });
      await p.waitForTimeout(300);
    },
  },
  { name: 'preview-build', query: 'page=program&program=smallholder-seasonal-v07&view=preview&doc=summary&build=1', wait: '.doc-paper' },
  { name: 'preview-pdd', query: 'page=program&program=kaduna-adjacent-v05&view=preview&doc=pdd', wait: '.doc-paper' },
  { name: 'preview-json', query: 'page=program&program=smallholder-seasonal-v07&view=preview&doc=json', wait: '.doc-paper' },
  {
    name: 'start-run-panel', query: 'page=program&program=smallholder-seasonal-v07&view=preview&doc=summary', wait: '.doc-paper',
    act: async (p) => { await p.locator('button:has-text("Start Build Run")').first().click(); await p.waitForSelector('.modal'); },
  },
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
  { name: 'builder-viewer', query: 'page=program&program=kaduna-adjacent-v05&role=viewer', wait: '.comp-card' },
];

const SIZES = [{ w: 1440, h: 900 }, { w: 1024, h: 768 }];

async function main() {
  const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1] : '';
  await mkdir(OUT, { recursive: true });
  const srv = await serve(Number(process.env.PORT || 0));
  const browser = await chromium.launch();
  const errors: string[] = [];
  try {
    for (const size of SIZES) {
      for (const s of SHOTS.filter((x) => !only || x.name === only)) {
        const page = await browser.newPage({ viewport: { width: size.w, height: size.h }, deviceScaleFactor: 1 });
        page.on('pageerror', (e) => errors.push(`${s.name}@${size.w}: ${e.message}`));
        page.on('console', (m) => { if (m.type() === 'error') errors.push(`${s.name}@${size.w}: ${m.text()}`); });
        await page.goto(`${srv.url}/dev/index.html?${s.query}`);
        await page.waitForSelector(s.wait, { timeout: 20000 });
        await page.evaluate(() => document.fonts.ready);
        if (s.act) await s.act(page);
        await page.waitForTimeout(150);
        const file = join(OUT, `${s.name}-${size.w}.png`);
        await page.screenshot({ path: file, fullPage: !!s.full });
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
