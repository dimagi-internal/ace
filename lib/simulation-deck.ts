/**
 * A slide deck made from a published simulation (skills/simulation-to-slides).
 *
 * The simulation folder holds the deck's plan, `deck/deck.yaml`. Every slide names the steps it
 * tells, takes its pictures from those steps' captures, and takes its figures from their saved data
 * through `{{…}}`, so a figure is never typed twice. `deck/deck.lock.json` records what was last
 * published: each slide's bytes and the state of its steps then. Comparing the plan, the lock and
 * the live deck says, slide by slide, which side moved.
 *
 * Pure: takes parsed YAML/JSON and returns HTML and verdicts, so it is tested without a browser,
 * Drive or the artifact server. scripts/simulation-deck.ts does the files.
 */
import crypto from 'node:crypto';

export const sha256 = (s: string | Buffer) => crypto.createHash('sha256').update(s).digest('hex');

/** `expect`: words the reader will see on the page the link opens, for the check before publishing. */
export interface Link { label: string; url?: string; run?: boolean; expect?: string }
export interface Fact { h: string; p?: string }
export interface Picture { image: string; crop?: [number, number, number, number]; alt: string; caption?: string }
/** The feature on screen and its part in the outcome: a crop alone tells an outsider neither. */
export interface Product {
  /** The feature, as its own page names it, and the product it is part of. */
  name: string;
  in: string;
  /** What it does here, then what that gives the study's answer. A sentence each. */
  does: string;
  so: string;
  /** The page the slide's picture is cut from, with the part it shows outlined (`box`, in the capture's pixels). */
  page?: Picture & { box?: [number, number, number, number] };
}
export type Cell = string | { t: string; tone?: 'good' | 'warn' | 'bad' | 'mute' };
export interface Block {
  width?: number;
  h?: string;
  /** Small label above the block: real | sim | out (its colour), with its words. */
  chip?: { kind: 'real' | 'sim' | 'out'; t: string };
  list?: string[];
  text?: string;
  stats?: { n: string; p: string }[];
  bars?: { key?: [string, string]; label_width?: number; max?: number; rows: { label: string; a: string; b?: string; note?: string }[] };
  table?: { cols: string; head: string[]; right?: number[]; rows: Cell[][] };
}
export interface SlidePlan {
  id: string;
  steps?: string[];
  /** Where in the plan's `journey` this slide is; drawn as a bar on every slide that has one. */
  stage?: string;
  product?: Product;
  layout: 'cover' | 'cards' | 'picture' | 'blocks' | 'links';
  tone?: 'paper' | 'cool' | 'dark';
  eyebrow?: string;
  chip?: { kind: 'real' | 'sim' | 'out'; t: string };
  title: string;
  lead?: string;
  cards?: { n: string; h: string; items: { l: string; t: string }[] }[];
  pictures?: Picture[];
  facts?: Fact[];
  /** Facts under the picture (default) or beside it. */
  facts_at?: 'under' | 'side';
  /** Pictures (or blocks) one above the other instead of side by side. */
  stack?: boolean;
  blocks?: Block[];
  groups?: { h: string; p: string; links: Link[] }[];
  note?: string;
  links?: Link[];
  foot?: string;
  notes: string;
  /** What this slide gives the deck's audience (AUDIENCES). */
  answers?: Answer[];
  /** A slide about the world, not the simulation: where its figures are from and the day they were checked. */
  outside?: { source: string; checked: string };
  /** Figures that come from outside the simulation, listed so the typed-figure check passes them. */
  typed_ok?: string[];
  /** Said on the slide: which of its figures or pictures were typed in for the simulation, and not
   *  produced by the product it shows. Without it such a slide is not published (`typedIn`). */
  typed_in?: string;
  /** The slide is kept as a person edited it: `deck/hand/<id>.html` is used as it stands. */
  by_hand?: boolean;
}
/** What each audience must find in a deck, beyond the story. `team` is Dimagi's own.
 *  `cost` and `ask` are never required: a deck explains, and pitches only when the person asks for that. */
export type Answer = 'what' | 'why' | 'role' | 'proof' | 'cost' | 'pay' | 'limits' | 'agree' | 'ask';
export const AUDIENCES: Record<string, Answer[]> = {
  ministry: ['what', 'why', 'role', 'proof', 'limits', 'agree'],
  funder: ['what', 'why', 'proof', 'limits'],
  partner: ['what', 'why', 'role', 'pay'],
  team: ['what', 'limits'],
};
const MEANS: Record<Answer, string> = {
  what: 'what was simulated, and how the product does it', why: 'why it matters to them', role: 'what they do or decide', proof: 'real results from somewhere',
  cost: 'what it costs', pay: 'what they are paid, for what', limits: 'what is real and what is simulated',
  agree: 'what is still to agree', ask: 'what we want from them',
};

