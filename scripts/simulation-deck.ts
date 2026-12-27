#!/usr/bin/env -S ace-tsx
/**
 * Build a slide deck from a simulation, and say which side is out of date (skills/simulation-to-slides).
 *
 *   ace-tsx scripts/simulation-deck.ts status --dir <sim folder> [--live <downloaded project folder>]
 *   ace-tsx scripts/simulation-deck.ts build  --dir <sim folder> [--live <…>]
 *   ace-tsx scripts/simulation-deck.ts render --dir <sim folder> [--slide <id> …]
 *   ace-tsx scripts/simulation-deck.ts render --project <any deck's project folder> [--pictures <folder>]
 *   ace-tsx scripts/simulation-deck.ts pictures --dir <sim folder> --set <key>=/_blob/<id> [--set …]
 *   ace-tsx scripts/simulation-deck.ts record --dir <sim folder> --slug <slug> --url <link> --version <v>
 *   ace-tsx scripts/simulation-deck.ts take   --dir <sim folder> --live <…> --slide <id> --as hand|plan
 *   ace-tsx scripts/simulation-deck.ts reviewed --dir <sim folder> --slide <id> [--slide …]
 *
 * In the simulation folder (ace-web reads `simulation.yaml` and `frames/`, and ignores this one):
 *   deck/deck.yaml          the plan: which steps each slide tells, its words, pictures and figures
 *   deck/deck.lock.json     what was last published, and the state of every slide's steps then
 *   deck/published/project  the files as last published: the saved copy another login can rebuild from
 *   deck/hand/<id>.html     a slide kept as a person edited it
 *   deck/pictures/<key>.png pictures cut from the steps' captures
 *   deck/.build/            this build (never uploaded): project/, preview.html, slides/<id>.png, publish.json
 *
 * `build` lists nothing to publish until `render` has drawn every slide it would send, as it is now;
 * when the stylesheet is sent, that is every slide of the deck (`deck/.rendered.json`, never uploaded).
 *
 * Nor does it while a slide it would send passes typed-in figures off as the product's (`typed_in`),
 * or holds a link to one of our own pages that nobody has opened in the last day
 * (bin/ace-verify-links; the refusal gives the command).
 *
 * `--audience <name>` works on `decks/<name>/` instead of `deck/`: the same simulation, told to someone
 * else. It has its own plan, artifact and lock, and borrows slides from the first deck (`use: <id>`).
 *
 * `--live` is the live deck's `project` folder, saved with the artifact server's `read_file`
 * (`paths`). Without it a person's edits in the deck cannot be seen, so `build` refuses to list
 * anything for publishing once the deck exists.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { chromium } from 'playwright';
import sharp from 'sharp';
import { parse as parseYaml, parseDocument } from 'yaml';

import { loadPluginEnv } from '../lib/load-plugin-env.js';
import { safeErrorText } from '../lib/safe-error.js';
import { programmeNote } from '../lib/simulation-folder.js';
import { keepRuns, textOf } from '../lib/simulation-kept.js';
import {
  audienceGaps, borrowSlides, checkPlan, deckJson, linkExpects, renderSlide, lockSlide, sha256, slideStatus, typedIn, unbackedFigures,
  type DeckLock, type DeckPlan, type PicFile, type Picture, type SlideStatus, type Step, type TypedIn,
} from '../lib/simulation-deck.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const VERIFY_LINKS = path.join(HERE, '..', 'bin', 'ace-verify-links');
const CSS = path.join(HERE, '..', 'templates', 'simulation-deck', 'deck.css');

let argv: string[] = [];
/** Every value given for a flag, whether it is repeated or takes several: `--set a b --set c`. */
function all(name: string): string[] {
  let on = false;
  return argv.filter((a) => {
    if (a.startsWith('--')) on = a === `--${name}`;
    return on && !a.startsWith('--');
  });
}
const arg = (name: string): string | undefined => all(name)[0];
function need(name: string): string {
  const v = arg(name);
  if (!v) throw new Error(`--${name} is needed`);
  return v;
}
/** One simulation can have a deck for each audience: `deck/`, and `decks/<audience>/` for `--audience`. */
function deckPath(dir: string, ...rest: string[]): string {
  const audience = arg('audience');
  if (audience === undefined && argv.includes('--audience')) throw new Error('--audience needs a name');
  if (audience && !/^[a-z][a-z0-9-]*$/.test(audience)) throw new Error('--audience is lower case, digits and hyphens');
  return path.join(dir, ...(audience ? ['decks', audience] : ['deck']), ...rest);
}
const read = (p: string) => fs.readFileSync(p, 'utf8');
const readIf = (p: string) => (fs.existsSync(p) ? read(p) : undefined);
function write(p: string, body: string | Buffer) {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, body);
}

