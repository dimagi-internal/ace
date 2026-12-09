import { describe, expect, it } from 'vitest';

import { assertGalleryPlan, csvPreview, galleryImageName, parseCsv } from '../../lib/simulation-gallery.js';
import { parseLinks } from '../../lib/simulation-links.js';

describe('a step gallery', () => {
  it('parses quoted CSV fields, doubled quotes and CRLF', () => {
    expect(parseCsv('a,b\r\n"x, y","say ""hi"""\n1,\n')).toEqual([['a', 'b'], ['x, y', 'say "hi"'], ['1', '']]);
  });

  it('previews a download as its first rows, bounded, with the true row count', () => {
    const body = Array.from({ length: 30 }, (_, i) => `HH-${i + 1},11.${i},13.1`).join('\n');
    const p = csvPreview(`id,lat,lon\n${body}\n`, 'batch 1 only');
    expect(p.columns).toEqual(['id', 'lat', 'lon']);
    expect(p.rows).toHaveLength(12);
    expect(p.rows[0]).toEqual(['HH-1', '11.0', '13.1']);
    expect(p.total_rows).toBe(30);
    expect(p.note).toBe('batch 1 only');
  });

  it('previews a header-only CSV as no rows: "nothing issued yet" is a real state', () => {
    expect(csvPreview('id,lat,lon\n')).toEqual({ columns: ['id', 'lat', 'lon'], rows: [], total_rows: 0, note: '' });
  });

  it('names gallery captures g-01.png, g-02.png, …', () => {
    expect(galleryImageName(0)).toBe('g-01.png');
    expect(galleryImageName(11)).toBe('g-12.png');
  });

  it('refuses an entry it could not show honestly', () => {
    expect(() => assertGalleryPlan({ title: '' }, 'f')).toThrow(/title/);
    expect(() => assertGalleryPlan({ title: 'Key', kind: 'csv', url: 'https://x/key.csv' }, 'f')).toThrow(/csv_file/);
    expect(() => assertGalleryPlan({ title: 'Page' }, 'f')).toThrow(/url or image/);
    expect(() => assertGalleryPlan({ title: 'Page', url: 'http://x' }, 'f')).toThrow(/https/);
    expect(() => assertGalleryPlan({ title: 'Page', url: 'https://x/' }, 'f')).not.toThrow();
  });

  it('carries a short "can\'t open" tag on a link only when one is given', () => {
    const [a, b] = parseLinks(
      [
        { label: 'HQ app', url: 'https://hq/x', provenance: 'real', blocked: 'needs an HQ login' },
        { label: 'Plan', url: 'https://labs/x', provenance: 'synthetic', blocked: ' ' },
      ],
      'f',
    );
    expect(a.blocked).toBe('needs an HQ login');
    expect(b.blocked).toBeUndefined();
  });
});
