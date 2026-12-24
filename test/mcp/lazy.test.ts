import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { REPO_ROOT as REPO } from '../helpers/repo';

/** `mcp/lazy.mjs`: a session that never calls a server's tools never runs the server. */
let root: string;
let open: ChildProcess[];

/** A tiny real server that writes down each time it starts, and dies when asked to. */
const server = (tools: string[]) => `
import { appendFileSync } from 'node:fs';
appendFileSync(process.env.STARTS as string, 'x');
const say = (id: unknown, result: unknown) => console.log(JSON.stringify({ jsonrpc: '2.0', id, result }));
let rest = '';
process.stdin.setEncoding('utf8').on('data', (chunk) => { const parts = (rest + chunk).split('\\n'); rest = parts.pop()!; parts.forEach(take); });
function take(line: string) {
  const m = JSON.parse(line);
  if (m.method === 'initialize') say(m.id, { protocolVersion: m.params.protocolVersion, capabilities: { tools: { listChanged: true } }, serverInfo: { name: 'tiny', version: '1' } });
  if (m.method === 'tools/list') say(m.id, { tools: ${JSON.stringify(tools.map((name) => ({ name, inputSchema: { type: 'object' } })))} });
  if (m.method === 'tools/call') { if (m.params.name === 'die') process.exit(3); say(m.id, { content: [{ type: 'text', text: m.params.name }] }); }
}
`;

function client(data = path.join(root, 'data')) {
  const p = spawn('node', [path.join(root, 'mcp/lazy.mjs'), path.join(root, 'mcp/tiny-server.ts')], {
    env: { ...process.env, HOME: root, CLAUDE_PLUGIN_DATA: data, STARTS: path.join(root, 'starts'), MCP_LAZY_UNUSED_MS: '100' },
    cwd: root,
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  open.push(p);
  const said: any[] = [];
  const waiting = new Map<number, (m: any) => void>();
  // Split as an MCP client does, on "\n" alone; readline also breaks at U+2028.
  let rest = '';
  p.stdout!.setEncoding('utf8').on('data', (chunk) => {
    const parts = (rest + chunk).split('\n');
    rest = parts.pop()!;
    for (const l of parts) {
      const m = JSON.parse(l);
      if (waiting.has(m.id)) waiting.get(m.id)!(m);
      else said.push(m);
    }
  });
  let id = 0;
  const ask = (method: string, params: object = {}) => new Promise<any>((done) => {
    waiting.set(++id, done);
    p.stdin!.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  });
  const hello = async () => {
    await ask('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } });
    p.stdin!.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n');
    return (await ask('tools/list')).result.tools.map((t: any) => t.name);
  };
  return { ask, hello, said, p };
}
const starts = () => (existsSync(path.join(root, 'starts')) ? readFileSync(path.join(root, 'starts'), 'utf8').length : 0);

beforeEach(() => {
  open = [];
  root = mkdtempSync(path.join(tmpdir(), 'lazy-'));
  mkdirSync(path.join(root, 'mcp'));
  writeFileSync(path.join(root, 'package.json'), '{"type":"module"}');
  symlinkSync(path.join(REPO, 'node_modules'), path.join(root, 'node_modules'));
  copyFileSync(path.join(REPO, 'mcp/lazy.mjs'), path.join(root, 'mcp/lazy.mjs'));
  writeFileSync(path.join(root, 'mcp/tiny-server.ts'), server(['a', 'die']));
});
afterEach(() => {
  open.forEach((p) => p.kill());
  rmSync(root, { recursive: true, force: true });
});

describe('mcp/lazy.mjs', () => {
  it('asks the server once, then lists its tools without it until one is called', async () => {
    expect(await client().hello()).toEqual(['a', 'die']);
    expect(starts()).toBe(1);
    const c = client();
    expect(await c.hello()).toEqual(['a', 'die']);
    expect(starts()).toBe(1);
    expect((await c.ask('tools/call', { name: 'a' })).result.content[0].text).toBe('a');
    expect(starts()).toBe(2);
    await c.ask('tools/call', { name: 'a' });
    expect(starts(), 'one server for the whole session').toBe(2);
  }, 30_000);

  it('passes on a message holding U+2028 / U+2029, which are not line ends in JSON', async () => {
    const c = client();
    await c.hello();
    const name = 'one\u2028two\u2029three é';
    expect((await c.ask('tools/call', { name })).result.content[0].text).toBe(name);
  }, 10_000);

  it('keeps the list across a release that changed only the version', async () => {
    const release = (v: string, dep: string) => {
      writeFileSync(path.join(root, 'package.json'), `{"type":"module",\n"version": "${v}",\n"x": 1}`);
      writeFileSync(path.join(root, 'package-lock.json'), JSON.stringify({
        version: v, packages: { '': { version: v }, 'node_modules/d': { version: dep, integrity: `sha512-${dep}` } },
      }, null, 2));
    };
    release('0.1.1', '1.0.0');
    await client().hello();
    release('0.1.2', '1.0.0');
    await client().hello();
    expect(starts(), 'a version bump alone').toBe(1);
    release('0.1.2', '2.0.0');
    await client().hello();
    expect(starts(), 'a changed package').toBe(2);
  }, 30_000);

  it('removes the lists of code changed long ago, and only its own', async () => {
    const kept = path.join(root, 'data', 'mcp-tools');
    mkdirSync(kept, { recursive: true });
    const long = new Date(Date.now() - 30 * 24 * 3600 * 1000);
    for (const f of ['tiny-server-ts-old.json', 'tiny-server-ts-new.json', 'other-server-ts-old.json']) writeFileSync(path.join(kept, f), '{}');
    for (const f of ['tiny-server-ts-old.json', 'other-server-ts-old.json']) utimesSync(path.join(kept, f), long, long);
    await client().hello();
    const left = readdirSync(kept);
    expect(left).not.toContain('tiny-server-ts-old.json');
    expect(left).toEqual(expect.arrayContaining(['tiny-server-ts-new.json', 'other-server-ts-old.json']));
    expect(left).toHaveLength(3);
  }, 30_000);

  it('does not make a folder named ${CLAUDE_PLUGIN_DATA} where the session works', async () => {
    // Claude Code can hand the variable over unsubstituted (lib/plugin-data-dir.ts).
    const literal = '${CLAUDE_PLUGIN_DATA}';
    await client(literal).hello();
    expect(existsSync(path.join(root, literal))).toBe(false);
    await client(literal).hello();
    expect(starts(), 'still kept').toBe(1);
  }, 30_000);

  it('answers what a client asks before `initialize` itself, without starting the server', async () => {
    await client().hello();
    const c = client();
    // Claude Code 2.1.356 opens every server with this probe, then falls back to `initialize`.
    expect((await c.ask('server/discover')).error.code).toBe(-32601);
    expect(await c.hello()).toEqual(['a', 'die']);
    await new Promise((r) => setTimeout(r, 500));
    expect(starts(), 'only the first session, which had nothing kept').toBe(1);
  }, 10_000);

  it('asks again when the code changed', async () => {
    await client().hello();
    writeFileSync(path.join(root, 'mcp/tiny-server.ts'), server(['a', 'b']));
    expect(await client().hello()).toEqual(['a', 'b']);
  }, 30_000);

  it('answers a call its server died in, and starts it again for the next', async () => {
    const c = client();
    await c.hello();
    expect((await c.ask('tools/call', { name: 'die' })).error.message).toContain('it ended (3)');
    expect((await c.ask('tools/call', { name: 'a' })).result.content[0].text).toBe('a');
  }, 30_000);
});
