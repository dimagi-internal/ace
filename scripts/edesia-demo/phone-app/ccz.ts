/**
 * Turn a CommCare app (.ccz) into the data the phone page (phone.jsx) runs:
 * menus, case lists, end-of-form navigation, and every form's model, logic and text.
 * Nothing is rewritten or left out: the page shows the app's own words and rules.
 */
import { DOMParser } from '@xmldom/xmldom';
import { unzipSync, strFromU8 } from 'fflate';

type El = any;
const kids = (el: El): El[] => (el ? Array.from(el.childNodes as any[]).filter((n: any) => n.nodeType === 1) : []);
const local = (el: El): string => el.localName ?? String(el.nodeName).split(':').pop();
const named = (el: El, name: string): El[] => kids(el).filter((k) => local(k) === name);
const first = (el: El, name: string): El | undefined => named(el, name)[0];
const deep = (el: El, name: string): El[] => kids(el).flatMap((k) => [...(local(k) === name ? [k] : []), ...deep(k, name)]);
const attr = (el: El, name: string): string | null => (el && el.hasAttribute(name) ? el.getAttribute(name) : null);
const parse = (xml: string): El => new DOMParser().parseFromString(xml, 'text/xml').documentElement;
/** `/data/orx:meta` and `/data/meta` name the same node: prefixes are dropped everywhere. */
const base = (p: string | null): string | null => (p ? p.split('/').pop() || null : null);

export interface PhoneNode { n: string; a?: Record<string, string>; v?: string; c?: PhoneNode[] }
export interface PhoneText { text?: string; image?: string }
export interface PhoneControl {
  k: string; ref: string | null; app: string | null; label: PhoneText | null; hint?: PhoneText | null;
  choices?: Array<{ v: string; label: PhoneText }>; itemset?: { nodeset: string; value: string; label: string };
  count?: string | null; c?: PhoneControl[];
}
export interface PhoneForm {
  xmlns: string; title: string; model: PhoneNode; others: Record<string, string>;
  binds: Record<string, Record<string, string>>; setvalues: Array<{ ev: string; ref: string; value: string }>;
  repeats: Array<{ ref: string; count: string | null }>; body: PhoneControl[];
}

