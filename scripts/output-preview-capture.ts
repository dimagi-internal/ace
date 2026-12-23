#!/usr/bin/env npx tsx
/**
 * Output preview capture — the browser half of `skills/output-preview-capture`.
 *
 *   npx tsx scripts/output-preview-capture.ts gaps    --opp O --run R [--phase P] [--workspace W] [--refresh]
 *   npx tsx scripts/output-preview-capture.ts capture --opp O --run R --captured-phase P --out DIR
 *                                                     [--phase P] [--run-end] [--workspace W]
 *                                                     [--run-state FILE] [--test-prompts FILE]
 *                                                     [--gaps-json FILE] [--only <gap-id>]
 *   npx tsx scripts/output-preview-capture.ts clear-plan --listing FILE [--index FILE]
 *                                                     --cited <run-path>=<local file> [--cited …]
 *   npx tsx scripts/output-preview-capture.ts index   --plan DIR/plan.json --gap <gap-id> --uploaded FILE
 *   npx tsx scripts/output-preview-capture.ts verify  --plan DIR/plan.json --gap <gap-id> --readback FILE --count N
 *
 * `gaps` prints ace-web's gap list for the run (GET …/preview-gaps with the
 * ace-web PAT — the same `ACE_WEB_BASE_URL` / `ACE_WEB_PAT_TOKEN` pair
 * `bin/ace-bind` and `fork-run` use).
 *
 * `capture` photographs every selected gap into DIR/<slug>/NN-<step>.png and
 * writes DIR/plan.json — per gap: the target folder, the frames with their
 * captions and a deterministic screen verdict (login page / 404 / blank /
 * loading), or why nothing was captured. It never writes to Drive: the skill
 * LOOKS at every frame, uploads the good ones, then calls `index`.
 *
 * `clear-plan` decides what a re-capture may trash from a previews folder
 * (`planPreviewFolderClear`, ace#3044): given the folder's `drive_list_folder`
 * JSON, its old `_previews.yaml` and every artifact that may cite its files,
 * it prints `{write, trash[], keep[]}`. A child any citer names by id is KEPT.
 *
 * `index` turns the uploaded frames (`[{name, file_id, sharing}]`, JSON) into
 * DIR/<slug>/_previews.yaml, refusing any frame whose upload did not come back
 * `sharing: anyone-with-link` (ace#3234); `verify` asserts the copy read back from Drive.
 *
 * Sessions — all headless, all restored rather than assumed (CLAUDE.md
 * § Phase preconditions are restored, not adapted):
 *   connect, hq  PlaywrightSession (mcp/connect/auth) — the ace-connect MCP's own
 *                session: probes Connect AND HQ, re-logs-in via ACE_HQ_USERNAME /
 *                ACE_HQ_PASSWORD, persists ~/.ace/connect-session.json.
 *   labs         bin/labs-walkthrough-login.ts, run once before the first labs gap
 *                (Phase 7 Step 3.0's restore) → ~/.ace/labs-session.json.
 *   canopy       the token canopy issues for ace as a Bearer header
 *                (`canopy agent token --slug ace` via lib/ace-canopy-pat.ts; ace#2805).
 *   ocs          none — the chatbot's PUBLIC chat page is anonymous by design.
 *   google       ace@'s canopy Google token (lib/ace-google-auth.ts), no browser session.
 *   public       none.
 */