export function loadSteps(dir: string): Map<string, Step> {
  const sim = parseYaml(read(path.join(dir, 'simulation.yaml')));
  const out = new Map<string, Step>();
  ((sim.frames ?? []) as { dir: string }[]).forEach((f, index) => {
    const fdir = path.join(dir, 'frames', f.dir);
    const data: Record<string, unknown> = {};
    const data_from: Record<string, string> = {};
    for (const name of fs.readdirSync(fdir).filter((n) => n.endsWith('.json') && !n.startsWith('.')).sort()) {
      const saved = JSON.parse(read(path.join(fdir, name)));
      Object.assign(data, saved);
      for (const key of Object.keys(saved)) data_from[key] = name.slice(0, -5);
    }
    out.set(f.dir, { dir: f.dir, index, frame: parseYaml(read(path.join(fdir, 'frame.yaml'))), data, data_from });
  });
  return out;
}

/** The plan, with every slide it borrows from the simulation's first deck (`use:`) filled in. */
function loadPlan(dir: string): DeckPlan {
  const first = path.join(dir, 'deck', 'deck.yaml');
  return borrowSlides(parseYaml(read(deckPath(dir, 'deck.yaml'))), fs.existsSync(first) ? parseYaml(read(first)) : undefined);
}

const saveLock = (dir: string, lock: DeckLock) => write(deckPath(dir, 'deck.lock.json'), `${JSON.stringify(lock, null, 2)}\n`);

/** Cut every picture the plan uses; its key is the capture's bytes and the crop, so a recaptured
 *  step gives a new key and an untouched one is never uploaded twice. */
async function cutPictures(dir: string, plan: DeckPlan, lock: DeckLock) {
  const files = new Map<string, PicFile & { key: string; file: string; slide: string }>();
  for (const s of plan.slides) {
    for (const p of [...(s.pictures ?? []), ...(s.product?.page ? [s.product.page] : [])]) {
      const step = p.image.split('/')[0];
      if (!s.steps?.includes(step)) throw new Error(`${s.id}: picture ${p.image} is from a step the slide does not name`);
      const src = path.join(dir, 'frames', p.image);
      const bytes = fs.readFileSync(src);
      const key = sha256(`${sha256(bytes)} ${JSON.stringify(p.crop ?? null)}`).slice(0, 12);
      const file = deckPath(dir, 'pictures', `${key}.png`);
      let img = sharp(bytes);
      if (p.crop) {
        const m = await img.metadata();
        const [left, top, width, height] = p.crop;
        if (left + width > (m.width ?? 0) || top + height > (m.height ?? 0)) throw new Error(`${s.id}: the crop of ${p.image} runs off a ${m.width}x${m.height} picture`);
        img = img.extract({ left, top, width, height });
      }
      const { data, info } = await img.png().toBuffer({ resolveWithObject: true });
      if (!fs.existsSync(file)) write(file, data);
      files.set(picId(p), { key, file, slide: s.id, src: lock.pictures[key] ?? `file://${path.resolve(file)}`, width: info.width, height: info.height });
    }
  }
  return files;
}
const picId = (p: Picture) => `${p.image} ${JSON.stringify(p.crop ?? null)}`;

