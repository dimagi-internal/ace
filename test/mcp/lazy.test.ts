import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

/** `mcp/lazy.mjs`: a session that never calls a server's tools never runs the server. */
const REPO = path.resolve(__dirname, '../..');
let root: string;
let open: ChildProcess[];

/** A tiny real server that writes down each time it starts, and dies when asked to. */
const server = (tools: string[]) => `
import { appendFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
appendFileSync(process.env.STARTS as string, 'x');
const say = (id: unknown, result: unknown) => console.log(JSON.stringify({ jsonrpc: '2.0', id, result }));
createInterface({ input: process.stdin }).on('line', (line) => {
  const m = JSON.parse(line);
  if (m.method === 'initialize') say(m.id, { protocolVersion: m.params.protocolVersion, capabilities: { tools: { listChanged: true } }, serverInfo: { name: 'tiny', version: '1' } });
  if (m.method === 'tools/list') say(m.id, { tools: ${JSON.stringify(tools.map((name) => ({ name, inputSchema: { type: 'object' } })))} });
  if (m.method === 'tools/call') { if (m.params.name === 'die') process.exit(3); say(m.id, { content: [{ type: 'text', text: m.params.name }] }); }
});
`;

function client() {
  const p = spawn('node', [path.join(root, 'mcp/lazy.mjs'), path.join(root, 'mcp/tiny-server.ts')], {
    env: { ...process.env, CLAUDE_PLUGIN_DATA: path.join(root, 'data'), STARTS: path.join(root, 'starts'), MCP_LAZY_UNUSED_MS: '100' },
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  open.push(p);
  const said: any[] = [];
  const waiting = new Map<number, (m: any) => void>();
  createInterface({ input: p.stdout! }).on('line', (l) => {
    const m = JSON.parse(l);
    if (waiting.has(m.id)) waiting.get(m.id)!(m);
    else said.push(m);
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
