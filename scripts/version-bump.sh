#!/usr/bin/env bash
# version-bump.sh — bump VERSION across the four files that carry it.
#
# ## A bare run does NOT bump
#
# A PR does not carry a version bump: `.github/workflows/auto-version-bump.yml`
# runs `version-bump.sh --ci` on main after every merge and pushes the bump with
# the repository's write deploy key. A bare run (and `--expect-branch` alone)
# runs the shared-worktree guard, prints the current VERSION and exits 0.
# `--force` bumps by hand; `--rebase-first` rebases onto origin/main (taking
# main's version files) and bumps only with `--force`.
#
# Atomically bump VERSION across worktrees.
#
# Mirrors `canopy version bump`: fetches origin/main, picks
# `max(local, origin/main) + patch+1`, writes VERSION, then delegates to
# scripts/sync-version.sh to propagate the new value into the three JSON
# files (package.json, .claude-plugin/plugin.json, .claude-plugin/marketplace.json).
#
# Why fetch origin first: two parallel emdash worktrees have repeatedly
# bumped VERSION to the same number, producing a deterministic merge
# conflict on every rebase. Pulling origin/main's VERSION before deciding
# the next number lets a sibling worktree's bump be visible.
#
# Doesn't fully solve concurrent pushes — the second push will still need
# a re-bump — but it removes the common case where the user forgot to
# fetch before bumping.
#
# Usage:
#   scripts/version-bump.sh                 # guard only; no bump (main is bumped after merge)
#   scripts/version-bump.sh --force         # fetch origin, compute next, write
#   scripts/version-bump.sh --ci            # the post-merge workflow's bump, on main
#   scripts/version-bump.sh --dry-run       # print the next version without writing
#   scripts/version-bump.sh --rebase-first  # rebase onto origin/main (auto-resolving
#                                           # version-file conflicts; package.json is
#                                           # 3-way merged and the lockfile regenerated,
#                                           # so a PR's new dependency survives); with
#                                           # --force, then bump
#   scripts/version-bump.sh --expect-branch <name>
#                                           # refuse (exit 4) unless HEAD is still on
#                                           # <name>. See § Shared-worktree guard below.
#
# Env:
#   ACE_VERSION_CLAIMS  unset  -> ask GitHub which versions OPEN PRs have already
#                                 claimed, and bump past those too (see § Claimed
#                                 versions below)
#                       <list> -> use exactly these space/newline-separated versions
#                                 as the claim set; skip the GitHub scan (tests, and
#                                 anyone scripting the bump)
#                       none   -> no claim awareness at all; pre-ace#1914 behaviour
#
# Output: prints the new version on the last line of stdout.

set -euo pipefail

DRY_RUN=0
REBASE_FIRST=0
CI_MODE=0
FORCE=0
EXPECT_BRANCH=""
while [ $# -gt 0 ]; do
  case "$1" in
    --dry-run) DRY_RUN=1 ;;
    --rebase-first) REBASE_FIRST=1 ;;
    --ci) CI_MODE=1 ;;
    --force) FORCE=1 ;;
    --expect-branch)
      shift
      EXPECT_BRANCH="${1:-}"
      [ -n "$EXPECT_BRANCH" ] || { echo "version-bump: --expect-branch needs a branch name" >&2; exit 2; }
      ;;
    -h|--help)
      sed -n '2,24p' "$0" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *) echo "version-bump: unknown arg: $1" >&2; exit 2 ;;
  esac
  shift
done

