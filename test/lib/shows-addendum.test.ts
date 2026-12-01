/**
 * The shows addendum's merge path (ace#3235).
 *
 * Observed on bednet-check-2-visit/20261018-0554, Phase 6: training-flw-guide
 * wrote 12 `shows:` entries (3,537 bytes), then training-deck-generate's
 * find-or-create upload of its own 5 entries REPLACED the file (2,016 bytes).
 * Every case below would have failed against a whole-file write.
 */
import { describe, it, expect } from 'vitest';
import { classifyCaptionBacking } from '../../lib/caption-backing.js';
import {
  mergeShowsAddendum,
  missingShowsEntries,
  parseShowsAddendumText,
  renderShowsAddendumYaml,
} from '../../lib/shows-addendum.js';

const flwGuide = {
  shows: Array.from({ length: 12 }, (_, i) => ({
    step: `journey-learn-m${i + 1}`,
    file_id: `1FLW${String(i).padStart(4, '0')}${'F'.repeat(25)}`,
    shows: `learn module ${i + 1} content screen`,
  })),
};
const deck = {
  shows: Array.from({ length: 5 }, (_, i) => ({
    step: `journey-deliver-f${i + 1}`,
    file_id: `1DCK${String(i).padStart(4, '0')}${'D'.repeat(25)}`,
    shows: `deliver form ${i + 1} question screen`,
  })),
};

describe('mergeShowsAddendum', () => {
  it("another writer's entries are ADDED, and the 12 existing entries all survive (the ace#3235 scenario)", () => {
    const r = mergeShowsAddendum(flwGuide, deck);
    expect(r.merged.shows).toHaveLength(17);
    expect(r.kept).toBe(12);
    expect(r.added).toBe(5);
    expect(r.replaced).toBe(0);
    expect(missingShowsEntries(r.merged, flwGuide)).toEqual([]);
    expect(missingShowsEntries(r.merged, deck)).toEqual([]);
  });

  it('survives the YAML round trip a Drive write puts it through', () => {
    const text = renderShowsAddendumYaml(mergeShowsAddendum(flwGuide, deck).merged);
    const back = parseShowsAddendumText(text);
    expect(missingShowsEntries(back, flwGuide)).toEqual([]);
    expect(missingShowsEntries(back, deck)).toEqual([]);
  });

  it('a creating write on an absent file is just the incoming entries', () => {
    const r = mergeShowsAddendum(parseShowsAddendumText(''), deck);
    expect(r.merged.shows).toEqual(deck.shows);
    expect(r.added).toBe(5);
  });

  it('re-writing the same frame REPLACES its line, never duplicates it', () => {
    const fixed = { shows: [{ ...flwGuide.shows[3], shows: 'module menu, not module content' }] };
    const r = mergeShowsAddendum(flwGuide, fixed);
    expect(r.merged.shows).toHaveLength(12);
    expect(r.replaced).toBe(1);
    expect(r.merged.shows[3].shows).toBe('module menu, not module content');
  });

  it('a step-only line matches by step and is upgraded with the file_id, keeping both', () => {
    const existing = { shows: [{ step: 'm3-finished', shows: 'old' }] };
    const r = mergeShowsAddendum(existing, { shows: [{ step: 'm3-finished', file_id: 'F1', shows: 'new' }] });
    expect(r.merged.shows).toEqual([{ step: 'm3-finished', file_id: 'F1', shows: 'new' }]);
  });

  it('NEGATIVE — two different file_ids under one step are two frames, both kept', () => {
    const existing = { shows: [{ step: 'claim-opp-detail', file_id: 'SRC', shows: 'opp detail' }] };
    const r = mergeShowsAddendum(existing, {
      shows: [{ step: 'claim-opp-detail', file_id: 'CROP', shows: 'opp detail below title' }],
    });
    expect(r.merged.shows).toHaveLength(2);
  });

  it('reads the map form and writes it back as step-keyed lines', () => {
    const r = mergeShowsAddendum({ shows: { 'm3-finished': 'menu' } }, deck);
    expect(r.merged.shows[0]).toEqual({ step: 'm3-finished', shows: 'menu' });
    expect(r.merged.shows).toHaveLength(6);
  });
});

describe('missingShowsEntries — the read-back that catches a racing create', () => {
  it("after a whole-file replace, the replaced writer's entries come back missing", () => {
    // Exactly the clobber: the file now holds only the deck's 5.
    expect(missingShowsEntries(deck, flwGuide)).toHaveLength(12);
  });

  it('a changed text for the same frame counts as missing', () => {
    const other = { shows: [{ ...deck.shows[0], shows: 'something else' }] };
    expect(missingShowsEntries(other, { shows: [deck.shows[0]] })).toHaveLength(1);
  });
});

describe('the merged file still backs captions through the gate', () => {
  it('every frame either writer described is backed by the merged addendum', () => {
    const frames = [...flwGuide.shows, ...deck.shows].map(({ step, file_id }) => ({ step, file_id }));
    const manifest = { captures: frames };
    const published = frames.map((f) => `![x](https://drive.google.com/file/d/${f.file_id}/view)`).join('\n');
    const merged = parseShowsAddendumText(renderShowsAddendumYaml(mergeShowsAddendum(flwGuide, deck).merged));
    const r = classifyCaptionBacking({ published, manifest, showsAddenda: [merged] });
    expect(r.findings).toEqual([]);
    expect(r.backed_by_addendum).toBe(17);
  });
});
