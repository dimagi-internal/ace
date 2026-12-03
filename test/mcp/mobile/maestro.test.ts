import { describe, it, expect, vi } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { MaestroBackend, probeDriverArgs } from '../../../mcp/mobile/backends/maestro.js';
import { AvdBackend } from '../../../mcp/mobile/backends/avd.js';

function fakeShell(scripted: Record<string, { stdout: string; stderr?: string; code?: number }>) {
  return vi.fn(async (cmd: string, args: string[]) => {
      const __p = bootedProbe(cmd, args);
      if (__p) return __p;
    const probe = bootedProbe(cmd, args);
    if (probe) return probe;
    const key = `${cmd} ${args.join(' ')}`;
    const r = scripted[key];
    if (!r) throw new Error(`Unscripted shell call: ${key}`);
    return { stdout: r.stdout, stderr: r.stderr ?? '', exitCode: r.code ?? 0 };
  });
}

/**
 * #1072 — `installDriverApks` now waits for the device to be present and
 * `sys.boot_completed=1` before touching `pm`. Every suite in this file
 * simulates an ALREADY-BOOTED AVD (that is the documented precondition
 * of the code under test), so the stubs answer those two probes
 * truthfully rather than falling through to a generic "OK".
 */
function bootedProbe(cmd: string, args: string[]) {
  if (cmd !== 'adb') return null;
  if (args.includes('get-state')) return { stdout: 'device\n', stderr: '', exitCode: 0 };
  if (args.includes('getprop') && args.includes('sys.boot_completed')) {
    return { stdout: '1\n', stderr: '', exitCode: 0 };
  }
  return null;
}

describe('MaestroBackend.runRecipe', () => {
  it('passes env vars as -e flags and collects screenshots', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mob-'));
    fs.writeFileSync(path.join(tmp, 'step-01-home.png'), 'fake');
    fs.writeFileSync(path.join(tmp, 'step-02-login.png'), 'fake');
    const recipePath = path.join(tmp, 'flow.yaml');
    fs.writeFileSync(recipePath, 'appId: x\n');

    const shell = fakeShell({
      [`maestro test --no-ansi -e PHONE=+74260000001 -e PIN=123456 --test-output-dir ${tmp}/.maestro-out --output ${tmp} ${recipePath}`]: {
        stdout: 'OK\n', code: 0,
      },
    });
    const backend = new MaestroBackend({ shell });
    const r = await backend.runRecipe(recipePath, { PHONE: '+74260000001', PIN: '123456' }, tmp);
    expect(r.status).toBe('pass');
    expect(r.screenshots.length).toBeGreaterThanOrEqual(2);
    expect(r.screenshots.map((s) => s.stepName)).toEqual(
      expect.arrayContaining(['step-01-home', 'step-02-login']),
    );
  });

  it('prepends --host/--port when adbPort is given (bypasses adb-server)', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mob-'));
    const recipePath = path.join(tmp, 'flow.yaml');
    fs.writeFileSync(recipePath, 'appId: x\n');

    const shell = fakeShell({
      [`maestro --host=localhost --port=5559 test --no-ansi --test-output-dir ${tmp}/.maestro-out --output ${tmp} ${recipePath}`]: {
        stdout: 'OK\n', code: 0,
      },
    });
    const backend = new MaestroBackend({ shell });
    const r = await backend.runRecipe(recipePath, {}, tmp, { adbPort: 5559 });
    expect(r.status).toBe('pass');
  });

  it('returns fail status with non-zero exit code', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mob-'));
    const recipePath = path.join(tmp, 'flow.yaml');
    fs.writeFileSync(recipePath, 'appId: x\n');

    const shell = fakeShell({
      [`maestro test --no-ansi --test-output-dir ${tmp}/.maestro-out --output ${tmp} ${recipePath}`]: {
        stdout: '', stderr: 'TIMEOUT', code: 1,
      },
    });
    const backend = new MaestroBackend({ shell });
    const r = await backend.runRecipe(recipePath, {}, tmp);
    expect(r.status).toBe('fail');
    expect(r.exitCode).toBe(1);
  });
});

