/**
 * ACE's own ace-web sign-in, for a script that needs it on a machine that has none.
 *
 * Setup writes the token to this machine only, so a machine setup has not run on (a new cloud runner) starts
 * without one. This does what setup does: sign ACE in as itself (scripts/ace-web-bot-token-mint.ts) and keep the
 * token in this machine's plugin `.env`.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ACE_WEB = 'https://labs.connect.dimagi.com/ace';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SECOND = 1000;

/** Runs the sign-in and returns the token it stored. Its output names no token. */
function signInAsAce(env: NodeJS.ProcessEnv): string | undefined {
  const run = (args: string[], timeout: number) =>
    execFileSync(process.execPath, args, { cwd: ROOT, env, timeout, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' });
  try {
    // A no-op where the browser is already there; without one the sign-in says so itself.
    run([path.join(ROOT, 'node_modules/playwright/cli.js'), 'install', 'chromium'], 180 * SECOND);
  } catch { /* the sign-in below reports it */ }
  const said = run([path.join(ROOT, 'node_modules/tsx/dist/cli.mjs'), 'scripts/ace-web-bot-token-mint.ts', '--ensure'], 240 * SECOND);
  if (!said.includes('PASS ace_web_token')) return undefined;
  const file = path.join(env.CLAUDE_PLUGIN_DATA || `${env.HOME}/.claude/plugins/data/ace-ace`, '.env');
  const line = /^[ \t]*ACE_WEB_PAT_TOKEN=(.*)$/m.exec(readFileSync(file, 'utf8'));
  return line?.[1].trim().replace(/^(['"])(.*)\1$/, '$2') || undefined;
}

/**
 * Puts a working `ACE_WEB_BASE_URL` and `ACE_WEB_PAT_TOKEN` into `env` when they are missing, or when ace-web no longer
 * takes the token (`refused`). Returns why it could not, or null.
 */
export function ensureAceWebSignIn(
  env: NodeJS.ProcessEnv = process.env,
  { refused = false, signIn = signInAsAce }: { refused?: boolean; signIn?: (env: NodeJS.ProcessEnv) => string | undefined } = {},
): string | null {
  env.ACE_WEB_BASE_URL ||= ACE_WEB;
  if (env.ACE_WEB_PAT_TOKEN && !refused) return null;
  console.error('ace-web: no working sign-in on this machine; signing in as ACE (up to a few minutes)');
  try {
    const token = signIn(env);
    if (!token) return 'ACE could not sign in to ace-web on this machine: run /ace:setup';
    env.ACE_WEB_PAT_TOKEN = token;
    return null;
  } catch (e) {
    // A child's error carries its command and output; only its own WARN line is worth showing.
    const out = String((e as { stdout?: unknown }).stdout ?? '');
    const why = /^WARN ace_web_token: (.*)$/m.exec(out)?.[1] ?? 'the sign-in did not finish';
    return `ACE could not sign in to ace-web on this machine (${why}): run /ace:setup`;
  }
}
