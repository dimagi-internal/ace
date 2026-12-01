import { describe, expect, it } from 'vitest';
import { parseArgs, buildRequest } from '../../scripts/labs-call.js';

describe('labs-call parseArgs', () => {
  it('parses inline JSON', () => {
    expect(parseArgs('{"slug":"x"}')).toEqual({ slug: 'x' });
  });

  it('reads @path from a file, so bulk writes stay off argv (128 KB per-arg cap)', () => {
    const big = JSON.stringify({ round_slug: 'r', reviews: Array.from({ length: 400 }, (_, i) => ({ response_id: i, text: 'x'.repeat(500) })) });
    expect(big.length).toBeGreaterThan(128 * 1024);
    const args = parseArgs('@/tmp/args.json', (p) => {
      expect(p).toBe('/tmp/args.json');
      return big;
    });
    expect((args.reviews as unknown[]).length).toBe(400);
    expect(buildRequest('marketplace_reviews_write', args)).toContain('"marketplace_reviews_write"');
  });

  it('refuses a JSON value that is not an object', () => {
    expect(() => parseArgs('[1,2]')).toThrow(/JSON object/);
  });
});