async function assemble(dir: string, liveDir?: string) {
  const plan = loadPlan(dir);
  const { violations } = checkPlan(plan);
  if (violations.length) throw new Error(`deck.yaml:\n  ${violations.join('\n  ')}`);
  const raw = readIf(deckPath(dir, 'deck.lock.json'));
  const lock: DeckLock = raw ? JSON.parse(raw)
    : { created_at: `${new Date().toISOString().slice(0, 19)}Z`, order: [], slides: {}, pictures: {} };
  if (!raw) saveLock(dir, lock);
  const steps = loadSteps(dir);
  const pics = await cutPictures(dir, plan, lock);
  // Crops the plan no longer uses: made here, and cut again if it asks for them.
  const used = new Set([...pics.values()].map((p) => `${p.key}.png`));
  const cut = deckPath(dir, 'pictures');
  if (fs.existsSync(cut)) fs.readdirSync(cut).filter((f) => /^[0-9a-f]{12}\.png$/.test(f) && !used.has(f)).forEach((f) => fs.rmSync(path.join(cut, f)));
  const html = new Map<string, string>();
  const statuses: SlideStatus[] = [];
  const typed: Record<string, string[]> = {};
  const origin: Record<string, TypedIn> = {};
  for (const s of plan.slides) {
    const hand = deckPath(dir, 'hand', `${s.id}.html`);
    const body = s.by_hand ? read(hand) : renderSlide(plan, s, steps, (p) => pics.get(picId(p))!);
    html.set(s.id, body);
    const name = `slides/${s.id}.html`;
    const liveHtml = liveDir ? readIf(path.join(liveDir, name)) : undefined;
    statuses.push(slideStatus(s, body, steps, lock, liveHtml === undefined ? undefined
      : { html: liveHtml, published: readIf(deckPath(dir, 'published', 'project', name)) }));
    const loose = s.by_hand ? [] : unbackedFigures(s, steps);
    if (loose.length) typed[s.id] = loose;
    origin[s.id] = typedIn(s, steps);
  }
  const css = read(CSS);
  const liveJson = liveDir ? readIf(path.join(liveDir, 'deck.json')) : undefined;
  const json = `${JSON.stringify(deckJson(plan, lock, liveJson ? JSON.parse(liveJson) : undefined), null, 1)}\n`;
  const upload = [...new Map([...pics.values()].filter((p) => !lock.pictures[p.key]).map((p) => [p.key, p])).values()];
  // A file that is only `<section hidden …>` is a slide already taken out, not one a person added.
  const liveSlides = liveDir && fs.existsSync(path.join(liveDir, 'slides'))
    ? fs.readdirSync(path.join(liveDir, 'slides')).filter((f) => !/^\s*<section hidden\b/.test(read(path.join(liveDir, 'slides', f)))).map((f) => f.replace(/\.html$/, '')) : [];
  const known = new Set([...html.keys(), ...Object.keys(lock.slides)]);
  return {
    plan, lock, steps, html, statuses, typed, origin, css, json, liveJson, upload,
    liveCss: liveDir ? readIf(path.join(liveDir, 'deck.css')) : undefined,
    dropped: Object.keys(lock.slides).filter((id) => !html.has(id)),
    theirs: liveSlides.filter((id) => !known.has(id)),
    gone: liveDir ? Object.keys(lock.slides).filter((id) => html.has(id) && !liveSlides.includes(id)) : [],
  };
}

const pickOf = (origin: Record<string, TypedIn>, of: (o: TypedIn) => string[]) => Object.fromEntries(Object.entries(origin).map(([id, o]) => [id, of(o)] as const).filter(([, x]) => x.length));

/** The links to our own pages on these slides that nobody has opened in the last day, by the same
 *  check as an email's (bin/ace-verify-links), and the command that opens them. */