describe('MaestroBackend.runRecipe — split-and-dump path (when `serial` is provided)', () => {
  // Helper: a shell mock that records every call and routes by command-prefix
  // pattern rather than exact-string match (chunk paths contain random
  // mkdtemp suffixes that are unknown at test-author time).
  function makeRoutingShell(routes: Array<{ match: (cmd: string, args: string[]) => boolean; reply: { stdout?: string; stderr?: string; code?: number } }>) {
    const calls: { cmd: string; args: string[] }[] = [];
    const shell = vi.fn(async (cmd: string, args: string[]) => {
      const __p = bootedProbe(cmd, args);
      if (__p) return __p;
      calls.push({ cmd, args });
      for (const r of routes) {
        if (r.match(cmd, args)) {
          return { stdout: r.reply.stdout ?? '', stderr: r.reply.stderr ?? '', exitCode: r.reply.code ?? 0 };
        }
      }
      throw new Error(`Unscripted shell call: ${cmd} ${args.join(' ')}`);
    });
    return { shell, calls };
  }

  it('runs N+1 sub-recipes for N takeScreenshot steps, capturing UI dumps between them', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mob-split-'));
    const recipePath = path.join(tmp, 'flow.yaml');
    fs.writeFileSync(
      recipePath,
      'appId: org.commcare.dalvik\n---\n- tapOn: A\n- takeScreenshot: "screen-a"\n- tapOn: B\n- takeScreenshot: "screen-b"\n- tapOn: C\n',
    );

    const { shell, calls } = makeRoutingShell([
      {
        // Any `maestro test ...` invocation — the chunk path is opaque.
        match: (cmd, args) => cmd === 'maestro' && args.includes('test'),
        reply: { stdout: 'OK\n', code: 0 },
      },
      {
        // `adb -s emulator-5554 shell uiautomator dump <devicePath>` — write
        // a fake XML into the host-side dump path so the post-chunk pull is
        // representative of a real success.
        match: (cmd, args) => cmd === 'adb' && args.includes('uiautomator') && args.includes('dump'),
        reply: { stdout: '', code: 0 },
      },
      {
        // `adb -s emulator-5554 pull <devicePath> <hostPath>` — emulate
        // the pull producing the file on disk so collectScreenshots
        // discovers the .xml sibling.
        match: (cmd, args) => cmd === 'adb' && args.includes('pull'),
        reply: { stdout: '', code: 0 },
      },
    ]);

    // Side-effect: when the pull "succeeds" in our mock, the real pull
    // would have written a file. Simulate that so collectScreenshots
    // sees a sibling .xml.
    const originalShellFn = shell;
    const wrappedShell = vi.fn(async (cmd: string, args: string[]) => {
      const __p = bootedProbe(cmd, args);
      if (__p) return __p;
      const result = await originalShellFn(cmd, args);
      if (cmd === 'adb' && args.includes('pull')) {
        const hostPath = args[args.length - 1];
        fs.writeFileSync(hostPath, '<hierarchy/>\n');
      }
      // Maestro takeScreenshot would normally produce a PNG; simulate
      // that whenever Maestro test runs against a chunk that contains a
      // takeScreenshot step.
      if (cmd === 'maestro' && args.includes('test')) {
        const chunkPath = args[args.length - 1];
        if (fs.existsSync(chunkPath)) {
          const body = fs.readFileSync(chunkPath, 'utf8');
          const match = body.match(/takeScreenshot:\s*"([^"]+)"/);
          if (match) {
            fs.writeFileSync(path.join(tmp, `${match[1]}.png`), 'fake-png');
          }
        }
      }
      return result;
    });

    const backend = new MaestroBackend({ shell: wrappedShell });
    const r = await backend.runRecipe(recipePath, {}, tmp, { serial: 'emulator-5554' });

    expect(r.status).toBe('pass');
    // 3 chunks → 3 maestro test calls; 2 ended in screenshot → 2 dumps × 2 adb calls (dump + pull) = 4 adb calls.
    const maestroCalls = calls.filter((c) => c.cmd === 'maestro' && c.args.includes('test'));
    expect(maestroCalls).toHaveLength(3);
    const adbDumpCalls = calls.filter((c) => c.cmd === 'adb' && c.args.includes('uiautomator'));
    expect(adbDumpCalls).toHaveLength(2);
    const adbPullCalls = calls.filter((c) => c.cmd === 'adb' && c.args.includes('pull'));
    expect(adbPullCalls).toHaveLength(2);
    // ScreenshotEntry's `uiDumpPath` is populated for both captured surfaces.
    const screensWithDumps = r.screenshots.filter((s) => s.uiDumpPath !== undefined);
    expect(screensWithDumps.map((s) => s.stepName).sort()).toEqual(['screen-a', 'screen-b']);
  });

  it('stops after first failing sub-recipe and skips remaining dumps', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mob-split-fail-'));
    const recipePath = path.join(tmp, 'flow.yaml');
    fs.writeFileSync(
      recipePath,
      'appId: x\n---\n- tapOn: A\n- takeScreenshot: "screen-a"\n- tapOn: B\n- takeScreenshot: "screen-b"\n',
    );

    let maestroCallNum = 0;
    const calls: { cmd: string; args: string[] }[] = [];
    const shell = vi.fn(async (cmd: string, args: string[]) => {
      const __p = bootedProbe(cmd, args);
      if (__p) return __p;
      calls.push({ cmd, args });
      if (cmd === 'maestro' && args.includes('test')) {
        maestroCallNum++;
        // First chunk: fail. Should NOT proceed to dump or to chunk 2.
        return { stdout: '', stderr: 'maestro halt', exitCode: 1 };
      }
      throw new Error(`Unexpected call: ${cmd} ${args.join(' ')}`);
    });
    const backend = new MaestroBackend({ shell });
    const r = await backend.runRecipe(recipePath, {}, tmp, { serial: 'emulator-5554' });

    expect(r.status).toBe('fail');
    expect(r.exitCode).toBe(1);
    expect(maestroCallNum).toBe(1);
    // No adb calls at all — first chunk failed before the dump window.
    expect(calls.filter((c) => c.cmd === 'adb')).toHaveLength(0);
  });

  it('classifies from the FAILING CHUNK\'s own stderr, not the head of the full joined aggregate (matcher-miss reachability fix)', async () => {
    // Reproduces the real bug shape: several successful chunks run before
    // the failing one, so `stderrParts.join('\n')` (the old input to
    // classifyMaestroFailure) has already spent its 240-char excerpt
    // budget on marker lines + earlier chunks' stderr by the time the
    // failing chunk's own "Element not found: ..." text would begin.
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mob-split-fail-late-'));
    const recipePath = path.join(tmp, 'flow.yaml');
    const precedingSteps = Array.from(
      { length: 6 },
      (_, i) => `- tapOn: A${i}\n- takeScreenshot: "screen-${i}"\n`,
    ).join('');
    fs.writeFileSync(
      recipePath,
      `appId: org.commcare.dalvik\n---\n${precedingSteps}- tapOn: Final\n- takeScreenshot: "screen-final"\n`,
    );

    let maestroCallNum = 0;
    const shell = vi.fn(async (cmd: string, args: string[]) => {
      const __p = bootedProbe(cmd, args);
      if (__p) return __p;
      if (cmd === 'maestro' && args.includes('test')) {
        maestroCallNum++;
        if (maestroCallNum <= 6) {
          // 6 preceding chunks all succeed — this is what pads the
          // aggregate past the 240-char excerpt window.
          return { stdout: 'OK\n', stderr: '', exitCode: 0 };
        }
        // The 7th (final) chunk fails with the REAL Maestro shape captured
        // in test/lib/maestro-failure-class.test.ts — not a paraphrase.
        return {
          stdout: '',
          stderr: '[FAIL] Element not found: text "Start Learning"',
          exitCode: 1,
        };
      }
      if (cmd === 'adb' && (args.includes('uiautomator') || args.includes('pull'))) {
        return { stdout: '', stderr: '', exitCode: 0 };
      }
      throw new Error(`Unscripted shell call: ${cmd} ${args.join(' ')}`);
    });

    const backend = new MaestroBackend({ shell });
    const r = await backend.runRecipe(recipePath, {}, tmp, { serial: 'emulator-5554' });

    expect(r.status).toBe('fail');
    expect(maestroCallNum).toBe(7);
    // Confirms this reproduces the real bug shape: the full joined
    // aggregate genuinely exceeds the 240-char excerpt window.
    expect(r.stderr.length).toBeGreaterThan(240);
    // The classified excerpt must still carry the failing chunk's own
    // text — proving forensics was threaded from that chunk alone, not
    // sliced from the head of stderrParts.join('\n').
    expect(r.failure?.stderrExcerpt).toContain('Element not found: text "Start Learning"');
  });

  it('copies sibling palette YAMLs into the chunk dir so runFlow.file refs resolve', async () => {
    // Reproducer for the Phase 6 "Flow file does not exist:
    // .../ace-recipe-chunks-XXX/connect-login.yaml" failure: the splitter
    // writes chunk-N.yaml into a fresh tmp dir, but Maestro resolves
    // `runFlow.file: connect-login.yaml` relative to the chunk's parent
    // dir — the palette must live next to the chunk.
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mob-split-palette-'));
    const recipePath = path.join(tmp, 'flow.yaml');
    fs.writeFileSync(
      recipePath,
      'appId: org.commcare.dalvik\n---\n- runFlow:\n    file: connect-login.yaml\n- takeScreenshot: "after-login"\n- tapOn: B\n',
    );
    // Sibling palette that the chunked flow references.
    const palettePath = path.join(tmp, 'connect-login.yaml');
    fs.writeFileSync(palettePath, 'appId: org.commcare.dalvik\n---\n- tapOn: SignIn\n');

    const observedChunkDirs = new Set<string>();
    const shell = vi.fn(async (cmd: string, args: string[]) => {
      const __p = bootedProbe(cmd, args);
      if (__p) return __p;
      if (cmd === 'maestro' && args.includes('test')) {
        const chunkPath = args[args.length - 1];
        const dir = path.dirname(chunkPath);
        observedChunkDirs.add(dir);
        // Synthesize the screenshot Maestro would have taken so collect succeeds.
        const body = fs.readFileSync(chunkPath, 'utf8');
        const m = body.match(/takeScreenshot:\s*"([^"]+)"/);
        if (m) fs.writeFileSync(path.join(tmp, `${m[1]}.png`), 'fake');
      }
      if (cmd === 'adb' && args.includes('pull')) {
        fs.writeFileSync(args[args.length - 1], '<hierarchy/>\n');
      }
      return { stdout: 'OK\n', stderr: '', exitCode: 0 };
    });

    const backend = new MaestroBackend({ shell });
    const r = await backend.runRecipe(recipePath, {}, tmp, { serial: 'emulator-5554' });
    expect(r.status).toBe('pass');

    // The chunk dir(s) the splitter created must contain the palette
    // YAML so Maestro's relative `runFlow.file` resolves successfully.
    expect(observedChunkDirs.size).toBeGreaterThan(0);
    for (const dir of observedChunkDirs) {
      // Chunk dir is left behind only on failure; on success it's cleaned up.
      // Either way, the palette must have been present at the moment of
      // the maestro call — so we re-create the assertion via a probe of
      // the parent tmpdir pattern: the chunk dir basename must start with
      // 'ace-recipe-chunks-' (sanity), and during the maestro call the
      // palette was readable. We assert the latter by checking that the
      // splitter behavior preserved the palette path resolution: copy the
      // sibling, run again with a no-op shell that asserts palette presence.
      expect(path.basename(dir)).toMatch(/^ace-recipe-chunks-/);
    }

    // Stronger assertion: invoke a second run where the shell ASSERTS
    // the palette is co-located with the chunk file at maestro-call time.
    let paletteSeenNextToChunk = false;
    const assertingShell = vi.fn(async (cmd: string, args: string[]) => {
      const __p = bootedProbe(cmd, args);
      if (__p) return __p;
      if (cmd === 'maestro' && args.includes('test')) {
        const chunkPath = args[args.length - 1];
        const dir = path.dirname(chunkPath);
        if (fs.existsSync(path.join(dir, 'connect-login.yaml'))) {
          paletteSeenNextToChunk = true;
        }
        const body = fs.readFileSync(chunkPath, 'utf8');
        const m = body.match(/takeScreenshot:\s*"([^"]+)"/);
        if (m) fs.writeFileSync(path.join(tmp, `${m[1]}.png`), 'fake');
      }
      if (cmd === 'adb' && args.includes('pull')) {
        fs.writeFileSync(args[args.length - 1], '<hierarchy/>\n');
      }
      return { stdout: 'OK\n', stderr: '', exitCode: 0 };
    });
    const backend2 = new MaestroBackend({ shell: assertingShell });
    const r2 = await backend2.runRecipe(recipePath, {}, tmp, { serial: 'emulator-5554' });
    expect(r2.status).toBe('pass');
    expect(paletteSeenNextToChunk).toBe(true);
  });

  it('captureAllBoundaries defaults OFF: a recipe with a runFlow boundary chunks identically to takeScreenshot-only splitting when the option is omitted', async () => {
    // Regression guard for the mapping-completeness Task 5 wiring: the new
    // `captureAllBoundaries` opt threads MaestroBackend.runRecipe →
    // runRecipeWithDumps → splitRecipeAtScreenshots. If any hop in that
    // chain ever forwarded `undefined` (or anything short of the literal
    // `true`) as truthy, this recipe — which has a top-level `runFlow`
    // boundary in addition to its `takeScreenshot` — would silently pick
    // up an extra `branch0-post` dump window and cost an extra
    // `maestro test` invocation on every existing mobile walk, which is
    // exactly the "expensive mode becomes the default by accident"
    // failure the `=== true` comparison exists to prevent.
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mob-split-default-off-'));
    const recipePath = path.join(tmp, 'flow.yaml');
    fs.writeFileSync(
      recipePath,
      [
        'appId: org.commcare.dalvik',
        '---',
        '- runFlow:',
        '    commands:',
        '      - tapOn: SignIn',
        '- tapOn: Home',
        '- takeScreenshot: "after-login"',
        '- tapOn: Next',
        '',
      ].join('\n'),
    );

    const { shell, calls } = makeRoutingShell([
      { match: (cmd, args) => cmd === 'maestro' && args.includes('test'), reply: { stdout: 'OK\n', code: 0 } },
      { match: (cmd, args) => cmd === 'adb' && args.includes('uiautomator') && args.includes('dump'), reply: { stdout: '', code: 0 } },
      { match: (cmd, args) => cmd === 'adb' && args.includes('pull'), reply: { stdout: '', code: 0 } },
    ]);

    // Default: no `captureAllBoundaries` in opts at all.
    const backend = new MaestroBackend({ shell });
    const r = await backend.runRecipe(recipePath, {}, tmp, { serial: 'emulator-5554' });
    expect(r.status).toBe('pass');

    // takeScreenshot-only splitting of this recipe produces exactly 2
    // chunks: [runFlow, tapOn Home, takeScreenshot] + [tapOn Next]. If the
    // runFlow boundary had leaked in, this would be 3.
    const maestroCalls = calls.filter((c) => c.cmd === 'maestro' && c.args.includes('test'));
    expect(maestroCalls).toHaveLength(2);
    // Exactly one dump window (after the takeScreenshot chunk) — a second
    // window at the runFlow boundary would double this.
    const adbDumpCalls = calls.filter((c) => c.cmd === 'adb' && c.args.includes('uiautomator'));
    expect(adbDumpCalls).toHaveLength(1);

    // Contrast case, same recipe: explicitly opting in produces MORE
    // chunks, proving the flag genuinely reaches the splitter rather than
    // being a dead parameter that happens to always read as off.
    const { shell: shellOn, calls: callsOn } = makeRoutingShell([
      { match: (cmd, args) => cmd === 'maestro' && args.includes('test'), reply: { stdout: 'OK\n', code: 0 } },
      { match: (cmd, args) => cmd === 'adb' && args.includes('uiautomator') && args.includes('dump'), reply: { stdout: '', code: 0 } },
      { match: (cmd, args) => cmd === 'adb' && args.includes('pull'), reply: { stdout: '', code: 0 } },
    ]);
    const backendOn = new MaestroBackend({ shell: shellOn });
    const rOn = await backendOn.runRecipe(recipePath, {}, tmp, {
      serial: 'emulator-5554',
      captureAllBoundaries: true,
    });
    expect(rOn.status).toBe('pass');
    const maestroCallsOn = callsOn.filter((c) => c.cmd === 'maestro' && c.args.includes('test'));
    expect(maestroCallsOn.length).toBeGreaterThan(maestroCalls.length);
  });

  it('falls back to single-invocation when the recipe has no takeScreenshot steps', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mob-split-empty-'));
    const recipePath = path.join(tmp, 'flow.yaml');
    fs.writeFileSync(recipePath, 'appId: x\n---\n- tapOn: A\n- tapOn: B\n');

    const calls: { cmd: string; args: string[] }[] = [];
    const shell = vi.fn(async (cmd: string, args: string[]) => {
      const __p = bootedProbe(cmd, args);
      if (__p) return __p;
      calls.push({ cmd, args });
      return { stdout: 'OK\n', stderr: '', exitCode: 0 };
    });
    const backend = new MaestroBackend({ shell });
    const r = await backend.runRecipe(recipePath, {}, tmp, { serial: 'emulator-5554' });

    expect(r.status).toBe('pass');
    // Exactly ONE maestro test call (no chunking).
    const maestroCalls = calls.filter((c) => c.cmd === 'maestro' && c.args.includes('test'));
    expect(maestroCalls).toHaveLength(1);
    // Single-invocation pointed at the ORIGINAL recipePath, not a chunk file.
    expect(maestroCalls[0].args[maestroCalls[0].args.length - 1]).toBe(recipePath);
    // No dump calls — nothing to capture.
    expect(calls.filter((c) => c.cmd === 'adb')).toHaveLength(0);
  });
});

