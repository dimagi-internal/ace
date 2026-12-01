/**
 * Coach QA web mode over OCS's Chat API (ace#3353).
 *
 * dimagi/open-chat-studio#4777 (merged 2026-10-26) deleted `start_authed_web_session`,
 * the view web mode used to start a logged-in web chat, so every start 404s. This is
 * the replacement, built only on surfaces OCS still serves (read from OCS source at
 * 3cc3fa27, 2026-12-01):
 *
 *   - `POST /api/chat/start/` (apps/api/views/chat.py `chat_start_session`). Its auth
 *     classes are OAuth client-credentials, Django SESSION and embed key; there is no
 *     API-key auth, so ACE calls it with its OCS browser session. DRF's
 *     SessionAuthentication enforces CSRF for a logged-in caller, hence the
 *     `X-CSRFToken` header (the `csrftoken` cookie's value) plus `Referer`/`Origin`
 *     on the OCS origin.
 *   - `version_number` is honoured only for an authenticated TEAM MEMBER
 *     (`_check_start_session_access`), and `session_data` becomes the session's
 *     `state` only for an authenticated, non-public caller (`_apply_session_data`) —
 *     an anonymous embed-key start drops it silently. That is why this path uses the
 *     logged-in session rather than an embed key: the Coach reads
 *     `{session_state.coach_briefing}` on every turn.
 *   - For an authenticated caller `participant_remote_id` MUST equal the user's email
 *     (`_resolve_participant` answers 400 otherwise).
 *   - Turns: `POST /api/chat/<sid>/message/` → `{task_id}`, then
 *     `GET /api/chat/<sid>/<task_id>/poll/` until `status: complete`. Both accept the
 *     `X-Session-Token` the start returns (`SessionAccessPermission`).
 *
 * The browser page for such a session is `chatbot_chat_session`
 * (`/a/<team>/chatbots/<experiment pk>/v/<n>/session/<session pk>/`), which carries
 * RFC 8594 sunset HEADERS only (`@sunset`, not the 410-ing `@sunset_view`) and needs
 * the session's INTEGER pk and `participant.user == request.user`. No API returns that
 * pk; the chatbot's sessions table (`/a/<team>/chatbots/<pk>/sessions-table/`) renders
 * each row as `<tr id="record-<session pk>" data-redirect-url=".../s/<external_id>/view/">`
 * (config/settings.py `DJANGO_TABLES2_ROW_ATTRS`), newest activity first.
 *
 * Pure: every HTTP call goes through an injected `ChatRequest`, so the request shapes
 * are unit-tested without a network (test/lib/coach-chat-api.test.ts).
 */
import type { CoachStart } from './coach-session-capture.js';

export interface ChatResponse {
  status: number;
  body: any;
}

/** One HTTP call as the logged-in OCS browser session makes it (cookies are the caller's). */
export type ChatRequest = (
  method: 'GET' | 'POST',
  path: string,
  init?: { headers?: Record<string, string>; data?: unknown },
) => Promise<ChatResponse>;

export interface ChatAuth {
  /** OCS origin, e.g. https://www.openchatstudio.com (no trailing slash). */
  baseUrl: string;
  /** The `csrftoken` cookie of the logged-in OCS session. */
  csrfToken: string;
}

export class CoachChatApiError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CoachChatApiError';
  }
}

/** The headers a session-authenticated unsafe request needs to pass Django's CSRF check. */
export function sessionWriteHeaders(auth: ChatAuth, sessionToken?: string): Record<string, string> {
  const h: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-CSRFToken': auth.csrfToken,
    Referer: `${auth.baseUrl}/`,
    Origin: auth.baseUrl,
  };
  if (sessionToken) h['X-Session-Token'] = sessionToken;
  return h;
}

