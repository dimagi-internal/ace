#!/usr/bin/env npx tsx
/**
 * RUTF demo (Edesia, 14 Dec 2026): four showcase children on synthetic opportunity
 * 10243 ("[Synthetic] RUTF - NG - CBI - P1 - Sept 26", program 10242), all under
 * worker flw_013, each telling one story with a drawn photo beside every number:
 *
 *   Aisha  recovering well          weight and MUAC climb, every sachet comes back empty
 *   Usman  sachets not coming back  14 given each week, 4-9 empties returned, weight flat
 *   Hauwa  MUAC falling: refer      eats every sachet, MUAC slides to 10.9 cm, referred
 *   Yusuf  weight not credible      one visit records 9.2 kg; the scale photo shows 6.9
 *
 *   npx tsx scripts/edesia-demo/rutf-showcase.ts photos   # draw JPEGs into photos/rutf/<corpus>/
 *   npx tsx scripts/edesia-demo/rutf-showcase.ts patch    # print the synthetic_visits_patch payload
 *
 * Photos are drawn, not photographed: the count on the mat, the scale display and the
 * MUAC window always show the value the form records (except Yusuf's one visit, where
 * the disagreement IS the story). Blob ids carry the value: synth-rutf-scale-690 is
 * 6.90 kg, synth-rutf-muac-114 is 11.4 cm, synth-rutf-full-014 is 14 sachets
 * (connect-labs corpora rutf-full / rutf-empty / rutf-scale / rutf-muac, PR #3645).
 * Upload the JPEGs to the labs stock-image folder's <corpus>/ subfolders, then apply
 * the patch with synthetic_visits_patch(opportunity_id=10243, ...). A regeneration of
 * program 10242 drops the patch: re-apply it.
 */
import { isMain } from '../../lib/is-main.js';
import { mkdirSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'photos', 'rutf');

export const OPPORTUNITY = 10243;
export const WORKER = 'flw_013';

type Visit = {
  id: string;
  date?: string; // re-date (spreads same-day visits a week apart)
  kg: number;
  muac: number;
  given: number; // full sachets handed over at this visit
  empties?: number; // empty sachets brought back (absent on the admission visit)
  scaleShows?: number; // what the scale photo shows when it disagrees with kg
  outcome?: string;
  refer?: boolean;
};

type Child = {
  key: string;
  entity: string;
  name: string;
  title: string;
  sub: string;
  ask: string;
  screenings: { id: string; muac: number }[];
  visits: Visit[];
};

