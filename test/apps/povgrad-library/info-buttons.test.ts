// The builder's info buttons (library 2.8.0): every setting, component, way of running and Program
// Settings field explains itself, from the library's own words only, with internal keys under Reference.
// The render check bundles the real builder.jsx (esbuild, Preact vendored) and walks the vnode tree a
// setting renders, so a setting without its (i) fails here, not in a demo.
import { describe, it, expect, beforeAll } from 'vitest';
import { buildSync } from 'esbuild';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadGenerator, loadLib, type Rec } from '../../../scripts/povgrad/lib.js';
import { CHOICE_EXPLAIN } from '../../../scripts/povgrad/choice-explain.js';
// @ts-expect-error plain JS module
import * as L from '../../../apps/povgrad-library/web/src/logic.js';
import { repoPath } from '../../helpers/repo';

const G = loadGenerator();
const records = loadLib();
const lib = G.pgLibrary(records) as any;
const choices = records.choices as any[];
const WEB = repoPath('apps/povgrad-library/web');

const textOf = (info: any) => [info.title, ...info.lines].join(' ').trim();

describe('info text comes from the library', () => {
  it('every setting has a title, its plain explanation first, and the allowed values in the quiet line', () => {
    expect(choices.length).toBeGreaterThan(50);
    for (const c of choices) {
      const info = L.choiceInfo(c, lib.byKey.variants[c.variant]);
      expect(info.title, c.key).toBe(c.label);
      expect(info.lines.length, c.key).toBeGreaterThan(0);
      for (const l of info.lines) expect(String(l).trim().length, c.key).toBeGreaterThan(0);
      expect(info.lines[0], c.key).toContain(String(c.explain).trim().replace(/\.$/, ''));
      if (String(c.help || '').trim()) expect(info.quiet, c.key).toContain(String(c.help).trim().replace(/\.$/, ''));
      expect(info.quiet, c.key).toMatch(/Default: |If you leave it unset, the design doc marks it "To decide"/);
      if (c.unit) expect(info.quiet).toContain(c.unit);
      // internal keys only under Reference
      expect([...info.lines, info.quiet].join(' ')).not.toContain(c.key);
      expect(info.reference.find((r: string[]) => r[0] === 'Key')[1]).toBe(c.key);
      expect(info.reference.find((r: string[]) => r[0] === 'Explained from')[1]).toBe(c.explain_source);
    }
  });

  it('a setting with no explanation or help text gets one generated line from its kind and options', () => {
    const c = { ...choices.find((x) => x.kind === 'single_select' && x.options.length >= 2), help: '', explain: '' };
    const info = L.choiceInfo(c);
    expect(info.lines[0]).toBe('Pick one: ' + L.listWords(c.options.map((o: any) => o.label)) + '.');
    expect(L.choiceKindLine({ kind: 'number', range: true })).toMatch(/range/);
    expect(L.listWords(['A', 'B', 'C'])).toBe('A, B or C');
  });

  it('every component and every way of running explains itself', () => {
    for (const c of lib.components) {
      const info = L.componentInfo(c);
      expect(textOf(info).length, c.key).toBeGreaterThan(c.name.length);
      if (c.purpose) expect(info.lines[0]).toContain(c.purpose.replace(/\.$/, ''));
      for (const k of c.variants) {
        const v = lib.byKey.variants[k];
        const vi = L.variantInfo(v);
        expect(vi.lines.length, k).toBeGreaterThan(0);
        if (v.when_to_choose) expect(vi.lines.join(' ')).toContain(v.when_to_choose.replace(/\.$/, ''));
        expect(vi.lines.join(' ')).not.toContain(k);
      }
    }
  });

  it('the four Program Settings fields carry their help', () => {
    for (const k of ['coach', 'group', 'focus', 'curriculum']) expect(L.SETTINGS_INFO[k].lines.join(' ').length).toBeGreaterThan(40);
  });
});

