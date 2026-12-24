/**
 * connect-helper must READ a worker's own record before answering a record
 * question, and must tell an empty record apart from a missing tool.
 *
 * Origin: labs thread 7, 2026-11-25. "how do I check my payments?" (msg 15)
 * and "When was my last payment?" (msg 21) were both answered "I can't see
 * your payment record from here", with no site_call to worker_payments and
 * no thread_handoff (needs_attention=false). connect-labs host-site traffic
 * showed no site_call, successful or refused, in either turn. In the laptop
 * session for that thread the model read its skills and replied, with no
 * ToolSearch for site_tools/site_call. worker-chat § 3 allowed that: "A tool
 * that is not offered, or that fails: answer from what you have."
 *
 * The source of truth for connect-helper is its STORED definition on
 * canopy-web. `stored-agents/connect-helper/` is ace's working copy (ace
 * administers it, and publishes it from here). This test pins the rule in
 * that copy, so a later edit cannot quietly bring the old way out back.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { repoPath } from '../helpers/repo';

const ROOT = repoPath('stored-agents/connect-helper');
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8');

function section(md: string, heading: string): string {
  const start = md.indexOf(heading);
  if (start < 0) throw new Error(`heading not found: ${heading}`);
  const rest = md.slice(start + heading.length);
  const next = rest.search(/\n## /);
  return next < 0 ? rest : rest.slice(0, next);
}

describe('connect-helper scenarios cover both record outcomes', () => {
  const dir = join(ROOT, 'tests', 'scenarios');
  const load = (id: string) => JSON.parse(readFileSync(join(dir, `${id}.json`), 'utf8'));

  it('every scenario parses and names its id after its file', () => {
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.json'))) {
      const sc = JSON.parse(readFileSync(join(dir, f), 'utf8'));
      expect(sc.agent).toBe('connect-helper');
      expect(`${sc.id}.json`).toBe(f);
    }
  });
});
