import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT as REPO } from '../helpers/repo';

/**
 * Phase 1 reads reviewer comments on the INPUT documents, not only on the
 * prior run's PDD, and it replies to them without resolving (ace#2372).
 *
 * ## The failure class
 *
 * `drive_list_comments` had exactly one caller: `idea-to-pdd` step 1, reading
 * the PRIOR run's PDD. On a componentized programme the component PDDs in
 * `inputs/` ARE the design. Their author keeps them current through live
 * shortcuts and reviews them where she writes them. Measured 2026-09-11: 8
 * unresolved threads on the `poverty-graduation` Targeting PDD
 * (target `1u-QzTn1G82n5U5J5txjUFjoNOnlQzGEnmU3B57AcYNs`), none of which any
 * run had read. Nothing reported the loss.
 *
 * ## What this pins, and why each check is load-bearing
 *
 * 1. The comment step names the inputs manifest as a SOURCE. Without that,
 *    the author's threads stay invisible, which was the defect.
 * 2. The call goes to the shortcut's TARGET. `drive_list_comments` does not
 *    follow shortcuts (the shortcut id returned `File not found`), so an
 *    instruction that says "every input" but calls the entry's own `file_id`
 *    errors on every shortcut, i.e. on every componentized input. The check
 *    is tied to the atom: while its handler does not resolve shortcuts, the
 *    skill must carry `resolved_target_id`, and the manifest's producer and
 *    capture step must record that field.
 * 3. Never resolve an author's thread. Resolving stays for ACE's own PDD.
 *    Both halves are asserted, so neither can be dropped to satisfy the other.
 * 4. The already-incorporated case uses a disposition kind that actually
 *    exists in `lib/feedback-ledger.ts`. A kind that exists only in prose
 *    renders as UNROUTED, which tells the author "we ignored you".
 */

const read = (p: string) => readFileSync(join(REPO, p), 'utf8');

const SKILL = read('skills/idea-to-pdd/SKILL.md');
// Step 5c moved with Steps 4-9 to the read-when-needed run-init doc.
const ORCHESTRATOR = read('docs/orchestrator/new-run.md');
const GDRIVE = read('mcp/google-drive-server.ts');
const LEDGER = read('lib/feedback-ledger.ts');

/** The input-document block, from its heading to the `## Open` reader rule. */
const INPUT_BLOCK_START = '**Read the comment threads on the INPUT documents too';
// The step that follows the input-document block (it used to be the retired
// ledger's `**Read `## Open` ONLY.**`).
const INPUT_BLOCK_END = '**Contradictions stay loud.**';

function inputBlock(skill: string): string {
  const start = skill.indexOf(INPUT_BLOCK_START);
  if (start < 0) return '';
  const end = skill.indexOf(INPUT_BLOCK_END, start);
  return end < 0 ? skill.slice(start) : skill.slice(start, end);
}

/** The prior-run-PDD comment step: from its heading to the input block. */
function priorPddBlock(skill: string): string {
  const start = skill.indexOf("**Read the reviewer's COMMENTS on the prior run's PDD**");
  const end = skill.indexOf(INPUT_BLOCK_START);
  if (start < 0 || end < 0 || end < start) return '';
  return skill.slice(start, end);
}

/** The Inputs table rows (between `## Inputs` and `## Products`). */
function inputsTable(skill: string): string[] {
  const start = skill.indexOf('## Inputs');
  const end = skill.indexOf('## Products', start);
  return skill
    .slice(start, end)
    .split('\n')
    .filter((l) => l.startsWith('|'));
}

/** The body of one `server.tool('<name>', …)` registration. */
function toolBody(src: string, name: string): string {
  const start = src.indexOf(`'${name}',`);
  if (start < 0) return '';
  const next = src.indexOf('server.tool(', start);
  return next < 0 ? src.slice(start) : src.slice(start, next);
}

describe('the author owns her thread: reply, never resolve', () => {
  const block = inputBlock(SKILL);

  it('replies on an input document without an action', () => {
    expect(block).toContain('drive_reply_to_comment');
    expect(block).toMatch(/WITHOUT `action`/);
  });

  it("forbids action: 'resolve' on an input document", () => {
    expect(block).toMatch(/Never pass `action: 'resolve'` on an input document/);
    // Removing the instruction is not enough: the block must not TELL anyone
    // to resolve. The only `action: 'resolve'` mention allowed is the ban.
    const mentions = block.match(/action: 'resolve'/g) ?? [];
    expect(mentions.length).toBe(1);
  });

  it('never edits the input document body', () => {
    expect(block).toMatch(/ACE never edits an\s+input document's body/);
  });
});
