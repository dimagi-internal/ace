/**
 * Refuse a raw edit to a Google Doc that somebody else changed last.
 *
 * A turn re-read a memo ACE had already delivered, found words that were not in
 * ACE's draft, took them for its own typo and removed them with a direct
 * `docs_batch_update`. A direct edit leaves no trace a reader sees, so whoever
 * was editing would have lost their words without being told.
 *
 * ACE writes to Docs as one Google identity (lib/ace-google-auth.ts), so Drive's
 * `lastModifyingUser` cannot tell two ACE turns apart (lib/drive-displacement.ts),
 * but it does tell ACE from a person, which is all this asks.
 *
 * Limits: it sees only the LAST editor (an ACE write after a person's hides
 * them), and when Drive names nobody it lets the edit through.
 */

export const LAST_EDITOR_FIELDS = 'lastModifyingUser(displayName, emailAddress)';

export interface LastEditor {
  displayName?: string | null;
  emailAddress?: string | null;
}

/** ACE's mailbox, and the service accounts that wrote ACE's older docs. */
export function isAceEditor(email: string): boolean {
  const e = email.trim().toLowerCase();
  return e === 'ace@dimagi-ai.com' || e.endsWith('.gserviceaccount.com');
}

/** Why a direct edit is refused, or null when it may go ahead. */
export function refuseEditOverOther(
  last: LastEditor | null | undefined,
  allowed: boolean,
): string | null {
  const email = last?.emailAddress;
  if (allowed || !email || isAceEditor(email)) return null;
  return (
    `NOT EDITED: this doc was last changed by ${last?.displayName || email}, not by ACE. ` +
    'Text you do not recognise is probably theirs, not a typo of yours. ' +
    'Propose the change as tracked suggestions instead (`canopy gdoc suggest <docId> --edits edits.json`). ' +
    'If a person asked for this edit to this doc, call again with editOverOthers: true.'
  );
}