// Every setting explains itself in plain words (choices.explain, from scripts/povgrad/choice-explain.ts):
// what it controls and why a designer would change it, never just its allowed values again.
const words = (s: string) => new Set(String(s).toLowerCase().match(/[a-z0-9₦%]+/g) || []);
describe('every setting has a plain-language explanation', () => {
  it('is non-empty, one or two sentences, with its source', () => {
    for (const c of choices) {
      const e = String(c.explain || '').trim();
      expect(e.length, c.key).toBeGreaterThan(40);
      expect(e.length, c.key).toBeLessThan(420);
      expect(String(c.explain_source || ''), c.key).toMatch(/^PDD v0\.[57] §3\.\d+/);
      const sentences = e.split(/(?<=[.!?])\s+(?=[A-Z])/).filter(Boolean);
      expect(sentences.length, c.key).toBeLessThanOrEqual(3);
    }
  });

  it('is never the allowed values (or the label) restated', () => {
    for (const c of choices) {
      const e = String(c.explain).trim();
      expect(e, c.key).not.toMatch(/^allowed values/i);
      expect(e.toLowerCase(), c.key).not.toBe(String(c.allowed_values).toLowerCase());
      expect(e.toLowerCase(), c.key).not.toBe(String(c.help).toLowerCase());
      // it says something beyond them: at least 8 words that are not in the allowed values, help or label
      const known = new Set([...words(c.allowed_values), ...words(c.help), ...words(c.label)]);
      const fresh = [...words(e)].filter((w) => !known.has(w));
      expect(fresh.length, c.key).toBeGreaterThanOrEqual(8);
    }
  });

  it('every setting is explained, and no explanation names a setting the library lacks', () => {
    const keys = new Set(choices.map((c) => c.key));
    for (const k of Object.keys(CHOICE_EXPLAIN)) expect(keys.has(k), k).toBe(true);
    expect(Object.keys(CHOICE_EXPLAIN).length).toBe(choices.length);
  });
});

describe('the builder renders an info button for every setting', () => {
  let B: any;
  beforeAll(async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pg-info-'));
    const entry = join(dir, 'entry.jsx');
    writeFileSync(entry, `export { ChoiceField } from ${JSON.stringify(join(WEB, 'src/screens/builder.jsx'))}\nexport { InfoButton } from ${JSON.stringify(join(WEB, 'src/ui.jsx'))}\n`);
    const vendor = join(WEB, 'vendor', 'preact');
    const out = join(dir, 'builder.mjs');
    buildSync({
      entryPoints: [entry], bundle: true, format: 'esm', outfile: out, logLevel: 'silent',
      jsxFactory: 'h', jsxFragment: 'Fragment', loader: { '.js': 'jsx', '.jsx': 'jsx' },
      alias: { 'preact/hooks': join(vendor, 'hooks.module.js'), preact: join(vendor, 'preact.module.js') },
    });
    B = await import(pathToFileURL(out).href);
  });

  const find = (node: any, type: any, acc: any[] = []): any[] => {
    if (!node || typeof node !== 'object') return acc;
    if (Array.isArray(node)) { node.forEach((n) => find(n, type, acc)); return acc; }
    if (node.type === type) acc.push(node);
    find(node.props && node.props.children, type, acc);
    return acc;
  };

  it('each setting, set or left on default, renders one (i) with non-empty text', () => {
    const ctx = { G };
    const program = { key: 'p', components: {} };
    for (const c of choices) {
      const variant = lib.byKey.variants[c.variant];
      for (const entry of [undefined, { value: null, text: 'as worded' }]) {
        const tree = B.ChoiceField({ ctx, program, choice: lib.byKey.choices[c.key], variant, entry, onValue: () => {} });
        const buttons = find(tree, B.InfoButton);
        expect(buttons.length, c.key).toBe(1);
        const info = buttons[0].props.info;
        expect(textOf(info).length, c.key).toBeGreaterThan(String(c.label).length);
      }
    }
  });
});
