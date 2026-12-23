# Acting as you — "as me"

Shared rule for every ACE write to Connect Labs (workflows, dashboards, the semantic
layer, pipelines, solicitations, labs config) in someone's **own Claude Code**. On a
connect-labs page the narrower rule [`_labs-on-a-page.md`](_labs-on-a-page.md) applies
instead: there ACE only ever acts as the person, through canopy's `site_call`.
*Enforced:* `test/skills/acting-as-you.test.ts`; `hooks/labs_access_guard.py` for the ask.

## How a person asks

They say **"as me"** in the request: *"As me: repoint the KMC dashboard at opp 1234."*
Nothing else counts as asking. A request without it is ACE's own work, done as
ACE's labs account (`ace@dimagi-ai.com`): run builds, synthetic programmes, demos.

A second request is **short-lived access**: *"request a temporary labs token"*, *"a
no-user-visit step-up"*, or any ask to read something ACE's own labs account gets "not
found" on. It is not "as me" and writes nothing. See
[§ Short-lived access](#short-lived-access-to-what-aces-own-account-cannot-reach).
ACE does not wait to be asked for it: when its own account sees less than the question
needs, it offers it first ([§ Offer it first](#offer-it-first-when-aces-view-is-partial)).

## Which connection is whom — never assume it from the name

A session can hold two labs connections, and their identities are not fixed:

| Tools | Usually signed in as | But |
|---|---|---|
| `mcp__plugin_ace_connect-labs__*` (ACE plugin) | ace@dimagi-ai.com, from ACE's vault (`LABS_MCP_TOKEN`) | When ACE's vault did not load on this computer, Claude Code signs it in as whoever completed `/mcp`, usually the person. It flips back to ace@ silently the day the vault loads. |
| `mcp__connect_labs__*` (claude.ai connector or a user MCP) | whoever signed it in | Observed signed in as ace@dimagi-ai.com on the owner's own machine (2026-10-27). |

So identity is read, never inferred. **`labs_context({search: "zzzz-no-match"})`
answers `{user: {username, email}}` with an empty tree.** That makes it a cheap
"who am I" check for any labs connection.

## The rule

1. **Before any labs write, say who it will be as.** Run the who-am-I check on the
   connection you will write through, and name the email in your plan
   (*"I'll make this change as ace@dimagi-ai.com"*). A write whose identity you
   did not state is a defect, whoever asked.
2. **"As me" → only a connection whose email is the asker's.** The asker is
   `who_is_asking` in a canopy turn, else `git config user.email`. Check every labs
   connection the session has and use the one that matches.
   - None matches → **stop** and tell them how to add one (below). Never fall back
     to a connection that is someone else, ace@ included.
   - Every write in the task goes through that connection. Do not switch partway.
3. **Prefer a change they approve.** Read the current state first (`workflow_get`,
   `semantic_registry_get`). Propose before saving: `workflow_edit_propose` for a
   workflow, `semantic_registry_validate` before `semantic_registry_create` or
   `semantic_registry_update`. After the write, say what changed, as whom, and how
   to undo it: `labs_config_undo` for labs config, or the before state you recorded.
4. **Only labs can be "as me" today.** ACE's Connect, CommCare HQ, OCS and Drive
   tools act only as ACE's own accounts. A request to change one of those "as me"
   is answered honestly: ACE can do it as ACE (and say so), or the person does it
   themselves. Never present an ACE-account write as theirs.

## Short-lived access to what ACE's own account cannot reach

When ACE's labs account (`ace@dimagi-ai.com`) gets "not found" on something the person
holds, such as the workflows, pipelines or indicator definitions of a real programme,
the first-class way to ask is a **temporary labs token**: one hour, no renewal, approved
by the person in labs. Labs built it for exactly this ("An agent doing one job you asked
for", connect-labs `docs/MCP_SETUP.md` § Which way in; skill
`.claude/skills/labs-token-setup`, § Temporary access for one job).

### Offer it first when ACE's view is partial

"Not found" is not the only signal. ACE's labs account is a member of a handful of
orgs, so a question about programmes, orgs or workflows often gets an answer that is
**partial**, not empty: ACE lists four Kangaroo Care orgs when the person asked which
programmes trigger relearn tasks across labs, and the real programme (a CHC audit, say)
is simply absent. Answering from that list, or telling the person to "ask someone with
wider Labs access", is the defect (#connect-mbw-canopy, 2026-11-17: the person then
asked whether their own ACE access settings were wrong; they were not).

So when ACE's own account sees **fewer orgs, programmes, opportunities or workflows than
the question implies**, the **first reply** does three things, before or alongside
whatever partial answer ACE can give:

1. **Says the view is partial**, and what ACE's account can see (e.g. "ACE's labs
   account sees 4 orgs, all Kangaroo Care").
2. **Says whose limit it is**: *"this is ACE's account, not your access settings"*.
   The person's ACE access (their envelope) is not what labs checks; labs checks
   `ace@dimagi-ai.com`.
3. **Offers the temporary token** (`request_agent_token.py`, below): the person
   approves on a labs page with their passkey, for one hour; the default is **no user
   visit data**, and `--level full` only when the job needs visit rows. Name what ACE
   would read with it.

In a **Slack, email or canopy chat turn**, ACE does not stop at the offer: it runs
`request_agent_token.py ask`, posts the `approve_url` in the same reply, and runs
`collect` on its **next turn in that conversation** (the request waits 30 minutes; after
that, ask again). An answer that tells the person to find someone else with wider access,
without this offer, is never the first reply.

### Dispatched: ask first, then answer what you can

A dispatched check ("Task: … Read-only, change nothing") is where ACE skipped this: in 41 of 91
such sessions from 24 November to 23 December 2026, labs refused ACE's account, and none asked. **"CANNOT
CHECK" for lack of access, with no request made, is not a finished answer.** The ask changes
nothing and the person decides, so "read-only", "send nothing" and "never ask" (the unattended
rule) do not forbid it.

1. Run `request_agent_token.py ask` as soon as labs refuses something the answer needs.
2. Send the `approve_url` at once to where a person will see it:
   - **a canopy conversation dispatched you** (the envelope has a `parent`):
     `report_back_to_parent`, `kind: "blocked"`;
   - **no parent** (someone ran `canopy agent dispatch` in their own Claude Code; that call would
     be a 409): **the reply is the only channel**, so the link goes in it, inside any length the
     brief set. Say it is open for 30 minutes, and that after approving they run
     `canopy agent reply <this turn's id> --prompt "approved"`, which reaches this same session.
     A second `canopy agent dispatch` starts a new one that cannot collect.
3. Do every step that needs no token, and mark the rest *waiting on your approval*, not
   CANNOT CHECK. Do not wait in the turn.
4. On the next turn, `collect <ref>` and finish. "No saved request" means the session moved to
   another machine: ask again.

Access a labs token does not give (Connect admin settings, a CommCare HQ project space, OCS, AWS) is
still CANNOT CHECK: name who can grant it. `hooks/labs_access_guard.py` stops a turn once when labs
refused ACE and no request was made, or the link was never passed on.

### How to ask, and what to do with the token

1. **Say what you will read, and why, before you ask.** Default to **no user visit
   data** (`--no-uservisit-data`): it reads how a programme is built (workflows,
   pipelines, indicator definitions, app structure, solicitations, the org directory,
   targeting) and never a real visit row. Ask for full access only when the job needs
   visit data; that also needs the person's passkey.
   **App structure never needs full access, and neither does a synthetic transplant**
   (`synthetic_clone_opp`: labs profiles on the server with the person's own Connect
   login and keeps only aggregates; connect-labs `docs/SYNTHETIC_OPPS.md` § Which token).
   In the somalia-chc run (2026-12-20) ACE asked five times for full access "to read app
   structure"; all five expired, and one no-user-visit request was approved at once.
   **A token is never the way to START a clone** of sources ACE cannot read: ACE saves the
   definition and the person presses Regenerate on `/labs/synthetic/` under their own
   session (`skills/simulate-existing-programme` step 6; Jonathan, 2026-12-21).
   Name the narrowest level and the exact reason: *what* it reads, and any write it makes.
   **Never block a turn on the approval.** Post the `approve_url` the moment `ask` returns:
   in the reply on the thread, or to the parent session if you were dispatched
   (`report_back_to_parent` / `canopy_sessions_send`). Then go on with every step that does
   not need the token, and `collect` with a short `--wait` (or on the next turn). A turn
   that sits in a long wait holds up every message queued behind it. In the somalia-chc
   session, messages queued behind one 6-hour turn.
2. **Pick labs' helper by where the person is.** Both live in connect-labs
   `.claude/skills/labs-token-setup/`; run from a checkout, or fetch the one file with
   `gh api repos/dimagi-internal/connect-labs/contents/.claude/skills/labs-token-setup/<file>`.
   - **Not on this computer — the usual case** (a Slack, email or canopy chat turn, a
     cloud runner): `request_agent_token.py`. ACE asks with its OWN labs token
     (`$LABS_MCP_TOKEN`), the person approves on a labs page signed in as themselves and
     confirms with their canopy passkey, and the token comes back sealed to a key only
     this script holds:

     ```
     python request_agent_token.py ask https://labs.connect.dimagi.com --reason "what you will read, and why"
     # → one JSON line with `ref` and `approve_url`: give the person approve_url
     python request_agent_token.py collect <ref> --output <private file> --wait 600
     # exit 0 approved (token in the file), 4 still pending, 3 declined or expired
     ```

     The default level is no user visit data; `--level full` only when the job needs
     visit rows. If the person cannot answer within this turn, say the link is waiting
     and `collect` on your next turn in the conversation (it waits 30 minutes).
   - **The person's browser and this session on one computer** (their own Claude Code):
     `python setup_labs_token.py https://labs.connect.dimagi.com --temporary --no-uservisit-data --output <private file>`.
     It redirects their browser to `127.0.0.1` and labs rejects any other callback
     (`connect_labs/mcp/admin_views.py`, `_validate_callback`), so it never works from a
     cloud runner.
3. **Keep it out of chat.** Never ask for the token in chat, never add a vault secret
   for it, and never write a sign-in script against `/o/register/`.
4. **Use it only for the job.** Call labs with `Authorization: Bearer $(cat <file>)`.
   **It only reads, even when it would let you write.** Registering a project, starting a
   sync and changing storage are writes. If the job turns out to need one, stop, name the
   write and its target to the person, and wait for their yes. When you do not know the
   target (which CommCare project holds the data), ask; never register or sync to find out.
   Keep the token out of every output, delete the file when done, and say in the reply
   what you read with it. It does not touch `LABS_MCP_TOKEN` or any `claude mcp` entry.

ACE's own full-access mint (`labs-token-mint`, self-minting for ace@) is a different
thing: it makes ACE's token, not a way to see what the person sees.

## Adding a labs connection that is you

In a terminal, once per computer:

```
claude mcp add --transport http --scope user connect_labs https://labs.connect.dimagi.com/mcp/
```

Then in Claude Code run `/mcp`, choose `connect_labs`, and sign in to labs in the
browser as yourself. Ask ACE "who am I on labs?". It runs the check above and should
answer with your email. If a claude.ai **Connect Labs** connector already exists and
answers as someone else, disconnect it and connect it again as yourself.

Never put your own labs token into `LABS_MCP_TOKEN`. That turns ACE's plugin
connection, and every run step on this computer, into you, and leaves your token in a
file.
