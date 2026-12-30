/**
 * Shared repo-reading helpers for tests.
 *
 * Hundreds of test files used to compute the repo root by hand (ten spellings
 * of `join(__dirname, '..', '..')`), build `skills/<x>/SKILL.md` paths
 * themselves and hand-roll a markdown section extractor with slightly different
 * rules each time. Use these instead. This file is not a test: vitest's
 * `include` only picks up `*.test.ts`.
 */
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Absolute path of the repository root, with no trailing slash. */
export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** Absolute path of a repo-relative path (`'skills/run/SKILL.md'`). */
export function repoPath(rel: string): string {
  return join(REPO_ROOT, rel);
}

/** Read a repo-relative file as UTF-8. */
export function readRepo(rel: string): string {
  return readFileSync(repoPath(rel), 'utf8');
}

/** Read `skills/<name>/SKILL.md`. */
export function readSkill(name: string): string {
  return readRepo(join('skills', name, 'SKILL.md'));
}

/**
 * Every markdown file of one skill's guide, subfolders included, repo-relative, `SKILL.md` first: the core and the files
 * beside it that it sends the reader to. A rule that scans a skill for something it must NOT say reads
 * these, or it stops checking a paragraph the moment the paragraph moves to a side file.
 */
export function skillGuideFiles(name: string): string[] {
  const dir = `skills/${name}`;
  const side = readdirSync(repoPath(dir), { recursive: true, encoding: 'utf8' })
    .map((n) => n.replaceAll('\\', '/'))
    .filter((n) => n.endsWith('.md') && n !== 'SKILL.md' && n !== 'CHANGELOG.md');
  return [`${dir}/SKILL.md`, ...side.sort().map((n) => `${dir}/${n}`)];
}

/** Read `agents/<name>.md`. */
export function readAgent(name: string): string {
  return readRepo(join('agents', `${name}.md`));
}

/**
 * Names of every skill directory under `skills/` that holds a `SKILL.md`,
 * sorted. Partials (`skills/_*.md`) and directories without a SKILL.md are
 * not skills and are excluded.
 */
export function listSkills(): string[] {
  return readdirSync(repoPath('skills'), { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(REPO_ROOT, 'skills', d.name, 'SKILL.md')))
    .map((d) => d.name)
    .sort();
}

const HEADING = /^(#{1,6})\s+\S/;
const FENCE = /^\s*(```|~~~)/;

/**
 * The body of one markdown section.
 *
 * `heading` is the whole heading line, hashes included: `'## Process'`,
 * `'### Step 2'`. Semantics, explicitly:
 *
 * - The section starts at the FIRST line equal to `heading` (trailing
 *   whitespace ignored on both sides). Not a prefix or substring match.
 * - The returned text is everything AFTER that heading line, up to (not
 *   including) the next heading of the same or a higher level (`##` ends at
 *   the next `#` or `##`; a `###` inside it stays in), or the end of the doc.
 * - Lines inside fenced code blocks (``` or ~~~) are never headings, so a
 *   `# comment` in a bash block does not end the section.
 * - Throws when the heading is absent: an empty section would let a
 *   `not.toMatch` assertion pass vacuously.
 */
export function mdSection(md: string, heading: string): string {
  const want = heading.trimEnd();
  const level = HEADING.exec(want)?.[1].length;
  if (!level) throw new Error(`mdSection: not a markdown heading: ${JSON.stringify(heading)}`);
  const lines = md.split('\n');
  let inFence = false;
  let start = -1;
  for (let i = 0; i < lines.length; i++) {
    if (FENCE.test(lines[i])) inFence = !inFence;
    else if (!inFence && lines[i].trimEnd() === want) {
      start = i;
      break;
    }
  }
  if (start === -1) throw new Error(`mdSection: heading not found: ${JSON.stringify(heading)}`);
  inFence = false;
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (FENCE.test(lines[i])) {
      inFence = !inFence;
      continue;
    }
    const m = inFence ? null : HEADING.exec(lines[i]);
    if (m && m[1].length <= level) {
      end = i;
      break;
    }
  }
  return lines.slice(start + 1, end).join('\n');
}

/**
 * Procedure text that USED to live in `agents/` and was moved out of it
 * (ace#3573): `docs/orchestrator-reference.md` and every `docs/orchestrator/*.md`
 * split out of `agents/ace-orchestrator.md`. Repo-relative paths, sorted.
 *
 * A rule scan that reads `agents/*.md` must read these too, or a rule the
 * orchestrator carried silently stops being checked the moment its paragraph
 * moves. The next move edits THIS list, not every scan.
 */
export function orchestratorDocs(): string[] {
  const dir = 'docs/orchestrator';
  const split = readdirSync(repoPath(dir))
    .filter((n) => n.endsWith('.md'))
    .map((n) => `${dir}/${n}`);
  return ['docs/orchestrator-reference.md', ...split].sort();
}

/** Every `agents/*.md` plus {@link orchestratorDocs}, repo-relative, sorted. */
export function agentProcedureDocs(): string[] {
  const agents = readdirSync(repoPath('agents'))
    .filter((n) => n.endsWith('.md'))
    .map((n) => `agents/${n}`);
  return [...agents, ...orchestratorDocs()].sort();
}

/**
 * The orchestrator's whole procedure — `agents/ace-orchestrator.md` followed by
 * every {@link orchestratorDocs} file — for content scans that used to read the
 * one file.
 */
export function readOrchestratorProcedure(): string {
  return ['agents/ace-orchestrator.md', ...orchestratorDocs()].map(readRepo).join('\n\n');
}
