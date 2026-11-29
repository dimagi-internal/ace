import { describe, it, expect, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import {
  preloadSelectorMaps,
  resolveSelectorsInYaml,
  getActiveSelectorMapMetadata,
  loadSelectorTypes,
  newestSelectorMapVersion,
  selectorsLaunchDirStatus,
} from '../../../mcp/mobile/recipe-resolver.js';

// dimagi-internal/ace#3476 — a long-lived ace-mobile MCP binds its selector
// dir to the plugin-cache version directory it was LAUNCHED from. A later
// `/ace:update` in another session pruned that directory, and every
// `mobile_run_recipe` then threw `selector map not found` until a full Claude
// restart, while `mobile_diagnose` kept reporting healthy. The maps are now
// preloaded into memory at module import, so deleting the directory after
// startup must not break resolution.

const MAP = `apk_version: "9.9.9"
selectors:
  home-button:
    type: id
    value: "org.commcare.dalvik:id/home"
`;

let tmp: string | undefined;

afterEach(() => {
  // Restore the real install dir for every other suite in this worker.
  preloadSelectorMaps();
  if (tmp && fs.existsSync(tmp)) fs.rmSync(tmp, { recursive: true, force: true });
  tmp = undefined;
});

function stageDir(): string {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ace-selectors-'));
  fs.writeFileSync(path.join(tmp, 'connect-9.9.9.yaml'), MAP);
  return tmp;
}

describe('selector maps survive a pruned launch directory (ace#3476)', () => {
  it('resolves recipes after the selectors dir is deleted', () => {
    const dir = stageDir();
    preloadSelectorMaps(dir);
    fs.rmSync(dir, { recursive: true, force: true });

    const r = resolveSelectorsInYaml('- tapOn: ${SELECTOR:home-button}\n', '9.9.9');
    expect(r.unresolved).toEqual([]);
    expect(r.yaml).toContain('org.commcare.dalvik:id/home');
    expect(r.apkVersion).toBe('9.9.9');

    expect(getActiveSelectorMapMetadata('9.9.9').sha).toMatch(/\S/);
    expect(loadSelectorTypes('9.9.9')).toEqual({ 'home-button': 'id' });
    expect(newestSelectorMapVersion()).toBe('9.9.9');
  });

  it('still throws for a map that never existed', () => {
    preloadSelectorMaps(stageDir());
    expect(() => resolveSelectorsInYaml('- back\n', '0.0.1')).toThrow(/selector map not found/);
  });

  it('reports the launch dir as missing once it is pruned', () => {
    const dir = stageDir();
    preloadSelectorMaps(dir);
    expect(selectorsLaunchDirStatus()).toMatchObject({ path: dir, exists: true });
    fs.rmSync(dir, { recursive: true, force: true });
    const s = selectorsLaunchDirStatus();
    expect(s.exists).toBe(false);
    expect(s.warning).toMatch(/no longer exists/);
    expect(s.preloaded_versions).toEqual(['9.9.9']);
  });

  it('preloads the real install maps at import', () => {
    preloadSelectorMaps();
    const s = selectorsLaunchDirStatus();
    expect(s.exists).toBe(true);
    expect(s.preloaded_versions).toContain('2.64.0');
  });
});
