import { describe, expect, it } from 'vitest';

import { noteReads, stepsToRead, type ReadableFrame } from '../../lib/simulation-read.js';

/** The two misses no file check can find: one worker shown where the step names several, and counts of another day. */
const f = (over: Partial<ReadableFrame> = {}): ReadableFrame => ({
  dir: '05-review', as_of: 'Day 12', label: 'Review', summary: 'The supervisor talks to Ana Diaz and Ben about 14 visits.',
  panels: [{ surface: 'chat', caption: 'The three conversations' }], files: ['chat.png'], hashes: { 'chat.png': 'h1' }, ...over,
});
const SEEN = 'One conversation only, with Ana Diaz, on Day 12; Ben is not on this page.';
const note = (shows: Record<string, string>, frame = f()) => noteReads([frame], {}, { [frame.dir]: shows }, 'now');

describe('each step\'s pictures are read before the upload', () => {
  it('lists a step nobody read, and the names and figures no page text holds', () => {
    expect(stepsToRead([f()], {}, () => 'Chat with ANA DIAZ')).toEqual([
      { step: '05-review', why: 'never read', pictures: ['chat.png'], not_on_any_page: ['Ben', '14'] },
    ]);
    expect(stepsToRead([f()], {})[0].not_on_any_page).toBeUndefined();
  });

  it('is content once it is read, until its words or its picture change', () => {
    const reads = note({ chat: SEEN });
    expect(stepsToRead([f()], reads)).toEqual([]);
    expect(stepsToRead([f({ hashes: { 'chat.png': 'h2' } })], reads)[0].why).toBe('changed since it was read');
    expect(stepsToRead([f({ summary: 'All three.' })], reads)[0].why).toBe('changed since it was read');
  });

  it('does not take an empty, copied or shared sentence for a reading', () => {
    expect(() => note({})).toThrow(/05-review \/ chat: say what the picture shows/);
    expect(() => note({ chat: 'looks good' })).toThrow(/40 characters/);
    expect(() => note({ chat: f().summary! })).toThrow(/step's own wording/);
    const two = f({ panels: [{ surface: 'chat' }, { surface: 'map' }] });
    expect(() => note({ chat: SEEN, map: SEEN }, two)).toThrow(/same words as for another picture/);
    expect(() => noteReads([f()], {}, { '09-gone': { chat: SEEN } }, 'now')).toThrow(/no such step/);
  });
});
