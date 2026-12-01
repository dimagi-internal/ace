/**
 * dimagi-internal/ace#1021 — the issue concluded "there is no OCS widget URL
 * to fetch", and both `ocs-agent-setup` and `ocs-widget-handoff-eval` were
 * written against that conclusion. It is wrong: an anonymous chat surface
 * exists, it is just none of the three paths that were probed.
 *
 * The probes were `/chatbots/embed/<public_id>/`, `/chat/<public_id>/` and
 * `/c/<public_id>/`. Read from source (dimagi/open-chat-studio, main):
 *
 *   config/urls.py:64          path("chatbots/", include("apps.chatbots.urls"))   # inside team_urlpatterns
 *   config/urls.py:88          path("a/<slug:team_slug>/", include(team_urlpatterns))
 *   apps/chatbots/urls.py:80   path("<uuid:experiment_id>/start/",
 *                                   views.start_chatbot_session_public,
 *                                   name="start_session_public")
 *
 * so the route is TEAM-SCOPED: `/a/<team_slug>/chatbots/<public_id>/start/`.
 * The `/chatbots/embed/…` flow really was deleted (2026-08-03, OCS #3540 —
 * `apps/experiments/urls.py` now maps it to `embed_flow_gone`), which is why
 * the issue's first probe 404s; the other two were never routes at all.
 *
 * Verified live 2026-08-14 against team `connect-ace`, bot
 * `f92d26f3-2dbe-4c4a-a9fd-7cb0d80fc099`, unauthenticated:
 *
 *   no cookie jar   → 302 then 404 at /s/<session>/chat/
 *   with cookie jar → 200, a live chat page
 *
 * Both are correct behaviour and the difference is the whole trap.
 * `start_session_public` CREATES a session and redirects, and `chatbot_chat`
 * is wrapped in `@verify_session_access_cookie` — so a cookieless probe
 * (curl without `-c/-b`) reads as 404 on a perfectly working bot. Any
 * liveness check must carry cookies through the redirect.
 *
 * One gate the URL depends on, from source (re-verified 2026-08-29, ace#1812):
 *   - the team's WEB channel must be enabled. `start_session_public` calls
 *     `_disabled_web_channel_response` first (OCS #4230,
 *     apps/experiments/views/experiment.py:263-274) and a disabled channel
 *     returns the 503 maintenance page for every bot on the team.
 *
 * Publishing is NOT a gate: the view resolves `resolve_published_or_working`,
 * so an unpublished bot serves its working version. The allowlist gate this
 * comment used to describe was deleted upstream in #4275 (ADR-0057).
 */
import { describe, it, expect } from 'vitest';
import * as chatUrl from '../../lib/ocs-public-chat-url.js';
import {
  isLegacyOcsStartUrl,
  isLegacyWebChatSunsetPast,
  isOcsPublicLinkUrl,
  LEGACY_WEB_CHAT_SUNSET_AT,
  legacyStartUrlSeverity,
} from '../../lib/ocs-public-chat-url.js';

/**
 * ace#3524 — OCS #4777 sunsets the legacy web chat: `LEGACY_WEB_CHAT_SUNSET_AT
 * = 2026-12-07 UTC` (apps/experiments/const.py:12, OCS commit 3cc3fa27); with
 * enforcement on, `/start/` answers 410 Gone (apps/experiments/sunsets.py:85-95).
 */
describe('the legacy /start/ builder is retired (ace#3524)', () => {
  it('the module no longer exports a /start/ URL builder', () => {
    expect((chatUrl as Record<string, unknown>).buildOcsPublicChatUrl).toBeUndefined();
  });

  it('pins the OCS sunset date', () => {
    expect(LEGACY_WEB_CHAT_SUNSET_AT.toISOString()).toBe('2026-12-07T00:00:00.000Z');
  });

  it('is WARN before the sunset and BLOCKER on/after it', () => {
    expect(isLegacyWebChatSunsetPast(new Date('2026-12-06T23:59:59Z'))).toBe(false);
    expect(legacyStartUrlSeverity(new Date('2026-12-06T23:59:59Z'))).toBe('WARN');
    expect(isLegacyWebChatSunsetPast(new Date('2026-12-07T00:00:00Z'))).toBe(true);
    expect(legacyStartUrlSeverity(new Date('2026-12-07T00:00:00Z'))).toBe('BLOCKER');
    expect(legacyStartUrlSeverity(new Date('2027-03-01T00:00:00Z'))).toBe('BLOCKER');
  });

  it('recognises the experiments/e/<id>/start/ shape too (both routes start_session_public serves)', () => {
    expect(isLegacyOcsStartUrl('https://www.openchatstudio.com/a/connect-ace/experiments/e/2b97652f-71cd-4da3-a745-15c5df7a3916/start/')).toBe(true);
    expect(isLegacyOcsStartUrl('https://www.openchatstudio.com/a/connect-ace/experiments/e/2b97652f-71cd-4da3-a745-15c5df7a3916/')).toBe(false);
  });
});

describe('the skills no longer say the surface does not exist (#1021)', () => {
  const read = async (p: string) =>
    (await import('node:fs')).readFileSync(
      new URL(`../../${p}`, import.meta.url).pathname,
      'utf8',
    );

  it('ocs-agent-setup names the working public route', async () => {
    const src = await read('skills/ocs-agent-setup/SKILL.md');
    expect(src).toMatch(/chatbots\/<public_id>\/start\//);
    expect(src, 'the retired claim must be gone').not.toMatch(
      /there's no standalone embed page/i,
    );
  });

  it('ocs-widget-handoff-eval probes the real route, with cookies', async () => {
    const src = await read('skills/ocs-widget-handoff-eval/SKILL.md');
    expect(src).toMatch(/start\//);
    expect(src, 'a cookieless probe reads 404 on a working bot').toMatch(/cookie/i);
  });
});

describe('public link vs legacy start page (OCS #4792 / #4209)', () => {
  const LINK = 'https://www.openchatstudio.com/c/LMWhMNSsxfzJJEoxXJwce8R3ixYZW-Q6/';
  const START = 'https://www.openchatstudio.com/a/connect-ace/chatbots/2b97652f-71cd-4da3-a745-15c5df7a3916/start/';
  it('recognises the public link, and only it', () => {
    expect(isOcsPublicLinkUrl(LINK)).toBe(true);
    expect(isOcsPublicLinkUrl(START)).toBe(false);
    expect(isOcsPublicLinkUrl('https://www.openchatstudio.com/c/abc/')).toBe(false);
    expect(isOcsPublicLinkUrl('https://www.openchatstudio.com/a/connect-ace/chatbots/14296/')).toBe(false);
  });
  it('recognises the legacy start page, and only it', () => {
    expect(isLegacyOcsStartUrl(START)).toBe(true);
    expect(isLegacyOcsStartUrl(LINK)).toBe(false);
  });
});
