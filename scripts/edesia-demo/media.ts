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

/** A photo under `photos/` (a name may carry a subfolder, e.g. `rutf-live/muac-112.jpg`). */
export function photoPath(name: string): string {
  return path.join(PHOTO_DIR, name);
}

export class MediaUploader {
  private sessionId?: string;
  private csrf?: string;

  /**
   * `checkoutHandle` names the reset's handled connect-web checkout: the page API
   * acts as it when the request carries `X-Connect-Web-Checkout`
   * (connect-labs#3478), as the MCP tools do with `checkout` (ace#3631).
   * Without it the page API would act as the labs user's default checkout, which
   * an agent never holds.
   */
  constructor(private checkoutHandle: () => string | null = () => null) {}

  private headers(extra: Record<string, string>): Record<string, string> {
    const h = this.checkoutHandle();
    return { Cookie: `sessionid=${this.sid()}`, ...(h ? { 'X-Connect-Web-Checkout': h } : {}), ...extra };
  }

  /** Restore the labs browser session unconditionally (a precondition, not a probe). */
  restore(): void {
    restoreLabsSession();
    this.sessionId = undefined;
    this.csrf = undefined;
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

  /**
   * The labs session's CSRF token (CSRF_USE_SESSIONS: one per session). Read
   * from connect-web's worker picker, which needs no checkout (a form page
   * redirects when the labs user's default checkout is empty, as it is for an
   * agent holding a handled one).
   */
  private async token(): Promise<string> {
    if (this.csrf) return this.csrf;
    const res = await fetch(`${LABS.connectWebUrl}workers/`, { headers: { Cookie: `sessionid=${this.sid()}`, 'Sec-Fetch-Dest': 'iframe' }, redirect: 'manual' });
    const html = await res.text();
    const m = /"csrfToken":\s*"([^"]+)"/.exec(html) ?? /name="csrfmiddlewaretoken"\s+value="([^"]+)"/.exec(html);
    if (!m) throw new Error(`connect-web (${res.status}) carried no CSRF token — is the labs session signed in?`);
    this.csrf = m[1];
    return m[1];
  }

  /**
   * Make Formplayer re-read the worker's cases from HQ now (connect-web's page
   * `sync`, `SyncView`). The MCP's form_open only resyncs when labs has not for
   * ten minutes (formplayer.py `SYNC_EVERY_SECONDS`), so a case closed in HQ
   * stays listed until then.
   */
  async sync(opportunityId: string, appKind: 'learn' | 'deliver'): Promise<void> {
    const csrf = await this.token();
    const res = await fetch(`${LABS.baseUrl}/connect-web/api/opportunities/${opportunityId}/${appKind}/sync/`, {
      method: 'POST',
      body: '{}',
      headers: this.headers({ 'X-CSRFToken': csrf, Referer: LABS.connectWebUrl, 'Content-Type': 'application/json' }),
    });
    if (res.status !== 200) throw new Error(`connect-web sync refused: HTTP ${res.status} ${(await res.text()).slice(0, 300)}`);
  }

  async answerPhoto(args: { opportunityId: string; appKind: 'learn' | 'deliver'; sessionId: string; ix: string; photo: string }): Promise<void> {
    const csrf = await this.token();
    const fd = new FormData();
    fd.set('session_id', args.sessionId);
    fd.set('ix', args.ix);
    fd.set('file', new Blob([readFileSync(photoPath(args.photo))], { type: 'image/jpeg' }), path.basename(args.photo));
    const res = await fetch(`${LABS.baseUrl}/connect-web/api/opportunities/${args.opportunityId}/${args.appKind}/answer-media/`, {
      method: 'POST',
      body: fd,
      headers: this.headers({ 'X-CSRFToken': csrf, Referer: LABS.connectWebUrl }),
    });
    if (res.status !== 200) {
      throw new Error(`photo ${args.photo} on ${args.ix} refused: HTTP ${res.status} ${(await res.text()).slice(0, 300)}`);
    }
    const body = await res.json() as { errors?: unknown; status?: string };
    if (body.status === 'error') throw new Error(`photo ${args.photo} on ${args.ix} refused: ${JSON.stringify(body).slice(0, 300)}`);
  }
}
