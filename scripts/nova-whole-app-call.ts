/**
 * `nova-whole-app-call` — call one whole-app Nova tool under the stall policy
 * (dimagi-internal/ace#3717, `lib/nova-whole-app-stall.ts`).
 *
 *   npx tsx "$ACE_ROOT/scripts/nova-whole-app-call.ts" --tool upload_app_to_hq \
 *     --args '{"app_id":"<nova_app_id>","domain":"<ACE_HQ_DOMAIN>"}' [--out result.json]
 *
 * `--args` is inline JSON or a path to a JSON file. Tools: upload_app_to_hq,
 * check_project_space_compatibility, compile_app.
 *
 * app-deploy uses this when a bound whole-app call was cut off after minutes:
 * this is the ONE retry. If it stalls too, it times a small reference app
 * (`ACE_NOVA_SMALL_REF_APP_ID`, else `get_hq_connection`) and halts.
 *
 * Exit 0 = the tool answered (its JSON result on stdout, or written to --out).
 * Exit 3 = NOVA_WHOLE_APP_STALL: the halt message, then an upstream issue body.
 *          Do not retry. Exit 2 = any other error (Nova's message on stderr).
 * Exit 1 = usage error.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { loadPluginEnv } from '../lib/load-plugin-env.js';
import { novaCall } from '../lib/nova-rpc.js';
import { callNovaWholeApp, isNovaWholeAppTool, NovaWholeAppStallError } from '../lib/nova-whole-app-stall.js';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main(): Promise<number> {
  const tool = arg('tool');
  const spec = arg('args');
  if (!tool || !spec || !isNovaWholeAppTool(tool)) {
    process.stderr.write(
      'usage: nova-whole-app-call.ts --tool upload_app_to_hq|check_project_space_compatibility|compile_app --args <json|file> [--out <file>]\n',
    );
    return 1;
  }
  const args = JSON.parse(existsSync(spec) ? readFileSync(spec, 'utf8') : spec) as Record<string, unknown>;
  loadPluginEnv(import.meta.url);
  const t0 = Date.now();
  try {
    const result = await callNovaWholeApp(tool, args, {
      call: (t, a) => novaCall(t, a),
      smallRefAppId: process.env.ACE_NOVA_SMALL_REF_APP_ID || undefined,
      domain: (args.domain as string) || process.env.ACE_HQ_DOMAIN || undefined,
    });
    const text = JSON.stringify(result, null, 1);
    process.stderr.write(`OK ${tool} ${((Date.now() - t0) / 1000).toFixed(1)}s\n`);
    if (arg('out')) writeFileSync(arg('out')!, text);
    else process.stdout.write(text + '\n');
    return 0;
  } catch (e) {
    if (e instanceof NovaWholeAppStallError) {
      process.stdout.write(`${e.message}\n\n--- upstream issue body ---\n${e.issueBody()}\n`);
      return 3;
    }
    process.stderr.write(`ERR ${tool} ${((Date.now() - t0) / 1000).toFixed(1)}s ${(e as Error).message}\n`);
    return 2;
  }
}

process.exit(await main());
