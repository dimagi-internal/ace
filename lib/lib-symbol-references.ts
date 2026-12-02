/**
 * Markdown attributions of a `lib/*.ts` symbol, and the export set of a lib
 * module — the pure analysis behind `test/docs/lib-symbol-references.test.ts`.
 *
 * ## The failure class (ace#3580)
 *
 * Dozens of `lib/*.ts` modules are called only from prose: a SKILL.md tells
 * the agent to run `fooCheck()` from `lib/foo.ts`, and no TypeScript file
 * imports it. `tsc` and the import graph cannot see that call, so when the
 * export is renamed, moved or deleted every test still passes and the skill
 * keeps sending the agent to a symbol that does not exist.
 *
 * ## The grammar — explicit attributions only
 *
 * A line can name a lib file and an unrelated identifier side by side
 * (`checkInteractiveRunsLive` lives in a skill's `checks.ts`, a "do not call"
 * warning names the symbol it forbids). The issue's first probe showed a naive
 * "same line" match is all false positives, so only these ADJACENT shapes
 * count as a claim that `sym` is exported by `lib/x.ts`:
 *
 *   1. One span:       `lib/x.ts::sym`  `lib/x.ts:sym`  `lib/x.ts § sym`
 *                      `lib/x.ts#sym`   `lib/x.ts sym`
 *   2. Lib then sym:   `lib/x.ts` `sym`   `lib/x.ts` § `sym`   `lib/x.ts`'s `sym`
 *   3. Sym then lib:   `sym()` (`lib/x.ts`)   `sym` in `lib/x.ts`
 *                      `sym` from `lib/x.ts`  `sym` (in `lib/x.ts`)
 *
 * Anything else on the line is ignored. A `:146` line suffix is a location,
 * not a symbol; `sym(...)` drops the call. A dotted span (`opp.yaml`,
 * `connect_orgs.pm_org`, `parsedRow.value`), a literal (`false`) and a
 * lower_snake_case name (a YAML key, QA check id or MCP atom) are not export
 * claims and are skipped.
 *
 * Exports are read with the TypeScript compiler API, the same way
 * `lib/atom-schema-parser.ts` reads atoms: structure only, no type-checking.
 * `export * from './y'` is followed so a barrel re-export counts.
 */
import * as ts from 'typescript';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

export interface LibSymbolAttribution {
  /** Repo-relative markdown path the attribution was read from. */
  file: string;
  /** 1-indexed line. */
  line: number;
  /** Repo-relative lib path, `lib/x.ts`. */
  lib: string;
  /** The identifier the prose attributes to `lib`. */
  symbol: string;
}

