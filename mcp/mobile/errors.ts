export class MobileError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly remediation?: string,
    public readonly diagnostics?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'MobileError';
  }
}

/**
 * A shell invocation exhausted its wall-clock budget and was SIGKILLed
 * (dimagi-internal/ace#1164). Typed — rather than the old bare
 * `Error("shell timeout: …")` string — because `isTransientNetworkError`'s
 * bare-substring `timeout` match classified that string as a transport
 * blip, and the driver-heal envelope then cold-booted and silently
 * replayed an hour-long journey on a wedge that had already burned its
 * full 10-minute ceiling. A wall-clock stall is a real result, not a
 * transport crash; downstream classifiers key on `code` to keep it out
 * of every transient-retry path.
 */
export class ShellTimeoutError extends MobileError {
  constructor(cmd: string, args: string[], timeoutMs: number) {
    super(
      'SHELL_TIMEOUT',
      `shell timeout: \`${cmd} ${args.join(' ')}\` produced no exit within ${timeoutMs}ms and was killed`,
      'The subprocess wedged. Inspect what it was doing (for maestro: ~/.maestro/tests/<latest>/maestro.log) before retrying.',
      { cmd, args, timeoutMs },
    );
  }
}

export class AvdBootError extends MobileError {
  constructor(avdName: string, reason: string, diagnostics?: Record<string, unknown>) {
    super(
      'AVD_BOOT_FAILED',
      `AVD ${avdName} failed to boot: ${reason}`,
      'Run /ace:mobile-bootstrap to verify AVD setup.',
      diagnostics,
    );
  }
}

/**
 * Thrown BEFORE spawning when a LIVE emulator already holds the target AVD
 * (dimagi-internal/ace#1047).
 *
 * Port allocation is per-session but the AVD NAME is not, so a second local
 * session targets the same AVD and loses the race. Without this the failure
 * surfaced 60 seconds later as `phase=adb-register / last_adb_state=absent`,
 * which reads as a boot timeout or a driver fault — the emulator never
 * booted at all.
 */
export class AvdContendedError extends MobileError {
  constructor(avdName: string, detail: string, diagnostics?: Record<string, unknown>) {
    super(
      'AVD_CONTENDED',
      `AVD ${avdName} is already in use: ${detail}`,
      'Boot a different AVD (or stop the holding emulator). Two emulators on one AVD do not ' +
        'queue — the second never registers with adb.',
      diagnostics,
    );
  }
}

/**
 * Thrown BEFORE spawning an emulator when the target AVD directory carries no
 * disk images (dimagi-internal/ace#1357).
 *
 * A de-provisioned AVD used to surface 60 seconds later as an opaque
 * `dadb` broken pipe or `Connection refused` out of `register_test_user part
 * B`, naming neither the emulator, the AVD, nor `/ace:mobile-bootstrap` —
 * and the probe disclaimer attached to it routed the operator to "fix the
 * probe path first", which is the wrong lead. The real cause was in the MCP's
 * own boot log the whole time: `Could not open '…/cache.img'`.
 */
export class AvdNotProvisionedError extends MobileError {
  constructor(avdName: string, detail: string, diagnostics?: Record<string, unknown>) {
    super(
      'AVD_NOT_PROVISIONED',
      `AVD ${avdName} is not provisioned: ${detail}`,
      'Re-provision the AVD with /ace:mobile-bootstrap. Do NOT reinstall the app or re-register ' +
        'the test user — those are where the downstream dadb error misleadingly points.',
      diagnostics,
    );
  }
}

/**
 * Thrown by `AvdBackend.ensureAvdRunning` when the cold-boot's post-spawn
 * wait stalls in a specific phase (adb-register → boot-completed →
 * storage-mount). Carries structured diagnostics so the orchestrator's
 * halt classifier and on-call humans don't have to grep at a bare string.
 *
 * The boot-wait short-circuit (returning the first `offline` reading as
 * fatal) was the failure mode on malaria-itn-fgd/20260515-1645 Phase 6
 * attempt 7 against v0.13.270's brand-new cold-boot path. The class-level
 * preventer: every wait phase has its own typed budget and surfaces which
 * phase ran out.
 */
