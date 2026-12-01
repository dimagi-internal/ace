#!/usr/bin/env npx tsx
/**
 * Phase 3 Step 0.96: find or create the opp's Nova Project (ace#3126).
 *
 * Every ACE build used to land in the Nova key's shared `Personal` Project,
 * whose lookup-table catalog then held every earlier build's tables. This
 * resolves the opp's own Project (`lib/nova-project.ts`) and prints it; the
 * caller writes `opp.yaml nova.project_id` straight away when
 * `needs_record` is true, and passes `project_id` to every new app.
 *
 * Usage:
 *   npx tsx scripts/nova-project.ts --opp <slug> [--workspace <ws>] \
 *     [--recorded <opp.yaml nova.project_id>] [--create]
 *
 * Without `--create` it never calls `create_project` (Projects are permanent);
 * only Phase 3, at build time, passes it.
 *
 * Output (stdout): {"project_id", "name", "action": reuse|adopt|create, "needs_record"}
 * Exit 0 resolved; 1 usage/transport error; 2 a NovaProjectError (`code` +
 * `message` on stdout) — halt, never create around it.
 */

import { loadPluginEnv } from '../lib/load-plugin-env.js';
import { NovaProjectError, resolveNovaProject } from '../lib/nova-project.js';

// Before the first process.env read (novaCall reads NOVA_API_KEY) — ace#1957.
loadPluginEnv(import.meta.url);

function flag(argv: string[], name: string): string | null {
  const i = argv.indexOf(name);
  if (i < 0) return null;
  const v = argv[i + 1];
  return v && !v.startsWith('--') ? v : null;
}

async function main(argv: string[]): Promise<number> {
  const opp = flag(argv, '--opp');
  if (!opp) {
    process.stderr.write('usage: nova-project.ts --opp <slug> [--workspace <ws>] [--recorded <id>] [--create]\n');
    return 1;
  }
  try {
    const r = await resolveNovaProject({
      opp,
      workspace: flag(argv, '--workspace'),
      recordedProjectId: flag(argv, '--recorded'),
      allowCreate: argv.includes('--create'),
    });
    process.stdout.write(
      `${JSON.stringify({ project_id: r.projectId, name: r.name, action: r.action, needs_record: r.needsRecord })}\n`,
    );
    return 0;
  } catch (e) {
    if (e instanceof NovaProjectError) {
      process.stdout.write(`${JSON.stringify({ code: e.code, message: e.message })}\n`);
      return 2;
    }
    process.stderr.write(`nova-project: ${(e as Error).message}\n`);
    return 1;
  }
}

main(process.argv.slice(2)).then((code) => process.exit(code));
