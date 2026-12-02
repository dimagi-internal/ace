import { describe, it, expect } from 'vitest';
import { existsSync, mkdtempSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  extractLibSymbolAttributions,
  exportedNamesOf,
  type LibSymbolAttribution,
} from '../../lib/lib-symbol-references';
import { readRepo, repoPath } from '../helpers/repo';

/**
 * Every `lib/*.ts` symbol that markdown explicitly attributes to a lib file
 * must be exported by that file (ace#3580).
 *
 * Dozens of lib modules are called only from prose: a SKILL.md tells the agent
 * to run `fooCheck()` from `lib/foo.ts` and no TypeScript file imports it, so a
 * rename, move or delete passes `tsc` and every test while the skill keeps
 * pointing at nothing. The grammar (explicit, adjacent attributions only) and
 * the AST export reader live in `lib/lib-symbol-references.ts`.
 *
 * The first full scan found one stale attribution: the synthetic-data agent
 * credited `cascadeBuildOutcomes` to `lib/cascade-build-qa.ts`, but it has
 * only ever lived in `skills/demo-data-setup-qa/checks.ts` (git log -S shows
 * it was never in the lib file). Fixed in the same change.
 *
 * Scope: `skills/`, `agents/`, `commands/`, `playbook/`, `docs/` and
 * `CLAUDE.md`. Not scanned: `CHANGELOG.md` files and `docs/superpowers/`
 * (date-stamped history of what was planned, not instructions), and
 * `docs/generated/` (derived).
 */

const ROOTS = ['skills', 'agents', 'commands', 'playbook', 'docs'];
const SKIP_DIRS = new Set(['docs/superpowers', 'docs/generated']);

function markdownFiles(dir: string, out: string[] = []): string[] {
  if (SKIP_DIRS.has(dir) || !existsSync(repoPath(dir))) return out;
  for (const name of readdirSync(repoPath(dir))) {
    const rel = `${dir}/${name}`;
    if (statSync(repoPath(rel)).isDirectory()) markdownFiles(rel, out);
    else if (name.endsWith('.md') && name !== 'CHANGELOG.md') out.push(rel);
  }
  return out;
}

const exportCache = new Map<string, Set<string> | null>();
function exportsOf(lib: string): Set<string> | null {
  if (!exportCache.has(lib)) {
    exportCache.set(lib, existsSync(repoPath(lib)) ? exportedNamesOf(repoPath(lib)) : null);
  }
  return exportCache.get(lib)!;
}

/** Attributions whose lib file is missing or does not export the symbol. */
function staleAttributions(attrs: LibSymbolAttribution[]): string[] {
  return attrs
    .filter((a) => !exportsOf(a.lib)?.has(a.symbol))
    .map((a) =>
      exportsOf(a.lib)
        ? `${a.file}:${a.line} — \`${a.symbol}\` is not exported by \`${a.lib}\``
        : `${a.file}:${a.line} — \`${a.lib}\` does not exist (cited for \`${a.symbol}\`)`,
    );
}

/**
 * Adjacent spans that name a FIELD, error code, env var or parameter the lib
 * file handles, not an export. Each is a real line; each entry must still be
 * extracted, the name must still occur in the lib source, and it must still
 * NOT be an export — otherwise the entry is stale and must be removed. Do not
 * add a renamed function here: fix the prose.
 */
const NOT_AN_EXPORT: Array<{ file: string; lib: string; symbol: string; why: string }> = [
  { file: 'skills/_eval-decisions.md', lib: 'lib/artifact-manifest.ts', symbol: 'producedBy', why: 'manifest entry field' },
  { file: 'skills/_qa-decisions.md', lib: 'lib/artifact-manifest.ts', symbol: 'producedBy', why: 'manifest entry field' },
  { file: 'skills/fork-run/SKILL.md', lib: 'lib/artifact-manifest.ts', symbol: 'producedBy', why: 'manifest entry field' },
  { file: 'skills/pdd-to-work-order/SKILL.md', lib: 'lib/artifact-manifest.ts', symbol: 'sourcePersisted', why: 'manifest entry field' },
  { file: 'skills/_run-workspace.md', lib: 'lib/hq-api-key-store.ts', symbol: 'ACE_HQ_API_KEY', why: 'env var the store reads' },
  { file: 'skills/connect-opp-setup/SKILL.md', lib: 'lib/buffer-claim.ts', symbol: 'UNSUPPORTED_BUFFER_CLAIM', why: 'error code the rail raises' },
  { file: 'skills/ocs-widget-handoff-eval/SKILL.md', lib: 'lib/ocs-widget-handoff-check.ts', symbol: 'now', why: 'injectable input field' },
];
const exempt = (a: LibSymbolAttribution) =>
  NOT_AN_EXPORT.some((e) => e.file === a.file && e.lib === a.lib && e.symbol === a.symbol);

