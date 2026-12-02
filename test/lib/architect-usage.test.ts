/**
 * lib/architect-usage.ts — Phase 3's per-build architect stats (ace#3078).
 *
 * Fixtures are REAL Claude Code subagent transcripts from this machine, trimmed
 * to the fields the helper reads (type, subtype, timestamp, message id, usage
 * token counts, content block types; all text removed):
 *
 * - `architect-learn-ae57a479eb77b5ead.jsonl` — a whole
 *   `nova:nova-architect-autonomous` Learn build (2026-11-11), with its
 *   `.meta.json` and the dispatcher's `Agent` result trailer verbatim
 *   (`subagent_tokens: 290848`, `tool_uses: 59`, `duration_ms: 804728`).
 *   Independently recomputed with python: 51 turns, 59 tool uses, peak context
 *   284,890, no compaction.
 * - `phase3-compacted-ae77d07ae4af1fd2b.window.jsonl` — a 120-line window
 *   around a real AUTO compaction (`preTokens: 968221`). No architect
 *   transcript on this machine has compacted; this one is a Phase 3
 *   `ace:commcare-setup` agent's (kaduna-graduation, 2026-11-13). The JSONL
 *   format is the same for every subagent type.
 *
 * Measured gap: bednet-check-2-visit/20261202-1251's commcare-setup_summary.md
 * records no architect turns, context, wall-clock or compactions.
 */
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ARCHITECT_USAGE_HEADING,
  buildArchitectUsage,
  parseAgentResultUsage,
  readSubagentAgentType,
  renderArchitectUsageSection,
  resolveSubagentTranscriptPath,
  summarizeSubagentTranscript,
} from '../../lib/architect-usage';

const FIX = join(__dirname, '..', 'fixtures', 'architect-usage');
const ARCH = readFileSync(join(FIX, 'architect-learn-ae57a479eb77b5ead.jsonl'), 'utf8');
const RESULT = readFileSync(join(FIX, 'architect-learn-ae57a479eb77b5ead.agent-result.txt'), 'utf8');
const COMPACTED = readFileSync(join(FIX, 'phase3-compacted-ae77d07ae4af1fd2b.window.jsonl'), 'utf8');

describe('parseAgentResultUsage', () => {
  it('reads the real Agent result trailer', () => {
    expect(parseAgentResultUsage(RESULT)).toEqual({
      agent_id: 'ae57a479eb77b5ead',
      tokens: 290848,
      tool_uses: 59,
      duration_ms: 804728,
    });
  });

  it('accepts JSON-escaped newlines and the older total_tokens spelling', () => {
    const r = parseAgentResultUsage('agentId: abc123 (x)\\n<usage>total_tokens: 10\\ntool_uses: 2\\nduration_ms: 3000</usage>');
    expect(r).toEqual({ agent_id: 'abc123', tokens: 10, tool_uses: 2, duration_ms: 3000 });
  });

  it('returns nulls, not zeros, when the trailer is absent', () => {
    expect(parseAgentResultUsage('the architect died')).toEqual({ agent_id: null, tokens: null, tool_uses: null, duration_ms: null });
  });
});

describe('summarizeSubagentTranscript', () => {
  it('counts turns by message id, not by JSONL line', () => {
    const s = summarizeSubagentTranscript(ARCH);
    expect(s.turns).toBe(51);
    expect(ARCH.split('\n').filter((l) => l.includes('"type":"assistant"')).length).toBeGreaterThan(51);
    expect(s.tool_uses).toBe(59);
    expect(s.peak_context_tokens).toBe(284890);
    expect(s.compactions).toBe(0);
  });

  it('counts a real auto compaction and the context that triggered it', () => {
    const s = summarizeSubagentTranscript(COMPACTED);
    expect(s.compactions).toBe(1);
    expect(s.compaction_pre_tokens).toEqual([968221]);
    expect(s.peak_context_tokens).toBe(965022);
  });

  it('agrees with the harness tool_uses for a single-leg build', () => {
    expect(summarizeSubagentTranscript(ARCH).tool_uses).toBe(parseAgentResultUsage(RESULT).tool_uses);
  });
});