## Shared-worktree guard (ace#2001) — FIRST, before any git read or write.
#
# A dispatched subagent inherits its dispatcher's working directory. Without
# `isolation: "worktree"` on the Agent call it runs `git checkout -b`,
# `git add -A` and THIS SCRIPT inside the orchestrator's own worktree, at the
# same time as the orchestrator. Measured on poverty-graduation/20260905-0924:
# a Phase 1 subagent's checkout at 09:48:13 moved the branch under a live
# `/ace:run`, and the orchestrator's next commit at 10:08:16 landed on the
# subagent's branch — PRs #1995 and #1999 still share one head branch under
# unrelated titles. Nothing errored, which is why it survived: both actors run
# `git add -A`, which cannot tell whose file it is staging.
#
# The real fix is the isolation flag. This is the backstop for any dispatch
# path that forgets it, and it is placed at the START of the ship loop's first
# command so it fires BEFORE `git add -A` — the step that does the damage.
# It catches both sides of that incident: the subagent that checked out under
# someone, and the orchestrator that was checked out from under.
#
# Opt-in on purpose: a bare run behaves exactly as before, so no existing
# caller (including `--rebase-first` from land-pr.sh, which has its own,
# stronger ancestry guard) changes behaviour.
if [ -n "$EXPECT_BRANCH" ]; then
  CURRENT_BRANCH="$(git rev-parse --abbrev-ref HEAD 2>/dev/null || echo '')"
  if [ "$CURRENT_BRANCH" != "$EXPECT_BRANCH" ]; then
    echo "version-bump: REFUSING to bump — branch is '$CURRENT_BRANCH', caller expected '$EXPECT_BRANCH'." >&2
    echo "  Someone checked out under you, or you are in the wrong worktree (ace#2001)." >&2
    echo "  Do NOT 'git add -A' here — it would stage another agent's in-progress edits." >&2
    echo "  Dispatch fix-and-ship subagents with isolation: \"worktree\"." >&2
    exit 4
  fi
fi

REPO_ROOT="$(git rev-parse --show-toplevel)"
VERSION_FILE="$REPO_ROOT/VERSION"

# Version files that have deterministic rebase conflicts when parallel
# worktrees bump in parallel. --rebase-first auto-resolves these with --ours,
# then re-runs the bump (so the new version is computed against the freshly
# rebased origin/main) and folds it into the rebased tip.
#
# Deleted by accident in 0.13.1046 and restored in 0.13.10xx. `set -u` turned
# every one of the four references below into an unbound-variable error, which
# meant --rebase-first stopped `git add`-ing the bump AND stopped running the
# guard that exists to catch exactly that (jjackson/ace#578). The recovery
# command in skills/shipping produced a branch whose code was new and whose
# VERSION still matched main's — silently, because the loud half died too.
#
# package-lock.json IS here, and the reasoning that once excluded it was
# backwards (dimagi-internal/ace#1778). It used to read "sync-version.sh rewrites
# it from VERSION rather than merging it, so it does not take a rebase conflict"
# — but being rewritten from VERSION is precisely what MAKES it conflict: two
# parallel branches rewrite the same two lines to different values, the identical
# mechanism as the other four. It is tracked, carries "version" at the top level
# and at packages[""], sync-version.sh rewrites and `git add`s it, and it changes
# in every bump commit. So a real parallel collision conflicted in FIVE files
# while this list covered four, the all-conflicts-are-version-files test below
# failed, and --rebase-first aborted on the exact scenario it exists to handle.
#
# But --ours is NOT safe for it, nor for package.json: both carry dependencies
# as well as the version. They are resolved by content instead — see
# _resolve_rebase_step below (ace#3548).
VERSION_FILES=(
  "VERSION"
  "package.json"
  ".claude-plugin/plugin.json"
  ".claude-plugin/marketplace.json"
  "package-lock.json"
)

# ## package.json / package-lock.json are not version-only (ace#3548)
#
# They used to be resolved with `--ours` like the other three, which took main's
# copy WHOLESALE and silently dropped any dependency the PR added (PR #3542 lost
# `sharp` from both files on two rebases; three merge-queue runs went red on
# heads without it). So they are resolved by content:
#   package.json      3-way merge (scripts/merge-package-json.mjs): main's
#                     version, the PR's dependency changes, main's other changes;
#                     a key both sides changed differently aborts the rebase.
#   package-lock.json start from main's copy, then — if the merged package.json
#                     differs from main's in anything but "version" —
#                     regenerate it with `npm install --package-lock-only
#                     --ignore-scripts`. A failed regeneration aborts the rebase.
# sync-version.sh still rewrites both files' version keys afterwards.
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

_abort_rebase() {
  local line
  for line in "$@"; do echo "version-bump: $line" >&2; done
  git rebase --abort 2>/dev/null || true
  exit 1
}

