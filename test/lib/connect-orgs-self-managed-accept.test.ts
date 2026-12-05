import { describe, it, expect } from 'vitest';
import {
  assertProgramApplicationAcceptable,
  resolveControlledInvitesOnProgramPage,
  slugsForDisplayName,
  ActingForAnotherOrgError,
  PartnerHasNotAppliedError,
  type ProgramApplicationDirectory,
} from '../../lib/connect-orgs.js';
import {
  parseInvitesList,
  parseProgramApplicationCounters,
  parseProgramInviteOrgOptions,
  parseOrganizationHomeName,
} from '../../mcp/connect/backends/html-scrape.js';
import { acceptProgramApplicationGated } from '../../mcp/connect/accept-program-application.js';
import type { ConnectClient } from '../../mcp/connect/client.js';

/**
 * ace#3638 — self-managed Phase 4 (`connect_orgs.nm_org` unset): the PM org
 * ai-demo-space invited ITSELF onto its own programme
 * (rutf-followup-survey/20261205-1347, program aaa28927…, application
 * 59686dbd…, INVITED). The accept gate refused it — a programme-manager org's
 * own /program/ page is the PM home, with no Apply link for
 * `resolveControlledApplicationOrg` to find — so no opportunity could ever be
 * created. The fix resolves the programme's INVITED rows on the PM page
 * against Connect's complete slug↔name directory, and must still refuse every
 * partner (ace#2954, tekzal/20261013-2314).
 */

const PROG = 'aaa28927-b4e7-44fe-8005-840691034bb4';
const APP = '59686dbd-9273-498f-8779-887ff2d28ae1';
const SELF = { ACE_CONNECT_PM_ORG: 'ai-demo-space' };
const args = { organization_slug: 'ai-demo-space', program_id: PROG, application_id: APP };

/** The live PM-home card shape (trimmed from /a/ai-demo-space/program/, 2026-12-05). */
function pmPage(opts: {
  rows: Array<[name: string, badge: string]>;
  options: Array<[slug: string, name: string]>;
  invitedCounter?: number;
}): string {
  const options = opts.options.map(([s, n]) => `<option value="${s}">${n}</option>`).join('');
  const rows = opts.rows
    .map(
      ([n, b]) => `
      <div class="flex flex-col gap-2">
        <p class="card_title">${n}</p>
        <p class="hint">Current Budget: 0 NGN</p>
      </div>
      <div class="flex items-start"><span class="badge badge-md warning-dark">${b}</span></div>`,
    )
    .join('');
  const counter = opts.invitedCounter ?? opts.rows.length;
  return `
    <form action="/a/ai-demo-space/program/${PROG}/invite" method="post">
      <label for="organization" class="title-sm">Organization</label>
      <select id="organization" name="organization" required data-tomselect>${options}</select>
    </form>
    <div><h6>Invited</h6>
                  <p>${counter}</p></div>
    ${rows}`;
}

const ORG_HOME = `<input type="text" name="short_name" value="ADS"><input type="text" name="name" value="AI Demo Space" maxlength="255" required id="id_name">`;

function dirFrom(html: string, homeHtml = ORG_HOME, slug = 'ai-demo-space'): ProgramApplicationDirectory {
  return {
    rows: parseInvitesList(html, PROG).map((r) => ({ organization: r.organization, status: r.status })),
    total_applications: parseProgramApplicationCounters(html, PROG).invited ?? null,
    page_org: { slug, name: parseOrganizationHomeName(homeHtml) },
    other_orgs: parseProgramInviteOrgOptions(html, PROG),
  };
}

const OTHERS: Array<[string, string]> = [
  ['tekzal', 'Tekzal'],
  ['ace-nm-org', 'ACE NM Org'],
  ['abdouls-org-2', 'Abdoul&#x27;s Org 2'],
  ['test', 'test'],
  ['test-1', 'test'],
];

