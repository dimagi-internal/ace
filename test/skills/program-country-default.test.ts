import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { COUNTRY_DEFAULT_CONFIRM_REASON } from '../../lib/program-locale';
import { REPO_ROOT as ROOT } from '../helpers/repo';

/**
 * ace#3618 — "use Nigeria if there is no country" (owner, 2026-12-02).
 *
 * Observed on bednet-check-2-visit/20261202-1251: the design named no country,
 * Phase 1 wrote `USA / USD test placeholder` as a `required-before` decision
 * row, Phase 4 created the Connect program as USA/USD (create-time only — no
 * repair path), and Phase 8's solicitation-review refused the award on that
 * row. The verbatim row is the captured fixture
 * `test/fixtures/bednet-check-2-visit-20261202-1251/opportunity-country-row.yaml`.
 *
 * Two halves:
 *   1. no skill, template or agent doc PRESCRIBES a USA/USD placeholder
 *      country (a line that names one must be prohibiting or citing it);
 *   2. contract pins: every consumer routes through `resolveProgramLocale`,
 *      and Phase 1 records the default as `recommended-confirmation`.
 */

const read = (p: string) => readFileSync(join(ROOT, p), 'utf8');

function mdFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(join(ROOT, dir))) {
    const rel = `${dir}/${name}`;
    if (statSync(join(ROOT, rel)).isDirectory()) out.push(...mdFiles(rel));
    else if (name.endsWith('.md') && name !== 'CHANGELOG.md') out.push(rel);
  }
  return out;
}

/** A US placeholder named on one line (case-sensitive tokens, so `-usd` identifiers do not count). */
const US_PLACEHOLDER =
  /(?:\bUSA\b|\bUSD\b|United States|US dollars?)[^|\n]{0,80}[Pp]laceholder|[Pp]laceholder[^|\n]{0,80}(?:\bUSA\b|\bUSD\b|United States|US dollars?)/;
/** The line is forbidding or citing it, not prescribing it. */
const PROHIBITS = /\b(?:never|not)\b|blocked|replaces|ace#3618/i;

function prescribedPlaceholders(text: string): string[] {
  return text.split('\n').filter((l) => US_PLACEHOLDER.test(l) && !PROHIBITS.test(l));
}

describe('no USA/USD placeholder country is prescribed (ace#3618)', () => {
  it('NEGATIVE CONTROL — the captured bednet-check-2-visit/20261202-1251 row is caught', () => {
    const fixture = read('test/fixtures/bednet-check-2-visit-20261202-1251/opportunity-country-row.yaml');
    const hits = prescribedPlaceholders(fixture);
    expect(hits.some((l) => l.includes('ai-default: USA / USD test placeholder'))).toBe(true);
    expect(hits.some((l) => l.includes('United States and US dollars purely as a placeholder'))).toBe(true);
    // And it was the blocker shape the default replaces.
    const [row] = parse(fixture) as Array<Record<string, string>>;
    expect(row.review_ask).toBe('required-before');
    expect(row.needed_by).toBe('award');
  });

  it('no skill, template, agent or decisions doc prescribes one', () => {
    const files = [
      ...mdFiles('skills'),
      ...mdFiles('templates'),
      ...mdFiles('agents'),
      'docs/orchestrator-reference.md',
      'docs/decisions-contract.md',
    ];
    const offenders = files.flatMap((f) => prescribedPlaceholders(read(f)).map((l) => `${f}: ${l.trim()}`));
    expect(offenders).toEqual([]);
  });
});

describe('every consumer reads the one resolver (ace#3618)', () => {
  it('Phase 1 (idea-to-pdd) resolves through resolveProgramLocale and records a recommended-confirmation row', () => {
    const md = read('skills/idea-to-pdd/SKILL.md');
    expect(md).toContain('resolveProgramLocale');
    expect(md).toContain('countryDefaultDecisionRow');
    expect(md).toContain('review_ask: recommended-confirmation');
    expect(md).toContain(COUNTRY_DEFAULT_CONFIRM_REASON);
    expect(md).toMatch(/Never `required-before`/);
    expect(md).toMatch(/infer nothing else\s+about Nigeria/);
  });

  it('the PDD template tells the author to write NGA when no country is named', () => {
    const t = read('templates/pdd-template.md');
    const row = t.split('\n').find((l) => l.startsWith('| opportunity_country |'))!;
    expect(row).toMatch(/write `NGA`/);
    expect(row).toContain('resolveProgramLocale');
  });

  it('Phase 1 QA gates through the resolver', () => {
    expect(read('skills/idea-to-pdd-qa/checks.ts')).toMatch(/resolveProgramLocale\(/);
  });

  it('Phase 4 (connect-program-setup) resolves before create', () => {
    const md = read('skills/connect-program-setup/SKILL.md');
    expect(md).toContain('resolveProgramLocale');
    expect(md).toMatch(/Never create a program\s+with a placeholder country/);
  });

  it('Phase 8 (solicitation-review) does not hold the award for a defaulted country', () => {
    const md = read('skills/solicitation-review/SKILL.md');
    expect(md).toContain('resolveProgramLocale');
    expect(md).toMatch(/A missing country is not an award blocker/);
  });
});
