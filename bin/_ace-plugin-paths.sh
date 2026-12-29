# _ace-plugin-paths.sh — where the installed ACE plugin and its data dir live.
# Sourced by bin/ace-setup, bin/ace-doctor, bin/ace-env, bin/ace-reset-labs-run and
# bin/ace-labs-walkthrough-login (not executable on its own).
#
# ACE is installed under more than one marketplace name: `ace@ace` (the repo's
# own marketplace) and `ace@canopy-agents` (the personal catalog canopy's
# `canopy agents connect` registers, canopy#895). Claude Code records it in
# installed_plugins.json as `<plugin>@<marketplace>`, caches it at
# plugins/cache/<marketplace>/<plugin>/<version>/, and gives it the data dir
# plugins/data/<plugin>-<marketplace>/ — PLUGIN FIRST (on disk:
# `context7-claude-plugins-official`). `ace-ace` hid the order for months.
#
# Env overrides: ACE_PLUGIN_REGISTRY (default ~/.claude/plugins/installed_plugins.json).

_ace_registry() {
  printf '%s\n' "${ACE_PLUGIN_REGISTRY:-$HOME/.claude/plugins/installed_plugins.json}"
}

# One field of the registry entry for ACE: `key`, `installPath` or `version`.
# Prefers `ace@ace`, else the first `ace@<marketplace>`. Reads the current
# format ({version: 2, plugins: {...}}) and the older flat one. Empty when node,
# the registry or the entry is missing — callers fall through.
ace_registry_field() {
  _reg="$(_ace_registry)"
  [ -f "$_reg" ] || return 0
  command -v node >/dev/null 2>&1 || return 0
  node -e "try{const d=JSON.parse(require('fs').readFileSync(process.argv[1],'utf8'));const p=(d&&d.plugins)||d||{};const k=p['ace@ace']?'ace@ace':Object.keys(p).find(k=>/^ace@/.test(k));if(!k)process.exit(0);const e=p[k];const v=Array.isArray(e)?e.find(x=>x&&x.installPath)||e[0]:e;const f=process.argv[2];if(f==='key')console.log(k);else if(v&&v[f])console.log(v[f])}catch(_){}" "$_reg" "$1" 2>/dev/null
}

# plugins/data/<plugin>-<marketplace> for a root under plugins/cache/<mp>/<plugin>/<ver>; empty otherwise.
ace_data_dir_from_root() {
  case "$1" in
    */plugins/cache/*/*/*)
      _pre="${1%%/plugins/cache/*}"
      _rest="${1#*/plugins/cache/}"
      _mp="${_rest%%/*}"; _rest="${_rest#*/}"
      _pl="${_rest%%/*}"
      printf '%s/plugins/data/%s-%s\n' "$_pre" "$_pl" "$_mp"
      ;;
  esac
}

# The data dir ACE's MCP servers read .env from. Order:
#   1. $CLAUDE_PLUGIN_DATA (when actually expanded)
#   2. the installed entry in installed_plugins.json: ace@<mp> -> <plugins>/data/ace-<mp>
#   3. derived from the given root's cache path (registry missing)
#   4. ~/.claude/plugins/data/ace-ace
ace_data_dir() {
  if [ -n "${CLAUDE_PLUGIN_DATA:-}" ] && [ "$CLAUDE_PLUGIN_DATA" != '${CLAUDE_PLUGIN_DATA}' ]; then
    printf '%s\n' "$CLAUDE_PLUGIN_DATA"; return 0
  fi
  _key="$(ace_registry_field key)"
  if [ -n "$_key" ]; then
    printf '%s/data/%s-%s\n' "$(dirname "$(_ace_registry)")" "${_key%%@*}" "${_key#*@}"; return 0
  fi
  _d="$(ace_data_dir_from_root "${1:-}")"
  if [ -n "$_d" ]; then printf '%s\n' "$_d"; return 0; fi
  printf '%s\n' "$HOME/.claude/plugins/data/ace-ace"
}

