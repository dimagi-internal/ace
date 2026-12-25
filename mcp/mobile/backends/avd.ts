import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  AvdBootError,
  AvdBootTimeoutError,
  AdbError,
  ShellTimeoutError,
  AvdNotProvisionedError,
  AvdContendedError,
} from '../errors.js';
import { selectAvd, type AvdPoolEntry } from '../avd-allocator.js';
import { classifyAdbEcho, REACHABILITY_TOKEN, type ReachabilityVerdict } from '../device-reachable.js';
import { readProvisionedMarker, markerProvesFor } from '../avd-provisioned-marker.js';
import { parseUiHierarchy } from './remote-io.js';
import {
  DEFAULT_MOCK_LOCATION,
  ENVIRONMENT_BASELINE_KEYS,
  environmentBaselineFingerprint,
} from '../environment-baseline.js';
import { resolveActiveSelectorMapId } from '../recipe-resolver.js';
import { checkAvdProvisioned } from '../avd-provisioning.js';
import { findLatestBootLog, bootLogTail, fatalBootLine } from '../boot-log.js';
import { checkAvdContention, clearStaleAvdLock } from '../avd-contention.js';
import type { AvdInfo, ApkInfo, UiDumpResult, SnapshotResult, LocalDiagnostics, ContentionSummary } from '../types.js';
import {
  classifyAvdContention,
  parseEmulatorProcesses,
  parsePsRows,
  resolveAvdPoolFreedom,
  type PsRow,
} from '../../../lib/mobile-contention.js';
import { scopeOrphanQemuKills, scopePortRescueKills } from '../../../lib/avd-orphan-scope.js';
import {
  applyBootClaims,
  planExhaustedBootClaim,
  type BootClaim,
} from '../../../lib/avd-boot-claim.js';
import { resolveAdbServerPort, resolveEmulatorPair, recordSessionLock, isTcpPortFree, occupiedConsolePortIsFatal } from '../port-allocator.js';
import {
  listLiveSessionLocks,
  withAllocatorMutex,
  surveyAndReapBootClaims,
  tryAcquireBootClaim,
  releaseBootClaim,
} from '../session-lock.js';

// Per-phase budgets for the post-spawn three-phase boot wait.
//
// Phase A — adb-register: serial appears in `adb devices` with state `device`.
//   On a fresh `-wipe-data` cold-boot, the serial pops in the list within ~5s
//   as `offline`, then flips to `device` ~5-15s later. 60s comfortably covers
//   slow disk or contention on a shared CI box. The MUST-HAVE bug fix: don't
//   treat the brief `offline` window as fatal.
//
// Phase B — boot-completed: `getprop sys.boot_completed` returns "1".
//   Typically 10-30s after `device`; 120s budget tolerates slow images
//   (google_apis_playstore is notably slower than google_apis on cold-boot).
//
// Phase C — storage-mount: `/storage/emulated/0` is mounted.
//   Usually a couple of seconds after boot_completed; 30s is plenty.
//
// `AVD_BOOT_TIMEOUT_MS` scales phases A and B (dimagi-internal/ace#1063).
// The AVD_BOOT_TIMEOUT error's own remediation text has always told
// operators to "bump AVD_BOOT_TIMEOUT_MS" — but nothing read it, so the
// advice could not be followed and the only escape was the `bootWait`
// constructor option, which the MCP server does not expose
// (`new MobileClient()` takes no opts). Rather than delete the advice,
// honour it. A cold full startup on a contended host genuinely overruns
// 60s — measured 60,876ms on a two-macOS-user machine, and the emulator's
// own log says "performing a full startup. This may take upto two minutes."
function envBootTimeoutMs(): number | undefined {
  const raw = process.env.AVD_BOOT_TIMEOUT_MS;
  if (!raw) return undefined;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}
const AVD_PHASE_ADB_REGISTER_MS = envBootTimeoutMs() ?? 60_000;
const AVD_PHASE_BOOT_COMPLETED_MS = envBootTimeoutMs() ?? 120_000;
const AVD_PHASE_STORAGE_MOUNT_MS = 30_000;
const AVD_PHASE_POLL_MS = 1_000;

// Per-AVD boot-claim budget (ace#1821), as a MULTIPLE of this backend's own
// adb-register budget rather than an independent constant.
//
// The claim is held from just before the AVD is mutated (config.ini camera
// patch, `emu kill` of a prior instance, the `-wipe-data` spawn) until the
// emulator registers with adb — at which point it IS in the process table and
// the `ps`-based `held` signal takes over. So the longest a boot can
// legitimately hold a claim is the adb-register wait plus the pre-spawn work,
// which is what the 1.25x buys. Deriving it means an `AVD_BOOT_TIMEOUT_MS`
// override — or a test's injected `bootWait` — moves the claim budget with it,
// instead of a waiter blocking for 75s over a boot that gave up in 2s.
//
// It is deliberately NOT `ALLOCATOR_MUTEX_TIMEOUT_MS` (30s). That mutex
// brackets a few milliseconds of TCP probing, so 30s there means "the holder
// is broken"; a flat 30s here would mean "pre-empt a perfectly healthy
// concurrent boot at the halfway mark", recreating the collision this closes.
const BOOT_CLAIM_BUDGET_FACTOR = 1.25;
/** 250ms, not the allocator mutex's 50ms — this wait is ~1500x longer. */
const BOOT_CLAIM_POLL_MS = 250;

/**
 * Where AVDs live on disk, per platform.
 *
 * The convention: `$ANDROID_AVD_HOME` if set, else `$ANDROID_SDK_HOME/.android/avd`,
 * else `~/.android/avd` (the default Android Studio drops them in on every OS).
 * This path is the same on macOS, Linux, and Windows under WSL2; on native
 * Windows it's `%USERPROFILE%\.android\avd\`, which Node's path APIs handle
 * transparently via `os.homedir()`.
 */
function avdHomeDir(): string {
  if (process.env.ANDROID_AVD_HOME) return process.env.ANDROID_AVD_HOME;
  if (process.env.ANDROID_SDK_HOME) return path.join(process.env.ANDROID_SDK_HOME, '.android', 'avd');
  return path.join(os.homedir(), '.android', 'avd');
}

export interface ShellResult {
  stdout: string;
  stderr: string;
  exitCode: number;
}

/**
 * `env` is an optional per-call override merged OVER the shell's normal
 * environment (`shellEnv()` in `defaultShell`) — never a replacement.
 * Used by `MaestroBackend.captureUiDump` to pin `ANDROID_ADB_SERVER_PORT`
 * for its bare `adb` calls without needing its own wrapped-shell instance
 * (ace#2309): `AvdBackend.makeAdbShell` solves the same problem for
 * `adb`-prefixed calls by mutating `process.env` around the spawn, but
 * `MaestroBackend` is handed a raw `ShellFn` with no such wrapper, so the
 * override has to travel through `opts` instead.
 */
export type ShellFn = (
  cmd: string,
  args: string[],
  opts?: { timeoutMs?: number; cwd?: string; env?: NodeJS.ProcessEnv },
) => Promise<ShellResult>;

/**
 * Resolve a `JAVA_HOME` for the current platform if the user hasn't already
 * exported one. Maestro and avdmanager both need a JDK 17+ on the path; the
 * common operator stumbling block on a fresh shell is that `which java`
 * resolves to the macOS stub at `/usr/bin/java` which prints
 * "Unable to locate a Java Runtime" because no JDK is installed at the
 * system path.
 *
 * Resolution order:
 *   1. `JAVA_HOME` from process env (operator/CI override wins)
 *   2. `/usr/libexec/java_home` (macOS only — picks the highest version)
 *   3. Homebrew prefix on Apple Silicon (`/opt/homebrew/opt/openjdk@17`)
 *   4. Homebrew prefix on Intel Mac (`/usr/local/opt/openjdk@17`)
 *   5. Common Linux paths (`/usr/lib/jvm/java-17-openjdk*`)
 *   6. Windows: `%ProgramFiles%\Eclipse Adoptium\jdk-17.*` glob
 *
 * Returns the resolved path or `null` if nothing matched. The caller adds
 * `<JAVA_HOME>/bin` to PATH before spawning.
 */
function resolveJavaHome(): string | null {
  if (process.env.JAVA_HOME && fs.existsSync(process.env.JAVA_HOME)) return process.env.JAVA_HOME;

  // macOS: java_home is bundled with every macOS build, even without a JDK.
  if (process.platform === 'darwin') {
    try {
      const { execSync } = require('node:child_process') as typeof import('node:child_process');
      const out = execSync('/usr/libexec/java_home -v 17 2>/dev/null', { encoding: 'utf8' }).trim();
      if (out && fs.existsSync(out)) return out;
    } catch { /* fall through */ }
    for (const candidate of [
      '/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home',
      '/usr/local/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home',
    ]) {
      if (fs.existsSync(candidate)) return candidate;
    }
  } else if (process.platform === 'linux') {
    for (const candidate of [
      '/usr/lib/jvm/java-17-openjdk-amd64',
      '/usr/lib/jvm/java-17-openjdk-arm64',
      '/usr/lib/jvm/temurin-17-jdk',
      '/usr/lib/jvm/default-java',
    ]) {
      if (fs.existsSync(candidate)) return candidate;
    }
  } else if (process.platform === 'win32') {
    const pf = process.env['ProgramFiles'] || 'C:\\Program Files';
    for (const dir of [
      path.join(pf, 'Eclipse Adoptium'),
      path.join(pf, 'Java'),
    ]) {
      if (!fs.existsSync(dir)) continue;
      const matches = fs.readdirSync(dir).filter((n) => /jdk-?17/i.test(n));
      if (matches.length) return path.join(dir, matches[0]);
    }
  }
  return null;
}

/**
 * Locate the maestro CLI even when the operator's shell rc additions
 * haven't propagated to the spawned MCP server. The official installer
 * drops the launcher at `~/.maestro/bin/maestro` on macOS / Linux and
 * `%USERPROFILE%\.maestro\bin\maestro.bat` on Windows, then tries to
 * append `~/.maestro/bin` to the user's shell rc — which never reaches
 * a Claude-Code-Desktop child process spawned before the install.
 *
 * Resolution order:
 *   1. `MAESTRO_BIN` from process env (operator/CI override wins)
 *   2. `~/.maestro/bin/maestro[.bat]` (official installer default)
 *
 * Returns the path to the bin DIRECTORY (not the binary itself) so
 * shellEnv can prepend it to PATH, or null if nothing matched.
 */
function resolveMaestroBinDir(): string | null {
  if (process.env.MAESTRO_BIN && fs.existsSync(process.env.MAESTRO_BIN)) {
    return path.dirname(process.env.MAESTRO_BIN);
  }
  const homeBin = path.join(os.homedir(), '.maestro', 'bin');
  const launcher = process.platform === 'win32' ? 'maestro.bat' : 'maestro';
  if (fs.existsSync(path.join(homeBin, launcher))) return homeBin;
  return null;
}

/**
 * Extract adb fork-server listening ports from a `ps -eo command=` dump.
 *
 * An adb daemon's command line carries `-L tcp:<port>` when it was started on
 * a non-default port, and a bare `adb ... fork-server server` when it is on
 * the 5037 default. Both forms count — the whole point is to see EVERY server
 * on the host, including sibling macOS accounts' when they are visible.
 *
 * Pure + deduped + sorted, so it is unit-testable without a process table.
 */
export function parseAdbServerPorts(psOutput: string): number[] {
  const ports = new Set<number>();
  for (const line of psOutput.split('\n')) {
    if (!/\badb\b/.test(line) || !/fork-server|start-server/.test(line)) continue;
    const m = /-L\s+tcp:(\d+)/.exec(line);
    if (m) {
      const p = Number.parseInt(m[1], 10);
      if (Number.isFinite(p) && p > 0) ports.add(p);
    } else {
      ports.add(5037);
    }
  }
  return [...ports].sort((a, b) => a - b);
}

/**
 * Did the UI dump FAIL, as opposed to landing on a screen with no hierarchy?
 *
 * Both produce `xml: ''`. Only one of them is a fact about the screen, and
 * conflating them is half of dimagi-internal/ace#1155 — an unwritten
 * `window_dump.xml` was read as "nothing on screen", which then collapsed
 * into an `unknown` classification that told the operator nothing about the
 * actual fault (Android's single UiAutomation slot was held by a concurrent
 * automation client).
 *
 * Three independent failure tells, any one of which is sufficient:
 *   1. `uiautomator dump` exited non-zero.
 *   2. Its own output carries the UiAutomation-acquisition stack.
 *   3. The read-back `cat` failed / reported the file missing.
 *
 * An EMPTY `cat` with a clean exit is deliberately NOT a failure — that is
 * the genuine "no hierarchy" case and must stay distinguishable.
 *
 * Pure: all inputs are supplied, so this is unit-testable without a device.
 */
export function detectUiDumpFailure(
  dumpExitCode: number,
  dumpOutput: string,
  catOutput: string,
  catExitCode: number,
): boolean {
  if (dumpExitCode !== 0) return true;
  if (catExitCode !== 0) return true;
  if (/No such file or directory/i.test(catOutput)) return true;
  if (
    /UiAutomation\.connectWithTimeout|registerUiTestAutomationServiceLocked|ERROR:\s*could not get idle state/i.test(
      dumpOutput,
    )
  ) {
    return true;
  }
  return false;
}

/**
 * Build a child-process env that includes a resolved JAVA_HOME and a PATH
 * that contains its bin/. Used by every shell call so maestro/avdmanager
 * Just Work even from a fresh non-login shell.
 */
function shellEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  const sep = process.platform === 'win32' ? ';' : ':';
  const prepend = (dir: string) => {
    if (!env.PATH || !env.PATH.split(sep).includes(dir)) {
      env.PATH = `${dir}${sep}${env.PATH ?? ''}`;
    }
  };

  const javaHome = resolveJavaHome();
  if (javaHome) {
    env.JAVA_HOME = javaHome;
    prepend(path.join(javaHome, 'bin'));
  }

  const maestroBinDir = resolveMaestroBinDir();
  if (maestroBinDir) prepend(maestroBinDir);

  return env;
}

/**
 * Wrap a `ShellFn` so every `adb` call carries `ANDROID_ADB_SERVER_PORT`
 * pinned to this session's ALLOCATED adb server (`port-allocator.ts` walks
 * upward from 5037 on a busy host). Non-`adb` commands pass through
 * untouched. The port travels through `opts.env` (merged over the normal
 * env by `defaultShell`), so nothing mutates `process.env`; an explicit
 * per-call `ANDROID_ADB_SERVER_PORT` from the caller still wins.
 *
 * Exists for `MaestroBackend`, which `MobileClient` used to build on bare
 * `defaultShell`: its driver-install gate (`waitForDeviceBooted`'s
 * `adb -s <serial> get-state`) then polled 5037 — on a contended host
 * another macOS account's server, which has never heard of this session's
 * emulator — and failed every heal at 180s while the device sat `device`
 * on the allocated port (dimagi-internal/ace#2793).
 */
