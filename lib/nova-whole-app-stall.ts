/**
 * Nova whole-app stall: tell an upstream performance regression from load,
 * cap the retries, and halt with the timings (dimagi-internal/ace#3717).
 *
 * ## Why this exists
 *
 * Nova commit a53a919e (voidcraft-labs/commcare-nova#1010, deployed
 * 2026-12-14) made every tool that analyses a WHOLE app (`upload_app_to_hq`,
 * `check_project_space_compatibility`, `compile_app`) roughly quadratic on
 * apps with case selections and child-case links. ACE's 22-form Coach Deliver
 * app had every whole-app call cut off after 411–618 s with undici
 * `terminated`. ACE read that as transient overload and retried for about 12
 * hours; each retry held a Nova instance for ~10 minutes, which slowed Nova
 * for everyone. Nova fixed it in 6da97d66 (voidcraft-labs/commcare-nova#1017,
 * 2026-12-15); the same `check_project_space_compatibility` now takes ~10 s.
 *
 * A connection cut off after MINUTES on a whole-app tool is not a network
 * blip. Retrying it cannot succeed and costs Nova capacity. So:
 *
 *   1. classify it (`NOVA_WHOLE_APP_STALL`) instead of treating it as transient;
 *   2. allow at most ONE retry;
 *   3. run a cheap discriminator — the same read-only tool on a SMALL app,
 *      timed — and halt with both timings and a ready issue body.
 *
 * The doctor canary `nova_whole_app_latency` (`scripts/probe-nova-latency.ts`)
 * is the other half: it catches the regression before a run reaches Phase 3.
 *
 * Pure apart from the injected `call`/`now`, so the classification and the
 * retry cap are unit-tested (`test/lib/nova-whole-app-stall.test.ts`).
 */

/** Nova tools whose cost scales with the whole app (they validate/expand every form). */
export const NOVA_WHOLE_APP_TOOLS = ['upload_app_to_hq', 'check_project_space_compatibility', 'compile_app'] as const;
export type NovaWholeAppTool = (typeof NOVA_WHOLE_APP_TOOLS)[number];

/**
 * A whole-app call cut off after this long is a stall, not a blip. Healthy
 * whole-app calls on ACE's largest app take ~10 s (2026-12-16); the regression
 * cut them off at 411–618 s. undici's default headers timeout is 300 s, so a
 * call through the default `fetch` that dies on that timeout also lands here.
 */
export const NOVA_WHOLE_APP_STALL_MIN_MS = 240_000;

/** The code of the refusal in `lib/nova-upload-ledger.ts`: no Nova call was made, so it is no Nova failure. */
export const NOVA_UPLOAD_REPEAT_REFUSED = 'NOVA_UPLOAD_REPEAT_REFUSED' as const;

const isRepeatRefused = (e: unknown) => (e as { code?: unknown } | null)?.code === NOVA_UPLOAD_REPEAT_REFUSED;

/** At most one retry of a stalled whole-app call (two attempts in total). */
export const NOVA_WHOLE_APP_MAX_RETRIES = 1;

/** The small-app discriminator call is capped so it cannot itself become a stall. */
export const NOVA_DISCRIMINATOR_TIMEOUT_MS = 120_000;

/** A small app answering within this is "Nova is responsive" → the slowness is the app. */
export const NOVA_DISCRIMINATOR_HEALTHY_MS = 60_000;

/** Doctor canary thresholds (`nova_whole_app_latency`). */
export const NOVA_LATENCY_WARN_MS = 60_000;
export const NOVA_LATENCY_FAIL_MS = 180_000;

export function isNovaWholeAppTool(tool: string): tool is NovaWholeAppTool {
  return (NOVA_WHOLE_APP_TOOLS as readonly string[]).includes(tool);
}

/** Flatten an error and its `cause` chain into one lower-case string. */
function errorText(e: unknown): string {
  const parts: string[] = [];
  let cur: any = e;
  for (let depth = 0; cur && depth < 5; depth++) {
    if (typeof cur === 'string') {
      parts.push(cur);
      break;
    }
    parts.push(String(cur.message ?? ''), String(cur.code ?? ''), String(cur.name ?? ''));
    cur = cur.cause;
  }
  return parts.join(' ').toLowerCase();
}

/**
 * Did the server (or a proxy, or our own client timeout) cut the connection
 * off rather than answer? Covers undici's `TypeError: terminated` (cause
 * `SocketError: other side closed`), header/body timeouts, socket resets, a
 * 502/503/504 from the load balancer in front of Nova, and an aborted call.
 * Deliberately NOT a tool-level rejection (`rejected the call`), a 4xx or a 429.
 */
export function isConnectionCutOff(e: unknown): boolean {
  if (isRepeatRefused(e)) return false;
  const t = errorText(e);
  if (/rejected the call|http 4\d\d|too many requests/.test(t)) return false;
  return /\bterminated\b|other side closed|und_err_socket|und_err_headers_timeout|und_err_body_timeout|headers timeout|body timeout|socket hang up|socket closed?|econnreset|fetch failed|http 50[234]|aborterror|operation was aborted|timeouterror/.test(
    t,
  );
}

