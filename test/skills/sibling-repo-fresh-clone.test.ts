import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO_ROOT as root } from '../helpers/repo';

// Dispatched checks of a labs change searched the whole disk for the code: two hit the two-minute
// limit and one answered from a copy weeks behind what was live.
const rule = readFileSync(join(root, 'CLAUDE.md'), 'utf8')
  .split('\n')
  .find((line) => line.startsWith("- **To read labs' own code"));

describe("reading a sibling repo's code", () => {
  it('gives the one command that gets current code', () => {
    expect(rule).toMatch(/gh repo clone dimagi-internal\/connect-labs .*--depth/);
  });
  it('rules out a disk search and asks for the commit read', () => {
    expect(rule).toMatch(/never search the disk/);
    expect(rule).toMatch(/name the commit/);
  });
});
