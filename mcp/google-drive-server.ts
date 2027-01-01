/**
 * Google Drive MCP Server for ACE
 *
 * Exposes Google Drive and Sheets tools over stdio using the Model Context
 * Protocol. Authenticates as ace@dimagi-ai.com via `canopy cred google-token`.
 *
 * Adapted from chrome-sales/mcp/google-drive-server.ts
 */

import { assertNotCredentialPath } from '../lib/contained-path.js';
import { reconcileAfterCreate } from '../lib/drive-duplicate-reconcile.js';
import {
  DISPLACEMENT_FILE_FIELDS,
  assertExpectedAbsent,
  describeDisplaced,
  type DisplacedContent,
} from '../lib/drive-displacement.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { google } from '../lib/google-shim.js';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { spawnSync } from 'child_process';
import { Readable } from 'stream';
import { fileURLToPath } from 'url';
import YAML from 'yaml';
import { bootstrapServerEnv } from '../lib/load-plugin-env.js';
import { stringifyDriveYaml } from '../lib/yaml-ambiguous-scalars.js';
import { installToolErrorGuard, ok, fail } from './lib/tool-error.js';
import { qaResultWriteRefusal, rulingStoreWriteRefusal, verdictWriteRefusal, yamlParseWriteRefusal } from '../lib/qa-result-write-guard.js';
import { GATE_FILE, googleRunTreeReader, stampGateArtifactSha } from '../lib/gate-artifact-hash.js';
import { resolveUpdateFileContent, resolveInlineOrLocalFile, resolveYamlPatch, updateFileMediaMimeType } from '../lib/atom-payload-resolver.js';
import { resolveGogIdentity } from '../lib/gog-identity.js';
import {
  validateRunState,
  classifyPhaseWriteBack,
  classifyStatusSpelling,
  PHASE_STATUS_VALUES,
  STEP_STATUS_VALUES,
} from '../lib/run-state-validator.js';
import {
  verifyPhaseArtifacts,
  type DriveListAdapter,
} from '../lib/phase-closeout.js';
import {
  BUILD_PHASE_DECISION_CONTRACTS,
  unreadableBuildPhaseDecisions,
  verifyBuildPhaseDecisions,
} from '../lib/build-phase-decisions.js';
import {
  unreadablePlatformBehaviour,
  verifyPlatformBehaviourDecisions,
} from '../lib/platform-behaviour-decisions.js';
import {
  terminalPhaseWritesIn,
  phaseModeFromMerged,
  formatIncompleteTerminalWriteBack,
} from '../lib/terminal-phase-writeback.js';
import { PHASES, phaseModeFromRunState, type Phase } from '../lib/artifact-manifest.js';
import {
  isTransientNetworkError as isTransientNetworkErrorLib,
  withTransientRetry as withTransientRetryLib,
} from '../lib/transient-retry.js';
import {
  generateRunReadme,
  phaseStatusFromRunState,
  lloHandoverFromRunState,
  workerRolesFromRunState,
  PHASE_README_STATUSES,
  type PhaseStatus,
} from '../lib/run-readme.js';
import { validatePhaseProductsFragment, classifyPhaseProducts } from '../lib/phase-products-schema.js';
import { withOperatorStop } from '../lib/operator-stop.js';
import { pauseRun, pauseWriteRefusal, resumeRun, type PauseChange } from '../lib/run-pause.js';
import { classifyRunClaims } from '../lib/run-claims.js';
import { classifyCaptionBacking, extractDeckSpecCitations } from '../lib/caption-backing.js';
import { findBoldSpans, boldSpanRequests } from '../lib/docs-bold-spans.js';
import { insertEmailBlocks } from '../lib/docs-email-block.js';
import { describeTemplateCopyFailure } from '../lib/drive-template-copy.js';
import {
  summarizeReplacementCoverage,
  summarizeBatchReplacementCoverage,
  type ReplacementCoverage,
} from '../lib/replacement-coverage.js';
import { assertDimagiOwnerRecipient, assertRevocablePermission, DestructiveGuardError } from '../lib/destructive-guards.js';
import { LAST_EDITOR_FIELDS, refuseEditOverOther } from '../lib/doc-last-editor.js';
import { googleDriveLookup, installDriveTenancyGuard } from '../lib/drive-tenancy-guard.js';
import { extractSheetHyperlinks } from '../lib/sheets-hyperlinks.js';
import { readGoogleDocText, type DocsGetClient } from '../lib/drive-doc-text.js';
import {
  DECK_TEXT_FIELDS,
  deckToText,
  docTabs,
  driveSearchQuery,
  firstThatFit,
  pageText,
  pickTab,
  tabsToText,
  type DriveSearchArgs,
} from '../lib/google-text.js';
import { AceGoogleAuth } from '../lib/ace-google-auth.js';
import { omitDataUrisForInlineRead, type OmittedImages } from '../lib/inline-data-uri.js';
import { createIdentityGate, installIdentityGate, DRIVE_REFUSAL_HINT } from '../lib/agent-identity-gate.js';
import {
  runDecisionsRender,
  type DecisionsRenderDriveClient,
} from '../scripts/decisions-render.js';

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Load the plugin-data .env (or cwd in dev), then the canopy per-turn env file,
// so atoms can read process.env.ACE_DRIVE_ROOT_FOLDER_ID and other ACE config.
// One bootstrap shared by every ACE server (lib/load-plugin-env.ts). Must run
// before any code that reads from process.env.
bootstrapServerEnv('ace-gdrive', import.meta.url);

// Scopes this server needs on ace@'s Google token (checked against
// ~/.canopy/google-token/ace.json, which carries all of them): drive, documents,
// presentations, spreadsheets, forms.body, forms.responses.readonly.

// ============================================================================
// Auth
// ============================================================================

// ACE signs in AS ace@dimagi-ai.com with the token canopy keeps for the agent's
// own Google login (`canopy cred google-token`) — no service-account key, no
// fallback (ace#3310). Construction never touches the token, so the module
// stays importable in tests that inject mocked Drive clients; the token is read
// (and renewed when under 5 minutes remain) on each request.
const auth = new AceGoogleAuth();
const sheets = google.sheets({ version: 'v4', auth });
const drive = google.drive({ version: 'v3', auth });
const docs = google.docs({ version: 'v1', auth });
const slides = google.slides({ version: 'v1', auth });
const forms = google.forms({ version: 'v1', auth });

// ============================================================================
// Helper
// ============================================================================

// Shared result helpers (mcp/lib/tool-error.ts). `error` keeps the historical
// `Error: <msg>` text and now also sets `isError: true` — before, every handled
// gdrive failure reported as a success to any client that reads the flag.
function result(data: unknown) {
  return ok(data);
}

function error(msg: string) {
  return fail(msg);
}

/**
 * Pre-flight: verify the parent folder lives on a Shared Drive.
 *
 * Service Accounts have zero My-Drive storage quota. A `files.create` with a
 * My-Drive parent (or no parent) silently lands in the SA's My-Drive root,
 * and every subsequent file write into that folder fails with the misleading
 * error "The user's Drive storage quota has been exceeded." Catching this at
 * the create-call boundary turns a class of silent corruption into a typed,
 * actionable failure.
 *
 * On a Shared Drive, every file/folder has a non-empty `driveId` (the Shared
 * Drive's ID). On My Drive, `driveId` is absent. That single field is the
 * canonical signal — no scope checks, no quota probes, no second API call
 * beyond the one `files.get`.
 *
 * Inflight-dedupe + 30s TTL cache (added 2026-05-10, perf lens). When N
 * parallel writes target the same parent — common for run-folder bootstrap
 * (run_state.yaml + inputs-manifest.yaml often go into the same
 * `runs/<run-id>/` parent in one batched message) — the first
 * caller's probe populates the inflight slot; concurrent callers await the
 * same promise instead of firing N redundant `files.get` round-trips. After
 * the probe resolves, an `ok: true` result is cached for 30s so a follow-up
 * write a few seconds later also short-circuits. `ok: false` results are
 * NOT cached (transient errors must re-probe; My-Drive misconfig is a
 * one-shot failure that halts the run anyway).
 */
type ProbeResult = { ok: true } | { ok: false; message: string };
/**
 * Default ceiling on how many characters `drive_read_file` will hand back
 * inline, i.e. into the calling model's context.
 *
 * Deliberately conservative. The failure that motivated the cap returned
 * 68,470 characters across only 6 lines — content that tokenizes far worse
 * than prose (~2.7 chars/token rather than ~4), so a char budget that looks
 * safe for prose can still blow a token budget. 40,000 chars is ~16k tokens
 * even at that bad ratio, and every routine ACE read (run_state.yaml, a PDD,
 * a verdict file) sits well under it, so the cap effectively only fires where
 * the read was already broken.
 *
 * NOT enforced inside `handleReadFile` unless the caller passes `maxChars` —
 * the in-process callers (validate_run_state, classify_phase_writeback,
 * verify_phase_products, update_yaml_file, render_decisions_log) parse content
 * server-side and never spend model context on it, so capping them would be
 * a pure regression.
 */
export const DEFAULT_INLINE_MAX_CHARS = 40_000;

const sharedDriveProbeCache = new Map<string, { result: ProbeResult; expires: number }>();
const sharedDriveProbeInflight = new Map<string, Promise<ProbeResult>>();
const SHARED_DRIVE_PROBE_TTL_MS = 30_000;

/**
 * Test-only: clear the inflight + TTL caches so unit tests with shared
 * parentFolderIds don't leak state across `it` blocks. Production callers
 * must not invoke this — the caches are correctness-preserving (single
 * source of truth: live Drive API), they just amortize the probe cost
 * across concurrent or near-concurrent writes to the same parent.
 */
export function __resetSharedDriveProbeCacheForTests(): void {
  sharedDriveProbeCache.clear();
  sharedDriveProbeInflight.clear();
}

async function assertParentOnSharedDrive(
  parentFolderId: string,
  driveClient: typeof drive = drive,
): Promise<ProbeResult> {
  // Fresh-cache hit: short-circuit. Only `ok: true` is ever cached.
  const cached = sharedDriveProbeCache.get(parentFolderId);
  if (cached && cached.expires > Date.now()) {
    return cached.result;
  }

  // Inflight-dedupe: if another caller is already probing this parent, await
  // the same promise. The cache key is the parentFolderId — different parents
  // probe independently. Module-level Maps persist across MCP tool calls; this
  // is the inflight pool for the whole stdio session.
  const inflight = sharedDriveProbeInflight.get(parentFolderId);
  if (inflight) {
    return inflight;
  }

  const probe = (async (): Promise<ProbeResult> => {
    try {
      const meta = await driveClient.files.get({
        fileId: parentFolderId,
        fields: 'id, name, driveId, mimeType',
        supportsAllDrives: true,
      });
      if (meta.data.mimeType !== 'application/vnd.google-apps.folder') {
        return { ok: false, message: `Parent ${parentFolderId} is not a folder (mimeType: ${meta.data.mimeType}).` };
      }
      if (!meta.data.driveId) {
        return {
          ok: false,
          message:
            `Parent folder "${meta.data.name}" (${parentFolderId}) is in My Drive, not on a Shared Drive. ` +
            `Service Accounts have zero My-Drive quota; any file create here would fail with "user storage quota exceeded". ` +
            `Move the folder onto a Shared Drive (or set ACE_DRIVE_ROOT_FOLDER_ID to a folder that already lives on one) and re-run.`,
        };
      }
      return { ok: true };
    } catch (e: any) {
      return { ok: false, message: `Could not resolve parent folder ${parentFolderId}: ${e.message}` };
    }
  })();

  sharedDriveProbeInflight.set(parentFolderId, probe);
  try {
    const result = await probe;
    if (result.ok) {
      sharedDriveProbeCache.set(parentFolderId, { result, expires: Date.now() + SHARED_DRIVE_PROBE_TTL_MS });
    }
    return result;
  } finally {
    sharedDriveProbeInflight.delete(parentFolderId);
  }
}

// ============================================================================
// MCP Server
// ============================================================================

const server = new McpServer({
  name: 'ace-gdrive',
  version: '0.2.0',
});

// Session identity (canopy#850): act as ACE only when `canopy cred check --agent ace`
// allows it — checked lazily at the first tool call, never a fallback to the bundled
// credentials. Installed before any other wrapper so it is the outermost layer.
installIdentityGate(server as never, createIdentityGate({ hint: DRIVE_REFUSAL_HINT }));
// Shared error boundary (mcp/lib/tool-error.ts): a throw becomes a structured
// isError result. Inside the identity gate, outside the tenancy guard.
installToolErrorGuard(server, { serverModuleUrl: import.meta.url });
// Tenancy guard (Drive half): a session bound to an opp writes only inside its
// folder. Must run before the first registration.
installDriveTenancyGuard(server as never, googleDriveLookup(drive as never));

/**
 * Sheets / Docs / Slides / Forms read handlers, exported for unit testing
 * with mocked clients. None of those APIs follows a Drive shortcut — handed a
 * shortcut id they answer "Requested entity was not found", which reads as
 * "the file is gone" — and every componentized input under
 * `ACE/<opp>/inputs/` is a shortcut (`idea-to-pdd` routes Sheets and Forms
 * inputs to exactly these atoms). So each read resolves the id through
 * `resolveShortcutTarget` first, the way `drive_read_file` has since #106 and
 * the comments pair has since ace#2375, and echoes which file it actually
 * read. ace#2462. Write atoms deliberately do NOT resolve: following a
 * shortcut on a mutation is a semantic decision, not a mechanical one.
 */
type ShortcutEcho = { requested_file_id: string; shortcut_resolved: boolean };
type ResolveOpts = { sleep?: (ms: number) => Promise<void> };

function shortcutEcho(r: { requestedFileId: string; wasShortcut: boolean }): ShortcutEcho {
  return { requested_file_id: r.requestedFileId, shortcut_resolved: r.wasShortcut };
}

export async function handleSheetsListTabs(
  args: { spreadsheetId: string },
  sheetsClient: typeof sheets = sheets,
  driveClient: typeof drive = drive,
  opts: ResolveOpts = {},
) {
  const resolved = await resolveShortcutTarget(args.spreadsheetId, driveClient, opts);
  const resp = await sheetsClient.spreadsheets.get({
    spreadsheetId: resolved.fileId,
    fields: 'sheets.properties',
  });
  const tabs = resp.data.sheets?.map(s => ({
    sheetId: s.properties?.sheetId,
    title: s.properties?.title,
    rowCount: s.properties?.gridProperties?.rowCount,
    columnCount: s.properties?.gridProperties?.columnCount,
  }));
  return { spreadsheet_id: resolved.fileId, ...shortcutEcho(resolved), tabs };
}

export async function handleSheetsRead(
  args: { spreadsheetId: string; range: string },
  sheetsClient: typeof sheets = sheets,
  driveClient: typeof drive = drive,
  opts: ResolveOpts = {},
) {
  const resolved = await resolveShortcutTarget(args.spreadsheetId, driveClient, opts);
  const resp = await sheetsClient.spreadsheets.values.get({
    spreadsheetId: resolved.fileId,
    range: args.range,
  });
  return {
    spreadsheet_id: resolved.fileId,
    ...shortcutEcho(resolved),
    range: resp.data.range,
    values: resp.data.values,
  };
}

export async function handleSheetsInfo(
  args: { spreadsheetId: string },
  sheetsClient: typeof sheets = sheets,
  driveClient: typeof drive = drive,
  opts: ResolveOpts = {},
) {
  const resolved = await resolveShortcutTarget(args.spreadsheetId, driveClient, opts);
  const resp = await sheetsClient.spreadsheets.get({ spreadsheetId: resolved.fileId });
  return {
    spreadsheet_id: resolved.fileId,
    ...shortcutEcho(resolved),
    title: resp.data.properties?.title,
    locale: resp.data.properties?.locale,
    sheets: resp.data.sheets?.map(s => ({
      title: s.properties?.title,
      sheetId: s.properties?.sheetId,
      rowCount: s.properties?.gridProperties?.rowCount,
      columnCount: s.properties?.gridProperties?.columnCount,
    })),
  };
}

export async function handleSheetsBatchRead(
  args: { spreadsheetId: string; ranges: string[] },
  sheetsClient: typeof sheets = sheets,
  driveClient: typeof drive = drive,
  opts: ResolveOpts = {},
) {
  const resolved = await resolveShortcutTarget(args.spreadsheetId, driveClient, opts);
  const resp = await sheetsClient.spreadsheets.values.batchGet({
    spreadsheetId: resolved.fileId,
    ranges: args.ranges,
  });
  return {
    spreadsheet_id: resolved.fileId,
    ...shortcutEcho(resolved),
    valueRanges: (resp.data.valueRanges ?? []).map(vr => ({ range: vr.range, values: vr.values })),
  };
}

const SHORTCUT_READ_NOTE =
  ' A Drive shortcut id is resolved to its target first (the Sheets/Docs/Slides/Forms APIs do not follow shortcuts); the result echoes `requested_file_id` and `shortcut_resolved`.';

// 1. List sheets (tabs) in a spreadsheet
server.tool(
  'sheets_list_tabs',
  'List all sheet tabs in a Google Spreadsheet. Returns `{spreadsheet_id, requested_file_id, shortcut_resolved, tabs: [{sheetId, title, rowCount, columnCount}]}`.' + SHORTCUT_READ_NOTE,
  { spreadsheetId: z.string().describe('The spreadsheet ID from the URL (a shortcut id is resolved to its target)') },
  async ({ spreadsheetId }) => {
    try {
      return result(await handleSheetsListTabs({ spreadsheetId }));
    } catch (e: any) {
      return error(e.message);
    }
  },
);

// 2. Read a range
server.tool(
  'sheets_read',
  'Read a range of cells from a Google Spreadsheet. Returns `{spreadsheet_id, requested_file_id, shortcut_resolved, range, values}` with rows as arrays.' + SHORTCUT_READ_NOTE,
  {
    spreadsheetId: z.string().describe('The spreadsheet ID (a shortcut id is resolved to its target)'),
    range: z.string().describe('A1 notation range, e.g. "Sheet1!A1:D10" or just "Sheet1"'),
  },
  async ({ spreadsheetId, range }) => {
    try {
      return result(await handleSheetsRead({ spreadsheetId, range }));
    } catch (e: any) {
      return error(e.message);
    }
  },
);

// 3. Write a range
server.tool(
  'sheets_write',
  'Write values to a range in a Google Spreadsheet',
  {
    spreadsheetId: z.string().describe('The spreadsheet ID'),
    range: z.string().describe('A1 notation range, e.g. "Sheet1!A1:D10"'),
    values: z.array(z.array(z.string())).describe('2D array of values to write'),
  },
  async ({ spreadsheetId, range, values }) => {
    try {
      const resp = await sheets.spreadsheets.values.update({
        spreadsheetId,
        range,
        valueInputOption: 'USER_ENTERED',
        requestBody: { values },
      });
      return result({ updatedRange: resp.data.updatedRange, updatedCells: resp.data.updatedCells });
    } catch (e: any) {
      return error(e.message);
    }
  },
);

// 4. Append rows
server.tool(
  'sheets_append',
  'Append rows to the end of a sheet',
  {
    spreadsheetId: z.string().describe('The spreadsheet ID'),
    range: z.string().describe('Sheet name or range to append after, e.g. "Sheet1"'),
    values: z.array(z.array(z.string())).describe('2D array of rows to append'),
  },
  async ({ spreadsheetId, range, values }) => {
    try {
      const resp = await sheets.spreadsheets.values.append({
        spreadsheetId,
        range,
        valueInputOption: 'USER_ENTERED',
        requestBody: { values },
      });
      return result({ updatedRange: resp.data.updates?.updatedRange, updatedRows: resp.data.updates?.updatedRows });
    } catch (e: any) {
      return error(e.message);
    }
  },
);

// 5. Get spreadsheet metadata
server.tool(
  'sheets_info',
  'Get metadata about a Google Spreadsheet (title, locale, sheets).' + SHORTCUT_READ_NOTE,
  { spreadsheetId: z.string().describe('The spreadsheet ID (a shortcut id is resolved to its target)') },
  async ({ spreadsheetId }) => {
    try {
      return result(await handleSheetsInfo({ spreadsheetId }));
    } catch (e: any) {
      return error(e.message);
    }
  },
);

// 6. Batch read multiple ranges
server.tool(
  'sheets_batch_read',
  'Read multiple ranges from a spreadsheet in one call. Returns `{spreadsheet_id, requested_file_id, shortcut_resolved, valueRanges: [{range, values}]}`.' + SHORTCUT_READ_NOTE,
  {
    spreadsheetId: z.string().describe('The spreadsheet ID (a shortcut id is resolved to its target)'),
    ranges: z.array(z.string()).describe('Array of A1 notation ranges'),
  },
  async ({ spreadsheetId, ranges }) => {
    try {
      return result(await handleSheetsBatchRead({ spreadsheetId, ranges }));
    } catch (e: any) {
      return error(e.message);
    }
  },
);

/**
 * `sheets_read_hyperlinks` handler, exported for unit testing with mocked
 * clients. Read-only: one `spreadsheets.get` with grid data narrowed to the
 * three fields a link can live in (ace#2390). Extraction is the pure
 * `extractSheetHyperlinks` in `lib/sheets-hyperlinks.ts`.
 */
export async function handleSheetsReadHyperlinks(
  args: { spreadsheetId: string; range: string },
  sheetsClient: typeof sheets = sheets,
  driveClient: typeof drive = drive,
  opts: ResolveOpts = {},
) {
  const resolved = await resolveShortcutTarget(args.spreadsheetId, driveClient, opts);
  const resp = await sheetsClient.spreadsheets.get({
    spreadsheetId: resolved.fileId,
    ranges: [args.range],
    includeGridData: true,
    fields:
      'sheets(properties(title),data(startRow,startColumn,rowData(values(hyperlink,formattedValue,textFormatRuns,userEnteredValue,userEnteredFormat/textFormat/link))))',
  });
  const links = extractSheetHyperlinks(resp.data);
  return {
    spreadsheet_id: resolved.fileId,
    ...shortcutEcho(resolved),
    range: args.range,
    total: links.length,
    links,
  };
}

// 6b. Read hyperlink TARGETS in a range
server.tool(
  'sheets_read_hyperlinks',
  "Read the hyperlink TARGETS behind cells in a range — what `sheets_read` cannot see, since it returns only the displayed text. Use when a human-maintained sheet carries meaning in the link rather than the label (the Connect LLO Directory joins an org to its EOI on the link behind the text). Read-only.\n\nReturns `{spreadsheet_id, requested_file_id, shortcut_resolved, range, total, links: [{a1, displayText, url, kind}]}`; cells with no link are omitted. `kind` says where the link came from: `cell` (a whole-cell rich-text link), `run` (a link on PART of the cell's text — one entry per linked span, `displayText` is that span), or `formula` (`=HYPERLINK(...)`). All three are covered — `--render FORMULA` and the xlsx-export workaround each see only some of them, and a plain-looking cell can hide a rich-text link." + SHORTCUT_READ_NOTE,
  {
    spreadsheetId: z.string().describe('The spreadsheet ID (a shortcut id is resolved to its target)'),
    range: z.string().describe('A1 notation range, e.g. "\'EOI/RFP\'!J1:J50" or just a sheet name'),
  },
  async ({ spreadsheetId, range }) => {
    try {
      return result(await handleSheetsReadHyperlinks({ spreadsheetId, range }));
    } catch (e: any) {
      return error(e.message);
    }
  },
);

// 7. Create a new tab
server.tool(
  'sheets_create_tab',
  'Create a new tab (sheet) in a Google Spreadsheet',
  {
    spreadsheetId: z.string().describe('The spreadsheet ID'),
    title: z.string().describe('Name for the new tab'),
  },
  async ({ spreadsheetId, title }) => {
    try {
      const resp = await sheets.spreadsheets.batchUpdate({
        spreadsheetId,
        requestBody: {
          requests: [{ addSheet: { properties: { title } } }],
        },
      });
      const props = resp.data.replies?.[0]?.addSheet?.properties;
      return result({ sheetId: props?.sheetId, title: props?.title });
    } catch (e: any) {
      return error(e.message);
    }
  },
);

// 8. List files in a Drive folder
server.tool(
  'drive_list_folder',
  'List files in a Google Drive folder (the first 100 by name; for a larger folder, or to find a file by name anywhere, use `drive_search`)',
  {
    folderId: z.string().describe('The Google Drive folder ID'),
  },
  async ({ folderId }) => {
    try {
      const safeFolderId = folderId.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
      const resp = await drive.files.list({
        q: `'${safeFolderId}' in parents and trashed = false`,
        fields: 'files(id, name, mimeType, modifiedTime, webViewLink, shortcutDetails)',
        orderBy: 'name',
        supportsAllDrives: true,
        includeItemsFromAllDrives: true,
      });
      return result(resp.data.files);
    } catch (e: any) {
      return error(e.message);
    }
  },
);

/**
 * `drive_search`. Signed in as ace@ like every other read, so it can only list
 * files `drive_read_file` may already open. `corpora: 'allDrives'` is ace@'s own
 * files plus the shared drives it is a member of; never `domain`, which would also
 * list files the organisation can find but nobody gave to ACE.
 */
export async function handleDriveSearch(
  args: DriveSearchArgs & { pageSize?: number; pageToken?: string },
  driveClient: typeof drive = drive,
  opts: ResolveOpts = {},
) {
  const q = driveSearchQuery(args);
  const resp = await withTransientRetry(
    () =>
      driveClient.files.list({
        q,
        fields:
          'nextPageToken, incompleteSearch, files(id, name, mimeType, modifiedTime, size, parents, webViewLink, shortcutDetails)',
        // Drive refuses an order together with a full-text search (that one is by relevance).
        ...(args.text?.trim() ? {} : { orderBy: 'modifiedTime desc' }),
        pageSize: args.pageSize ?? 50,
        ...(args.pageToken ? { pageToken: args.pageToken } : {}),
        corpora: 'allDrives',
        supportsAllDrives: true,
        includeItemsFromAllDrives: true,
      }),
    opts,
  );
  const next = resp.data.nextPageToken;
  return {
    query: q,
    files: resp.data.files ?? [],
    has_more: Boolean(next),
    ...(next ? { next_page_token: next } : {}),
    ...(resp.data.incompleteSearch
      ? { warning: 'Drive did not search every shared drive this time, so a file may be missing. Search again, or pass folderId.' }
      : {}),
  };
}

server.tool(
  'drive_search',
  'Search Google Drive by file name (and optionally by words inside the file, folder, or type), across ACE\'s own files and the shared drives it is a member of. Returns id, name, mimeType, modifiedTime, size, parents and link, newest first (by relevance when `text` is given), one page at a time: when `has_more` is true, call again with the same arguments plus `pageToken`. Also the way to list a folder of more than 100 files (`folderId` alone). Read a result with `drive_read_file`, `docs_get_text` (Google Docs with tabs) or `slides_get_text` (Google Slides). Use this instead of calling the Drive web address by hand.',
  {
    name: z.string().optional().describe('Words in the file name, any order, never a phrase (double quotes around them are ignored). Each must match the START of a word in the name (Drive\'s rule): "pov" finds "PovGrad", "grad" does not.'),
    exactName: z.string().optional().describe('The whole file name.'),
    text: z.string().optional().describe('Words inside the file (or its name). Put a phrase in double quotes.'),
    folderId: z.string().optional().describe('Only files directly in this folder (not in its subfolders).'),
    mimeType: z.string().optional().describe('Only this type, e.g. application/vnd.google-apps.presentation, application/vnd.google-apps.document, application/vnd.google-apps.folder, application/pdf.'),
    pageSize: z.number().int().min(1).max(100).optional().describe('Files per page (default 50, at most 100).'),
    pageToken: z.string().optional().describe('`next_page_token` of the page before.'),
  },
  async (args) => {
    try {
      return result(await handleDriveSearch(args));
    } catch (e: any) {
      return error(e.message);
    }
  },
);

const DRIVE_SHORTCUT_MIME = 'application/vnd.google-apps.shortcut';

/**
 * Resolve a Drive shortcut id to the id of the file it points at.
 *
 * Drive's `comments` / `replies` collections do NOT follow shortcuts: handed
 * a shortcut id they answer `File not found: <id>.`, which reads as "the
 * document is gone" or "no comments", not "you passed a shortcut". The read
 * path (`fetchDriveText` / `fetchDriveBinary`) has resolved shortcuts since
 * jjackson/ace#106, so a caller who read a doc through its shortcut id
 * naturally used the same id for its comments — and every componentized
 * input under `ACE/<opp>/inputs/` is a shortcut. ace#2375.
 *
 * Returns the id to actually call with plus what the caller passed, so a
 * handler can echo BOTH and the caller learns which document the threads
 * live on. A non-shortcut id passes through untouched (one extra metadata
 * read, the same cost `drive_read_file` already pays).
 *
 * The metadata lookup is wrapped in `withTransientRetry` — a single 503 on
 * the resolution step must not fail a call that would otherwise succeed.
 */
export async function resolveShortcutTarget(
  fileId: string,
  driveClient: typeof drive = drive,
  opts: { sleep?: (ms: number) => Promise<void> } = {},
): Promise<{ fileId: string; requestedFileId: string; wasShortcut: boolean }> {
  const meta = await withTransientRetry(
    () =>
      driveClient.files.get({
        fileId,
        fields: 'id, mimeType, shortcutDetails',
        supportsAllDrives: true,
      }),
    opts,
  );
  const mimeType = (meta.data as any).mimeType || '';
  if (mimeType !== DRIVE_SHORTCUT_MIME) {
    return { fileId, requestedFileId: fileId, wasShortcut: false };
  }
  const targetId = (meta.data as any).shortcutDetails?.targetId;
  if (!targetId) {
    throw new Error(`shortcut_without_target: Drive shortcut ${fileId} has no target file ID`);
  }
  return { fileId: targetId, requestedFileId: fileId, wasShortcut: true };
}

/**
 * List-comments handler, exported for unit testing with a mocked Drive
 * client. Resolves Drive shortcuts to the same target the read path follows
 * (ace#2375) and echoes both ids in the result.
 */
export async function handleListComments(
  args: { fileId: string; includeResolved?: boolean; maxResults?: number },
  driveClient: typeof drive = drive,
  opts: { sleep?: (ms: number) => Promise<void> } = {},
): Promise<{
  file_id: string;
  requested_file_id: string;
  shortcut_resolved: boolean;
  total: number;
  comments: any[];
}> {
  const { includeResolved = true, maxResults = 100 } = args;
  const resolved = await resolveShortcutTarget(args.fileId, driveClient, opts);
  const resp = await driveClient.comments.list({
    fileId: resolved.fileId,
    pageSize: maxResults,
    fields:
      'comments(id,content,resolved,createdTime,modifiedTime,author/displayName,quotedFileContent/value,anchor,replies(content,createdTime,author/displayName))',
  });
  const all = resp.data.comments ?? [];
  const kept = includeResolved ? all : all.filter((c: any) => !c.resolved);
  return {
    file_id: resolved.fileId,
    requested_file_id: resolved.requestedFileId,
    shortcut_resolved: resolved.wasShortcut,
    total: kept.length,
    comments: kept.map((c: any) => ({
      id: c.id,
      author: c.author?.displayName ?? null,
      created_time: c.createdTime ?? null,
      modified_time: c.modifiedTime ?? null,
      resolved: c.resolved ?? false,
      content: c.content ?? '',
      quoted_text: c.quotedFileContent?.value ?? null,
      anchor: c.anchor ?? null,
      replies: (c.replies ?? []).map((r: any) => ({
        author: r.author?.displayName ?? null,
        created_time: r.createdTime ?? null,
        content: r.content ?? '',
      })),
    })),
  };
}

/**
 * Reply-to-comment handler, exported for unit testing with a mocked Drive
 * client. Same shortcut resolution as `handleListComments` — the two atoms
 * are used as a pair, so a shortcut id that works for the read must work for
 * the reply (ace#2375).
 */
export async function handleReplyToComment(
  args: { fileId: string; commentId: string; content: string; action?: 'resolve' | 'reopen' },
  driveClient: typeof drive = drive,
  opts: { sleep?: (ms: number) => Promise<void> } = {},
): Promise<{
  reply_id: string | null | undefined;
  file_id: string;
  requested_file_id: string;
  shortcut_resolved: boolean;
  comment_id: string;
  action: string | null;
  content: string;
  author: string | null;
  created_time: string | null;
}> {
  const { commentId, content, action } = args;
  const resolved = await resolveShortcutTarget(args.fileId, driveClient, opts);
  const resp = await driveClient.replies.create({
    fileId: resolved.fileId,
    commentId,
    fields: 'id,content,action,createdTime,author/displayName',
    requestBody: action ? { content, action } : { content },
  });
  return {
    reply_id: resp.data.id,
    file_id: resolved.fileId,
    requested_file_id: resolved.requestedFileId,
    shortcut_resolved: resolved.wasShortcut,
    comment_id: commentId,
    action: resp.data.action ?? null,
    content: resp.data.content ?? '',
    author: resp.data.author?.displayName ?? null,
    created_time: resp.data.createdTime ?? null,
  };
}

