import { describe, it, expect } from 'vitest';
import YAML from 'yaml';
import {
  DISPATCH_CLAIM_STALE_AFTER_MS,
  dispatchClaimCommand,
  planDispatchClaim,
  readDispatchClaim,
  verifyDispatchClaim,
  type DispatchClaim,
} from '../../lib/phase-dispatch-claim';
import { classifyPhaseWriteBack, validateRunState } from '../../lib/run-state-validator';

/**
 * One live dispatch per (run, phase) — ace#3352, observed on
 * connect-fi/20261030-0315: two concurrent Phase 6 dispatches overwrote each
 * other's `6-qa-and-training/` artifacts (training-flw-guide.md displaced with
 * ageSeconds=1303) and interleaved the phase block. Every case below feeds the
 * planner an input it would get wrong if the rule regressed.
 */

const PHASE = 'qa-and-training';
const NOW = new Date('2026-10-30T04:00:00Z');
const minutesAgo = (m: number) => new Date(NOW.getTime() - m * 60_000).toISOString();

const other = (over: Partial<DispatchClaim> = {}): DispatchClaim => ({
  id: 'qa-and-training-20261030T033800Z-aaaaaa',
  started_at: minutesAgo(22),
  heartbeat_at: minutesAgo(22),
  session: 'sess-A',
  ...over,
});

describe('planDispatchClaim — the four cases the issue names', () => {
  it('no claim → claim, stamped with id, session and times', () => {
    const p = planDispatchClaim({ existing: undefined, me: { id: 'me', session: 'sess-B' }, now: NOW, phase: PHASE });
    expect(p.action).toBe('claim');
    expect(p.claim).toEqual({ id: 'me', session: 'sess-B', started_at: NOW.toISOString(), heartbeat_at: NOW.toISOString() });
  });

  it('own claim → proceed, no rewrite', () => {
    const mine = other({ id: 'me' });
    const p = planDispatchClaim({ existing: mine, me: { id: 'me' }, now: NOW, phase: PHASE });
    expect(p.action).toBe('proceed');
    expect(p.claim).toBe(mine);
  });

  it('another dispatch, fresh → REFUSE with a typed error naming it (the incident: second dispatch 22 min in)', () => {
    const p = planDispatchClaim({ existing: other(), me: { id: 'me' }, now: NOW, phase: PHASE });
    expect(p.action).toBe('refuse');
    expect(p.claim).toBeUndefined();
    expect(p.error).toMatch(/^DISPATCH_CLAIM_HELD: phases\.qa-and-training/);
    expect(p.error).toContain('qa-and-training-20261030T033800Z-aaaaaa');
    expect(p.error).toContain('session sess-A');
    expect(p.error).toContain('22 min ago');
  });

  it('another dispatch, stale → takeover, and the takeover is recorded on the new claim', () => {
    const staleMin = DISPATCH_CLAIM_STALE_AFTER_MS / 60_000 + 1;
    const p = planDispatchClaim({
      existing: other({ started_at: minutesAgo(staleMin + 60), heartbeat_at: minutesAgo(staleMin) }),
      me: { id: 'me' },
      now: NOW,
      phase: PHASE,
    });
    expect(p.action).toBe('takeover');
    expect(p.claim?.took_over).toEqual({ id: other().id, reason: 'stale', last_seen_at: minutesAgo(staleMin) });
    expect(p.note).toMatch(/STALE/);
  });
});

describe('planDispatchClaim — edges that decide whether the rail holds', () => {
  it('heartbeat, not started_at, is the sign of life: an old start with a recent heartbeat is LIVE', () => {
    const p = planDispatchClaim({
      existing: other({ started_at: minutesAgo(600), heartbeat_at: minutesAgo(5) }),
      me: { id: 'me' },
      now: NOW,
      phase: PHASE,
    });
    expect(p.action).toBe('refuse');
  });

  it('just inside the window is still refused (a short window would hand a live phase away)', () => {
    const p = planDispatchClaim({
      existing: other({ started_at: minutesAgo(179), heartbeat_at: minutesAgo(179) }),
      me: { id: 'me' },
      now: NOW,
      phase: PHASE,
    });
    expect(p.action).toBe('refuse');
  });

  it('a finished claim is not live → claim', () => {
    const p = planDispatchClaim({ existing: other({ finished_at: minutesAgo(1), outcome: 'done' }), me: { id: 'me' }, now: NOW, phase: PHASE });
    expect(p.action).toBe('claim');
    expect(p.note).toContain('finished');
  });

  it('supersedes naming the holder → takeover even though it is fresh', () => {
    const p = planDispatchClaim({ existing: other(), me: { id: 'me' }, now: NOW, phase: PHASE, supersedes: other().id });
    expect(p.action).toBe('takeover');
    expect(p.claim?.took_over?.reason).toBe('superseded');
  });

  it('NEGATIVE — supersedes naming a DIFFERENT dispatch does not unlock a fresh holder', () => {
    const p = planDispatchClaim({ existing: other(), me: { id: 'me' }, now: NOW, phase: PHASE, supersedes: 'some-older-dispatch' });
    expect(p.action).toBe('refuse');
  });

  it('a claim with no parseable time cannot be aged → takeover, never an eternal lock', () => {
    const p = planDispatchClaim({ existing: { id: 'x', started_at: 'not a date' }, me: { id: 'me' }, now: NOW, phase: PHASE });
    expect(p.action).toBe('takeover');
  });

  it('own finished claim → re-opened as a fresh claim, not silently proceeded on', () => {
    const p = planDispatchClaim({ existing: other({ id: 'me', finished_at: minutesAgo(1) }), me: { id: 'me' }, now: NOW, phase: PHASE });
    expect(p.action).toBe('claim');
  });
});

