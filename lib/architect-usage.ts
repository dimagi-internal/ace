/**
 * Per-build usage of a Nova architect (`nova:nova-architect-autonomous`), as
 * Phase 3 records it — ace#3078.
 *
 * ## Why
 *
 * ace#3078 is a measured experiment: one long architect agent (arm A) against a
 * chain of per-module architects (arm B). Its measures, per build, are the
 * architect's turns, its peak context, the wall-clock from dispatch to saved
 * app, and how many times its context auto-compacted. Phase 3 recorded none of
 * them — `bednet-check-2-visit/20261202-1251`'s `commcare-setup_summary.md`
 * carries no architect statistic at all — so every number in the issue so far
 * was dug out of a transcript by hand.
 *
 * ## What the dispatcher can actually observe (measured 2026-12-02)
 *
 * 1. **The `Agent` tool result.** Its text ends with
 *    `agentId: <id> (use SendMessage …)` and
 *    `<usage>subagent_tokens: N\ntool_uses: N\nduration_ms: N</usage>` — the
 *    only spelling across 947 results in this machine's transcripts (older
 *    builds said `total_tokens`; both are accepted). `subagent_tokens` is the
 *    size of the architect's LAST request (input + cache + output), not a
 *    cumulative spend: on architect `ae57a479eb77b5ead` it read 290,848 against
 *    a transcript peak of 284,890. `tool_uses` / `duration_ms` cover only the
 *    leg that result closes; a `SendMessage` resume is a separate leg.
 * 2. **The architect's own transcript**, at
 *    `~/.claude/projects/<encoded-cwd>/<root-session>/subagents/agent-<agentId>.jsonl`
 *    beside an `agent-<agentId>.meta.json` naming its `agentType`. Every depth
 *    of a chain writes into the ROOT session's `subagents/` dir, so the
 *    dispatcher — itself a subagent — does not know the directory, only the
 *    agent id; `resolveSubagentTranscriptPath` finds it by that id. From it:
 *    - turns = distinct assistant `message.id`s (one API request each; a
 *      message streams as several JSONL lines sharing the id);
 *    - peak context = max over turns of `input_tokens +
 *      cache_read_input_tokens + cache_creation_input_tokens`;
 *    - compactions = `type: system, subtype: compact_boundary` records
 *      (`compactMetadata.trigger: auto|manual`, `preTokens`).
 *    The transcript spans every leg, resumes included.
 *
 * ## Never guess
 *
 * A field that cannot be derived is `null`, and `null_reasons[field]` says
 * why. With no transcript, turns / peak context / compactions are null —
 * `subagent_tokens` is NOT a stand-in for peak context, and "no
 * compact_boundary seen" is not "0 compactions" when nothing was read.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

/** The heading Phase 3 writes its per-app block under. */
export const ARCHITECT_USAGE_HEADING = '## Architect usage (ace#3078)';

/** The agent type ACE's Phase 3 builds dispatch (`/nova:autobuild`). */
export const ARCHITECT_AGENT_TYPE = 'nova:nova-architect-autonomous';

/** What one `Agent` / `SendMessage` result tells the dispatcher. */
export interface AgentResultUsage {
  agent_id: string | null;
  /** `subagent_tokens` (or the older `total_tokens`): size of the leg's last request. */
  tokens: number | null;
  tool_uses: number | null;
  duration_ms: number | null;
}

/** What an architect's transcript tells the dispatcher. */
export interface TranscriptUsage {
  turns: number;
  tool_uses: number;
  peak_context_tokens: number | null;
  compactions: number;
  /** `preTokens` of each compaction, in order (null where the record omits it). */
  compaction_pre_tokens: (number | null)[];
  first_timestamp: string | null;
  last_timestamp: string | null;
}

export type ArchitectUsageField =
  | 'turns'
  | 'tool_uses'
  | 'total_tokens'
  | 'peak_context_tokens'
  | 'compactions'
  | 'wall_clock_s';

/** The block written to `phases.commcare-setup.products.apps.<app>.architect_usage`. */
export interface ArchitectUsage {
  agent_id: string | null;
  /** Agent results (initial dispatch + each resume) this was built from. */
  legs: number;
  turns: number | null;
  tool_uses: number | null;
  /** Harness `subagent_tokens` of the LAST leg — its final request size, not a cumulative spend. */
  total_tokens: number | null;
  peak_context_tokens: number | null;
  compactions: number | null;
  wall_clock_s: number | null;
  transcript_path: string | null;
  /** Where each non-null field came from. */
  sources: Partial<Record<ArchitectUsageField, string>>;
  /** Why each null field is null. */
  null_reasons: Partial<Record<ArchitectUsageField, string>>;
}

