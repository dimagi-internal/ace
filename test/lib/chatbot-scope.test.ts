/**
 * The chatbot is optional in a first-class way (ace#3320).
 *
 * Observed on inline-chlorination/20261028-0330: the PDD's scope fence says
 * "No chatbot", run_state has phases.ocs-setup `skipped`, and Phase 7 could
 * never reach `done` because `ocs_coach.*` was a required handoff key with no
 * Phase 5 bot to clone. The fix is ONE declaration (`scope.chatbot`), resolved
 * once, that every consumer reads — never Phase 5's status (ace#2897).
 *
 * The fixture is that run's real PDD (Drive markdown export). Its scope fence
 * says "No chatbot" in prose and it has NO `chatbot` Program Parameters row,
 * so it must resolve to `included`: prose is not a declaration.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import YAML from 'yaml';
import {
  ChatbotScopeError,
  chatbotScope,
  isChatbotIncluded,
  readPddChatbotDeclaration,
  renderRunScopeYaml,
  resolveChatbotScope,
  validateRunScopeBlock,
} from '../../lib/chatbot-scope';
import { classifyPhaseProducts } from '../../lib/phase-products-schema';
import { assessChatbot } from '../../lib/release-readiness';
import { auditCompleteness, auditAssistantAccess } from '../../lib/run-surface-audit';
import { validateRunState } from '../../lib/run-state-validator';

const PDD = readFileSync(resolve(__dirname, '..', 'fixtures', 'chatbot-scope', 'inline-chlorination-20261028-0330-pdd.md'), 'utf8');
const NOW = new Date('2026-12-01T00:00:00Z');

/** The real PDD with `chatbot` rows added to its Program Parameters table, in Drive-export escaping. */
function withRows(rows: string[]): string {
  const anchor = '| :---- | :---- | :---- |\n';
  expect(PDD).toContain(anchor);
  return PDD.replace(anchor, anchor + rows.map((r) => r + '\n').join(''));
}
const NONE_ROWS = [
  '| chatbot | none | read: operator brief § scope fence |',
  '| chatbot\\_reason | "No chatbot" (operator scope fence) | read: operator brief § scope fence |',
];

describe('resolveChatbotScope — one declaration, resolved once', () => {
  it('a missing row reads as included, even when the prose says "No chatbot" (no inference)', () => {
    expect(PDD).toMatch(/No chatbot/);
    expect(readPddChatbotDeclaration(PDD)).toEqual({ value: null, reason: null });
    expect(resolveChatbotScope({ pdd: PDD, now: NOW })).toEqual({ included: true, reason: null, source: 'default', resolved_at: NOW.toISOString() });
  });

  it('PDD `chatbot: none` with a reason → not included, source pdd, reason carried verbatim', () => {
    const s = resolveChatbotScope({ pdd: withRows(NONE_ROWS), now: NOW });
    expect(s).toEqual({ included: false, reason: '"No chatbot" (operator scope fence)', source: 'pdd', resolved_at: NOW.toISOString() });
  });

  it('PDD `chatbot: included` → included, source pdd', () => {
    const s = resolveChatbotScope({ pdd: withRows(['| chatbot | included | read: brief |']), now: NOW });
    expect(s.included).toBe(true);
    expect(s.source).toBe('pdd');
  });

  it('PDD `none` with no reason is refused, not defaulted', () => {
    expect(() => resolveChatbotScope({ pdd: withRows(['| chatbot | none | read: brief |']) })).toThrow(ChatbotScopeError);
    try {
      resolveChatbotScope({ pdd: withRows(['| chatbot | none | read: brief |']) });
    } catch (e) {
      expect((e as ChatbotScopeError).code).toBe('MISSING_REASON');
    }
  });

  it('an unknown PDD value is refused (a typo must not build or drop a bot)', () => {
    expect(() => resolveChatbotScope({ pdd: withRows(['| chatbot | no | read: brief |']) })).toThrow(/must be `included` or `none`/);
  });

  it('operator `--without chatbot` overrides a PDD that includes one', () => {
    const s = resolveChatbotScope({ pdd: withRows(['| chatbot | included | read: brief |']), without: 'chatbot', operatorReason: 'demo run, no bot', now: NOW });
    expect(s).toEqual({ included: false, reason: 'demo run, no bot', source: 'operator', resolved_at: NOW.toISOString() });
    expect(resolveChatbotScope({ without: 'chatbot' }).reason).toMatch(/--without chatbot/);
  });

  it('an unknown `--without` value is refused', () => {
    expect(() => resolveChatbotScope({ without: 'solicitation' })).toThrow(/unknown `--without`/);
  });

  it('the rendered block round-trips through the reader and the validator', () => {
    const s = resolveChatbotScope({ pdd: withRows(NONE_ROWS), now: NOW });
    const rs = YAML.parse(renderRunScopeYaml(s));
    expect(validateRunScopeBlock(rs.scope)).toEqual([]);
    expect(chatbotScope(rs)).toEqual(s);
    expect(isChatbotIncluded(rs)).toBe(false);
  });
});