/** The `POST /api/chat/start/` body for one Coach start (ChatStartSessionRequest). */
export function chatStartBody(args: {
  chatbotPublicId: string;
  versionNumber: number;
  start: CoachStart;
  ocsLoginEmail: string;
}) {
  return {
    chatbot_id: args.chatbotPublicId,
    version_number: args.versionNumber,
    // The whole start's session_data becomes the session state, exactly as Labs'
    // trigger_bot start writes it on mobile — the briefing is in place before turn 1.
    session_data: args.start.session_data,
    participant_remote_id: args.ocsLoginEmail,
  };
}

export interface StartedChat {
  session_id: string;
  session_token: string | null;
}

export async function startCoachChat(
  req: ChatRequest,
  auth: ChatAuth,
  args: Parameters<typeof chatStartBody>[0],
): Promise<StartedChat> {
  const res = await req('POST', '/api/chat/start/', {
    headers: sessionWriteHeaders(auth),
    data: chatStartBody(args),
  });
  if (res.status !== 201 || !res.body?.session_id) {
    throw new CoachChatApiError(`POST /api/chat/start/ -> HTTP ${res.status}: ${JSON.stringify(res.body).slice(0, 300)}`);
  }
  return { session_id: String(res.body.session_id), session_token: res.body.session_token ?? null };
}

/**
 * One worker turn: send, then poll the task until the Coach's reply is complete.
 * `sleep` is injected so tests do not wait.
 */
export async function sendCoachTurn(
  req: ChatRequest,
  auth: ChatAuth,
  args: {
    chat: StartedChat;
    message: string;
    versionNumber: number;
    timeoutMs: number;
    pollMs?: number;
    sleep?: (ms: number) => Promise<void>;
  },
): Promise<string> {
  const { chat } = args;
  const sleep = args.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const headers = sessionWriteHeaders(auth, chat.session_token ?? undefined);
  const sent = await req('POST', `/api/chat/${chat.session_id}/message/`, {
    headers,
    data: { message: args.message, version_number: args.versionNumber },
  });
  if (sent.status !== 202 || !sent.body?.task_id) {
    throw new CoachChatApiError(
      `POST /api/chat/${chat.session_id}/message/ -> HTTP ${sent.status}: ${JSON.stringify(sent.body).slice(0, 300)}`,
    );
  }
  const pollPath = `/api/chat/${chat.session_id}/${sent.body.task_id}/poll/`;
  const readHeaders: Record<string, string> = chat.session_token ? { 'X-Session-Token': chat.session_token } : {};
  const deadline = Date.now() + args.timeoutMs;
  while (Date.now() < deadline) {
    const p = await req('GET', pollPath, { headers: readHeaders });
    if (p.status === 200 && p.body?.status === 'complete' && typeof p.body?.message?.content === 'string') {
      return p.body.message.content;
    }
    if (p.status !== 200 || p.body?.status === 'error') {
      throw new CoachChatApiError(`GET ${pollPath} -> HTTP ${p.status}: ${JSON.stringify(p.body).slice(0, 300)}`);
    }
    await sleep(args.pollMs ?? 2000);
  }
  throw new CoachChatApiError(`no Coach reply within ${args.timeoutMs / 1000}s (task ${sent.body.task_id})`);
}

/**
 * The integer pk of the session whose external id is `externalId`, read from the
 * chatbot's sessions-table HTML. `undefined` when the row is not on the page.
 */
export function sessionPkFromSessionsTable(html: string, externalId: string): number | undefined {
  for (const m of html.matchAll(/<tr\b[^>]*>/g)) {
    const tag = m[0];
    const id = tag.match(/\bid="record-(\d+)"/)?.[1];
    const redirect = tag.match(/\bdata-redirect-url="([^"]*)"/)?.[1];
    if (id && redirect && redirect.includes(`/s/${externalId}/`)) return Number(id);
  }
  return undefined;
}

/** The logged-in full-page chat for a session (OCS `chatbots:chatbot_chat_session`). */
export function chatSessionPagePath(team: string, experimentPk: number, versionNumber: number, sessionPk: number): string {
  return `/a/${team}/chatbots/${experimentPk}/v/${versionNumber}/session/${sessionPk}/`;
}
