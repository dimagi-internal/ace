#!/usr/bin/env npx tsx
/**
 * Draw the RUTF walkthrough's photos into `photos/`: each MUAC tape, scale and
 * sachet count shows the value its form records (the drawings are the data-review
 * showcase's, scripts/edesia-demo/rutf-showcase.ts). Drawn, not photographed: no
 * licence question and no real child.
 *
 *   npx tsx scripts/rutf-demo/make-photos.ts
 */
import { mkdirSync } from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { muacPhoto, sachets, scalePhoto } from '../edesia-demo/rutf-showcase.js';
import { HADIZA, LIVE_VISIT } from './config.js';
import { photosNeeded } from './plan.js';
import { safeErrorReport } from '../../lib/safe-error.js';

/** Under the Edesia demo's photos/ so the shared uploader (media.ts) finds them. */
export const PHOTO_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'edesia-demo', 'photos', 'rutf-live');

function orsPhoto(): string {
  const packet = (x: number, y: number, r: number, fill: string, text: string) =>
    `<g transform="translate(${x} ${y}) rotate(${r})"><rect x="-80" y="-110" width="160" height="220" rx="10" fill="${fill}" stroke="#333" stroke-width="2"/>
     <text x="0" y="-20" font-family="sans-serif" font-size="30" font-weight="bold" fill="#fff" text-anchor="middle">${text}</text>
     <text x="0" y="20" font-family="sans-serif" font-size="15" fill="#fff" text-anchor="middle">Oral Rehydration</text></g>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><rect width="800" height="600" fill="#b98b5e"/>
    ${packet(220, 300, -8, '#1f6fb2', 'ORS')}${packet(400, 290, 4, '#1f6fb2', 'ORS')}${packet(580, 310, 9, '#2f8f4e', 'ZINC')}</svg>`;
}

export function svgFor(name: string): string {
  const [kind, num] = path.basename(name, '.jpg').split('-');
  if (kind === 'muac') return muacPhoto(Number(num) / 10);
  if (kind === 'scale') return scalePhoto(Number(num) / 100);
  if (kind === 'empty') return sachets(Number(num), true);
  if (kind === 'full') return sachets(Number(num), false);
  if (kind === 'ors') return orsPhoto();
  throw new Error(`no drawing for ${name}`);
}

async function main() {
  mkdirSync(PHOTO_DIR, { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
  for (const name of photosNeeded(HADIZA.families, LIVE_VISIT)) {
    await page.setContent(`<body style="margin:0">${svgFor(name)}</body>`);
    await page.screenshot({ path: path.join(PHOTO_DIR, name.replace(/^rutf-live\//, '')), type: 'jpeg', quality: 82 });
    process.stdout.write(`${name}\n`);
  }
  await browser.close();
}

if (import.meta.url === `file://${process.argv[1]}`) main().catch((e) => { console.error(safeErrorReport(e)); process.exit(1); });
