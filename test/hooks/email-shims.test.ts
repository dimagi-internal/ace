/**
 * bin/ace-email + bin/ace-mark-read shim preventer suite.
 *
 * Both are thin shims over the shared canopy email engine (jjackson/canopy#266/#281,
 * ace#826): identity pinned to THIS repo via --repo, all behavior (HTML wrapper,
 * reply-all, keychain-free mark-read, timeouts) engine-side so fixes propagate
 * fleet-wide. These tests run the real shims against a fake `canopy` on PATH and pin
 * the exec shape, so a refactor back toward a local implementation (or an argument
 * drift) fails loudly offline. The missing-CLI path must exit with a remediation, not
 * a bare traceback.
 */
import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

// Link-verification receipts (ace#3426) live under ~/.ace by default; point them at a temp
// dir so these tests never read or write the operator's real receipts.
const RECEIPT_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ace-link-receipts-'));
process.env.ACE_LINK_RECEIPT_DIR = RECEIPT_DIR;

const GATED = /^https?:\/\/(labs\.connect\.dimagi\.com|connect\.dimagi\.com|www\.commcarehq\.org)\b/i;

/**
 * Stand in for `bin/ace-verify-links` having opened this body's links.
 *
 * Every "this body passes" test below has to call it, which is the point: after ace#3426 a
 * body carrying a link to one of our own surfaces cannot be sent until someone opened the
 * link. The tests document the workflow rather than working around it.
 */