export const CHILDREN: Child[] = [
  {
    key: 'aisha', entity: 'ab1974d8-e12e-83e7-4501-3c299f5482df', name: 'Aisha Musa',
    title: 'Recovering well', sub: 'Aisha · 6.2 → 8.1 kg, MUAC 11.0 → 12.7 cm, discharged',
    ask: 'What went well for Aisha, and what does recovery look like in the numbers?',
    screenings: [{ id: '1095930211178527044', muac: 11.0 }],
    visits: [
      { id: '838054333843520699', kg: 6.2, muac: 11.0, given: 14 },
      { id: '247885442510758910', date: '2026-09-22', kg: 6.4, muac: 11.1, given: 14, empties: 14 },
      { id: '543954325257366288', kg: 6.6, muac: 11.3, given: 14, empties: 13 },
      { id: '821858708077708822', date: '2026-10-06', kg: 6.85, muac: 11.5, given: 14, empties: 14 },
      { id: '522073755612117870', date: '2026-10-13', kg: 7.05, muac: 11.7, given: 14, empties: 14 },
      { id: '1076460902981767964', date: '2026-10-20', kg: 7.3, muac: 11.9, given: 14, empties: 14 },
      { id: '388190152643191049', date: '2026-10-27', kg: 7.5, muac: 12.1, given: 14, empties: 14 },
      { id: '81607830333741046', date: '2026-11-03', kg: 7.7, muac: 12.3, given: 14, empties: 14 },
      { id: '649951458155986093', date: '2026-11-10', kg: 7.9, muac: 12.5, given: 14, empties: 14 },
      { id: '1028173251750156838', date: '2026-11-17', kg: 8.1, muac: 12.7, given: 0, empties: 14, outcome: 'recovered' },
    ],
  },
  {
    key: 'usman', entity: '92720fb0-39b3-cb82-53f0-3cb8c63d8bd4', name: 'Usman Bello',
    title: 'Sachets not coming back', sub: 'Usman · 14 given a week, 4-9 empties back, weight flat',
    ask: 'Usman gets 14 sachets a week. Where are they going, and what should the worker do?',
    screenings: [{ id: '1042971537717493392', muac: 11.2 }, { id: '587893328486802058', muac: 11.2 }],
    visits: [
      { id: '534682330477227525', kg: 6.0, muac: 11.2, given: 14 },
      { id: '77057019817468346', kg: 6.05, muac: 11.2, given: 14, empties: 13 },
      { id: '1047952039872449469', kg: 6.1, muac: 11.3, given: 14, empties: 9 },
      { id: '910072028431929479', kg: 6.0, muac: 11.2, given: 14, empties: 7 },
      { id: '1151232335570380695', date: '2026-11-08', kg: 6.1, muac: 11.3, given: 14, empties: 6 },
      { id: '105311193169056630', date: '2026-11-15', kg: 6.15, muac: 11.3, given: 14, empties: 5 },
      { id: '991194474036437456', date: '2026-11-22', kg: 6.1, muac: 11.3, given: 14, empties: 6 },
      { id: '242993798118109573', date: '2026-11-29', kg: 6.2, muac: 11.4, given: 14, empties: 4 },
    ],
  },
  {
    key: 'hauwa', entity: '2558c3f2-9cff-91d0-a284-e9cc299aa578', name: 'Hauwa Sani',
    title: 'MUAC falling: refer', sub: 'Hauwa · eats every sachet, MUAC 11.4 → 10.9 cm',
    ask: 'Hauwa takes all her RUTF but is not getting better. What should happen next?',
    screenings: [
      { id: '1066194524532514905', muac: 11.5 }, { id: '1103093147864181741', muac: 11.5 }, { id: '1080491044568290384', muac: 11.4 },
    ],
    visits: [
      { id: '138947602252841746', kg: 7.0, muac: 11.4, given: 14 },
      { id: '973949089092767827', date: '2026-10-17', kg: 7.05, muac: 11.4, given: 14, empties: 14 },
      { id: '759629894148587273', date: '2026-10-24', kg: 7.0, muac: 11.3, given: 14, empties: 14 },
      { id: '201377366267747526', date: '2026-10-31', kg: 6.95, muac: 11.3, given: 14, empties: 14 },
      { id: '135592439398096734', date: '2026-11-07', kg: 6.9, muac: 11.2, given: 14, empties: 14 },
      { id: '795537500733414391', date: '2026-11-14', kg: 6.85, muac: 11.1, given: 14, empties: 14 },
      { id: '1139467488416285835', date: '2026-11-21', kg: 6.8, muac: 11.0, given: 14, empties: 14, refer: true },
      { id: '930476252425828492', date: '2026-11-28', kg: 6.7, muac: 10.9, given: 0, empties: 14, refer: true, outcome: 'referred' },
    ],
  },
  {
    key: 'yusuf', entity: '530e5a93-1a5c-8bae-d591-4269e246230a', name: 'Yusuf Abdullahi',
    title: 'Weight gain not credible', sub: 'Yusuf · +2.35 kg in a week; the scale photo says 6.9',
    ask: 'Is the weight recorded for Yusuf on 6 November believable? What does the photo show?',
    screenings: [{ id: '952851747855635188', muac: 11.3 }, { id: '336657613099893318', muac: 11.4 }],
    visits: [
      { id: '247627805339794763', kg: 6.4, muac: 11.4, given: 14 },
      { id: '173905482055224369', kg: 6.55, muac: 11.5, given: 14, empties: 14 },
      { id: '120786430244135272', kg: 6.7, muac: 11.6, given: 14, empties: 14 },
      { id: '264437318898691364', kg: 6.85, muac: 11.7, given: 14, empties: 13 },
      { id: '677919325705541728', kg: 9.2, scaleShows: 6.9, muac: 11.8, given: 14, empties: 14 },
      { id: '425929241724716840', kg: 7.05, muac: 11.9, given: 14, empties: 14 },
      { id: '546621460091635724', date: '2026-11-20', kg: 7.2, muac: 12.0, given: 14, empties: 14 },
      { id: '369608464681534127', date: '2026-11-27', kg: 7.3, muac: 12.1, given: 14, empties: 14 },
    ],
  },
];

