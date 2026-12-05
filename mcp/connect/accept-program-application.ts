import { assertProgramApplicationAcceptable, type AcceptBasis } from '../../lib/connect-orgs.js';
import type { ConnectClient } from './client.js';
import type { ProgramApplication } from './types.js';

/**
 * The body of the `connect_accept_program_application` atom: run the accept
 * gate, then accept. Lives in its own module so a one-off process can run
 * EXACTLY the atom's code path (gate included) without starting the MCP
 * server — e.g. to unblock a live run before its servers restart (ace#3638).
 *
 * ACCEPT GATE (ace#2954, operator rule 2026-10-16). ProgramApplicationAcceptView
 * only checks the caller is an admin of the PROGRAMME's org and accepts
 * straight from INVITED, so ACE can skip a partner entirely — and once did:
 * on tekzal/20261013-2314 it enrolled a real partner two minutes after
 * inviting them, with no undo (no transition out of ACCEPTED).
 *
 * The gate allows exactly three cases and refuses the rest, failing closed:
 *   - the application is an ACE-controlled org's (internal testing — ACE's
 *     own NM org never "applies", so it is accepted from INVITED), found on
 *     that org's OWN programme page (ace#3009);
 *   - every INVITED application on the programme is a controlled org's,
 *     resolved on the PM page against Connect's complete slug↔name directory
 *     (self-managed: the PM org invited itself; ace#3638); or
 *   - the partner has already acted: a row on the PM page reads APPLIED.
 * A non-controlled org still at INVITED is refused. Residual: the status
 * half asks whether SOME application is APPLIED, not this specific one (the
 * PM page offers no UUID join) — sound for one partner per programme.
 */
export async function acceptProgramApplicationGated(
  c: ConnectClient,
  args: { organization_slug: string; program_id: string; application_id: string },
  env: Record<string, string | undefined>,
): Promise<ProgramApplication & { accept_basis: AcceptBasis }> {
  const basis = await assertProgramApplicationAcceptable(args, env, {
    listReceived: async (org) =>
      (await c.listReceivedInvitations({ organization_slug: org })).invitations,
    listProgramApplications: async () =>
      (await c.listInvites({ organization_slug: args.organization_slug, program_id: args.program_id })).invites,
    readProgramApplicationDirectory: () =>
      c.getProgramApplicationDirectory({ organization_slug: args.organization_slug, program_id: args.program_id }),
  });
  const accepted = await c.acceptProgramApplication(args);
  return { ...accepted, accept_basis: basis };
}
