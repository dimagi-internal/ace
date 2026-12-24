/**
 * connect-helper's card contract with connect-labs.
 *
 * Labs (`connect_labs/messaging/canopy_bridge/cards.py`) takes the first fenced
 * block whose info string is `card-html` out of the agent's reply and sends it
 * to PersonalID as a `format: card-html` message (its `index.html`), with the
 * prose around it as the caption. worker-chat § 6 tells the agent how to write
 * one. Both sides must use the same fence, and the skill must keep the rules
 * that make a card safe to send: one per reply, self-contained, the prose able
 * to stand alone for apps too old to show a card.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const skill = readFileSync(
  join(__dirname, '..', '..', 'stored-agents', 'connect-helper', 'skills', 'worker-chat', 'SKILL.md'),
  'utf8',
);
const cards = skill.slice(skill.indexOf('## 6. A card'));

describe('connect-helper cards', () => {
  it('keeps the rules that make a card safe to send', () => {
    expect(cards).toMatch(/One card per reply/);
    expect(cards).toMatch(/No script/);
    expect(cards).toMatch(/prose still stands alone/);
    expect(cards).toMatch(/every figure from the brief or a tool this\s+turn/);
  });
  it('gives a small, safe skeleton to fill rather than a card to design', () => {
    // Every byte of a card is generated while the worker waits (card turns ran ~15 s
    // longer than plain ones on labs thread 9, 2026-11-26).
    const m = cards.match(/```html\n([\s\S]*?)\n```/);
    expect(m).not.toBeNull();
    const page = m![1];
    expect(Buffer.byteLength(page)).toBeLessThan(3000);
    expect(page).not.toMatch(/<script|<link|<img|<form|url\(|@import|https?:/i);
    expect(cards).toMatch(/aim for under 3 KB \(20 KB is the hard limit\)/);
  });
});

describe('connect-helper writes nothing but the reply', () => {
  it('says that every line of the turn is sent', () => {
    // Thread 9, 2026-11-26: "I'm counting our messages…" written between tool calls was sent
    // as the first line of the card's caption.
    expect(skill).toMatch(/Write no\s+text at all until the reply/);
  });
});
