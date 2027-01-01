/**
 * The turn procedure arrives whole. Claude Code returns at most 30,000 characters of a command's output;
 * `skills/turn/SKILL.md` had grown past that, so every turn got a preview and read it again. `SKILL.md`
 * holds every step; what only some turns need is in a file beside it, named at its step.
 */
import { describe, expect, it } from 'vitest';
import { readRepo, readSkill, skillGuideFiles } from '../helpers/repo';

/** The same limit as canopy's tests/test_procedures_fit_one_read.py: under the 30,000 cut, with some room. */
const ONE_READ = 28_000;

const files = skillGuideFiles('turn');
const side = files.slice(1).map((f) => f.slice('skills/turn/'.length));
const core = readSkill('turn');
const flat = core.replace(/\s+/g, ' ');
const linked = (text: string) => [...new Set([...text.matchAll(/\]\(([\w-][\w/-]*\.md)\)/g)].map((m) => m[1]))].sort();

describe('the turn procedure fits one read', () => {
  it.each(files)('%s', (rel) => {
    const size = readRepo(rel).length;
    expect(
      size,
      `${rel} is ${size} characters, over the ${ONE_READ} one read returns. Move the detail only some turns need ` +
        'to a file beside SKILL.md, and name that file at the step where it applies.',
    ).toBeLessThanOrEqual(ONE_READ);
  });

  it('the "When | Read" table names every side file, and no missing one', () => {
    const table = core.split('\n').filter((l) => /^\| .* \| \[`/.test(l)).join('\n');
    expect(side.length).toBeGreaterThan(0);
    expect(linked(table)).toEqual([...side].sort());
    expect(linked(core)).toEqual([...side].sort());
  });

  it('each side file a turn may need is named again at its step', () => {
    const steps = core.slice(core.indexOf('- **Turn mode:'));
    // origins.md is for a doubt about a rule, not for a step.
    for (const f of side.filter((n) => n !== 'origins.md')) expect(steps, f).toContain(`\`${f}\``);
  });

  it.each([
    'No envelope, or `who_is_asking` fails: `manual`.',
    '**Blocked is not silent:**',
    "**A parked draft is the thread's lock, in both modes**",
    'keep their own explicit human checkpoint whatever the mode',
    '**EVERY raw `gog` or `canopy email` call goes through `bin/ace-env` — no exceptions**',
    '**Do NOT "fix" this with `launchctl setenv`**',
    'skip the bootstrap', // a turn that already has its secrets must not go looking for a .env
    'never `source` the file',
    'DENIED', // a cloud runner refuses a background doctor
    '**Read the `TURN-BLOCKING` list, not just the aggregate verdict**',
    'treat an auth error there as TURN-BLOCKING no matter what the doctor printed',
    'do NOT proceed to the inbox pull',
    'never type a client name',
    'never tier or noise-classify a sender off this output',
    'never upgrade `unlisted` from the envelope',
    'never demote an `act` tier by eye',
    "**An act-tier sender's request IS the authorization for changes to the work they commissioned.**",
    '**Split a batch by blast radius before parking any of it.**',
    'Do NOT dispatch it (or `canopy:agent-turn-review`)',
    'fix it in the turn, wherever it lives',
    '`skill-self-check: none` is a valid outcome, an ABSENT line is not',
    '**The todo is optional; the check never is**',
    'Never add `--no-reply` to get past a thread you were blocked on',
    '**Nothing goes to a person until you have opened it yourself, as they will open it**',
  ])('what applies before a side file is read stays in the core: %s', (words) => {
    expect(flat).toContain(words);
  });
});
