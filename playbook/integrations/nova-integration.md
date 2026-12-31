# Nova Integration

> **Upstream repo: [`voidcraft-labs/commcare-nova`](https://github.com/voidcraft-labs/commcare-nova).** Nova ships continuously,
> so an ACE call path that has not changed in months can break because *they* shipped.
> When something that used to work starts failing — especially with an opaque error —
> run `skills/upstream-regression-triage` before concluding it needs a live probe.

## Contents

- [Status](#status)
- [Install + auth](#install--auth)
- [Migrating to plugin v2 (2026-09-27)](#migrating-to-plugin-v2-2026-09-27)
- [Resolved blockers (kept for record)](#resolved-blockers-kept-for-record)
- [ACE service identity for Nova](#ace-service-identity-for-nova)
- [ACE's surface area on Nova](#aces-surface-area-on-nova)
- [HQ domain coupling](#hq-domain-coupling)
- [Uploading to HQ updates in place](#uploading-to-hq-updates-in-place)
- [Authentication summary](#authentication-summary)
- [Plugin freshness — treat every Nova release as a compatibility update](#plugin-freshness--treat-every-nova-release-as-a-compatibility-update)
- [Operating notes](#operating-notes)
- [Gotchas](#gotchas)
- [The per-language (i18n) channel — shipped 2026-08-16/17](#the-per-language-i18n-channel--shipped-2026-08-1617)
- [The media channel — shipped by 2026-06-03, adopted 2026-08-27](#the-media-channel--shipped-by-2026-06-03-adopted-2026-08-27)
- [The fixtures (Project data table) channel — shipped by 2026-09-01, fully adopted 2026-09-06](#the-fixtures-project-data-table-channel--shipped-by-2026-09-01-fully-adopted-2026-09-06)
- [The case choices channel — shipped 2026-10-08, adopted 2026-10-08](#the-case-choices-channel--shipped-2026-10-08-adopted-2026-10-08)
- [The private-work authoring contract — shipped 2026-09-27, adopted 2026-09-28](#the-private-work-authoring-contract--shipped-2026-09-27-adopted-2026-09-28)
- [The 2026-07-31 uuid-addressing migration (read this before writing a Nova call)](#the-2026-07-31-uuid-addressing-migration-read-this-before-writing-a-nova-call)
- [What is NOT here](#what-is-not-here)
- [Related learnings](#related-learnings)

## Status

**Live — on nova plugin v2.0.0 and the private-work authoring contract
(2026-09-27; adopted 2026-09-28, see § The private-work authoring contract).**
First end-to-end smoke test on 2026-04-28. Auth history: user-scope override
2026-05-08 (voidcraft-labs/nova-plugin#9) → plugin-native `headersHelper`
2026-05-21 (voidcraft-labs/nova-plugin#11 / #13 / #16) → static-header user-scope override
again after the helper stopped receiving the env (voidcraft-labs/nova-plugin#52, ace#1629) →
**plugin v2 removed the helper entirely (voidcraft-labs/nova-plugin#64)**, so the user-scope
entry is now Nova's own documented API-key path.

Braxton (voidcraft-labs) ships Nova as a Claude Code plugin. ACE
consumes it as a sibling plugin: install once per machine, mint an
API key, and let `/ace:setup` install the user-scope `nova` MCP entry
that carries it. ACE invokes Nova through its slash commands and MCP
tools, and over direct JSON-RPC (`lib/nova-rpc.ts` + `lib/nova-work.ts`).

## Install + auth

```
/plugin marketplace add voidcraft-labs/nova-marketplace
/plugin install nova@nova-marketplace
```

**Plugin v2 has no API-key path of its own.** Its `.mcp.json` is just
`{"type": "http", "url": "https://mcp.commcare.app/mcp"}` — browser sign-in
(OAuth). Nova's docs (docs.commcare.app/mcp/api-keys) make the API-key path a
**user-scope** MCP entry to the same URL, which Claude Code prefers over the
plugin's connection:

```
# Nova's documented form — only as good as the Claude Code process env:
claude mcp add-json --scope user nova '{"type":"http","url":"https://mcp.commcare.app/mcp","headers":{"Authorization":"Bearer ${NOVA_API_KEY}"}}'
# ACE's form — a literal header, installed by /ace:setup and /ace:doctor:
claude mcp add --transport http --scope user nova https://mcp.commcare.app/mcp --header 'Authorization: Bearer <PAT>'
```

ACE installs the **literal** form: the env-expanded one fails whenever the
Claude Code process lacks `NOVA_API_KEY`, which is exactly the state ace#1629
measured (GUI-launched Claude Code, 0/53 sessions). With either form, tools
surface as `mcp__nova__*` (the plugin's own `mcp__plugin_nova_nova__*` is the
OAuth connection); the plugin's skills and architect accept both namespaces.

Setup, once per machine:

1. Sign in at `https://commcare.app/settings` as the ACE Gmail
   identity (`ACE_GMAIL_ACCOUNT` in `.env`).
2. Mint a key with Read+Write floor + the HQ scopes
   `/nova:upload_to_hq` needs.
3. Save it as `NOVA_API_KEY` in ACE's Canopy vault on canopy-web
   (agent `ace`, Settings → Credentials).
4. Run `/ace:setup --force-env`. It rewrites `.env` from the vault
   (`canopy agent env --plugin ace`),
   writes `~/.ace/env.sh` (`export NOVA_API_KEY=…`, for Bash-invoked
   scripts), appends a marker-fenced source line to the shell rc, and
   **installs or re-points the user-scope `nova` entry** via
   `scripts/doctor-nova-header.ts --heal`. (Until 2026-09-28 it did the
   opposite — it DELETED that entry on every run — which under plugin v2
   drops every session onto a human's OAuth token.) Pass `--no-shell-edit`
   to skip the rc append.
5. **Restart Claude Code** (Cmd-Q + reopen) so the MCP connection
   rebinds with the header.

`/ace:doctor` exposes five Nova-related liveness lines:
- `nova_env: NOVA_API_KEY present` (in ACE's .env)
- `nova_shell_env: NOVA_API_KEY present in shell env` (the plugin path
  is the one that matters)
- `net_nova_mcp: https://mcp.commcare.app/ → HTTP 4xx (reachable)`
- `nova_auth: ace-nova authed (POST initialize → HTTP 200)` (the key
  itself is accepted by the Nova server)
- `nova_scopes: HQ Read scope granted; an HQ key is bound in Nova
  (N HQ domain(s) visible, incl. <ACE_HQ_DOMAIN>)` — one
  `tools/call get_hq_connection`, run in the full doctor AND in
  `--preflight` (ace#174). This is the line that separates *accepted*
  from *authorized*: `nova_auth` passes on any 2xx from `initialize`,
  which a key with no `nova.hq.read` also returns. `turmeric/20260508-1951`
  halted at Phase 3 `app-deploy` with `error_type: scope_missing,
  required_scope: nova.hq.read` while `nova_auth` was green, after Phase 1
  and Step 1 of Phase 3 had already been paid for. It also catches the
  other late failure — `configured: false`, i.e. no HQ API key bound in
  Nova's settings, which `upload_app_to_hq` needs — and warns when
  `ACE_HQ_DOMAIN` is not among the project spaces Nova can see.

  **A green `nova_scopes` does NOT mean Nova is usable in THIS session,**
  and the line says so on every verdict. It is a curl from the doctor
  subprocess using the configured PAT; which credential Claude Code's own
  MCP connection bound is a different question, answered by
  `nova_header_readiness`, which OUTRANKS it. Measured on
  `bednet-check-2-visit/20260823-2210`: this exact call returned
  `configured: true` while the in-session connection was unusable.

**Nova's list of reachable HQ spaces is stored, not live.** `get_hq_connection`'s
`available_domains` is the `approved_domains` set Nova saved when the HQ key was
entered (voidcraft-labs/commcare-nova `lib/db/settings.ts`), so a project space the
key's user joins later — every clone's new HQ space — is missing until someone
presses **Refresh** on the CommCare HQ card at `https://commcare.app/settings`
(`refreshDomainsAction` → `refreshApprovedDomains`). It is a browser-session
action only; no MCP tool or API key can trigger it. Measured 2026-10-08:
`connect-ace-spark` was visible to ace@'s own HQ key (`/api/user_domains/v1/`) but
absent from Nova's list, which otherwise matched it exactly.

**ACE presses that Refresh itself, headless** (owner directive 2026-10-08 — ACE has
its own Google login and must never pop a window on the operator's machine):
`scripts/nova-refresh-hq-domains.ts --domain <space>` reads `get_hq_connection`,
and only if the space is missing signs in to `https://commcare.app` as ace@
(Google account from `config/agent.json`, password from `ACE_GOOGLE_PASSWORD` in ACE's Canopy vault,
persistent profile `~/.ace/nova-google-profile`), presses Refresh, and re-reads.
Exit 0 = listed; 3 = still missing (the HQ key's user is not a member — a
refresh cannot fix that); 2 = stopped on a named Google challenge (`google-2fa`,
`google-verify-identity`, `google-browser-not-secure`, …) → only then does the
operator press Refresh by hand. Headless Google sign-in quirks the script
encodes: the email field is `#identifierId`, wait for it visible + ~2s, type with
`pressSequentially`, click Next by role, password is `input[name="Passwd"]`.
Decision logic: `lib/nova-hq-refresh.ts` (*enforced:* `test/lib/nova-hq-refresh.test.ts`,
which also fails if the script ever gains a non-headless mode). Wired into the
partner-workspace preflight (`agents/ace-orchestrator.md`), `commcare-setup`'s
missing-domain branch, and doctor's `nova_scopes` remediation.

The Nova MCP server is hosted by voidcraft at `mcp.commcare.app`;
ACE doesn't run a Nova MCP itself.

## Migrating to plugin v2 (2026-09-27)

```
/plugin marketplace update
/plugin update nova
/ace:update
/ace:setup --force-env      # installs the user-scope nova entry with the PAT
# then Cmd-Q Claude Code and reopen so MCP rebinds
```

Check with `/ace:doctor`: `nova_header_readiness` must read
`static-header-override` (or `key-in-claude-env` for Nova's env-expanded
form). `plugin-connection-is-oauth-only` means no entry exists and the session
is on whoever last signed in at a browser.

The pre-1.1.0 advice to *remove* the user-scope entry is RETIRED: under v2
removing it is how you opt OUT of API-key auth.

## Resolved blockers (kept for record)

Five blockers landed and were cleared between 2026-04-27 and
2026-05-21. Listed here for continuity — none active.

- **OAuth allowlist on Nova's side (2026-04-27 → cleared 2026-04-28).**
  Nova's Google OAuth client originally only allowlisted the operating
  Workspace's primary domain. Adding the secondary domain that the
  ACE Gmail identity lives under unblocked sign-in at the Nova
  boundary. Now moot under API-key auth.

- **Workspace 2FA policy (2026-04-28, brief).** With the Nova
  allowlist fixed, Google briefly blocked the ACE Gmail sign-in
  with *"Your sign-in settings don't meet your organization's 2-Step
  Verification policy."* Resolved by adjusting the Workspace 2FA
  enforcement scope so the ACE service account is exempt. Now moot
  under API-key auth.

- **Refresh-token cascade across concurrent worktrees
  (voidcraft-labs/nova-plugin#9, cleared 2026-05-08).** Two ACE
  worktrees on one Nova/Google identity tripped a `deleteMany`
  cascade in `@better-auth/oauth-provider`'s
  `handleRefreshTokenGrant`: when worktree B presented a stale
  refresh token (after worktree A had just rotated it), the
  provider treated the stale presentation as theft-detection and
  wiped every `(userId, clientId)` refresh row — including the
  fresh one A had just gotten. Both worktrees forced through
  interactive OAuth every ~30 minutes. Resolved by Nova shipping
  API-key auth at the same MCP URL — no rotation, no cascade.

- **Plugin didn't expose server-side PAT auth at first
  (voidcraft-labs/nova-plugin#11, cleared 2026-05-21).** The Nova
  server accepted bearer auth before the plugin's `.mcp.json` knew
  how to send it. ACE's workaround was a user-scope MCP override at
  the same URL that carried `Authorization: Bearer ${NOVA_API_KEY}`
  as a literal header; Claude Code's URL-dedup picked the override
  over the plugin's OAuth-mode entry. Cleared by v1.1.0's
  `headersHelper` reading `NOVA_API_KEY` from the process env.

- **Subagent identity divergence under the override
  (voidcraft-labs/nova-plugin#13, cleared 2026-05-21).** Dispatched
  subagents (Nova architect autonomous) didn't inherit the level-0
  user-scope override and fell back to the plugin's OAuth-mode entry,
  authenticating as a different Nova identity — producing apps that
  `upload_app_to_hq` (running at level-0 as the override identity)
  couldn't see. Structurally fixed by moving the PAT into the
  plugin's own MCP entry: subagents inherit the plugin entry from
  the same process env, so they read the same `NOVA_API_KEY` and
  authenticate as the same identity as level-0.

- **No `Authorization` header reaches Nova on Claude Code 2.1.238+, so
  #11 and #13 are only conditionally cleared
  (voidcraft-labs/nova-plugin#52, open, hit live 2026-08-23/24 on
  `spark-facilitator/20260820-0817`).**

  > **MECHANISM CORRECTED 2026-08-25 — read this before the narrative below.**
  > This entry originally attributed the failure to *a stored OAuth credential
  > outranking the `headersHelper` PAT*. That was **DISPROVED** by the client
  > logs in voidcraft-labs/nova-plugin#52's third correction: `Successfully retrieved 0
  > headers from headersHelper` followed by `No access token in storage` —
  > there was no stored token to outrank anything. The real cause is that
  > Claude Code **2.1.238** changed what environment `headersHelper` receives
  > at interactive-session connect time; nova's helper reads `$NOVA_API_KEY`
  > from that env and takes its `else printf '{}'` branch, so no header is
  > sent and the client correctly begins an OAuth cascade. **0 of 53 sessions
  > on 2.1.238+ ever sent a header** (32/32 did on 2.1.237). canopy's helper,
  > which reads a token *file*, is unaffected in the same sessions — that is
  > the control.
  >
  > Everything the narrative below says about *symptoms* still holds; what it
  > says about the *cause* and the `Clear authentication` remedy does not.
  > The fix is the static-header override, installed automatically by
  > `nova_header_readiness --heal` (`bin/ace-doctor`, ace#1769). Both mechanisms write the same
  `Authorization` header, and if Claude Code already holds an OAuth
  token for `mcp.commcare.app` that token wins — `NOVA_API_KEY` set or
  not. The session then answers **normally, about a different account**:
  `get_lookup_tables` returned `App not found` for an app built the day
  before, and `get_hq_connection` returned `scope_missing:
  nova.hq.read`. That is #13's symptom verbatim, which #13 closed as
  structurally impossible on the PAT path — it isn't, it is impossible
  only when no OAuth token exists.

  **The scope is the tell, not the identity.** Identity alone can look
  like coincidence; a credential missing a permission the PAT
  demonstrably has cannot be the PAT:

  ```
  in-session  get_hq_connection → scope_missing: nova.hq.read
  curl + PAT  get_hq_connection → configured:true, connect-ace-prod present
  ```

  **Three things that do NOT fix it, in the order you will try them:**
  1. *Restarting Claude Code* — the stored token is re-presented, so the
     wrong principal comes straight back. Cost us two sessions.
  2. *`/mcp` → nova → **Authenticate*** — mints a NEW OAuth token. If you
     sign in as the right account the identity now matches and it looks
     fixed, but `get_hq_connection` still returns `scope_missing`,
     because you are still on OAuth. This is the trap.
  3. *Anything that checks the PAT* — `/ace:doctor`, `nova_env`,
     `nova_shell_env`, `nova_needs_auth_cache` all report green. The PAT
     is fine; it simply is not the credential in use.

  **The fix is the static-header override, then RESTART — NOT `/mcp` →
  `Clear authentication`.** (Corrected 2026-08-25; see the banner at the top
  of this entry. `Clear authentication` was the documented remedy for three
  days and is a **no-op by construction** here: it removes an OAuth token but
  restores no credential, so with no header the session immediately re-prompts
  OAuth and the operator loops.) Run `/ace:doctor` — `nova_header_readiness`
  installs and re-asserts the override — or by hand:

  ```
  claude mcp add --transport http --scope user nova https://mcp.commcare.app/mcp \
    --header "Authorization: Bearer $NOVA_API_KEY"
  ```

  This bypasses the helper entirely, so the 2.1.238 env change cannot reach
  it. Then Cmd-Q and reopen — MCP subprocesses only rebind at startup, which
  is why the probe still reports `fail` after healing. Do not re-authenticate
  afterwards.

  **Verify with two calls, never one.** `list_apps` alone is not enough:
  step 2 above passes it while still on OAuth.

  ```
  list_projects      → must be the PAT's project, not a human's
  get_hq_connection  → must be configured:true (proves PAT, not OAuth)
  ```

## ACE service identity for Nova

Under API-key auth, the bearer is identity. ACE's `NOVA_API_KEY`
points the entire fleet (every worktree, every operator's machine
that re-runs `/ace:setup`) at one Nova-side identity, which is the
account that minted the key (the ACE Gmail identity). All Nova
state — apps, HQ binding, settings — lives under that one user.

Rotating the key: regenerate at `commcare.app/settings`, update
`NOVA_API_KEY` in ACE's Canopy vault, then `/ace:setup --force-env` on each
machine. The user-scope override is re-registered with the new
bearer.

The plugin's OAuth path is still available for human-at-a-browser
use (one user, one Claude Code session, no concurrent sessions).

**ACE does not CHOOSE that path — but it can silently END UP on it,
and then ACE's service identity becomes whichever human last signed
in at a browser.** That is voidcraft-labs/nova-plugin#52 above, and it is the single
most expensive Nova failure mode ACE has hit, precisely because every
call keeps succeeding. If you are ever unsure which identity a session
is on, `get_hq_connection` answers it in one call: `configured: true`
means the PAT, `scope_missing: nova.hq.read` means OAuth.

## ACE's surface area on Nova

Three skills consume Nova directly:

| Skill | Slash command | Purpose |
|-------|---------------|---------|
| `pdd-to-learn-app` | `/nova:autobuild "<brief>"` | Build the Learn app from a brief composed off the PDD |
| `pdd-to-deliver-app` | `/nova:autobuild "<brief>"` | Build the Deliver app |
| `app-deploy` | `/nova:upload_to_hq <app_id> <ACE_HQ_DOMAIN>` | Push both apps to the named HQ project space |

ACE also edits Nova apps from its OWN session after the architect returns
(Connect markers in `app-connect-coverage`, media in `app-media-coverage`,
registers in `pdd-to-deliver-app § Step 4f`, the Learn result labels in
`pdd-to-learn-app § 4c`). Every one of those is a private-work edit and must
be SAVED — see § The private-work authoring contract.

Helpful read-only commands:
- `/nova:show <app_id>` — blueprint summary; useful for cross-checking
  Nova's output against the PDD before writing the app summary.
- `/nova:list` — 10 most recently updated Nova apps, for human
  inspection / debugging.
- `/nova:edit <app_id> "<instruction>"` — targeted edit in private work,
  saved as a checkpoint; ACE does not call this in the default flow but
  it's the right tool for hot-fixing a specific form/module without
  rebuilding the whole app.

Inputs Nova **does not** accept:
- File paths or attachments. The brief is the entire description
  string passed to `/nova:autobuild`.
- A markdown PDD as-is. ACE composes a focused, archetype-aware brief
  from the PDD's Learn or Deliver spec section; pasting the whole PDD
  is wasteful and dilutes Nova's signal.
  (`/nova:upload_to_hq` DOES take a per-call HQ domain as a trailing
  argument — see `## HQ domain coupling` below.)

## HQ domain coupling

Since the voidcraft-labs/nova-plugin#12 release, `/nova:upload_to_hq`
takes the **target project space as an explicit trailing argument**:
`/nova:upload_to_hq <app_id> <domain>`. The underlying tool is
`upload_app_to_hq({ app_id, domain })`; ACE always passes `domain`.
Naming the space IS the upload confirmation, so Nova goes straight to
the upload — no interactive prompt, no `get_hq_connection` round-trip,
no confirmation line to watch. This is the clean path for hands-off
automated runs, and it makes a multi-space HQ API key safe (Nova no
longer guesses which of several reachable spaces to use).

ACE's contract:

1. `.env` declares `ACE_HQ_DOMAIN` (the HQ project space every upload
   targets) and `ACE_HQ_BASE_URL` (defaults to
   `https://www.commcarehq.org`). ACE's Canopy vault sets
   `ACE_HQ_DOMAIN` per deployment.
2. The HQ API key is generated under the ACE Gmail identity at
   `<ACE_HQ_BASE_URL>/account/api_keys/` and stored as `ACE_HQ_API_KEY` in
   ACE's Canopy vault. The key only
   needs to *reach* `ACE_HQ_DOMAIN` — it may be scoped to several
   spaces.
3. The operator pastes that HQ key into Nova's settings page once.
4. Phase 3's `Step 0b` pre-flight calls `get_hq_connection` and halts
   unless `ACE_HQ_DOMAIN` appears in the returned `available_domains`.
5. `app-deploy` / `app-release` pass `<ACE_HQ_DOMAIN>` on every
   `/nova:upload_to_hq` call. If the key can't reach it, Nova returns
   `error_type: domain_not_authorized` with the list of reachable
   spaces — `app-deploy` surfaces that as a `[BLOCKER]` rather than
   uploading to an unintended space.

## Uploading to HQ updates in place

**`upload_app_to_hq` is idempotent on the HQ application document.** The first
upload of a Nova app to a project space CREATES the HQ application; every
upload after that UPDATES that same document and keeps its id. The result says
which happened:

| field | meaning |
|---|---|
| `hq_app_action` | `created` on the first upload to the space, `updated` after |
| `hq_app_id` | stable across updates — this is the id Phase 4 wires into Connect |
| `deployment.remote_revision` | HQ's own revision, advances on each update |
| `deployment.left_behind` | superseded HQ app id(s). Normally `[]` |

Verified live 2026-08-18 against `connect-ace-prod`: Nova app `4dd0325b…`
(already linked to HQ `c0d7027316bc46f8b4fdf4b47fd8d90b` at
`pushed_revision: 10`) re-uploaded twice returned `hq_app_action: "updated"`
both times, held the same `hq_app_id`, advanced `remote_revision` 6 → 8, and
returned `left_behind: []` each time.

**This retires ACE's previous belief** that "CCHQ has no atomic app-update API,
so every `upload_app_to_hq` creates a fresh HQ application document." That
premise drove three things that are now wrong: an orphan cleanup on every
re-upload, an `hq_app_id_history` chase in `app-release`'s build-rejection
loop, and the Phase 3→4 HQ-id-stability warning in `agents/commcare-setup.md`.
All three are corrected; the `left_behind` cleanup survives as a defensive
branch, not the expected path.

**The id is still not immutable.** If the linked HQ app is deleted on HQ, the
call refuses with `remote_app_missing`; uploading again then creates a fresh
one. So read `hq_app_action` and `left_behind` rather than assuming stability
in either direction.

**Creating a NEW app needs a permission that updating does not appear to.** On
2026-08-18 two fresh Nova apps uploading to `connect-ace-prod` for the first
time both failed with:

```
error_type: hq_upload_failed
message: Your CommCare HQ account can't create apps in this project space.
         Ask an administrator there for the Edit Apps permission.
```

…while the update path against an already-linked app succeeded in the same
session with the same key. Tracked as an ACE issue; if Phase 3 `app-deploy`
halts on `hq_upload_failed` for a brand-new app, this is the first thing to
check (the HQ role behind Nova's stored HQ API key, on `ACE_HQ_DOMAIN`).

**Two distinct keys.** Don't conflate them:
- `NOVA_API_KEY` (`sk-nova-v1-…`) authenticates **ACE → Nova**. Lives
  in ACE's Canopy vault as `NOVA_API_KEY`. Read by the user-scope
  MCP override.
- HQ API key (UUID) authenticates **Nova → CommCareHQ**. Lives on
  Nova's settings page (server-side). Generated under
  `<ACE_HQ_BASE_URL>/account/api_keys/`.

Rotating the HQ key follows the same shape: regenerate at
`<ACE_HQ_BASE_URL>/account/api_keys/`, update `ACE_HQ_API_KEY` in
ACE's Canopy vault, then re-paste into Nova settings.

## Authentication summary

| Surface | Auth |
|---------|------|
| Nova web app | Google OAuth (sign-in with Google, ACE Gmail identity) |
| Nova MCP (ACE path) | Long-lived API key (`sk-nova-v1-…`) in a literal `Authorization` header on the user-scope `nova` MCP entry `/ace:setup` installs (plugin v2 has no helper) |
| Nova direct JSON-RPC (ACE scripts) | Same key, read from `.env` / `~/.ace/env.sh` by `lib/nova-rpc.ts` |
| Nova MCP / plugin v2 bundled connection (human path) | Real OAuth 2.1 (RFC-compliant DCR) — Braxton: "yank a client and the next call from it 401s instantly" |
| HQ upload (downstream of Nova) | HQ API key from `account/api_keys/`, scoped per project space |

There's no ACE-side service account on Nova — the API key is bound
to the ACE Gmail identity (`ACE_GMAIL_ACCOUNT`) at mint time.

### The upload's compatibility probe: `unverified` is a refusal, and it is Nova's own HQ call

`upload_app_to_hq` re-runs `check_project_space_compatibility` immediately
before any remote write and refuses with `project_space_incompatible` when a
required capability is `missing` **or `unverified`** (Nova
`content/docs/project-space-compatibility.mdx`: "Couldn't confirm … Nothing is
sent"). For a Connect app the one required capability is `commcare-connect`
(HQ toggle `commcare_connect`). The probe
(`voidcraft-labs/commcare-nova` `lib/commcare/client.ts`
`probeHqProjectSpaceCompatibility` / `probePrivateFeatureFlag`) makes two
calls with the HQ key stored in **Nova's Settings**: `GET
/api/user_domains/v1/?limit=100` (target must be listed) and the same with
`&feature_flag=commcare_connect`. Any non-200, malformed body or 5 s timeout
(`HQ_PROJECT_SPACE_COMPATIBILITY_PROBE_TIMEOUT_MS`) settles to `unverified`.

Two things that are not guessable:

- **`get_hq_connection` makes no HQ call.** It returns stored settings
  (`getCommCareSettings` → `approved_domains`), so `configured: true` and a
  domain list say nothing about whether the stored key still works — and the
  list is a snapshot (on 2026-10-05 it lacked `connect-ace-spark`, which the
  same HQ user could already see).
- **`unverified` on every space at once = Nova's stored-key path, not the
  space.** Observed 2026-10-05 ~18:40–20:40Z (ace#2704): `unverified` on
  `connect-ace-prod` AND `auto-connect-master` for both spark-facilitator
  apps, while the identical two calls with ACE's own key
  (`npx tsx scripts/probe-hq-connect-flag.ts <domain>`) returned 200 in
  ~300 ms with `connect-ace-prod` in both lists. Nova's code had not changed
  since 2026-10-04 02:46Z (#704–#707) and the same Deliver app uploaded at
  12:59Z, so the window points at the runtime path (stored key / Nova→HQ
  transport), not a Nova release. Remedy: operator re-saves the HQ API key
  in Nova Settings and retries. Text-only interim: `commcare_patch_xform`
  on HQ (app-deploy Step 3 § `project_space_incompatible`).

## Plugin freshness — treat every Nova release as a compatibility update

Braxton's standing ask (2026-08-02, ace#1165): **do not judge a Nova plugin
release optional from its version number.** Refresh, then restart.

```
/plugin marketplace update
/plugin update nova
# RESTART Claude Code (Cmd-Q + reopen) whenever the MCP tool surface changed —
# /reload-plugins does NOT respawn MCP connections.
```

**What actually goes stale — the distinction that decides how you debug this.**
The plugin declares an **HTTP** MCP server (`https://mcp.commcare.app/mcp`), so
the **tool surface is served live and does not ship in the package**. Verified
2026-08-02: `get_app_hq_feature_flags`, released in plugin 1.14.0, both loaded
*and* returned a real result from a 1.13.0 install. A new Nova tool is callable
from an old plugin.

What *does* ship in the package is the command/skill/agent layer —
`/nova:autobuild`, `/nova:upload_to_hq`, `nova-architect-autonomous`, and their
prompt guidance. So a stale plugin does not hide tools; it **silently runs an
older Nova workflow** (1.14.0's automatic HQ feature-flag check at final handoff,
for instance, simply does not happen) and carries prose describing retired tools
and argument shapes into an architect dispatch. Nova validates every mutation
before saving, so this fails closed rather than corrupting an app — but the
error looks arbitrary, especially when the same ACE workflow worked last run.
That is `commcare-setup` Step 0c's symptom with a nameable cause.

**Checked automatically:** `/ace:doctor` emits `nova_plugin_current` (WARN when
stale), and Phase 3 Step 0a reads it before dispatching the architect. Standalone:

```
bin/ace-nova-check   # UP_TO_DATE <v> | UPGRADE_AVAILABLE <old> <new> | NOT_INSTALLED | ERROR <why>
```

**Do not "improve" this into a commit-SHA comparison.** That was the first
implementation, and it is wrong here for two independent reasons.

**It solves a problem Nova doesn't have.** canopy's checker compares SHAs
because `canopy version bump` picks `max(local, origin/main)+1`, so two PRs off
the same base can both merge claiming the same number (`0.2.369` shipped twice,
40 seconds apart) — a reusable label can't be a freshness key. Nova is
hand-released by its maintainer, one commit per version, monotonic. The version
IS the correct key here; reaching for a SHA was importing canopy's fix for
canopy's pathology.

**And the SHA is unusable for this plugin anyway.** `nova@nova-marketplace` is
installed from a **`source.url` repo** (`voidcraft-labs/nova-plugin`) named in
the marketplace manifest, rather than living inside the marketplace repo — and
for that install shape the recorded `gitCommitSha` is **frozen at first install
and never rewritten.** Measured 2026-08-02: the entry read `version: 1.14.0`,
`installPath: …/1.14.0` and a fresh `lastUpdated`, while `gitCommitSha` was
still `5d1842bd` — whose own `plugin.json` says **1.0.0**, 22 commits and 14
releases back, matching `installedAt: 2026-05-01`.

**This is not general Claude Code behaviour**, and the distinction matters if
you ever write this check for another plugin. Measured across every plugin
installed on this machine, 2026-08-02:

| install shape | plugins | recorded `gitCommitSha` |
|---|---|---|
| marketplace-hosted (`source` is the marketplace repo) | canopy, ace, hal, eva, ada | matches `origin/main` **exactly**, 5/5, moves on every update |
| `source.url` (a separate repo named in the manifest) | nova, superpowers | **frozen near first install**, 2/2 |

`superpowers` is the confirming second case, and it is worth reading because it
shows the same defect on a plugin nobody here maintains: its registry entry
records `e7a2d16` (committed 2026-04-30) with `lastUpdated: 2026-07-24`, while
the marketplace manifest pins `source.sha: 44c9b2d…` — which IS current `main`.
So the registry's SHA disagrees with the SHA the plugin was actually installed
at. **Where a `source.url` entry carries a `source.sha`, that manifest pin is
the truthful pointer; the registry's `gitCommitSha` is not.**

So a SHA compare here reports "stale" on a current install, permanently, with no
operator action able to clear it — and a gate that cries wolf gets ignored.

The probe therefore compares versions, reading the local one from the
**installed cache dir's own `.claude-plugin/plugin.json`** rather than the
registry's metadata. Locked by `test/scripts/ace-nova-check.test.ts`.

## Operating notes

- **No API costs from Nova.** The build runs through the user's local
  Claude Code session; Nova's MCP server hosts the tool surface but
  the LLM is yours. Storage on Nova's side is "$0.00001 GCP-tier"
  per Braxton.
- **App lives on Nova until uploaded.** A built app stays in Nova's
  storage as a durable record (`/nova:list`, `/nova:show`). HQ only
  receives a copy when `/nova:upload_to_hq` runs.
- **Nova saves are atomic; edits are staged.** Each `save_work` commits one
  validated batch or nothing. Don't rebuild a whole app to add one form —
  that's what `/nova:edit` (private work + checkpoint save) is for.

## Gotchas

- **Whole-app stall: a whole-app call cut off after minutes is an upstream
  regression until shown otherwise — do not retry it** (ace#3717).
  *Symptom:* `upload_app_to_hq`, `check_project_space_compatibility` or
  `compile_app` on one app dies with undici `terminated` (`other side
  closed`) or a timeout after 4+ minutes, while small calls answer. Instance:
  voidcraft-labs/commcare-nova#1010 (deployed 2026-12-14) made whole-app
  analysis quadratic on apps with case selections and child links; ACE's
  22-form Deliver app was cut off at 411–618 s and ACE retried for ~12 hours,
  each attempt holding a Nova instance ~10 minutes. Fixed in #1017; the same
  check took 10.2 s on 2026-12-16. *Regression vs load:* time the same
  read-only `check_project_space_compatibility` on a SMALL app — fast (≤ 60 s)
  means the slowness is this app's size (regression, file upstream with both
  timings); slow too means Nova is loaded or down (wait, re-check).
  *Enforced:* `lib/nova-whole-app-stall.ts` classifies it as
  `NOVA_WHOLE_APP_STALL`, allows one retry, runs that discriminator and halts
  with an issue body (`scripts/nova-whole-app-call.ts`; `withNovaRetry` never
  retries it; `test/lib/nova-whole-app-stall.test.ts`). Between processes,
  `lib/nova-upload-ledger.ts` counts the failures of one identical upload
  inside `novaRpc` and refuses the third without a tested cause
  (`NOVA_UPLOAD_REPEAT_REFUSED`, helper exit 4; quick service errors reopen
  after 20 minutes, doubling to a day; record per machine in
  `~/.ace/nova-upload-ledger/`; `test/lib/nova-upload-ledger.test.ts`). It
  does not see the bound MCP tool, unless its failure is reported with
  `--after-error`. The canary is
  `/ace:doctor`'s `nova_whole_app_latency` (`scripts/probe-nova-latency.ts`,
  WARN > 60 s, FAIL > 180 s). Config, per-machine `.env` local-only block:
  `ACE_NOVA_LATENCY_APP_ID` = a large app ACE can view with case selections +
  child links (on ACE's own machines, the Coach Deliver app from the incident),
  `ACE_NOVA_SMALL_REF_APP_ID` = a small app for the discriminator (unset →
  `get_hq_connection` as a weaker baseline). Unset canary key → INFO "not
  checked", never a PASS.

- **The user-scope `nova` entry IS the key path — never remove it to "fix"
  auth.** Since plugin v2 the bundled connection is OAuth-only, so with no
  user-scope entry every Nova call answers as whoever signed in at a browser,
  typically without `nova.hq.read`. `nova_auth` (a curl with the PAT) still
  passes in that state because it never touches Claude Code's connection;
  `nova_header_readiness` is the probe that reads the entry and says
  `plugin-connection-is-oauth-only`. `nova_scopes` sits on the other axis:
  it says what the configured key is ALLOWED to do, and is deliberately silent
  about what this session bound.

- **Nova's documented `${NOVA_API_KEY}` header needs the key in Claude Code's
  OWN env.** If you install Nova's env-expanded form instead of ACE's literal
  one and Claude Code was launched without the key, Nova answers 401 (API keys
  never fall back to OAuth). `nova_header_readiness` reports
  `env-expanded-header-unset` and `/ace:doctor --heal` rewrites it literal.

- **Open upstream bugs (2, both filed 2026-08-13).** Neither halts a run;
  both silently degrade what Phase 3 can express.
  - `voidcraft-labs/commcare-nova#458` — on a **followup form**, a
    `case-ref` part addressing a property of that form's OWN case type is
    rejected with *"This expression does not survive Nova's canonical
    identity parse and print round trip"*. Observed across four expression
    shapes, two properties and three slot kinds (`validate`, `hint`, and
    the Connect `deliver_unit` `entity_id`/`entity_name`); `field-ref`
    parts round-trip fine in the same slots. This makes
    `pdd-to-deliver-app` § `entity_id`'s mandated case-UPDATE pattern
    (`#case/entity_key`) unexecutable as written. **Workaround:** add
    always-relevant hidden fields bound to the case properties you need
    (each needs `default_value: ''` or it is rejected — the preload then
    wins over the seed), and read them with ordinary `field-ref` parts.
    ACE-side tracking: ace#1180.
  - ~~`voidcraft-labs/commcare-nova#459`~~ — **CLOSED NOT_PLANNED
    2026-08-16, and DISPROVED. This was never a Nova bug.** Kept here
    because ACE shipped the wrong root cause into every architect brief
    for three days, and the correction is the useful part.

    What we claimed: Nova truncated tool payloads in transport before the
    tool saw them, surfacing as `InputValidationError: could not be
    parsed as JSON`, with an unclean threshold (~5 KB, then 1.9 KB).

    What upstream found: **the payloads never reached Nova.** That error
    string does not exist anywhere in Nova's stack — it is Claude Code's
    own client-side error, raised when the model's streamed tool-call
    arguments fail `JSON.parse` locally, *before any HTTP request is
    made*. Nova's request logs for 2026-08-10 show zero malformed-body
    failures and payloads up to **23.4 KB returning 200** — including
    7-8 KB calls from ACE's own batch workaround, already above the
    ceiling we thought we were avoiding. There is no size limit on
    Nova's input path, which is also why Nova could not have returned a
    "payload is N bytes, limit is M" refusal: there is no limit to name.

    Why it LOOKED like truncation: the harness echoes only the first
    ~200 chars of the received input in that error, so any larger payload
    reads as "cut mid-string" by construction. Two harness-side causes
    fit the inconsistent threshold — the generation being cut mid-call,
    and a deferred tool's schema dropping out of context after
    compaction (typed params then arrive as unparseable strings). The
    byte count the error reports is the RECEIVED length, so comparing it
    to the intended payload size distinguishes the two.

    **What this changes for ACE:** stop pre-batching `add_fields`
    defensively. The ~5-fields-per-call cadence guarded a limit that does
    not exist and cost real turns against the architect's 250-turn budget
    (one 51-field form burned ~20 batches). Send the natural batch; treat
    the error as a RECOVERY trigger — shrink and retry — not a planned
    cadence. Nova commits each batch atomically, so "nothing partially
    persisted" holds by construction and a retry cannot double-write.
    The receipt-checked verify-then-retry rule stays: it was always
    justified independently of this bug.

    The trilingual pressure that made this bite is gone regardless —
    per-language label support shipped upstream in #465/#466/#467, so
    labels no longer stack English + Chichewa + Tumbuka into every
    string. ACE-side tracking: ace#1181.

- **Notable capabilities (nothing upstream currently BLOCKS a run).** The
  two bugs above degrade expressiveness rather than halting. Counts of
  "N of M filed issues closed" are deliberately not kept here — they go
  stale silently and did (this line previously claimed 16 of 18 closed
  with the remainder being feature requests, while
  `voidcraft-labs/nova-plugin#25` — `create_app` (since removed, voidcraft-labs/commcare-nova#693) failing 100% — was open
  and is not a feature request). Check the tracker.
  - `update_form` with nullable properties (e.g. `connect: null`)
    correctly clears on disk.
  - Autonomous architect has all case-list-config tools
    (`add_case_list_columns`, etc.) — multi-module builds self-resolve
    validation errors without ACE-side patching.
  - XForm entity-encoding handles `<`/`>`/`&` in labels.
  - Connect block IDs enforced to 50-char limit at save time.
  - PAT auth eliminates OAuth token rotation; turn cap is 250;
    return message reliably includes `**App Name** (app_id)`.
  ACE-side defensive checks (`app-connect-coverage`, `app-release` CCZ
  verification, `commcare-setup` turn-0 retry) remain as safety nets
  but should not fire in normal operation.

- **`learn_module.time_estimate` is HOURS, not minutes — upstream's own
  description is wrong.** The live schema still reads *"Estimated
  minutes to complete the module's content"* on both `configure_connect`
  and `update_form` (re-confirmed 2026-07-31), but the value renders in
  Connect as hours. Author it as hours. Upstream:
  voidcraft-labs/nova-plugin#36. Do not "correct" ACE's skill text to
  match the upstream string — the string is the bug.

- **Do not rely on `random()` for per-attempt variation on a device; seed
  from the clock instead (ace#3368).** Nova accepts `random()` and its preview
  varies it (`get_authoring_guide topic=expressions functionName=random`
  answers `random(). Forms: 0 arguments.`; five `evaluate_form` calls gave five
  different orders). On a leased CommCare 2.64.0 emulator, a Learn assessment
  that picked one of three answer orders per question from a hidden seed
  `default_value: round(random() * 1000000)` showed the SAME order on two
  consecutive attempts (same user, a new form session each time; run
  `smallholder-seasonal/20261101-1504`). After changing the seed to
  `number(format-date(now(), '%H%M%S'))` and re-releasing, the third attempt
  differed on both questions. Evidence is those three observed attempts only;
  two attempts is thin and CommCare's `random()` source was not read, so the
  cause is unconfirmed — the clock seed is the pattern that was observed to
  work. A preview that varies is not evidence that a device varies.

## The per-language (i18n) channel — shipped 2026-08-16/17

Nova shipped a real translation channel over that weekend. Verified live
against `tools/list` on **2026-08-17**: **95 tools, up from 81 on
2026-08-14** — the date ACE checked and found zero language surface, which
is why ACE spent three days building English-only UIs (ace#1391 — now CLOSED
carrying the superseded English-only resolution, as is ace#968 before it. This
section plus `_app-component-library.md § app-language-layer` IS the current
source of truth; cite them and PR #1463, not those tickets).

**Six atoms:** `get_languages`, `get_translatable_content`, `add_language`,
`update_language`, `remove_language`, `update_translations`. All six are
already on `nova-architect-autonomous`'s allowed-tool list. Read their
schemas from the live `tools/list`; do not paraphrase them into a skill.

It is a genuine itext-shaped layer, not a workaround: translation units
(`tu1:` ids) over 17 worker-facing roles, per-language effective values,
source fingerprints for optimistic concurrency, explicit provenance and
review state, protected reference parts (a `field-ref` / `case-ref` /
`user-ref` inside a label survives translation exactly), ordered
source/default/target languages, ltr/rtl, and per-language coverage counts.

**The architect must NOT use it — ACE does, at level 0 (ace#1556, and this
SUPERSEDES the 2026-08-17 reading below).** On 2026-08-17 the architect's
operating prompt (`autonomous_build`, 70,643 chars, read live) contained
**zero** occurrences of `itext`, `locale`, `multiling` or `English` and had no
language step, so ACE concluded "nothing happens unless the brief asks" and
asked. **Nova has since shipped language guidance into that prompt, and it
forbids exactly what ACE was asking for.** Read verbatim off disk from the
installed plugin — `nova/1.27.0/skills/autobuild/SKILL.md`, identical in
`1.26.0`, same sentence in `agents/nova-architect-autonomous.md`:

> Never treat your own language fluency as a substitute or bulk-translate
> self-generated text through `update_translations`. Only save target text
> supplied by the user: page `get_translatable_content` to completion,
> preserve typed `protectedParts`, and write at most 50 distinct stable unit
> IDs per atomic call. … never mark copied or machine-authored text reviewed
> on the user's behalf.

An `/ace:run` supplies no human-authored target strings, so the architect
declines — correctly — and the language step becomes a silent no-op.
Measured: `spark-facilitator/20260820-0817`, Learn app
`64ec7be2-e9a4-49c5-8151-3dca69f9b879`, working languages `nya` + `tum` → 207
units `origin: copied` / 0 ready in BOTH targets.

**Resolution: an ownership split, not an argument with the clause.** The
clause constrains the ARCHITECT's *self-generated* text; ACE is the caller —
the "user" in that sentence — and holds the same six atoms on its own Nova
MCP surface. So the brief now tells the architect to build **English only**
and call **no** language atom, and ACE adds the layer at level 0 afterwards
(`pdd-to-learn-app § Step 4e`, `pdd-to-deliver-app § Step 4l`, both thin
wrappers over `_app-component-library.md § app-language-layer`'s level-0
recipe). Provenance stays honest either way: ACE's writes are auto-tagged
`origin: ai` and rest at `needs-review`, and nothing is marked reviewed on
anyone's behalf. A bonus the old wiring never had — translate-LAST becomes
**structural**, because the architect's turn is over before the language
exists.

This is also a standing lesson about this integration: **a prompt-absence
observation has a shelf life.** ACE read "no language step" once and encoded
it as a durable fact; Nova shipped one within days, and nothing surfaced the
drift until a run produced 0% coverage. See `skills/upstream-regression-triage`.

### Contract facts — observed live, not inferred

Proven on 2026-08-17 against scratch app `b4e2c8fd` (created, exercised,
deleted). Each line is a behaviour ACE would otherwise have guessed at.

| Behaviour | Detail |
|---|---|
| Apps are born English | `sourceLanguage: en`, `defaultLanguage: en` on a fresh app |
| Catalog is broad, auto-translation is narrow | `classicCatalogSize: 486` codes addable manually; automatic translation covers only a checked-in **57-language set**, and **no MCP atom triggers it**. Chichewa/Nyanja (`ny`) returns `automaticTranslation.status: not-evaluated` |
| `add_language` COPIES, it does not translate | Response: *"copied 4 worker-facing strings from English. Every copied value needs review."* Entries land `origin: copied`, `review: needs-review`. A language added and left alone is an English app wearing another language's name |
| Writes are provenance-tagged automatically | An `update_translations` write flips `origin` from `copied` to **`ai`**. ACE never has to self-declare machine authorship — Nova records it |
| **`needs-review` text IS served to workers** | A `needs-review` unit's `effective` is the translation (`"Kafukufuku"`), not the English. **`review` is bookkeeping, not a publish gate.** Nothing withholds unreviewed text from a worker |
| **Stale translations fail safe to English** | Editing an English label demoted its `ny` translation to `out-of-date`, and that unit's `effective` reverted to the English source. Coverage moved `needs-review: 4` → `needs-review: 3, out-of-date: 1` |
| Optimistic concurrency is mandatory | `set` requires the current `expectedSourceFingerprint` (`source-v1:text:"Survey"` / `source-v1:prose:{…}`). Max 50 units per call. Page reads with `nextCursor` |
| `prose` units reject bare strings | `{"error":"Translation unit tu1:… requires a prose value."}`. Labels/hints/help/validation messages are `prose` → `{parts:[{kind:'text',text:'…'}]}`. App/module/form names are `text` → bare string |

### The two rules that follow

1. **Translate LAST.** Because any English edit demotes that unit to
   `out-of-date` and silently reverts it to English, a language added
   mid-build is progressively undone by the rest of the build. Finish the
   English, then add the language, then author translations, then confirm
   `get_languages` reports `out-of-date: 0`.
2. **`needs-review` is not a safety net.** Unreviewed ACE-authored text
   reaches workers immediately. The honesty mechanism is the provenance
   record (`origin: ai`) plus a real downstream review — not the state name.
   Do not tell an LLO that unreviewed translations are "not live yet."

## The media channel — shipped by 2026-06-03, adopted 2026-08-27

Nova attaches images, audio, and video to an app **in the blueprint**. This
closed ACE's own feature request `voidcraft-labs/nova-plugin#8` on
**2026-06-03**, and ACE did not notice for nearly three months — the workaround
skill kept asserting "Nova has no schema for it" while the schema was live. If
you are reading this because something in ACE claims a Nova gap, check the
upstream issue before believing it.

### The tools

| Tool | Attaches to |
|---|---|
| `upload_media_asset` | — (project-scoped library; returns the `asset_id` every attach call needs) |
| `list_media_assets` | — (enumerate the library) |
| `remove_media_asset` | — (refuses while any app still references it) |
| `attach_field_media` | a field's `label` / `hint` / `help` / `validate_msg` slot |
| `attach_option_media` | one option of a select field — picture-choice questions |
| `set_menu_media` | a module or form tile: icon + audio label |
| `set_app_logo` | the app logo |

`create_module`'s case-list columns also take an `image-map` kind that maps a
case-property value to an `assetId`.

### Contract facts — observed live 2026-08-27, not inferred

Probed end-to-end on a throwaway app uploaded to `connect-ace-prod`, built, and
downloaded back as a released CCZ:

- **It reaches the device.** The attached PNG landed in the CCZ at
  `commcare/<sha256>.png`, with `<value form="image">jr://file/commcare/<sha256>.png</value>`
  in the form XML and a matching `media_suite.xml` resource. `compile_app`'s
  schema states this too ("when the app has media, a base64-encoded zip bundle
  … so the media round-trips"), and `upload_app_to_hq` carries it.
- **Nova content-addresses the filename.** The CCZ name is the asset's SHA-256,
  not the uploaded filename — so identical bytes attached in two places bundle
  once and are referenced twice. Do not expect your filename to survive, and do
  not build anything that parses it.
- **Built-in icon slugs are real assets.** `set_menu_media` accepts 34 module
  topic slugs (`maternal_health`, `newborn_care`, …) and 14 form action slugs
  (`register`, `counsel`, …) with **no upload at all**; Nova materialises them
  as bundled PNGs referenced from `app_strings.txt` as `modules.m0.icon` /
  `forms.m0f0.icon`. The two tiers are NOT interchangeable — a form slug on a
  module tile is rejected.
- **Media is orthogonal to translations.** Attaching and then clearing media on
  a field whose Spanish translation was already set left that translation at
  `needs-review` with its value intact. Nova's `sourceFingerprint` covers the
  TEXT only. So unlike editing an English string — which demotes its
  translation to `out-of-date` — media has **no translate-LAST hazard**, and
  the media pass may run either side of the language layer.
- **Uploads dedupe on content.** Re-uploading identical bytes returns the same
  `asset_id` with `deduplicated: true`, so a re-run is free.
- **Slots are per field kind.** A `label` field has only `label`; asking for
  `hint` on one is refused, and Nova names the field and lists its real slots.
  Every attach call commits as a **whole batch** — one bad row attaches nothing.

### Never call `upload_media_asset` as an MCP tool

It takes the file as inline base64, and base64 tokenizes at roughly **one token
per character** — a 60 KB image is ~80k tokens as a tool-call argument, and a
46 KB payload measured at 45k tokens (enough to hit the read cap) on
2026-08-27. A dozen images would exhaust a phase.

Nova's MCP is a plain HTTP JSON-RPC endpoint, so ACE makes the same call
server-side: `scripts/run-nova-media-upload.ts` reads the bytes off disk,
encodes them there, POSTs `tools/call`, and prints one line of JSON. This is
the `_path` companion pattern from `docs/learnings/2026-05-12-boundary-probe-registry.md`,
reached by proxy because Nova's schema is upstream and not ours to extend.

ACE's consumer is `skills/app-media-coverage` (Phase 3 Step 1.7).

## The fixtures (Project data table) channel — shipped by 2026-09-01, fully adopted 2026-09-06

Nova authors **Project data tables** — CommCare fixtures / lookup tables — in
the blueprint, rows included. Confirmed live 2026-09-01: **110 tools**, up from
95 on 2026-08-17 and 81 on 2026-08-14.

**Read this section before believing anything in ACE about lookup tables.**
This channel was adopted in two stages and the history matters, because each
stage retired a different false claim. Stage one (2026-09-01): three ACE files
claimed no create atom existed, and `lib/option-register.ts` +
`pdd-to-deliver-app § Step 4f` had built a CSV-emit-and-HALT workaround on it.
Stage two (2026-09-06): the BINDING, which stage one had found genuinely inert
and left as a one-step operator handoff, now works — so the handoff and the CSV
are both gone (ace#1886). What survives is a narrower halt and a new
obligation: **prove the bind by read-back.** Read on, because that obligation
is now the whole point of this section.

### The tools

| Tool | Does |
|---|---|
| `create_lookup_table` | name + tag + columns **+ up to 5000 rows in one atomic write**; returns durable table/column/row UUIDs in input order |
| `edit_lookup_columns` | add / rename / move / remove / retype columns; destructive ops keep reference guards |
| `edit_lookup_rows` | add / update / move / remove rows, UUID-addressed cells. **`update` REPLACES the row: every cell you omit is cleared** ("An omitted cell is missing; an empty string is a value"). Send the whole row and read the whole row back — observed live on smallholder-seasonal/20261015-1402, where a one-cell title update wiped 8 rows' other cells and made the Deliver app un-uploadable until restored |
| `replace_lookup_rows` | swap the whole row set atomically; an empty list clears the table |
| `update_lookup_table` | rename, or retag — **a tag change needs delete capability, because HQ treats a new tag as a different remote table** |
| `remove_lookup_table` | refuses while any app or accepted design still references it |
| `get_lookup_tables` / `get_lookup_table_rows` | paged snapshot reads (100 rows/page; a changed table refuses rather than mixing snapshots) |
| `set_field_options_source` | binds a select to `{kind:'lookup', tableId, valueColumnId, labelColumnId, filter?}` — **see the block below** |

### Contract facts — observed live 2026-09-01, not inferred

- **The table half works, end to end.** One `create_lookup_table` call created
  a 3-column, 2-row table and returned every id. No CSV, no browser session, no
  operator.
- **The binding half WORKS as of 2026-09-06** (`voidcraft-labs/commcare-nova#545`,
  closed COMPLETED 2026-09-02). All three routes were confirmed live on a
  throwaway app, each read back with `get_field`:
  `add_fields` with `optionsSource: {kind:'lookup'}`; `set_field_options_source`
  on an existing select; and `edit_field` with
  `updates: {kind:'single_select', optionsSource:{...}}` converting a `text`
  field. *(History, so nobody re-derives it: between roughly 2026-09-01 and the
  closure this refused every time with "its Project lookup definitions are
  unavailable … wait for lookup data to reconnect, then retry" — reproduced over
  6 retries at 5s, minutes later, and on a fresh app with a fresh table. The
  "retry" wording was misleading; the condition was permanent until fixed
  upstream. Do not reintroduce a retry loop on that string.)*
- **`set_field_options_source` refuses a `text` field** — *"…is not a single- or
  multiple-choice field."* Convert with `edit_field` (`updates.kind` +
  `updates.optionsSource` together) and the bind lands in the same call. On a
  fresh build no `confirmConversion: true` was needed; the flag matters only
  where saved case values would be set aside.
- **The write response cannot tell you whether the bind landed — read it back.**
  `add_fields` answers a *correctly bound* lookup field with

  > {"message":"Successfully added 1 field …","fields":[{"uuid":"…","id":"probe_pick","options":[]}]}

  `options: []` on a field that IS bound, and no mention of the source at all.
  So "no error" passes a bind that never landed, and reading `options` fails a
  bind that did. Only `get_field` shows the truth
  (`field.optionsSource.{kind,tableId,valueColumnId,labelColumnId}`). ACE
  encodes this as `verifyLookupBind` in `lib/option-register.ts`, used by both
  `pdd-to-deliver-app § Step 4f` and the probe below, so a run and its tripwire
  agree on what "bound" means.
- **The value column must be unique ACROSS THE TABLE, and the upload preflight
  is what enforces it.** `upload_app_to_hq` refuses the whole app:

  > This app isn't ready to upload. Fix these first: A lookup-powered choice
  > list uses activity_id for its saved values, but malawi_activities repeats
  > the same value in several rows. Make the values unique or choose another
  > value column.

  Observed 2026-09-06 on `spark-facilitator/20260906-2233` (Deliver app
  `0f7431d8-cbae-4f03-a87f-14b5a5261544`). **Uniqueness within a filter
  partition does not satisfy it:** that table carried `other` on seven rows,
  one per FCAP step, filtered by `step_id = step` — no worker ever saw two at
  once, and the preflight still refused. Nothing earlier in the chain says a
  word: `create_lookup_table` writes the rows, `set_field_options_source` binds
  happily, and `get_field` reads the bind back as correct. Since ace#2143 ACE
  checks this itself — `verifyLookupBind` takes the table's rows as a required
  argument and `pdd-to-deliver-app § Step 4f` step 8 audits EVERY lookup-backed
  select in the app via `auditLookupBinds`, not just the ones it bound (the
  offending table was authored by the architect, so the register path never saw
  it). `get_lookup_table_rows` pages at 100 rows and reports `complete`; a
  partial read cannot prove uniqueness and is not a pass.
- **A bound field pins its table, and a SOFT-DELETED app still pins it.** Once
  a select references a table, `remove_lookup_table` returns
  `{"code":"referenced","blockingApps":[…]}`. `delete_app` does not release it:
  the app comes back `recoverable_until` ~30 days out and still appears in
  `blockingApps` with `"deleted": true`, while scoping the removal to the
  deleted app's own id fails `not_found`. **There is no ordering of (delete
  app, remove table) that works** — the reference must be dropped first:
  `remove_field` → re-read the table revision (removing the field BUMPS it, so
  the revision from `create_lookup_table` is stale) → `remove_lookup_table` →
  `delete_app`. Measured 2026-09-06, after this leaked three Project-scoped
  tables whose tags are now taken until the soft-deleted apps expire.
- **Lookup ids are UUIDv7** (`…-7xxx-…`), unlike app/module/form/field uuids,
  which match the general RFC pattern. A regex written for one rejects the other.
- **A select cannot be created without an options source.** `add_fields` with
  `kind: 'single_select'` and no `optionsSource` is refused outright — so there
  is no window in which a select exists un-sourced. Inline sources work normally.
- **Options are never a create-time key.** Choices arrive only through
  `optionsSource` (or inline `options` on `add_fields`). Since
  voidcraft-labs/commcare-nova#693 labels are authored as plain TEXT (`"label": "Pick"`,
  with `{{name}}` insertions); the 2026-09-01 prose-object shape
  (`{parts:[…]}`) predates it. Observed 2026-09-28.
- **`get_app` returns PROSE, not JSON** — a human-readable structure listing.
  Take uuids from the creation receipts (`create_module` → `moduleUuid`,
  `create_form` → `formUuid`, `add_fields` → `fields[].uuid`; the retired
  `create_app` starter is gone since #693), or from `search_blueprint`; do not
  try to parse `get_app`.
- **Writes are revision-guarded.** Every mutating lookup call requires
  `expectedTableRevision`, and the response carries `definitionRevision` /
  `rowsRevision` / `tableRevision` separately. Read the revision back from the
  create response — do not assume `'1'`, or `remove_lookup_table` fails.
- **Tables belong to the PROJECT and OUTLIVE the app.** `get_lookup_tables({app_id})`
  lists the tables of the app's *Project*, so a table created against an app
  survives `delete_app` and keeps its tag. Tags are unique per Project —
  re-using one returns `{"code":"tag_taken"}`. Anything that creates a table
  must remove the TABLE, not just the app; a leaked tag makes the next attempt
  fail in a way that reads exactly like an upstream regression. (It did, here,
  for about ten minutes.)
- **Every ACE build shares ONE Project, so its catalog holds every earlier
  build's tables (ace#3126).** All ACE apps are born in the API key's
  `Personal` Project (`list_projects` returns only that one). On 2026-10-17 the
  catalog held 56 tables; on 2026-12-01, 181, of which `get_lookup_tables`
  returns 88 on the first page with `complete: false` + `nextCursor`. It mixes
  other opps' registers, earlier runs of the same opp (`kgrad_*` beside
  `kgrad_x3078_*`) and probe leaks. `get_lookup_tables` records no creator,
  creating app or creation time, so a table's NAME is the only mark it can
  carry. What ACE enforces:
  - a table created for a run carries the run id in its name, and
    `nova-app-lint --run-id` (`lookup-run-scope`) blocks a bind to any table
    whose name lacks it (`findTablesOutsideRun` in `lib/option-register.ts`);
  - `scripts/probe-nova-fixtures.ts` pages the catalog to the end to find its
    table's revision, and a teardown that cannot remove something exits `4` and
    names it instead of warning.

  What it does NOT do: delete existing tables. The live catalog still holds
  older probe leaks (`ACE fixture probe` x4, `ACE bind readback`); clearing them
  and other unreferenced tables is a sweep (`/ace:sweep`), with a person's
  approval, in the removal order above.

  **Since ace#3126: one Project per opp.** `create_project` exists, and
  `begin_work({new_app: {name, project_id}})` gives an app to a Project at
  birth. Nova's own tool description rules out per-run or per-app Projects:
  *"Create one Project per program or team and reuse it across builds, never
  one per run or per app, because Project deletion is disabled and every
  Project created is permanent."* So Phase 3 Step 0.96 resolves the opp's
  Project once (`scripts/nova-project.ts`, `lib/nova-project.ts`), records it
  in `opp.yaml` `nova.project_id`, and every build passes it as `project_id`.
  Contract: `skills/_nova-project.md`. Checked before switching: the HQ
  connection is the Nova USER's, not the Project's — `get_hq_connection` takes
  no Project, and `upload_app_to_hq` resolves its target with
  `resolveHqTarget(ctx.userId, …)` after a Project edit-access gate
  (voidcraft-labs/commcare-nova `lib/mcp/tools/uploadAppToHq.ts`, read
  2026-12-01). Membership: ACE's key owns each Project it creates and no one
  else is a member, so who sees the apps is unchanged. Media is Project-scoped
  too, so `app-media-coverage` uploads with `--project-id`.

### Where a table value can be READ — and where Nova refuses it

Observed live 2026-10-15 on `smallholder-seasonal/20261015-1402` (Deliver app
`199d63dc-0556-4ade-8216-ca887b7a8692`, saved rev 16), ace#2974. A PDD that
asks for values "read from the table at use time" can only get them on the
WORKS rows; anything mid-form becomes a built-in constant.

| Read site | Result |
|---|---|
| Choice list bound to a table (`optionsSource` / `set_field_options_source`), incl. a one-option list used to DISPLAY text (a script, a session guide) when the form opens | WORKS |
| Value saved at submit — case-operation writes and write conditions, e.g. `number(lookup('SS3 Program settings', 'value', (#row/setting_key = 'missed_sessions_trigger')))` | WORKS |
| A form field calculate or label | REFUSED — `Unknown function "lookup()"`; a direct instance read is refused with `XPATH_INSTANCE_UNAVAILABLE ... references a secondary instance that this app does not declare` |
| A lookup whose filter contains another lookup | REFUSED — `A lookup-table filter cannot contain another table lookup.` |
| A lookup write on a record created in the same (registration) form | REFUSED — `CASE_OPERATION_SESSION_UNAVAILABLE` |

So running totals, unit conversions and program-settings numbers used while
the form is being filled cannot read the table: build them as constants with a
hint naming the table row they mirror, and record a decision row.

### What this means for ACE, exactly

1. **ACE builds, populates AND binds a partner's register itself.** There is no
   operator handoff. `renderRegisterCsv` — which rendered the register as CSV
   for a human to import, first because no create atom existed and then because
   the bind was refused — is **deleted**; both of its reasons are gone.
2. **A lookup-backed select is the PREFERRED rung, not the fallback.**
   `_app-component-library § structured-capture` ordered its ladder
   inline-first while the bind was blocked. That ordering is inverted back: a
   register that exists as data must be built and bound, never retyped as an
   inline list, because retyping substitutes ACE's transcription for the
   partner's own value codes.
3. **The `pdd-to-deliver-app § Step 4f` halt is NARROWED, not dropped.** It
   still fires on an undeclared register (a Phase-1 gap), an unreadable
   declared source, any `diffOptionRegister` finding, and — new — **a bind that
   does not verify**. The original rationale is unchanged and still governs:
   shipping an option list ACE invented into a partner's published process is a
   `no-inferred-backstory` failure with no downstream symptom, since the app is
   complete, internally consistent with its own invention, and passes every
   structural gate. An unverified bind is that same defect wearing a better
   disguise — the select renders empty to a worker while every ACE artifact
   reports the register shipped.

### The tripwire

`scripts/probe-nova-fixtures.ts` is the instrument, not this prose. It creates
a throwaway app and a table with rows, binds a select to it, **verifies the
bind with a `get_field` read-back**, then unbinds and cleans up:

```
npx tsx scripts/probe-nova-fixtures.ts        # exit 0 = expected state
```

Its direction reversed on 2026-09-06. It used to answer *"may we adopt this
yet?"*; it now answers *"is a capability ACE depends on still there?"*

| Exit | Verdict | Do |
|---|---|---|
| `0` | `both` | Expected. Step 4f creates, populates and binds autonomously |
| `2` | `create-only` | **Regression** — the bind no longer lands. Step 4f must HALT on declared registers rather than degrade → `skills/upstream-regression-triage`; prior occurrence `voidcraft-labs/commcare-nova#545` |
| `3` | `none` | The create atom regressed too → `skills/upstream-regression-triage` |
| `4` | `both`, teardown leaked | Not a regression. The probe names what it could not remove from the shared Project; remove it by hand in the order above (ace#3126) |

Run it when a Nova release lands, when `probe-nova-contract.ts` reports a new
tool count, or when a build reports a register bind it could not verify.
*Enforced:* `test/scripts/nova-fixtures-probe.test.ts` pins the verdict logic
(including that an ACCEPTED write with an unconfirmed read-back is not a bind),
`test/lib/option-register.test.ts` pins `verifyLookupBind`, and
`test/docs/upstream-absence-claims.advisory.test.ts` keeps both retired claims — "no
create atom" and "the bind is refused" — from coming back.

## The case choices channel — shipped 2026-10-08, adopted 2026-10-08

A single- or multi-select can now take its choices from **case records**: the
cases already on the worker's device. Before this, `optionsSource` had two kinds,
`inline` and `lookup`. So `group-payment-test/20261007-1700` built group
attendance as one "Was <member> at this session?" yes/no screen per member,
which is ~30 screens for a savings group, and ACE filed
[`voidcraft-labs/commcare-nova#728`](https://github.com/voidcraft-labs/commcare-nova/issues/728).
Nova PR #730 shipped a third kind the same day and closed it. Guidance landed in
nova-plugin v2.1.1 (`voidcraft-labs/nova-plugin#67`), with a public page at
<https://docs.commcare.app/case-choices>. CommCare itself always supported this
(HQ's "Custom Single and Multiple Answer Questions" add-on). The gap was Nova's
alone, so a sentence saying "CommCare can't do a member tick-list" was never true.

### The tools

No new tool. `add_fields.optionsSource`, `set_field_options_source.source` and
`edit_field.updates.optionsSource` each gained a third shape:

```
{ kind: 'cases', caseType: 'member', labelProperty?: 'case_name', filter?: <expr> }
```

The answer is always the exact `case_id`, so a multi-select answer is a
space-separated id list. There is no `valueProperty`.

### Contract facts — observed live 2026-10-08, not inferred

Each of these is from a throwaway app built on the live server, read back with
`get_form`, run through `evaluate_form` with scenario records, and compiled to a
CCZ:

- **In a filter, `#row` is the CANDIDATE and `#case` is the form's selected
  record.** Children of the selected group:
  `#row/status = 'open' and exists(ancestor('parent'), #row/case_id = #case/case_id)`.
  Nova stores it normalised as `all((…), exists(…))`.
- **Omitting the filter offers every member on the device, CLOSED ones
  included.** Always state the status clause.
- **The ancestor walk is refused unless the case type declares a parent:**
  *"Ancestor walk failed: case type 'member' has no parent_type."* Call
  `set_case_type_parent({caseType:'member', parentType:'group'})` first. A
  child-creating `caseWrite` alone does not declare it on a fresh build.
- **Scoping is right.** With group g1 selected, Preview offered exactly g1's
  three open members. It excluded g2's member and g1's closed member.
- **The CCZ is standard HQ.** It compiles to a `jr://instance/casedb`
  `<itemset>` with `<value ref="@case_id"/>` and `<label ref="case_name"/>`,
  filtered on `index/parent`. HQ's form designer needs the **Lookup Tables**
  privilege to EDIT such a question even though no table is involved. The
  `commcare-cli play` gate cannot run it (`cli-case-index-unsupported`: the CLI
  has no case index table), so that skip is expected, not a defect.
- **Filters narrow; they never fetch.** The choices are the cases already synced
  to that worker. Location-based sharing that delivers one clinic means an
  "all clinics" question offers one clinic.
- **Choosing does not update anyone.** Updating each ticked member needs an
  explicit `update` case operation, and it must NOT iterate the checklist (see
  below).
- **`selected()` is refused in a case operation's `condition`:** *"selected() is
  available in form expressions, but not record expressions."* Compute the
  membership in a hidden form field and condition the operation on that.
- **`evaluate_form` reports `caseOperations: "not-evaluated"`.** It proves
  choices, roster rows and hidden answers, but not the submitted case effects.
  Nova's own PR verified final-selected-only effects natively (30 members, Back,
  deselection, submission). ACE has not re-observed a submission through
  `start_app_test`. Treat that as the residual.

### What this means for ACE, exactly

**Attendance of a known group is ONE checklist, not a screen per member.** When
a form is opened on a group-like case and records which of its existing child
cases took part (attendance, who received a distribution, who was screened),
build `_app-component-library § case-choice-attendance`. Its exact shape is
`lib/case-choice-attendance.ts`:

1. a `multi_select` with a `kind: 'cases'` source scoped to the selected case's
   open children;
2. an **unlabelled `query_bound` roster** over the same children. It is captured
   ONCE when the form opens, and each row holds a hidden `member_id` and a hidden
   `attended = if(selected(#form/present, …/member_id), 'yes', 'no')`;
3. an `update` operation `forEach` roster row, conditioned on
   `attended = 'yes'`.

**Do not drive the update repeat from the checklist** (`count-selected` /
`selected-at` over the answer). ACE's own #728 filing proposed exactly that, and
it is wrong. A repeat keeps rows it already created when its count shrinks, so
a worker who ticks a member, goes Back and unticks them still submits that
member's update. Nova's guide says so in as many words. The live probe confirms
that the stable roster keeps every row and flips the unticked member to `'no'`.

The yes/no-per-member repeat is now a **fallback only**. Use it when the probe
below regresses, or when the PDD genuinely needs a per-member answer beyond
present/absent. That is a roster with real questions per row, not attendance.

### The tripwire

`scripts/probe-nova-case-choices.ts` builds the recipe on a throwaway app and
checks it by read-back, Preview, and deselection. All its objects are
app-scoped, so `delete_app` is its whole teardown. It was run twice on
2026-10-08, and both runs returned exit 0.

| Exit | Verdict | Do |
|---|---|---|
| `0` | `works` | Expected. Build the checklist |
| `2` | `wrong-behaviour` | **Regression**: the choices are mis-scoped or the roster is not deselection-safe. Fall back to yes/no per member, then run `skills/upstream-regression-triage` |
| `3` | `not-bound` | **Regression**: a `kind: 'cases'` source no longer binds. Same fallback and triage |

*Enforced:* `test/scripts/nova-case-choices-probe.test.ts` pins the verdict and
the recipe. In particular, the roster never reads the checklist, and the
operation condition never calls `selected()`.
`test/docs/upstream-absence-claims.advisory.test.ts` keeps the retired "choices come only
from inline or a table" claim from coming back.

## The private-work authoring contract — shipped 2026-09-27, adopted 2026-09-28

**Read this before writing ANY Nova mutation.** Nova PR
[`voidcraft-labs/commcare-nova#693`](https://github.com/voidcraft-labs/commcare-nova/pull/693)
(merged and deployed 2026-09-27) moved every app edit into **private work**,
and nova-plugin v2.0.0 (`voidcraft-labs/nova-plugin#64`, same day) rewrote
`/nova:build`, `/nova:edit`, `/nova:autobuild` and `nova-architect-autonomous`
around it. Upstream: *"This intentionally breaks the old plugin authoring
contract … no old-client bridge is retained."* ACE's `probe-nova-contract.ts`
reported it with 19 violations on its first run afterwards.

The same deploy also dropped the uuid regex from address params (an address
now takes a stable id OR an unambiguous name) and took the surface from
110 tools (2026-09-01) to **127**. `create_app` was removed — the only removal.

### The lifecycle

```
begin_work({request_id, app_id})                          → {work_id, app_id}
begin_work({request_id, new_app: {name, project_id?}})    → {work_id, app_id: null}
<mutation>({work_id, request_id, ...inputs})              → {ok, saved: false, revision, diagnostics}
get_work({work_id})                                       → {revision, pending_changes, stale, diagnostics, app}
save_work({work_id, request_id, expected_revision})       → {saved: true, app_id, saved_revision}
discard_work({work_id, request_id, expected_revision})    → {discarded: true}
list_work({app_id?, project_id?})                         → retained work
```

| Tool | What it does |
|---|---|
| `begin_work` | Open private work on an existing app (`app_id`) or a new one (`new_app`). **Replaces `create_app`.** |
| `get_work` | The candidate: opaque `revision`, `pending_changes`, `stale`, validation `diagnostics`. |
| `save_work` | Publish the candidate as one validated batch. The **only** call that changes a saved app; the first save creates a new app. |
| `discard_work` | Abandon pending changes; the work id and earlier saves remain. |
| `list_work` | Find retained work (resume instead of opening a second candidate). |
| `start_app_test` / `continue_app_test` / `read_app_test` | Isolated worker-journey tests against the SAVED app (disposable records). |
| `evaluate_form` | Run one form with supplied answers and optional scenario records, no transaction. |

**Every mutation** — `create_module`, `create_form`, `add_fields`,
`edit_field`, `remove_field`, `update_form`, `update_module`, `update_app`,
`configure_connect`, `set_field_options_source`, the media attachers,
`update_translations`, … — now requires `work_id` + `request_id` and **no
longer accepts `app_id`**. Reads take **exactly one** of `app_id` (saved state)
or `work_id` (the candidate). `get_app`, `upload_app_to_hq`, `compile_app` and
`delete_app` take `app_id` and only ever see saved state.

Creation is focused: `create_module` makes one module (no nested `forms`),
`create_form` makes one EMPTY form (no nested `fields`), `add_fields` adds the
questions. Each returns the ids it minted.

### Contract facts — observed live 2026-09-28, not inferred

Throwaway app `ACE probe work-lifecycle` (deleted), plus two clean runs of
`scripts/probe-nova-fixtures.ts`. Every response shape is quoted verbatim in
`test/lib/nova-work.test.ts`.

1. **An unsaved edit is invisible to everything that ships.** `edit_field`
   answered `ok: true, saved: false`; `get_field` with `app_id` still returned
   `"label": "Original label"` while the same read with `work_id` returned
   `"Edited label"`. `upload_app_to_hq` and `compile_app` read the saved app. So
   **an ACE edit that is never saved produces no error anywhere and is simply
   absent from HQ**, which is the silent failure class ACE most needs to guard.
2. **A refused save is returned as DATA, not an error.** A save against a base
   another work had moved answered
   `{"kind":"stale-base","saved":false,"success":false,"message":"The saved app changed after this work began. …"}`
   with no `isError`, so `novaCall` returns it normally. **"It did not throw"
   is not "it saved".** The check is `saved === true` — `classifySaveResult`
   in `lib/nova-work.ts`. `remove_lookup_table`'s `referenced` refusal is data
   too (`{code, error, blockingApps}`); `refusalOf` recognises both.
3. **`save_work` echoes the LATEST candidate revision.** Every staged mutation
   returns a new opaque `revision` (`"<uuid>:<n>"`); a wrong one is refused with
   *"Read the work and use its current revision to save or discard it."*
4. **`request_id` is an idempotency key.** Same id + same input → the original
   receipt, byte for byte. Same id + different input → *"This request identity
   was already used with different input."* Mint a fresh id per call.
5. **A save must leave a buildable app.** A candidate whose form has no
   fields is refused ("… has no fields. CommCare can't build"), as are an
   empty new module/form (`canCommit: false` until questions exist). Build
   the complete unit before the first save; when REMOVING, never empty a form.
6. **A new app has an id before it exists.** `begin_work({new_app})` returns
   `app_id: null`, and `get_work` already shows `app.appId`. That id is not
   usable as `app_id` until the first `save_work` returns it. Record the
   `app_id` from the SAVE, never from `get_work`.
7. **Project data is NOT staged.** `create_lookup_table` requires `work_id`
   (for authority) but commits to the Project at call time: the table was
   visible through `get_lookup_tables({app_id})` before any save, added 0 to
   `pending_changes`, and is not undone by `discard_work`. Only the BIND of a
   field to it is staged. Media uploads and deployment are likewise immediate.
8. **A staged UNBIND does not release a lookup table.** `remove_lookup_table`
   stayed `referenced` (naming the app) until the `remove_field` was SAVED.
   Teardown order: `remove_field` → `save_work` → re-read `tableRevision` →
   `remove_lookup_table` → `delete_app`.
9. **Concurrent work is detected, never merged.** A second work saved first;
   the first then read `stale: true` and its save returned `stale-base`. The
   only recovery is `discard_work` and redo from current saved state.
10. **The work survives its save.** After `save_work` the same `work_id` read
    `revision: null, pending_changes: 0` and accepted further edits. It is
    gone (`not_found`) once the app is deleted.
11. **`evaluate_form` takes `answers` as an ARRAY**, not a `{field: value}`
    map (refused: *"answers: expected array, received object"*).
    `start_app_test({app_id, request_id, purpose})` opened the saved app at its
    home screen with the persona "Myself" and the app's menus.
12. **Expressions and wording are plain TEXT.** `relevant`, `calculate`,
    `default_value` and Connect's `user_score` / `entity_id` / `entity_name`
    are expression strings (`type: ["string","boolean"]`) that name answers as
    `#form/<path>` and record values as `#case/<prop>`; reads return the same
    text. Labels and choice labels are Markdown strings with `{{id}}`
    insertions. The 2026-07-31 `{parts: [...]}` objects are gone, and a BARE
    id in an expression is now refused ("Unknown or ambiguous reference") —
    the silent ace#1119 class fails loudly. Language atoms take an identity
    object (`{language: 'nya'}`, ISO 639-3), not a two-letter code.

### What this means for ACE, exactly

- **Every ACE-side Nova edit goes through `lib/nova-work.ts`**
  (`NovaWork.begin` → `stage` → `save`). `save()` throws unless Nova saved, so
  the silent-unsaved class cannot occur through it. A skill that edits Nova
  from its own session by MCP tool calls follows the same sequence by hand
  and must check `saved: true` on the `save_work` answer.
- **Save before anything reads the saved app.** Upload, compile, `get_app`
  read-backs and app tests all see saved state only, so a skill must save
  BEFORE `app-deploy`, and read back with `app_id` after the save to prove an
  edit shipped. A `work_id` read shows the candidate even when a save failed.
- **One work per edit pass, then save.** Do not hold a candidate open across
  an architect dispatch: the architect's own saves make ACE's candidate
  `stale`, and a stale candidate can only be discarded.
- **`nova_app_id` is the `app_id` from the first successful `save_work`.**
  `begin_work` returns no app id for a new app; `get_work`'s `appId` must not
  be recorded as it does not exist yet.
- **The architect owns its own lifecycle.** Plugin v2's
  `nova-architect-autonomous` opens work, saves checkpoints, and runs
  app-test journeys. Its report distinguishes saved configuration from
  observed behaviour, and, if unfinished, names a **work id with pending
  changes**. ACE treats that as an incomplete build, not a delivered app.
- **Adopt `start_app_test` where a pre-HQ smoke is useful.** It exercises the
  saved app with disposable records and never touches live cases. It does not
  replace Phase 6 device QA: it proves nothing about native devices, offline
  sync or HQ.

### The tripwires

- `scripts/probe-nova-contract.ts`: its pinned shapes are the private-work
  shapes, and a `RETIRED_TOOLS` check fails if `create_app` returns.
- `scripts/probe-nova-fixtures.ts` builds its throwaway app through `NovaWork`,
  so it exercises the lifecycle end to end on every run (exit 0 expected).
- `test/lib/nova-work.test.ts` covers the save classifier against the verbatim
  stale and staged receipts above.

## The 2026-07-31 uuid-addressing migration (read this before writing a Nova call)

> **Superseded in part on 2026-09-27** — see § The private-work authoring contract above. The
> uuid ADDRESSING below still holds (ids are still how ACE addresses objects), but every
> `app_id` in a MUTATION shape below is now `work_id` + `request_id`, the uuid regex is gone
> (a name is accepted too), and `create_module` / `create_form` no longer nest children.
> **Expressions are plain strings again** (contract fact 12): every `{parts: [...]}` bullet
> below is RETIRED — `{parts}` is refused at the schema, and a bare id is refused as an unknown
> reference. Write `#form/<path>` / `#case/<prop>` text (ace#2537).

Nova redeployed mid-run at ~15:45Z on 2026-07-31 and moved its **entire**
surface from index-based to uuid-based addressing in one shot. A call
that returned real data at 14:55Z was rejected at 15:50Z:

```
MCP error -32602: Invalid arguments for tool get_field:
  path: ["moduleUuid"]  expected string, received undefined
  code: "unrecognized_keys"  keys: ["moduleIndex","formIndex","fieldId"]
```

Discovered two Nova builds deep in Phase 3 of
`spark-facilitator/20260731-0656` (jjackson/ace#1132, #1133). Verified
against `POST https://mcp.commcare.app/mcp` `tools/list` — **63 tools,
and zero of them accept any `*Index` parameter.** The migration is
total; there is no partial-rollout tool still taking indices.

| tool | live `required` |
|---|---|
| `get_module` | `[moduleUuid, app_id]` |
| `get_form` | `[moduleUuid, formUuid, app_id]` |
| `get_field` | `[moduleUuid, formUuid, fieldUuid, app_id]` |
| `add_fields` | `[moduleUuid, formUuid, fields, app_id]` (+ `parentUuid` / `afterFieldUuid` / `beforeFieldUuid`) |
| `edit_field` | `[moduleUuid, formUuid, fieldUuid, updates, app_id]` |
| `update_form` | `[moduleUuid, formUuid, app_id]` (+ `connect`, new `displayCondition`) |
| `update_module` | `[moduleUuid, app_id]` — **no `module_type`** |
| `update_app` | `[name, app_id]` — **`connect_type` REMOVED** |
| `get_app`, `list_apps`, `search_apps`, `search_blueprint`, `upload_app_to_hq`, `compile_app` | unchanged |

`moduleUuid` / `formUuid` / `fieldUuid` are regex-checked as canonical
**lowercase RFC UUIDs**, so a semantic field id (`community_id`) is
rejected outright — this is not a rename you can paper over.

### Where uuids come from — capture them, don't re-derive them

**`get_app({app_id})` is the one-call resolver.** Its markdown blueprint
carries a `[uuid …]` on every module, every form, and every field, plus
case-list column and search-input uuids — the whole addressing map in a
single read. Confirmed live 2026-07-31:

```
- Module "CBF Registration" [uuid b60055c1-ad1c-4542-895e-1ce42a8596de] (case_type: cbf)
  - Form "CBF Registration" [uuid c3deb000-1903-46cd-91cf-e7771ddd070e] (registration, 12 fields)
    [Connect enabled]
    - community_id [uuid c3df54f7-ba50-4639-a1a6-804dfa30b2bf] (text): "Community number" → cbf.community_id
```

Two sanctioned resolvers, for different jobs:

- **`get_app({app_id})`** — whole-app enumeration. Use this when a skill
  walks every form (coverage loops, field-count recipes, eval reads).
  One call, then read uuids off the map.
- **`search_blueprint({query, app_id})`** — targeted lookup when you hold
  a *semantic* name (a field id, case property, label fragment, or
  module/form name) and need its uuids. Returns
  `{results: [{type, moduleUuid, formUuid, fieldUuid, columnUuid?, field, value, context}]}`.

**Rule: persist uuids at build time.** `pdd-to-*-app` writes the module /
form / field uuids into its `*_app_summary.md` frontmatter so downstream
steps address by uuid without a re-lookup. One `get_app` at the end of
the build beats N resolutions later. `create_module` and `create_form`
also accept a **caller-supplied** `moduleUuid` / `formUuid`, so a build
can mint uuids up front and never look them up at all.

### `configure_connect` replaced `update_app({connect_type})` — and it is REPLACE-ALL

`update_app` now sets the display name only. The app-level Connect type
moved to a new tool:

```
configure_connect({ work_id, request_id, mode, participants })   // app_id until 2026-09-27; then save_work
  mode: "learn" | "deliver" | null
  participants: [{ formUuid, connect: { learn_module?, assessment?, deliver_unit?, task? } }]
```

It sets the app-level mode **and** every form's Connect block atomically,
which is strictly better than the hand-enforced set-then-re-read retry
loop it replaced — the `connect_type: ""`-with-populated-form-blocks
state that ace#783 healed is unreachable through this API.

> **⚠ It is REPLACE-ALL, not a patch.** Upstream's own words: *"learn/deliver
> requires the complete nonempty UUID-addressed participant set, and every
> unlisted form becomes auxiliary."* A partial `participants[]` **silently
> clears the Connect block off every form you omitted** — turning a
> marker-repair into a marker-deletion. Always enumerate the COMPLETE
> participating set (read it from `get_app` first) before calling.
> `mode: null` turns Connect off and clears every form block.

`update_form({moduleUuid, formUuid, connect})` still exists and has the
**opposite** semantics — per-form and additive. Upstream: *"Refine this
already-participating form after the app has a Connect mode: omitted
sub-configs keep their current value … Use configure_connect for enable,
mode switch, participant-set changes, or disable; whole-slot null is
refused here."*

| Job | Tool |
|---|---|
| Enable Connect / set app mode / add or remove a participating form / disable | `configure_connect` (complete participant set) |
| Tweak one sub-config on a form that ALREADY participates | `update_form({connect})` |

Connect blocks are **form-level**, addressed by `formUuid`. (The prior
note here said `deliver_unit` was module-level via
`add_module`/`update_module(module_type: …)` — that is dead: there is no
`add_module` tool, and live `update_module` has no `module_type`
property.)

### Field and expression shapes changed in the same redeploy

- **`case_property_on: "cbf"` → `caseWrite: {caseType, property}`.**
  Upstream: *"Complete case destination for this answer … The module's
  own type writes its primary case; a different type creates a child case
  (that child needs a writer whose `property` is `case_name`). Never set
  this on media kinds."*
- **`caseWrite` is WRITE-ONLY — it does not preload.** A *visible*
  case-bound field on a followup form preloads implicitly, with no
  expression needed. Don't author a preload expression to "fix" a field
  that already reads its case value.
- **RETIRED 2026-09-27 — expressions are plain strings now; see contract fact 12.**
  Kept as history of the 2026-07-31 shape. Live 2026-09-28: `{parts:[…]}` →
  `fields.0.calculate: Invalid input`; `"#form/children_under_5 * 2"` saved and read
  back verbatim (ace#2537). The two bullets below applied only to that shape.
  *Was:* **Expressions are STRUCTURED, not strings.** `label`, `hint`,
  `required`, `relevant`, `validate`, `calculate`, `default_value`,
  `deliver_unit.entity_id` / `entity_name`, and `assessment.user_score`
  all take `{parts: [...]}`, where a part is one of:
  `{kind:'text', text}` · `{kind:'field-ref', uuid}` ·
  `{kind:'path-ref', uuid}` · `{kind:'case-ref', caseType, property}` ·
  `{kind:'user-ref', property}` ·
  `{kind:'user-property-ref', userPropertyUuid}`.
  **A plain string is rejected.** *(no longer true)*
- *(retired with `{parts}`)* **Two ADJACENT `text` parts are rejected — merge them before sending.**
  Nova's canonical print merges adjacent text runs, so a `parts` array
  carrying two `text` atoms in a row re-parses to a *different* array than
  the one it was handed and the identity round trip fails. The rejection
  names a REFERENCE problem, which is misleading — the refs are fine:

  ```
  Field "household_size" … (calculated value) has a reference that doesn't
  exist in this form: This expression does not survive Nova's canonical
  identity parse and print round trip.. Nothing was changed.
  ```

  This bites whenever you build a `parts` array by **wrapping or
  concatenating onto an existing expression** — the wrapper's prefix text
  butts up against the original's leading `text` atom. The fix changes no
  character of the expression, only its segmentation: walk the array and
  concatenate each run of consecutive `text` parts into one atom. Assert
  `flatten(spec) === flatten(merged)` before sending, so a merge bug cannot
  quietly alter semantics. Live on `hh-poverty-targeting/20260824-1404`
  wrapping six derived fields in `if(<consent field-ref> = 'yes', …, '')`:
  the unmerged shape was rejected on the first call; merged, all six landed.
- **`validate_msg` is read as a SIBLING of `validate` and written NESTED
  inside it — re-nest it or the message is silently dropped.** `get_form`
  returns `validate` holding only the bare expr (`{parts:[…]}`) with the
  message alongside it as its own top-level `validate_msg` key, whereas
  `edit_field`'s `updates.validate` schema carries the message at
  `validate.msg`. So a read-modify-write that replays a field's own
  `validate_msg` straight back through `edit_field` posts it in a slot the
  schema does not read: the expression updates, the message is dropped, and
  **nothing errors**. Shape it as
  `updates: {validate: {parts: […], msg: {parts: […]}}}`.
- **A `hidden` field is rejected unless it carries `calculate` or
  `default_value`.** `calculate` recomputes when a referenced field
  changes; `default_value` is fixed at load.
- **Nova validates on write and applies NOTHING on rejection.** A failed
  call returns "Nothing was changed" and names the exact problem — so a
  rejection is safe to read and retry against, and a partial-apply state
  is not a thing to defend against.

### Four tools ACE did not previously know

`configure_connect` (above), `get_lookup_tables` (project data tables +
column uuids for lookup-backed fields), `rename_case_properties`
(whole-app simultaneous rename; chains/swaps/cycles allowed, merges
rejected), `set_field_options_source` (atomically replace a choice
field's complete option source — inline choices or a data table; a third
source, `kind: 'cases'`, was added 2026-10-08 per `voidcraft-labs/commcare-nova#728`,
see § The case choices channel).

### The preventer

`scripts/probe-nova-contract.ts` pins the live `tools/list` to what ACE
actually sends — required params per tool, the removed-`connect_type`
assertion, the uuid regex, and a global "no tool anywhere accepts an
index-addressing param" rule. `test/scripts/nova-contract.test.ts` runs
the pure checker offline against a captured fixture on every `npm test`,
and hits the live server under `NOVA_INTEGRATION=1`. ACE had no probe
pinning Nova's contract before this; that absence is precisely why the
migration cost two Nova builds. Run it manually with
`npx tsx scripts/probe-nova-contract.ts`.

## What is NOT here

- A Nova fork or self-hosted Nova. Earlier design notes considered
  forking; that path is dead — Nova is a maintained external service.
- A Nova MCP server in this repo. ACE does not host one; the Nova
  plugin ships its own.
- A puppeteered web-UI integration. Considered as a fallback if Nova
  shipped no API; not needed.

## Related learnings

- `docs/learnings/2026-04-29-nova-connect-marker-bugs.md` — autobuild skipping Connect markers; why `app-connect-coverage` exists
- `docs/learnings/2026-05-25-entity-id-misdiagnosis.md` — the `entity_id` pattern swapped on an uncaptured rescan
- `docs/learnings/2026-05-12-boundary-probe-registry.md` — probes that pin upstream contracts
