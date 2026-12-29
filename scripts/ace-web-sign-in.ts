#!/usr/bin/env tsx
/** Signs ACE in to ace-web when this machine has no token (lib/ace-web-sign-in.ts). For callers that are not TypeScript (bin/ace-bind). */
import { ensureAceWebSignIn } from '../lib/ace-web-sign-in.js';
import { loadPluginEnv } from '../lib/load-plugin-env.js';

loadPluginEnv(import.meta.url);
const failed = ensureAceWebSignIn();
if (failed) {
  process.stderr.write(`${failed}\n`);
  process.exit(1);
}
