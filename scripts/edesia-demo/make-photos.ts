#!/usr/bin/env npx tsx
/**
 * Render the demo's photos (scale readings, Plumpy'Mum sachets and wrappers,
 * the Kangaroo Care wrap, a house, the consent form, the equipment) to JPEGs
 * under `photos/`. They are drawn, not downloaded: no licence question, and the
 * scale photo always shows the weight the form records.
 *
 *   npx tsx scripts/edesia-demo/make-photos.ts
 *
 * The committed set covers every weight in config.ts plus the live visit's.
 */
import { mkdirSync } from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { PERSONAS, LIVE_VISIT_WEIGHT } from './config.js';
import { weightsNeedingPhotos } from './plan.js';
import { safeErrorReport } from '../../lib/safe-error.js';

const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'photos');

const grain = `<filter id="g"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" stitchTiles="stitch"/><feColorMatrix type="saturate" values="0"/><feComponentTransfer><feFuncA type="table" tableValues="0 0.08"/></feComponentTransfer><feBlend in2="SourceGraphic" mode="multiply"/></filter>`;

function frame(inner: string, bg = '#b98b5e'): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600" viewBox="0 0 800 600"><defs>${grain}
  <radialGradient id="v" cx="50%" cy="45%" r="75%"><stop offset="60%" stop-color="#000" stop-opacity="0"/><stop offset="100%" stop-color="#000" stop-opacity="0.3"/></radialGradient></defs>
  <rect width="800" height="600" fill="${bg}"/>${inner}<rect width="800" height="600" fill="url(#v)"/><rect width="800" height="600" fill="#fff" filter="url(#g)" opacity="0.12"/></svg>`;
}

function mat(): string {
  let s = '';
  for (let i = 0; i < 30; i++) s += `<rect x="0" y="${i * 20}" width="800" height="10" fill="#a4774c" opacity="0.5"/>`;
  return s;
}

function scale(weight: number): string {
  return frame(`${mat()}
  <ellipse cx="400" cy="470" rx="300" ry="40" fill="#000" opacity="0.25"/>
  <rect x="120" y="170" width="560" height="300" rx="40" fill="#f4f4f1" stroke="#cfcfca" stroke-width="4"/>
  <path d="M150 190 Q400 120 650 190 L640 260 Q400 210 160 260 Z" fill="#e7eef2" stroke="#c9d3d8" stroke-width="3"/>
  <rect x="270" y="320" width="260" height="90" rx="10" fill="#26302b"/>
  <rect x="282" y="332" width="236" height="66" rx="6" fill="#9fc3a2"/>
  <text x="500" y="384" font-family="'DejaVu Sans Mono',monospace" font-size="52" font-weight="bold" fill="#14231a" text-anchor="end">${weight}</text>
  <text x="508" y="384" font-family="sans-serif" font-size="20" fill="#14231a">g</text>
  <circle cx="230" cy="365" r="16" fill="#d6463b"/><circle cx="575" cy="365" r="16" fill="#3b7dd6"/>
  <text x="400" y="445" font-family="sans-serif" font-size="18" fill="#7b7b76" text-anchor="middle">BABY SCALE · 20 kg × 5 g</text>`);
}

function sachet(x: number, y: number, r: number, torn = false): string {
  return `<g transform="translate(${x} ${y}) rotate(${r})">
    <rect x="-70" y="-100" width="140" height="200" rx="8" fill="${torn ? '#efe6e3' : '#d8322b'}" stroke="#8a1d18" stroke-width="2"/>
    <rect x="-70" y="-100" width="140" height="22" fill="#f5f2ef" opacity="${torn ? 0.4 : 0.9}"/>
    ${torn ? '<path d="M-70 -78 l20 -10 l15 12 l18 -14 l17 13 l20 -11 l15 10 l15 -8 L70 -100 L-70 -100 Z" fill="#b98b5e"/>' : ''}
    <text x="0" y="-10" font-family="sans-serif" font-size="19" font-weight="bold" fill="${torn ? '#b03a33' : '#fff'}" text-anchor="middle">Plumpy'Mum</text>
    <text x="0" y="18" font-family="sans-serif" font-size="13" fill="${torn ? '#b03a33' : '#ffe9e7'}" text-anchor="middle">Lipid-based nutrient</text>
    <text x="0" y="36" font-family="sans-serif" font-size="13" fill="${torn ? '#b03a33' : '#ffe9e7'}" text-anchor="middle">supplement · 100 g</text>
    <circle cx="0" cy="70" r="16" fill="#fff" opacity="${torn ? 0.5 : 0.85}"/></g>`;
}

const PHOTOS: Record<string, string> = {
  'plumpy-sachets.jpg': frame(`${mat()}${[[200, 260, -12], [330, 300, 6], [460, 250, -4], [590, 310, 10], [270, 420, 3], [420, 430, -8], [560, 440, 5]].map(([x, y, r]) => sachet(x, y, r)).join('')}`),
  'plumpy-wrappers.jpg': frame(`${mat()}${[[220, 280, -25], [380, 320, 18], [540, 270, -6], [300, 450, 40], [500, 440, -30], [640, 400, 12]].map(([x, y, r]) => sachet(x, y, r, true)).join('')}`),
  'kc-wrap.jpg': frame(`<rect width="800" height="600" fill="#d9c7a7"/><rect x="0" y="0" width="800" height="300" fill="#e6d6b8"/>
    <ellipse cx="400" cy="150" rx="70" ry="85" fill="#5a3a24"/><path d="M300 110 Q400 20 500 110 L500 150 Q400 90 300 150 Z" fill="#2f6b4f"/>
    <path d="M230 600 L260 280 Q400 220 540 280 L570 600 Z" fill="#7a4b2c"/>
    <path d="M240 330 Q400 270 560 330 L575 520 Q400 560 225 520 Z" fill="#c2452d"/>
    <path d="M240 360 Q400 300 560 360 M235 420 Q400 360 565 420 M232 480 Q400 420 568 480" stroke="#f0c24b" stroke-width="10" fill="none"/>
    <ellipse cx="400" cy="300" rx="42" ry="40" fill="#6b4226"/><path d="M362 288 Q400 250 438 288" fill="#f1efe9"/>`),
  'house.jpg': frame(`<rect width="800" height="330" fill="#9fc4de"/><rect y="330" width="800" height="270" fill="#c99a63"/>
    <rect x="170" y="170" width="460" height="260" fill="#b5784a"/><rect x="170" y="150" width="460" height="30" fill="#9c6239"/>
    ${[190, 260, 330, 400, 470, 540, 600].map((x) => `<rect x="${x}" y="140" width="22" height="22" fill="#9c6239"/>`).join('')}
    <rect x="360" y="290" width="80" height="140" fill="#2f5d7a"/><rect x="230" y="250" width="70" height="60" fill="#3a2a1f"/><rect x="500" y="250" width="70" height="60" fill="#3a2a1f"/>
    <circle cx="690" cy="90" r="40" fill="#fff4c2"/>`),
  'consent-form.jpg': frame(`${mat()}<g transform="rotate(-4 400 300)"><rect x="210" y="60" width="380" height="490" fill="#fbfaf6" stroke="#d8d6cf"/>
    <text x="400" y="110" font-family="serif" font-size="22" font-weight="bold" text-anchor="middle" fill="#222">Kangaroo Care · Consent</text>
    ${Array.from({ length: 11 }, (_, i) => `<rect x="240" y="${140 + i * 26}" width="${300 - (i % 3) * 40}" height="6" fill="#c9c7c0"/>`).join('')}
    <path d="M250 480 q30 -40 50 -5 t40 -10 t35 15 t30 -20" stroke="#1d3c8f" stroke-width="3" fill="none"/>
    <rect x="240" y="495" width="200" height="2" fill="#555"/><text x="240" y="515" font-family="sans-serif" font-size="13" fill="#555">Mother's signature</text></g>`),
  'equipment.jpg': frame(`${mat()}<rect x="90" y="200" width="240" height="160" rx="24" fill="#f2f2ee"/><rect x="150" y="250" width="120" height="50" rx="6" fill="#9fc3a2"/>
    <rect x="390" y="230" width="60" height="230" rx="28" fill="#e9eef7"/><rect x="408" y="260" width="24" height="60" rx="4" fill="#26302b"/>
    <rect x="500" y="250" width="120" height="70" rx="30" fill="#3b7dd6"/><rect x="530" y="270" width="50" height="30" rx="4" fill="#111"/>
    <path d="M520 420 q120 -60 200 20" stroke="#e8c13a" stroke-width="26" fill="none"/>`),
};

async function main() {
  mkdirSync(OUT, { recursive: true });
  const weights = new Set(weightsNeedingPhotos(PERSONAS.flatMap((p) => p.families)));
  weights.add(LIVE_VISIT_WEIGHT);
  for (const w of weights) PHOTOS[`scale-${w}.jpg`] = scale(w);
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
  for (const [name, svg] of Object.entries(PHOTOS)) {
    await page.setContent(`<body style="margin:0">${svg}</body>`);
    await page.screenshot({ path: path.join(OUT, name), type: 'jpeg', quality: 82 });
    process.stdout.write(`${name}\n`);
  }
  await browser.close();
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => { console.error(safeErrorReport(e)); process.exit(1); });
}