const V2 = 'form.visit_2_or_greater';
const Q = {
  full: 'form.rutf_dispensing.sachets_photo',
  empty: `${V2}.rutf_adherence.rutf_in_the_past_week.empty_sachets_photo`,
  scale: `${V2}.anthropometric_appetite.weight.weight_photo`,
  muac: `${V2}.anthropometric_appetite.muac_measurement.muac_photo`,
  screenMuac: 'form.anthropometric_appetite.muac_measurement.muac_photo',
};

const n3 = (n: number) => String(Math.round(n)).padStart(3, '0');
export const blob = {
  full: (n: number) => `synth-rutf-full-${n3(n)}`,
  empty: (n: number) => `synth-rutf-empty-${n3(n)}`,
  scale: (kg: number) => `synth-rutf-scale-${n3(kg * 100)}`,
  muac: (cm: number) => `synth-rutf-muac-${n3(cm * 10)}`,
};

export function patchPayload() {
  const visits: unknown[] = [];
  const entity_names: Record<string, string> = {};
  for (const c of CHILDREN) {
    entity_names[c.entity] = c.name;
    for (const s of c.screenings) {
      visits.push({
        visit_id: s.id,
        fields: { 'form.anthropometric_appetite.muac_measurement.muac_cm': s.muac },
        photos: [{ blob_id: blob.muac(s.muac), question: Q.screenMuac }],
      });
    }
    let prevGiven = 0;
    for (const v of c.visits) {
      const fields: Record<string, unknown> = {
        [`${V2}.anthropometric_appetite.weight.weight_kg`]: v.kg,
        [`${V2}.anthropometric_appetite.muac_measurement.muac_cm`]: v.muac,
        'form.case.update.muac_cm': v.muac,
        'form.rutf_dispensing.rutf_sachets_dispensed': v.given,
        'form.rutf_dispensing.amount_to_dispense': v.given,
        'form.rutf_dispensing.rutf_calc': v.given,
        'form.case.update.rutf_sachets_dispensed': String(v.given),
        'form.visits_case.visit_case_name.case.update.rutf_dispensed': v.given,
        [`${V2}.anthropometric_appetite.muac_measurement.muac_decline_refer`]: v.refer ? 'yes' : 'no',
        'form.no_referral': v.refer ? 'no' : 'yes',
      };
      const photos = [
        { blob_id: blob.scale(v.scaleShows ?? v.kg), question: Q.scale },
        { blob_id: blob.muac(v.muac), question: Q.muac },
      ];
      if (v.given > 0) photos.unshift({ blob_id: blob.full(v.given), question: Q.full });
      const rw = `${V2}.rutf_adherence.rutf_in_the_past_week`;
      if (v.empties !== undefined) {
        const missing = Math.max(prevGiven - v.empties, 0);
        Object.assign(fields, {
          [`${rw}.empty_sachets`]: v.empties,
          [`${rw}.calc`]: prevGiven,
          [`${rw}.packets_missing`]: missing,
          [`${rw}.empty_calc`]: missing > 2 ? 'failed' : 'passed',
          [`${rw}.leftover_RUTF`]: 'no',
          'form.case.update.empty_sachets': String(v.empties),
        });
        photos.splice(v.given > 0 ? 1 : 0, 0, { blob_id: blob.empty(v.empties), question: Q.empty });
      } else {
        Object.assign(fields, { [`${rw}.empty_sachets`]: 0, [`${rw}.calc`]: 0, [`${rw}.packets_missing`]: 0, [`${rw}.empty_calc`]: 'passed' });
      }
      if (v.outcome) {
        fields['form.case.update.outcome_value'] = v.outcome;
        fields['form.case_state.outcome_value'] = v.outcome;
      }
      visits.push({ visit_id: v.id, ...(v.date ? { visit_date: v.date } : {}), fields, photos });
      prevGiven = v.given;
    }
  }
  return { opportunity_id: OPPORTUNITY, entity_names, visits };
}