export function parseForm(xml: string): PhoneForm {
  const html = parse(xml);
  const head = first(html, 'head'), body = first(html, 'body'), model = first(head, 'model');
  const instances = named(model, 'instance');
  const dataEl = kids(instances[0])[0];

  const toNode = (el: El): PhoneNode => {
    const out: PhoneNode = { n: local(el) };
    for (const a of Array.from(el.attributes as any[])) {
      if (/^xmlns/.test(a.name) || a.name === 'jr:template') continue;
      (out.a ??= {})[a.localName ?? a.name] = a.value;
    }
    const c = kids(el);
    if (c.length) out.c = c.map(toNode);
    else if (el.textContent) out.v = el.textContent;
    return out;
  };

  const translations = named(first(model, 'itext'), 'translation');
  const tr = translations.find((t) => attr(t, 'default') !== null) ?? translations[0];
  /** Text with its live values kept as \u0001expression\u0002, for the page to work out. */
  const flat = (el: El): string => Array.from(el.childNodes as any[]).map((n: any) => (n.nodeType === 1 ? (local(n) === 'output' ? `\u0001${n.getAttribute('value') || n.getAttribute('ref')}\u0002` : flat(n)) : n.nodeValue ?? '')).join('');
  const itext: Record<string, PhoneText> = {};
  for (const t of named(tr, 'text')) {
    const v: Record<string, string> = {};
    for (const val of named(t, 'value')) v[attr(val, 'form') ?? ''] = flat(val).trim();
    itext[attr(t, 'id')!] = { ...(v.markdown || v[''] ? { text: v.markdown || v[''] } : {}), ...(v.image ? { image: base(v.image)! } : {}) };
  }
  const idOf = (ref: string | null) => ref?.match(/^jr:itext\('(.*)'\)$/)?.[1];
  const textOf = (el?: El): PhoneText | null => {
    if (!el) return null;
    const id = idOf(attr(el, 'ref'));
    if (id) return itext[id] ?? null;
    const t = flat(el).trim();
    return t ? { text: t } : null;
  };

  const binds: PhoneForm['binds'] = {};
  for (const b of named(model, 'bind')) {
    const o = (binds[attr(b, 'nodeset')!] ??= {});
    for (const k of ['type', 'calculate', 'relevant', 'constraint', 'required']) { const v = attr(b, k); if (v) o[k] = v; }
    const msg = attr(b, 'jr:constraintMsg');
    if (msg) { const id = idOf(msg); o.cmsg = (id ? itext[id]?.text : msg) ?? ''; if (!o.cmsg) delete o.cmsg; }
  }
  const others: Record<string, string> = {};
  for (const i of instances.slice(1)) others[attr(i, 'id')!] = attr(i, 'src')!;

  const repeats: PhoneForm['repeats'] = [];
  const control = (el: El): PhoneControl[] => {
    const k = local(el);
    if (['label', 'hint', 'help', 'alert', 'item', 'itemset', 'setvalue'].includes(k)) return [];
    const ref = attr(el, 'ref') ?? attr(el, 'nodeset') ?? null;
    const app = attr(el, 'appearance');
    const label = textOf(first(el, 'label'));
    if (k === 'group' || k === 'repeat') {
      const c = kids(el).flatMap(control);
      if (k === 'repeat') { const count = attr(el, 'jr:count'); repeats.push({ ref: ref!, count }); return [{ k, ref, app, label, count, c }]; }
      // <group><repeat/></group> is how CommCare writes a repeat: the outer group says nothing of its own
      if (!ref && !app && !label) return c;
      return [{ k, ref, app, label, c }];
    }
    const out: PhoneControl = { k, ref, app, label, hint: textOf(first(el, 'hint')) };
    const items = named(el, 'item');
    if (items.length) out.choices = items.map((i) => ({ v: first(i, 'value').textContent, label: textOf(first(i, 'label')) ?? {} }));
    const set = first(el, 'itemset');
    if (set) out.itemset = { nodeset: attr(set, 'nodeset')!, value: attr(first(set, 'value'), 'ref')!, label: attr(first(set, 'label'), 'ref')! };
    // a repeated alert is the control's own error text when the bind has none
    const alert = textOf(first(el, 'alert'));
    if (alert?.text && ref) { const b = (binds[ref] ??= {}); if (!b.cmsg) b.cmsg = alert.text; }
    return [out];
  };
  const bodyOut = kids(body).flatMap(control);
  return {
    xmlns: dataEl.namespaceURI, title: first(head, 'title')?.textContent ?? '', model: toNode(dataEl), others, binds,
    setvalues: named(model, 'setvalue').map((s) => ({ ev: attr(s, 'event')!, ref: attr(s, 'ref')!, value: attr(s, 'value') ?? '' })),
    repeats, body: bodyOut,
  };
}

