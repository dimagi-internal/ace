/**
 * Connect MCP Server for ACE
 *
 * Exposes 20 atomic Connect capabilities as MCP tools. Delegates to a
 * CompositeBackend that routes each atom to either REST (commcare-connect
 * PR #1135's automation API, since 0.10.47) or Playwright (HTML-form-driven
 * — reads, edits, verification flags, invoices). Both backends share the
 * authenticated session established by `/ace:connect-login` (OAuth-via-CCHQ
 * as ace@dimagi-ai.com).
 *
 * See docs/superpowers/specs/2026-04-28-ace-connect-mcp-design.md
 */
import { assertAceOwnedHqDomain } from '../lib/destructive-guards.js';
import { acceptProgramApplicationGated } from './connect/accept-program-application.js';
import * as path from 'node:path';
import { bootstrapServerEnv } from '../lib/load-plugin-env.js';
import { installToolErrorGuard, ok, serializeToolError } from './lib/tool-error.js';
// Plugin-data .env, then the canopy per-turn env file. One bootstrap shared by
// every ACE server (lib/load-plugin-env.ts).
const __pluginDataDir = bootstrapServerEnv('ace-connect', import.meta.url).pluginDataDir;

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { createIdentityGate, installIdentityGate, platformRefusalHint } from '../lib/agent-identity-gate.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';

import { RestBackend } from './connect/backends/rest.js';
import { PlaywrightBackend } from './connect/backends/playwright.js';
import { CommCareBackend } from './connect/backends/commcare.js';
import { buildCommCareRegistry } from './connect/hq-backends.js';
import { buildHqClusterRegistry, inferServerFromBaseUrl } from './connect/hq-clusters.js';
import { preflightLearnAppUser, preflightConnectReadySpace } from './connect/backends/commcare-preflight.js';
import { CompositeBackend } from './connect/backends/composite.js';
import { PlaywrightSession } from './connect/auth/playwright-session.js';
import { createLoggingProxy, defaultFileLogger } from './lib/atom-logging.js';
import { assertNoExistingRunOpportunity, assertRunIdNamePrefix } from './connect/opportunity-name.js';
import {
  resolvePatchXformXml,
  resolveUploadMultimediaBytes,
  resolveOptionalInlineOrPath,
  resolveEnvSubstitution,
  prepareWritePath,
  ENV_ALLOW,
} from '../lib/atom-payload-resolver.js';
import {
  projectProgramDescriptions,
  summarizeOpportunitiesByProgram,
  PROGRAM_LIST_DESCRIPTION_SNIPPET_CHARS,
} from '../lib/connect-list-projection.js';
import {
  commcareCliValidateCcz,
  commcareCliPlayCcz,
  CommCareCliInputError,
} from '../lib/commcare-cli-validate.js';
import * as fs from 'node:fs';
import * as os from 'node:os';
import { HQ_UNIQUE_ID_RE, HQ_UNIQUE_ID_HINT } from '../lib/hq-unique-id.js';
import { resolveHqKeyRef, saveHqKey } from '../lib/hq-api-key-store.js';
import { parseTestSeedPlan } from '../lib/test-seed-plan.js';

const baseUrl = process.env.CONNECT_BASE_URL ?? 'https://connect.dimagi.com';
const cchqBaseUrl = process.env.ACE_HQ_BASE_URL ?? 'https://www.commcarehq.org';

// Multi-cluster HQ registry: ACE can hold live connections to several CommCare
// HQ servers (US www, EU eu, …) at once and route each commcare_* atom to a
// chosen `server` (default = ACE_HQ_DEFAULT_SERVER). The CONNECT browser session
// authenticates via ONE cluster's CCHQ (whatever `cchqBaseUrl` points at — US
// today), so THAT cluster keeps the shared-session backend; every other cluster
// signs in to its own HQ with ACE_HQ_<C>_USERNAME/_PASSWORD (or, with no
// password, gets an API-key-only backend). See mcp/connect/hq-backends.ts.
const hqClusters = buildHqClusterRegistry(process.env);
const sharedHqServer = inferServerFromBaseUrl(cchqBaseUrl);

// Shared optional `server` field for every commcare_* atom: which HQ cluster to
// target. Omit → the default server (ACE_HQ_DEFAULT_SERVER). All configured
// clusters are connected simultaneously, so callers can interleave servers
// across calls within one run.
const HQ_SERVER_FIELD = z
  .string()
  .optional()
  .describe('CommCare HQ cluster to target — e.g. "us" or "eu". Omit to use the default server ACE_HQ_DEFAULT_SERVER. All configured clusters are live at once.');

let rest: RestBackend | undefined;
let playwright: PlaywrightBackend | undefined;
let commcareRegistry: Map<string, CommCareBackend> | undefined;
const hqClusterSessions: Array<{ close(): Promise<void> }> = [];
let session: PlaywrightSession | undefined;
let initPromise: Promise<{ rest: RestBackend; playwright: PlaywrightBackend }> | undefined;

let chain: Promise<unknown> = Promise.resolve();
function serialize<T>(fn: () => Promise<T>): Promise<T> {
  const next = chain.then(fn, fn);
  chain = next.catch(() => undefined);
  return next;
}

function cleanup() {
  if (session) session.close().catch(() => {});
  for (const s of hqClusterSessions) s.close().catch(() => {});
}
process.on('SIGTERM', () => { cleanup(); process.exit(0); });
process.on('SIGINT', () => { cleanup(); process.exit(0); });
process.on('exit', cleanup);

async function getBackends(): Promise<{ rest: RestBackend; playwright: PlaywrightBackend }> {
  if (rest && playwright) return { rest, playwright };
  if (initPromise) return initPromise;
  initPromise = (async () => {
    session = new PlaywrightSession({
      baseUrl,
      cchqBaseUrl,
      hqUsername: process.env.ACE_HQ_USERNAME,
      hqPassword: process.env.ACE_HQ_PASSWORD,
    });
    const ctx = await session.getContext();
    const csrfToken = session.getCsrfToken();
    // RestBackend takes a session reference (added 0.13.9) so its
    // `post()` helper can self-heal Django CSRF rotation:
    // 403 + body containing "CSRF" triggers `session.refreshCsrfToken()`
    // and one retry. Mirrors the 0.13.8 commcare.ts pattern but for
    // a different failure shape than CCHQ's 302-to-login.
    rest = new RestBackend({ baseUrl, csrfToken, request: ctx.request, session });
    // PlaywrightBackend takes the session reference too (added 0.13.17) so
    // its lazy `request` getter can resolve a fresh handle from
    // `session.peekRequest()` on every call. Without this, a
    // `RestBackend.reauth()` on the OTHER backend closed the shared
    // BrowserContext and stranded PlaywrightBackend on a dead
    // `APIRequestContext` — every subsequent Playwright read failed with
    // `apiRequestContext.get: Target page, context or browser has been
    // closed`. Mirrors the 0.13.15 RestBackend wiring.
    playwright = new PlaywrightBackend({ baseUrl, csrfToken, request: ctx.request, session });
    // CommCareBackend takes the session itself (not a bare APIRequestContext)
    // so each atom can pull a fresh request and recover from CCHQ-side
    // session expiry that the boot-time probe missed (0.13.8).
    //
    // Build the per-cluster registry (mcp/connect/hq-backends.ts): the
    // shared-session cluster (the one the Connect OAuth authenticates — US
    // today) uses `session`; every other cluster with ACE_HQ_<C>_USERNAME +
    // _PASSWORD signs in to that HQ directly (its own cookie file, same
    // re-login on expiry), and one with only an API key keeps the API-key
    // session (ace#3299, #3313).
    const built = buildCommCareRegistry({
      clusters: hqClusters,
      sharedServer: sharedHqServer,
      sharedSession: session,
      sharedBaseUrl: cchqBaseUrl,
      sharedUsername: process.env.ACE_HQ_USERNAME,
      sharedApiKey: process.env.ACE_HQ_API_KEY,
    });
    hqClusterSessions.push(...built.sessions);
    commcareRegistry = built.registry;
    return { rest, playwright };
  })();
  try { return await initPromise; }
  catch (e) { initPromise = undefined; throw e; }
}

async function client() {
  const { rest, playwright } = await getBackends();
  return createLoggingProxy(
    new CompositeBackend({ rest, playwright }),
    defaultFileLogger('connect'),
  );
}

async function commcareClient(server?: string): Promise<CommCareBackend> {
  await getBackends();
  if (!commcareRegistry) throw new Error('CommCare registry not initialized — getBackends should have wired it');
  const key = (server ?? hqClusters.defaultServer).toLowerCase();
  const backend = commcareRegistry.get(key);
  if (!backend) {
    throw new Error(
      `No CommCare HQ backend configured for server="${key}". ` +
        `Configured servers: [${[...commcareRegistry.keys()].join(', ')}]. ` +
        `Add ACE_HQ_${key.toUpperCase()}_{BASE_URL,USERNAME,PASSWORD,API_KEY} to the plugin .env ` +
        `(set in ACE's Canopy vault).`,
    );
  }
  return backend;
}

const json = ok;

/**
 * Run an atom call (serialized through `serialize`) and return its JSON result.
 * A throw becomes a structured isError result via the shared boundary
 * (`mcp/lib/tool-error.ts`): an error with its own `toJSON()`
 * (ConnectValidationError's per-field `fields`, ConnectSilentRejectError,
 * BuildRejectedError, …) is serialized as that envelope, the stale-plugin-cache
 * case (ace#970) is retyped, and anything else keeps its typed fields.
 */
async function runAtom<T>(fn: () => Promise<T>): Promise<{ content: Array<{ type: 'text'; text: string }>; isError?: boolean }> {
  try {
    const result = await serialize(fn);
    return json(result);
  } catch (err) {
    return serializeToolError(err, undefined, { serverModuleUrl: import.meta.url });
  }
}

const server = new McpServer({ name: 'ace-connect', version: '0.1.0' });

// Session identity (canopy#850): act as ACE only when `canopy cred check --agent ace`
// allows it — checked lazily at the first tool call, never a fallback to ACE's own
// credentials. Installed before any other wrapper so it is the outermost layer.
installIdentityGate(server as never, createIdentityGate({ hint: platformRefusalHint('CommCare HQ / Connect') }));
// Atoms that do not go through runAtom are covered too: any throw becomes a
// structured isError result. Must stay above the first registration.
installToolErrorGuard(server, { serverModuleUrl: import.meta.url });

// ── Programs ──────────────────────────────────────────────────────

server.tool('connect_list_programs',
  'List the programs on an organization. `connect-program-setup` Step 2 calls this with NO `name` filter and scans the whole org (ace#1252), which in a mature org is far more prose than any consumer reads: measured on `ai-demo-space` 2026-09-01, 42 rows serialize to 57,425 chars and 43,239 of them (75.3%) are per-row `description` — enough to overflow the harness tool-result cap and return NO usable data at all (ace#1799).\n\nSo an UNHYDRATED row\'s `description` is capped at ' + PROGRAM_LIST_DESCRIPTION_SNIPPET_CHARS + ' chars by default and flagged `description_truncated: true`; a `description_projection` block reports how many rows were shortened. The reuse scan matches on domain + delivery type + archetype, whose signal is in the opening sentences, and Step 3a\'s content reconcile reads the FULL description from `connect_get_program` — not from here. Pass `full_descriptions: true` to opt out (and expect the cap), or `write_to_path` to get every field of every row on disk instead of in context.\n\nName-filtered rows are NEVER truncated: they come back hydrated through a per-row `connect_get_program` (ace#1089) and are the targeted-lookup path. Unfiltered rows carry null, never a typed zero, for delivery_type/budget/currency/country/start_date/end_date because the list page does not render them; hydrate via `connect_get_program`.',
  {
    organization_slug: z.string(),
    name: z.string().optional().describe('Case-insensitive SUBSTRING filter on program name — a prefix of the full name matches. Name-filtered rows are hydrated to full program shape via a per-row get, and are returned with FULL descriptions. Never use this for the Step 2 reuse scan — a name scan is structurally blind to a same-domain program under different words (ace#1252).'),
    full_descriptions: z.boolean().optional().describe('Opt out of the default description cap and return every row\'s full prose. Only do this when a consumer genuinely reads whole descriptions off LIST rows — on a mature org this is what overflows the tool-result cap (ace#1799). Prefer `write_to_path`.'),
    write_to_path: z.string().optional().describe('If set, write the full untruncated program list to this absolute local path and return `programs_written_to` INSTEAD of `programs` — keeps the whole payload out of the model context regardless of org size. **The file contains a JSON OBJECT, `{"programs": [...]}`, not a bare array** — parse it and read `.programs` (ace#2212). The `count` + `description_projection` block is still returned inline. Same PURPOSE as `commcare_download_ccz`\'s `write_to_path` (keep the payload out of context), but not the same FORMAT — that one writes raw CCZ bytes. Missing parent directories are created.'),
  },
  // NB: `async (args)` + destructure, not `async ({…})` — the registration
  // drift extractor in test/mcp/connect/registration-signature-drift.test.ts
  // slices each tool's schema at the literal `async (args)`.
  async (args) => runAtom(async () => {
    const { organization_slug, name, full_descriptions, write_to_path } = args;
    const { programs } = await (await client()).listPrograms({ organization_slug, name });
    // A `name` filter hydrates every match through getProgram, and those full
    // descriptions are what Step 3a reconciles against the PDD — truncating
    // them would silently corrupt that comparison. So only the unfiltered
    // (list-page) rows are ever projected.
    const hydrated = name !== undefined;
    if (write_to_path) {
      const dest = prepareWritePath(write_to_path);
      fs.writeFileSync(dest, JSON.stringify({ programs }, null, 2), 'utf8');
      return { count: programs.length, programs_written_to: dest, hydrated };
    }
    if (hydrated || full_descriptions) return { programs, count: programs.length };
    const projected = projectProgramDescriptions(programs);
    return {
      programs: projected.programs,
      count: projected.programs.length,
      description_projection: {
        snippet_chars: projected.snippet_chars,
        truncated_rows: projected.truncated_rows,
        chars_removed: projected.chars_removed,
        note:
          'Unhydrated list rows only. A row marked `description_truncated: true` is NOT showing ' +
          'its full description — read that from `connect_get_program`, or re-call with ' +
          '`full_descriptions: true` / `write_to_path`.',
      },
    };
  })
);

server.tool('connect_get_program',
  {
    organization_slug: z.string(),
    program_id: z.string(),
    include_allocated_budget: z.boolean().optional().describe(
      'Also read the program-manager home page (`/a/<org>/program/`) and return `allocated_budget`: the program card\'s "Allocated Budget", Connect\'s OWN Σ(total_budget) over the program\'s opportunities. Unlike `connect_list_opportunities` `summarize_by_program`, it counts setup-incomplete opportunities, so one abandoned half-built opportunity elsewhere in the org cannot make the program\'s headroom unknown (lib/connect-program-allocated-budget.ts). Absent = the card was not found (unknown, never zero). One extra page fetch.',
    ),
  },
  async (args) => runAtom(async () => (await client()).getProgram(args))
);

server.tool('connect_create_program',
  {
    organization_slug: z.string().describe('PM-side org slug (must be a program-manager org).'),
    name: z.string(),
    description: z.string(),
    delivery_type: z.union([z.string(), z.coerce.number().int()]).describe(
      'PREFERRED: the int `id` from `connect_list_delivery_types`. That is the ' +
      'only delivery-type value ACE can actually read from Connect — the ' +
      'programme-create form renders `<option value="19">Turmeric Market ' +
      'Study</option>` and no slug anywhere — and it is routed to the HTML ' +
      'form backend, which keys on it. A string is treated as a real ' +
      'ProgramDeliveryType.slug and sent to the REST API, which resolves ' +
      'delivery_type by slug; use that shape only when you know the slug from ' +
      'Connect itself, NOT from slugifying a display name. A slugified label ' +
      'matched 18 of 19 live delivery types and left the 19th with no working ' +
      'value on either backend (dimagi-internal/ace#2865, jjackson/ace#835).',
    ),
    budget: z.coerce.number(),
    currency: z.string().describe('ISO 4217 code (e.g. "USD").'),
    country: z.string().describe('Human country name as Connect renders it (e.g. "United States of America").'),
    start_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    end_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  },
  async (args) => runAtom(async () => (await client()).createProgram(args))
);

server.tool('connect_update_program',
  'Refresh a program\'s per-run content. Only `name`, `description`, `budget`, `start_date` and `end_date` are accepted — `delivery_type`, `currency` and `country` are create-time-only on a Connect program and cannot be reconciled after the fact.\n\n`description` is the one large field: a program description is the full programme design in prose, and `connect-program-setup` § Step 3a refreshes it on EVERY reuse, which is the normal path for every run after an opp\'s first. Measured live 2026-09-17 on program efb8af66 (`ai-demo-space`): 21,012 chars, ~5.8k output tokens to re-emit. So pass `description_path` — the server reads the bytes off disk and the prose never passes through the model — and keep `description` for short text. Pointing `description_path` at the SAME file the step already authored also makes the sent bytes identical to the archived ones BY CONSTRUCTION rather than by diligence (ace#1737, ace#2291). Same purpose and same `<param>_path` shape as this server\'s `new_xform_xml_path` / `file_bytes_path` / `ccz_path`.',
  {
    organization_slug: z.string(),
    program_id: z.string(),
    name: z.string().optional().describe('Short enough that inline is always fine; there is deliberately no path handle for it.'),
    description: z.string().optional().describe('New description, inline. Small edits only — prefer `description_path` for a full programme description. Provide either this OR description_path, not both.'),
    description_path: z.string().optional().describe('ABSOLUTE path to a local utf-8 file whose bytes become the new description. Read off disk verbatim — no trim, no parse — so the payload never enters the model context regardless of size. Provide either this OR description, not both; omit both to leave the description untouched. A relative, unreadable or EMPTY file is a typed refusal naming the path, and nothing is sent — never a silently blanked description on a live LLO-facing surface (ace#2291).'),
    budget: z.coerce.number().optional(),
    start_date: z.string().optional(),
    end_date: z.string().optional(),
  },
  async (args) => runAtom(async () => {
    const { description_path, ...rest } = args;
    // Resolve BEFORE touching the client: a bad path must refuse without
    // opening a session or issuing the GET/POST pair.
    const description = resolveOptionalInlineOrPath({
      atom: 'connect_update_program',
      inlineParam: 'description',
      pathParam: 'description_path',
      inline: args.description,
      path: description_path,
    });
    return (await client()).updateProgram({ ...rest, description });
  })
);

