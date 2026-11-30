/**
 * Validate / play a CommCare CCZ via upstream `commcare-cli.jar`.
 *
 * Two modes, with different coverage:
 *
 *   - **`validate`** — `java -jar commcare-cli.jar validate <ccz>`. Runs
 *     CCZ unzip + suite/profile/XForm parse + static reference integrity.
 *     Fast (<2s). Catches parser-class defects (malformed XML, missing
 *     namespaces, structurally broken CCZs).
 *
 *   - **`play`** — `java -jar commcare-cli.jar play <ccz> -r <restore.xml>`.
 *     Boots the CommCare app in CLI mode, navigates to a target form
 *     (default: first menu → first module → first form), and triggers
 *     form-init. **This is where runtime XPath binding errors surface**
 *     (`XPathTypeMismatchException` from `FormDef.initAllTriggerables` →
 *     `Recalculate.eval` chain) — including the canonical bednet bug class
 *     where `connect.deliver_unit.entity_id` references a session datum
 *     that resolves to nothing at form-init time. Slower (~5-10s).
 *
 * Reproducer for the play-mode class: `bednet-spot-check/20260525-1405`
 * Phase 6 — Deliver app's `entity_id: #case/case_name` substitution passed
 * every static gate (Nova `validate_app`, CCHQ `make_build`, CCHQ release,
 * `commcare-cli validate`) then failed at form-init via `play` (and on the
 * Android device with "A part of your application is invalid"). See
 * `docs/learnings/2026-05-25-bednet-smoke-phase6-install-rejection.md`.
 *
 * Pure-side parsers (`parseValidatorOutput`, `parsePlayOutput`) are exposed
 * separately so unit tests can exercise log shapes without spawning Java.
 */

import { spawn, spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { unzipSync, strFromU8 } from 'fflate';

/**
 * Candidate Java paths probed by `resolveJavaPath()` when nothing more
 * specific is supplied. Exported for tests. Ordered most-specific →
 * least-specific so a pinned JDK (`openjdk@17`) is preferred over the
 * "current" symlink (`openjdk`).
 *
 * The macOS `/usr/bin/java` stub is intentionally NOT on this list —
 * it always exists but spawns a non-JRE error when invoked. Plain
 * `java` is probed via PATH separately (see `resolveJavaPath`).
 */
export const JAVA_CANDIDATE_PATHS: readonly string[] = [
  '/opt/homebrew/opt/openjdk@17/bin/java',
  '/opt/homebrew/opt/openjdk@21/bin/java',
  '/opt/homebrew/opt/openjdk@25/bin/java',
  '/opt/homebrew/opt/openjdk/bin/java',
  '/opt/homebrew/bin/java',
  '/usr/local/opt/openjdk@17/bin/java',
  '/usr/local/opt/openjdk@21/bin/java',
  '/usr/local/opt/openjdk@25/bin/java',
  '/usr/local/opt/openjdk/bin/java',
  '/usr/local/bin/java',
];

/**
 * Returns true when invoking `binary -version` produces a real JRE.
 *
 * The macOS `/usr/bin/java` shim exists by default on every Mac but
 * spawns "The operation couldn't be completed. Unable to locate a
 * Java Runtime." with exit code 1 when no JDK is installed. A real
 * JRE exits 0 and writes its version banner to stderr (Java convention).
 *
 * Probe rule: exit code 0 AND stderr contains either `version` or
 * `openjdk` (case-insensitive). Both checks needed — the stub exits 1
 * AND emits the wrong banner; a real JRE exits 0 AND emits the
 * version banner. Either alone leaves a false-positive class.
 *
 * Bounded by a 4-second timeout (default) so a wedged JVM doesn't hang
 * the resolver. JDK 17+ cold-start is <2s on every machine we've measured.
 * `timeoutMs` is a parameter so a test's fake binary can run under
 * full-suite load without the 4s kill turning a pass into a flake
 * (ace#2926); production callers keep the default.
 */
export function javaProbeWorks(binary: string, timeoutMs = 4_000): boolean {
  try {
    const res = spawnSync(binary, ['-version'], {
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: timeoutMs,
      encoding: 'utf8',
    });
    if (res.error || res.status !== 0) return false;
    const banner = `${res.stdout ?? ''}\n${res.stderr ?? ''}`;
    return /version|openjdk/i.test(banner);
  } catch {
    return false;
  }
}

/**
 * Resolve a working Java binary path, or `undefined` if none found.
 *
 * Order:
 *   1. Explicit `explicit` arg (caller-pinned path; not probed — caller
 *      asserts the path is good).
 *   2. `$ACE_JAVA_BIN` env var (operator-pinned absolute path; not probed).
 *   3. `/usr/libexec/java_home`-derived path on macOS (the canonical
 *      Apple-blessed JDK pointer; probed).
 *   4. Plain `java` from `$PATH` — probed via `java -version` so the
 *      macOS stub at `/usr/bin/java` (which is on every Mac by default
 *      but spawns an "install Java" prompt) doesn't false-positive.
 *   5. Common homebrew + JDK install locations (probed; see
 *      `JAVA_CANDIDATE_PATHS`).
 *
 * The function is intentionally synchronous + does at most ~12
 * `spawnSync('java -version')` calls, each capped at 4s. In the warm
 * `java`-on-PATH case it returns in <100ms. In the absolute-worst
 * case (no Java anywhere) it returns `undefined` in ~5s.
 *
 * Reproducer: bednet-spot-check 20260525-2022 Phase 3 step 2.8 hit
 * "Unable to locate a Java Runtime" on a Mac that DOES have homebrew
 * openjdk@17 installed — because the MCP subprocess's PATH didn't
 * include `/opt/homebrew/opt/openjdk@17/bin`. This resolver finds
 * the homebrew JDK regardless of PATH so Phase 3's structural-smoke
 * gate is actually wired on a stock dev machine.
 */
// Cache for the auto-discovered JDK. Discovery is process-stable but does up
// to ~10 `spawnSync` probes (4s timeout each on a miss); app-release-qa calls
// commcare-cli several times per run (validate + one play per module), so
// without this each call re-pays the full probe. Only the auto-discovery
// branch is cached — an explicit arg / `ACE_JAVA_BIN` always wins and is cheap.
let _discoveredJava: { resolved: boolean; value: string | undefined } = {
  resolved: false,
  value: undefined,
};

/** Test-only: clear the auto-discovery cache so a test can re-probe. */
export function __resetJavaPathCache(): void {
  _discoveredJava = { resolved: false, value: undefined };
}

export function resolveJavaPath(explicit?: string): string | undefined {
  if (explicit && explicit.length > 0) return explicit;
  const envBin = process.env.ACE_JAVA_BIN;
  if (envBin && envBin.length > 0) return envBin;
  if (_discoveredJava.resolved) return _discoveredJava.value;
  const value = _discoverJavaPath();
  _discoveredJava = { resolved: true, value };
  return value;
}

function _discoverJavaPath(): string | undefined {
  // macOS java_home — Apple's canonical "current JDK" pointer.
  if (process.platform === 'darwin') {
    try {
      const res = spawnSync('/usr/libexec/java_home', [], {
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: 4_000,
        encoding: 'utf8',
      });
      if (!res.error && res.status === 0) {
        const home = (res.stdout ?? '').trim();
        if (home) {
          const candidate = path.join(home, 'bin', 'java');
          if (javaProbeWorks(candidate)) return candidate;
        }
      }
    } catch {
      // fall through
    }
  }

  // Plain `java` on PATH — probed because macOS's `/usr/bin/java`
  // stub claims to exist but doesn't work without a real JDK.
  if (javaProbeWorks('java')) return 'java';

  // Common per-platform install paths.
  for (const candidate of JAVA_CANDIDATE_PATHS) {
    if (javaProbeWorks(candidate)) return candidate;
  }

  return undefined;
}

export interface CommCareCliValidateOptions {
  /** Path to the CCZ file to validate. Must exist and be non-empty. */
  cczPath: string;
  /** Path to commcare-cli.jar (built via `./gradlew cliJar` in dimagi/commcare-core). */
  jarPath: string;
  /** Optional Java executable (default `java` — must resolve to JDK 17+ on PATH). */
  javaPath?: string;
  /** Spawn timeout in ms. Default 60000. Bednet-scale CCZs validate in <2s; long timeouts surface a stuck JVM. */
  timeoutMs?: number;
  /** Test seam: replaces `child_process.spawn` (ace#2988). */
  spawnImpl?: CliSpawn;
}

export type CommCareCliValidateVerdict = 'pass' | 'fail';

export interface CommCareCliValidateResult {
  verdict: CommCareCliValidateVerdict;
  exit_code: number;
  /** Failing resource descriptor extracted from stderr/stdout (e.g. `jr://resource/modules-0/forms-0.xml`). */
  failed_resource?: string;
  /** Parser/installer error message (e.g. `XFormParseException: <msg>`). */
  parser_message?: string;
  /** Raw stdout (trimmed; truncated to MAX_LOG_CHARS). */
  stdout: string;
  /** Raw stderr (trimmed; truncated to MAX_LOG_CHARS). */
  stderr: string;
  /** Spawn timeout applied (ms). */
  timeout_ms: number;
  /** True when the spawn timed out before clean exit. */
  timed_out: boolean;
  /** Set when the helper killed the JVM for runaway output (ace#2988). */
  killed_reason?: CliKillReason;
}

export type CommCareCliInputErrorKind =
  | 'ccz_not_found'
  | 'ccz_empty'
  | 'jar_not_found'
  | 'java_not_found';

export class CommCareCliInputError extends Error {
  constructor(public readonly kind: CommCareCliInputErrorKind, public readonly path: string) {
    super(`commcare-cli input error: ${kind} (${path})`);
    this.name = 'CommCareCliInputError';
  }
}

// ============================================================================
// Bounded output capture (dimagi-internal/ace#2988)
// ============================================================================

/**
 * Chars of each stream kept from its START. The first exception and the
 * `Starting form entry` marker both sit near the start; 1M chars covers every
 * menu screen of a large app with room to spare.
 */
export const CLI_LOG_HEAD_CHARS = 1_000_000;
/** Chars of each stream kept from its END (how the run finished). */
export const CLI_LOG_TAIL_CHARS = 64_000;
/**
 * Total chars (stdout + stderr) after which the JVM is killed. A clean play
 * prints well under 1 MB; a restart loop printed ~2 GB of stderr per minute
 * (ace#2988), which overflowed V8's max string length and took the whole
 * ace-connect MCP down with `RangeError: Invalid string length`.
 */
export const CLI_OUTPUT_CEILING_CHARS = 64_000_000;
/**
 * What `commcare-cli play` prints when a session step throws: it reports the
 * error, waits for return, and restarts. stdin is already closed, so it
 * re-runs (and re-prints the full stack trace) until something kills it.
 */
export const PLAY_RESTART_LOOP_MARKER = 'Press return to restart the session';
/** How long to keep reading after the marker, so the first pass's stack
 *  trace (which may be on the OTHER pipe) lands before the kill. */
const PLAY_RESTART_LOOP_GRACE_MS = 500;

/** Why the helper killed the JVM itself (not the spawn timeout). */
export type CliKillReason = 'restart-loop' | 'output-ceiling';

/**
 * A stream buffer with a fixed memory ceiling: the first `headMax` chars, the
 * last `tailMax` chars, and a count of everything in between. Appending is
 * O(chunk) no matter how much has been seen, so a runaway child can never
 * build a string V8 refuses to allocate.
 */
export class BoundedLog {
  private head = '';
  private tail = '';
  /** Total chars ever pushed. */
  total = 0;

  constructor(
    private readonly headMax: number = CLI_LOG_HEAD_CHARS,
    private readonly tailMax: number = CLI_LOG_TAIL_CHARS,
  ) {}

  push(chunk: string): void {
    this.total += chunk.length;
    if (this.head.length < this.headMax) {
      const room = this.headMax - this.head.length;
      this.head += chunk.slice(0, room);
      chunk = chunk.slice(room);
      if (!chunk) return;
    }
    if (chunk.length >= this.tailMax) {
      this.tail = chunk.slice(chunk.length - this.tailMax);
    } else {
      const joined = this.tail + chunk;
      this.tail = joined.length > this.tailMax ? joined.slice(joined.length - this.tailMax) : joined;
    }
  }

  toString(): string {
    const elided = this.total - this.head.length - this.tail.length;
    if (elided <= 0) return this.head + this.tail;
    return `${this.head}\n... [${elided} chars elided] ...\n${this.tail}`;
  }
}

/** The process surface the spawners use — `ChildProcess` satisfies it; tests pass a fake. */
export interface CliChildProcess {
  stdout: NodeJS.EventEmitter | null;
  stderr: NodeJS.EventEmitter | null;
  stdin?: { write(s: string): unknown; end(): unknown } | null;
  kill(signal?: NodeJS.Signals | number): boolean;
  on(event: 'error', cb: (err: Error) => void): unknown;
  on(event: 'close', cb: (code: number | null) => void): unknown;
}

/** Injectable spawn, for tests. Defaults to `node:child_process` `spawn`. */
export type CliSpawn = (cmd: string, args: string[], opts: { stdio: any }) => CliChildProcess;

interface CaptureOptions {
  /** Kill once this marker appears in either stream (after a short grace). */
  restartLoopMarker?: string;
  graceMs?: number;
  ceilingChars?: number;
}

/**
 * Wire bounded capture onto a child. Kills it (SIGKILL) on the output ceiling,
 * or shortly after the restart-loop marker, and records which.
 */
function captureBounded(proc: CliChildProcess, opts: CaptureOptions) {
  const stdout = new BoundedLog();
  const stderr = new BoundedLog();
  const ceiling = opts.ceilingChars ?? CLI_OUTPUT_CEILING_CHARS;
  const marker = opts.restartLoopMarker;
  const state: {
    killedReason?: CliKillReason;
    loopSeen?: boolean;
    graceTimer?: ReturnType<typeof setTimeout>;
  } = {};
  const kill = () => {
    if (state.killedReason) return;
    if (state.graceTimer) clearTimeout(state.graceTimer);
    // A loop that hit the ceiling during its grace is still a restart loop.
    state.killedReason = state.loopSeen ? 'restart-loop' : 'output-ceiling';
    try {
      proc.kill('SIGKILL');
    } catch {
      // already gone
    }
  };
  const onData = (log: BoundedLog) => {
    let carry = '';
    return (d: Buffer | string) => {
      if (state.killedReason) return;
      const s = d.toString();
      log.push(s);
      if (stdout.total + stderr.total > ceiling) {
        kill();
        return;
      }
      if (marker && !state.loopSeen) {
        // Keep a marker-length carry so a marker split across chunks still matches.
        const window = carry + s;
        if (window.includes(marker)) {
          state.loopSeen = true;
          state.graceTimer = setTimeout(kill, opts.graceMs ?? PLAY_RESTART_LOOP_GRACE_MS);
        }
        carry = window.slice(-(marker.length - 1));
      }
    };
  };
  proc.stdout?.on('data', onData(stdout));
  proc.stderr?.on('data', onData(stderr));
  return {
    stdout,
    stderr,
    get killedReason() {
      return state.killedReason;
    },
    dispose() {
      if (state.graceTimer) clearTimeout(state.graceTimer);
    },
  };
}

/**
 * Spawn `java -jar <jar> validate <ccz>` and resolve to a typed verdict.
 *
 * Throws `CommCareCliInputError` for missing inputs (operator must fix —
 * not transient). Network / spawn errors propagate as native Node errors.
 */
export async function commcareCliValidateCcz(
  opts: CommCareCliValidateOptions,
): Promise<CommCareCliValidateResult> {
  const javaPath = resolveJavaPath(opts.javaPath);
  if (!javaPath) {
    throw new CommCareCliInputError('java_not_found', 'java');
  }
  const timeoutMs = opts.timeoutMs ?? 60_000;

  // Pre-flight: explicit existence + non-empty checks so the operator
  // sees a typed error before Java spews its own (noisier) stack trace.
  let stat: fs.Stats;
  try {
    stat = await fs.promises.stat(opts.cczPath);
  } catch (e: any) {
    if (e?.code === 'ENOENT') throw new CommCareCliInputError('ccz_not_found', opts.cczPath);
    throw e;
  }
  if (!stat.isFile() || stat.size === 0) {
    throw new CommCareCliInputError('ccz_empty', opts.cczPath);
  }
  try {
    await fs.promises.access(opts.jarPath, fs.constants.R_OK);
  } catch {
    throw new CommCareCliInputError('jar_not_found', opts.jarPath);
  }

  return new Promise((resolve, reject) => {
    const spawnFn: CliSpawn = opts.spawnImpl ?? (spawn as unknown as CliSpawn);
    const proc = spawnFn(javaPath, ['-jar', opts.jarPath, 'validate', opts.cczPath], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    // Bounded: never accumulate unbounded child output (ace#2988).
    const cap = captureBounded(proc, {});
    let timedOut = false;
    let settled = false;

    const timer = setTimeout(() => {
      timedOut = true;
      proc.kill('SIGKILL');
    }, timeoutMs);

    proc.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      cap.dispose();
      reject(err);
    });
    proc.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      cap.dispose();
      const exitCode = code === null ? -1 : code;
      resolve(
        parseValidatorOutput({
          exitCode,
          stdout: cap.stdout.toString(),
          stderr: cap.stderr.toString(),
          timedOut,
          timeoutMs,
          killedReason: cap.killedReason,
        }),
      );
    });
  });
}