const FIXTURE = 'test/fixtures/lib-symbol-references/real-lines.md';

describe('extractLibSymbolAttributions — grammar, against real captured lines', () => {
  const attrs = extractLibSymbolAttributions(readRepo(FIXTURE), FIXTURE);
  const pairs = attrs.map((a) => `${a.lib}#${a.symbol}`);

  it('reads every explicit attribution shape', () => {
    expect(pairs).toEqual([
      'lib/per-run-test-user.ts#perRunTestUserEnabled', // `sym()` (`lib/x.ts`; …
      'lib/artifact-manifest.ts#PHASE_DEFS', //           `lib/x.ts` `SYM`
      'lib/verdict-schema.ts#VerdictSchema', //           `lib/x.ts § Sym`
      'lib/connect-orgs.ts#runConnectOrgs', //            `sym()` (`lib/x.ts`)
      'lib/cascade-build-qa.ts#cascadeBuildOutcomes', //  the pre-fix stale line
    ]);
  });

  it('negative control — a "do not call" line, a :line suffix, a dotted key, a literal and a check id are not attributions', () => {
    expect(pairs.join(' ')).not.toMatch(/artifactsConsumedBy|phase-closeout|connect_orgs|pm_org|false|us_spelling/);
  });

  it('positive control — the captured pre-fix line is flagged stale', () => {
    expect(staleAttributions(attrs)).toEqual([
      expect.stringContaining('`cascadeBuildOutcomes` is not exported by `lib/cascade-build-qa.ts`'),
    ]);
  });

  it('positive control — renaming a real, valid attribution is flagged', () => {
    const md = 'Run `validateRunState` in `lib/run-state-validator.ts`, then `lib/run-state-validator.ts::validateRunStateRenamed`.';
    const found = extractLibSymbolAttributions(md, 'x.md');
    expect(found.map((a) => a.symbol)).toEqual(['validateRunState', 'validateRunStateRenamed']);
    expect(staleAttributions(found)).toEqual([expect.stringContaining('validateRunStateRenamed')]);
  });

  it('positive control — a missing lib file is flagged', () => {
    const found = extractLibSymbolAttributions('`lib/no-such-module.ts::gone`', 'x.md');
    expect(staleAttributions(found)).toEqual([expect.stringContaining('does not exist')]);
  });
});

describe('exportedNamesOf — reads the module with the TypeScript compiler API', () => {
  it('sees functions, consts, interfaces and types, and not private helpers', () => {
    const names = exportedNamesOf(repoPath('lib/cascade-build-qa.ts'));
    for (const n of ['checkReviewRouting', 'DEGENERATE_WORKER_SHARE', 'CascadeSnapshot', 'SnapshotCell']) {
      expect(names.has(n), n).toBe(true);
    }
    expect(names.has('cascadeBuildOutcomes')).toBe(false);
  });

  it('counts a named re-export (`export { x } from`) — lib/ocs-team-page.ts', () => {
    expect(exportedNamesOf(repoPath('lib/ocs-team-page.ts')).has('ocsMembersTablePath')).toBe(true);
  });

  it('follows `export * from` re-exports', () => {
    const dir = mkdtempSync(join(tmpdir(), 'lib-symbol-refs-'));
    writeFileSync(join(dir, 'inner.ts'), 'export function inner() {}\nexport default 1;\n');
    writeFileSync(join(dir, 'outer.ts'), "export * from './inner.js';\nexport const outer = 1;\n");
    const names = exportedNamesOf(join(dir, 'outer.ts'));
    expect([...names].sort()).toEqual(['inner', 'outer']);
  });
});

describe('the repo — every attributed lib symbol is exported by its file', () => {
  const files = [...ROOTS.flatMap((d) => markdownFiles(d)), 'CLAUDE.md'];
  const attrs = files.flatMap((f) => extractLibSymbolAttributions(readRepo(f), f));

  it('scans a real population (guards against a grammar that silently matches nothing)', () => {
    expect(attrs.length).toBeGreaterThan(150);
  });

  it('has no stale attribution', () => {
    expect(staleAttributions(attrs.filter((a) => !exempt(a)))).toEqual([]);
  });

  it('NOT_AN_EXPORT entries are still live, still present in the lib, and still not exports', () => {
    for (const e of NOT_AN_EXPORT) {
      const label = `${e.file} ${e.symbol}`;
      expect(attrs.some((a) => a.file === e.file && a.lib === e.lib && a.symbol === e.symbol), `${label}: no longer extracted, remove it`).toBe(true);
      expect(readRepo(e.lib).includes(e.symbol), `${label}: no longer in ${e.lib}`).toBe(true);
      expect(exportsOf(e.lib)!.has(e.symbol), `${label}: now exported, remove it`).toBe(false);
    }
  });
});
