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
});