server.tool('connect_list_delivery_types',
  'List the delivery types this organization\'s programme-create form offers, as `{id, name}` per row.\n\n**There is no `slug` field, and its absence is the fix, not a gap** (dimagi-internal/ace#2865). The only source ACE can read is the form page, which renders `<option value>` + label and nothing else; `ProgramDeliveryType.slug` lives in Connect\'s database and is editable independently of the display name. Rows used to carry `slug: slugify(name)` — a guess, indistinguishable from a working value for the 18 delivery types where it happened to be right, and leaving the 19th ("Turmeric Market Study", id 19) with no accepted `delivery_type` on either backend. Pass the int `id` to `connect_create_program`. When a REST reads endpoint (`GET /api/delivery-types/`) ships, read the real slug from there rather than deriving one.',
  { organization_slug: z.string() },
  async (args) => runAtom(async () => (await client()).listDeliveryTypes(args))
);

// ── Opportunities ─────────────────────────────────────────────────

server.tool('connect_list_opportunities',
  'List opportunities in an organization. Walks EVERY page of Connect\'s paginated list view (it serves 20 rows at a time and says nothing about the rest — ace#1590) and returns a `listing` block next to `opportunities`: {complete, total_count, pages_fetched, page_size, declared_pages?, truncated_reason?}. A caller that AGGREGATES these rows — connect-program-setup Step 4a sums `total_budget` — must treat `listing.complete !== true` as UNKNOWN, never as a smaller total. `hydrate: true` fetches each row through `connect_get_opportunity` so `active` and `is_test` are REAL rather than absent — the list view returns only {id, name, description, organization_slug, program_name?, holding_organization_name?} — NO `short_description` (the page never renders it). It reads BOTH of Connect\'s list layouts: a program-manager org\'s table and a non-PM (e.g. network-manager/holding) org\'s table (ace#2506), so an opportunity held by an NM org is listed at the NM org URL AND at the program org URL. At a PM org `holding_organization_name` is the holder\'s display name and `organization_slug` is the listing org, not the holder. `program_id` is NOT a filter here and is refused loudly by the backend (ace#1022): the list endpoint has no program scope, and silently ignoring it would return the whole org while the caller believed it was scoped to one program. `name` is filtered client-side over the FULL walked listing.',
  {
    organization_slug: z.string(),
    // Advertised so the backend's LOUD refusal fires with its explanation,
    // rather than the caller getting a schema rejection with no reason
    // (ace#1448). Removing it entirely would trade one silent failure for
    // another.
    program_id: z.string().optional().describe('REFUSED by the backend — the list endpoint has no program scope (ace#1022). Present only so the refusal explains itself; filter client-side.'),
    name: z.string().optional(),
    hydrate: z.boolean().optional().describe('Fetch each row through getOpportunity so `active`, `is_test`, `total_budget` and `program_name` are real. REQUIRED by connect-program-setup Step 4a and connect-opp-setup Step 4; unreachable before ace#1448. On a mature org the hydrated array overflows the tool-result cap (measured `ai-demo-space` 2026-09-01: 71 rows = 81,175 chars) — pair it with `summarize_by_program` or `write_to_path` (ace#1799).'),
    summarize_by_program: z.string().optional().describe('Program NAME. Implies `hydrate`. Returns `{listing, summary}` and NO `opportunities` array — the whole of connect-program-setup Step 4a\'s computation done server-side: Σ(`total_budget`) over the rows definitively inside that program, plus `sigma_known` with verbatim `sigma_unknown_reasons`, the matched/excluded/unreadable split, and `dashboard_read_counts`. A few hundred characters instead of ~80 KB, and the ace#1637 ok / setup_incomplete / no_cards split becomes a first-class field (with `setup_incomplete_rows` naming the permanently-unreadable subset) rather than something each agent re-derives (differently). Pass `duplicate_program_name: true` when the Step 2 program list shows the org has more than one program by this name — Step 4a\'s fourth UNKNOWN condition, which no opportunity read surface can observe.'),
    duplicate_program_name: z.boolean().optional().describe('`summarize_by_program` only. Set when the Step 2 `connect_list_programs` result shows two or more programs sharing this name; the scoping is by NAME, so that makes Σ UNKNOWN.'),
    program_created_this_invocation: z.boolean().optional().describe('`summarize_by_program` only — the create-path narrowing (ace#2083). Pass `true` ONLY when this invocation created the program (connect-program-setup Step 4, never the reuse path) and no opportunity has been created against it since: every row in the org then predates it, so unreadable rows (incl. `setup_incomplete`) are ruled OUT of it instead of making Σ unknown. Honoured only when the listing agrees (`matched_rows == 0`); a readable row naming the program contradicts it and Σ stays unknown with a reason. Returns `unreadable_rows_ruled_out`.'),
    write_to_path: z.string().optional().describe('If set, write the full opportunity list to this absolute local path and return `opportunities_written_to` INSTEAD of `opportunities` — keeps the whole payload out of the model context regardless of org size. **The file contains a JSON OBJECT, `{"opportunities": [...]}`, not a bare array** — parse it and read `.opportunities` (ace#2212). The `listing` completeness block (and `summary`, if requested) is still returned inline. Same PURPOSE as `commcare_download_ccz`\'s `write_to_path` (keep the payload out of context), but not the same FORMAT — that one writes raw CCZ bytes. Missing parent directories are created.'),
  },
  async (args) => runAtom(async () => {
    const {
      organization_slug, program_id, name, hydrate,
      summarize_by_program, duplicate_program_name, program_created_this_invocation, write_to_path,
    } = args;
    // The Σ needs `total_budget` + `program_name`, both dashboard-read per
    // row — so summarizing without hydrating would sum a column that is not
    // there and report 0 as a fact. Imply it rather than refuse.
    const wantHydrate = hydrate === true || summarize_by_program !== undefined;
    const res = await (await client()).listOpportunities({
      organization_slug, program_id, name, hydrate: wantHydrate,
    });
    const summary = summarize_by_program === undefined
      ? undefined
      : summarizeOpportunitiesByProgram(res.opportunities as Array<{
          id: string; program_name?: string; total_budget?: number; dashboard_read?: string;
        }>, {
          programName: summarize_by_program,
          listingComplete: res.listing.complete === true,
          listingTruncatedReason: res.listing.truncated_reason,
          duplicateProgramName: duplicate_program_name === true,
          programCreatedThisInvocation: program_created_this_invocation === true,
        });
    if (write_to_path) {
      const dest = prepareWritePath(write_to_path);
      fs.writeFileSync(dest, JSON.stringify({ opportunities: res.opportunities }, null, 2), 'utf8');
      return { listing: res.listing, opportunities_written_to: dest, ...(summary ? { summary } : {}) };
    }
    // `summarize_by_program` is a REPLACEMENT for the rows, not an addition:
    // returning both would leave the 80 KB payload in context and fix nothing.
    if (summary) return { listing: res.listing, summary };
    return res;
  })
);

server.tool('connect_get_opportunity',
  'Read one opportunity from the edit form (authoritative for name/description/currency/country/end_date/active/is_test) merged with the dashboard (learn_app/deliver_app wiring, plus `total_budget`, `start_date` and `program_name`, which no form carries — ace#1550). A field the pages do not render comes back undefined: UNDEFINED MEANS UNKNOWN, NEVER ZERO. `program_id` is never populated by a read — `program_name` is the only program key any read surface carries, so scope a per-program sum by name and treat a non-unique name as unknown. Degrades to the dashboard alone on a 403/404 from the edit form (viewer tier, ace#1461). `dashboard_read` says whether the dashboard half ANSWERED, and only `ok` licenses reading an undefined field as absent. **`setup_incomplete` is not a read failure and is not worth retrying:** Connect refuses to render a dashboard for an opportunity whose setup was never finished (`OpportunityDashboard.get` -> `is_setup_complete`, i.e. payment units + total_budget + start_date + end_date) and 302s to the payment-unit wizard, so NO Connect read surface states that opportunity\'s budget or program \u2014 the edit form carries neither field and /finalize/ redirects to the same wizard (both verified live 2026-09-06, ace#1637). Do not read it as budget 0: `is_setup_complete` is false when ANY of the four is missing, and the automation API can set a budget without payment units.',
  { organization_slug: z.string(), opportunity_id: z.string() },
  async (args) => runAtom(async () => (await client()).getOpportunity(args))
);

const HqAppZ = z.object({
  hq_server_url: z.string().url().describe('HQ instance URL (e.g. https://www.commcarehq.org)'),
  api_key: z.string().describe(
    'Raw 40-char HQ API key. Connect creates an HQApiKey record on first use. ' +
      'Accepts `${VAR}` syntax to substitute from the MCP server\'s env (e.g. ' +
      '`${ACE_HQ_API_KEY}`); the env var must be set in $CLAUDE_PLUGIN_DATA/.env. ' +
      'Also accepts `hq-key:<name>` — a project-space-restricted key minted by ' +
      '`commcare_create_api_key`, resolved server-side so the key never enters the transcript. ' +
      'Use `\\${VAR}` to pass the literal string.',
  ),
  cc_domain: z.string().describe('HQ project space slug.'),
  cc_app_id: z.string().describe('Bare 32-char HQ app id.'),
});

server.tool('connect_create_opportunity',
  '**EMAILS REAL PEOPLE.** Create a managed opportunity in a program. Connect emails EVERY member of the organization that will hold it (`target_organization_slug`, or `organization_slug` when that is left out) as soon as it is created, `is_test: true` included. There is no way to turn that off. To make a test opportunity that messages nobody, the holding organization must have no member but ACE: read them first with `connect_list_org_members`.',
  {
    organization_slug: z.string().describe('PM-side org running the program.'),
    program_id: z.string().describe('Program UUID — required (managed opportunity).'),
    name: z.string().describe(
      'Opportunity display name. When `is_test: true` (every ACE-driven run), MUST be ' +
        '`"<run_id> · <PDD display name>"` — run-id `YYYYMMDD-HHMM` as a FRONT prefix, then ' +
        '` · ` (space U+00B7 space), then the display name, e.g. ' +
        '`"20260609-0909 · Bednet Spot-Check"`. Code-enforced before the network call ' +
        '(INVALID_OPP_NAME_PREFIX): Phase 6 mobile recipes anchor their opp-tile match on ' +
        '`text: ".*${OPP_RUN_ID}.*"`, so a missing prefix deterministically breaks claim/resume. ' +
        'See skills/connect-opp-setup/SKILL.md § name and jjackson/ace#755.',
    ),
    short_description: z.string().max(50).describe(
      'Max 50 chars — DB-enforced. Connect\'s `Opportunity.short_description` ' +
        'is `CharField(max_length=50)` but the DRF serializer is wrongly typed as ' +
        '`max_length=255`. A 51–255 char payload validates clean at the DRF layer, ' +
        'then Postgres raises `DataError: value too long for type character varying(50)` ' +
        'inside `transaction.atomic()`. That `DataError` is NOT caught by ' +
        'commcare-connect/program/api/views.py:102 (which only catches httpx errors), ' +
        'so it bubbles up as a Django 500 with no actionable response body. Bisected ' +
        'deterministically 2026-05-12 against `e62dcb06-...`: 49 chars → 201; 51 chars → 500. ' +
        'Tightening here so we fail-loud in Zod before the network round-trip. ' +
        'Upstream alignment: align serializer to model in commcare-connect (or vice versa).',
    ),
    description: z.string().describe(
      'Full opportunity description. Connect\'s `Opportunity.description` is `TextField()` — ' +
        'no DB-enforced length. Earlier ACE versions claimed an intermittent ~250-char 500 ' +
        'threshold (jjackson/ace#106 finding 7 from leep-paint-collection 2026-05-06); that ' +
        'observation has not been reproduced under the bisect protocol that proved the ' +
        'short_description 50-char trap. Treat any "description 500" as suspect-misattribution ' +
        'and re-bisect before assuming a length cap. Long-form prose belongs in the opp\'s Drive ' +
        'summary doc; the headline lives here.',
    ),
    target_organization_slug: z.string().optional().describe(
      'HOLDING org slug — the org the opportunity is created under and lives in forever ' +
      '(create-time only; connect_update_opportunity has no org field). Phase 4 passes the ' +
      'configured NM org here when connect_orgs.nm_org is set (the PM->NM flow; the PM-only ' +
      'verification-rules page then serves at the PM org URL — ace#2419), after inviting and ' +
      'accepting it. Optional — if omitted, the opp is created under the PM org: the REST ' +
      'backend sends `organization_slug` (the program-running org) as the holding org. ' +
      'OMITTING DOES NOT WAIVE the accepted-application requirement — it relocates it: the ' +
      'HOLDING org (the PM org, when omitted) must hold an ACCEPTED ProgramApplication for ' +
      'this program or the create rejects with "Organization must have an accepted application ' +
      'for this program" (jjackson/ace#1251 — run the self-managed invite+accept round-trip ' +
      'first, connect-opp-setup Step 3a). The live deployment also REJECTS organization=None ' +
      'with "organization: This field is required" (HTTP 400, observed malaria-rdt/20260604-1604, ' +
      'jjackson/ace#700), so do NOT rely on a null organization. The HTML fallback cannot ' +
      'create cross-org and THROWS cross_org_create_unsupported rather than silently creating ' +
      'under the PM org.',
    ),
    start_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe('Must fit inside the program window.'),
    end_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    total_budget: z.coerce.number().int().min(1).describe(
      'Must fit inside `program.budget − Σ(other managed opps)`.',
    ),
    is_test: z.boolean().optional().describe('Defaults true server-side.'),
    auto_activate: z.boolean().optional().default(false).describe(
      'When true, call `activateOpportunity` after a successful create. ' +
      'Defaults FALSE (0.13.x / jjackson/ace#584): Connect rejects ' +
      'activation with "At least one payment unit must exist before ' +
      'activating" and rolls back the ENTIRE create when no PaymentUnit ' +
      'exists yet — which is always the case at create time in the ' +
      'documented `connect-opp-setup` flow (create → create_payment_unit ' +
      '→ activate). So `auto_activate: true` here collapses create+activate ' +
      'before the PU exists and fails transactionally, leaving the caller ' +
      'with no opportunity_id and a confusing orphan inactive opp. With the ' +
      'false default, create returns a draft opp; the skill creates the ' +
      'payment unit(s) and then explicitly calls `connect_activate_opportunity` ' +
      '(idempotent). Pass true only when you have already created the ' +
      'payment unit(s) inline or genuinely want a one-step activate. ' +
      'Downstream endpoints (`sendFlwInvite` / `invite_users/`) still ' +
      'require the opp to be active, so the skill MUST activate after the PU.',
    ),
    learn_app: HqAppZ.extend({
      description: z.string().describe('Required — Connect form marks it *.'),
      passing_score: z.coerce.number().int().min(0).max(100),
    }),
    deliver_app: HqAppZ.describe('cc_app_id MUST differ from learn_app.cc_app_id.'),
    allow_existing_name: z.boolean().optional().default(false).describe(
      'Default false: an `is_test` create first lists the org by the name\'s run id and REFUSES ' +
        '(OPPORTUNITY_ALREADY_EXISTS, naming the ids) when an opportunity with this EXACT name already ' +
        'exists — it is this run\'s own, created by an earlier dispatch, and usually setup_incomplete. ' +
        'Adopt it instead (connect-opp-setup Step 4.0, lib/connect-opp-resume.ts): a second create strands ' +
        'the first for good, because Connect has no opportunity-delete API and purges visit-free ' +
        'opportunities only at 6 months (ace#2083). An incomplete listing refuses too ' +
        '(OPPORTUNITY_EXISTENCE_UNKNOWN). Pass true only for a replacement the operator approved.',
    ),
  },
  async (args) =>
    runAtom(async () => {
      // Code-enforce the run-id front-prefix contract on is_test names
      // BEFORE any network call — Phase 6 tile matchers anchor on the
      // run-id prefix (jjackson/ace#755; precedent: #731 capacity guard).
      assertRunIdNamePrefix(args.name, args.is_test);
      // Never mint a second opportunity for the same run (ace#2083): an
      // exact-name row is this run's own half-built opportunity.
      const { allow_existing_name, ...createArgs } = args;
      await assertNoExistingRunOpportunity(
        { organization_slug: args.organization_slug, name: args.name, is_test: args.is_test, allow_existing_name },
        async (a) => (await client()).listOpportunities(a),
      );
      // Resolve `${VAR}` patterns in API keys before forwarding to
      // Connect — see jjackson/ace#106 finding 6. The atom historically
      // sent the literal `${ACE_HQ_API_KEY}` string verbatim, which
      // surfaced server-side as a misleading "Failed to fetch apps from
      // CommCare HQ" validation error.
      const resolved = {
        ...createArgs,
        learn_app: { ...args.learn_app, api_key: resolveEnvSubstitution(resolveHqKeyRef(args.learn_app.api_key), process.env, ENV_ALLOW.hqApiKey) },
        deliver_app: { ...args.deliver_app, api_key: resolveEnvSubstitution(resolveHqKeyRef(args.deliver_app.api_key), process.env, ENV_ALLOW.hqApiKey) },
      };
      return (await client()).createOpportunity(resolved);
    })
);