// --- ace#1236: screenshots nested by a `/` in an interpolated label ---
//
// Maestro resolves `takeScreenshot: "name"` to File("name.png") relative to
// the process CWD and calls getParentFile/mkdirs, so a `/` inside the name
// silently becomes a DIRECTORY instead of an error. Recipes interpolate
// display labels into those names, and ACE's sanctioned inline localization
// writes them as `English / Chichewa / Tumbuka` — so on every trilingual app
// the frames landed in subdirectories and a flat readdirSync never saw them.
// Written, then lost, while the recipe reported every takeScreenshot
// COMPLETED. 36 frames on a 9-module app.
describe('MaestroBackend.runRecipe — nested screenshots (ace#1236)', () => {
  it('collects PNGs written into label-derived subdirectories', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mob-nested-'));
    // Flat frame, as a well-named step produces.
    fs.writeFileSync(path.join(tmp, 'step-01-home.png'), 'fake');
    // What `learn-tap-module-before-${MODULE_NAME}` actually writes when the
    // module label is "Start here / Yambani apa / Ambani apa".
    const nested = path.join(tmp, 'learn-tap-module-before-Start here ', ' Yambani apa ');
    fs.mkdirSync(nested, { recursive: true });
    fs.writeFileSync(path.join(nested, ' Ambani apa.png'), 'fake');

    const recipePath = path.join(tmp, 'flow.yaml');
    fs.writeFileSync(recipePath, 'appId: x\n');
    const shell = fakeShell({
      [`maestro test --no-ansi --test-output-dir ${tmp}/.maestro-out --output ${tmp} ${recipePath}`]: { stdout: 'OK\n', code: 0 },
    });
    const backend = new MaestroBackend({ shell });
    const r = await backend.runRecipe(recipePath, {}, tmp);

    expect(r.status).toBe('pass');
    // Pre-fix this returned ONLY the flat frame.
    expect(r.screenshots).toHaveLength(2);
    const names = r.screenshots.map((s) => s.stepName);
    expect(names).toContain('step-01-home');
    // The nested path is flattened into one stable, unique stepName, which
    // preserves the per-module disambiguation the label was there to provide.
    const nestedName = names.find((n) => n !== 'step-01-home');
    expect(nestedName).toBeDefined();
    expect(nestedName).toContain('learn-tap-module-before');
    expect(nestedName).not.toContain(path.sep);
  });

  it('still pairs a nested frame with its sibling UI dump', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mob-nested-dump-'));
    const nested = path.join(tmp, 'frame-A ', ' B');
    fs.mkdirSync(nested, { recursive: true });
    fs.writeFileSync(path.join(nested, ' C.png'), 'fake');
    // The dump sits beside the PNG at its REAL location, not at
    // <dir>/<flattened-stepName>.xml — deriving it from the flattened name
    // is the regression this pins.
    fs.writeFileSync(path.join(nested, ' C.xml'), '<hierarchy/>');

    const recipePath = path.join(tmp, 'flow.yaml');
    fs.writeFileSync(recipePath, 'appId: x\n');
    const shell = fakeShell({
      [`maestro test --no-ansi --test-output-dir ${tmp}/.maestro-out --output ${tmp} ${recipePath}`]: { stdout: 'OK\n', code: 0 },
    });
    const backend = new MaestroBackend({ shell });
    const r = await backend.runRecipe(recipePath, {}, tmp);

    expect(r.screenshots).toHaveLength(1);
    expect(r.screenshots[0].uiDumpPath).toBe(path.join(nested, ' C.xml'));
    expect(r.screenshots[0].uiDumpBytes).toBeGreaterThan(0);
  });

  it('is unchanged for a flat screenshot dir', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mob-flat-'));
    fs.writeFileSync(path.join(tmp, 'a.png'), 'fake');
    fs.writeFileSync(path.join(tmp, 'b.png'), 'fake');
    const recipePath = path.join(tmp, 'flow.yaml');
    fs.writeFileSync(recipePath, 'appId: x\n');
    const shell = fakeShell({
      [`maestro test --no-ansi --test-output-dir ${tmp}/.maestro-out --output ${tmp} ${recipePath}`]: { stdout: 'OK\n', code: 0 },
    });
    const backend = new MaestroBackend({ shell });
    const r = await backend.runRecipe(recipePath, {}, tmp);
    expect(r.screenshots.map((s) => s.stepName).sort()).toEqual(['a', 'b']);
  });
});