export type NovaFailureKind = 'whole_app_stall' | 'cut_off_fast' | 'other';

export interface NovaFailureClass {
  kind: NovaFailureKind;
  /** True only for `whole_app_stall`: retrying is capped, then the discriminator runs. */
  stall: boolean;
}

/**
 * Classify one failed Nova call.
 *
 *   - `whole_app_stall` — a whole-app tool, cut off, after ≥ 4 minutes.
 *     Not transient: at most one retry, then discriminate and halt.
 *   - `cut_off_fast` — cut off quickly (or not a whole-app tool): an ordinary
 *     transient, retried by the caller's normal policy.
 *   - `other` — anything else (a rejection, auth, 429): the caller's policy.
 */
export function classifyNovaFailure(input: { tool: string; error: unknown; elapsedMs: number }): NovaFailureClass {
  if (!isConnectionCutOff(input.error)) return { kind: 'other', stall: false };
  if (isNovaWholeAppTool(input.tool) && input.elapsedMs >= NOVA_WHOLE_APP_STALL_MIN_MS) {
    return { kind: 'whole_app_stall', stall: true };
  }
  return { kind: 'cut_off_fast', stall: false };
}

export type NovaCallFn = (tool: string, args: Record<string, unknown>) => Promise<unknown>;

export interface DiscriminatorResult {
  /** `regression`: a small app answers fast, so the slowness is this app's size → upstream bug. */
  verdict: 'regression' | 'load' | 'inconclusive';
  /** What was timed as the baseline. */
  baseline: 'small_app' | 'get_hq_connection' | 'none';
  baselineAppId?: string;
  baselineMs?: number;
  baselineError?: string;
}

/**
 * Time ONE cheap read on a small app. With no small reference app configured,
 * fall back to `get_hq_connection` — it proves Nova is responsive, though not
 * that whole-app analysis is healthy, so the verdict is weaker (still never
 * "retry").
 */
