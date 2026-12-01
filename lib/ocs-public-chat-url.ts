/**
 * The anonymous chat URL for a published OCS chatbot.
 *
 * ## The CURRENT route is the public link — `/c/<token>/` (2026-10-16)
 *
 * OCS is removing the legacy public chat page this file was written for
 * (dimagi/open-chat-studio#4209, "Remove public web chat"). When ACE reported a
 * bug on it (dimagi/open-chat-studio#4792, the blank greeting of ace#2992), OCS
 * answered that the page is being deprecated and pointed at the per-chatbot
 * **Public link** channel instead
 * (https://docs.openchatstudio.com/how-to/deploy_public_link_channel/).
 *
 * That link is `https://<ocs>/c/<widget_token>/` — NOT team-scoped, and NOT
 * something ACE can build: the token is minted by OCS when the channel is
 * created (`PublicChannelForm.clean`, `secrets.token_urlsafe(24)`). So ACE does
 * not assemble it; `ocs_ensure_public_link` creates the channel and returns the
 * URL OCS itself renders. Two differences from the legacy page matter:
 *   - it serves the PUBLISHED version only (an unpublished bot shows "This
 *     chatbot is not published yet."), so it is created after publishing;
 *   - it shows the chatbot's name above the chat and greets with the channel's
 *     own welcome message, so the blank-greeting bug does not apply.
 * Verified live 2026-10-16, connect-ace bot 14296: anonymous GET of its
 * `/c/<token>/` → 200, kiosk widget, chatbot name rendered.
 *
 * ACE no longer BUILDS a `/start/` URL at all (ace#3524): the builder that
 * lived here was retired. What remains is a recogniser (`isLegacyOcsStartUrl`)
 * so audits can flag a legacy URL that is still recorded somewhere.
 *
 * ## The legacy page has a sunset date (OCS #4777, ace#3524)
 *
 * Verified from OCS source at commit 3cc3fa27:
 *   - `LEGACY_WEB_CHAT_SUNSET_AT = 2026-12-07 UTC` (`apps/experiments/const.py:12`).
 *   - With the per-team flag `flag_sunset_legacy_web_chat_enforce` on after that
 *     date, `start_session_public` (`/a/<team>/chatbots/<uuid>/start/` AND
 *     `/a/<team>/experiments/e/<uuid>/start/`), `verify_public_chat_token`,
 *     `start_session_from_invite` and `chatbot_chat` answer **410 Gone**
 *     (`apps/experiments/sunsets.py:85-95`, `apps/utils/sunset.py:50-73`).
 *   - Before enforcement, `/start/` redirects to `/c/<token>/` ONLY when the bot
 *     has an enabled public-link channel and a published version.
 * The supported surfaces are the public link `/c/<token>/` (canonical host
 * only; always the LATEST PUBLISHED version) and the Chat API. ACE's checks
 * treat a `/start/`-only surface as WARN before the date and BLOCKER on/after
 * it (`legacyStartUrlSeverity`).
 *
 * ## The legacy route (history)
 *
 * Why this is code (dimagi-internal/ace#1021): ACE concluded that no such URL
 * exists and wrote two skills against that conclusion — `ocs-agent-setup`
 * stated "there's no standalone embed page, only the corner widget", and
 * `ocs-widget-handoff-eval` kept gating 25% of its score on fetching a page it
 * had been told was a 404. The consequence is that every ACE per-opp chatbot
 * looked unreachable outside the OCS admin UI.
 *
 * The conclusion came from probing three paths, none of which is the route:
 * `/chatbots/embed/<public_id>/`, `/chat/<public_id>/`, `/c/<public_id>/`.
 * From source (`dimagi/open-chat-studio`, main):
 *
 * ```
 * config/urls.py:64          path("chatbots/", include("apps.chatbots.urls"))  # inside team_urlpatterns
 * config/urls.py:88          path("a/<slug:team_slug>/", include(team_urlpatterns))
 * apps/chatbots/urls.py:80   path("<uuid:experiment_id>/start/",
 *                                 views.start_chatbot_session_public,
 *                                 name="start_session_public")
 * ```
 *
 * The route is TEAM-SCOPED. The embed flow really was deleted (2026-08-03, OCS
 * issue #3540 — `apps/experiments/urls.py` maps it to `embed_flow_gone`), which
 * is why the first probe 404s; the other two were never routes.
 *
 * ## The cookie trap — a working bot reads as 404 without one
 *
 * Verified live 2026-08-14, team `connect-ace`, bot
 * `f92d26f3-2dbe-4c4a-a9fd-7cb0d80fc099`, unauthenticated:
 *
 * ```
 * curl -L               → 302, then 404 at /a/<team>/chatbots/<id>/s/<session>/chat/
 * curl -L -c jar -b jar → 200, a live chat page
 * ```
 *
 * Both are correct. `start_session_public` CREATES a session and redirects,
 * and the chat view is wrapped in `@verify_session_access_cookie`, so a
 * cookieless probe drops the session cookie and the redirect target refuses
 * it. Any liveness check MUST carry cookies through the redirect — a plain
 * `curl -sI` is exactly the false negative that produced this issue.
 *
 * ## The gate the URL depends on
 *
 * There is exactly one, and it is NOT about publishing. Re-verified against
 * upstream `main` on 2026-08-29 (ace#1812):
 *
 * - **The team's WEB channel must be enabled.** `start_session_public` calls
 *   `_disabled_web_channel_response(request)` before rendering the consent
 *   form; if the team has an `ExperimentChannel` with `platform=WEB` and
 *   `enabled=False`, every chat URL for that team returns the maintenance
 *   page — **HTTP 503**, not a 404 — with the channel's `disabled_message`.
 *   Added by OCS #4230 (`apps/experiments/views/experiment.py:263-274`;
 *   `is_disabled` is `not self.enabled`, `apps/channels/models.py:342-344`).
 *   This is a team-wide admin kill-switch, so one toggle takes down the chat
 *   URL of EVERY ACE per-opp bot at once. `connect-ace` has such a channel
 *   (`connect-ace-web-channel`). A channel row that does not exist yet cannot
 *   be disabled, so its absence is not a refusal.
 *
 * **Publishing is NOT a gate.** The view resolves
 * `resolve_published_or_working(experiment)`, so an UNPUBLISHED bot serves its
 * working version here rather than 404ing. Publishing still decides WHICH
 * version answers; it does not decide whether the URL is on.
 *
 * Historical note, so nobody "restores" the old text: this comment used to
 * describe two publish-time allowlist gates. OCS deleted both in #4275
 * (ADR-0057, merged 2026-08-26); the symbols they named now return zero hits
 * repo-wide upstream. The stale claim was benign in direction — that gate only
 * ever loosened access — but it is what a future reader would have triaged a
 * real outage against. See ace#1812 for the retired names and the evidence.
 *
 * NOTE: this is the OCS half only. Connect genuinely has no per-opportunity
 * widget field to paste anything into — `#1021`'s second finding, which stands:
 * the `<open-chat-studio-widget>` on a Connect opportunity page is hard-coded
 * into the base template as ONE site-wide support bot (identical
 * `chatbot-id` / `embed-key` on the program page and on 404 pages).
 */