// 8b. List reviewer comments on a Drive file
server.tool(
  'drive_list_comments',
  "List the comment threads a reviewer left on a Drive file (Docs, Sheets, Slides). ACE publishes the PDD as a Google Doc SO THAT reviewers can comment on it and grants `commenter` for exactly that — this is the atom that reads what they wrote, so a comment no longer depends on a human noticing it and retyping it into `inputs/`.\n\nReturns `{file_id, requested_file_id, shortcut_resolved, total, comments: [{id, author, created_time, modified_time, resolved, content, quoted_text, anchor, replies: [{author, created_time, content}]}]}`.\n\n**Drive shortcuts are resolved transparently**, the same way `drive_read_file` resolves them — Drive's own `comments.list` does NOT follow a shortcut and answers `File not found`, and every componentized input under `ACE/<opp>/inputs/` is a shortcut, so the raw API would fail on exactly the common case. `file_id` is the document the threads actually live on; `requested_file_id` is what you passed, and `shortcut_resolved` says whether they differ. Pass a shortcut id or its target — either works.\n\n**`quoted_text` is the point.** Drive returns the document text the comment is anchored to (`quotedFileContent`), so a caller can bind a comment to the SECTION it sits on rather than guessing from prose. That is what makes it possible to detect a comment contradicting the text it is attached to — the failure mode a hand transcription cannot see, because transcription throws the anchor away.\n\n`resolved: true` marks a thread someone closed in the Drive UI. They are returned by default (`includeResolved`, default true) because a resolved thread is still evidence of what was asked — do not confuse resolved with honoured. Deleted comments are never returned; Drive drops them.\n\nRuns as the service account, which owns the artifacts ACE generates. Verified against a live Shared Drive file: create → list → delete round-trips, and the SA reads comments on its own PDD and Work Order. Note the SA and `ace@dimagi-ai.com` have DIFFERENT grants — `gog drive comments` (the ace@ path) 403s on SA-created files, so use this atom for anything ACE produced.",
  {
    fileId: z.string().describe('The Google Drive file ID to read comments from. A shortcut id is resolved to its target.'),
    includeResolved: z
      .boolean()
      .optional()
      .describe('Include threads marked resolved in the Drive UI. Default true — a resolved thread still records what the reviewer asked for, and "resolved" means someone closed the thread, NOT that the build honoured it.'),
    maxResults: z
      .number()
      .int()
      .min(1)
      .max(100)
      .optional()
      .describe('Max comment threads to return (default 100, the Drive page maximum).'),
  },
  async ({ fileId, includeResolved = true, maxResults = 100 }) => {
    try {
      return result(await handleListComments({ fileId, includeResolved, maxResults }, drive));
    } catch (e: any) {
      return error(e.message);
    }
  },
);

// 8c. Reply to a reviewer comment, optionally resolving the thread
server.tool(
  'drive_reply_to_comment',
  "Post a reply on a Drive comment thread, optionally resolving or reopening it. The write half of `drive_list_comments`, and the step that closes the review loop: a reviewer who commented in place should learn where their comment LANDED without having to ask.\n\n`action: 'resolve'` marks the thread resolved (verified live: Drive returns the reply with `action: resolve` and the comment then reads `resolved: true`). `action: 'reopen'` undoes it. Omit `action` to reply without changing thread state.\n\n**Resolve ONLY after the comment has been written into durable opp-level state** — a feedback record under `ACE/<opp>/feedback/`, or a decision row (an open question for a human is a decision row with `review_ask`). Each run writes a NEW PDD document, so a comment lives on a doc no later run produces: resolving a thread whose substance was not carried forward destroys the only remaining copy. Say in the reply exactly where it landed, so the thread is an audit trail pointing at the durable record rather than the record itself.\n\n**Drive shortcuts are resolved transparently** (same as `drive_list_comments` and `drive_read_file`) — the raw `replies.create` does not follow one. The result echoes `file_id` (the document the thread lives on), `requested_file_id` and `shortcut_resolved`.\n\nRuns as the service account — correct for artifacts ACE generated.",
  {
    fileId: z.string().describe('The Google Drive file ID the comment is on. A shortcut id is resolved to its target.'),
    commentId: z.string().describe('The comment thread id, from `drive_list_comments`.'),
    content: z
      .string()
      .min(1)
      .describe('The reply body. Name WHERE the comment landed (the durable record, question row, or decision id) — not just that it was handled.'),
    action: z
      .enum(['resolve', 'reopen'])
      .optional()
      .describe("Optional. 'resolve' closes the thread, 'reopen' undoes that. Omit to reply without changing state. Only resolve once the substance is in durable opp-level state."),
  },
  async ({ fileId, commentId, content, action }) => {
    try {
      return result(await handleReplyToComment({ fileId, commentId, content, action }, drive));
    } catch (e: any) {
      return error(e.message);
    }
  },
);

// 9. Read a Drive file
server.tool(
  'drive_read_file',
  'Read the text content of a file in Google Drive. Works with Google Docs (exported as plain text), text/* files (markdown, plain text, etc.), and JSON/YAML/XML/CSV variants. Refuses non-text mimetypes (PDF, docx/xlsx/pptx, images, audio, zip) with a typed `unsupported_binary_mimetype` error pointing at `drive_download_binary` — pre-#106-finding-4 the read returned raw binary as a JSON-corrupted string and silently fed garbage into callers. Returns revisionVersion so callers can pair the read with an optimistic-concurrency `ifMatchRevisionId` on `drive_update_file` (read-modify-write without lost updates). Transient 5xx responses are retried internally (3 attempts, 1s/2s/4s backoff).\n\nThree delivery modes — pick by how much of the document you actually need in context:\n\n- Default (no extra args): returns the whole document inline. Refused with a typed `oversized_document` error above 40,000 characters, since a larger result blows the tool-result token budget.\n- `writeToPath` (preferred for large or whole-document reads): writes the full text to that absolute local path and returns `{path, name, mimeType, total_length, revisionVersion}` with NO content — costs zero context regardless of file size. Then grep or read that file, ideally inside a subagent so the content never enters your context at all. Use this whenever you need the whole document, and especially when you only need a fact out of it.\n- `offset`/`limit` (in characters): returns one slice inline plus `{total_length, offset, returned_length, has_more}`. Walk with `offset += returned_length` until `has_more` is false. Note that paging a large document to completion still spends its full size in context — `writeToPath` is cheaper for that; paging is for a bounded peek, e.g. identifying a doc or reading one section.\n\n`writeToPath` cannot be combined with `offset`/`limit` — it always writes the complete document.\n\n`exportAs` (Google Docs only, default `text/plain`) picks the export format. Pass `text/markdown` ONLY to read a human-facing PROSE doc back as markdown — a doc written via `drive_create_doc_from_markdown` round-trips to clean markdown (headings, bold, links, tables), so this is the right way to re-read a partner-edited PDD or training guide and feed the edits back into a run. NEVER pass it for a MACHINE-PARSED doc: ACE stores `run_state.yaml`, `opp.yaml`, `decisions.yaml` and every `*_verdict.yaml` as Google Docs, and Drive\'s markdown exporter escapes markdown-significant characters (`---` becomes `\\---`, `run_id` becomes `run\\_id`), which breaks `update_yaml_file`, `validate_run_state` and every YAML parser downstream. Keep the default for anything you intend to parse. Ignored for non-Docs files (text/*, JSON, YAML), whose stored bytes are returned verbatim either way.\n\nA markdown export embeds every image as a base64 `data:` URI. An INLINE read (default or `offset`/`limit`) replaces those with `[screenshot]` placeholders and reports `images_omitted: {count, chars_removed, chars_before, mime_types, note}`; `total_length` and offsets describe the stripped text. `writeToPath` writes the verbatim export, images included (ace#3278).',
  {
    fileId: z.string().describe('The Google Drive file ID'),
    writeToPath: z
      .string()
      .optional()
      .describe(
        'Optional. Absolute local path to write the full document text to. When set, no content is returned inline (costs zero context regardless of file size) — the response is a {path, total_length} handle you then read or grep locally. Preferred for large files and for whole-document reads. Missing parent directories are created. Mutually exclusive with offset/limit.',
      ),
    offset: z
      .number()
      .int()
      .min(0)
      .optional()
      .describe('Optional. Zero-based CHARACTER index of the first character to return (default 0). Use with limit to page a large document; advance by the returned `returned_length`. An offset past the end returns empty content with has_more=false rather than erroring.'),
    limit: z
      .number()
      .int()
      .min(1)
      .optional()
      .describe('Optional. Max CHARACTERS to return inline (default: to the end of the document). Must be 40,000 or less — a larger slice is refused with oversized_document, so limit cannot be used to bypass the inline budget.'),
    exportAs: z
      .enum(['text/plain', 'text/markdown'])
      .optional()
      .describe('Optional. Export format for NATIVE GOOGLE DOCS. Default text/plain. Use text/markdown only for human-facing prose docs you want back as markdown; it ESCAPES markdown-significant characters, so it corrupts YAML/JSON docs (run_state.yaml, decisions.yaml, verdict files) — keep the default for anything that will be parsed. Ignored for non-Docs files.'),
  },
  async ({ fileId, writeToPath, offset, limit, exportAs }) => {
    try {
      if (writeToPath !== undefined && (offset !== undefined || limit !== undefined)) {
        return error(
          'conflicting_args: writeToPath writes the complete document to disk, so it cannot be combined with ' +
            'offset/limit. Either drop offset/limit to write the whole file, or drop writeToPath to page it inline.',
        );
      }
      if (writeToPath !== undefined) {
        return result(await handleReadFileToDisk({ fileId, writeToPath, exportAs }, drive));
      }
      const r = await handleReadFile(
        { fileId, offset, limit, maxChars: DEFAULT_INLINE_MAX_CHARS, exportAs },
        drive,
      );
      return result(r);
    } catch (e: any) {
      return error(e.message);
    }
  },
);

// 9b. Read a Drive file via personal OAuth (gog CLI fallback)
server.tool(
  'read_personal_drive_doc',
  'Read a Google Drive document via personal OAuth (gog CLI) — fallback for files shared with the human user account but not the ACE service account. The mailbox is config/agent.json `email`; the OAuth client is chosen by `canopy email client` (either fleet client, `canopy` or `canopy-web` — one app; falls back to the declared `gog_client` if canopy cannot answer). There are no env-var fallbacks (ace#1147). If the account has not yet granted Drive scope, the error names the exact `gog login` to re-run. Use only when drive_read_file fails with a permission error. With `format: md`, embedded base64 images are replaced with `[screenshot]` placeholders and reported under `images_omitted` unless `keep_images: true` (ace#3278).',
  {
    file_id: z.string().describe('The Google Drive file ID'),
    format: z.enum(['txt', 'md', 'csv']).optional().describe('Export format for Google Docs/Sheets (default: txt for Docs, csv for Sheets)'),
    keep_images: z.boolean().optional().describe('Optional, md only. Default false: embedded base64 images in a markdown export are replaced with [screenshot] placeholders and reported under images_omitted, because three screenshots alone exceed the tool-result token cap (ace#3278). Pass true to get the verbatim export, payloads included.'),
  },
  async ({ file_id, format, keep_images }) => {
    let account: string;
    let client: string;
    try {
      ({ account, client } = resolveGogIdentity({ repoRoot: PROJECT_ROOT }));
    } catch (e: any) {
      return error(e.message);
    }
    const fmt = format ?? 'txt';
    const tmpFile = path.join(os.tmpdir(), `ace-personal-drive-${process.pid}-${Date.now()}.${fmt}`);
    try {
      const args = [
        'drive', 'download', file_id,
        '--account', account,
        '--client', client,
        '--format', fmt,
        '--out', tmpFile,
        '--no-input',
      ];
      const proc = spawnSync('gog', args, { encoding: 'utf8' });
      if (proc.error) {
        return error(`gog binary not found or not executable: ${proc.error.message}. Install with: brew install steipete/tap/gogcli`);
      }
      // gog can return exit 0 even on 404; check stderr and that the file
      // was actually written.
      const stderr = (proc.stderr || '').trim();
      if (proc.status !== 0 || !fs.existsSync(tmpFile) || fs.statSync(tmpFile).size === 0) {
        // Always point the terminal alternative at `--client canopy`, never
        // the resolved `client` — that can be `canopy-web` (this machine's
        // mailbox connected via the button), and `gog login --client
        // canopy-web` cannot work from a terminal: canopy-web only mints a
        // token via its own button. The full service list matters too — a
        // narrower --services REPLACES the grant and drops other scopes.
        const reauth = `connect via the canopy-web "Connect Google mailbox" button (preferred), or at a terminal: gog login ${account} --client canopy --services gmail,calendar,drive,docs,slides,sheets,forms`;
        return error(
          `gog drive download failed: ${stderr || 'no output written'}. ` +
          `If the error mentions scope/permission/insufficient, re-auth gog with Drive scope: ${reauth}`,
        );
      }
      const raw = fs.readFileSync(tmpFile, 'utf8');
      if (fmt !== 'md' || keep_images) return result({ file_id, format: fmt, content: raw });
      const { content, images_omitted } = omitDataUrisForInlineRead(
        raw,
        'Pass keep_images: true for the verbatim export.',
      );
      return result({ file_id, format: fmt, content, ...(images_omitted ? { images_omitted } : {}) });
    } catch (e: any) {
      return error(e.message);
    } finally {
      try { fs.unlinkSync(tmpFile); } catch {}
    }
  },
);

// 10. Update a Drive file's content
server.tool(
  'drive_update_file',
  'Update the text content of an existing Google Doc in Drive. Use for updating PDDs, summaries, and other docs as ACE skills produce new content. Content comes from exactly ONE of `content` (inline, small updates only — refused above 40,000 chars with a typed `oversized_inline_content` error) or `localFilePath` (preferred for anything large: the server reads the bytes off disk, so a read-modify-write via `drive_read_file writeToPath` → local edit → this call costs ~zero context regardless of file size, and the fileId — and every shared URL — is preserved, unlike `drive_upload_binary`, which mints a new file). Pass `ifMatchRevisionId` (from a prior `drive_read_file`) to opt into optimistic-concurrency CAS — the write is rejected with a typed `revision_conflict` error if another writer changed the file in between, so the caller can re-read and retry without overwriting concurrent edits. Required pattern for any read-modify-write on a shared file (e.g., opp.yaml updates from concurrent /ace:run invocations).',
  {
    fileId: z.string().describe('The Google Drive file ID'),
    content: z.string().optional().describe('The new text content, inline. Small updates only (max 40,000 chars). Provide either this OR localFilePath, not both.'),
    localFilePath: z.string().optional().describe('Absolute path to a local file whose utf-8 content becomes the new file content. Reads directly from disk — avoids passing the whole document through the context window. Provide either this OR content, not both. Mirrors drive_upload_binary\'s param of the same name.'),
    ifMatchRevisionId: z.string().optional().describe('Optional. The revisionVersion returned by the prior drive_read_file. If supplied and the file\'s current revisionVersion no longer matches, the update is rejected with a revision_conflict error instead of overwriting the change.'),
  },
  async ({ fileId, content, localFilePath, ifMatchRevisionId }) => {
    try {
      const newContent = resolveUpdateFileContent({ content, localFilePath });
      // Optimistic concurrency: re-read the file's `version` and compare. Drive's
      // files.update has no native If-Match equivalent, so we do the check
      // server-side here. This narrows but does not eliminate the race; for
      // ACE's concurrent /ace:run scenario the window is one Drive round-trip,
      // small enough that the retry-once strategy in the orchestrator is
      // sufficient.
      if (ifMatchRevisionId) {
        const meta = await withTransientRetry(() =>
          drive.files.get({ fileId, fields: 'version', supportsAllDrives: true }),
        );
        const current = (meta.data as any).version as string | undefined;
        if (current && current !== ifMatchRevisionId) {
          return error(
            `revision_conflict: file ${fileId} revisionVersion is ${current}, expected ${ifMatchRevisionId}. ` +
              `Re-read and retry.`,
          );
        }
      }
      // Upload with the file's OWN type: Drive retypes a plain file to the media
      // part's type, so a fixed text/plain turned text/markdown and text/yaml
      // files into text/plain (ace#2215, ace#2606).
      const typeMeta = await withTransientRetry(() =>
        drive.files.get({ fileId, fields: 'name, mimeType, parents', supportsAllDrives: true }),
      );
      // The name-keyed write guards run here rather than at the top of the
      // handler because this read is UNCONDITIONAL and already paid for — the
      // name comes free with the mimeType. Previously the QA/verdict guards
      // cost their own extra `files.get` and so were gated behind a content
      // sniff (`^skill: …-qa$`), which meant an in-place rewrite of any OTHER
      // state file was checked by nothing at all. That is the hole ace#2866
      // came through: `opp.yaml` was repaired through this atom, and a
      // repair that re-broke the file would have been written silently.
      const fname = String((typeMeta.data as any).name ?? '');
      const writeRefusal =
        qaResultWriteRefusal(fname, newContent) ??
        verdictWriteRefusal(fname, newContent) ??
        rulingStoreWriteRefusal(fname, newContent) ??
        yamlParseWriteRefusal(fname, newContent) ??
        (fname === 'run_state.yaml'
          ? runStatePauseRefusal(fname, (await handleReadFile({ fileId }, drive)).content ?? '', newContent)
          : null);
      if (writeRefusal) return error(writeRefusal);
      // A grade records the hash of what it graded (lib/gate-artifact-hash.ts, ace#3092).
      const body = GATE_FILE.test(fname)
        ? (await stampGateArtifactSha(fname, newContent, ((typeMeta.data as any).parents ?? [])[0], googleRunTreeReader(drive))).text
        : newContent;
      const mediaType = updateFileMediaMimeType((typeMeta.data as any).mimeType);
      const resp = await withTransientRetry(() => drive.files.update({
        fileId,
        media: { mimeType: mediaType, body },
        fields: 'id, name, mimeType, modifiedTime, version',
        supportsAllDrives: true,
      }));
      return result({
        id: resp.data.id,
        name: resp.data.name,
        mimeType: (resp.data as any).mimeType,
        modifiedTime: resp.data.modifiedTime,
        revisionVersion: (resp.data as any).version,
      });
    } catch (e: any) {
      return error(e.message);
    }
  },
);

// 10a. Patch a YAML file server-side (read+merge+CAS-write in one call)
server.tool(
  'update_yaml_file',
  'Patch a YAML-content Google Doc in one MCP call: the server reads the current content + revisionVersion, parses it as YAML (treating empty/missing as `{}`), merges `patch` into the existing YAML, serializes back to YAML, and writes with optimistic-concurrency. On a `revision_conflict` (a concurrent writer landed between read and write) the call retries once with the freshly-observed revision. Three merge modes — pick one based on what you\'re patching. **In ALL THREE, an array value is REPLACED wholesale, never merged or appended (ace#1467)** — build the whole list and write it once:\n\n- `shallow` (default): `patch[k]` *replaces* `base[k]` for every top-level key `k`. Predictable, matches the historical behavior. Use for whole-subtree updates (e.g., `connect: { opportunity_id: 2, status: "active" }` to fully overwrite the `connect:` block).\n\n- `two-level`: for top-level keys whose value is a plain object on BOTH sides, the merge recurses one level — child keys from `patch[k]` are merged into `base[k]` (with `patch` winning on conflicts), preserving sibling child keys. For non-object values (strings, numbers, arrays) and for keys present on only one side, the behavior is identical to `shallow`. Use for incremental run_state.yaml writes where each phase agent owns one entry under `phases:` / `gates:` and must not clobber sibling entries written by other phases.\n\n- `deep`: recurses at EVERY depth for object-valued keys, so a partial nested patch preserves siblings at all levels. This is the right default for incremental run_state.yaml writes. Note the array rule above: `deep` does not deep-merge lists.\n\nUse this tool for run_state.yaml / opp.yaml updates instead of pairing drive_read_file + drive_update_file by hand: it saves one round-trip per state transition AND keeps the EXISTING file content out of the model context — you send only what you are writing, never the parts you are leaving alone.\n\n**That is not the same as "the model only sends the diff", and the gap is the array rule above (ace#2184).** An ADD is a real diff. REMOVING one element from a list is not: since arrays are replaced wholesale, the payload for deleting one entry is every SURVIVING entry, retyped. On `phases.<phase>.residuals` that is kilobytes of load-bearing prose — payment predicates, XPath carrying `!=` and `concat(...)` — routed back out through the model for nothing. So the patch comes from exactly ONE of `patch` (inline) or `localFilePath` (an absolute path to a local file holding ONE JSON object, which the server reads off disk — ~zero context regardless of size, the same handle under the same name as `drive_update_file`, `drive_upload_binary` and `drive_create_file`). To drop a list element: build the filtered array with a script, write it to a file, pass the path. The survivors never enter the context window and cannot be corrupted in transit. A file that is not parseable JSON, or whose top level is not an object, is refused with `invalid_patch_file` naming the path — never merged as an empty patch. For arbitrary text files use drive_update_file instead.\n\n**Two UNCONDITIONAL write-time guards run on any patch carrying `phases.*`, neither opt-in.** (1) A phase `status` outside the enum is refused with `INVALID_PHASE_STATUS` (ace#992). (2) On a file named `run_state.yaml`, a patch flipping a phase to `done` (or the legacy synonym `complete`) while that phase\'s manifest-required artifacts are ABSENT from the run folder is refused with `PHASE_ARTIFACTS_INCOMPLETE`, which names every missing path and the `producedBy` skill that makes it. No Drive write happens on either refusal. Two legal ways forward from the second: ship the artifacts (dispatch each `producedBy`, then retry), or write `status: partial` with a verdict naming the gap — `partial` is TERMINAL, does not halt downstream phases, and is deliberately ungated. Required-ness is `lib/artifact-manifest.ts`, evaluated by the same `verifyPhaseArtifacts` the boundary fence\'s `verify_phase_artifacts` uses, so the gate and the fence cannot disagree. ace#2174, the regression of ace#892 — which shipped this same requirement as prose in a phase agent plus two manifest rows, and did not hold.\n\n**A pause of the run is not written here.** On a file named `run_state.yaml`, a patch that changes `paused`, or gives `run_status` or the status of an `owner_change` a value that is not on a short fixed list (`lib/run-pause.ts::RUN_STATUS_VALUES`: running, in_progress, acknowledged, applied, done ...), is refused with `PAUSE_BY_COMMAND_ONLY`: call `pause_run` / `resume_run`, and put free text in a `note`.',
  {
    fileId: z.string().describe('The Google Drive file ID of the YAML doc'),
    patch: z.record(z.string(), z.unknown()).optional().describe('Object whose top-level keys are merged into the existing YAML per `merge`, inline. With `merge: "shallow"` (default) each top-level key fully replaces its base counterpart; with `merge: "two-level"` object-valued top-level keys merge one level deeper, preserving sibling child keys. Provide either this OR localFilePath, not both.'),
    localFilePath: z.string().optional().describe('Absolute path to a local file holding ONE JSON object, whose top-level keys become the patch. The server reads and parses it off disk — the payload never passes through the context window, regardless of size. Provide either this OR patch, not both. Mirrors drive_update_file\'s / drive_upload_binary\'s / drive_create_file\'s param of the same name. Reach for it whenever the payload is large or byte-fidelity matters, and ALWAYS when removing one element from an array: arrays are replaced wholesale (ace#1467), so the inline form makes you retype every surviving element (ace#2184). A file that is not parseable JSON, or that parses to an array/scalar/null, is refused with `invalid_patch_file` naming the path — no Drive read or write happens, and a malformed file is never silently merged as `{}`.'),
    merge: z.enum(['shallow', 'two-level', 'deep']).optional().describe('Merge strategy. Defaults to `shallow` (top-level replace) for back-compat. `two-level` merges ONE level deep (top-level-key children preserved, grandchildren replaced wholesale) — use it ONLY when you resend a phase\'s COMPLETE child block. `deep` recursively merges OBJECT keys at every depth (preserves sibling keys at all levels) — use it when patching a nested path like `phases.<phase>.steps.<step>` or `phases.<phase>.products.<block>` without resending the whole phase block. **ARRAYS ARE REPLACED WHOLESALE UNDER EVERY MODE, `deep` INCLUDED** — recursion only happens when the value is a plain object on both sides, so an array-valued key (e.g. `phases.<phase>.residuals`) is ASSIGNED, not merged or appended. To change one element of a list, read the list, build the full intended array, and write that array once (ace#1467). Prefer `deep` for incremental run_state.yaml writes: it eliminates the lost-update footgun where a partial `two-level` phase-child patch silently dropped the rest of the block (jjackson/ace#572).'),
    validateAs: z.object({
      kind: z.literal('phase-products'),
      phase: z.string().describe('The phase whose products block this patch writes (e.g. "connect-setup", "qa-and-training").'),
    }).optional().describe('Opt-in contract guard for a phase-products write. When set, the server validates `patch.phases.<phase>.products` against the single-source schema (`lib/phase-products-schema.ts` — the same contract ace-web\'s summary page reads) BEFORE the Drive merge, and rejects the call with `INVALID_PHASE_PRODUCTS` + the offending field if the shape drifted (wrong nesting like `products.opportunity` vs `products.connect.opportunity`, a malformed URL, or an unrecognized product block). No Drive write happens on rejection. Phase agents SHOULD pass this on every `phases.<phase>.products` write-back so summary-page drift fails loud at the source (jjackson/ace#705).'),
    ifMatchRevisionId: z.string().optional().describe('Optional caller-side compare-and-swap. The revisionVersion from YOUR prior `drive_read_file` of this doc. When supplied, the server refuses with `revision_conflict` (nothing written, NO automatic retry) if the doc has changed since that read — use it when the patch is a DECISION made from what you read, e.g. a phase dispatch claim (`lib/phase-dispatch-claim.ts`, ace#3352), where re-merging onto a newer document would overwrite another writer\'s claim. Without it the atom re-reads and merges onto whatever is current. Drive has no native compare-and-swap: the check is the server\'s own read, so a writer landing between that read and the write (one Drive round-trip, sub-second) is still not detected.'),
  },
  async ({ fileId, patch, localFilePath, merge, validateAs, ifMatchRevisionId }) => {
    try {
      const resolvedPatch = resolveYamlPatch({ patch, localFilePath });
      const r = await handleUpdateYamlFile({ fileId, patch: resolvedPatch, merge, validateAs, ifMatchRevisionId }, drive);
      return result(r);
    } catch (e: any) {
      return error(e.message);
    }
  },
);

// 10b. Pause a run, and resume it (lib/run-pause.ts)
server.tool(
  'pause_run',
  'Pause a run: somebody wants it to stop and wait. Writes the one `paused` block `{by, reason, since, lifted: null}` in its run_state.yaml, which every reader goes by; `update_yaml_file` refuses a pause written any other way. Already paused: nothing is written and the pause on record is returned (`changed: false`). A finished run is refused. It stops no session: after it, dispatch nothing more for the run. To stop after a named phase instead, use `operator_stop_after_phase`.',
  {
    fileId: z.string().describe('The Google Drive fileId of run_state.yaml.'),
    by: z.string().describe('Who paused it: the email of the person who asked.'),
    reason: z.string().describe('Why, and what it waits for, in one line.'),
  },
  async (args) => {
    try {
      return result(await handlePauseRun(args));
    } catch (e: any) {
      return error(e.message);
    }
  },
);

server.tool(
  'resume_run',
  'Lift the pause on a run, only when somebody who may steer it says so. Writes `lifted: {at, by}` in the `paused` block of its run_state.yaml; a pause in an old spelling is moved into the block as lifted. A run that is not paused is left as it is (`changed: false`). It starts nothing: go on with `/ace:run <opp>/<run-id>`.',
  {
    fileId: z.string().describe('The Google Drive fileId of run_state.yaml.'),
    by: z.string().describe('Who said to resume it: their email.'),
  },
  async (args) => {
    try {
      return result(await handleResumeRun(args));
    } catch (e: any) {
      return error(e.message);
    }
  },
);

// 11. Create a file in Google Drive
server.tool(
  'drive_create_file',
  'Create a new Google Doc in Drive with the given name and content, inside the given parent folder. Content comes from exactly ONE of `content` (inline) or `localFilePath` (the server reads the utf-8 bytes off disk, so the write costs ~zero context regardless of file size — mirrors `drive_update_file` and `drive_upload_binary`, which take the same param under the same name). Prefer `localFilePath` above roughly **40,000 characters** \u2014 measured 2026-09-02 over the live Drive corpus (1,572 text artifacts, 20 opps, 49 runs; p95 = 29,772 chars, p99 = 60,671), 3.5% of what ACE writes clears that and those are its PRIMARY artifacts: the PDD (71 KB), test prompts (60 KB), the solicitation draft + published (52 KB), the training-deck spec (56 KB), the deep OCS transcript (224 KB). No ceiling is ENFORCED here. It was sequenced behind converting the producers that legitimately write above it (ace#1907); that conversion SHIPPED in ace#1918 \u2014 every measured >40,000-char producer now passes `localFilePath`, pinned by test/skills/large-artifact-localfilepath.test.ts \u2014 so what is left is the decision to turn the refusal on, not a working phase it would break (ace#1780). Read the number as where inline stops being reasonable, not as a limit that will stop you. `localFilePath` is also REQUIRED in spirit for a companion write that must be byte-identical to another call\'s payload: point BOTH calls at the same local file and the two copies are identical by construction rather than by diligence (ace#1780 — `idea-to-pdd` steps 6/6b write a ~52 KB PDD twice with nothing verifying the two emissions match). By default, find-or-update: if a same-name file already exists under the parent (non-trashed), its content is replaced with `content` and its id is returned — no duplicate is created. Pass `findOrCreate:false` to force a new sibling. **A reuse REPLACES content, and it now reports what it replaced (ace#2338).** The result carries `displaced: {revisionVersion, modifiedTime, ageSeconds, lastModifiedBy, note}` describing the content that was overwritten — because `reused:true` alone is equally true for \'I re-wrote my own draft\' and \'I destroyed a different agent\'s artifact\'. (Measured: an INDEPENDENT `solicitation-create-eval` verdict, 9.17, replaced by the producer\'s own self-eval, 8.86, because the producer believed the dispatched grader had stalled and ran the rubric inline.) READ `displaced` — an `ageSeconds` of seconds on a file you thought did not exist is another writer\'s work, and its revision history is the recovery path. Authorship itself is NOT knowable here: every ACE Drive write uses one service account, so `lastModifiedBy` is the same principal for every writer — which is why this reports rather than refuses. To make a collision fail loudly instead, pass `expectAbsent: true`. **This atom ALWAYS creates a Google Doc, and it does not preserve bytes.** `text/plain; charset=utf-8` is the MEDIA type the body is decoded with on the way in (the charset hint is what makes em-dashes, accents and smart quotes decode correctly) — it is NOT the created file\'s type. The file lands as `application/vnd.google-apps.document`, so Drive\'s importer turns `#`, `**`, `>` and pipe tables into heading styles, bold runs and native tables, and a read-back returns styled text rather than the markdown you sent. That is fine for YAML and prose artifacts (readers export text and parse) and WRONG for any artifact whose purpose is byte preservation — a `.source.md` companion, most of all. For those use **`drive_upload_binary`** with `mimeType: "text/markdown"`, which uses Drive\'s media-upload path and lands the file as its native type. Passing `mimeType` here is REFUSED rather than silently ignored, and the refusal names that call (ace#1991). The parent MUST be a folder on a Shared Drive — Service Accounts have zero My-Drive quota, so files created in My Drive fail with a misleading "user storage quota exceeded" error. Used by ACE skills (idea-to-pdd, pdd-to-learn-app, etc.) to write artifacts to opportunity folders.',
  {
    name: z.string().describe('Name for the new file'),
    content: z.string().optional().describe('Text content for the file, inline. Provide either this OR localFilePath, not both.'),
    localFilePath: z.string().optional().describe('Absolute path to a local file whose utf-8 content becomes the file content. Reads directly from disk — avoids passing the whole document through the context window. Provide either this OR content, not both. Mirrors drive_update_file\'s and drive_upload_binary\'s param of the same name.'),
    parentFolderId: z.string().min(1).describe('Required. Parent folder ID — MUST be a folder on a Shared Drive (the MCP verifies this before writing).'),
    findOrCreate: z.boolean().optional().describe('When true (default), reuse an existing same-name file under the parent and overwrite its content; otherwise always create a new sibling. Default: true. Set to false only when you specifically want a separate sibling each call.'),
    expectAbsent: z.boolean().optional().describe('Assert that NO same-name file exists under the parent. When true and one does, the call is REFUSED with its id, revision, modifiedTime and age, and NOTHING is written — instead of silently replacing whatever another writer put there (ace#2338). Pass it whenever you believe you are the FIRST author of this artifact, most of all on a fallback/recovery path that concluded an earlier producer had stalled: that is exactly the belief that was wrong when an independent -eval verdict was overwritten by the producer\'s own self-eval. Default: false. Orthogonal to findOrCreate — this is an assertion about the NAME, so it is checked even with findOrCreate:false.'),
    mimeType: z.string().optional().describe("Accepted ONLY as 'application/vnd.google-apps.document' (this atom's sole outcome). Any other value is REFUSED with the drive_upload_binary call that does what you meant. Declared solely so a mistaken `mimeType: 'text/markdown'` fails loudly instead of being dropped by the schema — six skills carried that unsatisfiable instruction and every one silently produced a second Google Doc (ace#1991)."),
  },
  async ({ name: fileName, content: fileContent, localFilePath, parentFolderId, findOrCreate, expectAbsent, mimeType }) => {
    try {
      assertCreateFileMimeType(mimeType, { name: fileName, parentFolderId, localFilePath });
      const resolved = resolveInlineOrLocalFile({
        atom: 'drive_create_file', inlineParam: 'content',
        inline: fileContent, localFilePath,
      });
      const qaRefusal =
        qaResultWriteRefusal(fileName, resolved) ??
        verdictWriteRefusal(fileName, resolved) ??
        rulingStoreWriteRefusal(fileName, resolved) ??
        yamlParseWriteRefusal(fileName, resolved);
      if (qaRefusal) return error(qaRefusal);
      // A grade records the hash of what it graded (lib/gate-artifact-hash.ts, ace#3092).
      const body = GATE_FILE.test(fileName)
        ? (await stampGateArtifactSha(fileName, resolved, parentFolderId, googleRunTreeReader(drive))).text
        : resolved;
      const r = await handleCreateFile({ name: fileName, content: body, parentFolderId, findOrCreate, expectAbsent }, drive);
      return result(r);
    } catch (e: any) {
      return error(e.message);
    }
  },
);

