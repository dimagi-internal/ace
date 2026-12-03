/**
 * Photo answers. The connect_web MCP tools cannot answer an image question
 * ("not through MCP (photo upload)"), so photos go through connect-web's own
 * page API — `POST /connect-web/api/opportunities/<opp>/<app>/answer-media/`
 * (connect-labs connect_labs/connect_web/api.py `AnswerMediaView`) — as the
 * same labs user, on the form session the MCP tools opened. Labs keeps the
 * MCP's form tree current when the page API answers it (`_keep_tree`), so the
 * MCP submit sends the photo too.
 *
 * Auth is ACE's labs browser session (`~/.ace/labs-session.json`, written by
 * `bin/labs-walkthrough-login.ts` through `restoreLabsSession`). Labs keeps
 * its CSRF token in the session (CSRF_USE_SESSIONS), so it is read from the
 * form page's `csrfToken`.
 */
import { readFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { restoreLabsSession } from '../browser-sessions.js';
import { LABS } from './config.js';

const PHOTO_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'photos');

export function photoPath(name: string): string {
  return path.join(PHOTO_DIR, name);
}

export class MediaUploader {
  private sessionId?: string;
  private csrf = new Map<string, string>();

  /** Restore the labs browser session unconditionally (a precondition, not a probe). */
  restore(): void {
    restoreLabsSession();
    this.sessionId = undefined;
    this.csrf.clear();
  }

  private sid(): string {
    if (this.sessionId) return this.sessionId;
    const state = JSON.parse(readFileSync(path.join(os.homedir(), '.ace', 'labs-session.json'), 'utf8'));
    const c = (state.cookies as Array<{ name: string; domain: string; value: string }>).find(
      (x) => x.name === 'sessionid' && x.domain.includes('labs.connect.dimagi.com'),
    );
    if (!c) throw new Error('no labs sessionid in ~/.ace/labs-session.json after the restore');
    this.sessionId = c.value;
    return c.value;
  }

  private async token(opportunityId: string, appKind: string): Promise<string> {
    const key = `${opportunityId}/${appKind}`;
    const have = this.csrf.get(key);
    if (have) return have;
    // Asked for as a frame: with present mode on for this labs session (a presenter showing the
    // demo), the page itself is served, not present mode's phone shell (connect_web/present.py).
    const res = await fetch(`${LABS.baseUrl}/connect-web/opportunities/${opportunityId}/form/${appKind}/`, {
      headers: { Cookie: `sessionid=${this.sid()}`, 'Sec-Fetch-Dest': 'iframe' },
      redirect: 'manual',
    });
    const html = await res.text();
    const m = /"csrfToken":\s*"([^"]+)"/.exec(html);
    if (!m) throw new Error(`connect-web form page (${res.status}) carried no csrfToken — is the labs session signed in?`);
    this.csrf.set(key, m[1]);
    return m[1];
  }

  /**
   * Make Formplayer re-read the worker's cases from HQ now (connect-web's page
   * `sync`, `SyncView`). The MCP's form_open only resyncs when labs has not for
   * ten minutes (formplayer.py `SYNC_EVERY_SECONDS`), so a case closed in HQ
   * stays listed until then.
   */
  async sync(opportunityId: string, appKind: 'learn' | 'deliver'): Promise<void> {
    const csrf = await this.token(opportunityId, appKind);
    const res = await fetch(`${LABS.baseUrl}/connect-web/api/opportunities/${opportunityId}/${appKind}/sync/`, {
      method: 'POST',
      body: '{}',
      headers: { Cookie: `sessionid=${this.sid()}`, 'X-CSRFToken': csrf, Referer: LABS.connectWebUrl, 'Content-Type': 'application/json' },
    });
    if (res.status !== 200) throw new Error(`connect-web sync refused: HTTP ${res.status} ${(await res.text()).slice(0, 300)}`);
  }

  async answerPhoto(args: { opportunityId: string; appKind: 'learn' | 'deliver'; sessionId: string; ix: string; photo: string }): Promise<void> {
    const csrf = await this.token(args.opportunityId, args.appKind);
    const fd = new FormData();
    fd.set('session_id', args.sessionId);
    fd.set('ix', args.ix);
    fd.set('file', new Blob([readFileSync(photoPath(args.photo))], { type: 'image/jpeg' }), args.photo);
    const res = await fetch(`${LABS.baseUrl}/connect-web/api/opportunities/${args.opportunityId}/${args.appKind}/answer-media/`, {
      method: 'POST',
      body: fd,
      headers: { Cookie: `sessionid=${this.sid()}`, 'X-CSRFToken': csrf, Referer: LABS.connectWebUrl },
    });
    if (res.status !== 200) {
      throw new Error(`photo ${args.photo} on ${args.ix} refused: HTTP ${res.status} ${(await res.text()).slice(0, 300)}`);
    }
    const body = await res.json() as { errors?: unknown; status?: string };
    if (body.status === 'error') throw new Error(`photo ${args.photo} on ${args.ix} refused: ${JSON.stringify(body).slice(0, 300)}`);
  }
}