/**
 * An OCS public-link page: `https://<host>/c/<token>/`. The token is
 * `secrets.token_urlsafe(24)` — 32 URL-safe characters — so anything much
 * shorter is not one.
 */
export const OCS_PUBLIC_LINK_PATH_RE = /^\/c\/[A-Za-z0-9_-]{16,}\/?$/;

/** Is this OCS's current anonymous chat page (a public-link channel), as opposed to the console or the legacy `/start/` page? */
export function isOcsPublicLinkUrl(url: string): boolean {
  try {
    return OCS_PUBLIC_LINK_PATH_RE.test(new URL(url).pathname);
  } catch {
    return false;
  }
}

/**
 * Is this a LEGACY `/start/` page that OCS is sunsetting (#4209, #4777)? Both
 * route shapes `start_session_public` serves:
 * `/a/<team>/chatbots/<public_id>/start/` and `/a/<team>/experiments/e/<public_id>/start/`.
 * A RECOGNISER only — ACE never builds one (ace#3524).
 */
export function isLegacyOcsStartUrl(url: string): boolean {
  try {
    return /^\/a\/[^/]+\/(?:chatbots|experiments\/e)\/[^/]+\/start\/?$/.test(new URL(url).pathname);
  } catch {
    return false;
  }
}

/** OCS's `LEGACY_WEB_CHAT_SUNSET_AT` (`apps/experiments/const.py:12`, OCS #4777). */
export const LEGACY_WEB_CHAT_SUNSET_AT = new Date('2026-12-07T00:00:00Z');

/** Has the legacy web chat sunset date passed? `now` is injectable for tests. */
export function isLegacyWebChatSunsetPast(now: Date = new Date()): boolean {
  return now.getTime() >= LEGACY_WEB_CHAT_SUNSET_AT.getTime();
}

/**
 * How serious a surface whose only chat URL is a legacy `/start/` page is:
 * WARN before 2026-12-07 UTC (the page still redirects, if the bot has a
 * published version and a public link), BLOCKER on/after it (OCS answers
 * 410 Gone on any team with enforcement on).
 */
export function legacyStartUrlSeverity(now: Date = new Date()): 'WARN' | 'BLOCKER' {
  return isLegacyWebChatSunsetPast(now) ? 'BLOCKER' : 'WARN';
}

/** The one remedy every check names for a legacy `/start/` URL. */
export const LEGACY_START_URL_FIX =
  'run ocs_ensure_public_link (after ocs_publish_chatbot_version) and use its /c/<token>/ URL, recorded at products.ocs_chatbot.public_url';
