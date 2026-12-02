# ACE — AI Connect Engine

Dimagi's AI partner for Connect programs. ACE does two jobs:

- **Builds new Connect opportunities end to end** with `/ace:run`: a program idea becomes a
  Program Design Document, Learn and Deliver apps, a Connect program and opportunity, a
  support chatbot, QA and training material, a synthetic-data demo, a solicitation, and
  then partner (LLO) onboarding, monitoring and closeout.
- **Maintains and supports live programs**: it answers questions from a live read and
  changes apps, opportunity configuration, bots and reports as a program project.

Every run is reviewed by people in **ace-web**
([`labs.connect.dimagi.com/ace/`](https://labs.connect.dimagi.com/ace/)), the web app that
renders each run from its Drive state: a public run summary, a members' workbench, and
per-decision comments that write back to the run. ACE also takes work by email
(`ace@dimagi-ai.com`), Slack and canopy-web; who may steer it is decided on canopy-web.

ACE is a Claude Code plugin on the canopy plugin architecture: agents orchestrate skills,
skills are prompt-based capability definitions, and MCP servers give programmatic access to
the systems ACE works in (Google Drive, CommCare HQ, Connect, Connect Labs, Open Chat
Studio, an Android emulator).

## Install

You need:

- **canopy** (plugin and CLI, 0.2.681 or newer), signed in to canopy-web (`/canopy:setup`),
  with access to the `ace` agent. That access is what lets `/ace:setup` fill your `.env`
  from ACE's Canopy vault; nobody pastes secrets by hand.
- **Node.js 18+** with `npm`.
- **Network reach** to `connect.dimagi.com`, `commcarehq.org`, `labs.connect.dimagi.com`,
  `openchatstudio.com` and `googleapis.com` (`/ace:doctor` reports each host).
- The **Nova** plugin, which ACE uses to author CommCare apps:
  `/plugin marketplace add voidcraft-labs/nova-marketplace`, then
  `/plugin install nova@nova-marketplace`.

Then, in the project where you want to use ACE:

```
canopy agent use ace     # once, in a terminal: sign-in, licence, plugin, env (safe to re-run)
/ace:setup               # in Claude Code: deps, .env from the vault, closing /ace:doctor
/ace:doctor              # any time: PASS / WARN / FAIL per check, with the fix
```

`canopy agent use ace` prints NEEDS YOU with the exact link or person for anything it
cannot fix itself. After `/ace:setup`, quit and reopen Claude Code so the MCP servers start
with the new `.env`. Android emulator work uses a leased cloud emulator by default, so no
local Android setup is needed; `/ace:mobile-bootstrap` sets up a local one if you want it.

Working on ACE itself? Clone this repo, `npm install`, and run Claude Code from the
checkout; `/ace:setup` and `/ace:doctor` detect a dev checkout.

## First run

```
/ace:run --dry-run                    # zero-arg smart defaults; effectful actions are logged, not done
/ace:run <opp> --mode review          # a real run that pauses at every phase checkpoint
/ace:run <workspace>/<opp>            # build inside a partner workspace's own tenancy
/ace:status                           # where every opportunity stands
/ace:step <skill> <opp>               # one step on its own
/ace:turn                             # process the inbox and the canopy-web board
```

`/ace:run` with no arguments generates a `smoke-<timestamp>` opportunity and walks you
through picking a source document. Every flag is documented in
[`commands/run.md`](commands/run.md); `ls commands/` lists every slash command.

The ten phases are idea-to-design → scenarios-and-acceptance → commcare-setup →
connect-setup → ocs-setup → qa-and-training → synthetic-data-and-workflows →
solicitation-management → execution-manager → closeout. Phases 1–7 involve no partner at
all; Phase 9 is the first direct contact with the selected LLO.

## Staying current

`/ace:update` pulls the latest release; then run `/reload-plugins`, and fully restart
Claude Code whenever MCP code or `.env` changed. `/ace:setup --auto-update` adds a
background update check at session start. Your `.env` lives in `$CLAUDE_PLUGIN_DATA`,
outside the versioned cache, so updates carry it forward. Release notes:
[CHANGELOG.md](CHANGELOG.md).

## Where to read next

- [CLAUDE.md](CLAUDE.md) — the agent guide: topology, phases, operating model, conventions,
  gotchas. Start here before changing ACE.
- [`playbook/README.md`](playbook/README.md) — how to do X on each surface, with the
  per-integration references under [`playbook/integrations/`](playbook/integrations/).
- [`agents/orchestrator-reference.md`](agents/orchestrator-reference.md) — run-state schemas,
  the phase write-back contract, pause points.
- [`skills/README.md`](skills/README.md) — how skills are written, including the `-qa` /
  `-eval` pattern.
- [`docs/atom-schemas.md`](docs/atom-schemas.md) — every MCP atom ACE serves, generated.
- [`docs/learnings/`](docs/learnings/) — durable lessons;
  [`docs/superpowers/specs/`](docs/superpowers/specs/) — dated design specs.
- To size the system, count it live: `ls agents/*.md | wc -l`, `ls -d skills/*/ | wc -l`,
  `ls commands/*.md | wc -l`, and the `mcpServers` keys in `.claude-plugin/plugin.json`.

## Related repos

- **[ace-web](https://github.com/dimagi-internal/ace-web)** — the run-review web app above.
  Its own design specs live in that repo.
- **[connect-labs](https://github.com/dimagi-internal/connect-labs)** — Connect Labs, whose
  MCP ACE calls for solicitations, synthetic data, workflows and the supply chain.
- **Planning spreadsheet:** https://docs.google.com/spreadsheets/d/1XxcPxK1oYtDxcfmElBb73U2UtLYEodiaMUazjmEVAWE/edit