// ── Drawing ────────────────────────────────────────────────────────────────────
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
/** A seeded jitter so a photo is the same every time it is drawn. */
function jitter(seed: number) {
  let x = seed * 9301 + 49297;
  return () => ((x = (x * 9301 + 49297) % 233280) / 233280) - 0.5;
}
function sachet(x: number, y: number, r: number, empty: boolean): string {
  // RUTF: a 92 g foil sachet, peanut paste. Generic packaging: no brand.
  const body = empty ? '#e9e4dc' : '#d9452b';
  const ink = empty ? '#9b4a3a' : '#fff';
  const crumple = empty
    ? '<path d="M-38 -10 l12 6 l-6 12 l14 4 M10 -30 l10 14 l-12 8 M-20 30 l18 -6 l6 14" stroke="#b8b0a4" stroke-width="2" fill="none"/>'
    : '';
  const torn = empty ? '<path d="M-45 -58 l10 -8 l9 9 l11 -10 l10 9 l12 -8 l9 7 l9 -6 L45 -70 L-45 -70 Z" fill="#b98b5e"/>' : '';
  return `<g transform="translate(${x} ${y}) rotate(${r})">
    <rect x="-45" y="-70" width="90" height="140" rx="6" fill="${body}" stroke="${empty ? '#a39a8d' : '#8a2414'}" stroke-width="2"/>
    ${torn}${crumple}
    <rect x="-34" y="-28" width="68" height="34" rx="4" fill="${empty ? '#f4f0ea' : '#fbe7c6'}" opacity="0.9"/>
    <text x="0" y="-7" font-family="sans-serif" font-size="15" font-weight="bold" fill="${empty ? '#9b4a3a' : '#7a2a12'}" text-anchor="middle">RUTF</text>
    <text x="0" y="3" font-family="sans-serif" font-size="8" fill="${empty ? '#9b4a3a' : '#7a2a12'}" text-anchor="middle">peanut paste</text>
    <text x="0" y="28" font-family="sans-serif" font-size="11" fill="${ink}" text-anchor="middle">92 g · 500 kcal</text>
    <text x="0" y="48" font-family="sans-serif" font-size="9" fill="${ink}" opacity="0.8" text-anchor="middle">Ready-to-use</text>
    <text x="0" y="60" font-family="sans-serif" font-size="9" fill="${ink}" opacity="0.8" text-anchor="middle">therapeutic food</text></g>`;
}
export function sachets(n: number, empty: boolean): string {
  const rnd = jitter(n * (empty ? 7 : 3) + 1);
  const cols = n <= 8 ? 4 : n <= 15 ? 5 : 6;
  const rows = Math.ceil(n / cols);
  const cw = 720 / cols, rh = Math.min(170, 520 / Math.max(rows, 1));
  const scale = Math.min(1, rh / 160, cw / 110);
  let s = '';
  for (let i = 0; i < n; i++) {
    const c = i % cols, r = Math.floor(i / cols);
    const x = 40 + cw * (c + 0.5) + rnd() * 18, y = (600 - rows * rh) / 2 + rh * (r + 0.5) + rnd() * 14;
    s += `<g transform="translate(${x} ${y}) scale(${scale})">${sachet(0, 0, rnd() * (empty ? 50 : 16), empty)}</g>`;
  }
  return frame(`${mat()}${s}`);
}
export function scalePhoto(kg: number): string {
  // A child seated in a weighing pan hanging from a Salter-type spring scale with a
  // digital readout (drawn), so the reading is unambiguous on a phone.
  return frame(`<rect width="800" height="600" fill="#cdb48f"/><rect y="420" width="800" height="180" fill="#a98458"/>
    <line x1="400" y1="0" x2="400" y2="70" stroke="#555" stroke-width="6"/>
    <rect x="300" y="70" width="200" height="150" rx="18" fill="#f2f2ee" stroke="#bbb" stroke-width="4"/>
    <rect x="322" y="100" width="156" height="70" rx="6" fill="#26302b"/><rect x="330" y="108" width="140" height="54" rx="4" fill="#9fc3a2"/>
    <text x="448" y="152" font-family="'DejaVu Sans Mono',monospace" font-size="44" font-weight="bold" fill="#14231a" text-anchor="end">${kg.toFixed(2)}</text>
    <text x="452" y="152" font-family="sans-serif" font-size="16" fill="#14231a">kg</text>
    <text x="400" y="200" font-family="sans-serif" font-size="14" fill="#777" text-anchor="middle">25 kg × 50 g</text>
    <line x1="400" y1="220" x2="400" y2="270" stroke="#555" stroke-width="5"/>
    <path d="M400 270 L270 330 M400 270 L530 330" stroke="#555" stroke-width="3"/>
    <path d="M250 330 Q400 470 550 330 Z" fill="#3b7dd6" stroke="#2a5aa0" stroke-width="4"/>
    <circle cx="400" cy="300" r="34" fill="#6b4226"/><path d="M372 292 Q400 262 428 292" fill="#2b1a10"/>
    <path d="M350 340 Q400 320 450 340 L440 400 Q400 420 360 400 Z" fill="#f0c24b"/>
    <path d="M352 350 L318 372 M448 350 L482 372" stroke="#6b4226" stroke-width="14" stroke-linecap="round"/>`);
}
export function muacPhoto(cm: number): string {
  const band = cm < 11.5 ? '#d6463b' : cm < 12.5 ? '#f2c230' : '#3fa34d';
  const label = cm < 11.5 ? 'RED' : cm < 12.5 ? 'YELLOW' : 'GREEN';
  return frame(`<rect width="800" height="600" fill="#d9c7a7"/>
    <path d="M120 600 Q160 300 330 220 Q520 160 700 230 L740 600 Z" fill="#6b4226"/>
    <path d="M250 330 Q420 270 600 320 L600 360 Q420 310 250 370 Z" fill="#f7f4ec" stroke="#999" stroke-width="2"/>
    <rect x="360" y="285" width="160" height="70" rx="6" fill="#fff" stroke="#333" stroke-width="3"/>
    <rect x="364" y="315" width="152" height="36" fill="${band}"/>
    <text x="440" y="308" font-family="'DejaVu Sans Mono',monospace" font-size="26" font-weight="bold" fill="#111" text-anchor="middle">${cm.toFixed(1)} cm</text>
    <text x="440" y="342" font-family="sans-serif" font-size="16" font-weight="bold" fill="#fff" text-anchor="middle">${label}</text>
    <path d="M440 250 l-12 -24 h24 Z" fill="#111"/>
    <text x="400" y="560" font-family="sans-serif" font-size="16" fill="#3a2a1f" text-anchor="middle">MUAC · left upper arm</text>`);
}

