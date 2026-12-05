/**
 * The Connect organizations this ACE instance acts in — resolved in ONE place.
 *
 * ACE runs Connect on a program-manager / network-manager model (CLAUDE.md
 * § Phases): the PM org creates the program; an NM org accepts the program
 * invite and holds the opportunity. With an NM org configured, Phase 4's
 * build/QA opportunity is itself held by that (ACE-controlled) NM org, so every
 * run exercises the real flow; the partner LLO's opportunity is still created
 * later, in Phase 9. Which orgs those are is a property of the
 * INSTANCE, not of ACE — another deployment will use its own. Until
 * 2026-09-26 every skill named the PM org as a literal, so there was no way
 * for an instance to say "use mine".
 *
 * Configuration (both optional, read from the installed `.env`):
 *
 *   ACE_CONNECT_PM_ORG   PM org slug. Unset → the legacy default below, so an
 *                        install that has never set it keeps working exactly
 *                        as before.
 *   ACE_CONNECT_NM_ORG   NM org slug. Unset → `null` (not configured). When
 *                        set, Phase 4 runs the REAL PM→NM flow: the PM org
 *                        invites the NM org to the program, the application is
 *                        accepted, and the run's opportunity is created HELD BY
 *                        the NM org (`phase4Orgs` below). Unset keeps the legacy
 *                        self-managed shape (opportunity held by the PM org).
 *   ACE_CONNECT_LLO_ORG  The ACE-OWNED winner org: a Connect org ace@ belongs
 *                        to that plays the awarded LLO when a run asks for the
 *                        optional `ace_winner` step (spec
 *                        docs/superpowers/specs/2026-10-18-optional-labs-e2e-steps.md
 *                        § C). Unset → `null`; only a run requesting
 *                        `ace_winner` needs it (`/ace:doctor --preflight`
 *                        WARNs). It must differ from both the PM and the NM org:
 *                        the award, the procurement and the winner's labs org
 *                        all key on it, and a winner that IS the programme
 *                        would award the call to its own owner (labs refuses
 *                        "a response from their own side").
 *
 * None of the three keys is in ACE's Canopy vault, so `bin/ace-setup --force-env`
 * treats them as local-only keys and preserves them across every re-fill — the
 * per-instance value survives re-setup and the vault never overrides it. See `playbook/integrations/connect-api.md
 * § Which Connect orgs ACE acts in`.
 *
 * A run that targets an ace-web WORKSPACE other than the instance default
 * (`/ace:run <ws>/<opp>`) does not use these keys at all: its orgs come from
 * that opp's tenancy via `connectOrgsFromTenancy` below (resolved by
 * `lib/run-workspace.ts`), and a tenancy with no PM org is an error, never a
 * fallback to the instance's orgs.
 *
 * An existing opp's program: `opp.yaml.connect.program` records the program's
 * own org (its URL is `/a/<org>/program/...`). That recorded org is CHECKED,
 * not obeyed (ace#3128): `resolveReusedProgramOrg` reuses the program only when
 * its org IS the run's resolved PM org (and the session's bound tenancy PM
 * org, when known), and otherwise halts with `CONNECT_PROGRAM_ORG_CONFLICT`.
 * Until ace#3128 the recorded org silently overrode the PM org, so an opp
 * whose program sat in an org outside its tenancy ran every program and
 * verification-flag write there.
 *
 * *Enforced:* `test/lib/connect-orgs.test.ts` (resolution),
 * `test/skills/no-hardcoded-connect-org.test.ts` (this file is the only place
 * the legacy slug may appear as a live value).
 */

/** The PM org every ACE install used before orgs were configurable. */
export const LEGACY_DEFAULT_PM_ORG = 'ai-demo-space';

export const PM_ORG_ENV = 'ACE_CONNECT_PM_ORG';
export const NM_ORG_ENV = 'ACE_CONNECT_NM_ORG';
export const LLO_ORG_ENV = 'ACE_CONNECT_LLO_ORG';

export interface ConnectOrgs {
  /** Slug of the program-manager org (always set — legacy default when unconfigured). */
  pm_org: string;
  /** Slug of the network-manager org, or null when this instance has not configured one. */
  nm_org: string | null;
  /** Slug of the ACE-owned winner org (the optional `ace_winner` step), or null when not configured. */
  llo_org: string | null;
  source: {
    pm_org: 'env' | 'legacy-default' | 'tenancy';
    nm_org: 'env' | 'unset' | 'tenancy';
    llo_org: 'env' | 'unset';
  };
}

export class ConnectOrgConfigError extends Error {
  constructor(
    readonly key: string,
    readonly value: string,
    reason: string,
  ) {
    super(`${key}=${JSON.stringify(value)} is not a usable Connect org slug: ${reason}`);
    this.name = 'ConnectOrgConfigError';
  }
}

// A Connect org slug is the `<org>` path segment of `/a/<org>/...`. We only
// refuse what could never be that segment (a pasted URL, a path, whitespace,
// quotes) — we do not guess at Connect's own slug rules beyond that.
const SLUG = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