function unopenedLinks(out: string, a: Awaited<ReturnType<typeof assemble>>, ids: string[]) {
  const body = path.resolve(out, 'links.html');
  const expects = path.resolve(out, 'links.expect.json');
  write(body, ids.map((id) => a.html.get(id)).join('\n'));
  write(expects, JSON.stringify(linkExpects(a.plan, a.plan.slides.filter((s) => ids.includes(s.id)), a.steps), null, 1));
  const r = spawnSync('python3', [VERIFY_LINKS, '--check', '--json', '--body-file', body], { encoding: 'utf8' });
  if (r.status !== 0 && r.status !== 1) throw new Error(`the links could not be checked: ${r.stderr || r.error}`);
  return { links: JSON.parse(r.stdout).unopened as string[], command: `${path.resolve(VERIFY_LINKS)} --body-file ${body} --expect-file ${expects}` };
}

function report(a: Awaited<ReturnType<typeof assemble>>, liveDir?: string) {
  const by = (s: SlideStatus['state']) => a.statuses.filter((x) => x.state === s);
  const why = (x: SlideStatus) => ({
    slide: x.id,
    ...(x.steps_changed.length ? { steps_retold: x.steps_changed } : {}),
    ...(x.figures_changed.length ? { figures: x.figures_changed.map((f) => `${f.figure}: ${f.was} -> ${f.now}`) } : {}),
    ...(x.steps_changed.length || x.figures_changed.length ? {} : { recaptured: 'a picture from its steps' }),
  });
  return {
    artifact: a.lock.artifact ?? null,
    looked_at_live_deck: Boolean(liveDir),
    current: by('current').length,
    new: by('new').map((x) => x.id),
    simulation_changed: by('simulation').map(why),
    plan_changed: by('plan').map((x) => x.id),
    read_the_wording_again: by('wording').map(why),
    edited_in_the_deck: by('edited').map((x) => ({ slide: x.id, ...x.edit })),
    edited_and_changed: by('conflict').map((x) => ({ ...why(x), ...x.edit })),
    added_by_a_person: a.theirs,
    deleted_by_a_person: a.gone,
    dropped_from_the_plan: a.dropped,
    typed_figures_no_step_backs: a.typed,
    // What is on the slides that the product did not produce, and what nobody recorded the source of.
    typed_in: pickOf(a.origin, (o) => o.typed),
    source_not_recorded: pickOf(a.origin, (o) => o.not_recorded),
    audience_gaps: audienceGaps(a.plan),
    outside_figures: a.plan.slides.filter((s) => s.outside).map((s) => ({ slide: s.id, ...s.outside })),
  };
}