describe('MaestroBackend.validateRecipe', () => {
  it('rejects YAML with unknown step keys', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mob-'));
    const recipePath = path.join(tmp, 'bad.yaml');
    fs.writeFileSync(recipePath, 'appId: x\n---\n- bogusStep: hi\n');
    const backend = new MaestroBackend({ shell: vi.fn() });
    await expect(backend.validateRecipe(recipePath)).rejects.toThrow(/RECIPE_INVALID|unknown/i);
  });

  it('accepts valid Maestro YAML', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mob-'));
    const recipePath = path.join(tmp, 'good.yaml');
    fs.writeFileSync(recipePath, 'appId: x\n---\n- launchApp\n- takeScreenshot: home\n');
    const backend = new MaestroBackend({ shell: vi.fn() });
    await expect(backend.validateRecipe(recipePath)).resolves.toBeUndefined();
  });
});

describe('MaestroBackend.probeDriver', () => {
  it('returns healthy when maestro hierarchy exits 0', async () => {
    const shell = fakeShell({
      'maestro --host=localhost --port=5555 --device=emulator-5554 hierarchy': { stdout: '<hierarchy/>\n', code: 0 },
    });
    const backend = new MaestroBackend({ shell });
    const r = await backend.probeDriver(5555);
    expect(r.healthy).toBe(true);
    expect(r.reason).toBeUndefined();
  });

  it('returns unhealthy with reason when maestro hierarchy fails', async () => {
    const shell = fakeShell({
      'maestro --host=localhost --port=5555 --device=emulator-5554 hierarchy': {
        stdout: '', stderr: 'io.grpc.StatusRuntimeException: UNAVAILABLE: io exception\n', code: 1,
      },
    });
    const backend = new MaestroBackend({ shell });
    const r = await backend.probeDriver(5555);
    expect(r.healthy).toBe(false);
    expect(r.reason).toMatch(/UNAVAILABLE|exit 1/);
  });

  // dimagi-internal/ace#2798. Maestro 2.10.0/2.11.0 `PrintHierarchyCommand`
  // calls `DeviceService.listConnectedDevices()` (-> `Dadb.list()`) unless
  // `--device` is set, regardless of `--host`/`--port`. On a host where
  // another macOS account runs an emulator, that enumeration hangs on the
  // CNXN handshake, so a healthy driver probed as unhealthy.
  it('pins --device alongside --host/--port so hierarchy skips Dadb.list enumeration (ace#2798)', () => {
    const argv = probeDriverArgs(5559);
    expect(argv).toEqual(['--host=localhost', '--port=5559', '--device=emulator-5558', 'hierarchy']);
    // Every top-level flag must precede the subcommand, or picocli binds it
    // to `hierarchy` (which has no --device) and rejects it.
    const sub = argv.indexOf('hierarchy');
    expect(sub).toBe(argv.length - 1);
    expect(argv.slice(0, sub).some((a) => a.startsWith('--device'))).toBe(true);
  });

  it('derives the --device id as the exact inverse of AvdBackend.adbPortFromSerial', () => {
    for (const serial of ['emulator-5554', 'emulator-5556', 'emulator-5558', 'emulator-5584']) {
      const port = AvdBackend.adbPortFromSerial(serial)!;
      expect(probeDriverArgs(port)).toContain(`--device=${serial}`);
    }
  });

  it('probeDriver dispatches exactly probeDriverArgs (no bare --host/--port hierarchy)', async () => {
    const calls: string[][] = [];
    const shell = vi.fn(async (_cmd: string, args: string[]) => {
      calls.push(args);
      return { stdout: '', stderr: '', exitCode: 0 };
    });
    const backend = new MaestroBackend({ shell: shell as any });
    await backend.probeDriver(5559);
    expect(calls).toEqual([probeDriverArgs(5559)]);
  });

  it('returns unhealthy when shell throws (timeout, missing binary, etc.)', async () => {
    const shell = vi.fn(async () => {
      throw new Error('maestro: command not found');
    });
    const backend = new MaestroBackend({ shell });
    const r = await backend.probeDriver(5555);
    expect(r.healthy).toBe(false);
    expect(r.reason).toMatch(/command not found/);
  });
});