# Does the working-tree package.json differ from <rev>'s in anything but
# "version"? Prints "same" or "differs". During a rebase HEAD is main plus the
# commits replayed so far — the side the lockfile was taken from.
_pkg_differs_from() {
  local rev="$1" tmp
  tmp="$(mktemp "${TMPDIR:-/tmp}/version-bump-pkg.XXXXXX")"
  git show "$rev:package.json" >"$tmp" 2>/dev/null || : >"$tmp"
  node -e '
    const fs = require("fs");
    const read = (p) => { const r = fs.readFileSync(p, "utf8"); return r.trim() ? JSON.parse(r) : {}; };
    const a = read(process.argv[1]), b = read(process.argv[2]);
    delete a.version; delete b.version;
    const canon = (v) => Array.isArray(v) ? "[" + v.map(canon).join(",") + "]"
      : (v && typeof v === "object") ? "{" + Object.keys(v).sort().map((k) => JSON.stringify(k) + ":" + canon(v[k])).join(",") + "}"
      : JSON.stringify(v);
    console.log(canon(a) === canon(b) ? "same" : "differs");
  ' "$tmp" "$REPO_ROOT/package.json"
  rm -f "$tmp"
}

# Resolve one stopped rebase step; aborts the rebase (exit 1) on anything it
# cannot resolve safely.
_resolve_rebase_step() {
  local conflicted f vf match non_version="" b o t res
  conflicted="$(git diff --name-only --diff-filter=U || true)"
  if [ -z "$conflicted" ]; then
    _abort_rebase "rebase failed but no conflict files reported"
  fi
  while IFS= read -r f; do
    [ -z "$f" ] && continue
    match=0
    for vf in "${VERSION_FILES[@]}"; do
      if [ "$f" = "$vf" ]; then match=1; break; fi
    done
    if [ "$match" = "0" ]; then non_version="$non_version $f"; fi
  done <<<"$conflicted"
  if [ -n "$non_version" ]; then
    echo "version-bump: real conflicts outside version files — aborting rebase:" >&2
    echo "$non_version" | tr ' ' '\n' | sed '/^$/d; s/^/  /' >&2
    git rebase --abort
    exit 1
  fi

  echo "version-bump: auto-resolving version-file conflicts"
  # Version-only files: main's copy; sync-version.sh rewrites the value next.
  for vf in VERSION .claude-plugin/plugin.json .claude-plugin/marketplace.json; do
    if echo "$conflicted" | grep -qx "$vf"; then
      git checkout --ours -- "$vf"
      git add -- "$vf"
    fi
  done

  if echo "$conflicted" | grep -qx "package.json"; then
    b="$(mktemp)"; o="$(mktemp)"; t="$(mktemp)"
    git show :1:package.json >"$b" 2>/dev/null || : >"$b"
    git show :2:package.json >"$o"
    git show :3:package.json >"$t"
    # From /: a --require in NODE_OPTIONS (every agent session on a cloud machine has one) makes Node
    # read package.json in the working directory first, and here that file holds conflict markers.
    if ! res="$(cd / && node "$SCRIPT_DIR/merge-package-json.mjs" "$b" "$o" "$t" "$REPO_ROOT/package.json" 2>&1)"; then
      rm -f "$b" "$o" "$t"
      _abort_rebase "package.json has a real (non-version) conflict — aborting rebase (ace#3548):" \
        "$res" \
        "resolve it by hand, then regenerate the lock: npm install --package-lock-only --ignore-scripts"
    fi
    rm -f "$b" "$o" "$t"
    git add -- package.json
  fi

  if echo "$conflicted" | grep -qx "package-lock.json"; then
    git checkout --ours -- package-lock.json
    if [ "$(_pkg_differs_from HEAD)" = "differs" ]; then
      echo "version-bump: package.json carries dependency changes — regenerating package-lock.json (ace#3548)"
      if ! (cd "$REPO_ROOT" && npm install --package-lock-only --ignore-scripts --no-audit --no-fund >/dev/null); then
        _abort_rebase "could not regenerate package-lock.json (npm install --package-lock-only failed) — aborting rebase (ace#3548)." \
          "taking main's lockfile instead would silently drop this branch's dependencies."
      fi
    fi
    git add -- package-lock.json
  fi
}

