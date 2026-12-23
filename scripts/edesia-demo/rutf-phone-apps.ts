#!/usr/bin/env npx tsx
/**
 * The RUTF Learn and Deliver apps as phone pages, for the demo page's "The worker's apps" cards:
 *
 *   npx tsx scripts/edesia-demo/rutf-phone-apps.ts build   --ccz-dir D --photos P --out O
 *   npx tsx scripts/edesia-demo/rutf-phone-apps.ts publish --ccz-dir D --photos P --out O
 *
 * D holds learn.ccz and deliver.ccz (commcare_download_ccz, server eu, domain connect-demo; Deliver with
 * include_multimedia, Learn without: HQ refuses it, and its pictures are fetched from HQ here). P holds Beth's real
 * photos, by their Drive file names (rutf_full_*, rutf_empty_*, rutf_scale_*, rutf_muac_*). Neither they nor the
 * built pages are ever committed: this repository is public.
 */
import { gzipSync } from 'node:zlib';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { AceConnectClient, LabsClient } from './clients.js';
import { CONNECT, LIVE_VISIT } from '../rutf-demo/config.js';
import { imagesUsed, parseCcz } from './phone-app/ccz.js';
import { DELIVER_SEED, HERE, LEARN_SEED } from './phone-app/rutf-seed.js';

const DIR = path.dirname(fileURLToPath(import.meta.url));
export const PAGES = {
  learn: { slug: 'rutf-learn-app', name: 'RUTF Learn: the app on the phone', app: 'RUTF Learn', subtitle: 'Finish the training to start treating children' },
  deliver: { slug: 'rutf-deliver-app', name: 'RUTF Deliver: the app on the phone', app: 'RUTF Deliver', subtitle: 'Find children with severe malnutrition and treat them at home' },
} as const;
/** Who may open the pages: whoever may open the demo page they are linked from. */
export const AUDIENCE = { people: ['jjackson@dimagi.com', 'idiene@dimagi.com'], scopes: ['dimagi', 'program:10121'] };
/** Labs refuses a bigger page. */
const LABS_LIMIT = 512 * 1024;
export type PageKey = keyof typeof PAGES;

const uri = (type: string, b: Buffer) => `data:image/${type};base64,${b.toString('base64')}`;

/** What each real photo shows: two file names differ from what the picture says (Beth's folder, 22 Dec 2026). */
export function photoKey(file: string): string | null {
  // The 18-sachet and 9.80 kg pictures fit no visit here, and the page has a size limit.
  if (/^rutf_(full_\d+_count18|scale_9\.80kg)\./.test(file)) return null;
  const fixed: Record<string, string | null> = { 'rutf_empty_06_count12.jpg': 'empty-13', 'rutf_empty_05_count14.jpg': null, 'rutf_muac_12.2cm.jpg': null, 'rutf_muac_12.4cm.jpg': 'muac-12.3' };
  if (file in fixed) return fixed[file];
  const count = file.match(/^rutf_(full|empty)_\d+_count(\d+)\./), read = file.match(/^rutf_(scale|muac)_([\d.]+?)(?:kg|cm)\./);
  return count ? `${count[1]}-${count[2]}` : read ? `${read[1]}-${read[2]}` : null;
}

async function photos(dir: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const f of readdirSync(dir).sort()) {
    const key = photoKey(f);
    if (key && !out[key]) out[key] = uri('webp', await sharp(path.join(dir, f)).rotate().resize({ width: /^(full|empty)/.test(key) ? 290 : 330, height: 330, fit: 'inside' }).webp({ quality: /^(full|empty)/.test(key) ? 34 : 42, effort: 6 }).toBuffer());
  }
  return out;
}

/** Leave out the forms the app has switched off for good (display condition `1=2`): nobody can open them, and they are large. */
export function withoutSwitchedOff<A extends { suite: any; forms: any }>(app: A): A {
  const off = (c: { relevant?: string }) => /^\s*1\s*=\s*2\s*$/.test(c.relevant || '');
  const menus = app.suite.menus.map((m: any) => ({ ...m, cmds: m.cmds.filter((c: any) => !off(c)) }));
  const kept = new Set(menus.flatMap((m: any) => m.cmds.map((c: any) => c.id)));
  const entries = Object.fromEntries(Object.entries(app.suite.entries).filter(([id]) => kept.has(id)));
  const used = new Set(Object.values(entries).map((e: any) => e.form));
  const forms = Object.fromEntries(Object.entries(app.forms).filter(([, f]: any) => used.has(f.xmlns)));
  return { ...app, suite: { ...app.suite, menus, entries }, forms };
}

/** The number the demo shows in place of CBI's real complaints hotline: all zeros, so nobody presenting rings a person. */
export const DEMO_HOTLINE = '07000000000';
/** The app's forms with any Nigerian mobile number written in them swapped for DEMO_HOTLINE. */
export const withDemoHotline = <F>(forms: F): F => JSON.parse(JSON.stringify(forms).replace(/(?<![\d.])0[789][01]\d{8}(?!\d)/g, DEMO_HOTLINE));

/** The template without its indentation and comment lines. */
const lean = (code: string) => code.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('//')).join('\n');

