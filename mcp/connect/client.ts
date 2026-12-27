import type { FlwInviteRow } from '../../lib/connect-flw-invites.js';
import type { ProgramApplicationDirectory, ReceivedInvitation } from '../../lib/connect-orgs.js';
import type {
  Program,
  ProgramListRow,
  Opportunity,
  ProgramApplication,
  Invite,
  Invoice,
  DeliveryType,
  VerificationFlags,
  PaymentUnit,
  DeliverUnit,
  LearnProgress,
  DeliverProgress,
  ListingCompleteness,
} from './types.js';
import type { BudgetRaisePreview, ConfirmationRequest } from './budget-raise.js';

export interface ImportPaymentsResult {
  task_id: string | null;
  rows: number;
  /** done = Connect reported the import finished with no row errors; errors = it refused rows (nothing written); pending = still running when we stopped polling. */
  status: 'done' | 'errors' | 'pending';
  errors: string[];
}

export interface ConnectClient {
  // Programs (CRUD)
  /**
   * `name` is a case-insensitive SUBSTRING filter (jjackson/ace#1089 —
   * exact-match silently returned `[]` for real prefixes of real names).
   * Name-filtered rows are hydrated to full Program shape; unfiltered
   * rows carry `null` for the fields the list page does not render.
   */
  listPrograms(args: { organization_slug: string; name?: string }): Promise<{ programs: ProgramListRow[] }>;
  /**
   * `include_allocated_budget` also reads the program-manager home page for
   * Connect's own Σ of the program's opportunity budgets
   * (`allocated_budget`; lib/connect-program-allocated-budget.ts) — the one
   * read that counts setup-incomplete opportunities.
   */
  getProgram(args: { organization_slug: string; program_id: string; include_allocated_budget?: boolean }): Promise<Program>;
  createProgram(args: {
    organization_slug: string;
    name: string;
    description: string;
    delivery_type: number | string;     // accepts the slug or the int FK
    budget: number;
    currency: string;                   // ISO 4217 code (e.g. "USD")
    country: string;                    // human country name as Connect renders it (e.g. "United States of America")
    start_date: string;                 // YYYY-MM-DD
    end_date: string;                   // YYYY-MM-DD
  }): Promise<Program>;
  updateProgram(args: {
    organization_slug: string;
    program_id: string;
    name?: string;
    description?: string;
    budget?: number;
    start_date?: string;
    end_date?: string;
  }): Promise<Program>;

  listDeliveryTypes(args: { organization_slug: string }): Promise<{ delivery_types: DeliveryType[] }>;