// 11a. Create a new Google Doc from markdown content, using Drive's native conversion
server.tool(
  'drive_create_doc_from_markdown',
  'Create a new Google Doc by uploading markdown content and letting Drive natively convert it to a styled Google Doc. Drive interprets `# `/`## `/`### ` as Heading 1/2/3 (so the Docs outline sidebar works), `**bold**` and `*italic*` as native runs, `[text](url)` as hyperlinks, `-`/`*` lists as native bullets, fenced ``` blocks as monospace, and pipe tables as native tables. Use this instead of `drive_create_file` whenever you want a rendered gdoc — `drive_create_file` uploads as `text/plain` and the markdown markers remain literal characters. Same find-or-create semantics: by default reuses any same-name file under the parent (default true), and a reuse reports `displaced: {revisionVersion, modifiedTime, ageSeconds, lastModifiedBy, note}` naming the content it replaced (ace#2338); pass `expectAbsent: true` to refuse the write instead when you believe you are the first author. Every write is READ BACK: the response carries `readBackChars` (the Doc\'s plain-text length after import), and a write whose markdown had text but whose Doc reads back empty is REFUSED with `DOC_IMPORT_EMPTY` rather than reported as success (ace#2592). The parent MUST live on a Shared Drive — same Service Account quota constraint as `drive_create_file`.\n\nThe body comes from exactly ONE of `markdown` (inline) or `localFilePath` (the server reads the utf-8 bytes off disk, so the write costs ~zero context regardless of document size — mirrors `drive_update_file` and `drive_upload_binary`, which take the same param under the same name). Prefer `localFilePath` above roughly **40,000 characters** (measured 2026-09-02 over the live Drive corpus: p95 = 29,772 chars, p99 = 60,671, and 3.5% of 1,572 text artifacts clear 40,000 \u2014 the PDD, the test prompts and the solicitation documents among them. No ceiling is enforced here; it was sequenced behind converting the producers that write above it, and that conversion shipped \u2014 ace#1907, ace#1918). A ~52 KB PDD emitted inline costs ~13k output tokens, and `idea-to-pdd` steps 6/6b require that document to be written TWICE — once rendered here and once as a `.source.md` companion via `drive_create_file` — with nothing verifying the two emissions match (ace#1780). Point both calls at the SAME local file and byte-identity is a property of the calls rather than of the author\'s diligence, which is what makes `run-surface-audit`\'s DOC-FIDELITY check meaningful.',
  {
    name: z.string().describe('Name for the new Google Doc'),
    markdown: z.string().optional().describe('Markdown body, inline. Drive converts: # → H1, ## → H2, ### → H3, **bold**, *italic*, [text](url), -/* lists, ```code```, | tables |. Smart quotes / em-dashes / accents round-trip cleanly via UTF-8. Provide either this OR localFilePath, not both.'),
    localFilePath: z.string().optional().describe('Absolute path to a local file whose utf-8 markdown becomes the document body. Reads directly from disk — avoids passing the whole document through the context window. Provide either this OR markdown, not both. Mirrors drive_update_file\'s and drive_upload_binary\'s param of the same name. Pair it with drive_create_file\'s localFilePath pointing at the SAME file to make a rendered doc and its .source.md companion byte-identical by construction (ace#1780).'),
    parentFolderId: z.string().min(1).describe('Required. Parent folder ID — MUST be a folder on a Shared Drive.'),
    findOrCreate: z.boolean().optional().describe('When true (default), reuse an existing same-name file under the parent and overwrite its content; otherwise always create a new sibling. Default: true.'),
    expectAbsent: z.boolean().optional().describe('Assert that NO same-name file exists under the parent. When true and one does, the call is REFUSED with its id, revision, modifiedTime and age, and NOTHING is written (ace#2338). Same semantics as drive_create_file\'s parameter of the same name. Default: false.'),
  },
  async ({ name: fileName, markdown, localFilePath, parentFolderId, findOrCreate, expectAbsent }) => {
    try {
      const resolved = resolveInlineOrLocalFile({
        atom: 'drive_create_doc_from_markdown', inlineParam: 'markdown',
        inline: markdown, localFilePath,
      });
      const r = await handleCreateDocFromMarkdown({ name: fileName, markdown: resolved, parentFolderId, findOrCreate, expectAbsent }, drive);
      return result(r);
    } catch (e: any) {
      return error(e.message);
    }
  },
);

// 11b. Copy an existing Drive file server-side
server.tool(
  'drive_copy_file',
  'Copy an existing Google Drive file server-side into a parent folder, optionally with a new name. Wraps Drive\'s native files.copy(), so a Google Doc copy stays a Google Doc, a markdown copy stays markdown, etc. — preserves mimeType and content without ferrying bytes through the model. Use this instead of drive_read_file + drive_create_file whenever the goal is "copy file X to folder Y" — it saves a full content round-trip (~6KB+ per PDD-sized doc and ~minutes of model serialization latency). The destination parent MUST live on a Shared Drive — same Service Account quota constraint as drive_create_file.',
  {
    sourceFileId: z.string().describe('The Drive file ID to copy from'),
    parentFolderId: z.string().min(1).describe('Required. Destination folder ID — MUST be a folder on a Shared Drive (the MCP verifies this before writing).'),
    name: z.string().optional().describe('Optional name for the copy (defaults to the source file\'s name).'),
  },
  async ({ sourceFileId, parentFolderId, name: copyName }) => {
    try {
      const guard = await assertParentOnSharedDrive(parentFolderId);
      if (!guard.ok) return error(guard.message);
      const requestBody: Record<string, unknown> = { parents: [parentFolderId] };
      if (copyName) requestBody.name = copyName;
      const resp = await drive.files.copy({
        fileId: sourceFileId,
        requestBody,
        fields: 'id, name, mimeType, webViewLink',
        supportsAllDrives: true,
      });
      return result({
        id: resp.data.id,
        name: resp.data.name,
        mimeType: resp.data.mimeType,
        webViewLink: resp.data.webViewLink,
      });
    } catch (e: any) {
      return error(e.message);
    }
  },
);

// 11b. Upload a binary file (PNG, PDF, audio, etc.) to Google Drive
server.tool(
  'drive_upload_binary',
  'Upload a file to Google Drive inside the given parent folder, landing it as its NATIVE type. Binaries (PNG, JPG, PDF, audio, video, CCZ) and — despite the name — **TEXT whose bytes must survive**: `text/markdown`, `text/csv`, `application/json`. This is the atom for every `*.source.md` companion, because `drive_create_file` always converts to a Google Doc and loses the markdown markers (ace#1991); `drive_read_file` reads a `text/*` file back verbatim via alt=media rather than as a Doc export, which is what makes `run-surface-audit`\'s DOC-FIDELITY comparison meaningful. Pair `localFilePath` here with `localFilePath` on the step-6 render, pointed at the SAME local file, and the published doc and its source companion are identical by construction (ace#1780). Accepts content via base64 string (contentBase64) OR a local file path (localFilePath) — use localFilePath for large files like videos to avoid passing megabytes through the context window. The MCP uses Drive\'s media-upload path with the supplied mime type, so the file lands as its native type (NOT auto-converted to a Google Doc — that\'s what `drive_create_file` is for). Pass `shareAnyoneWithLink: true` to atomically grant `role: reader` to `type: anyone` on the new file. By default, find-or-create: a same-name non-folder sibling under the parent has its BYTES REPLACED and keeps its id, so a corrected re-upload does not leave two files the name-matching `verify_phase_artifacts` fence would both count as present (dimagi-internal/ace#1324); pass `findOrCreate:false` to force a new sibling. **Reuse is conditional on the TYPE matching (ace#2102).** A Drive media update cannot RETYPE a file: uploading `text/markdown` into a same-name file that is already a Google Doc used to re-run the bytes through the Docs importer, return 200, and leave a Doc with every `#`/`**`/list marker converted away — which is how the ace#1991 `.source.md` fix reverted on the second run of any phase (a *create* is not an *update*). When the existing file\'s type differs from `mimeType`, that file is moved to the bin and a new one is created at the requested type; the response then carries `replacedMismatchedType: {from, to, trashedFileId}`, so the swap — and the new id — are visible rather than silent. The parent MUST be a folder on a Shared Drive.',
  {
    name: z.string().describe('Name for the new file (include the extension — e.g., "screen-01.png", not "screen-01")'),
    contentBase64: z.string().optional().describe('File content, base64-encoded. Provide either this OR localFilePath, not both.'),
    localFilePath: z.string().optional().describe('Absolute path to a local file to upload. Reads directly from disk — avoids passing large binaries through the context window. Provide either this OR contentBase64, not both.'),
    mimeType: z.string().describe('MIME type the file LANDS AS. Common ACE values: "image/png", "image/jpeg", "application/pdf", "audio/mpeg", "video/mp4", "application/zip" (CCZ), and for byte-preserving text: "text/markdown", "text/csv", "application/json".'),
    parentFolderId: z.string().min(1).describe('Required. Parent folder ID — MUST be a folder on a Shared Drive (the MCP verifies this before writing).'),
    shareAnyoneWithLink: z.boolean().optional().describe('When true, after a successful upload set sharing to `role: reader, type: anyone` (anyone-with-link). Required for any PNG that downstream Slides `createImage` will fetch — Slides\' image-import service does not carry the SA\'s auth. Default: false.'),
    findOrCreate: z.boolean().optional().describe('When true (default), reuse an existing same-name non-folder file under the parent and REPLACE its bytes — the id and every already-shared URL survive, PROVIDED its mimeType already matches the one you are uploading. When it does not (classically a Google Doc left by a pre-ace#1991 run under a `.source.md` name), reuse could not honour your `mimeType` at all, so the old file is binned and a fresh one created — a NEW id, reported back as `replacedMismatchedType` (ace#2102). Otherwise always create a new sibling. Default: true. Set false only when you specifically want a separate sibling each call (e.g. timestamped captures that share a base name).'),
  },
  async ({ name: fileName, contentBase64, localFilePath, mimeType, parentFolderId, shareAnyoneWithLink, findOrCreate }) => {
    try {
      let buf: Buffer;
      if (localFilePath) {
        // ace#1110 F2: an arbitrary local read whose SAME call can set
        // shareAnyoneWithLink — one call to read a secret and publish it.
        assertNotCredentialPath(localFilePath, { atom: 'drive_upload_binary' });
        const fs = await import('fs');
        if (!fs.existsSync(localFilePath)) {
          return error(`localFilePath not found: ${localFilePath}`);
        }
        buf = fs.readFileSync(localFilePath);
      } else if (contentBase64) {
        buf = Buffer.from(contentBase64, 'base64');
      } else {
        return error('Provide either contentBase64 or localFilePath.');
      }
      if (buf.length === 0) {
        return error('File is empty (0 bytes).');
      }
      const uploadedText = buf.toString('utf8');
      const qaRefusal =
        qaResultWriteRefusal(fileName, uploadedText) ??
        verdictWriteRefusal(fileName, uploadedText) ??
        rulingStoreWriteRefusal(fileName, uploadedText) ??
        yamlParseWriteRefusal(fileName, uploadedText);
      if (qaRefusal) return error(qaRefusal);
      // A grade records the hash of what it graded (lib/gate-artifact-hash.ts, ace#3092).
      if (GATE_FILE.test(fileName)) {
        const s = await stampGateArtifactSha(fileName, uploadedText, parentFolderId, googleRunTreeReader(drive));
        if (s.stamped) buf = Buffer.from(s.text, 'utf8');
      }
      return result(
        await handleUploadBinary(
          { name: fileName, buffer: buf, mimeType, parentFolderId, shareAnyoneWithLink, findOrCreate },
          drive,
        ),
      );
    } catch (e: any) {
      return error(e.message);
    }
  },
);

// 11c. Download a binary file (PDF, DOCX, XLSX, image, etc.) from Drive
server.tool(
  'drive_download_binary',
  'Download a binary or non-Google-Doc file from Google Drive. The companion atom to `drive_upload_binary`. Use for PDFs, docx/xlsx/pptx, images, audio, zip (CCZ), etc. — any mimeType that `drive_read_file` rejects with `unsupported_binary_mimetype`. Transient 5xx responses retried internally (3 attempts, 1s/2s/4s backoff). Tracking: jjackson/ace#106 finding 4.\n\nTwo delivery modes:\n\n- `writeToPath` (STRONGLY preferred): writes the bytes to that absolute local path and returns `{id, name, mimeType, size, path}` with NO base64 — costs zero context regardless of file size. This is the mode to pair with anything that takes a local path: `ocs_upload_collection_files`\' `file_path`, `commcare_validate_ccz`\' `ccz_path`, or your own PDF/DOCX extractor. Mirrors `commcare_download_ccz`\' `write_to_path`.\n- Default (no `writeToPath`): returns `content_base64`, which costs ~1.33x the file size in context and is refused above 40,000 base64 characters (~30 KB of file) with a typed `oversized_binary` error. Only use this for genuinely tiny files, or when you cannot write to disk. Caller decodes (`Buffer.from(content_base64, "base64")`, `base64.b64decode`).\n\nServer-side text extraction is intentionally NOT done here so this stays a pure transport atom — skills that need text from a PDF/DOCX should `writeToPath` and run their own extractor over the file.',
  {
    fileId: z.string().describe('The Google Drive file ID. Resolves Drive shortcuts transparently.'),
    writeToPath: z
      .string()
      .optional()
      .describe(
        'Optional but strongly preferred. Absolute local path to write the bytes to. Returns a {path, size} handle instead of content_base64, so a large download costs zero context. Missing parent directories are created. This is what makes the documented "download to a tmp path, then pass it as file_path" recipe expressible.',
      ),
  },
  async ({ fileId, writeToPath }) => {
    try {
      if (writeToPath !== undefined) {
        return result(await handleDownloadBinaryToDisk({ fileId, writeToPath }, drive));
      }
      const r = await handleDownloadBinary(
        { fileId, maxBase64Chars: DEFAULT_INLINE_MAX_CHARS },
        drive,
      );
      return result(r);
    } catch (e: any) {
      return error(e.message);
    }
  },
);

// 11d. Set anyone-with-link sharing on an existing Drive file
/**
 * Grant an anyone-with-link permission on an existing Drive file.
 *
 * `role` defaults to `reader`, which is right for the original caller (PNGs
 * that Slides' image-import service fetches). It is NOT right for a document
 * we are handing a partner:
 *
 * - a Drive `reader` cannot leave comments, so a doc shared "for review" as
 *   reader gives the reviewer no way to respond in it — while
 *   `skills/feedback-ledger`'s canonical example uses `channel: gdoc-comments`;
 * - a `commenter` cannot EDIT, and ACE opportunities are co-created with
 *   partners (Jonathan, 2026-08-14) — feedback arrives as revisions, not only
 *   as comments. Hence `writer`.
 *
 * **`writer` on `type: anyone` means anyone holding the URL can edit or delete
 * the document.** When you know who the collaborators are — which is the normal
 * case for a co-created run artifact — use `drive_share_with_person` instead;
 * this atom's `writer` is the blunt instrument.
 *
 * Empirically verified against the ACE Shared Drive (`ACE_DRIVE_ROOT_FOLDER_ID`,
 * driveId `0AIUhETtpTlpcUk9PVA`) on 2026-08-14: `{role: writer, type: anyone}`
 * returns
 * `{"kind":"drive#permission","id":"anyoneWithLink","type":"anyone","role":"writer","allowFileDiscovery":false}`
 * — the tenant does NOT cap external link sharing at commenter. Reader and
 * commenter were re-confirmed in the same probe.
 *
 * Extracted from the tool body so the role plumbing is unit-testable
 * (`test/mcp/gdrive/set-anyone-with-link.test.ts`).
 */
export type AnyoneWithLinkRole = 'reader' | 'commenter' | 'writer';

/**
 * Refuse to make a file world-readable unless it lives on ACE's own Shared Drive.
 *
 * ace#1110 F2 / ace#1112. `drive_set_anyone_with_link` turns any SA-reachable
 * file into a public URL, which is the exfil half of the F2 path — the
 * credential denylist that shipped stops a SECRET being uploaded and published,
 * but nothing stopped an already-present file being published. Containment is
 * the rail with real value here, and unlike the read-side roots question
 * (ace#1110, still open) it needs no enumeration: every file this atom is
 * legitimately called on lives under `ACE_DRIVE_ROOT_FOLDER_ID`.
 *
 * Bounded to ACE's OWN drive, not "any Shared Drive", because the SA can reach
 * more than one and "shared" is not the property that matters — "ours" is. The
 * expected driveId is resolved once from the configured root folder and cached
 * for the session, the same shape `assertParentOnSharedDrive` already uses.
 *
 * When `ACE_DRIVE_ROOT_FOLDER_ID` is unset the check DEGRADES to "must be on
 * some Shared Drive" rather than refusing everything: a misconfigured install
 * that cannot publish at all is a worse failure than a slightly wider rail, and
 * that weaker form still matches the existing posture of the parent probe.
 */
let aceDriveIdCache: { value: string | null; expires: number } | null = null;

async function resolveAceDriveId(driveClient: typeof drive): Promise<string | null> {
  if (aceDriveIdCache && aceDriveIdCache.expires > Date.now()) return aceDriveIdCache.value;
  const root = process.env.ACE_DRIVE_ROOT_FOLDER_ID;
  let value: string | null = null;
  if (root) {
    try {
      const meta = await driveClient.files.get({
        fileId: root,
        fields: 'id, driveId',
        supportsAllDrives: true,
      });
      value = meta.data.driveId ?? null;
    } catch {
      value = null; // unreachable root: degrade rather than brick the atom
    }
  }
  aceDriveIdCache = { value, expires: Date.now() + 10 * 60_000 };
  return value;
}

/** Exported for tests. */
export function __resetAceDriveIdCacheForTests(): void {
  aceDriveIdCache = null;
}

export async function assertPublishableFile(
  fileId: string,
  driveClient: typeof drive = drive,
): Promise<void> {
  const meta = await driveClient.files.get({
    fileId,
    fields: 'id, name, driveId',
    supportsAllDrives: true,
  });
  const fileDriveId = meta.data.driveId ?? null;
  if (!fileDriveId) {
    throw new Error(
      `drive_set_anyone_with_link: refusing to publish ${fileId} ("${meta.data.name ?? '?'}") — ` +
        `it is not on a Shared Drive, so it is not an ACE artifact. Making an arbitrary ` +
        `SA-reachable file world-readable is the exfil half of the 2026-07-31 audit's F2 ` +
        `path (ace#1112).`,
    );
  }
  const expected = await resolveAceDriveId(driveClient);
  if (expected && fileDriveId !== expected) {
    throw new Error(
      `drive_set_anyone_with_link: refusing to publish ${fileId} ("${meta.data.name ?? '?'}") — ` +
        `it is on Shared Drive ${fileDriveId}, not ACE's (${expected}). ACE publishes its own ` +
        `artifacts; a file on another drive is not one (ace#1112).`,
    );
  }
}

export async function handleSetAnyoneWithLink(
  args: { fileId: string; role?: AnyoneWithLinkRole },
  driveClient: typeof drive = drive,
): Promise<{ fileId: string; permissionId: string | null | undefined; role: AnyoneWithLinkRole; sharing: string }> {
  const { fileId, role = 'reader' } = args;
  await assertPublishableFile(fileId, driveClient);
  const resp = await driveClient.permissions.create({
    fileId,
    supportsAllDrives: true,
    requestBody: { role, type: 'anyone' },
  });
  return { fileId, permissionId: resp.data.id, role, sharing: `anyone-with-link (${role})` };
}

server.tool(
  'drive_set_anyone_with_link',
  "Grant an anyone-with-link permission (`type: anyone`) on an existing Drive file. Three roles, three uses: **`reader`** (default) for any PNG that downstream Slides `createImage` will fetch — Slides' image-import service does NOT carry the SA's auth, so an SA-only file renders as a blank image in the deck; **`commenter`** for a document someone is meant to read and react to — a Drive reader physically cannot comment (`skills/feedback-ledger`'s `channel: gdoc-comments` assumes they can); **`writer`** for a document a partner is meant to CO-CREATE — ACE opportunities are co-created, so feedback also arrives as revisions, and a commenter cannot edit. Verified working on the ACE Shared Drive 2026-08-14 (the tenant does not cap link sharing at commenter). ⚠ `writer` here means ANYONE with the URL can edit or delete the file — when you know who the collaborators are, prefer `drive_share_with_person` (`type: user`), which is the precise primitive for edit access. `drive_upload_binary` accepts a `shareAnyoneWithLink` flag that does the reader grant inline at upload time; use this atom when the file already exists, was uploaded without the flag, or needs a higher role. Idempotent per role: Drive ignores a duplicate `type: anyone` grant at the same role.",
  {
    fileId: z.string().min(1).describe('The Drive file ID to share. Must be a file the SA can access.'),
    role: z
      .enum(['reader', 'commenter', 'writer'])
      .optional()
      .describe(
        "Permission role for the anyone-with-link grant. Default 'reader' (view only). 'commenter' when the recipient should be able to leave comments — a reader cannot. 'writer' when they should be able to EDIT (co-creation); note this grants edit/delete to anyone the URL is forwarded to — prefer drive_share_with_person when the collaborators are known.",
      ),
  },
  async ({ fileId, role }) => {
    try {
      return result(await handleSetAnyoneWithLink({ fileId, role }, drive));
    } catch (e: any) {
      return error(e.message);
    }
  },
);

// 11e. Share a Drive file with a NAMED person (`type: user`)
/**
 * Grant a named person a permission on a Drive file.
 *
 * Why this exists: ACE opportunities are **co-created with partners** (operator
 * decision, Jonathan, 2026-08-14). A partner engaging with a run's outputs
 * should be able to EDIT them, and feedback then arrives as revisions rather
 * than only as comments. Before this atom the whole gdrive server had exactly
 * one `type: user` permission call — `drive_transfer_ownership`, at
 * `role: owner` — so there was no way to give a named collaborator edit rights
 * on anything short of handing over ownership or opening the file to the world.
 *
 * `role` defaults to `writer` because that is the point of the atom; pass
 * `reader`/`commenter` explicitly for the narrower grants.
 *
 * ## sendNotificationEmail defaults to FALSE, deliberately
 *
 * Drive's `permissions.create` **sends the grantee an email unless you pass
 * `sendNotificationEmail: false`**. ACE's outbound email is gated: every send
 * goes through `bin/ace-email`, and canopy's session gating hook (`config/gating.json` rails) hard-blocks raw
 * `gog gmail send|reply` under the ACE identity. A Drive-sent share notification
 * would route around that gate entirely — an external party silently emailed as
 * a side effect of a permission change. So the default is `false`, and sending
 * is an explicit opt-in the caller has to ask for.
 *
 * Empirically verified against the ACE Shared Drive on 2026-08-14:
 * `{type: user, role: writer, emailAddress: ...}` with
 * `sendNotificationEmail: false` returns
 * `{"kind":"drive#permission","id":"12007119761310399130","type":"user","role":"writer"}`
 * and the grant reads back in `permissions.list`.
 *
 * Extracted from the tool body so the role + notification plumbing is
 * unit-testable (`test/mcp/gdrive/share-with-person.test.ts`).
 */
export type PersonShareRole = 'reader' | 'commenter' | 'writer';

export async function handleShareWithPerson(
  args: { fileId: string; email: string; role?: PersonShareRole; sendNotificationEmail?: boolean },
  driveClient: typeof drive = drive,
): Promise<{
  fileId: string;
  permissionId: string | null | undefined;
  email: string;
  role: PersonShareRole;
  notified: boolean;
  sharing: string;
}> {
  const { fileId, email, role = 'writer', sendNotificationEmail = false } = args;
  const resp = await driveClient.permissions.create({
    fileId,
    supportsAllDrives: true,
    sendNotificationEmail,
    requestBody: { role, type: 'user', emailAddress: email },
  });
  return {
    fileId,
    permissionId: resp.data.id,
    email,
    role,
    notified: sendNotificationEmail,
    sharing: `user:${email} (${role})`,
  };
}

server.tool(
  'drive_share_with_person',
  "Share a Drive file with a NAMED person (`type: user`) at `role: writer` (default), `commenter`, or `reader`. This is the primitive for **co-creation**: ACE opportunities are co-created with partners, so a partner engaging with a run's artifacts should be able to EDIT them — and you know who your participants are, whereas anyone-with-link `writer` lets anyone the URL is forwarded to edit or delete the doc. Prefer this over `drive_set_anyone_with_link` whenever the collaborators are known by email. ⚠ **This atom does NOT email anyone by default.** Drive's permissions API normally sends the grantee a notification email; `sendNotificationEmail` is forced to `false` unless you explicitly pass `true`, because ACE's outbound email is gated through `bin/ace-email` and a Drive-sent notification would route around that gate. Send the person the link yourself through the normal email path. Verified against the ACE Shared Drive 2026-08-14: a `writer` grant with the notification off returns a `type: user` permission id and reads back in `permissions.list`. If Drive rejects a grant (unknown account, drive-level sharing policy), the atom returns Drive's own error rather than guessing — call it and read the result.",
  {
    fileId: z.string().min(1).describe('The Drive file ID to share. Must be a file the SA can access.'),
    email: z.string().min(3).describe("The grantee's email address (Google account). Internal or external — external partner collaborators are the whole point of this atom."),
    role: z
      .enum(['reader', 'commenter', 'writer'])
      .optional()
      .describe("Permission role. Default 'writer' — the co-creation grant, which lets the person edit the document. Use 'commenter' for read-and-react, 'reader' for view-only."),
    sendNotificationEmail: z
      .boolean()
      .optional()
      .describe(
        'Whether Drive should email the grantee that the file was shared. **Defaults to false.** ACE never silently emails an external party as a side effect of a permission change — outbound email goes through bin/ace-email, which is hook-gated. Pass true ONLY when a human has explicitly approved a Drive-sent notification.',
      ),
  },
  async ({ fileId, email, role, sendNotificationEmail }) => {
    try {
      return result(await handleShareWithPerson({ fileId, email, role, sendNotificationEmail }, drive));
    } catch (e: any) {
      return error(e.message);
    }
  },
);

// 11f. List who can access a Drive file / 11g. Revoke a grant
/**
 * `drive_list_permissions` + `drive_revoke_access` (ace#2918).
 *
 * Until these, the server could GRANT (`permissions.create`, four call sites)
 * but never list or withdraw: an anyone-with-link grant was a one-way door. On
 * `tekzal/20261013-2314` a superseded Work Order that linked a Dimagi-internal
 * PDD was shared anyone-with-link; the only available move was rename +
 * trash, which leaves the grant intact and the file restorable for 30 days.
 * Without a list, nothing could assert a document is NOT exposed either.
 *
 * Revocation is destructive, so it carries the ace#1112 rails:
 * - containment — the file must be on ACE's own Shared Drive, the same check
 *   (`resolveAceDriveId`) `drive_set_anyone_with_link` uses before publishing;
 * - `assertRevocablePermission` — never owner/organizer, never ACE's own
 *   access, never an inherited permission;
 * - a selector that matches NOTHING is a typed refusal
 *   (`no_matching_permission`), not a silent success — "revoke access for X"
 *   that quietly did nothing is the failure this atom exists to end;
 * - read-back: the permissions are listed again after the delete and the call
 *   throws `revoke_not_confirmed` if a removed id is still present.
 *
 * A shortcut id is REFUSED for revoke rather than followed: the tenancy guard
 * checks the id it is handed, and following a shortcut that sits in the opp
 * folder to a target outside it would mutate a file the guard never saw.
 */
const PERMISSION_FIELDS =
  'nextPageToken, permissions(id, type, role, emailAddress, domain, displayName, deleted, allowFileDiscovery, permissionDetails(inherited, inheritedFrom, permissionType, role))';

export interface PermissionSummary {
  id: string;
  type: string;
  role: string;
  email: string | null;
  domain: string | null;
  display_name: string | null;
  inherited: boolean;
  inherited_from: string | null;
}

function summarizePermission(p: any): PermissionSummary {
  const details: any[] = p.permissionDetails ?? [];
  const inherited = details.length > 0 && details.every((d) => d?.inherited);
  return {
    id: p.id,
    type: p.type,
    role: p.role,
    email: p.emailAddress ?? null,
    domain: p.domain ?? null,
    display_name: p.displayName ?? null,
    inherited,
    inherited_from: inherited ? details.find((d) => d?.inheritedFrom)?.inheritedFrom ?? null : null,
  };
}

async function listAllPermissions(fileId: string, driveClient: typeof drive): Promise<any[]> {
  const out: any[] = [];
  let pageToken: string | undefined;
  do {
    const resp: any = await driveClient.permissions.list({
      fileId,
      supportsAllDrives: true,
      fields: PERMISSION_FIELDS,
      pageSize: 100,
      ...(pageToken ? { pageToken } : {}),
    });
    out.push(...(resp.data.permissions ?? []));
    pageToken = resp.data.nextPageToken ?? undefined;
  } while (pageToken);
  return out;
}

export async function handleListPermissions(
  args: { fileId: string },
  driveClient: typeof drive = drive,
  opts: { sleep?: (ms: number) => Promise<void> } = {},
): Promise<{
  file_id: string;
  requested_file_id: string;
  shortcut_resolved: boolean;
  anyone_with_link: boolean;
  total: number;
  permissions: PermissionSummary[];
}> {
  const resolved = await resolveShortcutTarget(args.fileId, driveClient, opts);
  const perms = (await listAllPermissions(resolved.fileId, driveClient)).map(summarizePermission);
  return {
    file_id: resolved.fileId,
    requested_file_id: resolved.requestedFileId,
    shortcut_resolved: resolved.wasShortcut,
    anyone_with_link: perms.some((p) => p.type === 'anyone'),
    total: perms.length,
    permissions: perms,
  };
}

server.tool(
  'drive_list_permissions',
  "List who can access a Drive file — every permission (`permissions.list`, all pages, Shared Drives included). Read-only. Returns `{file_id, requested_file_id, shortcut_resolved, anyone_with_link, total, permissions: [{id, type, role, email, domain, display_name, inherited, inherited_from}]}`. `anyone_with_link: true` means the file is exposed to anyone holding the URL. `inherited` permissions come from a parent folder or the Shared Drive's membership. Use it to answer \"who can see this?\", to check that a document is NOT exposed before it is referenced from something partner-facing, and to find the `id` that `drive_revoke_access` takes. A Drive shortcut id is resolved to its target (a shortcut's own permissions are not what anyone means by \"who can see this doc\").",
  {
    fileId: z.string().min(1).describe('The Drive file ID. A shortcut id is resolved to its target.'),
  },
  async ({ fileId }) => {
    try {
      return result(await handleListPermissions({ fileId }, drive));
    } catch (e: any) {
      return error(e.message);
    }
  },
);

export type RevokeSelector =
  | { permissionId: string }
  | { type: 'anyone' }
  | { type: 'user' | 'group'; email: string }
  | { type: 'domain'; domain: string };

export async function handleRevokeAccess(
  args: { fileId: string; permissionId?: string; type?: 'anyone' | 'user' | 'group' | 'domain'; email?: string; domain?: string },
  driveClient: typeof drive = drive,
): Promise<{ file_id: string; removed: PermissionSummary[]; remaining: PermissionSummary[]; anyone_with_link: boolean }> {
  const { fileId, permissionId, type, email, domain } = args;
  if (!permissionId === !type) {
    throw new Error('invalid_selector: pass exactly one of `permissionId` or `type` (with `email` for user/group, `domain` for domain).');
  }
  if ((type === 'user' || type === 'group') && !email) {
    throw new Error(`invalid_selector: type '${type}' needs \`email\`.`);
  }
  if (type === 'domain' && !domain) throw new Error("invalid_selector: type 'domain' needs `domain`.");

  const meta = await driveClient.files.get({
    fileId,
    fields: 'id, name, mimeType, driveId',
    supportsAllDrives: true,
  });
  if (meta.data.mimeType === DRIVE_SHORTCUT_MIME) {
    throw new Error(
      `shortcut_not_revocable: ${fileId} is a Drive shortcut. Revoke on the file it points at ` +
        `(drive_list_permissions resolves it and returns that id as \`file_id\`).`,
    );
  }
  const fileDriveId = meta.data.driveId ?? null;
  const expected = await resolveAceDriveId(driveClient);
  if (!fileDriveId || (expected && fileDriveId !== expected)) {
    throw new DestructiveGuardError(
      `Refusing to revoke access on ${fileId} ("${meta.data.name ?? '?'}"): it is not on ACE's ` +
        `Shared Drive${fileDriveId ? ` (it is on ${fileDriveId})` : ''}, so it is not an ACE artifact (ace#1112).`,
    );
  }

  const before = await listAllPermissions(fileId, driveClient);
  const norm = (s?: string | null) => (s ?? '').trim().toLowerCase();
  const matches = before.filter((p) => {
    if (permissionId) return p.id === permissionId;
    if (p.type !== type) return false;
    if (type === 'user' || type === 'group') return norm(p.emailAddress) === norm(email);
    if (type === 'domain') return norm(p.domain) === norm(domain);
    return true; // anyone
  });
  if (matches.length === 0) {
    const what = permissionId ? `permission ${permissionId}` : `${type}${email ? `:${email}` : domain ? `:${domain}` : ''}`;
    const present = before.map((p) => `${p.type}:${p.emailAddress ?? p.domain ?? p.id}(${p.role})`).join(', ') || 'none';
    throw new Error(
      `no_matching_permission: ${fileId} has no ${what} grant to revoke. Present: ${present}. ` +
        `Nothing was changed.`,
    );
  }

  // ACE's own identity, so the rail can refuse a self-lockout. Only needed
  // when a matched grant names a person.
  let selfEmail: string | null = null;
  if (matches.some((p) => p.emailAddress)) {
    try {
      const about: any = await driveClient.about.get({ fields: 'user(emailAddress)' });
      selfEmail = about.data.user?.emailAddress ?? null;
    } catch {
      selfEmail = null;
    }
  }
  // Check EVERY match before deleting ANY, so a refusal changes nothing.
  for (const p of matches) assertRevocablePermission(p, selfEmail);

  for (const p of matches) {
    await driveClient.permissions.delete({ fileId, permissionId: p.id, supportsAllDrives: true });
  }

  const after = await listAllPermissions(fileId, driveClient);
  const stillThere = matches.filter((m) => after.some((a) => a.id === m.id));
  if (stillThere.length > 0) {
    throw new Error(
      `revoke_not_confirmed: ${stillThere.map((p) => p.id).join(', ')} still present on ${fileId} after delete.`,
    );
  }
  const remaining = after.map(summarizePermission);
  return {
    file_id: fileId,
    removed: matches.map(summarizePermission),
    remaining,
    anyone_with_link: remaining.some((p) => p.type === 'anyone'),
  };
}