describe('MaestroBackend.repairDriver', () => {
  // Helper: build a HOME tempdir with a fake maestro-client.jar that
  // contains the two driver APKs, so `resolveDriverApks` succeeds during
  // the install tail. Returns a cleanup fn.
  function withFakeMaestroJar(): { home: string; cleanup: () => void } {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ace-repair-home-'));
    const libDir = path.join(home, '.maestro', 'lib');
    fs.mkdirSync(libDir, { recursive: true });
    // Build a real zip containing maestro-app.apk + maestro-server.apk so
    // the production `unzip -o -q` extraction in `resolveDriverApks` works. Built with
    // python3 because cloud runners have `unzip` but not `zip`.
    const stagingDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ace-jar-staging-'));
    fs.writeFileSync(path.join(stagingDir, 'maestro-app.apk'), 'PK\x03\x04fake-app');
    fs.writeFileSync(path.join(stagingDir, 'maestro-server.apk'), 'PK\x03\x04fake-test');
    const jarPath = path.join(libDir, 'maestro-client.jar');
    execSyncForTest(
      `cd ${JSON.stringify(stagingDir)} && python3 -m zipfile -c ${JSON.stringify(jarPath)} maestro-app.apk maestro-server.apk`,
    );
    fs.rmSync(stagingDir, { recursive: true, force: true });
    return {
      home,
      cleanup: () => fs.rmSync(home, { recursive: true, force: true }),
    };
  }

  it('issues force-stop, adb uninstall, pm uninstall -k --user 0, AND reinstalls both halves', async () => {
    const { home, cleanup } = withFakeMaestroJar();
    const origHome = process.env.HOME;
    process.env.HOME = home;
    try {
      const calls: string[] = [];
      const shell = vi.fn(async (cmd: string, args: string[]) => {
      const __p = bootedProbe(cmd, args);
      if (__p) return __p;
        calls.push(`${cmd} ${args.join(' ')}`);
        const argStr = args.join(' ');
        // waitForPackageManager probe
        if (argStr.endsWith('cmd package list packages')) {
          return { stdout: 'package:android\n', stderr: '', exitCode: 0 };
        }
        // adb install success
        if (args[1] === 'install' || args[2] === 'install') {
          return { stdout: 'Success\n', stderr: '', exitCode: 0 };
        }
        // Post-install verify probes
        if (argStr.endsWith('pm list packages dev.mobile.maestro')) {
          return { stdout: 'package:dev.mobile.maestro\n', stderr: '', exitCode: 0 };
        }
        if (argStr.endsWith('pm list packages dev.mobile.maestro.test')) {
          return { stdout: 'package:dev.mobile.maestro.test\n', stderr: '', exitCode: 0 };
        }
        // Force-stop, uninstall, pm uninstall, instrumentation kick — succeed silently
        return { stdout: '', stderr: '', exitCode: 0 };
      });
      const backend = new MaestroBackend({ shell });
      const actions = await backend.repairDriver('emulator-5554');
      // Destruction prefix.
      expect(actions.slice(0, 3)).toEqual(['force-stop', 'uninstall', 'pm-uninstall-user-0']);
      // Install tail — same shape as `ensureDriverInstalled` post-install.
      expect(actions).toContain('pm-ready');
      expect(actions).toContain('installed:app');
      expect(actions).toContain('installed:test');
      expect(actions).toContain('verified');
      expect(actions).toContain('instrumentation-kicked');
      // Destructive commands MUST appear before install commands.
      const uninstallIdx = calls.findIndex((c) => c.includes('uninstall dev.mobile.maestro'));
      const installIdx = calls.findIndex((c) => c.includes(' install -r '));
      expect(uninstallIdx).toBeGreaterThanOrEqual(0);
      expect(installIdx).toBeGreaterThan(uninstallIdx);
      // `am instrument` kick was attempted.
      expect(calls.some((c) => c.includes('am instrument'))).toBe(true);
    } finally {
      if (origHome === undefined) delete process.env.HOME;
      else process.env.HOME = origHome;
      cleanup();
    }
  });

  it('swallows errors during destructive phase but throws if reinstall fails', async () => {
    // adb uninstall fails noisily when the package is not installed —
    // destructive-phase shell errors are swallowed. But if the install
    // tail can't push the APKs back on, `repairDriver` MUST throw
    // rather than silently leaving the AVD with no driver installed
    // (the malaria-itn-fgd/20260515-1645 attempt 4 failure class).
    const { home, cleanup } = withFakeMaestroJar();
    const origHome = process.env.HOME;
    process.env.HOME = home;
    try {
      const shell = vi.fn(async (cmd: string, args: string[]) => {
      const __p = bootedProbe(cmd, args);
      if (__p) return __p;
        const argStr = args.join(' ');
        // waitForPackageManager probe succeeds.
        if (argStr.endsWith('cmd package list packages')) {
          return { stdout: 'package:android\n', stderr: '', exitCode: 0 };
        }
        // adb install fails — the install-tail must surface the error
        // up out of repairDriver.
        if (argStr.includes(' install -r ')) {
          return { stdout: '', stderr: 'INSTALL_FAILED_INSUFFICIENT_STORAGE', exitCode: 1 };
        }
        // Force-stop and uninstall calls — pretend they error like a
        // missing-package adb uninstall.
        if (argStr.includes('force-stop') || argStr.includes('uninstall')) {
          throw new Error('Unknown package: dev.mobile.maestro');
        }
        return { stdout: '', stderr: '', exitCode: 0 };
      });
      const backend = new MaestroBackend({ shell });
      await expect(backend.repairDriver('emulator-5554')).rejects.toMatchObject({
        code: 'MAESTRO_DRIVER_APK_INSTALL_FAILED',
      });
    } finally {
      if (origHome === undefined) delete process.env.HOME;
      else process.env.HOME = origHome;
      cleanup();
    }
  });
});

