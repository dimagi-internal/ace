/**
 * Tests for `scripts/dump-atom-schemas.ts` — the atom-schema catalog
 * regenerator from PR-P.
 *
 * Two invariants:
 *
 * 1. The script's output for the current source tree matches the
 *    committed `docs/atom-schemas.md`. If an atom is added, renamed, or
 *    has a parameter changed in any MCP server file, the catalog must
 *    be regenerated and committed. PR review surfaces the doc diff as
 *    the same kind of artifact you'd otherwise notice manually.
 *
 * 2. Every MCP server file the script knows about extracts at least one
 *    atom (sanity check for the regex coverage). Prevents a silent
 *    regression where a parser bug drops everything.
 */
import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TSX } from '../helpers/tsx';

const REPO_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);

/** The catalog row for one atom's field. Throws if the atom or field is absent. */
function fieldRow(md: string, atom: string, field: string): string {
  const start = md.indexOf(`### \`${atom}\``);
  if (start < 0) throw new Error(`atom section missing from the catalog: ${atom}`);
  const nextIdx = md.indexOf('\n### ', start + 1);
  const section = md.slice(start, nextIdx < 0 ? undefined : nextIdx);
  const row = section.split('\n').find((l) => l.startsWith(`| \`${field}\` |`));
  if (!row) throw new Error(`${atom} has no row for field \`${field}\``);
  return row;
}