if [ "$REBASE_FIRST" = "1" ]; then
  echo "version-bump: --rebase-first set; fetching + rebasing onto origin/main"
  git fetch origin main --quiet
  if ! git rebase origin/main; then
    # Each replayed commit can stop on its own version-file conflict (a branch
    # that bumped more than once), so resolve and continue until it completes.
    steps=0
    while :; do
      _resolve_rebase_step
      if GIT_EDITOR=true git rebase --continue; then break; fi
      steps=$((steps + 1))
      if [ "$steps" -ge 100 ]; then
        _abort_rebase "rebase still stopping after $steps resolved steps — aborting"
      fi
    done
  fi
fi

# No bump unless asked for: main is bumped after each merge (auto-version-bump.yml).
if [ "$FORCE" = "0" ] && [ "$CI_MODE" = "0" ] && [ "$DRY_RUN" = "0" ]; then
  echo "version-bump: no bump — main is bumped after each merge (auto-version-bump.yml). Pass --force to bump by hand."
  tr -d '[:space:]' < "$VERSION_FILE"; echo
  exit 0
fi

if [ ! -f "$VERSION_FILE" ]; then
  echo "ERROR: VERSION file not found at $VERSION_FILE" >&2
  exit 1
fi

LOCAL_VERSION="$(tr -d '[:space:]' < "$VERSION_FILE")"

# Validate semver-ish: MAJOR.MINOR.PATCH (digits only, three parts).
_is_semver() {
  [[ "$1" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]
}

if ! _is_semver "$LOCAL_VERSION"; then
  echo "ERROR: local VERSION '$LOCAL_VERSION' is not MAJOR.MINOR.PATCH" >&2
  exit 1
fi

# Best-effort fetch — never fail the bump if the network is down.
# Skipped in --ci: the workflow runs ON main, so local IS origin, and fetching
# would race the very push that triggered it.
ORIGIN_VERSION=""
if [ "$CI_MODE" = "0" ] && git fetch origin main --quiet 2>/dev/null; then
  if ORIGIN_RAW="$(git show origin/main:VERSION 2>/dev/null)"; then
    ORIGIN_RAW="$(echo "$ORIGIN_RAW" | tr -d '[:space:]')"
    if _is_semver "$ORIGIN_RAW"; then
      ORIGIN_VERSION="$ORIGIN_RAW"
    fi
  fi
fi

# Pick the higher of (local, origin) by numeric comparison of components,
# then bump patch by 1. This is semver-aware: 0.10.10 > 0.10.9 (not lex).
_max_version() {
  local a="$1" b="$2"
  if [ -z "$b" ]; then echo "$a"; return; fi
  if [ -z "$a" ]; then echo "$b"; return; fi
  IFS='.' read -r a1 a2 a3 <<<"$a"
  IFS='.' read -r b1 b2 b3 <<<"$b"
  if   [ "$a1" -gt "$b1" ]; then echo "$a"
  elif [ "$a1" -lt "$b1" ]; then echo "$b"
  elif [ "$a2" -gt "$b2" ]; then echo "$a"
  elif [ "$a2" -lt "$b2" ]; then echo "$b"
  elif [ "$a3" -gt "$b3" ]; then echo "$a"
  else echo "$b"
  fi
}

BASE="$(_max_version "$LOCAL_VERSION" "$ORIGIN_VERSION")"

# ## Claimed versions (ace#1914)
#
# `max(local, origin/main) + 1` is computed at COMMIT time, and a sibling
# worktree's bump is invisible until its PR MERGES. So two branches that bump in
# the same window pick the SAME number, the first merges, and the second's
# `clean-install` fails with "VERSION <n> is ALREADY on origin/main".
#
# Measured on the 60 clean-install runs ending 2026-09-04: 12 failures (20% red),
# 11 of them VERSION contention, and **9 of those 11 were literally this** —
# `ALREADY on origin/main`, twice with two branches on the same number
# (0.13.1115 x2, 0.13.1122 x2). Only 1 was a stale branch (`BEHIND`).
#
# A competing branch's claim IS visible before it merges: the ship loop pushes
# before it opens the PR, so the number it took is readable off the open PR's
# head. Reading it here removes the duplicate-number case, which is the case
# nine failures in ten actually were.
#
# Best-effort by construction: no `gh`, no network, no permission, a malformed
# answer — any of those and we fall through to exactly the pre-ace#1914
# behaviour. This must never be able to FAIL a bump; it can only ever raise the
# floor. But it must SAY when it fell through (ace#3095): a GraphQL rate limit
# once made the scan return nothing silently, and 8 open PRs took 0.13.1959.
_claim_is_sane() {
  # A claim only counts if it is plausibly the same release line as BASE and
  # within a small distance of it. Without this one typo'd 0.99.0 on some open
  # PR would poison every bump in the repo until that PR closed.
  local c="$1" b="$2"
  _is_semver "$c" || return 1
  IFS='.' read -r c1 c2 c3 <<<"$c"
  IFS='.' read -r b1 b2 b3 <<<"$b"
  [ "$c1" = "$b1" ] || return 1
  [ "$c2" = "$b2" ] || return 1
  [ "$c3" -gt "$b3" ] || return 0   # at or below BASE: harmless, max() ignores it
  [ $((c3 - b3)) -le 500 ]
}

# Owner/name from the origin URL, with no network call. `gh repo view` is
# GraphQL, so under the secondary rate limit it printed nothing and the scan
# returned zero claims (ace#3095) — it is kept only as a fallback for a remote
# whose URL this cannot parse.
_origin_slug() {
  local url
  url="$(git remote get-url origin 2>/dev/null || true)"
  case "$url" in
    https://github.com/*|http://github.com/*) url="${url#*://github.com/}" ;;
    git@github.com:*)                          url="${url#git@github.com:}" ;;
    ssh://git@github.com/*)                    url="${url#ssh://git@github.com/}" ;;
    *) url="" ;;
  esac
  url="${url%/}"; url="${url%.git}"
  case "$url" in
    */*/*|"") ;;                       # not owner/name — fall through to gh
    */*) echo "$url"; return 0 ;;
  esac
  gh repo view --json nameWithOwner -q .nameWithOwner 2>/dev/null || true
}