export interface DeckPlan {
  title: string;
  /** Who will hear it: one or more of AUDIENCES. */
  audience?: string | string[];
  /** The simulation's page in ace-web; each slide links to its own step there. */
  viewer: string;
  /** The stages from question to answer, in an outsider's words. */
  journey?: string[];
  sections: Record<string, { description: string; start: string }>;
  slides: SlidePlan[];
}
export interface Step { dir: string; index: number; frame: Record<string, unknown>; data: Record<string, unknown>;
  /** The surface each top-level key of `data` was saved for. */
  data_from?: Record<string, string>;
}
/** What a slide was when it was last published: its file, its plan, and the simulation it told. */
export interface LockSlide { html: string; plan: string; steps: Record<string, string>; figures: Record<string, string> }
export interface DeckLock {
  artifact?: { slug: string; url: string; version: string };
  created_at: string;
  published_at?: string;
  css?: string;
  deck_json?: string;
  order: string[];
  slides: Record<string, LockSlide>;
  /** Uploaded pictures by content key: `/_blob/…` urls belong to this artifact only. */
  pictures: Record<string, string>;
}

// ---------------------------------------------------------------- figures from the steps

/** `a.b[key=value].c[0]` in a step's data. Throws rather than printing a blank on a slide. */
export function pick(root: unknown, path: string): unknown {
  let at = root;
  for (const part of path.match(/[^.[\]]+(?=[.[]|$)|\[[^\]]*\]/g) ?? []) {
    if (part.startsWith('[')) {
      const inner = part.slice(1, -1);
      const eq = inner.indexOf('=');
      if (!Array.isArray(at)) throw new Error(`${path}: ${part} is not in a list`);
      at = eq < 0 ? at[Number(inner)] : at.find((x) => String((x as Record<string, unknown>)?.[inner.slice(0, eq)]) === inner.slice(eq + 1));
    } else {
      at = (at as Record<string, unknown> | undefined)?.[part];
    }
    if (at === undefined || at === null) throw new Error(`${path}: nothing at ${part}`);
  }
  return at;
}

const FORMATS: Record<string, (v: number) => string> = {
  pct: (v) => `${Math.round(v * 100)}%`,
  int: (v) => Math.round(v).toLocaleString('en-US'),
  one: (v) => v.toFixed(1),
};

/** One `{{…}}`: `[@step ]path[ - path][ | format]`. The step defaults to the slide's first; a path
 *  starting `frame.` reads its frame.yaml, any other its saved data (`<surface>.json`). `{{steps}}` is the step count. */
export function evalToken(expr: string, slide: SlidePlan, steps: Map<string, Step>): string {
  const [body, format] = expr.split('|').map((s) => s.trim());
  if (body === 'steps') return String(steps.size);
  const m = /^@(\S+)\s+(.*)$/.exec(body);
  const dir = m ? m[1] : slide.steps?.[0];
  if (!dir) throw new Error(`{{${expr}}}: the slide names no step`);
  if (!slide.steps?.includes(dir)) throw new Error(`{{${expr}}}: ${dir} is not in the slide's steps`);
  const step = steps.get(dir);
  if (!step) throw new Error(`{{${expr}}}: the simulation has no step ${dir}`);
  const read = (p: string) => {
    if (p.startsWith('frame.')) return pick(step.frame, p.slice(6));
    return pick(step.data, p);
  };
  const terms = (m ? m[2] : body).split(' - ').map((p) => read(p.trim()));
  let value: unknown = terms[0];
  if (terms.length > 1) {
    if (!terms.every((t) => typeof t === 'number')) throw new Error(`{{${expr}}}: only numbers can be subtracted`);
    value = (terms as number[]).slice(1).reduce((a, b) => a - b, terms[0] as number);
  }
  if (format) {
    if (!FORMATS[format]) throw new Error(`{{${expr}}}: no format ${format} (${Object.keys(FORMATS).join(', ')})`);
    if (typeof value !== 'number') throw new Error(`{{${expr}}}: ${format} needs a number`);
    return FORMATS[format](value);
  }
  if (typeof value === 'object') throw new Error(`{{${expr}}}: that is a group, not one value`);
  return String(value);
}

export function fill(text: string, slide: SlidePlan, steps: Map<string, Step>): string {
  return text.replace(/\{\{(.+?)\}\}/g, (_, e: string) => evalToken(e, slide, steps));
}