describe('dump-atom-schemas', () => {
  it('docs/atom-schemas.md is in sync with the current MCP server files', () => {
    const result = spawnSync(
      process.execPath,
      [...TSX, 'scripts/dump-atom-schemas.ts', '--check'],
      { cwd: REPO_ROOT, encoding: 'utf-8' },
    );
    if (result.status !== 0) {
      throw new Error(
        `dump-atom-schemas --check failed (exit ${result.status}):\n${result.stdout}\n${result.stderr}\n\n` +
          `Run: npx tsx scripts/dump-atom-schemas.ts\nand commit the updated docs/atom-schemas.md.`,
      );
    }
    expect(result.status).toBe(0);
  });

  it('every known MCP server file contributes at least one atom to the catalog', () => {
    const md = fs.readFileSync(
      path.join(REPO_ROOT, 'docs/atom-schemas.md'),
      'utf-8',
    );
    // Each per-server section header looks like:
    //   ## ace-gdrive
    //   Source: `mcp/<file>` — N atoms
    const sourceLines = md.match(/^Source: `[^`]+` — (\d+) atoms$/gm) ?? [];
    expect(sourceLines.length).toBeGreaterThanOrEqual(4);
    // Each file (except the proxy) should have at least one atom.
    const counts = sourceLines.map((line) => {
      const m = line.match(/— (\d+) atoms$/);
      return m ? parseInt(m[1], 10) : 0;
    });
    // At least 4 of the 5 server files should have N > 0 (connect-labs
    // is a stdio proxy and has 0 native registrations).
    const nonZero = counts.filter((n) => n > 0).length;
    expect(nonZero).toBeGreaterThanOrEqual(4);
  });

  // Regression floor for jjackson/ace#757: before the parser fix, ~29 atoms
  // rendered `_no parameters_` because the brace-walker mis-counted regex
  // quantifier braces and mis-located the schema on the no-description
  // server.tool form — defeating the grep-the-schema convention. The vast
  // majority of atoms take parameters; only a couple (mobile_list_avds,
  // mobile_diagnose) are genuinely arg-less. Assert the count stays low so the
  // class can't silently regress.
  it('almost no atoms render `_no parameters_` (regression floor for #757)', () => {
    const md = fs.readFileSync(
      path.join(REPO_ROOT, 'docs/atom-schemas.md'),
      'utf-8',
    );
    const noParamCount = (md.match(/^_no parameters_$/gm) ?? []).length;
    expect(noParamCount).toBeLessThanOrEqual(5);
  });

  // A rich-schema atom with regex-validated fields (the #757 reproducer) must
  // list its fields, not collapse to `_no parameters_`.
  it('connect_create_opportunity lists its regex/date fields (#757 reproducer)', () => {
    const md = fs.readFileSync(
      path.join(REPO_ROOT, 'docs/atom-schemas.md'),
      'utf-8',
    );
    const start = md.indexOf('### `connect_create_opportunity`');
    expect(start).toBeGreaterThanOrEqual(0);
    const section = md.slice(start, md.indexOf('### `', start + 1));
    expect(section).not.toMatch(/_no parameters_/);
    expect(section).toMatch(/\|\s*`start_date`\s*\|/);
    expect(section).toMatch(/\|\s*`total_budget`\s*\|/);
  });

  // A field whose `.describe()` text contains a PARENTHETICAL, or whose
  // `.describe(...)` call carries a trailing comma from the multi-line fluent
  // style, used to render an empty description: the modifier-chain regex ended
  // the capture at the first `)` inside the string. That silently blanked 85
  // field descriptions across the catalog — in a doc CLAUDE.md tells skills to
  // grep INSTEAD of paraphrasing atom signatures, so the blanks pushed authors
  // back toward paraphrasing.
  it('renders descriptions that contain parentheses and trailing commas', () => {
    const md = fs.readFileSync(
      path.join(REPO_ROOT, 'docs/atom-schemas.md'),
      'utf-8',
    );
    const start = md.indexOf('### `drive_read_file`');
    expect(start).toBeGreaterThanOrEqual(0);
    const section = md.slice(start, md.indexOf('### `', start + 1));

    // `offset` is declared multi-line with a trailing comma AND its prose
    // opens a parenthetical ("(default 0)") before any other punctuation.
    const offsetRow = section.split('\n').find((l) => l.startsWith('| `offset`'));
    expect(offsetRow, 'drive_read_file should document an `offset` field').toBeDefined();
    expect(offsetRow).not.toMatch(/\|\s*_—_\s*\|/);
    expect(offsetRow).toMatch(/default 0/);

    const destRow = section.split('\n').find((l) => l.startsWith('| `writeToPath`'));
    expect(destRow).not.toMatch(/\|\s*_—_\s*\|/);
  });

  // The extractors capture RAW source text between quotes, so a JS string
  // written `'drive\'s'` used to render a catalog cell containing the
  // backslash — 55 cells across the catalog, in the doc CLAUDE.md tells skills
  // to grep INSTEAD of paraphrasing atom signatures.
  it('renders apostrophes and quotes without their source-level backslashes', () => {
    const md = fs.readFileSync(
      path.join(REPO_ROOT, 'docs/atom-schemas.md'),
      'utf-8',
    );
    const leaked = md.match(/\\['"`]/g) ?? [];
    expect(leaked, `leaked source escapes: ${leaked.slice(0, 5).join(' ')}`).toHaveLength(0);
    // ...and the real apostrophes survived rather than being stripped.
    expect(md).toMatch(/Drive's/);
  });

  // Regression floor on the same class, catalog-wide: successive parser fixes
  // took undescribed fields from 375 to 290 (#1278) and then to 238 (#2192,
  // the AST rewrite). The remainder genuinely have no `.describe()` in source.
  // If a parser change pushes this back up, it is re-blanking real prose.
  it('keeps undescribed-field count at or below the post-fix floor', () => {
    const md = fs.readFileSync(
      path.join(REPO_ROOT, 'docs/atom-schemas.md'),
      'utf-8',
    );
    const blanks = (md.match(/^\| `[^`]+` \| `[^`]+` \| [^|]+ \| _—_ \|$/gm) ?? []).length;
    expect(blanks).toBeLessThanOrEqual(240);
  });

  // dimagi-internal/ace#2192, using the issue's own metric. A field whose Zod
  // value WRAPS another `z.` call rendered `**required** | _—_` regardless of
  // what it actually declared, because the type-arg pattern `\([^)]*\)` could
  // not contain a `)` and the modifier chain matched empty. 58 rows were wrong
  // in the most expensive direction — "required" for an optional field, in the
  // doc CLAUDE.md tells skill authors to grep INSTEAD of reading the source.
  //
  // The 10 that remain are genuinely required and genuinely undescribed (e.g.
  // `ocs_update_session_state.state`, `connect_send_flw_invite.phone_numbers`),
  // so this is a ratchet, not a zero.
  it('does not re-inflate the wrapped-Zod required/undescribed rows (#2192)', () => {
    const md = fs.readFileSync(
      path.join(REPO_ROOT, 'docs/atom-schemas.md'),
      'utf-8',
    );
    const rows =
      md.match(
        /^\| `[^`]+` \| `z\.(?:record|array|object|union)` \| \*\*required\*\* \| _—_ \|$/gm,
      ) ?? [];
    expect(
      rows.length,
      `wrapped-Zod fields rendered required+undescribed:\n  ${rows.join('\n  ')}`,
    ).toBeLessThanOrEqual(10);
  });

  // The wrapped-Zod fields named in #2192 must render their real contract.
  //
  // Two tiers, because the issue's spot-check over-stated one group: every row
  // here is genuinely `.optional()`, but only some also carry a `.describe()`.
  // `ocs_set_chatbot_tools.tools` (cited in the issue as having both) declares
  // `z.array(z.string()).optional()` and NO description — so `optional | _—_`
  // is its correct rendering, and asserting a description there would pin a
  // claim the source does not make.
  it('renders a wrapped-Zod field as optional (#2192)', () => {
    const md = fs.readFileSync(path.join(REPO_ROOT, 'docs/atom-schemas.md'), 'utf-8');
    const optionalOnly: Array<[string, string]> = [
      ['ocs_set_chatbot_tools', 'tools'],            // z.array(z.string())
      ['ocs_set_chatbot_tools', 'mcp_tools'],
      ['connect_create_payment_unit', 'required_deliver_units'],
      ['mobile_run_recipe', 'envVars'],              // z.record(...)
    ];
    for (const [atom, field] of optionalOnly) {
      expect(fieldRow(md, atom, field), `${atom}.${field} should be optional`).toContain(
        '| optional |',
      );
    }
  });

  it('renders a wrapped-Zod field WITH its description (#2192)', () => {
    const md = fs.readFileSync(path.join(REPO_ROOT, 'docs/atom-schemas.md'), 'utf-8');
    const described: Array<[string, string, string]> = [
      ['update_yaml_file', 'patch', 'merged'],                  // z.record(z.unknown())
      ['update_yaml_file', 'validateAs', 'contract guard'],     // z.object({ ... })
      ['docs_copy_template', 'replacements', 'placeholder'],    // z.record(z.string())
      ['commcare_create_repeater', 'configured_filter', 'UCR'], // z.record(z.unknown())
    ];
    for (const [atom, field, needle] of described) {
      const row = fieldRow(md, atom, field);
      expect(row, `${atom}.${field} should be optional`).toContain('| optional |');
      expect(row, `${atom}.${field} should carry its description`).not.toMatch(/\| _—_ \|$/);
      expect(row.toLowerCase(), `${atom}.${field} description looks wrong`).toContain(
        needle.toLowerCase(),
      );
    }
  });

});

// ---------------------------------------------------------------------------
// dimagi-internal/ace#1278 — a field whose Zod value is a NAMED CONST or a
// nested schema (`flags: VerificationFlagsZ`, `learn_app: HqAppZ.extend({…})`)
// rendered no row at all, while the rest of the table rendered normally. That
// is worse than #757's `_no parameters_`, which at least announced itself: a
// silently short table is indistinguishable from a complete one, so a skill
// author grepping the doc CLAUDE.md mandates concludes `connect_create_opportunity`
// has no app-wire fields — the two fields that are write-once at create and
// unrecoverable-without-delete when wrong.
//
// This is a FLOOR, deliberately computed independently of the dump script's
// own parser: if the two disagree, the floor wins and this fails.
// ---------------------------------------------------------------------------

describe('atom-schemas floor: named-const fields must still render a row (#1278)', () => {
  const SERVER_FILES = [
    'mcp/google-drive-server.ts',
    'mcp/connect-server.ts',
    'mcp/ocs-server.ts',
    'mcp/mobile-server.ts',
    'mcp/decisions-server.ts',
  ];

  /**
   * Schema fields whose value references a named Zod const.
   *
   * Keyed on the repo's `…Z` naming convention for Zod schema constants
   * (`VerificationFlagsZ`, `HqAppZ`) rather than "any capitalized identifier",
   * which also matches ordinary function params and object literals
   * (`scopes: SCOPES`, `body: Readable…`, `args: AppendRowsArgs`) and would
   * make this floor permanently noisy. Not line-anchored: an inline schema
   * object (`{ organization_slug: z.string(), flags: VerificationFlagsZ }`)
   * puts the field mid-line.
   */
  function namedConstFields(src: string): string[] {
    const out = new Set<string>();
    for (const m of src.matchAll(/([a-z_][a-zA-Z0-9_]*)\s*:\s*([A-Z][A-Za-z0-9_]*Z)\b/g)) {
      out.add(m[1]);
    }
    return [...out];
  }

  it('every field referencing a named Zod const appears as a row somewhere in the doc', () => {
    const doc = fs.readFileSync(path.join(REPO_ROOT, 'docs/atom-schemas.md'), 'utf-8');
    const missing: string[] = [];
    for (const file of SERVER_FILES) {
      const src = fs.readFileSync(path.join(REPO_ROOT, file), 'utf-8');
      for (const field of namedConstFields(src)) {
        if (!doc.includes(`\`${field}\``)) missing.push(`${file}: ${field}`);
      }
    }
    expect(
      missing,
      `these schema fields render NO row in docs/atom-schemas.md — the table looks ` +
        `complete while omitting them (ace#1278):\n  ${missing.join('\n  ')}`,
    ).toEqual([]);
  });

  it('connect_create_opportunity documents both app-wire fields', () => {
    const doc = fs.readFileSync(path.join(REPO_ROOT, 'docs/atom-schemas.md'), 'utf-8');
    const section = doc.split('### `connect_create_opportunity`')[1]?.split('\n### ')[0] ?? '';
    expect(section).toContain('`learn_app`');
    expect(section).toContain('`deliver_app`');
  });

  it('connect_set_verification_flags documents its flags payload', () => {
    const doc = fs.readFileSync(path.join(REPO_ROOT, 'docs/atom-schemas.md'), 'utf-8');
    const section =
      doc.split('### `connect_set_verification_flags`')[1]?.split('\n### ')[0] ?? '';
    expect(section).toContain('`flags`');
  });

  it('does not truncate an atom description mid-contract', () => {
    // The descriptions are load-bearing contracts, not blurbs: the operative
    // half of connect_set_verification_flags' (which flags are refused, the
    // 25-char name cap, the MINUTES unit) sat past the old 400-char cut.
    const doc = fs.readFileSync(path.join(REPO_ROOT, 'docs/atom-schemas.md'), 'utf-8');
    expect(doc).not.toContain('…\n');
  });
});