export async function runDiscriminator(opts: {
  call: NovaCallFn;
  now: () => number;
  smallRefAppId?: string;
  domain?: string;
  timeoutMs?: number;
}): Promise<DiscriminatorResult> {
  const timeoutMs = opts.timeoutMs ?? NOVA_DISCRIMINATOR_TIMEOUT_MS;
  const useSmall = Boolean(opts.smallRefAppId && opts.domain);
  const baseline: DiscriminatorResult['baseline'] = useSmall ? 'small_app' : 'get_hq_connection';
  const t0 = opts.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const op = useSmall
      ? opts.call('check_project_space_compatibility', { app_id: opts.smallRefAppId!, domain: opts.domain! })
      : opts.call('get_hq_connection', {});
    await Promise.race([
      op,
      new Promise((_, rej) => {
        timer = setTimeout(() => rej(new Error(`discriminator timed out after ${timeoutMs / 1000}s`)), timeoutMs);
      }),
    ]);
    const ms = opts.now() - t0;
    return {
      verdict: ms <= NOVA_DISCRIMINATOR_HEALTHY_MS ? 'regression' : 'load',
      baseline,
      baselineAppId: useSmall ? opts.smallRefAppId : undefined,
      baselineMs: ms,
    };
  } catch (e) {
    return {
      verdict: 'load',
      baseline,
      baselineAppId: useSmall ? opts.smallRefAppId : undefined,
      baselineMs: opts.now() - t0,
      baselineError: (e as Error)?.message ?? String(e),
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

const s = (ms: number) => `${Math.round(ms / 100) / 10}s`;

/** The typed halt. `code` is what a skill branches on. */
export class NovaWholeAppStallError extends Error {
  readonly code = 'NOVA_WHOLE_APP_STALL' as const;
  constructor(
    readonly tool: string,
    readonly appId: string,
    readonly attemptsMs: number[],
    readonly lastError: string,
    readonly discriminator: DiscriminatorResult,
  ) {
    super(stallMessage(tool, appId, attemptsMs, discriminator));
    this.name = 'NovaWholeAppStallError';
  }

  /** A ready upstream issue body (voidcraft-labs/commcare-nova). */
  issueBody(): string {
    return stallIssueBody(this);
  }
}

export function stallMessage(tool: string, appId: string, attemptsMs: number[], d: DiscriminatorResult): string {
  const slow = s(Math.max(...attemptsMs));
  const head = `NOVA_WHOLE_APP_STALL: ${tool} on app ${appId} was cut off after ${attemptsMs.map(s).join(' and ')} (${attemptsMs.length} attempt(s)).`;
  if (d.verdict === 'regression') {
    const base =
      d.baseline === 'small_app'
        ? `${s(d.baselineMs!)} on a small app (${d.baselineAppId})`
        : `${s(d.baselineMs!)} for get_hq_connection; no small reference app configured (ACE_NOVA_SMALL_REF_APP_ID)`;
    return (
      `${head} Nova whole-app analysis is slow on this app (${slow} vs ${base}): an upstream regression, not load. ` +
      'Do not retry; file upstream (voidcraft-labs/commcare-nova) with the timings — issueBody() has the template.'
    );
  }
  return (
    `${head} Nova was slow on the baseline too (${d.baseline}${d.baselineMs !== undefined ? ` ${s(d.baselineMs)}` : ''}` +
    `${d.baselineError ? `, ${d.baselineError}` : ''}): Nova looks overloaded or down, not app-specific. ` +
    'Do not retry in a loop; wait, run /ace:doctor (nova_whole_app_latency), and retry once it is green.'
  );
}

export function stallIssueBody(e: {
  tool: string;
  appId: string;
  attemptsMs: number[];
  lastError: string;
  discriminator: DiscriminatorResult;
}): string {
  const d = e.discriminator;
  return [
    `**Whole-app tool cut off on one app while small apps answer normally**`,
    '',
    `- Tool: \`${e.tool}\``,
    `- App: \`${e.appId}\` (forms with case selections / child-case links?: <fill in>)`,
    `- Attempts: ${e.attemptsMs.map(s).join(', ')} — each ended with \`${e.lastError.slice(0, 200)}\``,
    `- Baseline: ${d.baseline === 'small_app' ? `\`check_project_space_compatibility\` on small app \`${d.baselineAppId}\`` : `\`${d.baseline}\``} → ${d.baselineMs !== undefined ? s(d.baselineMs) : 'n/a'}${d.baselineError ? ` (${d.baselineError})` : ''}`,
    `- Observed at: ${new Date().toISOString()}`,
    '',
    '**Expected:** whole-app analysis on this app completes in seconds (it did before <last good date/commit>).',
    '',
    '**Suspected:** a recent change made whole-app analysis super-linear in app size for this app shape ' +
      '(prior instance: voidcraft-labs/commcare-nova#1010 → fixed by #1017). A sanitized persisted blueprint can be shared on request.',
    '',
    'ACE has stopped retrying (each attempt holds an instance for minutes).',
  ].join('\n');
}

export interface WholeAppCallOptions {
  call: NovaCallFn;
  now?: () => number;
  /** Small reference app for the discriminator (`ACE_NOVA_SMALL_REF_APP_ID`). */
  smallRefAppId?: string;
  /** Project space for the discriminator's compatibility check (`ACE_HQ_DOMAIN`). */
  domain?: string;
  /** Override the retry cap — clamped to `NOVA_WHOLE_APP_MAX_RETRIES`. */
  maxRetries?: number;
  /** Ordinary transient (`cut_off_fast`) retries — default 2, unchanged policy. */
  maxFastRetries?: number;
  sleep?: (ms: number) => Promise<void>;
}

/**
 * Call a whole-app Nova tool with the stall policy: at most ONE retry of a
 * stall, then the discriminator, then `NovaWholeAppStallError`. A fast
 * cut-off keeps the ordinary short retry; any other error is rethrown as-is.
 */
export async function callNovaWholeApp(
  tool: string,
  args: Record<string, unknown>,
  opts: WholeAppCallOptions,
): Promise<unknown> {
  const now = opts.now ?? Date.now;
  const sleep = opts.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  const maxStallRetries = Math.min(opts.maxRetries ?? NOVA_WHOLE_APP_MAX_RETRIES, NOVA_WHOLE_APP_MAX_RETRIES);
  const maxFast = opts.maxFastRetries ?? 2;
  const stalls: number[] = [];
  let lastStall = '';
  let fast = 0;
  for (;;) {
    const t0 = now();
    try {
      return await opts.call(tool, args);
    } catch (e) {
      const elapsedMs = now() - t0;
      const c = classifyNovaFailure({ tool, error: e, elapsedMs });
      // The record says an earlier process already used up the retry: after a stall here, time the baseline.
      const refused = isRepeatRefused(e);
      if (c.kind === 'whole_app_stall' || (refused && stalls.length > 0)) {
        if (!refused) {
          stalls.push(elapsedMs);
          lastStall = (e as Error)?.message ?? String(e);
          if (stalls.length <= maxStallRetries) continue;
        }
        const discriminator = await runDiscriminator({
          call: opts.call,
          now,
          smallRefAppId: opts.smallRefAppId,
          domain: opts.domain,
        });
        throw new NovaWholeAppStallError(
          tool,
          String(args.app_id ?? '?'),
          stalls,
          lastStall,
          discriminator,
        );
      }
      if (c.kind === 'cut_off_fast' && fast < maxFast) {
        fast++;
        await sleep(2000 * fast);
        continue;
      }
      throw e;
    }
  }
}

export type LatencyVerdict = 'pass' | 'warn' | 'fail';

/** Doctor canary verdict: WARN above 60 s, FAIL above 180 s (or on a cut-off/timeout). */
export function latencyVerdict(ms: number, errored = false): LatencyVerdict {
  if (errored || ms > NOVA_LATENCY_FAIL_MS) return 'fail';
  if (ms > NOVA_LATENCY_WARN_MS) return 'warn';
  return 'pass';
}