/** What a slide's wording was written from: when this moves, a person's sentence may be wrong
 *  even if every figure on the slide refreshed itself. */
export function stepDigest(step: Step): string {
  const { as_of, label, summary, numbers, ran_for_real } = step.frame;
  return sha256(JSON.stringify([as_of, label, summary, numbers, ran_for_real])).slice(0, 16);
}

function slideTexts(s: SlidePlan): string[] {
  const out: string[] = [];
  const skip = new Set(['id', 'steps', 'layout', 'tone', 'image', 'url', 'cols', 'kind', 'typed_ok', 'answers', 'expect', 'outside', 'facts_at', 'stack', 'by_hand', 'key']);
  const walk = (v: unknown, k = '') => {
    if (skip.has(k)) return;
    if (typeof v === 'string') out.push(v);
    else if (Array.isArray(v)) v.forEach((x) => walk(x));
    else if (v && typeof v === 'object') Object.entries(v).forEach(([key, x]) => walk(x, key));
  };
  walk(s);
  return out;
}

const figures = (s: string) => (s.match(/\d[\d,.]*/g) ?? []).map((x) => x.replace(/[,.]+$/, '').replace(/,/g, ''));

/** Figures typed into a slide that none of its steps' words contain: either wrong, or from
 *  somewhere else and in need of a `typed_ok`. */
export function unbackedFigures(s: SlidePlan, steps: Map<string, Step>): string[] {
  if (s.outside) return []; // their source is named, and `outside_figures` lists them to check again
  const known = new Set((s.typed_ok ?? []).flatMap(figures));
  for (const dir of s.steps ?? []) {
    const f = steps.get(dir)?.frame ?? {};
    // Titles and notes only: a preview's rows hold so many figures that they would back anything.
    const gallery = ((f.gallery ?? []) as { title?: string; note?: string }[]).map((g) => [g.title, g.note]);
    figures(JSON.stringify([f.as_of, f.label, f.summary, f.numbers, f.ran_for_real, gallery])).forEach((x) => known.add(x));
  }
  return [...new Set(slideTexts(s).flatMap((t) => figures(t.replace(/\{\{.+?\}\}/g, ''))).filter((x) => !known.has(x)))];
}

export interface TypedIn {
  /** Typed in, and shown on this slide: a picture, a figure read from the data, or a number in its words. */
  typed: string[];
  /** From a screen whose step does not record where its figures came from. */
  not_recorded: string[];
  /** The slide presents these as the product's and does not say otherwise. */
  passed_off: boolean;
}