export function pinAdbServerPort(inner: ShellFn, resolvePort: () => Promise<number>): ShellFn {
  return async (cmd, args, opts) => {
    if (cmd !== 'adb') return inner(cmd, args, opts);
    const port = await resolvePort();
    return inner(cmd, args, {
      ...opts,
      env: { ANDROID_ADB_SERVER_PORT: String(port), ...opts?.env },
    });
  };
}

export const defaultShell: ShellFn = (cmd, args, opts = {}) =>
  new Promise((resolve, reject) => {
    const env = opts.env ? { ...shellEnv(), ...opts.env } : shellEnv();
    const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], env, cwd: opts.cwd });
    let stdout = '', stderr = '';
    child.stdout.on('data', (d) => (stdout += d.toString()));
    child.stderr.on('data', (d) => (stderr += d.toString()));
    const timer = opts.timeoutMs
      ? setTimeout(() => {
          child.kill('SIGKILL');
          // Typed (ace#1164): a bare string here matched the transient-throw
          // classifier's `timeout` substring and triggered full-journey
          // replays on wedged subprocesses.
          reject(new ShellTimeoutError(cmd, args, opts.timeoutMs!));
        }, opts.timeoutMs)
      : null;
    child.on('exit', (code) => {
      if (timer) clearTimeout(timer);
      resolve({ stdout, stderr, exitCode: code ?? 0 });
    });
    child.on('error', (e) => {
      if (timer) clearTimeout(timer);
      reject(e);
    });
  });

export interface AvdBackendOpts {
  shell?: ShellFn;
  /**
   * Skip the env-aware adb-port injection wrapper. Tests pass their own
   * `shell` mock and don't want the wrapper second-guessing the calls.
   * Production code never sets this.
   */
  rawShell?: boolean;
  /**
   * Override the post-spawn three-phase boot-wait budgets and poll
   * interval. Tests pass tiny values (~100ms total) so timeout cases
   * land deterministically without sleeping seconds in CI. Production
   * leaves these undefined and uses the constants at the top of the
   * module.
   */
  bootWait?: {
    adbRegisterMs?: number;
    bootCompletedMs?: number;
    storageMountMs?: number;
    pollMs?: number;
  };
  /**
   * Skip the cross-user port collision probe in `sweepStaleEmulatorState`
   * (Step 3). Tests with a mocked `shell` don't want a real TCP-bind
   * probe firing against the host's network state — the probe bypasses
   * the mock and would surface as "Emulator console port 5554 is in
   * use" any time the test host happens to be running its own AVD on
   * 5554 (developer dogfooding, CI hosts with persistent emulators).
   * Production code never sets this; the probe is the load-bearing
   * preventer for the cross-macOS-user collision class.
   */
  skipCrossUserPortCheck?: boolean;
}

export interface AllocatedPorts {
  adbServerPort: number;
  emulatorConsolePort: number;
  emulatorAdbBridgePort: number;
  /** True if both ports were probe-allocated (no env override). */
  autoAllocated: boolean;
}

// DEFAULT_MOCK_LOCATION lives in ../environment-baseline.ts (shared with the
// lease parity check); re-exported here for existing importers.
export { DEFAULT_MOCK_LOCATION } from '../environment-baseline.js';

/** A failed `pm grant` is best-effort, not silent: one stderr line (stdout is
 *  the MCP transport). Control flow is unchanged — the caller continues. */
function logPmGrantFailure(serial: string, perm: string, e: unknown): void {
  const msg = e instanceof Error ? e.message : String(e);
  process.stderr.write(`[ace-mobile] pm grant ${perm} on ${serial} failed (continuing): ${msg}\n`);
}

export class AvdBackend {
  /** The injected/wrapped shell used by all adb/emulator/aapt invocations. */
  private shell: ShellFn;
  /** The raw underlying shell, before adb-port env injection. */
  private rawShellFn: ShellFn;
  /** Lazily allocated; populated on first call to `getAllocatedPorts`. */
  private ports: AllocatedPorts | null = null;
  /** Promise dedupe so concurrent `getAllocatedPorts` calls share one allocation. */
  private allocPromise: Promise<AllocatedPorts> | null = null;
  /** Per-phase boot-wait budgets (test override via constructor opts). */
  private readonly bootWait: {
    adbRegisterMs: number;
    bootCompletedMs: number;
    storageMountMs: number;
    pollMs: number;
  };
  /** Skip the cross-user TCP-bind probe in `sweepStaleEmulatorState`. */
  private readonly skipCrossUserPortCheck: boolean;

  constructor(opts: AvdBackendOpts = {}) {
    this.rawShellFn = opts.shell ?? defaultShell;
    // When tests pass a `shell` mock they want exact-match behavior — they
    // script call signatures like `adb devices`, not `adb -P 5039 devices`.
    // Production wraps to inject ANDROID_ADB_SERVER_PORT into spawned env
    // so every adb call lands on the right server.
    this.shell = opts.shell || opts.rawShell ? this.rawShellFn : this.makeAdbShell(this.rawShellFn);
    this.bootWait = {
      adbRegisterMs: opts.bootWait?.adbRegisterMs ?? AVD_PHASE_ADB_REGISTER_MS,
      bootCompletedMs: opts.bootWait?.bootCompletedMs ?? AVD_PHASE_BOOT_COMPLETED_MS,
      storageMountMs: opts.bootWait?.storageMountMs ?? AVD_PHASE_STORAGE_MOUNT_MS,
      pollMs: opts.bootWait?.pollMs ?? AVD_PHASE_POLL_MS,
    };
    // When a test provides a custom shell mock, default the cross-user
    // port probe OFF — tests script exact call sequences and a real
    // TCP-bind probe would surface as "port 5554 is in use" any time
    // the dev/CI host happens to be running a real AVD. Production
    // (no shell override) defaults the probe ON.
    this.skipCrossUserPortCheck = opts.skipCrossUserPortCheck ?? !!opts.shell;
  }

  /**
   * The port-injecting adb shell used by this backend. Exposed so
   * sibling modules (e.g. `screen-recorder.ts`) issue adb calls against
   * the SAME allocated adb server rather than the default 5037 — a bare
   * `adb` reports an empty device list while the emulator is running fine.
   */
  getAdbShell(): ShellFn {
    return this.shell;
  }

  /**
   * Wrap a ShellFn so `adb` invocations spawn with `ANDROID_ADB_SERVER_PORT`
   * pinned to whatever this backend has allocated. Only `adb` is wrapped —
   * `emulator -port <N>` already gets the explicit port arg, and other
   * commands (`aapt`, the maestro launcher inside `defaultShell`) don't
   * care.
   *
   * The wrapper deliberately calls `getAllocatedPorts()` (which lazily
   * probes on first use) so the very first `adb` call after construction
   * triggers allocation. Subsequent calls are O(1).
   */
  private makeAdbShell(inner: ShellFn): ShellFn {
    return async (cmd, args, opts) => {
      if (cmd !== 'adb') return inner(cmd, args, opts);
      const ports = await this.getAllocatedPorts();
      const oldEnv = process.env.ANDROID_ADB_SERVER_PORT;
      // Inject for the duration of this single shell call. `defaultShell`
      // builds its child env from `process.env` at spawn time, so we set
      // and restore around the call. Concurrent `adb` invocations from
      // the same backend instance all see the same allocated port, so
      // this race-free even under parallel awaits.
      process.env.ANDROID_ADB_SERVER_PORT = String(ports.adbServerPort);
      try {
        return await inner(cmd, args, opts);
      } finally {
        if (oldEnv === undefined) delete process.env.ANDROID_ADB_SERVER_PORT;
        else process.env.ANDROID_ADB_SERVER_PORT = oldEnv;
      }
    };
  }

  /**
   * Resolve the adb-server + emulator console/adb-bridge ports for this
   * backend instance (= this MCP server session). Env vars
   * `ANDROID_ADB_SERVER_PORT` and `ACE_MOBILE_EMULATOR_PORT` win when
   * set; otherwise we probe TCP ports starting at 5037 and 5554
   * respectively, walking upward to the first free pair. Cached for the
   * lifetime of the backend so every `adb -P <port>` and emulator spawn
   * in the same session uses the same allocator.
   */
  async getAllocatedPorts(): Promise<AllocatedPorts> {
    if (this.ports) return this.ports;
    if (this.allocPromise) return this.allocPromise;
    this.allocPromise = (async () => {
      const adbEnv = process.env.ANDROID_ADB_SERVER_PORT?.trim();
      const emuEnv = process.env.ACE_MOBILE_EMULATOR_PORT?.trim();
      // Hold the file-system allocator mutex across BOTH probes AND
      // the recordSessionLock write. Otherwise two parallel sessions
      // race the TCP probe-then-bind window (~ms wide) and both claim
      // the same port pair. Live-reproduced via
      // `scripts/probe-parallel-sessions.ts --n=3` — 3 concurrent
      // sessions all picked emulator console 5556 with no mutex. The
      // mutex serializes the entire allocate-then-record sequence so
      // each sibling sees the previous one's lock before probing.
      const result = await withAllocatorMutex(async () => {
        const adbServerPort = await resolveAdbServerPort();
        const pair = await resolveEmulatorPair();
        const ports = {
          adbServerPort,
          emulatorConsolePort: pair.console,
          emulatorAdbBridgePort: pair.adbBridge,
          autoAllocated: !adbEnv && !emuEnv,
        };
        try {
          recordSessionLock({
            adbPort: adbServerPort,
            emulatorPort: pair.console,
          });
        } catch {
          /* best-effort — lock-write failure shouldn't block AVD boot */
        }
        return ports;
      });
      this.ports = result;
      return this.ports;
    })();
    return this.allocPromise;
  }

  /**
   * Locate the named AVD's running emulator and return its info, OR
   * throw `AvdBootError` if it isn't currently running.
   *
   * Used by helper methods (installApk, captureUiDump, saveSnapshot,
   * settings adjustments, etc.) that need the device serial of an
   * already-booted AVD without triggering the full cold-boot path that
   * `ensureAvdRunning` now always performs. The orchestrator (`MobileClient.
   * ensureAvdRunning`) is the single caller responsible for the cold-boot;
   * everything downstream just needs to look up the running device.
   */
  async requireRunningAvd(avdName: string): Promise<AvdInfo> {
    const found = await this.findRunningAvd(avdName);
    if (!found) {
      // Attach the boot log (dimagi-internal/ace#1357 fix #1). The cold-boot
      // path attaches its tail only inside its OWN catch, so a failure that
      // surfaces HERE — which is where every downstream caller discovers there
      // is no device — used to lose it entirely. On
      // bednet-check-2-visit/20260814-0856 that turned
      // `Could not open '…/cache.img'` into three consecutive dadb broken-pipe
      // errors naming neither the emulator nor the AVD.
      //
      // Found by RECENCY, not by port: this method never ran the cold-boot, so
      // it does not know which console port was allocated. The age window in
      // `findLatestBootLog` keeps a stale log from an unrelated boot from being
      // presented as this failure's cause.
      let diagnostic = '';
      const logPath = findLatestBootLog(os.tmpdir());
      if (logPath) {
        const tail = bootLogTail(logPath);
        const fatal = fatalBootLine(tail);
        if (tail) {
          diagnostic =
            `\n\nMost recent emulator boot log (${logPath}):\n${tail}` +
            (fatal ? `\n\nLikely cause: ${fatal.trim()}` : '');
        }
      }
      throw new AvdBootError(
        avdName,
        `AVD '${avdName}' is not currently running. Call mobile_ensure_avd_running first to cold-boot it.` +
          diagnostic,
      );
    }
    return found;
  }

  async listAvds(): Promise<string[]> {
    const r = await this.shell('emulator', ['-list-avds']);
    return r.stdout.split('\n').map((s) => s.trim()).filter((s) => s.length > 0);
  }

  /**
   * Self-describing diagnostic snapshot of THIS backend's local emulator
   * state (dimagi-internal/ace#961).
   *
   * The gap it closes: this backend boots the emulator against its OWN adb
   * server (probe-allocated from 5037 upward — typically 5039 when a sibling
   * session already holds 5037), so a raw `adb devices` in a session shell
   * hits the DEFAULT 5037 and prints an empty device list while the emulator
   * is running fine. That reads exactly like a dead emulator, and until now
   * the only authoritative read was the process table — `mobile_diagnose`
   * was remote-only, so the local backend had no self-describing probe at
   * all. It cost real time on 2026-07-26 validating #957, where
   * `mobile_capture_ui_dump` returned a live hierarchy at the same moment
   * `adb devices` showed nothing.
   *
   * So the load-bearing fields are `adb_server_port` and `adb_env_hint` —
   * the copy-pasteable prefix that makes a raw `adb` call land on the right
   * server. Everything else is cheap corroboration from the same allocation.
   *
   * Read-only and best-effort: it must never boot, heal, or mutate, and an
   * `adb` that fails is reported in `adb_error` rather than thrown — a
   * diagnostic that dies is worse than useless when the thing you are
   * diagnosing is "why does adb see nothing".
   */
  async diagnose(): Promise<LocalDiagnostics> {
    const ports = await this.getAllocatedPorts();
    const diag: LocalDiagnostics = {
      backend: 'local',
      adb_server_port: ports.adbServerPort,
      emulator_console_port: ports.emulatorConsolePort,
      emulator_adb_bridge_port: ports.emulatorAdbBridgePort,
      ports_auto_allocated: ports.autoAllocated,
      adb_env_hint: `ANDROID_ADB_SERVER_PORT=${ports.adbServerPort}`,
      adb_devices: [],
      adb_visible_count: 0,
      avd_name: null,
      avd_serial: null,
      known_avds: [],
      adb_error: null,
      contention: null,
    };

    // `this.shell` is the port-injecting wrapper, so this `adb devices` is
    // issued against the SAME server the emulator was booted on — that is
    // the whole point of the probe.
    try {
      const r = await this.shell('adb', ['devices']);
      diag.adb_devices = r.stdout
        .split('\n')
        .slice(1)
        .map((line) => line.split('\t'))
        .filter((parts) => parts.length >= 2 && parts[0].trim().length > 0)
        .map((parts) => ({ serial: parts[0].trim(), state: parts[1].trim() }));
      diag.adb_visible_count = diag.adb_devices.length;
    } catch (e) {
      diag.adb_error = `adb devices failed: ${(e as Error).message}`;
    }

    // Resolve the AVD name behind the first emulator serial, so the caller
    // learns WHICH avd is up without having to guess a name to probe.
    const firstEmulator = diag.adb_devices.find((d) => d.serial.startsWith('emulator-'));
    if (firstEmulator) {
      diag.avd_serial = firstEmulator.serial;
      try {
        const r = await this.shell('adb', ['-s', firstEmulator.serial, 'emu', 'avd', 'name']);
        diag.avd_name = r.stdout.split('\n')[0].trim() || null;
      } catch {
        /* best-effort — a serial with no readable name still reports above */
      }
    }

    try {
      diag.known_avds = await this.listAvds();
    } catch {
      /* best-effort — `emulator` missing from PATH is its own doctor check */
    }

    // Cross-session AVD contention (ace#1821). Every field above describes
    // THIS session and can be perfectly correct while a peer is wiping the
    // device underneath us — `adb_visible_count: 0` read as a dead device
    // through four wrong diagnoses while nine ace-mobile MCPs shared one AVD.
    //
    // `ps` and nothing else: the peers span macOS ACCOUNTS, and both
    // `~/.ace/sessions` (a per-$HOME path) and `pgrep -u <uid>` are
    // structurally blind to the other account. Read-only, no adb, no device —
    // `diagnose`'s contract forbids mutation.
    diag.contention = await this.probeContention(diag.known_avds.length);

    return diag;
  }