// Tiny synchronous-exec helper used only by the repairDriver test
// fixture above. Local to the test file so we don't drag execSync into
// the production import set unnecessarily.
function execSyncForTest(cmd: string): void {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  require('node:child_process').execSync(cmd, { stdio: 'pipe' });
}

describe('MaestroBackend.ensureDriverInstalled', () => {
  it('short-circuits when both driver packages are already present', async () => {
    const calls: string[] = [];
    const shell = vi.fn(async (cmd: string, args: string[]) => {
      const __p = bootedProbe(cmd, args);
      if (__p) return __p;
      calls.push(`${cmd} ${args.join(' ')}`);
      const argStr = args.join(' ');
      // Per-package exact-name probes. Each call's filter is the exact
      // package name and the device echoes back that package line.
      if (argStr.endsWith('pm list packages dev.mobile.maestro')) {
        return { stdout: 'package:dev.mobile.maestro\n', stderr: '', exitCode: 0 };
      }
      if (argStr.endsWith('pm list packages dev.mobile.maestro.test')) {
        return { stdout: 'package:dev.mobile.maestro.test\n', stderr: '', exitCode: 0 };
      }
      throw new Error(`Unscripted: ${cmd} ${argStr}`);
    });
    const backend = new MaestroBackend({ shell });
    const actions = await backend.ensureDriverInstalled('emulator-5554');
    expect(actions).toContain('already-installed');
    // Cheap probe only — TWO `pm list packages` calls (one per package),
    // no extraction, no `adb install`.
    expect(calls).toEqual([
      'adb -s emulator-5554 shell pm list packages dev.mobile.maestro',
      'adb -s emulator-5554 shell pm list packages dev.mobile.maestro.test',
    ]);
  });

  // Bug A regression test (PR #339 follow-up). Live-reproduced on
  // malaria-itn-fgd/20260515-1645: the driver was absent on-device but
  // the prior single-call `pm list packages dev.mobile.maestro` probe
  // mis-detected "already-installed". With per-package probes, a missing
  // half must NOT short-circuit — the install path runs.
  it('does NOT short-circuit when only one of the two packages is present', async () => {
    const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'ace-half-driver-'));
    const origHome = process.env.HOME;
    process.env.HOME = tmpHome;
    try {
      const shell = vi.fn(async (cmd: string, args: string[]) => {
      const __p = bootedProbe(cmd, args);
      if (__p) return __p;
        const argStr = args.join(' ');
        // Half-installed state: app present, test absent.
        if (argStr.endsWith('pm list packages dev.mobile.maestro')) {
          return { stdout: 'package:dev.mobile.maestro\n', stderr: '', exitCode: 0 };
        }
        if (argStr.endsWith('pm list packages dev.mobile.maestro.test')) {
          return { stdout: '', stderr: '', exitCode: 0 };
        }
        // pm-ready probe passes so we walk past the wait-for-pm step
        // and hit the jar-resolution failure (no jar at the fake HOME).
        if (argStr.endsWith('cmd package list packages')) {
          return { stdout: 'package:android\n', stderr: '', exitCode: 0 };
        }
        throw new Error(`Unscripted: ${cmd} ${argStr}`);
      });
      const backend = new MaestroBackend({ shell });
      // Should NOT return 'already-installed'; should fall through to
      // the install path and trip on the missing jar.
      await expect(backend.ensureDriverInstalled('emulator-5554')).rejects.toMatchObject({
        code: 'MAESTRO_DRIVER_APK_MISSING',
      });
    } finally {
      if (origHome === undefined) delete process.env.HOME;
      else process.env.HOME = origHome;
      fs.rmSync(tmpHome, { recursive: true, force: true });
    }
  });

  it('does NOT short-circuit when an adb error returns empty stdout for one half', async () => {
    // If a per-package probe transiently fails (adb hiccup, fresh-boot
    // pm-service race), we MUST treat that as "missing" and run the
    // install path, not as "already installed." This is the inverse
    // failure mode of bug A — be conservative on probe errors.
    const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'ace-flaky-probe-'));
    const origHome = process.env.HOME;
    process.env.HOME = tmpHome;
    try {
      const shell = vi.fn(async (cmd: string, args: string[]) => {
      const __p = bootedProbe(cmd, args);
      if (__p) return __p;
        const argStr = args.join(' ');
        if (argStr.endsWith('pm list packages dev.mobile.maestro')) {
          return { stdout: 'package:dev.mobile.maestro\n', stderr: '', exitCode: 0 };
        }
        if (argStr.endsWith('pm list packages dev.mobile.maestro.test')) {
          // Adb returned non-zero with no output — treat as missing.
          return { stdout: '', stderr: 'Error', exitCode: 255 };
        }
        if (argStr.endsWith('cmd package list packages')) {
          return { stdout: 'package:android\n', stderr: '', exitCode: 0 };
        }
        throw new Error(`Unscripted: ${cmd} ${argStr}`);
      });
      const backend = new MaestroBackend({ shell });
      await expect(backend.ensureDriverInstalled('emulator-5554')).rejects.toMatchObject({
        code: 'MAESTRO_DRIVER_APK_MISSING',
      });
    } finally {
      if (origHome === undefined) delete process.env.HOME;
      else process.env.HOME = origHome;
      fs.rmSync(tmpHome, { recursive: true, force: true });
    }
  });

  it('returns MAESTRO_DRIVER_APK_MISSING when neither package is present and the jar is absent', async () => {
    // Force HOME to a guaranteed-empty tempdir so ~/.maestro/lib/maestro-client.jar
    // resolves to a missing path regardless of the developer's local install.
    const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'ace-no-maestro-'));
    const origHome = process.env.HOME;
    process.env.HOME = tmpHome;
    try {
      const shell = vi.fn(async (cmd: string, args: string[]) => {
      const __p = bootedProbe(cmd, args);
      if (__p) return __p;
        const argStr = args.join(' ');
        // Per-package probes: neither package installed.
        if (argStr.endsWith('pm list packages dev.mobile.maestro')) {
          return { stdout: '', stderr: '', exitCode: 0 };
        }
        if (argStr.endsWith('pm list packages dev.mobile.maestro.test')) {
          return { stdout: '', stderr: '', exitCode: 0 };
        }
        // `cmd package list packages` succeeds (pm ready) so we get past
        // waitForPackageManager and hit the jar-resolution failure.
        if (argStr.endsWith('cmd package list packages')) {
          return { stdout: 'package:android\n', stderr: '', exitCode: 0 };
        }
        throw new Error(`Unscripted shell call: ${cmd} ${argStr}`);
      });
      const backend = new MaestroBackend({ shell });
      await expect(backend.ensureDriverInstalled('emulator-5554')).rejects.toMatchObject({
        code: 'MAESTRO_DRIVER_APK_MISSING',
      });
    } finally {
      if (origHome === undefined) delete process.env.HOME;
      else process.env.HOME = origHome;
      fs.rmSync(tmpHome, { recursive: true, force: true });
    }
  });
});