export interface ParseValidatorOutputInput {
  exitCode: number;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  timeoutMs: number;
  /** Set when the helper killed the JVM for runaway output (ace#2988). */
  killedReason?: CliKillReason;
}

const MAX_LOG_CHARS = 4000;

/**
 * Pure parser — extracted so unit tests can exercise stderr-shape handling
 * without spawning the JVM.
 *
 * Verdict rule:
 *   - Timed out → fail (validator should complete bednet-scale CCZs in <2s).
 *   - Non-zero exit → fail.
 *   - Zero exit but stderr/stdout names a known exception class → fail
 *     (commcare-cli's CliValidateCommand sometimes logs UnresolvedResourceException
 *     to stderr while still exiting 0; treat as fail.)
 *   - Otherwise → pass.
 */
export function parseValidatorOutput(input: ParseValidatorOutputInput): CommCareCliValidateResult {
  const stdout = trimLog(input.stdout);
  const stderr = trimLog(input.stderr);

  const passed =
    !input.timedOut &&
    !input.killedReason &&
    input.exitCode === 0 &&
    !streamIndicatesFailure(stderr) &&
    !streamIndicatesFailure(stdout);

  return {
    verdict: passed ? 'pass' : 'fail',
    exit_code: input.exitCode,
    failed_resource: extractFailedResource(stderr, stdout),
    parser_message: extractParserMessage(stderr, stdout),
    stdout,
    stderr,
    timeout_ms: input.timeoutMs,
    timed_out: input.timedOut,
    ...(input.killedReason ? { killed_reason: input.killedReason } : {}),
  };
}

function trimLog(s: string): string {
  const trimmed = s.trim();
  if (trimmed.length <= MAX_LOG_CHARS) return trimmed;
  return `${trimmed.slice(0, MAX_LOG_CHARS)}\n... [truncated; original ${trimmed.length} chars]`;
}

/**
 * Any of the install-time exception class names → fail signal.
 * Aligned with `commcare-core` install-path exception types.
 */
function streamIndicatesFailure(s: string): boolean {
  if (!s) return false;
  return /(?:XFormParseException|InvalidStructureException|InvalidResourceException|UnresolvedResourceException|XPathException|Failed to install resource|^\s*(?:FAILURE|ERROR:))/im.test(
    s,
  );
}

function extractFailedResource(stderr: string, stdout: string): string | undefined {
  const patterns: RegExp[] = [
    /Failed to install resource:\s*([^\n]+)/i,
    /Invalid resource:?\s*([^\n]+)/i,
    /Resource\s+([^:\n]+):\s/i,
  ];
  for (const src of [stderr, stdout]) {
    for (const pat of patterns) {
      const m = src.match(pat);
      if (m && m[1]) return m[1].trim();
    }
  }
  return undefined;
}

function extractParserMessage(stderr: string, stdout: string): string | undefined {
  const pat =
    /(XFormParseException|InvalidStructureException|InvalidResourceException|UnresolvedResourceException|XPathException):\s*([^\n]+)/i;
  for (const src of [stderr, stdout]) {
    const m = src.match(pat);
    if (m && m[2]) return `${m[1]}: ${m[2].trim()}`;
  }
  return undefined;
}

// ============================================================================
// play mode — run the CCZ in CliPlayCommand, navigate to a form, see if
// FormDef.initAllTriggerables blows up.
// ============================================================================

export interface CommCareCliPlayOptions {
  /** Path to the CCZ file. Must exist + non-empty. */
  cczPath: string;
  /** Path to commcare-cli.jar. */
  jarPath: string;
  /**
   * Path to a synthetic restore.xml (OpenRosa Registration block + empty
   * sandbox). When omitted, the helper writes a built-in minimal restore
   * to a temp file. Override for tests + when you want fixture cases.
   */
  restorePath?: string;
  /**
   * Menu-index sequence to navigate to a form, as the CLI DISPLAYS it —
   * root-menu position first, then (for nested menus) the position inside
   * each submenu, then the form's position in its menu. Default `[0, 0]`
   * walks "first root item → first form". These are display positions, not
   * HQ module indices: with child modules nested under a parent menu the two
   * diverge (ace#2784), and `resolveEntryPath` maps one to the other from
   * suite.xml. The resolved command is echoed back as `command_id`.
   */
  entryPath?: number[];
  javaPath?: string;
  /** Default 30000. CCZ load + form-init is ~3-8s; 30s budget covers JVM cold-start. */
  timeoutMs?: number;
  /**
   * Case types to seed into the restore. Defaults to every case type the
   * CCZ's `suite.xml` selects on (see `extractCaseTypesFromSuite`). Pass
   * `[]` to force the legacy zero-case sandbox. Ignored when `restorePath`
   * is supplied — a caller-provided restore is used verbatim.
   */
  seedCaseTypes?: string[];
  /**
   * Lookup-table (item-list) fixture tags to seed as empty fixture roots.
   * Defaults to every `jr://fixture/item-list:<tag>` the CCZ's XML declares
   * (see `extractItemListFixtureTags`); pass `[]` to seed none. Ignored when
   * `restorePath` is supplied (ace#2860).
   */
  seedFixtureTags?: string[];
  /**
   * Custom user data (`#user/<key>`, i.e. `session/user/data/<key>`) for the
   * restore user (ace#2989). Every key the CCZ's XML references is seeded
   * with `''` by default; entries here override or add. A menu or form gated
   * on a role (`#user/role = 'FLW'`) is only visible under that value, so walk
   * each role branch with its own call. Ignored when `restorePath` is supplied.
   */
  userData?: Record<string, string>;
  /** Test seam: replaces `child_process.spawn` (ace#2988). */
  spawnImpl?: CliSpawn;
  /** Test seam: ms to keep reading after the restart-loop marker. */
  restartLoopGraceMs?: number;
}

/**
 * `skipped` — play could not reach the form, for a reason that is a property
 * of the harness rather than of the CCZ. Callers must NOT treat it as a
 * defect (see `app-release-qa` Step 4.5).
 */
export type CommCareCliPlayVerdict = 'pass' | 'fail' | 'skipped';