export function parseStrings(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split('\n')) { const i = line.indexOf('='); if (i > 0) out[line.slice(0, i)] = line.slice(i + 1).replace(/\\#/g, '#').replace(/\\n/g, '\n').trim(); }
  return out;
}

export function parseSuite(xml: string, strings: Record<string, string>) {
  const root = parse(xml);
  const str = (id: string | null) => (id ? strings[id] ?? '' : '');
  /** The words and picture of a <text>/<display> block. */
  const words = (el?: El): { name: string; icon: string | null } => {
    const texts = el ? [...named(el, 'text'), ...named(first(el, 'display'), 'text')] : [];
    const get = (img: boolean) => { const t = texts.find((x) => (attr(x, 'form') === 'image') === img); return t ? str(attr(first(t, 'locale'), 'id')) : ''; };
    return { name: get(false), icon: base(get(true)) };
  };
  /** An <xpath> with its $variables written in. */
  const xpathOf = (x: El): string => named(x, 'variable').reduce((s, v) => {
    const inner = first(v, 'xpath') ? xpathOf(first(v, 'xpath')) : `'${str(attr(first(v, 'locale'), 'id')).replace(/'/g, '’')}'`;
    return s.split(`$${attr(v, 'name')}`).join(`(${inner})`);
  }, attr(x, 'function') ?? '');
  const exprOf = (el?: El) => { const x = first(first(el, 'text'), 'xpath'); return x ? xpathOf(x) : ''; };
  const steps = (el: El) => kids(el).map((s) => (local(s) === 'command' ? { command: attr(s, 'value')! } : { datum: attr(s, 'id')!, value: attr(s, 'value')! }));

  const menus = named(root, 'menu').map((m) => ({
    id: attr(m, 'id')!, root: attr(m, 'root'), ...words(m), relevant: attr(m, 'relevant'),
    cmds: named(m, 'command').map((c) => ({ id: attr(c, 'id')!, relevant: attr(c, 'relevant') })),
  }));
  const entries = Object.fromEntries(named(root, 'entry').map((e) => {
    const cmd = first(e, 'command'), stack = first(e, 'stack');
    return [attr(cmd, 'id')!, {
      form: first(e, 'form')?.textContent ?? null, ...words(cmd),
      datums: named(first(e, 'session'), 'datum').map((d) => ({ id: attr(d, 'id')!, nodeset: attr(d, 'nodeset') ?? '', detail: attr(d, 'detail-select'), confirm: attr(d, 'detail-confirm'), function: attr(d, 'function') })),
      stack: stack ? named(stack, 'create').map((c) => ({ if: attr(c, 'if'), steps: steps(c) })) : null,
    }];
  }));
  const field = (f: El) => {
    const tpl = first(f, 'template'), sort = first(f, 'sort');
    return {
      header: words(first(f, 'header')).name, expr: exprOf(tpl), form: attr(tpl, 'form'), hidden: attr(tpl, 'width') === '0',
      ...(sort ? { sort: { expr: exprOf(sort), type: attr(sort, 'type'), order: Number(attr(sort, 'order') ?? 0), dir: attr(sort, 'direction'), blanks: attr(sort, 'blanks') } } : {}),
    };
  };
  const details = Object.fromEntries(named(root, 'detail').map((d) => {
    const act = first(d, 'action');
    const push = act ? deep(act, 'push')[0] : undefined;
    return [attr(d, 'id')!, {
      cols: named(d, 'field').map(field),
      tabs: named(d, 'detail').map((t) => ({ title: words(first(t, 'title')).name, cols: named(t, 'field').map(field) })),
      action: push ? { label: words(act).name, relevant: attr(act, 'relevant'), steps: steps(push) } : null,
    }];
  }));
  return { app: strings['app.display.name'] ?? strings['homescreen.title'] ?? '', menus, entries, details };
}

/** A whole app: {suite, forms, images} from the .ccz bytes. `images` holds the media the .ccz carries, by file name. */
export function parseCcz(bytes: Uint8Array) {
  const files = unzipSync(bytes);
  const text = (n: string) => strFromU8(files[n]);
  const strings = { ...parseStrings(text('default/app_strings.txt')), ...(files['en/app_strings.txt'] ? parseStrings(text('en/app_strings.txt')) : {}) };
  const suite = parseSuite(text('suite.xml'), strings);
  const forms = Object.fromEntries(Object.keys(files).filter((n) => /^modules-\d+\/forms-\d+\.xml$/.test(n)).sort().map((n) => [n, parseForm(text(n))]));
  const images = Object.fromEntries(Object.keys(files).filter((n) => /\.(png|jpe?g)$/i.test(n)).map((n) => [n.split('/').pop()!, files[n]]));
  /** Media named in the app but not inside this .ccz, with where HQ serves it. */
  const remote = files['media_suite.xml']
    ? Object.fromEntries([...text('media_suite.xml').matchAll(/authority="remote">([^<]+)</g)].map((m) => [m[1].split('/').pop()!, m[1]]).filter(([n]) => /\.(png|jpe?g)$/i.test(n) && !images[n]))
    : {};
  return { suite, forms, images, remote };
}

/** Every picture the app's menus and questions name. */
export function imagesUsed(app: Pick<ReturnType<typeof parseCcz>, 'suite' | 'forms'>): string[] {
  const out = new Set<string>();
  JSON.stringify([app.suite, app.forms], (k, v) => { if ((k === 'icon' || k === 'image') && typeof v === 'string' && v) out.add(v); return v; });
  return [...out];
}
