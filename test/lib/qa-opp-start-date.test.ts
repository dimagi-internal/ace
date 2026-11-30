// ace#3345 — the build/QA opportunity must never start in the future.
// Live repro: smallholder-seasonal/20261029-1243 created its opportunities with
// start_date 2026-11-02 on 2026-10-29; Phase 6 submissions credited nothing.
import { describe, it, expect } from 'vitest';
import { qaOppStartDate, yesterdayUtc, QaOppStartDateError } from '../../lib/qa-opp-start-date.js';

const NOW = new Date('2026-10-29T12:43:00Z');

describe('qaOppStartDate (ace#3345)', () => {
  it('clamps the live repro: a PDD start four days out becomes yesterday UTC', () => {
    const r = qaOppStartDate({ pddStart: '2026-11-02', programStart: '2026-10-01', programEnd: '2027-10-31', now: NOW });
    expect(r.start_date).toBe('2026-10-28');
    expect(r.widen_program_start_to).toBeNull();
  });

  it('never returns a date after yesterday UTC', () => {
    for (const pdd of [null, '2026-10-29', '2026-10-30', '2030-01-01']) {
      const r = qaOppStartDate({ pddStart: pdd, programStart: '2026-01-01', programEnd: '2030-12-31', now: NOW });
      expect(r.start_date <= '2026-10-28').toBe(true);
    }
  });

  it('keeps a PDD start already in the past', () => {
    const r = qaOppStartDate({ pddStart: '2026-09-01', programStart: '2026-08-01', programEnd: '2027-12-31', now: NOW });
    expect(r.start_date).toBe('2026-09-01');
  });

  it('starts with the program when the PDD start predates it', () => {
    const r = qaOppStartDate({ pddStart: '2026-01-01', programStart: '2026-06-01', programEnd: '2027-12-31', now: NOW });
    expect(r).toMatchObject({ start_date: '2026-06-01', widen_program_start_to: null });
  });

  it('asks to widen a program that starts in the future (the poverty-graduation/20260905-1345 shape, ace#2187)', () => {
    const r = qaOppStartDate({ pddStart: '2026-10-01', programStart: '2026-10-01', programEnd: '2027-12-31', now: new Date('2026-09-07T19:51:00Z') });
    expect(r).toMatchObject({ start_date: '2026-09-06', widen_program_start_to: '2026-09-06' });
  });

  it('throws when the program has already ended', () => {
    expect(() => qaOppStartDate({ pddStart: null, programStart: '2025-01-01', programEnd: '2026-06-30', now: NOW })).toThrow(QaOppStartDateError);
  });

  it('uses the UTC calendar, not the host timezone', () => {
    expect(yesterdayUtc(new Date('2026-11-01T00:30:00Z'))).toBe('2026-10-31');
    expect(yesterdayUtc(new Date('2026-01-01T23:59:00Z'))).toBe('2025-12-31');
  });

  it('rejects a malformed date', () => {
    expect(() => qaOppStartDate({ pddStart: '11/02/2026', programStart: '2026-01-01', programEnd: '2027-01-01', now: NOW })).toThrow(QaOppStartDateError);
  });
});