/**
 * - `empty-case-list` (ace#1088): the case list rendered zero rows.
 * - `form-entry-not-reached` (ace#2784): the walk ended without the CLI ever
 *   printing `Starting form entry` / `Form Start:`. Nothing about form-init
 *   was observed, so this can never be a pass — the old rule ("no fatal
 *   marker → pass") graded a walk stranded on a case-confirm screen green.
 * - `cli-case-index-unsupported` (ace#2784): form entry WAS reached, but
 *   form-init evaluated a casedb index query (`case[index/parent = …]`) and
 *   the CLI's in-memory sandbox has no `CaseIndexTable`, so it NPE'd inside
 *   `CaseInstanceTreeElement.performCaseIndexQuery`. A device has the table;
 *   this is the harness's limit, and form-init is UNEVALUATED, not failed.
 * - `entry-path-unresolved` (ace#2784): suite.xml declares its menus and the
 *   path lands on no command (out of range, or stops on a menu). The CLI is
 *   not run; `nav_unresolved` lists what the menu actually shows.
 * - `cli-fixture-unseeded` (ace#2860): form-init asked the restore for a
 *   fixture it does not carry (`FixtureInitializationException: Unable to
 *   find lookup table`). The play restore seeds an empty root for every
 *   `jr://fixture/item-list:<tag>` the CCZ declares, so this only fires for
 *   a fixture kind the seed does not cover (or a caller-supplied restore). A
 *   device receives the fixture on sync; form-init is UNEVALUATED, not failed.
 *   Also (ace#2941): that seeded root is EMPTY, so a binding or case-list
 *   column reading a row column fails with `Logic references instance(<id>)/…
 *   which is not a valid question or value`. When EVERY unresolved ref in the
 *   stream is an empty-seeded item-list instance (and the restore is ours),
 *   that is this class too; `unresolved_xpath` names the read.
 * - `cli-user-data-unseeded` (ace#2989): something (often a menu `relevant=`,
 *   evaluated by `MenuLoader.menuIsRelevant` while the ROOT menu renders) read
 *   `session/user/data/<key>` and the restore carries no such key. The play
 *   restore seeds every key the CCZ's XML names, so this fires for a caller-
 *   supplied restore or a key the scan cannot see. HQ sends custom user data
 *   on sync; form-init is UNEVALUATED, not failed.
 */
export type CommCareCliPlaySkipReason =
  | 'entry-path-unresolved'
  | 'empty-case-list'
  | 'form-entry-not-reached'
  | 'cli-case-index-unsupported'
  | 'cli-fixture-unseeded'
  | 'cli-user-data-unseeded';

export interface CommCareCliPlayResult {
  verdict: CommCareCliPlayVerdict;
  /** Set iff `verdict === 'skipped'`. */
  skip_reason?: CommCareCliPlaySkipReason;
  /** Case types seeded into the restore for this run (echo, for the verdict). */
  seeded_case_types?: string[];
  /**
   * Property-carrying seeds derived from case-list predicates (ace#2286).
   * Absent when no list filters on a literal-equality conjunction.
   */
  seeded_case_properties?: CaseSeedSpec[];
  /**
   * Set with `skip_reason: 'empty-case-list'`: the case-list predicates on
   * the walked command (or the whole suite, if the command is unknown) that
   * no seed satisfies, each with the reason it was not seeded (ace#2286).
   */
  unseeded_case_predicates?: UnseededCasePredicate[];
  /** Item-list fixture tags seeded (empty) into the restore (ace#2860). */
  seeded_fixture_tags?: string[];
  /** Custom user data the restore carried (ace#2989). */
  seeded_user_data?: Record<string, string>;
  /**
   * Set when the helper killed the JVM itself (ace#2988): `restart-loop` —
   * the CLI printed `Press return to restart the session` (a session step
   * threw and it would re-run forever on closed stdin); `output-ceiling` —
   * output passed `CLI_OUTPUT_CEILING_CHARS`. The verdict reads the FIRST
   * pass's exception; with none recognised, it is `fail`.
   */
  killed_reason?: CliKillReason;
  /**
   * The suite command (`m3-f0`) the entry path resolved to, when suite.xml
   * declares its menus. Absent when the path could not be resolved — in
   * which case `nav_unresolved` says why.
   */
  command_id?: string;
  /** Why `entry_path` did not resolve to a command (see `resolveEntryPath`). */
  nav_unresolved?: string;
  exit_code: number;
  /** Form path navigated to (echo of entryPath). */
  entry_path: number[];
  /**
   * The form's data binding that raised — extracted from
   * `Error in calculation for /data/<form>/<binding>` when present.
   */
  failing_binding?: string;
  /**
   * The XPath the runtime couldn't resolve — extracted from
   * `Logic references <xpath> which is not a valid question or value.`
   */
  unresolved_xpath?: string;
  /** Exception class + message (e.g. `XPathTypeMismatchException: ...`). */
  parser_message?: string;
  stdout: string;
  stderr: string;
  timeout_ms: number;
  timed_out: boolean;
}

/** Fixed identity of the synthetic restore user. Seeded cases are owned by
 *  this uuid so ownership-scoped case lists actually render them. */
const PLAY_USER_UUID = 'demo-user-uuid';
const PLAY_RESTORE_DATE = '2026-05-25T00:00:00.000-00:00';

export interface BuildPlayRestoreOptions {
  /**
   * Case types to seed, one open case each. Derived from the CCZ's
   * `suite.xml` by `commcareCliPlayCcz`; pass explicitly to override.
   */
  caseTypes?: string[];
  /**
   * Lookup-table tags to seed as EMPTY `item-list:<tag>` fixture roots
   * (ace#2860). Derived from the CCZ's XML by `commcareCliPlayCcz`.
   */
  fixtureTags?: string[];
  /**
   * Custom user data written into `<user_data>` (ace#2989), after the
   * `commcare_first_name` / `commcare_last_name` defaults (which a key here
   * overrides). `commcareCliPlayCcz` fills it from every
   * `session/user/data/<key>` the CCZ references.
   */
  userData?: Record<string, string>;
  /**
   * Cases to seed WITH properties (ace#2286), one open case each, after the
   * bare `caseTypes` seeds. Derived from suite.xml case-list predicates by
   * `extractCaseSeedPlanFromSuite`; only conjunctions of literal equalities
   * ever produce one.
   */
  caseSeeds?: CaseSeedSpec[];
  /** Override the restore user's uuid (also the seeded cases' owner). */
  userId?: string;
}

/**
 * Build the synthetic OpenRosa restore `play` boots against.
 *
 * **Why case seeding exists (dimagi-internal/ace#1088).** The restore used
 * to be user-only, with zero `<case>` blocks. Every ACE Deliver app's payable
 * form is a `followup` on a case type, so its entry declares a case datum;
 * with an empty casedb the entity list renders no rows and the CLI dies in
 * `EntityListSubscreen.handleInputAndUpdateHost` with an
 * `ArrayIndexOutOfBoundsException` — **before the form is ever opened**.
 * `app-release-qa` then reported `cli-form-init-error` and halted Phase 3 on
 * a clean build, while `initAllTriggerables` (the thing the gate exists to
 * exercise) had never actually run on an ACE Deliver followup form.
 *
 * Verified live against the released `spark-facilitator/20260730-1718`
 * Deliver CCZ (app `fc14076ff22d4b199451ea2cba4cd48f`, build
 * `704c99901e104ee29129469de5739750`) with
 * `commcare-cli-commcare_2.63.0.jar`: with the zero-case restore, module 0
 * (`followup` on `fcap_community`) dies at the case list; with one seeded
 * `fcap_community` case it reaches `Form Start: Press Return to proceed`,
 * which the CLI emits only after form-init completes.
 *
 * The bare seed carries the case-2.0 minimum only — `case_type`,
 * `case_name`, `owner_id`. We do not invent case *properties* for it: a case
 * list whose detail columns reference missing properties renders them blank,
 * which is harmless, whereas fabricating property values would be guessing at
 * data the app owns.
 *
 * **Why property seeds exist (dimagi-internal/ace#2286).** A case list whose
 * datum nodeset FILTERS on properties excludes the bare seed, so the list was
 * empty and play skipped the form — on `longitudinal-visits` that is always
 * the PAYABLE followup (bednet-check-2-visit/20260908-1544:
 * `[consent_given = 'yes' and household_state = 'registered_awaiting_followup']`).
 * Those values are not guessed: suite.xml states them as the condition for a
 * row to appear, so a case carrying exactly them is the one case the app
 * itself says belongs in that list. Only conjunctions of `<prop> = '<literal>'`
 * qualify (`extractCaseSeedPlanFromSuite`); any other predicate seeds nothing
 * and stays a named, legible skip.
 *
 * **Why fixture seeding exists (dimagi-internal/ace#2860).** A form that
 * declares `<instance src="jr://fixture/item-list:<tag>"/>` (a select bound
 * to a lookup table) asks the restore for that fixture inside
 * `FormDef.initialize`; with none present the CLI throws
 * `FixtureInitializationException: Unable to find lookup table` and the gate
 * graded a clean build `fail`. Observed on smallholder-seasonal/20261012-1549
 * (Deliver app `6137de982ff24e17bd061ec4d775da21`, build
 * `097297a26e304c90a990f230f5564413`) for `seasonal_calendar`, `curriculum`
 * and `services`; with one empty `<fixture id="item-list:<tag>">` per table
 * all three reached `Form Start:`. We seed EMPTY roots, not HQ's rows: the
 * gate exercises form-init, which only needs the instance to resolve, and
 * fetching rows would couple an offline CCZ check to live HQ credentials.
 *
 * **Why user data seeding exists (dimagi-internal/ace#2989).** HQ custom user
 * data reaches the app as `instance('commcaresession')/session/user/data/<key>`.
 * A key the restore lacks does not read as empty — javarosa throws
 * `XPathTypeMismatchException: Logic references … which is not a valid
 * question or value`. On kaduna-graduation/20261015-1411 every `<menu>` was
 * gated on `…/user/data/kgrad_role`, so `MenuLoader.menuIsRelevant` threw
 * while the ROOT menu rendered and all 33 forms graded `fail` before any form
 * opened. Re-run with the key present (`FLW`, `enumerator`, and `''`), all 16
 * Learn forms reached `Starting form entry`.
 */
export function buildPlayRestoreXml(opts: BuildPlayRestoreOptions = {}): string {
  const userId = opts.userId ?? PLAY_USER_UUID;
  const seeds: CaseSeedSpec[] = [
    ...(opts.caseTypes ?? []).map((caseType) => ({ caseType, properties: {} })),
    ...(opts.caseSeeds ?? []),
  ];
  const cases = seeds
    .map((seed, i) => {
      const props = Object.entries(seed.properties).filter(([k]) => isXmlNameSafe(k));
      const update =
        props.length === 0
          ? ''
          : `    <update>\n${props.map(([k, v]) => `      <${k}>${xmlEscape(v)}</${k}>\n`).join('')}    </update>\n`;
      return `  <case case_id="ace-play-seed-${i}" user_id="${userId}" date_modified="${PLAY_RESTORE_DATE}" xmlns="http://commcarehq.org/case/transaction/v2">
    <create>
      <case_type>${seed.caseType}</case_type>
      <case_name>ACE play seed ${i}</case_name>
      <owner_id>${userId}</owner_id>
    </create>
${update}  </case>
`;
    })
    .join('');
  const fixtures = (opts.fixtureTags ?? [])
    .filter(isXmlNameSafe)
    .map(
      (tag) => `  <fixture id="item-list:${tag}" user_id="${userId}">
    <${tag}_list></${tag}_list>
  </fixture>
`,
    )
    .join('');
  const userData: Record<string, string> = {
    commcare_first_name: 'Demo',
    commcare_last_name: 'User',
    ...(opts.userData ?? {}),
  };
  const userDataXml = Object.entries(userData)
    .map(([k, v]) => `      <data key="${xmlEscape(k)}">${xmlEscape(v)}</data>\n`)
    .join('');
  return `<?xml version="1.0" encoding="UTF-8"?>
<OpenRosaResponse xmlns="http://openrosa.org/http/response">
  <message nature="ota_restore_success">Successful</message>
  <Registration xmlns="http://openrosa.org/user/registration">
    <username>demo</username>
    <password>demo</password>
    <uuid>${userId}</uuid>
    <date>${PLAY_RESTORE_DATE}</date>
    <user_data>
${userDataXml}    </user_data>
  </Registration>
${cases}${fixtures}</OpenRosaResponse>
`;
}

/** Minimal OpenRosa restore — empty sandbox + one demo user. Embedded so
 *  callers don't need to ship a fixture file. Retained for back-compat;
 *  `commcareCliPlayCcz` now seeds cases via `buildPlayRestoreXml`. */
export const DEFAULT_PLAY_RESTORE_XML = buildPlayRestoreXml();