  // Opportunities
  //
  // `createOpportunity` creates a *managed* opportunity scoped to a program
  // — the only shape ACE needs. The server resolves HQ creds, registers the
  // HQ API key, fetches app names, and syncs learn modules + deliver units
  // synchronously. Returns the opp with `learn_modules` and `deliver_units`
  // already populated, so callers don't need a follow-up `list_deliver_units`
  // before `create_payment_units`.
  listOpportunities(args: {
    organization_slug: string;
    /** REFUSED by the Playwright backend — see ace#1022. */
    program_id?: string;
    name?: string;
    /** Fetch each row through getOpportunity so `active` is real, not absent. */
    hydrate?: boolean;
  }): Promise<{
    opportunities: Opportunity[];
    /**
     * Whether the returned array is the WHOLE listing. Connect paginates this
     * view at 20 rows and the payload does not say so, so the backend walks
     * every page and reports what it saw (ace#1590). A caller that sums a
     * column over these rows — `connect-program-setup` Step 4a sums
     * `total_budget` — must treat `complete: false` as UNKNOWN, not as a
     * smaller total.
     */
    listing: ListingCompleteness;
  }>;
  getOpportunity(args: { organization_slug: string; opportunity_id: string }): Promise<Opportunity>;
  createOpportunity(args: {
    organization_slug: string;          // PM-side org running the program
    program_id: string;                 // program UUID — required (managed opp)
    name: string;
    short_description: string;          // ≤ 255 chars
    description: string;
    target_organization_slug?: string;  // LLO org slug; optional. When omitted the REST backend sends organization_slug (the PM org) as the holding org — the deployment rejects organization=None (jjackson/ace#700)
    start_date: string;                 // YYYY-MM-DD; must fit inside the program's window
    end_date: string;                   // YYYY-MM-DD
    total_budget: number;               // must fit inside program.budget − Σ(other managed opps)
    is_test?: boolean;                  // defaults true server-side
    /**
     * If `true` (default), call `activateOpportunity` after a successful
     * create and return an opportunity with truly-active server state.
     * The create response's `active: true` is set in the Connect DB but
     * the activation hook hasn't run yet, so downstream endpoints (e.g.
     * `sendFlwInvite`'s `invite_users/`) reject the opp until activate
     * is called. Verified live on `malaria-itn-fgd/20260514-2352`
     * Phase 4: invite endpoint rejected with "Opportunity must be active
     * to invite users" until an explicit activate. Set `false` to opt
     * out (rare — for drafts that intentionally stay inactive).
     */
    auto_activate?: boolean;
    learn_app: {
      hq_server_url: string;            // e.g. https://www.commcarehq.org
      api_key: string;                  // raw 40-char HQ key; server creates HQApiKey if not present
      cc_domain: string;                // HQ project space slug
      cc_app_id: string;                // bare HQ app id
      description: string;              // required (Connect form *)
      passing_score: number;            // 0–100
    };
    deliver_app: {
      hq_server_url: string;
      api_key: string;                  // can be the same as learn_app.api_key
      cc_domain: string;                // HQ project space slug
      cc_app_id: string;                // must differ from learn_app.cc_app_id
    };
  }): Promise<Opportunity>;
  updateOpportunity(args: {
    organization_slug: string;
    opportunity_id: string;
    name?: string;
    short_description?: string;
    description?: string;
    end_date?: string;
    active?: boolean;
    is_test?: boolean;
  }): Promise<Opportunity>;

  /**
   * Change the Learn-app passing score on an EXISTING opportunity.
   *
   * Deliberately separate from `updateOpportunity`, which posts the
   * `/opportunity/<id>/edit` form. `passing_score` does not live on that
   * form — it lives on the program-scoped INIT form
   * (`/a/<org>/program/<program_id>/opportunity/<opp_id>/init/edit/`,
   * `commcare_connect/program/urls.py`), served by
   * `OpportunityInitUpdateForm`.
   *
   * Why this exists: `connect_create_opportunity` requires `passing_score`
   * and is the only other place ACE can set it, so before this atom a wrong
   * gate could only be repaired by deleting and recreating the Connect
   * opportunity. Connect itself never had that limitation — the edit form's
   * own hint text reads "Learn and Deliver apps and the API key cannot be
   * changed after Connect Workers have joined. You can still edit the learn
   * app description and passing score."
   */
  setLearnPassingScore(args: {
    organization_slug: string;
    program_id: string;
    opportunity_id: string;
    passing_score: number;
  }): Promise<{
    ok: true;
    opportunity_id: string;
    passing_score: number;
    /** Value read back off the re-rendered form — the write's proof. */
    verified_passing_score: number;
    previous_passing_score: number | null;
  }>;

