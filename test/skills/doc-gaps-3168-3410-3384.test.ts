/**
 * Pins three skill/atom-doc contracts that each closed a gap an executor had to guess at:
 *
 * - ace#3168: app-release-qa Step 4.5 branches on EVERY CommCareCliInputError reason that
 *   `lib/commcare-cli-validate.ts` declares (java_not_found was missing; the Linux runner hit it).
 * - ace#3410: a Connect verification rule can never be removed; the atom description and the
 *   change-a-live-program skills must say so rather than imply a delete path.
 * - ace#3384: app-deploy creates the app's organization levels before `upload_app_to_hq`,
 *   which refuses with `hq_organization_mismatch` when they are missing.
 *
 * Observed: bednet-check-2-visit/20261018-0554 (#3168, java_not_found on every call),
 * kaduna-graduation/20261105-1840 (#3384, Mentor Deliver upload refused), opportunity 2384 (#3410).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT as REPO } from '../helpers/repo';

const read = (p: string) => readFileSync(join(REPO, p), 'utf8');

describe('ace#3168 — app-release-qa covers every commcare-cli input_error', () => {
  const lib = read('lib/commcare-cli-validate.ts');
  const skill = read('skills/app-release-qa/SKILL.md');
  // Reasons that mean "the validator cannot run here" (as opposed to a bad CCZ / usage).
  const unavailable = ['jar_not_found', 'java_not_found'];

  it('the lib still declares both reasons', () => {
    for (const r of unavailable) expect(lib).toContain(`'${r}'`);
  });

  it('the documented input_error union names both', () => {
    const union = skill.match(/input_error\?: ([^,\n]+(?:\| [^,\n]+)*),/);
    expect(union).not.toBeNull();
    for (const r of unavailable) expect(union![1]).toContain(`'${r}'`);
  });

  it('each reason has a Step 4.5 branch to cli-validator-unavailable', () => {
    for (const r of unavailable) {
      expect(skill).toMatch(new RegExp(`\\*\\*\`input_error: '${r}'\`\\*\\*[^\\n]*cli-validator-unavailable`));
    }
  });

  it('java_not_found carries the Java 17+ remediation', () => {
    expect(skill).toMatch(/java_not_found[^\n]*\n?[^\n]*Java 17\+/);
  });
});

describe('ace#3410 — a verification rule cannot be removed, and the docs say so', () => {
  const anchor = 'A `form_field_rules` row cannot be deleted';

  it('the playbook section the docs point at exists', () => {
    expect(read('playbook/integrations/connect-api.md')).toContain(`### ${anchor}`);
  });

  it('the setter atom description and the generated schema doc state it', () => {
    for (const p of ['mcp/connect-server.ts', 'docs/atom-schemas.md']) {
      const src = read(p);
      expect(src).toContain('A rule can NEVER be removed');
      expect(src).toContain(anchor);
    }
  });

  it('connect-opp-modify and the live-program change table answer "cannot be removed"', () => {
    for (const p of ['skills/connect-opp-modify/SKILL.md', 'skills/partner-on-connect-program/SKILL.md']) {
      const src = read(p).replace(/\s+/g, ' ');
      expect(src).toContain('cannot be removed');
      expect(src).toMatch(/never ask a partner to delete it/);
      expect(src).toContain(anchor);
    }
  });
});

describe('ace#3384 — app-deploy creates organization levels before upload', () => {
  const skill = read('skills/app-deploy/SKILL.md');
  const step = skill.slice(skill.indexOf('2.95.'), skill.indexOf('3. **Upload Learn app.**'));

  it('the pre-upload step exists and precedes the Learn upload', () => {
    expect(skill.indexOf('2.95.')).toBeGreaterThan(0);
    expect(skill.indexOf('2.95.')).toBeLessThan(skill.indexOf('3. **Upload Learn app.**'));
    expect(step).toContain('hq_organization_mismatch');
  });

  it('reads, dry-runs, writes and verifies with the real atoms', () => {
    const list = step.indexOf('commcare_list_location_types');
    const set = step.indexOf('commcare_set_location_types');
    expect(list).toBeGreaterThan(0);
    expect(set).toBeGreaterThan(list);
    expect(step).toContain('dry_run: true');
    expect(step).toContain('preserved');
    expect(step).toContain('problems: []');
    expect(step).toContain('skills/app-case-sharing');
  });

  it('the atoms it names are registered', () => {
    const schemas = read('docs/atom-schemas.md');
    for (const a of ['commcare_list_location_types', 'commcare_set_location_types', 'commcare_list_locations']) {
      expect(schemas).toContain(`### \`${a}\``);
    }
  });
});
