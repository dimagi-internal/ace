/**
 * Ratchet: every ACE Nova build is born in its opp's OWN Nova Project (ace#3126).
 *
 * Every build used to land in the key's shared `Personal` Project, so the
 * architect read every earlier build's lookup tables (56 on 2026-10-17 in the
 * ace#3078 arm-A build, 181 on 2026-12-01). Nothing failed: the app just
 * shipped from a polluted catalog. These pins keep the Project wired end to
 * end — resolved before the build, carried in the brief, used by scripted
 * builds and media uploads — and keep `create_project` (permanent; Nova
 * disables Project deletion) behind Phase 3 alone.
 */
import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel: string) => readFileSync(path.join(ROOT, rel), 'utf8');

const CONTRACT = 'skills/_nova-project.md';

describe('one Nova Project per opp (ace#3126)', () => {
  it('the contract carries the verbatim REQUIRED brief paragraph with begin_work new_app.project_id', () => {
    const c = read(CONTRACT);
    expect(c).toMatch(/> REQUIRED: Build this app in the Nova Project/);
    expect(c).toMatch(/new_app: \{name, project_id/);
    expect(c).toMatch(/opp\.yaml` `nova\.project_id`/);
  });

  it('Phase 3 resolves the Project before Step 1 and records it before building', () => {
    const a = read('agents/commcare-setup.md');
    const step = a.indexOf("### Step 0.96: Resolve the opp's Nova Project");
    const step1 = a.indexOf('### Step 1: PDD to Apps');
    expect(step).toBeGreaterThan(0);
    expect(step).toBeLessThan(step1);
    const body = a.slice(step, step1);
    expect(body).toContain('scripts/nova-project.ts');
    expect(body).toContain('--create');
    expect(body).toMatch(/needs_record: true/);
    expect(body).toMatch(/HALT/);
  });

  it('the JSON-RPC fallback build gives the new app its Project at birth', () => {
    expect(read('agents/commcare-setup.md')).toMatch(/NovaWork\.begin\(\{ newApp: \{ name, projectId \} \}\)/);
  });

  for (const skill of ['skills/pdd-to-learn-app/SKILL.md', 'skills/pdd-to-deliver-app/SKILL.md']) {
    it(`${skill} Step 3 brief inserts the Project paragraph`, () => {
      const s = read(skill);
      const step3 = s.indexOf('**Compose a Nova brief**');
      const step4 = s.indexOf('**Invoke `/nova:autobuild', step3);
      expect(step3).toBeGreaterThan(0);
      const brief = s.slice(step3, step4 > 0 ? step4 : undefined);
      expect(brief).toContain('_nova-project.md');
      expect(brief).toMatch(/REQUIRED — the opp's Nova Project/);
    });
  }

  it('media uploads go into the app\'s Project (media is Project-scoped)', () => {
    const s = read('skills/app-media-coverage/SKILL.md');
    expect(s).toMatch(/run-nova-media-upload\.ts" <prepared-file> --filename <name> --project-id/);
  });

  it('only Phase 3 may create a Project: no other agent/skill/command passes --create or calls create_project', () => {
    const out = execFileSync('git', ['ls-files', '-z', 'skills', 'agents', 'commands'], { cwd: ROOT, encoding: 'utf8' });
    const offenders: string[] = [];
    for (const f of out.split('\0').filter((x) => x.endsWith('.md'))) {
      if (f === 'agents/commcare-setup.md' || f === CONTRACT) continue;
      const t = read(f);
      if (/nova-project\.ts[^\n`]*--create/.test(t) || /create_project\s*\(/.test(t)) offenders.push(f);
    }
    expect(offenders).toEqual([]);
  });
});