/**
 * Every distinct case type the app's entries select on, read from
 * `suite.xml`. Case datums spell the type in an XPath predicate:
 *
 *   nodeset="instance('casedb')/casedb/case[@case_type='fcap_community'][@status='open']"
 *
 * suite.xml is the authoritative statement of what the app asks the user to
 * pick, so it — not the form XML, not a hardcoded name — is what the seed is
 * derived from. Returns `[]` for a registration-only app (its datum is a
 * `function="uuid()"`, which needs no screen and no case).
 */
export function extractCaseTypesFromSuite(suiteXml: string): string[] {
  if (!suiteXml) return [];
  const out = new Set<string>();
  for (const m of suiteXml.matchAll(/@case_type\s*=\s*(?:'([^']*)'|"([^"]*)")/g)) {
    const t = m[1] ?? m[2];
    if (t) out.add(t);
  }
  return Array.from(out);
}

/** One case to seed: its type plus the properties a case list filters on. */
export interface CaseSeedSpec {
  caseType: string;
  properties: Record<string, string>;
}

/** A case-list predicate no seed satisfies, and why (ace#2286). */
export interface UnseededCasePredicate {
  datum_id: string;
  case_type: string;
  /** The predicate body as suite.xml spells it (entity-decoded). */
  predicate: string;
  reason: string;
}

export interface CaseSeedPlan {
  /** Property-carrying seeds, one per distinct (type, properties) a list requires. */
  seeds: CaseSeedSpec[];
  /** Predicates no seed satisfies; a list behind one renders empty → skipped. */
  unseeded: UnseededCasePredicate[];
}

const CASEDB_CASE_PREFIX = /^\s*instance\(\s*['"]casedb['"]\s*\)\s*\/\s*casedb\s*\/\s*case\s*/;
const CASE_TYPE_PREDICATE = /^@case_type\s*=\s*(?:'([^']*)'|"([^"]*)")$/;
const OPEN_STATUS_PREDICATE = /^@status\s*=\s*(?:'open'|"open")$/;
const LITERAL_EQ_CONJUNCT = /^([A-Za-z_][A-Za-z0-9_.-]*)\s*=\s*(?:'([^']*)'|"([^"]*)")$/;

/**
 * The `[...]` predicate bodies directly after `case` in a casedb nodeset, in
 * order. Bracket- and quote-aware, so `index/*[not(@relationship='x')]=…`
 * stays one predicate. `undefined` when the nodeset is not a casedb case read.
 */
function casedbPredicates(nodeset: string): string[] | undefined {
  const head = nodeset.match(CASEDB_CASE_PREFIX);
  if (!head) return undefined;
  const out: string[] = [];
  let i = head[0].length;
  while (i < nodeset.length && nodeset[i] === '[') {
    let depth = 0;
    let quote: string | undefined;
    let j = i;
    for (; j < nodeset.length; j++) {
      const c = nodeset[j];
      if (quote) {
        if (c === quote) quote = undefined;
      } else if (c === "'" || c === '"') quote = c;
      else if (c === '[') depth++;
      else if (c === ']' && --depth === 0) break;
    }
    if (j >= nodeset.length) break; // unbalanced: keep what parsed
    out.push(nodeset.slice(i + 1, j).trim());
    i = j + 1;
    while (i < nodeset.length && /\s/.test(nodeset[i])) i++;
  }
  return out;
}

/** Split on top-level `and` (outside quotes, parens and brackets). */
function splitTopLevelAnd(expr: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote: string | undefined;
  let start = 0;
  for (let i = 0; i < expr.length; i++) {
    const c = expr[i];
    if (quote) {
      if (c === quote) quote = undefined;
      continue;
    }
    if (c === "'" || c === '"') quote = c;
    else if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth--;
    else if (depth === 0 && /\s/.test(c)) {
      const m = /^\s+and\s+/.exec(expr.slice(i));
      if (m) {
        parts.push(expr.slice(start, i).trim());
        start = i + m[0].length;
        i = start - 1;
      }
    }
  }
  parts.push(expr.slice(start).trim());
  return parts;
}

/**
 * What a seed must carry for each property-filtered case list to render a row
 * (ace#2286). For every `<datum nodeset="instance('casedb')/casedb/case[…]">`:
 * `@case_type` names the type, `@status = 'open'` already holds for every
 * seed, and each remaining predicate must be a conjunction of
 * `<prop> = '<literal>'` equalities — those become the seed's properties.
 * Anything else (`or`, `not()`, `!=`, a comparison, `selected()`, a date
 * function, an `index/…` parent join, a contradiction) is reported in
 * `unseeded` verbatim and its datum gets NO seed: a guessed value would be
 * worse than a legible skip. Accepts a whole suite or one `<entry>`.
 */