// dimagi-internal/ace#1067 ask 4 — the boot gate threw
// `AVD_PM_SERVICE_TIMEOUT` on its FIRST 30s package-service budget, and an
// immediate unchanged retry succeeded (observed 3× across 2026-07-29/30).
// #1072 fixed the mislabelling half by waiting for device presence +
// `sys.boot_completed=1` first; what remained is that a single lost race still
// surfaces as a hard typed throw, which reads to callers as a capability gap
// rather than a blip.
describe('MaestroBackend.waitForPackageManager — bounded retry (#1067)', () => {
  it('recovers when the pm service binds only after the first budget expires', async () => {
    let calls = 0;
    const shell = vi.fn(async (cmd: string, args: string[]) => {
      const probe = bootedProbe(cmd, args);
      if (probe) return probe;
      if (args.join(' ').endsWith('cmd package list packages')) {
        calls++;
        // The budget is tiny, so it fits exactly one probe: probe 1 fails
        // with the exact string #1067 reported and burns the first budget;
        // probe 2 — which only happens if a SECOND budget is spent —
        // succeeds.
        if (calls <= 1) {
          return { stdout: '', stderr: "adb: device 'emulator-5554' not found", exitCode: 1 };
        }
        return { stdout: 'package:android\n', stderr: '', exitCode: 0 };
      }
      throw new Error(`Unscripted shell call: ${cmd} ${args.join(' ')}`);
    });
    const backend = new MaestroBackend({ shell });
    // Tiny budget keeps the test fast; the retry is what's under test.
    await expect(
      (backend as any).waitForPackageManager('emulator-5554', 30, 2),
    ).resolves.toBeUndefined();
    expect(calls).toBeGreaterThanOrEqual(2);
  });

  it('still throws AVD_PM_SERVICE_TIMEOUT once every attempt is exhausted', async () => {
    const shell = vi.fn(async (cmd: string, args: string[]) => {
      const probe = bootedProbe(cmd, args);
      if (probe) return probe;
      return { stdout: '', stderr: "Can't find service: package", exitCode: 1 };
    });
    const backend = new MaestroBackend({ shell });
    const err = await (backend as any)
      .waitForPackageManager('emulator-5554', 20, 2)
      .catch((e: any) => e);
    expect(err).toMatchObject({ code: 'AVD_PM_SERVICE_TIMEOUT' });
    // The message must say it retried, so an operator reading the failure
    // doesn't re-diagnose a race the gate already ruled out.
    expect(err.message).toMatch(/2 attempts/);
  });
});