  /**
   * Read the Learn-app passing score for an existing opportunity.
   *
   * **Why this is its own atom rather than a field on `getOpportunity`.**
   * `getOpportunity` hydrates from `/a/<org>/opportunity/<id>/edit` plus the
   * read-only detail page, and `learn_app_passing_score` is rendered on
   * NEITHER — it lives on the program-scoped init-edit form served by
   * `OpportunityInitUpdateForm`. Adding it to `getOpportunity` would mean a
   * third page fetch (and a `program_id` argument) on every opportunity read,
   * so the read is kept separate and paid for only when asked for.
   *
   * There is no REST path for this: `commcare-connect`'s automation API
   * (PR #1135) ships POST-only endpoints, with no `GET /api/opportunities/{id}/`
   * at all — every opportunity read in `capability-map.ts` is marked
   * `not yet shipped`. Scraping the form ACE already posts is the honest
   * mechanism, not a workaround for one we skipped.
   *
   * **Why a read-only atom matters here.** `passing_score` is the single value
   * whose being wrong is completely silent: the app still builds, the worker
   * still sees a result screen, the form still submits — only the Deliver gate
   * differs. `connect_create_opportunity` posts it, but on the CREATE path
   * `get_or_create`'s `defaults` are DISCARDED for an existing `CommCareApp`
   * row (`update_existing=False`), with no error. Without a read there is no
   * way to tell "posted and stored" from "posted and dropped" — which left
   * `bednet-check-2-visit/20260814-2019` unable to verify a gate the PDD
   * pinned at 100 (dimagi-internal/ace#1350, #1449).
   *
   * Deliberately does NOT fall back to a default on a missing field: an
   * unreadable gate is reported as unreadable, never as a number.
   */
  getLearnPassingScore(args: {
    organization_slug: string;
    program_id: string;
    opportunity_id: string;
  }): Promise<{
    opportunity_id: string;
    /** null when the input renders empty — unset, which is not the same as 0. */
    passing_score: number | null;
    /** The raw form value, before coercion — so a caller can see `''` vs `'0'`. */
    rendered: string;
    /** The page this was read from, so a stale answer can be traced. */
    source_path: string;
  }>;

  // Per-opportunity configuration (post-create)
  setVerificationFlags(args: {
    organization_slug: string;
    opportunity_id: string;
    flags: VerificationFlags;
  }): Promise<{
    ok: true;
    /**
     * Rows Connect actually persisted in the `form_json` formset, read back
     * after the POST (`form_json-INITIAL_FORMS`). Undefined when the read-back
     * could not run. Callers verifying a `form_field_rules` write should assert
     * this is >= the number of rules they sent — a bare `ok:true` is not
     * evidence the rules landed (dimagi-internal/ace#1011).
     */
    form_field_rules_saved?: number;
    /**
     * The `form_json` rules as Connect PERSISTED them, read back from a fresh
     * GET after the POST — each with the CHECKED deliver unit(s) of its
     * checkbox group. Undefined when the read-back could not run. Read each
     * rule back rather than trusting a count: a count cannot see a rule moved
     * onto the wrong deliver unit (dimagi-internal/ace#2863).
     */
    form_field_rules?: Array<{
      index: number;
      id: string;
      name: string;
      question_path: string;
      question_value: string;
      deliver_unit_ids: string[];
    }>;
    /**
     * The `deliver_unit` formset as Connect PERSISTED it, read back from the
     * same fresh GET: one entry per row (deliver unit PK from the row's
     * selected option, duration floor in minutes). Undefined when the
     * read-back could not run. A requested `duration_minutes` that does not
     * read back on its unit throws `verification_duration_not_persisted`
     * rather than returning ok (dimagi-internal/ace#2945).
     */
    deliver_unit_checks?: Array<{ deliver_unit_id: number; duration_minutes: number }>;
  }>;
  /**
   * READ-ONLY counterpart to setVerificationFlags (dimagi-internal/ace#3161):
   * the same PM-only `verification_flags_config` page, parsed the same way,
   * and never POSTed. It lets a modify flow take a before-read of a live
   * opportunity's verification config without going through the write path.
   */
  getVerificationFlags(args: {
    organization_slug: string;
    opportunity_id: string;
  }): Promise<{
    opportunity_id: string;
    organization_slug: string;
    /** `form_json-INITIAL_FORMS`: rules Django loaded from the DB. Undefined when the field is absent. */
    form_field_rules_saved?: number;
    /** Each persisted rule, its deliver unit read from the CHECKED box(es) of its group (ace#2863). */
    form_field_rules: Array<{
      index: number;
      id: string;
      name: string;
      question_path: string;
      question_value: string;
      deliver_unit_ids: string[];
    }>;
    /** One entry per deliver_unit formset row (ace#2945). */
    deliver_unit_checks: Array<{ deliver_unit_id: number; duration_minutes: number }>;
    /** Raw form values; `''` when unset. */
    form_submission_start: string;
    form_submission_end: string;
    /** The page this was read from. */
    source_path: string;
  }>;
  listDeliverUnits(args: {
    organization_slug: string;
    opportunity_id: string;
  }): Promise<{ deliver_units: DeliverUnit[] }>;

