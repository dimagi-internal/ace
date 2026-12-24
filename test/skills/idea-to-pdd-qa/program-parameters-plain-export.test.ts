/**
 * § Program Parameters read from a `text/plain` Drive export (ace#3337, ace#3441).
 *
 * `drive_read_file`'s default export of a native PDD has no `##` heading
 * markers and no pipes: the heading is a bare `Program Parameters` line and
 * the table comes one cell per line, every cell after the first prefixed with
 * a tab, CRLF line ends. The pipe-only parser read that as an EMPTY map, so
 * `scripts/worker-roles.ts` printed `multi_role: false, roles: []` for a
 * two-role PDD and the Phase 4 Step 0.5 guard passed vacuously
 * (smallholder-seasonal/20261028-1636, /20261030-2104; kaduna-graduation
 * /20261105-1840, /20261110-2209).
 *
 * Fixtures are VERBATIM excerpts of kaduna-graduation/20261110-2209's Phase 1
 * PDD (Drive doc 1Q5B4WfgF6zR69_-qS-qwPxQ5MGgk1dMCrunWhJ0eAH0, revision 17),
 * exported twice on 2026-11-30: default `text/plain` and `text/markdown`.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { programParametersFromPdd, readProgramParameters } from '../../../skills/idea-to-pdd-qa/checks';
import { TSX } from '../../helpers/tsx';
import { REPO_ROOT as REPO } from '../../helpers/repo';

const fixture = (name: string) =>
  readFileSync(fileURLToPath(new URL(`../../fixtures/program-parameters-plain/${name}`, import.meta.url)), 'utf8');

const PLAIN = fixture('kaduna-graduation-20261110-2209-pdd.txt');
const MARKDOWN = fixture('kaduna-graduation-20261110-2209-pdd.md');

const SCRIPT = join(REPO, 'scripts/worker-roles.ts');

function runWorkerRoles(pdd: string): { status: number | null; stdout: string; stderr: string } {
  const dir = mkdtempSync(join(tmpdir(), 'pp-plain-'));
  const path = join(dir, 'pdd.txt');
  writeFileSync(path, pdd);
  const r = spawnSync(process.execPath, [...TSX, SCRIPT, '--pdd', path], { cwd: REPO, encoding: 'utf8' });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

describe('the fixture is the real export shape', () => {
  it('plain export: bare heading, one cell per line, tab-prefixed, CRLF, no pipes', () => {
    expect(PLAIN).toMatch(/^Program Parameters\r$/m);
    expect(PLAIN).toContain('Key\r\n\tValue\r\n\tProvenance\r\n\tworker_roles\r\n\tmentor, enumerator\r\n');
    expect(PLAIN).not.toMatch(/^\|/m);
    expect(PLAIN).not.toMatch(/^##/m);
  });
});

describe('programParametersFromPdd on the text/plain export', () => {
  it('reads every row, the same map the markdown export yields', () => {
    const fromPlain = programParametersFromPdd(PLAIN);
    const fromMd = programParametersFromPdd(MARKDOWN);
    expect(fromMd.size).toBe(34);
    expect(fromPlain.get('worker_roles')).toBe('mentor, enumerator');
    expect(fromPlain.get('opportunity_structure')).toBe('per-role');
    expect(fromPlain.get('learn_passing_score')).toBe('80');
    expect(fromPlain.get('project_space')).toBe(
      'connect-ace-prod, one shared space for both opportunities, case sharing by location',
    );
    expect([...fromPlain.entries()]).toEqual([...fromMd.entries()]);
  });

  it('does not read the next table (Conflicts and resolutions) as parameters', () => {
    const params = programParametersFromPdd(PLAIN);
    expect(params.has('Item')).toBe(false);
    expect([...params.values()].some((v) => /^v0\.3 design § 11 item 1/.test(v))).toBe(false);
  });

  it('reads the one-line tab-separated row form too', () => {
    const pdd = [
      'Program Parameters',
      'Key\tValue\tProvenance',
      'worker_roles\tmentor, enumerator\tread: v0.3 design § 1',
      'opportunity_structure\tper-role\tread: v0.3 design § 1',
      '',
      'Conflicts and resolutions',
    ].join('\r\n');
    const params = programParametersFromPdd(pdd);
    expect(params.get('worker_roles')).toBe('mentor, enumerator');
    expect(params.get('opportunity_structure')).toBe('per-role');
    expect(params.size).toBe(2);
  });

  it('accepts a numbered plain heading ("12. Program Parameters")', () => {
    const pdd = PLAIN.replace(/^Program Parameters\r$/m, '12. Program Parameters\r');
    expect(programParametersFromPdd(pdd).get('worker_roles')).toBe('mentor, enumerator');
  });

  it('still parses the markdown pipe table', () => {
    expect(programParametersFromPdd(MARKDOWN).get('worker_roles')).toBe('mentor, enumerator');
  });

  it('a prose mention of "Program Parameters" is not a heading', () => {
    const r = readProgramParameters('Opportunities run to the end date in Program Parameters.\r\n');
    expect(r.section_found).toBe(false);
    expect(r.params.size).toBe(0);
  });
});

describe('readProgramParameters: a section that parses to nothing is reported, not hidden', () => {
  it('found + empty when the heading is there but no row parses', () => {
    const r = readProgramParameters('## Program Parameters\n\nSee the attached sheet.\n\n## Timeline\n');
    expect(r.section_found).toBe(true);
    expect(r.params.size).toBe(0);
  });

  it('not found when the PDD has no such section', () => {
    expect(readProgramParameters('## Overview\n\nNothing here.\n').section_found).toBe(false);
  });
});

describe('scripts/worker-roles.ts', () => {
  it('reads both roles from the text/plain export (was multi_role:false, roles:[])', () => {
    const r = runWorkerRoles(PLAIN);
    expect(r.status).toBe(0);
    const plan = JSON.parse(r.stdout);
    expect(plan.multi_role).toBe(true);
    expect(plan.roles.map((x: { label: string }) => x.label.toLowerCase())).toEqual(['mentor', 'enumerator']);
  });

  it('fails loud when § Program Parameters exists but yields no rows — never a vacuous single-role pass', () => {
    const r = runWorkerRoles('## Program Parameters\n\nSee the attached sheet.\n\n## Timeline\n');
    expect(r.status).not.toBe(0);
    expect(r.stdout).toBe('');
    expect(r.stderr).toMatch(/Program Parameters.*no rows/i);
  });

  it('a PDD with no § Program Parameters still exits 0 with no roles', () => {
    const r = runWorkerRoles('## Overview\n\nNothing.\n');
    expect(r.status).toBe(0);
    const out = r.stdout;
    expect(JSON.parse(out).roles).toEqual([]);
  });
});