async function build(dir: string, liveDir?: string) {
  const a = await assemble(dir, liveDir);
  const out = deckPath(dir, '.build');
  fs.rmSync(out, { recursive: true, force: true });
  const project = path.join(out, 'project');
  for (const [id, h] of a.html) write(path.join(project, 'slides', `${id}.html`), h);
  write(path.join(project, 'deck.css'), a.css);
  write(path.join(project, 'deck.json'), a.json);
  const local = (h: string) => Object.entries(a.lock.pictures).reduce((x, [key, url]) => x.split(url).join(`file://${path.resolve(deckPath(dir, 'pictures', `${key}.png`))}`), h);
  write(path.join(out, 'preview.html'), previewPage(a.css, a.json, [...a.html.values()].map(local)));
  // Pictures by their local file, so a slide already looked at stays so once its pictures are uploaded.
  const drawable = Object.fromEntries([...a.html].map(([id, h]) => [id, sha256(`${sha256(a.css)} ${local(h)}`)]));
  write(path.join(out, 'drawable.json'), JSON.stringify(drawable));
  const rendered = readRendered(deckPath(dir, '.rendered.json'));
  const asNow = Object.fromEntries(Object.entries(rendered).filter(([id, d]) => d.of && d.of === drawable[id]));

  const files: { as: string; path: string }[] = [];
  const add = (name: string) => files.push({ as: `project/${name}`, path: path.resolve(project, name) });
  const send = a.statuses.filter((s) => ['new', 'simulation', 'plan'].includes(s.state) && !a.gone.includes(s.id));
  const sendCss = a.css !== a.liveCss && (!a.liveCss || sha256(a.liveCss) === a.lock.css);
  const unseen = (sendCss ? [...a.html.keys()] : send.map((s) => s.id)).filter((id) => !asNow[id]);
  const passedOff = send.map((s) => s.id).filter((id) => a.origin[id].passed_off);
  const unopened = unopenedLinks(out, a, send.map((s) => s.id));
  const refused = a.lock.artifact && !liveDir ? 'the deck is already published: save the live files first and pass --live, or a person\'s edits would be written over'
    : a.upload.length ? 'upload the pictures first, then `pictures --set`'
      : passedOff.length ? `these slides show typed-in figures or pictures as the product's (typed_in): ${passedOff.join(', ')}. Use the product's own, or say on the slide what was typed in (\`typed_in: <sentence>\` in deck.yaml)`
      : unseen.length ? 'run `render` and open each picture in not_looked_at, then build again'
        : unopened.links.length ? `open these links as the reader will, then build again: run \`${unopened.command}\`. A link it says has no --expect needs \`expect:\` (words on the page it opens) in deck.yaml` : null;
  if (!refused) {
    if (a.json !== a.liveJson) add('deck.json');
    if (sendCss) add('deck.css');
    send.forEach((s) => add(`slides/${s.id}.html`));
  }
  // A slide only taken out of `order` still shows, at the end of the deck. `remove` its file, or, where
  // the server refuses that (an outside Editor), publish the `hide` files over it.
  const hide = a.dropped.map((id) => {
    const file = path.join(out, 'hide', `${id}.html`);
    write(file, `<section hidden id="${id}" class="sl"></section>\n`);
    return { as: `project/slides/${id}.html`, path: path.resolve(file) };
  });
  write(path.join(out, 'publish.json'), JSON.stringify({ files, remove: hide.map((f) => f.as), hide }, null, 1));
  return {
    ...report(a, liveDir),
    preview: path.resolve(out, 'preview.html'),
    ...(unseen.length ? { not_looked_at: unseen } : {}),
    ...(unopened.links.length ? { links_not_opened: unopened.links } : {}),
    layout_problems: problemsOf(asNow),
    upload: a.upload.map((p) => ({ key: p.key, slide: p.slide, path: path.resolve(p.file) })),
    ...(refused ? { nothing_to_publish_yet: refused } : { publish: files, remove: hide.map((f) => f.as), hide }),
  };
}

/** After a publish: what the deck now holds is the build for the slides that were sent, and the
 *  live copy for those a person had edited (they were not sent, so their lock stays). */
async function record(dir: string) {
  const out = deckPath(dir, '.build');
  const sent = (JSON.parse(read(path.join(out, 'publish.json'))) as { files: { as: string; path: string }[] }).files;
  if (!sent.length) throw new Error('the last build listed nothing to publish');
  const plan = loadPlan(dir);
  const lock = JSON.parse(read(deckPath(dir, 'deck.lock.json'))) as DeckLock;
  const steps = loadSteps(dir);
  for (const f of sent) {
    const body = read(f.path);
    write(deckPath(dir, 'published', f.as), body);
    const id = /^project\/slides\/(.+)\.html$/.exec(f.as)?.[1];
    if (id) {
      const s = plan.slides.find((x) => x.id === id)!;
      lock.slides[id] = lockSlide(s, body, steps);
    } else if (f.as.endsWith('deck.css')) lock.css = sha256(body);
    else {
      lock.deck_json = sha256(body);
      lock.order = JSON.parse(body).order;
    }
  }
  for (const id of Object.keys(lock.slides)) {
    if (plan.slides.some((s) => s.id === id)) continue;
    delete lock.slides[id];
    fs.rmSync(deckPath(dir, 'published', 'project', 'slides', `${id}.html`), { force: true });
  }
  lock.artifact = { slug: need('slug'), url: need('url'), version: need('version') };
  lock.published_at = new Date().toISOString();
  saveLock(dir, lock);
  // Every slide the deck holds, not only those just sent.
  const saved_runs = await keepRuns(textOf(deckPath(dir, 'published')), `deck of simulation ${path.basename(path.resolve(dir))}${arg('audience') ? ` (${arg('audience')})` : ''}`, lock.artifact.url);
  return { recorded: sent.map((f) => f.as), artifact: lock.artifact, saved_runs };
}