import { chromium, type Browser, type BrowserContext, type ElementHandle, type Page } from 'playwright';
import * as fs from 'node:fs';
import { createHash } from 'node:crypto';
import * as path from 'node:path';
import { parse as parseYaml } from 'yaml';
import { google } from '../lib/google-shim.js';
import { AceGoogleAuth } from '../lib/ace-google-auth.js';
import { CHAT_VIEWPORT, Sessions, VIEWPORT } from './browser-sessions.js';
import { assertPreviewsIndexReadable, outputSlug, serializePreviewsIndex } from '../lib/output-previews.js';
import {
  buildCaptureIndex,
  captureFileName,
  cardCaption,
  parsePreviewGaps,
  pickChatQuestion,
  planCapture,
  planPreviewFolderClear,
  previewGapsUrl,
  productNodeAt,
  screenPage,
  screenDuplicateFrame,
  screenLookalikeFrame,
  differenceHash,
  DHASH_HEIGHT,
  DHASH_WIDTH,
  selectGaps,
  unsharedUploads,
  CAPTURED_BY,
  CHAT_BOT_REPLY_SELECTOR,
  CHAT_INPUT_SELECTOR,
  type CapturePlan,
  type PageSignals,
  type PreviewAuth,
  type PreviewGap,
  type ScreenResult,
  type Shot,
} from '../lib/preview-capture.js';
import { loadSharp } from '../lib/media-resize-sharp.js';
import { loadPluginEnv } from '../lib/load-plugin-env.js';
import { runConnectOrgs } from '../lib/connect-orgs.js';
import { safeErrorReport } from '../lib/safe-error.js';

// Before any credential read: a Bash-launched script inherits none of ACE's .env (ace#1957).
loadPluginEnv(import.meta.url);


// ---------------------------------------------------------------------------
// args
// ---------------------------------------------------------------------------

const [, , cmd, ...rest] = process.argv;
function arg(name: string): string | undefined {
  const i = rest.indexOf(`--${name}`);
  return i >= 0 && i + 1 < rest.length ? rest[i + 1] : undefined;
}
function flag(name: string): boolean {
  return rest.includes(`--${name}`);
}
function need(name: string): string {
  const v = arg(name);
  if (!v) die(`missing --${name}`);
  return v as string;
}
function die(msg: string): never {
  process.stderr.write(`output-preview-capture: ${msg}\n`);
  process.exit(2);
}
function log(msg: string): void {
  process.stderr.write(`[output-preview-capture] ${msg}\n`);
}

// ---------------------------------------------------------------------------
// ace-web
// ---------------------------------------------------------------------------