/** Where a slide's pictures and figures came from, by each screen's `figures_from`. */
export function typedIn(s: SlidePlan, steps: Map<string, Step>): TypedIn {
  type Shown = { surface?: string; image?: string; figures_from?: string };
  const typed: string[] = [];
  const not_recorded: string[] = [];
  const note = (what: string, shown?: Shown) => {
    if (!shown?.figures_from) not_recorded.push(what);
    else if (shown.figures_from === 'typed') typed.push(what);
  };
  for (const p of [...(s.pictures ?? []), ...(s.product?.page ? [s.product.page] : [])]) {
    const [dir, file = ''] = p.image.split('/');
    const f = steps.get(dir)?.frame ?? {};
    note(p.image, ((f.panels ?? []) as Shown[]).find((x) => file === `${x.surface}.png` || file === `${x.surface}.phone.png`)
      ?? ((f.gallery ?? []) as Shown[]).find((x) => x.image === file));
  }
  for (const [, expr] of JSON.stringify(s).matchAll(/\{\{(.+?)\}\}/g)) {
    const m = /^@(\S+)\s+(.*)$/.exec(expr.split('|')[0].trim());
    const step = steps.get(m ? m[1] : s.steps?.[0] ?? '');
    for (const term of (m ? m[2] : expr.split('|')[0]).split(' - ').map((t) => t.trim())) {
      // `frame.…` and `steps` are the step's own words, not a screen's data.
      if (!step || term === 'steps' || term.startsWith('frame.')) continue;
      const surface = step.data_from?.[/^[^.[]+/.exec(term)?.[0] ?? ''];
      note(`{{${expr}}}`, ((step.frame.panels ?? []) as Shown[]).find((x) => x.surface === surface));
    }
  }
  const numbers = unbackedFigures({ ...s, typed_ok: undefined, typed_in: undefined }, steps);
  const vouched = new Set((s.typed_ok ?? []).flatMap(figures));
  typed.push(...numbers);
  const presents = Boolean(s.product) || [s.chip, ...(s.blocks ?? []).map((b) => b.chip)].some((c) => c?.kind === 'real');
  return {
    typed: [...new Set(typed)],
    not_recorded: [...new Set(not_recorded)],
    // A number in `typed_ok` was checked by whoever wrote it there; it is still listed.
    passed_off: presents && !s.typed_in?.trim() && typed.some((t) => !vouched.has(t)),
  };
}

// ---------------------------------------------------------------- slides

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const rich = (s: string) => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');

export interface PicFile { src: string; width: number; height: number }

/** The largest size that fits the box, never enlarged past 1.5 times (a capture goes soft). */
export function fit(p: { width: number; height: number }, boxW: number, boxH: number): [number, number] {
  const k = Math.min(boxW / p.width, boxH / p.height, 1.5);
  return [Math.round(p.width * k), Math.round(p.height * k)];
}

export function stepUrl(plan: DeckPlan, step: Step): string {
  return `${plan.viewer}?frame=${step.index}`;
}

function runUrl(step: Step): string {
  const panels = (step.frame.panels ?? []) as { snapshot?: { url?: string } }[];
  const url = panels.find((p) => p.snapshot?.url)?.snapshot?.url;
  if (!url) throw new Error(`${step.dir}: no saved run to link to`);
  return url;
}

const pill = (label: string, url: string) => `<p class="pill" data-href="${esc(url)}"><a href="${esc(url)}">${esc(label)} ↗</a></p>`;

export function renderSlide(plan: DeckPlan, s: SlidePlan, steps: Map<string, Step>, pic: (p: Picture) => PicFile): string {
  const missing = (s.steps ?? []).filter((d) => !steps.has(d));
  if (missing.length) throw new Error(`${s.id}: the simulation has no step ${missing.join(', ')}`);
  const T = (t: string) => rich(fill(t, s, steps));
  const P = (t: string) => fill(t, s, steps);
  const mine = (s.steps ?? []).map((d) => steps.get(d)!);

  const linkPills = (links: Link[] = []) =>
    links.map((l) => {
      if (l.run && !mine[0]) throw new Error(`${s.id}: a run link needs a step`);
      const url = l.run ? runUrl(mine[0]) : l.url;
      if (!url) throw new Error(`${s.id}: link "${l.label}" has no url`);
      return pill(P(l.label), P(url));
    });
  const told = [...mine].sort((a, b) => a.index - b.index);
  const stepPills = told.length > 3 ? [pill(`Steps ${told[0].index + 1} to ${told[told.length - 1].index + 1}`, stepUrl(plan, told[0]))]
    : told.map((st) => pill(`Step ${st.index + 1}`, stepUrl(plan, st)));
  const pills = s.layout === 'cover' ? linkPills(s.links) : [...stepPills, ...linkPills(s.links)];
  const source = [s.typed_in, s.foot].filter(Boolean).join(' ');
  const foot = `<div class="ft"><div class="pills">${pills.join('')}</div>${source ? `<p class="src">${T(source)}</p>` : ''}</div>`;
  const chip = (c?: { kind: string; t: string }) => (c ? `<p class="chip ${c.kind}">${T(c.t)}</p>` : '');
  const at = s.stage ? (plan.journey ?? []).indexOf(s.stage) : -1;
  if (s.stage && at < 0) throw new Error(`${s.id}: ${s.stage} is not in the journey`);
  const bar = at < 0 ? '' : `<div class="jr">${plan.journey!.map((j, i) => `<p class="js${i === at ? ' on' : i < at ? ' past' : ''}">${T(j)}</p>`).join('')}</div>`;
  const head = `<div class="eb">${bar}<p class="ebt">${T(s.eyebrow ?? '')}</p>${chip(s.chip)}</div>\n<h2 class="ti">${T(s.title)}</h2>`;
  const facts = (fs: Fact[]) => fs.map((f) => `<div class="fact"><h3>${T(f.h)}</h3>${f.p ? `<p>${T(f.p)}</p>` : ''}</div>`).join('');

  /** What the slide shows, beside the product panel when there is one. */
  const withProduct = (main: string) => {
    if (!s.product) return main;
    const { name, in: of, does, so, page } = s.product;
    let map = '';
    if (page) {
      const file = pic(page);
      const [w, h] = fit(file, 424, 250);
      const [x0, y0] = page.crop ?? [0, 0];
      const k = w / file.width;
      const b = page.box?.map((v, i) => Math.round((v - [x0, y0, 0, 0][i]) * k));
      if (b && (b[0] < 0 || b[1] < 0 || b[0] + b[2] > w + 1 || b[1] + b[3] > h + 1)) throw new Error(`${s.id}: the outlined part is outside the page picture`);
      map = `<div class="pmap" style="width:${w}px; height:${h}px;"><img src="${esc(file.src)}" alt="${esc(P(page.alt))}" width="${w}" height="${h}" style="width:${w}px; height:${h}px;">${b ? `<div class="pbox" style="left:${b[0]}px; top:${b[1]}px; width:${b[2]}px; height:${b[3]}px;"></div>` : ''}</div>${page.caption ? `<p class="pcap">${T(page.caption)}</p>` : ''}`;
    }
    return `<div class="wp"><div class="pdc"><h3>${T(name)}</h3><p class="pin">${T(of)}</p><p class="pdl">What it does</p><p class="pdt">${T(does)}</p><p class="pdl">Why it matters</p><p class="pdt">${T(so)}</p>${map}</div><div class="mn">${main}</div></div>`;
  };

  let body = '';
  let cls = s.tone && s.tone !== 'paper' ? s.tone : '';
  if (s.layout === 'cover') {
    cls = 'dark cover';
    body = `<p class="brand">Connect</p>\n<div class="cbody"><p class="ebt">${T(s.eyebrow ?? '')}</p><h1 class="cti">${T(s.title)}</h1><p class="clead">${T(s.lead ?? '')}</p><div class="pills">${pills.join('')}</div></div>`;
  } else if (s.layout === 'cards') {
    const cards = (s.cards ?? []).map((c) => `<div class="cd"><p class="cn">${T(c.n)}</p><h3>${T(c.h)}</h3>${c.items.map((i) => `<div class="ci"><p class="cl">${T(i.l)}</p><p class="ct">${T(i.t)}</p></div>`).join('')}</div>`);
    body = `${head}\n<div class="cards">${cards.join('')}</div>\n${foot}`;
  } else if (s.layout === 'picture') {
    cls += ' pg';
    const pics = s.pictures ?? [];
    const side = s.facts_at === 'side' && !!s.facts?.length;
    const under = !side && !!s.facts?.length;
    const n = Math.max(1, pics.length);
    const full = s.product ? 1136 : 1664;
    const boxW = side ? (s.product ? 640 : 1130) : s.stack ? full : (full - 40 * (n - 1)) / n;
    const room = under ? (s.product ? 540 : 580) : 780;
    const boxH = (s.stack ? (room - 28 * (n - 1)) / n : room) - (pics.some((p) => p.caption) ? 50 : 0);
    const imgs = pics.map((p) => {
      const file = pic(p);
      const [w, h] = fit(file, boxW, boxH);
      return `<div class="pc"><img class="shot" src="${esc(file.src)}" alt="${esc(P(p.alt))}" width="${w}" height="${h}" style="width:${w}px; height:${h}px;">${p.caption ? `<p class="cap">${T(p.caption)}</p>` : ''}</div>`;
    });
    body = `${head}\n${withProduct(`<div class="${side ? 'sd' : s.stack ? 'fs stack' : 'fs'}">${imgs.join('')}${side ? `<div class="fc">${facts(s.facts!)}</div>` : ''}</div>${under ? `\n<div class="k3">${facts(s.facts!)}</div>` : ''}`)}\n${foot}`;
  } else if (s.layout === 'blocks') {
    const blocks = (s.blocks ?? []).map((b) => {
      let inner = chip(b.chip) + (b.h ? `<h3>${T(b.h)}</h3>` : '');
      if (b.text) inner += `<p class="tx">${T(b.text)}</p>`;
      if (b.list) inner += `<ul class="ul2">${b.list.map((l) => `<li>${T(l)}</li>`).join('')}</ul>`;
      if (b.stats) inner += `<div class="stats">${b.stats.map((x) => `<div class="st"><p class="sn">${T(x.n)}</p><p class="sl">${T(x.p)}</p></div>`).join('')}</div>`;
      if (b.bars) {
        const { rows, key, max } = b.bars;
        const lw = b.bars.label_width ?? 420;
        const width = (t: string) => {
          const v = parseFloat(P(t).replace(/,/g, ''));
          if (!Number.isFinite(v)) throw new Error(`${s.id}: bar value "${t}" is not a number`);
          return Math.max(0.3, Math.min(100, (100 * v) / (max ?? 100)));
        };
        if (key) inner += `<div class="ks"><div class="kd k1"></div><p>${T(key[0])}</p><div class="kd k2"></div><p>${T(key[1])}</p></div>`;
        const label = rows.map((r) => `${P(r.label)}: ${key ? `${key[0]} ` : ''}${P(r.a)}${r.b !== undefined ? `, ${key ? `${key[1]} ` : ''}${P(r.b)}` : ''}`).join('; ');
        inner += `<div class="bars" role="img" aria-label="${esc(label)}">${rows.map((r) => `<div class="br"><p class="bk" style="width:${lw}px;">${T(r.label)}</p><div class="bt"><div class="b1" style="width:${width(r.a).toFixed(1)}%;"></div>${r.b !== undefined ? `<div class="b2" style="width:${width(r.b).toFixed(1)}%;"></div>` : ''}</div><p class="bv">${T(r.a)}</p>${r.b !== undefined ? `<p class="bv mut">${T(r.b)}</p>` : ''}${r.note ? `<p class="bn">${T(r.note)}</p>` : ''}</div>`).join('')}</div>`;
      }
      if (b.table) {
        const { cols, head: th, rows, right = [] } = b.table;
        const cell = (c: Cell, i: number) => typeof c === 'string'
          ? `<p${right.includes(i) ? ' class="n"' : ''}>${T(c)}</p>`
          : `<div${right.includes(i) ? ' class="nr"' : ''}><p class="oc ${c.tone ?? 'mute'}">${T(c.t)}</p></div>`;
        const row = (cells: Cell[], h = '') => `<div class="tr${h}" style="grid-template-columns:${esc(cols)};">${cells.map(cell).join('')}</div>`;
        for (const r of rows) if (r.length !== th.length) throw new Error(`${s.id}: a table row has ${r.length} cells for ${th.length} columns`);
        inner += `<div class="tb">${row(th, ' th')}${rows.map((r) => row(r)).join('')}</div>`;
        if (!b.h && !b.chip && !b.list && !b.text) return `<div class="pn bare" style="flex:${b.width ?? 1} 1 0;">${inner}</div>`;
      }
      return `<div class="pn" style="flex:${b.width ?? 1} 1 0;">${inner}</div>`;
    });
    if (s.product || s.stage) cls += ' pg';
    body = `${head}\n${withProduct(`<div class="two${s.stack ? ' stack' : ''}">${blocks.join('')}</div>${s.note ? `\n<p class="nl">${T(s.note)}</p>` : ''}`)}\n${foot}`;
  } else if (s.layout === 'links') {
    const rows = (s.groups ?? []).map((g) => `<div class="lg"><div class="lt"><h3>${T(g.h)}</h3><p>${T(g.p)}</p></div><div class="pr">${linkPills(g.links).join('')}</div></div>`);
    body = `${head}\n<div class="legs">${rows.join('')}</div>${source ? `\n<div class="ft"><p class="src">${T(source)}</p></div>` : ''}`;
  } else {
    throw new Error(`${s.id}: no layout ${String(s.layout)}`);
  }
  const from = s.steps?.length ? ` data-steps="${esc(s.steps.join(' '))}"` : '';
  return `<section id="${esc(s.id)}" class="${['sl', cls.trim()].filter(Boolean).join(' ')}"${from}>\n${body}\n<aside>${esc(P(s.notes))}</aside>\n</section>\n`;
}

/** The words a reader should find behind each link of these slides: a step's label for a link to that
 *  step, `expect` for the rest. */
export function linkExpects(plan: DeckPlan, slides: SlidePlan[], steps: Map<string, Step>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const s of slides) {
    const mine = (s.steps ?? []).flatMap((d) => steps.get(d) ?? []);
    for (const st of mine) if (st.frame.label) out[stepUrl(plan, st)] = String(st.frame.label);
    for (const l of [...(s.links ?? []), ...(s.groups ?? []).flatMap((g) => g.links)]) {
      const url = l.run ? mine[0] && runUrl(mine[0]) : l.url && fill(l.url, s, steps);
      if (url && l.expect) out[url] = fill(l.expect, s, steps);
    }
  }
  return out;
}