function intOrNull(s: string | undefined): number | null {
  if (s === undefined) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/**
 * Parse the trailer Claude Code appends to an `Agent` (or `SendMessage`)
 * result. Tolerates literal `\n` escapes, since a result copied out of a JSONL
 * transcript carries them.
 */
export function parseAgentResultUsage(text: string): AgentResultUsage {
  const t = text.replace(/\\n/g, '\n');
  const id = /agentId:\s*([A-Za-z0-9_-]+)/.exec(t);
  const usage = /<usage>([\s\S]*?)<\/usage>/.exec(t);
  const body = usage ? usage[1] : '';
  const field = (name: string) => new RegExp(`\\b${name}:\\s*(\\d+)`).exec(body)?.[1];
  return {
    agent_id: id ? id[1] : null,
    tokens: intOrNull(field('subagent_tokens') ?? field('total_tokens')),
    tool_uses: intOrNull(field('tool_uses')),
    duration_ms: intOrNull(field('duration_ms')),
  };
}

/** Summarise a subagent transcript (JSONL text). Unparseable lines are skipped. */
export function summarizeSubagentTranscript(jsonl: string): TranscriptUsage {
  const contextByTurn = new Map<string, number>();
  let toolUses = 0;
  let compactions = 0;
  const pre: (number | null)[] = [];
  let first: string | null = null;
  let last: string | null = null;
  for (const line of jsonl.split('\n')) {
    if (!line.trim()) continue;
    let d: any;
    try {
      d = JSON.parse(line);
    } catch {
      continue;
    }
    if (typeof d?.timestamp === 'string' && (d.type === 'user' || d.type === 'assistant' || d.type === 'system')) {
      if (first === null || d.timestamp < first) first = d.timestamp;
      if (last === null || d.timestamp > last) last = d.timestamp;
    }
    if (d?.type === 'system' && d.subtype === 'compact_boundary') {
      compactions += 1;
      const p = d.compactMetadata?.preTokens;
      pre.push(typeof p === 'number' ? p : null);
      continue;
    }
    if (d?.type !== 'assistant' || !d.message) continue;
    const m = d.message;
    if (Array.isArray(m.content)) toolUses += m.content.filter((c: any) => c?.type === 'tool_use').length;
    if (typeof m.id !== 'string') continue;
    const u = m.usage ?? {};
    const ctx = (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0);
    contextByTurn.set(m.id, Math.max(contextByTurn.get(m.id) ?? 0, ctx));
  }
  const ctxs = [...contextByTurn.values()];
  return {
    turns: contextByTurn.size,
    tool_uses: toolUses,
    peak_context_tokens: ctxs.length ? Math.max(...ctxs) : null,
    compactions,
    compaction_pre_tokens: pre,
    first_timestamp: first,
    last_timestamp: last,
  };
}

/** Default Claude Code projects dir (`$CLAUDE_CONFIG_DIR/projects`, else `~/.claude/projects`). */
export function defaultProjectsDir(): string {
  return join(process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), '.claude'), 'projects');
}

/**
 * Find `agent-<agentId>.jsonl` under `<projectsDir>/<project>/<session>/subagents/`.
 * Returns null when absent (a different machine, a pruned transcript) — the
 * caller then records the transcript-only fields as null with that reason.
 */
export function resolveSubagentTranscriptPath(agentId: string, projectsDir: string = defaultProjectsDir()): string | null {
  if (!/^[A-Za-z0-9_-]+$/.test(agentId) || !existsSync(projectsDir)) return null;
  const file = `agent-${agentId}.jsonl`;
  for (const project of readdirSync(projectsDir)) {
    const pdir = join(projectsDir, project);
    let sessions: string[];
    try {
      sessions = readdirSync(pdir);
    } catch {
      continue;
    }
    for (const session of sessions) {
      const candidate = join(pdir, session, 'subagents', file);
      if (existsSync(candidate)) return candidate;
    }
  }
  return null;
}

/** The `agentType` recorded beside a transcript, or null when there is no readable meta file. */
export function readSubagentAgentType(transcriptPath: string): string | null {
  const meta = transcriptPath.replace(/\.jsonl$/, '.meta.json');
  if (!existsSync(meta)) return null;
  try {
    const t = JSON.parse(readFileSync(meta, 'utf8'))?.agentType;
    return typeof t === 'string' ? t : null;
  } catch {
    return null;
  }
}

export interface ArchitectUsageInput {
  /** Result text of the dispatch and of each resume, in order. */
  results: string[];
  /** The architect's transcript, when found. */
  transcript?: { path: string; text: string; agentType?: string | null } | null;
  /** Why there is no transcript (recorded in `null_reasons`). */
  transcriptMissingReason?: string;
}