describe('chatbotScope reader', () => {
  it('absent block → included (every run before ace#3320)', () => {
    expect(isChatbotIncluded({})).toBe(true);
    expect(isChatbotIncluded(null)).toBe(true);
  });

  it('ace#2897 holds: a skipped Phase 5 WITHOUT the declaration still reads included', () => {
    expect(isChatbotIncluded({ phases: { 'ocs-setup': { status: 'skipped' } } })).toBe(true);
  });

  it('a `none` block with no reason is not honoured (reads included) and the validator flags it', () => {
    const rs = { scope: { chatbot: { included: false, source: 'pdd', resolved_at: 'x' } } };
    expect(isChatbotIncluded(rs)).toBe(true);
    expect(validateRunScopeBlock(rs.scope)).toContain('scope.chatbot.reason must say why when included is false');
  });

  it('validate_run_state reports a malformed scope block', () => {
    const r = validateRunState({ scope: { chatbot: { included: 'no' } } } as never);
    expect(JSON.stringify(r)).toMatch(/scope\.chatbot\.included must be a boolean/);
  });
});

const NONE_SCOPE = { chatbot: { included: false, reason: 'design has no chatbot', source: 'pdd', resolved_at: '2026-12-01T00:00:00Z' } };
const phase7Done = (scope?: unknown) => ({
  ...(scope ? { scope } : {}),
  phases: {
    'ocs-setup': { status: 'skipped' },
    'synthetic-data-and-workflows': { status: 'done', completed_at: '2026-12-01T00:00:00Z', products: { synthetic: {} } },
  },
});

describe('Phase 7 boundary: ocs_coach required iff the chatbot is in scope', () => {
  it('a done Phase 7 without ocs_coach is valid when scope says none', () => {
    const r = classifyPhaseProducts(phase7Done(NONE_SCOPE), 'synthetic-data-and-workflows');
    expect(r.ok).toBe(true);
  });

  it('the same Phase 7 is NOT valid when Phase 5 is merely skipped (no declaration; ace#2897)', () => {
    const r = classifyPhaseProducts(phase7Done(), 'synthetic-data-and-workflows');
    expect(r.ok).toBe(false);
    expect(r.issues.map((i) => i.path)).toEqual(['products.ocs_coach.experiment_id', 'products.ocs_coach.coaching_on']);
  });

  it('nor when scope declares the chatbot included', () => {
    const r = classifyPhaseProducts(phase7Done({ chatbot: { included: true, reason: null, source: 'pdd', resolved_at: 'x' } }), 'synthetic-data-and-workflows');
    expect(r.ok).toBe(false);
  });

  it('the waiver touches only chatbot keys: Phase 6 still owes its training handoff', () => {
    const rs = { scope: NONE_SCOPE, phases: { 'qa-and-training': { status: 'done', products: { training: {} } } } };
    expect(classifyPhaseProducts(rs, 'qa-and-training').ok).toBe(false);
  });
});

describe('downstream readers: no "missing chatbot" finding when declared none', () => {
  it('release-readiness: no chatbot-untested blocker when the chatbot is out of scope', () => {
    expect(assessChatbot(null, NOW.toISOString(), 7, false)).toEqual([]);
    expect(assessChatbot(null, NOW.toISOString()).map((f) => f.id)).toEqual(['chatbot-untested']);
  });

  it('run-surface-audit: a run with no chatbot product and no assistant section raises no assistant finding', () => {
    const runState = { scope: NONE_SCOPE, phases: { 'ocs-setup': { status: 'skipped', skip_reason: 'chatbot-not-in-scope' } } };
    const payload = {};
    const codes = [...auditCompleteness(payload, runState), ...auditAssistantAccess(payload, NOW)].map((f) => f.code);
    expect(codes.filter((c) => /ASSISTANT|MISSING-ARTIFACT/.test(c))).toEqual([]);
  });
});