server.tool('connect_update_opportunity',
  'Change fields of an existing opportunity; what you leave out is kept. Moving `end_date` moves the OPPORTUNITY only: its payment units and the workers who have already claimed keep their own end dates, and work after those is not paid. When you pass `end_date`, the answer carries `end_date_warnings` naming each payment unit and how many workers still end earlier, or what could not be read. Nothing but the opportunity is changed; ask a program manager to move the rest (playbook/integrations/connect-api.md § Extend a live opportunity).',
  {
    organization_slug: z.string(),
    opportunity_id: z.string(),
    name: z.string().optional(),
    short_description: z.string().max(50).optional().describe(
      'Max 50 chars — DB-enforced (see connect_create_opportunity for the full bisect note).',
    ),
    description: z.string().optional(),
    end_date: z.string().optional(),
    active: z.boolean().optional().describe(
      'false deactivates the opportunity (the sweep-connect soft-delete; reversible). Omit to keep the current state. To activate, use connect_activate_opportunity, which carries the activation preconditions.',
    ),
    is_test: z.boolean().optional(),
  },
  async (args) => runAtom(async () => (await client()).updateOpportunity(args))
);

server.tool('connect_set_learn_passing_score',
  {
    organization_slug: z.string().describe(
      'PM-side org slug that owns the program (e.g. my-pm-org) — skills pass the configured PM org, connect_orgs.pm_org.',
    ),
    program_id: z.string().describe(
      'Program UUID. Required because the form carrying passing_score is the PROGRAM-SCOPED init-edit form (/a/<org>/program/<program_id>/opportunity/<opp_id>/init/edit/), not the opportunity edit form connect_update_opportunity posts.',
    ),
    opportunity_id: z.string().describe(
      'Opportunity UUID whose Learn app gate is being changed. Note the score lives on the CommCareApp row, which is keyed (cc_app_id, cc_domain, organization, hq_server) and NOT by opportunity — so every opportunity in this org wired to the same HQ Learn app shares it. The returned previous_passing_score shows what was displaced.',
    ),
    passing_score: z.coerce.number().int().min(0).max(100).describe(
      'Learn-app passing score, 0-100 (Connect renders the input with min=0 max=100). This is the ONLY gate on Deliver unlock: Connect sets passed = score >= passing_score for every submitted form block carrying user_score.',
    ),
  },
  async (args) => runAtom(async () => (await client()).setLearnPassingScore(args))
);

server.tool('connect_get_learn_passing_score',
  {
    organization_slug: z.string().describe(
      'PM-side org slug that owns the program (e.g. my-pm-org) — skills pass the configured PM org, connect_orgs.pm_org.',
    ),
    program_id: z.string().describe(
      'Program UUID. Required because the score is rendered ONLY on the PROGRAM-SCOPED init-edit form (/a/<org>/program/<program_id>/opportunity/<opp_id>/init/edit/). connect_get_opportunity reads the opportunity edit form plus the detail page, and the field appears on neither — which is why it does not return it.',
    ),
    opportunity_id: z.string().describe(
      'Opportunity UUID whose Learn gate to read. Note the score lives on the CommCareApp row, keyed (cc_app_id, cc_domain, organization, hq_server) and NOT by opportunity, so this value is shared by every opportunity in the org wired to the same HQ Learn app.',
    ),
  },
  // Read-only counterpart to connect_set_learn_passing_score. It exists because
  // passing_score is the one value whose being wrong is completely silent —
  // the app builds, the worker sees a result screen, only the Deliver gate
  // differs — and the value posted by connect_create_opportunity is DISCARDED
  // for an existing CommCareApp row (get_or_create with update_existing=False)
  // with no error raised. Without a read there is no way to distinguish
  // "posted and stored" from "posted and dropped". Returns passing_score: null
  // when the input renders empty (UNSET is not 0; 0 would mean every worker
  // passes) and throws rather than defaulting when the field is absent.
  // ace#1350 / ace#1449.
  //
  // NOTE: no bare apostrophe anywhere in these comment lines — the schema
  // dumper is comment-unaware, and one would open a phantom string that
  // silently drops every server.tool registered below this point.
  async (args) => runAtom(async () => (await client()).getLearnPassingScore(args))
);

// ── Per-opportunity configuration ────────────────────────────────

const VerificationFlagsZ = z.object({
  duplicate: z.boolean().optional(),
  gps: z.boolean().optional(),
  catchment_areas: z.boolean().optional(),
  gps_radius_meters: z.number().int().min(0).max(10000).optional()
    .describe('GPS radius (meters) for catchment-area / location-based verification. Surfaced through the form\'s `location` numeric input. Default is the form\'s pre-filled value (10m). Typical PDD specs are 100-500m. Renamed from `location: boolean` in 0.13.240 — the form field has always been a number, never a boolean.'),
  form_submission_start: z.string().optional(),
  form_submission_end: z.string().optional(),
  deliver_unit_checks: z.array(z.object({
    deliver_unit_id: z.number().int(),
    check_attachments: z.boolean().optional()
      .describe('Absent from the live form under automatic visit verification — Connect pops `check_attachments` from DeliverUnitFlagsForm and forces it False on save whenever the opportunity has `automatic_visit_verification` (dimagi/commcare-connect@c7409bd35:commcare_connect/opportunity/forms.py:1602-1603, 1630-1631), which every ACE opportunity has. A truthy value is REFUSED with a typed unsupported_verification_flag error rather than silently dropped (ace#1013, ace#3138).'),
    duration_minutes: z.number().int().optional()
      .describe('Minimum time to complete the form, in MINUTES — the unit the form\'s own help text states. This is one of the few fields on this atom still backed by a live input.'),
    duration_seconds: z.number().int().optional()
      .describe('REJECTED (ace#1013) — a misnomer for a MINUTES field, so a seconds-converted value set a 60x-too-long floor and made the gate unfirable. Pass duration_minutes. Kept in the schema only so the rejection fires instead of the key being stripped and no duration written at all.'),
    id: z.number().int().optional(),
  })).optional(),
  form_field_rules: z.array(z.object({
    name: z.string().max(25, 'form_field_rules[].name is capped at 25 characters by Connect')
      .describe('Short rule label. MAX 25 CHARS — server-enforced and previously undocumented. Connect renders the overflow as a form-level "Ensure this value has at most 25 characters" message that is NOT inside a <ul class="errorlist">, so the POST comes back HTTP 200 with no success banner and the ENTIRE formset silently fails to save — including any other rules in the same request. Bisected live 2026-07-28 on opp 71c6401c: a 26-char name blocked the whole batch; 16 chars saved. Capped here so it fails loud in Zod before the round-trip, same rationale as short_description\'s 50-char trap.'),
    question_path: z.string().describe('JSONPath into the HQ form-JSON doc, e.g. `form.meeting_basics.meeting_type` — NOT an XForm XPath. Read the group/question names from the RELEASED CCZ (not the PDD prose), then express them as `form.<group>.<question>`. Connect evaluates this as `jsonpath_ng.ext.parse(f"$.{question_path}")` against the whole forwarded doc; a `/data/...` XPath makes that parse raise an uncaught JsonPathParserError, so HQ\'s forward of every PAYABLE visit comes back HTTP 500 and the visit never reaches Connect while the device still reports "1 form sent to server!" (observed on spark-facilitator/20260813-2126, dimagi-internal/ace#1301). The atom normalises `/data/a/b` to `form.a.b` for you, including on rows a previous run already poisoned.'),
    question_value: z.string().describe('The STORED option value that must match (e.g. `community_meeting`), never the display label (`Community meeting`).'),
    deliver_unit_id: z.number().int().describe('Deliver-unit server PK — the `server_id` from `connect_list_deliver_units`, same value `required_deliver_units` takes.'),
    id: z.number().int().optional().describe('Existing row PK; omit for new rows.'),
  })).optional()
    .describe('Per-deliver-unit form-field-value rules, written to Connect\'s `form_json` formset. Since `duplicate` / `gps` / `location` / `check_attachments` are removed from the verification form under automatic visit verification (Connect forms.py:1559-1561, 1602-1603 at c7409bd35; ace#3138) and `catchment_areas` is not on it at all (ace#1013), this is the ONLY surviving surface for enforcing a PDD Evidence-Model Layer A predicate server-side. Additive and idempotent: existing rows are preserved and a rule is appended only when no row already carries the same (question_path, question_value, deliver_unit) triple.'),
});

server.tool('connect_set_verification_flags',
  'Set per-opportunity verification config via the `/opportunity/<id>/verification_flags_config/` HTML form (not on the public REST API; routes through Playwright). Re-posts every existing formset row as a browser would submit it (checked boxes only; each rule keeps the CHECKED deliver unit of its checkbox group), so changes are additive. A rule can NEVER be removed: there is no delete path on this atom or in Connect itself (the page\'s formset has no `can_delete`, so a `form_json-<i>-DELETE` key is silently dropped and the POST succeeds having deleted nothing; only a Connect superuser via Django admin can delete one). See playbook/integrations/connect-api.md § A `form_field_rules` row cannot be deleted (ace#3410). If the replay would move an existing rule onto a different deliver unit it refuses before posting, and if the fresh read-back after the POST shows a moved rule it throws a typed `verification_rule_deliver_unit_changed` error (dimagi-internal/ace#2863). WHAT ACTUALLY WORKS TODAY (live-verified 2026-07-28, dimagi-internal/ace#1013): only `form_field_rules`, `form_submission_start` / `form_submission_end`, and the per-deliver-unit `duration` are backed by fields that still exist on the form. `duplicate`, `gps`, `catchment_areas`, `gps_radius_meters` and `deliver_unit_checks[].check_attachments` are REFUSED when truthy — WHY they are absent: Connect removes `duplicate` / `gps` / `location` (the radius) from OpportunityVerificationFlagsConfigForm and `check_attachments` from DeliverUnitFlagsForm, and forces them False/0 on save, whenever the opportunity has `automatic_visit_verification`, which new opportunities get from a site-wide switch (dimagi/commcare-connect@c7409bd35:commcare_connect/opportunity/forms.py:692-693, 1559-1561, 1580-1583, 1602-1603, 1630-1631; ace#3138) — so the fields exist on Connect but never on an ACE opportunity; `catchment_areas` is not a field of that form at all. The atom fetches the form, finds no such input, and throws a typed `unsupported_verification_flag` error BEFORE posting, because Django drops unrecognized keys and the old behaviour returned `ok: true` for a control that was never set. The support test reads the fetched page, not a hardcoded list, so it relaxes by itself if Connect restores a field. `form_field_rules` is the only surface on which a PDD Evidence-Model Layer A predicate can be enforced server-side; it is additive and idempotent, and its `name` is capped at 25 chars (a longer name silently fails the WHOLE formset). Durations are `deliver_unit_checks[].duration_minutes` (MINUTES, per the form label); the legacy `duration_seconds` spelling is rejected rather than reinterpreted. The response carries `form_field_rules_saved` — the count Connect actually persisted — which is the only evidence the write landed, plus `form_field_rules`: each persisted rule (id, name, question_path, question_value, deliver_unit_ids) read back after the write, plus `deliver_unit_checks`: `[{deliver_unit_id, duration_minutes}]`, one per deliver_unit formset row as persisted (the unit from the row\'s selected option). A requested `duration_minutes` that does not read back on its deliver unit (wrong value, or no row for that unit) throws a typed `verification_duration_not_persisted` error instead of returning ok (dimagi-internal/ace#2945). WHICH ORG: the page is PM-only — Connect serves it only when the requesting org manages the program AND is not the org holding the opportunity (is_opportunity_pm). Pass the PROGRAM org as `organization_slug`; at the holding org (or on a self-managed opp, where they are the same) the page redirects and this throws a typed `verification_page_pm_only` error (ace#2419; live-verified 2026-09-26 on an NM-held opportunity).',
  { organization_slug: z.string(), opportunity_id: z.string(), flags: VerificationFlagsZ },
  async (args) => runAtom(async () => (await client()).setVerificationFlags(args))
);

server.tool('connect_get_verification_flags',
  'READ-ONLY. Read an opportunity\'s verification config from the same `/opportunity/<id>/verification_flags_config/` page that connect_set_verification_flags writes, parsed the same way, and NEVER POSTed (dimagi-internal/ace#3161). Use it for the before-read of any change to a live opportunity and for re-release checks (does every rule\'s `question_path` still exist in the new build?); calling the setter just to read is a write path. Returns `{opportunity_id, organization_slug, form_field_rules_saved, form_field_rules: [{index, id, name, question_path, question_value, deliver_unit_ids}], deliver_unit_checks: [{deliver_unit_id, duration_minutes}], form_submission_start, form_submission_end, source_path}`. `form_field_rules_saved` is `form_json-INITIAL_FORMS`, the rules Django loaded from the DB. Each rule\'s deliver unit comes from the CHECKED box(es) of its checkbox group (ace#2863), and each duration is in MINUTES from the row\'s selected deliver unit (ace#2945). Rules are returned as stored, not normalised: a `question_path` that is an XForm XPath instead of a JSONPath is a live defect to report (ace#1301). WHICH ORG: the page is PM-only. Pass the PROGRAM org as `organization_slug`; at the holding org (or on a self-managed opp) Connect redirects and this throws a typed `verification_page_pm_only` error (ace#2419). A 200 page with no verification formset throws rather than returning empty lists, because empty lists would read as "this opportunity has no rules".',
  { organization_slug: z.string().describe('PROGRAM (PM) org slug; the page is PM-only (ace#2419).'), opportunity_id: z.string().describe('Opportunity UUID.') },
  async (args) => runAtom(async () => (await client()).getVerificationFlags(args))
);

server.tool(
  'connect_list_deliver_units',
  'List deliver units for an opportunity. Each entry has `id` (per-opp display index 1/2/3…), `name`, `slug`, plus `server_id` — the server-side primary key suitable for `connect_create_payment_unit.required_deliver_units` / `optional_deliver_units`. `server_id` is populated by reading the create-payment-unit form\'s checkbox values, which offer only units with no payment unit yet: absent on a unit that already has one (`connect_get_verification_flags` names it as `deliver_unit_id`), or when that second read fails. Pass `server_id` (not `id`) to `connect_create_payment_unit`. A form added since the opportunity was made is not listed until `connect_sync_deliver_units`.',
  { organization_slug: z.string(), opportunity_id: z.string() },
  async (args) => runAtom(async () => (await client()).listDeliverUnits(args))
);

server.tool(
  'connect_sync_deliver_units',
  'Make an existing opportunity pick up a new app release: Connect\'s `Sync Deliver Units` button (POST /a/<org>/opportunity/<id>/sync_deliver_units/). Connect re-reads the released Learn and Deliver apps and adds the learn modules and deliver units it does not have. Run it after releasing an app whose forms or Connect markers changed; `connect_list_deliver_units` does not do it on an opportunity that already has units. Safe to repeat. Adds no payment unit and changes no budget: a new deliver unit still needs `connect_create_payment_units`. Returns {organization_slug, opportunity_id, deliver_units}, listed after the sync, each new unit with its `server_id`. Throws HTTP 400 when the app has no build and 502 when CommCare HQ did not answer Connect. Pass the program-manager org.',
  { organization_slug: z.string().describe('Org slug of the program-manager org.'), opportunity_id: z.string().describe('Opportunity UUID.') },
  async (args) => runAtom(async () => (await client()).syncDeliverUnits(args))
);

server.tool(
  'connect_request_budget_raise',
  'Step 1 of 2 to raise a live opportunity\'s total budget: work out the raise and ask the person this turn is for to confirm it. Changes NOTHING in Connect. Pass exactly one of `new_total_budget` or `increase`, in whole currency units. Returns the current and new totals, the difference, the currency, `buys` (workers and visits the total covers if every worker does their full limit; null when the pay is not readable), `program` (budget, allocated, left after; null when not readable, and then only Connect checks it), `asked` (the exact words the person approves), `approve_url` and `confirmation_id`. Show the person those figures and give them `approve_url`: they approve there with their canopy passkey, within 30 minutes. Refuses a total that is not higher, one over the program budget, and any turn with no verified person behind it (a schedule, a read-only sender). Do not read the request with canopy\'s `get_act_as_request`: that uses the confirmation up.',
  {
    organization_slug: z.string().describe('PROGRAM (PM) org slug: Connect lets only program managers change the budget.'),
    opportunity_id: z.string().uuid().describe('Opportunity UUID.'),
    new_total_budget: z.number().int().positive().optional().describe('The new total, not the amount to add.'),
    increase: z.number().int().positive().optional().describe('The amount to add to the current total.'),
  },
  async (args) => runAtom(async () => (await client()).requestBudgetRaise(args))
);

server.tool(
  'connect_raise_opportunity_budget',
  'Step 2 of 2: raise a live opportunity\'s total budget (Connect\'s Add Budget > New Connect Workers form) after the person approved it. Needs the `confirmation_id` from `connect_request_budget_raise` and the same opportunity and `new_total_budget`. Refused, with nothing sent to Connect, unless that person approved exactly this raise: not while it is pending, declined or expired, not for another amount or opportunity, not if the current total has changed since, and never twice. A refusal other than still-pending means asking again. Only raises. Afterwards it reads the total back: report `read_back_total_budget` and `message`, above all when `matches` is false.',
  {
    organization_slug: z.string().describe('PROGRAM (PM) org slug, as in the request.'),
    opportunity_id: z.string().uuid().describe('Opportunity UUID, as in the request.'),
    new_total_budget: z.number().int().positive().describe('The new total the person confirmed (`new_total_budget` in the request\'s answer).'),
    confirmation_id: z.string().uuid().describe('`confirmation_id` from connect_request_budget_raise.'),
  },
  async (args) => runAtom(async () => (await client()).raiseOpportunityBudget(args))
);

