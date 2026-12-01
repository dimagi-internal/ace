/**
 * Run `insertEmailBlocks` against a live Doc outside the MCP — the same code
 * path `docs_insert_email_blocks` uses, for validating a change before the MCP
 * subprocess has been restarted onto it.
 *
 *   npx tsx scripts/run-email-blocks.ts <documentId> <blocks.json>
 *
 * Auth: ace@'s canopy-minted Google token (lib/ace-google-auth.ts, ace#3310) —
 * the same identity the ace-gdrive MCP uses.
 */
import fs from 'fs';
import { google } from '../lib/google-shim.js';
import { insertEmailBlocks } from '../lib/docs-email-block.js';
import { loadPluginEnv } from '../lib/load-plugin-env.js';
import { AceGoogleAuth } from '../lib/ace-google-auth.js';

loadPluginEnv(import.meta.url);

const [documentId, blocksPath] = process.argv.slice(2);
if (!documentId || !blocksPath) {
  console.error('usage: run-email-blocks.ts <documentId> <blocks.json>');
  process.exit(2);
}
const auth = new AceGoogleAuth();
const docs = google.docs({ version: 'v1', auth });

const r = await insertEmailBlocks(
  {
    get: async (id) => (await docs.documents.get({ documentId: id })).data as any,
    batchUpdate: (id, requests) => docs.documents.batchUpdate({ documentId: id, requestBody: { requests } }),
  },
  documentId,
  JSON.parse(fs.readFileSync(blocksPath, 'utf8')),
);
console.log(JSON.stringify(r, null, 2));