server.tool(
  'drive_revoke_access',
  "Withdraw a Drive grant — the inverse of `drive_set_anyone_with_link` / `drive_share_with_person` (`permissions.delete`). Select the grant by `permissionId` (from `drive_list_permissions`), or by `type`: `anyone` removes the anyone-with-link grant, `user`/`group` + `email` removes that person's or group's access, `domain` + `domain` removes a domain grant. Returns `{file_id, removed, remaining, anyone_with_link}` after READING BACK the permissions — a grant still present after the delete is an error (`revoke_not_confirmed`), not a success.\n\nRails (ace#1112 shape): the file must be on ACE's own Shared Drive; owner / organizer / fileOrganizer, ACE's own access, and inherited permissions (revoke those on the folder named in the refusal) are refused; a selector that matches no grant is a typed refusal (`no_matching_permission`) listing what IS present — nothing is changed. A shortcut id is refused (`shortcut_not_revocable`): pass the target's id, which `drive_list_permissions` returns as `file_id`. Revoking removes access immediately and does not notify anyone.",
  {
    fileId: z.string().min(1).describe('The Drive file ID (not a shortcut). Must be on ACE\'s Shared Drive.'),
    permissionId: z.string().min(1).optional().describe('The permission id to remove, from drive_list_permissions. Pass this OR `type`.'),
    type: z
      .enum(['anyone', 'user', 'group', 'domain'])
      .optional()
      .describe("Select the grant by kind instead of id. 'anyone' = the anyone-with-link grant; 'user'/'group' need `email`; 'domain' needs `domain`."),
    email: z.string().min(3).optional().describe("The grantee's email, for type 'user' or 'group'. Matched case-insensitively."),
    domain: z.string().min(1).optional().describe("The domain, for type 'domain'."),
  },
  async ({ fileId, permissionId, type, email, domain }) => {
    try {
      return result(await handleRevokeAccess({ fileId, permissionId, type, email, domain }, drive));
    } catch (e: any) {
      return error(e.message);
    }
  },
);

/**
 * Re-exports of the shared transient-error classifier + retry envelope
 * from `lib/transient-retry.ts`. PR-O extracted these to a shared lib so
 * all three MCPs (gdrive Drive API, OCS REST, Connect REST) share the
 * same patterns. Pre-PR-O each MCP had its own narrow classifier and
 * picked up patterns inconsistently.
 *
 * The exports here keep the original `isTransientDriveError` name so
 * the existing test suite at `test/mcp/gdrive/transient-error-classifier.test.ts`
 * and any inline callers don't need to update. New code should import
 * `isTransientNetworkError` from `lib/transient-retry.ts` directly.
 */
export const isTransientDriveError = isTransientNetworkErrorLib;
export const withTransientRetry = withTransientRetryLib;

/**
 * Fetch a Drive file's full text, resolving shortcuts and refusing binaries.
 *
 * The shared core of `handleReadFile` (inline delivery, optionally a slice)
 * and `handleReadFileToDisk` (delivery to a local file). Both need identical
 * metadata resolution, shortcut following, export-vs-alt:media routing, and
 * binary refusal; they differ only in where the bytes go.
 *
 * Each underlying Drive API call is wrapped in `withTransientRetry` so that a
 * single 503 / 500 / "Backend Error" doesn't force the caller to handle a
 * retry by hand. 4xx responses (404, 403, etc.) are not retried — those
 * indicate caller bugs, not transient infrastructure flakes.
 *
 * `exportAs` picks the export mimeType for NATIVE GOOGLE DOCS only, and
 * defaults to `text/plain`. The default is load-bearing, not a stylistic
 * pick: ACE stores `run_state.yaml`, `opp.yaml`, `decisions.yaml` and every
 * `*_verdict.yaml` as Google Docs, and Drive's `text/markdown` exporter
 * escapes markdown-significant characters — a YAML document exports as
 * `\---` / `run\_id`, which no YAML parser accepts. So `text/markdown` is
 * strictly opt-in, for reading a human-facing prose doc back as markdown.
 * For non-Docs files (text/*, JSON, YAML uploaded as text) the bytes are
 * already the source of truth and `exportAs` is ignored.
 */
async function fetchDriveText(
  fileId: string,
  driveClient: typeof drive,
  opts: { sleep?: (ms: number) => Promise<void>; docsClient?: DocsGetClient },
  exportAs: 'text/plain' | 'text/markdown' = 'text/plain',
): Promise<{ name: string | undefined; mimeType: string; content: string; revisionVersion: string | undefined }> {
  const retry = <T>(op: () => Promise<T>) => withTransientRetry(op, opts);

  // Drive API exposes the monotonic revision counter as `version` (a string in
  // the wire format). It IS populated for Docs Editors files (which is most of
  // ACE's writes) — unlike `headRevisionId`, which is binary-files-only. We
  // surface it as `revisionVersion` to make its role obvious to callers.
  const meta = await retry(() =>
    driveClient.files.get({ fileId, fields: 'mimeType, name, shortcutDetails, version', supportsAllDrives: true }),
  );
  let resolvedId = fileId;
  let mimeType = (meta.data as any).mimeType || '';
  let revisionVersion = (meta.data as any).version as string | undefined;

  // If the file is a Drive shortcut, resolve to the target file. Shortcuts
  // have their own mimeType and store the target's ID/mimeType in
  // shortcutDetails; the shortcut's version is not the target's version.
  if (mimeType === 'application/vnd.google-apps.shortcut') {
    const targetId = (meta.data as any).shortcutDetails?.targetId;
    const targetMimeType = (meta.data as any).shortcutDetails?.targetMimeType;
    if (!targetId) throw new Error('Shortcut has no target file ID');
    resolvedId = targetId;
    mimeType = targetMimeType || '';
    const targetMeta = await retry(() =>
      driveClient.files.get({ fileId: resolvedId, fields: 'version', supportsAllDrives: true }),
    );
    revisionVersion = (targetMeta.data as any).version as string | undefined;
  }

  let content: string;
  if (mimeType === 'application/vnd.google-apps.document') {
    // Export first; on a 403 cannotExportFile (a download/copy restriction —
    // ace#3414) read the doc's text runs via the Docs API instead. The
    // fallback is always plain text, whatever `exportAs` asked for.
    content = await readGoogleDocText({
      fileId: resolvedId,
      mimeType,
      name: (meta.data as any).name,
      exportAs,
      driveClient: driveClient as any,
      docsClient: opts.docsClient ?? docs,
      retry,
    });
  } else if (isTextMimeType(mimeType)) {
    const resp = await retry(() =>
      driveClient.files.get({ fileId: resolvedId, alt: 'media', supportsAllDrives: true }, { responseType: 'text' }),
    );
    content = resp.data as string;
  } else {
    // Non-Google-Doc, non-text mimetype (PDF, docx, xlsx, image, audio,
    // zip, etc.). The pre-#106-finding-4 code path returned the raw bytes
    // as a JSON-corrupted "string", which (a) blew past the inline-content
    // token budget on big PDFs, (b) survived JSON encoding by mangling
    // multi-byte sequences, and (c) silently fed garbage into callers.
    // Refuse loudly with a typed error pointing at the right tool — same
    // class of fix as the OCS `{collection_index_summaries}` invariant
    // (boundary-rejecting silent-failure modes). Tracking: jjackson/ace#106
    // finding 4.
    throw new Error(
      `unsupported_binary_mimetype: drive_read_file cannot return raw binary content (mimeType=${mimeType}). ` +
        `Use drive_download_binary for binary file types (PDF, docx, xlsx, images, audio, zip). ` +
        `For a Google Slides deck use slides_get_text; for a Google Sheet use sheets_info, then sheets_read.`,
    );
  }

  return { name: (meta.data as any).name, mimeType, content, revisionVersion };
}

/**
 * Read-file handler, exported for unit testing with a mocked Drive client.
 *
 * Returns the document's text inline, optionally a character range of it.
 * Callers that want the WHOLE of a large document should prefer
 * `handleReadFileToDisk` (the `writeToPath` mode of `drive_read_file`) — paging a
 * 68k-char doc into context in 40k-char slices still spends 68k chars of
 * context, whereas writing it to disk spends none and lets the reader grep it
 * or hand it to a subagent.
 *
 * Range semantics are characters, not lines or bytes:
 *   - `offset` (default 0) — index of the first character to return.
 *   - `limit` — max characters to return; omitted means "to the end".
 *   - `has_more` — true iff `offset + returned_length < total_length`, so a
 *     caller can walk the document with `offset += returned_length` until it
 *     goes false. `total_length` is always the FULL document length, never
 *     the slice's.
 *
 * An offset past the end is not an error — it returns empty content with
 * `has_more: false`, which terminates a walk cleanly rather than making the
 * caller special-case the boundary.
 *
 * `maxChars` is the opt-in budget guard. When set and the slice we're about
 * to return exceeds it, we refuse with a typed `oversized_document` error
 * naming both escape hatches — the same fail-closed-at-the-boundary shape as
 * the `unsupported_binary_mimetype` refusal in `fetchDriveText`. The cap is
 * applied to the SLICE rather than the document so that a large `limit`
 * can't smuggle an oversized payload past the boundary.
 */
export async function handleReadFile(
  args: { fileId: string; offset?: number; limit?: number; maxChars?: number; exportAs?: 'text/plain' | 'text/markdown' },
  driveClient: typeof drive = drive,
  opts: { sleep?: (ms: number) => Promise<void>; docsClient?: DocsGetClient } = {},
): Promise<{
  name: string | undefined;
  mimeType: string;
  content: string;
  revisionVersion: string | undefined;
  total_length: number;
  offset: number;
  returned_length: number;
  has_more: boolean;
  images_omitted?: OmittedImages;
}> {
  const { fileId, offset = 0, limit, maxChars, exportAs = 'text/plain' } = args;

  if (!Number.isInteger(offset) || offset < 0) {
    throw new Error(`invalid_range: offset must be a non-negative integer (got ${offset}).`);
  }
  if (limit !== undefined && (!Number.isInteger(limit) || limit < 1)) {
    throw new Error(`invalid_range: limit must be a positive integer when supplied (got ${limit}).`);
  }

  const file = await fetchDriveText(fileId, driveClient, opts, exportAs);
  // A markdown export inlines every image as a base64 `data:` URI; returned
  // inline that is mostly unreadable payload and trips the size refusal on a
  // short doc with a few screenshots (ace#3278). Strip BEFORE slicing and the
  // size check, so offsets and total_length describe what the caller gets.
  // `writeToPath` stays verbatim and is the way to keep the images.
  const omitted = exportAs === 'text/markdown' || file.mimeType === 'text/markdown'
    ? omitDataUrisForInlineRead(
        file.content,
        'To keep them, read with writeToPath (the file on disk is the verbatim export).',
      )
    : { content: file.content };
  const fullText = omitted.content;
  const total_length = fullText.length;
  const slice = fullText.slice(offset, limit === undefined ? undefined : offset + limit);
  const returned_length = slice.length;

  if (maxChars !== undefined && returned_length > maxChars) {
    const whole = limit === undefined;
    throw new Error(
      `oversized_document: drive_read_file cannot return ${returned_length} characters inline ` +
        `(max ${maxChars}; document is ${total_length} characters). ` +
        (whole
          ? `Two ways to read it, cheapest first: (1) pass writeToPath="/absolute/path.txt" to write the ` +
            `full document to disk and get back {path, total_length} with no content — then grep or read ` +
            `that file locally, ideally inside a subagent so the content never enters this context; ` +
            `(2) pass limit=${maxChars} (and offset=0, ${maxChars}, ...) to page it inline, using has_more ` +
            `to know when to stop. Prefer writeToPath whenever you need the whole document, and especially ` +
            `when you only need a fact out of it.`
          : `Lower limit to ${maxChars} or less, or pass writeToPath="/absolute/path.txt" to write the full ` +
            `document to disk instead of returning it inline.`),
    );
  }

  return {
    name: file.name,
    mimeType: file.mimeType,
    content: slice,
    revisionVersion: file.revisionVersion,
    total_length,
    offset,
    returned_length,
    has_more: offset + returned_length < total_length,
    ...(omitted.images_omitted ? { images_omitted: omitted.images_omitted } : {}),
  };
}

/**
 * Read the PUBLISHED artifact for `verify_caption_backing` so its citations
 * survive (dimagi-internal/ace#2492).
 *
 * A rendered training guide is a native Google Doc, and the default
 * `text/plain` export keeps a hyperlink's TEXT but drops its TARGET — so the
 * `drive.google.com/file/d/<id>` citations `extractCitedFileIds` looks for are
 * not there, and the fence returned `cited_total: 0, ok: true` on every
 * FLW/LLO guide it was made mandatory for. The markdown export keeps the link
 * targets. A deck spec is read plain (it is YAML, and the markdown exporter
 * escapes it past parsing), which is why the plain read comes first and the
 * markdown re-read happens only for a Doc that does not parse as a deck spec.
 */
export async function readPublishedForCaptionBacking(
  fileId: string,
  driveClient: typeof drive = drive,
  opts: { sleep?: (ms: number) => Promise<void> } = {},
): Promise<string> {
  const plain = await handleReadFile({ fileId }, driveClient, opts);
  const text = plain.content ?? '';
  if (plain.mimeType !== 'application/vnd.google-apps.document') return text;
  if (extractDeckSpecCitations(text) !== null) return text;
  const md = await handleReadFile({ fileId, exportAs: 'text/markdown' }, driveClient, opts);
  return md.content ?? text;
}

/**
 * Read a Drive file's full text straight to a local file, returning a handle
 * instead of the content — the context-cheap counterpart to `handleReadFile`.
 *
 * This exists because every other read path in this server spends model
 * context proportional to the file: `drive_read_file` returns text inline and
 * `drive_download_binary` returns base64 (at ~1.33x the bytes). For "I need
 * the whole document" that's the wrong trade — the reader can almost always
 * grep it, read a section, or delegate it to a subagent, all of which need a
 * path rather than a payload.
 *
 * `writeToPath` must be absolute: the MCP subprocess's cwd is the plugin cache
 * directory, not the caller's project, so a relative path would silently
 * write somewhere surprising. Missing parent directories are created.
 *
 * Named to match `commcare_download_ccz`'s `write_to_path`, which established
 * this pattern for the same reason ("keeps the (multi-MB) base64 blob out of
 * the model context") — camelCased here because this server's params are
 * camelCase. An agent that learned the escape hatch on one atom should be able
 * to guess it on the other; that guessability is most of the value.
 */
export async function handleReadFileToDisk(
  args: { fileId: string; writeToPath: string; exportAs?: 'text/plain' | 'text/markdown' },
  driveClient: typeof drive = drive,
  opts: { sleep?: (ms: number) => Promise<void>; docsClient?: DocsGetClient } = {},
): Promise<{
  name: string | undefined;
  mimeType: string;
  path: string;
  total_length: number;
  revisionVersion: string | undefined;
}> {
  const { fileId, writeToPath, exportAs = 'text/plain' } = args;

  if (!path.isAbsolute(writeToPath)) {
    throw new Error(
      `writeToPath_not_absolute: writeToPath must be an absolute path (got "${writeToPath}"). ` +
        `This server's working directory is the plugin cache, not your project, so a relative ` +
        `path would write somewhere unexpected.`,
    );
  }

  // A write sink is an overwrite primitive: `writeToPath` can clobber `.env`,
  // a git hook, or an SSH key just as readily as it can land a scratch file.
  // The denylist was wired across the read/upload args in #1110 but skipped
  // the three writeToPath handlers; this is that gap (#1110 residual).
  assertNotCredentialPath(writeToPath, { atom: 'drive_read_file' });

  const file = await fetchDriveText(fileId, driveClient, opts, exportAs);
  fs.mkdirSync(path.dirname(writeToPath), { recursive: true });
  fs.writeFileSync(writeToPath, file.content, 'utf8');

  return {
    name: file.name,
    mimeType: file.mimeType,
    path: writeToPath,
    total_length: file.content.length,
    revisionVersion: file.revisionVersion,
  };
}

/**
 * Download-binary handler, exported for unit testing with a mocked Drive
 * client. Returns `{ id, name, mimeType, size, content_base64 }`. Resolves
 * Drive shortcuts transparently to the same target the read path follows.
 * Each underlying Drive API call is wrapped in `withTransientRetry`.
 */
async function fetchDriveBinary(
  fileId: string,
  driveClient: typeof drive,
  opts: { sleep?: (ms: number) => Promise<void> },
): Promise<{ id: string; name: string; mimeType: string; buf: Buffer }> {
  const retry = <T>(op: () => Promise<T>) => withTransientRetry(op, opts);

  const meta = await retry(() =>
    driveClient.files.get({
      fileId,
      fields: 'id, name, mimeType, size, shortcutDetails',
      supportsAllDrives: true,
    }),
  );
  let resolvedId = (meta.data as any).id || fileId;
  let mimeType = (meta.data as any).mimeType || '';
  let name = (meta.data as any).name || '';

  if (mimeType === 'application/vnd.google-apps.shortcut') {
    const targetId = (meta.data as any).shortcutDetails?.targetId;
    if (!targetId) throw new Error('Shortcut has no target file ID');
    const targetMeta = await retry(() =>
      driveClient.files.get({
        fileId: targetId,
        fields: 'id, name, mimeType, size',
        supportsAllDrives: true,
      }),
    );
    resolvedId = targetId;
    mimeType = (targetMeta.data as any).mimeType || '';
    name = (targetMeta.data as any).name || name;
  }

  if (mimeType.startsWith('application/vnd.google-apps.')) {
    throw new Error(
      `cannot_download_native_google_doc: file ${resolvedId} is a native Google Doc/Sheet/Slides ` +
        `(mimeType=${mimeType}). Native Docs editors files have no binary representation. ` +
        `Use drive_read_file to text-export Docs, or open the file in Drive to download a converted format.`,
    );
  }

  const resp = await retry(() =>
    driveClient.files.get(
      { fileId: resolvedId, alt: 'media', supportsAllDrives: true },
      { responseType: 'arraybuffer' },
    ),
  );
  const buf = Buffer.from(resp.data as ArrayBuffer);
  return { id: resolvedId, name, mimeType, buf };
}

/**
 * Download-binary handler, exported for unit testing with a mocked Drive
 * client. Returns `{ id, name, mimeType, size, content_base64 }`.
 *
 * `maxBase64Chars` is the opt-in budget guard, mirroring `handleReadFile`'s
 * `maxChars`: when set and the base64 payload exceeds it, refuse with a typed
 * `oversized_binary` error naming `writeToPath`. Without it an oversized
 * download just blows the tool-result budget, and the agent never learns the
 * cheap path exists — which is how the recipe in `ocs_upload_collection_files`
 * ("`drive_download_binary` to a tmp path first") stayed unexpressible for
 * months while the docs kept recommending it (dimagi-internal/ace#1027).
 */
export async function handleDownloadBinary(
  args: { fileId: string; maxBase64Chars?: number },
  driveClient: typeof drive = drive,
  opts: { sleep?: (ms: number) => Promise<void> } = {},
): Promise<{ id: string; name: string; mimeType: string; size: number; content_base64: string }> {
  const { fileId, maxBase64Chars } = args;
  const { id, name, mimeType, buf } = await fetchDriveBinary(fileId, driveClient, opts);
  const content_base64 = buf.toString('base64');

  if (maxBase64Chars !== undefined && content_base64.length > maxBase64Chars) {
    throw new Error(
      `oversized_binary: drive_download_binary cannot return ${content_base64.length} base64 characters ` +
        `inline (max ${maxBase64Chars}; the file is ${buf.length} bytes). Pass ` +
        `writeToPath="/absolute/path${path.extname(name) || '.bin'}" to write the bytes straight to disk ` +
        `and get back {path, size} with no base64 — then hand that path to whatever consumes it ` +
        `(e.g. ocs_upload_collection_files' file_path, commcare_validate_ccz' ccz_path, or your own ` +
        `extractor). Base64 through the model context costs ~1.33x the bytes and buys nothing.`,
    );
  }

  return { id, name, mimeType, size: buf.length, content_base64 };
}

/**
 * Download a Drive binary straight to a local file, returning a handle instead
 * of base64 — the context-cheap counterpart to `handleDownloadBinary`, and the
 * mode `skills/ocs-agent-setup` § Step 5 and `ocs_upload_collection_files`
 * have both documented as the right recipe since before it existed
 * (dimagi-internal/ace#1027).
 *
 * Same contract as `handleReadFileToDisk`: absolute path required (this
 * server's cwd is the plugin cache, not the caller's project), missing parents
 * created. Named `writeToPath` to match `commcare_download_ccz.write_to_path`.
 */
export async function handleDownloadBinaryToDisk(
  args: { fileId: string; writeToPath: string },
  driveClient: typeof drive = drive,
  opts: { sleep?: (ms: number) => Promise<void> } = {},
): Promise<{ id: string; name: string; mimeType: string; size: number; path: string }> {
  const { fileId, writeToPath } = args;

  if (!path.isAbsolute(writeToPath)) {
    throw new Error(
      `writeToPath_not_absolute: writeToPath must be an absolute path (got "${writeToPath}"). ` +
        `This server's working directory is the plugin cache, not your project, so a relative ` +
        `path would write somewhere unexpected.`,
    );
  }

  // Same overwrite primitive as drive_read_file above (#1110 residual).
  assertNotCredentialPath(writeToPath, { atom: 'drive_download_binary' });

  const { id, name, mimeType, buf } = await fetchDriveBinary(fileId, driveClient, opts);
  fs.mkdirSync(path.dirname(writeToPath), { recursive: true });
  fs.writeFileSync(writeToPath, buf);

  return { id, name, mimeType, size: buf.length, path: writeToPath };
}

/**
 * Mimetypes that drive_read_file safely returns inline as text. Anything
 * else either round-trips as a Google Doc export (text/plain) or, if it's
 * a true binary, surfaces as `unsupported_binary_mimetype`.
 *
 * The list intentionally errs on the side of "safe to return" — omitting
 * a mimetype means a fail-closed error rather than silently corrupting
 * the read.
 */
function isTextMimeType(mimeType: string): boolean {
  if (!mimeType) return false;
  if (mimeType.startsWith('text/')) return true;
  // Common JSON / YAML / CSV variants that masquerade as application/* but
  // are textual on the wire.
  return [
    'application/json',
    'application/yaml',
    'application/x-yaml',
    'application/xml',
    'application/csv',
  ].includes(mimeType);
}

/**
 * Patch-yaml-file handler, exported for unit testing with a mocked Drive client.
 *
 * Reads `fileId` (Google Doc, plain text export), parses as YAML (empty
 * file = `{}`), shallow-merges `patch` into the top level (top-level keys are
 * replaced outright, not deep-merged), serializes, writes with
 * `ifMatchRevisionId = revisionVersion-just-read`. On `revision_conflict` we
 * retry once with the freshly-observed revision (covers the common case of a
 * concurrent writer landing between our read and our write); a second
 * conflict surfaces to the caller.
 */
function isPlainObject(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

/**
 * Recursively merge `patch` into `base`. For every key where BOTH sides are
 * plain objects, recurse (preserving sibling keys at every depth); otherwise
 * `patch` wins (arrays and scalars replace wholesale). This is the merge a
 * caller wants when patching a deeply-nested run_state.yaml path (e.g.
 * `phases.<phase>.steps.<step>`) without having to resend the entire phase
 * block — the `two-level` mode only protected top-level-key siblings and
 * silently dropped grandchildren (the lost-update footgun: see jjackson/ace#572).
 */
function deepMerge(
  base: Record<string, unknown>,
  patch: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(patch)) {
    if (isPlainObject(v) && isPlainObject(out[k])) {
      out[k] = deepMerge(out[k] as Record<string, unknown>, v);
    } else {
      out[k] = v;
    }
  }
  return out;
}

/** Walk a parsed YAML object and return the dot-path + size of its largest string scalar (jjackson/ace#751 guard). */
function findLargestStringScalar(obj: unknown): { path: string; size: number } {
  let best = { path: '(none)', size: 0 };
  const walk = (node: unknown, path: string) => {
    if (typeof node === 'string') {
      if (node.length > best.size) best = { path: path || '(root)', size: node.length };
    } else if (Array.isArray(node)) {
      node.forEach((v, i) => walk(v, `${path}[${i}]`));
    } else if (node && typeof node === 'object') {
      for (const [k, v] of Object.entries(node)) walk(v, path ? `${path}.${k}` : k);
    }
  };
  walk(obj, '');
  return best;
}

/**
 * The `DriveListAdapter` `lib/phase-closeout.ts` expects, bound to a specific
 * Drive client. ONE definition, used by both the read-time fence
 * (`verify_phase_artifacts`) and the write-time guard below — if those two
 * enumerated the run folder differently they could disagree about what is
 * present, which is the one thing a gate and its fence must never do.
 */
function driveListAdapterFor(driveClient: typeof drive): DriveListAdapter {
  return {
    async listFolder(folderId: string) {
      const safe = folderId.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
      const resp = await driveClient.files.list({
        q: `'${safe}' in parents and trashed = false`,
        fields: 'files(id, name, mimeType)',
        orderBy: 'name',
        supportsAllDrives: true,
        includeItemsFromAllDrives: true,
      });
      return (resp.data.files ?? []).map((f) => ({
        id: f.id ?? '',
        name: f.name ?? '',
        mimeType: f.mimeType ?? '',
      }));
    },
  };
}

/**
 * Write-time artifact gate for a terminal phase write-back (ace#2174, the
 * regression of ace#892). Rationale, the two legal ways forward, and why this
 * is a WRITE-side guard rather than one more read-side report:
 * `lib/terminal-phase-writeback.ts`.
 *
 * Throws `PHASE_ARTIFACTS_INCOMPLETE` before any Drive write when a patch flips
 * a phase to `done`/`complete` while that phase's manifest-required artifacts
 * are absent. Otherwise returns silently.
 *
 * **Every failure to OBSERVE is a pass, deliberately.** If the file is not a
 * `run_state.yaml`, has no resolvable parent, or the folder listing throws, the
 * guard steps aside. A Drive hiccup is not the agent's lie, and a gate that
 * converts one into a refused write-back would strand a finished phase with no
 * way to record itself — strictly worse than the defect it polices. What it
 * must never do is pass an artifact set it DID read and found short.
 */
async function assertTerminalPhaseArtifacts(
  fileId: string,
  patch: Record<string, unknown>,
  merged: Record<string, unknown>,
  driveClient: typeof drive,
): Promise<void> {
  const writes = terminalPhaseWritesIn(patch);
  if (writes.length === 0) return; // not a terminal phase write-back — zero I/O

  let runFolderId: string | undefined;
  try {
    const meta = await driveClient.files.get({
      fileId,
      fields: 'name, parents',
      supportsAllDrives: true,
    } as any);
    if ((meta.data as any)?.name !== 'run_state.yaml') return;
    runFolderId = (meta.data as any)?.parents?.[0];
  } catch {
    return;
  }
  if (!runFolderId) return;

  const adapter = driveListAdapterFor(driveClient);
  for (const write of writes) {
    let report;
    try {
      report = await verifyPhaseArtifacts(adapter, runFolderId, write.phaseKey, {
        // The block as written first; then either key-space spelling, so a
        // `mode` recorded under the other spelling still counts (ace#3267).
        mode:
          phaseModeFromMerged(merged, write.phaseName) ??
          phaseModeFromRunState(merged, write.phaseKey),
      });
    } catch {
      continue; // could not enumerate — see the "failure to OBSERVE" note above
    }
    if (report.ok) continue;
    throw new Error(formatIncompleteTerminalWriteBack(write, report));
  }
}

export async function handleUpdateYamlFile(
  args: {
    fileId: string;
    patch: Record<string, unknown>;
    merge?: 'shallow' | 'two-level' | 'deep';
    validateAs?: { kind: 'phase-products'; phase: string };
    ifMatchRevisionId?: string;
    /** Only `pause_run` and `resume_run` set it: the patch is their `paused` block. */
    pauseCommand?: boolean;
  },
  driveClient: typeof drive = drive,
): Promise<{ id: string; name: string; modifiedTime: string; revisionVersion: string | undefined }> {
  const { fileId, patch, merge = 'shallow', validateAs, ifMatchRevisionId, pauseCommand } = args;

  // Pre-write contract guard: when the caller declares the patch is a
  // phase-products write, validate the products fragment against the
  // single-source schema BEFORE touching Drive. Drift (wrong nesting, bad URL,
  // unrecognized product block) fails loud here with the offending field
  // named — never silently shipping a blank ace-web summary section
  // (jjackson/ace#705). No Drive read/write happens on a rejected payload.
  if (validateAs?.kind === 'phase-products') {
    const phase = validateAs.phase;
    const products = (patch as any)?.phases?.[phase]?.products;
    const v = validatePhaseProductsFragment(phase, products);
    if (!v.valid) {
      const detail = v.issues.map((i) => `${i.path}: ${i.message}`).join('; ');
      throw new Error(
        `INVALID_PHASE_PRODUCTS: phases.${phase}.products does not match the run_state contract — ${detail}. ` +
        `Fix the write shape to match lib/phase-products-schema.ts (the same contract ace-web's summary reads).`,
      );
    }
  }

  // --- Write-time status enum guard (dimagi-internal/ace#992) -------------
  //
  // UNCONDITIONAL, not opt-in via validateAs. An opt-in guard cannot fix this
  // class: the agent that does not know the enum is exactly the agent that
  // will not pass the flag. This is a pure in-memory walk of `patch.phases.*`
  // — zero extra I/O, and a complete no-op when the patch carries no `phases`
  // key (opp.yaml, iterate state, decisions).
  //
  // It reads the PATCH, so it is merge-mode agnostic: `deep`, `two-level` and
  // `shallow` all carry `status` at the same path. Stated limit — it sees only
  // what THIS patch carries; a bad value already on Drive stays the read-time
  // fence's job.
  const statusWarnings: string[] = [];
  const patchPhases = (patch as any)?.phases;
  if (patchPhases && typeof patchPhases === 'object') {
    for (const [phaseName, block] of Object.entries(patchPhases as Record<string, any>)) {
      if (!block || typeof block !== 'object') continue;

      if (typeof block.status === 'string') {
        const spelling = classifyStatusSpelling('phase', block.status);
        if (spelling === 'unknown') {
          // REJECT at phase level. Warn-and-write is wrong here: it leaves the
          // bad value on Drive, which IS the defect. The refusal is typed, not
          // an interactive prompt, so an autonomous run reads the enum in the
          // error and retries in the same turn having spent no Drive I/O.
          throw new Error(
            `INVALID_PHASE_STATUS: phases.${phaseName}.status = "${block.status}" is not in the ` +
            `phase-status enum. Legal values: ${PHASE_STATUS_VALUES.join(' | ')}. ` +
            `Canonical for a finished phase is \`done\`. No Drive write happened.`,
          );
        }
        if (spelling === 'legacy-synonym') {
          // MUST NOT reject — ace#1151 deliberately made `complete` legal.
          statusWarnings.push(
            `phases.${phaseName}.status = "${block.status}" is a tolerated legacy synonym; write \`done\`.`,
          );
        }
      }

      // Step level warns rather than rejects: failing an entire N-step
      // write-back over one step word costs more than the slip, and
      // STEP_STATUSES is the looser, organically-grown vocabulary.
      if (block.steps && typeof block.steps === 'object') {
        for (const [stepName, step] of Object.entries(block.steps as Record<string, any>)) {
          if (!step || typeof step !== 'object' || typeof step.status !== 'string') continue;
          if (classifyStatusSpelling('step', step.status) !== 'canonical') {
            statusWarnings.push(
              `phases.${phaseName}.steps.${stepName}.status = "${step.status}" is not a canonical step status ` +
              `(${STEP_STATUS_VALUES.join(' | ')}).`,
            );
          }
        }
      }
    }
  }

  // A caller-supplied revision means the caller DECIDED something from that
  // revision (e.g. "no live dispatch claim" — ace#3352). Re-merging onto a
  // newer document would act on a decision the caller never made, so there is
  // exactly one attempt and a moved revision is refused, not retried.
  const maxAttempts = ifMatchRevisionId ? 1 : 2;
  let lastErr: any;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const current = await handleReadFile({ fileId }, driveClient);
    if (ifMatchRevisionId && current.revisionVersion && current.revisionVersion !== ifMatchRevisionId) {
      throw new Error(
        `revision_conflict: file ${fileId} revisionVersion is ${current.revisionVersion}, expected ${ifMatchRevisionId}. ` +
          `Another writer changed it after your read; nothing was written. Re-read, re-decide, retry.`,
      );
    }
    // Docs text/plain upload→export is NOT identity: interior blank-line runs
    // DOUBLE per round-trip (measured live: "A\n\nB" exports as 3 breaks,
    // "A\n\n\nB" as 5), so a folded scalar with one blank line grows
    // exponentially across update cycles until the Docs API rejects the write
    // (run_state.yaml hit 8.4MB on bednet-spot-check/20260609-0909,
    // jjackson/ace#751). Collapse 3+ break runs to exactly 2 before parsing —
    // this gives the cycle a fixpoint (1 blank line → Docs doubles to 2 →
    // collapsed back to 1 blank-line-equivalent on the next read) and
    // self-heals an already-ballooned doc on its next patch. Tradeoff: a
    // string scalar legitimately containing 2+ consecutive newlines is
    // clamped to 2 — acceptable for the YAML state docs this atom serves.
    const normalized = (current.content ?? '').replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n');
    const parsed = normalized.trim() ? YAML.parse(normalized) : {};
    const base: Record<string, unknown> = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
    let merged: Record<string, unknown>;
    if (merge === 'deep') {
      // Fully recursive merge — preserves sibling keys at every depth.
      merged = deepMerge(base, patch);
    } else {
      merged = { ...base };
      for (const [k, v] of Object.entries(patch)) {
        if (merge === 'two-level' && isPlainObject(v) && isPlainObject(base[k])) {
          // Merge child keys; patch wins on conflicts, base's other children
          // preserved. NOTE: only ONE level deep — a grandchild object in the
          // patch REPLACES its base counterpart wholesale. Use `deep` when the
          // patch targets a nested path and must not drop grandchild siblings.
          merged[k] = { ...(base[k] as Record<string, unknown>), ...v };
        } else {
          merged[k] = v;
        }
      }
    }
    if (current.name === 'run_state.yaml' && !pauseCommand) {
      const refusal = pauseWriteRefusal(base, merged);
      if (refusal) throw new Error(refusal);
    }

    // --- Write-time artifact gate for a TERMINAL phase write-back (ace#2174) -
    //
    // UNCONDITIONAL, like the status-enum guard above, and for the same reason:
    // the agent that writes `done` over a producer it skipped is exactly the
    // agent that would not pass an opt-in flag. Runs here, on the MERGED
    // document, because the phase's `mode` may have been written by an earlier
    // patch and `app-QA-only` legitimately drops eleven artifacts from the
    // required set (ace#1069) — evaluating the patch alone would refuse a
    // correct write. No Drive write has happened at this point.
    //
    // ace#892 shipped this same requirement as prose in `agents/commcare-setup.md`
    // plus two `required: true` manifest rows, and prose does not execute: on
    // poverty-graduation/20260905-1345 Phase 3 wrote done/pass with 9 of its 10
    // required artifacts absent, and Phases 4 and 5 ran on it.
    await assertTerminalPhaseArtifacts(fileId, patch, merged, driveClient);

    // Serialize under YAML **1.1** resolution rules. This does NOT change the
    // parse above (deliberately — see below); it changes only which scalars get
    // QUOTED on the way out.
    //
    // The default (YAML 1.2 core schema) emits the string 'yes' BARE, because
    // to a 1.2 reader a bare `yes` IS the string. PyYAML — ace-web's Python
    // side — resolves YAML 1.1, where bare `yes` is the boolean `true`. So the
    // default output means two different things to two readers of the same
    // file. Measured on bednet-check-2-visit/20260908-1544: the Phase 4
    // payability predicate landed as `question_value: yes`, read as "yes" by
    // the plugin and `True` by PyYAML (ace#2296). Stringifying under 1.1 quotes
    // every string a 1.1 reader would re-resolve (`yes|no|on|off|y|n`, base-60
    // scalars, ISO timestamps), which a 1.2 reader also reads as that string —
    // so the file means one thing to everyone. Verified against the real 94 KB
    // run_state: identical object under both dialects, +44 bytes.
    //
    // The READ stays on 1.2 on purpose. Parsing with 1.1 would coerce the bare
    // `yes` values already sitting in written files into booleans and write
    // them back as `true` — the read-modify-write corruption this fix exists to
    // prevent. Write 1.1-safe; keep reading 1.2-literally.
    //
    // One producer for all Drive YAML (lib/yaml-ambiguous-scalars.ts): 1.1-safe,
    // unfolded (`lineWidth: 0`), and alias-free.
    const newContent = stringifyDriveYaml(merged);

    // Size guard: a healthy ACE state doc is tens of KB; past ~1MB the Docs
    // API rejects the write with an opaque "Bad Request" that bricks every
    // subsequent phase write-back mid-run. Refuse loudly BEFORE the write,
    // naming the largest string scalar so the operator can trim the offending
    // key instead of bisecting the payload (jjackson/ace#751).
    const YAML_SIZE_CAP = 256 * 1024;
    if (newContent.length > YAML_SIZE_CAP) {
      const offender = findLargestStringScalar(merged);
      throw new Error(
        `YAML_BALLOON_DETECTED: serialized YAML is ${newContent.length} chars (cap ${YAML_SIZE_CAP}). ` +
          `Largest string scalar: ${offender.path} (${offender.size} chars). ` +
          `This usually means runaway content in one key (the Docs newline-amplification class, jjackson/ace#751) — ` +
          `trim or restructure that key (e.g. notes as a list of short strings) and retry. No write was performed.`,
      );
    }

    // --- Ruling-store shape guard, on the MERGED document ------------------
    //
    // The other three write atoms run the name-keyed guards on the bytes the
    // caller handed them. This atom BUILDS its bytes, so it is the one path a
    // malformed `inputs/decision-overrides.yaml` could still reach Drive
    // through — and the merge is exactly how it would happen: a patch adding
    // one row is valid in isolation and invalid against what is already there.
    // `current.name` comes free off the read this loop already performs.
    const yamlRefusal = rulingStoreWriteRefusal(String(current.name ?? ''), newContent);
    if (yamlRefusal) throw new Error(yamlRefusal);

    try {
      const resp = await withTransientRetry(() => driveClient.files.update({
        fileId,
        media: { mimeType: 'text/plain', body: newContent },
        fields: 'id, name, modifiedTime, version',
        supportsAllDrives: true,
      } as any));
      return {
        id: (resp.data as any).id,
        name: (resp.data as any).name,
        modifiedTime: (resp.data as any).modifiedTime,
        revisionVersion: (resp.data as any).version,
      };
    } catch (e: any) {
      lastErr = e;
      const msg = String(e?.message || '');
      if (!/revision_conflict/i.test(msg)) throw e;
      // fall through to next attempt: re-read, re-merge, re-write
    }
  }
  throw lastErr;
}