function recordLinkVerification(body: string, recipients: string[] = ['x@y.z']) {
  const fingerprint = createHash('sha256').update(body, 'utf8').digest('hex');
  const urls = [...body.matchAll(/https?:\/\/[^\s<>"')\]]+/g)]
    .map((m) => m[0].replace(/[.,;:!?]+$/, ''))
    .filter((u) => GATED.test(u));
  fs.writeFileSync(
    path.join(RECEIPT_DIR, `${fingerprint}.json`),
    JSON.stringify({
      fingerprint,
      recipients: recipients.map((r) => r.toLowerCase()),
      results: urls.map((url) => ({ url, ok: true, status: 200, why: 'test fixture' })),
      all_ok: true,
    }),
  );
  return body;
}

function withFakeCanopy() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fake-canopy-'));
  const log = path.join(dir, 'calls.log');
  const bin = path.join(dir, 'canopy');
  fs.writeFileSync(bin, `#!/bin/bash\necho "$@" >> "${log}"\nexit 0\n`, { mode: 0o755 });
  return { dir, log };
}

/** `canopy email read` output shapes (messages oldest → newest, as the engine returns them). */
const thread = (...froms: string[]) => ({
  thread_id: 'x',
  messages: froms.map((from, i) => ({ message_id: `m${i}`, from, is_automated: false })),
});
const ACE_LAST = thread('Fiorenzo Conte <fconte@dimagi.com>', 'ACE <ace@dimagi-ai.com>');
const ALIAS_LAST = thread('Fiorenzo Conte <fconte@dimagi.com>', 'ACE <ace@dimagi.ai>');
const INBOUND_LAST = thread(
  'ACE <ace@dimagi-ai.com>',
  'Fiorenzo Conte <fconte@dimagi.com>',
  'Fiorenzo Conte <fconte@dimagi.com>',
);

/** A fake `canopy` that logs every call and answers `email read <id>` from `threads`. */
function withFakeCanopyThreads(threads: Record<string, unknown>) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fake-canopy-'));
  const log = path.join(dir, 'calls.log');
  for (const [id, data] of Object.entries(threads)) {
    fs.writeFileSync(path.join(dir, `thread-${id}.json`), JSON.stringify(data));
  }
  const bin = path.join(dir, 'canopy');
  fs.writeFileSync(
    bin,
    `#!/bin/bash
echo "$@" >> "${log}"
if [ "$1 $2" = "email read" ]; then
  id="\${@: -1}"
  f="${dir}/thread-$id.json"
  if [ -f "$f" ]; then cat "$f"; exit 0; fi
  echo "Error: read: could not read thread $id" >&2; exit 1
fi
exit 0
`,
    { mode: 0o755 },
  );
  return { dir, log };
}

function runShim(tool: string, args: string[], pathPrefix: string) {
  return spawnSync('python3', [path.join(REPO_ROOT, 'bin', tool), ...args], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${pathPrefix}:${process.env.PATH}` },
  });
}

describe('email shims over the canopy engine', () => {
  it('ace-email execs `canopy email send --repo <this repo>` with args passed through', () => {
    const { dir, log } = withFakeCanopy();
    const r = runShim('ace-email', ['--to', 'x@y.z', '--subject', 's', '--body-file', 'b.txt', '--dry-run'], dir);
    expect(r.status).toBe(0);
    expect(fs.readFileSync(log, 'utf8').trim()).toBe(
      `email send --repo ${REPO_ROOT} --to x@y.z --subject s --body-file b.txt --dry-run`,
    );
  });

  it('ace-email forward execs `canopy email forward --repo <this repo>` with the thread id', () => {
    const { dir, log } = withFakeCanopy();
    const r = runShim('ace-email', ['forward', 't1', '--to', 'x@y.z', '--dry-run'], dir);
    expect(r.status).toBe(0);
    expect(fs.readFileSync(log, 'utf8').trim()).toBe(
      `email forward --repo ${REPO_ROOT} t1 --to x@y.z --dry-run`,
    );
  });

  it('ace-email forward runs the run-page check on --note-file', () => {
    const { dir, log } = withFakeCanopy();
    const note = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ace-email-note-')), 'note.txt');
    fs.writeFileSync(note, 'See https://docs.google.com/document/d/1AbCdEf/edit\n');
    const r = runShim('ace-email', ['forward', 't1', '--to', 'x@y.z', '--note-file', note], dir);
    expect(r.status).toBe(3);
    expect(fs.existsSync(log)).toBe(false);
  });

  it('ace-mark-read execs `canopy email mark-read --repo <this repo>` with thread ids', () => {
    const { dir, log } = withFakeCanopyThreads({ t1: ACE_LAST, t2: ACE_LAST });
    const r = runShim('ace-mark-read', ['t1', 't2'], dir);
    expect(r.status).toBe(0);
    const calls = fs.readFileSync(log, 'utf8').trim().split('\n');
    expect(calls.at(-1)).toBe(`email mark-read --repo ${REPO_ROOT} t1 t2`);
  });

  /**
   * ace#3447. Thread 1a1691a41973d718: a partner wrote twice before a demo; a blocked auto-mode
   * turn escalated to a board card only, sent him nothing, and the thread ended up READ — so the
   * next turn's owed-reply sweep (`canopy email dangling`) classified it HANDLED and nobody
   * answered for 36 h. The read-mark is what made the silence invisible, so the shim now reads
   * the thread first and refuses while the newest message is someone else's, unless the caller
   * states why no reply is owed with `--no-reply "<why>"` (noise, FYI, deliberate dismissal).
   */
  describe('owed-reply guard (ace#3447)', () => {
    const marked = (log: string) =>
      fs.existsSync(log) && fs.readFileSync(log, 'utf8').includes('email mark-read');

    it('refuses when the newest message is inbound — nothing is marked', () => {
      const { dir, log } = withFakeCanopyThreads({ t1: INBOUND_LAST });
      const r = runShim('ace-mark-read', ['t1'], dir);
      expect(r.status).toBe(3);
      expect(r.stderr).toContain('REFUSED');
      expect(r.stderr).toContain('t1');
      expect(r.stderr).toContain('fconte@dimagi.com');
      expect(r.stderr).toContain('--no-reply');
      expect(marked(log)).toBe(false);
    });

    it('one owed thread in a batch refuses the whole batch and names only that thread', () => {
      const { dir, log } = withFakeCanopyThreads({ t1: ACE_LAST, t2: INBOUND_LAST });
      const r = runShim('ace-mark-read', ['t1', 't2'], dir);
      expect(r.status).toBe(3);
      expect(r.stderr).toMatch(/\bt2\b/);
      expect(r.stderr).not.toMatch(/thread t1\b/);
      expect(marked(log)).toBe(false);
    });

    it('treats ACE\'s alias address as ACE (config/agent.json addresses)', () => {
      const { dir, log } = withFakeCanopyThreads({ t1: ALIAS_LAST });
      const r = runShim('ace-mark-read', ['t1'], dir);
      expect(r.status).toBe(0);
      expect(marked(log)).toBe(true);
    });

    it('--no-reply "<why>" marks an inbound-last thread read and is not passed to canopy', () => {
      const { dir, log } = withFakeCanopyThreads({ t1: INBOUND_LAST });
      const r = runShim('ace-mark-read', ['--no-reply', 'noise: connect-devops notification', 't1'], dir);
      expect(r.status).toBe(0);
      const calls = fs.readFileSync(log, 'utf8').trim().split('\n');
      expect(calls).toEqual([`email mark-read --repo ${REPO_ROOT} t1`]);
    });

    it('--no-reply=<why> form works too', () => {
      const { dir, log } = withFakeCanopyThreads({ t1: INBOUND_LAST });
      const r = runShim('ace-mark-read', ['t1', '--no-reply=FYI loop-in, no ask of ACE'], dir);
      expect(r.status).toBe(0);
      expect(fs.readFileSync(log, 'utf8').trim()).toBe(`email mark-read --repo ${REPO_ROOT} t1`);
    });

    it('--no-reply with an empty reason is refused', () => {
      const { dir, log } = withFakeCanopyThreads({ t1: INBOUND_LAST });
      const r = runShim('ace-mark-read', ['--no-reply', '  ', 't1'], dir);
      expect(r.status).toBe(2);
      expect(marked(log)).toBe(false);
    });

    it('the turn and triage close-outs teach --no-reply and the blocked-turn holding reply', () => {
      const read = (p: string) => fs.readFileSync(path.join(REPO_ROOT, p), 'utf8');
      const turn = read('skills/turn/SKILL.md');
      const triage = read('skills/inbox-triage/SKILL.md');
      for (const [name, text] of [['turn', turn], ['inbox-triage', triage]] as const) {
        expect(text, name).toContain('--no-reply "<why>"');
        expect(text, name).toMatch(/holding reply naming the blocker/);
        expect(text, name).toContain('ace#3447');
      }
      // the noise dismissal path must use the flag, or every noise mark-read is refused
      expect(triage).toMatch(/Auto-dismiss it: mark read \(`bin\/ace-mark-read --no-reply/);
    });

    it('fails closed when the thread cannot be read', () => {
      const { dir, log } = withFakeCanopyThreads({});
      const r = runShim('ace-mark-read', ['tmissing'], dir);
      expect(r.status).toBe(3);
      expect(r.stderr).toContain('tmissing');
      expect(marked(log)).toBe(false);
    });
  });

  /**
   * ace-web is the human surface for a run; Drive is ACE's storage (ace#2378).
   * Since 2026-09-02 ACE's replies on thread 19f86579142e6ba5 linked Google
   * Docs and HQ pages and never the run's ace-web page, which existed the whole
   * time. The shim now refuses a Drive-linked body that names no ace-web page,
   * before canopy is ever called — and a dry-run gets the same verdict, so the
   * draft is caught before it reaches the approval step.
   */
  describe('run-page check (ace#2378)', () => {
    const RUN_PAGE =
      'https://labs.connect.dimagi.com/ace/opps/dimagi-team/poverty-graduation/runs/20260908-0510/summary';
    const DOC = 'https://docs.google.com/document/d/1AbCdEf/edit';

    function bodyFile(text: string) {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ace-email-body-'));
      const p = path.join(dir, 'body.txt');
      fs.writeFileSync(p, text);
      return p;
    }
    const called = (log: string) => fs.existsSync(log) && fs.readFileSync(log, 'utf8').trim() !== '';

    it('refuses a body that links Drive/Docs and no ace-web page — canopy is never called', () => {
      const { dir, log } = withFakeCanopy();
      const body = bodyFile(`Hi Sophie,\n\nThe build memo is here: ${DOC}\n\nAlso https://drive.google.com/drive/folders/xyz\n`);
      const r = runShim('ace-email', ['--to', 'x@y.z', '--subject', 's', '--body-file', body], dir);
      expect(r.status).toBe(3);
      expect(r.stderr).toContain('REFUSED');
      expect(r.stderr).toContain('ace_web_summary_url');
      expect(r.stderr).toContain('--no-run-page');
      expect(r.stderr).toContain('ace#2378');
      expect(r.stderr).toContain(DOC);
      expect(r.stderr).not.toContain('Traceback');
      expect(called(log)).toBe(false);
    });

    it('a dry-run gets the same verdict, so the draft is caught before approval', () => {
      const { dir, log } = withFakeCanopy();
      const body = bodyFile(`See ${DOC}\n`);
      const r = runShim('ace-email', ['--to', 'x@y.z', '--subject', 's', '--body-file', body, '--dry-run'], dir);
      expect(r.status).toBe(3);
      expect(r.stderr).toContain('REFUSED (dry-run');
      expect(called(log)).toBe(false);
    });

    it('also reads the --body-file=PATH form', () => {
      const { dir, log } = withFakeCanopy();
      const body = bodyFile(`See ${DOC}\n`);
      const r = runShim('ace-email', ['--to', 'x@y.z', '--subject', 's', `--body-file=${body}`], dir);
      expect(r.status).toBe(3);
      expect(called(log)).toBe(false);
    });

    it('passes a body that leads with the run page and keeps Drive links behind it', () => {
      const { dir, log } = withFakeCanopy();
      const body = bodyFile(recordLinkVerification(`The run: ${RUN_PAGE}\n\nThe memo Doc, to comment on: ${DOC}\n`));
      const r = runShim('ace-email', ['--to', 'x@y.z', '--subject', 's', '--body-file', body], dir);
      expect(r.status).toBe(0);
      expect(fs.readFileSync(log, 'utf8').trim()).toBe(
        `email send --repo ${REPO_ROOT} --to x@y.z --subject s --body-file ${body}`,
      );
    });

    it('passes the authenticated workbench URL form too', () => {
      const { dir } = withFakeCanopy();
      const body = bodyFile(
        recordLinkVerification(
          `https://labs.connect.dimagi.com/ace/w/dimagi-team/opps/poverty-graduation/runs/20260908-0510\n\n${DOC}\n`,
        ),
      );
      const r = runShim('ace-email', ['--to', 'x@y.z', '--subject', 's', '--body-file', body], dir);
      expect(r.status).toBe(0);
    });

    it('passes a body with no links at all', () => {
      const { dir, log } = withFakeCanopy();
      const body = bodyFile('Thanks — noted. Nothing further from ACE on this one.\n');
      const r = runShim('ace-email', ['--to', 'x@y.z', '--subject', 's', '--body-file', body], dir);
      expect(r.status).toBe(0);
      expect(called(log)).toBe(true);
    });

    it('the override passes with a reason, is stripped before canopy, and is echoed', () => {
      const { dir, log } = withFakeCanopy();
      const body = bodyFile(`Proposal draft: ${DOC}\n`);
      const r = runShim(
        'ace-email',
        ['--to', 'x@y.z', '--subject', 's', '--body-file', body, '--no-run-page', 'sales thread, no run yet'],
        dir,
      );
      expect(r.status).toBe(0);
      expect(r.stderr).toContain('run-page check overridden — sales thread, no run yet');
      const sent = fs.readFileSync(log, 'utf8').trim();
      expect(sent).toBe(`email send --repo ${REPO_ROOT} --to x@y.z --subject s --body-file ${body}`);
      expect(sent).not.toContain('no-run-page');
    });

    it('the override refuses an empty reason', () => {
      const { dir, log } = withFakeCanopy();
      const body = bodyFile(`${DOC}\n`);
      for (const flag of [['--no-run-page', ''], ['--no-run-page=  ']]) {
        const r = runShim('ace-email', ['--to', 'x@y.z', '--subject', 's', '--body-file', body, ...flag], dir);
        expect(r.status, flag.join(' ')).toBe(1);
        expect(r.stderr).toContain('needs a reason');
      }
      expect(called(log)).toBe(false);
    });

    it('refuses a stdin body, which it could not check without consuming', () => {
      const { dir, log } = withFakeCanopy();
      const r = runShim('ace-email', ['--to', 'x@y.z', '--subject', 's', '--body-file', '-'], dir);
      expect(r.status).toBe(1);
      expect(r.stderr).toContain('needs a real file');
      expect(called(log)).toBe(false);
    });

    /**
     * Phase 9 is the one run-linked send that legitimately carries the override
     * (ace#2380). `llo-onboarding` emails the awarded LLO the Phase 6 training
     * pack as Drive links, so the rail refuses it (exit 3) — and the run-summary
     * page is a Dimagi-side REVIEW surface, not an onboarding pack for an
     * implementing partner, so the fix is the override rather than an ace-web
     * link. This test runs the invocation the skill documents, rather than
     * asserting a string is present: it extracts the skill's own reason and
     * proves a Drive-only body carrying it reaches canopy.
     */
    it('the Phase 9 onboarding invocation llo-onboarding documents passes the rail', () => {
      const skill = fs.readFileSync(path.join(REPO_ROOT, 'skills', 'llo-onboarding', 'SKILL.md'), 'utf8');
      const reason = /--no-run-page\s+"([^"]+)"/.exec(skill)?.[1] ?? '';
      expect(reason, 'skills/llo-onboarding must document the --no-run-page reason it sends with').not.toBe('');

      const { dir, log } = withFakeCanopy();
      const body = bodyFile(
        `Welcome to the opportunity. Your training pack:\n${DOC}\nhttps://drive.google.com/drive/folders/xyz\n`,
      );

      // without it, the first live Phase 9 send is refused
      const refused = runShim('ace-email', ['--to', 'llo@partner.org', '--subject', 's', '--body-file', body], dir);
      expect(refused.status).toBe(3);
      expect(called(log)).toBe(false);

      // with the skill's own reason, it sends — and the flag never reaches canopy
      const r = runShim(
        'ace-email',
        ['--to', 'llo@partner.org', '--subject', 's', '--body-file', body, '--no-run-page', reason],
        dir,
      );
      expect(r.status).toBe(0);
      expect(r.stderr).toContain(`run-page check overridden — ${reason}`);
      const sent = fs.readFileSync(log, 'utf8').trim();
      expect(sent).toBe(`email send --repo ${REPO_ROOT} --to llo@partner.org --subject s --body-file ${body}`);
      expect(sent).not.toContain('no-run-page');
    });
  });

  describe('canopy-web link check (canopy-web#1337)', () => {
    function bodyFile(text: string) {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ace-email-canopy-'));
      const p = path.join(dir, 'body.txt');
      fs.writeFileSync(p, text);
      return p;
    }
    const called = (log: string) => fs.existsSync(log) && fs.readFileSync(log, 'utf8').trim() !== '';
    const send = (text: string, extra: string[] = []) => {
      const { dir, log } = withFakeCanopy();
      const r = runShim('ace-email', ['--to', 'x@y.z', '--subject', 's', '--body-file', bodyFile(text), ...extra], dir);
      return { r, sent: called(log) };
    };

    // The exact link that went out on the chlorine thread, 2026-10-08.
    const FLAT_REVIEW =
      'https://canopy.dimagi.com/review/4bca7921-9a57-49f5-ad9b-6cd518c9c138/?t=L4EpgZOqbn6cxkGej4c4shyE7CExSv5Y';

    for (const [name, url] of [
      ['flat review (the 2026-10-08 link)', FLAT_REVIEW],
      ['flat walkthrough', 'https://canopy.dimagi.com/walkthrough/1be9271a-f83e-457d-8df5-1daf84295a2a?t=abc'],
      ['flat narrative', 'https://canopy.dimagi.com/ddd/chlorine-dispenser-walkthroughs'],
      ['flat share', 'https://canopy.dimagi.com/share/tok123'],
      ['legacy /w/<uuid>', 'https://canopy.dimagi.com/w/1be9271a-f83e-457d-8df5-1daf84295a2a?t=abc'],
      ['old canopy-web host', 'https://canopy-web.dimagi.com/review/abc/'],
      ['share_url localhost bug', 'https://localhost/walkthrough/1be9271a-f83e-457d-8df5-1daf84295a2a?t=x'],
    ] as const) {
      it(`refuses a ${name} — canopy is never called`, () => {
        const { r, sent } = send(`Watch here: ${url}\n`);
        expect(r.status).toBe(3);
        expect(r.stderr).toContain('not workspace-addressed');
        expect(r.stderr).toContain('/w/connect/review/<id>');
        expect(r.stderr).toContain(url);
        expect(r.stderr).not.toContain('Traceback');
        expect(sent).toBe(false);
      });
    }

    it('a dry-run gets the same verdict', () => {
      const { r, sent } = send(`${FLAT_REVIEW}\n`, ['--dry-run']);
      expect(r.status).toBe(3);
      expect(r.stderr).toContain('REFUSED (dry-run');
      expect(sent).toBe(false);
    });

    it('the run-page override does not wave a flat canopy link through', () => {
      const { r, sent } = send(`${FLAT_REVIEW}\n`, ['--no-run-page', 'standalone demo']);
      expect(r.status).toBe(3);
      expect(sent).toBe(false);
    });

    it('passes workspace-addressed canopy links', () => {
      const { r, sent } = send(
        'Review: https://canopy.dimagi.com/w/connect/review/4bca7921-9a57-49f5-ad9b-6cd518c9c138?t=L4Ep&tab=cuts\n\n' +
          'Cut 4: https://canopy.dimagi.com/w/connect/walkthrough/1be9271a-f83e-457d-8df5-1daf84295a2a?t=7ym8\n\n' +
          'Narrative: https://canopy.dimagi.com/w/connect/ddd/chlorine-dispenser-walkthroughs\n',
      );
      expect(r.stderr).not.toContain('not workspace-addressed');
      expect(r.status).toBe(0);
      expect(sent).toBe(true);
    });

    it('leaves non-tenant canopy pages and other hosts alone', () => {
      const { r, sent } = send(
        recordLinkVerification(
          'About: https://canopy.dimagi.com/about\n\nGuide: https://canopy.dimagi.com/guide\n\n' +
            'Site: https://canopy.dimagi.com\n\nInvite: https://canopy.dimagi.com/invite/tok\n\n' +
            // Scoped deep-link: `?run_id=` alone 302s with no body (measured 2026-11-13),
            // so the old filler here was itself a broken link — see the labs check below.
            'Labs: https://labs.connect.dimagi.com/labs/workflow/6585/run/?run_id=8476&opportunity_id=10174\n\n' +
            'Elsewhere: https://example.org/review/abc\n',
        ),
      );
      expect(r.status).toBe(0);
      expect(sent).toBe(true);
    });
  });

  describe('labs workflow link check (ace#3418)', () => {
    function bodyFile(text: string) {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ace-email-labs-'));
      const p = path.join(dir, 'body.txt');
      fs.writeFileSync(p, text);
      return p;
    }
    const called = (log: string) => fs.existsSync(log) && fs.readFileSync(log, 'utf8').trim() !== '';
    const send = (text: string, extra: string[] = []) => {
      const { dir, log } = withFakeCanopy();
      const r = runShim('ace-email', ['--to', 'x@y.z', '--subject', 's', '--body-file', bodyFile(text), ...extra], dir);
      return { r, sent: called(log) };
    };

    // The exact four links that went out on the chlorination thread, 2026-11-13.
    const SENT = [
      'https://labs.connect.dimagi.com/labs/workflow/11988/run/',
      'https://labs.connect.dimagi.com/labs/workflow/11991/run/',
      'https://labs.connect.dimagi.com/labs/workflow/11993/run/',
      'https://labs.connect.dimagi.com/labs/workflow/11995/run/',
    ];

    for (const url of SENT) {
      it(`refuses the bare run link ${url.split('/').slice(-3)[0]} — canopy is never called`, () => {
        const { r, sent } = send(`Start here: ${url}\n`);
        expect(r.status).toBe(3);
        expect(r.stderr).toContain('REFUSED');
        expect(r.stderr).toContain('no run_id');
        expect(r.stderr).toContain(url);
        expect(r.stderr).not.toContain('Traceback');
        expect(sent).toBe(false);
      });
    }

    it('refuses a scoped link that still has no run_id (renders the list)', () => {
      const { r, sent } = send('https://labs.connect.dimagi.com/labs/workflow/11988/run/?opportunity_id=10174\n');
      expect(r.status).toBe(3);
      expect(r.stderr).toContain('no run_id');
      expect(sent).toBe(false);
    });

    it('refuses a run_id with no scope param', () => {
      const { r, sent } = send('https://labs.connect.dimagi.com/labs/workflow/11988/run/?run_id=11990\n');
      expect(r.status).toBe(3);
      expect(r.stderr).toContain('no opportunity_id or program_id');
      expect(sent).toBe(false);
    });

    it('refuses the definition page (no /run/), which is not the dashboard', () => {
      const { r, sent } = send('https://labs.connect.dimagi.com/labs/workflow/11988/?opportunity_id=10174\n');
      expect(r.status).toBe(3);
      expect(r.stderr).toContain('no /run/');
      expect(sent).toBe(false);
    });

    it('a dry-run gets the same verdict, so the draft is caught before approval', () => {
      const { r, sent } = send(`${SENT[0]}\n`, ['--dry-run']);
      expect(r.status).toBe(3);
      expect(r.stderr).toContain('REFUSED (dry-run');
      expect(sent).toBe(false);
    });

    it('the run-page override does not wave a bare labs link through', () => {
      const { r, sent } = send(`${SENT[0]}\n`, ['--no-run-page', 'standalone demo']);
      expect(r.status).toBe(3);
      expect(sent).toBe(false);
    });

    it('passes the run deep-links that were verified live on 2026-11-13', () => {
      const { r, sent } = send(
        recordLinkVerification(
          'Not meeting standard: https://labs.connect.dimagi.com/labs/workflow/11988/run/?run_id=11990&opportunity_id=10174\n\n' +
            'Furthest points: https://labs.connect.dimagi.com/labs/workflow/11991/run/?run_id=11997&opportunity_id=10174\n\n' +
            'Riders: https://labs.connect.dimagi.com/labs/workflow/11993/run/?run_id=11998&opportunity_id=10174\n\n' +
            'Chlorine residual: https://labs.connect.dimagi.com/labs/workflow/11995/run/?run_id=11999&opportunity_id=10174\n',
        ),
      );
      expect(r.stderr).not.toContain('REFUSED');
      expect(r.status).toBe(0);
      expect(sent).toBe(true);
    });

    it('passes a program-owned dashboard scoped with program_id', () => {
      const { r, sent } = send(
        recordLinkVerification(
          'https://labs.connect.dimagi.com/labs/workflow/5040/run/?run_id=5048&program_id=10037\n',
        ),
      );
      expect(r.status).toBe(0);
      expect(sent).toBe(true);
    });

    it('leaves the machine API path and other labs pages alone', () => {
      const { r, sent } = send(
        recordLinkVerification(
          'Stream: https://labs.connect.dimagi.com/labs/workflow/api/11988/pipeline-data/stream/\n\n' +
            'Synthetic: https://labs.connect.dimagi.com/labs/synthetic/\n\n' +
            'Run page: https://labs.connect.dimagi.com/ace/opps/dimagi-team/x/runs/y/summary\n',
        ),
      );
      expect(r.stderr).not.toContain('REFUSED');
      expect(r.status).toBe(0);
      expect(sent).toBe(true);
    });

    it('ignores sentence punctuation after a good link', () => {
      const { r, sent } = send(
        recordLinkVerification(
          'Open https://labs.connect.dimagi.com/labs/workflow/11988/run/?run_id=11990&opportunity_id=10174.\n',
        ),
      );
      expect(r.status).toBe(0);
      expect(sent).toBe(true);
    });
  });

  /**
   * Nothing goes to a person until you have opened it yourself (skills/_verify-before-send.md).
   *
   * The failure this encodes: on thread 1a1691a41973d718 ACE sent four Labs links it had
   * never opened, to a partner who had already said twice that the pages were empty. In the
   * same turn it ran a check, saw the check proved nothing, wrote so in its own close-out,
   * and sent anyway. Knowing was never the gap — nothing stood between knowing and sending.
   */
  describe('link-verification check (ace#3426)', () => {
    function bodyFile(text: string) {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ace-email-verify-'));
      const p = path.join(dir, 'body.txt');
      fs.writeFileSync(p, text);
      return p;
    }
    const called = (log: string) => fs.existsSync(log) && fs.readFileSync(log, 'utf8').trim() !== '';
    const send = (text: string, extra: string[] = [], to = 'x@y.z') => {
      const { dir, log } = withFakeCanopy();
      const r = runShim('ace-email', ['--to', to, '--subject', 's', '--body-file', bodyFile(text), ...extra], dir);
      return { r, sent: called(log) };
    };
    const GOOD = 'https://labs.connect.dimagi.com/labs/workflow/11988/run/?run_id=11990&opportunity_id=10174';

    it('refuses a body whose links were never opened — canopy is never called', () => {
      const { r, sent } = send(`Start here: ${GOOD}\n`);
      expect(r.status).toBe(3);
      expect(r.stderr).toContain('REFUSED');
      expect(r.stderr).toContain('no link-verification receipt');
      expect(r.stderr).toContain('ace-verify-links');
      expect(r.stderr).not.toContain('Traceback');
      expect(sent).toBe(false);
    });

    it('a dry-run gets the same verdict, so a draft is caught before the approval gate', () => {
      const { r, sent } = send(`${GOOD}\n`, ['--dry-run']);
      expect(r.status).toBe(3);
      expect(r.stderr).toContain('REFUSED (dry-run');
      expect(sent).toBe(false);
    });

    it('refuses when the receipt says a link FAILED — a 200 shell is not a pass', () => {
      const body = `Open ${GOOD}\n`;
      const fingerprint = createHash('sha256').update(body, 'utf8').digest('hex');
      fs.writeFileSync(
        path.join(RECEIPT_DIR, `${fingerprint}.json`),
        JSON.stringify({
          fingerprint,
          recipients: ['x@y.z'],
          results: [{ url: GOOD, ok: false, status: 200, why: 'HTTP 200 but expected text absent' }],
          all_ok: false,
        }),
      );
      const { r, sent } = send(body);
      expect(r.status).toBe(3);
      expect(r.stderr).toContain('not verified-good');
      expect(r.stderr).toContain('expected text absent');
      expect(sent).toBe(false);
    });

    it('refuses when the verification did not cover every recipient', () => {
      const body = `Open ${GOOD}\n`;
      recordLinkVerification(body, ['fconte@dimagi.com']);
      const { r, sent } = send(body, ['--cc', 'satre@dimagi.com'], 'fconte@dimagi.com');
      expect(r.status).toBe(3);
      expect(r.stderr).toContain('did not cover satre@dimagi.com');
      expect(sent).toBe(false);
    });

    it('passes once the links are opened and the recipients are covered', () => {
      const body = `Open ${GOOD}\n`;
      recordLinkVerification(body, ['fconte@dimagi.com', 'satre@dimagi.com']);
      const { r, sent } = send(body, ['--cc', 'satre@dimagi.com'], 'fconte@dimagi.com');
      expect(r.stderr).not.toContain('REFUSED');
      expect(r.status).toBe(0);
      expect(sent).toBe(true);
    });

    it('editing the body invalidates the receipt, by design', () => {
      const body = `Open ${GOOD}\n`;
      recordLinkVerification(body, ['x@y.z']);
      const { r, sent } = send(`${body}One more line.\n`);
      expect(r.status).toBe(3);
      expect(r.stderr).toContain('no link-verification receipt');
      expect(sent).toBe(false);
    });

    it('a body with no links to our own surfaces needs no receipt', () => {
      const { r, sent } = send('No links at all here.\n\nSee https://example.org/whatever\n');
      expect(r.stderr).not.toContain('REFUSED');
      expect(r.status).toBe(0);
      expect(sent).toBe(true);
    });

    it('the run-page override does not wave an unverified link through', () => {
      const { r, sent } = send(`${GOOD}\n`, ['--no-run-page', 'standalone demo']);
      expect(r.status).toBe(3);
      expect(sent).toBe(false);
    });
  });

  /**
   * "Never tell a counterpart about logins, credentials or runner setup"
   * (canopy agent-core/turn.md Step 1). The rule was prose; the leak happens on the send
   * path, so the check lives there. Origin: a 2026-11-12 reply to a partner explained a
   * Drive export restriction and ACE's own broken Google sign-in.
   */
  describe('internal-plumbing check (ace#3426)', () => {
    function bodyFile(text: string) {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ace-email-plumbing-'));
      const p = path.join(dir, 'body.txt');
      fs.writeFileSync(p, text);
      return p;
    }
    const called = (log: string) => fs.existsSync(log) && fs.readFileSync(log, 'utf8').trim() !== '';
    const send = (text: string, extra: string[] = []) => {
      const { dir, log } = withFakeCanopy();
      const r = runShim('ace-email', ['--to', 'x@y.z', '--subject', 's', '--body-file', bodyFile(text), ...extra], dir);
      return { r, sent: called(log) };
    };

    for (const [name, phrase] of [
      ['an OAuth client secret', 'Google refused the login (400 client_secret is missing)'],
      ['a refresh token', 'the refresh token for the mailbox expired'],
      ['the login command', 'someone needs to run gog login ace@dimagi-ai.com'],
      ['the keyring', 'the credential lives in a keyring on the runner'],
      ['a plugin env file', 'the value is set in .env on our side'],
      ['a session path', 'the cookies live at ~/.ace/connect-session.json'],
    ] as const) {
      it(`refuses a body naming ${name}`, () => {
        const { r, sent } = send(`Hi,\n\n${phrase}.\n`);
        expect(r.status).toBe(3);
        expect(r.stderr).toContain('narrates ACE');
        expect(r.stderr).toContain('broken at our end');
        expect(r.stderr).not.toContain('Traceback');
        expect(sent).toBe(false);
      });
    }

    it('a dry-run gets the same verdict', () => {
      const { r, sent } = send('client_secret is missing\n', ['--dry-run']);
      expect(r.status).toBe(3);
      expect(r.stderr).toContain('REFUSED (dry-run');
      expect(sent).toBe(false);
    });

    it('passes the honest form: what is broken, that it is ours, and no date', () => {
      const { r, sent } = send(
        'The run summary page is broken at our end and I cannot give you a fix date yet.\n' +
          'It reads empty for every run on the site, not only yours.\n',
      );
      expect(r.stderr).not.toContain('REFUSED');
      expect(r.status).toBe(0);
      expect(sent).toBe(true);
    });
  });

  it('both shims exit with a remediation (not a traceback) when canopy is missing', () => {
    // an empty dir shadows nothing; strip the rest of PATH down to essentials so the
    // real canopy (if installed) is not found
    const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'no-canopy-'));
    for (const tool of ['ace-email', 'ace-mark-read']) {
      const r = spawnSync('python3', [path.join(REPO_ROOT, 'bin', tool), '--help'], {
        encoding: 'utf8',
        env: { ...process.env, PATH: `${empty}:/usr/bin:/bin` },
      });
      expect(r.status, tool).toBe(1);
      expect(r.stderr, tool).toContain('canopy CLI not on PATH');
      expect(r.stderr, tool).not.toContain('Traceback');
    }
  });
});
