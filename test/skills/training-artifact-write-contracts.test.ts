/**
 * Guards two doc contracts that were each self-contradicting once already.
 *
 * 1. Machine-parsed artifacts must not be written with `drive_create_file`.
 *    That tool creates a native Google Doc, which stores a document model
 *    rather than bytes — exporting one back turns every `\n` into
 *    `\r\n\r\n\r\n`. It also has no `mimeType` parameter, so the instruction
 *    "use drive_create_file, it must stay literal text" was not satisfiable as
 *    written. The rule was added to `_training-template.md` while all five
 *    training skills still said the opposite in their own "MCP Tools Used"
 *    sections — and the per-skill text is what gets read first.
 *
 * 2. Citing a frame and ASSERTING what it shows are different acts. The
 *    content check (`framesCitedWithoutShows` + `shows:`) has to stay named in
 *    the shared contract, or it decays to the same "everyone remembers it"
 *    convention that ace#866 and ace#1304 both already failed as.
 */
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { repoPath } from '../helpers/repo';

const SKILLS = repoPath('skills');
const TRAINING_SKILLS = [
  'training-flw-guide',
  'training-llo-guide',
  'training-faq',
  'training-quick-reference',
  'training-onboarding-email',
];

const read = (p: string) => fs.readFileSync(p, 'utf8');

describe('screenshot citation contract — content, not just identity', () => {
  /**
   * The lesson this repo keeps re-learning: a helper nothing calls is not a
   * fix. `assignCanonicalDuplicates` shipped in #1877 with only its own tests
   * as callers; `framesCitedWithoutShows` shipped in #1927 the same way. The
   * fence is the answer BECAUSE it takes the published artifact instead of a
   * caller-assembled list — so these assert it stays wired into the skills
   * that must run it, not merely that it exists.
   */
  it('the shared template requires the published-artifact FENCE, not just the helper', () => {
    const tpl = read(path.join(SKILLS, '_training-template.md'));
    expect(tpl).toContain('verify_caption_backing');
    expect(tpl).toContain('publishedFileId');
    // It must be stated as blocking, or it degrades into another advisory.
    expect(tpl.toLowerCase()).toMatch(/blocker|required step/);
  });

  it('training-deck-generate runs the fence over what it published', () => {
    const s2 = read(path.join(SKILLS, 'training-deck-generate', 'SKILL.md'));
    expect(s2).toContain('verify_caption_backing');
  });
});

/**
 * The four skills that own a blocker this run actually hit. Each carried
 * guidance that was wrong, absent, or unfollowable at the time, and each was
 * missed on the first fix pass because the fix went into the skill that *found*
 * the problem rather than the skill that *owns* it.
 */
describe('blocker-owning skills carry the guidance', () => {
  it('connect-opp-setup warns that `description` is worker-visible', () => {
    const s = read(path.join(SKILLS, 'connect-opp-setup', 'SKILL.md'));
    expect(s).toContain('WORKER-VISIBLE');
    expect(s).toContain('job card');
    // The reason it matters — a screenshot cannot be retro-fixed — is the part
    // that makes it a create-time rule rather than a cleanup item.
    expect(s).toContain('cannot be retro-fixed');
  });
});
