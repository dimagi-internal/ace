import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT as REPO } from '../helpers/repo';

// ace#3345 (run smallholder-seasonal/20261029-1243): Phase 4 created the
// build/QA opportunity with a start_date four days in the future, and Phase 6
// device deliveries credited nothing. start_date is create-time only —
// connect_update_opportunity has no start_date field — so the rule has to sit
// where the create is authored. This pins it there and in the playbook.
// Same class earlier: ace#2187.

const read = (p: string) => readFileSync(join(REPO, p), 'utf8');

describe('the build/QA opportunity never starts in the future (ace#3345)', () => {
  it('the update atom really has no start_date field (the premise)', () => {
    const schemas = read('docs/atom-schemas.md');
    const section = schemas.split('### `connect_update_opportunity`')[1].split('\n### ')[0];
    expect(section).toContain('| `end_date` |');
    expect(section).not.toContain('| `start_date` |');
  });

  it('connect-opp-setup computes start_date with qaOppStartDate and says why', () => {
    const skill = read('skills/connect-opp-setup/SKILL.md');
    expect(skill).toContain('lib/qa-opp-start-date.ts');
    expect(skill).toContain('`start_date`\n     is create-time only');
    expect(skill).toContain('ace#3345');
  });

  it('the playbook lists start_date as create-time only under § Changing a live opportunity', () => {
    const pb = read('playbook/integrations/connect-api.md');
    const section = pb.split('## Changing a live opportunity')[1].split('\n## ')[0];
    expect(section).toMatch(/\| \*\*`start_date`\*\* \| \*\*No atom: create-time only\.\*\*/);
    expect(section).toContain('lib/qa-opp-start-date.ts');
  });
});
