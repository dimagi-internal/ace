// ace#3602 — `draft-capture --click` clicked on the TOP page, so a control
// inside the labs /labs/sandbox/render/ iframe (the opp report's Benchmarks tab)
// was unreachable and DDD fixers wrote their own captures. The click now
// resolves inside the frame when the page has one and the text is there, and
// falls back to the top page otherwise. Pure routing logic over a mocked page.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  LABS_SANDBOX_FRAME_PREFIX,
  LABS_SANDBOX_FRAME_SELECTOR,
  exactTextSelector,
  resolveLabsReportClick,
} from '../../lib/labs-report-frame.js';

/** A fake page: `counts` maps a selector to how many elements it matches. */
function fakePage(counts: Record<string, number>) {
  const asked: string[] = [];
  return {
    asked,
    locator(selector: string) {
      asked.push(selector);
      return { count: async () => counts[selector] ?? 0, first: () => ({ selector }) };
    },
  };
}

describe('exactTextSelector', () => {
  it('serialises like getByText(text, {exact: true}) on the top page', () => {
    expect(exactTextSelector('Benchmarks', false)).toBe('internal:text="Benchmarks"s');
  });
  it('enters the sandbox frame when framed', () => {
    expect(exactTextSelector('Benchmarks', true)).toBe(`${LABS_SANDBOX_FRAME_PREFIX}internal:text="Benchmarks"s`);
  });
  it('quotes text with quotes', () => {
    expect(exactTextSelector('say "hi"', false)).toBe('internal:text="say \\"hi\\""s');
  });
});

describe('resolveLabsReportClick', () => {
  const framed = exactTextSelector('Benchmarks', true);
  const top = exactTextSelector('Benchmarks', false);

  it('clicks inside the frame when the report is framed and the text is there', async () => {
    const page = fakePage({ [LABS_SANDBOX_FRAME_SELECTOR]: 1, [framed]: 1 });
    const r = await resolveLabsReportClick(page, 'Benchmarks');
    expect(r).toEqual({ locator: { selector: framed }, selector: framed, in_frame: true });
  });

  it('falls back to the top page when the frame lacks the text (breadcrumb, scope picker)', async () => {
    const page = fakePage({ [LABS_SANDBOX_FRAME_SELECTOR]: 1, [framed]: 0, [top]: 1 });
    const r = await resolveLabsReportClick(page, 'Benchmarks');
    expect(r.in_frame).toBe(false);
    expect(r.selector).toBe(top);
  });

  it('uses the top page, without probing a frame selector, when the page has no sandbox frame', async () => {
    const page = fakePage({ [top]: 1 });
    const r = await resolveLabsReportClick(page, 'Benchmarks');
    expect(r.in_frame).toBe(false);
    expect(r.selector).toBe(top);
    expect(page.asked).not.toContain(framed);
  });
});

describe('scripts/labs-report-templates.ts draft-capture', () => {
  const src = readFileSync(new URL('../../scripts/labs-report-templates.ts', import.meta.url), 'utf8');
  it('routes --click through resolveLabsReportClick, not a top-page getByText', () => {
    expect(src).toMatch(/resolveLabsReportClick\(page, click\)/);
    expect(src).not.toMatch(/page\.getByText\(click/);
  });
});
