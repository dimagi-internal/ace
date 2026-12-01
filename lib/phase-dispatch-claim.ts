/**
 * Phase dispatch claim — one live dispatch per (run, phase).
 *
 * ## The defect (ace#3352, observed on connect-fi/20261030-0315)
 *
 * Two dispatches of Phase 6 (`qa-and-training`) ran against the same run at
 * the same time. Every Phase 6 producer writes a FIXED artifact name into
 * `6-qa-and-training/` with find-or-update semantics, so each dispatch
 * silently overwrote the other: a 5.8 MB illustrated `training-flw-guide.md`
 * replaced by a plain one (the write reported
 * `displaced.ageSeconds = 1303` — the other dispatch's file, 22 minutes old),
 * the deck spec, the screenshot manifest and the preview indexes likewise, and
 * the `phases.qa-and-training` block interleaved the two dispatches' steps.
 * Evals written for one version then described the other. Nothing failed.
 *
 * ## The rail
 *
 * A dispatch CLAIMS the phase before it writes anything, at
 * `phases.<phase>.dispatch: {id, started_at, session, heartbeat_at}` in
 * `run_state.yaml`, and reads the claim back. A second dispatch that finds a
 * LIVE claim held by someone else refuses with `DISPATCH_CLAIM_HELD`, naming
 * the holder. The holder refreshes `heartbeat_at` at each step boundary and
 * writes `finished_at` + `outcome` on every exit (write-back or halt).
 *
 * This module is the DECISION only — pure, no I/O. The reads and writes are
 * the caller's (`scripts/phase-dispatch-claim.ts` is the CLI the phase agent
 * runs over a local copy of `run_state.yaml`; the write is `update_yaml_file`
 * with `ifMatchRevisionId`).
 *
 * ## Decision table (`planDispatchClaim`)
 *
 *   | existing claim                                   | action     |
 *   |--------------------------------------------------|------------|
 *   | none / unreadable                                | `claim`    |
 *   | finished (`finished_at` set)                     | `claim`    |
 *   | mine (same id)                                   | `proceed`  |
 *   | someone else's, named in `supersedes`            | `takeover` |
 *   | someone else's, last sign of life > stale window | `takeover` |
 *   | someone else's, fresh                            | `refuse`   |
 *
 * `supersedes` exists because the staleness window is the wrong tool for the
 * common recovery: the orchestrator re-dispatching a phase whose previous
 * `Agent(...)` call has already RETURNED. The dispatcher knows that dispatch is
 * dead; waiting out a window to learn it again would block every legitimate
 * retry. A re-dispatch names the dispatch it replaces, and only that one.
 *
 * ## The staleness window — 3 hours since the last sign of life
 *
 * "Sign of life" is the later of `started_at` and `heartbeat_at`. The holder
 * refreshes `heartbeat_at` at every step boundary, so the window has to cover
 * the longest single step, not the whole phase. The longest measured Phase 6
 * step is the Step 1 device walk: `skills/app-screenshot-capture/SKILL.md`
 * records one walk burning "~80 min of wall-clock burn" over 8 attempts. Three
 * hours is a bit over twice that. In the incident the second dispatch arrived
 * ~22 minutes into the first — an order of magnitude inside the window. Being
 * wrong in the short direction is the expensive one: a window shorter than a
 * real step lets a second dispatch take over a LIVE one, which is exactly the
 * overwrite this exists to stop; too long only delays recovery from a dispatch
 * that died silently AND was not re-dispatched with `supersedes`.
 *
 * ## Residual — read-then-write on Drive is not atomic
 *
 * Drive's `files.update` has no compare-and-swap. The claim write therefore
 * passes `update_yaml_file`'s `ifMatchRevisionId` (the revision the caller
 * read before deciding): the server re-reads the file, refuses with
 * `revision_conflict` if the revision moved, and only then writes. That moves
 * the race window from one MODEL turn (read → decide → write, tens of seconds)
 * to one DRIVE round-trip inside the server (its read → its write, well under a
 * second). Two dispatches whose server-side reads both land in that sub-second
 * gap both write; the later write wins. The read-back then catches the earlier
 * writer in the usual case (it reads the other id → `DISPATCH_CLAIM_LOST`). If
 * the later write lands after the earlier writer's read-back, both proceed —
 * until the earlier writer's next heartbeat, which re-verifies and stops it.
 * So the remaining exposure is: two dispatches started within the same
 * sub-second, and the work one of them does before its first step boundary.
 */