  /**
   * Read the host process table and classify AVD contention.
   *
   * Best-effort by design: a failed `ps` yields `verdict: 'skip'`, never a
   * warn. Warning on an unanswerable question is how a check becomes noise;
   * a `ps` that did not run is not evidence that nothing is contending.
   *
   * The logic is pure and lives in `lib/mobile-contention.ts`
   * (`test/lib/mobile-contention.test.ts`, against a verbatim `ps` capture
   * from the affected host). This half only collects.
   */
  /**
   * One `ps` capture, shared by every contention question (ace#1821, ace#1909).
   *
   * Not `this.shell` — that injects the adb port and is for device calls.
   * `-o etimes=` does not exist on BSD/macOS; `lstart` does. Best-effort: an
   * empty table is reported by callers as "not assessed", never as "clear".
   */
  private async readPsRows(): Promise<PsRow[]> {
    try {
      const r = await this.rawShellFn('ps', ['-eo', 'user=,pid=,ppid=,lstart=,command=']);
      return parsePsRows(r.stdout);
    } catch {
      return [];
    }
  }

  private async probeContention(avdCount: number): Promise<ContentionSummary> {
    const rows = await this.readPsRows();
    const c = classifyAvdContention(rows, { selfPid: process.pid, avdCount });
    return {
      other_mobile_sessions: c.otherSessionCount,
      cross_account: c.crossAccount,
      sessions: [...(c.self ? [c.self] : []), ...c.others].map((s) => ({
        pid: s.pid,
        user: s.user,
        plugin_version: s.pluginVersion,
        started_at: new Date(s.startedMs).toISOString(),
        is_self: s.isSelf,
      })),
      known_avd_count: avdCount,
      verdict: c.verdict,
      reason: c.reason,
    };
  }

