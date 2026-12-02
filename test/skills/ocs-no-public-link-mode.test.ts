/**
 * The no-public-link mode reaches every reader of the Phase 5 chatbot route
 * (dimagi-internal/ace#3222).
 *
 * Observed on connect-fi/20261018-1440 (chatbot 14329) and again on
 * connect-fi/20261030-0315 (chatbot 14609): the operator brief forbade any
 * public chat link, the phase skipped `ocs_ensure_public_link` against its own
 * recipe, and `ocs-widget-handoff-eval` failed the run by construction
 * (`widget_url_resolves` 3, BLOCKER "handoff carries no OCS public chat URL").
 * Phase 6's onboarding email then had no sanctioned line and invented "Your
 * supervisor will share how to reach the support assistant."
 *
 * The grading lives in code (`test/lib/fact-check-evals.test.ts`). This pins
 * the prose that makes producers take the mode: the declaration key, the
 * skipped call, the recorded reason, and the one LLO-facing placeholder.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { NO_PUBLIC_LINK_SUPPORT_PLACEHOLDER } from '../../lib/ocs-widget-handoff-check';
import { REPO_ROOT as ROOT } from '../helpers/repo';

const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf8').replace(/\s+/g, ' ');
const placeholder = NO_PUBLIC_LINK_SUPPORT_PLACEHOLDER.replace(/\s+/g, ' ');

describe('no-public-link mode (ace#3222)', () => {
  it('ocs-agent-setup skips the public link on the declared constraint and records why', () => {
    const s = read('skills/ocs-agent-setup/SKILL.md');
    expect(s).toContain('run_constraints.no_public_chat_link');
    expect(s).toContain('do **NOT** call `ocs_ensure_public_link`');
    expect(s).toContain('public_link_withheld');
    expect(s).toContain('Skipping the link does not make the bot private.');
  });

  it('ocs-setup Step 3 names the no-public-link handoff variant', () => {
    const s = read('agents/ocs-setup.md');
    expect(s).toContain('No-public-link variant (ace#3222)');
    expect(s).toContain('public_link_withheld');
  });

  it('the eval skill and its script grade the mode', () => {
    expect(read('skills/ocs-widget-handoff-eval/SKILL.md')).toContain('--no-public-link "<reason>"');
    const script = read('scripts/fact-check-eval.ts');
    expect(script).toContain('resolvePublicLinkWithheld(rs)');
    expect(script).toContain("'--no-public-link'");
  });

  it('LLO-facing training artifacts carry the one sanctioned placeholder verbatim', () => {
    for (const p of ['skills/training-onboarding-email/SKILL.md', 'skills/training-llo-guide/SKILL.md', 'skills/_training-template.md']) {
      const s = read(p);
      expect(s, p).toContain(placeholder);
      expect(s, p).toContain('public_link_withheld');
    }
  });
});
