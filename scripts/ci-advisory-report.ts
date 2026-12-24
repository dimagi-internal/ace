#!/usr/bin/env npx tsx
/**
 * Turn vitest's JSON report of the advisory checks into GitHub warnings. A failed check never fails
 * the job. The same shape as canopy's scripts/ci_advisory_report.py.
 *
 *     npx tsx scripts/ci-advisory-report.ts advisory.json [--markdown FILE]
 *
 * `--markdown` also writes the list to FILE (empty when every check passed), for the kept issue.
 */
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { relative } from 'node:path';
import { parseArgs } from 'node:util';

interface Report {
  testResults: {
    name: string;
    status: string;
    message?: string;
    assertionResults: { fullName: string; status: string; failureMessages?: string[] | null }[];
  }[];
}

type Finding = { name: string; why: string };

function failures(report: Report): Finding[] {
  if (report.testResults.length === 0) return [{ name: 'advisory checks', why: 'the run found no test files' }];
  return report.testResults.flatMap((file) => {
    const path = relative(process.cwd(), file.name);
    const failed = file.assertionResults
      .filter((t) => t.status === 'failed')
      .map((t) => ({ name: `${path} › ${t.fullName}`, why: (t.failureMessages?.[0] ?? '').slice(0, 1500) }));
    // A file that did not load has no tests to fail.
    if (failed.length === 0 && file.status === 'failed') return [{ name: path, why: (file.message ?? '').slice(0, 1500) }];
    return failed;
  });
}

/** GitHub reads one annotation per line, with these three characters escaped. */
function annotation({ name, why }: Finding): string {
  const text = `${name}: ${why}`.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
  return `::warning title=Advisory check (does not block)::${text}`;
}

function markdown(found: Finding[]): string {
  return found
    .map(({ name, why }) => `- **${name}**\n\n${why.slice(0, 600).split('\n').map((l) => `      ${l}\n`).join('')}`)
    .join('\n');
}

const { values, positionals } = parseArgs({ allowPositionals: true, options: { markdown: { type: 'string' } } });
const file = positionals[0];
const found: Finding[] =
  file && existsSync(file)
    ? failures(JSON.parse(readFileSync(file, 'utf8')) as Report)
    : // A run that wrote nothing is not a clean one.
      [{ name: String(file), why: 'the checks did not run: no report was written' }];

for (const f of found) console.log(annotation(f));
if (found.length > 0 && process.env.GITHUB_STEP_SUMMARY) {
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Advisory checks: worth fixing, not blocking\n\n${markdown(found)}`);
}
if (values.markdown) writeFileSync(values.markdown, markdown(found));
console.log(`${found.length} advisory check(s) failed.`);