describe('parsers for the PM page org directory', () => {
  it('reads the invite selector as slug + decoded display name, scoped to the programme card', () => {
    const html = pmPage({ rows: [['AI Demo Space', 'Invited']], options: OTHERS });
    expect(parseProgramInviteOrgOptions(html, PROG)).toEqual([
      { slug: 'tekzal', name: 'Tekzal' },
      { slug: 'ace-nm-org', name: 'ACE NM Org' },
      { slug: 'abdouls-org-2', name: "Abdoul's Org 2" },
      { slug: 'test', name: 'test' },
      { slug: 'test-1', name: 'test' },
    ]);
    expect(parseProgramInviteOrgOptions(html, '00000000-0000-0000-0000-000000000000')).toEqual([]);
  });

  it("reads the org's own display name from its Organization Home form, not another input", () => {
    expect(parseOrganizationHomeName(ORG_HOME)).toBe('AI Demo Space');
    expect(parseOrganizationHomeName('<input name="name" value="Spark&#x27;s M&amp;E">')).toBe("Spark's M&E");
    expect(parseOrganizationHomeName('<input name="short_name" value="x">')).toBeNull();
  });

  it('a display name resolves to EVERY slug carrying it (names are not unique in Connect)', () => {
    const dir = dirFrom(pmPage({ rows: [], options: OTHERS }));
    expect(slugsForDisplayName('test', dir)).toEqual(['test', 'test-1']);
    expect(slugsForDisplayName('AI Demo Space', dir)).toEqual(['ai-demo-space']);
    expect(slugsForDisplayName('Nobody', dir)).toEqual([]);
  });
});

describe('resolveControlledInvitesOnProgramPage (ace#3638)', () => {
  it("ALLOWS the PM org's own self-invitation", () => {
    const dir = dirFrom(pmPage({ rows: [['AI Demo Space', 'Invited']], options: OTHERS }));
    expect(resolveControlledInvitesOnProgramPage(dir, SELF)).toEqual(['ai-demo-space']);
  });

  it('REFUSES a partner still at INVITED', () => {
    const dir = dirFrom(pmPage({ rows: [['Tekzal', 'Invited']], options: OTHERS }));
    expect(() => resolveControlledInvitesOnProgramPage(dir, SELF)).toThrow(ActingForAnotherOrgError);
    expect(() => resolveControlledInvitesOnProgramPage(dir, SELF)).toThrow(/tekzal/);
  });

  it("REFUSES when a partner shares the PM org's display name (ambiguity fails closed)", () => {
    const dir = dirFrom(
      pmPage({ rows: [['AI Demo Space', 'Invited']], options: [...OTHERS, ['ai-demo-space-2', 'AI Demo Space']] }),
    );
    expect(() => resolveControlledInvitesOnProgramPage(dir, SELF)).toThrow(/ai-demo-space-2/);
  });

  it('REFUSES when the self-invite sits beside an INVITED partner (the id could be either)', () => {
    const dir = dirFrom(
      pmPage({ rows: [['AI Demo Space', 'Invited'], ['Tekzal', 'Invited']], options: OTHERS }),
    );
    expect(() => resolveControlledInvitesOnProgramPage(dir, SELF)).toThrow(ActingForAnotherOrgError);
  });

  it('ALLOWS the self-invite beside a partner who has APPLIED (accepting them is already legitimate)', () => {
    const dir = dirFrom(
      pmPage({ rows: [['AI Demo Space', 'Invited'], ['Tekzal', 'Applied']], options: OTHERS }),
    );
    expect(resolveControlledInvitesOnProgramPage(dir, SELF)).toEqual(['ai-demo-space']);
  });

  it("REFUSES when the parsed rows don't match Connect's own application count", () => {
    const dir = dirFrom(pmPage({ rows: [['AI Demo Space', 'Invited']], options: OTHERS, invitedCounter: 2 }));
    expect(() => resolveControlledInvitesOnProgramPage(dir, SELF)).toThrow(/Connect counts 2/);
  });

  it('REFUSES without the directory or the page org name', () => {
    const html = pmPage({ rows: [['AI Demo Space', 'Invited']], options: OTHERS });
    expect(() => resolveControlledInvitesOnProgramPage({ ...dirFrom(html), other_orgs: [] }, SELF)).toThrow(
      /no org directory/,
    );
    expect(() => resolveControlledInvitesOnProgramPage(dirFrom(html, '<p>no form</p>'), SELF)).toThrow(
      /own display name/,
    );
  });

  it("a run-scoped override never makes a partner controlled", () => {
    const dir = dirFrom(pmPage({ rows: [['Tekzal', 'Invited']], options: OTHERS }));
    expect(() =>
      resolveControlledInvitesOnProgramPage(dir, { ...SELF, run_connect_orgs: 'tekzal' }),
    ).toThrow(ActingForAnotherOrgError);
  });
});