const SPAN = /`([^`\n]+)`/g;
const LIB_SPAN = /^(lib\/[\w./-]+\.ts)(.*)$/;
/** In-span suffix after the path: `::sym`, `:sym`, `#sym`, ` § sym`, ` sym`. */
const IN_SPAN_SUFFIX = /^(?:::|:|#|\s*§\s*|\s+)([A-Za-z_$][\w$]*)(?:[.(][^`]*)?$/;
/** A span that reads as one identifier, optionally called: `sym`, `sym()`, `sym(a, b)`. */
const SYMBOL_SPAN = /^([A-Za-z_$][\w$]*)(?:\(.*\))?$/;
/** Literals, never export names. */
const KEYWORD_LITERALS = new Set(['true', 'false', 'null', 'undefined', 'this']);

/**
 * Whether an identifier can be a lib export rather than a YAML key, check id or
 * MCP atom. lower_snake_case (`us_spelling`, `run_state`, `connect_orgs`,
 * `connect_update_opportunity`) is never an ACE lib export; those spans name a
 * field or an atom beside the file that reads it.
 */
function exportShaped(name: string): boolean {
  return !KEYWORD_LITERALS.has(name) && !/^[a-z0-9]+(?:_[a-z0-9]+)+$/.test(name);
}
/** Text between a lib span and the symbol span that follows it. */
const LIB_THEN_SYM = /^(?:\s*§\s*|\s+|'s\s+|’s\s+)$/;
/** Text between a symbol span and the lib span that follows it. */
const SYM_THEN_LIB = /^\s*(?:\(\s*(?:in\s+|from\s+)?|in\s+|from\s+)$/;

interface Span {
  start: number;
  end: number;
  body: string;
}

function spansOf(line: string): Span[] {
  return [...line.matchAll(SPAN)].map((m) => ({
    start: m.index!,
    end: m.index! + m[0].length,
    body: m[1],
  }));
}

/** Every explicit `lib/*.ts` symbol attribution in one markdown document. */
export function extractLibSymbolAttributions(md: string, file: string): LibSymbolAttribution[] {
  const out: LibSymbolAttribution[] = [];
  md.split('\n').forEach((text, i) => {
    const spans = spansOf(text);
    spans.forEach((span, k) => {
      const lib = LIB_SPAN.exec(span.body);
      if (!lib) return;
      const push = (symbol: string) => out.push({ file, line: i + 1, lib: lib[1], symbol });
      const suffix = lib[2];
      if (suffix) {
        const m = IN_SPAN_SUFFIX.exec(suffix);
        if (m && exportShaped(m[1])) push(m[1]);
        return;
      }
      const next = spans[k + 1];
      if (next && LIB_THEN_SYM.test(text.slice(span.end, next.start))) {
        const m = SYMBOL_SPAN.exec(next.body);
        if (m && exportShaped(m[1])) push(m[1]);
      }
      const prev = spans[k - 1];
      if (prev && SYM_THEN_LIB.test(text.slice(prev.end, span.start))) {
        const m = SYMBOL_SPAN.exec(prev.body);
        if (m && exportShaped(m[1])) push(m[1]);
      }
    });
  });
  return out;
}

function hasExport(node: ts.Node): boolean {
  return (
    ts.canHaveModifiers(node) &&
    (ts.getModifiers(node) ?? []).some((m) => m.kind === ts.SyntaxKind.ExportKeyword)
  );
}

function bindingNames(name: ts.BindingName, into: Set<string>): void {
  if (ts.isIdentifier(name)) into.add(name.text);
  else for (const el of name.elements) if (!ts.isOmittedExpression(el)) bindingNames(el.name, into);
}

function resolveRelative(fromFile: string, spec: string): string | null {
  const base = resolve(dirname(fromFile), spec.replace(/\.(js|mjs|ts)$/, ''));
  for (const cand of [`${base}.ts`, join(base, 'index.ts')]) if (existsSync(cand)) return cand;
  return null;
}

/**
 * Every name a TypeScript module exports — values and types — following
 * `export * from './relative'` re-exports. `absPath` must exist.
 */
export function exportedNamesOf(absPath: string, seen: Set<string> = new Set()): Set<string> {
  const names = new Set<string>();
  if (seen.has(absPath)) return names;
  seen.add(absPath);
  const sf = ts.createSourceFile(absPath, readFileSync(absPath, 'utf8'), ts.ScriptTarget.Latest, false);
  for (const st of sf.statements) {
    if (ts.isExportDeclaration(st)) {
      if (st.exportClause && ts.isNamedExports(st.exportClause)) {
        for (const el of st.exportClause.elements) names.add(el.name.text);
      } else if (st.exportClause && ts.isNamespaceExport(st.exportClause)) {
        names.add(st.exportClause.name.text);
      } else if (st.moduleSpecifier && ts.isStringLiteral(st.moduleSpecifier)) {
        const target = resolveRelative(absPath, st.moduleSpecifier.text);
        if (target) for (const n of exportedNamesOf(target, seen)) if (n !== 'default') names.add(n);
      }
      continue;
    }
    if (ts.isExportAssignment(st)) {
      names.add('default');
      continue;
    }
    if (!hasExport(st)) continue;
    if (ts.isVariableStatement(st)) {
      for (const d of st.declarationList.declarations) bindingNames(d.name, names);
    } else if (
      (ts.isFunctionDeclaration(st) ||
        ts.isClassDeclaration(st) ||
        ts.isInterfaceDeclaration(st) ||
        ts.isTypeAliasDeclaration(st) ||
        ts.isEnumDeclaration(st) ||
        ts.isModuleDeclaration(st)) &&
      st.name &&
      ts.isIdentifier(st.name)
    ) {
      names.add(st.name.text);
    }
  }
  return names;
}
