/**
 * Error text that is safe to print from a script holding a live session.
 *
 * A failed Playwright request (`context.request.get(...)` hitting a socket
 * hang-up, say) carries a "Call log:" listing every request header, `cookie`
 * and `authorization` included. That log is part of `error.message`, and
 * `error.stack` repeats it, so "print the message, not the error object" still
 * prints the session. On 2026-12-23 `bin/ace-labs-walkthrough-login` put a live
 * labs `sessionid` into a session transcript this way.
 *
 * Every login script prints failures through `safeErrorText`. *Enforced:*
 * `test/lib/safe-error.test.ts`, `test/bin/login-scripts-never-print-cookies.test.ts`.
 */

const ANSI = /\u001b\[[0-9;]*m/g;
const CALL_LOG = /\s*Call log:[\s\S]*$/;
const SECRET_HEADER =
  /^.*\b(?:cookie|set-cookie|authorization|proxy-authorization|x-csrftoken)["']?\s*:.*$/gim;
const SECRET_COOKIE =
  /\b(sessionid\w*|csrftoken|csrfmiddlewaretoken|formplayer_session)=[^\s;,"'&]+/gi;

/** The error's message without its call log, header lines or cookie values. */
export function safeErrorText(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  return raw
    .replace(ANSI, '')
    .replace(CALL_LOG, '')
    .replace(SECRET_HEADER, '[header removed]')
    .replace(SECRET_COOKIE, '$1=[REDACTED]')
    .trim();
}

/** Only the stack's `at …` frames: `stack` starts with the raw message. */
export function safeErrorFrames(err: unknown): string {
  const stack = err instanceof Error ? (err.stack ?? '') : '';
  return stack
    .split('\n')
    .filter((l) => /^\s+at .*:\d+:\d+\)?$/.test(l))
    .join('\n');
}
