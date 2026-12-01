# MCP binding preflight — "can I call it?", not "is it up?"

Shared step for every entry point that is about to rely on ACE's MCP tools: `/ace:turn`
(`skills/turn` § ACE-local notes, *Preflight*) and `/ace:run` (`agents/ace-orchestrator.md`
§ Pre-flight Checklist, Step 2 / 2a). *Enforced:* `test/skills/mcp-binding-preflight.test.ts`
pins the probe set below against `.claude-plugin/plugin.json` and `docs/atom-schemas.md`, and
pins both entry points to this file.

## Why it is an agent step, not a doctor check

On 2026-11-18 (ace#3437, thread `1a1691a41973d718`; a wider recurrence of ace#738) `claude mcp
list` reported connect-labs, ace-gdrive, ace-connect, ace-ocs and nova all `✔ Connected`, while
not one of their tools was in the session or in `ToolSearch`. `bin/ace-doctor --installed` passed
every one of them in that same session, because the doctor probes each **server** over HTTP. A
shell process cannot see which tools **this Claude Code session** bound, so no doctor field can
answer the question; only a `ToolSearch` from inside the session can. A run fails loudly when a
phase calls a missing atom. A turn does not: it still has Bash and email, so without this step it
reports the partner's problem as unreachable or answers from inference.

## The probe — ONE `ToolSearch`, issued verbatim

One cheap, read-only atom per server ACE declares in `.claude-plugin/plugin.json`:

| Server | Probe atom |
|---|---|
| `ace-gdrive` | `drive_list_folder` |
| `ace-connect` | `connect_list_programs` |
| `ace-ocs` | `ocs_get_me` |
| `ace-mobile` | `mobile_diagnose` |
| `ace-decisions` | `decisions_open_asks` |
| `connect-labs` | `labs_context` |

```
ToolSearch select:mcp__plugin_ace_ace-gdrive__drive_list_folder,mcp__plugin_ace_ace-connect__connect_list_programs,mcp__plugin_ace_ace-ocs__ocs_get_me,mcp__plugin_ace_ace-mobile__mobile_diagnose,mcp__plugin_ace_ace-decisions__decisions_open_asks,mcp__plugin_ace_connect-labs__labs_context
```

Fully-prefixed names only (the bare-name `select:` form resolves built-in tools, not plugin
atoms), and no keyword-search fallback (fuzzy match silently misses prefixed atoms). Loading the
schema is the whole check: you do not have to call the atom. Every name that comes back is bound.
Nova is not declared by ACE (it is a user-scope entry); its binding and principal are checked
where it is used, `agents/commcare-setup.md` § Step 0 and the orchestrator's Step 2a.

## A miss

A name that does not come back means its server is **unbound in this session**. Re-searching
returns nothing: MCP subprocesses bind at session start and `/reload-plugins` does not respawn
them. Print one line per missing server, before the first thread or dispatch:

```
[TURN-BLOCKING] mcp_binding: <server> did not bind in this session (<probe atom> unresolvable) — fallback: <fallback below>
```

| Unbound server | Fallback |
|---|---|
| `connect-labs` | reads via `scripts/labs-call.ts` (`<tool> '<json-args>'`, server-side JSON-RPC with ACE's PAT; `--list` for the catalogue). Writes: a full Claude Code restart |
| `ace-decisions` | the hand-write fallback in `skills/idea-to-pdd/SKILL.md` § Schema and write semantics, or a full Claude Code restart |
| any other | a full Claude Code restart (quit and reopen; write the handoff first per `agents/ace-orchestrator.md`, *Whenever you halt for a restart*) |

`claude mcp list` tells the two causes apart if you need to: `✔ Connected` with the atom absent is
the binding failure above (Claude Code's, cleared by a restart); `✗ Failed` is the server itself
(config, auth or code — run `/ace:doctor`).

**What TURN-BLOCKING means here:** the miss blocks every piece of work that needs that server.
Do that work through the fallback, or say plainly in the reply (and the close-out) that the
server is unbound in this session and what would unblock it. Never answer as if you had read a
system you could not reach, and never report a partner's data as missing because a tool was
absent. Work that needs none of the unbound servers carries on. On `/ace:run` the orchestrator's
Step 2a halts instead, before the first `Agent` dispatch, for any server a pending phase needs.

The doctor's `[Auth liveness]` probes prove a server is **reachable and authenticated**; they do
not prove it is **bound**. A green doctor never substitutes for this step.