export interface DispatchClaim {
  id: string;
  started_at: string;
  session?: string;
  heartbeat_at?: string;
  finished_at?: string;
  outcome?: string;
  /** Set when this claim displaced a live-looking or superseded one. */
  took_over?: { id: string; reason: 'superseded' | 'stale'; last_seen_at?: string };
}

/** Three hours: a bit over twice the longest measured Phase 6 step (see header). */
export const DISPATCH_CLAIM_STALE_AFTER_MS = 3 * 60 * 60 * 1000;

export type DispatchClaimAction = 'claim' | 'proceed' | 'takeover' | 'refuse';

export interface DispatchClaimPlan {
  action: DispatchClaimAction;
  /** The claim to write (absent on `refuse`). */
  claim?: DispatchClaim;
  /** The existing claim that decided a `refuse` or `takeover`. */
  holder?: DispatchClaim;
  /** One line for the phase summary / the operator. */
  note: string;
  /** Typed error text on `refuse`. */
  error?: string;
}

function isObject(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function toMs(v: unknown): number | undefined {
  if (typeof v !== 'string' && !(v instanceof Date)) return undefined;
  const t = new Date(v as string).getTime();
  return Number.isFinite(t) ? t : undefined;
}

/**
 * Read `phases.<phase>.dispatch` out of a parsed run_state document. A claim
 * without a string `id` is unreadable and returned as `undefined` — the caller
 * cannot name, wait for or supersede a holder it cannot identify.
 */
export function readDispatchClaim(runState: unknown, phase: string): DispatchClaim | undefined {
  if (!isObject(runState) || !isObject(runState.phases)) return undefined;
  const block = runState.phases[phase];
  if (!isObject(block) || !isObject(block.dispatch)) return undefined;
  const d = block.dispatch;
  if (typeof d.id !== 'string' || d.id.length === 0) return undefined;
  const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : typeof v === 'string' ? v : undefined);
  const claim: DispatchClaim = { id: d.id, started_at: iso(d.started_at) ?? '' };
  if (typeof d.session === 'string') claim.session = d.session;
  if (iso(d.heartbeat_at)) claim.heartbeat_at = iso(d.heartbeat_at);
  if (iso(d.finished_at)) claim.finished_at = iso(d.finished_at);
  if (typeof d.outcome === 'string') claim.outcome = d.outcome;
  return claim;
}

/** The later of started_at and heartbeat_at, or undefined if neither parses. */
export function lastSignOfLife(claim: DispatchClaim): number | undefined {
  const s = toMs(claim.started_at);
  const h = toMs(claim.heartbeat_at);
  if (s === undefined) return h;
  if (h === undefined) return s;
  return Math.max(s, h);
}