async function drawPhotos() {
  const { chromium } = await import('playwright');
  const p = patchPayload();
  const want = new Map<string, string>();
  for (const v of p.visits as { photos: { blob_id: string }[] }[]) {
    for (const ph of v.photos) {
      const m = /^synth-(rutf-[a-z]+)-(\d+)$/.exec(ph.blob_id)!;
      const [corpus, num] = [m[1], Number(m[2])];
      const svg = corpus === 'rutf-full' ? sachets(num, false)
        : corpus === 'rutf-empty' ? sachets(num, true)
        : corpus === 'rutf-scale' ? scalePhoto(num / 100)
        : muacPhoto(num / 10);
      want.set(`${corpus}/${corpus}_${m[2]}.jpg`, svg);
    }
  }
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
  for (const [rel, svg] of want) {
    const out = path.join(OUT, rel);
    mkdirSync(path.dirname(out), { recursive: true });
    await page.setContent(`<body style="margin:0">${svg}</body>`);
    await page.screenshot({ path: out, type: 'jpeg', quality: 82 });
    process.stdout.write(`${rel}\n`);
  }
  await browser.close();
}

if (isMain(import.meta.url)) {
  const cmd = process.argv[2];
  if (cmd === 'photos') drawPhotos().catch((e) => { console.error(e); process.exit(1); });
  else if (cmd === 'patch') {
    const out = path.join(OUT, 'patch.json');
    mkdirSync(OUT, { recursive: true });
    writeFileSync(out, JSON.stringify(patchPayload(), null, 2));
    console.log(out);
  } else {
    console.error('usage: rutf-showcase.ts photos|patch');
    process.exit(2);
  }
}
