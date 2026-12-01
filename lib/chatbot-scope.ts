/**
 * Does this run build a support chatbot? One declaration, resolved once (ace#3320).
 *
 * Owner decision (Jonathan, 2026-12-01): *"make the chatbot optional in a first
 * class way."* A programme design may say it has NO chatbot, and every phase
 * honours that declaration explicitly. Before this module a no-bot design could
 * only be expressed by skipping Phase 5, and Phase 7 then could never reach
 * `done` because its OCS Coach is cloned from the Phase 5 bot and is a required
 * handoff key (inline-chlorination/20261028-0330: scope fence "No chatbot",
 * `phases.ocs-setup` skipped, Phase 7 applicable, Coach unbuildable).
 *
 * The declaration comes from exactly two places:
 *
 *   - the PDD's `§ Program Parameters` rows `chatbot` (`included` | `none`) and
 *     `chatbot_reason` (required when `none`), recorded by `idea-to-pdd` from
 *     what the inputs SAY — never inferred;
 *   - the operator, with `/ace:run … --without chatbot [--reason "<why>"]`.
 *
 * The orchestrator resolves them ONCE, after the PDD exists, into
 * `run_state.yaml.scope.chatbot` (`scripts/resolve-run-scope.ts`). Every consumer
 * reads that block through {@link chatbotScope} / {@link isChatbotIncluded};
 * nothing re-derives it.
 *
 * **It is NEVER derived from `phases.ocs-setup.status == skipped`** (ace#2897).
 * That inference once silently stripped seven training artifacts from a run.
 * A Phase 5 skip without this declaration still reads as `included`, so Phase 6
 * runs in full and Phase 7 still owes its Coach. A missing block — every run
 * that predates this module — reads as `included`.
 *
 * Deliberately separate from `run_constraints.no_public_chat_link` (ace#3222):
 * that is "a bot exists but has no public link"; this is "there is no bot".
 */
import { readProgramParameter } from './payment-grain.js';

export const CHATBOT_PARAM = 'chatbot';
export const CHATBOT_REASON_PARAM = 'chatbot_reason';
export const CHATBOT_VALUES = ['included', 'none'] as const;
export type ChatbotValue = (typeof CHATBOT_VALUES)[number];

/** The stable `skip_reason` a phase records when it does nothing because no chatbot is in scope. */
export const CHATBOT_NOT_IN_SCOPE = 'chatbot-not-in-scope';

/** The only `--without` token this run accepts. */
export const WITHOUT_TOKENS = ['chatbot'] as const;

export type ChatbotScopeSource = 'pdd' | 'operator' | 'default';

/** The persisted `run_state.yaml.scope.chatbot` block. */
export interface ChatbotScope {
  included: boolean;
  /** Why there is no chatbot. Non-empty whenever `included` is false; null otherwise. */
  reason: string | null;
  source: ChatbotScopeSource;
  resolved_at: string;
}

export type ChatbotScopeErrorCode = 'BAD_PDD_VALUE' | 'MISSING_REASON' | 'UNKNOWN_WITHOUT' | 'ALREADY_RESOLVED';

export class ChatbotScopeError extends Error {
  constructor(
    readonly code: ChatbotScopeErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'ChatbotScopeError';
  }
}

/**
 * What the PDD declares. `null` value = the row is absent (the default applies).
 * A value other than `included` / `none` is refused, not guessed: a typo must
 * not silently build, or silently drop, a bot.
 */
export function readPddChatbotDeclaration(pdd: string): { value: ChatbotValue | null; reason: string | null } {
  const raw = readProgramParameter(pdd, CHATBOT_PARAM);
  const reasonRaw = readProgramParameter(pdd, CHATBOT_REASON_PARAM);
  const reason = reasonRaw && !/^\[.*\]$/.test(reasonRaw) ? reasonRaw : null;
  if (raw === null || /^\[.*\]$/.test(raw)) return { value: null, reason };
  const v = raw.trim().toLowerCase();
  if (v === 'included' || v === 'none') return { value: v, reason };
  throw new ChatbotScopeError(
    'BAD_PDD_VALUE',
    `PDD § Program Parameters \`${CHATBOT_PARAM}\` is \`${raw}\`; it must be \`included\` or \`none\``,
  );
}

/** Parse the raw `--without` value. Only `chatbot` is known; anything else is an error. */
export function parseWithoutFlag(raw: string | undefined): Set<string> {
  const out = new Set<string>();
  if (!raw) return out;
  for (const tok of raw.split(',').map((t) => t.trim()).filter(Boolean)) {
    if (!(WITHOUT_TOKENS as readonly string[]).includes(tok)) {
      throw new ChatbotScopeError('UNKNOWN_WITHOUT', `unknown \`--without\` value \`${tok}\`; known: ${WITHOUT_TOKENS.join(', ')}`);
    }
    out.add(tok);
  }
  return out;
}

export interface ResolveChatbotScopeInput {
  /** The approved PDD (markdown export). Absent → only the operator flag counts. */
  pdd?: string;
  /** Raw `--without` value, as typed. */
  without?: string;
  /** `--reason` for an operator `--without chatbot`. */
  operatorReason?: string;
  now?: Date;
}

