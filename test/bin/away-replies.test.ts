/**
 * `bin/ace-away-replies`: a thread handed to somebody who is away.
 *
 * Their automatic reply is filed under `ignored/out-of-office`, on its own thread, so no pass over
 * the inbox sees it, and the partner behind the thread waits.
 */
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';

import { repoPath } from '../helpers/repo';

const NOW = Date.now();
const ago = (days: number) => new Date(NOW - days * 86_400_000).toISOString();
const msg = (threadId: string, from: string, days: number, over = {}) => ({
  id: `${threadId}-${days}`, threadId, from, internalDateIso: ago(days), subject: 'Partner question', labels: ['INBOX'], ...over,
});
const away = (who: string, days: number) => msg(`auto-${who}`, `A Person <${who}>`, days, { subject: 'Automatic reply: Partner question', labels: ['ignored/out-of-office'] });

/** A `gog` that answers each query from a table: the first key found in the query wins. */
function run(table: Record<string, unknown[]>, args: string[] = [], exit = 0) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'away-'));
  fs.writeFileSync(path.join(dir, 'gog'), `#!/usr/bin/env python3
import json, sys
if ${exit}: sys.exit("no TTY available for keyring")
table = json.loads(${JSON.stringify(JSON.stringify(table))})
if sys.argv[2:4] == ["thread", "get"]:
    t = table.get("thread " + sys.argv[4])
    if t is None: sys.exit("thread could not be read")
    print(json.dumps({"downloaded": None, "thread": {"id": sys.argv[4], "messages": t}}))
    sys.exit()
if "--include-recipients" in sys.argv and "old gog" in table: sys.exit("unknown flag --include-recipients")
q = sys.argv[4]
print(json.dumps({"messages": next((v for k, v in table.items() if q.startswith(k)), [])}))
`, { mode: 0o755 });
  return spawnSync('python3', [repoPath('bin/ace-away-replies'), '--client', 'canopy', ...args], {
    encoding: 'utf8', env: { ...process.env, PATH: `${dir}:${process.env.PATH}` },
  });
}

