import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT as ROOT } from '../helpers/repo';

/**
 * MCP binding preflight — "can I call it?", not "is it up?" (ace#3437, recurrence of ace#738).
 *
 * ## The failure class
 *
 * In a live `/ace:turn` (thread `1a1691a41973d718`, 2026-11-18) `claude mcp list` reported
 * connect-labs, ace-gdrive, ace-connect, ace-ocs and nova `✔ Connected` while none of their
 * tools was in the session or in `ToolSearch`. `bin/ace-doctor --installed` passed all of them
 * in that same session: it probes SERVERS over HTTP, and a shell cannot see which tools a Claude
 * Code session bound. The turn re-implemented a labs client in a scratch file to answer a partner.
 * ace#738 (bednet-spot-check/20260608-0711) was the same failure for labs alone, closed on a restart.
 *
 * ## What this pins
 *
 * - `skills/_mcp-binding-preflight.md` names ONE probe atom per server `.claude-plugin/plugin.json`
 *   declares, every local probe is a real atom of THAT server in `docs/atom-schemas.md`, and the
 *   labs probe is the one a captured live labs_context read answered.
 * - its `ToolSearch` literal is exactly those fully-prefixed names;
 * - both entry points carry it: `skills/turn` links the file and the TURN-BLOCKING line, and the
 *   orchestrator's Step 2 literal contains every probe;
 * - `bin/ace-doctor` says its MCP probes prove reachability, not binding;
 * - the fallbacks it names exist (`scripts/labs-call.ts`).
 */

const read = (...p: string[]) => readFileSync(join(ROOT, ...p), 'utf8');

const PARTIAL = read('skills', '_mcp-binding-preflight.md');

/** Rows of the `| Server | Probe atom |` table under "## The probe". */
function parseProbeTable(md: string): Map<string, string> {
  const section = md.split(/^## The probe/m)[1]?.split(/^## /m)[0] ?? '';
  const rows = new Map<string, string>();
  for (const m of section.matchAll(/^\| `([^`]+)` \| `([^`]+)` \|$/gm)) rows.set(m[1], m[2]);
  return rows;
}

/** Atom headings inside one `## <server>` section of docs/atom-schemas.md. */
function atomsOfServer(schemas: string, server: string): Set<string> {
  const section = schemas.split(new RegExp(`^## ${server}$`, 'm'))[1]?.split(/^## /m)[0] ?? '';
  return new Set([...section.matchAll(/^### `([^`]+)`$/gm)].map((m) => m[1]));
}

const prefixed = (server: string, atom: string) => `mcp__plugin_ace_${server}__${atom}`;

/** Probes whose atom is not registered on their own server in the schema doc. */
function unregisteredProbes(probes: Map<string, string>, schemas: string, remote: Set<string>): string[] {
  return [...probes]
    .filter(([server]) => !remote.has(server))
    .filter(([server, atom]) => !atomsOfServer(schemas, server).has(atom))
    .map(([server, atom]) => `${server}:${atom}`);
}

const DECLARED = Object.keys(JSON.parse(read('.claude-plugin', 'plugin.json')).mcpServers).sort();
const SCHEMAS = read('docs', 'atom-schemas.md');
// connect-labs is a remote `type: http` server; its atoms are not in the generated doc.
const REMOTE = new Set(['connect-labs']);
const PROBES = parseProbeTable(PARTIAL);

describe('MCP binding preflight (ace#3437)', () => {
  it('names exactly one probe atom per MCP server plugin.json declares', () => {
    expect([...PROBES.keys()].sort()).toEqual(DECLARED);
  });

  it('every local probe is a real atom of its own server in docs/atom-schemas.md', () => {
    expect(unregisteredProbes(PROBES, SCHEMAS, REMOTE)).toEqual([]);
  });

  it('negative control: a probe on the wrong server is caught', () => {
    const wrong = new Map(PROBES);
    wrong.set('ace-ocs', 'drive_list_folder'); // real atom, wrong server
    expect(unregisteredProbes(wrong, SCHEMAS, REMOTE)).toEqual(['ace-ocs:drive_list_folder']);
  });

  it('the labs probe is the tool a captured live labs read answered', () => {
    expect(PROBES.get('connect-labs')).toBe('labs_context');
    const fixture = read('test', 'skills', 'simulated-execution-qa', 'fixtures', 'labs-context-program-10100.json');
    expect(JSON.parse(fixture)._provenance).toMatch(/LIVE read-only capture: connect-labs labs_context/);
  });

  it('its ToolSearch literal is exactly the fully-prefixed probe names', () => {
    const m = PARTIAL.match(/^ToolSearch select:(\S+)$/m);
    expect(m, 'no ToolSearch select: literal').not.toBeNull();
    const want = [...PROBES].map(([s, a]) => prefixed(s, a)).sort();
    expect(m![1].split(',').sort()).toEqual(want);
  });

  it('names the TURN-BLOCKING line and the fallbacks, and those fallbacks exist', () => {
    expect(PARTIAL).toMatch(/\[TURN-BLOCKING\] mcp_binding: <server>/);
    expect(PARTIAL).toMatch(/scripts\/labs-call\.ts/);
    expect(PARTIAL).toMatch(/full Claude Code restart/);
    expect(existsSync(join(ROOT, 'scripts', 'labs-call.ts'))).toBe(true);
  });

  it('/ace:turn runs it', () => {
    const turn = read('skills', 'turn', 'SKILL.md');
    expect(turn).toMatch(/_mcp-binding-preflight\.md/);
    expect(turn).toMatch(/\[TURN-BLOCKING\] mcp_binding/);
    expect(turn).toMatch(/scripts\/labs-call\.ts/);
  });

  it('/ace:run Step 2 loads every probe, so Step 2a can see every server', () => {
    const orch = read('agents', 'ace-orchestrator.md');
    expect(orch).toMatch(/_mcp-binding-preflight\.md/);
    const step2 = orch.split('**Step 2 — Load deferred MCP atoms')[1]?.split('**Step 2a')[0] ?? '';
    const literal = step2.match(/^ToolSearch select:(\S+)$/m)?.[1].split(',') ?? [];
    for (const [s, a] of PROBES) expect(literal, prefixed(s, a)).toContain(prefixed(s, a));
  });

  it('bin/ace-doctor says its MCP probes prove reachability, not binding', () => {
    const doctor = read('bin', 'ace-doctor');
    expect(doctor).toMatch(/NOT that this Claude Code session bound its tools/);
    expect(doctor).toMatch(/reachability, not binding/);
    expect(doctor).toMatch(/_mcp-binding-preflight\.md/);
  });

  it('demo-data-setup points at the preflight, not a bare workaround', () => {
    expect(read('skills', 'demo-data-setup', 'SKILL.md')).toMatch(/_mcp-binding-preflight\.md/);
  });
});
