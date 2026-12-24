import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT } from '../helpers/repo';

/**
 * Simulating a programme that already runs on Connect is a labs transplant, not a build.
 *
 * ## The failure class
 *
 * somalia-chc/20261220-0414 (canopy session 352b5da9), asked to simulate CHC in Somalia
 * with four partners:
 * - it started a fresh /ace:run build (new Nova apps, Connect programme 561, opp 2612) for a
 *   programme that already runs on Connect (ace#3755);
 * - it asked five times for a FULL-level labs token "to read app structure", which needs none;
 * - it looked for a synthetic clone to copy (10120 empty, 10170 wrong app and Nigerian GPS),
 *   then proposed a hand-written manifest;
 * - its approval links expired while messages queued behind a 6-hour turn.
 * Labs had most of the path (profile → generate) and, from connect-labs#3789, the transplant
 * itself; nothing in ACE named it.
 *
 * ## The rule
 *
 * The entry points a planner reads (/ace:run, the program-project skill, the playbook index,
 * the labs integration doc) route an existing programme to skills/simulate-existing-programme,
 * and the token rule says the transplant and app structure need only no-user-visit, and that a
 * turn never blocks on an approval.
 */

const read = (...p: string[]) => readFileSync(join(REPO_ROOT, ...p), 'utf8');
const SKILL = read('skills', 'simulate-existing-programme', 'SKILL.md');

describe('simulate an existing programme', () => {
  it('a clone of sources ACE cannot read is started by the person on the page, never via a token', () => {
    expect(SKILL).toMatch(/synthetic_programme_definition_set\(program_id, definition_yaml, target_app_json\)/);
    expect(SKILL).toMatch(/\*\*Regenerate\*\* button to press/);
    expect(SKILL).toMatch(/Never ask for a labs token to start it/);
    expect(SKILL).toMatch(/Asking for `--level full` for this work is a defect, and so is asking for any token to start a\s+clone/);
    // The old instruction to request a token for the write must not come back.
    expect(SKILL).not.toMatch(/Send the `approve_url` the moment you have it/);
    expect(SKILL).not.toMatch(/reason that names the write/);
  });

  it('the token rule: app structure and transplants are no-user-visit; never block a turn', () => {
    const rule = read('skills', '_acting-as-you.md');
    expect(rule).toMatch(/App structure never needs full access, and neither does a synthetic transplant/);
    expect(rule).toMatch(/Never block a turn on the approval/);
  });
});
