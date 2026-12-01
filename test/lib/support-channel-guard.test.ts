/**
 * dimagi-internal/ace#1303 — every Phase 6 worker-facing artifact named
 * `https://www.openchatstudio.com` + a 36-character chatbot UUID as the CBF's
 * support channel. Those two strings are **embed credentials**, not a
 * destination: the same run's `ocs-setup_widget-handoff.md` records
 * `/chatbots/embed/<public_id>/` live-probing **404**, because OCS serves the
 * bot only as an embedded corner widget with no standalone chat page. Connect
 * has no per-opportunity widget field either (CCC-301), so there is nothing to
 * embed it into.
 *
 * Two independent `-eval` skills flagged it on two artifacts in the same run
 * without coordination — `training-quick-reference-eval` (support line 5/10,
 * "cannot be transcribed mid-visit, and there is no human fallback") and
 * `training-faq-eval` ("the single most important finding… a Phase-6-wide
 * pattern"). `training-flw-guide` reasoned correctly and declined to invent a
 * `/chat/<id>` link, routing to the coordinator instead — three producers, three
 * different answers to the same question, which is what makes this a contract
 * gap rather than three bad lines.
 *
 * Pure string logic over produced markdown, so it is unit-testable rather than
 * device-truth, and it would have caught all three artifacts before the evals.
 */
import { describe, it, expect } from 'vitest';

import {
  checkWorkerFacingSupportChannel,
  formatSupportChannelReport,
} from '../../lib/support-channel-guard.js';

const UUID = '08a81855-7c70-4cac-b349-931f4759736d';

/**
 * The URL that actually shipped on `spark-facilitator/20260828-0703` — a real
 * per-opp OCS chat URL, complete with team slug, chatbot UUID and `/start/`
 * path. Kept verbatim (not templated from UUID) because ace#1850 is precisely a
 * bug about the SHAPE of a real URL: every one of them carries a path, and the
 * old host regex could only match a host with nothing after it.
 */
const REAL_PER_OPP_URL =
  'https://www.openchatstudio.com/a/connect-ace/chatbots/075abf86-b9bb-476f-8b9e-eed1d1f24785/start/';