function read(env: Record<string, string | undefined>, key: string): string | null {
  const raw = env[key];
  if (raw === undefined) return null;
  const v = raw.trim().replace(/^['"]|['"]$/g, '');
  if (v === '') return null;
  if (!SLUG.test(v)) {
    throw new ConnectOrgConfigError(
      key,
      v,
      v.includes('/') ? 'use the slug from the URL path (the part after /a/), not a URL or path' : 'expected letters, digits, "-" or "_"',
    );
  }
  return v;
}

/**
 * Resolve the configured Connect orgs from an environment map. Pure: pass
 * `process.env`, or a map built from the installed `.env` file.
 *
 * Throws `ConnectOrgConfigError` on a value that cannot be an org slug — a
 * misconfiguration fails loud here rather than as a 404 three phases later.
 */
export function resolveConnectOrgs(env: Record<string, string | undefined>): ConnectOrgs {
  const pm = read(env, PM_ORG_ENV);
  const nm = read(env, NM_ORG_ENV);
  const llo = readLloOrg(env, pm ?? LEGACY_DEFAULT_PM_ORG, nm);
  return {
    pm_org: pm ?? LEGACY_DEFAULT_PM_ORG,
    nm_org: nm,
    llo_org: llo,
    source: {
      pm_org: pm ? 'env' : 'legacy-default',
      nm_org: nm ? 'env' : 'unset',
      llo_org: llo ? 'env' : 'unset',
    },
  };
}

/**
 * Read `ACE_CONNECT_LLO_ORG`, refusing a value equal to the PM or NM org. The
 * winner org is the one a seeded response is bound to and the award goes to;
 * labs refuses an award to "a response from their own side", and a winner that
 * is also the holding org would make the build/QA opportunity and the awarded
 * LLO indistinguishable. Fails loud here rather than at award time.
 */
export function readLloOrg(env: Record<string, string | undefined>, pm: string, nm: string | null): string | null {
  const llo = read(env, LLO_ORG_ENV);
  if (llo === null) return null;
  if (llo === pm) {
    throw new ConnectOrgConfigError(LLO_ORG_ENV, llo, `it is the PM org (${PM_ORG_ENV}); the winner org must be a distinct org`);
  }
  if (nm !== null && llo === nm) {
    throw new ConnectOrgConfigError(LLO_ORG_ENV, llo, `it is the NM org (${NM_ORG_ENV}); the winner org must be a distinct org`);
  }
  return llo;
}

/**
 * The Connect orgs a RUN acts in when it targets an ace-web workspace whose opp
 * tenancy names them (`GET /api/w/<ws>/opps/<opp>/tenancy` → `tenancy`,
 * resolved by `lib/run-workspace.ts`). The tenancy's `connect_pm_org` is the
 * program org and `connect_holding_org` the org that holds the opportunity —
 * exactly the `pm_org` / `nm_org` pair `phase4Orgs` takes, so a workspace run
 * runs the same PM→NM flow in the partner's own orgs.
 *
 * This is the ONLY other way an org slug enters ACE besides `.env`, and it
 * lives here so this file stays the sole resolver. Throws
 * `ConnectOrgConfigError` when the tenancy names no PM org — a partner run
 * must never fall back to the instance's (shared) orgs.
 */
/**
 * Extra orgs this INSTANCE controls, beyond the configured PM/NM pair.
 * Comma-separated slugs. Machine config only — see `aceControlledOrgs`.
 */
export const CONTROLLED_ORGS_ENV = 'ACE_CONNECT_CONTROLLED_ORGS';

/** Raised when ACE is about to take an action that belongs to another organisation. */
export class ActingForAnotherOrgError extends Error {
  constructor(
    readonly org: string | null,
    readonly controlled: string[],
    readonly detail?: string,
  ) {
    super(
      org === null
        ? 'Refusing to accept a program application: ACE could not show that the application belongs ' +
          `to an organisation it controls (controlled orgs: ${controlled.length ? controlled.join(', ') : 'none configured'}), ` +
          'and accepting is the invited organisation\'s action to take. ACE looks for the application on each ' +
          'controlled org\'s OWN programme page (/a/<org>/program/), where Connect lists only the invitations ' +
          'addressed to that org, and only while they are still INVITED. Not found there means it belongs to an ' +
          'org ACE does not control (wait for the partner to accept), it is no longer INVITED, or the application ' +
          'is the programme org\'s own (self-managed — that page renders the PM view, which lists no application ids).' +
          (detail ? ` ${detail}` : '') +
          ' See dimagi-internal/ace#2954, #3009.'
        : `Refusing to accept the program application for organisation ${JSON.stringify(org)}: ` +
          `ACE does not control it (controlled orgs: ${controlled.length ? controlled.join(', ') : 'none configured'}). ` +
          'Accepting an invitation is the INVITED organisation\'s action, not the programme owner\'s. ' +
          'Connect\'s API permits it — ProgramApplicationAcceptView only checks that the caller is an admin ' +
          'of the PROGRAMME\'s org, and accepts from status INVITED — which is exactly why ACE refuses here. ' +
          'Wait for the partner to accept; the opportunity cannot be created until they do, and Connect ' +
          'enforces that itself. See dimagi-internal/ace#2954.',
    );
    this.name = 'ActingForAnotherOrgError';
  }
}

/**
 * The orgs ACE may ACT AS — not merely the orgs an opportunity may touch.
 *
 * Deliberately derived from the ENVIRONMENT ONLY (`ACE_CONNECT_PM_ORG`,
 * `ACE_CONNECT_NM_ORG`, `ACE_CONNECT_CONTROLLED_ORGS`) and never from a
 * run-scoped override such as `run_state.run_connect_orgs`. That asymmetry IS
 * the control: on tekzal/20261013-2314 an operator override legitimately named
 * a real partner org as the network manager, and because nothing distinguished
 * "this opp may involve tekzal" from "ACE may act as tekzal", ACE accepted a
 * programme invitation on that partner's behalf. A run must be able to widen
 * the first and must never be able to widen the second.
 *
 * Note this is a different question from the tenancy guard's. Tenancy asks
 * WHICH ORGS THIS OPP MAY TOUCH (scope); this asks WHOSE ACTION THIS IS
 * (authority). A partner is legitimately in tenancy and still must act for
 * itself, so a scope guard structurally cannot enforce this.
 */
export function aceControlledOrgs(env: Record<string, string | undefined>): string[] {
  const out = new Set<string>();
  const pm = read(env, PM_ORG_ENV);
  out.add(pm ?? LEGACY_DEFAULT_PM_ORG);
  const nm = read(env, NM_ORG_ENV);
  if (nm) out.add(nm);
  // The winner org is ACE-owned by definition (ace@ is a member), so ACE may
  // act as it — e.g. accept the program invitation addressed to it.
  const llo = read(env, LLO_ORG_ENV);
  if (llo) out.add(llo);
  const extra = env[CONTROLLED_ORGS_ENV];
  if (extra) {
    for (const part of extra.split(',')) {
      const v = part.trim().replace(/^['"]|['"]$/g, '');
      if (v && SLUG.test(v)) out.add(v);
    }
  }
  return [...out].sort();
}

/**
 * Throw unless `applicationOrg` is an org ACE controls.
 *
 * FAILS CLOSED: a null/unknown org refuses rather than proceeding, because the
 * action is irreversible — `ProgramApplicationAcceptView` has no transition out
 * of ACCEPTED, so a wrong accept cannot be undone through the API.
 */
export function assertAcceptingForSelf(
  applicationOrg: string | null | undefined,
  env: Record<string, string | undefined>,
): void {
  const controlled = aceControlledOrgs(env);
  const org = applicationOrg?.trim() || null;
  if (org === null || !controlled.includes(org)) {
    throw new ActingForAnotherOrgError(org, controlled);
  }
}

/** An invitation as the INVITED org's own programme page lists it. */
export interface ReceivedInvitation {
  organization: string;
  program_id: string;
  application_id: string;
}

const UUID = '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}';

/**
 * Parse the invitations an org's OWN programme page (`GET /a/<org>/program/`)
 * lists as addressed to it.
 *
 * Source of truth (dimagi/commcare-connect): for an org that is not a
 * programme manager, `program_home` renders `network_manager_home`, whose
 * queryset is `Program.objects.filter(programapplication__organization=org)`
 * annotated with that application's `program_application_id`. `nm_home.html`
 * renders, for each `status == 'invited'` row viewed by an org admin, an Apply
 * button whose `hx-post` is
 * `{% url "program:apply_or_decline_application" request.org.slug program.program_id program.application_program_application_id "apply" %}`
 * i.e. `/a/<org>/program/<program_id>/application/<application_id>/apply/`.
 *
 * So an application id appearing in THAT url on THAT org's page is Connect's
 * own statement that the application belongs to the org. Only URLs whose org
 * segment equals `orgSlug` are returned — a link naming another org proves
 * nothing about this one.
 *
 * Observed live 2026-10-16 (ace#3009): `/a/ace-nm-org/program/` rendered
 * `/a/ace-nm-org/program/b628a35f-be8f-469f-83ab-1b14bf469976/application/da8c184e-735c-4fb5-aa2b-5a2567558a45/apply/`
 * while `connect_list_invites` returned `[]` at both orgs.
 */
export function parseReceivedInvitations(html: string, orgSlug: string): ReceivedInvitation[] {
  const re = new RegExp(`/a/([A-Za-z0-9_-]+)/program/(${UUID})/application/(${UUID})/apply/`, 'g');
  const out: ReceivedInvitation[] = [];
  const seen = new Set<string>();
  for (const m of html.matchAll(re)) {
    if (m[1] !== orgSlug) continue;
    const key = `${m[2]}/${m[3]}`.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ organization: orgSlug, program_id: m[2].toLowerCase(), application_id: m[3].toLowerCase() });
  }
  return out;
}

/**
 * Resolve WHICH ACE-controlled org a programme application belongs to — or
 * refuse (ace#3009, keeping ace#2954's property).
 *
 * #2954's gate asked `connect_list_invites` (the PM org's page) whose
 * application it was. That read is blind — it returns `[]` even for a live
 * invite — so the gate failed closed on EVERY accept, ACE's own NM org
 * included. This asks the authoritative side instead: each org ACE controls
 * (environment only, `aceControlledOrgs`) is read on its OWN programme page,
 * which Connect scopes to invitations addressed to that org (see
 * `parseReceivedInvitations`). The application is accepted only if it is
 * found there.
 *
 * The safety property holds by construction: only controlled orgs are ever
 * looked at, so a partner's application can never be "found", and no caller
 * argument names the subject org. Any read failure counts as not-found
 * (fails closed). Returns the owning org slug.
 */
export async function resolveControlledApplicationOrg(
  args: { program_id: string; application_id: string },
  env: Record<string, string | undefined>,
  listReceived: (org: string) => Promise<ReceivedInvitation[]>,
): Promise<string> {
  const controlled = aceControlledOrgs(env);
  const programId = args.program_id.trim().toLowerCase();
  const appId = args.application_id.trim().toLowerCase();
  const errors: string[] = [];
  for (const org of controlled) {
    let rows: ReceivedInvitation[];
    try {
      rows = await listReceived(org);
    } catch (e) {
      errors.push(`${org}: ${(e as Error).message}`);
      continue;
    }
    const hit = rows.find(
      (r) => r.organization === org && r.program_id === programId && r.application_id === appId,
    );
    if (hit) {
      assertAcceptingForSelf(hit.organization, env);
      return hit.organization;
    }
  }
  throw new ActingForAnotherOrgError(
    null,
    controlled,
    errors.length ? `Reads that failed (counted as not found): ${errors.join('; ')}.` : undefined,
  );
}

/** One application row as the PM org's programme page lists it (`parseInvitesList`). */
export interface ProgramApplicationRow {
  organization: string;
  status: string;
  id?: string;
}

/**
 * Raised when the application belongs to an org ACE does not control and the
 * PM page shows the partner has NOT yet accepted their invitation (no row is
 * APPLIED) — the tekzal/20261013-2314 case.
 */
export class PartnerHasNotAppliedError extends Error {
  constructor(
    readonly observed: ProgramApplicationRow[],
    readonly controlled: string[],
    readonly detail: string[] = [],
  ) {
    const seen = observed.map((o) => `${o.organization}=${o.status}`).join(', ');
    super(
      'Refusing to accept the program application: it is not on the programme page of any org ACE ' +
        `controls (${controlled.length ? controlled.join(', ') : 'none configured'}), so it is a partner's, ` +
        `and no application on the programme is APPLIED (observed: ${seen}). ` +
        'Connect models this in two steps — the PM invites an org (INVITED), the ORG accepts the ' +
        'invitation themselves (APPLIED), and only then does the PM accept the application ' +
        '(ACCEPTED). ProgramApplicationAcceptView also accepts straight from INVITED, which would skip ' +
        "the partner's step — what happened on tekzal/20261013-2314, with no undo. " +
        'Remedy: wait for the partner to accept the invitation in Connect, then retry; the PM accept ' +
        'is legitimate once their row reads APPLIED. See dimagi-internal/ace#2954.' +
        (detail.length ? ` Why the controlled-org checks did not pass: ${detail.join('; ')}` : ''),
    );
    this.name = 'PartnerHasNotAppliedError';
  }
}

/**
 * Raised when NEITHER check can be established: the application is not found
 * on a controlled org's page and the PM page yields no readable application
 * rows. Fails closed because the accept is irreversible.
 */
export class ApplicationAcceptUnverifiableError extends Error {
  constructor(
    readonly controlled: string[],
    readonly detail: string[],
  ) {
    super(
      'Refusing to accept the program application: ACE could establish neither that it belongs to an ' +
        `org ACE controls (${controlled.length ? controlled.join(', ') : 'none configured'}; looked for it on ` +
        "each one's own /a/<org>/program/ page) nor that the partner has accepted their invitation (the PM " +
        "org's programme page yielded no readable application rows). The accept is irreversible, so this " +
        'fails closed. Remedy: if the application is a partner\'s, wait for the partner to accept the ' +
        'invitation in Connect, then retry; otherwise check the Connect session and that program_id is right.' +
        (detail.length ? ` Detail: ${detail.join('; ')}.` : '') +
        ' See dimagi-internal/ace#2954, #3009.',
    );
    this.name = 'ApplicationAcceptUnverifiableError';
  }
}

/**
 * The status half of the gate: throw unless some row is APPLIED.
 *
 * Residual, stated rather than hidden: this asks whether SOME application on
 * the programme is acceptable, not whether the SPECIFIC one being accepted is —
 * the PM page's rows carry integer ids while the atom takes a UUID, and the
 * live markup offers no join between them. ACE's flow is one partner per
 * programme, so the two coincide; on a multi-partner programme where org A has
 * applied and org B is still invited, an accept aimed at B would not be caught.
 */
export function assertApplicationIsAcceptable(
  rows: ProgramApplicationRow[],
  controlled: string[] = [],
  detail: string[] = [],
): void {
  if (!rows.some((r) => r.status === 'applied')) {
    throw new PartnerHasNotAppliedError(rows, controlled, detail);
  }
}

/**
 * What the PROGRAMME org's own programme page (`GET /a/<org>/program/`, the
 * PM home) says about who is on one programme, plus the directory needed to
 * name them. Read by `PlaywrightBackend.getProgramApplicationDirectory`.
 *
 * Source of truth (dimagi/commcare-connect `program_manager_home` +
 * `templates/program/pm_home.html`):
 *  - `rows`: one per `ProgramApplication` on the programme, rendered as
 *    `application.organization.name` (display name, NOT unique in Connect)
 *    with a status badge. Names here are entity-decoded.
 *  - `total_applications`: the card's "Invited" counter, which is
 *    `Count("programapplication")` over every status — the integrity check
 *    that the row parser dropped nothing.
 *  - `other_orgs`: the card's invite `<select name="organization">`, rendered
 *    from `Organization.objects.exclude(pk=org.pk)` as
 *    `<option value="{{ org.slug }}">{{ org.name }}</option>` — EVERY Connect
 *    org except the page org, slug and display name together.
 *  - `page_org.name`: the page org's own display name, from the `name` input
 *    of its Organization Home form (`/a/<org>/organization/`).
 *
 * `other_orgs` ∪ `page_org` is therefore the complete slug↔name directory,
 * which is what lets a display name on a row be resolved to EVERY slug it
 * could mean — not guessed to one.
 */
export interface ProgramApplicationDirectory {
  rows: ProgramApplicationRow[];
  total_applications: number | null;
  page_org: { slug: string; name: string | null };
  other_orgs: Array<{ slug: string; name: string }>;
}

/** Every org slug whose Connect display name is `name` (exact, trimmed). */
export function slugsForDisplayName(name: string, dir: ProgramApplicationDirectory): string[] {
  const want = name.trim();
  const out = new Set<string>();
  if (dir.page_org.name !== null && dir.page_org.name.trim() === want) out.add(dir.page_org.slug);
  for (const o of dir.other_orgs) if (o.name.trim() === want) out.add(o.slug);
  return [...out].sort();
}

/**
 * The self-managed case of the accept gate (ace#3638): resolve the
 * programme's INVITED applications on the PM page, and allow only when every
 * one of them belongs to an org ACE controls.
 *
 * Why this is needed: `resolveControlledApplicationOrg` reads a controlled
 * org's own `/program/` page, which Connect renders as `network_manager_home`
 * only for an org that is NOT a programme manager. When the PM org invites
 * ITSELF (self-managed Phase 4, `nm_org` unset), its `/program/` page is the PM
 * home, which carries no Apply link, so the PM org's own invitation could never
 * be found there and the gate refused every self-managed accept.
 *
 * Why it keeps ace#2954's property (never accept on a partner's behalf):
 *  - Connect's accept is scoped to the programme
 *    (`get_object_or_404(ProgramApplication, program=program, program_application_id=…)`)
 *    and accepts only from INVITED or APPLIED, so whatever application id is
 *    passed, the row it accepts is one of this programme's INVITED/APPLIED
 *    rows. An APPLIED partner row is already acceptable (the partner acted).
 *  - So the only harmful target is a non-controlled org's INVITED row. This
 *    refuses if ANY invited row could be one: each row's display name is
 *    resolved against the complete directory to EVERY slug carrying that name,
 *    and a single non-controlled slug among them (a partner sharing a
 *    controlled org's name) refuses. Display names are not unique in Connect;
 *    ambiguity fails closed.
 *  - The row read must be complete: parsed rows must equal Connect's own
 *    application count on the card, or this refuses.
 *
 * Throws `ActingForAnotherOrgError(null, …)` with the reason; returns the
 * controlled slugs the INVITED rows resolve to.
 */
export function resolveControlledInvitesOnProgramPage(
  dir: ProgramApplicationDirectory,
  env: Record<string, string | undefined>,
): string[] {
  const controlled = aceControlledOrgs(env);
  const refuse = (why: string): never => {
    throw new ActingForAnotherOrgError(null, controlled, `PM programme page: ${why}.`);
  };
  if (dir.page_org.name === null) refuse(`could not read ${dir.page_org.slug}'s own display name`);
  if (dir.other_orgs.length === 0) refuse('no org directory (invite selector) rendered on the programme card');
  if (dir.total_applications === null) refuse('no application count rendered on the programme card');
  if (dir.rows.length !== dir.total_applications) {
    refuse(`parsed ${dir.rows.length} application row(s) but Connect counts ${dir.total_applications}`);
  }
  const invited = dir.rows.filter((r) => r.status === 'invited');
  if (invited.length === 0) refuse('no application on the programme is INVITED');
  const owners = new Set<string>();
  for (const row of invited) {
    const slugs = slugsForDisplayName(row.organization, dir);
    if (slugs.length === 0) refuse(`INVITED row ${JSON.stringify(row.organization)} matches no Connect org name`);
    const foreign = slugs.filter((s) => !controlled.includes(s));
    if (foreign.length) {
      refuse(
        `INVITED row ${JSON.stringify(row.organization)} is, or shares its name with, an org ACE does not ` +
          `control (${foreign.join(', ')})`,
      );
    }
    for (const s of slugs) owners.add(s);
  }
  return [...owners].sort();
}

export type AcceptBasis =
  | { basis: 'ace-controlled-org'; organization: string }
  | { basis: 'only-controlled-orgs-invited'; organizations: string[] }
  | { basis: 'partner-applied'; organization: string };

/**
 * The gate on `connect_accept_program_application` (ace#2954, operator rule
 * 2026-10-16). It must serve BOTH internal testing and real partners, and
 * refuse only the one harmful case:
 *
 *   ALLOW  the application belongs to an ACE-controlled org (internal testing:
 *          ACE's own NM org). ACE has no "apply" step, so this application sits
 *          at INVITED and the PM accepts from INVITED. Established by
 *          `resolveControlledApplicationOrg` — found on a controlled org's own
 *          programme page.
 *   ALLOW  every INVITED application on the programme belongs to an
 *          ACE-controlled org, resolved on the PM page against the complete
 *          slug↔name directory (`resolveControlledInvitesOnProgramPage`). This
 *          is the self-managed case (ace#3638): the PM org invited ITSELF, and
 *          a PM org's own /program/ page has no Apply link to be found by.
 *   ALLOW  the partner has already acted: a row on the PM page is APPLIED. The
 *          PM accept is then the programme manager's legitimate final step.
 *   REFUSE a non-controlled org whose application is still INVITED — the
 *          tekzal/20261013-2314 incident, where ACE accepted on a real
 *          partner's behalf and skipped them (`PartnerHasNotAppliedError`).
 *   REFUSE when neither check can be established (`ApplicationAcceptUnverifiableError`).
 *          Fails closed: `ProgramApplicationAcceptView` has no transition out of
 *          ACCEPTED.
 *
 * Neither check alone is right. Status-only refuses every internal-testing run
 * (ACE's own org never applies); ownership-only refuses the PM's legitimate
 * accept after a real partner applied. Residual: the status half asks about
 * SOME application, not the specific one — see `assertApplicationIsAcceptable`.
 */
export async function assertProgramApplicationAcceptable(
  args: { program_id: string; application_id: string },
  env: Record<string, string | undefined>,
  reads: {
    listReceived: (org: string) => Promise<ReceivedInvitation[]>;
    listProgramApplications: () => Promise<ProgramApplicationRow[]>;
    /** The PM page's application rows + org directory (ace#3638, self-managed). */
    readProgramApplicationDirectory?: () => Promise<ProgramApplicationDirectory>;
  },
): Promise<AcceptBasis> {
  const controlled = aceControlledOrgs(env);
  const detail: string[] = [];
  try {
    const org = await resolveControlledApplicationOrg(args, env, reads.listReceived);
    return { basis: 'ace-controlled-org', organization: org };
  } catch (e) {
    if (!(e instanceof ActingForAnotherOrgError)) throw e;
    detail.push('not found on any controlled org\'s programme page');
  }
  if (reads.readProgramApplicationDirectory) {
    try {
      const organizations = resolveControlledInvitesOnProgramPage(
        await reads.readProgramApplicationDirectory(),
        env,
      );
      return { basis: 'only-controlled-orgs-invited', organizations };
    } catch (e) {
      // Any failure here (refusal or read error) falls through to the
      // partner-applied check, which refuses an INVITED partner itself.
      detail.push(e instanceof ActingForAnotherOrgError && e.detail ? e.detail : `PM programme page read failed: ${(e as Error).message}`);
    }
  }
  let rows: ProgramApplicationRow[] = [];
  try {
    rows = await reads.listProgramApplications();
  } catch (e) {
    detail.push(`PM programme page read failed: ${(e as Error).message}`);
  }
  if (rows.length === 0) throw new ApplicationAcceptUnverifiableError(controlled, detail);
  assertApplicationIsAcceptable(rows, controlled, detail);
  const applied = rows.find((r) => r.status === 'applied')!;
  return { basis: 'partner-applied', organization: applied.organization };
}

export function connectOrgsFromTenancy(tenancy: {
  connect_pm_org?: string | null;
  connect_holding_org?: string | null;
}): ConnectOrgs {
  const env = {
    [PM_ORG_ENV]: tenancy.connect_pm_org ?? undefined,
    [NM_ORG_ENV]: tenancy.connect_holding_org ?? undefined,
  };
  let pm: string | null;
  let nm: string | null;
  try {
    pm = read(env, PM_ORG_ENV);
    nm = read(env, NM_ORG_ENV);
  } catch (e) {
    if (e instanceof ConnectOrgConfigError) {
      const field = e.key === PM_ORG_ENV ? 'tenancy.connect_pm_org' : 'tenancy.connect_holding_org';
      throw new ConnectOrgConfigError(field, e.value, e.message.replace(/^.*?: /, ''));
    }
    throw e;
  }
  if (!pm) {
    throw new ConnectOrgConfigError('tenancy.connect_pm_org', '', 'the workspace tenancy names no Connect PM org');
  }
  // A tenancy names no winner org: the ACE-owned winner is instance
  // configuration, never a partner workspace's.
  return {
    pm_org: pm,
    nm_org: nm,
    llo_org: null,
    source: { pm_org: 'tenancy', nm_org: nm ? 'tenancy' : 'unset', llo_org: 'unset' },
  };
}

/**
 * Which orgs Phase 4 acts in, derived from the configured orgs.
 *
 * - `pm-nm` (nm_org configured): the program lives in the PM org, the PM org
 *   invites the NM org, the application is accepted, and the opportunity is
 *   created with `target_organization_slug = nm_org` — HELD by the NM org.
 *   Verification rules are then set at the PM org's URL: Connect's
 *   verification-rules page is PM-only and serves only when request org !=
 *   holding org (ace#2419; observed spark-facilitator/20260925-1536, proved
 *   live 2026-09-26 on probe opportunity 7bfcb845-015c-416a-a200-9795c68dfc55).
 * - `self-managed` (nm_org unset): legacy — the PM org holds its own
 *   opportunity, and verification rules cannot be set (ace#2419).
 */
export interface Phase4Orgs {
  mode: 'pm-nm' | 'self-managed';
  /** Org that owns the program; the org whose URL every PM-only surface needs. */
  pm_org: string;
  /** Org the opportunity is created under (`target_organization_slug`). */
  holding_org: string;
  /** True iff Connect will serve the PM-only verification-rules page for this opp. */
  verification_rules_settable: boolean;
}

/**
 * Raised when a REUSED program's recorded org is not the run's PM org
 * (ace#3128). Sibling of `run-workspace.ts`'s `CONNECT_ORG_CONFLICT` (ace#2919):
 * that one is `.env` vs tenancy, this one is `opp.yaml`'s recorded program vs
 * the resolved PM org. Halting is the only safe answer — the program's org is
 * where every program write and verification-flag write would land, and the
 * opportunity's holding org is create-time only.
 */
export class ConnectProgramOrgConflictError extends Error {
  readonly code = 'CONNECT_PROGRAM_ORG_CONFLICT' as const;
  constructor(
    readonly program_org: string,
    readonly pm_org: string,
    readonly against: 'pm_org' | 'tenancy.connect_pm_org',
    readonly remediation: string,
  ) {
    super(
      `CONNECT_PROGRAM_ORG_CONFLICT: the reused Connect program is recorded in org ${JSON.stringify(program_org)} ` +
        `but this run's ${against === 'pm_org' ? 'resolved PM org (connect_orgs.pm_org)' : "bound tenancy's connect_pm_org"} ` +
        `is ${JSON.stringify(pm_org)}. Reusing it would run every program and verification-flag write in an org ` +
        'outside the opp\'s tenancy, so the run halts rather than pick one. Remedy: ' + remediation,
    );
    this.name = 'ConnectProgramOrgConflictError';
  }
}

/** The `<org>` segment of a recorded program URL (`.../a/<org>/program/<id>/`), or null. */
export function programOrgFromUrl(url: string | null | undefined): string | null {
  if (typeof url !== 'string') return null;
  const m = url.match(/\/a\/([^/?#]+)\/program\//);
  if (!m) return null;
  return SLUG.test(m[1]) ? m[1] : null;
}

export type ReusedProgramOrg =
  /** Recorded org equals the PM org (and the bound tenancy's): reuse in it. */
  | { decision: 'reuse'; org: string; recorded_org: string }
  /**
   * Nothing usable is recorded (no `opp.yaml.connect.program.url`, or a URL
   * with no `/a/<org>/program/` segment). The program's org is UNKNOWN, so it
   * is never inferred: reuse is attempted only in the PM org, and the caller
   * must prove the program is there with a live read scoped to that org
   * (`connect_get_program({organization_slug: org, program_id})`) before using
   * it — any failure of that read halts. The live read is the authority, not
   * a guess at where the program lives.
   */
  | { decision: 'verify-live'; org: string; recorded_org: null };

/**
 * The reuse-path org resolver (ace#3128): which org a reused program is used in, or a throw. `recorded` is
 * `opp.yaml.connect.program.url` (or the bare org slug); `pm_org` is the run's
 * resolved `connect_orgs.pm_org` (from `run_workspace`, which already checked
 * `.env` against the tenancy — ace#2919); `tenancy_pm_org` is the session's
 * bound tenancy (`bin/ace-bind --show` → `connect_pm_org`) when one is bound.
 *
 * match → reuse; mismatch with either → `ConnectProgramOrgConflictError`;
 * nothing recorded → `verify-live` in the PM org (never inferred).
 */
export function resolveReusedProgramOrg(input: {
  recorded: string | null | undefined;
  pm_org: string;
  tenancy_pm_org?: string | null;
}): ReusedProgramOrg {
  const raw = typeof input.recorded === 'string' ? input.recorded.trim() : '';
  const recorded = raw.includes('/') ? programOrgFromUrl(raw) : raw !== '' && SLUG.test(raw) ? raw : null;
  const pm = input.pm_org.trim();
  const tPm = typeof input.tenancy_pm_org === 'string' && input.tenancy_pm_org.trim() !== '' ? input.tenancy_pm_org.trim() : null;
  const fix =
    `either clear opp.yaml.connect.program so this run creates a fresh program in ${pm}, ` +
    `or, if the program's org is right, add it to the opp's tenancy on ace-web (an owner PATCHes ` +
    '/api/w/<ws>/opps/<opp>/tenancy connect_pm_org) and re-run so connect_orgs resolves to it.';
  // The org the program would be used in: the recorded one, or (nothing
  // recorded) the PM org the live read will be scoped to.
  const used = recorded ?? pm;
  if (recorded !== null && recorded !== pm) throw new ConnectProgramOrgConflictError(recorded, pm, 'pm_org', fix);
  if (tPm !== null && used !== tPm) {
    throw new ConnectProgramOrgConflictError(used, tPm, 'tenancy.connect_pm_org',
      `the run's resolved PM org (${pm}) disagrees with the session's bound tenancy (${tPm}); ` +
        're-resolve run_workspace (scripts/resolve-run-workspace.ts) and re-bind (bin/ace-bind) so they agree, then ' + fix);
  }
  if (recorded === null) return { decision: 'verify-live', org: pm, recorded_org: null };
  return { decision: 'reuse', org: recorded, recorded_org: recorded };
}

/**
 * `program_org` is a REUSED program's recorded org. It is checked, never
 * obeyed: anything other than `orgs.pm_org` throws
 * `ConnectProgramOrgConflictError` (ace#3128) — see `resolveReusedProgramOrg`.
 */
export function phase4Orgs(orgs: Pick<ConnectOrgs, 'pm_org' | 'nm_org'>, program_org?: string | null): Phase4Orgs {
  const pm = program_org && program_org.trim() !== '' ? resolveReusedProgramOrg({ recorded: program_org, pm_org: orgs.pm_org }).org : orgs.pm_org;
  if (orgs.nm_org && orgs.nm_org !== pm) {
    return { mode: 'pm-nm', pm_org: pm, holding_org: orgs.nm_org, verification_rules_settable: true };
  }
  return { mode: 'self-managed', pm_org: pm, holding_org: pm, verification_rules_settable: false };
}

/**
 * The two orgs a RUN recorded in `run_state.yaml.phases.connect-setup.products.connect`.
 *
 * New runs write `pm_org_slug` (the program's org — PM-only pages and program
 * reads) and `holding_org_slug` (the org the opportunity lives in — reviewer
 * access, the org an FLW sees). Legacy runs wrote only `organization_slug`,
 * which was both (self-managed), so it backfills either missing key.
 *
 * Returns nulls rather than guessing when nothing is recorded — a reader must
 * not fall back to the CONFIGURED org for a past run, which may have changed.
 */
export function runConnectOrgs(connect: unknown): { pm_org_slug: string | null; holding_org_slug: string | null } {
  const c = (connect && typeof connect === 'object' ? connect : {}) as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);
  const legacy = str(c.organization_slug);
  return {
    pm_org_slug: str(c.pm_org_slug) ?? legacy,
    holding_org_slug: str(c.holding_org_slug) ?? legacy,
  };
}

/** Render resolved orgs as the `connect_orgs:` block every Connect-acting phase dispatch carries. */
export function renderConnectOrgsBlock(o: ConnectOrgs, indent = ''): string {
  const p4 = phase4Orgs(o);
  const note =
    p4.mode === 'pm-nm'
      ? 'nm_org configured — Phase 4 runs PM→NM: the opportunity is held by nm_org, verification rules are set at pm_org'
      : 'nm_org unset — Phase 4 is self-managed (opportunity held by pm_org; verification rules cannot be set, ace#2419)';
  return [
    'connect_orgs:',
    '  status: ok',
    `  pm_org: "${o.pm_org}"`,
    `  nm_org: ${o.nm_org === null ? 'null' : `"${o.nm_org}"`}`,
    `  llo_org: ${o.llo_org === null ? 'null' : `"${o.llo_org}"`}`,
    `  phase4_mode: ${p4.mode}`,
    `  phase4_holding_org: "${p4.holding_org}"`,
    '  source:',
    `    pm_org: ${o.source.pm_org}`,
    `    nm_org: ${o.source.nm_org}`,
    `    llo_org: ${o.source.llo_org}`,
    `  note: "${note}"`,
    ...(o.llo_org === null
      ? [
          '  llo_org_status: warn',
          `  llo_org_remediation: "${LLO_ORG_ENV} is unset: a run requesting the optional ace_winner step (--with ace_winner / labs_e2e) has no winner org. ` +
            'Create a Connect org as ace@, set its slug in the installed .env (local-only key; /ace:setup --force-env preserves it), then restart Claude. ' +
            'Runs without ace_winner are unaffected."',
        ]
      : []),
  ]
    .map((l) => indent + l)
    .join('\n');
}

/** Render the resolution as the `connect_orgs:` block `bin/ace-doctor --preflight` emits. */
export function renderConnectOrgsYaml(env: Record<string, string | undefined>): string {
  try {
    return renderConnectOrgsBlock(resolveConnectOrgs(env));
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return [
      'connect_orgs:',
      '  status: fail',
      '  pm_org: null',
      '  nm_org: null',
      '  llo_org: null',
      `  remediation: ${JSON.stringify(`${msg} — fix it in the installed .env (local-only key; /ace:setup --force-env preserves it)`)}`,
    ].join('\n');
  }
}
