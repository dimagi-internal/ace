/**
 * The chatbot is optional in a first-class way (ace#3320), and the waiver keys
 * on the explicit declaration only — never on Phase 5 being skipped (ace#2897).
 *
 * Observed on inline-chlorination/20261028-0330: the operator scope fence said
 * "No chatbot", Phase 5 was skipped, and Phase 7 could never be `done` because
 * the Coach (cloned from the Phase 5 bot) was a required handoff key. The
 * resolver and the boundary logic are unit-tested in
 * `test/lib/chatbot-scope.test.ts`; this pins the prose that makes each phase
 * read `scope.chatbot` and do the declared thing.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { REPO_ROOT as ROOT } from '../helpers/repo';

const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf8').replace(/\s+/g, ' ');

describe('chatbot scope declaration (ace#3320)', () => {
  it('the PDD template and idea-to-pdd declare the chatbot row, from the inputs only', () => {
    const t = read('templates/pdd-template.md');
    expect(t).toContain('| chatbot | [`included` (default) or `none`.');
    expect(t).toContain('| chatbot_reason |');
    const s = read('skills/idea-to-pdd/SKILL.md');
    expect(s).toContain('Always write the `chatbot` row (ace#3320)');
    expect(s).toContain('Never infer `none` from silence');
  });

  it('the orchestrator resolves it once and never derives it from Phase 5', () => {
    const o = read('agents/ace-orchestrator.md');
    expect(o).toContain('### Chatbot scope');
    expect(o).toContain('scripts/resolve-run-scope.ts');
    expect(o).toContain('never on `phases.ocs-setup.status == skipped`** (ace#2897');
    // The ace#2897 rule itself is intact.
    expect(o).toContain('**Do NOT infer it from `phases.ocs-setup.status == skipped`** (ace#2897)');
    expect(read('commands/run.md')).toContain('`--without chatbot [--reason "<why>"]`');
    expect(read('docs/orchestrator-reference.md')).toContain('source: pdd|operator|default');
  });

  it('Phase 5 records a declared skip with the scope reason', () => {
    const s = read('agents/ocs-setup.md');
    expect(s).toContain('## No chatbot in scope');
    expect(s).toContain('skip_reason: chatbot-not-in-scope');
  });

  it('Phase 6 runs in full, says nothing about a chatbot, and keeps the ace#2897 rule', () => {
    const q = read('agents/qa-and-training.md');
    expect(q).toContain('### No chatbot in scope');
    expect(q).toContain('**It is NOT derived from `phases.ocs-setup.status == skipped`** (ace#2897)');
    expect(q).toContain('The waiver keys on `scope.chatbot` ONLY.');
    expect(read('skills/_training-template.md')).toContain('### No chatbot in scope (ace#3320)');
    for (const skill of [
      'training-onboarding-email',
      'training-llo-guide',
      'training-flw-guide',
      'training-faq',
      'training-quick-reference',
      'training-deck-generate',
      'ocs-knowledge-refresh',
    ]) {
      expect(read(`skills/${skill}/SKILL.md`), skill).toContain('scope.chatbot.included');
    }
  });

  it('Phase 7 skips the Coach on the declaration and records why', () => {
    const s = read('agents/synthetic-data-and-workflows.md');
    expect(s).toContain('**No chatbot in scope → no Coach (ace#3320).**');
    expect(s).toContain('steps.ocs-coach-setup: {status: skipped, reason: chatbot-not-in-scope');
  });

  it('Phase 9 and release readiness raise no missing-chatbot findings when declared none', () => {
    for (const p of ['skills/llo-onboarding/SKILL.md', 'skills/llo-launch/SKILL.md', 'skills/validate-release-readiness/SKILL.md', 'skills/run-surface-audit/SKILL.md']) {
      expect(read(p), p).toContain('scope.chatbot.included: false');
    }
  });
});
