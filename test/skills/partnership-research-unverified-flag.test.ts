import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT as REPO } from '../helpers/repo';

// ace#3283: partnership-research is REQUIRED to flag a claim it cannot source
// ("Unverified — could not locate a source for this claim."), and
// partnership-research-eval used to deduct 1.0 per flag (cap 4.0). On
// edesia/20261023-1822 five of six flags were the research correctly refusing
// to repeat unsupported claims from the brief; the rule took grounding
// 9.5 -> 5.5 and the verdict pass -> warn. The producer and the judge must
// agree: the flag is never the deduction; relying on an unverified claim is.

const read = (p: string) => readFileSync(join(REPO, p), 'utf8');
const EVAL = read('skills/partnership-research-eval/SKILL.md');
const PRODUCER = read('skills/partnership-research/SKILL.md');

describe('partnership-research-eval does not penalise the required Unverified flag (ace#3283)', () => {
  it('the producer is still required to emit the flag', () => {
    expect(PRODUCER).toContain('Unverified — could not locate a source for this claim.');
  });

  it('the retired per-flag deduction is gone', () => {
    expect(EVAL).not.toMatch(/Every claim marked with "Unverified"[^\n]*is a 1\.0-point deduction/);
  });

  it('the eval says a flagged-and-set-aside claim is never a deduction', () => {
    expect(EVAL).toMatch(/never deduct for the flag itself/);
    expect(EVAL).toMatch(/flagged claim that is set aside and not used is never a deduction/);
  });

  it('the eval deducts for an unverified claim the research relies on', () => {
    expect(EVAL).toMatch(/each unverified claim the research \*\*relies on\*\*/);
  });

  it('the producer is told a flagged claim is set aside, matching the eval', () => {
    expect(PRODUCER).toMatch(/A flagged claim is set aside/);
    expect(PRODUCER).toContain('ace#3283');
  });
});
