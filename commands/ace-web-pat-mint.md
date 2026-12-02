---
name: ace-web-pat-mint
description: >
  Mint a per-human personal access token (PAT) for ace-web via a
  gh-style loopback browser flow, write it to the local .env, and
  verify it round-trips. Replaces the deployment-wide
  ACE_E2E_AUTH_TOKEN shared secret. One-time per machine; re-run to
  rotate.
---

# /ace:ace-web-pat-mint

> **Escape hatch, not setup.** `/ace:setup` already mints ACE's own ace-web
> token (it signs in to ace-web as ace@dimagi-ai.com, `scripts/ace-web-bot-token-mint.ts --ensure`).
> Run this only when a HUMAN wants ace-web calls attributed to their own
> account; the next `/ace:setup` replaces a token that doesn't authenticate as ACE.

It mints `ACE_WEB_PAT_TOKEN` for whoever is signed in to ace-web in the default
browser, through a `gh auth login`-style loopback flow (one-shot `127.0.0.1`
listener + state nonce; ace-web only redirects to loopback callbacks), and writes
it into the `# --- ACE local-only secrets ---` block of `${CLAUDE_PLUGIN_DATA}/.env`
so `/ace:setup --force-env` preserves it.

Default — token labeled `<hostname>-YYYY-MM-DD`:

```bash
ACE_ROOT="${CLAUDE_PLUGIN_ROOT:-$(python3 -c "import json,os; d=json.load(open(os.path.expanduser('~/.claude/plugins/installed_plugins.json'))); print(d['plugins']['ace@ace'][0]['installPath'])")}"
node "$ACE_ROOT/node_modules/tsx/dist/cli.mjs" "$ACE_ROOT/scripts/ace-web-pat-mint.ts"
```

Pass a label as the first argument (default `<hostname>-YYYY-MM-DD`); set
`ACE_WEB_BASE_URL` to target another ace-web (e.g. `http://localhost:8000`).
Complete the browser approval within 5 minutes, then `/reload-plugins` and check
`bin/ace-doctor`'s `[Auth liveness]` block. Revoke a token from ace-web Settings.
Source: `scripts/ace-web-pat-mint.ts`.
