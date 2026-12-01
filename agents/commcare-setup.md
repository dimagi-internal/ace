---
name: commcare-setup
description: >
  Phase 3 of the ACE lifecycle: translate the approved PDD into
  Learn and Deliver apps via Nova, deploy them to CommCare HQ, and test.
model: inherit
phase: commcare-setup
phase_display: CommCare Setup
phase_ordinal: 3
skills:
  - { name: pdd-to-learn-app,        has_judge: true,  eval_skill: pdd-to-learn-app-eval }
  - { name: pdd-to-deliver-app,      has_judge: true,  eval_skill: pdd-to-deliver-app-eval }
  - { name: app-connect-coverage,    has_judge: false }
  - { name: app-media-coverage,      has_judge: false }
  - { name: app-review,              has_judge: false }
  - { name: app-deploy,              has_judge: false }
  - { name: app-test-cases,          has_judge: false }
  - { name: app-hq-settings,         has_judge: false }
  - { name: app-release,             has_judge: true,  eval_skill: app-release-eval }
  - { name: app-release-qa,       has_judge: false }
---

# CommCare Setup (Phase 3)

This file specifies Phase 3 of the ACE lifecycle: build and
deploy the CommCare-side apps.

**This is a subagent — the orchestrator dispatches it with
`Agent(commcare-setup)`.** Step 1 invokes `/nova:autobuild`, which dispatches
`nova:nova-architect-autonomous` via the `Agent` tool, so this chain
(`ace-orchestrator → commcare-setup → nova:nova-architect-autonomous`) sits at
depth 2. See `CLAUDE.md § Agent topology`; `lib/agent-depth.ts` holds the
arithmetic and `test/lib/agent-depth.test.ts` fails CI if it stops fitting.

**What this buys, and what it costs you as the author of this file.** Phase 3
now runs in its own context window instead of consuming the orchestrator's.
That is the point — the orchestrator carries a ten-phase run, and this phase
was the heaviest thing in it. The cost is that a subagent starts *fresh*: it
does not see the orchestrator's conversation, the files it read, or the
skills it invoked. Everything this phase needs must arrive in the dispatch
message (see `agents/ace-orchestrator.md § Phase 3` → **Inputs**), and
everything it produces must be written to Drive and `run_state.yaml` rather
than left in context for a later phase to pick up.

**The Phase 3→4 gate is unaffected.** This file writes per-skill verdicts;
the orchestrator reads them at the phase boundary and synthesizes any pause
there, at level 0. Nothing in this file prompts a human.

## Workflow

Execute these steps in order for the given opportunity:

### Step 0: Nova preconditions (HARD GATE — run before anything else)

**SESSION-SCOPED PRECONDITION — re-run on EVERY entry into Phase 3,
including a mid-phase resume.** Step 0 asserts facts about *this Claude Code
session* — which principal the Nova MCP bound, which tool surface it serves.
`run_state.yaml` is per-RUN state that outlives the session, so a `done`
marker written by yesterday's session is not evidence about today's binding:
**treat Step 0 as unrun on entry, whatever the recorded step state says**,
and run it before the first not-yet-done step even when that step is 2.6 and
both apps are already built. Restore, don't adapt (CLAUDE.md § Phase
preconditions are restored, not adapted) — run it unconditionally, do not
probe-then-branch on whether it "already passed". The whole gate is three
read-only calls; what it catches is unrecoverable in-session. Precedent:
`ace-orchestrator.md § Resolution` step 5 makes the inputs-manifest capture
unconditional on resume for exactly this reason (dimagi-internal/ace#1234).
Cost of skipping it: dimagi-internal/ace#1604 —
`spark-facilitator/20260820-0817` resumed into Phase 3 mid-phase with the
Nova MCP bound to a different principal than `NOVA_API_KEY` names, and the
first Nova call answered `App not found` for an app the previous session had
built. Neither the L0 binding fence (which covered `pending` phases only) nor
this gate (stepped over as already-done) was in the resume path.

Before dispatching any architect, verify Nova is bound to the expected
HQ project space. Skipping this step is the single biggest documented
time-sink in Phase 3 — see the turmeric-20260429-2330 e2e: the
architect produced apps under its own auth context that were invisible
to the user's Nova account, every `upload_to_hq` failed with "App not
found", and the apps had to be rebuilt from scratch (~30 min wasted,
plus a re-run of `validate_app`).

The architect-vs-user auth split is silent — no symptom appears until
upload_to_hq, by which point the architect has already burned its
budget. Catch it here.

#### Step 0a: Verify Nova auth liveness + plugin freshness

Run `/ace:doctor` and confirm the `nova_auth` line passes:

    PASS nova_auth: ace-nova authed (POST initialize → HTTP 200)

