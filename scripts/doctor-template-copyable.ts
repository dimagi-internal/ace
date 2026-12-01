/**
 * scripts/doctor-template-copyable.ts
 *
 * Backing line-probe for bin/ace-doctor's `<label>_access` / `<label>_copyable`
 * checks (ace#3415; earlier ace#804/#805). For every Drive template named by a
 * `*_TEMPLATE_ID` key in the plugin .env (OCS ids excluded), reads
 * `files.get(capabilities.canCopy, copyRequiresWriterPermission)` as ace@ and
 * prints PASS/WARN lines via lib/drive-template-copy.ts. Read-only: no copy is
 * made, so nothing is left in Drive.
 *
 * Usage: npx tsx scripts/doctor-template-copyable.ts
 * Exit status: always 0; results go to stdout in pass()/warn() shape.
 */

import { google } from '../lib/google-shim.js';
import { AceGoogleAuth } from '../lib/ace-google-auth.js';
import { loadPluginEnv } from '../lib/load-plugin-env.js';
import {
  TEMPLATE_COPY_FIELDS,
  planTemplateCopyLines,
  resolveDriveTemplateEnv,
  type TemplateProbeResult,
} from '../lib/drive-template-copy.js';

loadPluginEnv(import.meta.url);

async function main() {
  const entries = resolveDriveTemplateEnv(process.env);
  if (entries.length === 0) {
    console.log('INFO template_copyable: no *_TEMPLATE_ID Drive template is set in .env; nothing to probe');
    return;
  }
  const auth = new AceGoogleAuth({ tokenPath: process.env.ACE_GOOGLE_TOKEN_FILE || undefined });
  const account = process.env.ACE_GOOGLE_ACCOUNT || 'ace@dimagi-ai.com';
  const drive = google.drive({ version: 'v3', auth });
  for (const entry of entries) {
    let probe: TemplateProbeResult;
    try {
      const r = await drive.files.get({ fileId: entry.id, fields: TEMPLATE_COPY_FIELDS, supportsAllDrives: true });
      probe = { ok: true, meta: r.data };
    } catch (error) {
      probe = { ok: false, error };
    }
    for (const line of planTemplateCopyLines(entry, probe, account)) console.log(line);
  }
}

main().catch((e) => {
  console.error(e?.message ?? String(e));
  process.exit(1);
});
