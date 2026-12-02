# Which ACE code is this session actually running?

Moved out of `CLAUDE.md § MCP changes need a full Claude restart` on 2026-12-02;
the one-line check stays there.

## On-disk version files cannot see the running subprocess

`VERSION` and `installed_plugins.json` are on-disk facts. A session that auto-updated
on startup can rewrite them about a second AFTER it already spawned its MCP children
from the previous version, so both read correctly while the live code is stale.

Live case, 2026-07-26 (ace#957 validation): both files read `0.13.665` while the
running `mobile-server` was `0.13.661`. A whole session nearly went into validating
code that was never loaded. Main bumps about nine times a day, so a fresh session is
necessary but not sufficient: it must have started *after* the update landed.

## The check, and why its output can still lie

```bash
ps -eo ppid,command | awk -v c="$PPID" '$1==c' | grep -o "cache/[^/]*/ace/[0-9.]*" | sort -u
```

`$PPID` inside a Bash tool call is this session's `claude` pid, so this binds to this
session's MCP children and ignores orphans from sibling sessions. The cache path is
`cache/<marketplace>/ace/<v>/`, so the grep matches any marketplace. (It used to grep
`ace/ace/0\.[0-9.]*`, which printed nothing for an `ace@canopy-agents` install; fixed
2026-12-02 in CLAUDE.md and `agents/ace-orchestrator.md`, whose two copies
`test/scripts/ace-root-tsx.test.ts` keeps identical.)

It prints a DIRECTORY NAME. The cache dir is named from `.claude-plugin/plugin.json`,
but filled from the marketplace clone's HEAD, and when those drift the label is wrong:
on 2026-07-27 `cache/ace/ace/0.13.667/` contained `0.13.670` code (its own `VERSION`
file said so), so the check reported stale code that was actually current. The
authoritative read is the `VERSION` file inside the directory the process runs from:

```bash
cat ~/.claude/plugins/<cache/<marketplace>/ace/<v> from the check above>/VERSION
```

The drift that caused this is gated in CI by `scripts/check-version-unique.ts`, run
from `clean-install` (main's only required check), which reads `origin/main` live
(ace#1593). `version-check.yml` compares against the PR's captured base sha, which two
PRs off one base both satisfy while bumping to the same value; that is how 4 of about
20 PRs in one 2026-08-24 sweep shipped duplicate versions, 3 of them unreachable by
`/ace:update` until a follow-up bump.

## Recipes are re-read from the LAUNCH directory

`mcp/mobile/recipes/*.yaml` are re-read from disk per call, so they can be hot-patched
in the plugin cache. But a live subprocess re-reads them from the version directory it
was LAUNCHED from, so after an `/ace:update` it keeps serving the old version's recipes,
faithfully and with no symptom. Hot-patch the directory the `$PPID` check names, not
the newest one. Measured on bednet-check-2-visit/20260817-1720: a Phase 6 device walk
ran against recipes 15 versions stale, five of them changed.