# Loud, on stderr (stdout is the claim list). Fails OPEN on purpose — the
# contract above is that this can never fail a bump, and `clean-install`'s
# uniqueness check is the backstop — but never SILENTLY: a scan that could not
# run is not a scan that found no claims (ace#3095: 8 PRs on 0.13.1959).
_claim_scan_failed() {
  echo "version-bump: claim scan FAILED ($1) — version may collide with an open PR" >&2
}

_scan_open_pr_claims() {
  # No remote -> no GitHub -> no claims. Checked first so a fixture or an
  # offline clone never pays for a `gh` round-trip that can only fail.
  git remote get-url origin >/dev/null 2>&1 || return 0
  if ! command -v gh >/dev/null 2>&1; then
    _claim_scan_failed "gh not on PATH"
    return 1
  fi
  local slug
  slug="$(_origin_slug)"
  if [ -z "$slug" ]; then
    # A github.com origin always parses, so an empty slug here means a
    # non-GitHub origin (a fixture's local bare remote) that gh could not map
    # either: no GitHub, no claims — same as no remote.
    case "$(git remote get-url origin 2>/dev/null)" in
      *github.com*) _claim_scan_failed "could not resolve owner/repo for origin"; return 1 ;;
      *) return 0 ;;
    esac
  fi
  # OUR OWN open PR is not a competitor, and counting it inflates the bump by one
  # on every recovery. Observed 2026-09-04 shipping ace#1776: origin/main was
  # 0.13.1151 and PR #1938's own head already read 0.13.1152, so
  # `--rebase-first` "bumped past v0.13.1152, already claimed by an open PR" and
  # produced 0.13.1153 — correct-but-wasteful once, and +1 more on every
  # subsequent rebase of the same PR. Exclude the PR whose head branch is the
  # branch we are standing on.
  local self_branch
  self_branch="$(git rev-parse --abbrev-ref HEAD 2>/dev/null || true)"
  # REST, not `gh pr list`: GraphQL has its own (secondary) rate limit, which a
  # burst of parallel shippers trips — exactly when claims matter most.
  local rows err
  err="$(mktemp "${TMPDIR:-/tmp}/version-bump-scan.XXXXXX")"
  if ! rows="$(gh api --paginate "repos/$slug/pulls?state=open&per_page=100" \
                 --jq '.[] | "\(.head.ref)\t\(.head.sha)"' 2>"$err")"; then
    _claim_scan_failed "listing open PRs: $(head -c 200 "$err" | tr '\n' ' ')"
    rm -f "$err"
    return 1
  fi
  rm -f "$err"
  [ -n "$rows" ] || return 0
  local name oid v unread=0
  while IFS="$(printf '\t')" read -r name oid; do
    [ -n "$oid" ] || continue
    if [ -n "$self_branch" ] && [ "$name" = "$self_branch" ]; then
      continue
    fi
    v="$(gh api "repos/$slug/contents/VERSION?ref=$oid" \
           -H "Accept: application/vnd.github.raw" 2>/dev/null | tr -d '[:space:]' || true)"
    if [ -n "$v" ]; then echo "$v"; else unread=$((unread + 1)); fi
  done <<<"$rows"
  if [ "$unread" -gt 0 ]; then
    _claim_scan_failed "could not read VERSION on $unread open PR head(s)"
    return 1
  fi
}