describe('checkWorkerFacingSupportChannel (#1303)', () => {
  it('flags a bare openchatstudio host with no resolving path', () => {
    const md = `## Getting help\n\nAsk the assistant at https://www.openchatstudio.com (chatbot id ${UUID}).\n`;
    const report = checkWorkerFacingSupportChannel(md);
    expect(report.ok).toBe(false);
    expect(report.findings.map((f) => f.kind)).toContain('unresolvable-ocs-host');
  });

  it('flags a bare chatbot UUID a worker is told to transcribe', () => {
    const md = `Support: open the chat widget and enter ${UUID}.\n`;
    const report = checkWorkerFacingSupportChannel(md);
    expect(report.findings.map((f) => f.kind)).toContain('bare-uuid');
  });

  it('flags the known-404 embed path even though it looks like a URL', () => {
    const md = `Get help at https://www.openchatstudio.com/chatbots/embed/${UUID}/\n`;
    const report = checkWorkerFacingSupportChannel(md);
    expect(report.ok).toBe(false);
    expect(report.findings.map((f) => f.kind)).toContain('known-404-embed-path');
  });

  /**
   * This case used to be the PASSING example, titled "passes a human channel
   * plus the in-app GRM route" — the fixture enshrined the very claim ace#2106
   * proved false, so the suite would have defended the defect against a fix.
   * It is now the positive control for `unverified-in-app-control`.
   */
  it('flags an in-app grievance route — ACE-built apps have no such menu (ace#2106)', () => {
    const md = [
      '## Getting help',
      '',
      '1. Ask your LLO coordinator (Partner Trainer) — contact details on your onboarding sheet.',
      '2. Use the **Report a problem** menu in the app to raise a grievance (GRM).',
      '',
    ].join('\n');
    const report = checkWorkerFacingSupportChannel(md);
    expect(report.ok).toBe(false);
    expect(report.findings.map((f) => f.kind)).toEqual(['unverified-in-app-control']);
    expect(report.findings[0].line).toBe(4);
  });

  it('passes a human channel given as a coordinator fill-in — the contract now', () => {
    const md = [
      '## Getting help',
      '',
      'Your coordinator: ______________   Phone: ______________',
      'Call them if you cannot finish a visit or something feels unsafe.',
      '',
    ].join('\n');
    const report = checkWorkerFacingSupportChannel(md);
    expect(report.findings).toEqual([]);
    expect(report.ok).toBe(true);
  });

  /**
   * The corrected `training-flw-guide.md` of `bednet-check-2-visit/20260902-1555`,
   * verbatim. Telling the worker the control is absent is the REMEDY — a rule
   * that fires on its own remedy is the always-fires-blocker class (ace#1026)
   * and would train producers to ignore every finding this guard emits.
   */
  it('does NOT flag prose saying the app has no complaint menu', () => {
    const md =
      'Your coordinator is the help line. There is no help button and no complaint menu ' +
      'inside these apps — they hold the training and the two visit forms, nothing else.\n';
    const report = checkWorkerFacingSupportChannel(md);
    expect(report.ok).toBe(true);
  });

  it('does NOT flag a formal-report route that goes through a human', () => {
    const md =
      'To raise something formally — a complaint, a safety concern, or anything you want on ' +
      'the record — tell your coordinator you want it logged as a formal report.\n';
    const report = checkWorkerFacingSupportChannel(md);
    expect(report.ok).toBe(true);
  });

  it('does not flag an unrelated UUID-shaped id in a non-support context', () => {
    // Precision matters: over-flagging a doc that merely records an opp id
    // would make this the always-fires blocker class (#1026). Only a UUID
    // presented to the READER as something to use trips it.
    const md = `_Generated for opportunity ${UUID} — internal reference only._\n`;
    const report = checkWorkerFacingSupportChannel(md);
    expect(report.ok).toBe(true);
  });

  it('names the artifact line so the fix is one edit away', () => {
    const md = `Line one\nAsk at https://www.openchatstudio.com with id ${UUID}\nLine three\n`;
    const report = checkWorkerFacingSupportChannel(md);
    expect(report.findings[0].line).toBe(2);
    expect(formatSupportChannelReport(report)).toMatch(/line 2/);
  });
});

/**
 * dimagi-internal/ace#1850 — the guard returned `ok: true` on the exact
 * artifact it exists to block, and did so on the SAME opportunity that created
 * the rule (`spark-facilitator`, run 20260828-0703 vs the precedent run
 * 20260813-2126). Two independent defects, both in `checkWorkerFacingSupportChannel`:
 *
 *   1. `BARE_HOST_RE`'s `(?![\w/])` lookahead required nothing to follow the
 *      host, so the rule could never fire on a real per-opp URL (all of which
 *      have a path). Coverage was inverted — the harmless bare host was caught,
 *      the credential-bearing URL was not.
 *   2. Both the host and UUID rules were gated on `ADDRESSED_TO_READER` matching
 *      the SAME line. A URL on its own line under a `## Support` heading has no
 *      addressing word on its line, so nothing fired.
 *
 * A guard that returns `ok: true` is worse than no guard: it converts "I should
 * check this by hand" into "the checker cleared it." The producing agent ran the
 * guard, got a pass, shipped the URL, and flagged it for a human anyway on prose
 * grounds — the guard actively argued against the correct answer.
 *
 * Case A is THE regression test: it is the case that shipped.
 */