/** A person's edit in the deck: keep the slide as they left it (`hand`), or note that its words
 *  have been carried into deck.yaml, so the next build may replace it (`plan`). */
function take(dir: string) {
  const id = need('slide');
  const as = need('as');
  if (as !== 'hand' && as !== 'plan') throw new Error('--as is hand or plan');
  const body = read(path.join(need('live'), 'slides', `${id}.html`));
  const lockFile = deckPath(dir, 'deck.lock.json');
  const lock = JSON.parse(read(lockFile)) as DeckLock;
  if (!lock.slides[id]) throw new Error(`${id} was never published from here`);
  lock.slides[id].html = sha256(body);
  write(deckPath(dir, 'published', 'project', 'slides', `${id}.html`), body);
  if (as === 'hand') {
    write(deckPath(dir, 'hand', `${id}.html`), body);
    const file = deckPath(dir, 'deck.yaml');
    const doc = parseDocument(read(file));
    const i = (doc.toJS() as DeckPlan).slides.findIndex((s) => (s.id ?? (s as { use?: string }).use) === id);
    doc.setIn(['slides', i, 'by_hand'], true);
    fs.writeFileSync(file, doc.toString({ lineWidth: 0, flowCollectionPadding: false }));
  }
  saveLock(dir, lock);
  return { slide: id, kept_as: as };
}

function reviewed(dir: string) {
  const plan = loadPlan(dir);
  const lock = JSON.parse(read(deckPath(dir, 'deck.lock.json'))) as DeckLock;
  const steps = loadSteps(dir);
  for (const id of all('slide')) {
    const s = plan.slides.find((x) => x.id === id);
    if (!s || !lock.slides[id]) throw new Error(`${id} is not a published slide`);
    lock.slides[id] = { ...lockSlide(s, '', steps), html: lock.slides[id].html };
  }
  saveLock(dir, lock);
  return { reviewed: all('slide') };
}

/** One page holding every slide, drawn as the slide app draws them, for `render`. */
function previewPage(css: string, json: string, slides: string[], base = ''): string {
  const face = Object.values((JSON.parse(json).faces ?? {}) as Record<string, { href?: string }>).map((f) => (f.href ? `<link rel="stylesheet" href="${f.href}">` : '')).join('');
  return `<!doctype html><meta charset="utf-8">${base}${face}<style>${css}\nbody{margin:0}section{position:relative;width:1920px;height:1080px;overflow:hidden}aside{display:none}h1,h2,h3,p{font-weight:400}</style>${slides.join('\n')}`;
}

/** `fonts`: how many font files had loaded. A slide drawn without its font looks different for no reason of its own. */
export interface Drawn { png: string; problems: string[]; fonts?: number }
/** What `render` last drew: the slide and stylesheet it drew (`of`), the picture, and what did not fit. */
type Rendered = Record<string, Drawn & { of?: string }>;
const readRendered = (file: string): Rendered => JSON.parse(readIf(file) ?? '{}');