CLAIMS_RAW=""
CLAIMS_SOURCE="none"
# --ci runs ON main, where "open PRs" is not a meaningful question and the extra
# round-trips would only slow the post-merge job. Everywhere else, including
# --dry-run, resolve claims so the number printed is the number you would get.
if [ "$CI_MODE" = "0" ]; then
  case "${ACE_VERSION_CLAIMS-}" in
    none) CLAIMS_SOURCE="disabled" ;;
    "")   CLAIMS_SOURCE="open-prs"
          # A partial scan still contributes what it read; only the label changes.
          CLAIMS_RAW="$(_scan_open_pr_claims)" || CLAIMS_SOURCE="open-prs, scan FAILED" ;;
    *)    CLAIMS_RAW="${ACE_VERSION_CLAIMS}"; CLAIMS_SOURCE="ACE_VERSION_CLAIMS" ;;
  esac
fi

CLAIMED_MAX=""
if [ -n "$CLAIMS_RAW" ]; then
  for c in $CLAIMS_RAW; do
    if _claim_is_sane "$c" "$BASE"; then
      CLAIMED_MAX="$(_max_version "$c" "$CLAIMED_MAX")"
    fi
  done
fi
if [ -n "$CLAIMED_MAX" ]; then
  BASE="$(_max_version "$BASE" "$CLAIMED_MAX")"
fi

IFS='.' read -r MAJOR MINOR PATCH <<<"$BASE"
NEXT="${MAJOR}.${MINOR}.$((PATCH + 1))"

ORIGIN_DISPLAY="${ORIGIN_VERSION:-(unreachable)}"

if [ "$DRY_RUN" = "1" ]; then
  echo "would bump to v$NEXT"
  echo "  local=v$LOCAL_VERSION  origin/main=v$ORIGIN_DISPLAY"
  if [ -n "$CLAIMED_MAX" ]; then
    echo "  highest version claimed by an open PR=v$CLAIMED_MAX (source: $CLAIMS_SOURCE)"
  elif [ "$CLAIMS_SOURCE" = "open-prs, scan FAILED" ]; then
    echo "  open-PR claim scan FAILED — this number may already be claimed"
  fi
  echo "$NEXT"
  exit 0
fi

# Write VERSION first; sync-version.sh propagates to the JSON files. We do
# this in the same process so a partial write (VERSION updated, JSONs not)
# is the only failure mode worth thinking about — and sync-version.sh runs
# with `set -e` so any propagation error surfaces immediately.
echo "$NEXT" > "$VERSION_FILE"
"$REPO_ROOT/scripts/sync-version.sh" >/dev/null