export function extractCaseSeedPlanFromSuite(suiteXml: string): CaseSeedPlan {
  const seeds = new Map<string, CaseSeedSpec>();
  const unseeded: UnseededCasePredicate[] = [];
  if (!suiteXml) return { seeds: [], unseeded };
  // Quote-aware: a raw `>` inside an attribute must not end the tag.
  for (const tag of suiteXml.matchAll(/<datum\b(?:[^>"']|"[^"]*"|'[^']*')*>/g)) {
    const raw = tag[0].match(/\bnodeset\s*=\s*(?:"([^"]*)"|'([^']*)')/);
    if (!raw) continue;
    const preds = casedbPredicates(decodeXmlAttr(raw[1] ?? raw[2]));
    if (!preds) continue;
    const typeMatch = preds.map((p) => p.match(CASE_TYPE_PREDICATE)).find((m) => m);
    const caseType = typeMatch ? (typeMatch[1] ?? typeMatch[2]) : undefined;
    if (!caseType) continue;
    const datumId = tag[0].match(/\bid\s*=\s*"([^"]+)"/)?.[1] ?? '';
    const properties: Record<string, string> = {};
    const bad: UnseededCasePredicate[] = [];
    for (const pred of preds) {
      if (CASE_TYPE_PREDICATE.test(pred) || OPEN_STATUS_PREDICATE.test(pred)) continue;
      let reason: string | undefined;
      for (const conjunct of splitTopLevelAnd(pred)) {
        const m = conjunct.match(LITERAL_EQ_CONJUNCT);
        if (!m) {
          reason = `\`${conjunct}\` is not a <prop> = '<literal>' equality; only conjunctions of literal equalities are seeded`;
          break;
        }
        const value = m[2] ?? m[3];
        if (m[1] in properties && properties[m[1]] !== value) {
          reason = `\`${m[1]}\` must equal both '${properties[m[1]]}' and '${value}'`;
          break;
        }
        properties[m[1]] = value;
      }
      if (reason) bad.push({ datum_id: datumId, case_type: caseType, predicate: pred, reason });
    }
    if (bad.length > 0) {
      unseeded.push(...bad);
      continue;
    }
    if (Object.keys(properties).length === 0) continue;
    const sorted = Object.fromEntries(
      Object.entries(properties).sort(([a], [b]) => a.localeCompare(b)),
    );
    seeds.set(JSON.stringify([caseType, sorted]), { caseType, properties: sorted });
  }
  return { seeds: Array.from(seeds.values()), unseeded };
}

function xmlEscape(v: string): string {
  return v
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Every custom user data key an XML document reads, from its
 * `session/user/data/<key>` refs (ace#2989) — suite.xml menu/command
 * `relevant=`, detail and filter XPath, and form binds alike. Order of first
 * appearance, de-duplicated.
 */
export function extractUserDataKeys(...xmls: string[]): string[] {
  const out = new Set<string>();
  for (const xml of xmls) {
    if (!xml) continue;
    for (const m of xml.matchAll(/session\/user\/data\/([A-Za-z_][A-Za-z0-9_.-]*)/g)) {
      out.add(m[1]);
    }
  }
  return Array.from(out);
}

/** Every user data key any XML file in a CCZ reads. [] on unreadable. */
export function readCczUserDataKeys(cczPath: string): string[] {
  try {
    return extractUserDataKeys(...readCczXmls(cczPath));
  } catch {
    return [];
  }
}

/** A lookup-table tag must be a legal XML element name to become `<tag_list>`. */
function isXmlNameSafe(tag: string): boolean {
  return /^[A-Za-z_][A-Za-z0-9_.-]*$/.test(tag);
}

/**
 * Every lookup-table tag an XML document reads, from its
 * `jr://fixture/item-list:<tag>` instance srcs (ace#2860). Forms declare them
 * as `<instance id="..." src="jr://fixture/item-list:<tag>"/>`; suite.xml can
 * too (case-list filters). Order of first appearance, de-duplicated.
 */
export function extractItemListFixtureTags(...xmls: string[]): string[] {
  const out = new Set<string>();
  for (const xml of xmls) {
    if (!xml) continue;
    for (const m of xml.matchAll(/jr:\/\/fixture\/item-list:([^"'\s<>]+)/g)) {
      if (isXmlNameSafe(m[1])) out.add(m[1]);
    }
  }
  return Array.from(out);
}

/**
 * The INSTANCE IDS bound to `jr://fixture/item-list:<tag>` srcs (ace#2941).
 * javarosa names the instance id, not the src, when a ref fails to resolve
 * (`Logic references instance(<id>)/…`), so the play classifier needs the
 * id → item-list mapping to recognise a read from an empty-seeded fixture.
 * Either attribute order; de-duplicated.
 */
export function extractItemListInstanceIds(...xmls: string[]): string[] {
  const out = new Set<string>();
  for (const xml of xmls) {
    if (!xml) continue;
    for (const m of xml.matchAll(/<instance\b[^>]*>/g)) {
      const tag = m[0];
      if (!/src\s*=\s*["']jr:\/\/fixture\/item-list:/.test(tag)) continue;
      const id = /\bid\s*=\s*(?:"([^"]*)"|'([^']*)')/.exec(tag);
      const v = id ? (id[1] ?? id[2]) : undefined;
      if (v) out.add(v);
    }
  }
  return Array.from(out);
}

function readCczXmls(cczPath: string): string[] {
  const files = unzipSync(new Uint8Array(fs.readFileSync(cczPath)));
  return Object.keys(files)
    .filter((k) => k.endsWith('.xml'))
    .sort()
    .map((k) => strFromU8(files[k]));
}

/** Every item-list fixture tag any XML file in a CCZ reads. [] on unreadable. */
export function readCczItemListFixtureTags(cczPath: string): string[] {
  try {
    return extractItemListFixtureTags(...readCczXmls(cczPath));
  } catch {
    return [];
  }
}

/** Every instance id a CCZ binds to an item-list fixture. [] on unreadable. */
export function readCczItemListInstanceIds(cczPath: string): string[] {
  try {
    return extractItemListInstanceIds(...readCczXmls(cczPath));
  } catch {
    return [];
  }
}

/** Read `suite.xml` out of a CCZ. Returns '' when absent/unreadable. */
export function readCczSuiteXml(cczPath: string): string {
  try {
    const files = unzipSync(new Uint8Array(fs.readFileSync(cczPath)));
    const key = Object.keys(files).find((k) => k.replace(/^\.\//, '') === 'suite.xml');
    return key ? strFromU8(files[key]) : '';
  } catch {
    return '';
  }
}

/**
 * Build the stdin sequence that walks `play` to a form's entry screen.
 *
 * The menu walk is *not* simply one input per `entryPath` element. When the
 * target entry declares a case datum, CommCare inserts screens **between**
 * the module choice and the form choice:
 *
 *   module menu → [case list] → [case detail confirm] → form menu → form
 *
 * Both extra screens are declared in suite.xml (`<datum nodeset=...>` for
 * the list, `detail-confirm=...` for the confirmation), so the sequence is
 * derived rather than guessed. Confirmed live on the spark-facilitator
 * Deliver CCZ: module 0 (`m0-f0`, case datum + `detail-confirm`) needs
 * `0 / 0 / <enter> / 0`; module 1 (`m1-f0`, `function="uuid()"` datum) needs
 * `1 / 0`. Both then reach `Form Start`. Whether the case screen comes
 * BEFORE or AFTER the form choice depends on whether every entry in the menu
 * shares the datum, and the menu tree is not the module list — see
 * `resolveEntryPath` (ace#2784).
 *
 * Nothing is sent after form entry — `:quit` follows immediately. Form-init
 * has already run by then, and stray keystrokes get typed as *answers*: a
 * trailing `0` on a date question raises
 * `IllegalArgumentException: Invalid cast of data [0] to type Date`, which
 * would read as a CCZ defect. (Observed live while calibrating this.)
 */
export function deriveNavInput(entryPath: number[], suiteXml?: string): string {
  return resolveEntryPath(entryPath, suiteXml).navInput;
}

export interface ResolvedEntryPath {
  /** stdin for `play`: the walk, then `:quit`. */
  navInput: string;
  /** The suite command the path selects (`m3-f0`), when it resolved. */
  commandId?: string;
  /** Set when suite.xml declares menus but the path does not land on a command. */
  unresolved?: string;
}

export interface SuiteMenu {
  id: string;
  /** Parent menu id; CommCare defaults an absent `root` to `root`. */
  root: string;
  commands: string[];
  /** The menu's `relevant=` XPath (entity-decoded), when it has one. */
  relevant?: string;
  /** Per-command `relevant=` XPath (entity-decoded), keyed by command id. */
  commandRelevant?: Record<string, string>;
}

function decodeXmlAttr(v: string): string {
  return v
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

/** Every `<menu>` in suite order, with its `root` and its own commands. */
export function parseSuiteMenus(suiteXml: string): SuiteMenu[] {
  const out: SuiteMenu[] = [];
  if (!suiteXml) return out;
  for (const m of suiteXml.matchAll(/<menu\b([^>]*)>([\s\S]*?)<\/menu>/g)) {
    const attrs = m[1];
    const id = attrs.match(/\bid\s*=\s*"([^"]+)"/)?.[1];
    if (!id) continue;
    const root = attrs.match(/\broot\s*=\s*"([^"]+)"/)?.[1] ?? 'root';
    const commands: string[] = [];
    const commandRelevant: Record<string, string> = {};
    for (const c of m[2].matchAll(/<command\s+id\s*=\s*"([^"]+)"([^>]*)>/g)) {
      commands.push(c[1]);
      const rel = c[2].match(/\brelevant\s*=\s*"([^"]*)"/)?.[1];
      if (rel !== undefined) commandRelevant[c[1]] = decodeXmlAttr(rel);
    }
    const relevant = attrs.match(/\brelevant\s*=\s*"([^"]*)"/)?.[1];
    out.push({
      id,
      root,
      commands,
      ...(relevant !== undefined ? { relevant: decodeXmlAttr(relevant) } : {}),
      ...(Object.keys(commandRelevant).length > 0 ? { commandRelevant } : {}),
    });
  }
  return out;
}

type MenuItem = { kind: 'command' | 'menu'; id: string };

/**
 * What the CLI lists on screen inside `menuId`, in order. Mirrors commcare-
 * core's `MenuLoader`: walk the suite's menus in declaration order; a menu
 * whose id IS `menuId` contributes its commands, and a menu whose `root` is
 * `menuId` contributes itself as a submenu (once).
 *
 * This is the whole of ace#2784: a child module (`<menu id="m1" root="m0">`)
 * is listed inside `m0`, not at the root, so from the first nested module on
 * a root display position is no longer the HQ module index. Live on the
 * group-payment-test Deliver CCZ the root shows `m0 / m3 / m4` as `0 / 1 / 2`.
 *
 * Relevancy: the CLI DOES evaluate `relevant=` on menus and commands
 * (`MenuLoader.menuIsRelevant`, ace#2989), so an item hidden that way shifts
 * every later position. When `userData` is given, a `relevant=` that reads
 * only custom user data and string literals (`#user/role = 'FLW'`, joined by
 * `and` / `or`) is evaluated and a false item is dropped, as the CLI would.
 * Any other `relevant=` is assumed true — `command_id` is how a caller sees
 * that the walk landed somewhere else.
 */
function menuDisplayItems(
  menus: SuiteMenu[],
  menuId: string,
  userData?: Record<string, string>,
): MenuItem[] {
  const items: MenuItem[] = [];
  const listedMenus = new Set<string>();
  const hidden = (rel: string | undefined) =>
    userData !== undefined && rel !== undefined && evalUserDataRelevance(rel, userData) === false;
  for (const m of menus) {
    if (m.id === menuId) {
      for (const c of m.commands) {
        if (hidden(m.commandRelevant?.[c])) continue;
        items.push({ kind: 'command', id: c });
      }
    } else if (m.root === menuId && !listedMenus.has(m.id)) {
      listedMenus.add(m.id);
      if (hidden(m.relevant)) continue;
      items.push({ kind: 'menu', id: m.id });
    }
  }
  return items;
}

/**
 * Evaluate a `relevant=` XPath that reads ONLY custom user data, against the
 * seeded values (ace#2989). Grammar: comparisons `<operand> (=|!=) <operand>`,
 * where an operand is `instance('commcaresession')/session/user/data/<key>`
 * or a quoted string literal, combined with `and` / `or` / parentheses. An
 * absent key reads as `''`. Returns `undefined` for anything outside that
 * grammar — the caller must then not guess.
 */
export function evalUserDataRelevance(
  expr: string,
  userData: Record<string, string>,
): boolean | undefined {
  const tokens: Array<{ t: 'lp' | 'rp' | 'and' | 'or' | 'eq' | 'ne' | 'val'; v?: string }> = [];
  const re =
    /\s*(?:(\()|(\))|(!=)|(=)|'([^']*)'|"([^"]*)"|instance\(\s*['"]commcaresession['"]\s*\)\/session\/user\/data\/([A-Za-z_][A-Za-z0-9_.-]*)|\b(and|or)\b)/y;
  let pos = 0;
  const src = expr.trim();
  while (pos < src.length) {
    re.lastIndex = pos;
    const m = re.exec(src);
    if (!m || m[0].length === 0) return undefined;
    pos = re.lastIndex;
    if (m[1]) tokens.push({ t: 'lp' });
    else if (m[2]) tokens.push({ t: 'rp' });
    else if (m[3]) tokens.push({ t: 'ne' });
    else if (m[4]) tokens.push({ t: 'eq' });
    else if (m[5] !== undefined) tokens.push({ t: 'val', v: m[5] });
    else if (m[6] !== undefined) tokens.push({ t: 'val', v: m[6] });
    else if (m[7]) tokens.push({ t: 'val', v: userData[m[7]] ?? '' });
    else if (m[8]) tokens.push({ t: m[8] as 'and' | 'or' });
    else return undefined;
    while (pos < src.length && /\s/.test(src[pos])) pos++;
  }
  let i = 0;
  const parseOr = (): boolean | undefined => {
    let left = parseAnd();
    while (left !== undefined && tokens[i]?.t === 'or') {
      i++;
      const right = parseAnd();
      if (right === undefined) return undefined;
      left = left || right;
    }
    return left;
  };
  const parseAnd = (): boolean | undefined => {
    let left = parseTerm();
    while (left !== undefined && tokens[i]?.t === 'and') {
      i++;
      const right = parseTerm();
      if (right === undefined) return undefined;
      left = left && right;
    }
    return left;
  };
  const parseTerm = (): boolean | undefined => {
    const tok = tokens[i];
    if (!tok) return undefined;
    if (tok.t === 'lp') {
      i++;
      const v = parseOr();
      if (tokens[i]?.t !== 'rp') return undefined;
      i++;
      return v;
    }
    const a = tokens[i];
    const op = tokens[i + 1];
    const b = tokens[i + 2];
    if (a?.t !== 'val' || b?.t !== 'val' || (op?.t !== 'eq' && op?.t !== 'ne')) return undefined;
    i += 3;
    return op.t === 'eq' ? a.v === b.v : a.v !== b.v;
  };
  const result = parseOr();
  return i === tokens.length ? result : undefined;
}

interface SuiteDatum {
  id: string;
  /** Normalised tag — two entries share a datum only if these are equal. */
  key: string;
  /** Backed by a `nodeset`: an entity list goes on screen. */
  entity: boolean;
  confirm: boolean;
}

function entryDatums(entry: string): SuiteDatum[] {
  const out: SuiteDatum[] = [];
  for (const d of entry.matchAll(/<datum\b[^>]*>/g)) {
    const tag = d[0];
    out.push({
      id: tag.match(/\bid\s*=\s*"([^"]+)"/)?.[1] ?? '',
      key: tag.replace(/\s+/g, ' '),
      entity: /\bnodeset\s*=/.test(tag),
      confirm: /\bdetail-confirm\s*=/.test(tag),
    });
  }
  return out;
}

/** Keystrokes for one datum: pick the first (seeded) row, then Enter to confirm. */
function datumSteps(d: SuiteDatum): string[] {
  // Only a datum backed by a `nodeset` puts an entity list on screen.
  // `value=` / `function=` datums are computed silently.
  if (!d.entity) return [];
  return d.confirm ? ['0', ''] : ['0'];
}

/**
 * Resolve a DISPLAY entry path to the suite command it selects, and build the
 * keystrokes that walk `play` there (ace#2784).
 *
 * When CommCare enters a menu it asks for any datum that EVERY entry in that
 * menu needs next, before listing the commands; a datum the entries disagree
 * on is asked after the command is picked. That is why the calibrated spark
 * walk is `0 / 0 / <enter> / 0` (one followup form: the case is asked at the
 * menu), while on the group-payment-test `m0` — a `uuid()` registration form
 * beside a case followup — the form list comes first and the case after:
 * `0 / 1 / 0 / <enter>` reaches `m0-f1`. Both observed live with
 * commcare-cli on the released CCZs.
 *
 * Suites with no `<menu>` declarations (bare fixtures) fall back to the
 * legacy `m<first>-f<last>` assumption.
 */
export function resolveEntryPath(
  entryPath: number[],
  suiteXml?: string,
  userData?: Record<string, string>,
): ResolvedEntryPath {
  const menus = suiteXml ? parseSuiteMenus(suiteXml) : [];
  if (!suiteXml || menus.length === 0) return legacyResolve(entryPath, suiteXml);

  const steps: string[] = [];
  const collected = new Set<string>();
  let current = 'root';
  for (let i = 0; i < entryPath.length; i++) {
    const idx = entryPath[i];
    const items = menuDisplayItems(menus, current, userData);
    const item = items[idx];
    if (!item) {
      return {
        navInput: finishNav(entryPath.map(String)),
        unresolved: `index ${idx} at depth ${i} is out of range: menu "${current}" lists ${items.length} item(s) [${items.map((x) => x.id).join(', ')}]`,
      };
    }
    steps.push(String(idx));
    if (item.kind === 'menu') {
      steps.push(...sharedMenuDatumSteps(suiteXml, menus, item.id, collected));
      current = item.id;
      continue;
    }
    if (i !== entryPath.length - 1) {
      return {
        navInput: finishNav(entryPath.map(String)),
        unresolved: `index ${idx} at depth ${i} selects command ${item.id}, but the path continues`,
      };
    }
    const entry = findEntryForCommand(suiteXml, item.id) ?? '';
    for (const d of entryDatums(entry)) {
      if (collected.has(d.id)) continue;
      collected.add(d.id);
      steps.push(...datumSteps(d));
    }
    return { navInput: finishNav(steps), commandId: item.id };
  }
  return {
    navInput: finishNav(entryPath.map(String)),
    unresolved: `path ends on menu "${current}", not on a command`,
  };
}

function finishNav(steps: string[]): string {
  return steps.join('\n') + '\n:quit\n';
}

/** Datums every entry of `menuId` needs next — asked on entering the menu. */
function sharedMenuDatumSteps(
  suiteXml: string,
  menus: SuiteMenu[],
  menuId: string,
  collected: Set<string>,
): string[] {
  const entries = menus
    .filter((m) => m.id === menuId)
    .flatMap((m) => m.commands)
    .map((c) => findEntryForCommand(suiteXml, c))
    .filter((e): e is string => e !== undefined)
    .map(entryDatums);
  if (entries.length === 0) return [];
  const steps: string[] = [];
  for (;;) {
    const next = entries.map((ds) => ds.find((d) => !collected.has(d.id)));
    const first = next[0];
    if (!first || next.some((d) => !d || d.key !== first.key)) return steps;
    collected.add(first.id);
    steps.push(...datumSteps(first));
  }
}

/** Pre-ace#2784 walk, kept for suites that declare no `<menu>`s. */
function legacyResolve(entryPath: number[], suiteXml: string | undefined): ResolvedEntryPath {
  const steps: string[] = [];
  const [moduleIdx, ...rest] = entryPath;
  if (moduleIdx !== undefined) steps.push(String(moduleIdx));
  const formIdx = rest.length > 0 ? rest[rest.length - 1] : undefined;
  let commandId: string | undefined;

  if (suiteXml && moduleIdx !== undefined && formIdx !== undefined) {
    const candidate = `m${moduleIdx}-f${formIdx}`;
    const entry = findEntryForCommand(suiteXml, candidate);
    if (entry) {
      commandId = candidate;
      for (const d of entryDatums(entry)) steps.push(...datumSteps(d));
    }
  }

  for (const idx of rest) steps.push(String(idx));
  return { navInput: finishNav(steps), ...(commandId ? { commandId } : {}) };
}

function findEntryForCommand(suiteXml: string, commandId: string): string | undefined {
  for (const m of suiteXml.matchAll(/<entry\b[\s\S]*?<\/entry>/g)) {
    if (new RegExp(`<command\\s+id="${commandId}"`).test(m[0])) return m[0];
  }
  return undefined;
}

/**
 * Run `commcare-cli.jar play` against a CCZ, navigating to a form, and
 * resolve to a typed verdict capturing whether form-init blew up.
 *
 * Mechanics: spawns Java with stdin piped, writes the navigation sequence
 * (one `0\n` per menu level by default) followed by `:quit\n`. The CLI
 * prints menu screens to stdout and exceptions to stdout (it does NOT use
 * stderr for app errors — confirmed live 2026-05-25 against
 * `commcare-cli-commcare_2.63.0.jar`). When form-init triggers a
 * `XPathTypeMismatchException` or similar, the line `Unhandled Fatal Error
 * executing CommCare app` appears on stdout immediately followed by the
 * exception class + message.
 *
 * Throws `CommCareCliInputError` on missing inputs.
 */
export async function commcareCliPlayCcz(
  opts: CommCareCliPlayOptions,
): Promise<CommCareCliPlayResult> {
  const javaPath = resolveJavaPath(opts.javaPath);
  if (!javaPath) {
    throw new CommCareCliInputError('java_not_found', 'java');
  }
  const timeoutMs = opts.timeoutMs ?? 30_000;
  const entryPath = opts.entryPath ?? [0, 0];

  let stat: fs.Stats;
  try {
    stat = await fs.promises.stat(opts.cczPath);
  } catch (e: any) {
    if (e?.code === 'ENOENT') throw new CommCareCliInputError('ccz_not_found', opts.cczPath);
    throw e;
  }
  if (!stat.isFile() || stat.size === 0) {
    throw new CommCareCliInputError('ccz_empty', opts.cczPath);
  }
  try {
    await fs.promises.access(opts.jarPath, fs.constants.R_OK);
  } catch {
    throw new CommCareCliInputError('jar_not_found', opts.jarPath);
  }

  // suite.xml drives BOTH the case seed and the menu walk (ace#1088).
  const suiteXml = readCczSuiteXml(opts.cczPath);
  const seededCaseTypes = opts.seedCaseTypes ?? extractCaseTypesFromSuite(suiteXml);
  // A property-filtered case list hides the bare seed; seed what the filter
  // states, when it is a conjunction of literal equalities (ace#2286).
  const seededCaseProperties = extractCaseSeedPlanFromSuite(suiteXml).seeds.filter((s) =>
    seededCaseTypes.includes(s.caseType),
  );
  // Lookup tables the forms read must resolve at form-init (ace#2860).
  const seededFixtureTags = opts.seedFixtureTags ?? readCczItemListFixtureTags(opts.cczPath);
  // Those roots are EMPTY, so a read of a row column cannot resolve (ace#2941).
  const emptySeededFixtureInstanceIds =
    seededFixtureTags.length === 0
      ? []
      : Array.from(
          new Set([
            ...readCczItemListInstanceIds(opts.cczPath),
            ...seededFixtureTags.map((t) => `item-list:${t}`),
          ]),
        );

  // Custom user data the CCZ reads must be PRESENT in the restore, or the
  // first `relevant=` that reads it throws (ace#2989). Seed every referenced
  // key with '' and let the caller pick a role branch.
  const seededUserData: Record<string, string> = {
    ...Object.fromEntries(readCczUserDataKeys(opts.cczPath).map((k) => [k, ''])),
    ...(opts.userData ?? {}),
  };
  // Relevance is only decidable against a restore WE wrote.
  const navUserData = opts.restorePath ? undefined : seededUserData;

  // A path suite.xml says lands on no command cannot open a form. Running it
  // anyway made the CLI index past the menu (AIOOBE) and grade the CCZ `fail`
  // for the caller's mistake — e.g. an HQ module index passed as a display
  // position (ace#2784). Say so instead.
  const nav = resolveEntryPath(entryPath, suiteXml, navUserData);
  if (nav.unresolved) {
    return {
      verdict: 'skipped',
      skip_reason: 'entry-path-unresolved',
      nav_unresolved: nav.unresolved,
      seeded_case_types: seededCaseTypes,
      seeded_fixture_tags: seededFixtureTags,
      ...(navUserData ? { seeded_user_data: navUserData } : {}),
      exit_code: -1,
      entry_path: entryPath,
      stdout: '',
      stderr: '',
      timeout_ms: timeoutMs,
      timed_out: false,
    };
  }

  // Resolve restore: caller path > seeded temp.
  let restorePath = opts.restorePath;
  let restoreTempDir: string | undefined;
  if (!restorePath) {
    restoreTempDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'ace-ccz-play-restore-'));
    restorePath = path.join(restoreTempDir, 'restore.xml');
    await fs.promises.writeFile(
      restorePath,
      buildPlayRestoreXml({
        caseTypes: seededCaseTypes,
        caseSeeds: seededCaseProperties,
        fixtureTags: seededFixtureTags,
        userData: seededUserData,
      }),
    );
  }

  const navInput = nav.navInput;

  try {
    return await new Promise<CommCareCliPlayResult>((resolve, reject) => {
      const spawnFn: CliSpawn = opts.spawnImpl ?? (spawn as unknown as CliSpawn);
      const proc = spawnFn(
        javaPath,
        ['-jar', opts.jarPath, 'play', opts.cczPath, '-r', restorePath!],
        { stdio: ['pipe', 'pipe', 'pipe'] },
      );
      // Bounded, and killed on the restart loop or the ceiling (ace#2988):
      // unbounded `+=` here took the whole ace-connect MCP down.
      const cap = captureBounded(proc, {
        restartLoopMarker: PLAY_RESTART_LOOP_MARKER,
        graceMs: opts.restartLoopGraceMs,
      });
      let timedOut = false;
      let settled = false;
      proc.stdin?.write(navInput);
      proc.stdin?.end();
      const timer = setTimeout(() => {
        timedOut = true;
        proc.kill('SIGKILL');
      }, timeoutMs);
      proc.on('error', (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        cap.dispose();
        reject(err);
      });
      proc.on('close', (code) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        cap.dispose();
        const exitCode = code === null ? -1 : code;
        const parsed = parsePlayOutput({
            exitCode,
            stdout: cap.stdout.toString(),
            stderr: cap.stderr.toString(),
            timedOut,
            timeoutMs,
            entryPath,
            killedReason: cap.killedReason,
            // Only OUR restore seeds fixtures empty; a caller-supplied
            // restore may carry real rows, so a failed read there is real.
            ...(opts.restorePath
              ? {}
              : { emptySeededFixtureInstanceIds }),
        });
        // An empty list behind a predicate we could not seed: name it, so the
        // skip says WHICH filter kept the form out of reach (ace#2286).
        const unseeded =
          parsed.skip_reason === 'empty-case-list'
            ? extractCaseSeedPlanFromSuite(
                (nav.commandId ? findEntryForCommand(suiteXml, nav.commandId) : undefined) ??
                  suiteXml,
              ).unseeded
            : [];
        resolve({
          ...parsed,
          ...(unseeded.length > 0 ? { unseeded_case_predicates: unseeded } : {}),
          seeded_case_types: seededCaseTypes,
          ...(!opts.restorePath && seededCaseProperties.length > 0
            ? { seeded_case_properties: seededCaseProperties }
            : {}),
          seeded_fixture_tags: seededFixtureTags,
          ...(navUserData ? { seeded_user_data: navUserData } : {}),
          ...(nav.commandId ? { command_id: nav.commandId } : {}),
        });
      });
    });
  } finally {
    if (restoreTempDir) {
      await fs.promises.rm(restoreTempDir, { recursive: true, force: true }).catch(() => {});
    }
  }
}

