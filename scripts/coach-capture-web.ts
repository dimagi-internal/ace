/**
 * Web mode of skills/coach-session-capture: hold one ACE Coach conversation through
 * OCS's Chat API, playing the worker from a scripted persona, and record OCS's own
 * logged-in chat page for that session.
 *
 *   npx tsx scripts/coach-capture-web.ts --preview <preview.json> --experiment-pk 14002 \
 *     --version 3 --persona agree --out <dir> [--turns <turns.json>] [--team connect-ace] [--ocs-login <email>]
 *
 * `--turns` is the opp's own worker script (a list for this persona, or an object
 * keyed by persona), authored from its PDD and app summary; without it the
 * programme-neutral `PERSONA_TURNS` default plays (ace#2804).
 *
 * `--preview` is Labs' own `start_ocs_outreach` preview; the start is built from it by
 * lib/coach-session-capture.ts `webStart` — the same `message_text` and `session_data`
 * mobile mode sends through Labs.
 *
 * How (ace#3353 — dimagi/open-chat-studio#4777 deleted `start_authed_web_session`, the
 * old start; the surfaces below are read from OCS source, see lib/coach-chat-api.ts):
 *   1. Sign in with ACE's OCS browser session (mcp/ocs/auth/playwright-session.ts —
 *      `~/.ace/ocs-session-<team>.json`, auto-relogin from OCS_USERNAME/PASSWORD).
 *   2. `POST /api/chat/start/` as that logged-in team member, with `version_number`
 *      and the start's `session_data` — OCS stores it as the session state, so
 *      `{session_state.coach_briefing}` is in place before the first message (no
 *      separate update_state call).
 *   3. Each persona line: `POST /api/chat/<sid>/message/` + poll the task.
 *   4. Video: OCS's logged-in chat page for the session (`chatbot_chat_session`),
 *      reloaded after every reply so it renders the conversation so far. It needs the
 *      session's integer pk, read from the chatbot's sessions table. If the page
 *      cannot be opened, the capture still completes and says so: `video: null` with
 *      `video_unavailable` in transcript.json — never a substitute recording.
 *
 * The ONE difference from mobile, which no OCS surface lets us remove: the Coach's
 * fixed opening (`message_text`) is not in this session's history — OCS has no way
 * to put a verbatim bot message into a Chat API session. transcript.json records the
 * opening as its first line (`opening_not_in_history: true`) and the worker's first
 * turn answers it, exactly as on the phone.
 *
 * Writes <out>/transcript.json, and <out>/video.webm + <out>/shots/NN.png when the page opened.
 */
import { chromium, type APIRequestContext } from 'playwright';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { parseArgs } from 'node:util';
import { loadPluginEnv } from '../lib/load-plugin-env.js';
import { findOverstatements } from '../lib/coach-briefing.js';
import {
  resolvePersonaTurns,
  topicsFromBriefing,
  webStart,
  type CoachStart,
  type OutreachPreview,
} from '../lib/coach-session-capture.js';
import {
  chatSessionPagePath,
  sendCoachTurn,
  sessionPkFromSessionsTable,
  startCoachChat,
  type ChatAuth,
  type ChatRequest,
} from '../lib/coach-chat-api.js';
import { PlaywrightSession } from '../mcp/ocs/auth/playwright-session.js';
import { extractPublicId } from '../mcp/ocs/backends/playwright.js';
import { safeErrorText } from '../lib/safe-error.js';

loadPluginEnv(import.meta.url);

const { values } = parseArgs({
  options: {
    preview: { type: 'string' },
    'ocs-login': { type: 'string' },
    'experiment-pk': { type: 'string' },
    version: { type: 'string' },
    persona: { type: 'string', default: 'agree' },
    turns: { type: 'string' },
    out: { type: 'string' },
    team: { type: 'string' },
    'reply-timeout-s': { type: 'string', default: '120' },
  },
});
if (!values.preview || !values['experiment-pk'] || !values.version || !values.out) {
  throw new Error('--preview, --experiment-pk, --version and --out are required');
}
const persona = values.persona as string;
const { turns, source: turnsSource } = resolvePersonaTurns(
  persona,
  values.turns ? JSON.parse(fs.readFileSync(values.turns, 'utf8')) : undefined,
);
const ocsLogin = values['ocs-login'] ?? process.env.OCS_USERNAME;
if (!ocsLogin) throw new Error('no --ocs-login and OCS_USERNAME is unset');
const start: CoachStart = webStart(JSON.parse(fs.readFileSync(values.preview, 'utf8')) as OutreachPreview, ocsLogin);
const baseUrl = (process.env.OCS_BASE_URL ?? 'https://www.openchatstudio.com').replace(/\/$/, '');
const team = values.team ?? process.env.OCS_TEAM_SLUG;
const apiToken = process.env.OCS_API_TOKEN;
if (!team) throw new Error('no --team and OCS_TEAM_SLUG is unset');
if (!apiToken) throw new Error('OCS_API_TOKEN is unset (plugin .env)');
const experimentPk = Number(values['experiment-pk']);
const versionNumber = Number(values.version);
const replyTimeoutMs = Number(values['reply-timeout-s']) * 1000;
const out = path.resolve(values.out);
fs.mkdirSync(path.join(out, 'shots'), { recursive: true });

/** The REST session read (API key) — state + participant_data, same as `ocs_get_session`. */
async function readSession(sessionId: string): Promise<any> {
  const res = await fetch(`${baseUrl}/api/sessions/${sessionId}/`, { headers: { Authorization: `Bearer ${apiToken}` } });
  const text = await res.text();
  if (!res.ok) throw new Error(`GET /api/sessions/${sessionId}/ -> HTTP ${res.status}: ${text.slice(0, 300)}`);
  return JSON.parse(text);
}