export class AvdBootTimeoutError extends MobileError {
  constructor(
    avdName: string,
    serial: string | null,
    phase: 'adb-register' | 'boot-completed' | 'storage-mount',
    elapsedMs: number,
    budgetMs: number,
    lastAdbState: string | null,
    lastBootCompleted: string,
  ) {
    super(
      'AVD_BOOT_TIMEOUT',
      `AVD ${avdName}${serial ? ` (${serial})` : ''} stalled in phase=${phase} ` +
        `(elapsed_ms=${elapsedMs} budget_ms=${budgetMs} ` +
        `last_adb_state=${lastAdbState ?? 'absent'} last_boot_completed='${lastBootCompleted}')`,
      'Run /ace:mobile-bootstrap to verify AVD setup. ' +
        'If the phase is adb-register, the emulator process likely died on startup — ' +
        'check that no other emulator is on the same console port and that the AVD config is valid. ' +
        'If the phase is boot-completed, the AVD is starting but slow — bump AVD_BOOT_TIMEOUT_MS or check disk I/O. ' +
        'If the phase is storage-mount, userdata.img is corrupt — delete and re-create the AVD.',
      { phase, elapsed_ms: elapsedMs, budget_ms: budgetMs, last_adb_state: lastAdbState, last_boot_completed: lastBootCompleted },
    );
  }
}

export class RecipeValidationError extends MobileError {
  constructor(recipePath: string, reason: string) {
    super('RECIPE_INVALID', `Invalid Maestro recipe at ${recipePath}: ${reason}`);
  }
}

/**
 * Thrown by `MobileClient.runRecipe`'s pre-flight gate when a recipe's
 * stamped `selector_map_sha` doesn't match the currently-active
 * selector map. Closes the stale-Drive-artifact class from
 * `docs/learnings/2026-05-14-phase6-validation-arc.md` (class-level
 * finding #1): when a code change renames a logical selector, every
 * previously-generated journey recipe on Drive becomes silently stale.
 * The pre-flight refuses to run so the operator regenerates instead
 * of burning AVD wall-clock.
 */
export class StaleRecipeError extends MobileError {
  constructor(recipePath: string, reason: string, diagnostics?: Record<string, unknown>) {
    super(
      'RECIPE_STALE',
      `Recipe ${recipePath} is stale relative to the current selector map: ${reason}`,
      'Re-run /ace:step app-test-cases to regenerate the journey recipes against the current selector map.',
      diagnostics,
    );
  }
}

/**
 * Thrown by `MobileClient.registerTestUser` when the Part A failure
 * matches the canonical pre-invite gating signature (Continue-tap
 * succeeded → CommCare app fell out of foreground → registration
 * never completed). The fix is to ensure the phone has an active
 * invite to a Connect opportunity before retrying.
 *
 * Detection signature lives in `lib/no-invite-detector.ts`. Background:
 * `playbook/integrations/mobile-integration.md § Pre-invite gating`.
 * Inside `/ace:run`, Phase 4's `connect-opp-setup` step 8 satisfies
 * this precondition automatically, so this error mainly surfaces from
 * one-off `/ace:step` invocations against a fresh test phone.
 */
export class NoInviteSuspectedError extends MobileError {
  constructor(phone: string, stderrExcerpt: string) {
    super(
      'NO_INVITE_SUSPECTED',
      `registerTestUser for ${phone} matched the pre-invite gating failure signature: ` +
        `Continue-tap succeeded but CommCare fell out of foreground. ` +
        `Excerpt: ${stderrExcerpt.slice(0, 240)}`,
      `Invite ${phone} to an active Connect opportunity via ` +
        `connect_send_flw_invite({ opportunity_id, phone_numbers: ['${phone}'] }), ` +
        `or run /ace:run end-to-end so Phase 4's connect-opp-setup invites it for you.`,
    );
  }
}