export interface ParsePlayOutputInput {
  exitCode: number;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  timeoutMs: number;
  entryPath: number[];
  /**
   * Instance ids (`instance(<id>)`) bound to item-list fixtures the play
   * restore seeded EMPTY (ace#2941). A `Logic references instance(<id>)/...
   * which is not a valid question or value` on one of these is the empty
   * seed (the row path cannot exist without rows), not a CCZ defect.
   * Omit for a caller-supplied restore, which may carry real rows.
   */
  emptySeededFixtureInstanceIds?: string[];
  /** Set when the helper killed the JVM for runaway output (ace#2988). */
  killedReason?: CliKillReason;
}

/**
 * The stream up to its first restart-loop marker (ace#2988). Every later pass
 * repeats the same failure; the first is the one that names the cause.
 */
function firstPlayPass(s: string): string {
  const i = s.indexOf(PLAY_RESTART_LOOP_MARKER);
  return i < 0 ? s : s.slice(0, i + PLAY_RESTART_LOOP_MARKER.length);
}

/**
 * Pure parser for `commcare-cli play` output.
 *
 * Verdict rules:
 *   - Timed out → fail.
 *   - Stdout/stderr contains `Unhandled Fatal Error executing CommCare app`
 *     AND a real exception class (XPath*, XForm*, Calculation Error,
 *     InvalidStructureException, etc.) → fail.
 *   - Stdout/stderr contains ONLY the benign EOF NPE
 *     (`Cannot invoke "String.startsWith(String)" because "input" is null`
 *     at `ApplicationHost.loopSession`), which fires when stdin closes
 *     mid-menu-prompt → pass. This is an artifact of piping `:quit` after
 *     a single form open; the form-init already completed cleanly.
 *   - Stdout/stderr shows the empty-casedb entity-list crash → `skipped`
 *     with `skip_reason: 'empty-case-list'` (ace#1088) — a harness gap, not
 *     a CCZ defect. Normally unreachable now that the restore seeds cases;
 *     it still fires when a case-list *filter* excludes the generic seed.
 *   - Form entry reached, then the CLI's sandbox NPEs on its missing
 *     `CaseIndexTable` → `skipped` / `cli-case-index-unsupported` (ace#2784).
 *   - Form-init asks the synthetic restore for a fixture it lacks
 *     (`FixtureInitializationException`) → `skipped` / `cli-fixture-unseeded`
 *     (ace#2860).
 *   - No form-init failure AND form entry observed (`Starting form entry` or
 *     `Form Start:`) → pass.
 *   - Otherwise → `skipped` / `form-entry-not-reached` (ace#2784). This rule
 *     used to read "otherwise → pass", which graded a walk that stopped on a
 *     case-confirm screen (exit 255, form never opened) as a clean pass. The
 *     gate exists to OBSERVE form-init; a run that observed nothing passes
 *     nothing.
 */
