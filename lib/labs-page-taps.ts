/**
 * What happened when one link on a labs page was tapped.
 *
 * A labs page (`/labs/p/...`) renders inside a sandboxed frame. A tap on a link there
 * does not navigate by itself: the frame asks labs to open the address, and labs checks
 * it against its allowlist (connect-labs `components/workflow/sandbox/host.ts`
 * `checkNavigate`). An address off the list is refused with a console line, and the page
 * simply stays where it is. Fetching the address (`bin/ace-verify-links`) cannot see
 * that: the address itself loads fine. Only tapping it does (ace#3680).
 *
 * Labs is the authority on what it opens, so ACE does not copy its allowlist: it taps
 * each link and reads the outcome. This module is the pure half, which decides the
 * verdict from what the tap produced; `scripts/tap-labs-page-links.ts` does the tapping.
 */

/** The line labs logs when it refuses a page's navigate request. */
export const REFUSED_MARKER = 'refused navigate';

export type TapVerdict = 'opened' | 'refused' | 'stayed';

export interface TapObservation {
  href: string;
  /** The top window's address before the tap. */
  startUrl: string;
  /** The top window's address after the wait. */
  endUrl: string;
  /** Console lines the page logged after the tap. */
  consoleLines: string[];
}

export interface TapResult {
  href: string;
  verdict: TapVerdict;
  endUrl: string;
  detail: string;
}

/** `opened` only when the top window left the page; a refusal names labs' reason. */
export function classifyTap(o: TapObservation): TapResult {
  const refusal = o.consoleLines.find((l) => l.includes(REFUSED_MARKER));
  if (refusal) {
    return { href: o.href, verdict: 'refused', endUrl: o.endUrl, detail: refusal.trim() };
  }
  if (o.endUrl !== o.startUrl) {
    return { href: o.href, verdict: 'opened', endUrl: o.endUrl, detail: '' };
  }
  return {
    href: o.href,
    verdict: 'stayed',
    endUrl: o.endUrl,
    detail: 'the page did not move after the tap',
  };
}

/** A link that only moves within the page, or starts mail or a call, is not tapped. */
export function isTappable(href: string): boolean {
  const h = href.trim();
  if (!h || h.startsWith('#')) return false;
  return !/^(mailto|tel|sms|javascript):/i.test(h);
}

/** Exit status: any link that did not open fails the check. */
export function allOpened(results: TapResult[]): boolean {
  return results.every((r) => r.verdict === 'opened');
}
