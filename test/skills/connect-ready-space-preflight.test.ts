/**
 * A Connect-ready HQ space is three checks, and they run BEFORE the
 * opportunity exists (dimagi-internal/ace#3315).
 *
 * Observed on EU `connect-demo`, opportunity
 * 73985c73-08b9-40e8-a2b7-3f2e550ca2f1: `connect-opp-setup` created and
 * activated the opportunity with every read-back green, but the space lacked
 * the `commcare_connect` flag ("Failed to start learning" on the phone), and
 * once that was on it still had no Connect forwarder (Learn progress stuck at
 * 0%). The skill's only HQ probe ran at Step 7.5, after create + activate.
 *
 * Pins: the preflight step sits before "Create the opportunity" and halts;
 * the screenshot-capture triage row names the flag cause; the live-program
 * skill names all three checks. The verdict logic itself is unit-tested in
 * test/mcp/connect/unit/connect-ready-space.test.ts.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { REPO_ROOT as root } from '../helpers/repo';

const read = (p: string) => readFileSync(resolve(root, p), 'utf8');
const ATOM = 'commcare_preflight_connect_ready_space';

describe('Connect-ready space preflight (ace#3315)', () => {
  it('connect-opp-setup runs the three checks before creating the opportunity, and halts', () => {
    const s = read('skills/connect-opp-setup/SKILL.md');
    const pre = s.indexOf('3.5. **Connect-ready HQ space preflight');
    const create = s.indexOf('4. **Create the opportunity**');
    expect(pre).toBeGreaterThan(-1);
    expect(create).toBeGreaterThan(pre);
    const step = s.slice(pre, create);
    expect(step).toContain(ATOM);
    expect(step).toContain('commcare_connect');
    expect(step).toContain('Data Forwarding');
    expect(step).toContain('https://connect.dimagi.com/api/receiver/');
    expect(step).toMatch(/\*\*halt\*\*/);
    expect(step).toMatch(/Do NOT create the opportunity/);
    expect(step).toMatch(/`unknown` is a halt too/);
  });

  it('the atom the skills name is registered', () => {
    expect(read('docs/atom-schemas.md')).toContain(`### \`${ATOM}\``);
  });

  it('screenshot-capture maps "Failed to start learning" to the missing flag too', () => {
    const s = read('skills/app-screenshot-capture/SKILL.md');
    const row = s.split('\n').find((l) => l.startsWith('| `Failed to start learning` (HQ space not Connect-ready)'));
    expect(row).toBeDefined();
    expect(row).toContain('commcare_connect');
    expect(row).toContain('ace#3315');
    expect(row).toContain(ATOM);
  });

  it('partner-on-connect-program § Changing a live program names all three checks', () => {
    const s = read('skills/partner-on-connect-program/SKILL.md');
    const sec = s.slice(s.indexOf('## Changing a live program'), s.indexOf('## When a build becomes'));
    expect(sec).toContain(ATOM);
    expect(sec).toContain('commcare_connect');
    expect(sec).toContain('Data Forwarding');
    expect(sec).toContain('https://connect.dimagi.com/api/receiver/');
  });
});
