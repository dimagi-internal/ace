/**
 * Labs access guard (hooks/labs_access_guard.py).
 *
 * Failure class: labs refuses ACE's own account a programme, opportunity or
 * workflow, and the turn ends "CANNOT CHECK" without asking the person to lend
 * their view. Of the dispatched checks from 24 November to 23 December 2026,
 * 41 of 91 were refused and none asked, although skills/_acting-as-you.md had said to
 * since 18 November: a dispatched prompt loads no skill, and CLAUDE.md named
 * that file only for writes.
 *
 * These tests run the real hook on synthetic transcripts. The refusal strings
 * are the ones labs returned in those sessions, with ids changed. No request is
 * ever sent: the hook only reads the transcript.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { REPO_ROOT } from '../helpers/repo';

const GUARD = path.join(REPO_ROOT, 'hooks', 'labs_access_guard.py');
const LABS = 'mcp__plugin_ace_connect-labs__';
const TURN = '11111111-2222-3333-4444-555555555555';
const URL = 'https://labs.connect.dimagi.com/mcp/agent-request/abc123/';
const ASK = 'python3 /tmp/x/request_agent_token.py ask https://labs.connect.dimagi.com --reason "read it"';
const NOT_FOUND =
  "Connect has nothing here that you can see: it does not exist, or your account has no access. (Failed to fetch record 1: Client error '404 Not Found' for url 'https://connect.dimagi.com/export/labs_record/?id=1')\n" +
  '{"code": "NOT_FOUND", "reason": "not_found_or_no_access"}';

type Entry = Record<string, unknown>;
let dir: string;
let n = 0;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ace-labs-access-'));
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

const prompt = (text = 'Task: check | Read-only, change nothing'): Entry[] => [
  { type: 'user', message: { role: 'user', content: [{ type: 'text', text }] } },
];
const say = (text: string): Entry[] => [
  { type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text }] } },
];
const call = (name: string, input: object, result: string, isError = false): Entry[] => {
  const id = `toolu_${++n}`;
  return [
    { type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id, name, input }] } },
    {
      type: 'user',
      message: {
        role: 'user',
        content: [
          { type: 'tool_result', tool_use_id: id, is_error: isError, content: [{ type: 'text', text: result }] },
        ],
      },
    },
  ];
};
const refused = (input: object = { workflow_id: 1, program_id: 6 }, text = NOT_FOUND) =>
  call(`${LABS}workflow_get`, input, text, true);
const asked = () =>
  call('Bash', { command: ASK }, JSON.stringify({ ref: 'abc123', approve_url: URL, expires_at: 'x' }));

interface Opts {
  env?: Record<string, string>;
  caller?: object | null;
  parent?: object | null;
  final?: string;
  stopHookActive?: boolean;
}

function run(entries: Entry[], o: Opts = {}): string {
  const transcript = path.join(dir, 't.jsonl');
  fs.writeFileSync(transcript, entries.map((e) => JSON.stringify(e)).join('\n') + '\n');
  const caller = path.join(dir, 'caller.json');
  if (o.caller !== null) {
    fs.writeFileSync(
      caller,
      JSON.stringify({ turn_id: TURN, profile: 'full', who: { kind: 'user', parent: o.parent ?? null }, ...o.caller }),
    );
  }
  const r = spawnSync('python3', [GUARD], {
    input: JSON.stringify({
      session_id: 's',
      transcript_path: transcript,
      stop_hook_active: o.stopHookActive ?? false,
      last_assistant_message: o.final ?? 'CANNOT CHECK: ACE has no access.',
    }),
    env: { PATH: process.env.PATH, HOME: dir, CANOPY_AGENT: 'ace', CANOPY_CALLER: caller, ...o.env },
    encoding: 'utf8',
  });
  expect(r.status, r.stderr).toBe(0);
  if (!r.stdout.trim()) return '';
  const out = JSON.parse(r.stdout);
  expect(out.decision).toBe('block');
  return out.reason;
}

describe('labs access guard: a refused read ends with a request', () => {
  it('blocks a finish on a refused read with no request, naming the read and the ask', () => {
    const reason = run([...prompt(), ...refused()]);
    expect(reason).toContain('workflow_get workflow_id 1');
    expect(reason).toMatch(/request_agent_token\.py ask https:\/\/labs\.connect\.dimagi\.com --reason/);
    expect(reason).toMatch(/default level never shows user visit data/);
    expect(reason).toMatch(/`--level full` only if the question needs visit rows/);
    expect(reason).toMatch(/does not depend on it/);
  });

  it.each([
    NOT_FOUND,
    "LabsAPIError: Failed to fetch records from production API: Client error '404 Not Found' for url 'https://connect.dimagi.com/export/labs_record/'",
    'Opportunity 1 not found, or you do not have access to it.',
    'No semantic registry with id 1',
    'you do not have access to opportunities 1, 2\n{"code": "PERMISSION_DENIED", "reason": "not_held"}',
    'program 1 is not accessible to your account',
    'There is no such data space, or you do not hold every one of its sources.',
    'workflow definition 1 could not be read under program_id=2. The upstream read is an exact scope match',
  ])('recognises the refusal %#', (text) => {
    expect(run([...prompt(), ...refused({ opportunity_id: 1 }, text)])).toContain('nobody was asked');
  });

  it('with no parent conversation, the link goes in the reply with a way back to this session', () => {
    const reason = run([...prompt(), ...refused()]);
    expect(reason).toContain(`canopy agent reply ${TURN}`);
    expect(reason).not.toContain('report_back_to_parent');
  });

  it('with a parent conversation, the link goes there at once', () => {
    const reason = run([...prompt(), ...refused()], { parent: { turn: 't', session: 's' } });
    expect(reason).toContain('report_back_to_parent');
    expect(reason).toContain(TURN);
  });

  it('passes once asked and the link is in the reply', () => {
    expect(run([...prompt(), ...refused(), ...asked()], { final: `Approve: ${URL}` })).toBe('');
    expect(run([...prompt(), ...refused(), ...asked(), ...say(`Approve: ${URL}`)])).toBe('');
  });

  it('passes once asked and the link was sent to the parent', () => {
    const sent = call('mcp__plugin_canopy_canopy-web__report_back_to_parent', { summary: `Approve ${URL}` }, 'ok');
    expect(run([...prompt(), ...refused(), ...asked(), ...sent])).toBe('');
  });

  it('blocks when the request was made but its link reached nobody', () => {
    expect(run([...prompt(), ...refused(), ...asked()])).toContain(URL);
  });

  it('passes when labs refused the request itself, or this turn collects an earlier one', () => {
    const failed = call('Bash', { command: ASK }, 'Labs refused the request (403)', true);
    expect(run([...prompt(), ...refused(), ...failed])).toBe('');
    const collect = call('Bash', { command: 'python3 request_agent_token.py collect abc123 --wait 5' }, 'Still waiting');
    expect(run([...prompt('approved'), ...refused(), ...collect])).toBe('');
  });
});

describe('labs access guard: stays out of the way', () => {
  it('a record refused under one scope and read under another is not a refusal', () => {
    const read = call(`${LABS}workflow_get`, { workflow_id: 1, opportunity_id: 7 }, '{"id": 1}');
    expect(run([...prompt(), ...refused(), ...read])).toBe('');
    // A different record is still unread.
    const other = call(`${LABS}workflow_get`, { workflow_id: 2, opportunity_id: 7 }, '{"id": 2}');
    expect(run([...prompt(), ...refused(), ...other])).not.toBe('');
  });

  it('other errors, other systems and quoted refusals do not count', () => {
    expect(run([...prompt(), ...refused({ workflow_id: 1 }, 'The read took longer than 30s and was stopped.')])).toBe('');
    expect(run([...prompt(), ...call('Bash', { command: 'cat x' }, NOT_FOUND, true)])).toBe('');
    expect(run([...prompt(), ...call('mcp__connect_labs__workflow_get', { workflow_id: 1 }, NOT_FOUND, true)])).toBe('');
    expect(run([...prompt(), ...call(`${LABS}workflow_get`, { workflow_id: 1 }, NOT_FOUND)])).toBe('');
  });

  it('only the latest prompt counts; a hook message or a tool result is not a prompt', () => {
    expect(run([...prompt(), ...refused(), ...prompt('thanks')])).toBe('');
    const meta = { ...prompt('Stop hook feedback')[0], isMeta: true };
    expect(run([...prompt(), ...refused(), meta])).not.toBe('');
  });

  it('never blocks twice', () => {
    expect(run([...prompt(), ...refused()], { stopHookActive: true })).toBe('');
  });

  it.each<[string, Opts]>([
    ['another agent', { env: { CANOPY_AGENT: 'ada' } }],
    ['a labs page', { env: { CANOPY_PAGE_SITE: 'connect-labs' } }],
    ['the kill switch', { env: { ACE_LABS_ACCESS_GUARD: 'off' } }],
    ['no canopy turn', { caller: null }],
    ['a confined turn', { caller: { profile: 'confined' } }],
    ['no person behind the turn', { caller: { who: { kind: 'system' } } }],
  ])('is silent for %s', (_what, o) => {
    expect(run([...prompt(), ...refused()], o)).toBe('');
  });

  it('exits quietly on a missing transcript or bad input', () => {
    const r = spawnSync('python3', [GUARD], { input: 'nope', env: { PATH: process.env.PATH }, encoding: 'utf8' });
    expect([r.status, r.stdout]).toEqual([0, '']);
  });
});

describe('labs access guard: wiring and rule', () => {
  const read = (...p: string[]) => fs.readFileSync(path.join(REPO_ROOT, ...p), 'utf8');

  it('hooks.json runs it on Stop', () => {
    expect(JSON.stringify(JSON.parse(read('hooks', 'hooks.json')).hooks.Stop)).toContain('labs_access_guard.py');
  });

  it('CLAUDE.md, the only text a dispatched session is sure to read, says to ask', () => {
    expect(read('CLAUDE.md')).toMatch(/Labs refusing ACE's own account .* means ASK, not CANNOT CHECK/);
  });

  it('the rule covers a dispatch with and without a parent, and keeps the narrow default', () => {
    const rule = read('skills', '_acting-as-you.md').replace(/\s+/g, ' ');
    expect(rule).toContain('### Dispatched: ask first, then answer what you can');
    expect(rule).toMatch(/with no request made, is not a finished answer/);
    expect(rule).toMatch(/`report_back_to_parent`, `kind: "blocked"`/);
    expect(rule).toMatch(/\*\*the reply is the only channel\*\*/);
    expect(rule).toMatch(/canopy agent reply <this turn's id>/);
  });
});
