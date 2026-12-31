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
 * An upload is counted across processes (`lib/nova-upload-ledger.ts`): once the
 * same upload failed twice the same way, it is not sent again (exit 4) until
 *   --cause "<what made it fail, and why that is gone>" --compared "<what you ran: what it showed>"
 * (add --run <opp>/<run-id>) opens ONE more try; after two that failed, the next waits an hour. Quick
 * service errors open again by themselves. Report a failure of the bound
 * MCP tool with --after-error "<its message>" --after-seconds <n>, so it counts.
 *
 * Exit 0 = the tool answered (its JSON result on stdout, or written to --out).
 * Exit 3 = NOVA_WHOLE_APP_STALL: the halt message, then an upstream issue body.
 *          Do not retry. Exit 4 = not sent: a cause is needed. Exit 2 = any other error (Nova's message on stderr).
 * Exit 1 = usage error.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { loadPluginEnv } from '../lib/load-plugin-env.js';
import { novaCall, readAppSaved } from '../lib/nova-rpc.js';
import {
  GUARDED_UPLOAD_TOOL,
  NovaUploadRepeatRefusedError,
  recordUploadCause,
  recordUploadFailure,
} from '../lib/nova-upload-ledger.js';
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
      'usage: nova-whole-app-call.ts --tool upload_app_to_hq|check_project_space_compatibility|compile_app --args <json|file> [--out <file>]\n' +
        '  uploads: [--after-error <text> --after-seconds <n>] [--run <opp>/<run-id> --cause <text> --compared <text>]\n',
    );
    return 1;
  }
  const args = JSON.parse(existsSync(spec) ? readFileSync(spec, 'utf8') : spec) as Record<string, unknown>;
  loadPluginEnv(import.meta.url);
  if (tool === GUARDED_UPLOAD_TOOL) {
    const afterError = arg('after-error');
    const cause = arg('cause');
    const appSaved = afterError || cause !== undefined ? await readAppSaved(String(args.app_id ?? '')) : undefined;
    if (afterError) {
      recordUploadFailure(args, { error: afterError, elapsedMs: (Number(arg('after-seconds')) || 0) * 1000, appSaved });
    }
    if (cause !== undefined) {
      try {
        const { recorded } = recordUploadCause(args, { cause, compared: arg('compared') ?? '', run: arg('run'), appSaved });
        process.stderr.write(recorded ? `cause recorded, one more try: ${cause}\n` : 'no cause needed yet: not recorded\n');
      } catch (e) {
        process.stderr.write(`not sent: ${(e as Error).message}\n`);
        return 4;
      }
    }
  }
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
    if (e instanceof NovaUploadRepeatRefusedError) {
      process.stderr.write(`${e.message}\n`);
      return 4;
    }
    process.stderr.write(`ERR ${tool} ${((Date.now() - t0) / 1000).toFixed(1)}s ${(e as Error).message}\n`);
    return 2;
  }
}

process.exit(await main());