/** Records that these slides of the last build were drawn, so `build` lists them for publishing. */
export function noteRendered(dir: string, drawn: Map<string, Drawn>) {
  const of = JSON.parse(read(deckPath(dir, '.build', 'drawable.json'))) as Record<string, string>;
  const all = readRendered(deckPath(dir, '.rendered.json'));
  for (const [id, d] of drawn) all[id] = { ...d, of: of[id] };
  write(deckPath(dir, '.rendered.json'), JSON.stringify(all, null, 1));
}

/** Every slide on a preview page as a full-size picture, and what is wrong with it. */
async function draw(preview: string, out: string, before: Rendered, edge = { right: 1793, bottom: 1050 }) {
  const only = all('slide');
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
    await page.goto(`file://${path.resolve(preview)}`, { waitUntil: 'load' });
    // In words, not a function: a bundler's helpers do not exist in the page.
    const font = await page.evaluate(`document.fonts.ready.then(() => document.fonts.check('300 56px "Work Sans"'))`);
    const fonts = await page.evaluate(`[...document.fonts].filter((f) => f.status === 'loaded').length`) as number;
    const drawn = new Map<string, Drawn>();
    const slides: string[] = [];
    for (const s of await page.$$('body > section')) {
      const id = await s.getAttribute('id');
      if (!id) throw new Error('a slide has no id on its <section>');
      if (only.length && !only.includes(id)) continue;
      const bad = await page.evaluate(`((id) => {
        const e = document.getElementById(id), R = e.getBoundingClientRect(), bad = [];
        const f = e.querySelector('.ft'), floor = f ? f.getBoundingClientRect().top - R.top - 6 : ${edge.bottom};
        const said = (x) => (x.textContent || x.alt || '').trim().slice(0, 40);
        for (const x of e.querySelectorAll('p,h1,h2,h3,li,img,.pdc,.pn')) {
          const r = x.getBoundingClientRect();
          if (r.right - R.left > ${edge.right} || r.bottom - R.top > (f && f.contains(x) ? ${edge.bottom} : floor) || x.scrollWidth > x.clientWidth + 2) bad.push('does not fit: ' + said(x));
          if (x.tagName === 'IMG' && !x.naturalWidth) bad.push('picture did not load: ' + said(x));
        }
        // skills/_claude-artifacts.md: inside a line the app keeps colour, bold, italic, underline and links only.
        for (const x of e.querySelectorAll(':is(p,h1,h2,h3,h4,li,td,th) :is(span,b,strong,i,em,u,a)')) {
          const c = getComputedStyle(x), up = getComputedStyle(x.parentElement);
          if (c.fontSize !== up.fontSize || parseFloat(c.paddingLeft) || parseFloat(c.paddingTop) || c.backgroundColor !== 'rgba(0, 0, 0, 0)') bad.push('the slide app drops the size, padding or background of: ' + said(x));
        }
        for (const x of e.querySelectorAll('*')) if (!x.children.length && said(x) && !x.closest('aside') && x.tagName !== 'IMG' && parseFloat(getComputedStyle(x).fontSize) < 24) bad.push('under 24px: ' + said(x));
        return bad;
      })(${JSON.stringify(id)})`) as string[];
      const file = path.resolve(out, `${id}.png`);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      drawn.set(id, { png: sha256(await s.screenshot({ path: file })), problems: bad, fonts });
      slides.push(file);
    }
    return {
      drawn,
      result: {
        font_loaded: font,
        problems: problemsOf(Object.fromEntries(drawn)),
        // Drawn before and not the same now, whatever moved it: its own words, or a style meant for another slide.
        look_different: [...drawn].filter(([id, d]) => before[id] && before[id].fonts === d.fonts && before[id].png !== d.png).map(([id]) => id),
        slides,
      },
    };
  } finally {
    await browser.close();
  }
}
const problemsOf = (r: Rendered) => Object.fromEntries(Object.entries(r).filter(([, d]) => d.problems.length).map(([id, d]) => [id, d.problems]));