describe('ace-away-replies', () => {
  const who = 'pat@example.org';
  const sent = [msg('t1', 'ace@dimagi-ai.com', 4)];

  it('names the thread an away person is holding, and fails the close-out check', () => {
    const r = run({ '(label:': [away(who, 4)], 'from:ace@': sent }, ['--check']);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/pat@example\.org is away/);
    expect(r.stdout).toMatch(/thread t1 {2}4d since ACE wrote/);
    expect(r.stdout).toMatch(/Do not choose a new person/);
  });

  it('is quiet once they answered that thread, or wrote anything after their away reply', () => {
    expect(run({ '(label:': [away(who, 4)], 'from:ace@': sent, [`from:${who}`]: [msg('t1', who, 2)] }, ['--check']).status).toBe(0);
    expect(run({ '(label:': [away(who, 4)], 'from:ace@': sent, [`from:${who}`]: [msg('t9', who, 1)] }, ['--check']).status).toBe(0);
  });

  it('does not take their away reply for an answer', () => {
    const r = run({ '(label:': [away(who, 4)], 'from:ace@': sent, [`from:${who}`]: [{ ...away(who, 3.9), threadId: 't1' }, away(who, 4)] }, ['--json']);
    expect(JSON.parse(r.stdout)).toMatchObject([{ person: who, waiting: [{ thread: 't1', days: 4 }] }]);
  });

  it('never reports a mailbox it could not read as nobody away', () => {
    const r = run({}, ['--check'], 1);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/could not read the mailbox/);
    expect(r.stdout).toBe('');
  });

  // What `gog gmail thread get --json` gives: Gmail's own message, headers in a list, label ids.
  const raw = (from: string, days: number, headers: Record<string, string> = {}, labelIds = ['INBOX'], snippet = 'The visits start on Monday.') => ({
    internalDate: String(NOW - days * 86_400_000), labelIds, snippet,
    payload: { headers: Object.entries({ From: from, Subject: 'Re: Partner question', ...headers }).map(([name, value]) => ({ name, value })) },
  });
  const ace = 'ACE <ace@dimagi-ai.com>';
  const asked = (over = {}, days = 4, thread = 't1') => msg(thread, ace, days, { to: `Pat <${who}>`, ...over });
  /** The threads still listed, and what is said about the rest. */
  const check = (table: Record<string, unknown[]>) => {
    const t = { '(label:': [away(who, 4)], ...table };
    const json = run(t, ['--json']);
    expect(json.status, json.stderr).toBe(0);
    const text = run(t, ['--check']);
    const threads = JSON.parse(json.stdout).flatMap((p: any) => p.waiting.map((w: any) => w.thread));
    expect(text.status, text.stderr).toBe(threads.length ? 1 : 0);
    // Whatever is said in the text is also said to somebody who reads the JSON.
    for (const line of text.stdout.split('\n').filter((l) => /^( *[Ll]eft out|Not read)/.test(l))) expect(json.stderr).toContain(line);
    return { threads, text: text.stdout };
  };

  it('leaves out a thread where they were only copied, and says so', () => {
    for (const over of [{ to: 'Sam <sam@x.org>', cc: `Pat <${who}>` }, { to: 'sam@x.org', cc: `lee@x.org, "Person, Pat" <${who.toUpperCase()}>` }, { to: 'sam@x.org', bcc: who }]) {
      const r = check({ 'from:ace@': [asked(over)], 'thread t1': [raw(ace, 4)] });
      expect(r.threads).toEqual([]);
      expect(r.text).toMatch(/Left out: 1 thread where the person away was only copied \(t1\)\n {2}left out t1 {2}Partner question {2}\(pat@example\.org only copied\)/);
    }
  });

  it('keeps a thread addressed to them, however the header is written', () => {
    for (const over of [
      { cc: `Pat <${who}>` }, // both To and Cc
      { to: `Sam <sam@x.org>, Pat <${who}>` },
      { to: `"Person, Pat (HQ)" <${who}>, sam@x.org` },
      { to: `Person, Pat <${who}>` },
      { to: `sam@x.org,${who}`, cc: 'lee@x.org' },
      { to: undefined }, // recipients unknown
      { to: 'pat+alias@example.org' }, // Gmail matched it, we cannot
    ]) expect(check({ 'from:ace@': [asked(over)], 'thread t1': [raw(ace, 4)] }).threads, JSON.stringify(over)).toEqual(['t1']);
    // Their address inside somebody else's name is not them.
    expect(check({ 'from:ace@': [asked({ to: `"${who} (via list)" <list@x.org>`, cc: who })], 'thread t1': [raw(ace, 4)] }).threads).toEqual([]);
  });

  it('still waits on what they were asked when ACE copies them later', () => {
    const copy = asked({ to: 'sam@x.org', cc: who }, 2);
    expect(check({ 'from:ace@': [copy, asked()], 'thread t1': [raw(ace, 4), raw(ace, 2)] }).threads).toEqual(['t1']);
    // Answered by them before the copy: only the copy is left.
    const back = run({ '(label:': [away(who, 2.5)], 'from:ace@': [copy, asked()], [`from:${who}`]: [msg('t1', who, 3)], 'thread t1': [raw(ace, 2)] }, ['--json']);
    expect(JSON.parse(back.stdout)).toEqual([]);
    expect(back.stderr).toMatch(/only copied \(t1\)/);
  });

  it('leaves out a thread somebody else has answered since, and says so', () => {
    const r = check({ 'from:ace@': [asked(), asked({}, 5, 't2')], 'thread t1': [raw(ace, 4), raw('Sam <sam@dimagi.com>', 3), raw(ace, 1)], 'thread t2': [raw(ace, 5)] });
    expect(r.threads).toEqual(['t2']);
    expect(r.text).toMatch(/Left out: 1 thread that somebody else has answered since \(t1\)\n {2}left out t1 {2}Partner question {2}\(sam@dimagi\.com answered on \d{4}-\d\d-\d\d\)/);
  });

  // Text as Gmail gives it: base64url parts, the quoted mail below the reply.
  const said = (from: string, days: number, text: string, headers = {}, type = 'text/plain') => {
    const m = raw(from, days, headers);
    return { ...m, payload: { ...m.payload, mimeType: 'multipart/alternative', parts: [{ mimeType: type, body: { data: Buffer.from(text).toString('base64url') } }] } };
  };
  const sam = 'Sam <sam@dimagi.com>';
  const partner = 'Lee <lee@partner.example>';
  type Case = [name: string, thread: unknown[], over?: object];
  /** The names of the cases still listed. One run for all of them: each is a thread of its own. */
  const listed = (cases: Case[]) => check({
    'from:ace@': cases.map(([name, , over]) => asked(over, 4, name)),
    ...Object.fromEntries(cases.map(([name, thread]) => [`thread ${name}`, thread])),
  }).threads.sort();
  const names = (cases: Case[]) => cases.map(([name]) => name).sort();

  it('does not take these for an answer from somebody else', () => {
    const none: Case[] = Object.entries({
      'before ACE asked': raw(sam, 5),
      'ACE itself': raw(ace, 1),
      'ACE under another address': raw('ACE <ace-alias@x.org>', 1, {}, ['SENT']),
      'an away reply by its subject': raw(sam, 3, { Subject: 'Automatic reply: Partner question' }),
      'an away reply by its header': raw(sam, 3, { 'auto-submitted': 'auto-replied' }),
      'a bounce': raw('Mail Delivery Subsystem <mailer-daemon@googlemail.com>', 3),
      'their own away reply': raw(`Pat <${who}>`, 3, { 'Auto-Submitted': 'auto-replied' }),
      'spam': raw(sam, 3, {}, ['SPAM']),
    }).map(([name, m]) => [name, [raw(ace, 4), m]]);
    expect(listed(none)).toEqual(names(none));
    // A person's mail that says it is not automatic is an answer.
    expect(check({ 'from:ace@': [asked()], 'thread t1': [raw(ace, 4), raw(sam, 3, { 'Auto-Submitted': 'no' })] }).threads).toEqual([]);
  });

  it('keeps a thread in which the partner, or whoever asked, still waits', () => {
    const both = { to: `Pat <${who}>, lee@partner.example` };
    const waits: Case[] = [
      ['the partner chases', [raw(partner, 5), raw(ace, 4), said(partner, 2, 'Any news.')]],
      ['the partner chases and was in To as well', [raw(partner, 5), raw(ace, 4), said(partner, 2, 'Any news.')], both],
      ['the partner chases after a colleague answered', [raw(partner, 5), raw(ace, 4), raw(sam, 3), raw(partner, 2)]],
      ['the partner chases and ACE only holds', [raw(partner, 5), raw(ace, 4), raw(sam, 3), raw(partner, 2), said(ace, 1, 'We are on it.')]],
      ['the partner chases through a mailing list', [raw(partner, 5), raw(ace, 4), raw(sam, 3), raw(partner, 2, { 'List-Id': '<l.x.org>' })]],
      ['somebody outside who was in To writes twice', [raw(ace, 4), raw(partner, 3), raw(partner, 2)], both],
      ['somebody outside who was not asked', [raw(ace, 4), raw(partner, 3)]],
      ['the colleague who opened the thread chases', [raw(sam, 5), raw(ace, 4), said(sam, 2, 'A reminder.')]],
    ];
    expect(listed(waits)).toEqual(names(waits));
    // Asked in To, had not written before, and wrote once: that is an answer. So is a colleague's word after the chase.
    expect(listed([
      ['asked in To', [raw(ace, 4), raw(partner, 3)], both],
      ['a colleague after the chase', [raw(partner, 5), raw(ace, 4), raw(partner, 3), raw(sam, 2)]],
    ])).toEqual([]);
  });

  it('keeps a thread whose reply hands it back to them', () => {
    const quoted = `\n\nOn Mon, Dec 28, 2026 at 9:00 AM ACE <ace@dimagi-ai.com>\nwrote:\n\n> Hi Pat, when do the visits start?`;
    const outlook = `\n\nFrom: ACE\nSent: Monday\nTo: Pat\n\nHi Pat, when do the visits start?`;
    const back: Case[] = Object.entries({
      'that is for Pat': [raw(ace, 4), said(sam, 3, `That is for Pat.${quoted}`)],
      'only in HTML': [raw(ace, 4), said(sam, 3, '<div>That is for <b>Pat</b></div>', {}, 'text/html')],
      'below the quoted text': [raw(ace, 4), said(sam, 3, `${quoted}\n\nPat decides this.`)],
      'a question back': [raw(ace, 4), said(sam, 3, 'Which visits do you mean?')],
      'nothing readable': [raw(ace, 4), raw(sam, 3, {}, ['INBOX'], '')],
      'ACE asks again and copies them': [raw(ace, 4), raw(sam, 3), said(ace, 2, 'When do they start?', { To: 'sam@dimagi.com', Cc: who })],
      'ACE says it is still theirs': [raw(ace, 4), raw(sam, 3), said(ace, 2, 'We still need Pat for this.', { To: 'sam@dimagi.com' })],
    });
    expect(listed(back)).toEqual(names(back));
    // Their name only in the mail that is quoted does not count, nor does a question ACE put to somebody else.
    // The mail in which ACE asked them names them, and its time in the search is cut to the second.
    expect(listed([
      ['quoted', [raw(ace, 4), said(sam, 3, `The visits start on Monday.${quoted}`)]],
      ['quoted by Outlook', [raw(ace, 4), said(sam, 3, `The visits start on Monday.${outlook}`)]],
      ['asked somebody else', [raw(ace, 4), raw(sam, 3), said(ace, 2, 'Does that suit you?', { To: 'lee@partner.example' })]],
      ['the question itself', [{ ...said(ace, 3.99999, 'Hi Pat, when do the visits start?', { To: who }), id: 'the question itself-4' }, raw(sam, 3)]],
    ])).toEqual([]);
  });

  it('never takes automatic mail for an answer', () => {
    const calendar = raw(sam, 3);
    const automatic: Case[] = Object.entries({
      'a comment on a document': raw('Sam (Google Docs) <comments-noreply@docs.google.com>', 3),
      'a shared file': raw('Sam <drive-shares-dm-noreply@google.com>', 3),
      'our helpdesk': raw('Help <support@dimagi.com>', 3),
      'a receipt by its subject': raw(sam, 3, { Subject: 'Ticket received: Partner question' }),
      'a calendar reply by its subject': raw(sam, 3, { Subject: 'Accepted: Visit planning' }),
      'a calendar reply by its part': { ...calendar, payload: { ...calendar.payload, parts: [{ mimeType: 'text/calendar' }] } },
      'an away reply in German': raw(sam, 3, { Subject: 'Abwesenheitsnotiz: Partner question' }),
      'an away reply in French': raw(sam, 3, { Subject: 'Absence du bureau' }),
      'an away reply in Spanish': raw(sam, 3, { Subject: 'Respuesta automática: Partner question' }),
      'an away reply in Portuguese': raw(sam, 3, { Subject: 'Resposta automática: Partner question' }),
      'Precedence': raw(sam, 3, { Precedence: 'auto_reply' }),
      'X-Auto-Response-Suppress': raw(sam, 3, { 'X-Auto-Response-Suppress': 'All' }),
      'List-Id': raw(sam, 3, { 'List-Id': '<l.x.org>' }),
    }).map(([name, m]) => [name, [raw(ace, 4), m], { to: `${who}, comments-noreply@docs.google.com, drive-shares-dm-noreply@google.com` }]);
    expect(listed(automatic)).toEqual(names(automatic));
  });

  it('keeps a thread that asks them by name although they are only copied, or in a group', () => {
    const copied = { to: 'sam@dimagi.com', cc: who };
    const head = { To: 'sam@dimagi.com', Cc: who };
    const named: Case[] = ['Hi both,\n\nPat, please confirm the date.', 'Sam, thank you. Could Pat\nconfirm the date?', 'For @Pat to confirm.']
      .map((text, i) => [`by name ${i}`, [said(ace, 4, text, head)], copied]);
    named.push(['in a group', [raw(ace, 4)], { to: `Team: ${who}, sam@dimagi.com;`, cc: who }]);
    expect(listed([...named, ['only told', [said(ace, 4, 'Hi Sam, does Monday suit you? I copy Pat so he knows.', head)], copied]])).toEqual(names(named));
    // Not read, so not known.
    expect(check({ 'from:ace@': [asked(copied)] }).threads).toEqual(['t1']);
  });

  it('keeps a thread it could not read, and says so', () => {
    const unreadable: Record<string, unknown[]>[] = [{}, { 'thread t1': [] }, { 'thread t1': [{ internalDate: 'x' }] }];
    for (const thread of unreadable) {
      const r = check({ 'from:ace@': [asked()], ...thread });
      expect(r.threads).toEqual(['t1']);
      expect(r.text).toMatch(/Not read, so still listed: 1 thread \(t1\)/);
    }
  });

  it('opens at most 40 threads and keeps the rest', () => {
    const many = Array.from({ length: 42 }, (_, i) => `m${i}`);
    const r = check({ 'from:ace@': many.map((t) => asked({}, 4, t)), ...Object.fromEntries(many.map((t) => [`thread ${t}`, [raw(ace, 4), raw('sam@dimagi.com', 1)]])) });
    expect(r.threads).toHaveLength(2);
    expect(r.text).toMatch(/Left out: 40 threads that/);
    expect(r.text).toMatch(/still listed: 2 threads/);
  });

  it('still works with a gog that cannot give the recipients', () => {
    expect(check({ 'old gog': [], 'from:ace@': [asked({ to: undefined })], 'thread t1': [raw(ace, 4)] }).threads).toEqual(['t1']);
  });
});