export const DEFAULT_OPERATOR_REASON = 'the operator started this run with `--without chatbot`';

/**
 * Resolve the run's chatbot scope. Precedence: operator `--without chatbot` >
 * PDD `chatbot` row > default (`included`). Throws {@link ChatbotScopeError}.
 */
export function resolveChatbotScope(input: ResolveChatbotScopeInput): ChatbotScope {
  const resolved_at = (input.now ?? new Date()).toISOString();
  if (parseWithoutFlag(input.without).has('chatbot')) {
    const reason = input.operatorReason?.trim() || DEFAULT_OPERATOR_REASON;
    return { included: false, reason, source: 'operator', resolved_at };
  }
  const decl = input.pdd ? readPddChatbotDeclaration(input.pdd) : { value: null, reason: null };
  if (decl.value === 'none') {
    if (!decl.reason) {
      throw new ChatbotScopeError(
        'MISSING_REASON',
        `PDD § Program Parameters says \`${CHATBOT_PARAM}: none\` with no \`${CHATBOT_REASON_PARAM}\` row; record why (quote the input that says so)`,
      );
    }
    return { included: false, reason: decl.reason, source: 'pdd', resolved_at };
  }
  if (decl.value === 'included') return { included: true, reason: null, source: 'pdd', resolved_at };
  return { included: true, reason: null, source: 'default', resolved_at };
}

/**
 * The run's chatbot scope, read ONLY from the persisted block. An absent or
 * malformed block reads as `included` (source `default`), which is how every
 * run predating ace#3320 reads — and how a Phase 5 skip without a declaration
 * reads (ace#2897).
 */
export function chatbotScope(runState: unknown): ChatbotScope {
  const block = (runState as { scope?: { chatbot?: Record<string, unknown> } } | null | undefined)?.scope?.chatbot;
  if (block && typeof block === 'object' && block.included === false && typeof block.reason === 'string' && block.reason.trim()) {
    return {
      included: false,
      reason: block.reason,
      source: block.source === 'operator' ? 'operator' : 'pdd',
      resolved_at: typeof block.resolved_at === 'string' ? block.resolved_at : '',
    };
  }
  return {
    included: true,
    reason: null,
    source: block && typeof block === 'object' && block.source === 'pdd' ? 'pdd' : 'default',
    resolved_at: block && typeof block === 'object' && typeof block.resolved_at === 'string' ? block.resolved_at : '',
  };
}

/** Does this run build a support chatbot? Absent declaration → true. */
export function isChatbotIncluded(runState: unknown): boolean {
  return chatbotScope(runState).included;
}

/** Has this run already resolved its scope? (The script never re-resolves.) */
export function hasResolvedChatbotScope(runState: unknown): boolean {
  const block = (runState as { scope?: { chatbot?: unknown } } | null | undefined)?.scope?.chatbot;
  return !!block && typeof block === 'object';
}

/**
 * Validate a persisted `scope` block's SHAPE, for `lib/run-state-validator.ts`.
 * An absent block is valid (chatbot included).
 */
export function validateRunScopeBlock(value: unknown): string[] {
  if (value === undefined || value === null) return [];
  if (typeof value !== 'object' || Array.isArray(value)) return ['scope must be a mapping'];
  const issues: string[] = [];
  const s = value as Record<string, unknown>;
  for (const k of Object.keys(s)) if (k !== 'chatbot') issues.push(`unknown key scope.${k}`);
  const c = s.chatbot;
  if (c === undefined) return issues;
  if (!c || typeof c !== 'object' || Array.isArray(c)) return [...issues, 'scope.chatbot must be a mapping'];
  const b = c as Record<string, unknown>;
  for (const k of Object.keys(b)) {
    if (!['included', 'reason', 'source', 'resolved_at'].includes(k)) issues.push(`unknown key scope.chatbot.${k}`);
  }
  if (typeof b.included !== 'boolean') issues.push('scope.chatbot.included must be a boolean');
  if (!['pdd', 'operator', 'default'].includes(b.source as string)) {
    issues.push('scope.chatbot.source must be one of: pdd, operator, default');
  }
  if (typeof b.resolved_at !== 'string') issues.push('scope.chatbot.resolved_at must be an ISO timestamp string');
  if (b.included === false && !(typeof b.reason === 'string' && b.reason.trim())) {
    issues.push('scope.chatbot.reason must say why when included is false');
  }
  if (b.included === false && b.source === 'default') {
    issues.push('scope.chatbot.source cannot be default when included is false (the default is included)');
  }
  return issues;
}

/** Render the block as the YAML the orchestrator writes at the top level of run_state.yaml. */
export function renderRunScopeYaml(scope: ChatbotScope): string {
  return [
    'scope:',
    '  chatbot:',
    `    included: ${scope.included}`,
    `    reason: ${scope.reason === null ? 'null' : JSON.stringify(scope.reason)}`,
    `    source: ${scope.source}`,
    `    resolved_at: ${JSON.stringify(scope.resolved_at)}`,
  ].join('\n');
}
