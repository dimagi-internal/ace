/**
 * dimagi-internal/ace#3339 — the `user_score` vs `passing_score` scale check
 * must be wired everywhere a Learn gate is set, read, or an adapted app is
 * paired with one. A helper nobody calls is the gap this issue was.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { repoPath } from '../helpers/repo';

const SKILLS = [
  'skills/app-release-qa/SKILL.md',
  'skills/connect-opp-setup/SKILL.md',
  'skills/partner-on-connect-program/SKILL.md',
];

describe('user-score-scale check is wired (ace#3339)', () => {
  for (const rel of SKILLS) {
    it(`${rel} calls checkUserScoreScale from lib/user-score-scale`, () => {
      const body = readFileSync(repoPath(rel), 'utf8');
      expect(body).toMatch(/checkUserScoreScale/);
      expect(body).toMatch(/lib\/user-score-scale/);
      expect(body).toMatch(/ace#3339/);
    });
  }
});
