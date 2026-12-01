/**
 * Coach QA web mode over OCS's Chat API (ace#3353).
 *
 * dimagi/open-chat-studio#4777 deleted `start_authed_web_session`, so web mode now
 * starts through `POST /api/chat/start/` as ACE's logged-in OCS session and carries the
 * briefing in `session_data` (no separate update_state PATCH). These pin the request
 * shapes OCS's source requires (chat.py at 3cc3fa27): CSRF header + same-origin
 * Referer for a session-authenticated POST, `version_number` + `session_data` +
 * `participant_remote_id` = the login email on the start, `X-Session-Token` on turns.
 *
 * The sessions-table fixture is real: row tags captured from
 * `/a/connect-ace/chatbots/14002/sessions-table/` on 2026-12-01 right after the live
 * check started session b8efea54-… (pk 295540).
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  chatSessionPagePath,
  chatStartBody,
  CoachChatApiError,
  sendCoachTurn,
  sessionPkFromSessionsTable,
  startCoachChat,
  type ChatRequest,
  type ChatResponse,
} from '../../lib/coach-chat-api.js';
import type { CoachStart } from '../../lib/coach-session-capture.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../..');

const START: CoachStart = {
  bot: 'b681ae47-5e4d-4c7d-b0bb-f9e90664bdd1',
  workerKey: '99999::w1',
  message_text: 'Hello! Is now a good time?',
  session_data: { coach_briefing: 'BRIEFING …', on_behalf_of: 'w1', qa_recipient: 'ace@dimagi-ai.com' },
};
const AUTH = { baseUrl: 'https://www.openchatstudio.com', csrfToken: 'csrf-abc' };

interface Call {
  method: string;
  path: string;
  headers: Record<string, string>;
  data: any;
}

function fake(responses: ChatResponse[]): { req: ChatRequest; calls: Call[] } {
  const calls: Call[] = [];
  const req: ChatRequest = async (method, p, init) => {
    calls.push({ method, path: p, headers: init?.headers ?? {}, data: init?.data });
    const r = responses.shift();
    if (!r) throw new Error(`unexpected call ${method} ${p}`);
    return r;
  };
  return { req, calls };
}

describe('startCoachChat', () => {
  it('POSTs /api/chat/start/ with CSRF, same-origin Referer, the version and the briefing as session_data', async () => {
    const { req, calls } = fake([{ status: 201, body: { session_id: 'sid-1', session_token: 'tok-1' } }]);
    const chat = await startCoachChat(req, AUTH, {
      chatbotPublicId: START.bot,
      versionNumber: 5,
      start: START,
      ocsLoginEmail: 'ace@dimagi-ai.com',
    });
    expect(chat).toEqual({ session_id: 'sid-1', session_token: 'tok-1' });
    expect(calls).toHaveLength(1);
    const [c] = calls;
    expect(c.method).toBe('POST');
    expect(c.path).toBe('/api/chat/start/');
    expect(c.headers['X-CSRFToken']).toBe('csrf-abc');
    expect(c.headers.Referer).toBe('https://www.openchatstudio.com/');
    expect(c.headers.Origin).toBe('https://www.openchatstudio.com');
    expect(c.headers.Authorization).toBeUndefined(); // the Chat API has no API-key auth
    expect(c.data).toEqual({
      chatbot_id: START.bot,
      version_number: 5,
      session_data: START.session_data,
      participant_remote_id: 'ace@dimagi-ai.com',
    });
  });

  it('fails loud on anything but 201 with a session id', async () => {
    const { req } = fake([{ status: 403, body: { error: 'You do not have access to this chatbot' } }]);
    await expect(
      startCoachChat(req, AUTH, { chatbotPublicId: START.bot, versionNumber: 5, start: START, ocsLoginEmail: 'x@y' }),
    ).rejects.toThrow(/HTTP 403.*do not have access/);
  });
});

describe('chatStartBody', () => {
  it('is exactly the ChatStartSessionRequest fields web mode needs', () => {
    expect(Object.keys(chatStartBody({ chatbotPublicId: 'c', versionNumber: 1, start: START, ocsLoginEmail: 'e' })).sort()).toEqual(
      ['chatbot_id', 'participant_remote_id', 'session_data', 'version_number'],
    );
  });
});

describe('sendCoachTurn', () => {
  it('sends with the session token, then polls the task until complete', async () => {
    const { req, calls } = fake([
      { status: 202, body: { task_id: 't-9', status: 'processing' } },
      { status: 200, body: { status: 'processing', message: null } },
      { status: 200, body: { status: 'complete', message: { role: 'ai', content: 'Hi Zebedee!' } } },
    ]);
    const reply = await sendCoachTurn(req, AUTH, {
      chat: { session_id: 'sid-1', session_token: 'tok-1' },
      message: 'Yes, now is fine.',
      versionNumber: 5,
      timeoutMs: 60_000,
      sleep: async () => {},
    });
    expect(reply).toBe('Hi Zebedee!');
    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual([
      'POST /api/chat/sid-1/message/',
      'GET /api/chat/sid-1/t-9/poll/',
      'GET /api/chat/sid-1/t-9/poll/',
    ]);
    expect(calls[0].headers['X-Session-Token']).toBe('tok-1');
    expect(calls[0].headers['X-CSRFToken']).toBe('csrf-abc');
    expect(calls[0].data).toEqual({ message: 'Yes, now is fine.', version_number: 5 });
    expect(calls[1].headers['X-Session-Token']).toBe('tok-1');
  });

  it('surfaces a task error instead of waiting out the timeout', async () => {
    const { req } = fake([
      { status: 202, body: { task_id: 't-1' } },
      { status: 500, body: { status: 'error', error: 'LLM failed' } },
    ]);
    await expect(
      sendCoachTurn(req, AUTH, {
        chat: { session_id: 's', session_token: null },
        message: 'm',
        versionNumber: 1,
        timeoutMs: 60_000,
        sleep: async () => {},
      }),
    ).rejects.toBeInstanceOf(CoachChatApiError);
  });
});

describe('sessionPkFromSessionsTable (real OCS rows, 2026-12-01)', () => {
  const html = fs.readFileSync(path.join(repo, 'test/fixtures/ocs/sessions-table-rows-2026-12-01.html'), 'utf8');

  it('maps the started session external id to its integer pk', () => {
    expect(sessionPkFromSessionsTable(html, 'b8efea54-dae6-47d7-a0b2-55efb8d957b2')).toBe(295540);
    expect(sessionPkFromSessionsTable(html, '883175a1-42e1-4ebc-aff0-1a90a5d56a89')).toBe(288134);
  });

  it('answers undefined for a session not on the page (negative control)', () => {
    expect(sessionPkFromSessionsTable(html, '00000000-0000-0000-0000-000000000000')).toBeUndefined();
  });

  it('builds the logged-in chat page path', () => {
    expect(chatSessionPagePath('connect-ace', 14002, 5, 295540)).toBe('/a/connect-ace/chatbots/14002/v/5/session/295540/');
  });
});

describe('the web-mode script and skill no longer use the deleted start', () => {
  const script = fs.readFileSync(path.join(repo, 'scripts/coach-capture-web.ts'), 'utf8');
  const skill = fs.readFileSync(path.join(repo, 'skills/coach-session-capture/SKILL.md'), 'utf8');

  it('the script starts through the Chat API and never PATCHes update_state', () => {
    expect(script).toContain('startCoachChat');
    expect(script).not.toMatch(/start_authed_web_session\/|update_state\//);
  });

  it('the skill describes the Chat API start and does not instruct the deleted view', () => {
    expect(skill).toContain('/api/chat/start/');
    expect(skill).not.toMatch(/starts an OCS web chat \(`start_authed_web_session`\)/);
    expect(skill).toContain('video_unavailable');
  });
});