describe('the combined gate, self-managed (ace#3638)', () => {
  it("ALLOWS the PM org's self-application although its own /program/ page lists no Apply link", async () => {
    const out = await assertProgramApplicationAcceptable(args, SELF, {
      listReceived: async () => [], // the PM home: no network_manager_home Apply links
      listProgramApplications: async () => [{ organization: 'AI Demo Space', status: 'invited' }],
      readProgramApplicationDirectory: async () =>
        dirFrom(pmPage({ rows: [['AI Demo Space', 'Invited']], options: OTHERS })),
    });
    expect(out).toEqual({ basis: 'only-controlled-orgs-invited', organizations: ['ai-demo-space'] });
  });

  it('still REFUSES a partner at INVITED, naming why the controlled-org checks failed', async () => {
    const p = assertProgramApplicationAcceptable(args, SELF, {
      listReceived: async () => [],
      listProgramApplications: async () => [{ organization: 'Tekzal', status: 'invited' }],
      readProgramApplicationDirectory: async () => dirFrom(pmPage({ rows: [['Tekzal', 'Invited']], options: OTHERS })),
    });
    await expect(p).rejects.toThrow(PartnerHasNotAppliedError);
    await expect(p).rejects.toThrow(/Tekzal=invited/);
    await expect(p).rejects.toThrow(/an org ACE does not control \(tekzal\)/);
  });

  it('a directory read failure falls through to the status check (fails closed for an INVITED partner)', async () => {
    const p = assertProgramApplicationAcceptable(args, SELF, {
      listReceived: async () => [],
      listProgramApplications: async () => [{ organization: 'Tekzal', status: 'invited' }],
      readProgramApplicationDirectory: async () => {
        throw new Error('HTTP 500 at /a/ai-demo-space/organization/');
      },
    });
    await expect(p).rejects.toThrow(PartnerHasNotAppliedError);
    await expect(p).rejects.toThrow(/HTTP 500/);
  });
});

describe('acceptProgramApplicationGated — the atom body (ace#3638)', () => {
  function fakeClient(dir: ProgramApplicationDirectory, rows: Array<{ organization: string; status: string }>) {
    const accepted: unknown[] = [];
    const c = {
      listReceivedInvitations: async () => ({ invitations: [] }),
      listInvites: async () => ({ invites: rows.map((r) => ({ id: '', program_id: PROG, ...r })) }),
      getProgramApplicationDirectory: async () => dir,
      acceptProgramApplication: async (a: typeof args) => {
        accepted.push(a);
        return { program_application_id: a.application_id, program: a.program_id, organization: 'ai-demo-space', status: 'accepted' as const };
      },
    } as unknown as ConnectClient;
    return { c, accepted };
  }

  it('accepts the self-application and reports the basis', async () => {
    const { c, accepted } = fakeClient(dirFrom(pmPage({ rows: [['AI Demo Space', 'Invited']], options: OTHERS })), [
      { organization: 'AI Demo Space', status: 'invited' },
    ]);
    const out = await acceptProgramApplicationGated(c, args, SELF);
    expect(accepted).toEqual([args]);
    expect(out.status).toBe('accepted');
    expect(out.accept_basis).toEqual({ basis: 'only-controlled-orgs-invited', organizations: ['ai-demo-space'] });
  });

  it('never calls accept for an INVITED partner', async () => {
    const { c, accepted } = fakeClient(dirFrom(pmPage({ rows: [['Tekzal', 'Invited']], options: OTHERS })), [
      { organization: 'Tekzal', status: 'invited' },
    ]);
    await expect(acceptProgramApplicationGated(c, args, SELF)).rejects.toThrow(PartnerHasNotAppliedError);
    expect(accepted).toEqual([]);
  });
});
