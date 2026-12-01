/**
 * `run-media-prepare.ts` must shrink an over-budget image on a host with NO
 * system resizer — no sips, no ImageMagick, no ffmpeg (ace#3158).
 *
 * The headless canopy Linux runner has none of them, and every Content
 * Generator image is a ~500 KB PNG, so the script exited 2 on every generated
 * image there and the whole generated tier of app-media-coverage degraded to a
 * skip (bednet-check-2-visit/20261018-0554, Phase 3 Step 1.7). The fallback is
 * `sharp`, an npm dependency with prebuilt binaries, so `npm ci` alone gives
 * every install a resizer.
 *
 * Tool discovery is stubbed the honest way: the script runs with `PATH`
 * pointing at an empty directory, so its `command -v` probe cannot find sips,
 * magick, convert or ffmpeg even on a machine that has them.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { ASSET_BUDGET_BYTES, TARGET_LONGEST_EDGE } from '../../lib/media-prepare.js';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const TSX_CLI = join(REPO, 'node_modules', 'tsx', 'dist', 'cli.mjs');

let dir: string;
let emptyPath: string;

/** Deterministic pseudo-noise so the PNG is too detailed to stay small. */
function noisyRgb(width: number, height: number, seed: number, amplitude: number, flat = false): Buffer {
  const buf = Buffer.alloc(width * height * 3);
  let s = seed >>> 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      const n = (s >>> 24) % amplitude;
      const i = (y * width + x) * 3;
      if (flat) {
        buf[i] = 200 + n;
        buf[i + 1] = 210 + n;
        buf[i + 2] = 230 + n;
        continue;
      }
      buf[i] = (x * 255) / width + n;
      buf[i + 1] = (y * 255) / height + n;
      buf[i + 2] = ((x + y) * 127) / (width + height) + n;
    }
  }
  return buf;
}

async function writePng(path: string, width: number, height: number, amplitude: number, flat = false) {
  await sharp(noisyRgb(width, height, 7, amplitude, flat), { raw: { width, height, channels: 3 } })
    .png()
    .toFile(path);
}

function prepare(input: string, outDir: string): { code: number; json: Record<string, any> | null; stderr: string } {
  try {
    const out = execFileSync(
      process.execPath,
      [TSX_CLI, join(REPO, 'scripts', 'run-media-prepare.ts'), input, '--out-dir', outDir],
      {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        cwd: REPO,
        env: { ...process.env, PATH: emptyPath },
      },
    );
    return { code: 0, json: JSON.parse(out), stderr: '' };
  } catch (e: any) {
    return { code: e.status ?? -1, json: null, stderr: String(e.stderr ?? '') };
  }
}

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'ace-media-nosys-'));
  emptyPath = join(dir, 'empty-bin');
  mkdirSync(emptyPath);
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('run-media-prepare with no system resizer (ace#3158)', () => {
  it('downscales an over-budget generated-diagram PNG with sharp and keeps it PNG', async () => {
    const src = join(dir, 'diagram.png');
    // Flat fill with a 1-level dither: over budget at full size, but the
    // dither averages away on downscale, so it fits at 800px as PNG — the
    // shape of a generated diagram.
    await writePng(src, 4000, 2400, 2, true);
    expect(statSync(src).size).toBeGreaterThan(ASSET_BUDGET_BYTES);

    const r = prepare(src, join(dir, 'out-diagram'));
    expect(r.stderr).toBe('');
    expect(r.code).toBe(0);
    const json = r.json!;
    expect(json.action).toBe('resize');
    expect(json.note).toContain('sharp');
    expect(json.bytes).toBeLessThanOrEqual(ASSET_BUDGET_BYTES);
    expect(statSync(json.path).size).toBeLessThanOrEqual(ASSET_BUDGET_BYTES);

    // A diagram fits once resized, so it keeps its lossless PNG edges.
    expect(json.mime_type).toBe('image/png');
    const meta = await sharp(json.path).metadata();
    expect(meta.format).toBe('png');
    expect(Math.max(meta.width!, meta.height!)).toBe(TARGET_LONGEST_EDGE);
  }, 60_000);

  it('falls back to JPEG for a photographic image still over budget after resize', async () => {
    const src = join(dir, 'photo.png');
    await writePng(src, 2000, 1200, 120);
    expect(statSync(src).size).toBeGreaterThan(ASSET_BUDGET_BYTES);

    const r = prepare(src, join(dir, 'out-photo'));
    expect(r.stderr).toBe('');
    expect(r.code).toBe(0);
    const json = r.json!;
    expect(json.mime_type).toBe('image/jpeg');
    expect(json.path).toMatch(/\.jpg$/);
    expect(json.bytes).toBeLessThanOrEqual(ASSET_BUDGET_BYTES);

    const meta = await sharp(json.path).metadata();
    expect(meta.format).toBe('jpeg');
    expect(Math.max(meta.width!, meta.height!)).toBe(TARGET_LONGEST_EDGE);
  }, 60_000);
});
