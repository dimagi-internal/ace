// scripts/llo-directory-intake.ts end to end with the sheets, the directory writer and the cursor faked.
// Asked for 2026-12-24: carry the standing LLO intake form into the LLO Directory daily, keeping
// whatever the directory already says and filling only its blanks.
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { draftIntake, hqCityOf, locateIntakeColumns, matchListed } from '../../lib/llo-intake.js';
import { run, type Deps } from '../../scripts/llo-directory-intake.js';

const HEADER = [
  'Timestamp', 'Organization name', 'Short name or acronym (optional)', 'What year was your organization founded?',
  'Primary contact name and title', 'Primary contact email', 'Other contact email addresses (optional)',
  'Website or social media page (optional)', 'Office address', 'Headquarters city and country',
  'Which countries do you work in today? Choose all that apply', 'Where in each country do you work today?\n \nEnter one line',
  'What is the largest number of frontline workers (FLWs) your organization has managed', 'How many staff does your organization have?',
  "What are your organization's primary sectors?", 'Have you worked with Connect or CommCare before?', 'Annual budget last year in USD',
  'How do you currently pay your FLWs?', 'What do you typically pay a frontline worker per day',
];
const response = (name: string, over: Record<number, string> = {}) => {
  const r = ['12/23/2026 8:50:39', name, '', '2013', 'Ada Example, Director', 'ada@alpha.example', '', '', '1 Road, Kampala', 'Kampala, Uganda', 'Uganda', 'Uganda - Central', '1-24', '10-24', 'Education', 'No', 'Under $25k', 'Cash', '5'];
  for (const [i, v] of Object.entries(over)) r[Number(i)] = v;
  return r;
};
const draft = (row: string[], decision = {}) => draftIntake({ header: HEADER, row, sheetRow: 2, sheetUrl: 'u', today: '2026-12-24', approver: 'A Person', decision });

const ORG_HEAD = ['Organization Name', 'Website', 'Organization Notes', 'HQ City', 'HQ Basis', 'HQ Source'];
const CONTACT_HEAD = ['Contact Full Name', 'Organization Name', 'Email Address'];
let form: string[][];
let orgs: string[][];
let contacts: string[][];
let seen: Set<string>;
let calls: { cmd: string; files: any[] }[];
let applyOk: boolean;

