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
  it('the skill is the transplant, and names the three wrong turns', () => {
    expect(SKILL).toMatch(/^name: simulate-existing-programme$/m);
    expect(SKILL).toMatch(/synthetic_clone_opp` with a `transplant` block/);
    expect(SKILL).toMatch(/A fresh `\/ace:run` build for a programme that exists/);
    expect(SKILL).toMatch(/Copying an existing synthetic clone, or hand-writing a manifest/);
    expect(SKILL).toMatch(/Asking for a full-level labs token/);
  });

  it('asks for no-user-visit only, sends the link at once and never blocks on it', () => {
    expect(SKILL).toMatch(/\*\*no-user-visit\*\* \(labs `SYNTHETIC_TOOLS`\)/);
    expect(SKILL).toMatch(/Asking for `--level full` for this work is a defect/);
    expect(SKILL).toMatch(/Send the `approve_url` the moment you have it/);
  });

  it('never invents a figure: every declared change cites its source', () => {
    expect(SKILL).toMatch(/\*\*cites\*\* its source/);
    expect(SKILL).toMatch(/left blank/);
    expect(SKILL).toMatch(/\*\*Real\*\*/);
    expect(SKILL).toMatch(/\*\*Measured\*\*/);
    expect(SKILL).toMatch(/\*\*Chosen or authored\*\*/);
  });

  it('every planner entry point routes an existing programme here', () => {
    expect(read('commands', 'run.md')).toMatch(
      /Not for a programme that already runs on Connect[\s\S]{0,300}skills\/simulate-existing-programme/,
    );
    expect(read('skills', 'partner-on-connect-program', 'SKILL.md')).toMatch(
      /skills\/simulate-existing-programme/,
    );
    expect(read('playbook', 'README.md')).toMatch(/`skills\/simulate-existing-programme`/);
    expect(read('playbook', 'integrations', 'connect-labs.md')).toMatch(
      /## Simulating an existing programme/,
    );
  });

  it('the token rule: app structure and transplants are no-user-visit; never block a turn', () => {
    const rule = read('skills', '_acting-as-you.md');
    expect(rule).toMatch(/App structure never needs full access, and neither does a synthetic transplant/);
    expect(rule).toMatch(/Never block a turn on the approval/);
  });
});