describe('resolveSubagentTranscriptPath', () => {
  it('finds agent-<id>.jsonl under <project>/<session>/subagents/ and reads its agentType', () => {
    const root = mkdtempSync(join(tmpdir(), 'arch-usage-'));
    const dir = join(root, '-home-x-proj', 'sess-1', 'subagents');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'agent-ae57a479eb77b5ead.jsonl'), ARCH);
    writeFileSync(join(dir, 'agent-ae57a479eb77b5ead.meta.json'), readFileSync(join(FIX, 'architect-learn-ae57a479eb77b5ead.meta.json')));
    const p = resolveSubagentTranscriptPath('ae57a479eb77b5ead', root);
    expect(p).toBe(join(dir, 'agent-ae57a479eb77b5ead.jsonl'));
    expect(readSubagentAgentType(p!)).toBe('nova:nova-architect-autonomous');
    expect(resolveSubagentTranscriptPath('a000', root)).toBeNull();
    expect(resolveSubagentTranscriptPath('../etc', root)).toBeNull();
  });
});

describe('buildArchitectUsage', () => {
  it('with the transcript: every field derived, each with its source', () => {
    const u = buildArchitectUsage({
      results: [RESULT],
      transcript: { path: '/t/agent-ae57a479eb77b5ead.jsonl', text: ARCH, agentType: 'nova:nova-architect-autonomous' },
    });
    expect(u).toMatchObject({
      agent_id: 'ae57a479eb77b5ead',
      legs: 1,
      turns: 51,
      tool_uses: 59,
      total_tokens: 290848,
      peak_context_tokens: 284890,
      compactions: 0,
      wall_clock_s: 805,
      transcript_path: '/t/agent-ae57a479eb77b5ead.jsonl',
    });
    expect(u.null_reasons).toEqual({});
    expect(Object.keys(u.sources).sort()).toEqual(
      ['compactions', 'peak_context_tokens', 'tool_uses', 'total_tokens', 'turns', 'wall_clock_s'],
    );
  });

  it('without the transcript: turns, peak context and compactions are null with a reason — never guessed', () => {
    const u = buildArchitectUsage({ results: [RESULT], transcriptMissingReason: 'not on this machine' });
    expect(u.turns).toBeNull();
    expect(u.peak_context_tokens).toBeNull();
    // subagent_tokens is the LAST request size, not the peak; it must not be borrowed.
    expect(u.compactions).toBeNull();
    expect(u.null_reasons).toEqual({
      turns: 'not on this machine',
      peak_context_tokens: 'not on this machine',
      compactions: 'not on this machine',
    });
    expect(u.tool_uses).toBe(59);
    expect(u.wall_clock_s).toBe(805);
  });

  it('refuses a transcript that is not an architect', () => {
    const u = buildArchitectUsage({
      results: [RESULT],
      transcript: { path: '/t/x.jsonl', text: COMPACTED, agentType: 'ace:commcare-setup' },
    });
    expect(u.turns).toBeNull();
    expect(u.compactions).toBeNull();
    expect(u.null_reasons.turns).toMatch(/ace:commcare-setup, not nova:nova-architect-autonomous/);
  });

  it('a resumed build sums durations over legs and takes tokens from the last leg', () => {
    const resume = 'agentId: ae57a479eb77b5ead\n<usage>subagent_tokens: 400000\ntool_uses: 5\nduration_ms: 60000</usage>';
    const u = buildArchitectUsage({ results: [RESULT, resume] });
    expect(u.legs).toBe(2);
    expect(u.wall_clock_s).toBe(865);
    expect(u.total_tokens).toBe(400000);
    expect(u.tool_uses).toBe(64);
  });

  it('nothing observable: every field null with a reason', () => {
    const u = buildArchitectUsage({ results: ['Connection lost mid-response'] });
    for (const f of ['turns', 'tool_uses', 'total_tokens', 'peak_context_tokens', 'compactions', 'wall_clock_s'] as const) {
      expect(u[f]).toBeNull();
      expect(u.null_reasons[f]).toBeTruthy();
    }
  });
});

describe('renderArchitectUsageSection', () => {
  it('writes the heading, every field, and the reason for each null', () => {
    const md = renderArchitectUsageSection({
      learn: buildArchitectUsage({ results: [RESULT], transcript: { path: '/t/a.jsonl', text: ARCH } }),
      deliver: buildArchitectUsage({ results: [RESULT], transcriptMissingReason: 'pruned' }),
    });
    expect(md.startsWith(ARCHITECT_USAGE_HEADING)).toBe(true);
    expect(md).toContain('### learn');
    expect(md).toContain('- turns: 51');
    expect(md).toContain('- peak_context_tokens: 284890');
    expect(md).toContain('### deliver');
    expect(md).toContain('- compactions: null — pruned');
  });
});
