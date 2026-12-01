/**
 * In-process image resizing via `sharp` — the resizer of last resort for
 * `scripts/run-media-prepare.ts` (ace#3158).
 *
 * Mirrors what `resizeArgv` / `jpegArgv` in `lib/media-prepare.ts` ask the
 * system tools to do: bound the longest edge without ever upscaling, and
 * re-encode as JPEG at a given quality. Loaded lazily, so a broken or absent
 * native binary degrades to "no resizer" rather than crashing the script.
 */

type SharpFactory = typeof import('sharp');

let cached: SharpFactory | null | undefined;

/** `sharp`, or null when it cannot be loaded on this machine. */
export async function loadSharp(): Promise<SharpFactory | null> {
  if (cached !== undefined) return cached;
  try {
    const mod = await import('sharp');
    cached = ((mod as { default?: SharpFactory }).default ?? mod) as SharpFactory;
  } catch {
    cached = null;
  }
  return cached;
}

async function requireSharp(): Promise<SharpFactory> {
  const sharp = await loadSharp();
  if (!sharp) throw new Error('sharp is not loadable on this machine');
  return sharp;
}

/** Shrink `input` into `output` so its longest edge is at most `longestEdge`. */
export async function sharpResize(input: string, output: string, longestEdge: number): Promise<void> {
  const sharp = await requireSharp();
  await sharp(input)
    .rotate() // apply EXIF orientation before measuring the longest edge
    .resize({ width: longestEdge, height: longestEdge, fit: 'inside', withoutEnlargement: true })
    .toFile(output); // format follows the output extension, as with the CLI tools
}

/** Re-encode `input` as a JPEG at `quality` (1-100). */
export async function sharpJpeg(input: string, output: string, quality: number): Promise<void> {
  const sharp = await requireSharp();
  await sharp(input)
    .flatten({ background: '#ffffff' }) // JPEG has no alpha; transparent areas go white
    .jpeg({ quality: Math.min(100, Math.max(1, Math.round(quality))) })
    .toFile(output);
}