/** Assemble the per-app record. Pure: no file or network access. */
export function buildArchitectUsage(input: ArchitectUsageInput): ArchitectUsage {
  const legs = input.results.map(parseAgentResultUsage);
  const sources: ArchitectUsage['sources'] = {};
  const nulls: ArchitectUsage['null_reasons'] = {};
  const agentId = legs.map((l) => l.agent_id).find((x) => x) ?? null;

  let transcript = input.transcript ?? null;
  let noTranscript = input.transcriptMissingReason ?? 'no architect transcript was supplied';
  if (transcript && transcript.agentType && transcript.agentType !== ARCHITECT_AGENT_TYPE) {
    noTranscript = `transcript at ${transcript.path} is agentType ${transcript.agentType}, not ${ARCHITECT_AGENT_TYPE}`;
    transcript = null;
  }
  const t = transcript ? summarizeSubagentTranscript(transcript.text) : null;
  if (t && t.turns === 0) {
    noTranscript = `transcript at ${transcript!.path} holds no assistant turns`;
  }
  const usable = t && t.turns > 0 ? t : null;

  const out: ArchitectUsage = {
    agent_id: agentId,
    legs: legs.length,
    turns: null,
    tool_uses: null,
    total_tokens: null,
    peak_context_tokens: null,
    compactions: null,
    wall_clock_s: null,
    transcript_path: usable ? transcript!.path : null,
    sources,
    null_reasons: nulls,
  };

  if (usable) {
    out.turns = usable.turns;
    sources.turns = 'transcript: distinct assistant message ids';
    out.peak_context_tokens = usable.peak_context_tokens;
    sources.peak_context_tokens = 'transcript: max input + cache_read + cache_creation tokens over turns';
    out.compactions = usable.compactions;
    sources.compactions = 'transcript: compact_boundary records';
    out.tool_uses = usable.tool_uses;
    sources.tool_uses = 'transcript: tool_use blocks, all legs';
  } else {
    nulls.turns = noTranscript;
    nulls.peak_context_tokens = noTranscript;
    nulls.compactions = noTranscript;
  }

  if (out.tool_uses === null) {
    const tu = legs.map((l) => l.tool_uses);
    if (tu.length && tu.every((x) => x !== null)) {
      out.tool_uses = (tu as number[]).reduce((a, b) => a + b, 0);
      sources.tool_uses = 'agent result <usage> tool_uses, summed over legs';
    } else {
      nulls.tool_uses = legs.length ? 'an agent result carried no <usage> tool_uses' : 'no agent result was supplied';
    }
  }

  const lastTokens = legs.length ? legs[legs.length - 1].tokens : null;
  if (lastTokens !== null) {
    out.total_tokens = lastTokens;
    sources.total_tokens = 'agent result <usage> subagent_tokens of the last leg (its final request size)';
  } else {
    nulls.total_tokens = legs.length ? 'the last agent result carried no <usage> token count' : 'no agent result was supplied';
  }

  const durs = legs.map((l) => l.duration_ms);
  if (durs.length && durs.every((x) => x !== null)) {
    out.wall_clock_s = Math.round((durs as number[]).reduce((a, b) => a + b, 0) / 1000);
    sources.wall_clock_s = 'agent result <usage> duration_ms, summed over legs';
  } else if (usable?.first_timestamp && usable.last_timestamp) {
    out.wall_clock_s = Math.round((Date.parse(usable.last_timestamp) - Date.parse(usable.first_timestamp)) / 1000);
    sources.wall_clock_s = 'transcript: first-to-last record span (includes any idle gap between resume legs)';
  } else {
    nulls.wall_clock_s = 'no agent result carried duration_ms and no transcript timestamps were available';
  }
  return out;
}

const FIELDS: ArchitectUsageField[] = ['turns', 'tool_uses', 'total_tokens', 'peak_context_tokens', 'compactions', 'wall_clock_s'];

/** Render the phase-summary section for every app built this phase. */
export function renderArchitectUsageSection(byApp: Record<string, ArchitectUsage>): string {
  const lines = [ARCHITECT_USAGE_HEADING, ''];
  const apps = Object.keys(byApp);
  if (!apps.length) {
    lines.push('No architect was dispatched this phase.');
    return lines.join('\n') + '\n';
  }
  for (const app of apps) {
    const u = byApp[app];
    lines.push(`### ${app}`, '');
    lines.push(`- agent_id: ${u.agent_id ?? 'null'} (${u.legs} leg${u.legs === 1 ? '' : 's'})`);
    for (const f of FIELDS) {
      const v = u[f];
      lines.push(v === null ? `- ${f}: null — ${u.null_reasons[f] ?? 'not derived'}` : `- ${f}: ${v}`);
    }
    lines.push(`- transcript: ${u.transcript_path ?? 'null'}`, '');
  }
  return lines.join('\n');
}