**In the same output, check `nova_plugin_current`** (ace#1165). Being *installed*
is not the same as being *current*, and the two fail differently:

    PASS nova_plugin_current: 1.14.0 is the current release
    WARN nova_plugin_current: installed 1.13.0 but 1.14.0 is released …

The Nova plugin declares an **HTTP** MCP server, so the *tool surface* is served
live and never goes stale with the package — a new Nova tool is callable from an
old plugin. What goes stale is everything the package ships: `/nova:autobuild`,
`/nova:upload_to_hq`, `nova-architect-autonomous`, and their prompt guidance. So
a stale plugin does not hide tools; it **silently runs an older Nova workflow**
and carries prose describing retired tools and argument shapes into the architect
dispatch. Nova validates every mutation before saving, so this fails closed rather
than corrupting an app — but the resulting error looks arbitrary, especially when
the same ACE workflow worked in an earlier run. That is Step 0c's symptom with a
nameable cause.

On WARN, refresh before dispatching the architect — Nova's maintainer asks that
**every** Nova release be treated as a compatibility update rather than judged
optional from the version number:

    /plugin marketplace update
    /plugin update nova
    # then RESTART Claude Code (Cmd-Q + reopen) — a changed MCP tool surface only
    # rebinds on a fresh session; /reload-plugins does NOT respawn it.

This is a **WARN, not a halt**: ACE runs fine on a slightly old plugin, and a
network blip must never block Phase 3. Refresh it unless you have a reason not to,
and say in the run notes that you proceeded stale. To check outside a doctor run —
before any other large batch of Nova work — call the probe directly:

    bin/ace-nova-check     # → UP_TO_DATE <v> | UPGRADE_AVAILABLE <old> <new> | NOT_INSTALLED | ERROR <why>

If `nova_auth` fails:

- `nova_env: NOVA_API_KEY missing or unresolved` → operator hasn't
  minted a key yet. Mint at `https://commcare.app/settings` as the ACE
  Gmail identity, save it as `NOVA_API_KEY` in ACE's Canopy vault on
  canopy-web (Settings → Credentials), then run `/ace:setup --force-env`
  and restart Claude Code.
- `nova_auth: HTTP 401` → key invalid or revoked. Rotate at
  `commcare.app/settings`, update `NOVA_API_KEY` in ACE's Canopy vault,
  then `/ace:setup --force-env` and restart Claude Code.
- `nova_header_readiness: plugin-connection-is-oauth-only` → no
  user-scope `nova` MCP entry exists. Since nova plugin v2 (2026-09-27,
  voidcraft-labs/nova-plugin#64) the plugin's bundled connection has NO
  API-key path — it is browser sign-in only — so the PAT reaches Nova
  only through that user-scope entry. Run `/ace:setup --force-env` (it
  installs the entry) or `/ace:doctor` (auto-heals it), then restart
  Claude Code.
- `nova_shell_env: stale user-scope nova: MCP entry detected` → an entry
  with no Authorization header. Re-add it WITH the key (or run
  `/ace:setup`); removing it opts the machine out of API-key auth.

Halt Phase 3 until `nova_auth` and `nova_header_readiness` are both
green. Authentication is the PAT in a literal `Authorization` header on
the user-scope `nova` MCP entry that `/ace:setup` installs — see
`playbook/integrations/nova-integration.md § Install + auth`. With that
entry the Nova tools surface as `mcp__nova__*`; the plugin's own
`mcp__plugin_nova_nova__*` namespace is the OAuth connection. **Accept
either namespace** wherever this procedure loads or names a Nova tool
(e.g. `ToolSearch select:mcp__nova__get_hq_connection,mcp__plugin_nova_nova__get_hq_connection`).

#### Step 0b: Probe HQ binding

`<ACE_HQ_DOMAIN>` throughout this procedure is the RUN's HQ space:
`run_workspace.hq_domain` when the dispatch carries a `run_workspace:` block
(a run built in a partner workspace, `/ace:run <ws>/<opp>`), else `.env`'s
`ACE_HQ_DOMAIN`. Pass the block on to every skill this phase dispatches; a
partner workspace never falls back to `.env` (`skills/_run-workspace.md`).

Call Nova's `get_hq_connection` (no args). Since the
voidcraft-labs/nova-plugin#12 release it returns
`{ configured, available_domains: [{ name, displayName }, …] }` — the
set of project spaces the saved HQ API key can reach (no single bound
`domain.name` anymore; a key may reach several spaces). Branch on the
result:

- `{ configured: true }` **and `<ACE_HQ_DOMAIN>` appears in
  `available_domains[].name`** → **proceed to Step 1.** The key reaches
  the target space; Phase 3's uploads name `<ACE_HQ_DOMAIN>` explicitly,
  so a multi-space key is fine — no need for the key to be scoped to a
  single space.
- `{ configured: true }` but `<ACE_HQ_DOMAIN>` is NOT in
  `available_domains` → **refresh Nova's stored list yourself, once, before
  halting.** Nova stores the key's reachable spaces when the key is saved, so a
  space joined since then is missing until Refresh is pressed on the CommCare
  HQ card at `https://commcare.app/settings` — ACE does that headless with its
  own Google login:
  `node "$ACE_ROOT/node_modules/tsx/dist/cli.mjs" "$ACE_ROOT/scripts/nova-refresh-hq-domains.ts" --domain <ACE_HQ_DOMAIN>`
  (`ACE_ROOT` resolved as in the Nova contract probe block below). Then re-call `get_hq_connection`.
  - exit 0 and the space is now listed → proceed to Step 1.
  - exit 3 (`still-missing`) → halt; the HQ key's user cannot reach the space.
    Surface `available_domains` and tell the operator to add that user to
    `<ACE_HQ_DOMAIN>` (or fix `ACE_HQ_DOMAIN`), then re-run.
  - exit 2 (`refresh-blocked`, the JSON names the Google challenge, e.g.
    `google-2fa`) → halt; the operator presses **Refresh** on the CommCare HQ
    card at `https://commcare.app/settings` as the ACE identity, then re-runs.
  Run the script at most once per halt — a second refresh of unchanged
  membership answers the same.
- `{ configured: false }` → halt; Nova has no HQ key bound. The
  operator needs to paste an HQ API key (generated under the ACE Gmail
  identity at `<ACE_HQ_BASE_URL>/account/api_keys/`) into Nova's
  settings page once. Note: this is independent from `NOVA_API_KEY` —
  that one authenticates ACE → Nova; this one binds Nova → CommCareHQ.

Do NOT dispatch the architect until `get_hq_connection` returns
`configured: true` with `<ACE_HQ_DOMAIN>` among `available_domains`.

**`configured: true` does not tell you WHO you are — assert the principal
too (dimagi-internal/ace#1604).** `get_hq_connection` describes the HQ key
saved on whichever Nova account this session's MCP connection bound; it does
not prove that account is the one `NOVA_API_KEY` names. A connection bound to
a different principal answers every call normally, about a different
account's apps — the failure looks like data loss, not like an auth problem.
So make one addressed check:

- **The run already records app ids** (`phases.commcare-setup.products.apps.{learn,deliver}.nova_app_id`
  in `run_state.yaml` — the normal case on a resume) → call
  `list_apps({limit: 20, sort: "updated_desc"})` and assert **both ids appear
  in the result** (on a multi-role run, every recorded
  `apps.roles.<key>.{learn,deliver}.nova_app_id` too — Step 0.95).
- **No app ids recorded yet** (a fresh run that has built nothing) → there is
  nothing to compare against; `get_hq_connection` returning `configured: true`
  is the whole assertion, and Step 1's first build establishes the ids.

On a miss, **HALT**: *"The Nova MCP bound a different principal than
NOVA_API_KEY names — `list_apps` does not show this run's apps (`<learn-id>`,
`<deliver-id>`). MCP auth binds at connection time, so this is unrecoverable
in-session. A plain restart is NOT the remedy here — it has been tried and the
wrong principal came back (dimagi-internal/ace#1614). The cause is that NO `Authorization` header is reaching Nova: there is no
user-scope `nova` entry carrying the PAT, and since nova plugin v2 the bundled
connection is OAuth-only, whose token lacks `nova.hq.read`
(voidcraft-labs/nova-plugin#52, #64).
Run `/ace:doctor` — its `nova_header_readiness` probe installs the user-scope
entry automatically — then quit and reopen Claude Code and resume
`/ace:run <opp>/<run-id>`. Do **NOT** go to `/mcp`: `Clear authentication`
removes an OAuth token but restores no credential, so with no header the session
re-prompts OAuth immediately, and `Authenticate` mints a token without
`nova.hq.read`. Verify with BOTH `list_projects` (must be the PAT's
project) and `get_hq_connection` (must be `configured: true`); `list_apps`
alone passes while still on OAuth."*

Keep this distinct from a plain **bind miss** (the `nova` tools do not resolve
at all), which a full restart DOES fix. Wrong-principal means the connection
attached and authenticated as someone else, so restarting re-establishes the
same binding. See `agents/ace-orchestrator.md § Step 2a` for the full
rationale and the one-`curl` confirmation that separates a bad credential
(rare) from a bad binding (the observed case).

**Do NOT rebuild the apps in response to `App not found`.** They exist, under
a principal this session is not talking to. Rebuilding orphans the run's two
Nova apps, re-burns two architect dispatches, and leaves the run's recorded
`nova_app_id`s pointing at the originals — which is a worse end state than
the halt. Verify the principal first; `App not found` from an ACE-direct Nova
read on an app THIS run built is a binding symptom until proven otherwise.


**This call is ALSO the Nova-binding check — actually make it; do not skip
it or hand-wave it as "the architect subagent will re-probe."** If the Nova
tools won't load here at all (a `ToolSearch` for a Nova tool name returns
nothing, or `get_hq_connection` errors as tool-unavailable rather than
returning a `configured` payload), the Claude Code process's Nova MCP
connection failed at startup — a transient where the plugin MCP times out at
session start and Claude Code does NOT retry it mid-session (and
`/reload-plugins` does not respawn it). **HALT immediately** with: "Nova MCP
did not bind in this Claude Code session — quit and reopen Claude Code (a
full restart, not just `/reload-plugins`), then resume
`/ace:run <opp>/<run-id>`." Do NOT proceed into Step 1 on the assumption that
the architect subagent's own connection covers Phase 3: the architect
*builds* work (each dispatch opens its own connection), but the ACE-direct
steps — `app-deploy`'s `/nova:upload_to_hq`, the `pdd-to-*-app-eval`
`get_app` reads, and `app-connect-coverage` — all need **this** phase's own
Nova surface and are unrunnable without it. Catching this at second 0 instead
of mid-phase (~25 min in, after both apps are built) is the whole point of
Step 0. See jjackson/ace#659 (bednet-spot-check 20260601-1252).

**Why the remedy is a full restart, not a re-dispatch.** A subagent is launched
**in the same Claude Code process** and shares its session and MCP connections,
so a bind that failed at session start is inherited by every subagent underneath
it. Re-dispatching Phase 3 gets the same dead connection; only a process restart
re-establishes it.

#### Step 0c: Probe Nova build-tool liveness (form-creation path)

`get_hq_connection` passing proves Nova is *authed and HQ-bound* — it does
**not** prove the tools the architect will actually call to build an app are
callable this session. The two gates above (`nova_auth`, `get_hq_connection`)
both passed cleanly on `bednet-spot-check/20260613-2313` while **every**
form-creation path was unusable, and the architect burned ~170K tokens across
two dispatches before the blocker surfaced (jjackson/ace#779). Root cause: the
running Nova MCP subprocess bound a **stale tool list at session start** —
three-way drift between (a) the deferred-tool registry at L0, (b) the
architect's bound toolset at L1, and (c) the live Nova server contract:

- `create_form` hit **client/server schema drift** — the live server rejected
  with `fields: expected array, received undefined`, but the bound `create_form`
  schema had **no `fields` param at all**, so no payload could satisfy it.
- `generate_scaffold` returned `MCP error -32602: Tool generate_scaffold not
  found` on CALL, even though its full schema loaded at L0 via `ToolSearch` —
  the deferred registry advertised it but the running subprocess didn't serve it.

So probe **callability, not just loadability**. Before dispatching the
architect, exercise the live subprocess twice — once for the addressing model,
once for the build path. Both are mandatory; neither takes more than ~1s.

**1. Addressing-model round-trip (MANDATORY — the `*Uuid` probe).**

This probe exists because the two gates above CANNOT see an addressing-model
change. `get_hq_connection` and `list_apps` take no positional addressing at
all, so a session can satisfy Step 0a + 0b + a "does a Nova tool answer?"
check and still be holding a tool surface that rejects every read the phase is
about to issue. That is exactly what happened on
`spark-facilitator/20260731-0656` (jjackson/ace#1132): Nova migrated its whole
surface from `moduleIndex`/`formIndex`/`fieldId` to
`moduleUuid`/`formUuid`/`fieldUuid` mid-run, and the failure surfaced two Nova
builds deep.

Run an **addressed read round-trip against a real owned app**:

1. `list_apps({limit: 1})` → take any `app_id` the ACE identity owns (a prior
   run's app is fine; this is read-only).
2. `get_app({app_id})` → **assert the blueprint carries `[uuid <rfc-uuid>]`
   markers** on its modules and forms. `get_app` is ACE's index→uuid resolver;
   if the uuids are gone, every downstream addressed call is unsatisfiable.
3. Take the FIRST module uuid off that blueprint and call
   `get_module({app_id, moduleUuid})`. **Assert it returns a real module
   payload.**

**HALT** on any of: no `[uuid …]` markers in `get_app`; a
`code: "unrecognized_keys"` naming `moduleUuid`; an
`expected string, received undefined` on a `*Uuid` path; or `-32602 … not
found`. Halt message: *"Nova's addressing model does not match what ACE sends
(uuid-addressed reads rejected on ACE’s own Nova surface). This is an upstream contract
change, not a stale subprocess — run the Nova contract probe to get the exact
drift, then migrate the affected skills before resuming."*

Do NOT work around a failure here by guessing a different parameter name. The
authoritative answer is one command away — it diffs the live `tools/list`
against what ACE actually sends and names every parameter that moved:

```bash
ACE_ROOT="${CLAUDE_PLUGIN_ROOT:-$(python3 -c "import json,os; d=json.load(open(os.path.expanduser('~/.claude/plugins/installed_plugins.json'))); print(d['plugins']['ace@ace'][0]['installPath'])")}"
node "$ACE_ROOT/node_modules/tsx/dist/cli.mjs" "$ACE_ROOT/scripts/probe-nova-contract.ts"
```

**2. Build-path callability.**

`ToolSearch select:mcp__nova__create_form,mcp__plugin_nova_nova__create_form`
to confirm the schema loads at L0, then confirm the bound `create_form`
schema's params match what the live server expects. Since
voidcraft-labs/commcare-nova#693 (2026-09-27) the live shape requires
`work_id` + `request_id` and takes no `app_id` and no nested `fields`; a
bound schema that still carries `app_id` or `fields` is the drift. The `-32602`-on-call class is real: on
`bednet-spot-check/20260613-2313` a tool whose full schema loaded at L0 was not
served by the running subprocess at all. (Note: `generate_scaffold` does **not**
exist on the live surface — the schema-generation tool is `generate_schema`. An
older revision of this step named `generate_scaffold`; don't probe with it.)

On `-32602 … not found`, a server schema-mismatch, or any "tool advertised but
uncallable" result, **HALT immediately** with the same remediation as the
Step-0b binding failure: *"Nova build tools did not bind in this Claude Code
session (stale MCP subprocess — schema/tool drift). Quit and reopen Claude Code
(a full restart, not just `/reload-plugins`, which does NOT respawn MCP
subprocesses — see CLAUDE.md § MCP changes need a full Claude restart), then
resume `/ace:run <opp>/<run-id>`."* This turns a 25-min-in, two-architect-dispatch
failure into a second-0 halt — the same asymmetry Step 0b closes for HQ binding.

**Telling the two failure classes apart matters.** A *stale subprocess*
(tool advertised but uncallable, or bound schema disagreeing with the server)
is fixed by restarting Claude Code. A *contract change* (the live server
rejects the parameter names ACE sends, and the probe script agrees) is NOT
fixed by restarting — it needs a skill migration. Restarting into the same
rejection twice is the tell.

**3. Architect-bind probe — the caller's surface is not the architect's
(ace#2408).** Everything above probes **this** session's Nova surface:
`ToolSearch` loadability plus a live call from L0. The architect is a
different agent with a different tool array, assembled from its own allowlist
— so all of the above can pass while `Agent(nova:nova-architect-autonomous)`
is **dead on arrival**. Measured on `poverty-graduation/20260915-1518`: every
probe above was green, and the architect died before its first tool call with

```
400 tools.10.custom.input_schema: JSON schema is invalid.
It must match JSON Schema draft 2020-12
```

while `get_hq_connection`, `get_app`, `get_module` and `create_form` stayed
callable from L0 the whole time. A handful of Nova's schemas were rejected at
**bind** time; the same tools answered fine over JSON-RPC.

**That specific fault is FIXED upstream — this is history, not a live
constraint.** `voidcraft-labs/commcare-nova#627` closed COMPLETED 2026-09-20
(fix: Nova PR #638). Root cause, per Nova's maintainer: **one text rule — a
regex `pattern` on the link column's label** that stricter clients could not
read, so they refused the whole tool. The affected tools were `create_module`,
`update_module`, `configure_case_list`, `add_case_list_columns` and
`update_case_list_column`; `add_automations` and `update_automation` were
**never** affected. Nova now checks every served schema the way a client
receives it. Since then the architect has dispatched and built cleanly
(nova-plugin v2 validation 2026-09-28 on this issue; `tekzal/20261013-2314`),
and on 2026-10-16 the live `tools/list` carried `configure_case_list` at
16,552 B and `add_automations` at 17,612 B (both above the old "cliff") and
both bind — the size theory is refuted directly.

**Three wrong theories, recorded so they are not re-derived.** ACE's own
diagnosis (ace#2408, 2026-09-17) concluded the discriminator was schema
**SIZE** (a cliff between 9,422 B and 16,004 B), after first trying nesting
**depth** and the `$schema` **dialect** (98 of 120 tools declared draft-07).
All three were correlations: the size table matched because the link-column
rule happened to live in the largest schemas, and it wrongly predicted the two
automation tools. The general lesson — a bind 400 names a tool index, not a
property; a validator's opinion is not the API's; and the property that
correlates best across a tool surface is not necessarily the one at fault.

**The probe, the no-retry rule and the JSON-RPC fallback below stay** as
defensive nets: a future schema regression of this class looks exactly the
same, and they cost ~10 seconds when nothing is wrong.

So probe the architect itself:

> Dispatch `Agent(nova:nova-architect-autonomous)` with a trivial read-only
> task — *"Call `list_projects`, report how many projects came back, then
> stop. Do not build anything."* — and assert it returns a number.

The probe tool MUST be one the architect can call. Since plugin v2 its
`tools:` is the namespace wildcard (`mcp__plugin_nova_nova__*`,
`mcp__nova__*`), so any Nova tool qualifies, but the probe keeps
`list_projects` because the v2 prompt resolves the Project with it first.
(An earlier plugin carried an explicit allowlist without `list_apps`, so an
earlier revision of this probe could never return a number even from a
perfectly bound architect — on
`spark-facilitator/20260925-1536` the architect bound, made three tool calls,
and reported "no tool by that name". **Judge the probe by whether the agent
RAN** (made any tool call), not only by the number: a bind fault kills it
before its first call, a missing-tool answer means it bound fine.

That is a ~10-second dispatch and it is the only probe that exercises the
thing Phase 3 actually depends on. On a failure, go to the fallback below; do
NOT halt, and do NOT re-dispatch (see the next paragraph).

**A bind fault is DETERMINISTIC — never retry it.** § Turn-0 halt detection
says to re-dispatch up to three times. That rule is for an architect that
*started and produced nothing*. A `tools.N.custom.input_schema` 400 is a pure
function of the agent's tool array, which does not change between dispatches,
so three re-dispatches are three identical failures and pure latency. Tell
them apart by whether the agent ever ran: a bind fault kills it before its
first tool call.

**Fallback: drive Nova over JSON-RPC (`lib/nova-rpc.ts`).** Nova's MCP is a
plain HTTP JSON-RPC endpoint, so ACE can call every tool it serves —
including the ones that will not bind — without going through tool binding at
all:

```ts
import { NovaWork } from '../lib/nova-work.js';
const work = await NovaWork.begin({ newApp: { name, projectId } }); // begin_work; projectId from Step 0.96; app_id is null until the first save
const { moduleUuid } = await work.stage('create_module', { name: 'Training', case_type: null });
const { formUuid } = await work.stage('create_form', { moduleUuid, name: 'Module 1', type: 'survey' }); // EMPTY form
await work.stage('add_fields', { moduleUuid, formUuid, fields: [/* the questions */] });
// … further modules/forms …
await work.stage('update_app', { runs_only_on: 'android' }); // Nova refuses Connect on a both-platform app (ace#3308)
// … then configure_connect({mode, participants}) …
const { appId } = await work.save();   // throws unless Nova answered saved:true
// write appId to run_state.yaml NOW — this is nova_app_id (§ Completion)
```

Since voidcraft-labs/commcare-nova#693 (2026-09-27) creation is focused —
`create_module` takes no nested forms and `create_form` no nested fields — and
every mutation is staged in private work until `save_work` (see
`playbook/integrations/nova-integration.md § The private-work authoring
contract`). Two things that bite: a save must leave a buildable app (an empty
form or module is refused), so stage a complete unit before the first save;
and `configure_connect` sets the app mode plus every form's Connect block in
one atomic REPLACE-ALL call. Save in checkpoints (one per module is fine) —
`save()` throws on a refused or stale save, which is the point. The model never holds a Nova schema, which is also why
`scripts/run-nova-media-upload.ts` has used this transport since 2026-08-27.

Reaching for it is a deliberate downgrade and a decision row must say so: the
architect's operating prompt and Nova's own authoring guidance are no longer
steering the build, so whatever the brief does not state is not going to
happen. Author the brief accordingly.

#### Subagent inheritance

Apply the same gate at the start of any later subagent dispatch in
this phase that calls Nova tools (e.g. coverage retries) — but the
parent's auth state is what matters. Subagents inherit Nova's MCP
connection because the user-scope override registers it once for the
session; every subagent dispatch sees the same `get_hq_connection`
result.

### Step 0.9: Take the Nova-account lease (before ANY Nova-writing step)

Nova rate-limits per account, not per build: two Phase 3 builds under one
account produced 103 of the 124 HTTP 429s in the T140 baseline (ace#3301).
Before dispatching the architect or any Nova-writing step, take the lease:

```bash
node "$ACE_ROOT/node_modules/tsx/dist/cli.mjs" "$ACE_ROOT/scripts/nova-account-lease.ts" \
  acquire --holder "<opp>/<run-id>"
```

A second build **waits and prints why** (it never fails). The lease lasts as
long as the holding session's `claude` process is alive — Phase 3 builds have
run 8–20 hours, so no clock can stand in for that — and is free the moment that
process exits; a 24h TTL is only a backstop (`lib/nova-account-lease.ts`).
Re-running `acquire` as the same holder renews it, so a mid-phase resume in a
new session keeps its place. Run the matching
`release --holder "<opp>/<run-id>"` on EVERY exit from this phase — `done`,
`partial`, halt. The lease is per home directory; builds on different runners,
or under different canopy users on one runner, that share a Nova key are not
serialised by it.

The architect cannot back off on a 429: its only tools are ToolSearch and Nova,
so it has no way to wait. This lease is what keeps it under the limit; its 429
brief text (a throttled write did not apply — re-read the affected entity,
resend with the same `request_id`, never back-to-back) is owned by ace#3300
item 7. ACE's own scripts back off from `NOVA_RATE_LIMIT_MIN_BACKOFF_MS` in
`lib/nova-rpc.ts`.

### Step 0.95: Worker roles — one pair, or one pair per role (EVERY entry, incl. resume)

Read the PDD's § Program Parameters `worker_roles`, `opportunity_structure`
and `learn_module_visibility`, and decide with `planWorkerRoles`
(`lib/worker-roles.ts`; table in [`skills/_worker-roles.md`](../skills/_worker-roles.md)).
Download the PDD to a local file and run:

```bash
node "$ACE_ROOT/node_modules/tsx/dist/cli.mjs" "$ACE_ROOT/scripts/worker-roles.ts" --pdd <local pdd.md>
```

It reads the parameters exactly as `idea-to-pdd-qa § platform_constraints`
does, and prints the plan (`multi_role`, `roles`, `primary`, `extra`,
`reason`, and a `warning` when the PDD implies more roles than `worker_roles`
names — surface that warning in the summary; only listed roles are built).
Either Drive export of the PDD reads the same (ace#3337). A non-zero exit
saying the Program Parameters table yielded no rows means the roles are
UNKNOWN, not absent: re-read with `exportAs: text/markdown`, never proceed as
single-role.

Put its `reason` line in the phase summary either way — a reviewer must be able
to see which roles Phase 3 read.

- **`multi_role: false`** — the rest of this file runs once, exactly as it
  always has. Nothing below in this step applies.
- **`multi_role: true`** — Connect counts every Learn module toward every
  worker's completion (ace#3036), so each role gets its OWN Learn app, Deliver
  app and (in Phase 4) opportunity. Then:
  1. **Write `products.apps.worker_roles` NOW**, before any build: the role
     keys, primary first (`[coach, enumerator]`), via `update_yaml_file`
     `merge: 'deep'` on `phases.commcare-setup.products.apps`. It is an array,
     so always write the whole list. This is what makes the boundary fence
     demand a released pair for every extra role — a phase that never wrote it
     would pass with the extra roles silently unbuilt.
  2. **Restore the precondition "every declared role has a released pair" —
     never re-classify what you find.** Build the released map from each
     `app-release_summary.md` (`3-commcare/` for the primary,
     `3-commcare/roles/<key>/` per extra role; `apps.<app>.released_at` +
     the HQ app id, ace#1636), then call `planRoleBuilds(plan, <this phase's
     products>, released)`. Its `todo[]` names, per role, how far each app
     got: `build` → run the whole skill chain from Step 1 for that app;
     `deploy` → from Step 2; `release` → from Step 2.65; `ready` → nothing.
     **Resume after a primary-only Phase 3** (the primary pair built and
     released before the PDD gained a second role): the primary comes back
     `ready` and only the new role is in `todo[]` — build just that role.
     Never rebuild a `ready` pair: its HQ ids may already be wired into a
     Connect opportunity (Step 2 § HQ-id stability).
  3. **Run Steps 1 → 2.8 once per role in `todo[]`, primary first.** The
     primary role runs them exactly as a single-role run does. Each extra
     role runs the SAME skills (`pdd-to-learn-app`, `pdd-to-deliver-app`,
     the lint gate, `app-connect-coverage`, the evals, `app-media-coverage`,
     `app-review`, `app-deploy`, `app-test-cases`, `app-hq-settings`,
     `app-release` + `app-release-eval`, `app-release-qa`) with a
     `worker_role: {key, label}` block in each dispatch. That block scopes the
     build to the role's part of the PDD, names the apps
     `<display name> — <Role> Learn` / `Deliver`, routes every artifact to
     `3-commcare/roles/<key>/`, and makes `app-deploy` write
     `products.apps.roles.<key>` (`buildRoleCommcareProducts`) instead of
     `apps.learn` / `apps.deliver` — contract: `skills/_worker-roles.md`.
     A role whose Deliver app finds cases across another role's areas (an
     enumerator who visits every coach's participants) is built with
     location-based case sharing per the PDD — `skills/app-case-sharing`.
  4. Each role's step statuses go under `steps.<skill>@<key>` (e.g.
     `steps.pdd-to-deliver-app@enumerator`) so the primary's step rows stay
     as they are. The Nova-account lease (Step 0.9) covers every role's
     build; release it once, at phase exit.

### Step 0.96: Resolve the opp's Nova Project (EVERY entry, before any build)

Every app this phase builds is born in the opp's OWN Nova Project, never the
key's shared `Personal` Project, whose lookup-table catalog held every earlier
build's tables (ace#3126). Contract: [`skills/_nova-project.md`](../skills/_nova-project.md).
Read `opp.yaml` `nova.project_id`, then run:

```bash
node "$ACE_ROOT/node_modules/tsx/dist/cli.mjs" "$ACE_ROOT/scripts/nova-project.ts" \
  --opp <opp> --workspace <run_state.workspace> [--recorded <opp.yaml nova.project_id>] --create
```

- `needs_record: true` (`adopt` or `create`) → write `opp.yaml`
  `nova: {project_id, project_name}` with `update_yaml_file` `merge: 'deep'`
  NOW, before Step 1. `create_project` is permanent, so the id must not live
  only in this context.
- Exit 2 → HALT the phase with the printed `code` and `message`. Never clear
  the record or create another Project to get past it; Projects cannot be
  deleted.

Record `project_id` on `phases.commcare-setup.products.apps.nova_project_id`
and hand `project_id` + `name` to `pdd-to-learn-app` and `pdd-to-deliver-app`
(their Step 3 brief carries them) and to `app-media-coverage` (`--project-id`).
The HQ upload is unaffected: the HQ connection is the Nova user's, not the
Project's.

### Step 1: PDD to Apps (sequential)

Invoke `pdd-to-learn-app`, then `pdd-to-deliver-app`. The Learn-app
shape varies by archetype — read `skills/pdd-to-learn-app/SKILL.md
§ Archetypes` for the per-archetype brief:

- **`atomic-visit` / `multi-stage`** — full Learn app (training
  curriculum); typically 10-15 min Nova build.
- **`longitudinal-visits`** — full Learn app like `atomic-visit`, plus
  the three things an FLW working a case list has to be taught that a
  fresh-sample FLW does not: working the case list (finding an entity,
  reading its tile to see which visit is due, what to do when it's
  missing), the visit sequence (which visits, in what order, at what
  cadence, on-track vs. behind), and payability-against-history
  (whether repeating an activity on the same entity pays). Skips the
  `atomic-visit` walkthrough parts that assume a fresh subject each
  time unless the PDD declares them.
- **`focus-group`** — minimal sentinel Learn app (1 module, 1 form,
  ~7 fields, both Connect markers, doubles as an in-app readiness
  gate). Typically 1-2 min Nova build. The sentinel satisfies
  `connect_create_opportunity`'s `learn_app` requirement and gates
  attestation submissions on coordinator-confirmed practice-session-pass.
  See `docs/superpowers/specs/2026-05-15-focus-group-archetype-redefinition.md`
  for the sentinel rationale.

**Run the builds sequentially, not in parallel.** An earlier note here
claimed they could batch in a single assistant message; that was
incorrect — Claude Code does not reliably parallelize `Agent`
dispatches the way it parallelizes regular tool calls, and Nova's
`/nova:autobuild` cannot be parallelized in this environment today.
Dispatch Learn, await its result, then dispatch Deliver.

**"Await" means the completion notification — no timer, no tick loop, no
sleep.** After the dispatch, do whatever independent work you have, then end
your turn with one line (`Waiting on the Deliver architect.`); the architect's
notification resumes you. On `kaduna-graduation/20261015-1411` this phase kept
itself alive with a background `sleep 1200` plus a `Monitor` of `sleep 290`
ticks — needless, since the same run then waited 43 minutes on the Deliver
architect with neither and was resumed on time. A foreground sleep over 270 s
is refused by canopy's `sleep_cap_guard` (each wake past the 5-minute prompt
cache re-writes your whole context). Polling Nova's `list_apps` while you wait
also burns its rate limit (that run hit *"Too many requests"*). Full rule:
`agents/orchestrator-reference.md § Waiting on children`.

The two builds are otherwise independent — Learn reads the PDD's
learning objectives (or the sentinel spec for focus-group), Deliver
reads the visit / session-attestation spec, neither depends on the
other's `nova_app_id`.

If the Learn build fails, halt before dispatching Deliver — re-running
both wastes time and the failure is usually deterministic (PDD spec
issue, not transient).

#### Turn-0 halt detection (defensive)

After **each** Nova `Agent` dispatch returns, verify an app was created
**and saved**:

1. Inspect the Agent's return string for a `nova_app_id`. The return
   message reliably includes the canonical `**App Name** (app_id)` line.
   Fall back to `list_apps` (filter by `created` within the last few
   minutes and name match) if the return string is malformed.
1b. **A returned app id does not prove the build's last edits were
   saved.** Since plugin v2 the architect works in private work
   (voidcraft-labs/commcare-nova#693) and only `save_work` changes the
   app; an unfinished architect reports a **work id** and what remains
   instead of claiming delivery. Call `list_work({app_id})` and assert
   every entry reads `pending_changes: 0` and `stale: false`. Pending
   changes = an **incomplete build**, never a delivered app: resume the
   architect (below) or finish the work (`get_work` → correct → save)
   before Step 1.5. `upload_app_to_hq` reads the saved app only, so
   unsaved work is silently absent from HQ.
2. If no new app is present, **re-dispatch up to two more times** (3
   total attempts).
3. If the third attempt also produces no app, surface a hard error.

Apply this check after the Learn dispatch and again after the Deliver
dispatch — they fail independently.

**Step 2 assumes the failure is TRANSIENT. Check that first (ace#2408).**
Re-dispatching helps only when the architect actually ran and produced
nothing. If it died *before its first tool call* — the tell is an API 400
naming `tools.N.custom.input_schema`, or any error raised while the agent's
tool array was being validated — the fault is the tool array itself, which is
identical on every dispatch. Three attempts then cost three identical
failures. Go straight to the JSON-RPC fallback in § Step 0c.3.

**An app that EXISTS but is half-built is the other case, and it is NOT a
re-dispatch (dimagi-internal/ace#1504).** The rule above covers "the architect
never got started." A Nova build is long, so the likelier interruption is a
transport failure (`Connection lost mid-response`, an API 5xx) that kills the
agent *after* its first `save_work` created the app and partway through the
field work. The
return string is missing or truncated, so a literal reading of step 2 says
"no app → re-dispatch" — and `/nova:autobuild` **creates a second Nova app**,
leaving a duplicate for `app-deploy` to choose between and an orphan for the
sweep to find.

So branch on whether an app exists, not on whether the agent returned cleanly —
and then on **who is asking**. Reachability is a property of the asker, not of
the app: you can resume an architect only if *you* dispatched it and still hold
its task-id. `lib/agent-termination.ts` carries the same distinction one level
up, for the phase agent itself (dimagi-internal/ace#2059).

- **No app** (`list_apps` shows nothing created in the window) → the rule
  above; re-dispatch, cap 3.
- **App exists and the architect is YOURS** — you dispatched it from this
  agent, so you hold its task-id → **RESUME the same agent** with
  `SendMessage` rather than
  re-dispatching `/nova:autobuild`. It still holds the build context, so it
  resumes where it stopped instead of re-deriving the app from the brief.

  The resume message MUST tell it to re-establish ground truth rather than
  trust its own recollection: call `get_app`, then `get_form` on every form it
  believes it finished, and compare persisted field counts against what it
  intended. The `add_fields` partial-persistence quirk applies to everything
  built before the interruption, so a form that looked complete in the agent's
  own summary may not be. Restate the invariants most likely to be mid-flight
  at the cut — for a Learn app: the language phase runs LAST (an English edit
  after translating silently reverts that unit), and only the gating
  assessment may carry `connect.assessment`.

  If the resumed agent also dies, resume once more, then fall back to a
  `/nova:edit` against the existing `app_id` naming the specific gaps. Never
  reach for `/nova:autobuild` while an app for this run exists and has not
  been deleted.

- **App exists and the architect is NOT yours** — a previous Phase-3 dispatch
  created it and you are a fresh agent. You hold no task-id, so `SendMessage`
  has no target: the two steps above are **unreachable**, not merely unlikely
  to work, and a chain that ends "resume once more" ends nowhere
  (dimagi-internal/ace#2058). Judge by what survived, and **default to
  repair**:

  - **Substantially complete** — the planned modules are present and the gaps
    are nameable → `/nova:edit` against the existing `app_id`, naming them.
    Repair orphans nothing, so it is the safe default; take it whenever the
    call is close.
  - **A stub** — so little survived that "the specific gaps" would be the whole
    build, and `/nova:edit` would be driving a full build through an atom meant
    for bounded edits. ace#2058's survivor was **1 module and 1 form of an
    intended 7**; under about a quarter of the planned modules is a usable
    line, not a law. → **`delete_app` the stub FIRST**, then `/nova:autobuild`
    fresh, and record the deleted `app_id` in the phase summary.

  **Deleting first is the whole reason this branch may reach for
  `/nova:autobuild` at all** — it is what keeps "never orphan an app" true, and
  skipping it produces exactly the duplicate ace#1504 forbids. Note that Nova's
  `delete_app` is a *soft* delete ("filters from list surfaces; recoverable
  within the returned window"), so the stub stops confusing `app-deploy` and
  the sweep but is not gone. Operator note, not ACE-verified: a soft-deleted
  app can keep its lookup tables pinned for roughly 30 days — one more reason
  to prefer repair.

**A killed Phase 3 can leave Nova state with NO Drive trace, so an empty run
folder is not evidence that nothing was built** — `list_apps` is the only
authority on that. On `poverty-graduation/20260905-1345`, `drive_list_folder`
on `3-commcare/` returned `[]` and `phases.commcare-setup` was untouched
`pending` while Nova already held `de612428-258f-4ed9-afa0-cd748e65ed84`. The
follow-up dispatch was therefore briefed *"there is no partial work to
reconcile: start clean"* — a statement that was true of Drive and false of
Nova, and the orphan is still there. **Run `list_apps` before accepting any
such claim, including one written into your own dispatch prompt by the
orchestrator.**

Live: `spark-facilitator/20260817-1610`, where the Learn build dropped
mid-language-phase. On resume `get_app` showed all 8 forms at their intended
counts — no structural repair was needed at all, and the only casualty was one
`update_translations` batch Nova had ATOMICALLY refused over a mistyped uuid,
so nothing from it had saved.

- Input: approved PDD from GDrive
- Output:
  - app JSON/CCZ files + summaries written to `ACE/<opp-name>/app-summaries/`
  - From `pdd-to-learn-app` AND `pdd-to-deliver-app`: **one `decisions.yaml` row per `[ACE]` latitude, `[FIXED]` ambiguity and (Learn) framework gap, each with `plain`** (the decisions log is the review artifact — the build memo is retired), appended via `decisions_append_rows` with `phase: 3-commcare` and the producer's own `skill` tag — derived from the SAME entry list the memo table renders (each skill's `§ Decisions Log`). This is REQUIRED, not catalogue-optional: the Phase 3 boundary fails a producer whose memo lists any latitude or ambiguity and whose skill wrote zero rows (`verify_phase_artifacts(phase='commcare').decisions`, `lib/build-phase-decisions.ts`; ace#2384 — `poverty-graduation/20260908-0510` shipped 66 rows, 0 from the app build). `pdd-to-deliver-app` may additionally append catalogue rows (`deliver-unit-count`, `one-form-per-module-workaround`, `multimedia-coverage-strategy`) when they meet the bar criterion in `skills/idea-to-pdd/SKILL.md § Decisions Log Convention`.
- **LLM-as-Judge:** NOT here any more — the evals run at **Step 1.6**, after
  the deterministic lint gate (Step 1.4) and Connect-marker coverage
  (Step 1.5) have both run, and only once the lint gate is open. Unless
  `--no-evals` was passed, Step 1.6 dispatches
  `pdd-to-learn-app-eval` for the Learn build and
  `pdd-to-deliver-app-eval` for the Deliver build. Each writes
  `runs/<run-id>/3-commcare/pdd-to-learn-app-eval_verdict.yaml` and
  `runs/<run-id>/3-commcare/pdd-to-deliver-app-eval_verdict.yaml`
  respectively. A `verdict: fail` here does not halt Phase 3 on its
  own; the Phase 3→4 gate uses the per-skill verdict files
  (`runs/<run-id>/3-commcare/pdd-to-{learn,deliver}-app-eval_verdict.yaml`
  + `app-release-eval_verdict.yaml`); the orchestrator synthesizes any
  pause-time summary from those at runtime (gate-briefs removed in
  0.13.116 — see `agents/orchestrator-reference.md § Pause Points`).

### Step 1.4: Deterministic lint gate (`nova-app-lint`) — after EVERY build and EVERY repair edit

Run once per app, right after its build returns (and after Step 1's
turn-0 check confirms the app is saved):

```bash
ACE_ROOT="${CLAUDE_PLUGIN_ROOT:-$(python3 -c "import json,os; d=json.load(open(os.path.expanduser('~/.claude/plugins/installed_plugins.json'))); print(d['plugins']['ace@ace'][0]['installPath'])")}"
node "$ACE_ROOT/node_modules/tsx/dist/cli.mjs" "$ACE_ROOT/scripts/nova-app-lint.ts" \
  --app <nova_app_id> --type learn|deliver --run-id <run-id> \
  --out "<scratch>/nova-app-lint_<app>.json" \
  --snapshot-out "<scratch>/nova-app-snapshot_<app>.json"
```

(`--run-id` is required in a run: every ACE build shares one Nova Project,
so `lookup-run-scope` blocks a bind to any table whose name lacks this run's
id, i.e. another opp's or an earlier run's table (ace#3126);
`--work <work_id>` lints unsaved private work instead of the saved app;
`--allow-preload <field_id,…>` declares a preload the brief consciously
wants; `--declared-modules "A|B"` adds the undeclared-module check.)

One call reads `get_app`, every `get_module`, every `get_form` and every
BOUND lookup table (paged to the end) server-side — none of the blueprint
enters your context — and checks, in code: the app-name rule, the Connect
type, the Deliver `section`/`module` terminology rule (including bound
lookup rows, ace#2976), every lookup bind (`auditLookupBinds`: duplicates,
whitespace in the saved value ace#2984, blank values/labels, wiped rows
ace#2978), case-list id-mapping labels vs the form's own labels (the drift
`app-release-qa` used to catch at Step 2.8), markdown-eaten choice labels,
visible questions preloaded from the case (ace#2006), Learn module display
gating (ace#3036) and post-submit navigation, the structural Connect-marker
floor, and the starter module. Exit `0` = gate OPEN (`pass` or `warn`),
`2` = blockers, `3` = a rule could not run (NOT a pass).

**The gate.** No LLM eval (`pdd-to-*-app-eval`) is dispatched for an app
until its lint exits 0. On exit 2, fix the named blockers (in Nova private
work, `save_work` → `saved: true`) and re-run the lint — that loop is
seconds per pass, where an eval-found blocker cost a ~15-minute grade per
round (smallholder-seasonal/20261015-1402: three Deliver eval passes, ~42
min, to clear a banned word in 7 lookup rows the lint names directly). On
exit 3, read the `UNABLE` line — it is a transport or partial-read problem;
re-run, never treat it as pass.

**Repair policy (applies to lint AND eval findings):**

1. **Never run a repair round on a warn.** Only a blocker (lint `fail` /
   eval `fail`) justifies editing the app. A `warn` is recorded and carried
   into the decisions log. (`kaduna-graduation/20261015-1411` spent a full
   Learn repair round on a warn to move 8.09 → 8.22.) `repairWarranted()` in
   `lib/nova-app-lint.ts` is the rule.
2. **Re-lint after every repair edit,** before anything else.
3. **If the repair touched only lint-covered surfaces** (app/module/form
   names, labels, hints, validation messages, choice labels, lookup rows,
   options sources, case-list columns, connect blocks, display conditions,
   post-submit, preloads — `LINT_COVERED_SURFACES`) **and every eval
   blocker it addressed was one the lint also reports, re-lint instead of
   re-running the LLM eval.** The eval's other dimensions did not change, so
   its previous verdict stands with the lint result attached. Any other
   surface (new or removed fields, logic, teaching content) changes what the
   eval judges → re-run the eval. `evalRerunNeeded()` is the rule.

**The snapshot — read the app once per pass (ace#3132).** `--snapshot-out`
writes everything the lint read as `nova-app-snapshot_<app>.json`, stamped
with the app's `updated_at`. Pass its path as `nova_snapshot` to every
checker dispatched below (Steps 1.5, 1.6, 1.7); each reads forms from it via
`scripts/nova-app-snapshot.ts` (`--outline` for the uuid map, `--form` for
one `get_form` response) after ONE `--check` call, instead of walking every
form through `get_app` + `get_form` again. Before P12 those re-walks were 953
of 1,254 `get_form` calls. Every write is followed by a re-lint (rule 2
below), and the re-lint rewrites the snapshot, so a checker never inherits a
pre-edit read. A `--check` that is not `FRESH` means read live, never "close
enough". Only read-backs that verify the checker's OWN write stay live —
`LIVE_READS` in `lib/nova-app-snapshot.ts` names each one.

Record each run as `phases.commcare-setup.steps.nova-app-lint-<app>`
(`status`, `verdict`, `blockers`, `warns`) in `run_state.yaml`. The script
is the authority; the Step 2.8 `app-release-qa` CCZ checks stay as the
backstop on the compiled artifact.

### Step 1.5: Connect-marker coverage (verify + auto-fix)
Invoke the `app-connect-coverage` skill **once per app** (Learn, Deliver),
**before any eval and after the Step 1.4 lint**; it edits forms, so
**re-run the Step 1.4 lint after it** (exit 0 required) before Step 1.6.
- Input: `nova_app_id` from each app summary; `nova_snapshot` from Step 1.4;
  PDD for context
- Output: `3-commcare/app-connect-coverage_{learn,deliver}.md`
  reporting before/after state per form. The Nova app on Firestore is
  mutated in place — every form's `connect` block (`learn_module` /
  `assessment` / `deliver_unit` / `task`) is set per the form's purpose.
- **Why before deploy:** Connect reads deliver units from the released
  CCZ, so missing markers stall Phase 4 silently (platform fact:
  `playbook/integrations/connect-api.md § Connect reads deliver units from
  the RELEASED build`). Fixing on the Nova side before upload avoids
  round-tripping HQ builds.
- **Why before eval:** the existing `pdd-to-{learn,deliver}-app-eval`
  judges grade Connectify wiring (25% weight). Running coverage first
  means evals score the auto-fixed app, not whatever Nova happened to
  emit.
- **Failure modes:**
  - **`blocked` (empty `entity_id`/`entity_name` on re-fetch):**
    halt Phase 3. The malformed bind will fail CCHQ's build at
    `app-release`.

    **Read the BIND, not the element text** (dimagi-internal/ace#1192).
    In the released CCZ, a *correct* deliver marker renders as **empty
    elements** — `<entity_id/>` / `<entity_name/>` — with the value
    carried by a `calculate` bind pointing at them. So "empty" judged
    from element text false-blocks every standard ACE Deliver app.
    The defect is a marker with **no non-empty `calculate` bind**;
    an empty element with a bind is correct and must pass. This
    matters most on the case-UPDATE path, where the preload-hidden-field
    pattern (§ `entity_id`, ace#1180) produces exactly that shape.
  - **Coverage dispatch can't produce an app (all 3 attempts fail):**
    **do NOT halt Phase 3.** `app-release` (Step 2.7) is the actual
    wall — its Step 6 downloads the released CCZ and greps for
    `<learn:deliver>` / `<learn:module>` element counts. Log the
    coverage skip into `run_state.yaml`, write a stub coverage
    report, and proceed to Step 2.

### Step 1.6: LLM evals (only once the lint gate is open)

Unless `--no-evals`, dispatch `pdd-to-learn-app-eval` and
`pdd-to-deliver-app-eval` — **only for an app whose Step 1.4 lint, re-run
after Step 1.5, exited 0.** Pass each eval that re-lint's `nova_snapshot`.
Each eval re-runs the lint itself (from the snapshot, no Nova reads) and takes its
standing-instruction gates (`naming_convention`, `terminology`,
`single_gating_assessment`, `learn_module_display_gating`,
`form_navigation`) from it instead of re-deriving them, so the judge spends
its time on the dimensions that need judgment. Apply the Step 1.4 repair
policy to their findings: no repair on a `warn`; after a repair, re-lint,
and re-run the eval only when `evalRerunNeeded()` says so.

### Step 1.7: Media coverage (images on the apps)
Invoke the `app-media-coverage` skill **once per app** (Learn, Deliver), or
once with `--app=both`.

- Input: `nova_app_id` per app; `nova_snapshot` per app (Step 1.4, as
  re-written by the latest re-lint); `ACE/<opp>/inputs/media/` if the opp
  supplies one; `pdd.md` for the Application Context.
- Output: images and built-in menu icons attached **in the Nova blueprint** —
  field labels, select options, module and form tiles — plus
  `3-commcare/app-media-coverage_plan-<app>.yaml` and a dated report.
- **Why before deploy:** media lives in the blueprint, and Step 2's upload is
  what carries it to HQ. Nova's `compile_app` bundles linked assets and writes
  the matching `<image>` itext itself (verified live 2026-08-27 — the asset
  landed in the released CCZ at `commcare/<sha256>.png`). Attaching after the
  upload would mean patching form XML on HQ, which is what the retired
  `app-multimedia-coverage` did and why every Nova rebuild used to lose it.
- **Why after Step 1.5:** it binds to specific fields and select options, so
  the forms must be final. Connect-marker auto-fix rewrites forms; binding
  before it would waste the work.
- **Ordering against the language layer is a non-issue.** Media attaches to a
  message slot without touching the text, and Nova's translation
  `sourceFingerprint` covers text only — verified live 2026-08-27, attaching
  and clearing media left an existing Spanish translation intact at
  `needs-review`. Unlike translation, media has no translate-LAST hazard.
- **Failure modes:**
  - **No `inputs/media/` folder:** normal and expected. The skill still applies
    built-in menu icons and generates where a question earns a picture.
  - **Generation unavailable** (Content Generator down or `--no-generate`):
    **do NOT halt Phase 3.** Supplied files and built-in icons still apply;
    the report records what was skipped. Images are an enhancement to the
    worker experience, not a Connect precondition — nothing downstream gates
    on them.
  - **A Nova attach batch is rejected:** Nova names the offending row and
    changes nothing. Fix that row and re-send the batch. If it cannot be
    fixed, drop the row and continue — see above.

### Step 1.8: App review (report-only)
Invoke the `app-review` skill **once, for the Learn/Deliver pair**, after
Step 1.7. The evals asked "was the brief built?". This asks "is it a good
CommCare app?" (hal's `commcare-app-review` §§2-5 and §9, P12).

- Input: both apps' `nova_snapshot` (re-lint first if Step 1.7 attached
  anything); the Step 1.6 eval verdicts; the PDD, read only to clear
  structural findings that are correct by design.
- Reads: one `nova-app-snapshot.ts --check` per app, then only the snapshot.
  `scripts/nova-app-review.ts` runs the code checks.
- Output: `3-commcare/app-review.md` + `app-review.json`, with every defect
  routed to **builder** (Nova), **brief** (ACE) or **platform**.
- **Never blocks and never edits.** A failure here (snapshot unreadable,
  skill error) is logged in `run_state.yaml` and Phase 3 continues to Step 2.
- New builder findings are **not filed on commcare-nova**. They go to hal as
  one `dimagi-internal/hal` issue per run, for source verification first.

### Step 2: Deploy Apps
Invoke the `app-deploy` skill.
- Input: app JSON/CCZ files from GDrive
- Output: apps uploaded to CCHQ as **draft builds** (Nova does not release
  by design — see Step 2.7)
- **Gate (review mode):** Present app deployment summary for verification
- **HQ-id stability (added 2026-04-30; premise INVERTED 2026-08-18):**
  `nova_upload_to_hq` **updates the HQ app in place**. The first upload to a
  project space creates the HQ application; every upload after that updates
  that same document and keeps its id, with `hq_app_action` reporting
  `created` | `updated`. Verified live 2026-08-18 against `connect-ace-prod`
  (`4dd0325b…` re-uploaded twice: `updated` both times, id constant,
  `remote_revision` 6 → 8, `left_behind: []`) — see
  `playbook/integrations/nova-integration.md § Uploading to HQ updates in
  place`. The original entry asserted the opposite (a fresh document with a
  new id per upload, CCHQ having no atomic update API); that is retired.

  What still holds: if Phase 3 re-uploads an app for ANY reason after the
  first deploy — XForm escape fixes, Connect-marker patches, build-rejection
  iteration — Phase 4 (`connect-opp-setup`) MUST still run against the FINAL
  post-iteration state, because the app CONTENT changed even though the id
  did not. And the id is not guaranteed immutable: if the linked HQ app is
  deleted on HQ, the call refuses with `remote_app_missing` and the next
  upload creates a fresh one. So read `hq_app_action` / `left_behind` rather
  than assuming either way, and update the ids in
  `3-commcare/app-deploy_summary.md` if they moved.
  Phase 4's `connect_create_opportunity` writes the HQ ids into the opp's
  app-wire fields at create time, and Connect's edit form does NOT expose
  those fields — so re-pointing a wired opp at new HQ ids requires
  delete-and-recreate **of the Connect opportunity** (CCC-301 will
  eventually expose `update_opportunity({learn_app, deliver_app})` and
  retire this dance). Update-in-place makes this the exception rather than
  the routine cost of a re-upload: it is now only reachable when an id
  actually moved (`remote_app_missing` → recreate), not every time Phase 3
  iterates. The orchestrator's Phase 3→4 transition MUST
  verify, per app, that `3-commcare/app-release_summary.md` `apps.<app>.released_at`
  (the owner of release state — ace#1636) is at or after that app's LATEST upload
  in `3-commcare/app-deploy_summary.md` (its `uploaded_at`, or the newest
  re-upload entry when the app was re-uploaded — `uploaded_at` alone is the FIRST
  upload, so a release cut before a re-upload would pass it), before dispatching
  Phase 4 (ace#2938).

  **Delete-and-recreate of the Connect opportunity does NOT touch a
  published labs solicitation** (platform fact:
  `playbook/integrations/connect-labs.md § A solicitation is not tied to a
  Connect opportunity`). The recovery is manual deletion in the Connect web
  UI (no delete-opportunity atom — `skills/sweep-connect/SKILL.md §
  Implementation notes`), `connect_create_opportunity` against canonical HQ
  ids, then update `connect_opportunity_id` in the current run's
  `run_state.yaml`; Phase 9 onboarding targets the new opp. A low-cost
  recovery before Phase 9 (turmeric-20260429-2330, -20260507-1733).

### Step 2.6: Generate app-test-cases.yaml

Invoke `app-test-cases` via `Skill(app-test-cases)` (or `/ace:step
app-test-cases <opp>/<run-id>` from a fresh session). **Do NOT compose
its outputs inline.** This skill's contract is multi-file: it emits a
master `3-commcare/app-test-cases.yaml` AND per-journey recipe files
(`3-commcare/recipes/journey-*.yaml`) which Phase 6's
`app-screenshot-capture` requires for pre-flight. An inline-composed
master file with no per-recipe siblings will halt Phase 6 at
pre-flight (real failure mode from turmeric run 20260509-0455). See
`agents/orchestrator-reference.md § Skill Invocation Discipline`.

- Reads: pdd-to-app-journeys.md, both app summaries, Nova blueprints
- Writes:
  - app-test-cases.yaml + recipes/journey-*.yaml under 3-commcare/recipes/
  - Appended `test-scenario-count`, `test-archetype-coverage` rows in `decisions.yaml` (merge-only; rows use `phase: 3-commcare` matching this dispatch site; bar criterion per `skills/idea-to-pdd/SKILL.md § Decisions Log Convention`).
- Halts on missing inputs or recipe-validation failure

Phase 6 shallow runs the smoke recipes; /ace:qa-deep runs them all.

This step runs **after** `app-deploy` (so the Nova blueprints are
finalized and the HQ ids are stable) and **before** `app-release` (so
the recipes are in place by the time Phase 6 needs them, and so the
journey-to-form bindings are captured against the apps as built — not a
later re-build). Nova builds are uploaded via `app-deploy`, so the
blueprint IDs we read here are the same ones the released CCZ will
carry; `app-release` is when we can no longer rebuild the apps cheaply,
so it's the natural cutoff for "the apps are now what they are."

### Step 2.65: Apply HQ-layer standing-instruction settings

Invoke the `app-hq-settings` skill. This applies the two HQ-layer
settings Nova cannot set at build time, directly on the deployed CCHQ
**draft** apps:

1. **Camera-only photo capture** (Deliver only, PDD-conditional) — adds
   `appearance="acquire"` to every image `<upload>` control so the
   on-device widget hides the CHOOSE IMAGE gallery button
   (dimagi-internal/ace#867).
2. **Grid menu display** (both apps) — sets every module's menu display
   style to grid.

- Inputs:
  - `3-commcare/app-deploy_summary.md` (HQ app ids for Learn + Deliver)
  - `1-design/idea-to-pdd.md` (whether the PDD demands camera-only capture)
  - `phases.commcare-setup.residuals[]` (the camera-only + grid entries it resolves)
  - `ACE_HQ_USERNAME` / `ACE_HQ_API_KEY` (so `run-form-walk` can overlay
    draft `form_unique_id` + `module_unique_id` — issue #108)
- Outputs:
  - `3-commcare/app-hq-settings_summary.md` (forms patched, modules
    gridded, residuals resolved, follow-ups)
  - Cleared `phases.commcare-setup.residuals[]` entries for camera-only
    + grid (removed once applied; audit trail in the summary)

**Position rationale — AFTER `app-deploy`, BEFORE `app-release`.** The
settings live on the CCHQ **draft** app document; all three atoms
(`commcare_patch_xform`, `commcare_set_menu_display`,
`commcare_set_app_menu_display`) mutate the draft
only. `app-release` (Step 2.7) is what makes the versioned build and
releases it, so the draft mutations MUST land before it — otherwise the
released CCZ carries the pre-flip (gallery-permitting, list-menu) state.
`app-release-qa` (Step 2.8) is the structural backstop that re-verifies
`appearance="acquire"` (#867) and grid from the released suite.xml + form
XML — it will BLOCK if these settings didn't take, so this step must run
first. It also runs after `app-test-cases` (Step 2.6) because that step
captures journey-to-form bindings against the apps as built, and this
step's XForm patches don't change form structure (they add an appearance
hint), so the bindings stay valid.

- **Best-effort on this initial rollout — does NOT halt Phase 3.** This step
  is newly added and not yet live-validated end to end. On ANY failure —
  `run-form-walk` reports `form_unique_id_source: 'suite_xml'` (no HQ API creds
  → draft uids unavailable, both per-form/per-module atoms reject); any
  `commcare_patch_xform` / `commcare_set_menu_display` /
  `commcare_set_app_menu_display` error; or a conflicting non-`acquire` appearance
  / unexpected `<case>` block on a form being patched (Vellum-cache guard) —
  the skill records the failure in its summary, LEAVES the affected
  `residuals[]` entry in place (un-cleared), and the agent CONTINUES to
  `app-release` (Step 2.7). Do NOT halt Phase 3. Rationale: a failed auto-apply
  degrades to exactly today's behavior — the manual-flip residual stays open and
  `app-release-qa`'s #867 check surfaces it at Step 2.8 — so a bug here is a
  no-op, never a regression. Once this step is live-validated across real runs,
  tighten to halt-on-error.

**Residual resolution.** On clean completion the skill CLEARS (removes) the
camera-only + grid `phases.commcare-setup.residuals[]` entries. Phase 6
(`qa-and-training`) treats a residual as open by its **presence** (no `status`
field), so resolution means removal — the audit trail is preserved in
`app-hq-settings_summary.md`, not in the array. Only entries whose toggle was
actually applied this run are removed; `app-release-qa` (Step 2.8)
independently re-verifies the released CCZ. If the app-root "Modules Menu
Display" grid proves to need a separate app-level flag, the skill records it as
a `follow-up` (NOT a cleared residual); the atom deliberately does not invent
that endpoint.

### Step 2.7: Release Apps
Invoke the `app-release` skill.
- Input: HQ app ids from `3-commcare/app-deploy_summary.md`
- Output: each app has a new released build; Connect's `Sync Deliver Units`
  can now read the form schema. Without this step, Phase 4
  (`connect-opp-setup`) creates the opp shell but cannot configure
  payment units (deliver-units list comes back empty).
- **Prerequisite:** the user backing `ACE_HQ_USERNAME` needs a role with
  `edit_apps` on the target project space; the standard `Admin` role
  includes it. The skill includes an empirical probe procedure for the
  underlying CCHQ endpoints — they're internal UI routes, not stable
  public APIs.
- **LLM-as-Judge:** unless `--no-evals` was passed, dispatch
  `app-release-eval` after release. Writes
  `3-commcare/app-release-eval_verdict.yaml`.

Note: the `app-test` skill was retired in the shallow/deep QA split
(0.11.10). Phase 3's QA contribution is now Step 2.6's
`app-test-cases.yaml`; the actual smoke runs happen in Phase 6
(`app-screenshot-capture`) and the deep grading runs from
`/ace:qa-deep` (`app-ux-eval`). Spec:
`docs/superpowers/specs/2026-05-04-shallow-deep-qa-split-design.md`.

Note: `training-materials` no longer runs in Phase 3. As of 0.9.0 it lives
in Phase 6 (`qa-and-training`), where it consumes the screenshots produced
by `app-screenshot-capture` alongside the app summaries.

### Step 2.8: CommCare CCZ structural smoke

Invoke the `app-release-qa` skill. This step is a lightweight,
AVD-free structural check on the just-released Learn + Deliver CCZs:
download each via `commcare_download_ccz`, parse the zip + suite.xml +
form XMLs, and verify form counts + Connect-marker presence match the
Nova blueprint. Halts loud on mismatch.

**It is the BACKSTOP, not the first line.** Everything Step 1.4's lint can
see in the blueprint (case-list label drift, display gating, casedb
preloads, assessment cardinality) is caught there, before deploy, settings
and release. A Step 2.8 blocker of a lint-covered class therefore means the
lint missed it — file it against `lib/nova-app-lint.ts` with the CCZ
evidence, so the next run catches it at build time instead of paying the
deploy → settings → release redo chain again (kaduna-graduation/20261015-1411,
case-list labels).

**Position rationale.** Prior versions of this file tried to put
`app-screenshot-capture` (a full AVD smoke walk) at the end of Phase
3 to surface recipe-authoring + AVD infrastructure failures at the
source. That move was reverted because the live AVD smoke requires a
Connect opportunity + ACE-test-user invite (Phase 4 outputs); Phase 3
is upstream of those preconditions. `app-release-qa` is a tighter
CommCare-side-only check that DOES belong here: it catches
CCZ-marker drops, form-count drift vs. Nova blueprint, and XForm
parse errors that would otherwise only surface in Phase 4's Connect
Sync Deliver Units or Phase 6's `app-screenshot-capture`. Full AVD
smoke stays in Phase 6 where Connect state is available.

- Inputs:
  - `3-commcare/app-deploy_summary.md` (HQ app ids) and `3-commcare/app-release_summary.md` (released build ids — the owner of release state, ace#1636)
  - Nova `get_app({app_id})` blueprints for each app (for the structural cross-reference)
- Outputs:
  - `3-commcare/app-release-qa_result.yaml` — structural verdict
- **Halts loud on structural mismatch.** Per
  `skills/app-release-qa/SKILL.md § Step 4`, any of:
  - Released CCZ download fails or yields non-zip bytes
  - Form count in released CCZ doesn't match Nova blueprint form count
  - Any Learn quiz form is missing `<learn:assessment>` or any Learn
    content form is missing `<learn:module>` (Nova maintainer #7
    closure: these wrappers are REQUIRED for Connect's sync)
  - Deliver form `du_poc_visit` missing `<learn:deliver>` namespace
  - XForm XML in any form fails to parse via stdlib ElementTree

  …is a `[BLOCKER]`. The skill writes a structured verdict with the
  specific mismatch class so the operator can decide whether to
  re-run `app-release` (transient build issue) or re-run
  `pdd-to-{learn,deliver}-app` (Nova emitted a structurally broken
  build).

**Why this is honest scope.** `app-release-qa` does NOT verify
the apps install + launch on a real device — that's the AVD smoke
in Phase 6 (`app-screenshot-capture`). What it DOES verify is that
the released CCZ artifact carries the structural markers Connect's
HQ→Connect sync requires. The single failure mode this catches in
isolation is "Nova built fine, validate_app passed, build released,
but a downstream consumer (Connect Sync or AVD runtime) finds the
released CCZ structurally broken" — historically the canonical
trigger for `commcare-form-patch` regressions (now removed; this
step exists in part as the structural watcher that would have caught
the form-patch over-stripping incident at Phase 3 instead of Phase 6).

### Completion

**Before you get here: `nova_app_id` is written the moment the build's FIRST
`save_work` returns `saved: true` (its `app_id`) — not at `begin_work`, which
returns `app_id: null` for a new app, and never from `get_work`'s `app.appId`,
which names an app that does not exist until that save,
and each `hq_app_id` / released build id the moment its call returns — NOT
batched into this block (ace#2412).** A Nova app and an HQ app are external,
non-idempotent objects; a phase killed between building them and reaching this
section leaves `products: null` while both apps exist, and § Step 0's resume
check then reads "a fresh run that has built nothing" and re-dispatches the
build — minting a duplicate pair. `verify_phase_products` validates an in-flight
phase for shape only (`mode: fragment`), so the incremental write passes the
fence. Full rationale: `agents/orchestrator-reference.md § Write an EXTERNAL
identifier in the step that mints it`.

**Multi-role run (Step 0.95):** the summary carries one section per role
(its apps, HQ ids, release state and verdicts, pointing into
`3-commcare/roles/<key>/` for the extra roles), the `planWorkerRoles` reason
line, and — for every role `planRoleBuilds` still lists in `todo[]` — why it is
short. A role short of a released pair means the phase is NOT `done`, and
not `partial` either: once `worker_roles` is written, `apps.roles.<key>.*.hq_app_id`
is a required handoff key, and `verify_phase_products` runs its strict check
on `partial` too. Write `blocked` naming the unbuilt role — Phase 4 cannot
create that role's opportunity without its released apps.

Write phase summary to `ACE/<opp-name>/runs/<run-id>/3-commcare/commcare-setup_summary.md`,
then write the `phases.commcare-setup` block per `agents/orchestrator-reference.md
§ Phase Write-Back Contract`. Phase 3 is a procedure doc executed by the
top-level orchestrator session inline (see § Agent Topology), so the
orchestrator owns this write. Required top-level keys on the patch:
`phases`, `last_actor`, `last_actor_at`. (0.13.116: legacy `gates.app-deploy`
flip dropped — derived from phases.commcare-setup.status + per-skill verdicts.)

**Residuals are first-class state, not build-note prose
(dimagi-internal/ace#867).** Any deferred manual step this phase records
in its summary — "needs HQ app-builder flip" (e.g. the
camera-only photo `appearance="acquire"` toggle), post-export toggles —
MUST also be written to `phases.commcare-setup.residuals[]` in the same
write-back, one entry per deferred step:

```yaml
residuals:
  - what: "camera-only photo capture — flip appearance to acquire on the Deliver photo upload question"
    where_to_apply: "HQ app builder → <deliver app> → <form> → photo question → appearance"
    verifiable_by: "app-release-qa camera-only check (image <upload> carries appearance containing 'acquire' in the released CCZ)"
    plain: "Workers can still pick a photo from the phone's gallery instead of taking one."   # optional
```

`what` / `where_to_apply` are written for the fixer. A residual a person must
decide becomes a confirm ask on the reviewer page (`lib/decisions-enrich.ts`),
and its question is taken from `plain` when present, else from `what` — so give
any residual a reviewer will see a `plain` line with no internal names
(skills, Nova, "operator review", language codes). `where_to_apply` is never
shown to a reviewer (ace#2996).

A build note alone is write-once and gets lost: on
hh-poverty-targeting/20260702-1456 the camera-only flip sat in the
build-note prose ("camera-only photo + Grid menu-display need HQ
app-builder flip"), was never performed, and Phase 6 shipped training
materials contradicting the live app. Downstream phases read
`residuals[]` as standing state (Phase 6's pre-flight surfaces open
residuals and blocks dependent training-material claims — see
`agents/qa-and-training.md § Pre-flight checklist`). Clear an entry only
after the step has been performed AND re-verified via its
`verifiable_by`.

#### Output previews (best effort — after the write-back, before you return)

Every output this phase built must end up either a doc ace-web can draw or with
one or more good screenshots (ace-web `docs/specs/2026-09-29-output-previews-design.md`,
addendum). **After** the `phases.commcare-setup` write-back above — ace-web reads this
phase's outputs from `run_state.yaml` — invoke `Skill(output-preview-capture)` with
`opp`, `run_id`, `captured_phase: commcare-setup` and the phase filter `commcare-setup`. The Learn / Deliver apps are DEFERRED here by design — their pictures come from the Phase 6 emulator walk (`app-screenshot-capture`), and the HQ form-summary fallback runs from Phase 6 on.
It photographs what ace-web's gap list still shows for this phase, looks at every
frame, and files the good ones under this phase's `previews/` folder. It **never
fails or blocks the phase**: whatever it returns, put its one line —
`previews: N captured, M gaps left (<why>)` — in the phase summary (update
`<phase>_summary.md` if it is already written) and in the text you return.

#### Verdict-gate rule for `-eval` skills (since 0.13.207)

The skills frontmatter declares which producers have a paired `-eval`
skill (`has_judge: true` rows). Three of those — `pdd-to-learn-app-eval`,
`pdd-to-deliver-app-eval`, `app-release-eval` — historically ran
`status: deferred` in `/ace:run`, meaning the phase verdict landed on
`pass` while the LLM-as-Judge content quality had not been graded.

That pattern bit Phase 2 on turmeric run 20260513-0616 — the
(then-active, since-deleted) `commcare-form-patch` over-stripping bug
shipped to a `verdict: pass` phase because nothing in the inline run
looked at the released CCZ's structural state. The lesson generalizes:
eval verdicts are not the right tool for catching CCZ-marker drops,
that's a structural assertion. The general principle holds:

**Do NOT set `phases.commcare-setup.verdict: pass` when any
`has_judge: true` skill has `steps.<skill>-eval.status: deferred`.**

**And the same for PRODUCERS: do NOT set `status: done` / `verdict:
pass` when any declared producer step in this phase was skipped or
parked** (e.g. `app-test-cases` deferred via a `remaining_steps` note —
no `3-commcare/app-test-cases.yaml`, no `recipes/journey-learn.yaml`).
A skipped producer is a bigger hole than a deferred eval: the eval
grades quality, but the producer's artifacts are load-bearing inputs
downstream (Phase 6's pre-flight hard-halts on a missing Learn smoke
recipe). If a producer step did not ship its declared artifacts, the
write-back is `status: partial` with a verdict naming the unshipped
step (e.g. `partial-producer-deferred`), and the artifact fence
(`verify_phase_artifacts`) will flag the missing required files —
including `recipes/journey-learn.yaml`, registered required in
`lib/artifact-manifest.ts` (ace#892).

**This paragraph is no longer the enforcement, and it never was.** It
shipped as ace#892's fix and did not hold: `poverty-graduation/20260905-1345`
wrote `done`/`pass` with 9 of 10 required artifacts absent, and Phases 4 and 5
ran on it (ace#2174). `update_yaml_file` now REFUSES that write outright with
`PHASE_ARTIFACTS_INCOMPLETE`, naming each missing path and its `producedBy` —
so the `partial` write-back above is not advice, it is the only other way the
phase can close. See `agents/orchestrator-reference.md § `done` is enforced at
the WRITE`.

`partial` is a **legal, terminal** phase status — `validate_run_state`
accepts it and `classify_phase_writeback` returns `ok` (terminal, not a
retry trigger), so writing it does NOT cost a phase re-dispatch. Full
enum + the three-fence table:
`agents/orchestrator-reference.md § Phase Write-Back Contract §
`partial`: a phase that shipped but parked something`. Three things a
`partial` write-back owes:

- **Name the gap in `verdict`** (`partial-producer-deferred`,
  `partial-evals-skipped`, …) and, ideally, in a `status_note`.
- **Mark the parked step** `status: incomplete` (or `partial` — a
  synonym at step level). Do not leave it `done`.
- **Still write the complete `products` block.** `partial` may park
  ARTIFACTS; it may never park the typed handoff downstream phases read
  (`apps.learn.hq_app_id`, `apps.deliver.hq_app_id` for this phase).
  `verify_phase_products` runs its STRICT check on a `partial` phase. If
  the parked producer owns one of those keys, the honest status is
  `blocked`, not `partial` — downstream genuinely cannot proceed.

(Do not write `status: complete` — it is accepted as a legacy synonym
for `done` but warns, and it is the wrong word here regardless.)

For the EVAL half, either:

- **Run the eval inline** (preferred — write the verdict to
  `<phase>/<skill>-eval_verdict.yaml` and gate the phase on its
  verdict). The orchestrator's Per-Step Eval Hook is supposed to do
  this automatically; if it didn't, the phase write-back's `status`
  should be `partial` (not `done`) and `verdict` should be
  `passed-with-deferred-evals` (not `pass`).
- **OR explicitly opt out** via a top-level `--no-evals` flag on
  `/ace:run` (operator-asserted decision), in which case the phase
  status reflects the opt-out (`verdict: partial-evals-skipped`).

The legacy `status: deferred + rationale: backfill via /ace:eval --all`
shape is still useful for opp-level retroactive grading, but it MUST
NOT coexist with `verdict: pass` in the same write-back.
Catch this in the Phase Write-Back Verifier — if any step in the
phase has `status: deferred` on a `has_judge: true` producer, downgrade
the verdict to `partial` before writing. (Pre-0.13.116 this was framed
as "flip `gates.commcare-setup` to `partial`"; gates removed —
`phases.commcare-setup.verdict` carries the same signal now.)

This rule applies to every phase agent, not just `commcare-setup`. The
canonical implementation is the Phase Write-Back Verifier procedure in
`agents/orchestrator-reference.md`; this file documents the contract
for the procedure-doc form of the agent (Phase 2 / Phase 3).
