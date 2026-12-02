/**
 * Phase 3's per-app architect usage record (ace#3078) — CLI over
 * `lib/architect-usage.ts`.
 *
 *   npx tsx scripts/architect-usage.ts --app deliver \
 *     --result-file /tmp/deliver-architect-result.txt [--result-file <resume leg> …] \
 *     [--projects-dir ~/.claude/projects] [--markdown]
 *
 * Each `--result-file` holds the text of one `Agent` / `SendMessage` result
 * for this architect (at minimum its trailing `agentId: …` line and
 * `<usage>…</usage>` block). The architect's transcript is located by agent
 * id; if it is not on this machine, the transcript-only fields are written as
 * null with that reason. Prints `{"<app>": <ArchitectUsage>}` as JSON (the
 * value for `phases.commcare-setup.products.apps.<app>.architect_usage`), or
 * with `--markdown` the summary section for that app.
 */
import { readFileSync } from 'node:fs';
import {
  buildArchitectUsage,
  defaultProjectsDir,
  parseAgentResultUsage,
  readSubagentAgentType,
  renderArchitectUsageSection,
  resolveSubagentTranscriptPath,
} from '../lib/architect-usage.js';

function main(argv: string[]): number {
  let app = '';
  let projectsDir = defaultProjectsDir();
  let markdown = false;
  const results: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--app') app = argv[++i] ?? '';
    else if (a === '--result-file') results.push(readFileSync(argv[++i], 'utf8'));
    else if (a === '--projects-dir') projectsDir = argv[++i];
    else if (a === '--markdown') markdown = true;
    else {
      process.stderr.write(`unknown argument: ${a}\n`);
      return 2;
    }
  }
  if (!app || !results.length) {
    process.stderr.write('usage: architect-usage.ts --app <learn|deliver|role-app> --result-file <path> [...] [--projects-dir <dir>] [--markdown]\n');
    return 2;
  }
  const agentId = results.map((r) => parseAgentResultUsage(r).agent_id).find((x) => x) ?? null;
  const path = agentId ? resolveSubagentTranscriptPath(agentId, projectsDir) : null;
  const usage = buildArchitectUsage({
    results,
    transcript: path ? { path, text: readFileSync(path, 'utf8'), agentType: readSubagentAgentType(path) } : null,
    transcriptMissingReason: agentId
      ? `no agent-${agentId}.jsonl under ${projectsDir}/*/*/subagents/`
      : 'the agent result carried no agentId, so the transcript cannot be located',
  });
  process.stdout.write(markdown ? renderArchitectUsageSection({ [app]: usage }) : JSON.stringify({ [app]: usage }, null, 2) + '\n');
  return 0;
}

process.exit(main(process.argv.slice(2)));