/**
 * Recognises the transient boot→driver-install→recipe handoff race where a
 * freshly cold-booted emulator's Maestro gRPC channel passes the readiness
 * probe but then drops on the VERY FIRST `deviceInfo` call of the next recipe
 * (the registration walk). Canonical signatures, observed on
 * malaria-rdt/20260531-0739 Phase 6 (jjackson/ace#589):
 *
 *   io.grpc.StatusRuntimeException: UNAVAILABLE
 *   Caused by: dadb.AdbStreamClosed: ADB stream is closed for localId: ...
 *   [ERROR] Not able to reach the gRPC server while processing deviceInfo command
 *
 * The only recovery is to re-run the idempotent cold-boot funnel
 * (`MobileClient.ensureAvdRunning`), which is now done automatically rather
 * than surfaced as a typed throw the agent has to manually re-dispatch.
 * Matched on message/stack text so it fires regardless of which error class
 * wraps the underlying Maestro failure (it surfaces as a bare `Error` from
 * `registerTestUser`'s `part A failed:` path).
 */
const TRANSIENT_BOOT_RACE_PATTERNS: RegExp[] = [
  /AdbStreamClosed/i,
  /ADB stream is closed/i,
  /StatusRuntimeException:\s*UNAVAILABLE/i,
  /Not able to reach the gRPC server/i,
];

export function isTransientBootRaceError(err: unknown): boolean {
  if (err == null) return false;
  const parts: string[] = [];
  if (err instanceof Error) {
    parts.push(err.message);
    if (err.stack) parts.push(err.stack);
  } else {
    parts.push(String(err));
  }
  const haystack = parts.join('\n');
  return TRANSIENT_BOOT_RACE_PATTERNS.some((re) => re.test(haystack));
}

export class AdbError extends MobileError {
  constructor(public readonly subcommand: string, public readonly exitCode: number, stderr: string) {
    super('ADB_ERROR', `adb ${subcommand} failed (exit ${exitCode}): ${stderr.slice(0, 200)}`);
  }
}

export class MaestroError extends MobileError {
  constructor(public readonly recipePath: string, public readonly exitCode: number, stderr: string) {
    super('MAESTRO_ERROR', `maestro test ${recipePath} failed (exit ${exitCode}): ${stderr.slice(0, 200)}`);
  }
}

// Surfaced when the AVD is booted and `adb` reports `device`, but the Maestro
// driver app (`dev.mobile.maestro`) on the AVD is not responding on its gRPC
// channel — the canonical symptom is `maestro hierarchy` (or the first
// `deviceInfo` call of `maestro test`) returning `UNAVAILABLE` and timing
// out. Distinct from AvdBootError (the AVD itself wouldn't boot) and
// MaestroError (a specific recipe failed). The healer in
// `MobileClient.ensureAvdRunning` tries `am force-stop` and then
// uninstall-and-reinstall before throwing this; by the time it surfaces, the
// AVD needs operator attention (or `/ace:mobile-bootstrap`) before Phase 6
// `app-screenshot-capture` can capture anything.
export class MaestroDriverError extends MobileError {
  constructor(serial: string, attempts: string[]) {
    super(
      'MAESTRO_DRIVER_UNAVAILABLE',
      `Maestro driver on AVD ${serial} is unhealthy after recovery: ${attempts.join('; ')}`,
      'Run /ace:mobile-bootstrap to re-baseline the AVD + Maestro driver, then retry. If the failure persists, capture `adb -s <serial> logcat | grep maestro` for upstream debugging.',
    );
  }
}

// Surfaced when the AVD is booted and Maestro driver is healthy, but the
// per-user device state is wiped: either CommCare has no `ApplicationDocument`
// configured (CommCareSetupActivity foregrounded; "Enter Code" / barcode
// screen) or PersonalID has lost server configuration ("Logged out of
// PersonalID" drawer banner with a "Reconfigure" CTA). The healer in
// `MobileClient.ensureAvdRunning` tries `loadSnapshot('registered-test-user')`
// before throwing; by the time this surfaces, the snapshot is missing or
// stale and the operator needs `/ace:mobile-bootstrap` (which can also do
// the server-side `${ACE_E2E_PHONE}` invite check the auto-heal cannot).
//
// Class history: misdiagnosed as "Connect APK not installed" on turmeric
// run 20260513-0616 — the subagent saw `org.commcare.dalvik` absent of a
// sibling `connect`-named package and inverted-concluded. The state
// classifier (`classifyDeviceUserState`) was added to make this class
// structurally impossible to mislabel.
export class DeviceUserStateError extends MobileError {
  constructor(stateClass: string, attempts: string[], remediation?: string) {
    super(
      'DEVICE_USER_STATE_WIPED',
      `AVD per-user state is unhealthy (${stateClass}) after recovery: ${attempts.join('; ')}`,
      remediation ??
        'The heal (cold boot + test-user registration) ran and the device still did not verify. Run ' +
          '/ace:mobile-bootstrap to re-register the ACE test user and check the server-side invite; the ' +
          'attempts above name which step and screen it stopped on.',
    );
  }
}

