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
 * Every script that holds a session prints failures through these helpers, and
 * the MCP servers clean every error result with `redactedJson` (ace#3778).
 * *Enforced:* `test/lib/safe-error.test.ts`,
 * `test/bin/login-scripts-never-print-cookies.test.ts`,
 * `test/mcp/tool-error-never-carries-session.test.ts`.
 */

const ANSI = /\u001b\[[0-9;]*m/g;
const CALL_LOG = /\s*Call log:[\s\S]*$/;
const HEADER_NAMES = 'cookie|set-cookie|authorization|proxy-authorization|x-csrftoken';
const SECRET_HEADER = new RegExp(`\\b(?:${HEADER_NAMES})["']?\\s*:.*$`, 'gim');
const SECRET_KEY = new RegExp(`^(?:${HEADER_NAMES})$`, 'i');
const SECRET_COOKIE =
  /\b(sessionid\w*|csrftoken|csrfmiddlewaretoken|formplayer_session)=[^\s;,"'&]+/gi;

/** Text without a Playwright call log, header values or cookie values. */
export function redactText(text: string): string {
  return text
    .replace(ANSI, '')
    .replace(CALL_LOG, '')
    .replace(SECRET_HEADER, '[header removed]')
    .replace(SECRET_COOKIE, '$1=[REDACTED]');
}

/** The error's message, cleaned by `redactText`. */
export function safeErrorText(err: unknown): string {
  const message = (err as { message?: unknown } | null | undefined)?.message;
  return redactText(typeof message === 'string' ? message : String(err)).trim();
}

/** `value` as indented JSON with every string in it, at any depth, cleaned. */
export function redactedJson(value: unknown): string {
  return JSON.stringify(
    value,
    (key, v) => {
      if (typeof v !== 'string') return v;
      return SECRET_KEY.test(key) ? '[REDACTED]' : redactText(v);
    },
    2,
  );
}

/** Only the stack's `at …` frames: `stack` starts with the raw message. */
export function safeErrorFrames(err: unknown): string {
  const stack = err instanceof Error ? (err.stack ?? '') : '';
  return stack
    .split('\n')
    .filter((l) => /^\s+at .*:\d+:\d+\)?$/.test(l))
    .join('\n');
}

/** Message plus stack frames: what a script prints instead of `err.stack`. */
export function safeErrorReport(err: unknown): string {
  return [safeErrorText(err), safeErrorFrames(err)].filter(Boolean).join('\n');
}
