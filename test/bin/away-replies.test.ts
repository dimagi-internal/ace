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

const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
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
  const raw = (from: string, days: number, headers: Record<string, string> = {}, labelIds = ['INBOX']) => ({
    internalDate: String(Date.now() - days * 86_400_000), labelIds,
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
    for (const line of text.stdout.split('\n').filter((l) => /^(Left out|Not checked)/.test(l))) expect(json.stderr).toContain(line);
    return { threads, text: text.stdout };
  };

  it('leaves out a thread where they were only copied, and says so', () => {
    for (const over of [{ to: 'Sam <sam@x.org>', cc: `Pat <${who}>` }, { to: 'sam@x.org', cc: `lee@x.org, "Person, Pat" <${who.toUpperCase()}>` }, { to: 'sam@x.org', bcc: who }]) {
      const r = check({ 'from:ace@': [asked(over)] });
      expect(r.threads).toEqual([]);
      expect(r.text).toMatch(/Left out: 1 thread where the person away was only copied \(t1\)/);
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
    expect(check({ 'from:ace@': [asked({ to: `"${who} (via list)" <list@x.org>`, cc: who })] }).threads).toEqual([]);
  });

  it('still waits on what they were asked when ACE copies them later', () => {
    const copy = asked({ to: 'sam@x.org', cc: who }, 2);
    expect(check({ 'from:ace@': [copy, asked()], 'thread t1': [raw(ace, 4), raw(ace, 2)] }).threads).toEqual(['t1']);
    // Answered by them before the copy: only the copy is left.
    const back = run({ '(label:': [away(who, 2.5)], 'from:ace@': [copy, asked()], [`from:${who}`]: [msg('t1', who, 3)] }, ['--json']);
    expect(JSON.parse(back.stdout)).toEqual([]);
    expect(back.stderr).toMatch(/only copied \(t1\)/);
  });

  it('leaves out a thread somebody else has answered since, and says so', () => {
    const r = check({ 'from:ace@': [asked(), asked({}, 5, 't2')], 'thread t1': [raw(ace, 4), raw('Sam <sam@x.org>', 3), raw(ace, 1)], 'thread t2': [raw(ace, 5)] });
    expect(r.threads).toEqual(['t2']);
    expect(r.text).toMatch(/Left out: 1 thread that somebody else has answered since \(t1\)/);
  });

  it('does not take these for an answer from somebody else', () => {
    const sam = 'Sam <sam@x.org>';
    for (const [name, m] of Object.entries({
      'before ACE asked': raw(sam, 5),
      'ACE itself': raw(ace, 1),
      'ACE under another address': raw('ACE <ace-alias@x.org>', 1, {}, ['SENT']),
      'an away reply by its subject': raw(sam, 3, { Subject: 'Automatic reply: Partner question' }),
      'an away reply by its header': raw(sam, 3, { 'auto-submitted': 'auto-replied' }),
      'a bounce': raw('Mail Delivery Subsystem <mailer-daemon@googlemail.com>', 3),
      'their own away reply': raw(`Pat <${who}>`, 3, { 'Auto-Submitted': 'auto-replied' }),
      'spam': raw(sam, 3, {}, ['SPAM']),
    })) expect(check({ 'from:ace@': [asked()], 'thread t1': [raw(ace, 4), m] }).threads, name).toEqual(['t1']);
    // A person's mail that says it is not automatic is an answer.
    expect(check({ 'from:ace@': [asked()], 'thread t1': [raw(sam, 3, { 'Auto-Submitted': 'no' })] }).threads).toEqual([]);
  });

  it('keeps a thread it could not read, and says so', () => {
    const unreadable: Record<string, unknown[]>[] = [{}, { 'thread t1': [] }, { 'thread t1': [{ internalDate: 'x' }] }];
    for (const thread of unreadable) {
      const r = check({ 'from:ace@': [asked()], ...thread });
      expect(r.threads).toEqual(['t1']);
      expect(r.text).toMatch(/Not checked for an answer from somebody else, so still listed: 1 thread \(t1\)/);
    }
  });

  it('opens at most 40 threads and keeps the rest', () => {
    const many = Array.from({ length: 42 }, (_, i) => `m${i}`);
    const r = check({ 'from:ace@': many.map((t) => asked({}, 4, t)), ...Object.fromEntries(many.map((t) => [`thread ${t}`, [raw('sam@x.org', 1)]])) });
    expect(r.threads).toHaveLength(2);
    expect(r.text).toMatch(/Left out: 40 threads that/);
    expect(r.text).toMatch(/still listed: 2 threads/);
  });

  it('still works with a gog that cannot give the recipients', () => {
    expect(check({ 'old gog': [], 'from:ace@': [asked({ to: undefined })], 'thread t1': [raw(ace, 4)] }).threads).toEqual(['t1']);
  });
});
