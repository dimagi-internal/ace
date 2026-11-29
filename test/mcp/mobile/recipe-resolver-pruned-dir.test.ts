// ace#3476: a plugin update run from another session prunes the version
// directory a long-lived mobile MCP was launched from. The resolver must keep
// serving the files it read at startup, while still preferring disk whenever
// the directory exists (hot-patching) and still treating a single deleted
// file in a live directory as missing.
import { describe, it, expect, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { YamlDirWithFallback, launchDirStatus } from '../../../mcp/mobile/recipe-resolver.js';

const dirs: string[] = [];
function makeDir(files: Record<string, string>): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ace-3476-'));
  dirs.push(d);
  for (const [f, body] of Object.entries(files)) fs.writeFileSync(path.join(d, f), body);
  return d;
}
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

describe('YamlDirWithFallback (ace#3476)', () => {
  it('serves the startup copy once the whole directory is deleted', () => {
    const d = makeDir({ 'connect-2.64.0.yaml': 'apk_version: 2.64.0\n', 'notes.txt': 'x' });
    const dir = new YamlDirWithFallback(d);
    fs.rmSync(d, { recursive: true });

    expect(dir.pruned()).toBe(true);
    expect(dir.list()).toEqual(['connect-2.64.0.yaml']);
    expect(dir.read('connect-2.64.0.yaml')).toBe('apk_version: 2.64.0\n');
    expect(dir.read('connect-9.9.9.yaml')).toBeUndefined();
  });

  it('prefers disk while the directory exists, so a hot patch still wins', () => {
    const d = makeDir({ 'a.yaml': 'old' });
    const dir = new YamlDirWithFallback(d);
    fs.writeFileSync(path.join(d, 'a.yaml'), 'patched');
    fs.writeFileSync(path.join(d, 'b.yaml'), 'new');

    expect(dir.pruned()).toBe(false);
    expect(dir.read('a.yaml')).toBe('patched');
    expect(dir.list().sort()).toEqual(['a.yaml', 'b.yaml']);
  });

  it('treats one file deleted from a live directory as missing, not as the startup copy', () => {
    const d = makeDir({ 'a.yaml': 'body' });
    const dir = new YamlDirWithFallback(d);
    fs.rmSync(path.join(d, 'a.yaml'));

    expect(dir.read('a.yaml')).toBeUndefined();
    expect(dir.list()).toEqual([]);
  });

  it('reports nothing pruned for a directory that never existed', () => {
    const dir = new YamlDirWithFallback(path.join(os.tmpdir(), 'ace-3476-never-there'));
    expect(dir.pruned()).toBe(false);
    expect(dir.list()).toEqual([]);
  });
});

describe('launchDirStatus', () => {
  it('names the plugin root this module runs from and says it is intact', () => {
    const s = launchDirStatus();
    expect(fs.existsSync(path.join(s.launch_dir, 'mcp', 'mobile', 'selectors'))).toBe(true);
    expect(s.pruned).toBe(false);
    expect(s.remedy).toBeNull();
  });
});