/** The same refusal for a whole-file write. A record that cannot be read has nothing to compare with. */
export function runStatePauseRefusal(name: string, before: string, after: string): string | null {
  if (name !== 'run_state.yaml') return null;
  try {
    return pauseWriteRefusal(YAML.parse(before), YAML.parse(after));
  } catch {
    return null;
  }
}

/** For the atoms that find a same-name file and replace it: refuse before anything is written. */
async function refusePauseOver(name: string, existingId: string, after: string, driveClient: typeof drive): Promise<void> {
  if (name !== 'run_state.yaml') return;
  const refusal = runStatePauseRefusal(name, (await handleReadFile({ fileId: existingId }, driveClient)).content ?? '', after);
  if (refusal) throw new Error(refusal);
}

/** Read the run's record, let `change` decide, and write its block unless the record moved meanwhile. */
async function changePause(fileId: string, change: (state: Record<string, any>) => PauseChange, driveClient: typeof drive) {
  for (let attempt = 1; ; attempt++) {
    const current = await handleReadFile({ fileId }, driveClient);
    if (current.name !== 'run_state.yaml') throw new Error(`${current.name} is not a run_state.yaml. Nothing was written.`);
    const state = YAML.parse(current.content ?? '');
    if (!isPlainObject(state)) throw new Error('This run_state.yaml holds no run record. Nothing was written.');
    const done = change(state);
    if (!done.changed) return done;
    try {
      const { revisionVersion } = await handleUpdateYamlFile(
        { fileId, patch: { paused: done.paused }, ifMatchRevisionId: current.revisionVersion, pauseCommand: true }, driveClient);
      return { ...done, revisionVersion };
    } catch (e: any) {
      // A run at work writes often.
      if (attempt >= 3 || !/revision_conflict/.test(String(e?.message))) throw e;
    }
  }
}

export const handlePauseRun = (a: { fileId: string; by: string; reason: string }, driveClient: typeof drive = drive, now = Date.now()) =>
  changePause(a.fileId, (state) => pauseRun(state, a, now), driveClient);

export const handleResumeRun = (a: { fileId: string; by: string }, driveClient: typeof drive = drive, now = Date.now()) =>
  changePause(a.fileId, (state) => resumeRun(state, a, now), driveClient);

/**
 * Create-folder handler, exported for unit testing with a mocked Drive client.
 *
 * Default behavior is find-or-create: if a folder with the same `name` already
 * exists under `parentFolderId` (non-trashed), return that one instead of
 * creating a duplicate. This closes a class of silent bug where parallel skill
 * writes each created a fresh same-named folder under a run root (observed:
 * two `verdicts/` folders under `leep-paint-collection/runs/20260503-2128/`).
 *
 * Pass `findOrCreate: false` to opt out — only do this when you specifically
 * need a separate sibling.
 */
