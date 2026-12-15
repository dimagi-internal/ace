#!/usr/bin/env npx tsx
/**
 * Library fidelity: run the deterministic checks of `lib/library-fidelity.ts` over local files.
 * Called by `skills/library-fidelity-qa` after it has read the run's inputs and artifacts to disk.
 *
 *   npx tsx scripts/library-fidelity.ts \
 *     --program-json <inputs program.json> --library-pdd <inputs PDD .md> \
 *     [--curriculum <.md>] [--common <.md>] \
 *     [--built-pdd <1-design/idea-to-pdd.source.md>] [--app-snapshot <snapshot.json>] \
 *     [--catalogue <dir of library data/*.json>] [--out <findings.json>]
 *     [--qa-result <path.yaml> --target pdd|apps --run <ws/opp/run-id>]
 *
 * Prints `{expectations, pdd, app, enrichment}` as JSON (also to --out). `pdd` and `app` are
 * `{findings, score}`, or null when that artifact was not given. An older program.json (no
 * `variant.adds`) is enriched from `--catalogue`, else `apps/povgrad-library/data`; a version gap
 * between the two is reported under `enrichment.version_note`.
 */
import { readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { stringify } from 'yaml';
import { aggregateQAResult } from '../lib/qa-types';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  isLibraryProgramJson,
  libraryExpectations,
  checkPddFidelity,
  checkAppFidelity,
  scoreFidelity,
  enrichProgramJson,
  fidelityQAOutcomes,
  type AppSnapshot,
  type LibraryProgramJson,
} from '../lib/library-fidelity';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const APP = join(REPO, 'apps', 'povgrad-library');

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
const read = (p?: string) => (p ? readFileSync(p, 'utf8') : undefined);

function loadCatalogue(dir: string): Record<string, Record<string, unknown>[]> {
  const out: Record<string, Record<string, unknown>[]> = {};
  for (const f of readdirSync(dir)) if (f.endsWith('.json')) out[f.replace(/\.json$/, '')] = JSON.parse(readFileSync(join(dir, f), 'utf8'));
  return out;
}

export function run(): Record<string, unknown> {
  const pjPath = arg('program-json');
  if (!pjPath) throw new Error('--program-json is required');
  const raw = JSON.parse(readFileSync(pjPath, 'utf8'));
  if (!isLibraryProgramJson(raw)) throw new Error(`${pjPath} is not a library program.json (format povgrad-program/…)`);
  let pj = raw as LibraryProgramJson;

  const enrichment: Record<string, unknown> = { needed: pj.components.some((c) => c.enabled && c.variant && !c.variant.adds) };
  if (enrichment.needed) {
    const dir = arg('catalogue') ?? join(APP, 'data');
    const manifestVersion = existsSync(join(APP, 'manifest.json')) ? JSON.parse(readFileSync(join(APP, 'manifest.json'), 'utf8')).version : null;
    const explicit = Boolean(arg('catalogue'));
    // The option records (forms, roles, payments) a 2.2.1 program.json lacks are read from the
    // catalogue by variant key. A version gap is reported, not a reason to skip: an option whose key
    // is not in the catalogue simply gets no forms, and its form checks say so.
    const r = enrichProgramJson(pj, loadCatalogue(dir));
    pj = r.pj;
    Object.assign(enrichment, {
      from: dir,
      catalogue_version: explicit ? 'given' : manifestVersion,
      filled: r.filled,
      ...(explicit || manifestVersion === pj.library_version ? {} : { version_note: `program.json is library ${pj.library_version}; the catalogue read is ${manifestVersion}` }),
    });
  }

  const docs = { pdd: read(arg('library-pdd')), curriculum: read(arg('curriculum')), common: read(arg('common')) };
  const expectations = libraryExpectations(pj, docs);
  const built = read(arg('built-pdd'));
  const pddFindings = built ? checkPddFidelity(expectations, built) : null;
  const snapPath = arg('app-snapshot');
  const appFindings = snapPath ? checkAppFidelity(pj, expectations, JSON.parse(readFileSync(snapPath, 'utf8')) as AppSnapshot, { libraryPdd: docs.pdd }) : null;
  const result = {
    program: pj.program.key,
    library_version: pj.library_version,
    enrichment,
    expectations: expectations.length,
    pdd: pddFindings ? { score: scoreFidelity(pddFindings), findings: pddFindings } : null,
    app: appFindings ? { score: scoreFidelity(appFindings), findings: appFindings } : null,
  };
  const out = arg('out');
  if (out) writeFileSync(out, JSON.stringify(result, null, 2));
  const qaPath = arg('qa-result');
  if (qaPath) {
    const target = arg('target') === 'apps' ? 'apps' : 'pdd';
    const findings = target === 'apps' ? appFindings : pddFindings;
    if (!findings) throw new Error(`--qa-result --target ${target} needs --${target === 'apps' ? 'app-snapshot' : 'built-pdd'}`);
    const qa = aggregateQAResult({
      skill: 'library-fidelity-qa',
      target: `${arg('run') ?? pj.program.key} ${target}`,
      capture_path: target === 'apps' ? '3-commcare/library-fidelity_findings.json' : '1-design/library-fidelity_findings.json',
      outcomes: fidelityQAOutcomes(findings, target),
    });
    writeFileSync(qaPath, stringify({ ...qa, fidelity_score: scoreFidelity(findings) }));
  }
  return result;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const r = run();
  console.log(JSON.stringify(r, null, 2));
}