export function planDispatchClaim(args: {
  existing: DispatchClaim | undefined;
  me: { id: string; session?: string };
  now: Date;
  phase: string;
  /** The id of a dispatch the caller KNOWS has returned (orchestrator re-dispatch). */
  supersedes?: string;
  staleAfterMs?: number;
}): DispatchClaimPlan {
  const { existing, me, now, phase, supersedes } = args;
  const staleAfterMs = args.staleAfterMs ?? DISPATCH_CLAIM_STALE_AFTER_MS;
  const nowIso = now.toISOString();
  const fresh = (): DispatchClaim => {
    const c: DispatchClaim = { id: me.id, started_at: nowIso, heartbeat_at: nowIso };
    if (me.session) c.session = me.session;
    return c;
  };

  if (!existing) {
    return { action: 'claim', claim: fresh(), note: `claimed phases.${phase} as dispatch ${me.id} (no prior claim)` };
  }
  if (existing.id === me.id) {
    if (existing.finished_at) {
      // Our own claim, already released: re-entering under the same id is a
      // resume. Re-open it rather than silently proceeding on a finished claim.
      return { action: 'claim', claim: fresh(), note: `re-opened own finished claim ${me.id}` };
    }
    return { action: 'proceed', claim: existing, note: `claim ${me.id} already held by this dispatch` };
  }
  if (existing.finished_at) {
    return {
      action: 'claim',
      claim: fresh(),
      note: `claimed phases.${phase} as dispatch ${me.id} (previous dispatch ${existing.id} finished ${existing.finished_at}${existing.outcome ? `, ${existing.outcome}` : ''})`,
    };
  }
  const seen = lastSignOfLife(existing);
  const seenIso = seen === undefined ? undefined : new Date(seen).toISOString();
  if (supersedes && supersedes === existing.id) {
    const claim = { ...fresh(), took_over: { id: existing.id, reason: 'superseded' as const, ...(seenIso ? { last_seen_at: seenIso } : {}) } };
    return {
      action: 'takeover',
      claim,
      holder: existing,
      note: `took over phases.${phase} from dispatch ${existing.id}, which the dispatcher reports as returned (supersedes)`,
    };
  }
  // A claim with no parseable time cannot be aged; treat it as stale rather
  // than as an eternal lock nobody can clear without editing Drive by hand.
  const ageMs = seen === undefined ? Number.POSITIVE_INFINITY : now.getTime() - seen;
  if (ageMs > staleAfterMs) {
    const claim = { ...fresh(), took_over: { id: existing.id, reason: 'stale' as const, ...(seenIso ? { last_seen_at: seenIso } : {}) } };
    const age = Number.isFinite(ageMs) ? `${Math.round(ageMs / 60000)} min` : 'an unreadable time';
    return {
      action: 'takeover',
      claim,
      holder: existing,
      note: `took over STALE claim ${existing.id} on phases.${phase} (last sign of life ${age} ago, window ${Math.round(staleAfterMs / 60000)} min) — record this in the phase summary`,
    };
  }
  const ageMin = Math.round(ageMs / 60000);
  const error =
    `DISPATCH_CLAIM_HELD: phases.${phase} is held by another live dispatch ${existing.id}` +
    `${existing.session ? ` (session ${existing.session})` : ''}, started ${existing.started_at || 'unknown'}, ` +
    `last sign of life ${ageMin} min ago (stale after ${Math.round(staleAfterMs / 60000)} min). ` +
    `Two dispatches of one phase overwrite each other's Drive artifacts (ace#3352). Nothing was written. ` +
    `Wait for it to finish, or — only if you KNOW that dispatch has returned — re-dispatch with supersedes: ${existing.id}.`;
  return { action: 'refuse', holder: existing, note: error, error };
}

/**
 * Read-back / pre-write check: does `me` still hold the claim? Used after the
 * claim write, before every heartbeat, and before the final write-back.
 */
export function verifyDispatchClaim(args: {
  readBack: DispatchClaim | undefined;
  myId: string;
  phase: string;
}): { held: boolean; holder?: DispatchClaim; error?: string } {
  const { readBack, myId, phase } = args;
  if (readBack && readBack.id === myId && !readBack.finished_at) return { held: true, holder: readBack };
  const who = readBack
    ? `dispatch ${readBack.id}${readBack.session ? ` (session ${readBack.session})` : ''}${readBack.finished_at ? `, finished ${readBack.finished_at}` : ''}`
    : 'no readable claim';
  return {
    held: false,
    holder: readBack,
    error:
      `DISPATCH_CLAIM_LOST: phases.${phase}.dispatch now names ${who}, not this dispatch (${myId}). ` +
      `Another dispatch of this phase is writing the same artifacts (ace#3352). Stop: do not write any further ` +
      `artifact or the phase block, and report the holder.`,
  };
}