describe('verifyDispatchClaim — the read-back', () => {
  it('own live claim → held', () => {
    expect(verifyDispatchClaim({ readBack: other({ id: 'me' }), myId: 'me', phase: PHASE }).held).toBe(true);
  });
  it('another id on read-back (lost the race) → DISPATCH_CLAIM_LOST naming the winner', () => {
    const v = verifyDispatchClaim({ readBack: other(), myId: 'me', phase: PHASE });
    expect(v.held).toBe(false);
    expect(v.error).toMatch(/^DISPATCH_CLAIM_LOST/);
    expect(v.error).toContain(other().id);
  });
  it('no claim on read-back → lost (the write did not land)', () => {
    expect(verifyDispatchClaim({ readBack: undefined, myId: 'me', phase: PHASE }).held).toBe(false);
  });
});

describe('the run_state contract accepts the claim', () => {
  it('a claim-only block (what a dispatch that dies right after claiming leaves) classifies in_progress, not malformed', () => {
    const r = dispatchClaimCommand({ command: 'plan', runState: {}, phase: PHASE, id: 'me', now: NOW });
    // Round-trip through YAML, as Drive does.
    const doc = YAML.parse(YAML.stringify(r.patch));
    expect(validateRunState(doc).valid).toBe(true);
    expect(classifyPhaseWriteBack(doc, PHASE)).toBe('in_progress');
  });

  it('a released claim beside a done write-back still classifies ok', () => {
    const doc = {
      phases: {
        [PHASE]: {
          status: 'done', verdict: 'proceed', completed_at: NOW.toISOString(), summary_artifact: 'f', steps: {},
          dispatch: { id: 'me', started_at: minutesAgo(90), heartbeat_at: NOW.toISOString(), finished_at: NOW.toISOString(), outcome: 'done' },
        },
      },
    };
    expect(classifyPhaseWriteBack(doc, PHASE)).toBe('ok');
  });
});

describe('dispatchClaimCommand over a real run_state document', () => {
  // Shape of the incident's interleaved block, trimmed: one dispatch's claim
  // already present beside the steps the agent writes.
  const doc = YAML.parse(`
opportunity: connect-fi
run_id: 20261030-0315
phases:
  connect-setup: { status: done }
  qa-and-training:
    status: in_progress
    started_at: ${minutesAgo(22)}
    dispatch:
      id: ${other().id}
      session: sess-A
      started_at: ${minutesAgo(22)}
      heartbeat_at: ${minutesAgo(3)}
    steps:
      training-flw-guide: { status: done }
`);

  it('readDispatchClaim parses YAML timestamps (Date objects) into ISO strings', () => {
    const c = readDispatchClaim(doc, PHASE)!;
    expect(c.id).toBe(other().id);
    expect(c.heartbeat_at).toBe(minutesAgo(3));
  });

  it('plan by a second dispatch → exit 3, no patch', () => {
    const r = dispatchClaimCommand({ command: 'plan', runState: doc, phase: PHASE, id: 'me', now: NOW });
    expect(r.exitCode).toBe(3);
    expect(r.patch).toBeUndefined();
    expect(r.error).toMatch(/DISPATCH_CLAIM_HELD/);
  });

  it('plan on a fresh run → claim patch marks the phase in_progress and nulls release fields', () => {
    const r = dispatchClaimCommand({ command: 'plan', runState: { phases: {} }, phase: PHASE, id: 'me', session: 's', now: NOW });
    expect(r.exitCode).toBe(0);
    expect(r.action).toBe('claim');
    expect(r.patch).toEqual({
      phases: {
        [PHASE]: {
          status: 'in_progress',
          dispatch: {
            id: 'me', session: 's', started_at: NOW.toISOString(), heartbeat_at: NOW.toISOString(),
            finished_at: null, outcome: null, took_over: null,
          },
        },
      },
    });
  });

  it('heartbeat and release refuse for a dispatch that does not hold the claim', () => {
    for (const command of ['heartbeat', 'release', 'verify'] as const) {
      const r = dispatchClaimCommand({ command, runState: doc, phase: PHASE, id: 'me', outcome: 'done', now: NOW });
      expect(r.exitCode).toBe(3);
      expect(r.patch).toBeUndefined();
    }
  });

  it('release by the holder writes finished_at + outcome', () => {
    const r = dispatchClaimCommand({ command: 'release', runState: doc, phase: PHASE, id: other().id, outcome: 'done', now: NOW });
    expect(r.exitCode).toBe(0);
    expect(r.patch).toEqual({ phases: { [PHASE]: { dispatch: { heartbeat_at: NOW.toISOString(), finished_at: NOW.toISOString(), outcome: 'done' } } } });
  });
});