/** Fill the phone page with an app. `forms` is gzipped: the full app is over a megabyte of definitions. */
export function assemble(template: string, data: unknown, forms: unknown): string {
  const put = (s: string, mark: string, v: string) => { if (s.split(mark).length !== 3 && s.split(mark).length !== 2) throw new Error(`${mark} not found`); const i = s.lastIndexOf(mark); return s.slice(0, i) + v + s.slice(i + mark.length); };
  return put(put(template, '__PHONE_DATA__', JSON.stringify(data)), '__PHONE_FORMS__', gzipSync(JSON.stringify(forms), { level: 9 }).toString('base64'));
}

export async function buildPage(key: PageKey, ccz: Uint8Array, fixtures: Record<string, unknown[]>, photoDir?: string) {
  const page = PAGES[key], app = withoutSwitchedOff(parseCcz(ccz));
  app.forms = withDemoHotline(app.forms);
  const images: Record<string, string> = { 'hq_logo_android_home.png': uri('webp', await sharp(path.join(DIR, 'phone-app/commcare-logo.png')).resize({ height: 100 }).webp({ quality: 80, effort: 6 }).toBuffer()) };
  const icons = new Set([...app.suite.menus.map((m) => m.icon), ...Object.values(app.suite.entries).map((e: any) => e.icon)]);
  for (const name of imagesUsed(app)) {
    let raw: Uint8Array | undefined = app.images[name];
    if (!raw && app.remote[name]) { const r = await fetch(app.remote[name]); if (!r.ok) throw new Error(`${name}: HQ ${r.status}`); raw = new Uint8Array(await r.arrayBuffer()); }
    if (!raw) throw new Error(`${name} is named by the app but is not in it`);
    const img = sharp(raw).resize(icons.has(name) ? { width: 128, height: 128, fit: 'inside', withoutEnlargement: true } : { width: 480, withoutEnlargement: true });
    images[name] = uri('webp', await img.webp({ quality: icons.has(name) ? 52 : 45, effort: 6 }).toBuffer());
  }
  const data = {
    title: 'Community RUTF Treatment', subtitle: page.subtitle, here: HERE, images,
    suite: { ...app.suite, app: page.app }, seed: key === 'learn' ? LEARN_SEED : DELIVER_SEED,
    fixtures, photos: key === 'deliver' && photoDir ? await photos(photoDir) : {},
    // 8.0 kg, not LIVE_VISIT's 8.1: the real scale photo reads 8.00
    typical: { muac: LIVE_VISIT.muac, scale: 8, empty: LIVE_VISIT.empties, full: 14 },
    job: { learn: key === 'learn', title: CONNECT.oppDisplayName, pass: CONNECT.passingScore, worker: 'Hadiza Musa' },
  };
  return assemble(lean(readFileSync(path.join(DIR, 'phone-app/phone.jsx'), 'utf8')), data, app.forms);
}

/** Lookup tables in the form the page wants; the answer key's ids stay as the app has them. */
async function lookups(tags: string[]): Promise<Record<string, unknown[]>> {
  const hq = new AceConnectClient();
  try {
    const out: Record<string, unknown[]> = {};
    for (const t of tags) out[t] = (await hq.call('commcare_get_lookup_table_rows', { domain: 'connect-demo', server: 'eu', table_id_or_tag: t })).rows.map((r: any) => r.fields);
    return out;
  } finally { await hq.close(); }
}

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  const opt = (n: string) => { const i = rest.indexOf(`--${n}`); return i < 0 ? undefined : rest[i + 1]; };
  const cczDir = opt('ccz-dir'), photoDir = opt('photos'), out = opt('out');
  if (!['build', 'publish'].includes(cmd) || !cczDir || !photoDir || !out || !existsSync(photoDir)) { console.error('usage: rutf-phone-apps.ts build|publish --ccz-dir D --photos P --out O'); process.exit(2); }
  mkdirSync(out, { recursive: true });
  const labs = cmd === 'publish' ? new LabsClient() : null;
  for (const key of Object.keys(PAGES) as PageKey[]) {
    const code = await buildPage(key, readFileSync(path.join(cczDir, `${key}.ccz`)), await lookups([key === 'learn' ? 'rutf_assess' : 'referral_facilities']), photoDir);
    writeFileSync(path.join(out, `${key}.jsx`), code);
    if (code.length > LABS_LIMIT) throw new Error(`${key} is ${Math.round(code.length / 1024)} KB; labs takes 512`);
    console.log(key, `${Math.round(code.length / 1024)} KB`);
    if (!labs) continue;
    const { slug, name } = PAGES[key];
    const mine = await labs.raw('personal_page_list', {});
    const exists = JSON.stringify(mine).includes(`"${slug}"`);
    const res = exists
      ? await labs.raw('personal_page_update', { slug, render_code: code, note: 'rutf-phone-apps.ts' })
      : await labs.raw('personal_page_create', { slug, name, description: 'The whole RUTF app in a phone frame, with made-up families. Nothing is submitted.', render_code: code, ...AUDIENCE });
    console.log(JSON.stringify(res).slice(0, 300));
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch((e) => { console.error(e); process.exit(1); });