function requestVia(api: APIRequestContext): ChatRequest {
  return async (method, p, init) => {
    const res = await api.fetch(p, { method, headers: init?.headers, data: init?.data, maxRedirects: 0 });
    const text = await res.text();
    let body: unknown = text;
    try {
      body = text ? JSON.parse(text) : {};
    } catch {
      /* non-JSON (e.g. an HTML login page) — keep the text for the error */
    }
    return { status: res.status(), body };
  };
}

async function main() {
  // Sign in (or reuse/refresh the saved login) through the OCS MCP's own session helper.
  const auth = new PlaywrightSession({
    baseUrl,
    teamSlug: team!,
    username: process.env.OCS_USERNAME,
    password: process.env.OCS_PASSWORD,
  });
  const authCtx = await auth.getContext();
  const storageState = await authCtx.storageState();
  const csrfToken = auth.getCsrfToken();
  await auth.close();

  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    storageState,
    baseURL: baseUrl,
    viewport: { width: 430, height: 860 },
    recordVideo: { dir: out, size: { width: 430, height: 860 } },
  });
  const page = await context.newPage();
  const req = requestVia(context.request);
  const chatAuth: ChatAuth = { baseUrl, csrfToken };
  let pageOpened = false;
  let videoUnavailable: string | null = null;
  try {
    const home = await context.request.get(`/a/${team}/chatbots/${experimentPk}/`, { maxRedirects: 0 });
    if (home.status() !== 200) throw new Error(`GET chatbot ${experimentPk} home -> HTTP ${home.status()}`);
    const chatbotPublicId = extractPublicId(await home.text());
    if (!chatbotPublicId) throw new Error(`no public id on chatbot ${experimentPk}'s home page (template drift?)`);

    const chat = await startCoachChat(req, chatAuth, {
      chatbotPublicId,
      versionNumber,
      start,
      ocsLoginEmail: ocsLogin!,
    });
    const before = await readSession(chat.session_id);
    if (before.state?.coach_briefing !== start.session_data.coach_briefing) {
      throw new Error('the started session state does not carry the briefing (session_data was not applied)');
    }

    // The page, if OCS will serve it for this session.
    const table = await context.request.get(`/a/${team}/chatbots/${experimentPk}/sessions-table/`, { maxRedirects: 0 });
    const sessionPk = table.status() === 200 ? sessionPkFromSessionsTable(await table.text(), chat.session_id) : undefined;
    const chatPath = sessionPk ? chatSessionPagePath(team!, experimentPk, versionNumber, sessionPk) : null;
    if (!chatPath) {
      videoUnavailable = `session ${chat.session_id} not found in the sessions table (HTTP ${table.status()})`;
    } else {
      const resp = await page.goto(chatPath);
      if (resp?.status() === 200 && !page.url().includes('/accounts/login')) {
        pageOpened = true;
        await page.screenshot({ path: path.join(out, 'shots', '00-start.png') });
      } else {
        videoUnavailable = `${chatPath} -> HTTP ${resp?.status()} (${page.url()})`;
      }
    }

    const transcript: Array<{ role: string; content: string; at: string }> = [
      { role: 'ai (opening, sent by Labs on mobile; not in this session’s history)', content: start.message_text, at: new Date().toISOString() },
    ];
    for (const [i, turn] of turns.entries()) {
      transcript.push({ role: 'worker', content: turn, at: new Date().toISOString() });
      const reply = await sendCoachTurn(req, chatAuth, { chat, message: turn, versionNumber, timeoutMs: replyTimeoutMs });
      transcript.push({ role: 'coach', content: reply, at: new Date().toISOString() });
      if (pageOpened) {
        // The page renders the session's history server-side; reload to show this turn.
        await page.reload();
        await page.waitForTimeout(1500);
        await page.screenshot({ path: path.join(out, 'shots', `${String(i + 1).padStart(2, '0')}-turn.png`) });
      }
    }

    const final = await readSession(chat.session_id);
    const overstatements = findOverstatements(
      transcript.filter((t) => t.role === 'coach').map((t) => t.content),
      topicsFromBriefing(start.session_data.coach_briefing),
    );
    const chatUrl = pageOpened && chatPath ? `${baseUrl}${chatPath}` : null;
    fs.writeFileSync(
      path.join(out, 'transcript.json'),
      JSON.stringify(
        {
          mode: 'web',
          started_via: 'POST /api/chat/start/',
          persona,
          turns_source: turnsSource,
          session_id: chat.session_id,
          chat_url: chatUrl,
          video: pageOpened ? 'video.webm' : null,
          video_unavailable: videoUnavailable,
          opening_not_in_history: true,
          start,
          transcript,
          state: final.state,
          participant_data: final.participant_data,
          overstatements,
        },
        null,
        2,
      ),
    );
    console.log(
      JSON.stringify({
        session_id: chat.session_id,
        chat_url: chatUrl,
        video: pageOpened,
        video_unavailable: videoUnavailable,
        turns: turns.length,
        briefing_in_state: true,
        task_status: final.participant_data?.chatbot_task_status,
        overstatements: overstatements.length,
      }),
    );
  } finally {
    const video = page.video();
    await context.close();
    if (video) {
      const recorded = await video.path();
      if (pageOpened) fs.renameSync(recorded, path.join(out, 'video.webm'));
      else fs.rmSync(recorded, { force: true });
    }
    await browser.close();
  }
}

main().catch((e) => {
  console.error(safeErrorText(e));
  process.exit(1);
});