/** A second deck names the slides it takes from the first (`use: <id>`) and gives only what differs,
 *  so a figure or a sentence corrected there is corrected in both. */
export function borrowSlides(plan: DeckPlan, first?: DeckPlan): DeckPlan {
  const slides = (plan.slides as (SlidePlan & { use?: string })[]).map((s) => {
    if (!s.use) return s;
    const { use, ...over } = s;
    const from = first?.slides.find((x) => x.id === use);
    if (!from || first === undefined || 'use' in from) throw new Error(`use: ${use} is not a slide of deck/deck.yaml`);
    // Kept by hand there means that deck's file, which this one does not have.
    const { by_hand: _, ...rest } = from;
    return { ...rest, ...over };
  });
  return { ...plan, viewer: plan.viewer ?? first?.viewer, journey: plan.journey ?? first?.journey, slides };
}

/** What the deck's audience will look for and not find. For its author to weigh: it stops nothing. */
export function audienceGaps(plan: DeckPlan): string[] {
  const who = [plan.audience ?? []].flat();
  if (!who.length) return [`no audience named: set \`audience\` to ${Object.keys(AUDIENCES).join(', ')}, or more than one`];
  const at = (a: Answer) => plan.slides.findIndex((s) => s.answers?.includes(a));
  const out = who.flatMap((w) => AUDIENCES[w].filter((a) => at(a) < 0).map((a) => `${w}: no slide says ${MEANS[a]} (answers: ${a})`));
  if (at('what') > 2) out.push(`what was simulated comes on slide ${at('what') + 1}: put it in the first three`);
  if (at('why') >= 0 && at('why') < at('what')) out.push('why it matters comes before what was simulated: explain first');
  return [...new Set(out)];
}

