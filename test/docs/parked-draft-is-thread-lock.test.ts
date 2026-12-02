import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT as ROOT } from '../helpers/repo';

/**
 * A manual-mode turn parked a verified reply on thread 1a1691a41973d718. Two
 * sibling turns, finding nothing where they looked, each SENT the partner a
 * different reply within a minute (1a1ef9d57ca87e6e, 1a1ef9e1c4ed896b), one
 * repeating a diagnosis the parked session had already falsified. ace#3444.
 *
 * Pinned: a parked draft is the thread's lock. inbox-triage checks for one
 * before composing AND again before sending, and writes it to its durable home
 * at the moment it parks, under a header a sibling can date. The turn skill
 * carries the same rule. Process liveness (`live-turns.sh`) is not the lock —
 * that half is canopy's (dimagi-internal/canopy#1268).
 *
 * Why prose and not a bin/ace-email rail: the parked draft lives in a Drive
 * comms-log or on a canopy-web board card, both free-form; the shim has no
 * machine-readable marker it could read before exec'ing canopy.
 */

const flat = (rel: string) => readFileSync(join(ROOT, rel), 'utf8').replace(/\s+/g, ' ');

describe('a parked draft locks its thread against sibling turns (ace#3444)', () => {
  const triage = flat('skills/inbox-triage/SKILL.md');

  it('inbox-triage checks for a parked draft before composing', () => {
    const a = triage.slice(triage.indexOf('a. **Read**'), triage.indexOf('b. **Route the thread'));
    expect(a).toContain('look for a PARKED DRAFT on this thread, before you compose anything');
    expect(a).toContain("dated after the thread's newest inbound message");
    expect(a).toContain('do not redraft it and do not send anything of your own');
  });

  it('inbox-triage re-checks immediately before sending, in both modes', () => {
    const e = triage.slice(triage.indexOf('e. **Turn-mode step.**'), triage.indexOf('f. **Execute**'));
    expect(e).toContain('Pre-send parked-draft check, both modes');
    expect(e).toContain('immediately before `bin/ace-email`');
  });

  it('a parked draft is written when it is parked, under a datable header', () => {
    expect(triage).toContain('AT THE MOMENT YOU PARK IT, not at close-out');
    expect(triage).toContain('PARKED DRAFT — thread <threadId> — <ISO timestamp>');
  });

  it('the turn skill states the lock and points liveness at canopy', () => {
    const turn = flat('skills/turn/SKILL.md');
    expect(turn).toContain("A parked draft is the thread's lock, in both modes");
    expect(turn).toContain('dimagi-internal/canopy#1268');
  });
});