export function parsePlayOutput(input: ParsePlayOutputInput): CommCareCliPlayResult {
  const rawStdout = firstPlayPass(input.stdout);
  const rawStderr = firstPlayPass(input.stderr);
  const stdout = trimLog(rawStdout);
  const stderr = trimLog(rawStderr);
  const combined = `${stdout}\n${stderr}`;

  const failingBinding = extractFailingBinding(combined);
  const unresolvedXpath = extractUnresolvedXpath(combined);
  const parserMessage = extractPlayParserMessage(combined);

  // Read off the UNTRIMMED streams: the marker sits after every menu screen,
  // so on a large app it can fall past the 4KB log trim.
  const classified = classifyPlayStream(combined, input.emptySeededFixtureInstanceIds ?? []);
  const outcome: PlayStreamOutcome =
    classified === 'ok' && !reachedFormEntry(`${rawStdout}\n${rawStderr}`)
      ? 'form-entry-not-reached'
      : classified;

  // A run WE killed (restart loop / ceiling) errored somewhere. A recognised
  // harness class still grades `skipped`; anything else is `fail` — what the
  // timeout graded it before the kill existed (ace#2988).
  const killedUnexplained =
    input.killedReason !== undefined && (outcome === 'ok' || outcome === 'form-entry-not-reached');

  let verdict: CommCareCliPlayVerdict;
  let skipReason: CommCareCliPlaySkipReason | undefined;
  if (input.timedOut || outcome === 'form-init-error' || killedUnexplained) {
    verdict = 'fail';
  } else if (outcome === 'ok') {
    verdict = 'pass';
  } else {
    verdict = 'skipped';
    skipReason = outcome;
  }

  return {
    verdict,
    skip_reason: skipReason,
    exit_code: input.exitCode,
    entry_path: input.entryPath,
    failing_binding: failingBinding,
    unresolved_xpath: unresolvedXpath,
    parser_message:
      parserMessage ??
      (input.killedReason === 'restart-loop'
        ? `commcare-cli restart loop: "${PLAY_RESTART_LOOP_MARKER}" (session step threw; no known exception class in the first pass)`
        : input.killedReason === 'output-ceiling'
          ? `commcare-cli output passed ${CLI_OUTPUT_CEILING_CHARS} chars; killed`
          : undefined),
    stdout,
    stderr,
    timeout_ms: input.timeoutMs,
    timed_out: input.timedOut,
    ...(input.killedReason ? { killed_reason: input.killedReason } : {}),
  };
}

type PlayStreamOutcome = 'ok' | 'form-init-error' | CommCareCliPlaySkipReason;

/**
 * Did the CLI open the form? `ApplicationHost` prints `Starting form entry
 * with the following stack frame` as it hands the session to the form
 * player, and the player prints `Form Start:` on its first screen. Both
 * observed live on the group-payment-test Deliver CCZ (ace#2784); a walk
 * stranded on a menu or a case-confirm screen prints neither.
 */
function reachedFormEntry(s: string): boolean {
  return /Starting form entry|Form Start:/.test(s);
}

/**
 * Classify a play stream. Precedence matters:
 *
 *   1. A **known form-init defect class** always wins. This is the thing the
 *      gate exists to catch, so no later rule may mask it.
 *   2. The **empty-casedb entity-list crash** (ace#1088) — a harness gap.
 *   3. The generic "fatal marker + some other exception" catch-all.
 *
 * The ace#1088 signature is deliberately NARROW: `EntityListSubscreen` *and*
 * an index-out-of-bounds. Note what it does not use — `ApplicationHost
 * .loopSession`. Every crash unwinds through `loopSession`, so that frame is
 * never matched stream-wide; only the benign NPE's MESSAGE is (the ace#1025
 * fix — see rule 3's comment). This classifier keys on the frame that is
 * actually specific to case-list rendering.
 */
function classifyPlayStream(s: string, emptySeededFixtureIds: string[] = []): PlayStreamOutcome {
  if (!s) return 'ok';
  // (0) ace#2941: the play restore seeds each item-list fixture as an EMPTY
  // root (ace#2860), so a binding or case-list column reading a ROW column
  // (`instance(<id>)/<tag>_list/<tag>/<col>`) cannot resolve and javarosa
  // throws `Logic references <ref> which is not a valid question or value`.
  // A device receives the rows on sync, so that is UNEVALUATED. Narrow on
  // purpose: EVERY unresolved ref in the stream must be an empty-seeded
  // fixture, and no parser-class defect may be present; otherwise rule (1).
  // (0b) ace#2989: a read of custom user data the restore does not carry
  // (`instance(commcaresession)/session/user/data/<key>`) — typically a menu
  // `relevant=` thrown from `MenuLoader.menuIsRelevant` before any form opens.
  // Same narrowness: every unresolved ref must be unseeded user data or an
  // empty-seeded fixture, with no parser-class defect.
  const harnessRefs = classifyHarnessOnlyRefs(s, emptySeededFixtureIds);
  if (harnessRefs) return harnessRefs;
  // (1) Real form-init defects we care about. XPathTypeMismatchException is
  // the bednet class; XPathException is any other XPath-eval failure;
  // XFormParseException is a structural defect we'd catch in `validate`
  // too but is also visible here; "Calculation Error" / "Logic references"
  // are XPathTypeMismatchException's user-facing message.
  if (
    /(XPathTypeMismatchException|XPathException|XFormParseException|InvalidStructureException|InvalidResourceException|UnresolvedResourceException|Calculation Error|Logic references)/i.test(
      s,
    )
  ) {
    return 'form-init-error';
  }
  // (2) The case list rendered zero rows and the CLI indexed [0] of it. The
  // form was never opened, so this cannot be a form-init defect.
  if (
    /EntityListSubscreen/.test(s) &&
    /(?:ArrayIndex)?IndexOutOfBoundsException/.test(s)
  ) {
    return 'empty-case-list';
  }
  // (2b) Form-init evaluated a casedb INDEX query (`case[index/parent = …]`,
  // typically a `join()` in an xforms-ready setvalue) and the CLI's in-memory
  // case sandbox has no CaseIndexTable. Verbatim, group-payment-test Deliver
  // m3-f0 / m4-f0 (ace#2784):
  //   NullPointerException: Cannot invoke "…CaseIndexTable.getCasesMatchingIndex
  //   (String, String)" because "this.caseIndexTable" is null
  //     at …CaseInstanceTreeElement.performCaseIndexQuery(…)
  //     at org.javarosa.core.model.FormDef.initialize(…)
  // A device builds that table, so this is the harness's limit. Rule (1) still
  // runs first: a real XPath defect in the same stream is never masked.
  if (/"this\.caseIndexTable" is null|CaseInstanceTreeElement\.performCaseIndexQuery/.test(s)) {
    return 'cli-case-index-unsupported';
  }
  // (2c) Form-init asked the restore for a fixture it does not carry
  // (ace#2860). Verbatim, smallholder-seasonal Deliver m0-f0:
  //   CommCareInstanceInitializer$FixtureInitializationException: Unable to
  //   find lookup table: jr://fixture/item-list:seasonal_calendar
  //     at …CommCareInstanceInitializer.loadFixtureRoot(…)
  //     at org.javarosa.core.model.FormDef.initialize(…)
  // A device gets the table on sync, so a missing fixture in the SYNTHETIC
  // restore is the harness's gap. Rule (1) still runs first.
  if (/FixtureInitializationException/.test(s)) {
    return 'cli-fixture-unseeded';
  }
  // (3) `Unhandled Fatal Error executing CommCare app` followed by ANY other
  // exception class (not the benign `String.startsWith` NPE). The CLI
  // closes the input stream when stdin EOFs at a menu prompt, and the
  // loopSession reader returns null, throwing NPE on
  // `input.startsWith(":")` at ApplicationHost.java:267. That's benign —
  // form-init already completed.
  //
  // The NPE MESSAGE is tested against the WHOLE stream (ace#1025): stderr
  // routinely carries `XForm Parse Warning` lines ahead of the NPE (any
  // select1 whose option values contain spaces — the standard ACE Learn
  // shape), so the NPE is not reliably the first line after the marker.
  // The message is unique to the stdin-EOF case, so stream-wide is safe.
  // The loopSession FRAME test stays pinned to the captured line: every
  // crash unwinds through loopSession, so matching that frame stream-wide
  // would reclassify real crashes as benign.
  const fatalLine = /Unhandled Fatal Error executing CommCare app\s*(.+)/.exec(s);
  if (fatalLine && fatalLine[1]) {
    const afterFatal = fatalLine[1];
    const benignEof =
      /String\.startsWith\(String\).*because "input" is null/.test(s) ||
      /ApplicationHost\.loopSession\(ApplicationHost\.java:\d+\)/.test(afterFatal);
    if (!benignEof) return 'form-init-error';
  }
  return 'ok';
}

/**
 * When EVERY `Logic references <ref> which is not a valid question or value`
 * in the stream is a read the harness cannot satisfy, name the class; else
 * undefined. A ref is harness-only when it is custom user data
 * (`instance(commcaresession)/session/user/data/…`, ace#2989) or an
 * empty-seeded item-list instance (ace#2941). Any parser-class defect, or any
 * other unresolved ref, leaves the stream to rule (1).
 */
function classifyHarnessOnlyRefs(
  s: string,
  emptyFixtureIds: string[],
): 'cli-user-data-unseeded' | 'cli-fixture-unseeded' | undefined {
  if (
    /(XFormParseException|InvalidStructureException|InvalidResourceException|UnresolvedResourceException)/.test(
      s,
    )
  ) {
    return undefined;
  }
  const refs = Array.from(
    s.matchAll(/Logic references\s+(.+?)\s+which is not a valid question or value/g),
    (m) => m[1],
  );
  if (refs.length === 0) return undefined;
  const idSet = new Set(emptyFixtureIds);
  let userData = false;
  for (const ref of refs) {
    const m = /^instance\(\s*(?:'([^']*)'|"([^"]*)"|([^)\s]*))\s*\)(\S*)/.exec(ref);
    const id = m ? (m[1] ?? m[2] ?? m[3]) : undefined;
    if (id === 'commcaresession' && /^\/session\/user\/data\/[^/\s]+$/.test(m![4])) {
      userData = true;
      continue;
    }
    if (id !== undefined && idSet.has(id)) continue;
    return undefined;
  }
  return userData ? 'cli-user-data-unseeded' : 'cli-fixture-unseeded';
}

function extractFailingBinding(s: string): string | undefined {
  const m = s.match(/Error in calculation for (\S+)/);
  return m ? m[1] : undefined;
}

function extractUnresolvedXpath(s: string): string | undefined {
  const m = s.match(/Logic references\s+(\S+)\s+which is not a valid question or value/);
  return m ? m[1] : undefined;
}

function extractPlayParserMessage(s: string): string | undefined {
  // Try real exception classes first.
  const exc = s.match(
    /(XPathTypeMismatchException|XPathException|XFormParseException|InvalidStructureException|InvalidResourceException|UnresolvedResourceException):\s*([^\n]+)/,
  );
  if (exc) return `${exc[1]}: ${exc[2].trim()}`;
  // Fall back to "Calculation Error" form ("XPathTypeMismatchException"
  // sometimes wraps with this prefix on the same line).
  const calc = s.match(/Calculation Error:\s*([^\n]+)/);
  if (calc) return `Calculation Error: ${calc[1].trim()}`;
  return undefined;
}

// ---------------------------------------------------------------------------
// Case reachability + case-transaction presence (dimagi-internal/ace#977)
// ---------------------------------------------------------------------------

export interface UnreachableCaseList {
  /** The `mN-fM` command whose entry declares no entity datum. */
  commandId: string;
  /** The `detail` ids the module configured but can never show. */
  detailIds: string[];
  /**
   * The case type this module declares, derived from its registration datum id
   * (`case_id_new_<case_type>_<n>` — HQ's own convention) or, failing that, from
   * a `@case_type` predicate inside the entry. `undefined` when neither is
   * present, in which case the finding stays a blocker (conservative).
   */
  caseType?: string;
  /**
   * `'blocker'` — no entry ANYWHERE in the app pushes a selectable list over
   * this case type, so the case type is dead app-wide. That is the ace#977
   * defect: dead configuration authored only to satisfy a validator.
   *
   * `'info'` — a sibling entry DOES push a selectable list over the same case
   * type, so the case type is reachable and the release is fine. The details on
   * THIS module are inert, but Nova refuses to remove them (see below), so this
   * must not block. Downgraded per dimagi-internal/ace#1281. Also `'info'` for
   * a DECLARED write-only record type nothing in the app loads (`writeOnly`,
   * dimagi-internal/ace#3327).
   */
  severity: 'blocker' | 'info';
  /** For `severity: 'info'`: the command id whose entry provides the live list. */
  reachableVia?: string;
  /**
   * `true` when the case type is in the caller's `writeOnlyCaseTypes` AND the
   * released app was proven not to load it: no other suite entry and no form
   * names it in a `@case_type` predicate. The inert list is then the shape
   * Nova forces on any module declaring a case type, not a defect (ace#3327).
   */
  writeOnly?: true;
  /**
   * When the case type was DECLARED write-only but something in the app loads
   * it: the loaders (`mN-fM` suite entries, or `form #i` indexes into the
   * caller's `formXmls`). The declaration is contradicted, so it stays a
   * blocker; the remedy is the PDD or the form, not the gate.
   */
  loadedBy?: string[];
}

