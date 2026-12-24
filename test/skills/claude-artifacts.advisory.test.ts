import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO_ROOT as root } from '../helpers/repo';

// Observed on run somalia-chc/20261220-0414: its deck answered `not found` to a session on another login.
const read = (p: string) => readFileSync(join(root, p), 'utf8');
const rule = read('skills/_claude-artifacts.md');

describe('Claude artifacts belong to one of several logins', () => {
  it('reads "not found" as another login, never as lost', () => {
    expect(rule).toMatch(/`not found`[^.]*means "probably another login",\s+not "deleted"/);
    expect(rule).toMatch(/never quietly start a new deck/);
  });

  it('asks the owner to share it with this login as Editor', () => {
    expect(rule).toMatch(/\*\*Editor\*\*/);
    expect(rule).toMatch(/a person must do it/);
  });
});