describe('worker-facing OCS host is unconditional and path-agnostic (#1850)', () => {
  // A and B originally asserted that REAL_PER_OPP_URL (a `/start/` URL) is
  // flagged. ace#3002 showed that URL resolves to a live chat page, so it is
  // now allowed (see the ace#3002 block below). The ace#1850 regression (the
  // host rule must fire on a PATH-bearing URL on its own line) is kept on a
  // per-opp URL that is NOT the public start route.
  const NON_START_PER_OPP_URL =
    'https://www.openchatstudio.com/a/connect-ace/chatbots/075abf86-b9bb-476f-8b9e-eed1d1f24785/';

  it('A. flags a path-bearing non-start OCS URL on its own line under a heading', () => {
    const md = `## Support\n\n${NON_START_PER_OPP_URL}\n`;
    const report = checkWorkerFacingSupportChannel(md);
    expect(report.ok).toBe(false);
    expect(report.findings.map((f) => f.kind)).toContain('unresolvable-ocs-host');
    expect(report.findings[0].line).toBe(3);
  });

  it('B. attributes a non-start OCS URL on a reader-addressed line to the host rule', () => {
    const md = `Ask the support bot: ${NON_START_PER_OPP_URL}\n`;
    const report = checkWorkerFacingSupportChannel(md);
    expect(report.ok).toBe(false);
    expect(report.findings.map((f) => f.kind)).toEqual(['unresolvable-ocs-host']);
  });

  it('C. still flags a bare host on a reader-addressed line (no regression)', () => {
    const md = 'Ask the support bot at https://www.openchatstudio.com\n';
    const report = checkWorkerFacingSupportChannel(md);
    expect(report.ok).toBe(false);
    expect(report.findings.map((f) => f.kind)).toEqual(['unresolvable-ocs-host']);
  });

  it('D. still attributes the embed path to known-404-embed-path (no regression)', () => {
    // The embed rule runs first and returns, so widening the host rule does not
    // steal this finding's more specific kind.
    const md =
      'Ask here: https://www.openchatstudio.com/chatbots/embed/075abf86-b9bb-476f-8b9e-eed1d1f24785\n';
    const report = checkWorkerFacingSupportChannel(md);
    expect(report.ok).toBe(false);
    expect(report.findings.map((f) => f.kind)).toEqual(['known-404-embed-path']);
  });

  it('does not become the always-fires blocker: a bare provenance UUID still passes', () => {
    // The precision half of the fix (ace#1026). `ADDRESSED_TO_READER` is RETAINED
    // for `bare-uuid`, so a UUID recorded as provenance — no addressing word, no
    // openchatstudio host — is still clean. Widening the host rule must not leak
    // into the UUID rule.
    const md = `_Run provenance: opportunity ${UUID}, generated 2026-08-28._\n`;
    const report = checkWorkerFacingSupportChannel(md);
    expect(report.findings).toEqual([]);
    expect(report.ok).toBe(true);
  });
});

/**
 * dimagi-internal/ace#3002 let the public, team-scoped `/start/` URL pass: a
 * live probe on 2026-10-15 reached a chat page through it. ace#3524 reverses
 * that. OCS #4777 sets `LEGACY_WEB_CHAT_SUNSET_AT = 2026-12-07 UTC`
 * (apps/experiments/const.py:12, OCS commit 3cc3fa27) and, with a team's
 * enforcement flag on, `start_session_public` answers 410 Gone
 * (apps/experiments/sunsets.py:85-95). A worker-facing doc is printed and used
 * for months, so the guard REFUSES a `/start/` URL outright — not date-keyed —
 * with its own kind and the specific remedy. Negative controls below keep every
 * other rule firing on the same lines.
 */
