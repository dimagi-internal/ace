import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Phase 6 takes a dispatch claim before it writes anything — ace#3352,
 * observed on connect-fi/20261030-0315, where two concurrent Phase 6
 * dispatches silently overwrote each other's `6-qa-and-training/` artifacts.
 *
 * The decision logic is unit-tested in `test/lib/phase-dispatch-claim.test.ts`;
 * this pins that the procedure docs actually RUN it, at the points that make
 * it a rail: first (before the pre-flight and the prewarm), with a revision
 * guard and a read-back, a heartbeat at step boundaries, a release on the
 * write-back and on halts, and `supersedes` on the orchestrator's re-dispatch.
 */

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
const AGENT = read('agents/qa-and-training.md');
const ORCH = read('agents/ace-orchestrator.md');
const STEP = read('commands/step.md');
const ATOMS = read('docs/atom-schemas.md');

describe('agents/qa-and-training.md runs the dispatch claim', () => {
  const claimAt = AGENT.indexOf('## Dispatch claim');

  it('has a Dispatch claim section placed BEFORE the pre-flight checklist and the Step 0 prewarm', () => {
    expect(claimAt).toBeGreaterThan(-1);
    expect(claimAt).toBeLessThan(AGENT.indexOf('## Pre-flight checklist'));
    expect(claimAt).toBeLessThan(AGENT.indexOf('**0a — prewarm.**'));
  });

  const section = AGENT.slice(claimAt, AGENT.indexOf('## Pre-flight checklist'));

  it('plans, writes with merge deep + ifMatchRevisionId, and reads back via the CLI', () => {
    expect(section).toContain('scripts/phase-dispatch-claim.ts" plan');
    expect(section).toContain("merge: 'deep'");
    expect(section).toContain('ifMatchRevisionId');
    expect(section).toMatch(/Read back/);
    expect(section).toContain(' verify ');
  });

  it('halts on both typed errors without writing', () => {
    expect(section).toContain('DISPATCH_CLAIM_HELD');
    expect(section).toContain('DISPATCH_CLAIM_LOST');
    expect(section).toMatch(/HALT before anything else/);
  });

  it('heartbeats at step boundaries and releases on every exit', () => {
    expect(section).toMatch(/Heartbeat at every step boundary/);
    expect(section).toMatch(/Release on EVERY exit/);
  });

  it('the Completion write-back releases the claim in the same write', () => {
    const completion = AGENT.slice(AGENT.indexOf('## Completion'));
    expect(completion).toContain('Release the dispatch claim in the same write');
    expect(completion).toContain('release --id <dispatch_id>');
  });

  it('a halt releases the claim with outcome halted', () => {
    const halt = AGENT.slice(AGENT.indexOf('### On halt, capture diagnostic state'));
    expect(halt.slice(0, 600)).toContain('--outcome halted');
  });
});

describe('the dispatchers honour the claim', () => {
  it('the orchestrator re-dispatch names the returned dispatch in supersedes', () => {
    expect(ORCH).toContain('**Phase 6 holds a dispatch claim (ace#3352).**');
    expect(ORCH).toContain('supersedes: <that id>');
  });

  it('/ace:step checks for a live Phase 6 claim before running a Phase 6 skill', () => {
    expect(STEP).toContain('A Phase 6 skill never runs beside a live Phase 6 dispatch (ace#3352)');
    expect(STEP).toContain('phase-dispatch-claim.ts" plan');
  });
});

describe('the atom the claim relies on exposes the guard', () => {
  it('update_yaml_file documents ifMatchRevisionId', () => {
    const section = ATOMS.slice(ATOMS.indexOf('### `update_yaml_file`'));
    const table = section.slice(0, section.indexOf('\n### ', 5));
    expect(table).toMatch(/\| `ifMatchRevisionId` \|/);
  });
});
