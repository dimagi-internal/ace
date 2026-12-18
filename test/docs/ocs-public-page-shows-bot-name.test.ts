/**
 * ace#3739 — the OCS `/c/<token>/` public chat page shows the bot's name.
 *
 * Observed live 2026-12-18 (`trickleup-povgrad/20261217-0038`):
 *   $ curl -sL https://www.openchatstudio.com/c/_23M_UbTjHdbqUOMCfST0fofTvE4d7dI/ | grep -n "ACE - "
 *   7:    <title>ACE - trickleup-povgrad (20261217-0038)</title>
 *   16:   <h1 class="text-2xl font-bold">ACE - trickleup-povgrad (20261217-0038)</h1>
 *
 * `agents/ocs-setup.md` and the `ocs-widget-handoff-eval` rubric used to say
 * the page renders "neither the bot's name nor the opportunity", and the rubric
 * deducted for citing the bot's run id as a run check. This pin keeps that false
 * claim from returning to the producer and grader prose.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT as ROOT } from '../helpers/repo';

const read = (rel: string) => readFileSync(join(ROOT, rel), 'utf8');

const FILES = ['agents/ocs-setup.md', 'skills/ocs-widget-handoff-eval/SKILL.md'];
const FALSE_CLAIM = /(renders|shows)\s+neither\s+(the\s+)?bot('s)?\s+name/i;

describe('the /c/ public chat page shows the run-scoped bot name (ace#3739)', () => {
  for (const rel of FILES) {
    it(`${rel} does not claim the page hides the bot name`, () => {
      expect(read(rel)).not.toMatch(FALSE_CLAIM);
    });
    it(`${rel} says the page heading shows the run-scoped bot name`, () => {
      expect(read(rel)).toMatch(/heading[^.]*ACE - <opp-name> \(<run-id>\)/);
    });
  }
});
