import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT as REPO } from '../helpers/repo';

// Class-level preventer for ace#1213: Phase 1 can spec a mechanism ACE will
// not deliver, and no gate catches it until Phase 3 — by which point the
// PDD, the Work Order and the Phase-6 training materials all describe a
// control that does not exist.
//
// The section ships as TWO tables, and the split is the point:
//
//   Table A — closed at the platform surface. No path; the design changes.
//   Table B — buildable, but not something ACE's toolchain produces today.
//             Same PDD behaviour (don't assert it), different escalation
//             path (a capability request, not a dead end).
//
// Collapsing B into A manufactures false platform constraints. That is not
// hypothetical: this section SHIPPED with question-bank randomization in
// the unbuildable table, on two wrong arguments — "XForms can't express it"
// (it can: a seeded once(random()) over a fixture nodeset, or hidden
// questions gated on relevant) and "Connect's single passing_score makes it
// incommensurable" (only true for a VARIABLE-size draw; the spec was a
// fixed 12-of-30, so the denominator is constant and passing_score works
// normally). A false constraint in a Work Order outlives the constraint.
//
// Hence the retired-claims guard below: these specific wrong assertions are
// checked for by name, because a doc can be restructured and still quietly
// carry the claim that made it wrong.

const LIBRARY = join(REPO, 'skills', '_app-component-library.md');

function librarySource(): string {
  return readFileSync(LIBRARY, 'utf8');
}

// ---------------------------------------------------------------------------
// The build side of the same class. A PDD that must not ASSERT a mechanism is
// half the preventer; the other half is that the build skill must not INSTRUCT
// it. Four defects hit live in one day, all in Phase 3, all of them the skill
// text telling the architect to do the wrong thing:
//
//   ace#1232  the case-UPDATE entity_id rule mandated a case read that is
//             closed on all three surfaces — and the same section claimed
//             `parts` joins its members, which compiles a bare " - " separator
//             to XPath SUBTRACTION (key = NaN = one payable entity, programme-
//             wide, with no error anywhere).
//   ace#1224  a hidden caseWrite field with a literal default_value looks like
//             a preload, holds the literal forever, and writes it back over
//             the case property. Nothing catches it structurally.
//   ace#1223  consent-script-floor was read as not firing when the PDD is
//             silent about consent — it must fire on photo capture alone.
//   ace#1238  app-hq-settings' <case>-substring guard tripped on Nova's own
//             __nova_operations SaveToCase block, so camera-only could never
//             apply and app-release-qa then halted for its absence.
//
// These assertions are static because the guidance is static. A skill is prose
// an LLM executes: the wrong sentence IS the defect.
// ---------------------------------------------------------------------------

const DELIVER = join(REPO, 'skills', 'pdd-to-deliver-app', 'SKILL.md');

/**
 * Collapse markdown wrapping so a prose assertion survives a re-wrap.
 * Skill text is hard-wrapped and heavily blockquoted; matching raw source
 * would make every one of these tests a formatting tripwire instead of a
 * claim about what the skill says.
 */
function flatten(md: string): string {
  return md.replace(/\n\s*>?\s*/g, ' ');
}

describe('pdd-to-deliver-app entity_id guidance (ace#1232)', () => {
  const deliver = () => readFileSync(DELIVER, 'utf8');

  it('carries the fake-preload structural step, with the payment halt (ace#1224)', () => {
    const raw = deliver();
    const source = flatten(raw);

    expect(raw, 'a sibling step of 4a–4g must enumerate the shape').toMatch(/^4h\./m);
    // The three parts of the check that make it more than a lint.
    expect(source, 'the defect shape: hidden + caseWrite + literal default').toMatch(
      /`kind == "hidden"`/,
    );
    expect(
      source,
      'feeding entity_id/entity_name is payment correctness — it must HALT',
    ).toMatch(/\*\*HALT if any of them feeds a `connect\.deliver_unit`/);
    expect(
      source,
      'the dead-advisory mode is invisible to an entity_id-only scan',
    ).toMatch(/hidden field referenced by a `relevant`/);
    expect(
      source,
      'hidden is terminal in Nova — the repair is add-and-neutralise, never convert',
    ).toMatch(/TERMINAL kind in Nova/);
  });

  it('fires consent-script-floor on photo capture alone (ace#1223)', () => {
    // Two misses on the same opp: 20260731-0656 shipped 4/6, 20260812-1635
    // shipped 0/6 on an app photographing 8+ identifiable people. Both PDDs
    // were silent about consent, which is exactly when it must still fire.
    const source = flatten(deliver());
    const library = flatten(librarySource());

    for (const [name, text] of [
      ['pdd-to-deliver-app/SKILL.md', source],
      ['_app-component-library.md', library],
    ] as const) {
      expect(
        text,
        `${name}: the consent floor must fire on image capture whether or not ` +
          `the PDD mentions consent at all (ace#1223).`,
      ).toMatch(/silent\W{0,2}about consent/i);
    }

    expect(
      source,
      'the trigger must be tied to live-photo-capture so one detection drives both',
    ).toMatch(/same condition as `live-photo-capture`/i);
  });
});