export function checkPlan(plan: DeckPlan): { violations: string[] } {
  const violations: string[] = [];
  // An unquoted comma inside `{ … }` cuts the text in two and leaves the rest as a key with no value.
  const cut = (v: unknown): string[] => (v && typeof v === 'object'
    ? Object.entries(v).flatMap(([k, x]) => (x === null ? [k] : cut(x))) : []);
  cut(plan).forEach((k) => violations.push(`"${k}" has no value: put quotes round text that holds a comma`));
  const ids = plan.slides.map((s) => s.id);
  ids.filter((x, i) => ids.indexOf(x) !== i).forEach((x) => violations.push(`two slides are called ${x}`));
  ids.filter((x) => !/^[a-z][a-z0-9-]*$/.test(x)).forEach((x) => violations.push(`${x}: a slide id is lower case, digits and hyphens`));
  for (const [k, sec] of Object.entries(plan.sections)) if (!ids.includes(sec.start)) violations.push(`section ${k} starts at ${sec.start}, which is not a slide`);
  for (const w of [plan.audience ?? []].flat()) if (!AUDIENCES[w]) violations.push(`audience ${w}: use ${Object.keys(AUDIENCES).join(', ')}`);
  for (const s of plan.slides) {
    for (const a of s.answers ?? []) if (!MEANS[a]) violations.push(`${s.id}: answers ${a}: use ${Object.keys(MEANS).join(', ')}`);
    if (s.outside && !(s.outside.source && s.outside.checked)) violations.push(`${s.id}: \`outside\` needs its source and the day it was checked`);
    if (!s.notes) violations.push(`${s.id}: no speaker notes`);
    if (s.stage && !plan.journey?.includes(s.stage)) violations.push(`${s.id}: ${s.stage} is not one of the journey's stages`);
    if (s.layout === 'picture' && !(s.product && s.stage)) violations.push(`${s.id}: shows a screen without its \`product\` (the feature, what it does, why that matters) and its \`stage\``);
    if (s.product && !(s.product.name && s.product.in && s.product.does && s.product.so)) violations.push(`${s.id}: \`product\` needs name, in, does and so`);
    if (!s.steps?.length && !s.outside && !['cover', 'links'].includes(s.layout)) violations.push(`${s.id}: names no step, so nothing would say when it goes out of date`);
  }
  return { violations };
}

