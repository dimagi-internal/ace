import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO_ROOT as root } from '../helpers/repo';

// Observed on run somalia-chc/20261220-0414: its deck answered `not found` to a session on another login.
const read = (p: string) => readFileSync(join(root, p), 'utf8');
const rule = read('skills/_claude-artifacts.md');

describe('Claude artifacts belong to one of several logins', () => {
  it('keeps the source in Drive and never prints a credential', () => {
    expect(rule).toMatch(/Save the source outside Claude/);
    expect(rule).toMatch(/Never print the environment or a token/);
  });
});
