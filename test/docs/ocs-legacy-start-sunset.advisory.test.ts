/**
 * ace#3524 — OCS sunsets its legacy web chat (dimagi/open-chat-studio#4777).
 *
 * Verified from OCS source at commit 3cc3fa27: `LEGACY_WEB_CHAT_SUNSET_AT =
 * 2026-12-07 UTC` (apps/experiments/const.py:12), and with a team's
 * `flag_sunset_legacy_web_chat_enforce` on after that date the
 * `/a/<team>/chatbots/<uuid>/start/` page answers 410 Gone
 * (apps/experiments/sunsets.py:85-95, apps/utils/sunset.py:50-73).
 *
 * The skills that tell a producer which chat URL to print used to describe
 * `public_url` as the `/start/` shape, and `llo-onboarding` told the sender to
 * derive a URL from `public_id` + `embed_key`. These pins keep the prose on the
 * supported shape: the `/c/<token>/` public link, read from
 * `products.ocs_chatbot.public_url`, never built.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT as ROOT } from '../helpers/repo';

const read = (rel: string) => readFileSync(join(ROOT, rel), 'utf8');

const WORKER_FACING = [
  'skills/training-faq/SKILL.md',
  'skills/training-flw-guide/SKILL.md',
  'skills/training-quick-reference/SKILL.md',
];

describe('worker-facing training skills name the /c/<token>/ public link (ace#3524)', () => {
  for (const rel of WORKER_FACING) {
    it(`${rel} reads public_url as /c/<token>/ and refuses /start/`, () => {
      const src = read(rel);
      // The old line described public_url AS the /start/ shape.
      expect(src).not.toMatch(/ocs_chatbot\.public_url`, `\/a\/<team>\/chatbots\/<public_id>\/start\/`/);
      expect(src).not.toMatch(/public start URL/);
      expect(src).toMatch(/openchatstudio\.com\/c\/<token>\//);
      expect(src).toMatch(/ocs_chatbot\.public_url/);
      expect(src).toMatch(/never built/);
      expect(src).toMatch(/#4777/);
    });
  }

  it('the shared training contract forbids printing a /start/ URL', () => {
    const src = read('skills/_training-template.md');
    expect(src).toMatch(/Never print a `\/start\/` URL in a worker-facing artifact/);
    expect(src).toMatch(/2026-12-07/);
    expect(src).toMatch(/legacy-ocs-start-url/);
  });
});

describe('llo-onboarding sends the recorded public link, not a derived URL (ace#3524)', () => {
  const src = read('skills/llo-onboarding/SKILL.md');
  it('names products.ocs_chatbot.public_url and drops the public_id + embed_key derivation', () => {
    expect(src).not.toMatch(/embed link \/ URL derived from `public_id` \+ `embed_key`/);
    expect(src).toMatch(/ocs_chatbot\.public_url/);
    expect(src).toMatch(/Never a URL derived from `public_id` \+ `embed_key`/);
    expect(src).toMatch(/ocs_ensure_public_link/);
  });
});

describe('the OCS playbook records the sunset (ace#3524)', () => {
  const src = read('playbook/integrations/ocs-integration.md');
  it('has the sunset note with the date, the OCS citations and the publish-first rule', () => {
    const start = src.indexOf('## Legacy web chat sunset (OCS #4777)');
    expect(start).toBeGreaterThan(-1);
    const section = src.slice(start, src.indexOf('\n## ', start + 5));
    expect(section).toMatch(/2026-12-07/);
    expect(section).toMatch(/apps\/experiments\/const\.py:12/);
    expect(section).toMatch(/apps\/experiments\/sunsets\.py:85-95/);
    expect(section).toMatch(/apps\/utils\/sunset\.py:50-73/);
    expect(section).toMatch(/410 Gone/);
    expect(section).toMatch(/latest PUBLISHED version/);
    expect(section).toMatch(/published .* before its link is shared/);
  });
});

describe('ocs-widget-handoff-eval states the date-keyed rule the code applies (ace#3524)', () => {
  it('names WARN before and BLOCKER on/after 2026-12-07', () => {
    const src = read('skills/ocs-widget-handoff-eval/SKILL.md');
    expect(src).toMatch(/before 2026-12-07 UTC it is a `\[WARN\]` and ≤6; on\/after that date it is a `\[BLOCKER\]` and ≤3/);
  });
});