async function fetchGaps(opp: string, run: string, refresh = false): Promise<ReturnType<typeof parsePreviewGaps>> {
  const local = arg('gaps-json');
  if (local) return parsePreviewGaps(JSON.parse(fs.readFileSync(local, 'utf8')));
  const base = process.env.ACE_WEB_BASE_URL;
  const token = process.env.ACE_WEB_PAT_TOKEN;
  const workspace = arg('workspace') ?? process.env.ACE_WEB_WORKSPACE;
  if (!base || !token) die('ACE_WEB_BASE_URL and ACE_WEB_PAT_TOKEN are required (run /ace:setup — it writes ACE’s own ace-web token)');
  if (!workspace) die('no workspace: pass --workspace or set ACE_WEB_WORKSPACE in the plugin .env');
  const url = previewGapsUrl(base as string, workspace as string, opp, run, refresh);
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } });
  if (!res.ok) die(`GET ${url} → HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return parsePreviewGaps(await res.json());
}

// ---------------------------------------------------------------------------
// capture
// ---------------------------------------------------------------------------

interface FrameOut {
  path: string;
  name: string;
  step: string;
  caption: string;
  screen: ScreenResult;
}

interface GapOut {
  gap: PreviewGap;
  folder: string;
  slug: string;
  auth: PreviewAuth;
  url: string | null;
  status: 'captured' | 'skipped' | 'failed';
  reason?: string;
  frames: FrameOut[];
}

async function settle(page: Page): Promise<void> {
  await page.waitForLoadState('networkidle', { timeout: 30_000 }).catch(() => {});
  await page.waitForTimeout(2_500);
  // A report still drawing: wait (bounded) while the page is short and says so.
  for (let i = 0; i < 10; i++) {
    const t = await bodyText(page);
    if (!(t.length < 400 && /\bloading\b|please wait/i.test(t))) break;
    await page.waitForTimeout(2_000);
  }
}

async function bodyText(page: Page): Promise<string> {
  return ((await page.evaluate(() => document.body?.innerText ?? '').catch(() => '')) as string).replace(/\s+/g, ' ').trim();
}

async function signals(page: Page, status: number): Promise<PageSignals> {
  return { status, finalUrl: page.url(), title: await page.title().catch(() => ''), text: await bodyText(page) };
}

/** Hide fixed/sticky chrome that would otherwise paint across an element shot. */
async function hideFloating(page: Page): Promise<void> {
  await page.evaluate(() => {
    for (const el of Array.from(document.querySelectorAll<HTMLElement>('body *'))) {
      const pos = getComputedStyle(el).position;
      if (pos === 'fixed' || pos === 'sticky') el.style.visibility = 'hidden';
    }
  });
}

/**
 * The frame's difference hash (`differenceHash` over a greyscale
 * DHASH_WIDTH x DHASH_HEIGHT resize), or null when sharp cannot load here —
 * the byte screen still runs, and the skill's own look stays the gate.
 */
async function frameDifferenceHash(file: string): Promise<string | null> {
  const sharp = await loadSharp();
  if (!sharp) return null;
  const grey = await sharp(file).greyscale().resize(DHASH_WIDTH, DHASH_HEIGHT, { fit: 'fill' }).raw().toBuffer();
  return differenceHash(new Uint8Array(grey));
}

/** `miss` = why no frame was taken; `heading` = a card's own heading (card mode). */
type ShotResult = { miss?: string; heading?: string };

async function shoot(page: Page, shot: Shot, file: string): Promise<ShotResult> {
  if (shot.mode === 'viewport') {
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: file });
    return {};
  }
  if (shot.mode === 'card') return shootCard(page, shot, file);
  const exact = page.getByText(shot.text ?? '', { exact: true });
  const loc = (await exact.count()) > 0 ? exact.first() : page.getByText(shot.text ?? '').first();
  if ((await loc.count()) === 0) return { miss: `text ${JSON.stringify(shot.text)} not on the page` };
  if (shot.mode === 'scroll-to-text') {
    await loc.evaluate((el) => {
      el.scrollIntoView({ block: 'start' });
      window.scrollBy(0, -96);
    });
    await page.waitForTimeout(800);
    await page.screenshot({ path: file });
    return {};
  }
  return {};
}

/**
 * The card holding THIS output — never "the first card on the page". Anchored
 * on an element whose attribute carries `shot.href` (a Connect program card's
 * edit / invite / new-opportunity controls all carry `/program/<uuid>/`), else
 * on an element whose text is EXACTLY `shot.text`. Neither → no frame.
 */
async function shootCard(page: Page, shot: Shot, file: string): Promise<ShotResult> {
  let anchor: ElementHandle<Node> | null = null;
  if (shot.href) {
    const h = await page.evaluateHandle((needle) => {
      for (const el of Array.from(document.querySelectorAll('body *'))) {
        for (const a of Array.from(el.attributes)) if (a.value.includes(needle)) return el;
      }
      return null;
    }, shot.href);
    anchor = h.asElement();
  }
  if (!anchor && shot.text) {
    const exact = page.getByText(shot.text, { exact: true });
    if ((await exact.count()) > 0) anchor = await exact.first().elementHandle();
  }
  if (!anchor) {
    return { miss: `could not identify the output's card (${[shot.href && `no element carries ${shot.href}`, shot.text && `no text exactly ${JSON.stringify(shot.text)}`].filter(Boolean).join('; ')})` };
  }
  // The nearest ancestor that LOOKS like a card (shadow, or a rounded filled
  // box) and is narrower than the page; else the first tall ancestor.
  const handle = await anchor.evaluateHandle((el: Node, vw: number) => {
    let e: HTMLElement | null = el as HTMLElement;
    let tall: HTMLElement | null = null;
    for (let i = 0; i < 14 && e && e !== document.body; i++) {
      const r = e.getBoundingClientRect();
      const cs = getComputedStyle(e);
      const filled = cs.backgroundColor !== 'rgba(0, 0, 0, 0)' && cs.backgroundColor !== 'transparent';
      const cardLike = cs.boxShadow !== 'none' || (filled && cs.borderRadius !== '0px');
      if (r.width < vw * 0.9 && r.height >= 120 && cardLike) return e;
      if (!tall && r.height >= 180 && r.width < vw * 0.9) tall = e;
      e = e.parentElement;
    }
    return tall ?? (el as HTMLElement);
  }, VIEWPORT.width);
  if (shot.clamp) {
    await handle.evaluate(
      (card: Node, c: { selector: string; lines: number }) => {
        for (const el of Array.from((card as HTMLElement).querySelectorAll<HTMLElement>(c.selector))) {
          el.style.maxWidth = 'none';
          el.style.display = '-webkit-box';
          el.style.setProperty('-webkit-line-clamp', String(c.lines));
          el.style.setProperty('-webkit-box-orient', 'vertical');
          el.style.overflow = 'hidden';
        }
      },
      shot.clamp,
    );
    await page.waitForTimeout(200);
  }
  await hideFloating(page);
  await handle.asElement()!.scrollIntoViewIfNeeded();
  await handle.asElement()!.screenshot({ path: file });
  // The card's own heading names the output when run_state did not.
  const heading = (await handle.evaluate((card: Node) => {
    const h = (card as HTMLElement).querySelector('.card_title, h1, h2, h3, h4, h5');
    return (h?.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
  })) as string;
  return heading ? { heading } : {};
}