  /**
   * Press `Sync Deliver Units`: Connect re-reads the opportunity's released apps and adds the learn
   * modules and deliver units it does not have yet. Adds no payment unit and moves no money. Returns
   * the deliver units afterwards.
   */
  syncDeliverUnits(args: {
    organization_slug: string;
    opportunity_id: string;             // UUID or integer id
  }): Promise<{ organization_slug: string; opportunity_id: string; deliver_units: DeliverUnit[] }>;

  /**
   * Work out a raise of `total_budget` and ask the person this turn is for to confirm it. Changes
   * nothing in Connect. Exactly one of `new_total_budget` / `increase`.
   */
  requestBudgetRaise(args: {
    organization_slug: string;          // the program-manager org
    opportunity_id: string;
    new_total_budget?: number;
    increase?: number;
  }): Promise<BudgetRaisePreview & ConfirmationRequest & { asked: string }>;

  /** Raise `total_budget`, once, with the confirmation the person gave for exactly this raise. */
  raiseOpportunityBudget(args: {
    organization_slug: string;
    opportunity_id: string;
    new_total_budget: number;
    confirmation_id: string;
  }): Promise<BudgetRaisePreview & {
    approved_by: string;
    approved_at: string;
    /** What Connect says afterwards; null when it could not be read. */
    read_back_total_budget: number | null;
    matches: boolean;
    message: string;
  }>;

  /**
   * Create one or more payment units. Connect's automation API takes a list
   * — atomic transaction across all entries — so we expose `createPaymentUnits`
   * (plural). For convenience `createPaymentUnit` (singular) wraps a one-item
   * call; both share the validation rules (no DU id may appear in two PUs in
   * the same request, no DU may already be assigned to another PU, managed
   * opps require `org_amount`).
   */
  createPaymentUnits(args: {
    organization_slug: string;
    opportunity_id: string;
    /**
     * The opportunity's `total_budget` (whole-currency-unit integer — the SAME
     * value passed to `createOpportunity`). When supplied, the backend enforces
     * `total_budget ≥ Σ(max_total × (amount + org_amount))` (i.e.
     * `number_of_users ≥ 1`) over the integers in this request BEFORE POSTing,
     * throwing `OpportunityUnderfundedError` otherwise. Guard-only — never sent
     * to Connect. Omit to skip the guard (back-compat). See jjackson/ace#729.
     */
    total_budget?: number;
    payment_units: Array<{
      name: string;
      description?: string;
      amount: number;                   // FLW pay per unit (non-negative integer)
      org_amount?: number;              // LLO pay per unit; REQUIRED for managed opps
      max_total: number;                // ≥ 1 — total visits per user across the opportunity
      max_daily: number;                // ≥ 1 — visits per user per day
      required_deliver_units?: number[]; // DU ids (Connect-side ints from `list_deliver_units`)
      optional_deliver_units?: number[];
      start_date?: string;              // YYYY-MM-DD; defaults to opportunity dates
      end_date?: string;
    }>;
  }): Promise<{ payment_units: PaymentUnit[] }>;
  createPaymentUnit(args: {
    organization_slug: string;
    opportunity_id: string;
    /** See `createPaymentUnits.total_budget` — enables the funds-≥1-FLW guard. */
    total_budget?: number;
    name: string;
    description?: string;
    amount: number;
    org_amount?: number;
    max_total: number;
    max_daily: number;
    start_date?: string;
    end_date?: string;
    required_deliver_units?: number[];
    optional_deliver_units?: number[];
  }): Promise<PaymentUnit>;
  listPaymentUnits(args: {
    organization_slug: string;
    opportunity_id: string;
  }): Promise<{ payment_units: PaymentUnit[] }>;

  // Lifecycle
  activateOpportunity(args: {
    organization_slug: string;
    opportunity_id: string;
  }): Promise<{ id: number; opportunity_id: string; name: string; active: true }>;