/** The `phases.<phase>.dispatch` patch for a heartbeat (caller verifies first). */
export function heartbeatPatch(phase: string, now: Date): Record<string, unknown> {
  return { phases: { [phase]: { dispatch: { heartbeat_at: now.toISOString() } } } };
}

/** The `phases.<phase>.dispatch` patch that releases the claim on any exit. */
export function releasePatch(phase: string, now: Date, outcome: string): Record<string, unknown> {
  const t = now.toISOString();
  return { phases: { [phase]: { dispatch: { heartbeat_at: t, finished_at: t, outcome } } } };
}

/** The patch that writes a planned claim (claim/takeover), with the phase marked in progress. */
export function claimPatch(phase: string, claim: DispatchClaim): Record<string, unknown> {
  // `status: in_progress` rides along so a claim never leaves a phase block
  // that `validateRunState` would call malformed (status is required).
  // `finished_at`/`outcome` are explicitly nulled: `deep` merge would
  // otherwise keep a previous dispatch's release fields under the new id.
  return {
    phases: {
      [phase]: {
        status: 'in_progress',
        dispatch: { ...claim, finished_at: null, outcome: null, ...(claim.took_over ? {} : { took_over: null }) },
      },
    },
  };
}

export type DispatchClaimCommand = 'plan' | 'verify' | 'heartbeat' | 'release';

export interface DispatchClaimCommandResult {
  /** 0 = go ahead (write `patch` if present); 3 = refused / lost (typed `error`). */
  exitCode: 0 | 3;
  action: DispatchClaimAction | 'held' | 'lost' | 'heartbeat' | 'release';
  dispatch_id: string;
  note: string;
  error?: string;
  /** The update_yaml_file patch to write (merge: deep + ifMatchRevisionId), if any. */
  patch?: Record<string, unknown>;
}

/**
 * The whole CLI decision over one parsed run_state document, so the script
 * (`scripts/phase-dispatch-claim.ts`) is only argv + file I/O.
 *
 * - `plan`      → claim / proceed / takeover (exit 0, patch unless proceed) or refuse (exit 3)
 * - `verify`    → held (exit 0) or lost (exit 3) — run on the read-back
 * - `heartbeat` → verify, then the heartbeat patch
 * - `release`   → verify, then the release patch (`outcome` required)
 */
export function dispatchClaimCommand(args: {
  command: DispatchClaimCommand;
  runState: unknown;
  phase: string;
  id: string;
  session?: string;
  supersedes?: string;
  outcome?: string;
  now: Date;
  staleAfterMs?: number;
}): DispatchClaimCommandResult {
  const { command, runState, phase, id, now } = args;
  const existing = readDispatchClaim(runState, phase);
  if (command === 'plan') {
    const plan = planDispatchClaim({
      existing,
      me: { id, session: args.session },
      now,
      phase,
      supersedes: args.supersedes,
      staleAfterMs: args.staleAfterMs,
    });
    if (plan.action === 'refuse') {
      return { exitCode: 3, action: 'refuse', dispatch_id: id, note: plan.note, error: plan.error };
    }
    return {
      exitCode: 0,
      action: plan.action,
      dispatch_id: id,
      note: plan.note,
      ...(plan.action === 'proceed' ? {} : { patch: claimPatch(phase, plan.claim!) }),
    };
  }
  const v = verifyDispatchClaim({ readBack: existing, myId: id, phase });
  if (!v.held) return { exitCode: 3, action: 'lost', dispatch_id: id, note: v.error!, error: v.error };
  if (command === 'verify') return { exitCode: 0, action: 'held', dispatch_id: id, note: `claim ${id} held` };
  if (command === 'heartbeat') {
    return { exitCode: 0, action: 'heartbeat', dispatch_id: id, note: `heartbeat ${id}`, patch: heartbeatPatch(phase, now) };
  }
  if (!args.outcome) throw new Error('release needs --outcome (e.g. done, partial, blocked, halted)');
  return {
    exitCode: 0,
    action: 'release',
    dispatch_id: id,
    note: `released claim ${id} (${args.outcome})`,
    patch: releasePatch(phase, now, args.outcome),
  };
}