// dimagi-internal/ace#2309 — `captureUiDump` shelled out to a bare `adb`
// with no `ANDROID_ADB_SERVER_PORT`, so on any host whose allocated adb
// SERVER port moved off 5037 (`port-allocator.ts` walks upward on a busy
// host), every per-step UI dump was silently lost: `adb -s <serial> ...`
// against the wrong server reports "device not found", and all three of
// this method's swallow points (`exitCode !== 0` early return, the pull's
// `.catch(() => {})`, and the outer `catch {}`) hide it. These tests pin
// the fix at the unit level — process-env plumbing whose ground truth is
// the source, not a live device — per the issue's own framing.
describe('MaestroBackend — adb SERVER port threading into captureUiDump (ace#2309)', () => {
  // Routing shell that also records the `opts` (3rd arg) each call was
  // made with, so the test can assert on the env passed to `adb` — the
  // existing `makeRoutingShell` helper above only captures cmd/args.
  function makeEnvRecordingShell(routes: Array<{ match: (cmd: string, args: string[]) => boolean; reply: { stdout?: string; stderr?: string; code?: number } }>) {
    const calls: { cmd: string; args: string[]; opts: unknown }[] = [];
    const shell = vi.fn(async (cmd: string, args: string[], opts?: unknown) => {
      const probe = bootedProbe(cmd, args);
      if (probe) return probe;
      calls.push({ cmd, args, opts });
      for (const r of routes) {
        if (r.match(cmd, args)) {
          return { stdout: r.reply.stdout ?? '', stderr: r.reply.stderr ?? '', exitCode: r.reply.code ?? 0 };
        }
      }
      throw new Error(`Unscripted shell call: ${cmd} ${args.join(' ')}`);
    });
    return { shell, calls };
  }

  it('sets ANDROID_ADB_SERVER_PORT on both the dump and pull adb calls when adbServerPort is supplied', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mob-adbport-'));
    const recipePath = path.join(tmp, 'flow.yaml');
    fs.writeFileSync(recipePath, 'appId: x\n---\n- tapOn: A\n- takeScreenshot: "screen-a"\n');

    const { shell, calls } = makeEnvRecordingShell([
      { match: (cmd, args) => cmd === 'maestro' && args.includes('test'), reply: { stdout: 'OK\n', code: 0 } },
      { match: (cmd, args) => cmd === 'adb' && args.includes('uiautomator') && args.includes('dump'), reply: { code: 0 } },
      { match: (cmd, args) => cmd === 'adb' && args.includes('pull'), reply: { code: 0 } },
    ]);
    const backend = new MaestroBackend({ shell });
    const r = await backend.runRecipe(recipePath, {}, tmp, { serial: 'emulator-5554', adbServerPort: 5038 });
    expect(r.status).toBe('pass');

    const adbCalls = calls.filter((c) => c.cmd === 'adb' && (c.args.includes('uiautomator') || c.args.includes('pull')));
    expect(adbCalls).toHaveLength(2);
    for (const call of adbCalls) {
      expect((call.opts as { env?: NodeJS.ProcessEnv } | undefined)?.env).toEqual({
        ANDROID_ADB_SERVER_PORT: '5038',
      });
    }
  });

  it('omits the env key entirely when no adbServerPort is supplied (bare-adb fallback unchanged)', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mob-adbport-none-'));
    const recipePath = path.join(tmp, 'flow.yaml');
    fs.writeFileSync(recipePath, 'appId: x\n---\n- tapOn: A\n- takeScreenshot: "screen-a"\n');

    const { shell, calls } = makeEnvRecordingShell([
      { match: (cmd, args) => cmd === 'maestro' && args.includes('test'), reply: { stdout: 'OK\n', code: 0 } },
      { match: (cmd, args) => cmd === 'adb' && args.includes('uiautomator') && args.includes('dump'), reply: { code: 0 } },
      { match: (cmd, args) => cmd === 'adb' && args.includes('pull'), reply: { code: 0 } },
    ]);
    const backend = new MaestroBackend({ shell });
    // No `adbServerPort` in opts at all — the pre-fix call shape.
    const r = await backend.runRecipe(recipePath, {}, tmp, { serial: 'emulator-5554' });
    expect(r.status).toBe('pass');

    const adbCalls = calls.filter((c) => c.cmd === 'adb' && (c.args.includes('uiautomator') || c.args.includes('pull')));
    expect(adbCalls).toHaveLength(2);
    for (const call of adbCalls) {
      expect((call.opts as { env?: NodeJS.ProcessEnv } | undefined)?.env).toBeUndefined();
    }
  });

  it('does NOT use opts.adbPort (the emulator bridge port) as the server port — that would be wrong', async () => {
    // Decisive distinction from the issue: `adbPort` is `adbPortFromSerial`
    // (e.g. 5555), used ONLY for Maestro's own `--host`/`--port` direct-TCP
    // flags. Passing adbPort=5555 alongside a distinct adbServerPort must
    // land 5038 (the server) on the adb CLI calls, never 5555.
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mob-adbport-distinct-'));
    const recipePath = path.join(tmp, 'flow.yaml');
    fs.writeFileSync(recipePath, 'appId: x\n---\n- tapOn: A\n- takeScreenshot: "screen-a"\n');

    const { shell, calls } = makeEnvRecordingShell([
      { match: (cmd, args) => cmd === 'maestro' && args.includes('test'), reply: { stdout: 'OK\n', code: 0 } },
      { match: (cmd, args) => cmd === 'adb' && args.includes('uiautomator') && args.includes('dump'), reply: { code: 0 } },
      { match: (cmd, args) => cmd === 'adb' && args.includes('pull'), reply: { code: 0 } },
    ]);
    const backend = new MaestroBackend({ shell });
    const r = await backend.runRecipe(recipePath, {}, tmp, {
      serial: 'emulator-5554',
      adbPort: 5555,
      adbServerPort: 5038,
    });
    expect(r.status).toBe('pass');

    const adbDump = calls.find((c) => c.cmd === 'adb' && c.args.includes('uiautomator'));
    expect((adbDump?.opts as { env?: NodeJS.ProcessEnv } | undefined)?.env).toEqual({
      ANDROID_ADB_SERVER_PORT: '5038',
    });
  });

  it('logs a warning naming the likely cause when dump windows were attempted but zero .xml files landed', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mob-adbport-warn-'));
    const recipePath = path.join(tmp, 'flow.yaml');
    fs.writeFileSync(recipePath, 'appId: x\n---\n- tapOn: A\n- takeScreenshot: "screen-a"\n');

    // Simulate the live failure: the dump call itself fails (wrong adb
    // server), so no .xml is ever written to screenshotDir.
    const { shell } = makeEnvRecordingShell([
      { match: (cmd, args) => cmd === 'maestro' && args.includes('test'), reply: { stdout: 'OK\n', code: 0 } },
      { match: (cmd, args) => cmd === 'adb' && args.includes('uiautomator') && args.includes('dump'), reply: { code: 1, stderr: "adb: device 'emulator-5554' not found" } },
    ]);
    const backend = new MaestroBackend({ shell });

    const stderrSpy = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    try {
      const r = await backend.runRecipe(recipePath, {}, tmp, { serial: 'emulator-5554' });
      expect(r.status).toBe('pass');
      const warned = stderrSpy.mock.calls.some((c) => String(c[0]).includes('UI-dump window(s) attempted but 0 .xml files'));
      expect(warned).toBe(true);
    } finally {
      stderrSpy.mockRestore();
    }
  });

  it('does not warn when there were no dump windows at all (recipe with no takeScreenshot steps)', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mob-adbport-nowarn-'));
    const recipePath = path.join(tmp, 'flow.yaml');
    fs.writeFileSync(recipePath, 'appId: x\n---\n- tapOn: A\n- tapOn: B\n');

    const shell = vi.fn(async (cmd: string, args: string[]) => {
      const probe = bootedProbe(cmd, args);
      if (probe) return probe;
      return { stdout: 'OK\n', stderr: '', exitCode: 0 };
    });
    const backend = new MaestroBackend({ shell });

    const stderrSpy = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    try {
      const r = await backend.runRecipe(recipePath, {}, tmp, { serial: 'emulator-5554' });
      expect(r.status).toBe('pass');
      const warned = stderrSpy.mock.calls.some((c) => String(c[0]).includes('UI-dump window(s) attempted'));
      expect(warned).toBe(false);
    } finally {
      stderrSpy.mockRestore();
    }
  });
});
