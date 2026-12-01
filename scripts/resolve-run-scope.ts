/**
 * Resolve a run's chatbot scope (ace#3320) and print the `scope:` block the
 * orchestrator writes at the TOP LEVEL of run_state.yaml. Pure, no network.
 *
 *   npx tsx scripts/resolve-run-scope.ts --pdd <local PDD markdown> [--run-state <local run_state.yaml>] [--without chatbot] [--reason "<why>"]
 *
 * Exit 0 prints the block to write, or `scope: already-resolved` when the run
 * state already carries `scope.chatbot` — then WRITE NOTHING: the scope is
 * resolved once and never re-resolved. Exit 2 prints `status: fail` plus `code`
 * and `message` on a refusal (an unknown PDD value, `none` with no reason, an
 * unknown `--without` value, or `--without chatbot` against a run already
 * resolved as included); the orchestrator halts on it. Logic: lib/chatbot-scope.ts.
 * Called from agents/ace-orchestrator.md § Chatbot scope.
 */
import { readFileSync } from 'node:fs';
import YAML from 'yaml';
import {
  ChatbotScopeError,
  chatbotScope,
  hasResolvedChatbotScope,
  parseWithoutFlag,
  renderRunScopeYaml,
  resolveChatbotScope,
} from '../lib/chatbot-scope.js';

function arg(name: string): string | undefined {
  const argv = process.argv.slice(2);
  const i = argv.indexOf(name);
  return i === -1 ? undefined : argv[i + 1];
}

function main(): number {
  try {
    const without = arg('--without');
    const rsPath = arg('--run-state');
    if (rsPath) {
      const rs = YAML.parse(readFileSync(rsPath, 'utf8'));
      if (hasResolvedChatbotScope(rs)) {
        if (parseWithoutFlag(without).has('chatbot') && chatbotScope(rs).included) {
          throw new ChatbotScopeError(
            'ALREADY_RESOLVED',
            'this run already resolved scope.chatbot as included; the scope is fixed once per run. Start a new run with `--without chatbot`.',
          );
        }
        process.stdout.write('scope: already-resolved\n');
        return 0;
      }
    }
    const pddPath = arg('--pdd');
    const pdd = pddPath ? readFileSync(pddPath, 'utf8') : undefined;
    const scope = resolveChatbotScope({ pdd, without, operatorReason: arg('--reason') });
    process.stdout.write(renderRunScopeYaml(scope) + '\n');
    return 0;
  } catch (e) {
    const code = e instanceof ChatbotScopeError ? e.code : 'BAD_INPUT';
    const message = e instanceof Error ? e.message : String(e);
    process.stdout.write(`status: fail\ncode: ${code}\nmessage: ${JSON.stringify(message)}\n`);
    return 2;
  }
}

process.exit(main());
