# Preflight, when something is missing or fails

Part of [`SKILL.md`](SKILL.md), which holds the steps every turn runs. Read this when the turn has no
secrets, when a `gog` or `canopy email` call fails, or when the doctor lists a failure or looks wrong.

## Why every raw email call goes through `bin/ace-env`

gog keeps its OAuth client secret in a FILE keyring whose password
lives in the plugin-data `.env` and in no shell profile. A session a canopy RUNNER spawns never
sees it, so an unwrapped call dies with `no TTY available for keyring file backend password
prompt` and ACE's whole email surface — read AND send — is dead for that turn. `bin/ace-env`
loads just that pair and execs the command.

**Do NOT "fix" this with `launchctl setenv`** (canopy email preflight forbids it — it hands the
password to every process of this user) **or with the runner's LaunchAgent plist**: that reaches
the runner DAEMON only, never the Emdash-spawned session a turn actually runs in. Measured
2026-10-12 — plist correctly populated, daemon restarted, `pgrep -P <runner-pid>` zero children,
session still dead. The daemon's own probe keeps passing, which is why canopy-web's
`mailboxes_readable` can advertise the mailbox as readable while no turn can read it.

## Bare runner: no turn env file, and no `.env` or one without its token

First check `$CANOPY_AGENT_ENV_FILE`, as `SKILL.md` says: when it names a readable file, none of this
applies. The rest is for a runner with neither.

A canopy cloud runner's first turn can start with
no plugin-data `.env` at all: no Connect/Drive/OCS credentials and no `ACE_WEB_PAT_TOKEN`, so every
tool call fails and the turn can only say so. Observed 2026-10-27 (Sophie Feintuch's "Archiving
builds"): the first attempt could read nothing and changed nothing; the rerun worked only after
someone minted ACE's ace-web token and installed Chromium by hand. If there is no turn env file and
`~/.claude/plugins/data/ace-ace/.env` is absent, or lacks `ACE_WEB_PAT_TOKEN` and the request
touches ace-web, run `bash "$(ace-root)/bin/ace-setup"`
FIRST. It writes `.env` from the vault, installs the Chromium the ace-web mint needs, and mints
ACE's own token. MCP servers started before the write keep their old env until Claude restarts, so
for the rest of this turn reach ace-web with the token read from `.env`, never `source` the file
(values contain shell metacharacters; it prints fragments of stored passwords).

## The doctor's time and its verdict

**It is slow and silent.** It runs ~3-4 minutes (measured 3m39s, 2026-09-01) because it makes live HTTP
probes per MCP and walks Drive's opp layout, and it pipes through `tee`, so a foreground run
emits NOTHING until it exits — it just blows the harness 120s Bash timeout and gets backgrounded
anyway, minus the interim output. On a cloud runner, the foreground run with the inbox pull as a parallel
call gets the same overlap without a background task. `run_in_background` is DENIED there by canopy's
`one_shot_turn_guard` (a background task can never resume a session that has ended).
`--no-live` skips the live probes if you only need the static checks.

**Why the `TURN-BLOCKING` list and not the aggregate** (dimagi-internal/ace#1189): a revoked Gmail refresh
token leaves every inbound and outbound path dead while the old aggregate still printed `FAIL: 0 / HEALTHY —
ACE works; warnings below are non-fatal`, because a Gmail-less machine legitimately still runs most of
`/ace:run`. The `fix:` lines are all one-command remediations: `gog login …`, or installing the canopy CLI.
A turn that continues past a blocking item reads an empty inbox
and reports "nothing to do", which is indistinguishable from a genuinely quiet mailbox — the
silent-failure shape this whole preflight exists to prevent.

**Why `--installed`:** `ace-doctor` defaults to `MODE=self` and audits whichever copy you invoke, so a bare
`bin/ace-doctor` run from an emdash worktree audits the *checkout* — which has no `node_modules`
until someone runs `npm ci` there, and which never executes anything. ACE runs from the installed
plugin (`~/.claude/plugins/cache/ace/ace/<version>/`), so the checkout's deps are irrelevant to
whether a turn can run. Auditing the wrong copy yields `FAIL deps` → `Verdict: BROKEN — ACE will
not function` on a machine that is in fact HEALTHY, every turn, which is how a preflight verdict
becomes noise people route around. (`agents/ace-orchestrator.md` § preflight already resolves the
install path for the same reason — this keeps turns consistent with runs.)

## Dead gog auth

**Why a `PASS gog_auth` proves nothing** (dimagi-internal/ace#1338): the probe classifies failure by matching a
denylist of gog error strings, and gog's "no token for this (mailbox, client) pair" message
(`No auth for gmail <mailbox>.`) matches none of them, so a mailbox that cannot make a single
call reports `PASS … live scopes OK`. That is the #1189 gate defeated at its source. So run the
inbox pull yourself as the real preflight.

If the read fails under the configured client, check
`gog auth tokens list` for a `token:<client>:<mailbox>` key: the pair, not the account, is what
gog stores, and `gog auth list` collapses to one row per account so it can hide a working token
(which also misroutes canopy's `reconcile_client` onto a revoked one).

**Where the mailbox and client come from:** the mailbox is the literal from `config/agent.json`; the client
comes from `canopy email client`.
The two fleet clients (`canopy`, `canopy-web`) are one app — never type a client name; `canopy email client`
picks the one this machine holds a token under. `$ACE_GMAIL_ACCOUNT` /
`$ACE_GMAIL_CLIENT` were RETIRED with ace#1147 and expand to EMPTY in a shell.

Dead gog auth: **preferred fix is the canopy-web "Connect Google
mailbox" button** (self-service, no terminal); terminal alternative: `gog login
ace@dimagi-ai.com --client canopy --services gmail,calendar,drive,docs,slides,sheets,forms` —
always the FULL scope list, since a narrower `--services` (e.g. just `gmail`) **replaces** the
grant and drops the other scopes rather than adding to them. **The gog client is a SHARED
fleet client (`canopy` or `canopy-web`), not per-agent** — same as eva/hal/ada; what's per-agent is the mailbox
(`--account`). `config/agent.json`'s `gog_client` is the declared preference that `canopy email client` reconciles; setting
it to `ace` kills every read/send, because no `credentials-ace.json` exists and the remedy it
prints is an interactive browser OAuth a headless turn can't run (jjackson/ace#1147).