  /**
   * Always cold-boot the AVD. If an emulator process for this AVD is
   * already running, kill it, wait for it to exit, then boot fresh with
   * `-wipe-data -no-snapshot-load -no-snapshot-save`. This guarantees a
   * deterministic starting state for every Phase 6 dispatch — no implicit
   * trust in carry-over from prior dispatches (lockscreen state, GMS
   * toggles, instrumentation residue, Maestro driver state, etc.).
   *
   * Replaces the prior "fast path on warm AVD" optimization. That model
   * had the same failure shape as snapshot-load tier-1: it cached the
   * running emulator process as implicit state, and every class of
   * junk-state that accumulated across dispatches (driver wedged, user 0
   * direct-boot, residual lockscreen passwords from `maestro studio`)
   * had to be debugged one at a time. Cold-boot makes those classes
   * structurally impossible — every dispatch starts from a known-empty
   * userdata.
   *
   * Steady-state cost: ~60-90s. ~30s for `emu kill` + exit + emulator
   * cold-boot; ~10s for `-wipe-data` to scrub the userdata image; the
   * remainder for `runPostBootPrep` waiting on `sys.boot_completed` and
   * `/storage/emulated/0`. Compares against ~20-30s for the prior warm-
   * AVD path. The extra ~30-60s is the price of guaranteed clean state;
   * cheaper than debugging another junk-state class out-of-band.
   *
   * The lease backend follows the same contract via a different mechanism —
   * every lease is a fresh machine from ACE's image.
   */
  async ensureAvdRunning(avdName: string): Promise<AvdInfo> {
    // Sweep stale qemu+adb daemon state BEFORE listing/killing/booting.
    //
    // Same precondition-restore class as the cold-boot itself (see
    // CLAUDE.md § "Phase preconditions are restored, not adapted"),
    // just one layer lower: qemu+adb daemon state, not AVD content
    // state. Three concrete observations of this class on
    // malaria-itn-fgd/20260515-1645 Phase 6:
    //   (8) post-PR-#345 boot-wait fix passed but a wedged adb daemon
    //       independent of the wait still 500'd; `adb kill-server` +
    //       `adb start-server` cleared it.
    //   (10) 2 orphan qemu-system-aarch64 processes + 3 stale adb
    //       daemons from prior crashed boots — `package service` never
    //       binds; 3 consecutive `mobile_ensure_avd_running` failures.
    //   (11) Even after the parent manually swept qemu+adb, the first
    //       in-dispatch `ensureAvdRunning` call STILL threw the same
    //       signature until a second `adb kill-server`/`start-server`
    //       fired inside the dispatch — proving the heal itself needs
    //       to own daemon restoration, not the operator.
    //
    // Best-effort: ignore failures. Logs structured info on orphan
    // qemu PIDs so future debug avoids the manual `pgrep -af qemu`
    // step. Cost: ~500ms-1s once per heal; cheaper than the next
    // junk-state debug cycle.
    await this.sweepStaleEmulatorState();

    const known = await this.listAvds();
    if (!known.includes(avdName)) {
      throw new AvdBootError(avdName, `AVD '${avdName}' not in emulator -list-avds output`);
    }

    // Allocate an AVD NAME the way ports are already allocated (ace#1047 fix 2).
    // The two probes below run over the WHOLE pool first, so a session whose
    // requested AVD is held by a live sibling takes a different provisioned one
    // instead of failing. Without this, /ace:iterate's per-dispatch cold boot
    // re-grabs the shared AVD every cycle and starves every other session.
    const avdHomeForPool =
      process.env.ANDROID_AVD_HOME ?? path.join(os.homedir(), '.android', 'avd');

    // ace#1909: the lock file this check used to read is never written under
    // `-read-only`, which ACE always passes, so the process table is the only
    // surface that can see an ACE-launched holder. Captured ONCE and reused for
    // every entry — one `ps` per heal, not one per AVD.
    const psRows = await this.readPsRows();
    const selfPorts = await this.getAllocatedPorts();

    // Per-AVD facts first; the share-or-refuse decision is pure and lives in
    // `lib/mobile-contention.ts#resolveAvdPoolFreedom`
    // (`test/lib/mobile-contention.test.ts`).
    const facts = known.map((name) => {
      const prov = checkAvdProvisioned(avdHomeForPool, name);
      const cont =
        prov.provisioned === false
          ? null
          : checkAvdContention(avdHomeForPool, name, {
              selfPid: process.pid,
              psRows,
              selfEmulatorPort: selfPorts.emulatorConsolePort,
            });
      return { name, prov, cont };
    });

    // ace#1821, third mechanism — SERIALISE THE BOOT, per AVD.
    //
    // `held` above comes from `ps`. A peer that has DECIDED to boot an AVD but
    // has not yet spawned its qemu is in no process table, so two sessions
    // probing in the same window both read `held: false` for the SAME AVD and
    // both cold-boot it with `-wipe-data`. Scoping the orphan-kill (#2000)
    // stopped the mutual SIGKILL; it added no mutual exclusion.
    //
    // A live boot claim is folded in as ONE MORE HOLDER — never as
    // `usable: false` — so the existing `resolveAvdPoolFreedom` -> `selectAvd`
    // pipeline does the falling-through, and `AvdPoolExhaustedError` stays
    // exactly as reachable as it was. The argument for that shape, and the
    // proof it cannot make the pool newly throw, is in `lib/avd-boot-claim.ts`.
    const bootClaimBudgetMs = Math.round(this.bootWait.adbRegisterMs * BOOT_CLAIM_BUDGET_FACTOR);
    const claimSurvey = surveyAndReapBootClaims(bootClaimBudgetMs);
    for (const reaped of claimSurvey.reaped) {
      console.warn(
        `[ace-mobile] ensureAvdRunning: reaped a stale boot claim on '${reaped.avd_name}' ` +
          `(pid ${reaped.mcp_pid}) — a stale claim must never wedge the fleet.`,
      );
    }

    const baseCandidates = facts.map((f) => ({
      name: f.name,
      usable: f.prov.provisioned !== false && f.cont !== null && !f.cont.contended,
      held: f.cont?.held ?? false,
    }));

    // Warn at most once per AVD per dispatch — `buildPool` is re-run each time
    // we lose a claim race, and a duplicated warning reads as a second event.
    const sharedWarned = new Set<string>();

    /** Re-runnable: losing a claim race re-selects with that AVD marked held. */
    const buildPool = (claimed: ReadonlySet<string>): AvdPoolEntry[] => {
      const freedom = new Map(
        resolveAvdPoolFreedom(applyBootClaims(baseCandidates, claimed)).map((e) => [e.name, e]),
      );
      return facts.map(({ name, prov, cont }) => {
        if (prov.provisioned === false) {
          return { name, free: false, reason: `de-provisioned (${prov.detail})` };
        }
        if (cont!.contended) {
          return { name, free: false, reason: `held by live pid ${cont!.holderPid}` };
        }
        const f = freedom.get(name)!;
        if (!f.free) {
          const holders = cont!.heldBy.map((h) => h.pid);
          return {
            name,
            free: false,
            reason: claimed.has(name)
              ? `being cold-booted right now by a peer session (ace#1821 boot claim) — another AVD is free`
              : `shared with ${holders.length} live -read-only emulator(s) ` +
                `(${holders.join(', ')}) — another AVD is free`,
          };
        }
        if (f.shared && !sharedWarned.has(name)) {
          sharedWarned.add(name);
          console.warn(
            `[ace-mobile] ensureAvdRunning: every provisioned AVD on this host is already held by a ` +
              `live -read-only emulator from another session (${name}: ` +
              `${cont!.heldBy.map((h) => h.pid).join(', ')}). Proceeding anyway — -read-only permits ` +
              'it — but this dispatch cold-boots with -wipe-data and WILL destroy the other session\'s ' +
              "device state, and it may destroy this one's. Serialise Phase 6 runs on this host, or " +
              'provision more AVDs (ace#1821, ace#1909).',
          );
        }
        // Free, but only PROVEN entries are eligible as a fallback — see
        // avd-provisioned-marker.ts. The requested AVD does not need a marker,
        // so nothing changes for a machine that has never recorded one.
        const marker = readProvisionedMarker(avdHomeForPool, name);
        return { name, free: true, proven: markerProvesFor(marker, resolveActiveSelectorMapId()) };
      });
    };

    // Tier 1 — FALL THROUGH. Try to claim the AVD selection lands on; on
    // EEXIST a peer beat us to it between our `ps` read and our `open`, so mark
    // it held and re-select. Bounded by the pool size: every iteration removes
    // one AVD from consideration, so this cannot spin.
    const requestedAvd = avdName;
    const refused: string[] = [];
    const claimedNow = new Set(claimSurvey.claimed);
    let bootClaim: BootClaim | null = null;
    let pool: AvdPoolEntry[] = buildPool(claimedNow);

    for (let attempt = 0; attempt <= known.length; attempt++) {
      const selection = selectAvd(avdName, pool, { selfPid: process.pid });
      if (selection.switched) {
        console.warn(`[ace-mobile] ensureAvdRunning: ${selection.note}`);
        avdName = selection.name;
      }
      bootClaim = tryAcquireBootClaim(avdName);
      if (bootClaim) break;

      // Lost the race. Re-select without this AVD.
      refused.push(avdName);
      claimedNow.add(avdName);
      console.warn(
        `[ace-mobile] ensureAvdRunning: a peer session claimed '${avdName}' for its own cold-boot ` +
          `between our process-table read and our claim; re-selecting (ace#1821).`,
      );
      avdName = requestedAvd;
      pool = buildPool(claimedNow);
      if (claimedNow.size >= known.length) break;
    }

    // Tier 2/3 — WAIT, THEN PROCEED. Every AVD we may take is mid-boot
    // elsewhere. Waiting is strictly better than proceeding here because the
    // thing we would collide with ENDS within the boot budget; and on timeout
    // we boot anyway, because a refusing lock on a one-AVD host is pure loss
    // (ace#1821, @jjackson 2026-09-01). Never throws — see
    // `BootClaimTerminal.action`, a single-member union by design.
    if (!bootClaim) {
      const terminal = planExhaustedBootClaim({
        requested: requestedAvd,
        refused,
        poolSize: known.length,
        waitMs: bootClaimBudgetMs,
      });
      avdName = terminal.avd;
      console.warn(`[ace-mobile] ensureAvdRunning: ${terminal.reason}`);
      const deadline = Date.now() + terminal.waitMs;
      while (Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, BOOT_CLAIM_POLL_MS));
        // Reap first so a claim whose owner died mid-wait is taken, not waited on.
        surveyAndReapBootClaims(bootClaimBudgetMs);
        bootClaim = tryAcquireBootClaim(avdName);
        if (bootClaim) break;
      }
      if (!bootClaim) {
        console.warn(
          `[ace-mobile] ensureAvdRunning: waited ${Math.round(terminal.waitMs / 1000)}s for the ` +
            `'${avdName}' boot claim and it is still held. Taking it over and cold-booting anyway — ` +
            `a wedged claim must never wedge Phase 6 (ace#1821).`,
        );
        releaseBootClaim(avdName, null); // null = unlink regardless of owner
        // A third session can win the re-acquire in the microsecond between
        // those two calls, leaving us with no claim. We boot anyway: that is
        // precisely today's unserialised behaviour, so the worst case of this
        // whole change is the status quo, never a new failure. The later
        // `releaseBootClaim(avdName)` is owner-guarded, so it cannot delete
        // the winner's claim.
        bootClaim = tryAcquireBootClaim(avdName);
      }
    }
    // NOTE — between here and the wait-phase try/catch below, an unexpected
    // throw (an unreadable `config.ini`, a `spawn` failure) leaks the claim.
    // The two throws we can predict release it explicitly; the rest are caught
    // by the age-based takeover, which is exactly what that second staleness
    // test exists for. A leaked claim delays a peer by one boot budget; it
    // cannot wedge it.

    // Fail fast on a DE-PROVISIONED AVD (dimagi-internal/ace#1357). `-list-avds`
    // reports it happily — it reads config.ini — so the only thing that catches
    // this before a doomed 60-second boot is looking for the disk images. Skipped
    // silently when the directory cannot be read: that is a different failure and
    // this check makes no claim about it.
    const avdHome =
      process.env.ANDROID_AVD_HOME ?? path.join(os.homedir(), '.android', 'avd');
    const provisioning = checkAvdProvisioned(avdHome, avdName);
    if (provisioning.provisioned === false) {
      releaseBootClaim(avdName);
      throw new AvdNotProvisionedError(avdName, provisioning.detail, {
        avd_dir: provisioning.avdDir,
        images_found: provisioning.images,
        stale_residue_files: provisioning.staleResidueCount,
      });
    }

    // Refuse a CONTENDED AVD before spawning (dimagi-internal/ace#1047).
    // Port allocation is per-session; the AVD name is not. Two emulators on
    // one AVD do not queue — the second never registers with adb, and the
    // failure then surfaces 60s later as `phase=adb-register` which reads as
    // a boot timeout. A STALE lock (holder gone) is cleared and the boot
    // proceeds; only a LIVE holder stops us.
    const contention = checkAvdContention(avdHome, avdName, {
      selfPid: process.pid,
      psRows,
      selfEmulatorPort: selfPorts.emulatorConsolePort,
    });
    if (contention.contended) {
      releaseBootClaim(avdName);
      throw new AvdContendedError(avdName, contention.detail, {
        holder_pid: contention.holderPid,
        lock_path: contention.lockPath,
      });
    }
    // HELD but shareable: `-read-only` permits the second instance, and the
    // pool step above already preferred a free AVD if one existed. Reaching
    // here means there was none, so name the cost rather than kill the run.
    if (contention.held) {
      console.warn(`[ace-mobile] ensureAvdRunning: ${contention.detail}`);
    }
    if (contention.stale) {
      clearStaleAvdLock(avdHome, avdName, { selfPid: process.pid });
      console.warn(`[ace-mobile] ensureAvdRunning: cleared stale AVD lock on ${avdName} — ${contention.detail}`);
    }

    // If a prior emulator for this AVD is running, kill it and wait for
    // it to fully exit. Best-effort: a stale `adb devices` entry can lag
    // a few seconds after `emu kill` lands; we poll until the serial
    // disappears OR ~15s elapse (real-world bound is well under that).
    const existing = await this.findRunningAvd(avdName);
    if (existing) {
      await this.shell('adb', ['-s', existing.serial, 'emu', 'kill']).catch(() => {});
      const killStart = Date.now();
      while (Date.now() - killStart < 15_000) {
        const stillThere = await this.findRunningAvd(avdName).catch(() => null);
        if (!stillThere) break;
        await new Promise((r) => setTimeout(r, 1_000));
      }
    }

    // Patch the AVD config to ensure a front camera is available before boot.
    // CommCare's photo capture step uses CameraX with LENS_FACING_FRONT; the
    // default Pixel 7 template ships hw.camera.front=none, which makes the
    // selfie step silently no-op (CameraX validation fails). Idempotent.
    this.ensureFrontCameraEmulated(avdName);

    // Boot in detached background process; do NOT await it.
    // Two concurrent local sessions on the same laptop both default to
    // adb 5037 + emulator console 5554 / adb-bridge 5555 and collide.
    // `getAllocatedPorts` resolves env-pinned values (when set) or
    // probe-walks for the next free pair. The same allocator backs every
    // adb call in this session via `makeAdbShell`, so the boot port and
    // the discovery port are always the same.
    //
    // `-wipe-data` scrubs userdata.img on launch (lockscreen, system
    // settings, app data, instrumentation state — everything that
    // accumulates across dispatches). `-no-snapshot-load` blocks the
    // emulator from auto-loading the default snapshot, which would
    // re-introduce the same warm-state class we're scrubbing.
    // `-no-snapshot-save` keeps the next cold-boot honest by not saving
    // a snapshot of the post-bootstrap state on shutdown.
    // `-no-audio` disables the emulated audio device entirely — without it
    // a headless (`-no-window`) cold-boot still opens a host audio output
    // stream and the boot/notification chimes play through the operator's
    // speakers. We never assert on audio, so there's nothing to lose.
    // `-read-only` allows multiple emulator instances to run the SAME AVD
    // concurrently. Ports are allocated per session (port-allocator.ts), but
    // the AVD *name* is not — so two sessions on one workstation both resolve
    // to the single provisioned AVD, and the second one dies with
    // `FATAL | Running multiple emulators with the same AVD is an
    // experimental feature.` (dimagi-internal/ace#1047).
    //
    // Its one documented cost is "cannot save snapshot" — which costs us
    // NOTHING, because the two lines below already pass `-no-snapshot-save`
    // and `-no-snapshot-load`: the heal funnel cold-boots every dispatch by
    // design, so a snapshot would never be written or read anyway. NOTE the
    // word "snapshot" here means a QEMU VM-state save, NOT the screenshots
    // Phase 6 captures — those are Maestro `takeScreenshot` steps and
    // `mobile_capture_ui_dump`, entirely unaffected. `saveSnapshot` /
    // `loadSnapshot` survive as manual debugging atoms outside the heal path.
    //
    // Live-validated 2026-07-29: a `-read-only` instance cold-booted to
    // `sys.boot_completed=1` on port 5580 alongside another session's
    // instance of the SAME AVD on 5556, zero FATAL lines.
    const ports = await this.getAllocatedPorts();
    const args = [
      '-avd',
      avdName,
      '-no-window',
      '-no-audio',
      '-wipe-data',
      '-no-snapshot-load',
      '-no-snapshot-save',
      '-read-only',
      '-port',
      String(ports.emulatorConsolePort),
    ];
    const env = { ...shellEnv(), ANDROID_ADB_SERVER_PORT: String(ports.adbServerPort) };

    // Capture the emulator's own stderr instead of discarding it. With
    // `stdio: 'ignore'` a fatal launch error (AVD lock contention, corrupt
    // image, missing system image) is thrown away, and the only symptom that
    // reaches the operator is an opaque `adb-register` timeout 60s later —
    // the emulator's one-line explanation of WHY is gone. Writing to a
    // per-port log file preserves the detached/unref semantics the orphan-kill
    // scope depends on, while giving the boot-failure path something real to
    // quote (see the catch below). #1047.
    const bootLogPath = path.join(os.tmpdir(), `ace-emulator-${ports.emulatorConsolePort}.log`);
    let bootLogFd: number | undefined;
    try {
      bootLogFd = fs.openSync(bootLogPath, 'w');
    } catch {
      // Can't open the log (read-only tmpdir, fd exhaustion) — fall back to
      // the old discard behavior rather than failing the boot over logging.
      bootLogFd = undefined;
    }
    const child = spawn('emulator', args, {
      detached: true,
      stdio: bootLogFd === undefined ? 'ignore' : ['ignore', bootLogFd, bootLogFd],
      env,
    });
    // No `emulator` on PATH arrives as an 'error' event. Unhandled, that event ends the
    // whole MCP server; handled, the boot fails at once and says why.
    const launchFailed = new Promise<never>((_, reject) => {
      child.once('error', (e) =>
        reject(new AvdBootError(avdName, `could not start the emulator (${e.message})`)),
      );
    });
    launchFailed.catch(() => {}); // it may fail before anything below is waiting on it
    child.unref();
    if (bootLogFd !== undefined) {
      try {
        fs.closeSync(bootLogFd);
      } catch {
        /* the child holds its own dup'd fd; ours is best-effort */
      }
    }

    const start = Date.now();
    const expectedSerial = `emulator-${ports.emulatorConsolePort}`;

    // Orphan-kill scope: if any wait phase throws, kill the just-spawned
    // qemu before propagating. The cold-boot funnel's "deterministic
    // state" promise depends on the funnel completing or cleaning up —
    // an orphaned qemu booting in the background that survives into the
    // next session re-introduces the warm-AVD class we cold-boot to
    // structurally prevent. Best-effort: ignore kill errors (the qemu
    // might have already died on its own).
    try {
      await Promise.race([launchFailed, this.waitForAdbRegister(expectedSerial, start)]);
      // The claim's job is done the moment the emulator is registered: it is
      // now a real process with `-avd <name>` and `-port <n>` in its argv, so
      // `parseAvdHolders` sees it and the `ps`-based `held` signal takes over.
      // Holding past this point would turn a boot-scoped claim into a
      // session-scoped one — an unbounded wait for peers, which is exactly the
      // refusing lock ace#1821 ruled out. Release EARLY and on every path.
      releaseBootClaim(avdName);
      await this.waitForBootCompleted(expectedSerial, start);
      await this.waitForStorageMount(expectedSerial, start);

      // assertSerialAuthorized is now a redundant final check rather
      // than the load-bearing one. waitForAdbRegister already required
      // state=device; the only way to land here in unauthorized is a
      // race between the wait loop and a stale-RSA-key adb-server. The
      // self-healing kill+restart logic in assertSerialAuthorized
      // handles that race.
      await this.assertSerialAuthorized(expectedSerial);

      // Lookup the AvdInfo (serial → avd name); cheap one-shot.
      const found = await this.findRunningAvd(avdName);
      if (!found) {
        // adb shows `device` for the expected serial but emu console
        // doesn't report this AVD's name back. Means we collided with
        // another emulator on the same console port. Surface as a real
        // error rather than returning a wrong AvdInfo.
        throw new AvdBootError(
          avdName,
          `serial ${expectedSerial} booted but does not report avd name '${avdName}' from emu console`,
        );
      }

      await this.runPostBootPrep(found.serial);
      return { ...found, bootTimeMs: Date.now() - start };
    } catch (err) {
      // Release the boot claim on the failure path too. `releaseBootClaim` is
      // idempotent and owner-guarded, so the double-call with the success path
      // above is safe and a peer's claim can never be deleted by it. Without
      // this, a failed boot leaves a claim that peers wait out for the full
      // budget before taking over — correct, but slow for no reason.
      releaseBootClaim(avdName);
      // Kill the orphan qemu. Best-effort — adb emu kill may fail if
      // the device is still in `offline` state (the very case that
      // triggered our throw). Fall back to SIGKILL on the spawn pid.
      await this.shell('adb', ['-s', expectedSerial, 'emu', 'kill']).catch(() => {});
      if (typeof child.pid === 'number') {
        try { process.kill(child.pid, 'SIGKILL'); } catch { /* already gone */ }
      }
      // Attach the emulator's own last words. Without this the operator sees
      // only "adb-register timed out" and has to re-run the spawn argv by
      // hand to discover the actual cause — which is exactly what #1047 cost
      // a Phase 6 dispatch. Best-effort and non-fatal: a missing or unreadable
      // log must never mask the real boot error.
      let emulatorStderr = '';
      try {
        emulatorStderr = fs.readFileSync(bootLogPath, 'utf8').trim();
      } catch {
        /* no log (openSync fell back to 'ignore', or tmpdir was swept) */
      }
      if (emulatorStderr.length > 0 && err instanceof Error) {
        // Keep the tail — the fatal line is emitted last, and a full boot log
        // can run to hundreds of lines of device/GL chatter.
        const tail = emulatorStderr.split('\n').slice(-12).join('\n');
        err.message = `${err.message}\n\nemulator stderr (${bootLogPath}):\n${tail}`;
      }
      throw err;
    }
  }

  /**
   * Best-effort sweep of orphan `qemu-system-*` processes + a forced
   * adb-server restart, run as the first step of every `ensureAvdRunning`
   * call. Restores a known-clean qemu+adb daemon precondition before the
   * cold-boot funnel runs, the same way the cold-boot funnel itself
   * restores a known-clean AVD-content precondition.
   *
   * Two-step contract:
   *
   *   1. Find every running `qemu-system-*` PID. Cross-reference against
   *      the current `adb devices` listing. If a qemu PID has no live
   *      `emulator-NNNN device` line tracking it, it's an orphan (a
   *      crashed / interrupted prior dispatch left it behind) — kill -9.
   *      Logs structured info per kill: PID + console port it was
   *      listening on (best-effort via lsof; ports are derived from
   *      `adb devices` so we don't strictly need lsof to make the right
   *      kill decision).
   *
   *   2. Always run `adb kill-server` + `adb start-server`. Wedged adb
   *      daemons accumulate state across long sessions; a single
   *      restart costs ~500ms and resets the daemon to a known-good
   *      state. This is the cheaper path than probing for "is the
   *      daemon wedged?" — three observed instances in
   *      malaria-itn-fgd/20260515-1645 (attempts 8, 10, 11) all
   *      resolved with the same `kill-server`/`start-server` pair.
   *
   * Both steps are best-effort: every shell call swallows its error.
   * If sweeping fails, the cold-boot funnel still proceeds — the worst
   * case is the same "wedged daemon" symptom we're trying to prevent,
   * which then surfaces in a downstream phase with the same diagnostic
   * we already have.
   */
  private async sweepStaleEmulatorState(): Promise<void> {
    // Ordering is load-bearing — orphan-qemu kill MUST land BEFORE
    // adb-server restart, with a brief socket-release window between
    // them. If adb-server starts up while orphan qemu instances are
    // still holding emulator-NNNN TCP sockets, the freshly-restarted
    // daemon adopts the wedged-port state and we end up back in the
    // same "package service did not bind" failure. The attempt-12
    // reproducer (malaria-itn-fgd 20260515-1645): 2 orphan qemu PIDs
    // + 3 stale adb daemons; even with PR #349's adb-restart in place,
    // the next `ensureAvdRunning` failed twice because the qemu PIDs
    // were still alive when the daemon came back up. Operator had to
    // run a second `adb kill-server`/`start-server` AFTER manually
    // pkill'ing qemu before the third attempt finally booted.
    //
    // Step 1: orphan qemu sweep (must run first).
    //
    // Get all qemu-system PIDs. `pgrep` supplies only the CANDIDATE set;
    // the kill decision is made below by attributing each candidate to a
    // live session lock via its console port (ace#1821). The command lines
    // come from the shared `ps` capture rather than `pgrep -af`, so both
    // contention questions read one parser (`lib/mobile-contention.ts`).
    // On Windows we no-op (pgrep doesn't exist, and ACE mobile dev is
    // Mac/Linux-only in practice).
    let orphansKilled = 0;
    if (process.platform !== 'win32') {
      try {
        // OWNERSHIP-SCOPED (dimagi-internal/ace#1063). A bare
        // `pgrep -f qemu-system` lists EVERY macOS user's emulators. On a
        // shared host that breaks the sweep in two ways at once:
        //   1. the foreign PID is counted in `qemuPids` but can never
        //      appear in *our* `adb devices`, so `qemuPids.length >
        //      liveCount` is permanently true and the sweep believes an
        //      orphan exists on every single boot; and
        //   2. the kill it then attempts always fails with EPERM, so the
        //      condition never clears — while the log claims we "killed"
        //      it.
        // Observed repeatedly on 2026-07-30 against another user's pid
        // 62329. Scope to our own uid: another user's emulator is not
        // ours to reap, and not ours to count.
        const uid = typeof process.getuid === 'function' ? process.getuid() : undefined;
        const pgrepArgs = uid === undefined
          ? ['-f', 'qemu-system']
          : ['-u', String(uid), '-f', 'qemu-system'];
        const pgrep = await this.shell('pgrep', pgrepArgs).catch(() => null);
        const qemuPids = pgrep && pgrep.exitCode === 0
          ? pgrep.stdout
              .split('\n')
              .map((s) => parseInt(s.trim(), 10))
              .filter((n) => Number.isFinite(n) && n > 0)
          : [];

        if (qemuPids.length > 0) {
          // ATTRIBUTION, NOT COUNTING (ace#1821).
          //
          // This branch used to ask `adb devices` how many emulators were
          // visible and treat a zero as proof that every qemu pid was an
          // orphan ("if `adb devices` is empty ... every qemu PID is by
          // definition an orphan"). That inference holds on a single-session
          // host and is FALSE whenever a peer session exists: each session
          // gets its OWN adb server (`mcp/mobile/port-allocator.ts`), and a
          // freshly-allocated server has scanned nothing at dispatch start —
          // so it legitimately reports zero devices while peers' emulators
          // are alive on their own servers. The sweep then SIGKILLed them.
          // That is ace#1821's symptom verbatim, and no threshold repairs it,
          // so the inference is deleted rather than tuned: `adb devices` no
          // longer takes part in this decision at all.
          //
          // Instead each candidate is attributed to a session by console
          // port — the only identifier that binds a detached emulator back to
          // the session that spawned it (`-port` at :917-919 below,
          // `SessionLock.emulator_port` in `mcp/mobile/session-lock.ts`).
          // A candidate dies only when nothing ALIVE claims it.
          //
          // The attempt-10 reproducer still works: `listLiveSessionLocks`
          // drops locks whose `mcp_pid` is dead, so a crashed session's
          // emulator is claimed by nobody and is still killed.
          //
          // The decision is pure and lives in `lib/avd-orphan-scope.ts`
          // (`test/lib/avd-orphan-scope.test.ts`, which pins BOTH controls:
          // the pre-fix logic killing a live peer, and the post-fix logic
          // sparing it while still reaping the true orphan). This half only
          // collects and kills.
          const psRows = await this.readPsRows();
          const liveClaims = listLiveSessionLocks().filter((l) => typeof l.emulator_port === 'number').map((l) => ({
            mcpPid: l.mcp_pid,
            consolePort: l.emulator_port as number,
            avdName: l.avd_name,
            oppSlug: l.opp_slug,
          }));
          // Best-effort: an unresolvable port must not block the sweep, and
          // `getAllocatedPorts` is lazy, so a failure here simply means we
          // have no self-port to exclude — the lock we wrote covers us too.
          const selfConsolePort = await this.getAllocatedPorts()
            .then((p) => p.emulatorConsolePort)
            .catch(() => null);

          const scope = scopeOrphanQemuKills({
            qemuPids,
            processes: parseEmulatorProcesses(psRows),
            liveClaims,
            selfConsolePort,
          });

          for (const v of scope.verdicts) {
            if (!v.kill) {
              // Spares are logged too. A sweep that only narrates its kills
              // cannot be audited for the kills it should NOT have made,
              // which is how this defect survived: nothing in the log said
              // whose emulator had just been destroyed.
              // eslint-disable-next-line no-console
              console.warn(
                `[ace-mobile] sweepStaleEmulatorState: sparing qemu pid=${v.pid} (${v.reason}) — ${v.detail}`,
              );
              continue;
            }
            // eslint-disable-next-line no-console
            console.warn(
              `[ace-mobile] sweepStaleEmulatorState: killing orphan qemu pid=${v.pid} (${v.reason}) — ${v.detail}`,
            );
            try { process.kill(v.pid, 'SIGKILL'); orphansKilled++; } catch { /* already gone */ }
          }
        }
      } catch {
        // Best-effort: any sweep failure is silently swallowed so the
        // cold-boot funnel still proceeds.
      }
    }

    // Step 1.5: brief socket-release wait if we actually killed
    // anything. SIGKILL is synchronous in the sense that process.kill
    // returns immediately, but the kernel's TCP socket teardown for
    // the emulator-NNNN ports the qemu was holding completes a few
    // hundred ms later. Restarting adb-server BEFORE the sockets are
    // released causes the daemon to either re-adopt the half-closed
    // ports OR bind to a different set, both of which leave the
    // subsequent emulator spawn unable to land cleanly. ~500ms is
    // enough — empirically matches the SO_LINGER + TIME_WAIT
    // shortened window on Darwin and Linux for the loopback
    // sockets qemu uses for emulator-NNNN.
    if (orphansKilled > 0) {
      await new Promise((r) => setTimeout(r, 500));
    }

    // Step 2: always restart adb-server. Cheap (~500ms) and resets
    // the daemon to a known-clean state independent of whether we
    // detected wedge symptoms. Cited in three observed instances
    // (malaria-itn-fgd attempts 8, 10, 11) as the manual recovery
    // operators ran — owning it inside the heal removes the
    // operator-in-the-loop step. MUST run AFTER the orphan-qemu
    // kill + socket-release wait so the freshly-restarted daemon
    // sees a clean port landscape.
    await this.shell('adb', ['kill-server']).catch(() => {});
    await this.shell('adb', ['start-server']).catch(() => {});

    // Step 3: cross-user collision pre-check on the resolved emulator
    // console port. Skipped when a test shell mock is in use — see
    // `AvdBackendOpts.skipCrossUserPortCheck` for the rationale.
    if (this.skipCrossUserPortCheck) return;
    // After Step 1 cleared any current-user orphan qemus,
    // a port still in LISTEN state means a foreign owner is squatting
    // it — typically a different macOS user account running their own
    // copy of ACE on the default port. macOS's default `lsof` is
    // permission-restricted across UIDs, so we use a TCP-bind probe
    // (works across users — kernel-level port reservation is visible
    // to anyone) and surface a clear remediation message that points
    // at the multi-user .env port-pin convention. Without this step
    // the failure surfaces deep in the qemu boot log as
    // "FATAL | Running multiple emulators with the same AVD ...
    // -read-only flag" — which is misleading (it's a port collision,
    // not an AVD-lock collision) and operators historically had to
    // bisect by manually running `ps -ef | grep qemu | grep -v <self>`
    // to find the foreign owner. Reproducer: malaria-rdt run
    // 20260522-1002 Phase 6 attempt 2.
    const consolePortEnv = process.env.ACE_MOBILE_EMULATOR_PORT?.trim();
    const consolePort = consolePortEnv ? Number.parseInt(consolePortEnv, 10) : 5554;
    if (Number.isFinite(consolePort) && consolePort > 0) {
      const free = await isTcpPortFree(consolePort);
      if (!free) {
        // Same-user orphan rescue: before declaring this a foreign-user
        // squatter, see if it's actually OUR OWN orphan qemu whose
        // session lock has been cleaned. Step 1 can still miss this case
        // even now that it attributes by console port: when a prior failed
        // `ensureAvdRunning` attempt spawned qemu and threw BEFORE recording
        // a lock, the qemu is unattributable and Step 1 deliberately spares
        // it (see `lib/avd-orphan-scope.ts` — sparing a true orphan is the
        // cheap error, killing a live peer is the expensive one). This step
        // is the narrower second pass that can still reap it, because a
        // port-specific `lsof` hit is positive evidence of ownership rather
        // than the absence of evidence Step 1 had to work from.
        //
        // lsof permission semantics make this rescue safe across users:
        // on macOS, `lsof -nP -iTCP:<port> -sTCP:LISTEN -t` only
        // returns PIDs the caller has permission to see — i.e. only
        // current-user PIDs (and root). A foreign-user squatter
        // returns empty here, falling through to the original error.
        //
        // We additionally verify each PID is a qemu-system process
        // before killing — defensive against the unlikely case where
        // some same-user non-qemu service is bound to this port.
        //
        // AND IT MUST ASK THE SAME QUESTION STEP 1 ASKED (ace#1821, cond. 3).
        // This pass used to consult no session lock at all while logging
        // "(no session lock)" as though it had. Two consecutive lines from one
        // live dispatch on 2026-09-06:
        //
        //   sparing qemu pid=72277 (held-by-live-session) … ace#1821.
        //   killing same-user orphan qemu pid=72277 on port 5554 (no session lock)
        //
        // Step 1 attributed the pid to a LIVE peer and spared it; twenty lines
        // later this pass killed it anyway. `consolePort` defaults to 5554 —
        // the port the FIRST session on a host is allocated — so PR #2000's
        // protection was bypassed in the most ordinary two-session arrangement
        // rather than a rare one.
        //
        // `scopePortRescueKills` is the SAME attribution with exactly one rule
        // relaxed: candidates Step 1 spared as *unattributable* are killable
        // here, because an `lsof` LISTEN hit on a specific port is the positive
        // ownership evidence Step 1 did not have. A LIVE claim is not an
        // absence, so it is not the rescue's to override. See
        // `lib/avd-orphan-scope.ts` § THE SECOND PASS.
        let killedSameUserOrphan = false;
        const lsof = await this.shell('lsof', [
          '-nP',
          `-iTCP:${consolePort}`,
          '-sTCP:LISTEN',
          '-t',
        ]).catch(() => null);
        const sameUserPids = lsof && lsof.exitCode === 0
          ? lsof.stdout
              .split('\n')
              .map((s) => parseInt(s.trim(), 10))
              .filter((n) => Number.isFinite(n) && n > 0)
          : [];
        // Best-effort, exactly as in Step 1 — and unlike Step 1, a failure here
        // cannot cost a peer its emulator. The join key comes from
        // `probedConsolePort`, which `lsof` just proved, so an unreadable
        // process table degrades the DETAIL of a verdict and never its
        // correctness; `listLiveSessionLocks` is a directory read that does not
        // depend on `ps` at all.
        const rescuePsRows = sameUserPids.length
          ? await this.readPsRows().catch(() => [])
          : [];
        const rescueSelfPort = sameUserPids.length
          ? await this.getAllocatedPorts()
              .then((p) => p.emulatorConsolePort)
              .catch(() => null)
          : null;
        const rescueScope = scopePortRescueKills({
          listeningPids: sameUserPids,
          probedConsolePort: consolePort,
          processes: parseEmulatorProcesses(rescuePsRows),
          liveClaims: listLiveSessionLocks().filter((l) => typeof l.emulator_port === 'number').map((l) => ({
            mcpPid: l.mcp_pid,
            consolePort: l.emulator_port as number,
            avdName: l.avd_name,
            oppSlug: l.opp_slug,
          })),
          selfConsolePort: rescueSelfPort,
        });
        const rescueVerdict = new Map(rescueScope.verdicts.map((v) => [v.pid, v]));
        for (const pid of sameUserPids) {
          const ps = await this.shell('ps', ['-p', String(pid), '-o', 'command=']).catch(
            () => null,
          );
          const cmd = ps && ps.exitCode === 0 ? ps.stdout.trim() : '';
          if (!/qemu-system/.test(cmd)) continue;
          const v = rescueVerdict.get(pid);
          if (v && !v.kill) {
            // eslint-disable-next-line no-console
            console.warn(
              `[ace-mobile] sweepStaleEmulatorState: sparing qemu pid=${pid} on port ` +
                `${consolePort} in the port rescue (${v.reason}) — ${v.detail}`,
            );
            continue;
          }
          // eslint-disable-next-line no-console
          console.warn(
            `[ace-mobile] sweepStaleEmulatorState: killing same-user orphan qemu ` +
              `pid=${pid} on port ${consolePort} (${v?.reason ?? 'orphan'}) — ` +
              `${v?.detail ?? 'no live session lock claims this console port'}`,
          );
          try {
            process.kill(pid, 'SIGKILL');
            killedSameUserOrphan = true;
          } catch {
            /* already gone — fine */
          }
        }
        if (killedSameUserOrphan) {
          // Same 500ms socket-release wait as Step 1.5 — kernel needs
          // a moment to tear down the TCP listener after qemu dies.
          await new Promise((r) => setTimeout(r, 500));
          const freeAfterKill = await isTcpPortFree(consolePort);
          if (freeAfterKill) return; // rescued — port is ours
        }

        // Still occupied → really is a foreign-user squatter or an
        // unrelated non-qemu service.
        //
        // In AUTO-allocation mode that is not fatal: `getAllocatedPorts()`
        // runs `resolveEmulatorPair()`, which probes upward from 5554 and
        // returns the first FREE console+bridge pair. Throwing here would
        // defeat that allocator before it is ever consulted — this sweep
        // runs earlier in `ensureAvdRunning` than the allocation does — and
        // would hard-fail every boot on a multi-user host where another
        // account holds the default port. Only a PINNED port is a promise
        // we can't keep.
        if (!occupiedConsolePortIsFatal(consolePortEnv)) {
          // eslint-disable-next-line no-console
          console.warn(
            `[ace-mobile] sweepStaleEmulatorState: console port ${consolePort} is ` +
              `held by a process this session cannot manage (likely another macOS ` +
              `user's emulator). Auto-allocation is on, so the port allocator will ` +
              `pick the next free pair instead of failing.`,
          );
          return;
        }

        // Pinned port + squatter → unrecoverable. Throw the original error.
        throw new AvdBootError(
          '<sweep-stale-emulator-state>',
          `Emulator console port ${consolePort} is in use by a process this ACE ` +
            `session cannot manage. Both the lock-file orphan-qemu sweep AND the ` +
            `same-user-PID lsof rescue just ran without freeing the port, so the ` +
            `squatter is either (a) a different macOS user account running its ` +
            `own ACE / Android emulator on the default port, or (b) an unrelated ` +
            `non-qemu service bound to ${consolePort}. ` +
            `Remediation: set ACE_MOBILE_EMULATOR_PORT to a free even value in ` +
            `[5556, 5680] (e.g. 5580) in ${process.env.CLAUDE_PLUGIN_DATA ?? '$CLAUDE_PLUGIN_DATA'}/.env, ` +
            `then restart Claude Code so the MCP subprocess re-reads the env. ` +
            `Also set ANDROID_ADB_SERVER_PORT to a free value (e.g. 5038) to ` +
            `avoid the matching adb-server collision. See CLAUDE.md ` +
            `§ Multi-user macOS hosts in the /ace:mobile-bootstrap procedure ` +
            `for the full per-user port-pin convention.`,
          {
            console_port: consolePort,
            env_var_set: !!consolePortEnv,
            sweep_phase: 'cross-user-collision-precheck',
            same_user_pids_seen: sameUserPids,
            same_user_kill_attempted: killedSameUserOrphan,
          },
        );
      }
    }
  }

  /**
   * Phase A of the post-spawn cold-boot wait: poll `adb devices` until
   * the expected serial appears with state `device` (authorized + online).
   *
   * Tolerates the brief `offline` window during qemu startup — that's
   * normal, not a fault. The bug in v0.13.270 was treating the first
   * `offline` reading as fatal, which short-circuited the wait inside
   * ~1s and left an orphan qemu booting in the background.
   *
   * Tolerates `unauthorized` for the same reason — it can flicker
   * during the boot-time RSA key handshake. The dedicated `assertSerial-
   * Authorized` self-heal runs after this phase to handle persistent
   * unauthorized states.
   *
   * Throws AvdBootTimeoutError(phase='adb-register') on budget exceeded.
   */
  private async waitForAdbRegister(expectedSerial: string, startedAt: number): Promise<void> {
    const deadline = startedAt + this.bootWait.adbRegisterMs;
    let lastState: string | null = null;
    while (Date.now() < deadline) {
      lastState = await this.adbDeviceStatus(expectedSerial).catch(() => null);
      if (lastState === 'device') return;
      await new Promise((r) => setTimeout(r, this.bootWait.pollMs));
    }
    throw new AvdBootTimeoutError(
      expectedSerial,
      expectedSerial,
      'adb-register',
      Date.now() - startedAt,
      this.bootWait.adbRegisterMs,
      lastState,
      '',
    );
  }

  /**
   * Phase B of the post-spawn cold-boot wait: poll `getprop
   * sys.boot_completed` until it returns "1". Empty output / errors are
   * "still booting", not fatal.
   *
   * Throws AvdBootTimeoutError(phase='boot-completed') on budget exceeded.
   */
  private async waitForBootCompleted(serial: string, startedAt: number): Promise<void> {
    const deadline = startedAt + this.bootWait.bootCompletedMs;
    let last = '';
    while (Date.now() < deadline) {
      const r = await this.shell('adb', ['-s', serial, 'shell', 'getprop', 'sys.boot_completed']).catch(
        () => null,
      );
      last = (r?.stdout ?? '').trim();
      if (last === '1') return;
      await new Promise((r) => setTimeout(r, this.bootWait.pollMs));
    }
    throw new AvdBootTimeoutError(
      serial,
      serial,
      'boot-completed',
      Date.now() - startedAt,
      this.bootWait.bootCompletedMs,
      'device',
      last,
    );
  }

  /**
   * Phase C of the post-spawn cold-boot wait: poll for /storage/emulated/0
   * mount. Some Android `settings put` writes and APK installs depend on
   * scoped storage being mounted even when `sys.boot_completed=1`.
   *
   * Throws AvdBootTimeoutError(phase='storage-mount') on budget exceeded.
   */
  private async waitForStorageMount(serial: string, startedAt: number): Promise<void> {
    const deadline = Date.now() + this.bootWait.storageMountMs;
    while (Date.now() < deadline) {
      const r = await this.shell('adb', ['-s', serial, 'shell', 'test', '-e', '/storage/emulated/0']).catch(
        () => null,
      );
      if (r && r.exitCode === 0) return;
      await new Promise((r) => setTimeout(r, this.bootWait.pollMs));
    }
    throw new AvdBootTimeoutError(
      serial,
      serial,
      'storage-mount',
      Date.now() - startedAt,
      this.bootWait.storageMountMs,
      'device',
      '1',
    );
  }

  /**
   * After boot reports complete, verify the device shows up as `device`
   * (authorized) in `adb devices` rather than `unauthorized`. The unauthorized
   * state is its own diagnostic maze: an adb-server holding stale RSA keys
   * (e.g. spawned by a different shell or a previous user on a shared box)
   * sees the freshly-booted emulator's new keys as untrusted, returns
   * `unauthorized`, and silently breaks every downstream `adb -s` call.
   *
   * Self-healing: kill+restart adb-server ONCE and re-check. The restarted
   * server picks up the current user's `~/.android/adbkey` and the emulator's
   * `~/.android/emulator-console-auth-token` and the auth flips to `device`.
   * If a single restart doesn't clear it, we surface a clear actionable error
   * — the operator either has to accept the RSA prompt on the emulator screen
   * or kill a stale emulator owned by a different user.
   */
  private async assertSerialAuthorized(serial: string): Promise<void> {
    const status = await this.adbDeviceStatus(serial);
    if (status === 'device') return;
    if (status === 'unauthorized') {
      // One self-heal attempt: kill and restart adb-server, then re-check.
      await this.shell('adb', ['kill-server']).catch(() => {});
      await this.shell('adb', ['start-server']).catch(() => {});
      // Give the new server a beat to enumerate.
      await new Promise((r) => setTimeout(r, 1500));
      const recheck = await this.adbDeviceStatus(serial);
      if (recheck === 'device') return;
      if (recheck === 'unauthorized') {
        throw new AvdBootError(
          serial,
          `adb device unauthorized — accept the RSA prompt on the emulator screen, ` +
            `or check that no other user has a stale emulator running on this host. ` +
            `Restart of adb-server did not clear the unauthorized state.`,
        );
      }
      // Anything else (offline, missing, etc.) — fall through to the generic
      // error below with whatever the recheck returned.
      throw new AvdBootError(serial, `adb device state after restart: ${recheck ?? 'missing'}`);
    }
    // status is 'offline', null, or some other unexpected value — don't try
    // to "fix" it, just surface what we saw so the operator can act.
    throw new AvdBootError(serial, `adb device state: ${status ?? 'missing'}`);
  }

  /**
   * Look up a single emulator's authorization state. Returns the second
   * column from `adb devices` for that serial — typically `device` (good),
   * `unauthorized`, or `offline`. Returns null if the serial isn't listed.
   */
  private async adbDeviceStatus(serial: string): Promise<string | null> {
    const r = await this.shell('adb', ['devices']);
    for (const line of r.stdout.split('\n').slice(1)) {
      const parts = line.split('\t').map((s) => s.trim());
      if (parts[0] === serial) return parts[1] ?? null;
    }
    return null;
  }

  /**
   * Idempotent post-boot AVD prep for ACE registration:
   *   - disables Google Play Services (so MicroImageActivity falls back to
   *     manual shutter — see Face-capture gate gotcha)
   *   - pre-grants the full runtime-permission set to org.commcare.dalvik
   *     if installed (location, camera, audio, phone, notifications,
   *     wifi — the set Android shows GrantPermissionsActivity for on
   *     first launch after install/pm-clear; see `grantRuntimePermissions`)
   *   - dismisses NotificationShade if it's the focused window (a
   *     known-quirk on cold boot of `google_apis*` images on macOS)
   *
   * Boot-completed and /storage/emulated/0 waits are NOT here — they ran
   * already in `ensureAvdRunning`'s three-phase wait. This function runs
   * AFTER both phases pass, so the device is ready for `pm`, `am`,
   * `settings`, and `dumpsys` calls.
   *
   * All steps best-effort. Any single failure logs and continues — the
   * AVD is still usable, just may need manual prep for registration.
   */
  private async runPostBootPrep(serial: string): Promise<void> {

    // GMS state is NOT touched here. Older versions of this prep
    // unconditionally `pm disable-user com.google.android.gms` so that
    // CommCare's MicroImageActivity falls back to ManualMode for face
    // capture. CommCare 2.62.0 tightened its launch-time GMS check —
    // a disabled GMS now triggers a blocking "Enable Google Play
    // services" dialog that has only an ENABLE button, killing the
    // recipe before phone entry. Live-reproduced 2026-05-01 on a
    // freshly `-wipe-data`'d AVD.
    //
    // Resolution: orchestrate GMS state at the recipe-pair boundary
    // instead. `MobileClient.registerTestUser` ensures GMS is enabled
    // before part A (so CommCare launches), then disables it between
    // part A and part B (so the in-app face-capture path picks up
    // ManualMode). Doing this here at boot would re-introduce the
    // launch-block class. See `setGmsEnabled` below.

    // Grant the full runtime-permission set if commcare is installed.
    // pm grant fails noisily for missing packages, and most of the time
    // it's not installed yet when ensure-running fires (the bootstrap
    // installs it later). Pre-0.13.x this only granted CAMERA; broadened
    // 2026-05-27 after bednet-spot-check Phase 6 hit an Android
    // location-permission system dialog post-pm-clear that stalled the
    // registration recipe. The list matches `grantRuntimePermissions`
    // below — same defect class, same mitigation, two callsites because
    // this one has only `serial` in scope (runPostBootPrep is called
    // before AvdInfo is fully assembled).
    const list = await this.shell('adb', ['-s', serial, 'shell', 'pm', 'list', 'packages', 'org.commcare.dalvik']).catch(() => null);
    if (list && list.stdout.includes('package:org.commcare.dalvik')) {
      const perms = [
        'android.permission.ACCESS_FINE_LOCATION',
        'android.permission.ACCESS_COARSE_LOCATION',
        'android.permission.CAMERA',
        'android.permission.RECORD_AUDIO',
        'android.permission.READ_PHONE_STATE',
        'android.permission.CALL_PHONE',
        'android.permission.READ_MEDIA_AUDIO',
        'android.permission.POST_NOTIFICATIONS',
        'android.permission.NEARBY_WIFI_DEVICES',
      ];
      for (const perm of perms) {
        // Best-effort (a permission the API level lacks fails here routinely),
        // but never silent: a missed CAMERA/location grant surfaces later as a
        // stuck permission dialog, and this line is the only trace of why.
        await this.shell('adb', ['-s', serial, 'shell', 'pm', 'grant', 'org.commcare.dalvik', perm]).catch((e) =>
          logPmGrantFailure(serial, perm, e),
        );
      }
    }

    // Some `google_apis*` AVD cold boots leave SystemUI with
    // NotificationShade as the focused window — keys go to the shade and
    // maestro can't drive flows. We try every common recovery path in
    // sequence: cmd statusbar collapse (Android 11+), service call 2
    // (statusbar collapse legacy), wm dismiss-keyguard, KEYCODE_HOME.
    // Only run if we detect the stuck state, since on a healthy boot
    // this is a no-op.
    for (let attempt = 0; attempt < 3; attempt++) {
      const focus = await this.shell('adb', ['-s', serial, 'shell', 'dumpsys', 'window']).catch(() => null);
      if (!focus || !/mCurrentFocus=Window\{[^}]*NotificationShade/.test(focus.stdout)) return;
      await this.shell('adb', ['-s', serial, 'shell', 'cmd', 'statusbar', 'collapse']).catch(() => {});
      await this.shell('adb', ['-s', serial, 'shell', 'service', 'call', 'statusbar', '2']).catch(() => {});
      await this.shell('adb', ['-s', serial, 'shell', 'wm', 'dismiss-keyguard']).catch(() => {});
      await this.shell('adb', ['-s', serial, 'shell', 'input', 'keyevent', 'KEYCODE_HOME']).catch(() => {});
      await new Promise((r) => setTimeout(r, 2000));
    }
  }

  /**
   * Toggle Google Play Services on a running AVD. ACE registration
   * recipes need GMS *enabled* during CommCare launch (CommCare 2.62.0+
   * shows a blocking "Enable Google Play services" dialog if it sees
   * GMS disabled at startup) and *disabled* during face-capture (so
   * MicroImageActivity falls back to FaceCaptureView.CaptureMode.ManualMode
   * — the emulated front camera can never satisfy ML Kit face detection).
   *
   * `pm enable` and `pm disable-user --user 0` are both idempotent, so
   * calling this with the same value twice is a no-op. Best-effort:
   * failures are swallowed to keep the registration flow moving (a
   * stale GMS state will surface as a maestro selector miss, not a
   * silent corruption).
   */
  async setGmsEnabled(avdName: string, enabled: boolean): Promise<void> {
    const found = await this.findRunningAvd(avdName);
    if (!found) return;
    const args = enabled
      ? ['-s', found.serial, 'shell', 'pm', 'enable', 'com.google.android.gms']
      : ['-s', found.serial, 'shell', 'pm', 'disable-user', '--user', '0', 'com.google.android.gms'];
    await this.shell('adb', args).catch(() => {});
  }

  /**
   * Set the device screen-lock PIN before registration part B, so
   * PersonalID's Configure-PIN goes straight to the system unlock prompt
   * instead of handing off to Settings' ChooseLockPassword chooser (the
   * `com.android.settings:id/lock_pin` branch of
   * connect-register-from-otp.yaml — ~15-20 s of taps per sign-up). The end
   * state is the one that branch produces anyway: a device PIN equal to the
   * test user's PIN. Measured 2026-10-15 on ACE_Pixel_API_34: part B 76-83 s
   * without, 61 s with.
   *
   * Best-effort, like `setGmsEnabled`: on a device that already has a lock
   * `locksettings set-pin` refuses without `--old`, which is fine — the
   * recipe's unlock branch handles an existing lock, and its Settings branch
   * still handles a device where this did not take.
   */
  async presetScreenLockPin(avdName: string, pin: string): Promise<void> {
    if (!/^\d{4,16}$/.test(pin)) return;
    const found = await this.findRunningAvd(avdName);
    if (!found) return;
    await this.shell('adb', ['-s', found.serial, 'shell', 'locksettings', 'set-pin', pin]).catch(() => {});
  }

  async stopAvd(avdName: string): Promise<void> {
    const found = await this.findRunningAvd(avdName);
    if (!found) return;
    await this.shell('adb', ['-s', found.serial, 'emu', 'kill']);
  }

  async installApk(avdName: string, apkPath: string): Promise<ApkInfo> {
    const avd = await this.requireRunningAvd(avdName);
    const r = await this.shell('adb', ['-s', avd.serial, 'install', '-r', apkPath]);
    if (r.exitCode !== 0 || !r.stdout.includes('Success')) {
      throw new AdbError('install', r.exitCode, r.stderr || r.stdout);
    }
    return this.parseApkInfo(apkPath);
  }

  async uninstallApk(avdName: string, packageId: string): Promise<{ uninstalled: boolean }> {
    const avd = await this.requireRunningAvd(avdName);
    const r = await this.shell('adb', ['-s', avd.serial, 'uninstall', packageId]);
    return { uninstalled: r.stdout.includes('Success') };
  }

  private async parseApkInfo(apkPath: string): Promise<ApkInfo> {
    const r = await this.shell('aapt', ['dump', 'badging', apkPath]);
    const m = r.stdout.match(/package: name='([^']+)' versionCode='(\d+)' versionName='([^']+)'/);
    if (!m) throw new AdbError('aapt', 0, `could not parse apk metadata for ${apkPath}`);
    return { packageId: m[1], versionCode: parseInt(m[2], 10), versionName: m[3], path: apkPath };
  }

  /**
   * Derive the adbd TCP port from an `emulator-NNNN` serial. The Android
   * emulator uses port pairs: `NNNN` is the qemu console port (telnet),
   * `NNNN+1` is the adbd port that dadb / adb client speak the wire
   * protocol against. Used to wire `maestro --host=localhost --port=<X>`
   * for direct-dadb runs that bypass the local adb server. Returns null
   * if the serial doesn't match `emulator-<digits>`.
   */
  static adbPortFromSerial(serial: string): number | null {
    const m = serial.match(/^emulator-(\d+)$/);
    if (!m) return null;
    return parseInt(m[1], 10) + 1;
  }

  async findRunningAvd(avdName: string): Promise<AvdInfo | null> {
    const devices = await this.shell('adb', ['devices']);
    const serials = devices.stdout
      .split('\n')
      .slice(1)
      .map((line) => line.split('\t')[0].trim())
      .filter((s) => s.startsWith('emulator-'));

    for (const serial of serials) {
      const r = await this.shell('adb', ['-s', serial, 'emu', 'avd', 'name']);
      const name = r.stdout.split('\n')[0].trim();
      if (name === avdName) return { name, serial, status: 'booted' };
    }
    return null;
  }

  /**
   * Read the focused-activity line from `dumpsys activity activities`.
   * Returns the trimmed `mResumedActivity ...` line (empty string if no
   * match). Cheap probe used by the device-user-state classifier in
   * `MobileClient` to detect first-launch / "Enter Code" state
   * (CommCareSetupActivity foregrounded).
   */
  async getFocusedActivity(avdName: string): Promise<string> {
    const avd = await this.requireRunningAvd(avdName);
    const r = await this.shell('adb', ['-s', avd.serial, 'shell', 'dumpsys', 'activity', 'activities']);
    const line = r.stdout.split('\n').find((l) => l.includes('mResumedActivity')) ?? '';
    return line.trim();
  }

  /**
   * List installed packages on the AVD, optionally filtered to a prefix.
   * Pass `org.commcare.dalvik` to confirm the CommCare-with-Connect client
   * is installed; CommCare 2.62.0+ IS the Connect client (no separate
   * `connect`-named package — grep'ing for `connect` returns nothing
   * even on a healthy install, which is what landed the inverted-
   * conclusion misdiagnosis on turmeric run 20260513-0616).
   */
  async listPackages(avdName: string, filter?: string): Promise<string[]> {
    const avd = await this.requireRunningAvd(avdName);
    const args = ['-s', avd.serial, 'shell', 'pm', 'list', 'packages'];
    if (filter) args.push(filter);
    const r = await this.shell('adb', args);
    // A FAILED query is not a negative answer (dimagi-internal/ace#1155).
    // `this.shell` resolves — it does not reject — on a non-zero exit, so
    // `adb: device offline` / `error: no devices/emulators found` used to
    // come back as an empty stdout that every caller read as "CommCare is
    // not installed". Throw instead, so the caller has to decide what an
    // unanswerable question means rather than being handed a wrong answer.
    if (r.exitCode !== 0) {
      throw new AdbError(
        `-s ${avd.serial} shell pm list packages`,
        r.exitCode,
        (r.stderr || r.stdout).trim(),
      );
    }
    return r.stdout
      .split('\n')
      .map((l) => l.trim().replace(/^package:/, ''))
      .filter(Boolean);
  }

  /**
   * Which adb servers on this host can see `serial`?
   * (dimagi-internal/ace#1155.)
   *
   * Cross-session device contention is invisible from inside one session:
   * every ACE session boots against its OWN probe-allocated adb server, so a
   * sibling session driving the same emulator never appears in this session's
   * `adb devices`. The `hh-poverty-targeting/20260730-2210` host had FOUR adb
   * servers (5038, 5040, 5041, 5042) all attached to a single
   * `emulator-5556` — the exact condition that starves Android's
   * one-client-at-a-time UiAutomation slot — and nothing in the failure text
   * said so.
   *
   * Enumerates listening adb fork-servers from the process table, then asks
   * each one whether it lists `serial`. Best-effort and read-only: any step
   * that fails is simply omitted, and the caller treats a short list as "no
   * contention to report" rather than as a fact.
   */
  async listAdbServerPortsSeeing(serial: string): Promise<number[]> {
    const ps = await this.rawShellFn('ps', ['-eo', 'command=']).catch(() => null);
    if (!ps || ps.exitCode !== 0) return [];
    const ports = parseAdbServerPorts(ps.stdout);
    const seeing: number[] = [];
    for (const port of ports) {
      const devices = await this.rawShellFn(
        'adb',
        ['-P', String(port), 'devices'],
        { timeoutMs: 5_000 },
      ).catch(() => null);
      if (devices && devices.exitCode === 0 && devices.stdout.includes(serial)) {
        seeing.push(port);
      }
    }
    return seeing;
  }

  /**
   * Read the tail of logcat, for the crash probe in the device-user-state
   * funnel (`classifyDeviceUserState`, ace#950).
   *
   * `-d` dumps and exits (never streams — a streaming read would hang the
   * funnel forever). `-t N` bounds the read so a long-lived emulator's buffer
   * can't blow up the probe. Errors are swallowed by the caller: a logcat we
   * can't read must degrade to "no crash detected", never to a hard failure,
   * because this probe is diagnostic and must not become a new way for the
   * heal funnel to die.
   *
   * `timeoutMs` is NOT optional belt-and-braces — it is required. `-d` exits
   * promptly against a HEALTHY device, but against a dead or wedged one adb
   * blocks for an UNBOUNDED time waiting for it. Observed live on 2026-07-26:
   * the emulator died mid-session and `adb -s emulator-5556 logcat -d -t 600`
   * hung past 120s with no output. Without the bound, the crash probe — added
   * to make a wedged device diagnosable — would itself wedge the funnel on
   * exactly the devices it exists to diagnose.
   *
   * Accuracy note (2026-07-27): #960's PR body and an earlier draft of this
   * comment said "indefinitely." What was actually observed is a block well
   * past the 120s tool timeout that EVENTUALLY returned 0 lines with exit 0 —
   * so read it as "unboundedly long," not "forever." The bound is correct
   * either way: a multi-minute stall inside the heal funnel is unacceptable
   * regardless of whether it would have terminated on its own.
   */
  async readCrashLogcat(avdName: string, lines = 600): Promise<string> {
    const avd = await this.requireRunningAvd(avdName);
    const r = await this.shell(
      'adb',
      ['-s', avd.serial, 'logcat', '-d', '-t', String(lines)],
      { timeoutMs: 15_000 },
    );
    return r.stdout;
  }

  /**
   * Dump Android's dedicated CRASH buffer (`logcat -d -b crash`), for recipe
   * failure forensics (ace#2584).
   *
   * Not `readCrashLogcat`: that reads the last 600 lines of the default
   * buffers, which is right for the heal funnel (it runs right after a boot)
   * but wrong after a recipe failure — a recipe that waited out a 180s
   * timeout after CommCare died has pushed the FATAL far past any fixed
   * tail. The crash buffer holds only uncaught-throwable blocks, so the whole
   * buffer is small and nothing scrolls it out. Recorded device evidence: on
   * spark-facilitator/20261001-2208 exactly this command returned CommCare's
   * `FATAL EXCEPTION` block alongside two system-app crashes.
   *
   * Same bounded timeout as `readCrashLogcat`, for the same reason: adb blocks
   * unboundedly against a dead device, and forensics run on failures.
   */
  async readCrashBuffer(avdName: string): Promise<string> {
    const avd = await this.requireRunningAvd(avdName);
    const r = await this.shell(
      'adb',
      ['-s', avd.serial, 'logcat', '-d', '-b', 'crash'],
      { timeoutMs: 15_000 },
    );
    return r.stdout;
  }

  async captureUiDump(avdName: string): Promise<UiDumpResult> {
    const avd = await this.requireRunningAvd(avdName);
    // Pass an explicit /data/local/tmp path. The default `uiautomator dump`
    // (no path arg) writes "/sdcard/window_dump.xml" per its CLI help, but
    // on API 34 Pixel AVDs `/sdcard/` is a FUSE-backed user-space mount that
    // the `shell` user cannot read back via `cat /sdcard/...` even though
    // the dump command reports success. Verified live in
    // turmeric-20260429-2330 Phase 6 / D-step probe (2026-04-30):
    // /sdcard/ → "No such file or directory" on read,
    // /data/local/tmp/ → file readable, dump valid.
    const dumpPath = '/data/local/tmp/window_dump.xml';
    const dumpR = await this.shell('adb', [
      '-s', avd.serial, 'shell', 'uiautomator', 'dump', dumpPath,
    ]);
    const xmlR = await this.shell('adb', ['-s', avd.serial, 'exec-out', 'cat', dumpPath]);
    // Distinguish "the screen has no hierarchy" from "the dump never
    // happened" (dimagi-internal/ace#1155). When Android's single
    // UiAutomation slot is held by another client, `uiautomator dump`
    // crashes and `cat` reports `No such file or directory` — an empty
    // `xml` either way, but only one of them is a fact about the SCREEN.
    // `failed` lets the device-state classifier refuse to guess.
    const failed = detectUiDumpFailure(
      dumpR.exitCode,
      `${dumpR.stdout}\n${dumpR.stderr}`,
      `${xmlR.stdout}\n${xmlR.stderr}`,
      xmlR.exitCode,
    );
    return { xml: xmlR.stdout, elements: this.parseHierarchy(xmlR.stdout), failed };
  }

  /**
   * Ensure `hw.camera.front=emulated` in the AVD's config.ini.
   *
   * Idempotent: returns true if a write happened (i.e., a cold boot is needed
   * to pick the change up — which `emulator -no-snapshot-load` would handle,
   * but `ensureAvdRunning` doesn't pass that flag yet, so callers should
   * `mobile_stop_avd` + cold-boot when this returns true on a running AVD).
   *
   * Returns false if the file already declared an emulated front camera or
   * if the config file doesn't exist (newly-created AVDs may take a beat).
   */
  ensureFrontCameraEmulated(avdName: string): boolean {
    const cfg = path.join(avdHomeDir(), `${avdName}.avd`, 'config.ini');
    if (!fs.existsSync(cfg)) return false;
    const content = fs.readFileSync(cfg, 'utf8');
    if (/^\s*hw\.camera\.front\s*=\s*emulated\s*$/m.test(content)) return false;

    let next: string;
    if (/^\s*hw\.camera\.front\s*=/m.test(content)) {
      next = content.replace(/^\s*hw\.camera\.front\s*=.*$/m, 'hw.camera.front=emulated');
    } else {
      next = content.replace(/\n*$/, '\n') + 'hw.camera.front=emulated\n';
    }
    fs.writeFileSync(cfg, next);
    return true;
  }

  /**
   * Save the current state of a running AVD as a named snapshot. The snapshot
   * lives under `<AVD home>/<avd>.avd/snapshots/<name>/` and can be restored
   * later via `loadSnapshot`. Useful for "register the test user once, then
   * restore from snapshot on every test run" workflows.
   */
  async saveSnapshot(avdName: string, snapshotName: string): Promise<SnapshotResult> {
    const avd = await this.requireRunningAvd(avdName);
    const r = await this.shell('adb', ['-s', avd.serial, 'emu', 'avd', 'snapshot', 'save', snapshotName]);
    return {
      avdName,
      snapshotName,
      saved: snapshotSaveSucceeded(r.exitCode, r.stdout + r.stderr),
      output: (r.stdout + r.stderr).trim(),
    };
  }

  /**
   * Set a mock GPS fix on the running AVD via the emulator console
   * (`adb -s <serial> emu geo fix <lon> <lat> [<alt> [<satellites>]]`).
   *
   * This is what makes a CommCare `geopoint` Capture widget usable on an
   * emulator: without a provider fix the in-app "Capture location" button
   * never acquires. `satellites` ≥ 4 makes the emulator report a usable
   * fix; more improves the reported accuracy shown in the in-form
   * accuracy readout. The console replies `OK` on success / `KO` on a
   * malformed request.
   *
   * **Argument order is longitude-FIRST** (emulator console convention) —
   * the method takes (longitude, latitude) to mirror the wire order and
   * avoid the classic lat/lon transposition footgun.
   */
  async setLocation(
    avdName: string,
    longitude: number,
    latitude: number,
    altitude: number = DEFAULT_MOCK_LOCATION.altitude,
    satellites: number = DEFAULT_MOCK_LOCATION.satellites,
  ): Promise<{
    avdName: string;
    longitude: number;
    latitude: number;
    altitude: number;
    satellites: number;
    applied: boolean;
    output: string;
  }> {
    const avd = await this.requireRunningAvd(avdName);
    const r = await this.shell('adb', [
      '-s', avd.serial, 'emu', 'geo', 'fix',
      String(longitude), String(latitude), String(altitude), String(satellites),
    ]);
    const output = (r.stdout + r.stderr).trim();
    // emu console returns `OK` / `KO`; exit code is reliable too.
    const applied = r.exitCode === 0 && !/\bKO\b|error/i.test(output);
    return { avdName, longitude, latitude, altitude, satellites, applied, output };
  }

  /**
   * Wipe `org.commcare.dalvik`'s local data — caches, databases, shared
   * prefs, ContextID-issued tokens — without uninstalling the APK. Used
   * as the first step of every heal dispatch so the subsequent
   * `registerTestUser` runs against a clean slate, never trusting cached
   * state from a prior run.
   *
   * Why this beats "trust the snapshot": snapshots silently age (the
   * wall-clock + cached Connect Token expiration drift; see
   * `docs/learnings/2026-05-14-demo-user-no-otp.md`). Wiping + freshly
   * registering a `+7426` demo user takes ~15-25s and produces guaranteed
   * clean state. The cost is dwarfed by the cost of debugging a stale-
   * snapshot failure once.
   *
   * Implementation: `adb shell pm clear <pkg>`. Returns `true` on success.
   * On failure (no root needed, but the package must exist) returns
   * `false` and lets the caller decide whether to halt.
   */
  async clearConnectAppData(avdName: string): Promise<boolean> {
    const avd = await this.requireRunningAvd(avdName);
    const r = await this.shell('adb', [
      '-s',
      avd.serial,
      'shell',
      'pm',
      'clear',
      'org.commcare.dalvik',
    ]);
    // `pm clear` prints "Success" on success, "Failed" on failure. Exit
    // code is unreliable across API levels — pin to the stdout text.
    const ok = /Success/.test(r.stdout);
    if (ok) {
      // `pm clear` revokes ALL runtime permissions. On the next launch
      // CommCare requests them one-by-one (location, audio, camera, ...)
      // and Android shows a `GrantPermissionsActivity` dialog BEFORE the
      // welcome screen for each ungranted permission. The registration
      // recipes assume the welcome screen is the first surface — they
      // have zero handling for the system dialog, so they stall.
      //
      // Pre-grant the full runtime-perm set immediately so the dialogs
      // never appear. Live-reproduced bednet-spot-check/20260526-2310
      // Phase 6 (2026-05-27) — two consecutive Phase 6 agents misread
      // "dialog blocks rvJobList" as "registration didn't advance past
      // phone entry."
      await this.grantRuntimePermissions(avdName).catch(() => {});
    }
    return ok;
  }

  /**
   * Pre-grant the full set of runtime permissions CommCare requests at
   * launch. Idempotent (Android silently ignores grants for already-
   * granted perms). Best-effort — failures are swallowed because some
   * perms don't exist on older API levels.
   *
   * The list mirrors what `dumpsys package org.commcare.dalvik` shows
   * as USER_SENSITIVE on CommCare 2.62.0/2.63.0:
   *   - ACCESS_FINE_LOCATION / ACCESS_COARSE_LOCATION — Connect uses
   *     GPS for opp eligibility checks
   *   - CAMERA — face-capture during registration + photo-question forms
   *   - RECORD_AUDIO — audio recordings in delivery forms
   *   - READ_PHONE_STATE — device-ID for Connect telemetry
   *   - CALL_PHONE — emergency-call CTAs in some Connect surfaces
   *   - READ_MEDIA_AUDIO — Android 13+ scoped media access for audio
   *   - POST_NOTIFICATIONS — Android 13+ push notifications
   *   - NEARBY_WIFI_DEVICES — Android 13+ for WiFi scanning
   *
   * Without this, every `pm clear` followed by a CommCare launch
   * surfaces an Android system permission dialog that the registration
   * recipe can't dismiss.
   */
  /**
   * One cheap `adb shell echo` to prove a listed serial actually answers
   * (ace#1357 fix 3). `requireRunningAvd` can hand back an AvdInfo for a
   * device nothing can reach; without this, Maestro fails installing its
   * driver apk and the operator gets a dadb transport trace instead of the
   * emulator's own fatal line, which #1047 already wrote to disk.
   */
  async probeDeviceReachable(serial: string): Promise<ReachabilityVerdict> {
    try {
      const r = await this.shell('adb', [
        '-s', serial, 'shell', 'echo', REACHABILITY_TOKEN,
      ]);
      return classifyAdbEcho({ stdout: r.stdout ?? '', stderr: r.stderr ?? '' });
    } catch (err) {
      return classifyAdbEcho({
        stdout: '', stderr: '', error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  async grantRuntimePermissions(avdName: string): Promise<void> {
    const avd = await this.findRunningAvd(avdName);
    if (!avd) return;
    // pm grant fails if the package isn't installed yet; check first to
    // avoid noisy failures during the early bootstrap path.
    const list = await this.shell('adb', [
      '-s',
      avd.serial,
      'shell',
      'pm',
      'list',
      'packages',
      'org.commcare.dalvik',
    ]).catch(() => null);
    if (!list || !list.stdout.includes('package:org.commcare.dalvik')) return;

    const perms = [
      'android.permission.ACCESS_FINE_LOCATION',
      'android.permission.ACCESS_COARSE_LOCATION',
      'android.permission.CAMERA',
      'android.permission.RECORD_AUDIO',
      'android.permission.READ_PHONE_STATE',
      'android.permission.CALL_PHONE',
      'android.permission.READ_MEDIA_AUDIO',
      'android.permission.POST_NOTIFICATIONS',
      'android.permission.NEARBY_WIFI_DEVICES',
    ];
    for (const perm of perms) {
      await this.shell('adb', [
        '-s',
        avd.serial,
        'shell',
        'pm',
        'grant',
        'org.commcare.dalvik',
        perm,
      ]).catch((e) => logPmGrantFailure(avd.serial, perm, e));
    }
  }

  /**
   * Suppress Android heads-up notification banners on the AVD.
   *
   * Why this is class-level: AOSP AVDs (no Google Play Services — e.g.
   * `ACE_Pixel_API_34`) periodically fire a system heads-up banner from
   * the Messages app:
   *   "Enable Google Play services — Messages won't work unless you
   *    enable Google Play services"
   * The banner is touch-receptive and intercepts the next Maestro tap
   * mid-recipe. Live-reproduced in turmeric run 20260515-0536, attempt
   * #6 of `/ace:step app-screenshot-capture`: the banner ate a
   * `nav_btn_next` tap during `form-advance.yaml`, navigating the device
   * to Settings → App info → Google Play services; the recipe then
   * halted on a missing form text selector.
   *
   * Fix: turn off heads-up notifications globally and forbid GMS from
   * triggering Do-Not-Disturb override (belt-and-suspenders — DND-disallow
   * stops the GMS-owned channels from raising heads-up even if the global
   * toggle ever gets re-enabled by a system update).
   *
   * Idempotent: both writes are system-state toggles — repeated calls are
   * no-ops. Safe to call on every dispatch. Best-effort: failures are
   * swallowed so a transient adb hiccup doesn't gate the whole bootstrap.
   *
   * Persists in AVD snapshots (system globals live in
   * `/data/system/users/0/settings_global.xml`), so saving a post-boot
   * snapshot after this call carries the setting forward.
   */
  async disableHeadsUpNotifications(avdName: string): Promise<void> {
    const avd = await this.requireRunningAvd(avdName);
    await this.shell('adb', [
      '-s',
      avd.serial,
      'shell',
      'settings',
      'put',
      'global',
      'heads_up_notifications_enabled',
      '0',
    ]).catch(() => {});
    await this.shell('adb', [
      '-s',
      avd.serial,
      'shell',
      'cmd',
      'notification',
      'disallow_dnd',
      'com.google.android.gms',
    ]).catch(() => {});
  }

  /**
   * Apply the full AVD environment baseline used by every Phase 6 mobile
   * dispatch. Bundles the heads-up-notification suppress (added 0.13.252,
   * PR #328) with the broader environment hygiene the bundle in 0.13.256+
   * surfaces: lock-screen timeout extended to 30 min so the device doesn't
   * lock mid-recipe (Maestro's `tapOn` against a locked screen produces a
   * misleading "no element found" failure rather than a "screen is locked"
   * one).
   *
   * Returns the sha1 fingerprint of the sorted list of applied setting
   * keys. Stored on `AvdInfo.heal.environment_baseline_applied` (boolean
   * for compatibility) and surfaced via a separate
   * `environment_baseline_fingerprint` field on the heal log so telemetry
   * can detect drift when a new setting is added or removed in a future
   * version.
   *
   * Idempotent and best-effort — every individual `adb shell settings`
   * call is wrapped in `.catch(() => {})` so a transient adb hiccup
   * doesn't gate the whole bootstrap. The fingerprint is returned
   * regardless of whether each individual write succeeded; the return
   * value attests to the version of the baseline that was *attempted*,
   * not necessarily applied.
   */
  async applyEnvironmentBaseline(avdName: string): Promise<string> {
    const avd = await this.requireRunningAvd(avdName);
    // Settings applied. Add to this list whenever a new environment-class
    // failure surfaces; the fingerprint will change automatically so
    // telemetry can detect when AVDs are running an older baseline.
    // The key list (and so the fingerprint) is ENVIRONMENT_BASELINE_KEYS in
    // ../environment-baseline.ts — one definition shared with the lease's
    // baseline-parity check. Add a key there when a new environment-class
    // failure surfaces.

    // 1. Heads-up notifications off (PR #328 / 0.13.252).
    await this.shell('adb', [
      '-s', avd.serial, 'shell', 'settings', 'put', 'global',
      'heads_up_notifications_enabled', '0',
    ]).catch(() => {});

    // 2. Forbid GMS from triggering DND-override (PR #328 / 0.13.252).
    await this.shell('adb', [
      '-s', avd.serial, 'shell', 'cmd', 'notification',
      'disallow_dnd', 'com.google.android.gms',
    ]).catch(() => {});

    // 3. Lock-screen timeout to 30 min so the AVD doesn't sleep
    // mid-recipe. Maestro's failure when the screen is locked surfaces as
    // a generic selector miss, not an obvious "screen is locked" — costs
    // ~10 min of recipe-debug time per occurrence.
    await this.shell('adb', [
      '-s', avd.serial, 'shell', 'settings', 'put', 'system',
      'screen_off_timeout', '1800000',
    ]).catch(() => {});

    // 4. Enable the location PROVIDERS, not just the master toggle.
    //
    // PersonalID hard-gates registration behind a bottom sheet — "Enable
    // Location Service … PersonalID requires your device to have Location
    // Services enabled" (`connect_message_title` / `connect_message_button`) —
    // and a cold-booted `-wipe-data` AVD does not satisfy it out of the box.
    // The subtle part, and the reason this took a live session to pin down
    // (2026-07-26, ACE_Pixel_API_34): the master toggle ALREADY reads enabled
    // on a fresh boot — `settings get secure location_mode` → 3 and
    // `cmd location is-location-enabled` → true — while
    // `location_providers_allowed` carries only `gps`. PersonalID still gated.
    // Adding `network` cleared it and registration completed on the next try.
    //
    // A bare AOSP AVD has no Play Services, so the fused/network provider is
    // not present unless explicitly allowed. Set the mode AND both providers.
    //
    // Honest scope note: in the session that found this, the two stacked
    // location dialogs were also dismissed by hand, so this is not a clean
    // single-variable A/B. The provider set is the persistent half (the
    // dialogs are a per-launch symptom of it), which is why the fix lands
    // here. If a cold boot still gates, the next thing to check is whether
    // PersonalID wants a live fix from the network provider specifically.
    await this.shell('adb', [
      '-s', avd.serial, 'shell', 'settings', 'put', 'secure',
      'location_mode', '3',
    ]).catch(() => {});
    await this.shell('adb', [
      '-s', avd.serial, 'shell', 'settings', 'put', 'secure',
      'location_providers_allowed', '+gps,+network',
    ]).catch(() => {});

    // 5. Seed a default mock GPS fix so any CommCare `geopoint` Capture
    // widget has a provider location to read out of the box (without it
    // the emulator's GPS never acquires and the Capture button hangs).
    // A recipe can override per-opp via the `mobile_set_location` atom.
    // Longitude-FIRST (emulator console convention). See
    // jjackson/ace#686 (geopoint capture) + DEFAULT_MOCK_LOCATION.
    await this.shell('adb', [
      '-s', avd.serial, 'emu', 'geo', 'fix',
      String(DEFAULT_MOCK_LOCATION.longitude),
      String(DEFAULT_MOCK_LOCATION.latitude),
      String(DEFAULT_MOCK_LOCATION.altitude),
      String(DEFAULT_MOCK_LOCATION.satellites),
    ]).catch(() => {});

    return environmentBaselineFingerprint(ENVIRONMENT_BASELINE_KEYS);
  }

  async loadSnapshot(avdName: string, snapshotName: string): Promise<SnapshotResult> {
    const avd = await this.requireRunningAvd(avdName);
    const r = await this.shell('adb', ['-s', avd.serial, 'emu', 'avd', 'snapshot', 'load', snapshotName]);
    return {
      avdName,
      snapshotName,
      saved: r.exitCode === 0 && !/error/i.test(r.stdout + r.stderr),
      output: (r.stdout + r.stderr).trim(),
    };
  }

  /**
   * Align the AVD's wall-clock to the host's wall-clock. Required after
   * `loadSnapshot` because Android emulator snapshots preserve the device's
   * wall-clock at capture time. If the snapshot was captured N hours ago,
   * the device wakes up thinking it's N hours in the past; the locally-cached
   * Connect Token's expiration check passes (`device_now < expiration`) so
   * the client attaches the token to API requests — but Connect's backend
   * runs on real time and rejects the request as authentication-missing.
   * Symptom: jobs list comes up empty with toast "You are not authorized to
   * make this request." Logcat shows
   *   `Unauthorized: Response Code: 401 | error:
   *   {"detail":"Authentication credentials were not provided."}
   *   for url /api/opportunity/`
   *
   * Fix is unconditional: ALWAYS sync the clock after a snapshot load. Don't
   * try to detect "is the skew big enough to matter" — every interactive
   * Connect path needs the wall-clock to be approximately right.
   *
   * Requires root (`adb root` first). Most Android Studio emulator images
   * are debuggable so this succeeds; on production-keys images it fails
   * silently — the caller swallows the error and the operator sees the
   * 401 instead.
   *
   * Returns `true` if the clock was set, `false` on any failure (caller
   * logs but does not throw — clock skew is a degraded-mode condition,
   * not a hard failure, and the underlying restore should still proceed).
   *
   * Verified live: 2026-05-14 — snapshot loaded ~10h45m after capture;
   * pre-fix `connect_fragment_jobs_list` was empty + 401; post-fix the
   * 4 expected opp tiles appeared on the very next `action_sync` tap.
   * See `docs/mobile-atlas/connect-2.63.2.md § Prerequisites` (the invariant
   * carries over from the 2026-05-14 2.62.0 walk and is tagged there as
   * carried-over — it is a snapshot/clock mechanism, not an APK one).
   */
  async syncDeviceClockToHost(avdName: string): Promise<boolean> {
    const avd = await this.requireRunningAvd(avdName);
    // `adb root` is needed to set the device wall-clock; the `shell` user
    // can't `settimeofday(2)`. Idempotent — emits a "restarting adbd as
    // root" line if not already root, no-ops otherwise.
    const rootR = await this.shell('adb', ['-s', avd.serial, 'root']);
    if (rootR.exitCode !== 0) {
      return false;
    }
    // adb root restarts adbd; wait for it to be ready again before
    // issuing the next command. wait-for-device blocks until the daemon
    // is back up; bounded by a short timeout via wait-for-online subset.
    await this.shell('adb', ['-s', avd.serial, 'wait-for-device']);
    // Format the host's local time as `MMDDhhmmYYYY.ss` — the `date` shell
    // built-in's accepted form on bionic. Use `date -u` would set UTC; we
    // use local time so the on-device timezone display matches the host.
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const stamp =
      pad(now.getMonth() + 1) +
      pad(now.getDate()) +
      pad(now.getHours()) +
      pad(now.getMinutes()) +
      now.getFullYear() +
      '.' +
      pad(now.getSeconds());
    const setR = await this.shell('adb', ['-s', avd.serial, 'shell', `date ${stamp}`]);
    return setR.exitCode === 0;
  }

  private parseHierarchy(xml: string): UiDumpResult['elements'] {
    // Shared with the remote backends, which parse a dump read off a device
    // they cannot reach directly (remote-io.ts).
    return parseUiHierarchy(xml);
  }
}

/**
 * Did `adb emu avd snapshot save` actually save? `adb emu` exits 0 either way;
 * the emulator console answers `OK` or `KO: <reason>` (same convention as
 * `geo fix`). A `-read-only` instance — every heal-funnel boot — replies
 * `KO: Snapshot save is disabled because "-read-only" was specified`, which the
 * old `/error/i` test read as success (ace#2545).
 */
export function snapshotSaveSucceeded(exitCode: number | null, output: string): boolean {
  if (exitCode !== 0) return false;
  if (/^\s*KO\b/m.test(output)) return false;
  return !/error/i.test(output);
}
