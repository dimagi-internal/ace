/**
 * ace#3680: a link on a labs page can load fine and still do nothing when tapped, because
 * labs refuses to open it from inside the page. These pin how a tap's outcome is read.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { allOpened, classifyTap, isTappable } from '../../lib/labs-page-taps';
import { REPO_ROOT } from '../helpers/repo';

const PAGE = 'https://labs.connect.dimagi.com/labs/p/user/ace/demo/';

describe('classifyTap', () => {
  it('reads labs refusing the address as refused, even though nothing else changed', () => {
    const r = classifyTap({
      href: '/connect-web/workers/?next=%2Fconnect-web%2Finbox%2F&step=1',
      startUrl: PAGE,
      endUrl: PAGE,
      // The line observed on thread 1a262170085c09b0, 2026-12-11.
      consoleLines: ['[sandbox] refused navigate: navigate: that labs address cannot be opened from a page'],
    });
    expect(r.verdict).toBe('refused');
    expect(r.detail).toContain('cannot be opened from a page');
  });

  it('reads the top window leaving the page as opened', () => {
    const r = classifyTap({
      href: '/connect-web/workers/?from=demo&step=1',
      startUrl: PAGE,
      endUrl: 'https://labs.connect.dimagi.com/connect-web/workers/?from=demo&step=1',
      consoleLines: [],
    });
    expect(r.verdict).toBe('opened');
  });

  it('reads a tap that moved nothing and logged nothing as a failure, not a pass', () => {
    const r = classifyTap({ href: '/labs/p/x/', startUrl: PAGE, endUrl: PAGE, consoleLines: [] });
    expect(r.verdict).toBe('stayed');
    expect(allOpened([r])).toBe(false);
  });
});

describe('isTappable', () => {
  it('skips in-page anchors and mail, phone and script links', () => {
    for (const h of ['', '#top', 'mailto:a@b.c', 'tel:+1', 'javascript:void(0)']) {
      expect(isTappable(h)).toBe(false);
    }
    expect(isTappable('/connect-web/inbox/')).toBe(true);
  });
});

describe('the send contract points at the tap check', () => {
  it('names the script, so a page link is tapped before anyone is told to tap it', () => {
    const contract = readFileSync(join(REPO_ROOT, 'skills/_verify-before-send.md'), 'utf8');
    expect(contract).toContain('scripts/tap-labs-page-links.ts');
  });
});