const PaymentUnitItemZ = z.object({
  name: z.string().max(255),
  description: z.string().optional(),
  amount: z.coerce.number().int().min(0).describe('FLW pay per unit.'),
  org_amount: z.coerce.number().int().min(0).optional().describe('LLO pay per unit. REQUIRED for managed opportunities.'),
  max_total: z.coerce.number().int().min(1).describe('Total visits per user across the opportunity.'),
  max_daily: z.coerce.number().int().min(1).describe('Visits per user per day.'),
  required_deliver_units: z.array(z.coerce.number().int()).optional(),
  optional_deliver_units: z.array(z.coerce.number().int()).optional(),
  start_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  end_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

server.tool('connect_create_payment_units',
  {
    organization_slug: z.string(),
    opportunity_id: z.string(),
    total_budget: z.coerce.number().int().min(0).optional().describe(
      "The opportunity's total_budget (whole-currency-unit integer — the SAME value " +
      'passed to connect_create_opportunity, NOT cents). When supplied, the server enforces ' +
      'total_budget >= Σ(max_total × (amount + org_amount)) (number_of_users >= 1) over this ' +
      'request BEFORE creating any PU, rejecting with opportunity_underfunded otherwise. ' +
      'ALWAYS pass it — this is the code-enforced funds-≥1-FLW guard (jjackson/ace#729).',
    ),
    payment_units: z.array(PaymentUnitItemZ).min(1).describe(
      'Atomic batch — server validates DU assignments across the whole list ' +
      'and rejects the entire request if any unit is invalid.',
    ),
  },
  async (args) => runAtom(async () => (await client()).createPaymentUnits(args))
);

server.tool('connect_create_payment_unit',
  {
    organization_slug: z.string(),
    opportunity_id: z.string(),
    total_budget: z.coerce.number().int().min(0).optional().describe(
      "The opportunity's total_budget (whole-currency-unit integer, NOT cents). ALWAYS pass it: " +
      'the server enforces number_of_users >= 1 and rejects an underfunded opp (jjackson/ace#729).',
    ),
    name: z.string().max(255),
    description: z.string().optional(),
    amount: z.coerce.number().int().min(0),
    org_amount: z.coerce.number().int().min(0).optional().describe('Required for managed opportunities.'),
    max_total: z.coerce.number().int().min(1),
    max_daily: z.coerce.number().int().min(1),
    start_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    end_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    required_deliver_units: z.array(z.coerce.number().int()).optional(),
    optional_deliver_units: z.array(z.coerce.number().int()).optional(),
  },
  async (args) => runAtom(async () => (await client()).createPaymentUnit(args))
);

server.tool('connect_list_payment_units',
  'List payment units on an opportunity. **HTML-scraped read-back has known unreliable fields:** `amount` returns undefined (the table doesn\'t render it); `max_total` and `max_daily` are mislabeled / swapped on some pages (verified live on `malaria-itn-fgd/20260514-2352` Phase 4); `required_deliver_units` returns `[]` regardless of actual config. **Use `createPaymentUnit`\'s response object for round-trip verification** of those fields rather than this list endpoint. Only `payment_unit_uuid` and `name` are reliable here. **`id` is a per-opp DISPLAY INDEX (the table\'s `#` column), NOT the server PK** — the PU that createPaymentUnit returned as `id: 2495` reads back as `id: 1` (dimagi-internal/ace#1642, observed live on `bednet-check-2-visit/20260825-1310`); passing it where a server id is required reproduces the `du.id` vs `du.server_id` "Invalid Data" rejection. **`description` is always `\'\'`** on this scraped path — the listing does not render it. `payment_unit_uuid` is the durable identifier (it equals the create response\'s `payment_unit_id`). Issue tracking: jjackson/ace#106 finding 5 + turmeric-20260503-0835. When upstream ships a real GET /api/payment_units/ endpoint, all fields become reliable in one routing change.',
  { organization_slug: z.string(), opportunity_id: z.string() },
  async (args) => runAtom(async () => (await client()).listPaymentUnits(args))
);

server.tool('connect_activate_opportunity',
  { organization_slug: z.string(), opportunity_id: z.string() },
  async (args) => runAtom(async () => (await client()).activateOpportunity(args))
);

// ── Program applications (LLO invite + auto-accept) ──────────────

server.tool('connect_send_llo_invite',
  '**EMAILS REAL PEOPLE.** Invite an organization to a program. Connect emails EVERY member of the invited organization at once, and has no normal way to withdraw the invitation. Read the members first with `connect_list_org_members`. Creating an opportunity for that organization later emails them all again. ACE can accept an invitation itself only in the cases `connect_accept_program_application` allows, so check that before inviting one of ACE\'s own organizations.',
  {
    organization_slug: z.string().describe('PM-side org running the program.'),
    program_id: z.string().describe('Program UUID — invite is program-level.'),
    organization: z.string().describe('LLO org slug to invite.'),
  },
  async (args) => runAtom(async () => (await client()).sendLloInvite(args))
);

server.tool('connect_accept_program_application',
  'Accept a program invitation for an organization ACE controls; refused for a real partner, who accepts for themselves. Sends no email.',
  {
    organization_slug: z.string(),
    program_id: z.string(),
    application_id: z.string().describe('ProgramApplication UUID returned by `connect_send_llo_invite`.'),
  },
  // ACCEPT GATE (ace#2954, operator rule 2026-10-16). ProgramApplicationAcceptView
  // only checks the caller is an admin of the PROGRAMME's org and accepts
  // straight from INVITED, so ACE can skip a partner entirely — and once did:
  // on tekzal/20261013-2314 it enrolled a real partner two minutes after
  // inviting them, with no undo (no transition out of ACCEPTED).
  //
  // The gate (assertProgramApplicationAcceptable, fed by listReceivedInvitations,
  // getProgramApplicationDirectory and listInvites) allows three cases and
  // refuses the rest, failing closed — see mcp/connect/accept-program-application.ts,
  // which holds the whole body so a one-off process can run the identical path.
  async (args) => runAtom(async () => acceptProgramApplicationGated(await client(), args, process.env))
);

server.tool('connect_list_invites',
  { organization_slug: z.string(), program_id: z.string() },
  async (args) => runAtom(async () => (await client()).listInvites(args))
);

// ── FLW invites ──────────────────────────────────────────────────

server.tool('connect_send_flw_invite',
  '**MESSAGES REAL PEOPLE.** Invite workers to an active opportunity by phone number. Each number that has a PersonalID account is sent an SMS with a link to accept.',
  {
    organization_slug: z.string(),
    opportunity_id: z.string().describe('Opportunity must be active and not ended.'),
    // Accept either a literal `+<digits>` phone OR a `${VAR}` env token
    // (e.g. `${ACE_E2E_PHONE}`). The token is resolved against the MCP
    // server's env in the handler below, BEFORE forwarding — same
    // convention as `connect_create_opportunity`'s `api_key`. The regex
    // validates the literal string at the Zod boundary (which runs
    // before substitution), so it must permit the token form; the
    // resolved value is re-validated server-side by Connect. (jjackson/ace#719)
    phone_numbers: z.array(
      z.string().regex(
        /^(\+\d+|\$\{[A-Z_][A-Z0-9_]*\})$/,
        'Phone must be `+<digits>` or a `${VAR}` env token (e.g. ${ACE_E2E_PHONE})',
      ),
    ).min(1),
  },
  async (args) => runAtom(async () => {
    // Resolve any `${VAR}` tokens in phone_numbers before forwarding —
    // the skill docs assume the atom env-substitutes phones the way it
    // does api_key, but historically only api_key was resolved, so a
    // literal `${ACE_E2E_PHONE}` reached Connect and failed. (jjackson/ace#719)
    const resolved = {
      ...args,
      phone_numbers: args.phone_numbers.map((p) => resolveEnvSubstitution(p, process.env, ENV_ALLOW.e2ePhone)),
    };
    return (await client()).sendFlwInvite(resolved);
  })
);

server.tool('connect_list_flw_invites',
  'Read an opportunity\'s workers table and report, per phone, whether Connect actually has an FLW invite for that worker — the read-back that turns a "queued" send response into evidence (dimagi-internal/ace#824 / #855). WHY: `connect_send_flw_invite` returns `{status:"queued", invited_count:N}` even when Connect ends up with no invite for the phone, and Phase 6 then burns a full AVD session hunting a tile that cannot exist. GATE ON ROW EXISTENCE (`match !== null`), NOT on `claimed`. `claimed` reports whether the worker has already ACCEPTED/CLAIMED the opportunity (it has moved to "In Progress" on device); `status: "pending"` with `name: null` is the NORMAL state for a fresh invite, because acceptance happens on-device when `connect-claim-opp` claims the tile. Requiring `claimed` would fail every legitimate fresh run. Each row returns `{phone, name, connect_user_id, claimed, status, invited_date, completed_learn}`; `status` is `accepted` | `pending` | `unknown` read off the row status icon. Pass `phone` to get a `match` field resolved by digits-only comparison (accepts `${VAR}` env tokens such as `${ACE_E2E_PHONE}`). Read-only. Routes through Playwright to the htmx workers fragment (sends HX-Request; without it Connect returns the shell with zero rows); no REST equivalent. Throws WorkersTableSchemaError if Connect reshapes the table rather than returning wrong answers.',
  {
    organization_slug: z.string(),
    opportunity_id: z.string().describe('Opportunity UUID.'),
    phone: z.string().optional().describe(
      'Optional phone to resolve into a `match` field. Accepts `+<digits>` or a `${VAR}` env token (e.g. ${ACE_E2E_PHONE}).',
    ),
  },
  async (args) => runAtom(async () => {
    const resolved = {
      ...args,
      ...(args.phone !== undefined ? { phone: resolveEnvSubstitution(args.phone, process.env, ENV_ALLOW.e2ePhone) } : {}),
    };
    return (await client()).listFlwInvites(resolved);
  })
);

server.tool('connect_delete_unaccepted_flw_invites',
  'Hard-delete unaccepted FLW invites by integer id. Invites with `status=accepted` are silently skipped server-side (those represent real workers and cannot be deleted via this endpoint). Associated `OpportunityAccess` rows cascade-delete. Used by `/ace:sweep connect` to clean up orphan invites tied to deactivated opportunities. Routes through Playwright to the `@csrf_exempt` `/opportunity/<opp_id>/delete_invites/` HTML view; no REST equivalent. `opportunity_id` is the opportunity UUID slug; `user_invite_ids` are the integer ids returned by `connect_list_invites`.',
  {
    organization_slug: z.string(),
    opportunity_id: z.string().describe('Opportunity UUID slug (same shape used by connect_list_invites).'),
    user_invite_ids: z.array(z.coerce.number().int()).min(1).describe(
      'Integer ids from connect_list_invites. Accepted invites in this list are silently skipped server-side.',
    ),
  },
  async (args) => runAtom(async () => (await client()).deleteUnacceptedFlwInvites(args))
);

server.tool('connect_add_org_member',
  'Invite a human user to a Connect workspace (organization) by email. POSTs the HTML membership form at `/a/<org_slug>/organization/member` (no REST equivalent), reading BOTH the member table and the pending-invite table (`/organization/pending_invites_table`) BEFORE and AFTER so the outcome is observed rather than assumed. Connect records a new add as a PENDING INVITE (it emails an accept-invite link; the membership only appears once they accept — an address with no Connect account can be invited and signs up from the link). Returns `status`: `"invited-pending"` (absent from both before, pending invite after — this call created and sent the invite; the normal success), `"already-invited"` (a pending invite already existed; Connect re-sends it unless inside its reinvite cooldown), `"invited"` (absent before, a membership after), or `"already-member"` — plus `role` READ BACK from the member or pending row (the role Connect actually stored) alongside the `requested_role`, and `invited_on`/`expires_on` for pending invites. IMPORTANT: Connect\'s `OrganizationInviteForm.clean_email` REJECTS existing members (and addresses in the reinvite cooldown), and the POST is then a silent no-op returning the same 302 as success, so the requested role is NOT applied. When the stored role differs from the request on `already-member`/`already-invited`, the result carries `role_unchanged: {requested, actual, note}`; there is no add-member path that updates an existing membership\'s role (do it in the Connect UI). The authenticated ACE session user (ace@dimagi-ai.com) MUST be an admin of `organization_slug`, or the POST 403s. Only when the email is in NEITHER table after the POST does the atom raise a typed validation error (Connect recorded nothing — e.g. an invalid address). `role` defaults to `member`.',
  {
    organization_slug: z.string().describe('Workspace (organization) slug, e.g. "my-pm-org".'),
    email: z.string().email().describe('Email to invite. A Connect account is not required first — Connect creates a pending invite and the invitee signs up from its link.'),
    role: z.enum(['admin', 'member', 'viewer']).optional().describe('Role to request for the invite. Default "member". Not applied if the person is already a member (or a pending invite is inside Connect\'s reinvite cooldown) — see `role_unchanged` in the result.'),  },
  async (args) => runAtom(async () => (await client()).addOrgMember(args))
);

server.tool('connect_list_org_members',
  'READ-ONLY. List a Connect workspace\'s (organization\'s) members and its pending invites, exactly as `connect_add_org_member` / `connect_remove_org_member` read them before and after their POSTs: GET `/a/<org>/organization/member_table?page_size=100` and GET `/a/<org>/organization/pending_invites_table?page_size=100`. It NEVER posts, so it cannot create an invite or make Connect send an email. Use THIS for any verification or read-back ("is X a viewer of org Y?"); `connect_add_org_member` invites and emails anyone absent (ace#2986). Returns `{organization_slug, members: [{email, role, id}], pending_invites: [{email, role, id, invited_on, expires_on}]}`; `role` is the role Connect STORED, lowercased (`admin` | `member` | `viewer`). A person is a member only once they accept, so someone invited but not yet accepted appears in `pending_invites`, not `members`. Match emails case-insensitively. Both tables are admin-only upstream, so the ACE session user (ace@dimagi-ai.com) MUST be an admin of `organization_slug`; a non-200 read raises an error instead of returning empty lists. One page of up to 100 rows per table.',
  {
    organization_slug: z.string().describe('Workspace (organization) slug, e.g. "ace-nm-org".'),
  },
  async (args) => runAtom(async () => (await client()).listOrgMembers(args))
);

server.tool('connect_create_organization',
  'Create a Connect organization (workspace) owned by the ACE session user, through Connect\'s only path: the `/register/organization/` HTML form (no REST route). The creator becomes its ADMIN. IRREVERSIBLE through the API — there is no delete — so it (1) GETs the form first and, if the caller already belongs to an org with this `name` (case-insensitive, read from the page header\'s org selector — which omits the current org — and from the admin-only member table at the predicted slug), returns it as `{created: false, existing: true, slug}` WITHOUT posting, so a retry never forks a second org; (2) on `dry_run: true` stops there and reports `slug_predicted` (Django slugify of the name; Connect suffixes `-1`… on a collision, so it is a prediction); (3) POSTs with redirects off and reads the REAL slug from the 302 `Location` (`/a/<slug>/opportunity/`) — the slug is derived from the name, cannot be chosen, and is permanent; (4) reads back the new org\'s member table (`members`, `admin_verified`). A 200 re-render is a rejected form and throws a typed `organization_create_rejected` with field errors — most often `name`: "An organization with this name already exists." (an org of that name the caller is NOT in). Use for ACE-owned orgs only (e.g. the synthetic winner LLO, `ACE_CONNECT_LLO_ORG`); never to stand up an org for a real partner. dimagi-internal/ace#3170.',
  {
    name: z.string().min(1).describe('Organization name. Must be unique across Connect (case-insensitive). The slug is derived from it and is permanent — keep it short (Connect\'s slug traps: ace 50-char learnings).'),
    short_name: z.string().max(40).optional().describe('Optional short display name (max 40).'),
    contact_emails: z.array(z.string().email()).optional().describe('Optional contact emails, posted one per line.'),
    notes: z.string().optional().describe('Optional free-text notes stored on the org profile (e.g. "ACE-owned synthetic org for the labs E2E").'),
    dry_run: z.boolean().optional().describe('When true: GET the form and check for an existing same-named membership, POST nothing. Default false.'),
  },
  async (args) => runAtom(async () => (await client()).createOrganization(args))
);

server.tool('connect_remove_org_member',
  'Take a person out of a Connect workspace (organization) by email — the inverse of `connect_add_org_member`. Removes a MEMBERSHIP (POST `/a/<org>/organization/member/remove` with its membership id) or, if they never accepted, REVOKES their PENDING INVITE (POST `/a/<org>/organization/invite/<id>/revoke`). Reads both the member and pending-invite tables before and after, so the outcome is observed: `status` is `"removed"`, `"invite-revoked"`, or `"not-present"` (in neither table; nothing posted), with the `role` the row carried. Raises a typed validation error if the person is still present afterwards. Connect refuses to remove the caller, so this cannot remove ace@ itself. The ACE session user MUST be an admin of `organization_slug`. Used to revoke the interim shared-org grants recorded in `released.shared_grants` by `/ace:release --allow-shared connect`.',
  {
    organization_slug: z.string().describe('Workspace (organization) slug, e.g. "ace-nm-org".'),
    email: z.string().email().describe('Email of the member or pending invitee to remove.'),
  },
  async (args) => runAtom(async () => (await client()).removeOrgMember(args))
);

// ── Invoices ─────────────────────────────────────────────────────

server.tool('connect_list_invoices',
  { organization_slug: z.string(), opportunity_id: z.string() },
  async (args) => runAtom(async () => (await client()).listInvoices(args))
);

server.tool('connect_get_invoice',
  { organization_slug: z.string(), invoice_id: z.string() },
  async (args) => runAtom(async () => (await client()).getInvoice(args))
);

server.tool('connect_get_learn_progress',
  'Read each accepted worker\'s AUTHORITATIVE Learn progression from Connect\'s WorkerLearnView (GET /a/<domain>/opportunity/<opportunity_id>/workers/learn/, htmx fragment; session-cookie authed, read-only). This is the "close the loop to the source of truth" check for Phase 6: Deliver unlocks ONLY when Learn reaches 100% of modules (Connect\'s OpportunityAccess.learn_progress == 100 / completed_learn_date set), NOT when the assessment passes. A partial walk (e.g. 4/5 modules → 80%) returns `learn_complete: false` even though the on-device assessment screen may already read "Passed", so assert `learn_complete` / `modules_completed_pct >= 100` — never the assessment status — to confirm the Deliver gate will open. Returns `{ domain, opportunity_id, workers: [{ name, modules_completed_pct, learn_complete, completed_learning_date, assessment_status }] }`. `domain` is the Connect org slug in the /a/<domain>/ path; `opportunity_id` is the opportunity UUID. Columns are resolved by header label (the table has a leading Status column the per-worker API omits), so a live template reshape fails loud rather than shifting fields.',
  { domain: z.string().describe('Connect org / project-space slug in the /a/DOMAIN/ URL path, e.g. my-pm-org.'), opportunity_id: z.string().describe('Opportunity UUID.') },
  async (args) => runAtom(async () => (await client()).getLearnProgress(args))
);

server.tool('connect_get_deliver_progress',
  'Read each accepted worker\'s AUTHORITATIVE DELIVERY progression from Connect\'s WorkerDeliverView (GET /a/<domain>/opportunity/<opportunity_id>/workers/deliver/, htmx fragment; session-cookie authed, read-only). The Deliver counterpart to connect_get_learn_progress, and the server-side read dimagi-internal/ace#1066 is about: Phase 6\'s Deliver smoke can return pass while the visit sits UNSENT in the device\'s local outbox, because the device is not authoritative about whether a delivery reached Connect. Assert `delivered >= 1` for "the visit reached Connect"; assert `approved >= 1` only as a CONDITIONAL payability check (a delivery can be submitted and then REJECTED by verification, so delivered alone does not prove payability). `approved >= 1` is NOT a criterion app-test-cases.yaml declares — no such criterion exists in that artifact (ace#1667) — and it is structurally unreachable on any opportunity whose deliver_unit duration floor exceeds a machine-speed Maestro walk, because Connect correctly rejects the sub-floor visit. See skills/app-screenshot-capture/SKILL.md Step 5 deliver-gate block for the duration-floor branch. Returns `{ domain, opportunity_id, workers: [{ name, payment_unit, delivered, approved, rejected, progress_completed, progress_total, last_active }] }` — one row per worker+payment-unit. `domain` is the Connect org slug in the /a/<domain>/ path; `opportunity_id` is the opportunity UUID. Columns are resolved by header label, so a live template reshape throws WorkerDeliverTableSchemaError rather than returning shifted fields.',
  {
    domain: z.string().describe('Connect org / project-space slug in the /a/DOMAIN/ URL path, e.g. my-pm-org.'),
    opportunity_id: z.string().describe('Opportunity UUID.'),
  },
  async (args) => runAtom(async () => (await client()).getDeliverProgress(args))
);

server.tool('connect_list_microplanning_assignees',
  'READ-ONLY. Every accepted, non-suspended worker on an opportunity with their OpportunityAccess id: returns `{organization_slug, opportunity_id, assignees: [{access_id, username, name, user_id}]}`. `access_id` is what Connect\'s token API `PATCH /export/opportunity/<int id>/work_areas/bulk_update/` takes as `opportunity_access` to assign a work area (`[{"id": <work area id>, "opportunity_access": <access_id>}]`); no token endpoint maps every worker to it (`/export/opportunity/<id>/audit_report_entries/` has it only for workers with an audit entry). Reads the `assignees-data` json_script on the session-auth page GET `/a/<org>/microplanning/<opportunity uuid>/?assignment_mode=1` over ACE\'s Connect session; never POSTs. Needs the ACE session user to be an admin of an org with admin on the opportunity and the `microplanning` flag on; a non-200, or a page without the block, raises instead of returning an empty list. Hand the result to Labs\' `microplans_followup_action` `access_ids` to let its Assign action call bulk_update. playbook/integrations/connect-api.md § Work areas.',
  {
    organization_slug: z.string().describe('Org slug in the /a/<org>/ path: the holding org, or the program-manager org (both are opportunity admins).'),
    opportunity_id: z.string().describe('Opportunity UUID (as in the Connect opportunity URL).'),
  },
  async (args) => runAtom(async () => (await client()).listMicroplanningAssignees(args))
);

server.tool('connect_set_microplanning',
  'Turn microplanning (work areas) on or off for ONE opportunity: PUT /api/opportunities/<uuid>/microplanning/ (dimagi/commcare-connect#1943). Connect\'s work-area API (bulk_create, bulk_update) 404s "Microplanning flag is not enabled for this opportunity" until it is on. Only an admin of an org that MANAGES the opportunity may call it, never the org HOLDING it: pass the program-manager org. An opportunity held by the program-manager org itself answers 404. Safe to repeat. Returns {organization_slug, opportunity_id, enabled} as Connect reports it, and throws when that is not what was asked (off, while the program still has the flag). playbook/integrations/connect-api.md § Work areas.',
  {
    organization_slug: z.string().describe('Org slug of the program-manager (managing) org, e.g. my-pm-org. Not the holding org.'),
    opportunity_id: z.string().describe('Opportunity UUID (the endpoint takes no integer id).'),
    enabled: z.boolean().describe('true turns microplanning on, false turns it off.'),
  },
  async (args) => runAtom(async () => (await client()).setMicroplanning(args))
);

// ── CommCare HQ (release pipeline) ───────────────────────────────
//
// These atoms talk to www.commcarehq.org, not connect.dimagi.com. They
// share the Playwright session because Connect's OAuth-via-CCHQ login
// flow leaves valid CCHQ cookies in the same BrowserContext.

server.tool('commcare_list_apps',
  'List CommCare HQ applications in a domain. Hits HQ\'s brief list view GET /a/<domain>/apps/api/list_apps/ (app_manager cli.py list_apps, @api_auth — the existing PlaywrightSession cookie jar authenticates, no API key needed), with a 60s per-request bound and one transient retry. Returns id and name per app (doc_type is never set). Soft-deleted apps are excluded by HQ. NOT the v0.4 REST resource /api/v0.4/application/: it dehydrates every app\'s modules, forms and builds and ignores limit/offset (DoesNothingPaginatorCompat), so on connect-ace-prod it reached 28 MB / 90s and timed out (ace#3131); the brief view returns the same ids and names in ~48 KB. Used by `/ace:sweep hq` to enumerate the universe of apps in the ACE-owned domain.',
  { server: HQ_SERVER_FIELD, domain: z.string() },
  async (args) => runAtom(async () => (await commcareClient(args.server)).listApps(args))
);

server.tool('commcare_delete_app',
  'Soft-delete a CommCare HQ application. POST /a/<domain>/apps/delete_app/<app_id>/ via the web view (no REST equivalent — the view soft-deletes by mutating doc_type to `<original>-Deleted` and creates a DeleteApplicationRecord for restore). Restore is possible via HQ admin UI\'s "deleted applications" list. Routes through the existing PlaywrightSession (session cookies + CSRF from cookie jar; API key auth is insufficient because this is a CSRF-protected Django web view). Used by `/ace:sweep hq` to clean up orphan apps in the ACE-owned domain. GUARDED: refuses any `domain` other than ACE_HQ_DOMAIN unless `allow_foreign_domain` is passed with that exact domain name.',
  {
    server: HQ_SERVER_FIELD,
    domain: z.string(),
    app_id: z.string(),
    allow_foreign_domain: z.string().optional().describe('Escape hatch for deleting outside ACE_HQ_DOMAIN. Must equal `domain` EXACTLY — a bare `true` is not accepted, so the override has to name what it is overriding. Bounds accidental blast radius (a stale or typo\'d domain, a sweep bug); it is a rail, not an approval gate.'),
  },
  async ({ allow_foreign_domain, ...args }) => runAtom(async () => {
    // Rail (audit F5): the atom will delete in ANY domain it is given.
    assertAceOwnedHqDomain(args.domain, allow_foreign_domain);
    return (await commcareClient(args.server)).deleteApp(args);
  })
);

server.tool('commcare_create_domain',
  'Create a new CommCare HQ project space (domain). POST /register/domain/ via the DomainRegistrationForm CSRF-protected web view (no REST equivalent — corehq/apps/registration/views.py:RegisterDomainView). For an existing (non-new) user — which ACE\'s ace@dimagi-ai.com always is — success is a 302 to /a/<slug>/dashboard/; the returned `domain` is the slug HQ derived from `hr_name`. `hr_name` is capped at 25 chars (HQ\'s DomainRegistrationForm.max_name_length); pass an already-slug-shaped value (lowercase, hyphens) for predictable slug derivation. Daily-creation rate-limit and `RESTRICT_DOMAIN_CREATION` errors are surfaced explicitly. The new space is on HQ\'s Free plan (REST API closed); a Dimagi HQ superuser sets it to "Test or Demo Project" (Enterprise, not invoiced) — read the result back with `commcare_get_subscription` (playbook/integrations/commcare-api.md § New project spaces).',
  {
    server: HQ_SERVER_FIELD,
    hr_name: z.string().max(25).describe('Human-readable project name; HQ derives the URL slug from this. Max 25 chars. Pass a slug-shaped value (lowercase + hyphens) for predictable results.'),
    org: z.string().optional().describe('Optional organization id (hidden form field; usually empty).'),
  },
  async (args) => runAtom(async () => (await commcareClient(args.server)).createDomain(args))
);

server.tool('commcare_get_subscription',
  'Read a CommCare HQ project space\'s current subscription: `edition` (Free / Standard / Pro / Advanced / Enterprise …), plan `name`, `do_not_invoice`, dates, and `is_paid_edition`. GETs /a/<domain>/settings/project/subscription/ (DomainSubscriptionView, session auth) and parses its `plan` page data, so it answers on a Free-plan space whose REST API is closed. A space `commcare_create_domain` makes starts on Free (no REST API). Setting a new ACE space to "Test or Demo Project" (Enterprise, not invoiced) is a superuser-only HQ action ace@ cannot perform; the read-back after it is this atom (see playbook/integrations/commcare-api.md § New project spaces).',
  {
    server: HQ_SERVER_FIELD,
    domain: z.string().describe('Project space slug ace@ is an admin of.'),
  },
  async (args) => runAtom(async () => (await commcareClient(args.server)).getSubscription(args))
);

server.tool('commcare_create_api_key',
  'Mint a CommCare HQ API key RESTRICTED TO ONE project space, owned by ACE\'s HQ user. POSTs the `/account/api_keys/` CRUD form (ApiKeyView — HQ has no REST endpoint for keys) with action=create. HQ enforces the restriction at auth: the key gets 401 on any other project space. HQ shows the plaintext ONLY in the create response, so this atom stores it owner-only under ~/.ace/hq-api-keys/<name>.key and returns a REFERENCE, `hq-key:<name>`, plus the last 4 characters — never the key. Pass the reference as `api_key` to connect_create_opportunity (and connect_preflight_learn_app_user); it is resolved server-side. Use it for a partner-scoped opportunity so the opportunity does not hold ACE\'s all-spaces key (clone-to-new-workspace). A key with the same name that already exists cannot be re-read: the call fails unless `replace_existing: true`, which deletes and re-mints it (rotation — only safe when nothing uses the old key yet). `domain` must be a project space ace@ belongs to.',
  {
    server: HQ_SERVER_FIELD,
    domain: z.string().describe('Project space the key is restricted to.'),
    name: z
      .string()
      .regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/)
      .describe('Key name, unique per HQ user; also the local store name. e.g. "ace-clone-connect-ace-spark".'),
    ip_allowlist: z.array(z.string()).optional().describe('Optional IPv4 allowlist.'),
    replace_existing: z
      .boolean()
      .optional()
      .describe('Delete and re-mint a same-named key (HQ never re-shows a key). Only when nothing uses it yet.'),
  },
  async (args) =>
    runAtom(async () => {
      const created = await (await commcareClient(args.server)).createApiKey(args);
      const ref = saveHqKey(args.name, created.key);
      return {
        key_ref: ref,
        key_last4: created.key.slice(-4),
        id: created.id,
        name: created.name,
        domain: created.domain,
        rotated: created.rotated,
      };
    }),
);

server.tool('commcare_get_lookup_table',
  'Fetch a CommCare HQ lookup table by tag (name). GET /a/<domain>/api/v0.5/lookup_table/ via Tastypie (session auth OK). Lists all tables in the domain (every page) and returns the one whose `tag` matches; returns `{table: null}` if not found. Use this to verify a lookup table exists before appending rows (see also commcare_lookup_table_append_rows).',
  {
    server: HQ_SERVER_FIELD,
    domain: z.string(),
    tag: z.string().describe('Lookup table name as the team uses it (e.g. "interview_schedule").'),
  },
  async (args) => runAtom(async () => (await commcareClient(args.server)).getLookupTable(args))
);

server.tool('commcare_create_lookup_table',
  'Create a new CommCare HQ lookup table. POST /a/<domain>/api/v0.5/lookup_table/ via Tastypie. Body: {tag, is_global, fields: [{field_name, properties}], item_attributes}. Returns the new table\'s UUID hex id. Rejects with 400 if a table with the same tag already exists in the domain.',
  {
    server: HQ_SERVER_FIELD,
    domain: z.string(),
    tag: z.string().describe('Name for the new table (e.g. "interview_schedule").'),
    fields: z.array(z.object({
      field_name: z.string(),
      properties: z.array(z.string()).optional().describe('Sub-properties for this column. Empty/omitted for plain string columns.'),
    })),
    is_global: z.boolean().optional().describe('If true, table is shared across the domain (default false).'),
    item_attributes: z.array(z.string()).optional(),
  },
  async (args) => runAtom(async () => (await commcareClient(args.server)).createLookupTable(args))
);

// commcare_list_conditional_alerts — DEFERRED (atom code in place but
// AJAX endpoint doesn't behave as source suggests on live HQ as of
// 2026-05-22. corehq/messaging/scheduling/views.py:653 documents
// `?action=list_conditional_alerts` returning JSON, but live calls
// return the HTML page regardless of action/Accept/X-Requested-With.
// Possible causes: deployed HQ predates the handler; middleware
// strips the param; or JS uses a different endpoint that the source
// doesn't expose. Atom code is preserved in commcare.ts for future
// debugging; not registered to avoid shipping a broken atom.

server.tool('commcare_list_user_fields',
  'Read the current custom-user-data field definition for a CommCare HQ domain. GET /a/<domain>/users/user_data/ and parse the <div data-name="custom_fields"> initial_page_data div (HQ\'s standard Django→JS bootstrap). Returns the list of fields (slug, label, is_required, choices, regex) + the list of profiles. Requires can_edit_commcare_users permission; 302s to settings/users/ surface as a typed error.',
  { server: HQ_SERVER_FIELD, domain: z.string() },
  async (args) => runAtom(async () => (await commcareClient(args.server)).listUserFields(args))
);

server.tool('commcare_set_user_fields',
  'Write the full custom-user-data field definition for a domain (DESTRUCTIVE — replaces existing). POST CustomDataFieldsForm to /a/<domain>/users/user_data/ with `data_fields` JSON-encoded. Direct form POST bypasses the React/Knockout UI (verified against apps/custom_data_fields/edit_model.py:491). Callers SHOULD list_user_fields first, merge their additions, then call this. The atom doesn\'t do the merge — destructive semantics keep the contract clean.',
  {
    server: HQ_SERVER_FIELD,
    domain: z.string(),
    fields: z.array(z.object({
      slug: z.string(),
      label: z.string().optional(),
      is_required: z.boolean().optional(),
      choices: z.array(z.string()).optional(),
      regex: z.string().optional(),
      regex_msg: z.string().optional(),
      required_for: z.array(z.string()).optional(),
      upstream_id: z.string().nullable().optional(),
    })),
    profiles: z.array(z.record(z.string(), z.any())).optional().describe('Profile definitions to preserve. Default: []. Get current via list_user_fields.'),
    purge_existing: z.boolean().optional().describe('If true, purge user_data on existing users for removed fields. Default false.'),
  },
  async (args) => runAtom(async () => (await commcareClient(args.server)).setUserFields(args))
);

server.tool('commcare_list_ucr_expressions',
  'List named UCR expressions / filters on a CommCare HQ domain. POST /a/<domain>/data/ucr_expressions/ with action=paginate via CRUDPaginatedView. Returns id, name, expression_type ("named_expression" | "named_filter"), description, parsed definition JSON. Auth: session (BaseProjectDataView).',
  { server: HQ_SERVER_FIELD, domain: z.string(), limit: z.number().int().positive().optional() },
  async (args) => runAtom(async () => (await commcareClient(args.server)).listUcrExpressions(args))
);

server.tool('commcare_create_ucr_expression',
  'Create a named UCR expression or filter on a domain. POST the UCRExpressionForm to /a/<domain>/data/ucr_expressions/ via action=create. Required fields: name, expression_type ("named_expression" | "named_filter"), definition (JSON spec). The Connect Interviews bootstrap creates 4: "Register User OCS" + "Trigger OCS Bot" (named_filter), "Session Completion API" + "24 hr Expiry API" (named_expression). Duplicate name in domain raises IntegrityError surfaced as explicit error.',
  {
    server: HQ_SERVER_FIELD,
    domain: z.string(),
    name: z.string(),
    expression_type: z.enum(['named_expression', 'named_filter']),
    definition: z.record(z.string(), z.any()).describe('The UCR spec JSON object (e.g. {"type": "boolean_expression", ...}).'),
    description: z.string().optional(),
  },
  async (args) => runAtom(async () => (await commcareClient(args.server)).createUcrExpression(args))
);

server.tool('commcare_linked_app_copy',
  'Pull a linked copy of an app from an upstream domain into a downstream domain. POSTs CopyApplicationForm to /a/<upstream_domain>/apps/copy_app/ (view: copy_app in corehq.apps.app_manager.views.apps). Closes the long-standing Connect Interviews atom gap — reverse-engineered from CommCare HQ source since app-copying is NOT handled by the generic linked_domain content-sync RMI (MODEL_APP is deliberately absent from that dispatch table). Returns the new app\'s id and name, read from HQ\'s success redirect (/a/<downstream>/apps/view/<new id>/) — which works on a project space whose plan has no REST API access (every space clone-to-new-workspace creates; ace#2551) — and only falls back to a re-list-by-name when the redirect is not a copy into the downstream domain (a failed LINKED copy 302s to the SOURCE app\'s settings). linked defaults to true (a live linked app eligible for future pulls, not a disconnected one-off copy) — this is what the Connect Interviews per-cohort flow always wants. SECOND, UNRELATED USE — pass the SAME domain for upstream and downstream with linked:false and this becomes HQ\'s plain "Copy Application": the supported, NON-DESTRUCTIVE way to mint a fresh cc_app_id for a new opportunity. The linked-domain pair + Pro Edition (LITE_RELEASE_MANAGEMENT) requirement binds only the linked:true path. Prefer it over commcare_delete_app -> refresh_deployment -> upload_app_to_hq: it destroys nothing (the prior opportunity keeps working apps, and any per-opp OCS TaskType survives), and because it is a document copy it PRESERVES appearance="acquire" and per-module display_style — the two settings a Nova re-upload wipes (ace#1643) — so the app-hq-settings re-apply step becomes unnecessary. TWO TRAPS on the re-list FALLBACK: (1) `name` MUST be unique in the target domain, because the fallback matches on name; (2) the fallback re-lists via commcare_list_apps (fast since ace#3131, but it is still a second request) — A TIMEOUT OR LIST ERROR DOES NOT MEAN THE POST FAILED, so re-list before retrying or you create a duplicate and break name-based recovery. Live-validated 2026-09-01 on connect-ace-prod (same-domain, linked:false, one Learn + one Deliver app, both then built and released).',
  {
    server: HQ_SERVER_FIELD,
    upstream_domain: z.string().describe('Domain the source app currently lives in (the linked-domain upstream/master).'),
    upstream_app_id: z.string().describe('The source app\'s id, to be copied (from commcare_list_apps on the upstream domain).'),
    downstream_domain: z.string().describe('Domain to copy the app into (the linked-domain downstream).'),
    name: z.string().describe('Name for the new copy — should include the cohort id per the Connect Interviews naming convention.'),
    linked: z.boolean().optional().describe('Whether the copy stays connected to upstream as a live linked app eligible for future pulls, vs. a disconnected one-off copy. Default true.'),
    build_id: z.string().optional().describe('Specific build/version of the source app to copy. Omit for the latest saved version.'),
  },
  async (args) => runAtom(async () => (await commcareClient(args.server)).createLinkedAppCopy(args))
);

server.tool('commcare_list_inbound_apis',
  'List Inbound API configurations on a CommCare HQ domain. POST /a/<domain>/motech/inbound/ with action=paginate. Returns each API\'s id, name, description, api_url, edit_url. Pro Edition / DATA_FORWARDING required.',
  { server: HQ_SERVER_FIELD, domain: z.string(), limit: z.number().int().positive().optional() },
  async (args) => runAtom(async () => (await commcareClient(args.server)).listInboundApis(args))
);

server.tool('commcare_create_inbound_api',
  'Create an Inbound API configuration. POST the ConfigurableAPICreateForm to /a/<domain>/motech/inbound/ via CRUDPaginatedViewMixin\'s action=create. Requires filter_expression_id (UCR FK) and optionally transform_expression_id — these UCR expressions must exist on the domain first (typically pushed via linked_domain in the Connect Interviews flow). Returns new id and name. The Connect Interviews "Session Completion API" + "24 hr Expiry API" are created via this atom in the per-domain bootstrap.',
  {
    server: HQ_SERVER_FIELD,
    domain: z.string(),
    name: z.string(),
    description: z.string().optional(),
    filter_expression_id: z.number().int().positive(),
    transform_expression_id: z.number().int().positive().optional(),
    backend: z.enum(['json', 'form_data']).optional(),
  },
  async (args) => runAtom(async () => (await commcareClient(args.server)).createInboundApi(args))
);

server.tool('commcare_create_repeater',
  'Create a Data-Forwarding Repeater on a CommCare HQ domain. POST the GenericRepeaterForm (or BaseExpressionRepeaterForm for *ExpressionRepeater types) to /a/<domain>/motech/forwarding/new/<repeater_type>/. Plain FormRepeater forwards every submission; FormExpressionRepeater applies a UCR filter (configured_filter) and emits a UCR-derived payload (configured_expression) — the Connect Interviews "OCS User Registration" and "Trigger Bot" repeaters use this variant. Pro Edition required (DATA_FORWARDING privilege).',
  {
    server: HQ_SERVER_FIELD,
    domain: z.string(),
    repeater_type: z.enum(['FormRepeater', 'CaseRepeater', 'FormExpressionRepeater', 'CaseExpressionRepeater', 'ConnectFormRepeater']),
    connection_settings_id: z.number().int().positive().describe('FK to a Connection (from commcare_list_connections).'),
    name: z.string().optional(),
    request_method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']).optional(),
    format: z.string().optional().describe('Payload format slug (e.g. "form_json", "form_xml").'),
    configured_filter: z.record(z.string(), z.any()).optional().describe('UCR filter spec as a JSON object. Required for *ExpressionRepeater types.'),
    configured_expression: z.record(z.string(), z.any()).optional().describe('UCR payload-expression spec as a JSON object. Required for POST/PUT *ExpressionRepeater.'),
    url_template: z.string().optional(),
  },
  async (args) => runAtom(async () => (await commcareClient(args.server)).createRepeater(args))
);

server.tool('commcare_list_connections',
  'List Connection settings (motech outbound connections) on a CommCare HQ domain. POST /a/<domain>/motech/conn/ with action=paginate via the CRUDPaginatedView. Returns each connection\'s id, name, url, notify_addresses, used_by. Gated by privileges.DATA_FORWARDING (Pro Edition) — 404s without it. Used by verifier to confirm "Connect Interviews" and "OCS Interviews Bot" connections exist.',
  { server: HQ_SERVER_FIELD, domain: z.string(), limit: z.number().int().positive().optional() },
  async (args) => runAtom(async () => (await commcareClient(args.server)).listConnections(args))
);

server.tool('commcare_create_connection',
  'Create a Connection (motech outbound connection settings). POST the ConnectionSettingsForm to /a/<domain>/motech/conn/add/ (form-encoded, CSRF-protected). Success redirects to the list view — atom re-lists by name to recover the new id. Auth types per corehq/motech/auth.py: none, basic, digest, bearer, oauth1, oauth2_pwd, oauth2_client, api_key. Pro Edition required (DATA_FORWARDING privilege).',
  {
    server: HQ_SERVER_FIELD,
    domain: z.string(),
    name: z.string(),
    url: z.string().describe('Base URL of the target system (e.g. "https://connect.dimagi.com/").'),
    auth_type: z.enum(['none','basic','digest','bearer','oauth1','oauth2_pwd','oauth2_client','api_key']).optional(),
    username: z.string().optional(),
    plaintext_password: z.string().optional(),
    client_id: z.string().optional(),
    plaintext_client_secret: z.string().optional(),
    token_url: z.string().optional(),
    notify_addresses_str: z.string().optional().describe('Comma-separated emails for failure notifications.'),
    skip_cert_verify: z.boolean().optional(),
    plaintext_custom_headers: z.string().optional().describe('JSON string of custom headers (e.g. \'{"Authorization": "Token xyz"}\').'),
  },
  async (args) => runAtom(async () => (await commcareClient(args.server)).createConnection(args))
);

server.tool('commcare_get_case',
  'Fetch a single CommCare HQ case by case_id. GET /a/<domain>/api/v0.5/case/<id>/?format=json via Tastypie (API-key auth — CaseResource sets RequirePermissionAuthentication(edit_data) without allow_session_auth). Returns the case\'s dynamic property bag (commcare-user case has session_completion / last_bot_interaction_date / interaction_validation written by OCS-to-HQ custom action). 404 surfaces as an explicit error.',
  { server: HQ_SERVER_FIELD, domain: z.string(), case_id: z.string() },
  async (args) => runAtom(async () => (await commcareClient(args.server)).getCase(args))
);

server.tool('commcare_find_cases_by_external_id',
  'Look CommCare HQ cases up by external_id. GET /a/<domain>/api/case/v2/ext/<external_id>/ once per id (Case API v2; API-key auth). This read is backed by the case database, so unlike the v2 list or bulk-fetch reads (Elasticsearch) it does not lag a write. Returns {found: [{external_id, case_id, case_type, case_name, owner_id, closed}], missing: [external_id]}. Pass seed_plan_path (a local copy of 3-commcare/test-seed-plan.md) to check every case the plan creates. That is the Phase 6 pre-boot seed check (ace#3386).',
  {
    server: HQ_SERVER_FIELD,
    domain: z.string().describe('HQ project space'),
    external_ids: z.array(z.string()).optional().describe('External ids to look up. Give this or seed_plan_path.'),
    seed_plan_path: z.string().optional().describe('Absolute local path of a test-seed-plan.md (e.g. written by drive_read_file writeToPath); every creation row\'s external_id is checked.'),
    api_key: z.string().optional().describe('An hq-key:<name> reference from commcare_create_api_key (owned by ACE\'s HQ user). Omit to use ACE\'s configured key.'),
  },
  async (args) => runAtom(async () => {
    if (!!args.external_ids === !!args.seed_plan_path) {
      throw new Error('commcare_find_cases_by_external_id: pass exactly one of external_ids or seed_plan_path.');
    }
    const ids = args.seed_plan_path
      ? parseTestSeedPlan(fs.readFileSync(args.seed_plan_path, 'utf8')).cases.map((c) => c.external_id)
      : args.external_ids!;
    return (await commcareClient(args.server)).findCasesByExternalId({ domain: args.domain, external_ids: ids, api_key: args.api_key });
  })
);

server.tool('commcare_seed_cases',
  'Create test cases in a CommCare HQ project space over the Case API v2, IDEMPOTENT by external_id: each case is first looked up (GET /a/<domain>/api/case/v2/ext/<external_id>/) and one already in HQ is left alone and reported `existing`. The rest go as POST /a/<domain>/api/case/v2/ with a JSON list of {create: true, case_type, case_name, owner_id, external_id, properties, indices}, at most 100 per request. Parents go first (households before the participants indexed to them), so a child\'s `parent` index carries the parent\'s real case_id. A child whose parent is neither in HQ nor created here is `blocked` and never sent. owner_id may be a location id. Property values are strings. Give seed_plan_path (a local copy of 3-commcare/test-seed-plan.md; its CSV creation blocks are read and its update-only blocks are listed as not applied) or an explicit cases list. dry_run plans without writing. Backs the Phase 6 seed step (ace#3386).',
  {
    server: HQ_SERVER_FIELD,
    domain: z.string().describe('HQ project space the cases are created in.'),
    seed_plan_path: z.string().optional().describe('Absolute local path of a test-seed-plan.md. Give this or cases.'),
    cases: z.array(z.object({
      external_id: z.string(),
      case_type: z.string(),
      case_name: z.string(),
      owner_id: z.string().describe('Owner: a location id (place) or a user / case-sharing group id.'),
      properties: z.record(z.string(), z.string()).optional().describe('Case properties; values must be strings.'),
      parent_external_id: z.string().optional().describe('external_id of the parent case (in this list or already in HQ).'),
      relationship: z.enum(['child', 'extension']).optional().describe('Index relationship; defaults to child.'),
    })).optional().describe('Cases to create. Give this or seed_plan_path.'),
    api_key: z.string().optional().describe('An hq-key:<name> reference from commcare_create_api_key (owned by ACE\'s HQ user). Omit to use ACE\'s configured key.'),
    dry_run: z.boolean().optional().describe('Look up and plan the waves; create nothing.'),
  },
  async (args) => runAtom(async () => (await commcareClient(args.server)).seedCases(args))
);

server.tool('connect_import_payments',
  'Record payments made to Connect Workers on an opportunity, through Connect\'s worker-payments import: a CSV (username, payment amount, payment date (yyyy-mm-dd), payment method, payment operator) POSTed as multipart to /a/<org>/opportunity/<opp>/payment_import/ (HTML view, no REST equivalent; @opp_standard_access_required). Connect writes NOTHING unless every row is payable (commcare_connect/opportunity/visit_import.py bulk_update_payments), then sends each paid worker a payment notification and the payment shows on their opportunity, where the worker confirms or disputes it. REAL money records: amounts are in the opportunity\'s currency. Pass the HOLDING org (the one paying its workers). `username` is the worker\'s Connect/PersonalID username (labs messaging_playbook_dry_run lists them). Returns {task_id, rows, status: done|errors|pending, errors}: `done` = Connect\'s status view answered HX-Refresh (finished, no row errors); `errors` = the rows it refused, nothing written; `pending` = still running after ~60 s.',
  {
    organization_slug: z.string().describe('Holding org slug (the org that pays the workers).'),
    opportunity_id: z.string().describe('Opportunity UUID.'),
    payments: z.array(z.object({
      username: z.string().min(1).describe('Connect (PersonalID) username of the worker.'),
      amount: z.number().nonnegative().describe('Amount in the opportunity\'s currency.'),
      payment_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('YYYY-MM-DD; Connect defaults to today.'),
      payment_method: z.string().optional().describe('e.g. "mobile money".'),
      payment_operator: z.string().optional().describe('e.g. the mobile-money operator.'),
    })).min(1).describe('One row per payment; all-or-nothing on Connect\'s side.'),
  },
  async (args) => runAtom(async () => (await client()).importPayments(args))
);

server.tool('commcare_close_cases',
  'Close CommCare HQ cases by case_id over the Case API v2: POST /a/<domain>/api/case/v2/ with a JSON list of {create: false, case_id, close: true}, at most 100 per request (API-key auth, same as commcare_seed_cases). HQ refuses the whole request when any id is not a case in the domain, so nothing is half-closed; closing a closed case is a no-op. Returns {closed: [case_id], form_ids}. A closed case leaves every Formplayer case list on its next sync. Use: resetting a demo worker whose HQ mobile user keeps its cases across opportunities in the same space (Connect links ONE HQ user per (worker, domain) — commcare_connect/users/helpers.py create_hq_user_and_link — so a fresh opportunity on a copied Deliver app still lists the old cases). GUARDED like commcare_delete_app: refuses any domain other than ACE_HQ_DOMAIN unless allow_foreign_domain names that exact domain.',
  {
    server: HQ_SERVER_FIELD,
    domain: z.string().describe('HQ project space the cases live in.'),
    case_ids: z.array(z.string()).min(1).describe('Case ids to close (e.g. the `select` values of a connect_web case-list screen).'),
    api_key: z.string().optional().describe('An hq-key:<name> reference from commcare_create_api_key (owned by ACE\'s HQ user). Omit to use ACE\'s configured key.'),
    allow_foreign_domain: z.string().optional().describe('Escape hatch for closing cases outside ACE_HQ_DOMAIN. Must equal `domain` EXACTLY, as on commcare_delete_app.'),
  },
  async ({ allow_foreign_domain, ...args }) => runAtom(async () => {
    assertAceOwnedHqDomain(args.domain, allow_foreign_domain, process.env, 'close cases');
    return (await commcareClient(args.server)).closeCases(args);
  })
);

server.tool('commcare_list_users',
  'List mobile workers (CommCareUser) in a CommCare HQ domain. GET /a/<domain>/api/v0.5/user/ via Tastypie (API key auth). Supports standard Tastypie pagination (limit/offset) and group filter. Returns each user\'s id, username, basic profile, and the full user_data dict (including custom fields like cohort_id). Used by verifier to confirm cohort_id is set on the right FLWs.',
  {
    server: HQ_SERVER_FIELD,
    domain: z.string(),
    limit: z.number().int().positive().optional(),
    offset: z.number().int().nonnegative().optional(),
    group: z.string().optional(),
  },
  async (args) => runAtom(async () => (await commcareClient(args.server)).listUsers(args))
);

server.tool('commcare_invite_web_user',
  'Invite a WEB user (a Dimagi teammate / reviewer, not a mobile worker) to a CommCare HQ domain, or bring an existing member up to the right role. POSTs the live InviteWebUserView form at /a/<domain>/settings/users/web/invite/ and proves the result by read-back. IDEMPOTENT: an email that is already a member or already invited returns already-member / invite-pending rather than erroring. IMPORTANT — role, not membership: the default role is "App Editor" because HQ stock "Read Only" lacks view_apps, so a Read Only member gets a bare 403 on every app link ACE shares while the releases page still renders (looks like it mostly works). An existing member on a DIFFERENT role is reconciled through the edit page, re-posting the whole live form so per-project custom-data fields are not dropped. Role labels are resolved against the live select and an unknown label fails loud with the available list. Backs skills/share-run-access.',
  {
    server: HQ_SERVER_FIELD,
    domain: z.string().describe('HQ project space, e.g. connect-ace-prod'),
    email: z.string().describe('Email address of the person to invite.'),
    role: z.string().optional().describe('Role LABEL as HQ renders it. Defaults to "App Editor" — do not set "Read Only" for reviewers who need app links (ace#905).'),
  },
  async (args) => runAtom(async () => (await commcareClient(args.server)).inviteWebUser(args))
);

server.tool('commcare_get_user',
  'Fetch a single CommCare HQ mobile worker by id. GET /a/<domain>/api/v0.5/user/<user_id>/. Returns the full record including user_data.',
  { server: HQ_SERVER_FIELD, domain: z.string(), user_id: z.string() },
  async (args) => runAtom(async () => (await commcareClient(args.server)).getUser(args))
);

server.tool('commcare_update_user_field',
  'Set a single custom-user-data field on a mobile worker. Implemented as GET → mutate user_data → PUT (v0_5 CommCareUserResource exposes PUT but not PATCH, so we PUT the merged user_data). Pass value=null to clear the field. Used by per-FLW cohort_id assignment after Learn completion.',
  {
    server: HQ_SERVER_FIELD,
    domain: z.string(),
    user_id: z.string(),
    field_slug: z.string().describe('User-data field slug (e.g. "cohort_id").'),
    value: z.union([z.string(), z.null()]).describe('New value, or null to clear.'),
  },
  async (args) => runAtom(async () => (await commcareClient(args.server)).updateUserField(args))
);

server.tool('commcare_list_location_types',
  'List the project space\'s Organization Levels (LocationType) — code, name, parent, and the two case-sharing flags (shares_cases = "owns cases", view_descendants = "view child data"). GET /a/<domain>/api/v0.5/location_type/ via Tastypie (API-key auth; read-only — HQ offers no write API for levels). Needs the space\'s LOCATIONS + API_ACCESS privileges and the key owner\'s Edit Locations + Access APIs permissions; a bare 401/403 can mean any of the four. Use before commcare_set_location_types and to verify it.',
  { server: HQ_SERVER_FIELD, domain: z.string().describe('HQ project space') },
  async (args) => runAtom(async () => (await commcareClient(args.server)).listLocationTypes(args))
);

server.tool('commcare_set_location_types',
  'Create or amend Organization Levels (the part of location-based case sharing Nova and HQ\'s REST API cannot write) by posting the Organization Levels page form. HQ\'s POST is a FULL REPLACE — a level missing from the payload is deleted — so this reads the levels the page already renders, adds/amends only the ones you name (identity = `code`), round-trips every other level untouched, posts, then PROVES the result with a fresh REST read and returns any `problems`. Map from Nova\'s per-level caseFlow: ownsCases → owns_cases; descendantCases all|down-to → view_descendants (+ view_descendants_down_to_code). Needs domain-admin on the space and its LOCATIONS privilege. Use dry_run first on any shared space. Not yet live-validated (2026-10-14): the read-back is the safety net.',
  {
    server: HQ_SERVER_FIELD,
    domain: z.string().describe('HQ project space'),
    levels: z.array(z.object({
      code: z.string().describe('Level code (slug). Identity — also what Nova pushes places under as location_type_code.'),
      name: z.string(),
      parent_code: z.union([z.string(), z.null()]).describe('Code of the level above, or null for a top level.'),
      owns_cases: z.boolean().describe('HQ shares_cases ("Owns cases"): places of this level get a case-sharing group.'),
      view_descendants: z.boolean().describe('HQ view_descendants ("view child data"): a worker at this level also gets cases owned by places below it.'),
      view_descendants_down_to_code: z.union([z.string(), z.null()]).optional().describe('Bound for view_descendants: code of a strict descendant level. Omit for unbounded.'),
      has_users: z.boolean().optional().describe('HQ "Has users". Defaults to true.'),
    })).min(1).describe('Levels to add or amend, identified by code. Levels already on the space and not named here are left untouched.'),
    dry_run: z.boolean().optional().describe('Read the page and return what would be created/amended/preserved without posting.'),
  },
  async (args) => runAtom(async () => (await commcareClient(args.server)).setLocationTypes(args))
);

server.tool('commcare_list_locations',
  'List active places on a project space. GET /a/<domain>/api/v0.6/location/ via Tastypie (API-key auth; archived places are not returned). Optional filters location_type_code and parent_location_id. Use to confirm Nova\'s upload_app_to_hq pushed the places, and to get the location_id values commcare_assign_user_locations needs.',
  {
    server: HQ_SERVER_FIELD,
    domain: z.string().describe('HQ project space'),
    location_type_code: z.string().optional(),
    parent_location_id: z.string().optional(),
  },
  async (args) => runAtom(async () => (await commcareClient(args.server)).listLocations(args))
);

server.tool('commcare_assign_user_locations',
  'Assign a mobile worker to places — what makes HQ hand the worker commcare_primary_case_sharing_id and deliver the cases those places own. PUT /a/<domain>/api/v0.5/user/<id>/ with primary_location + locations together (HQ rejects one without the other; the primary is added to the list if missing), then re-reads the user and throws if HQ disagrees. Nova\'s provision_workers already does this for the accounts IT creates; use this for workers it did not create (e.g. Connect-provisioned FLWs). commcare_update_user_field does not touch assignments, so the two compose.',
  {
    server: HQ_SERVER_FIELD,
    domain: z.string(),
    user_id: z.string().describe('CommCare user id (the `id` from commcare_list_users).'),
    primary_location_id: z.string().describe('HQ location_id of the primary place.'),
    location_ids: z.array(z.string()).optional().describe('All assigned places; the primary is included automatically.'),
  },
  async (args) => runAtom(async () => (await commcareClient(args.server)).assignUserLocations(args))
);

server.tool('commcare_get_lookup_table_rows',
  'Get rows of a CommCare HQ lookup table. GET /a/<domain>/api/v0.5/lookup_table_item/ via Tastypie (API key auth). Tastypie returns rows for the whole domain in pages of 20 (no table filter); this atom reads every page and client-side filters by data_type_id resolved from the supplied tag or UUID (ace#2853: reading page one only made new tables look empty). Returns each row\'s fields as a flat map (column → first field_value).',
  {
    server: HQ_SERVER_FIELD,
    domain: z.string(),
    table_id_or_tag: z.string().describe('Either a 32-hex table UUID or the human-readable tag (e.g. "interview_schedule").'),
  },
  async (args) => runAtom(async () => (await commcareClient(args.server)).getLookupTableRows(args))
);

server.tool('commcare_lookup_table_append_rows',
  'Append rows to a CommCare HQ lookup table. POST /a/<domain>/api/lookup_table_item/v2/ once per row (no list POST; v2 returns the created row so its id is known — v0.5 answers 201 with no id). Each row is a flat field_name→string-value map, wrapped into HQ\'s field_list shape. Fails loud: a 2xx with no id, or a returned id missing from the table on read-back, throws (naming rows already written) — so on success row_ids.length equals rows.length. Used by the cohort-create skill to populate interview_schedule rows for a new cohort.',
  {
    server: HQ_SERVER_FIELD,
    domain: z.string(),
    table_id_or_tag: z.string(),
    rows: z.array(z.record(z.string(), z.string())).describe('List of flat row maps: each {field_name: value}.'),
    item_attributes: z.record(z.string(), z.string()).optional(),
  },
  async (args) => runAtom(async () => (await commcareClient(args.server)).appendLookupTableRows(args))
);

server.tool('commcare_link_domains',
  'Set up a linked-project-spaces relationship: upstream (master) → downstream. Required before linked-app push / linked content sync. POST /a/<upstream>/linked_domain/service/ via the jQuery-RMI protocol (corehq/util/jqueryrmi.py + corehq/apps/linked_domain/views.py:DomainLinkRMIView.create_domain_link). Caller must have access in both domains. Pro Edition is required for the LITE_RELEASE_MANAGEMENT privilege that backs linked spaces — without it, the call may succeed structurally but content-push operations downstream will fail.',
  {
    server: HQ_SERVER_FIELD,
    upstream_domain: z.string().describe('Master domain slug (must have access).'),
    downstream_domain: z.string().describe('Downstream domain slug to attach (must also have access).'),
  },
  async (args) => runAtom(async () => (await commcareClient(args.server)).linkDomains(args))
);

server.tool('commcare_make_build',
  {
    server: HQ_SERVER_FIELD,
    domain: z.string(),
    app_id: z.string(),
    comment: z.string().optional(),
  },
  async (args) => runAtom(async () => (await commcareClient(args.server)).makeBuild(args))
);

server.tool('commcare_release_build',
  {
    server: HQ_SERVER_FIELD,
    domain: z.string(),
    app_id: z.string(),
    build_id: z.string(),
  },
  async (args) => runAtom(async () => (await commcareClient(args.server)).releaseBuild(args))
);

server.tool('commcare_download_ccz',
  {
    server: HQ_SERVER_FIELD,
    domain: z.string(),
    app_id: z.string(),
    build_id: z.string().optional(),
    include_multimedia: z.boolean().optional().describe('If true, request the full CCZ with multimedia binaries inlined under commcare/multimedia/...; default false returns the lite manifest-only response.'),
    write_to_path: z.string().optional().describe('If set, write the CCZ bytes to this local path and return `ccz_written_to` INSTEAD of `ccz_base64` — keeps the (multi-MB) base64 blob out of the model context. The `connect_markers` + `projected_connect_state` projection is still returned. Mirrors `commcare_validate_ccz`\'s `ccz_path` so the download → install-sim chain (`app-release-qa`) never round-trips base64: `download_ccz(write_to_path=X)` then `validate_ccz(ccz_path=X)`. The 25 MB base64 cap does not apply when set.'),
  },
  async (args) => runAtom(async () => (await commcareClient(args.server)).downloadCcz(args))
);

// commcare_validate_ccz — runtime-install simulation against a released CCZ.
//
// Wraps `dimagi/commcare-core`'s `commcare-cli.jar validate` subcommand. The
// CLI runs the SAME `ResourceTable.initializeResources` install path the
// Android device runs, including the `XForm*` / `Suite*` / `Profile*Installer`
// chain whose `InvalidResourceException` maps to CommCare's device-side
// "A part of your application is invalid" error. Catches the class of
// runtime install rejections that Nova `validate_app`, CCHQ `make_build` /
// release, and `commcare_download_ccz`'s `projected_connect_state`
// projection all miss (they're static; this is install-time).
//
// Phase 3 wires this in via `app-release-qa` Step 4 — halt loud on
// `verdict: fail` so the operator sees the structural defect before Phase 6
// hits it on the device.
//
// **Operator one-time setup:** `/ace:setup` auto-downloads the latest
// commcare-cli.jar from `dimagi/commcare-core` releases (picks up
// `commcare_2.63.0` today, ~10MB). Override via `ACE_COMMCARE_CLI_JAR` to
// pin a specific build. `/ace:doctor` reports presence + cached version.
//
// **Modes:**
//   - `validate` (default; fast, ~2s) — runs `commcare-cli.jar validate`.
//     Catches parser-class defects (malformed XForm/suite/profile XML).
//     Verified against the bednet `2026-05-25-1405` Deliver CCZ: PASSES
//     even though the device rejects install — so `validate` alone is
//     NOT sufficient for the canonical runtime-binding class.
//   - `play` (slow, ~5-10s) — runs `commcare-cli.jar play` against a
//     synthetic restore, navigates to a form, triggers `initAllTriggerables`.
//     **This catches the bednet bug class** — `XPathTypeMismatchException`
//     from `FormDef.initAllTriggerables` when a `<learn:deliver entity_id>`
//     references a session datum that resolves to nothing at form-init.
//     Verified against the bednet Deliver CCZ: returns `verdict: fail` with
//     `failing_binding: /data/du_bednet_visit/deliver` +
//     `unresolved_xpath: instance(commcaresession)/session/data/case_id`.
//
// **Input:** prefer `ccz_path` (no base64 round-trip through the model
// context). `ccz_base64` is the legacy/stateless fallback for callers that
// chain directly from `commcare_download_ccz` without writing to disk.
// Exactly one MUST be provided.
//
// Reproducer: `bednet-spot-check/20260525-1405` Phase 6. See
// `docs/learnings/2026-05-25-bednet-smoke-phase6-install-rejection.md`.
server.tool('commcare_validate_ccz',
  {
    server: HQ_SERVER_FIELD,
    ccz_path: z.string().optional().describe('Local filesystem path to the CCZ. Preferred — avoids round-tripping ~10KB of base64 through the model context. Exactly one of `ccz_path` or `ccz_base64` must be supplied.'),
    ccz_base64: z.string().optional().describe('Base64-encoded CCZ bytes. Use when chaining directly from `commcare_download_ccz` without writing to disk. Exactly one of `ccz_path` or `ccz_base64` must be supplied.'),
    mode: z.enum(['validate', 'play']).optional().describe('`validate` (default; fast, parser-class only) vs `play` (slow, catches runtime-binding defects like the bednet `entity_id` class). Use `play` as the authoritative Phase 3 install-time gate.'),
    entry_path: z.array(z.number().int().min(0)).optional().describe('`play` mode only. Menu positions AS DISPLAYED to navigate to a form (default `[0, 0]` = first root item → first form) — not HQ module indices: child modules nest inside their parent menu, so the two diverge (ace#2784). For nested menus give the position inside each submenu (`[0, 2, 0]`). The resolved suite command comes back as `command_id`; a path that lands on no command returns `skipped`/`entry-path-unresolved` naming what the menu lists. Invoke once per form to cover every form-init.'),
    user_data: z.record(z.string(), z.string()).optional().describe('`play` mode only. Custom user data (`#user/<key>`) for the synthetic restore user (ace#2989). Every `session/user/data/<key>` the CCZ reads is seeded with an empty string by default; entries here override or add. The CLI evaluates menu `relevant=` (`MenuLoader.menuIsRelevant`), so role-gated menus are only visible under that value: walk each role branch with its own call, `entry_path` counted as that role sees the menu. Echoed as `seeded_user_data`.'),
    timeout_ms: z.number().int().positive().optional().describe('Spawn timeout. validate default 60000ms; play default 30000ms.'),
  },
  async (args) =>
    runAtom(async () => {
      // Exactly-one-input guard. Zod can't express "exactly one of A | B"
      // without a refinement; this is the cheapest path.
      if (!args.ccz_path && !args.ccz_base64) {
        return {
          verdict: 'fail' as const,
          exit_code: -1,
          input_error: 'usage',
          stdout: '',
          stderr: 'commcare_validate_ccz: exactly one of `ccz_path` or `ccz_base64` must be supplied.',
          timeout_ms: 0,
          timed_out: false,
        };
      }
      if (args.ccz_path && args.ccz_base64) {
        return {
          verdict: 'fail' as const,
          exit_code: -1,
          input_error: 'usage',
          stdout: '',
          stderr: 'commcare_validate_ccz: pass `ccz_path` OR `ccz_base64`, not both.',
          timeout_ms: 0,
          timed_out: false,
        };
      }
      // ace#1110 F10: `jar_path` was an LLM-settable argument feeding
      // `java -jar` — arbitrary code execution with operator privileges from a
      // path the model chose. No skill, agent or command ever passed it, so
      // removing it costs nothing. The escape hatch that remains,
      // $ACE_COMMCARE_CLI_JAR, is OPERATOR config rather than a tool argument,
      // which is the boundary that matters here.
      const jarPath = resolveCommCareCliJarPath();
      const mode = args.mode ?? 'validate';

      // Materialize CCZ to disk: caller-provided path wins; otherwise
      // decode base64 to a temp file (cleaned up in `finally`).
      let cczPath: string;
      let tmpDir: string | undefined;
      if (args.ccz_path) {
        cczPath = args.ccz_path;
      } else {
        // Reaching here means a (multi-MB) base64 CCZ blob round-tripped
        // through the model context to get to this arg — the exact footgun
        // `ccz_path` + `download_ccz(write_to_path=…)` exists to avoid. Warn
        // so a regression in the app-release-qa chain is visible in MCP logs
        // instead of silently bloating context + latency.
        console.error(
          `[commcare_validate_ccz] WARN: ccz_base64 supplied (${Math.round(
            (args.ccz_base64!.length * 3) / 4 / 1024,
          )} KB decoded) — prefer download_ccz(write_to_path=X) + validate_ccz(ccz_path=X) to keep the CCZ out of model context.`,
        );
        tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ace-ccz-validate-'));
        cczPath = path.join(tmpDir, 'app.ccz');
        fs.writeFileSync(cczPath, Buffer.from(args.ccz_base64!, 'base64'));
      }

      try {
        if (mode === 'play') {
          return await commcareCliPlayCcz({
            cczPath,
            jarPath,
            entryPath: args.entry_path,
            userData: args.user_data,
            timeoutMs: args.timeout_ms,
          });
        }
        return await commcareCliValidateCcz({
          cczPath,
          jarPath,
          timeoutMs: args.timeout_ms,
        });
      } catch (e) {
        if (e instanceof CommCareCliInputError) {
          // Surface a typed result instead of throwing — easier for the
          // skill to branch on (jar_not_found is operator setup, not a
          // real CCZ defect, so the skill emits a different brief).
          return {
            verdict: 'fail' as const,
            exit_code: -1,
            input_error: e.kind,
            input_error_path: e.path,
            stdout: '',
            stderr: e.message,
            timeout_ms: args.timeout_ms ?? (mode === 'play' ? 30_000 : 60_000),
            timed_out: false,
          };
        }
        throw e;
      } finally {
        if (tmpDir) {
          try {
            fs.rmSync(tmpDir, { recursive: true, force: true });
          } catch {
            // Best-effort cleanup; bounded by OS temp.
          }
        }
      }
    }),
);

/**
 * Resolve the commcare-cli.jar path used by `commcare_validate_ccz`.
 *
 * Order:
 *   1. Explicit `jar_path` argument (lets the skill point at a one-off jar).
 *   2. `$ACE_COMMCARE_CLI_JAR` env var (operator-pinned absolute path).
 *   3. `$CLAUDE_PLUGIN_DATA/commcare-cli.jar` (per-machine default — same
 *      place the installed `.env` lives).
 *
 * Existence is NOT checked here — the lib helper does that and surfaces a
 * typed `CommCareCliInputError` so the skill sees `jar_not_found` instead
 * of a generic JVM stack trace.
 */
function resolveCommCareCliJarPath(explicit?: string): string {
  if (explicit && explicit.length > 0) return explicit;
  const envPath = process.env.ACE_COMMCARE_CLI_JAR;
  if (envPath && envPath.length > 0) return envPath;
  if (__pluginDataDir) return path.join(__pluginDataDir, 'commcare-cli.jar');
  // Fallback for dev checkouts running `npm run mcp:connect`. Lib will
  // throw `jar_not_found` with this path; operator picks up the hint.
  return path.join(process.cwd(), 'commcare-cli.jar');
}

// commcare_patch_xform — surgical CommCare HQ form-XML patch endpoint.
//
// Stable atom — consumed by `app-multimedia-coverage` (manual
// post-Phase-3 step) to inject `<output value="jr://file/commcare/...">`
// references into form bodies after multimedia upload. The sibling
// `commcare-form-patch` skill that previously also consumed it was
// removed 2026-05-22 after voidcraft-labs/nova-plugin#7 closure was
// empirically verified by leep-paint-collection run 20260522-1241
// (unpatched Learn CCZ launches cleanly on the AVD; wrappers are
// expected and benign once Nova enforces ≤50-char Connect block ids
// via commcare-nova PR #21).
//
// Endpoint: POST /a/<domain>/apps/edit_form_attr/<app_id>/<form_unique_id>/xform/
// Auth: same `@login_or_digest` Playwright session as other commcare_* atoms.
// Note: this patches the **draft** only — caller must follow with
// `commcare_make_build` + `commcare_release_build` to ship the change.
//
// XML payload — two-arg shape (added 0.13.29):
//   - `new_xform_xml`        — inline XForm XML string. Easy for short
//                              patches but practical tool-call wrappers
//                              hit arg-size limits on real forms (12K+).
//   - `new_xform_xml_path`   — local filesystem path to the XForm XML.
//                              The handler reads the file as UTF-8 and
//                              forwards the contents to the backend
//                              method, which still takes a string. Use
//                              this when the patched XML is too large
//                              for inline arg passing (the typical
//                              app-multimedia-coverage case).
//   Exactly one of the two must be supplied — Zod refines to a
//   usage error when both or neither are given.
server.tool('commcare_patch_xform',
  {
    server: HQ_SERVER_FIELD,
    domain: z.string(),
    app_id: z.string(),
    form_unique_id: z.string().regex(HQ_UNIQUE_ID_RE, HQ_UNIQUE_ID_HINT),
    new_xform_xml: z.string().min(1).optional().describe('Inline XForm XML (mutually exclusive with new_xform_xml_path).'),
    new_xform_xml_path: z.string().optional().describe('Local path to the XForm XML file (mutually exclusive with new_xform_xml). Use this for large patched XML that blows past tool-call arg-size limits.'),
    sha1: z.string().optional().describe('Optional concurrency token; CCHQ rejects with XformConflictError on mismatch.'),
  },
  async (args) =>
    runAtom(async () => {
      const { new_xform_xml, new_xform_xml_path, ...rest } = args;
      const xml = resolvePatchXformXml({ new_xform_xml, new_xform_xml_path });
      return (await commcareClient(args.server)).patchXform({ ...rest, new_xform_xml: xml });
    }),
);

// commcare_upload_multimedia — POST a binary multimedia asset to CCHQ.
// Required companion to commcare_patch_xform: the form-XML patch makes the
// build *reference* the asset; this atom puts the *bytes* into CouchDB so
// CCHQ's clean_paths() doesn't prune the reference on the next make_build.
//
// Endpoint: POST /a/<domain>/apps/<app_id>/multimedia/uploaded/<media_type>/
//   <media_type> derives from content_type MIME prefix.
// Auth: same Playwright session as commcare_patch_xform; X-CSRFToken header.
// Returns: { multimedia_id, file_hash_md5 } — see backends/commcare.ts.
//
// CRITICAL ORDER OF OPERATIONS:
//   1. patch form XML to reference jr://file/commcare/<type>/<filename>
//   2. commcare_upload_multimedia (this atom)
//   3. commcare_make_build + commcare_release_build
// Reversing 1 and 2 still works (uploads are idempotent), but skipping
// step 1 means the upload is silently no-op for FLW devices because
// CCHQ's clean_paths() prunes orphaned media on every build.
//
// File-bytes payload — two-arg shape (added 0.13.29):
//   - `file_bytes_base64`  — inline base64-encoded payload. Convenient
//                            for tiny test assets but a typical PNG
//                            (~1.2 MB → ~1.6 MB base64) blows past
//                            practical tool-call arg-size limits.
//   - `file_bytes_path`    — local filesystem path to the binary
//                            payload. Handler reads the file as raw
//                            bytes and forwards a Buffer to the
//                            backend (which already takes a Buffer);
//                            no backend signature change.
//   Exactly one of the two must be supplied.
server.tool('commcare_upload_multimedia',
  {
    server: HQ_SERVER_FIELD,
    domain: z.string(),
    app_id: z.string().regex(/^[0-9a-f]{32}$/, '32-char hex'),
    media_path: z.string().regex(/^jr:\/\/file\/commcare\/(image|audio|video|text)\/[^\/]+$/),
    file_bytes_base64: z.string().min(1).optional().describe('Asset bytes, base64-encoded (mutually exclusive with file_bytes_path).'),
    file_bytes_path: z.string().optional().describe('Local path to the binary payload (mutually exclusive with file_bytes_base64). Use this for typical-sized PNGs that blow past tool-call arg-size limits.'),
    content_type: z.string().regex(/^(image|audio|video|text)\//),
  },
  async (args) =>
    runAtom(async () => {
      const { file_bytes_base64, file_bytes_path, ...rest } = args;
      const file_bytes = resolveUploadMultimediaBytes({
        file_bytes_base64,
        file_bytes_path,
      });
      return (await commcareClient(args.server)).uploadMultimedia({
        ...rest,
        file_bytes,
      });
    }),
);

// commcare_get_form_source — read a form's current XForm XML from CCHQ.
//
// Endpoint: GET /a/<domain>/apps/browse/<app_id>/<form_unique_id>/source/
//   (Django view get_form_source, reversed as `get_xform_source`).
// Auth: web-session cookies (same GET side as commcare_patch_xform);
//   plain read, no CSRF.
// Returns: { xform_xml, sha1 } where `sha1` is the hex SHA-1 of the
//   returned source bytes — the SAME concurrency token that
//   commcare_patch_xform's optional `sha1` arg expects. Canonical flow:
//   get_form_source → mutate xform_xml → patch_xform(sha1=<token>).
//
// TWO DELIVERY MODES (ace#1795) — pick by what you intend to do with the bytes:
//   - `write_to_path` (PREFERRED whenever the source is going back into
//     patch_xform): writes the XForm to that absolute local path and returns
//     `{xform_xml_written_to, total_length, sha1}` with NO content, so the read
//     costs zero context regardless of form size. Pair it with patch_xform's
//     `new_xform_xml_path` and the whole read-modify-write is path-to-path.
//   - Default (no `write_to_path`): returns `xform_xml` inline, refused above
//     40,000 characters with a typed `oversized_form_source` error.
server.tool('commcare_get_form_source',
  {
    server: HQ_SERVER_FIELD,
    domain: z.string(),
    app_id: z.string(),
    form_unique_id: z.string().regex(HQ_UNIQUE_ID_RE, HQ_UNIQUE_ID_HINT),
    write_to_path: z.string().optional().describe('If set, write the XForm XML to this absolute local path and return `xform_xml_written_to` INSTEAD of `xform_xml` — the source never enters the model context, at any form size. `sha1` (the `commcare_patch_xform` concurrency token) and `total_length` are still returned inline. PREFER THIS whenever the bytes are headed back into `commcare_patch_xform`: paired with that atom\'s `new_xform_xml_path` the round trip is path-to-path — `get_form_source(write_to_path=X)` then patch X on disk then `patch_xform(new_xform_xml_path=X)` — which costs zero context AND removes the transcription-fidelity risk of the model re-emitting ~30 KB of XML verbatim, where one mis-copied character corrupts a live form (ace#1795). The 40,000-char inline cap does not apply when this is set. Missing parent directories are created. Mirrors `commcare_download_ccz`\'s `write_to_path`.'),
  },
  async (args) => runAtom(async () => (await commcareClient(args.server)).getFormSource(args))
);

// commcare_set_menu_display — set a MODULE's list-vs-grid menu display style.
//
// Endpoint: POST /a/<domain>/apps/edit_module_attr/<app_id>/<module_unique_id>/display_style/
//   (Django view edit_module_attr). Form body: display_style=<value>.
// Auth: session cookies + X-CSRFToken, identical to commcare_patch_xform's POST.
// `display_style` defaults to 'grid'.
//
// SCOPE (ace#1082): this sets ONE MODULE's display style, which the suite
// generator only honors when the app-level `grid_form_menus == 'some'`.
// The app-ROOT "Modules Menu Display" is a separate app-level flag
// (`use_grid_menus`). Both app-level flags are set by
// commcare_set_app_menu_display (below) — call BOTH atoms for the full
// grid-menu-display component. Patches the draft only; follow
// with commcare_make_build + commcare_release_build to ship the change.
server.tool('commcare_set_menu_display',
  {
    server: HQ_SERVER_FIELD,
    domain: z.string(),
    app_id: z.string(),
    module_unique_id: z.string().regex(HQ_UNIQUE_ID_RE, HQ_UNIQUE_ID_HINT),
    display_style: z.enum(['list', 'grid']).optional().describe('Menu display style; defaults to "grid".'),
  },
  async (args) => runAtom(async () => (await commcareClient(args.server)).setMenuDisplay(args))
);

// commcare_set_app_menu_display — set the APP-level grid-menu flags
// (`use_grid_menus` + `grid_form_menus`) that the per-module atom above
// structurally cannot reach (dimagi-internal/ace#1082).
//
// Endpoint: POST /a/<domain>/apps/edit_app_attr/<app_id>/all/
//   (Django view edit_app_attr, corehq/apps/app_manager/views/apps.py:747).
//   `use_grid_menus` is NOT in the view's per-attr allowlist (line 762) —
//   it is only editable via attr='all' with a JSON body
//   {"hq": {"use_grid_menus": ..., "grid_form_menus": ...}} (easy_attrs,
//   lines 810–811). Only the posted keys are edited.
// Auth: session cookies + X-CSRFToken, identical to commcare_set_menu_display.
//
// Suite semantics (suite_xml/sections/menus.py:86–92): the ROOT menu is
// grid iff `use_grid_menus`; per-module `display_style: 'grid'` is only
// honored when `grid_form_menus == 'some'` (or 'all' overrides every
// module). Defaults here — use_grid_menus=true, grid_form_menus='some' —
// complete the grid-menu-display component alongside per-module
// commcare_set_menu_display calls. Patches the draft only; follow with
// commcare_make_build + commcare_release_build. Read back from
// GET /a/<domain>/apps/source/<app_id>/ (session-cookie auth — ApiKey
// 401s on that endpoint).
server.tool('commcare_set_app_menu_display',
  {
    server: HQ_SERVER_FIELD,
    domain: z.string(),
    app_id: z.string(),
    use_grid_menus: z.boolean().optional().describe(
      'App-root "Modules Menu Display": true = grid, false = list. Defaults to true.',
    ),
    grid_form_menus: z.enum(['none', 'all', 'some']).optional().describe(
      'App-level "Forms Menu Display". Defaults to "some", which is what makes ' +
      'per-module display_style="grid" (commcare_set_menu_display) take effect ' +
      'in the generated suite; at "none" per-module grid settings are inert.',
    ),
  },
  async (args) => runAtom(async () => (await commcareClient(args.server)).setAppMenuDisplay(args))
);

// ── Learn-app CCHQ pre-flight ────────────────────────────────────
//
// `connect_preflight_learn_app_user` — defense-in-depth check before
// the Phase 6 mobile recipe triggers `POST /users/start_learn_app/`.
// Catches the auth / domain / user-conflict failure modes that would
// otherwise surface only at recipe runtime, when the FLW client has
// already started navigating.
//
// What it checks: API key + domain reachability on CCHQ, HQ's
// COMMCARE_CONNECT feature flag for that domain (off → every worker's
// Start fails with "Failed to start learning"; ace#3040), and (if a
// `connect_username` is supplied) whether the mobile worker already
// exists with a conflicting link. Recommended caller:
// `connect-opp-setup` Step 7 (just before `connect_send_flw_invite`).
//
// The probe is read-only and idempotent; safe to also wire as a
// Phase-6 pre-flight at the cloud-emulator recipe entrypoint.
//
// See `mcp/connect/backends/commcare-preflight.ts` for the full
// rationale + the cheapest-probe-that-catches-the-class design.
server.tool('connect_preflight_learn_app_user',
  {
    hq_domain: z.string().describe(
      'HQ project space slug (e.g. `connect-ace-prod`). Same value that flows ' +
      'through `connect_create_opportunity` as `learn_app.cc_domain` / ' +
      '`deliver_app.cc_domain`.',
    ),
    connect_username: z.string().optional().describe(
      'ConnectID username for the FLW about to claim the opp. Optional — when ' +
      'omitted, the probe still validates API-key auth + domain reachability ' +
      '(catches the most common auth/domain failure modes at near-zero cost). Supply ' +
      'when you have the username in hand to additionally screen for ' +
      'already-linked-to-different-connect-username conflicts.',
    ),
    api_key: z.string().describe(
      'CCHQ REST API key. Accepts `${VAR}` syntax (same convention as ' +
      '`connect_create_opportunity.learn_app.api_key`); typically called as ' +
      '`${ACE_HQ_API_KEY}`.',
    ),
    hq_username: z.string().describe(
      'CCHQ username the API key belongs to. Typically `${ACE_HQ_USERNAME}`.',
    ),
    base_url: z.string().url().optional().describe(
      'Override CCHQ base URL. Defaults to https://www.commcarehq.org.',
    ),
  },
  async (args) =>
    runAtom(async () => {
      // Resolve `${VAR}` patterns just like `connect_create_opportunity` does.
      // Same env-substitution helper, same `.env` rules.
      const resolved = {
        ...args,
        api_key: resolveEnvSubstitution(resolveHqKeyRef(args.api_key), process.env, ENV_ALLOW.hqApiKey),
        hq_username: resolveEnvSubstitution(args.hq_username, process.env, ENV_ALLOW.hqUsername),
      };
      return preflightLearnAppUser(resolved);
    }),
);

// `commcare_preflight_connect_ready_space` — is an HQ space ready to carry a
// Connect opportunity's apps (ace#3315)? Three checks: the COMMCARE_CONNECT
// flag (API-key POST that HQ refuses before creating a user), the
// DATA_FORWARDING privilege and a Connect forwarder (both via
// listConnections). Missing any one fails silently on the phone or nowhere.
// `connect-opp-setup` runs it BEFORE creating the opportunity. Base URL and
// key come from the HQ cluster registry for `server` (EU spaces: "eu").
server.tool('commcare_preflight_connect_ready_space',
  'Check that a CommCare HQ project space is Connect-ready before an opportunity is created on its apps (ace#3315). Three checks: (1) HQ\'s commcare_connect feature flag (off → every worker\'s Start shows "Failed to start learning"); (2) the DATA_FORWARDING privilege (Pro/Advanced/Enterprise; without it HQ forwards no forms); (3) a Connect form forwarder — a connection to https://connect.dimagi.com/api/receiver/ used by Data Forwarding (without it no Learn or Deliver form reaches Connect). Returns {ready, checks: {connect_flag, data_forwarding, connect_forwarder} each {state: ok|missing|unknown, evidence}, not_ready[], blocker}. `unknown` is never ready. Creates nothing: the flag probe POSTs a user with a profile that cannot exist, which HQ refuses before creating. Residual: no atom reads repeaters, so (3) accepts a Data-Forwarding-used connection to the receiver without confirming it is a ConnectFormRepeater.',
  {
    server: HQ_SERVER_FIELD,
    domain: z.string().describe('HQ project space slug the opportunity\'s Learn/Deliver apps live in (learn_app.cc_domain / deliver_app.cc_domain).'),
    api_key: z.string().optional().describe('Override the cluster\'s API key for the flag probe: an `hq-key:<name>` reference or `${VAR}`. Omit to use the registry key for `server`.'),
  },
  async (args) =>
    runAtom(async () => {
      const cluster = hqClusters.get(args.server);
      const apiKey = args.api_key
        ? resolveEnvSubstitution(resolveHqKeyRef(args.api_key), process.env, ENV_ALLOW.hqApiKey)
        : cluster.apiKey;
      if (!apiKey || !cluster.username) {
        throw new Error(
          `commcare_preflight_connect_ready_space: HQ cluster "${cluster.server}" has no API key/username — ` +
            `set ACE_HQ_${cluster.server.toUpperCase()}_{USERNAME,API_KEY} in ACE's Canopy vault.`,
        );
      }
      const backend = await commcareClient(args.server);
      return preflightConnectReadySpace({
        domain: args.domain,
        server: cluster.server,
        base_url: cluster.baseUrl,
        hq_username: cluster.username,
        api_key: apiKey,
        listConnections: () => backend.listConnections({ domain: args.domain }),
      });
    }),
);

await server.connect(new StdioServerTransport());
