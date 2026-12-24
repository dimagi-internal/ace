/**
 * Contract pin for dimagi-internal/ace#3299 and ace#3313 (fix-and-unwind).
 *
 * Until those were fixed, the session-based `commcare_*` atoms could not sign
 * in to EU HQ (`server: "eu"`): release, make_build, form source/patch,
 * copy_app and multimedia upload all failed, and two demo skills told the
 * reader to hand-write a signed-in Playwright script against the same HQ
 * endpoints. The MCP now signs in to EU HQ with ACE_HQ_EU_USERNAME /
 * ACE_HQ_EU_PASSWORD (`mcp/connect/hq-backends.ts`; behaviour pinned in
 * `test/mcp/connect/unit/hq-cluster-web-session.test.ts`). This pins the
 * unwind: neither skill still sends a reader to the workaround, and each
 * says to pass `server: "eu"` to the same atoms.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const read = (p: string) => readFileSync(fileURLToPath(new URL(`../../${p}`, import.meta.url)), 'utf8');

describe('EU session-based commcare_* atoms: the Playwright workaround is unwound (ace#3299, ace#3313)', () => {
  for (const p of ['skills/demo-app-critique/SKILL.md', 'skills/demo-app-makeover/SKILL.md']) {
    it(`${p} routes EU through the atoms, not a hand-written script`, () => {
      const s = read(p);
      expect(s).not.toMatch(/can't sign in yet \(ace#3299\)/);
      expect(s).not.toMatch(/Use a signed-in Playwright script/);
      expect(s).toContain('server: "eu"');
      expect(s).toContain('ACE_HQ_EU_USERNAME');
      expect(s).toContain('ACE_HQ_EU_PASSWORD');
    });
  }
});
