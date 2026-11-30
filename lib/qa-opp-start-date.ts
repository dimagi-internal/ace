/**
 * The `start_date` Phase 4 gives ACE's build/QA opportunity (ace#3345).
 *
 * ## Why this is computed, not transcribed from the PDD
 *
 * Connect credits no delivery made before an opportunity's `start_date`: the
 * device's job card reads "The job has not started yet. You will not earn any
 * progress for work." and `connect_get_deliver_progress` stays at
 * `delivered: 0`, however correct the form and the sync were. Phase 6 walks
 * the Deliver app on the same day Phase 4 builds the opportunity, so a PDD
 * timeline that starts in the future makes the payment half of Phase 6
 * unobservable for the whole run.
 *
 * And it cannot be repaired afterwards: `start_date` is create-time only.
 * `connect_update_opportunity` has no `start_date` field (docs/atom-schemas.md,
 * only `end_date`), so the date chosen at create is the date the run lives with.
 *
 * Observed: `smallholder-seasonal/20261029-1243` created both opportunities
 * with `start_date` 2026-11-02, four days after the build; three device
 * submissions each returned "form sent to server" and every unit read
 * `delivered 0` (ace#3345). Same class, earlier: `poverty-graduation/20260905-1345`
 * (`start_date` 2026-10-01, walked 2026-09-07; ace#2187).
 *
 * ## The rule
 *
 * `start_date` = the PDD's start, but never later than YESTERDAY in UTC. One
 * day of margin rather than "today in UTC" because the job-card check runs
 * against the device's own date: a device west of UTC is still on the previous
 * calendar day for up to 12 hours, and would see a start of "today UTC" as
 * tomorrow. Yesterday-UTC is on or before every timezone's today.
 *
 * The opportunity must fit inside its program's window, so:
 *  - a program that already started by then: start at `max(target, program start)`;
 *  - a program that starts later: the program's start must move earlier first
 *    (`connect_update_program` `start_date` — the program window, unlike the
 *    opportunity's, is editable), and `widen_program_start_to` says to what.
 *    Widening is containment-safe: `connect-program-setup` treats a live window
 *    wider than the PDD's as no diff (ace#2985).
 *  - a program that has already ENDED before the target: throw — no date
 *    inside its window can be credited today, and that is a program decision.
 *
 * This applies to ACE's OWN build/QA opportunity only. A partner LLO's
 * opportunity (`connect-partner-opp-create`) carries contractual dates and is
 * never clamped.
 */

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export interface QaOppStartDateInput {
  /** PDD § Program Parameters `opportunity_start_date`, if any. */
  pddStart?: string | null;
  /** The program's live `start_date` (YYYY-MM-DD). */
  programStart: string;
  /** The program's live `end_date` (YYYY-MM-DD). */
  programEnd: string;
  /** Clock, injectable for tests. */
  now?: Date;
}

export interface QaOppStartDate {
  /** Pass to `connect_create_opportunity` `start_date`. */
  start_date: string;
  /** Non-null: call `connect_update_program` with this `start_date` BEFORE the create. */
  widen_program_start_to: string | null;
  /** One line for the decision row. */
  reason: string;
}

export class QaOppStartDateError extends Error {}

function check(name: string, v: string): string {
  if (!ISO_DATE.test(v)) throw new QaOppStartDateError(`${name} must be YYYY-MM-DD, got "${v}"`);
  return v;
}

/** Yesterday's calendar date in UTC, YYYY-MM-DD. */
export function yesterdayUtc(now: Date = new Date()): string {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 1));
  return d.toISOString().slice(0, 10);
}

export function qaOppStartDate(input: QaOppStartDateInput): QaOppStartDate {
  const programStart = check('programStart', input.programStart.slice(0, 10));
  const programEnd = check('programEnd', input.programEnd.slice(0, 10));
  const pdd = input.pddStart ? check('pddStart', input.pddStart.slice(0, 10)) : null;
  const ceiling = yesterdayUtc(input.now);

  // ISO dates compare correctly as strings.
  const target = pdd && pdd < ceiling ? pdd : ceiling;
  if (programEnd < target) {
    throw new QaOppStartDateError(
      `program window ends ${programEnd}, before ${target}: no build/QA opportunity start inside it can be credited today. ` +
        'Extend the program end date (connect_update_program) or halt — never create the opportunity with a future start_date (ace#3345).',
    );
  }
  if (programStart <= target) {
    return {
      start_date: target,
      widen_program_start_to: null,
      reason: pdd && pdd > ceiling
        ? `PDD start ${pdd} is in the future; clamped to ${target} (yesterday UTC) so Phase 6 deliveries are credited — start_date is create-time only (ace#3345)`
        : `start ${target}, on or before yesterday UTC (${ceiling})`,
    };
  }
  if (programStart <= ceiling) {
    // The PDD start predates the program; start with the program.
    return { start_date: programStart, widen_program_start_to: null, reason: `program starts ${programStart}; opportunity starts with it` };
  }
  return {
    start_date: target,
    widen_program_start_to: target,
    reason: `program starts ${programStart}, in the future; move the program start to ${target} first so the opportunity can start on or before yesterday UTC (ace#3345)`,
  };
}