# True when $1 is an ACE plugin root: it has .claude-plugin/plugin.json naming
# the plugin `ace` (a canopy or other plugin root must never win a resolution).
ace_is_root() {
  [ -n "${1:-}" ] && [ -f "$1/.claude-plugin/plugin.json" ] \
    && grep -q '"name": *"ace"' "$1/.claude-plugin/plugin.json" 2>/dev/null
}

# Report lines shared by bin/ace-setup and bin/ace-doctor: `PASS|WARN|FAIL <msg>`,
# plus an indented `fix:` line when a second argument is given.
pass() { printf 'PASS %s\n' "$1"; }
warn() { printf 'WARN %s\n' "$1"; [ -n "${2:-}" ] && printf '  fix: %s\n' "$2"; }
fail() { printf 'FAIL %s\n' "$1"; [ -n "${2:-}" ] && printf '  fix: %s\n' "$2"; }

# Newest cached ACE version dir under any marketplace; empty when none.
ace_newest_cache_root() {
  ls -1d "$HOME"/.claude/plugins/cache/*/ace/*/ 2>/dev/null | sed 's:/$::' | sort -V | tail -1
}

# Portable file mtime (epoch seconds) / size (bytes); `0` when unreadable.
# GNU `stat -c` FIRST, BSD `stat -f` second: on Linux `stat -f` is a valid
# option (filesystem status), so `stat -f %m F || stat -c %Y F` never reaches
# the fallback — it prints a multi-line filesystem report and exits 0, and
# `$(( now - that ))` dies with a syntax error that aborts the whole enclosing
# block. On macOS `stat -c` is an unknown option and fails, so the `-f` form
# takes over. Never write `stat -f ... || stat -c ...` again.
ace_file_mtime() { stat -c %Y "$1" 2>/dev/null || stat -f %m "$1" 2>/dev/null || echo 0; }
ace_file_size()  { stat -c %s "$1" 2>/dev/null || stat -f %z "$1" 2>/dev/null || echo 0; }

# ace_env_file DATA_DIR ROOT — print the env file ACE's keys can be read from, or
# nothing. Order: <data-dir>/.env, <root>/.env, then the per-turn file canopy hands
# a runner turn whose secrets stay off disk (CANOPY_AGENT_ENV_FILE, AGENT_ENV_FILE:
# the names lib/load-plugin-env.ts `loadTurnEnvFile` reads). On such a runner there
# is no .env and none can be written, so stopping at the first two reports every
# credential as unset while the MCP servers are using them. The same goes for a .env
# holding only the ace-web token ACE signed in for (lib/ace-web-sign-in.ts): it is
# printed only when there is no other.
ace_env_file() {
  local f token_only=""
  for f in "$1/.env" "$2/.env" "${CANOPY_AGENT_ENV_FILE:-}" "${AGENT_ENV_FILE:-}"; do
    if [ -n "$f" ] && [ -f "$f" ] && [ -r "$f" ]; then
      # One reader, no pipe: under pipefail a pipe cut short would read a full .env as token-only.
      if awk '/^[ \t]*(export[ \t]+)?ACE_WEB_PAT_TOKEN=/ { tok = 1; next }
              /^[ \t]*(export[ \t]+)?[A-Za-z_][A-Za-z0-9_]*=/ { other = 1 }
              END { exit !(tok && !other) }' "$f"; then
        token_only="${token_only:-$f}"; continue
      fi
      printf '%s' "$f"; return 0
    fi
  done
  printf '%s' "$token_only"
}

# ace_env_value KEY ENV_FILE DATA_DIR — KEY's value, quotes stripped, from <data-dir>/.env
# (which wins, as in lib/load-plugin-env.ts), else from ENV_FILE.
ace_env_value() {
  local f raw
  for f in "$3/.env" "$2"; do
    [ -n "$f" ] && [ -r "$f" ] || continue
    raw="$(grep -E "^[[:space:]]*$1=" "$f" 2>/dev/null | tail -1 | sed -E "s/^[[:space:]]*$1=//; s/^['\"]//; s/['\"]$//" || true)"
    if [ -n "$raw" ]; then printf '%s' "$raw"; return 0; fi
  done
  return 0
}
