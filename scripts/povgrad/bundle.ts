/**
 * Build the PovGrad library app's bundle pages (canopy-web `apps/workspace_apps/bundles.py`):
 * static files only, everything shipped inside (CSP: no outside host at all).
 *
 *   apps/povgrad-library/web/src/main.jsx + screens + src/generator.js  →  bundle/app.js (esbuild, Preact vendored)
 *   apps/povgrad-library/web/src/styles.css                            →  bundle/app.css
 *   one HTML entry per page (programs.html, program.html, library.html), Work Sans woff2 files, licences.
 *
 * The generator is the same src/generator.js every offline script runs, exposed to the bundle as the
 * virtual module `pg-generator`.
 */
import { buildSync } from 'esbuild';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { readFileSync, readdirSync, mkdirSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { APP_DIR } from './lib.js';

export const WEB_DIR = join(APP_DIR, 'web');
export const BUNDLE_DIR = join(APP_DIR, 'bundle');

/** The bundle pages: slug, title, entry file, and whether canopy's menu lists them. */
export const BUNDLE_PAGES = [
  { slug: 'programs', title: 'Programs', entry: 'programs.html', nav: true },
  { slug: 'program', title: 'Program builder', entry: 'program.html', nav: false },
  { slug: 'library', title: 'Library', entry: 'library.html', nav: true },
];

// canopy-web bundles.py limits.
export const BUNDLE_LIMITS = { totalBytes: 10 * 1024 * 1024, fileBytes: 5 * 1024 * 1024, files: 1000 };

export interface BundleFile { path: string; bytes: Buffer }

/** Every top-level function of generator.js, exported, as an ES module. */
export function generatorModule(): string {
  const src = readFileSync(join(APP_DIR, 'src', 'generator.js'), 'utf8');
  const names = Array.from(src.matchAll(/^function (\w+)\s*\(/gm), (m) => m[1]);
  return `${src}\nexport { ${Array.from(new Set(names)).join(', ')} };\n`;
}


function html(page: { slug: string; title: string }): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${page.title} · PovGrad Library</title>
<link rel="stylesheet" href="app.css">
</head>
<body data-page="${page.slug}">
<div id="app"></div>
<script src="app.js"></script>
</body>
</html>
`;
}

const LICENCES = `Third-party files in this bundle

Preact 10 (app.js): MIT licence, Copyright (c) 2015-present Jason Miller. web/vendor/preact/LICENSE.
fflate (app.js, zip downloads): MIT licence, Copyright (c) 2023 Arjun Barrett.
Lucide icons (app.js, inline SVG paths): ISC licence, Copyright (c) Lucide Contributors. web/vendor/LUCIDE-LICENSE.txt.
Work Sans (fonts/*.woff2): SIL Open Font License 1.1, Copyright 2019 The Work Sans Project Authors. fonts/OFL.txt.
`;

/** The bundle's files, built in memory (deterministic: same sources, same bytes). */
export function buildBundleFiles(): BundleFile[] {
  const vendor = join(WEB_DIR, 'vendor', 'preact');
  // esbuild's synchronous API takes no plugins: the generator module is written to a temp file and aliased.
  const tmp = mkdtempSync(join(tmpdir(), 'pg-generator-'));
  const genPath = join(tmp, 'pg-generator.js');
  writeFileSync(genPath, generatorModule());
  const js = buildSync({
    entryPoints: [join(WEB_DIR, 'src', 'main.jsx')],
    bundle: true, write: false, format: 'iife', target: ['es2020'], minify: true, legalComments: 'none',
    jsxFactory: 'h', jsxFragment: 'Fragment', loader: { '.js': 'jsx', '.jsx': 'jsx' },
    alias: { 'preact/hooks': join(vendor, 'hooks.module.js'), preact: join(vendor, 'preact.module.js'), 'pg-generator': genPath },
    nodePaths: [join(APP_DIR, '..', '..', 'node_modules')], logLevel: 'silent', charset: 'utf8',
  });
  rmSync(tmp, { recursive: true, force: true });
  const css = buildSync({
    entryPoints: [join(WEB_DIR, 'src', 'styles.css')], bundle: false, write: false, minify: true, logLevel: 'silent',
    charset: 'utf8',
  });
  const files: BundleFile[] = [
    { path: 'app.js', bytes: Buffer.from(js.outputFiles[0].contents) },
    { path: 'app.css', bytes: Buffer.from(css.outputFiles[0].contents) },
    ...BUNDLE_PAGES.map((p) => ({ path: p.entry, bytes: Buffer.from(html(p)) })),
    { path: 'LICENCES.txt', bytes: Buffer.from(LICENCES) },
  ];
  const fontDir = join(WEB_DIR, 'fonts');
  for (const f of readdirSync(fontDir).sort()) {
    if (f.endsWith('.woff2') || f === 'OFL.txt') files.push({ path: `fonts/${f}`, bytes: readFileSync(join(fontDir, f)) });
  }
  return files;
}

/** Write the bundle to apps/povgrad-library/bundle/ (replacing what was there). */
export function writeBundle(files = buildBundleFiles()): BundleFile[] {
  if (existsSync(BUNDLE_DIR)) rmSync(BUNDLE_DIR, { recursive: true });
  for (const f of files) {
    const p = join(BUNDLE_DIR, f.path);
    mkdirSync(join(p, '..'), { recursive: true });
    writeFileSync(p, f.bytes);
  }
  return files;
}

/** The `files` list install_workspace_app / publish_workspace_app_version take. */
export function uploadList(files: BundleFile[]): { path: string; content_base64: string }[] {
  return files.map((f) => ({ path: f.path, content_base64: f.bytes.toString('base64') }));
}

export function bundleDigest(files: BundleFile[]): string {
  const map = files.map((f) => [f.path, createHash('sha256').update(f.bytes).digest('hex')]).sort();
  return createHash('sha256').update(JSON.stringify(map)).digest('hex');
}