/** Draw the last build. */
async function render(dir: string) {
  const { drawn, result } = await draw(deckPath(dir, '.build', 'preview.html'), deckPath(dir, '.build', 'slides'), readRendered(deckPath(dir, '.rendered.json')));
  noteRendered(dir, drawn);
  return result;
}

/** Draw any deck of the slide app from its files, one made by hand included. Its uploaded pictures
 *  (`/_blob/<id>`) are read from `--pictures`, saved there as `<id>.<ext>`. */
async function renderProject(project: string) {
  const json = read(path.join(project, 'deck.json'));
  const names = fs.readdirSync(path.join(project, 'slides')).filter((f) => f.endsWith('.html')).map((f) => f.slice(0, -5));
  const order = ((JSON.parse(json).order ?? []) as string[]).filter((id) => names.includes(id));
  const saved = arg('pictures');
  const files = saved ? fs.readdirSync(saved) : [];
  const slides = [...order, ...names.filter((n) => !order.includes(n)).sort()]
    .map((n) => read(path.join(project, 'slides', `${n}.html`))).filter((h) => !/^\s*<section hidden\b/.test(h))
    .map((h) => h.replace(/\/_blob\/([\w-]+)/g, (url, id) => {
      const f = files.find((x) => path.parse(x).name === id);
      return f ? pathToFileURL(path.resolve(saved!, f)).href : url;
    }));
  const out = path.join(project, '.render');
  write(path.join(out, 'preview.html'), previewPage(readIf(path.join(project, 'deck.css')) ?? '', json, slides, `<base href="${pathToFileURL(path.resolve(project)).href}/">`));
  // Its margins are its own, so only what runs off the slide is said not to fit.
  const { drawn, result } = await draw(path.join(out, 'preview.html'), out, readRendered(path.join(out, 'rendered.json')), { right: 1920, bottom: 1080 });
  write(path.join(out, 'rendered.json'), JSON.stringify({ ...readRendered(path.join(out, 'rendered.json')), ...Object.fromEntries(drawn) }, null, 1));
  return result;
}

function pictures(dir: string) {
  const lock = JSON.parse(read(deckPath(dir, 'deck.lock.json'))) as DeckLock;
  for (const pair of all('set')) {
    const m = /^([0-9a-f]{12})=(\/_blob\/[\w-]+)$/.exec(pair);
    if (!m) throw new Error(`--set ${pair}: use <12-character key>=/_blob/<id>`);
    lock.pictures[m[1]] = m[2];
  }
  saveLock(dir, lock);
  return { pictures: Object.keys(lock.pictures).length };
}

/** One command, as the shell gives it: `run(['build', '--dir', d])`. */
export async function run(args: string[]): Promise<Record<string, any>> {
  argv = args;
  const cmd = args[0];
  const project = arg('project');
  if (cmd === 'render' && project) return renderProject(project);
  const dir = need('dir');
  const live = arg('live');
  if (live && !fs.existsSync(path.join(live, 'deck.json'))) throw new Error(`${live} has no deck.json: --live is the deck's project folder`);
  const result = cmd === 'status' ? report(await assemble(dir, live), live)
    : cmd === 'build' ? await build(dir, live)
      : cmd === 'record' ? await record(dir)
        : cmd === 'take' ? take(dir)
          : cmd === 'reviewed' ? reviewed(dir)
            : cmd === 'render' ? await render(dir)
              : cmd === 'pictures' ? pictures(dir) : null;
  if (!result) throw new Error('usage: simulation-deck.ts status|build|render|pictures|record|take|reviewed --dir <sim folder>');
  return result;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  loadPluginEnv(import.meta.url);
  const args = process.argv.slice(2);
  run(args).then(async (r) => {
    // The deck can agree with its simulation while both are behind the programme.
    const programme = args[0] === 'status' || args[0] === 'build' ? { programme: await programmeNote(need('dir')) } : {};
    console.log(JSON.stringify({ ...programme, ...r }, null, 2));
  }).catch((e) => {
    console.error(safeErrorText(e));
    process.exit(1);
  });
}
