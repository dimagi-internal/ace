/**
 * Reply length guard (hooks/reply_length_guard.py).
 *
 * Failure class: a dispatched check says "Reply under 300 words" and ACE answers well past it.
 * These run the real hook on synthetic transcripts.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { REPO_ROOT } from '../helpers/repo';

const GUARD = path.join(REPO_ROOT, 'hooks', 'reply_length_guard.py');
let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ace-reply-length-'));
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

const user = (text: string) => ({ type: 'user', message: { role: 'user', content: [{ type: 'text', text }] } });
const toolResult = {
  type: 'user',
  message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't', content: 'Reply under 5 words' }] },
};
const words = (n: number) => Array(n).fill('word').join(' ');

function run(prompts: object[], replyWords: number, env: Record<string, string> = {}, stopHookActive = false) {
  const transcript = path.join(dir, 't.jsonl');
  fs.writeFileSync(transcript, prompts.map((e) => JSON.stringify(e)).join('\n') + '\n');
  const caller = path.join(dir, 'caller.json');
  fs.writeFileSync(caller, JSON.stringify({ turn_id: 't', profile: 'full', who: { kind: 'user' } }));
  const r = spawnSync('python3', [GUARD], {
    input: JSON.stringify({
      transcript_path: transcript,
      stop_hook_active: stopHookActive,
      last_assistant_message: words(replyWords),
    }),
    env: { PATH: process.env.PATH, HOME: dir, CANOPY_AGENT: 'ace', CANOPY_CALLER: caller, ...env },
    encoding: 'utf8',
  });
  expect(r.status, r.stderr).toBe(0);
  return r.stdout.trim() ? (JSON.parse(r.stdout) as { decision: string; reason: string }) : null;
}

describe('reply length guard', () => {
  it.each([
    'Task: check | Read-only, change nothing. Reply under 300 words.',
    'Reply in at most 300 words, with evidence.',
    'Your answer should be no more than 300 words.',
    'Keep the reply short: 300 words or fewer.',
    'Reply (max 300 words) with a verdict per claim.',
  ])('blocks a reply well over the limit: %s', (prompt) => {
    const out = run([user(prompt)], 420);
    expect(out?.decision).toBe('block');
    expect(out?.reason).toContain('at most 300 words and yours is 420');
  });

  // `word word …` is 5n - 1 characters.
  it.each([
    'Reply in UNDER 1800 characters, plain text, no preamble',
    'answer in under 500 characters, no preamble',
    'REPLY under 1200 chars',
    'Answer in 1,800 characters or fewer.',
  ])('counts characters when the limit is in characters: %s', (prompt) => {
    const out = run([user(prompt)], 500);
    expect(out?.reason).toContain('characters and yours is 2499');
    expect(run([user(prompt)], 100)).toBeNull();
  });

  it('lets a reply within the limit, or just past it, through', () => {
    expect(run([user('Reply under 300 words.')], 300)).toBeNull();
    expect(run([user('Reply under 300 words.')], 325)).toBeNull();
  });

  it.each(['Make slides with under 30 words each.', 'Check these claims.', 'Reply with the 300 words on page two.'])(
    'ignores a prompt that sets no limit on the reply: %s',
    (prompt) => expect(run([user(prompt)], 900)).toBeNull(),
  );

  it('reads only the latest prompt, never a tool result', () => {
    expect(run([user('Reply under 50 words.'), user('Now explain it fully.')], 400)).toBeNull();
    expect(run([user('Explain it fully.'), toolResult], 400)).toBeNull();
  });

  it('never loops, and stays out of other sessions', () => {
    const p = [user('Reply under 300 words.')];
    expect(run(p, 420, {}, true)).toBeNull();
    expect(run(p, 420, { CANOPY_AGENT: 'hal' })).toBeNull();
    expect(run(p, 420, { CANOPY_CALLER: '' })).toBeNull();
    expect(run(p, 420, { ACE_REPLY_LENGTH_GUARD: 'off' })).toBeNull();
  });

  it('is registered', () => {
    const hooks = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'hooks', 'hooks.json'), 'utf8')).hooks;
    expect(JSON.stringify(hooks.Stop)).toContain('hooks/reply_length_guard.py');
  });
});