export async function handleCreateFolder(
  args: { name: string; parentFolderId: string; findOrCreate?: boolean },
  driveClient: typeof drive = drive,
  opts: { sleep?: (ms: number) => Promise<void> } = {},
): Promise<{ id: string; name: string; webViewLink?: string }> {
  const { name, parentFolderId, findOrCreate = true } = args;
  const retry = <T>(op: () => Promise<T>) => withTransientRetry(op, opts);
  const guard = await assertParentOnSharedDrive(parentFolderId, driveClient);
  if (!guard.ok) throw new Error(guard.message);
  if (findOrCreate) {
    const escaped = name.replace(/'/g, "\\'");
    const list = await retry(() => driveClient.files.list({
      q: `mimeType='application/vnd.google-apps.folder' and name='${escaped}' and '${parentFolderId}' in parents and trashed=false`,
      fields: 'files(id, name, webViewLink)',
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
    }));
    const existing = list.data.files?.[0];
    if (existing?.id) {
      return { id: existing.id, name: existing.name!, webViewLink: existing.webViewLink ?? undefined };
    }
  }
  const resp = await retry(() => driveClient.files.create({
    requestBody: {
      name,
      mimeType: 'application/vnd.google-apps.folder',
      parents: [parentFolderId],
    },
    fields: 'id, name, webViewLink',
    supportsAllDrives: true,
  }));

  // Reconcile (ace#1417) — this atom's own description says it exists to close
  // "the duplicate-`verdicts/` class of bug from parallel skill writes", so
  // parallel writes are the stated design case and were precisely the case the
  // implementation did not handle.
  if (findOrCreate) {
    const escaped2 = name.replace(/'/g, "\\'");
    const after = await retry(() => driveClient.files.list({
      q: `mimeType='application/vnd.google-apps.folder' and name='${escaped2}' and '${parentFolderId}' in parents and trashed=false`,
      fields: 'files(id, createdTime)',
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
    }));
    const siblings = (after?.data?.files ?? []).map((f) => ({
      id: f.id!,
      createdTime: f.createdTime ?? null,
    }));
    const verdict = reconcileAfterCreate(resp.data.id!, siblings);
    if (verdict.action === 'adopt') {
      // A folder has no content to merge, but it may already have CHILDREN if
      // a sibling skill wrote into it in the window. Trashing it would take
      // them with it, so only reclaim an empty one; a populated duplicate is
      // left for /ace:sweep drive rather than silently destroyed.
      const kids = await retry(() => driveClient.files.list({
        q: `'${verdict.trashId}' in parents and trashed=false`,
        fields: 'files(id)',
        pageSize: 1,
        supportsAllDrives: true,
        includeItemsFromAllDrives: true,
      }));
      if ((kids?.data?.files ?? []).length === 0) {
        await retry(() => driveClient.files.update({
          fileId: verdict.trashId,
          requestBody: { trashed: true },
          fields: 'id',
          supportsAllDrives: true,
        }));
      } else {
        console.warn(
          `[ace-gdrive] handleCreateFolder: duplicate folder "${name}" (${verdict.trashId}) ` +
            `already has children — left in place for /ace:sweep drive (ace#1417)`,
        );
      }
      const canon = await retry(() => driveClient.files.get({
        fileId: verdict.canonicalId,
        fields: 'id, name, webViewLink',
        supportsAllDrives: true,
      }));
      return {
        id: canon.data.id!,
        name: canon.data.name!,
        webViewLink: canon.data.webViewLink ?? undefined,
      };
    }
  }

  return { id: resp.data.id!, name: resp.data.name!, webViewLink: resp.data.webViewLink ?? undefined };
}

/**
 * Normalize a Drive mimeType for comparison: lowercase, parameters stripped.
 * Drive may echo `text/markdown; charset=utf-8` where the caller sent
 * `text/markdown`; those are the same type and must not read as a mismatch.
 */
export function normalizeMimeType(m: string | null | undefined): string {
  return (m ?? '').split(';')[0]!.trim().toLowerCase();
}

/**
 * Does a find-or-create reuse of `existing` honour the caller's requested
 * `mimeType`, or would replacing its bytes silently keep the OLD type?
 *
 * ## The defect this exists to make impossible (ace#2102)
 *
 * `handleUploadBinary`'s reuse path calls `files.update` with `media` only.
 * A media update NEVER changes an existing file's type: upload `text/markdown`
 * bytes into a file that is already a Google Doc and Drive runs them back
 * through the Docs IMPORTER, returns 200, and the file is still a Doc with
 * every `#`, `**` and list marker converted away. Reproduced live 2026-09-07
 * against `origin/main` (0.13.1296): `drive_upload_binary({name:
 * 'probe.source.md', mimeType: 'text/markdown'})` over a same-name Doc
 * returned `mimeType: application/vnd.google-apps.document, reused: true`,
 * and the read-back was `Heading one\r\nbold and a list:` — markers gone.
 *
 * That is why ace#1991's remedy did not survive a re-run. #1991 repointed six
 * `.source.md` producers at this atom, which is correct on a FIRST write into
 * a clean folder. A re-run writes into a folder that already holds the
 * previous run's Doc of that name, and find-or-create then lands the correct
 * bytes inside the wrong container. A *create* is not an *update*: the fix
 * held for exactly the path it was tested on.
 *
 * ## Why REPLACE and not refuse
 *
 * Refusing would halt every producer on every folder written before #1991 —
 * i.e. every historical run — which is the ace#1238 deadlock class (a guard
 * that predicts trouble and stops the work). Replacing reaches the state the
 * caller asked for and heals the folder on the next run, which is
 * "preconditions are restored, not adapted" applied to an artifact.
 *
 * Drive cannot convert a Google-native file to a binary type in place, so the
 * only route to the requested type is a new file. The mismatched file is
 * TRASHED (recoverable for 30 days, and excluded by the `trashed=false`
 * lookup) BEFORE the create, so a failure between the two leaves ZERO files —
 * which `verify_phase_artifacts` reports loudly — rather than two same-name
 * siblings, which is the silent duplicate class #1324 closed.
 *
 * A missing `mimeType` on the existing file counts as a mismatch: we ask for
 * the field explicitly, so its absence means we cannot prove the reuse is
 * safe, and an unprovable reuse is the exact thing that shipped.
 */
export function reuseHonoursMimeType(
  existingMimeType: string | null | undefined,
  requestedMimeType: string,
): boolean {
  const existing = normalizeMimeType(existingMimeType);
  if (!existing) return false;
  return existing === normalizeMimeType(requestedMimeType);
}

/**
 * Binary-upload handler, exported for unit testing with a mocked Drive client.
 *
 * Default behavior is find-or-create, matching every other Drive create atom
 * (`drive_create_file`, `drive_create_doc_from_markdown`, `drive_create_folder`).
 * This atom was the one that never got the treatment (dimagi-internal/ace#1324):
 * a corrected re-upload of the same artifact name left TWO live files in the
 * phase folder. That is not just a stray file — `verify_phase_artifacts` walks
 * the folder and matches by NAME, so both copies satisfy "present" and the
 * fence passes while a name-based read downstream may resolve either one. For
 * a Phase 2 artifact that is Phase 3/6 ground truth, the stale copy is a
 * silent wrong answer.
 *
 * Reuse REPLACES the bytes via `files.update` and keeps the id, so every URL
 * already shared stays valid — the same contract `handleCreateFile` offers.
 * Pass `findOrCreate: false` to force a new sibling.
 *
 * Reuse is conditional on the TYPE matching (ace#2102): a media update cannot
 * change an existing file's mimeType, so reusing a Google Doc for a
 * `text/markdown` write silently re-converts the bytes and reports success.
 * When the types differ the existing file is trashed and a new one created at
 * the requested type; the response carries `replacedMismatchedType` so the
 * swap is visible to the caller. See `reuseHonoursMimeType`.
 */
export async function handleUploadBinary(
  args: {
    name: string;
    buffer: Buffer;
    mimeType: string;
    parentFolderId: string;
    shareAnyoneWithLink?: boolean;
    findOrCreate?: boolean;
  },
  driveClient: typeof drive = drive,
): Promise<{
  id: string;
  name: string;
  mimeType?: string;
  size?: string;
  webViewLink?: string;
  sharing: 'anyone-with-link' | 'sa-only';
  reused?: boolean;
  replacedMismatchedType?: { from: string; to: string; trashedFileId: string };
}> {
  const { name, buffer, mimeType, parentFolderId, shareAnyoneWithLink, findOrCreate = true } = args;
  const guard = await assertParentOnSharedDrive(parentFolderId, driveClient);
  if (!guard.ok) throw new Error(guard.message);

  let fileId: string | undefined;
  let fileName = name;
  let outMime: string | undefined;
  let size: string | undefined;
  let webViewLink: string | undefined;
  let reused = false;
  let replacedMismatchedType: { from: string; to: string; trashedFileId: string } | undefined;

  if (findOrCreate) {
    const escaped = name.replace(/'/g, "\\'");
    const list = await driveClient.files.list({
      q: `name='${escaped}' and '${parentFolderId}' in parents and trashed=false and mimeType!='application/vnd.google-apps.folder'`,
      fields: 'files(id, name, webViewLink, mimeType)',
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
    } as any);
    const existing = (list.data as any).files?.[0];
    if (existing?.id) await refusePauseOver(name, existing.id, buffer.toString('utf8'), driveClient);
    if (existing?.id && !reuseHonoursMimeType(existing.mimeType, mimeType)) {
      // A media update cannot RETYPE a file, so reusing this one would land the
      // caller's bytes inside the wrong container and still report success
      // (ace#2102). Bin it BEFORE the create, so a failure between the two
      // leaves ZERO files (loud) rather than two same-name siblings (silent —
      // the ace#1324 class).
      await driveClient.files.update({
        fileId: existing.id,
        requestBody: { trashed: true },
        supportsAllDrives: true,
      } as any);
      replacedMismatchedType = {
        from: normalizeMimeType(existing.mimeType) || 'unknown',
        to: mimeType,
        trashedFileId: existing.id,
      };
    } else if (existing?.id) {
      const updated = await driveClient.files.update({
        fileId: existing.id,
        media: { mimeType, body: Readable.from(buffer) },
        fields: 'id, name, webViewLink, mimeType, size',
        supportsAllDrives: true,
      } as any);
      fileId = existing.id;
      fileName = (updated.data as any).name ?? existing.name;
      outMime = (updated.data as any).mimeType;
      size = (updated.data as any).size;
      webViewLink = (updated.data as any).webViewLink ?? existing.webViewLink ?? undefined;
      reused = true;
    }
  }

  if (!fileId) {
    const created = await driveClient.files.create({
      requestBody: { name, mimeType, parents: [parentFolderId] },
      media: { mimeType, body: Readable.from(buffer) },
      fields: 'id, name, webViewLink, mimeType, size',
      supportsAllDrives: true,
    } as any);
    fileId = (created.data as any).id;
    fileName = (created.data as any).name;
    outMime = (created.data as any).mimeType;
    size = (created.data as any).size;
    webViewLink = (created.data as any).webViewLink ?? undefined;
  }

  let sharing: 'anyone-with-link' | 'sa-only' = 'sa-only';
  if (shareAnyoneWithLink && fileId) {
    await driveClient.permissions.create({
      fileId,
      supportsAllDrives: true,
      requestBody: { role: 'reader', type: 'anyone' },
    } as any);
    sharing = 'anyone-with-link';
  }

  return {
    id: fileId!,
    name: fileName,
    mimeType: outMime,
    size,
    webViewLink,
    sharing,
    reused: reused || undefined,
    replacedMismatchedType,
  };
}

/**
 * The one mimeType `drive_create_file` produces. Exported so the guard and its
 * tests cannot drift from the value `handleCreateFile` actually posts.
 */
export const CREATE_FILE_MIME_TYPE = 'application/vnd.google-apps.document';

/**
 * Refuse a `mimeType` this atom cannot honour — loudly, and with the call that
 * can (ace#1991).
 *
 * ## Why a REFUSAL and not a mode flag
 *
 * `skills/idea-to-pdd` § step 6b told its executor to write the PDD's source
 * companion "via `drive_create_file` with `mimeType: 'text/markdown'` … NOT
 * `drive_create_doc_from_markdown` — rendering the source copy converts it to
 * a Doc as well and destroys the very bytes this step exists to preserve".
 * Both halves were unsatisfiable: there was no `mimeType` parameter, so the
 * MCP schema dropped the key, and `handleCreateFile` converts unconditionally.
 * The instruction reached the exact outcome it forbade, through the atom it
 * named as the safe one — and six sibling skills carried the same line.
 *
 * The obvious fix is to add the parameter and branch to a media upload for
 * `text/*`. That is wrong, because `drive_upload_binary` ALREADY does exactly
 * that — its own description says the file "lands as its native type (NOT
 * auto-converted to a Google Doc — that's what `drive_create_file` is for)".
 * Two atoms partition this space cleanly today; giving one of them a mode flag
 * that makes it behave like the other collapses the partition and re-opens the
 * confusion at a place where the failure is SILENT.
 *
 * So the atom keeps one outcome, and the mistake stops being silent: the
 * parameter exists only to be refused, and the refusal is the documentation an
 * agent actually reads — the one that arrives at the moment of the error.
 */
export function assertCreateFileMimeType(
  mimeType: string | undefined,
  ctx: { name: string; parentFolderId: string; localFilePath?: string },
): void {
  if (mimeType === undefined || mimeType === CREATE_FILE_MIME_TYPE) return;
  const source = ctx.localFilePath
    ? `localFilePath: '${ctx.localFilePath}'`
    : 'localFilePath: \'/abs/path/to/the/file\'';
  throw new Error(
    `drive_create_file cannot create '${mimeType}' — it ALWAYS creates a Google Doc ` +
    `(${CREATE_FILE_MIME_TYPE}), which converts markdown markers to Docs styling and does not ` +
    `preserve bytes. Use drive_upload_binary, which uses Drive's media-upload path and lands the ` +
    `file as its native type:\n\n` +
    `  drive_upload_binary({ name: '${ctx.name}', ${source}, ` +
    `mimeType: '${mimeType}', parentFolderId: '${ctx.parentFolderId}' })\n\n` +
    `Same find-or-create semantics (a same-name sibling has its BYTES replaced and keeps its id), ` +
    `and drive_read_file reads it back verbatim via alt=media rather than as a Doc export. ` +
    `Despite the name, drive_upload_binary is the right atom for TEXT whose bytes matter — ` +
    `text/markdown, text/csv, application/json (ace#1991).`,
  );
}

/**
 * Create-file handler, exported for unit testing with a mocked Drive client.
 *
 * Uploads `content` as a Google Doc body via Drive's two-step
 * (create-then-import) flow. Body is sent with explicit
 * `text/plain; charset=utf-8` so non-ASCII text (em-dashes, accented
 * characters, smart quotes, etc.) round-trips correctly — without the
 * charset hint Drive's import path mis-decodes the bytes and the upload
 * fails with `Internal Error` (observed during ACE Phase 7 Stage 1
 * synthetic-data-generate smoke on 2026-05-06).
 *
 * Default behavior is find-or-update: if a same-name file exists under
 * `parentFolderId` (non-trashed), the existing file's content is replaced
 * with `content` and its id is returned — no duplicate is created. This
 * matches `handleCreateFolder`'s find-or-create semantics and closes the
 * duplicate-Drive-file class of bug from transient 5xx retries (the call
 * actually succeeded server-side but the model retried, creating a
 * second copy). Pass `findOrCreate: false` to opt out.
 */
export async function handleCreateFile(
  args: {
    name: string;
    content: string;
    parentFolderId: string;
    findOrCreate?: boolean;
    expectAbsent?: boolean;
  },
  driveClient: typeof drive = drive,
  opts: { sleep?: (ms: number) => Promise<void> } = {},
): Promise<{
  id: string;
  name: string;
  webViewLink?: string;
  reused?: boolean;
  displaced?: DisplacedContent;
}> {
  const { name, content, parentFolderId, findOrCreate = true, expectAbsent = false } = args;
  const retry = <T>(op: () => Promise<T>) => withTransientRetry(op, opts);
  const guard = await assertParentOnSharedDrive(parentFolderId, driveClient);
  if (!guard.ok) throw new Error(guard.message);

  // Body upload — explicit charset closes the non-ASCII Internal Error
  // class. `text/plain; charset=utf-8` makes Drive's Doc-import path
  // decode the body as UTF-8 instead of falling through to a default
  // that mis-handles multi-byte sequences.
  const bodyMedia = { mimeType: 'text/plain; charset=utf-8', body: content };

  // `expectAbsent` is an assertion about the NAME, so it needs the lookup even
  // when findOrCreate is off (where the write would otherwise be a blind
  // sibling create — silent in its own way).
  if (findOrCreate || expectAbsent) {
    const escaped = name.replace(/'/g, "\\'");
    const list = await retry(() => driveClient.files.list({
      q: `name='${escaped}' and '${parentFolderId}' in parents and trashed=false and mimeType!='application/vnd.google-apps.folder'`,
      // Widened for ace#2338: the reuse below replaces this file's content, and
      // these fields are what let it say WHAT it replaced. They ride along on a
      // list call the find-or-update path already makes — zero extra requests.
      fields: `files(${DISPLACEMENT_FILE_FIELDS})`,
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
    }));
    const existing = list.data.files?.[0];
    // Refuse BEFORE any write, so a caller that guessed wrong loses nothing.
    if (expectAbsent) {
      assertExpectedAbsent(existing as any, {
        atom: 'drive_create_file', name, parentFolderId,
      });
    }
    if (findOrCreate && existing?.id) {
      // Update content of existing file and return its id — no new file
      // gets created.
      await refusePauseOver(name, existing.id, content, driveClient);
      const displaced = describeDisplaced(existing as any);
      await retry(() => driveClient.files.update({
        fileId: existing.id!,
        media: bodyMedia,
        fields: 'id',
        supportsAllDrives: true,
      }));
      return {
        id: existing.id,
        name: existing.name!,
        webViewLink: existing.webViewLink ?? undefined,
        reused: true,
        displaced,
      };
    }
  }

  const created = await retry(() => driveClient.files.create({
    requestBody: {
      name,
      mimeType: 'application/vnd.google-apps.document',
      parents: [parentFolderId],
    },
    fields: 'id, name, webViewLink',
    supportsAllDrives: true,
  }));
  let fileId = created.data.id!;

  await retry(() => driveClient.files.update({
    fileId,
    media: bodyMedia,
    fields: 'id',
    supportsAllDrives: true,
  }));

  // Reconcile (ace#1417). The findOrCreate lookup above is check-then-act, so
  // a concurrent writer of the same name can have created its own file in the
  // window — which for a large markdown body is minutes, not milliseconds.
  // Re-list and converge: if we lost the race, apply our content to the
  // canonical file and trash the one WE made. Never trash another writer's
  // file, and never discard our own content — that is what findOrCreate would
  // have done had it seen the file.
  if (findOrCreate) {
    const escaped2 = name.replace(/'/g, "\\'");
    const after = await retry(() => driveClient.files.list({
      q: `name='${escaped2}' and '${parentFolderId}' in parents and trashed=false and mimeType!='application/vnd.google-apps.folder'`,
      fields: `files(createdTime, ${DISPLACEMENT_FILE_FIELDS})`,
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
    }));
    const siblings = (after?.data?.files ?? []).map((f) => ({
      id: f.id!,
      createdTime: f.createdTime ?? null,
    }));
    const verdict = reconcileAfterCreate(fileId, siblings);
    if (verdict.action === 'adopt') {
      // Adopting means overwriting the canonical file — which, by construction
      // of this branch, is ANOTHER writer's (ace#1417). Report the displacement
      // for the same reason the reuse path does (ace#2338).
      const canonMeta = (after?.data?.files ?? []).find((f) => f.id === verdict.canonicalId);
      const displacedByAdopt = canonMeta ? describeDisplaced(canonMeta as any) : undefined;
      await retry(() => driveClient.files.update({
        fileId: verdict.canonicalId,
        media: bodyMedia,
        fields: 'id',
        supportsAllDrives: true,
      }));
      await retry(() => driveClient.files.update({
        fileId: verdict.trashId,
        requestBody: { trashed: true },
        fields: 'id',
        supportsAllDrives: true,
      }));
      const canon = await retry(() => driveClient.files.get({
        fileId: verdict.canonicalId,
        fields: 'id, name, webViewLink',
        supportsAllDrives: true,
      }));
      console.warn(
        `[ace-gdrive] handleCreateFile: lost a findOrCreate race on "${name}" — ` +
          `adopted ${verdict.canonicalId}, trashed our duplicate ${verdict.trashId} (ace#1417)`,
      );
      return {
        id: canon.data.id!,
        name: canon.data.name!,
        webViewLink: canon.data.webViewLink ?? undefined,
        reused: true,
        displaced: displacedByAdopt,
      };
    }
  }

  return {
    id: fileId,
    name: created.data.name!,
    webViewLink: created.data.webViewLink ?? undefined,
    reused: false,
  };
}

/**
 * Create-doc-from-markdown handler, exported for unit testing.
 *
 * Companion to `handleCreateFile`. Where `handleCreateFile` uploads body
 * as `text/plain` (markdown markers stay literal), this one uploads as
 * `text/markdown` with target mime `application/vnd.google-apps.document`
 * — Drive's import service natively converts headings, bold/italic, lists,
 * links, code fences, and tables into native Doc runs. The Docs outline
 * sidebar populates correctly because the converted paragraphs use
 * `HEADING_1/2/3` named styles.
 *
 * Find-or-create semantics match `handleCreateFile`: a same-name non-trashed
 * file under the parent is overwritten in place, no duplicate created.
 */
export async function handleCreateDocFromMarkdown(
  args: {
    name: string;
    markdown: string;
    parentFolderId: string;
    findOrCreate?: boolean;
    expectAbsent?: boolean;
  },
  driveClient: typeof drive = drive,
  opts: { sleep?: (ms: number) => Promise<void> } = {},
): Promise<{
  id: string;
  name: string;
  webViewLink?: string;
  reused?: boolean;
  displaced?: DisplacedContent;
  readBackChars?: number;
}> {
  const { name, markdown, parentFolderId, findOrCreate = true, expectAbsent = false } = args;
  const retry = <T>(op: () => Promise<T>) => withTransientRetry(op, opts);
  const guard = await assertParentOnSharedDrive(parentFolderId, driveClient);
  if (!guard.ok) throw new Error(guard.message);

  // Body uploaded as text/markdown so Drive's import service runs the
  // markdown→gdoc conversion (headings, bold, lists, links, code, tables).
  // Target mime is the native Google Doc — Drive picks the conversion path
  // from the source/target mime pair.
  //
  // A FRESH stream per attempt (ace#2592). A Readable is single-use: this was
  // one object built here and handed to every `retry()` attempt, so after a
  // transient failure the retry re-sent an EXHAUSTED stream — a 0-byte body.
  // Drive imports 0 bytes of markdown as an empty Doc and answers 200, so the
  // call reported success over an empty document. Measured on
  // spark-facilitator/20261001-2208 Phase 6: a 1,516-word FAQ republish took
  // 96s (a failed first attempt + backoff) and left the Doc at 0 characters.
  const bodyBytes = Buffer.from(markdown, 'utf-8');
  const bodyMedia = () => ({
    mimeType: 'text/markdown',
    body: Readable.from(bodyBytes),
  });
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));

  if (findOrCreate || expectAbsent) {
    const escaped = name.replace(/'/g, "\\'");
    const list = await retry(() => driveClient.files.list({
      q: `name='${escaped}' and '${parentFolderId}' in parents and trashed=false and mimeType!='application/vnd.google-apps.folder'`,
      // Widened for ace#2338 — see handleCreateFile. Zero extra Drive calls.
      fields: `files(${DISPLACEMENT_FILE_FIELDS})`,
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
    }));
    const existing = list.data.files?.[0];
    if (expectAbsent) {
      assertExpectedAbsent(existing as any, {
        atom: 'drive_create_doc_from_markdown', name, parentFolderId,
      });
    }
    if (findOrCreate && existing?.id) {
      // Overwrite existing file's content with the new markdown.
      // files.update with a markdown body re-runs the conversion server-side.
      const displaced = describeDisplaced(existing as any);
      await retry(() => driveClient.files.update({
        fileId: existing.id!,
        media: bodyMedia(),
        fields: 'id',
        supportsAllDrives: true,
      }));
      const readBackChars = await assertImportedDocNotEmpty(
        { fileId: existing.id, name, markdown }, driveClient, retry, sleep,
      );
      return {
        id: existing.id,
        name: existing.name!,
        webViewLink: existing.webViewLink ?? undefined,
        reused: true,
        displaced,
        readBackChars,
      };
    }
  }

  // Single-call create+convert: requestBody.mimeType = target gdoc,
  // media.mimeType = source markdown. Drive's import service does the work.
  const created = await retry(() => driveClient.files.create({
    requestBody: {
      name,
      mimeType: 'application/vnd.google-apps.document',
      parents: [parentFolderId],
    },
    media: bodyMedia(),
    fields: 'id, name, webViewLink',
    supportsAllDrives: true,
  }));

  const readBackChars = await assertImportedDocNotEmpty(
    { fileId: created.data.id!, name, markdown }, driveClient, retry, sleep,
  );
  return {
    id: created.data.id!,
    name: created.data.name!,
    webViewLink: created.data.webViewLink ?? undefined,
    reused: false,
    readBackChars,
  };
}

/** True when a markdown body carries at least one letter or digit — i.e. an
 *  import of it SHOULD leave readable text in the Doc. Markup-only input
 *  (`---`, blank lines) can legitimately import as an empty body. */
export function markdownHasReadableText(markdown: string): boolean {
  return /[\p{L}\p{N}]/u.test(markdown);
}

/**
 * Read the imported Doc back and refuse an EMPTY result from non-empty input
 * (ace#2592). The class-level preventer behind the retry-stream fix above:
 * whatever empties a Doc — an exhausted upload stream, an importer that
 * silently drops a construct, a future regression — the atom no longer
 * reports success over it. One re-read after a short pause guards against a
 * read racing the import; a second empty read throws `DOC_IMPORT_EMPTY`.
 * Returns the read-back text length so callers can compare it to the source.
 */
async function assertImportedDocNotEmpty(
  args: { fileId: string; name: string; markdown: string },
  driveClient: typeof drive,
  retry: <T>(op: () => Promise<T>) => Promise<T>,
  sleep: (ms: number) => Promise<void>,
): Promise<number> {
  const readText = async (): Promise<string> => {
    const resp = await retry(() => driveClient.files.export(
      { fileId: args.fileId, mimeType: 'text/plain' },
      { responseType: 'text' },
    ));
    return typeof resp.data === 'string' ? resp.data : String(resp.data ?? '');
  };
  let text = await readText();
  if (!markdownHasReadableText(args.markdown) || markdownHasReadableText(text)) {
    return text.trim().length;
  }
  await sleep(2000);
  text = await readText();
  if (markdownHasReadableText(text)) return text.trim().length;
  throw new Error(
    `DOC_IMPORT_EMPTY: drive_create_doc_from_markdown wrote "${args.name}" (${args.fileId}) from ` +
      `${args.markdown.length} chars of markdown, but the Doc reads back with ${text.trim().length} ` +
      `chars of text. The write is NOT a success — the published document is empty. Re-issue the same ` +
      `call (find-or-update reuses this id); if it repeats, the importer is dropping this markdown ` +
      `(ace#2592).`,
  );
}

/**
 * Create-shortcut handler, exported for unit testing with a mocked Drive client.
 *
 * Creates a Google Drive shortcut (mimeType `application/vnd.google-apps.shortcut`)
 * pointing at `targetId`, parented under `parentFolderId`. With `findOrReplace=true`,
 * any prior same-name file/shortcut under the parent is deleted first — semantically
 * "replace the old pointer with a new one." Used by the orchestrator (Task 28 of
 * the run-folder-readability plan) to refresh `<opp>/current/` shortcuts after
 * each phase completes.
 */
export async function handleCreateShortcut(
  args: { name: string; parentFolderId: string; targetId: string; findOrReplace?: boolean },
  driveClient: typeof drive = drive,
): Promise<{ id: string; name: string; webViewLink?: string }> {
  const { name, parentFolderId, targetId, findOrReplace = false } = args;
  const guard = await assertParentOnSharedDrive(parentFolderId, driveClient);
  if (!guard.ok) throw new Error(guard.message);
  if (findOrReplace) {
    const escaped = name.replace(/'/g, "\\'");
    const list = await driveClient.files.list({
      q: `name='${escaped}' and '${parentFolderId}' in parents and trashed=false`,
      fields: 'files(id)',
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
    });
    for (const existing of list.data.files ?? []) {
      await driveClient.files.delete({ fileId: existing.id!, supportsAllDrives: true });
    }
  }
  const created = await driveClient.files.create({
    requestBody: {
      name,
      mimeType: 'application/vnd.google-apps.shortcut',
      parents: [parentFolderId],
      shortcutDetails: { targetId },
    },
    fields: 'id, name, webViewLink',
    supportsAllDrives: true,
  });
  return {
    id: created.data.id!,
    name: created.data.name!,
    webViewLink: created.data.webViewLink ?? undefined,
  };
}

// 12. Create a folder in Google Drive
server.tool(
  'drive_create_folder',
  'Create a new folder in Google Drive, inside the given parent folder. By default, find-or-create: if a same-named folder already exists under the parent, that folder is returned instead of creating a duplicate (closes the duplicate-`verdicts/` class of bug from parallel skill writes). Pass findOrCreate:false to force a new sibling. The parent MUST be a folder on a Shared Drive — when the parent is in My Drive (or unset), the new folder lands in the SA\'s My Drive root and every subsequent file write into it fails with a "user storage quota exceeded" error. ACE uses this to set up the per-opportunity folder structure (ACE/<opp-name>/).',
  {
    name: z.string().describe('Name for the new folder'),
    parentFolderId: z.string().min(1).describe('Required. Parent folder ID — MUST be a folder on a Shared Drive (the MCP verifies this before writing).'),
    findOrCreate: z.boolean().optional().describe('When true (default), reuse an existing same-named folder under the parent if one exists; otherwise always create. Default: true. Set to false only when you specifically want a separate sibling.'),
  },
  async ({ name: folderName, parentFolderId, findOrCreate }) => {
    try {
      const r = await handleCreateFolder({ name: folderName, parentFolderId, findOrCreate }, drive);
      return result(r);
    } catch (e: any) {
      return error(e.message);
    }
  },
);

// 12b. Create a Drive shortcut pointing at an existing file/folder
server.tool(
  'drive_create_shortcut',
  'Create a Google Drive shortcut (mimeType application/vnd.google-apps.shortcut) under `parentFolderId` pointing at `targetId`. The orchestrator uses this to refresh `<opp>/current/` shortcuts after each phase completes — e.g. `<opp>/current/connect-opp-summary.md → runs/<latest>/4-connect/connect-opp-setup.md`. With findOrReplace=true, any prior file/shortcut with the same `name` under the parent is deleted before the new shortcut is created (semantics: "swap the pointer atomically"). Default findOrReplace=false because Drive permits multiple same-named entries; only set it to true when you intend the shortcut to be a single canonical pointer. The parent MUST live on a Shared Drive — same Service Account quota constraint as drive_create_file / drive_create_folder.',
  {
    name: z.string().min(1).describe('Display name for the shortcut (include the extension to mirror the target — e.g., "connect-opp-summary.md").'),
    parentFolderId: z.string().min(1).describe('Required. Parent folder ID — MUST be a folder on a Shared Drive (the MCP verifies this before writing).'),
    targetId: z.string().min(1).describe('The file or folder ID the shortcut should point at.'),
    findOrReplace: z.boolean().optional().describe('When true, delete any prior same-name file/shortcut under `parentFolderId` before creating. Default: false. Use true to make `current/` pointers idempotent.'),
  },
  async ({ name: shortcutName, parentFolderId, targetId, findOrReplace }) => {
    try {
      const r = await handleCreateShortcut({ name: shortcutName, parentFolderId, targetId, findOrReplace }, drive);
      return result(r);
    } catch (e: any) {
      return error(e.message);
    }
  },
);

// 13. Move a file into a different folder
server.tool(
  'drive_move_file',
  'Move an existing file into a different folder in Google Drive',
  {
    fileId: z.string().describe('The file ID to move'),
    newParentFolderId: z.string().describe('The destination folder ID'),
  },
  async ({ fileId, newParentFolderId }) => {
    try {
      const file = await drive.files.get({ fileId, fields: 'parents', supportsAllDrives: true });
      const previousParents = (file.data.parents || []).join(',');

      const resp = await drive.files.update({
        fileId,
        addParents: newParentFolderId,
        removeParents: previousParents,
        fields: 'id, name, parents, webViewLink',
        supportsAllDrives: true,
      });
      return result({ id: resp.data.id, name: resp.data.name, webViewLink: resp.data.webViewLink });
    } catch (e: any) {
      return error(e.message);
    }
  },
);

// 14. Rename a file or folder (just changes the name; parents unchanged)
server.tool(
  'drive_rename_file',
  'Rename an existing file or folder in Google Drive. Only the display name changes — file ID, parents, content, and web link stay the same. Useful for in-place file renames (e.g. state.yaml → run_state.yaml during the 0.11.4 migration).',
  {
    fileId: z.string().describe('The file or folder ID to rename'),
    newName: z.string().min(1).describe('The new file/folder name'),
  },
  async ({ fileId, newName }) => {
    try {
      const resp = await drive.files.update({
        fileId,
        requestBody: { name: newName },
        fields: 'id, name, webViewLink, mimeType',
        supportsAllDrives: true,
      });
      return result({
        id: resp.data.id,
        name: resp.data.name,
        mimeType: resp.data.mimeType,
        webViewLink: resp.data.webViewLink,
      });
    } catch (e: any) {
      return error(e.message);
    }
  },
);

// 15. Move a file or folder to the Drive bin (recoverable for 30 days)
server.tool(
  'drive_trash_file',
  'Move a file or folder to the Google Drive bin. Recoverable for 30 days via the Drive UI; after that, Drive permanently deletes it. Use this for cleanup paths where you want the operation reversible — e.g. removing the stub `state.yaml` files left after the 0.11.4 → run_state.yaml migration. Sets `trashed: true` via files.update; does NOT call files.delete (which is irreversible).',
  {
    fileId: z.string().describe('The file or folder ID to trash'),
  },
  async ({ fileId }) => {
    try {
      const resp = await drive.files.update({
        fileId,
        requestBody: { trashed: true },
        fields: 'id, name, trashed',
        supportsAllDrives: true,
      });
      return result({
        id: resp.data.id,
        name: resp.data.name,
        trashed: resp.data.trashed,
      });
    } catch (e: any) {
      return error(e.message);
    }
  },
);

// 16. Transfer ownership of a Drive file or folder
server.tool(
  'drive_transfer_ownership',
  'Transfer ownership of a file or folder to another Google account',
  {
    fileId: z.string().describe('The file or folder ID'),
    email: z.string().describe('Email address of the new owner'),
  },
  async ({ fileId, email }) => {
    try {
      // Rail (audit F5): ownership transfer is irreversible from ACE's side.
      assertDimagiOwnerRecipient(email);
      const resp = await drive.permissions.create({
        fileId,
        transferOwnership: true,
        supportsAllDrives: true,
        requestBody: {
          type: 'user',
          role: 'owner',
          emailAddress: email,
        },
      });
      return result({ permissionId: resp.data.id, newOwner: email });
    } catch (e: any) {
      return error(e.message);
    }
  },
);

// 15. Diagnose Drive API access
server.tool(
  'drive_diagnose',
  'Test Drive API access - checks scopes, lists recent files the SA can see, and tests a specific file ID',
  {
    testFileId: z.string().optional().describe('Optional file ID to test direct access'),
  },
  async ({ testFileId }) => {
    try {
      const results: Record<string, unknown> = {};

      try {
        const about = await drive.about.get({ fields: 'user,storageQuota' });
        results.driveScope = 'ACTIVE';
        results.saEmail = about.data.user?.emailAddress;
      } catch (e: any) {
        results.driveScope = `FAILED: ${e.message}`;
      }

      try {
        const list = await drive.files.list({
          pageSize: 10,
          fields: 'files(id, name, mimeType, owners, shared)',
          orderBy: 'modifiedTime desc',
          supportsAllDrives: true,
          includeItemsFromAllDrives: true,
        });
        results.visibleFiles = list.data.files?.map(f => ({
          name: f.name,
          mimeType: f.mimeType,
          owners: f.owners?.map(o => o.emailAddress),
        }));
      } catch (e: any) {
        results.listFiles = `FAILED: ${e.message}`;
      }

      if (testFileId) {
        try {
          const file = await drive.files.get({ fileId: testFileId, fields: 'id, name, mimeType, owners, permissions', supportsAllDrives: true });
          results.testFile = { name: file.data.name, mimeType: file.data.mimeType };
        } catch (e: any) {
          results.testFile = `FAILED: ${e.message}`;
        }
      }

      return result(results);
    } catch (e: any) {
      return error(e.message);
    }
  },
);

// ============================================================================
// Google Docs tools
// ============================================================================

// 16. Get full document structure
export async function handleDocsGet(
  args: { documentId: string; tabId?: string },
  docsClient: typeof docs = docs,
  driveClient: typeof drive = drive,
  opts: ResolveOpts = {},
): Promise<Record<string, unknown>> {
  const { tabId } = args;
  const resolved = await resolveShortcutTarget(args.documentId, driveClient, opts);
  // `includeTabsContent: true` is required for the Docs API to populate
  // `resp.data.tabs`. Without it the API returns the document body (first
  // tab only) for backward-compat and `tabs` is undefined — which made
  // every multi-tab read here silently return the wrong tab's content
  // while ignoring the `tabId` argument.
  const resp = await docsClient.documents.get({
    documentId: resolved.fileId,
    includeTabsContent: true,
  } as any);
  if (tabId && resp.data.tabs) {
    // Walk tabs depth-first so a child-tab id matches too.
    const findTab = (tabs: any[]): any => {
      for (const t of tabs || []) {
        if (t.tabProperties?.tabId === tabId) return t;
        const child = findTab(t.childTabs || []);
        if (child) return child;
      }
      return null;
    };
    const tab = findTab(resp.data.tabs);
    if (!tab) {
      const ids = (resp.data.tabs || [])
        .map((t: any) => t.tabProperties?.tabId)
        .join(', ');
      throw new Error(`Tab "${tabId}" not found. Available tabs: ${ids}`);
    }
    return { title: resp.data.title, documentId: resp.data.documentId, ...shortcutEcho(resolved), tab };
  }
  return { ...(resp.data as Record<string, unknown>), ...shortcutEcho(resolved) };
}

server.tool(
  'docs_get',
  'Read the full structured JSON of a Google Doc — paragraphs, tables, smart chips, inline objects, and all element indices. Use this to inspect document structure before making edits via docs_batch_update; to read the words, or one tab, use `docs_get_text`.' + SHORTCUT_READ_NOTE + ' Edit with the returned `documentId` (the target), not the shortcut id — `docs_batch_update` does not resolve shortcuts.',
  {
    documentId: z.string().describe('The Google Doc ID from the URL (a shortcut id is resolved to its target)'),
    tabId: z.string().optional().describe('Specific tab ID (omit for first tab)'),
  },
  async ({ documentId, tabId }) => {
    try {
      return result(await handleDocsGet({ documentId, tabId }));
    } catch (e: any) {
      return error(e.message);
    }
  },
);

// 17. Batch update a Google Doc (raw API)
export async function handleDocsBatchUpdate(
  { documentId, requests, editOverOthers }: {
    documentId: string;
    requests: Record<string, unknown>[];
    editOverOthers?: boolean;
  },
  docsClient: typeof docs = docs,
  driveClient: typeof drive = drive,
) {
  if (!editOverOthers) {
    // Metadata Drive will not give us is not a reason to block the edit.
    const meta = await driveClient.files
      .get({ fileId: documentId, fields: LAST_EDITOR_FIELDS, supportsAllDrives: true })
      .catch(() => null);
    const refusal = refuseEditOverOther(meta?.data?.lastModifyingUser, false);
    if (refusal) throw new Error(refusal);
  }
  const resp = await docsClient.documents.batchUpdate({ documentId, requestBody: { requests } });
  return { documentId: resp.data.documentId, replies: resp.data.replies };
}

type TextReadArgs = { offset?: number; limit?: number; writeToPath?: string };

const printedLength = (data: unknown) => ok(data).content[0].text.length;

/** `about` with one part of the text, together at most DEFAULT_INLINE_MAX_CHARS as printed; or all of the text to a local file. */
function deliverText<T extends object>(about: T, text: string, args: TextReadArgs, atom: string) {
  if (args.writeToPath === undefined) {
    const { offset = 0, limit = DEFAULT_INLINE_MAX_CHARS } = args;
    const n = text.length;
    // No number in the answer has more digits than these.
    const frame = { ...about, total_length: n, offset, returned_length: n, has_more: false, next_offset: n, text: '' };
    return { ...about, ...pageText(text, offset, limit, DEFAULT_INLINE_MAX_CHARS - printedLength(frame)) };
  }
  if (args.offset !== undefined || args.limit !== undefined) {
    throw new Error('conflicting_args: writeToPath writes the whole text, so it cannot be combined with offset/limit.');
  }
  if (!path.isAbsolute(args.writeToPath)) {
    throw new Error(`writeToPath_not_absolute: writeToPath must be an absolute path (got "${args.writeToPath}").`);
  }
  assertNotCredentialPath(args.writeToPath, { atom });
  fs.mkdirSync(path.dirname(args.writeToPath), { recursive: true });
  fs.writeFileSync(args.writeToPath, text, 'utf8');
  return { ...about, path: args.writeToPath, total_length: text.length };
}

/** Room for the list of tabs, so that a Doc with hundreds of them still has room for its words. */
const TAB_LIST_MAX_CHARS = 10_000;

// 16b. The words of a Google Doc, by tab
export async function handleDocsGetText(
  args: { documentId: string; tab?: string } & TextReadArgs,
  docsClient: typeof docs = docs,
  driveClient: typeof drive = drive,
  opts: ResolveOpts = {},
) {
  const resolved = await resolveShortcutTarget(args.documentId, driveClient, opts);
  const resp = await withTransientRetry(
    () => docsClient.documents.get({ documentId: resolved.fileId, includeTabsContent: true } as any),
    opts,
  );
  const tabs = docTabs(resp.data);
  const picked = args.tab ? pickTab(tabs, args.tab) : null;
  const text = picked ? picked.text : tabsToText(tabs);
  const list = tabs.map((t) => ({ tab_id: t.tab_id, title: t.title, level: t.level, length: t.text.length }));
  // Printed inside the answer, each tab is indented further than on its own.
  const shown = firstThatFit(list, TAB_LIST_MAX_CHARS, (t) => `${JSON.stringify(t, null, 2)}${' '.repeat(26)}`);
  const about = {
    title: resp.data.title,
    documentId: resolved.fileId,
    ...shortcutEcho(resolved),
    tabs: shown,
    ...(shown.length < list.length
      ? { tabs_note: `The first ${shown.length} of ${list.length} tabs. The others can be read too: read without \`tab\`, each heading in the text has the tab's id.` }
      : {}),
    tab_read: picked ? picked.tab_id : 'all',
  };
  return deliverText(about, text, args, 'docs_get_text');
}

server.tool(
  'docs_get_text',
  'Read the words of a Google Doc as plain text: one tab (nested tabs too) or all of them, each under its heading. Lists the Doc\'s `tabs` (id, title, level, length); with very many tabs only the first, and `tabs_note` says so. Tables, smart chips, footnotes, headers and footers are included; suggested edits are marked. The whole answer is at most 40,000 characters: when `has_more` is true, call again with `offset` = `next_offset`, or pass `writeToPath` for the whole text in a local file. For element positions before an edit use `docs_get`; for a YAML or JSON file kept as a Doc use `drive_read_file`.' + SHORTCUT_READ_NOTE,
  {
    documentId: z.string().describe('The Google Doc ID from the URL (a shortcut id is resolved to its target)'),
    tab: z.string().optional().describe('Tab id (`t.abc`, from `?tab=t.abc` in the link) or the tab\'s exact title. Omit for all tabs.'),
    offset: z.number().int().min(0).optional().describe('Character to start at (default 0): `next_offset` of the part before.'),
    limit: z.number().int().min(1).max(DEFAULT_INLINE_MAX_CHARS).optional().describe('Most characters of text to return (default and maximum 40,000; fewer come when the whole answer would pass 40,000).'),
    writeToPath: z.string().optional().describe('Absolute local path: write the whole text there and return no text, whatever its size. Not with offset/limit.'),
  },
  async (args) => {
    try {
      return result(await handleDocsGetText(args));
    } catch (e: any) {
      return error(e.message);
    }
  },
);

server.tool(
  'docs_batch_update',
  'Execute raw Google Docs API batchUpdate requests. Supports all 40 request types: insertText, replaceAllText, deleteContentRange, insertTable, updateTextStyle, etc. See https://developers.google.com/docs/api/reference/rest/v1/documents/request for the full request schema. Refuses a doc that somebody other than ACE changed last: a direct edit would silently undo their words.',
  {
    documentId: z.string().describe('The Google Doc ID'),
    requests: z.array(z.record(z.string(), z.unknown())).describe('Array of Docs API request objects, e.g. [{"insertText": {"location": {"index": 1}, "text": "Hello"}}]'),
    editOverOthers: z.boolean().optional().describe('Set true only when a person asked for this edit to this doc. Without it, a doc last changed by somebody other than ACE is left alone.'),
  },
  async (args) => {
    try {
      return result(await handleDocsBatchUpdate(args));
    } catch (e: any) {
      return error(e.message);
    }
  },
);

server.tool(
  'docs_insert_email_blocks',
  'Turn `@@EMAIL_<key>@@` anchor paragraphs in a Google Doc into email draft blocks — the To / Cc / Bcc / Subject / Body table Docs renders with a Gmail icon in the margin; clicking the icon opens a pre-filled Gmail draft. Write the doc first (e.g. drive_create_doc_from_markdown) with each anchor alone on a Normal-text line (blank line either side, never on a heading line), then call this ONCE with every block. It validates all anchors before writing anything, inserts last-to-first so no index arithmetic is yours, and deletes the consumed tokens. Call it LAST: re-publishing markdown over the doc afterwards wipes the blocks. Procedure: skills/gdoc-email-drafts. Ported from chrome-sales docs_insert_email_block; runs as ACE\'s own service account, so no sharing step.',
  {
    documentId: z.string().describe('The Google Doc ID'),
    blocks: z.array(z.object({
      anchor: z.string().describe('The <key> of an @@EMAIL_<key>@@ paragraph in the doc; [A-Za-z0-9_-]+, unique'),
      to: z.string().optional().describe('To field (comma-separated addresses, or a placeholder like [Name])'),
      cc: z.string().optional().describe('Cc field'),
      bcc: z.string().optional().describe('Bcc field'),
      subject: z.string().optional().describe('Subject line'),
      body: z.string().optional().describe('Body text; \\n separates paragraphs'),
    })).min(1).describe('One entry per email block to insert'),
  },
  async ({ documentId, blocks }) => {
    try {
      const r = await insertEmailBlocks(
        {
          get: async (id) => (await docs.documents.get({ documentId: id })).data as any,
          batchUpdate: (id, requests) => docs.documents.batchUpdate({ documentId: id, requestBody: { requests } }),
        },
        documentId,
        blocks,
      );
      return result(r);
    } catch (e: any) {
      return error(e.message);
    }
  },
);

/**
 * Build the Drive-client adapter `runDecisionsRender` expects, bridging its
 * four-method interface to the live ace-gdrive Drive + Docs clients. Exported
 * (and parameterized on the clients) so it's unit-testable with mocks.
 *
 * Closes jjackson/ace#574: before this, the only agent-drivable path that used
 * the library renderer (`renderDecisionsLog` → `docs_batch_update`) forced
 * subagents to hand-relay ~65KB of generated batchUpdate JSON per phase
 * boundary. The `render_decisions_log` atom does the read + render + clear +
 * batch entirely server-side, so the agent passes only the run-folder file ID.
 */
export function makeDecisionsRenderDriveClient(
  driveClient: typeof drive = drive,
  docsClient: typeof docs = docs,
): DecisionsRenderDriveClient {
  const findByName = async (parentFolderId: string, name: string) => {
    const escaped = name.replace(/'/g, "\\'");
    const list = await withTransientRetry(() =>
      driveClient.files.list({
        q: `name='${escaped}' and '${parentFolderId}' in parents and trashed=false and mimeType!='application/vnd.google-apps.folder'`,
        fields: 'files(id, name)',
        supportsAllDrives: true,
        includeItemsFromAllDrives: true,
      }),
    );
    return list.data.files?.[0];
  };

  return {
    async readFile({ parentFolderId, name }) {
      const found = await findByName(parentFolderId, name);
      if (!found?.id) {
        throw new Error(`${name} not found in folder ${parentFolderId}`);
      }
      const read = await handleReadFile({ fileId: found.id }, driveClient);
      return { content: read.content };
    },

    async findOrCreateDoc({ parentFolderId, name }) {
      const existing = await findByName(parentFolderId, name);
      if (existing?.id) return { id: existing.id, reused: true };
      const created = await withTransientRetry(() =>
        driveClient.files.create({
          requestBody: {
            name,
            mimeType: 'application/vnd.google-apps.document',
            parents: [parentFolderId],
          },
          fields: 'id',
          supportsAllDrives: true,
        }),
      );
      return { id: created.data.id!, reused: false };
    },

    async clearDocBody(docId) {
      const doc = await withTransientRetry(() =>
        docsClient.documents.get({ documentId: docId }),
      );
      const content = doc.data.body?.content ?? [];
      const last = content[content.length - 1];
      const endIndex = last?.endIndex ?? 1;
      // A non-empty body spans [1, endIndex). The final newline at endIndex-1
      // cannot be deleted, so an empty doc has endIndex===2 (nothing to clear).
      if (endIndex > 2) {
        await withTransientRetry(() =>
          docsClient.documents.batchUpdate({
            documentId: docId,
            requestBody: {
              requests: [
                { deleteContentRange: { range: { startIndex: 1, endIndex: endIndex - 1 } } },
              ],
            },
          }),
        );
      }
    },

    async batchUpdateDoc({ documentId, requests }) {
      const resp = await withTransientRetry(() =>
        docsClient.documents.batchUpdate({
          documentId,
          requestBody: { requests: requests as any[] },
        }),
      );
      return { replies: resp.data.replies ?? [] };
    },
  };
}

// 17b. Render a run's decisions.yaml into its decisions.gdoc (server-side).
server.tool(
  'render_decisions_log',
  "Render a run's decisions.yaml into its decisions.gdoc at one stable URL — read + render + clear + batchUpdate done entirely server-side. Pass the run-folder file ID; the atom reads decisions.yaml from it, renders the prose log via lib/decisions-renderer, and find-or-updates decisions.gdoc in the same folder (idempotent). Use this instead of hand-relaying renderDecisionsLog output through docs_batch_update.",
  {
    runFolderFileId: z
      .string()
      .describe('Drive file ID of the run folder (ACE/<opp>/runs/<run-id>/) containing decisions.yaml'),
  },
  async ({ runFolderFileId }) => {
    try {
      const renderResult = await runDecisionsRender({
        runFolderFileId,
        driveClient: makeDecisionsRenderDriveClient(),
      });
      // Surface the stable webViewLink so the orchestrator can cite it.
      let webViewLink: string | undefined;
      try {
        const meta = await withTransientRetry(() =>
          drive.files.get({
            fileId: renderResult.gdocId,
            fields: 'webViewLink',
            supportsAllDrives: true,
          }),
        );
        webViewLink = meta.data.webViewLink ?? undefined;
      } catch {
        // Link is a convenience; the render itself succeeded.
      }
      return result({ ...renderResult, webViewLink });
    } catch (e: any) {
      return error(e.message);
    }
  },
);

/**
 * `docs_copy_template`, extracted so the ace#2126 coverage report can be
 * tested at the ATOM level with an injected client.
 *
 * The pure classifier is covered by `test/lib/replacement-coverage.test.ts`;
 * that suite stays green even if this atom stops calling it, which is exactly
 * the wiring an unmatched replacement key escaped through in the first place.
 * Follows the `handleUpdateYamlFile` pattern.
 */
export async function handleDocsCopyTemplate(
  args: {
    templateDocId: string;
    title: string;
    replacements?: Record<string, string>;
    parentFolderId?: string;
  },
  driveClient: typeof drive = drive,
  docsClient: typeof docs = docs,
) {
  const { templateDocId, title, replacements, parentFolderId } = args;
  try {
    const copyMetadata: Record<string, unknown> = { name: title };
    if (parentFolderId) {
      copyMetadata.parents = [parentFolderId];
    }
    let copy;
    try {
      copy = await driveClient.files.copy({
        fileId: templateDocId,
        requestBody: copyMetadata,
        fields: 'id, name, webViewLink',
        supportsAllDrives: true,
      });
    } catch (e) {
      // Drive's bare "This file cannot be copied by the user." names neither
      // the file nor the restriction (ace#3415).
      return error(describeTemplateCopyFailure(templateDocId, e));
    }
    const newDocId = copy.data.id!;

    // A key that matches nothing is a SILENT no-op: 200, no error, and no
    // leftover {{token}} for any rendered-doc check to find (ace#2126). The
    // reply already carries occurrencesChanged; surface it.
    let coverage: ReplacementCoverage | undefined;
    if (replacements && Object.keys(replacements).length > 0) {
      const keys = Object.keys(replacements);
      const requests = keys.map((placeholder) => ({
        replaceAllText: {
          containsText: { text: placeholder, matchCase: true },
          replaceText: replacements[placeholder],
        },
      }));
      const batch = await docsClient.documents.batchUpdate({
        documentId: newDocId,
        requestBody: { requests },
      });
      coverage = summarizeReplacementCoverage(keys, batch.data.replies ?? []);
    }

    return result({
      id: newDocId,
      title: copy.data.name,
      webViewLink: copy.data.webViewLink,
      ...(coverage
        ? {
            replacementOccurrences: coverage.occurrences,
            unmatchedReplacements: coverage.unmatchedReplacements,
            ...(coverage.warning ? { warning: coverage.warning } : {}),
          }
        : {}),
    });
  } catch (e: any) {
    return error(e.message);
  }
}

// 18. Copy a template doc and replace placeholder text
server.tool(
  'docs_copy_template',
  'Copy a Google Doc template and optionally replace placeholder text. Smart chips (person chips, dates, building blocks) survive the copy. Use placeholders like {{NAME}} in the template, then pass replacements to fill them in. Useful for ACE training materials, PDD templates, and onboarding email templates.',
  {
    templateDocId: z.string().describe('The template Google Doc ID to copy'),
    title: z.string().describe('Title for the new document'),
    replacements: z.record(z.string(), z.string()).optional().describe('Key-value map of placeholder text to replace, e.g. {"{{OPP_NAME}}": "Vaccine Hesitancy Pilot", "{{LLO_NAME}}": "TestLand Health Partners"}'),
    parentFolderId: z.string().optional().describe('Destination folder ID (omit to create in same location as template)'),
  },
  async (args) => handleDocsCopyTemplate(args, drive, docs),
);

server.tool(
  'docs_finalize_bullets',
  'Finalize an ACE-template-rendered Google Doc by applying real Google Docs bullet styling to paragraphs enclosed in `<<<BULLETS_<NAME>_START>>>` / `<<<BULLETS_<NAME>_END>>>` anchor pairs, then deleting the two anchor paragraphs. Call AFTER `docs_copy_template` when the template wraps variable-length bulleted regions in anchor pairs (so the skill\'s cell-level token replacement can emit `\\n`-separated bullet items without per-bullet token slots). Idempotent — re-runs are no-ops once all anchors have been processed. Returns the count of anchor pairs processed.',
  {
    documentId: z.string().describe('The Google Doc ID'),
  },
  async ({ documentId }) => {
    try {
      // Read doc structure to locate anchor paragraphs.
      const doc = await docs.documents.get({ documentId });
      const bodyContent = doc.data.body?.content ?? [];

      const anchorRe = /^<<<BULLETS_([A-Z0-9_]+)_(START|END)>>>$/;
      type Anchor = { name: string; kind: 'START' | 'END'; startIndex: number; endIndex: number };
      const anchors: Anchor[] = [];
      for (const el of bodyContent) {
        if (!el.paragraph) continue;
        const text = (el.paragraph.elements?.map((e) => e.textRun?.content || '').join('') || '').trim();
        const m = text.match(anchorRe);
        if (m) {
          anchors.push({
            name: m[1],
            kind: m[2] as 'START' | 'END',
            startIndex: el.startIndex!,
            endIndex: el.endIndex!,
          });
        }
      }

      if (anchors.length === 0) {
        return result({ documentId, anchorsProcessed: 0 });
      }

      // Pair START/END by anchor name.
      type Pair = { name: string; start: Anchor; end: Anchor };
      const pairs: Pair[] = [];
      const byName: Record<string, { start?: Anchor; end?: Anchor }> = {};
      for (const a of anchors) {
        byName[a.name] = byName[a.name] || {};
        if (a.kind === 'START') byName[a.name].start = a;
        else byName[a.name].end = a;
      }
      for (const name in byName) {
        const { start, end } = byName[name];
        if (!start || !end) {
          return error(`docs_finalize_bullets: incomplete anchor pair for ${name} (missing ${start ? 'END' : 'START'})`);
        }
        if (start.endIndex >= end.startIndex) {
          return error(`docs_finalize_bullets: anchor pair ${name} has START at/after END`);
        }
        pairs.push({ name, start, end });
      }

      // Process LAST-TO-FIRST so earlier indices stay valid while we mutate later ones.
      pairs.sort((a, b) => b.start.startIndex - a.start.startIndex);

      for (const pair of pairs) {
        // Step 1: apply bullet style to the inner range (between START's end and END's start).
        // Step 2: delete END anchor (higher index first).
        // Step 3: delete START anchor.
        await docs.documents.batchUpdate({
          documentId,
          requestBody: {
            requests: [
              {
                createParagraphBullets: {
                  range: {
                    startIndex: pair.start.endIndex,
                    endIndex: pair.end.startIndex,
                  },
                  bulletPreset: 'BULLET_DISC_CIRCLE_SQUARE',
                },
              },
              {
                deleteContentRange: {
                  range: { startIndex: pair.end.startIndex, endIndex: pair.end.endIndex },
                },
              },
              {
                deleteContentRange: {
                  range: { startIndex: pair.start.startIndex, endIndex: pair.start.endIndex },
                },
              },
            ],
          },
        });
      }

      // Post-pass: delete any empty bulleted paragraphs left behind by the
      // blank lines in the markdown source around the anchor tokens. Without
      // this, the rendered doc shows `• ` (empty bullet) before the first
      // real item and after the last item of each bulleted region.
      const after = await docs.documents.get({ documentId });
      type Empty = { startIndex: number; endIndex: number };
      const emptyBullets: Empty[] = [];
      for (const el of after.data.body?.content ?? []) {
        if (!el.paragraph?.bullet) continue;
        const text = (el.paragraph.elements?.map((e) => e.textRun?.content || '').join('') || '').trim();
        if (text === '') {
          emptyBullets.push({ startIndex: el.startIndex!, endIndex: el.endIndex! });
        }
      }
      // Delete last-to-first to keep earlier indices valid.
      emptyBullets.sort((a, b) => b.startIndex - a.startIndex);
      if (emptyBullets.length > 0) {
        await docs.documents.batchUpdate({
          documentId,
          requestBody: {
            requests: emptyBullets.map((e) => ({
              deleteContentRange: { range: { startIndex: e.startIndex, endIndex: e.endIndex } },
            })),
          },
        });
      }

      return result({ documentId, anchorsProcessed: pairs.length, emptyBulletsRemoved: emptyBullets.length });
    } catch (e: any) {
      return error(e.message);
    }
  },
);

server.tool(
  'docs_finalize_bold',
  'Finalize a template-rendered Google Doc by converting literal `**markdown bold**` into real Google Docs bold and deleting the `**` markers. Call AFTER `docs_copy_template` (and after `docs_finalize_bullets`, which changes paragraph indices). `replaceAllText` is plain-text substitution and carries no character formatting, so a skill that emits markdown bold in its prose tokens otherwise ships literal asterisks to the reader — this atom is what makes emitting them safe. Walks table cells recursively, sets ONLY the bold field so template fonts/colours/sizes survive, and never pairs markers across a paragraph boundary. Idempotent — a re-run finds no markers and reports 0. Returns the count of spans bolded.',
  {
    documentId: z.string().describe('The Google Doc ID'),
  },
  async ({ documentId }) => {
    try {
      const doc = await docs.documents.get({ documentId });
      // Spans come back last-to-first, so mutating one cannot invalidate the
      // indices of any span still to be processed.
      const spans = findBoldSpans(doc.data.body?.content ?? []);

      if (spans.length === 0) {
        return result({ documentId, spansBolded: 0 });
      }

      // One batchUpdate per span rather than one for all of them. Docs applies
      // a batch's requests sequentially against a shifting document, so the
      // per-span triple (style, delete close, delete open) is only self-
      // consistent in isolation; interleaving spans in one batch would require
      // re-deriving every later index against the deletions already applied.
      for (const span of spans) {
        await docs.documents.batchUpdate({
          documentId,
          requestBody: { requests: boldSpanRequests(span) as any },
        });
      }

      return result({
        documentId,
        spansBolded: spans.length,
        // Ordered as processed (last-to-first); truncated because a long
        // contractual document can carry a few hundred emphasised runs.
        samples: spans.slice(0, 20).map((s) => s.text),
      });
    } catch (e: any) {
      return error(e.message);
    }
  },
);

// ============================================================================
// Slides
// ============================================================================
//
// Mirror of the docs_* atoms (slides_get / slides_batch_update / slides_create).
// The Slides API has a strict separation: `presentations.create` makes a NEW
// (empty) deck and returns its presentationId; everything else — title slide,
// content slides, images, speaker notes — happens via batchUpdate. So the
// 3-atom shape is the API's natural shape, not an artificial reduction.
//
// Drive integration: `presentations.create` writes the new deck to the Service
// Account's My-Drive root. Service Accounts have zero My-Drive quota, so the
// next batchUpdate would fail with a misleading quota error. Workaround:
// create-then-move via `drive.files.update` with `addParents=<sharedDriveId>`
// + `removeParents=root`. The `slides_create_presentation` atom does this
// automatically when a `parentFolderId` is provided. Same Shared-Drive guard
// (`assertParentOnSharedDrive`) the docs atoms use.

// 19. Get full slides structure
export async function handleSlidesGet(
  args: { presentationId: string },
  slidesClient: typeof slides = slides,
  driveClient: typeof drive = drive,
  opts: ResolveOpts = {},
) {
  const resolved = await resolveShortcutTarget(args.presentationId, driveClient, opts);
  const resp = await slidesClient.presentations.get({ presentationId: resolved.fileId });
  return { ...(resp.data as Record<string, unknown>), ...shortcutEcho(resolved) };
}

server.tool(
  'slides_get',
  'Read the full structured JSON of a Google Slides presentation — slides, page elements (text boxes, images, shapes), speakerNotes, masters, layouts, and all element object IDs. Use this to inspect deck structure before making edits via slides_batch_update; to read the words use `slides_get_text` (this answer is millions of characters on a large deck).' + SHORTCUT_READ_NOTE + ' Edit with the returned `presentationId` (the target) — `slides_batch_update` does not resolve shortcuts.',
  {
    presentationId: z.string().describe('The Google Slides presentation ID from the URL (a shortcut id is resolved to its target)'),
  },
  async ({ presentationId }) => {
    try {
      return result(await handleSlidesGet({ presentationId }));
    } catch (e: any) {
      return error(e.message);
    }
  },
);

// 19b. The words of a deck
export async function handleSlidesGetText(
  args: { presentationId: string } & TextReadArgs,
  slidesClient: typeof slides = slides,
  driveClient: typeof drive = drive,
  opts: ResolveOpts = {},
) {
  const resolved = await resolveShortcutTarget(args.presentationId, driveClient, opts);
  const resp = await withTransientRetry(
    () => slidesClient.presentations.get({ presentationId: resolved.fileId, fields: DECK_TEXT_FIELDS }),
    opts,
  );
  const about = {
    title: resp.data.title,
    presentationId: resolved.fileId,
    ...shortcutEcho(resolved),
    slide_count: resp.data.slides?.length ?? 0,
  };
  return deliverText(about, deckToText(resp.data), args, 'slides_get_text');
}

server.tool(
  'slides_get_text',
  'Read the words of a Google Slides deck: for each slide its number, title, text (groups, tables and nested shapes included) and speaker notes. Works on decks too large to export. The whole answer is at most 40,000 characters, enough for most decks: when `has_more` is true, call again with `offset` = `next_offset`, or pass `writeToPath` for the whole text in a local file. Words drawn inside a picture are not readable; such a slide says how many pictures it has. Also not included: text that stands on the layout or master instead of the slide, alt text, and videos. For object ids before an edit use `slides_get`. A .pptx file is not a Google Slides deck: use `drive_download_binary`.' + SHORTCUT_READ_NOTE,
  {
    presentationId: z.string().describe('The Google Slides presentation ID from the URL (a shortcut id is resolved to its target)'),
    offset: z.number().int().min(0).optional().describe('Character to start at (default 0): `next_offset` of the part before.'),
    limit: z.number().int().min(1).max(DEFAULT_INLINE_MAX_CHARS).optional().describe('Most characters of text to return (default and maximum 40,000; fewer come when the whole answer would pass 40,000).'),
    writeToPath: z.string().optional().describe('Absolute local path: write the whole text there and return no text, whatever its size. Not with offset/limit.'),
  },
  async (args) => {
    try {
      return result(await handleSlidesGetText(args));
    } catch (e: any) {
      return error(e.message);
    }
  },
);

/**
 * `slides_batch_update`, extracted so the deck half of the ace#2126 coverage
 * report can be tested at the ATOM level with an injected client.
 *
 * Same reasoning as `handleDocsCopyTemplate`: the pure classifier is covered by
 * `test/lib/replacement-coverage.test.ts`, and that suite stays green even if
 * this atom stops calling it — which is exactly the wiring the defect escaped
 * through the first time.
 */
export async function handleSlidesBatchUpdate(
  args: { presentationId: string; requests: Array<Record<string, unknown>> },
  slidesClient: typeof slides = slides,
) {
  const { presentationId, requests } = args;
  try {
    const resp = await slidesClient.presentations.batchUpdate({
      presentationId,
      requestBody: { requests },
    });
    // Deck text does NOT arrive via slides_copy_template's `replacements` —
    // both deck producers copy the template bare and substitute here, via the
    // replaceAllText requests buildSlidesRequestsV2 emits. So this batch is
    // where the ace#2126 silent-drop class actually lives for decks: a token
    // no stencil carries is replaced zero times, returns 200, and leaves no
    // {{token}} behind for a rendered-deck scan to find.
    const coverage = summarizeBatchReplacementCoverage(requests, resp.data.replies ?? []);
    return result({
      presentationId: resp.data.presentationId,
      replies: resp.data.replies,
      ...(coverage
        ? {
            replacementOccurrences: coverage.occurrences,
            unmatchedReplacements: coverage.unmatchedReplacements,
            ...(coverage.warning ? { warning: coverage.warning } : {}),
          }
        : {}),
    });
  } catch (e: any) {
    return error(e.message);
  }
}

// 20. Batch update a Google Slides deck (raw API)
server.tool(
  'slides_batch_update',
  'Execute raw Google Slides API batchUpdate requests. Supports all request types: createSlide, insertText, createImage, updatePageElementTransform, updateSpeakerNotesProperties, etc. See https://developers.google.com/slides/api/reference/rest/v1/presentations/request for the full schema. For ACE training decks, the typical sequence is: createSlide (with layout) → createShape/createImage → insertText → optionally updateTextStyle.',
  {
    presentationId: z.string().describe('The Google Slides presentation ID'),
    requests: z.array(z.record(z.string(), z.unknown())).describe('Array of Slides API request objects, e.g. [{"createSlide": {"objectId": "slide1", "slideLayoutReference": {"predefinedLayout": "TITLE_AND_BODY"}}}]'),
  },
  async ({ presentationId, requests }) =>
    handleSlidesBatchUpdate({
      presentationId,
      requests: requests as Array<Record<string, unknown>>,
    }),
);

// 21. Copy a Slides template into a Shared-Drive folder
server.tool(
  'slides_copy_template',
  'Copy a Google Slides template deck into a Shared-Drive folder. Mirrors `docs_copy_template`. ACE training-deck workflow: the template contains stencil slides with placeholder text like {{TITLE}} / {{BODY}} that subsequent slides_batch_update calls fill in. Returns the new presentationId and webViewLink. Optional `replacements` runs a single deck-wide replaceAllText pass for any quick global substitutions; per-slide-scoped replacements happen via slides_batch_update.',
  {
    templatePresentationId: z.string().describe('The template Google Slides presentation ID to copy'),
    title: z.string().describe('Title for the new presentation'),
    parentFolderId: z.string().describe('Destination Shared-Drive folder ID. REQUIRED — Service Accounts cannot write to My Drive.'),
    replacements: z.record(z.string(), z.string()).optional().describe('Optional deck-wide replaceAllText map, e.g. {"{{OPP_NAME}}": "Turmeric Survey"}. For per-slide-scoped replacements use slides_batch_update with pageObjectIds.'),
  },
  async ({ templatePresentationId, title, parentFolderId, replacements }) => {
    try {
      await assertParentOnSharedDrive(parentFolderId);
      let copy;
      try {
        copy = await drive.files.copy({
          fileId: templatePresentationId,
          requestBody: { name: title, parents: [parentFolderId] },
          fields: 'id, name, webViewLink',
          supportsAllDrives: true,
        });
      } catch (e) {
        return error(describeTemplateCopyFailure(templatePresentationId, e));
      }
      const presentationId = copy.data.id!;

      // Same silent-no-op class as docs_copy_template above (ace#2126): a
      // Slides replaceAllText that matches nothing returns 200 and leaves no
      // trace. The Slides reply shape is identical.
      let coverage: ReplacementCoverage | undefined;
      if (replacements && Object.keys(replacements).length > 0) {
        const keys = Object.keys(replacements);
        const requests = keys.map((placeholder) => ({
          replaceAllText: {
            containsText: { text: placeholder, matchCase: true },
            replaceText: replacements[placeholder],
          },
        }));
        const batch = await slides.presentations.batchUpdate({
          presentationId,
          requestBody: { requests },
        });
        coverage = summarizeReplacementCoverage(keys, batch.data.replies ?? []);
      }

      return result({
        presentationId,
        title: copy.data.name,
        webViewLink: copy.data.webViewLink,
        ...(coverage
          ? {
              replacementOccurrences: coverage.occurrences,
              unmatchedReplacements: coverage.unmatchedReplacements,
              ...(coverage.warning ? { warning: coverage.warning } : {}),
            }
          : {}),
      });
    } catch (e: any) {
      return error(e.message);
    }
  },
);

// ============================================================================
// Opp-path resolver
// ============================================================================

// Replaces the 3-call dance at run-init (drive_list_folder on ACE root →
// find opp folder by slug → drive_list_folder on opp root → find inputs/
// + runs/). One atom call returns {opp_root_id, inputs_id, runs_id} from
// a slug + ACE root folder ID. runs_id is null on first-run opps where
// the runs/ subfolder doesn't exist yet — callers create it themselves.

export interface ResolveOppPathResult {
  slug: string;
  ace_root_id: string;
  opp_root_id: string;
  inputs_id: string | null;
  runs_id: string | null;
}

export async function handleResolveOppPath(
  args: { slug: string; aceRootFolderId?: string },
  driveClient: typeof drive,
): Promise<ResolveOppPathResult> {
  const slug = args.slug;
  const rootId = args.aceRootFolderId ?? process.env.ACE_DRIVE_ROOT_FOLDER_ID;
  if (!rootId) {
    throw new Error(
      'ACE_DRIVE_ROOT_FOLDER_ID is not set and no aceRootFolderId was passed',
    );
  }
  const escape = (s: string) =>
    s.replace(/\\/g, '\\\\').replace(/'/g, "\\'");

  const oppResp = await driveClient.files.list({
    q:
      `'${escape(rootId)}' in parents and name = '${escape(slug)}' ` +
      `and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
    fields: 'files(id, name)',
    supportsAllDrives: true,
    includeItemsFromAllDrives: true,
  });
  const oppFolders = oppResp.data.files ?? [];
  if (oppFolders.length === 0) {
    throw new Error(`Opp folder "${slug}" not found under ACE root ${rootId}`);
  }
  if (oppFolders.length > 1) {
    throw new Error(
      `Multiple folders named "${slug}" under ACE root ${rootId}: ` +
        oppFolders.map((f: any) => f.id).join(', '),
    );
  }
  const oppRootId = oppFolders[0].id!;

  const subsResp = await driveClient.files.list({
    q:
      `'${escape(oppRootId)}' in parents ` +
      `and mimeType = 'application/vnd.google-apps.folder' ` +
      `and trashed = false and (name = 'inputs' or name = 'runs')`,
    fields: 'files(id, name)',
    supportsAllDrives: true,
    includeItemsFromAllDrives: true,
  });
  const subs: Record<string, string> = {};
  for (const f of subsResp.data.files ?? []) {
    if (f.name && f.id) subs[f.name] = f.id;
  }

  return {
    slug,
    ace_root_id: rootId,
    opp_root_id: oppRootId,
    inputs_id: subs.inputs ?? null,
    runs_id: subs.runs ?? null,
  };
}

server.tool(
  'resolve_opp_path',
  "Resolve an ACE opportunity's Drive folder paths in one call. Given an opp slug (and an optional ACE root folder ID — defaults to $ACE_DRIVE_ROOT_FOLDER_ID), returns `{slug, ace_root_id, opp_root_id, inputs_id, runs_id}`. Replaces the 3-call drive_list_folder dance at run-init: list ACE root → find opp by name → list opp root → find inputs/ + runs/. `runs_id` is null on first-run opps where the runs/ subfolder doesn't exist yet (callers create it). Errors loudly on missing opp or ambiguous slug (multiple folders with the same name).",
  {
    slug: z.string().describe("The opportunity slug (folder name under ACE root)."),
    aceRootFolderId: z
      .string()
      .optional()
      .describe('Override $ACE_DRIVE_ROOT_FOLDER_ID for tests / multi-tenant.'),
  },
  async ({ slug, aceRootFolderId }) => {
    try {
      const r = await handleResolveOppPath({ slug, aceRootFolderId }, drive);
      return result(r);
    } catch (e: any) {
      return error(e.message);
    }
  },
);

// ─────────────────────────────────────────────────────────────────────────────
// resolve_current_run_id — replacement for the dead `opp.yaml.last_run_id`
// read pattern. Lists `<opp>/runs/` and picks the lexicographically-largest
// folder name (run-ids are `YYYYMMDD-HHMM`, so lex == chronological).
//
// Background: pre-2026-05-10 the orchestrator wrote `opp.yaml.last_run_id`
// at every fresh-run start. That stopped (see `lib/artifact-manifest.ts`
// description of opp.yaml: "Earlier shapes also carried `last_run_id` and
// a `runs:` array; both were dropped because no consumer reads them —
// ace-web enumerates runs by listing the filesystem under runs/."). But
// three Phase 7 skills (`synthetic-data-generate`, `synthetic-summary`,
// `synthetic-narrative-plan`) still read `opp.yaml.last_run_id` per their
// SKILL.md, which made them silently broken on any opp created after the
// retire. This atom encapsulates the canonical replacement so the three
// skills stop reinventing the same listing+sort pattern.
// ─────────────────────────────────────────────────────────────────────────────

export interface ResolveCurrentRunIdResult {
  slug: string;
  run_id: string | null;
  run_folder_id: string | null;
}

export async function handleResolveCurrentRunId(
  args: { slug: string; aceRootFolderId?: string },
  driveClient: typeof drive,
): Promise<ResolveCurrentRunIdResult> {
  const pathInfo = await handleResolveOppPath(args, driveClient);
  if (!pathInfo.runs_id) {
    return { slug: pathInfo.slug, run_id: null, run_folder_id: null };
  }
  const escape = (s: string) =>
    s.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  const runsResp = await driveClient.files.list({
    q:
      `'${escape(pathInfo.runs_id)}' in parents ` +
      `and mimeType = 'application/vnd.google-apps.folder' ` +
      `and trashed = false`,
    fields: 'files(id, name)',
    supportsAllDrives: true,
    includeItemsFromAllDrives: true,
    pageSize: 1000,
  });
  const folders = (runsResp.data.files ?? []).filter((f: any) => f.name && f.id);
  if (folders.length === 0) {
    return { slug: pathInfo.slug, run_id: null, run_folder_id: null };
  }
  folders.sort((a: any, b: any) => (a.name! < b.name! ? 1 : a.name! > b.name! ? -1 : 0));
  const winner = folders[0];
  return {
    slug: pathInfo.slug,
    run_id: winner.name!,
    run_folder_id: winner.id!,
  };
}

server.tool(
  'resolve_current_run_id',
  "Return the most-recent run-id for opp `<slug>` plus its run-folder ID. Lists `<opp>/runs/` and picks the lexicographically-largest folder name (run-ids are `YYYYMMDD-HHMM`, so lex order matches chronological order). Returns `{slug, run_id, run_folder_id}` — both `run_id` and `run_folder_id` are `null` when the opp has no runs yet. Replaces the dead `opp.yaml.last_run_id` read pattern (the orchestrator stopped writing that field; see `lib/artifact-manifest.ts`). Used by Phase 7 synthetic skills when invoked standalone via `/ace:step` to discover which run folder to operate on; inside `/ace:run`, the phase agent already knows the current run-id and shouldn't need this call.",
  {
    slug: z.string().describe('The opportunity slug (folder name under ACE root).'),
    aceRootFolderId: z
      .string()
      .optional()
      .describe('Override $ACE_DRIVE_ROOT_FOLDER_ID for tests / multi-tenant.'),
  },
  async ({ slug, aceRootFolderId }) => {
    try {
      const r = await handleResolveCurrentRunId({ slug, aceRootFolderId }, drive);
      return result(r);
    } catch (e: any) {
      return error(e.message);
    }
  },
);

// ============================================================================
// Inputs manifest + Google Forms
// ============================================================================

// Replaces the hand-assembled inputs-manifest.yaml step the orchestrator
// ran at every /ace:run start (list folder → inspect each MIME type →
// chase shortcut targetIds → write YAML inline). One atom call now
// returns the same structured manifest, including resolved shortcut
// targets, in a single Drive round-trip set (paged when >100 files).

export interface InputsManifestEntry {
  file_id: string;
  name: string;
  mime_type: string;
  input_key: string;
  resolved_target_id?: string;
  resolved_target_mime_type?: string;
  modified_time?: string;
  web_view_link?: string;
}

export interface InputsManifest {
  folder_id: string;
  generated_at: string;
  files: InputsManifestEntry[];
  /** Only with `manifestFileId`: what is not as the run captured it. */
  since_capture?: {
    captured_at: string;
    changed: Array<InputsManifestEntry & { why: 'added' | 'edited' | 'shortcut target could not be read' }>;
  };
}

/**
 * The files of `inputs/` that a run has not read: added after its frozen
 * inputs-manifest.yaml, or edited since. A shortcut counts as edited when its
 * TARGET was, which the shortcut's own modified time does not show.
 */
async function changedSinceCapture(
  manifestFileId: string,
  files: InputsManifestEntry[],
  driveClient: typeof drive,
): Promise<NonNullable<InputsManifest['since_capture']>> {
  const [frozen, meta] = await Promise.all([
    handleReadFile({ fileId: manifestFileId }, driveClient),
    driveClient.files.get({ fileId: manifestFileId, fields: 'createdTime', supportsAllDrives: true }),
  ]);
  // Two records of when the inputs were captured: the file's own creation, and the time
  // written in it (older, on a manifest copied from another run). The earlier one is
  // used: reading a file twice costs little, missing one is the fault this finds.
  const written = frozen.content.match(/^\s*(?:generated|captured)_at:\s*['"]?([^'"\s]+)/m)?.[1];
  const times = [meta.data.createdTime, written]
    .map((t) => Date.parse(t ?? ''))
    .filter((t) => Number.isFinite(t));
  if (times.length === 0) throw new Error(`inputs manifest ${manifestFileId} has no capture time`);
  const capturedAt = Math.min(...times);
  const after = (t?: string | null) => Date.parse(t ?? '') > capturedAt;

  const why = async (f: InputsManifestEntry) => {
    if (!frozen.content.includes(f.file_id)) return 'added' as const;
    if (after(f.modified_time)) return 'edited' as const;
    if (!f.resolved_target_id) return null;
    try {
      const target = await driveClient.files.get({
        fileId: f.resolved_target_id,
        fields: 'modifiedTime',
        supportsAllDrives: true,
      });
      return after(target.data.modifiedTime) ? ('edited' as const) : null;
    } catch {
      return 'shortcut target could not be read' as const;
    }
  };
  const reasons = await Promise.all(files.map(why));
  return {
    captured_at: new Date(capturedAt).toISOString(),
    changed: files.flatMap((f, i) => {
      const reason = reasons[i];
      return reason ? [{ ...f, why: reason }] : [];
    }),
  };
}

function toInputKey(name: string): string {
  const lastDot = name.lastIndexOf('.');
  // Treat a trailing .<ext> as an extension only when ext is short + alphanumeric;
  // avoids stripping a real word that happens to follow a period.
  const ext = lastDot > 0 ? name.slice(lastDot + 1) : '';
  const looksLikeExt = ext.length > 0 && ext.length <= 8 && /^[A-Za-z0-9]+$/.test(ext);
  const base = looksLikeExt ? name.slice(0, lastDot) : name;
  return base
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export async function handleGenerateInputsManifest(
  args: { folderId: string; manifestFileId?: string },
  driveClient: typeof drive,
): Promise<InputsManifest> {
  const { folderId, manifestFileId } = args;
  const safeFolderId = folderId.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  const all: any[] = [];
  let pageToken: string | undefined;
  do {
    const resp = await driveClient.files.list({
      q: `'${safeFolderId}' in parents and trashed = false`,
      fields:
        'nextPageToken, files(id, name, mimeType, modifiedTime, webViewLink, shortcutDetails)',
      orderBy: 'name',
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
      pageSize: 100,
      ...(pageToken ? { pageToken } : {}),
    });
    if (resp.data.files) all.push(...resp.data.files);
    pageToken = resp.data.nextPageToken ?? undefined;
  } while (pageToken);

  const SHORTCUT_MIME = 'application/vnd.google-apps.shortcut';
  const entries: InputsManifestEntry[] = all.map((f: any) => {
    const entry: InputsManifestEntry = {
      file_id: f.id,
      name: f.name,
      mime_type: f.mimeType,
      input_key: toInputKey(f.name),
      modified_time: f.modifiedTime ?? undefined,
      web_view_link: f.webViewLink ?? undefined,
    };
    if (f.mimeType === SHORTCUT_MIME && f.shortcutDetails) {
      entry.resolved_target_id = f.shortcutDetails.targetId ?? undefined;
      entry.resolved_target_mime_type =
        f.shortcutDetails.targetMimeType ?? undefined;
    }
    return entry;
  });

  return {
    folder_id: folderId,
    generated_at: new Date().toISOString(),
    files: entries,
    ...(manifestFileId
      ? { since_capture: await changedSinceCapture(manifestFileId, entries, driveClient) }
      : {}),
  };
}

server.tool(
  'generate_inputs_manifest',
  "Generate a structured inputs manifest for an ACE opportunity's `inputs/` Drive folder. Lists every file in the folder, resolves shortcut targetIds (so a shortcut to a PDD doc surfaces the real target), and assigns each file a kebab-cased `input_key` (e.g. \"sample-pdd.docx\" → \"sample-pdd\") that downstream skills can key off. Returns `{folder_id, generated_at, files: [{file_id, name, mime_type, input_key, resolved_target_id?, resolved_target_mime_type?, modified_time?, web_view_link?}, ...]}`. Replaces the hand-assembled inputs-manifest.yaml step that ran at every /ace:run start. Snapshot semantics: returns the folder state at the moment of the call — same freshness as the prior manual process. Pass `manifestFileId` (the run's frozen inputs-manifest.yaml) to also get `since_capture.changed`: the files added or edited since the run captured its inputs, a shortcut's target included.",
  {
    folderId: z
      .string()
      .describe("The Google Drive folder ID of the opp's inputs/ folder."),
    manifestFileId: z
      .string()
      .optional()
      .describe("The run's inputs-manifest.yaml file ID: also report what was added or edited since it was captured."),
  },
  async ({ folderId, manifestFileId }) => {
    try {
      const r = await handleGenerateInputsManifest({ folderId, manifestFileId }, drive);
      return result(r);
    } catch (e: any) {
      return error(e.message);
    }
  },
);

// Forms API atom — Google Forms cannot be read via drive_read_file
// (no text export); the Forms API returns the question schema as
// structured JSON. Skills that previously fell back to reading the
// linked Responses sheet can now read the form definition directly.

export interface FormQuestion {
  item_id: string;
  title: string;
  description?: string;
  kind: string;
  required: boolean;
  options?: string[];
}

export interface FormDefinition {
  form_id: string;
  requested_file_id: string;
  shortcut_resolved: boolean;
  title: string;
  description?: string;
  items: FormQuestion[];
}

function classifyFormQuestion(q: any): string {
  if (q.choiceQuestion) {
    const t = q.choiceQuestion.type;
    if (t === 'RADIO') return 'radio';
    if (t === 'CHECKBOX') return 'checkbox';
    if (t === 'DROP_DOWN') return 'dropdown';
    return 'choice';
  }
  if (q.textQuestion) return q.textQuestion.paragraph ? 'paragraph' : 'short_answer';
  if (q.scaleQuestion) return 'scale';
  if (q.dateQuestion) return 'date';
  if (q.timeQuestion) return 'time';
  if (q.fileUploadQuestion) return 'file_upload';
  if (q.rowQuestion) return 'grid';
  return 'unknown';
}

function extractFormOptions(q: any): string[] | undefined {
  if (q.choiceQuestion?.options) {
    return q.choiceQuestion.options
      .map((o: any) => o.value)
      .filter((v: any) => typeof v === 'string' && v.length > 0);
  }
  if (q.scaleQuestion) {
    const lo = q.scaleQuestion.low ?? 1;
    const hi = q.scaleQuestion.high ?? 5;
    if (typeof lo === 'number' && typeof hi === 'number' && hi >= lo) {
      return Array.from({ length: hi - lo + 1 }, (_, i) => String(lo + i));
    }
  }
  return undefined;
}

export async function handleGetGoogleFormDefinition(
  args: { formId: string },
  formsClient: typeof forms,
  driveClient: typeof drive = drive,
  opts: ResolveOpts = {},
): Promise<FormDefinition> {
  // The Forms API does not follow Drive shortcuts either (ace#2462).
  const resolved = await resolveShortcutTarget(args.formId, driveClient, opts);
  const formId = resolved.fileId;
  const resp = await formsClient.forms.get({ formId });
  const form: any = resp.data ?? {};
  const info: any = form.info ?? {};
  const items: FormQuestion[] = [];
  for (const it of form.items ?? []) {
    if (!it.questionItem?.question) continue;
    const q = it.questionItem.question;
    items.push({
      item_id: it.itemId ?? q.questionId ?? '',
      title: it.title ?? '',
      description: it.description ?? undefined,
      kind: classifyFormQuestion(q),
      required: !!q.required,
      options: extractFormOptions(q),
    });
  }
  return {
    form_id: formId,
    ...shortcutEcho(resolved),
    title: info.title ?? '',
    description: info.description ?? undefined,
    items,
  };
}

server.tool(
  'get_google_form_definition',
  'Read a Google Forms form definition via the Forms API (forms.googleapis.com/v1/forms/{formId}). Returns `{form_id, title, description?, items: [{item_id, title, description?, kind, required, options?}, ...]}` where `kind` is one of `radio | checkbox | dropdown | choice | short_answer | paragraph | scale | date | time | file_upload | grid | unknown`. Replaces the workaround of reading the linked Responses sheet — that approach is lossy (no option text, no required flag, no question kind) and only works after the form has at least one response. Use whenever a file in inputs/ has MIME `application/vnd.google-apps.form` — `drive_read_file` does NOT support Forms.' + SHORTCUT_READ_NOTE,
  {
    formId: z
      .string()
      .describe('The Google Forms form ID (from the form URL or generate_inputs_manifest output). A shortcut id is resolved to its target.'),
  },
  async ({ formId }) => {
    try {
      const r = await handleGetGoogleFormDefinition({ formId }, forms);
      return result(r);
    } catch (e: any) {
      return error(e.message);
    }
  },
);

// Forms write atoms — create a form from a spec, publish it, read responses.
// Live-verified 2026-10-18 (playbook/integrations/google-forms.md):
//   - a form made with drive.files.create in a Shared Drive folder is filled by
//     forms.batchUpdate with no further step;
//   - a form is UNPUBLISHED until setPublishSettings, and publishing alone does
//     NOT let anyone respond — an anonymous GET of responderUri stays 401 until
//     a Drive permission {type: 'anyone', role: 'reader', view: 'published'}
//     exists; then it is 200.
// forms.forms.create is deliberately not used: it lands in the SA's My Drive,
// which has no storage quota (the assertParentOnSharedDrive class).

export const FORM_ITEM_KINDS = [
  'short_answer',
  'paragraph',
  'radio',
  'checkbox',
  'dropdown',
  'scale',
  'date',
  'section',
  'info',
] as const;
export type FormItemKind = (typeof FORM_ITEM_KINDS)[number];

export interface FormItemSpec {
  title: string;
  description?: string;
  kind: FormItemKind;
  required?: boolean;
  options?: string[];
  low?: number;
  high?: number;
  lowLabel?: string;
  highLabel?: string;
}

/** One spec item → the Forms API `Item` body. Throws on a spec the API would reject. */
export function formItemFromSpec(spec: FormItemSpec, index: number): any {
  const where = `items[${index}] ("${spec.title}")`;
  const base: any = { title: spec.title };
  if (spec.description) base.description = spec.description;
  const needsOptions = spec.kind === 'radio' || spec.kind === 'checkbox' || spec.kind === 'dropdown';
  if (needsOptions && !(spec.options && spec.options.length > 0)) {
    throw new Error(`${where}: kind "${spec.kind}" needs a non-empty options[]`);
  }
  if (!needsOptions && spec.options && spec.options.length > 0) {
    throw new Error(`${where}: options[] is only valid for radio, checkbox or dropdown, not "${spec.kind}"`);
  }
  const question = (q: any) => ({ ...base, questionItem: { question: { required: !!spec.required, ...q } } });
  switch (spec.kind) {
    case 'short_answer':
      return question({ textQuestion: { paragraph: false } });
    case 'paragraph':
      return question({ textQuestion: { paragraph: true } });
    case 'radio':
    case 'checkbox':
    case 'dropdown': {
      const type = spec.kind === 'radio' ? 'RADIO' : spec.kind === 'checkbox' ? 'CHECKBOX' : 'DROP_DOWN';
      return question({ choiceQuestion: { type, options: spec.options!.map((value) => ({ value })) } });
    }
    case 'scale': {
      const low = spec.low ?? 1;
      const high = spec.high ?? 5;
      if (!(low === 0 || low === 1) || high < 2 || high > 10 || high <= low) {
        throw new Error(`${where}: scale needs low 0 or 1 and high 2..10 (got ${low}..${high})`);
      }
      const scaleQuestion: any = { low, high };
      if (spec.lowLabel) scaleQuestion.lowLabel = spec.lowLabel;
      if (spec.highLabel) scaleQuestion.highLabel = spec.highLabel;
      return question({ scaleQuestion });
    }
    case 'date':
      return question({ dateQuestion: { includeYear: true } });
    case 'section':
      return { ...base, pageBreakItem: {} };
    case 'info':
      return { ...base, textItem: {} };
    default:
      throw new Error(`${where}: unknown kind "${(spec as any).kind}"`);
  }
}

export interface CreateFormResult {
  form_id: string;
  name: string;
  edit_url: string;
  responder_uri: string;
  published: false;
  items: { index: number; title: string; kind: FormItemKind; item_id: string; question_id: string | null }[];
}

export async function handleFormsCreateFromSpec(
  args: { parentFolderId: string; name?: string; title: string; description?: string; items: FormItemSpec[] },
  formsClient: typeof forms,
  driveClient: typeof drive = drive,
): Promise<CreateFormResult> {
  if (!args.items || args.items.length === 0) throw new Error('items[] must contain at least one item');
  // Validate every item before any write, so a bad spec creates nothing.
  const bodies = args.items.map((it, i) => formItemFromSpec(it, i));
  const guard = await assertParentOnSharedDrive(args.parentFolderId, driveClient);
  if (!guard.ok) throw new Error(guard.message);
  const name = args.name ?? args.title;
  const existing = await driveClient.files.list({
    q: `'${args.parentFolderId}' in parents and name = '${name.replace(/'/g, "\\'")}' and mimeType = 'application/vnd.google-apps.form' and trashed = false`,
    supportsAllDrives: true,
    includeItemsFromAllDrives: true,
    fields: 'files(id,name)',
  });
  const dup = existing.data.files?.[0];
  if (dup) {
    throw new Error(
      `A form named "${name}" already exists in ${args.parentFolderId} (id ${dup.id}). Refusing to create a second one; ` +
        'reuse it, or trash it first if it is a stale attempt.',
    );
  }
  const created = await driveClient.files.create({
    requestBody: { name, mimeType: 'application/vnd.google-apps.form', parents: [args.parentFolderId] },
    supportsAllDrives: true,
    fields: 'id,name,webViewLink',
  });
  const formId = created.data.id as string;
  const info: any = { title: args.title };
  let mask = 'title';
  if (args.description) {
    info.description = args.description;
    mask = 'title,description';
  }
  // A form made through drive.files.create arrives with a default blank
  // "Untitled Question" (live-verified 2026-10-18). Delete whatever is there,
  // highest index first, so respondents see exactly the spec.
  const blank = await formsClient.forms.get({ formId });
  const preexisting = (blank.data.items ?? []).length;
  const requests: any[] = [{ updateFormInfo: { info, updateMask: mask } }];
  for (let i = preexisting - 1; i >= 0; i--) requests.push({ deleteItem: { location: { index: i } } });
  bodies.forEach((item, index) => requests.push({ createItem: { item, location: { index } } }));
  const bu = await formsClient.forms.batchUpdate({ formId, requestBody: { includeFormInResponse: false, requests } });
  // Replies are positional: [updateFormInfo, deleteItem × preexisting, createItem × items].
  const replies: any[] = (bu.data.replies ?? []).slice(1 + preexisting);
  const got = await formsClient.forms.get({ formId });
  return {
    form_id: formId,
    name: created.data.name ?? name,
    edit_url: created.data.webViewLink ?? `https://docs.google.com/forms/d/${formId}/edit`,
    responder_uri: got.data.responderUri ?? '',
    published: false,
    items: args.items.map((it, index) => {
      const r = replies[index]?.createItem ?? {};
      return { index, title: it.title, kind: it.kind, item_id: r.itemId ?? '', question_id: r.questionId?.[0] ?? null };
    }),
  };
}

export interface PublishFormResult {
  form_id: string;
  is_published: boolean;
  is_accepting_responses: boolean;
  anyone_with_link_can_respond: boolean;
  responder_uri: string;
}

export async function handleFormsSetPublishSettings(
  args: { formId: string; isPublished: boolean; isAcceptingResponses: boolean; anyoneWithLinkCanRespond?: boolean },
  formsClient: typeof forms,
  driveClient: typeof drive = drive,
): Promise<PublishFormResult> {
  if (args.isAcceptingResponses && !args.isPublished) {
    throw new Error('isAcceptingResponses: true requires isPublished: true (the Forms API rejects the combination)');
  }
  const pub = await formsClient.forms.setPublishSettings({
    formId: args.formId,
    requestBody: {
      publishSettings: {
        publishState: { isPublished: args.isPublished, isAcceptingResponses: args.isAcceptingResponses },
      },
      updateMask: 'publishState',
    },
  });
  const state: any = pub.data.publishSettings?.publishState ?? {};
  const listPublished = async () =>
    (
      await driveClient.permissions.list({
        fileId: args.formId,
        supportsAllDrives: true,
        includePermissionsForView: 'published',
        fields: 'permissions(id,type,role,view)',
      })
    ).data.permissions ?? [];
  const isAnyonePublished = (p: any) => p.type === 'anyone' && p.view === 'published';
  if (args.anyoneWithLinkCanRespond === true) {
    if (!(await listPublished()).some(isAnyonePublished)) {
      await driveClient.permissions.create({
        fileId: args.formId,
        supportsAllDrives: true,
        requestBody: { type: 'anyone', role: 'reader', view: 'published' },
      });
    }
  } else if (args.anyoneWithLinkCanRespond === false) {
    for (const p of (await listPublished()).filter(isAnyonePublished)) {
      if (!p.id) continue;
      await driveClient.permissions.delete({ fileId: args.formId, permissionId: p.id, supportsAllDrives: true });
    }
  }
  const anyone = (await listPublished()).some(isAnyonePublished);
  const got = await formsClient.forms.get({ formId: args.formId });
  return {
    form_id: args.formId,
    is_published: !!state.isPublished,
    is_accepting_responses: !!state.isAcceptingResponses,
    anyone_with_link_can_respond: anyone,
    responder_uri: got.data.responderUri ?? '',
  };
}

export interface FormResponseRow {
  response_id: string;
  create_time: string | null;
  last_submitted_time: string | null;
  respondent_email: string | null;
  answers: Record<string, string[]>;
}

export async function handleFormsListResponses(
  args: { formId: string; since?: string },
  formsClient: typeof forms,
  driveClient: typeof drive = drive,
  opts: ResolveOpts = {},
): Promise<{
  form_id: string;
  requested_file_id: string;
  shortcut_resolved: boolean;
  questions: Record<string, string>;
  responses: FormResponseRow[];
}> {
  // A read: the Forms API does not follow Drive shortcuts (ace#2462).
  const resolved = await resolveShortcutTarget(args.formId, driveClient, opts);
  const formId = resolved.fileId;
  const form = await formsClient.forms.get({ formId });
  const questions: Record<string, string> = {};
  for (const it of form.data.items ?? []) {
    const qid = it.questionItem?.question?.questionId;
    if (qid) questions[qid] = it.title ?? '';
  }
  const responses: FormResponseRow[] = [];
  let pageToken: string | undefined;
  do {
    const page: any = await formsClient.forms.responses.list({
      formId,
      filter: args.since ? `timestamp >= ${args.since}` : undefined,
      pageToken,
    });
    for (const r of page.data.responses ?? []) {
      const answers: Record<string, string[]> = {};
      for (const [qid, a] of Object.entries<any>(r.answers ?? {})) {
        const text = (a.textAnswers?.answers ?? []).map((x: any) => x.value ?? '');
        const files = (a.fileUploadAnswers?.answers ?? []).map((x: any) => x.fileId ?? '');
        answers[qid] = [...text, ...files];
      }
      responses.push({
        response_id: r.responseId ?? '',
        create_time: r.createTime ?? null,
        last_submitted_time: r.lastSubmittedTime ?? null,
        respondent_email: r.respondentEmail ?? null,
        answers,
      });
    }
    pageToken = page.data.nextPageToken ?? undefined;
  } while (pageToken);
  return { form_id: formId, ...shortcutEcho(resolved), questions, responses };
}

const formItemSpecSchema = z.object({
  title: z.string().min(1).describe('The question or section text shown to the respondent.'),
  description: z
    .string()
    .optional()
    .describe('Help text under the title. Callers that map answers back (solicitation-google-form) carry their own question id here.'),
  kind: z
    .enum(FORM_ITEM_KINDS)
    .describe('short_answer | paragraph | radio | checkbox | dropdown | scale | date | section (page break) | info (text block, no answer).'),
  required: z.boolean().optional().describe('Questions only. Default false.'),
  options: z.array(z.string().min(1)).optional().describe('Required for radio / checkbox / dropdown; refused for every other kind.'),
  low: z.number().int().optional().describe('scale only: 0 or 1 (default 1).'),
  high: z.number().int().optional().describe('scale only: 2..10 (default 5).'),
  lowLabel: z.string().optional().describe('scale only.'),
  highLabel: z.string().optional().describe('scale only.'),
});

server.tool(
  'forms_create_from_spec',
  'Create a Google Form from a spec, in a folder on a Shared Drive. Creates the file with the Drive API (`files.create`, mimeType `application/vnd.google-apps.form`) after the Shared-Drive parent guard, then fills title, description and items with one `forms.batchUpdate`. `forms.forms.create` is NOT used: it lands in the service account\'s My Drive, which has no storage quota. Every item is validated before any write, so a bad spec creates nothing. Refuses when a same-named form already exists in the folder (names its id) rather than making a duplicate. The form comes back UNPUBLISHED (`published: false`): nobody can open it until `forms_set_publish_settings`. Returns `{form_id, name, edit_url, responder_uri, published, items: [{index, title, kind, item_id, question_id}]}` — keep `question_id` to map responses back. See playbook/integrations/google-forms.md.',
  {
    parentFolderId: z.string().min(1).describe('Required. A folder on a Shared Drive (checked before writing).'),
    name: z.string().optional().describe('Drive file name. Defaults to `title`.'),
    title: z.string().min(1).describe('The title respondents see.'),
    description: z.string().optional().describe('The description respondents see under the title (e.g. a demonstration banner).'),
    items: z.array(formItemSpecSchema).min(1).describe('Items in display order.'),
  },
  async (args) => {
    try {
      return result(await handleFormsCreateFromSpec(args, forms));
    } catch (e: any) {
      return error(e.message);
    }
  },
);

server.tool(
  'forms_set_publish_settings',
  'Publish, close or unpublish a Google Form (`forms.setPublishSettings`, publishState), and optionally set who may respond. Live-verified 2026-10-18: publishing ALONE does not let anyone respond — an anonymous browser gets 401 on the responder link until the form has the Drive permission `{type: anyone, role: reader, view: published}`. Pass `anyoneWithLinkCanRespond: true` to add it (idempotent), `false` to remove it, or omit it to leave responder access unchanged. `isAcceptingResponses: true` with `isPublished: false` is refused (the API rejects it). To CLOSE a form, pass `isPublished: true, isAcceptingResponses: false`. Returns `{form_id, is_published, is_accepting_responses, anyone_with_link_can_respond, responder_uri}`, read back after the write. Making a form public is an outward-facing act: a caller must have the operator\'s decision that this form is public.',
  {
    formId: z.string().min(1).describe('The form id.'),
    isPublished: z.boolean().describe('Whether the form is published.'),
    isAcceptingResponses: z.boolean().describe('Whether it accepts responses. Must be false when isPublished is false.'),
    anyoneWithLinkCanRespond: z
      .boolean()
      .optional()
      .describe('true = anyone with the link may respond (adds the published-view permission); false = remove it; omit = unchanged.'),
  },
  async (args) => {
    try {
      return result(await handleFormsSetPublishSettings(args, forms));
    } catch (e: any) {
      return error(e.message);
    }
  },
);

server.tool(
  'forms_list_responses',
  'List a Google Form\'s responses (`forms.responses.list`, every page). Returns `{form_id, questions: {question_id: title}, responses: [{response_id, create_time, last_submitted_time, respondent_email, answers: {question_id: string[]}}]}`. Text and choice answers are their values; file uploads are Drive file ids. `since` (RFC3339) keeps responses submitted at or after it. Read-only.' + SHORTCUT_READ_NOTE,
  {
    formId: z.string().min(1).describe('The form id.'),
    since: z.string().optional().describe('RFC3339 timestamp; only responses at or after it.'),
  },
  async (args) => {
    try {
      return result(await handleFormsListResponses(args, forms));
    } catch (e: any) {
      return error(e.message);
    }
  },
);

// ============================================================================
// Run-state validation
// ============================================================================

// Wraps `lib/run-state-validator.ts` so the orchestrator's Phase Write-Back
// Verifier can call it as a single MCP atom instead of relaying through a
// drive_read_file + manual parse. The validator's source-of-truth contract
// lives in `docs/orchestrator-reference.md § Phase Write-Back Contract`.

server.tool(
  'validate_run_state',
  "Validate a run_state.yaml file's shape against the Phase Write-Back Contract. Reads the YAML from Drive (one call, with the same transient-error retry handleReadFile uses), parses it, and returns `{valid, errors, warnings}` where each issue carries `{path, message, severity, expected?, actual?}`. Use to confirm a phase actually wrote its block correctly — particularly after an `Agent(<phase>)` dispatch returns. Empty/null YAML (legal at run-init before any phase writes) returns `valid: true`. Also scans the RAW TEXT for scalars whose meaning depends on which YAML dialect reads the file — an unquoted `yes`/`no`/`on`/`off`/`y`/`n` is a string to the plugin's YAML 1.2 readers and a BOOLEAN to PyYAML on ace-web's Python side (ace#2296) — and reports each as a `warning` naming the path. Warnings never gate a boundary; `true`/`false` and ISO timestamps are deliberately not flagged. Implementation: `lib/run-state-validator.ts::validateRunState` + `lib/yaml-ambiguous-scalars.ts`.",
  {
    fileId: z.string().describe('The Google Drive fileId of run_state.yaml.'),
  },
  async ({ fileId }) => {
    try {
      const read = await handleReadFile({ fileId }, drive);
      const text = read.content ?? '';
      const parsed = text.trim() ? YAML.parse(text) : null;
      // Pass the raw text too: the YAML 1.1-vs-1.2 quoting check (ace#2296)
      // cannot be done on `parsed`, since quoting does not survive a parse.
      const r = validateRunState(parsed, { rawText: text });
      return result(r);
    } catch (e: any) {
      return error(e.message);
    }
  },
);

server.tool(
  'classify_phase_writeback',
  "Single-line answer to 'did `<phaseName>` write its run_state.yaml block correctly?' Reads run_state.yaml from Drive, parses it, and returns `{status: 'ok' | 'missing' | 'in_progress' | 'error' | 'malformed', phase: <name>, operator_stop?}`. The orchestrator's silent-dispatch retry should treat 'missing', 'in_progress', and 'malformed' as retry triggers (agent claimed success but didn't write properly); 'error' is a real phase failure that halts. Cheaper than `validate_run_state` for the common case of 'I just need to know if this phase shipped' — returns one classification, not a full issue list. **When run_state.yaml carries an `operator_stop_after_phase` block, the result ALSO returns `operator_stop: {phase, status, fires_now, note}`** — `fires_now` is true iff the stop is `pending` AND names the phase checked here; while it is true do NOT dispatch the next phase on ANY fence branch, repair branches included (ace#3330). Absent block → no key. Implementation: `lib/run-state-validator.ts::classifyPhaseWriteBack` + `lib/operator-stop.ts::operatorStopFor`.",
  {
    fileId: z.string().describe('The Google Drive fileId of run_state.yaml.'),
    phaseName: z
      .string()
      .describe('The phase whose write-back block to classify (e.g. "idea-to-design", "commcare-setup").'),
  },
  async ({ fileId, phaseName }) => {
    try {
      const read = await handleReadFile({ fileId }, drive);
      const text = read.content ?? '';
      const parsed = text.trim() ? YAML.parse(text) : null;
      const status = classifyPhaseWriteBack(parsed, phaseName);
      return result({ phase: phaseName, status, ...withOperatorStop(parsed, phaseName) });
    } catch (e: any) {
      return error(e.message);
    }
  },
);

server.tool(
  'verify_phase_products',
  "Boundary-fence check that a phase's `phases.<phase>.products` block matches the typed-handoff contract the ace-web summary page reads (`lib/phase-products-schema.ts`). Reads run_state.yaml from Drive, parses it, and returns `{phase, status, ok, mode, issues, operator_stop?}`. `mode` is `complete` when the phase is `done`/`complete` (validates shape AND that every required handoff key is present — e.g. `connect.opportunity.url`, `qa-and-training`'s `training.docs.onboarding_email`), `fragment` when the phase is still in-flight (shape-only, so incremental writes pass), or `skipped` when the phase has no products contract. `ok:false` on a `done` phase means a handoff the summary renders is missing or malformed — the orchestrator should treat it like a `verify_phase_artifacts` miss (heal the producing skill / re-dispatch) before advancing. This is the run_state-level companion to `verify_phase_artifacts` (which checks Drive files); run BOTH in the phase boundary fence. **When run_state.yaml carries an `operator_stop_after_phase` block, the result ALSO returns `operator_stop: {phase, status, fires_now, note}`** — `fires_now` is true iff the stop is `pending` AND names the phase checked here; while it is true do NOT dispatch the next phase on ANY fence branch, repair branches included (ace#3330). Absent block → no key. Implementation: `lib/phase-products-schema.ts::classifyPhaseProducts` + `lib/operator-stop.ts::operatorStopFor`.",
  {
    fileId: z.string().describe('The Google Drive fileId of run_state.yaml.'),
    phase: z
      .string()
      .describe('The phase whose products block to verify (e.g. "connect-setup", "qa-and-training").'),
  },
  async ({ fileId, phase }) => {
    try {
      const read = await handleReadFile({ fileId }, drive);
      const text = read.content ?? '';
      const parsed = text.trim() ? YAML.parse(text) : null;
      return result({ ...classifyPhaseProducts(parsed, phase), ...withOperatorStop(parsed, phase) });
    } catch (e: any) {
      return error(e.message);
    }
  },
);

server.tool(
  'verify_run_claims',
  "Boundary-fence REPORT (never a gate) on the run's frozen claim set — the statements about what THIS run's OUTPUT must look like, authored because a named counterpart decided something between runs. Reads `claims.yaml` from Drive and returns `{phase, ok, issues, due[], missing_says[], met, unmet, not_reached, indeterminate, all_met, summary}`. `due[]` is the claims whose `checkable_at` is this phase and which have no verdict yet — evaluate each against the artifacts the phase just produced, then write verdicts back with `update_yaml_file` (this atom NEVER writes; `claims` is an ARRAY, so resend the whole list via localFilePath — every merge mode replaces an array wholesale). UNMET NEVER HALTS THE RUN: what a counterpart is owed is a diff, and a halt produces no diff. Verdicts are `MET` | `UNMET` | `NOT REACHED` | `INDETERMINATE`, with `evidence_kind` (`probed` | `judged`) as an ORTHOGONAL qualifier — a claim declaring `check.kind: probe` may never be recorded `judged`; if the probe could not run that is `NOT REACHED` with the reason, and `INDETERMINATE` must name `would_settle_it`. EVERY verdict carries TWO sentences for TWO audiences: `evidence` is the internal AUDIT record (file ids, atom calls, read-path caveats) and `says` is the counterpart-facing sentence in their terms with no internal identifiers — the run's public ace-web page and the reply render `says` and NEVER `evidence`, so a verdict without one renders to the person who asked as a bare pass with nothing behind it. `missing_says[]` names claims already answered without one; it never gates (ace#2420). An ABSENT claims file is `ok` with nothing due (most opps have none); an UNREADABLE one is `ok:false` and reported, never thrown. This is the claim-level companion to `verify_phase_artifacts` (Drive files) and `verify_phase_products` (typed handoff): those answer whether ACE's own bookkeeping is complete, this answers whether the change a human asked for actually happened. Design: `docs/superpowers/specs/2026-09-15-pre-run-claims-post-run-validation-design.md`. Implementation: `lib/run-claims.ts::classifyRunClaims`.",
  {
    fileId: z.string().describe("The Google Drive fileId of the run's claims.yaml."),
    phase: z
      .string()
      .describe(
        'The phase whose due claims to report (e.g. "commcare-setup"). Takes the run_state phase name, like classify_phase_writeback — NOT the manifest key.',
      ),
  },
  async ({ fileId, phase }) => {
    try {
      const read = await handleReadFile({ fileId }, drive);
      const text = read.content ?? '';
      const parsed = text.trim() ? YAML.parse(text) : null;
      return result(classifyRunClaims(parsed, phase));
    } catch (e: any) {
      return error(e.message);
    }
  },
);

server.tool(
  'verify_caption_backing',
  "Boundary fence: does a PUBLISHED artifact only assert over screenshots someone actually looked at? Reads the published document (Doc or text) AND the capture manifest from Drive, extracts every Drive fileId the document cites, and returns `{ok, cited_total, cited_distinct, backed, findings, manifest_frames, manifest_readability?}`. A finding is `no-shows` (the frame is cited but no one recorded what it shows), `duplicate-cited` (an alias frame presented as its own moment), or `unknown-id` (an id the manifest does not contain). READ `manifest_frames` BEFORE `findings`: zero there means the MANIFEST is unreadable rather than the citations being wrong, and `manifest_readability` names the container the capture producer wrote to. That is an `app-screenshot-capture` defect, and it fails this fence on its own — even for a document citing no frames at all. On spark-facilitator/20260907-1120 the manifest held 60 uploaded frames under a top-level `screenshots:` key, the shared reader saw zero, and every caption guard reported clean over nothing (ace#2236). WHY THIS EXISTS AND WHAT IT CATCHES THAT NOTHING ELSE DOES: every other screenshot check answers \"which file is this?\" — alias detection, duplicate citation, fileId resolution. None answers \"what is IN the picture?\", and that is the only question a caption can get wrong. On turmeric-market-study/20260828-1108 an FLW guide and a 50-slide deck passed schema validation, 100% fileId resolution, zero duplicate citations, visual coverage 1.00 and 49 anonymously-verified inline images, and BOTH captioned a frame as the certification result that is actually the lesson menu with a \"1 form sent to server!\" toast — no score on it, and no frame of the score existed at all. It takes the PUBLISHED document rather than a caller-supplied list of citations precisely so there is nothing to curate: whatever a reader can see is what gets checked. A TRAINING-DECK SPEC is the one artifact that also carries an INVENTORY — `manifest.opp`, the alias -> URL resolution map, holding every frame the deck COULD place — and an inventory is not a citation: on a document that parses as a deck spec the citations are the SLIDES' image refs resolved through that map (plus any Drive link elsewhere in the spec), so keep the full pool in the map. Reading the map as citations made the gate unpassable by construction on a correctly-authored spec: spark-facilitator/20260907-1120 reported 91 cited and 66 no-shows over a deck that places 10 images (ace#2238). Pass `poolFileIds` for shared `_common/connect-screenshots` frames and committed deck artwork, which are not the run's work product and legitimately have no `shows`. A document citing NO frames is `ok` — text-only asserts nothing over a screen, and failing it would push producers toward decorative citations. Populate `shows:` in `app-screenshot-capture` § Step 5.6; a CONSUMER that opens a `no-shows` frame itself records the line in the run's shows addendum and passes it as `showsAddendumFileIds`, never by overwriting the producer's manifest (ace#2902).",
  {
    publishedFileId: z
      .string()
      .describe(
        'Drive fileId of the PUBLISHED artifact (the rendered Doc, or the deck spec YAML). Not the source markdown — the point is to check what shipped.',
      ),
    manifestFileId: z
      .string()
      .describe('Drive fileId of app-screenshot-capture_manifest.yaml for the run.'),
    poolFileIds: z
      .array(z.string())
      .optional()
      .describe(
        'fileIds legitimately outside the per-opp manifest (shared common-pool frames, committed deck-template artwork). These are counted as backed.',
      ),
    showsAddendumFileIds: z
      .array(z.string())
      .optional()
      .describe(
        'Drive fileIds of shows addenda (e.g. 6-qa-and-training/app-screenshot-capture_shows-addendum.yaml): `shows:` lines a CONSUMER recorded after opening frames the capture producer did not describe (ace#2902). Shape: `shows: [{step?, file_id?, shows}]` or `shows: {<step-or-file_id>: <text>}`. Each entry fills a MISSING manifest `shows:`, matched by file_id or step. The manifest wins, an alias stays duplicate-cited, and an entry matching no manifest frame is returned in `addendum_unmatched`.',
      ),
  },
  async ({ publishedFileId, manifestFileId, poolFileIds, showsAddendumFileIds }) => {
    try {
      const publishedText = await readPublishedForCaptionBacking(publishedFileId, drive);
      const man = await handleReadFile({ fileId: manifestFileId }, drive);
      const manifestText = man.content ?? '';
      const manifest = manifestText.trim() ? YAML.parse(manifestText) : null;
      const showsAddenda: unknown[] = [];
      for (const id of showsAddendumFileIds ?? []) {
        const add = await handleReadFile({ fileId: id }, drive);
        const text = add.content ?? '';
        showsAddenda.push(text.trim() ? YAML.parse(text) : null);
      }
      return result(
        classifyCaptionBacking({
          published: publishedText,
          manifest,
          poolFileIds,
          showsAddenda,
        }),
      );
    } catch (e: any) {
      return error(e.message);
    }
  },
);

// ============================================================================
// Phase-closeout artifact verification
// ============================================================================

// Companion to `classify_phase_writeback`: the writeback tool answers
// "did the phase update run_state.yaml correctly?"; this tool answers
// "did the phase produce every artifact the manifest declares required
// for it in Drive?" Together they form the deterministic part of the
// orchestrator's boundary fence — the LLM no longer has to remember to
// dispatch each eval skill, because if the resulting verdict YAML isn't
// in the phase folder this tool reports it as missing and the
// orchestrator silent-dispatches the producing skill.
//
// Single source of truth: lib/artifact-manifest.ts (entries with
// required: true and a `<N>-<phase>/` path prefix). Pair with the
// drift-checking agent that keeps the manifest honest against the
// plugin's actual skill set.

/**
 * Best-effort read of a run folder's
 * run_state.yaml (ace#1069). Returns undefined on any failure — a missing or
 * unreadable run_state must never change the verdict of an artifact check, it
 * just means "no mode declared", which is the full-requirements default.
 */
async function readRunStateFromRunFolder(runFolderId: string): Promise<any | undefined> {
  try {
    const safe = runFolderId.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
    const resp = await drive.files.list({
      q: `'${safe}' in parents and trashed = false and name = 'run_state.yaml'`,
      fields: 'files(id, name)',
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
    });
    const fileId = resp.data.files?.[0]?.id;
    if (!fileId) return undefined;
    const read = await handleReadFile({ fileId }, drive);
    const text = read.content ?? '';
    if (!text.trim()) return undefined;
    return YAML.parse(text);
  } catch {
    return undefined;
  }
}

/**
 * Refresh `<run-folder>/README.md` from the run's own `run_state.yaml`.
 *
 * Called as a side effect of `verify_phase_artifacts` — the one boundary-fence
 * call that is UNCONDITIONAL, already holds `runFolderId`, and already reads
 * `run_state.yaml`. That placement is the whole point: the previous contract
 * was prose in `agents/ace-orchestrator.md` ("the boundary fence calls
 * `render_run_readme` with the current phase status map"), which requires the
 * orchestrator both to remember an extra call and to assemble the status map by
 * hand. On `spark-facilitator/20260813-2126` neither happened — the run
 * finished 8 phases and shipped a 96-row README with every row still `pending`.
 * Same reasoning as the `mode` read directly above (ace#1069): a fence that
 * only tells the truth when the orchestrator remembers an argument is exactly
 * the prose-reliance this repo treats as unenforced.
 *
 * BEST-EFFORT by construction: any failure here is reported as
 * `readme_refreshed: false` with a note and never changes the artifact verdict.
 * A stale index must not be able to fail a phase that shipped its artifacts.
 */
async function refreshRunReadme(
  runFolderId: string,
  parsedRunState: any,
): Promise<{ readme_refreshed: boolean; readme_note?: string }> {
  try {
    const meta = await drive.files.get({
      fileId: runFolderId,
      fields: 'id, name',
      supportsAllDrives: true,
    });
    const runId = meta.data.name ?? runFolderId;
    const markdown = generateRunReadme(runId, phaseStatusFromRunState(parsedRunState), {
      lloHandover: lloHandoverFromRunState(parsedRunState),
      workerRoles: workerRolesFromRunState(parsedRunState),
    });
    await handleCreateFile(
      { name: 'README.md', content: markdown, parentFolderId: runFolderId, findOrCreate: true },
      drive,
    );
    return { readme_refreshed: true };
  } catch (e: any) {
    return { readme_refreshed: false, readme_note: `README refresh failed: ${e?.message ?? e}` };
  }
}

server.tool(
  'verify_phase_artifacts',
  "Verify every artifact the manifest declares required for `phase` is present in the run folder's per-phase subfolder. Returns `{phase, ok, missing, present_count, expected_count, optional_present_count, summary}` where each `missing` entry carries `{path, producedBy, description}` — `producedBy` tells the orchestrator which skill to re-dispatch to heal. Narrate from `summary` (a ready-made one-liner like \"all 4 required artifacts found (+3 optional)\"); do NOT pair `present_count`/`expected_count` into a fraction — present counts every file in the folder, expected counts only the required set, so the ratio routinely exceeds 1. Pair with `classify_phase_writeback` in the boundary fence's parallel block: writeback checks `run_state.yaml`, this checks Drive contents. Walks the phase subfolder two levels deep so `recipes/`, `screenshots/`, etc. children are seen. **Side effect (deliberate): it also refreshes `<run-folder>/README.md`** from the run's own `run_state.yaml` phase statuses and reports `readme_refreshed` — the README index is derived state, and making its refresh a remembered extra call is what left a finished 8-phase run with 96 rows of `pending`. Best-effort: a failed refresh sets `readme_refreshed:false` + `readme_note` and never changes `ok`. **Build phases (`commcare`, `connect`) also return `decisions: {ok, decision_phase, producers[], failures[], warnings[], summary, unreadable?}`** — the check that every build producer that ran (its summary is in Drive: pdd-to-learn-app, pdd-to-deliver-app, connect-opp-setup) wrote at least one live `decisions.yaml` row under its own `skill` tag (dimagi-internal/ace#2384), plus a warning for live partner rows with no `plain` (schema v6 — the decisions log is the review artifact; the build memo is retired). `decisions.ok:false` FAILS the boundary independently of `ok`, and it is deliberately not a `missing[]` entry: heal it by appending the producer's rows, never by re-dispatching the producer (that would rebuild the app). Absent on every other phase. **The design phase (`design`) also returns `platform_behaviour: {ok, rows, failures[], warnings[], summary, unreadable?}`** — every live `decisions.yaml` row tagged `kind: platform-behaviour` must carry `resolved_by: source|api` + a `resolution_citation` (source = pinned `<owner>/<repo>@<sha>:<path>:<line>`) before Phase 3 builds on it; `resolved_by: device` passes only as an open ask (`review_ask`) and warns (ace#3036: kaduna parked \"does Connect count every Learn module?\" for a device walk that came three phases later). `platform_behaviour.ok:false` FAILS the boundary; heal by answering from Connect/HQ source or a read-only API probe and appending a superseding row, never by re-running idea-to-pdd. Implementation: `lib/phase-closeout.ts::verifyPhaseArtifacts` + `lib/build-phase-decisions.ts::verifyBuildPhaseDecisions` + `lib/platform-behaviour-decisions.ts::verifyPlatformBehaviourDecisions` + `lib/run-readme.ts::phaseStatusFromRunState`. Manifest: `lib/artifact-manifest.ts`.",
  {
    runFolderId: z.string().describe("The Google Drive folder ID of the run (e.g. <opp>/runs/<run-id>/)."),
    phase: z
      .enum(PHASES as unknown as [Phase, ...Phase[]])
      .describe('The phase whose declared required artifacts to verify (e.g. "design", "commcare", "synthetic-data-and-workflows").'),
    mode: z
      .string()
      .optional()
      .describe('Optional override of the phase run MODE. Normally omit it: the atom reads `phases.<phase>.mode` out of the run folder\'s run_state.yaml itself, so a supported mode relaxes the fence without the caller having to remember. Recognized values live in `lib/artifact-manifest.ts::PHASE_MODES` (today: `app-QA-only`, `simulated`); an unrecognized string is ignored and the full required set applies, so a typo cannot skip the fence.'),
  },
  async ({ runFolderId, phase, mode }) => {
    try {
      const adapter: DriveListAdapter = driveListAdapterFor(drive);
      // Resolve the phase's run MODE from run_state.yaml unless the caller
      // pinned one (ace#1069). Reading it here rather than making the caller
      // pass it is the point: `app-QA-only` is a supported run shape, and a
      // fence that only tells the truth when the orchestrator remembers an
      // argument is the prose-reliance this repo treats as unenforced.
      const parsedRunState = await readRunStateFromRunFolder(runFolderId);
      const resolvedMode = mode ?? phaseModeFromRunState(parsedRunState, phase as Phase);
      const report = await verifyPhaseArtifacts(adapter, runFolderId, phase as Phase, {
        mode: resolvedMode,
      });
      // Build phases (commcare, connect): a build producer that ran owes
      // decisions.yaml rows for its calls (the decisions log is the review
      // artifact), and one that ran but wrote zero rows fails the boundary
      // (ace#2384). Reported as its own
      // `decisions` block, NOT folded into `missing[]` — that list heals by
      // re-dispatching the producer, which for pdd-to-deliver-app would
      // rebuild the app to repair a log. A read failure is `ok:false,
      // unreadable:true`: a gate that could not read its inputs passed nothing.
      let decisions: unknown;
      if (BUILD_PHASE_DECISION_CONTRACTS[phase as Phase]) {
        try {
          decisions = await verifyBuildPhaseDecisions(
            {
              ...adapter,
              async readText(fileId: string) {
                return (await handleReadFile({ fileId }, drive)).content;
              },
            },
            runFolderId,
            phase as Phase,
          );
        } catch (e: any) {
          decisions = unreadableBuildPhaseDecisions(phase as Phase, e?.message ?? String(e));
        }
      }
      // Design phase: platform-behaviour questions must be answered from
      // source / an API probe before Phase 3 builds on them (ace#3036). Its own
      // block, like `decisions`: heal by appending a resolved row, never by
      // re-dispatching idea-to-pdd. A read failure fails — it passed nothing.
      let platform_behaviour: unknown;
      if (phase === 'design') {
        try {
          platform_behaviour = await verifyPlatformBehaviourDecisions(
            {
              ...adapter,
              async readText(fileId: string) {
                return (await handleReadFile({ fileId }, drive)).content;
              },
            },
            runFolderId,
          );
        } catch (e: any) {
          platform_behaviour = unreadablePlatformBehaviour(e?.message ?? String(e));
        }
      }
      // Structural README refresh — see `refreshRunReadme`. Never gates the
      // verdict; surfaced in the payload so a silent failure is still visible.
      const readme = parsedRunState
        ? await refreshRunReadme(runFolderId, parsedRunState)
        : { readme_refreshed: false, readme_note: 'run_state.yaml unreadable — README left as-is' };
      return result({ ...report, ...(decisions ? { decisions } : {}), ...(platform_behaviour ? { platform_behaviour } : {}), ...readme });
    } catch (e: any) {
      return error(e.message);
    }
  },
);

// ============================================================================
// Run-folder README rendering
// ============================================================================

// Wraps `lib/run-readme.ts::generateRunReadme` as a single atom so the
// orchestrator can render the run-folder README index at run-init and at
// every phase-completion fence without shelling out to `npx tsx` against
// the plugin's install path. The pure helper has its own unit tests in
// `test/lib/run-readme.test.ts`; this atom is a thin transport wrapper.

server.tool(
  'render_run_readme',
  'Render the run-folder README index and, when `runFolderFileId` is supplied, WRITE it to `<run-folder>/README.md` server-side (find-or-update). Pass `runFolderFileId` — that is the intended call at RUN-INIT (orchestrator step 7b): one call renders and persists the index, and nothing has to be relayed back through `drive_create_file`. Returns `{markdown, written, fileId?}`; omitting `runFolderFileId` renders only (`written: false`) and is kept for callers that genuinely want the markdown without persisting it. Optional per-phase status overrides (keys: idea-to-design | scenarios-and-acceptance | commcare-setup | connect-setup | ocs-setup | qa-and-training | synthetic-data-and-workflows | solicitation-management | execution-management | closeout; values: pending | in-progress | done | partial | blocked | error | skipped); unspecified phases default to `pending`. You do NOT need to call this at phase boundaries: `verify_phase_artifacts` refreshes the README itself from `run_state.yaml` on every fence call. Implementation: `lib/run-readme.ts::generateRunReadme`.',
  {
    runId: z
      .string()
      .describe('The run-id folder name, e.g. "20260526-1334".'),
    phaseStatus: z
      .record(z.string(), z.enum(PHASE_README_STATUSES as unknown as [PhaseStatus, ...PhaseStatus[]]))
      .optional()
      .describe('Optional per-phase status overrides; unspecified phases default to "pending".'),
    runFolderFileId: z
      .string()
      .optional()
      .describe(
        'Drive folder ID of the run (ACE/<opp>/runs/<run-id>/). When supplied, the rendered index is WRITTEN to README.md in that folder (find-or-update) and `written: true` is returned. Supply it at run-init; omit it only when you want the markdown without persisting it.',
      ),
  },
  async ({ runId, phaseStatus, runFolderFileId }) => {
    try {
      const markdown = generateRunReadme(runId, (phaseStatus ?? {}) as Partial<Record<Phase, PhaseStatus>>);
      // Render-and-return alone was the whole defect: the caller had to re-emit
      // ~10KB of markdown verbatim into a separate `drive_create_file`, which is
      // the same hand-relay `render_decisions_log` exists to eliminate
      // (jjackson/ace#574, dimagi-internal/ace#1508) and which
      // `verify_phase_artifacts` already avoids by
      // writing the file itself. Writing here makes the three consistent.
      if (!runFolderFileId) return result({ markdown, written: false });
      const created = await handleCreateFile(
        { name: 'README.md', content: markdown, parentFolderId: runFolderFileId, findOrCreate: true },
        drive,
      );
      return result({ markdown, written: true, fileId: (created as any)?.id ?? undefined });
    } catch (e: any) {
      return error(e.message);
    }
  },
);

// ============================================================================
// Start
// ============================================================================

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error('ACE google-drive MCP server error:', err);
  process.exit(1);
});