const deps = (): Deps => ({
  today: () => '2026-12-24',
  sheetGet: (id, range) => (id !== 'DIR' ? [HEADER, ...form] : range.includes('Contacts') ? [CONTACT_HEAD, ...contacts] : [ORG_HEAD, ...orgs]),
  cursor: (verb, items) => {
    if (verb === 'since') return items.filter((i) => !seen.has(i.id));
    items.forEach((i) => seen.add(i.id));
  },
  directory: (args) => {
    if (args[0] === 'contract') return { directoryId: 'DIR', organizationsTab: 'Organizations', contactsTab: 'Contacts', orgNameHeader: 'Organization Name' };
    calls.push({ cmd: args.join(' ').replace(/\S*\//g, ''), files: args.filter((a) => a.endsWith('.json')).map((f) => JSON.parse(readFileSync(f, 'utf8'))) });
    if (args[0].startsWith('batch')) {
      const items = calls.at(-1)!.files[0];
      return { rows: items.map((i: any, k: number) => ({ organization: i.org['Organization Name'], organizations_row: 100 + k, contacts_row: 200 + k, ok: applyOk })) };
    }
    return { ok: applyOk, problems: [], writes: [{}], organizations: { cells: [{ header: 'Website', action: 'kept', current: 'old', proposed: 'new' }] }, contact: null };
  },
});
const go = (apply = true, decisions = {}) => run({ apply, approver: 'A Person', decisions, out: mkdtempSync(join(tmpdir(), 'intake-')) }, deps());

beforeEach(() => {
  form = [];
  orgs = [];
  contacts = [];
  seen = new Set();
  calls = [];
  applyOk = true;
});

describe('drafting a response', () => {
  it('refuses a sheet whose questions changed rather than writing blanks', () => {
    expect(() => locateIntakeColumns(HEADER.filter((h) => h !== 'Office address'))).toThrow(/"office"/);
  });
  it('uses the other email, and keeps the phone, when the email answer is a phone number', () => {
    const { contact } = draft(response('Alpha Trust', { 5: '+923332589005', 6: 'office@alpha.example' }));
    expect(contact['Email Address']).toBe('office@alpha.example');
    expect(contact['Phone Number']).toBe('+923332589005');
  });
  it('takes an HQ town only from an answer that names one', () => {
    expect(hqCityOf('Lahore, Pakistan', 'Pakistan')).toBe('Lahore, Pakistan');
    expect(hqCityOf('Ganta, Nimba County, Liberia', 'Liberia')).toBe('Ganta, Liberia');
    for (const vague of ['Nigeria', 'Kano State', 'Kaduna State, Nigeria']) expect(hqCityOf(vague, 'Nigeria')).toBe('');
  });
  it('joins on the submission date, not the day it is written', () => {
    expect(draft(response('Alpha Trust')).dates['Joined Connect Network']).toBe('2026-12-23');
  });
});

describe('matching a listed organisation', () => {
  const listed = (name: string, emails: string[] = [], website = '') => [{ row: 9, name, emails, website }];
  const d = draft(response('Heaven Welfare Organization', { 5: 'h@alpha.example', 7: 'heaven.example' }));
  it('accepts the same name, or a longer name with the same email', () => {
    expect(matchListed(d, listed('HEAVEN WELFARE ORGANIZATION')).kind).toBe('listed');
    expect(matchListed(d, listed('Heaven Welfare Organization Muzaffargarh', ['H@alpha.example'])).kind).toBe('listed');
  });
  it('leaves every weaker resemblance to a person', () => {
    expect(matchListed(d, listed('Heaven Welfare Organization Muzaffargarh')).kind).toBe('unsure');
    expect(matchListed(d, listed('Quite Different', ['h@alpha.example'])).kind).toBe('unsure');
    expect(matchListed(d, listed('Quite Different', [], 'https://www.heaven.example/')).kind).toBe('unsure');
  });
  it('is new when nothing resembles it', () => expect(matchListed(d, listed('Quite Different')).kind).toBe('new'));
});

describe('a run', () => {
  it('without --apply writes nothing and marks nothing processed', () => {
    form = [response('Alpha Trust'), response('Beta Network', { 5: 'b@beta.example' })];
    orgs = [['Beta Network']];
    const r = go(false);
    expect([r.added.length, r.updated.length]).toEqual([1, 1]);
    expect(calls.map((c) => c.cmd.split(' ')[0])).toEqual(['enrich-plan', 'batch-plan']);
    expect(seen.size).toBe(0);
  });
  it('adds a new org, never overwrites a listed one, and does neither twice', () => {
    form = [response('Alpha Trust'), response('Beta Network', { 5: 'b@beta.example' })];
    orgs = [['Beta Network', 'old']];
    const r = go();
    expect(r.updated[0].kept).toEqual([{ header: 'Website', directory: 'old', form: 'new' }]);
    expect(calls.some((c) => /--replace|--append/.test(c.cmd))).toBe(false);
    calls = [];
    expect(go().responses).toBe(0);
    expect(calls).toEqual([]);
  });
  it('does not offer an HQ source for an HQ the directory already has', () => {
    form = [response('Beta Network')];
    orgs = [['Beta Network', '', '', 'Gulu, Uganda']];
    go();
    expect(Object.keys(calls[0].files[0])).not.toEqual(expect.arrayContaining(['HQ Source']));
  });
  it('replaces a "not found" HQ basis only when it fills the blank HQ beside it', () => {
    form = [response('Beta Network')];
    const replaces = (hqCity: string, basis: string) => {
      orgs = [['Beta Network', '', '', hqCity, basis]];
      calls = [];
      seen.clear();
      go();
      const cmds = calls.map((c) => c.cmd);
      expect(new Set(cmds.map((c) => c.includes('--replace HQ Basis'))).size).toBe(1); // plan and apply agree
      return { replace: cmds[0].includes('--replace HQ Basis'), basis: calls[0].files[0]['HQ Basis'] };
    };
    expect(replaces('', 'not found: no website')).toEqual({ replace: true, basis: expect.stringMatching(/^high: .*Kampala/) });
    expect(replaces('', '')).toEqual({ replace: false, basis: expect.stringMatching(/^high: /) });
    expect(replaces('', 'high: their website')).toEqual({ replace: false, basis: undefined });
    expect(replaces('Gulu, Uganda', 'not found: no website')).toEqual({ replace: false, basis: undefined });
  });
  it("does not put one person's title on another person's contact row", () => {
    form = [response('Beta Network')];
    orgs = [['Beta Network']];
    contacts = [['Someone Else', 'Beta Network', 'ada@alpha.example']];
    expect(go().updated[0].contact_note).toMatch(/Ada Example/);
    expect(calls.some((c) => c.cmd.includes('--contact-enrich'))).toBe(false);
    contacts = [['Ada Example', 'Beta Network', 'ada@alpha.example']];
    seen.clear();
    go();
    expect(calls.some((c) => c.cmd.includes('--contact-enrich'))).toBe(true);
  });
  it('reports an unsure match once, writes nothing for it, and obeys a later decision', () => {
    form = [response('Alpha Trust')];
    orgs = [['Alpha Trust Uganda']];
    expect(go().needs_decision).toHaveLength(1);
    expect(calls).toEqual([]);
    expect(go().needs_decision).toHaveLength(0);
    expect(go(true, { 2: { match: 'new' } }).added).toHaveLength(1);
  });
  it('retries a write that did not verify', () => {
    form = [response('Alpha Trust'), response('Beta Network', { 5: 'b@beta.example' })];
    orgs = [['Beta Network']];
    applyOk = false;
    expect(go().failed).toHaveLength(2);
    expect(seen.size).toBe(0);
  });
  it('adds an org that answered twice only once', () => {
    form = [response('Alpha Trust'), response('Alpha Trust', { 0: '12/23/2026 9:00:00' })];
    const r = go();
    expect(r.added).toHaveLength(1);
    expect(r.failed[0].why).toMatch(/form row 2/);
    expect(seen.size).toBe(1);
  });
});