  // Program applications (LLO invite + auto-accept)
  //
  // `sendLloInvite` invites an LLO organization to a Program. Connect emails
  // the LLO admins via `send_program_invite_email`; status is INVITED.
  // `acceptProgramApplication` is the automation shortcut — moves the
  // application from INVITED/APPLIED → ACCEPTED. Required before the LLO
  // can be assigned as a managed opportunity's organization.
  sendLloInvite(args: {
    organization_slug: string;          // PM-side org running the program
    program_id: string;                 // program UUID
    organization: string;               // LLO org slug to invite
  }): Promise<ProgramApplication>;
  acceptProgramApplication(args: {
    organization_slug: string;          // PM-side org (same as program owner)
    program_id: string;
    application_id: string;             // ProgramApplication UUID returned by sendLloInvite
  }): Promise<ProgramApplication>;
  listInvites(args: { organization_slug: string; program_id: string }): Promise<{ invites: Invite[] }>;
  /**
   * Invitations addressed TO `organization_slug`, read from that org's OWN
   * programme page (`/a/<org>/program/`), which Connect scopes to
   * applications whose organization is that org. Only INVITED rows carry an
   * application id there. This is the non-blind read the accept authority
   * gate resolves ownership from (ace#3009) — unlike `listInvites`.
   */
  listReceivedInvitations(args: { organization_slug: string }): Promise<{ invitations: ReceivedInvitation[] }>;
  /**
   * The programme's application rows as the PROGRAMME org's own PM home lists
   * them, with Connect's application count and the complete slug↔display-name
   * org directory (the card's invite selector + the page org's own name).
   * What the accept gate resolves a self-invitation from (ace#3638) — see
   * `ProgramApplicationDirectory` in lib/connect-orgs.ts.
   */
  getProgramApplicationDirectory(args: { organization_slug: string; program_id: string }): Promise<ProgramApplicationDirectory>;

  /**
   * Invite one or more FLWs (by phone) to an opportunity. Server validates
   * that the opportunity is active and not ended, queues
   * `add_connect_users.delay(...)`, and returns 202 with `invited_count`.
   *
   * Used by `connect-opp-setup` Step 7 to keep `${ACE_E2E_PHONE}` invited
   * to the latest ACE-created opp; the test user's PersonalID registration
   * depends on at least one Connect invite existing for the phone (Sentry
   * CONNECT-ID-3F).
   */
  sendFlwInvite(args: {
    organization_slug: string;
    opportunity_id: string;             // actual opportunity UUID
    phone_numbers: string[];            // e.g. ['+74260000100']
  }): Promise<{
    opportunity_id: string;
    phone_numbers: string[];
    invited_count: number;
    status: 'queued';
  }>;

  /**
   * Read the opportunity's workers table and report, per phone, whether the
   * invite actually LANDED (an OpportunityAccess with a LINKED ConnectID
   * user) — not merely that the send was accepted.
   *
   * `sendFlwInvite` returns `{status:'queued'}` even when the resulting access
   * has no linked user, and Connect's mobile API filters on
   * `opportunityaccess__user`, so an unlinked access is invisible to the
   * device forever (it does not self-heal). This is the read-back that turns
   * "queued" into "actually invited". See lib/connect-flw-invites.ts and
   * dimagi-internal/ace#824 / #855.
   */
  listFlwInvites(args: {
    organization_slug: string;
    opportunity_id: string;
    phone?: string;
  }): Promise<{
    opportunity_id: string;
    invites: FlwInviteRow[];
    /** Present only when `phone` was supplied. */
    match?: FlwInviteRow | null;
  }>;

  /**
   * Hard-delete unaccepted FLW invites by their integer ids. Invites with
   * `status=accepted` are silently skipped server-side (those represent
   * real workers who've joined; they cannot be deleted via this endpoint).
   * Associated `OpportunityAccess` rows are cascade-deleted.
   *
   * Used by `/ace:sweep connect` to clean up orphan invites tied to
   * deactivated opportunities. POST to the `@csrf_exempt` HTML view at
   * `/a/<org_slug>/opportunity/<opp_id>/delete_invites/`; no REST API
   * equivalent. The `<opp_id>` here is the opportunity's UUID slug
   * (matches `Opportunity.opportunity_id`); `user_invite_ids` are the
   * integer ids returned by `connect_list_invites`.
   *
   * Returns the requested count; the server returns 200 with an `HX-Redirect`
   * header but no body breakdown of how many of the requested ids were
   * actually deleted (e.g. some may have been accepted and skipped).
   * Callers that need a precise count should re-list invites afterwards.
   */
  deleteUnacceptedFlwInvites(args: {
    organization_slug: string;
    opportunity_id: string;             // opportunity UUID slug
    user_invite_ids: number[];          // integer ids from connect_list_invites
  }): Promise<{ requested: number }>;