// ---------------------------------------------------------------- deck.json

/** A person may have added, moved or retitled slides in the app. Keep their order and their
 *  slides; put ours that are new after the slide the plan has before them, and drop only the
 *  ones the plan itself dropped since the last publish. */
export function mergeOrder(planned: string[], published: string[], live: string[]): string[] {
  const dropped = new Set(published.filter((x) => !planned.includes(x)));
  const base = JSON.stringify(live) === JSON.stringify(published) ? null : live.filter((x) => !dropped.has(x));
  if (!base) return [...planned];
  const out = [...base];
  planned.forEach((id, i) => {
    // One the person deleted (published, not live) stays deleted.
    if (out.includes(id) || published.includes(id)) return;
    const before = planned.slice(0, i).reverse().find((x) => out.includes(x));
    out.splice(before ? out.indexOf(before) + 1 : 0, 0, id);
  });
  return out;
}

export function deckJson(plan: DeckPlan, lock: DeckLock, live?: Record<string, unknown>): Record<string, unknown> {
  const base = live ?? {};
  const liveOrder = (live?.order as string[] | undefined) ?? lock.order;
  const order = mergeOrder(plan.slides.map((s) => s.id), lock.order, liveOrder);
  const sections = Object.fromEntries(Object.entries(plan.sections).filter(([, s]) => order.includes(s.start)));
  return {
    v: 5,
    createdOnFiles: { v: 1, at: lock.created_at },
    lists: 'css',
    format: { v: 1, shared: ['project/deck.css'] },
    faces: { 'work-sans': { family: 'Work Sans', href: 'https://fonts.googleapis.com/css2?family=Work+Sans:wght@200;300;400;500;600&display=swap' } },
    designSystems: [],
    ...base,
    title: plan.title,
    cover: order[0],
    order,
    sections: { ...((base.sections as object | undefined) ?? {}), ...sections },
  };
}