# --ci also stamps the CHANGELOG. Authors write under `## Unreleased` because a
# PR cannot know its own number any more — the number is decided here, ~30s
# after the merge. Without this the heading would sit at "Unreleased" forever
# and the changelog would stop being a version history.
#
# Only ever rewrites a heading that is literally `## Unreleased`; if a PR
# hand-wrote a version heading, it is left exactly as-is.
if [ "$CI_MODE" = "1" ] && [ -f "$REPO_ROOT/CHANGELOG.md" ]; then
  TODAY="$(date -u +%Y-%m-%d)"
  if grep -qE '^## Unreleased' "$REPO_ROOT/CHANGELOG.md"; then
    if [ "$(uname)" = "Darwin" ]; then
      sed -i '' "s/^## Unreleased.*$/## ${NEXT} — ${TODAY}/" "$REPO_ROOT/CHANGELOG.md"
    else
      sed -i "s/^## Unreleased.*$/## ${NEXT} — ${TODAY}/" "$REPO_ROOT/CHANGELOG.md"
    fi
    echo "  stamped: CHANGELOG.md '## Unreleased' -> '## ${NEXT} — ${TODAY}'"
  fi
fi

# In --rebase-first mode the rebased tip carries origin/main's (old) version,
# because the version-file conflicts were auto-resolved with --ours (which, in a
# rebase, means upstream/origin-main). The bump above was written to the WORKING
# TREE only — so without this step the pushed branch ships the code with the OLD
# version, /ace:update sees "up to date", and the new code never re-installs
# (jjackson/ace#578). Fold the bump into the rebased tip so it's part of the push.
if [ "$REBASE_FIRST" = "1" ]; then
  for vf in "${VERSION_FILES[@]}"; do
    # Guard on existence: VERSION_FILES now includes package-lock.json, which is
    # optional (sync-version.sh guards it the same way). Under `set -e` an
    # unguarded `git add` on a missing path exits 128 and kills the bump.
    if [ -e "$REPO_ROOT/$vf" ]; then
      git add -- "$vf"
    fi
  done
  # WHICH commit the bump lands in is not the same question as WHETHER it
  # landed, and until ace#1852 only the second was asked. `git commit --amend`
  # assumes the rebased tip is one of YOUR commits. When the branch has ZERO
  # unmerged commits — its previous PR already merged and you are starting fresh
  # work on the same branch name — the rebased tip IS `origin/main`'s own commit,
  # and the amend rewrites it: HEAD becomes a new-sha copy of someone else's
  # merge commit, carrying your bump, under their authorship. Silently: the
  # script printed its success line and exited 0. Observed on emdash/spark-iyg5w
  # while shipping ace#1851.
  #
  # So: if HEAD is contained in origin/main, there is nothing of ours to fold
  # into. Commit the bump as its OWN commit rather than rewriting upstream
  # history. The bump still lands (jjackson/ace#578's invariant holds), it just
  # lands somewhere honest.
  UPSTREAM_TIP="$(git rev-parse --verify --quiet origin/main || true)"
  if [ -n "$UPSTREAM_TIP" ] && git merge-base --is-ancestor HEAD "$UPSTREAM_TIP" 2>/dev/null; then
    echo "version-bump: branch has no unmerged commits — HEAD is origin/main's own tip."
    echo "  Committing the bump as a NEW commit rather than amending upstream history (ace#1852)."
    git commit -q -m "chore: bump version to $NEXT"
  else
    GIT_EDITOR=true git commit --amend --no-edit >/dev/null
  fi
  # Guard: after committing, the version files MUST be clean. If they're still
  # dirty the bump didn't make it into the commit — fail loudly rather than let
  # a no-bump branch get pushed.
  DIRTY="$(git status --porcelain -- "${VERSION_FILES[@]}" || true)"
  if [ -n "$DIRTY" ]; then
    echo "version-bump: ERROR — version files still dirty after --rebase-first amend:" >&2
    echo "$DIRTY" | sed 's/^/  /' >&2
    echo "  the bump was NOT committed; do not push." >&2
    exit 1
  fi
  echo "version-bump: bump committed onto the rebased tip; version files committed"
fi

echo "Bumped to v$NEXT"
echo "  was: local=v$LOCAL_VERSION  origin/main=v$ORIGIN_DISPLAY"
if [ -n "$CLAIMED_MAX" ]; then
  echo "  bumped past v$CLAIMED_MAX, already claimed by an open PR ($CLAIMS_SOURCE) — ace#1914"
fi
echo "  wrote: $VERSION_FILE"
echo "  wrote: $REPO_ROOT/package.json"
echo "  wrote: $REPO_ROOT/.claude-plugin/plugin.json"
echo "  wrote: $REPO_ROOT/.claude-plugin/marketplace.json"
echo "$NEXT"