  /**
   * Record payments made to workers: Connect's worker-payments import
   * (`POST /a/<org>/opportunity/<opp>/payment_import/`, a CSV with the columns
   * `username, payment amount, payment date (yyyy-mm-dd), payment method,
   * payment operator` — commcare_connect/opportunity/visit_import.py
   * `bulk_update_payments`). Connect writes nothing unless EVERY row is payable,
   * then notifies each paid worker. The import runs as a task; its status page
   * answers `HX-Refresh: true` when it finished without row errors.
   */
  importPayments(args: {
    organization_slug: string;
    opportunity_id: string;
    payments: Array<{ username: string; amount: number; payment_date?: string; payment_method?: string; payment_operator?: string }>;
  }): Promise<ImportPaymentsResult>;

  /**
   * Invite a human user to a Connect workspace (organization) by email.
   * Connect records this as a PENDING INVITE (`OrganizationInvite.send_invite`):
   * the user gets an email with an accept-invite link and appears in
   * `/a/<org_slug>/organization/pending_invites_table` immediately; the
   * membership (`member_table`) only exists once they accept. An address
   * with no Connect account CAN be invited — the invitee signs up from the
   * link. (ace#2503)
   *
   * POST to the HTML form view `/a/<org_slug>/organization/member`
   * (Django name `organization:add_members`); there is no REST API
   * equivalent. The view is `@org_admin_required`, so the authenticated
   * ACE session user MUST be an admin of the target org, or the POST
   * 403s.
   *
   * `OrganizationInviteForm.clean_email` rejects (a) an existing member and
   * (b) an address inside the reinvite cooldown. The view 302-redirects on
   * rejection too (it does not echo the error), so this method CANNOT read
   * success off the POST status: it reads BOTH tables before and after the
   * POST (ace#911, ace#2503) and classifies from the read-back. Only when
   * the email is in NEITHER table after the POST does it throw a typed
   * ConnectValidationError.
   *
   * `role` is one of Connect's `UserOrganizationMembership.Role` values:
   * `admin` | `member` | `viewer` (default `member`).
   */
  addOrgMember(args: {
    organization_slug: string;
    email: string;
    role?: 'admin' | 'member' | 'viewer';
  }): Promise<{
    organization_slug: string;
    email: string;
    /**
     * The role READ BACK from Connect (the member row, or the pending-invite
     * row) — the role Connect actually stored, never the one that was
     * requested. `null` when the row renders a role we don't recognise.
     */
    role: string | null;
    requested_role: 'admin' | 'member' | 'viewer';
    /**
     * `invited-pending` — absent from both tables before; a pending invite
     *   exists after. This call created the invite and Connect emailed it. The
     *   person becomes a member when they accept. The normal success outcome.
     * `already-invited` — a pending invite already existed before the call.
     *   Connect refreshes (re-sends) a pending invite unless it is inside the
     *   reinvite cooldown; `role` is the read-back, see `role_unchanged`.
     * `invited` — absent before, present in the MEMBER table after (a
     *   membership was created directly).
     * `already-member` — they were ALREADY a member, so Connect's clean_email
     *   rejected the POST and NOTHING changed. Do not read this as "the
     *   requested role applied".
     */
    status: 'invited-pending' | 'already-invited' | 'invited' | 'already-member';
    /** Pending-invite dates as rendered (`invited-pending` / `already-invited` only). */
    invited_on?: string | null;
    expires_on?: string | null;
    /**
     * Set when status is `already-member` or `already-invited` AND the stored
     * role differs from the requested one — i.e. the caller asked for a role
     * that did NOT land. Connect has no add-member path that updates an
     * existing membership's role.
     */
    role_unchanged?: { requested: string; actual: string | null; note: string };
  }>;

