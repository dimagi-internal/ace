/**
 * Link guard (hooks/link_open_guard.py): a link ACE hands over in a reply or a document must have
 * been opened, as an email's must.
 *
 * Since 17 November 2026 bin/ace-email has refused an email whose links were not opened. Replies in
 * Slack and chat, documents and decks had only the sentence, and links that opened on the wrong
 * page kept reaching people that way. These run the real hook; nothing is fetched.
 */
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { REPO_ROOT, repoPath } from '../helpers/repo';

const LINK = 'https://labs.connect.dimagi.com/labs/workflow/1/run/?run_id=2&program_id=3';
let dir: string;
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ace-link-open-')); });
afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

const prompt = (text = 'Where is the report?') => ({ type: 'user', message: { role: 'user', content: [{ type: 'text', text }] } });
const call = (name: string, input: object) => ({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id: 't', name, input }] } });
const opened = (url: string, hoursAgo = 0, ok = true) => fs.writeFileSync(path.join(dir, 'r.json'),
  JSON.stringify({ verified_at: Date.now() / 1000 - hoursAgo * 3600, results: [{ url, ok }] }));

function run(final: string, entries: object[] = [prompt()], o: { env?: Record<string, string>; again?: boolean; caller?: object } = {}): string {
  fs.writeFileSync(path.join(dir, 't.jsonl'), entries.map((e) => JSON.stringify(e)).join('\n'));
  fs.writeFileSync(path.join(dir, 'caller.json'), JSON.stringify({ turn_id: 't', profile: 'full', who: { kind: 'user' }, ...o.caller }));
  const r = spawnSync('python3', [repoPath('hooks/link_open_guard.py')], {
    input: JSON.stringify({ transcript_path: path.join(dir, 't.jsonl'), cwd: dir, stop_hook_active: o.again ?? false, last_assistant_message: final }),
    env: { PATH: process.env.PATH!, HOME: dir, CANOPY_AGENT: 'ace', CANOPY_CALLER: path.join(dir, 'caller.json'), ACE_LINK_RECEIPT_DIR: dir, ...o.env },
    encoding: 'utf8',
  });
  expect(r.status, r.stderr).toBe(0);
  return r.stdout.trim() ? JSON.parse(r.stdout).reason : '';
}

describe('link guard', () => {
  it('sends a reply back when it holds a link of ours nobody opened, with the command', () => {
    const reason = run(`The report: ${LINK}.`);
    expect(reason).toContain(LINK);
    expect(reason).toContain(path.join(REPO_ROOT, 'bin/ace-verify-links'));
  });

  it('lets it go once the link was opened and found right, for a day', () => {
    opened(LINK);
    expect(run(`The report: ${LINK}`)).toBe('');
    opened(LINK, 0, false);
    expect(run(`The report: ${LINK}`)).toContain(LINK);
    opened(LINK, 30);
    fs.utimesSync(path.join(dir, 'r.json'), new Date(), new Date());
    expect(run(`The report: ${LINK}`)).toContain(LINK);
  });

  it('checks what the turn published: a document from a file or inline, and an artifact', () => {
    fs.writeFileSync(path.join(dir, 'plan.md'), `# Plan\n[report](${LINK})\n`);
    fs.writeFileSync(path.join(dir, 'a.html'), `<a href="${LINK.replace(/&/g, '&amp;')}">report</a>`);
    for (const c of [
      call('Bash', { command: 'canopy gdoc publish --md plan.md --title Plan' }),
      call('mcp__plugin_ace_ace-gdrive__drive_create_doc_from_markdown', { name: 'Plan', markdown: `[report](${LINK})` }),
      call('mcp__claude-artifacts__publish_files', { files: [{ as: 'index.html', path: path.join(dir, 'a.html') }] }),
    ]) {
      const reason = run('The plan is up.', [prompt(), c]);
      expect(reason, JSON.stringify(c)).toContain(LINK);
      expect(reason).toContain('published this turn');
    }
    opened(LINK);
    expect(run('The plan is up.', [prompt(), call('Bash', { command: 'canopy gdoc publish --md plan.md' })])).toBe('');
  });

  it('leaves alone a link the person gave, somebody else\'s page, and a file only read', () => {
    expect(run(`Yes, ${LINK} is the one.`, [prompt(`Is ${LINK} right?`)])).toBe('');
    expect(run('See https://example.org/x and https://labs.connect.dimagi.com/mcp/agent-request/abc/')).toBe('');
    fs.writeFileSync(path.join(dir, 'plan.md'), LINK);
    expect(run('Read it.', [prompt(), call('Bash', { command: 'cat plan.md' })])).toBe('');
  });

  it('sends back once only, and is silent off, outside ACE\'s turns, and in a confined turn', () => {
    expect(run(LINK, undefined, { again: true })).toBe('');
    expect(run(LINK, undefined, { env: { ACE_LINK_OPEN_GUARD: 'off' } })).toBe('');
    expect(run(LINK, undefined, { env: { CANOPY_AGENT: 'eva' } })).toBe('');
    expect(run(LINK, undefined, { caller: { profile: 'confined' } })).toBe('');
  });

  it('is registered to run when a turn ends', () => {
    const hooks = JSON.parse(fs.readFileSync(repoPath('hooks/hooks.json'), 'utf8')).hooks;
    expect(JSON.stringify(hooks.Stop)).toContain('link_open_guard.py');
  });
});
