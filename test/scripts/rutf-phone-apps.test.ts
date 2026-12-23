/** The RUTF apps on a phone (scripts/edesia-demo/rutf-phone-apps.ts): photo matching, the page template and its engine. */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { DEMO_HOTLINE, PAGES, assemble, photoKey, withDemoHotline, withoutSwitchedOff } from '../../scripts/edesia-demo/rutf-phone-apps.js';
import { DELIVER_SEED, LEARN_SEED, ZAINAB_KG } from '../../scripts/edesia-demo/phone-app/rutf-seed.js';

const DIR = 'scripts/edesia-demo';
const phone = readFileSync(`${DIR}/phone-app/phone.jsx`, 'utf8');
const engine = () => { const i = phone.indexOf('var CCX = '); return new Function(`${phone.slice(i, phone.indexOf('})();', i) + 5)};return CCX;`)(); };

describe('photos carry the number they show', () => {
  it('reads it from the file name', () => {
    expect(photoKey('rutf_full_01_count14.jpg')).toBe('full-14');
    expect(photoKey('rutf_scale_8.00kg.jpg')).toBe('scale-8.00');
    expect(photoKey('rutf_muac_12.7cm.jpg')).toBe('muac-12.7');
  });
  it('corrects the names that differ from the picture, and drops the unreadable ones', () => {
    expect(photoKey('rutf_empty_06_count12.jpg')).toBe('empty-13');
    expect(photoKey('rutf_muac_12.4cm.jpg')).toBe('muac-12.3');
    expect(photoKey('rutf_empty_05_count14.jpg')).toBeNull();
    expect(photoKey('something-else.jpg')).toBeNull();
  });
});

describe('the page', () => {
  it('is filled with the app, and the forms survive the packing', () => {
    const page = assemble(phone, { title: 'T' }, { f: { a: 'é' } });
    expect(page).toContain('var DATA = {"title":"T"}');
    expect(JSON.parse(gunzipSync(Buffer.from(page.match(/var FORMS_GZ = '([^']+)'/)![1], 'base64')).toString())).toEqual({ f: { a: 'é' } });
  });
  it('refuses a template with no place for the app', () => expect(() => assemble('nothing', {}, {})).toThrow(/not found/));
  it('leaves out only the forms the app has switched off', () => {
    const app = { suite: { menus: [{ id: 'm', cmds: [{ id: 'a' }, { id: 'b', relevant: '1=2' }, { id: 'c', relevant: '1=2 or x' }] }], entries: { a: { form: 'A' }, b: { form: 'B' }, c: { form: 'C' } } }, forms: { 1: { xmlns: 'A' }, 2: { xmlns: 'B' }, 3: { xmlns: 'C' } } };
    const out = withoutSwitchedOff(app);
    expect(Object.keys(out.suite.entries)).toEqual(['a', 'c']);
    expect(Object.keys(out.forms)).toEqual(['1', '3']);
  });
  it('shows a made-up hotline, never the real one', () => {
    const forms = { f: { label: { text: 'Hotline\n📞 **08012345678**' }, xmlns: 'http://x/A080123456789', n: 14 } };
    expect(withDemoHotline(forms)).toEqual({ f: { ...forms.f, label: { text: `Hotline\n📞 **${DEMO_HOTLINE}**` } } });
  });
  it('evaluates the app’s own rules', () => {
    const E = engine();
    expect(E.evalBool('1 + 1 = 2 and not(3 < 2)', null, {})).toBe(true);
    expect(E.evalStr("if(12.3 >= 12.5, 'recovered', 'enrolled')", null, {})).toBe('enrolled');
  });
});

describe('the made-up families', () => {
  it('Zainab gains enough by 8.0 kg not to be referred (105 g per kg over three visits)', () => {
    expect(((8 - ZAINAB_KG[1]) * 1000) / ZAINAB_KG[1]).toBeGreaterThanOrEqual(105);
  });
  it('every child belongs to a household on the phone', () => {
    const ids = new Set(DELIVER_SEED.cases.map((c) => c.id));
    for (const c of DELIVER_SEED.cases) if ('parent' in c) expect(ids.has((c as any).parent)).toBe(true);
  });
  it('Learn opens with every module available', () => expect(LEARN_SEED.cases[0].props).toMatchObject({ module_1_done: 'yes', module_6_done: 'yes' }));
});

it('the demo page links both phones', () => {
  const launcher = readFileSync(`${DIR}/demo-launcher.jsx`, 'utf8');
  for (const p of Object.values(PAGES)) expect(launcher).toContain(`RUTF_APP + '${p.slug}/'`);
});

it('no real photo or built page is committed', () => {
  const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard', `${DIR}/phone-app`], { encoding: 'utf8' }).trim().split('\n').map((f) => f.split('/').pop()).sort();
  expect(files).toEqual(['ccz.ts', 'commcare-logo.png', 'phone.jsx', 'rutf-seed.ts']);
});