  /**
   * READ-ONLY: a Connect workspace's (organization's) member table and its
   * pending-invite table, the same two GETs `addOrgMember` / `removeOrgMember`
   * read before and after their POSTs —
   * `/a/<org>/organization/member_table?page_size=100` and
   * `/a/<org>/organization/pending_invites_table?page_size=100` — and nothing
   * else. Never POSTs, so it can never create an invite or send an email.
   * This is the verification read: "is X a viewer of org Y?" must not go
   * through `addOrgMember`, which invites (and Connect emails) anyone absent
   * (ace#2986). Both views are `@org_admin_required`-guarded upstream, so
   * the session user must be an admin of `organization_slug`; a non-200 read
   * throws rather than reading as "no members".
   */
  listOrgMembers(args: { organization_slug: string }): Promise<{
    organization_slug: string;
    /** One row per accepted membership; `role` is the stored role (lowercased). */
    members: Array<{ email: string; role: string | null; id: string | null }>;
    /** One row per invite not yet accepted, with its dates as rendered. */
    pending_invites: Array<{
      email: string;
      role: string | null;
      id: string | null;
      invited_on: string | null;
      expires_on: string | null;
    }>;
  }>;

  /**
   * Create a Connect organization owned by the session user, through the only
   * path Connect has: the `/register/organization/` form (`organization_create`,
   * `@login_required`, no REST route). The creator becomes its ADMIN
   * (dimagi-internal/ace#3170).
   *
   * Order, and why:
   * 1. GET the form (CSRF + the header's membership list). If the caller
   *    already belongs to an org with this name (case-insensitive) it is
   *    returned as `{created: false, existing: true}` and NOTHING is posted, so
   *    a retry can never fork a second org — there is no delete.
   * 2. `dry_run` stops here and reports `slug_predicted` (Django `slugify`;
   *    `slugify_uniquely` suffixes `-1`… on a collision, so it is a prediction).
   * 3. POST without following redirects. 302 to `/a/<slug>/opportunity/` is
   *    success and the slug is read from `Location`; the slug is permanent and
   *    cannot be chosen. A 200 is the form re-rendered with errors →
   *    `organization_create_rejected`.
   * 4. Read back the new org's member table: the caller must be its admin.
   */
  createOrganization(args: {
    name: string;
    short_name?: string;
    contact_emails?: string[];
    notes?: string;
    dry_run?: boolean;
  }): Promise<{
    name: string;
    created: boolean;
    dry_run: boolean;
    /** True when a same-named org the caller belongs to was found and returned instead. */
    existing: boolean;
    /** The real slug (from Connect's redirect, or the existing membership). Absent on a dry run with no match. */
    slug?: string;
    /** Django-slugify of `name`; what Connect would derive absent a collision. */
    slug_predicted: string;
    /** Read-back of the org's member table (absent on a dry run). */
    members?: Array<{ email: string; role: string | null }>;
    /** Whether the read-back shows at least one admin member (the creator). */
    admin_verified?: boolean;
  }>;

  /**
   * Take a person OUT of a Connect workspace (organization): the inverse of
   * `addOrgMember`, used to revoke the interim shared-org grants `/ace:release
   * --allow-shared connect` records. Handles both states an `addOrgMember`
   * can leave behind:
   *   - a MEMBERSHIP → POST `/a/<org>/organization/member/remove`
   *     (`membership_ids=<pk>`, commcare-connect `remove_members`);
   *   - a PENDING INVITE (not yet accepted) → POST
   *     `/a/<org>/organization/invite/<pk>/revoke` (`revoke_invite`).
   * Both views 302/200 without saying what happened, so the outcome is read
   * back from both tables. `remove_members` refuses to remove the caller, so
   * this cannot unseat ace@ itself.
   */
  removeOrgMember(args: { organization_slug: string; email: string }): Promise<{
    organization_slug: string;
    email: string;
    /**
     * `removed` — was a member, is not after. `invite-revoked` — had a pending
     * invite, has none after. `not-present` — in neither table before; nothing
     * was posted.
     */
    status: 'removed' | 'invite-revoked' | 'not-present';
    /** The role the removed membership / revoked invite carried. */
    role?: string | null;
  }>;