// ---------------------------------------------------------------- which side moved

export type SlideState =
  | 'new' // not published yet
  | 'current'
  | 'simulation' // its steps changed, so the slide did: publish it
  | 'plan' // the plan's words or layout changed: publish it
  | 'wording' // the step's story changed but the slide did not: read the slide's sentences again
  | 'edited' // a person changed it in the deck
  | 'conflict'; // edited in the deck AND changed here

export interface SlideStatus {
  id: string;
  state: SlideState;
  steps_changed: string[];
  figures_changed: { figure: string; was: string | null; now: string }[];
  edit?: { removed: string[]; added: string[] };
}

const planDigest = ({ by_hand: _, answers: __, ...s }: SlidePlan) => sha256(JSON.stringify(s)).slice(0, 16);

/** Every figure the slide takes from the simulation, as `{{…}}` in its plan, with its value now. */
export function slideFigures(s: SlidePlan, steps: Map<string, Step>): Record<string, string> {
  const exprs = [...JSON.stringify(s).matchAll(/\{\{(.+?)\}\}/g)].map((m) => m[1].trim());
  return Object.fromEntries(exprs.map((e) => [e, evalToken(e, s, steps)]));
}

export function lockSlide(s: SlidePlan, html: string, steps: Map<string, Step>): LockSlide {
  return {
    html: sha256(html),
    plan: planDigest(s),
    steps: Object.fromEntries((s.steps ?? []).map((d) => [d, stepDigest(steps.get(d)!)])),
    figures: slideFigures(s, steps),
  };
}

/** A slide's words, one line for each block of text. For a report a person reads, never for a page. */
const lines = (html: string) => html.split(/(<[^>]*>)/)
  .map((part, i) => (i % 2 === 0 ? part : /^<(\/(p|h1|h2|h3|li|div|aside)|br)\b/.test(part) ? '\n' : '')).join('')
  .replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
  .split('\n').map((l) => l.trim()).filter(Boolean);

/** The words a person took out and put in, so the change can be carried back. */
export function wordsChanged(before: string, after: string): { removed: string[]; added: string[] } {
  const a = lines(before);
  const b = lines(after);
  return { removed: a.filter((l) => !b.includes(l)), added: b.filter((l) => !a.includes(l)) };
}

export function slideStatus(
  s: SlidePlan, html: string, steps: Map<string, Step>, lock: DeckLock,
  live?: { html: string; published?: string },
): SlideStatus {
  const was = lock.slides[s.id];
  if (!was) return { id: s.id, state: 'new', steps_changed: [], figures_changed: [] };
  const steps_changed = (s.steps ?? []).filter((d) => was.steps[d] !== (steps.has(d) ? stepDigest(steps.get(d)!) : ''));
  const samePlan = planDigest(s) === was.plan;
  // A figure the plan has only just started to use did not move in the simulation.
  const figures_changed = Object.entries(slideFigures(s, steps))
    .filter(([figure, now]) => was.figures[figure] !== now && (samePlan || figure in was.figures))
    .map(([figure, now]) => ({ figure, was: was.figures[figure] ?? null, now }));
  const moved = steps_changed.length > 0 || figures_changed.length > 0;
  const base = { id: s.id, steps_changed, figures_changed };
  const changed = sha256(html) !== was.html;
  if (live && sha256(live.html) !== was.html) {
    // A slide kept by hand has no build to differ, so what moved under it is the conflict.
    return { ...base, state: changed || moved ? 'conflict' : 'edited', edit: wordsChanged(live.published ?? '', live.html) };
  }
  // Same plan, new file: a figure or a recaptured picture moved, so the simulation did.
  if (changed) return { ...base, state: moved || samePlan ? 'simulation' : 'plan' };
  return { ...base, state: moved ? 'wording' : 'current' };
}