/**
 * A lease registration (`ace-mobile register-test-user`) that failed part-way
 * (`LEASE_CLI_REGISTER_PART_A_FAILED` / `_PART_B_FAILED`) leaves its machine
 * in a state the same recipes cannot recover from. Observed
 * smallholder-seasonal/20261029-1243: an interrupted part B left the device on
 * an Android PIN lock screen, and part A then failed on every retry (ace#3344).
 */
export function isLeaseRegistrationPartFailure(e: unknown): e is MobileError {
  return e instanceof MobileError && /^LEASE_CLI_REGISTER_PART_[A-Z]+_FAILED$/.test(e.code);
}

/**
 * Thrown by `MobileClient.ensureAvdRunning` (lease backend) when registration
 * failed part-way on every fresh machine it was allowed to try. Each of those
 * machines was released, so none is left for the next call to reuse (ace#3344).
 */
/**
 * The one shape every bounded fresh-lease retry gives up with: how many
 * leases it tried, which, and the last failure (its code and diagnostics
 * carried through). Every lease named was released before this is thrown.
 */
export class LeaseRetryExhaustedError extends MobileError {
  constructor(code: string, what: string, attempts: number, leaseIds: string[], last: MobileError, remediation: string) {
    super(
      code,
      `${what} on ${attempts} fresh leased machine(s) (${leaseIds.join(', ')}); last: ${last.code}: ${last.message}`,
      remediation,
      { ...(last.diagnostics ?? {}), attempts, lease_ids: leaseIds, last_code: last.code },
    );
  }
}

export class LeaseRegistrationExhaustedError extends LeaseRetryExhaustedError {
  constructor(attempts: number, leaseIds: string[], last: MobileError) {
    super(
      'LEASE_REGISTRATION_EXHAUSTED',
      'test-user registration failed',
      attempts,
      leaseIds,
      last,
      'Every machine tried was released. The same failure on fresh machines is not machine state: read the ' +
        'registration artifacts (register-parts.json, maestro logs) and the selector map for ' +
        "ACE_CONNECT_APK_VERSION, and check the test user's server-side invite.",
    );
  }
}

/**
 * canopy-web ends a lease `failed` with "instance <id> is gone before it was
 * ready" when its DescribeInstances no longer finds the machine (or finds it
 * shutting-down/terminated) before ready.json exists. That is the LAUNCH side
 * (capacity, quota, or DescribeInstances' eventual consistency right after
 * RunInstances), not the image: on 2026-10-29 12 of 15 leases ended this way
 * ~1.8 s after creation while the rest booted healthy on the same AMI (ace#3343;
 * root cause tracked in dimagi-internal/canopy-web#3065).
 */
export const INSTANCE_GONE_BEFORE_READY = /^instance \S+ is (?:gone|shutting-down|terminated) before it was ready$/;

export function isInstanceGoneBeforeReady(e: unknown): e is MobileError {
  return e instanceof MobileError && e.code === 'LEASE_READINESS_INSTANCE_GONE';
}

/** Thrown by `LeaseBackend` when every fresh lease it may try ended gone before ready (ace#3343). */
export class LeaseLaunchExhaustedError extends LeaseRetryExhaustedError {
  constructor(attempts: number, leaseIds: string[], last: MobileError) {
    super(
      'LEASE_LAUNCH_EXHAUSTED',
      'the instance was gone before it was ready',
      attempts,
      leaseIds,
      last,
      'Every lease tried was released. This is the launch side, not the image (a machine that launches boots ' +
        'on the same AMI): canopy-web\'s capability broker lost the instance right after RunInstances. Check the ' +
        'leases in canopy-web (list_capability_leases) and EC2 capacity/quota for the launch template, retry later, ' +
        'or use the local AVD (/ace:mobile-backend local).',
    );
  }
}