  // Invoices
  listInvoices(args: { organization_slug: string; opportunity_id: string }): Promise<{ invoices: Invoice[] }>;
  getInvoice(args: { organization_slug: string; invoice_id: string }): Promise<Invoice>;

  /**
   * Read each accepted worker's authoritative Learn progression from
   * Connect's `WorkerLearnView` fragment
   * (`GET /a/<domain>/opportunity/<opportunity_id>/workers/learn/` with
   * `HX-Request: true`). This is the "close the loop to the source of truth"
   * read for Phase 6: Deliver unlocks only when Learn reaches 100% of modules
   * (`OpportunityAccess.learn_progress == 100` / `completed_learn_date` set),
   * NOT when the assessment passes. A partial walk (e.g. 4/5 modules → 80%)
   * leaves `learn_complete: false` while the on-device assessment screen may
   * already read "passed". Read-only, session-cookie authed (no CSRF for GET).
   */
  getLearnProgress(args: {
    domain: string;                     // Connect org / project-space slug in the /a/<domain>/ path
    opportunity_id: string;             // opportunity UUID
  }): Promise<LearnProgress>;

  /**
   * Read each accepted worker's authoritative DELIVERY progression from
   * Connect's `WorkerDeliverView` fragment
   * (`GET /a/<domain>/opportunity/<opportunity_id>/workers/deliver/` with
   * `HX-Request: true`). The Deliver counterpart to {@link getLearnProgress},
   * and the server-side read dimagi-internal/ace#1066 is about: Phase 6's
   * Deliver smoke could return `pass` while the visit sat unsent in the
   * device's local outbox, because nothing ever asked Connect.
   *
   * Assert `delivered >= 1` for "the visit reached Connect"; assert
   * `approved >= 1` for the stronger "one payment unit registered" criterion
   * `app-test-cases.yaml` actually declares (a delivery can be submitted and
   * then rejected by verification). Read-only, session-cookie authed.
   */
  getDeliverProgress(args: {
    domain: string;                     // Connect org / project-space slug in the /a/<domain>/ path
    opportunity_id: string;             // opportunity UUID
  }): Promise<DeliverProgress>;

  /**
   * READ-ONLY: every accepted, non-suspended worker on an opportunity with
   * their OpportunityAccess id — the id Connect's token
   * `PATCH /export/opportunity/<id>/work_areas/bulk_update/` takes as
   * `opportunity_access` to assign a work area. Read from the
   * `assignees-data` json_script on the session-auth page
   * `/a/<org>/microplanning/<opp uuid>/?assignment_mode=1` (no token route
   * carries the map for every worker; see `lib/connect-microplanning-assignees.ts`).
   * Needs opportunity admin and the `microplanning` flag; a non-200 or a page
   * without the block throws rather than reading as "no workers".
   */
  listMicroplanningAssignees(args: {
    organization_slug: string;          // org in the /a/<org>/ path (an org with admin on the opportunity)
    opportunity_id: string;             // opportunity UUID (or int id)
  }): Promise<{
    organization_slug: string;
    opportunity_id: string;
    assignees: Array<{ access_id: number; username: string; name: string | null; user_id: string | null }>;
  }>;

  /**
   * Turn Connect's `microplanning` flag on or off for ONE opportunity
   * (`PUT /api/opportunities/<uuid>/microplanning/`, dimagi/commcare-connect#1943).
   * Only an admin of an org that MANAGES the opportunity may (not the org holding
   * it): anyone else gets a 404. Idempotent. Throws when Connect's answer is not
   * the state asked for (e.g. off, while the program still has the flag).
   */
  setMicroplanning(args: {
    organization_slug: string;          // managing org in the /a/<org>/ path; its page carries the CSRF token
    opportunity_id: string;             // opportunity UUID
    enabled: boolean;
  }): Promise<{ organization_slug: string; opportunity_id: string; enabled: boolean }>;
}