/** Options for {@link findUnreachableCaseLists} (dimagi-internal/ace#3327). */
export interface FindUnreachableCaseListsOptions {
  /**
   * Case types the PDD declares write-only: created (or updated) by forms,
   * read by reports, never opened by a worker. Comes from the
   * `write_only_case_types` frontmatter of `pdd-to-deliver-app_summary.md`,
   * never derived here. Absent or empty ⇒ nothing is excused.
   */
  writeOnlyCaseTypes?: readonly string[];
  /**
   * Every form XML in the released CCZ. Needed to PROVE a declared write-only
   * type is loaded by no form; without it a declaration excuses nothing.
   */
  formXmls?: readonly string[];
}

/**
 * Every case type the app can actually put a selectable list on screen for,
 * mapped to the first command id that does so.
 *
 * "Selectable" = an entity datum: a `nodeset` over `casedb` filtered on
 * `@case_type`, WITH a `detail-select` naming the list to render. Both halves
 * matter — a `nodeset` datum with no `detail-select` renders no list, and a
 * `detail-select` with no `nodeset` has no rows to render.
 */
export function findReachableCaseTypes(suiteXml: string): Map<string, string> {
  const reachable = new Map<string, string>();
  if (!suiteXml) return reachable;

  for (const entryMatch of suiteXml.matchAll(/<entry\b[\s\S]*?<\/entry>/g)) {
    const entry = entryMatch[0];
    const commandId = entry.match(/<command\s+id="([^"]+)"/)?.[1];
    if (!commandId) continue;

    for (const datumMatch of entry.matchAll(/<datum\b[^>]*>/g)) {
      const datum = datumMatch[0];
      if (!/\bnodeset\s*=/.test(datum)) continue;
      if (!/\bdetail-select\s*=/.test(datum)) continue;
      for (const t of matchCaseTypePredicates(datum)) {
        if (!reachable.has(t)) reachable.set(t, commandId);
      }
    }
  }

  return reachable;
}

/** Case types named in `@case_type='x'` predicates within a fragment. */
function matchCaseTypePredicates(fragment: string): string[] {
  const out: string[] = [];
  for (const m of fragment.matchAll(/@case_type\s*=\s*(?:'([^']*)'|(?:"|&quot;)([^"&]*)(?:"|&quot;))/g)) {
    const t = m[1] ?? m[2];
    if (t) out.push(t);
  }
  return out;
}

/**
 * The case type a non-entity entry is authored around. HQ names a
 * case-CREATE datum `case_id_new_<case_type>_<index>`
 * (observed live: `case_id_new_community_0` on the spark-facilitator
 * 2026-08-13 Deliver build), which is the only place suite.xml states a
 * registration module's case type.
 */
function deriveEntryCaseType(entry: string): string | undefined {
  for (const datumMatch of entry.matchAll(/<datum\b[^>]*\bid="([^"]+)"[^>]*>/g)) {
    const m = datumMatch[1].match(/^case_id_new_(.+)_\d+$/);
    if (m) return m[1];
  }
  return matchCaseTypePredicates(entry)[0];
}

/**
 * Modules that configure a case list which the app can never put on screen.
 *
 * ## The defect (ace#977)
 *
 * `pdd-to-deliver-app` Step 4d ("Case-list column heal") calls
 * `add_case_list_columns` on every case-CREATE module whose `caseListConfig`
 * has no columns — purely to clear a Nova `validate_app` error. On a
 * REGISTRATION-ONLY module that column set is unreachable by construction:
 * the entry's only session datum is `function="uuid()"`, so no entity-selection
 * screen is ever pushed and the configured `m0_case_short` / `m0_case_long`
 * details are dead configuration. ACE authors the decorative list itself.
 *
 * ## Why nothing else catches it
 *
 * `commcare-cli play` only reports `skipped/empty-case-list` when a case-list
 * screen is actually PUSHED. With no entity datum it walks straight to form
 * entry and returns a clean `pass` — so the app is verified green while
 * carrying a list no worker can reach.
 *
 * The discriminator is the same one `deriveNavInput` already uses and has
 * already calibrated live: only a datum backed by `nodeset` puts an entity
 * list on screen; `value=` / `function=` datums are computed silently.
 *
 * ## Severity is APP-WIDE, not per-module (dimagi-internal/ace#1281)
 *
 * The per-module form of this check was a false positive by construction, and
 * halted Phase 3 on essentially every ACE Deliver app. Nova will not let the
 * producer side fix it: asked to remove the last case-list column from exactly
 * this shape it refused, verbatim —
 *
 *   > This change wasn't applied because the resulting app has a problem:
 *   > - Module "CBF Registration" shows "community" cases but its Results
 *   >   screen has no visible fields. Every case list needs at least one
 *   >   visible Results field so users can tell rows apart and pick which case
 *   >   to open. Add or restore an identifying field such as "case_name" on
 *   >   Results. Nothing was changed.
 *
 * So Nova REQUIRES >=1 visible Results column on any module declaring a case
 * type, and the inert detail is unavoidable. Both constraints cannot be
 * satisfied, and the checker was the half that had to move.
 *
 * The surviving BLOCKER is the original intent, narrowed: a case type no entry
 * anywhere in the app can put on screen. When a sibling module DOES provide a
 * real list over the same case type (proven live on
 * spark-facilitator/20260813-2126: `m0-f0` walks menu -> uuid() datum -> form
 * with no Case screen, while `m1-f0` renders `Case | demo` over the same
 * `community` type), the finding is informational and the release passes.
 *
 * ## Declared write-only record types (dimagi-internal/ace#3327)
 *
 * A record type workers create but never reopen (smallholder-seasonal's
 * `escalation`, read only by reports) has no sibling list, so the rule above
 * left it an unclearable blocker: Nova forces the inert list, and the only
 * remedy the skill named, "add the followup form", invents scope the PDD
 * rules out. suite.xml alone cannot tell that type from an ace#977 app whose
 * followup was simply never built, so the intent comes from the caller
 * (`writeOnlyCaseTypes`, the PDD's declaration) and the app must agree: the
 * finding drops to `info` only when no OTHER suite entry and no form in
 * `formXmls` names the type in a `@case_type` predicate. A declared type that
 * something does load stays a blocker and names the loaders (`loadedBy`).
 */
export function findUnreachableCaseLists(
  suiteXml: string,
  opts: FindUnreachableCaseListsOptions = {},
): UnreachableCaseList[] {
  if (!suiteXml) return [];
  const out: UnreachableCaseList[] = [];
  const reachable = findReachableCaseTypes(suiteXml);
  const writeOnly = new Set(opts.writeOnlyCaseTypes ?? []);
  const entries = [...suiteXml.matchAll(/<entry\b[\s\S]*?<\/entry>/g)].map((m) => m[0]);
  /** Who in the app loads `caseType`, other than the entry `self`. */
  const loadersOf = (caseType: string, self: string): string[] => {
    const loaders: string[] = [];
    for (const e of entries) {
      if (e === self) continue;
      if (matchCaseTypePredicates(e).includes(caseType)) {
        loaders.push(e.match(/<command\s+id="([^"]+)"/)?.[1] ?? 'suite entry');
      }
    }
    (opts.formXmls ?? []).forEach((f, i) => {
      if (matchCaseTypePredicates(f).includes(caseType)) loaders.push(`form #${i}`);
    });
    return loaders;
  };

  for (const entry of entries) {
    const commandId = entry.match(/<command\s+id="([^"]+)"/)?.[1];
    if (!commandId) continue;

    // Does this entry put an entity list on screen? Same rule as deriveNavInput.
    const hasEntityDatum = [...entry.matchAll(/<datum\b[^>]*>/g)].some((d) =>
      /\bnodeset\s*=/.test(d[0]),
    );
    if (hasEntityDatum) continue;

    // It doesn't. Does it nonetheless reference case-list details?
    const detailIds = new Set<string>();
    for (const ref of entry.matchAll(/\b(?:detail-select|detail-confirm)\s*=\s*"([^"]+)"/g)) {
      detailIds.add(ref[1]);
    }
    const explicitDetailRef = detailIds.size > 0;
    const caseType = deriveEntryCaseType(entry);

    // A CASELESS survey entry (every ACE Learn app) is not a finding
    // (dimagi-internal/ace#3167). HQ's suite generator emits a default
    // `mN_case_short` detail (one `case_name` column) for EVERY module, survey
    // modules with no case type included, so the mN_case_* convention below
    // would otherwise name it. With no case type, no case datum and no
    // explicit detail reference, there is no case list to be unreachable.
    // Observed: bednet-check-2-visit/20261018-0554 Learn build dd88423c and
    // connect-fi/20261018-1440 Learn build 185da9fc, both `caseTypes: []`.
    const hasCaseDatum = [...entry.matchAll(/<datum\b[^>]*\bid="([^"]+)"/g)].some((d) =>
      /^case_id/.test(d[1]),
    );
    if (!caseType && !hasCaseDatum && !explicitDetailRef) continue;
    // A module's details are also discoverable by the mN_case_* convention when
    // the entry references them only indirectly.
    const moduleIdx = commandId.match(/^m(\d+)/)?.[1];
    if (moduleIdx !== undefined) {
      for (const d of suiteXml.matchAll(
        new RegExp(`<detail\\b[^>]*\\bid="(m${moduleIdx}_case_[a-z]+)"`, 'g'),
      )) {
        detailIds.add(d[1]);
      }
    }

    if (detailIds.size === 0) continue;

    const reachableVia = caseType ? reachable.get(caseType) : undefined;
    // ace#3327: a declared write-only type is excused only when the forms were
    // supplied (the proof) and nothing in the app loads it.
    let declaredWriteOnly: { loaders: string[] } | undefined;
    if (!reachableVia && caseType && writeOnly.has(caseType) && opts.formXmls) {
      declaredWriteOnly = { loaders: loadersOf(caseType, entry) };
    }
    const isWriteOnly = declaredWriteOnly?.loaders.length === 0;
    out.push({
      commandId,
      detailIds: Array.from(detailIds).sort(),
      ...(caseType ? { caseType } : {}),
      severity: reachableVia || isWriteOnly ? 'info' : 'blocker',
      ...(reachableVia ? { reachableVia } : {}),
      ...(isWriteOnly ? { writeOnly: true as const } : {}),
      ...(declaredWriteOnly && !isWriteOnly ? { loadedBy: declaredWriteOnly.loaders } : {}),
    });
  }

  return out;
}

/**
 * Does this form XML carry a CommCare case transaction?
 *
 * Counts BOTH shapes seen in the wild on ACE-built apps:
 *   - top-level, directly under `/data` (the released-CCZ shape observed on
 *     hh-poverty-targeting/20260813-1612: `<create>` plus 34 `<update>`
 *     properties, one per declared binding)
 *   - nested inside `__nova_operations` (a Vellum `SaveToCase`, observed on
 *     spark-facilitator/20260812-1635)
 *
 * Anchored on the `case/transaction/v2` NAMESPACE rather than the bare tag
 * name, so it cannot be fooled by an unrelated `<case>` element.
 *
 * This one PASSES today. It is a regression preventer, and it exists because
 * the alternative — periodically re-grepping a build by hand — is what made
 * ace#977 non-probative for a month across three separate investigations.
 */
export function hasCaseTransaction(formXml: string): boolean {
  if (!formXml) return false;
  const NS = 'http://commcarehq.org/case/transaction/v2';
  // Either the element carries the namespace inline, or the doc binds a prefix
  // to it and the element uses that prefix.
  if (new RegExp(`<case\\b[^>]*xmlns\\s*=\\s*["']${NS}["']`).test(formXml)) return true;
  const prefix = formXml.match(
    new RegExp(`xmlns:([A-Za-z0-9_.-]+)\\s*=\\s*["']${NS}["']`),
  )?.[1];
  return prefix ? new RegExp(`<${prefix}:case\\b`).test(formXml) : false;
}