describe('legacy /start/ URL is refused in a worker-facing doc (ace#3524, OCS #4777)', () => {
  const START_URL =
    'https://www.openchatstudio.com/a/connect-ace/chatbots/2b97652f-71cd-4da3-a745-15c5df7a3916/start/';

  it('refuses the start URL on a reader-addressed line, as legacy-ocs-start-url', () => {
    const report = checkWorkerFacingSupportChannel(`Ask the support assistant: ${START_URL}\n`);
    expect(report.ok).toBe(false);
    expect(report.findings.map((f) => f.kind)).toEqual(['legacy-ocs-start-url']);
  });

  it('refuses it alone under a heading, and the real shipped one', () => {
    expect(checkWorkerFacingSupportChannel(`## Support\n\n${START_URL}\n`).findings.map((f) => f.kind)).toEqual(['legacy-ocs-start-url']);
    expect(checkWorkerFacingSupportChannel(`## Support\n\n${REAL_PER_OPP_URL}\n`).findings.map((f) => f.kind)).toEqual(['legacy-ocs-start-url']);
  });

  it('refuses it as a schemeless markdown link, and the experiments/e/ shape', () => {
    const md =
      'Use the [support chat](openchatstudio.com/a/connect-ace/chatbots/2b97652f-71cd-4da3-a745-15c5df7a3916/start/).\n';
    expect(checkWorkerFacingSupportChannel(md).findings.map((f) => f.kind)).toEqual(['legacy-ocs-start-url']);
    const exp = 'Ask: https://www.openchatstudio.com/a/connect-ace/experiments/e/2b97652f-71cd-4da3-a745-15c5df7a3916/start/\n';
    expect(checkWorkerFacingSupportChannel(exp).findings.map((f) => f.kind)).toEqual(['legacy-ocs-start-url']);
  });

  it('still attributes the embed path and a team-less start path to their own rules', () => {
    const embed = checkWorkerFacingSupportChannel(
      'Ask here: https://www.openchatstudio.com/chatbots/embed/2b97652f-71cd-4da3-a745-15c5df7a3916/\n',
    );
    expect(embed.findings.map((f) => f.kind)).toEqual(['known-404-embed-path']);
    const noTeam = checkWorkerFacingSupportChannel(
      'Ask here: https://www.openchatstudio.com/chatbots/2b97652f-71cd-4da3-a745-15c5df7a3916/start/\n',
    );
    expect(noTeam.findings.map((f) => f.kind)).toEqual(['unresolvable-ocs-host']);
  });

  it('the report names the sunset and the remedy', () => {
    const text = formatSupportChannelReport(checkWorkerFacingSupportChannel(`Chat: ${START_URL}\n`));
    expect(text).not.toMatch(/no standalone chat page/);
    expect(text).toMatch(/2026-12-07/);
    expect(text).toMatch(/#4777/);
    expect(text).toMatch(/ocs_ensure_public_link/);
    expect(text).not.toMatch(/still tolerated/);
  });
});

/**
 * The bot's PUBLIC LINK — OCS's supported anonymous page, which new runs record
 * as `public_url` (dimagi/open-chat-studio#4792; the `/start/` page is sunset
 * by #4777, ace#3524). The URL below is the live one ACE created on connect-ace bot
 * 14296 on 2026-10-16 and fetched anonymously (200, kiosk widget).
 */
describe('public link URL is a reachable channel (OCS #4792)', () => {
  const LINK = 'https://www.openchatstudio.com/c/LMWhMNSsxfzJJEoxXJwce8R3ixYZW-Q6/';

  it('passes the public link on a reader-addressed line and schemeless in markdown', () => {
    expect(checkWorkerFacingSupportChannel(`Ask the support assistant: ${LINK}\n`).findings).toEqual([]);
    expect(
      checkWorkerFacingSupportChannel('Use the [support chat](openchatstudio.com/c/LMWhMNSsxfzJJEoxXJwce8R3ixYZW-Q6/).\n').ok,
    ).toBe(true);
  });

  it('still flags a bare host beside it, and a stub /c/ path', () => {
    expect(
      checkWorkerFacingSupportChannel(`Chat: ${LINK} or visit https://www.openchatstudio.com\n`).findings.map((f) => f.kind),
    ).toEqual(['unresolvable-ocs-host']);
    expect(checkWorkerFacingSupportChannel('Ask here: https://www.openchatstudio.com/c/abc/\n').ok).toBe(false);
  });

  it('the report names the public link as the link to give a worker', () => {
    const text = formatSupportChannelReport(checkWorkerFacingSupportChannel('Ask at https://www.openchatstudio.com\n'));
    expect(text).toMatch(/openchatstudio\.com\/c\/<token>\//);
  });
});