async function capturePage(ctx: BrowserContext, plan: CapturePlan, dir: string): Promise<{ frames: FrameOut[]; fail?: string }> {
  const page = await ctx.newPage();
  try {
    const res = await page.goto(plan.url as string, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    await settle(page);
    const sig = await signals(page, res?.status() ?? 0);
    const screen = screenPage(sig);
    if (!screen.ok) return { frames: [], fail: `${screen.reason}: ${screen.detail}` };
    const frames: FrameOut[] = [];
    const misses: string[] = [];
    const seen = new Map<string, string>(); // content hash -> accepted frame name (ace#3588)
    const seenLook = new Map<string, string>(); // difference hash -> accepted frame name (ace#3588)
    let n = 0;
    for (const shot of plan.shots) {
      const name = captureFileName(n + 1, shot);
      const file = path.join(dir, name);
      const shotResult = await shoot(page, shot, file);
      const { heading } = shotResult;
      let { miss } = shotResult;
      if (!miss && fs.existsSync(file)) {
        const hash = createHash('sha256').update(fs.readFileSync(file)).digest('hex');
        const dhash = await frameDifferenceHash(file);
        let dup = screenDuplicateFrame(hash, seen);
        if (dup.ok && dhash) dup = screenLookalikeFrame(dhash, seenLook);
        if (dup.ok) {
          seen.set(hash, name);
          if (dhash) seenLook.set(dhash, name);
        } else {
          fs.rmSync(file, { force: true });
          miss = `${dup.reason}: ${dup.detail}`;
        }
      }
      if (miss) {
        log(`${plan.gap.id}: shot ${shot.step} skipped — ${miss}`);
        misses.push(miss);
        continue;
      }
      n += 1;
      frames.push({ path: file, name, step: shot.step, caption: cardCaption(shot, heading), screen });
    }
    return frames.length ? { frames } : { frames, fail: misses.join('; ') || 'no shot landed' };
  } finally {
    await page.close().catch(() => {});
  }
}

async function captureChat(ctx: BrowserContext, plan: CapturePlan, dir: string): Promise<{ frames: FrameOut[]; fail?: string }> {
  const page = await ctx.newPage();
  try {
    const res = await page.goto(plan.url as string, { waitUntil: 'networkidle', timeout: 60_000 });
    const pre = screenPage(await signals(page, res?.status() ?? 0));
    if (!pre.ok && pre.reason !== 'blank') return { frames: [], fail: `${pre.reason}: ${pre.detail}` };
    const input = page.locator(CHAT_INPUT_SELECTOR).first();
    await input.waitFor({ timeout: 15_000 }).catch(() => {});
    if ((await input.count()) === 0) return { frames: [], fail: 'no chat input on the public page' };
    const bot = page.locator(CHAT_BOT_REPLY_SELECTOR);
    const before = await bot.count();
    await input.fill(plan.question as string);
    const submit = page.locator('#message-submit, button[type=submit]').first();
    // The widget page has no form submit; Enter sends (observed live, see CHAT_INPUT_SELECTOR).
    if (await submit.count()) await submit.click(); else await input.press('Enter');
    let last = '';
    let stable = 0;
    for (let i = 0; i < 60; i++) {
      await page.waitForTimeout(2_000);
      const n = await bot.count();
      const txt = n > before ? await bot.last().innerText() : '';
      if (n > before && txt.trim().length > 20 && txt === last) {
        if (++stable >= 2) break;
      } else stable = 0;
      last = txt;
    }
    if (last.trim().length <= 20) return { frames: [], fail: 'the bot did not answer within 120s' };
    if (/something went wrong|intermittent error/i.test(last)) return { frames: [], fail: `the bot answered with an error: ${last.slice(0, 120)}` };
    await frameExchange(page);
    const shot = plan.shots[0];
    const name = captureFileName(1, shot);
    const file = path.join(dir, name);
    await page.screenshot({ path: file });
    return { frames: [{ path: file, name, step: shot.step, caption: shot.caption, screen: { ok: true } }] };
  } finally {
    await page.close().catch(() => {});
  }
}

/**
 * Frame the question AND its answer. The chat pane scrolls to its newest
 * message, so a long answer leaves the user's question off the top — the first
 * real run's frame showed only the tail of the answer. Hide the widget's
 * `[no tag]` debug line, grow the viewport (bounded) to fit the exchange, then
 * put the user's message at the top.
 */
async function frameExchange(page: Page): Promise<void> {
  const height = await page.evaluate(() => {
    for (const el of Array.from(document.querySelectorAll<HTMLElement>('#message-list .chat-message-system *'))) {
      if (el.children.length === 0 && /^\s*\[no tag\]\s*$/i.test(el.textContent ?? '')) el.style.display = 'none';
    }
    const users = document.querySelectorAll<HTMLElement>('#message-list .chat-message-user');
    const bots = document.querySelectorAll<HTMLElement>('#message-list .chat-message-system');
    const q = users[users.length - 1];
    const a = bots[bots.length - 1];
    if (!q || !a) return 0;
    return a.getBoundingClientRect().bottom - q.getBoundingClientRect().top;
  });
  if (height > 0) {
    const vp = page.viewportSize() ?? CHAT_VIEWPORT;
    await page.setViewportSize({ width: vp.width, height: Math.min(Math.max(vp.height, Math.ceil(height) + 220), 2000) });
    await page.waitForTimeout(300);
  }
  await page.evaluate(() => {
    const users = document.querySelectorAll<HTMLElement>('#message-list .chat-message-user');
    const q = users[users.length - 1];
    if (!q) return;
    q.scrollIntoView({ block: 'start' });
    // leave the bot's greeting edge visible above the question
    const pane = document.querySelector<HTMLElement>('#message-list');
    if (pane && pane.scrollHeight > pane.clientHeight) pane.scrollTop = Math.max(0, pane.scrollTop - 16);
  });
  await page.waitForTimeout(400);
}

async function captureDriveFile(browser: Browser, plan: CapturePlan, dir: string): Promise<{ frames: FrameOut[]; fail?: string }> {
  const fileId = plan.gap.file_id ?? /\/d\/([A-Za-z0-9_-]{10,})|[?&]id=([A-Za-z0-9_-]{10,})/.exec(plan.gap.url ?? '')?.slice(1).find(Boolean);
  if (!fileId) return { frames: [], fail: 'no Drive file id' };
  const auth = new AceGoogleAuth();
  const drive = google.drive({ version: 'v3', auth });
  const meta = await drive.files.get({ fileId, fields: 'name,mimeType,thumbnailLink', supportsAllDrives: true });
  const mime = meta.data.mimeType ?? '';
  const ctx = await browser.newContext({ viewport: VIEWPORT });
  const page = await ctx.newPage();
  try {
    if (mime === 'text/html') {
      const body = await drive.files.get({ fileId, alt: 'media', supportsAllDrives: true }, { responseType: 'text' });
      const html = path.join(dir, '_source.html');
      fs.writeFileSync(html, String(body.data));
      await page.goto(`file://${html}`, { waitUntil: 'networkidle', timeout: 60_000 }).catch(() => {});
      await page.waitForTimeout(2_000);
      fs.rmSync(html, { force: true });
    } else {
      let bytes: Buffer | null = null;
      let type = mime;
      if (mime.startsWith('image/')) {
        const r = await drive.files.get({ fileId, alt: 'media', supportsAllDrives: true }, { responseType: 'arraybuffer' });
        bytes = Buffer.from(r.data as ArrayBuffer);
      } else if (meta.data.thumbnailLink) {
        const token = (await auth.getAccessToken()) as string | null;
        const r = await fetch(meta.data.thumbnailLink.replace(/=s\d+$/, '=s1600'), { headers: token ? { Authorization: `Bearer ${token}` } : {} });
        if (r.ok) {
          bytes = Buffer.from(await r.arrayBuffer());
          type = r.headers.get('content-type') ?? 'image/png';
        }
      }
      if (!bytes) return { frames: [], fail: `Drive has no thumbnail for ${meta.data.name} (${mime})` };
      await page.setContent(`<body style="margin:0;background:#fff"><img id="t" style="max-width:1440px;display:block" src="data:${type};base64,${bytes.toString('base64')}"></body>`);
      await page.waitForTimeout(500);
    }
    const shot = plan.shots[0];
    const name = captureFileName(1, shot);
    const file = path.join(dir, name);
    const img = page.locator('#t');
    if ((await img.count()) > 0) await img.screenshot({ path: file });
    else await page.screenshot({ path: file });
    return { frames: [{ path: file, name, step: shot.step, caption: `${meta.data.name} — ${shot.caption.split(' — ').pop()}`, screen: { ok: true } }] };
  } finally {
    await ctx.close().catch(() => {});
  }
}

async function runCapture(): Promise<void> {
  const opp = need('opp');
  const run = need('run');
  const capturedPhase = need('captured-phase');
  const out = path.resolve(need('out'));
  fs.mkdirSync(out, { recursive: true });

  const list = await fetchGaps(opp, run);
  const sel = selectGaps(list.outputs, { phaseFilter: arg('phase'), capturedPhase, runEnd: flag('run-end') });
  const only = arg('only');
  const capture = only ? sel.capture.filter((g) => g.id === only) : sel.capture;

  const runStatePath = arg('run-state');
  const runState = runStatePath ? parseYaml(fs.readFileSync(runStatePath, 'utf8')) : null;
  const promptsPath = arg('test-prompts');
  const chatQuestion = promptsPath ? pickChatQuestion(fs.readFileSync(promptsPath, 'utf8')) : null;

  const browser = await chromium.launch({ headless: true });
  const sessions = new Sessions(browser, out);
  const results: GapOut[] = [];
  try {
    for (const gap of capture) {
      const plan = planCapture(gap, {
        product: productNodeAt(runState, gap.phase, gap.output_key),
        chatQuestion,
        connectOrgs: runConnectOrgs(productNodeAt(runState, gap.phase, 'connect')),
      });
      const slug = outputSlug(gap.output_key);
      const dir = path.join(out, slug);
      fs.rmSync(dir, { recursive: true, force: true });
      fs.mkdirSync(dir, { recursive: true });
      const base: GapOut = { gap, folder: plan.folder, slug, auth: plan.auth, url: plan.url, status: 'skipped', frames: [] };
      if (plan.skip) {
        results.push({ ...base, reason: plan.skip });
        log(`${gap.id}: skipped — ${plan.skip}`);
        continue;
      }
      let outcome: { frames: FrameOut[]; fail?: string } = { frames: [], fail: 'not attempted' };
      // One retry: re-open the session from scratch (re-login) and wait longer.
      for (let attempt = 1; attempt <= 2; attempt++) {
        try {
          if (plan.strategy === 'drive-file') outcome = await captureDriveFile(browser, plan, dir);
          else {
            const ctx = await sessions.context(plan.auth, attempt > 1);
            outcome = plan.strategy === 'ocs-chat' ? await captureChat(ctx, plan, dir) : await capturePage(ctx, plan, dir);
          }
        } catch (err) {
          outcome = { frames: [], fail: (err as Error).message.split('\n')[0] };
        }
        if (outcome.frames.length) break;
        log(`${gap.id}: attempt ${attempt} failed — ${outcome.fail}`);
      }
      results.push(
        outcome.frames.length
          ? { ...base, status: 'captured', frames: outcome.frames }
          : { ...base, status: 'failed', reason: outcome.fail },
      );
      log(`${gap.id}: ${outcome.frames.length ? `${outcome.frames.length} frame(s)` : `FAILED — ${outcome.fail}`}`);
    }
  } finally {
    await sessions.close();
    await browser.close();
  }

  const plan = {
    opp,
    run,
    captured_by: CAPTURED_BY,
    captured_phase: capturedPhase,
    captured_at: new Date().toISOString(),
    out,
    gaps: results,
    deferred: sel.deferred.map((d) => ({ id: d.gap.id, why: d.why })),
  };
  fs.writeFileSync(path.join(out, 'plan.json'), JSON.stringify(plan, null, 2));
  const summary = {
    plan: path.join(out, 'plan.json'),
    captured: results.filter((r) => r.status === 'captured').map((r) => ({ id: r.gap.id, frames: r.frames.map((f) => f.path) })),
    failed: results.filter((r) => r.status === 'failed').map((r) => ({ id: r.gap.id, reason: r.reason })),
    skipped: results.filter((r) => r.status === 'skipped').map((r) => ({ id: r.gap.id, reason: r.reason })),
    deferred: plan.deferred,
  };
  process.stdout.write(JSON.stringify(summary) + '\n');
}

// ---------------------------------------------------------------------------
// index / verify
// ---------------------------------------------------------------------------

function loadGap(planPath: string, id: string): { plan: { captured_phase: string; captured_at: string; out: string }; g: GapOut } {
  const plan = JSON.parse(fs.readFileSync(planPath, 'utf8'));
  const g = (plan.gaps as GapOut[]).find((x) => x.gap.id === id);
  if (!g) die(`gap ${id} is not in ${planPath}`);
  return { plan, g: g as GapOut };
}

function runIndex(): void {
  const { plan, g } = loadGap(need('plan'), need('gap'));
  const uploaded = JSON.parse(fs.readFileSync(need('uploaded'), 'utf8')) as Array<{ name: string; file_id: string; sharing?: string }>;
  if (!Array.isArray(uploaded) || uploaded.length === 0) die('--uploaded must be a non-empty JSON list of {name, file_id, sharing}');
  // ace#3234 — an SA-only frame is unreadable to every consumer but the SA.
  const unshared = unsharedUploads(uploaded);
  if (unshared.length) {
    die(
      `${unshared.length} frame(s) are not anyone-with-link (copy each upload's \`sharing\` into --uploaded): ` +
        unshared.map((u) => `${u.name} (${u.file_id}, sharing: ${u.sharing})`).join('; ') +
        ' — run drive_set_anyone_with_link on each id, record sharing: anyone-with-link, and re-run index',
    );
  }
  const frames = uploaded.map((u) => {
    const f = g.frames.find((x) => x.name === u.name);
    if (!f) die(`${u.name} is not a frame of ${g.gap.id}`);
    return { file_id: u.file_id, name: u.name, caption: (f as FrameOut).caption };
  });
  const index = buildCaptureIndex(g.gap, plan.captured_phase, plan.captured_at, frames);
  const file = path.join(plan.out, g.slug, '_previews.yaml');
  fs.writeFileSync(file, serializePreviewsIndex(index));
  process.stdout.write(JSON.stringify({ path: file, folder: g.folder, items: index.items.length }) + '\n');
}

function runVerify(): void {
  const { g } = loadGap(need('plan'), need('gap'));
  const text = fs.readFileSync(need('readback'), 'utf8');
  const r = assertPreviewsIndexReadable(text, {
    folderSlug: g.slug,
    phase: g.gap.phase,
    outputKey: g.gap.output_key,
    capturedBy: CAPTURED_BY,
    expectedCount: Number(need('count')),
  });
  process.stdout.write(JSON.stringify({ ok: r.ok, findings: r.findings }) + '\n');
  if (!r.ok) process.exit(1);
}

// ---------------------------------------------------------------------------
// clear-plan (ace#3044) — the ONLY source of ids the skill may trash
// ---------------------------------------------------------------------------

function args(name: string): string[] {
  const out: string[] = [];
  for (let i = 0; i < rest.length - 1; i++) if (rest[i] === `--${name}`) out.push(rest[i + 1]);
  return out;
}

function runClearPlan(): void {
  const raw = JSON.parse(fs.readFileSync(need('listing'), 'utf8')) as unknown;
  const list = Array.isArray(raw) ? raw : ((raw as { files?: unknown[] })?.files ?? []);
  const children = (list as Array<{ id?: unknown; name?: unknown; mimeType?: unknown }>)
    .filter((c) => typeof c?.id === 'string')
    .map((c) => ({ id: c.id as string, name: String(c.name ?? ''), mimeType: typeof c.mimeType === 'string' ? c.mimeType : undefined }));
  // `--cited <run-relative path>=<local file>` (or just <local file>), repeatable.
  const citers = args('cited').map((spec) => {
    const eq = spec.indexOf('=');
    const [label, file] = eq > 0 ? [spec.slice(0, eq), spec.slice(eq + 1)] : [spec, spec];
    if (!fs.existsSync(file)) die(`--cited ${file} does not exist`);
    return { path: label, text: fs.readFileSync(file, 'utf8') };
  });
  if (citers.length === 0) die('missing --cited (run_state.yaml at least, plus the capture manifest when it exists — ace#3044)');
  const indexFile = arg('index');
  const plan = planPreviewFolderClear({
    children,
    indexText: indexFile ? fs.readFileSync(indexFile, 'utf8') : null,
    citers,
  });
  process.stdout.write(JSON.stringify(plan) + '\n');
}

async function runGaps(): Promise<void> {
  const list = await fetchGaps(need('opp'), need('run'), flag('refresh'));
  const phase = arg('phase');
  const sel = phase ? selectGaps(list.outputs, { phaseFilter: phase, capturedPhase: phase, runEnd: true }).capture : list.outputs;
  process.stdout.write(JSON.stringify({ run_id: list.run_id, covered: list.covered, outputs: sel }) + '\n');
}

async function main(): Promise<void> {
  if (cmd === 'gaps') return runGaps();
  if (cmd === 'capture') return runCapture();
  if (cmd === 'index') return runIndex();
  if (cmd === 'verify') return runVerify();
  if (cmd === 'clear-plan') return runClearPlan();
  die('usage: output-preview-capture.ts gaps|capture|clear-plan|index|verify … (see the header)');
}

main().catch((err) => {
  process.stderr.write(`output-preview-capture: ${safeErrorReport(err)}\n`);
  process.exit(1);
});
