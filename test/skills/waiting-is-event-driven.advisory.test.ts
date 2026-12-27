/**
 * Wording that keeps a session from waiting the wrong way: asking after a build on a timer (canopy
 * wakes the managing session instead), and leaving a partner behind somebody who is away.
 */
import { describe, expect, it } from 'vitest';

import { readAgent, readRepo, readSkill } from '../helpers/repo';

const flat = (s: string) => s.replace(/\s+/g, ' ');

describe('waiting', () => {
  it('a watched build is a managed child, never polled', () => {
    for (const doc of [readAgent('ace-orchestrator'), readRepo('docs/orchestrator-reference.md')]) {
      expect(flat(doc)).toMatch(/Another canopy session.{0,400}--managed/);
    }
    expect(readAgent('iterate-loop')).not.toMatch(/Poll `ACE\/<opp>\/runs/);
  });

  it('every turn looks for threads that wait on somebody away', () => {
    expect(readSkill('turn')).toContain('bin/ace-away-replies --check');
    expect(readSkill('inbox-triage')).toContain('bin/ace-away-replies');
  });
});
