export type Backend = 'REST' | 'PLAYWRIGHT';

export interface CapabilityRoute {
  backend: Backend;
  restTarget: string;
}

/**
 * The 34 capability-routed atoms exposed by `ace-connect` (18 authoring,
 * 16 observation). `connect_preflight_learn_app_user` is server-local and not
 * routed here; `commcare_*` atoms route through `backends/commcare.ts`.
 *
 * History:
 * - 0.8.0 shipped 14 atoms (Programs CRUD, Opportunities CRUD, activate,
 *   invites, invoices). Verification/delivery/payment-unit atoms were
 *   dropped because the concepts didn't appear on the create form.
 * - 0.8.1 added the post-create configuration atoms after probing live
 *   `/opportunity/<id>/verification_flags_config/`,
 *   `/opportunity/<id>/payment_unit/create`, and
 *   `/opportunity/<id>/deliver_unit_table` endpoints. Activation moved off
 *   the imaginary `/activate/` URL onto the `active` flag on `/<id>/edit`.
 * - 0.10.15 added `register_hq_api_key` so agents could register / look up
 *   the Connect-side int FK for an HQ API key without driving the whole
 *   create-opportunity flow.
 * - 0.10.47 (this version) adopts commcare-connect PR #1135's automation
 *   API (`/api/programs/...`, `/api/opportunities/...`) for the seven
 *   write atoms it shipped. `register_hq_api_key` and `finalize_opportunity`
 *   are removed — `create_opportunity` now takes raw HQ creds and dates +
 *   total_budget upfront, so neither atom has a job. `accept_program_application`
 *   is added as the new automation shortcut for ACE-driven dogfood runs.
 *
 * - 0.13.x added `add_org_member` — invite a human user to a Connect
 *   workspace (organization) by email. Playwright HTML-form POST to
 *   `/a/<org>/organization/member`; no REST equivalent. Requires the ACE
 *   session user to be an org admin. Connect records the add as a PENDING
 *   invite, so it is verified by read-back of BOTH `/organization/member_table`
 *   and `/organization/pending_invites_table` (ace#2503).
 * - 0.13.x added `create_organization` — create a Connect org owned by the
 *   session user via the `/register/organization/` HTML form (no REST
 *   route); the slug is read from the success redirect (ace#3170).
 *
 * `REST` = JSON to the new automation API endpoints, mediated by the
 * authenticated session cookie + CSRF token. There is no token auth path
 * yet; the session is still established via OAuth-with-CommCareHQ.
 */
export type Capability =
  // Authoring (18)
  | 'create_program'
  | 'update_program'
  | 'create_opportunity'
  | 'update_opportunity'
  | 'set_learn_passing_score'
  | 'set_verification_flags'
  | 'create_payment_unit'
  | 'create_payment_units'
  | 'activate_opportunity'
  | 'send_llo_invite'
  | 'accept_program_application'
  | 'send_flw_invite'
  | 'delete_unaccepted_flw_invites'
  | 'import_payments'
  | 'list_flw_invites'
  | 'add_org_member'
  | 'remove_org_member'
  | 'create_organization'
  // Observation (16)
  | 'list_programs'
  | 'get_program'
  | 'list_delivery_types'
  | 'list_opportunities'
  | 'get_opportunity'
  | 'get_learn_passing_score'
  | 'get_verification_flags'
  | 'list_deliver_units'
  | 'sync_deliver_units'
  | 'request_budget_raise'
  | 'raise_opportunity_budget'
  | 'list_payment_units'
  | 'list_invites'
  | 'list_invoices'
  | 'get_invoice'
  | 'get_learn_progress'
  | 'get_deliver_progress'
  | 'list_org_members'
  | 'list_microplanning_assignees'
  | 'set_microplanning';

export const CAPABILITY_MAP: Record<Capability, CapabilityRoute> = {
  // Authoring — REST since 0.10.47 (PR #1135 automation API)
  create_program:               { backend: 'REST',       restTarget: 'POST /api/programs/' },
  update_program:               { backend: 'PLAYWRIGHT', restTarget: 'PATCH /api/programs/{id}/ (not yet shipped)' },
  create_opportunity:           { backend: 'REST',       restTarget: 'POST /api/programs/{program_id}/opportunities/' },
  update_opportunity:           { backend: 'PLAYWRIGHT', restTarget: 'PATCH /api/opportunities/{id}/ (not yet shipped)' },
  set_learn_passing_score:      { backend: 'PLAYWRIGHT', restTarget: 'PATCH /api/opportunities/{id}/ (not yet shipped) — note passing_score lives on CommCareApp, not Opportunity' },
  get_learn_passing_score:      { backend: 'PLAYWRIGHT', restTarget: 'GET /api/opportunities/{id}/ (not yet shipped) — no opportunity READ endpoint exists in the PR #1135 automation API at all; the score is rendered only on the program-scoped init-edit form' },
  set_verification_flags:       { backend: 'PLAYWRIGHT', restTarget: 'PUT /api/opportunities/{id}/verification-flags/ (not yet shipped)' },
  create_payment_unit:          { backend: 'REST',       restTarget: 'POST /api/opportunities/{id}/payment_units/' },
  create_payment_units:         { backend: 'REST',       restTarget: 'POST /api/opportunities/{id}/payment_units/' },
  activate_opportunity:         { backend: 'REST',       restTarget: 'POST /api/opportunities/{id}/activate/' },
  send_llo_invite:              { backend: 'REST',       restTarget: 'POST /api/programs/{program_id}/applications/' },
  accept_program_application:   { backend: 'REST',       restTarget: 'POST /api/programs/{program_id}/applications/{application_id}/accept/' },
  send_flw_invite:              { backend: 'REST',       restTarget: 'POST /api/opportunities/{id}/invite_users/' },
  delete_unaccepted_flw_invites: { backend: 'PLAYWRIGHT', restTarget: 'DELETE /api/opportunities/{id}/invites/ (not yet shipped)' },
  import_payments:              { backend: 'PLAYWRIGHT', restTarget: 'POST /a/{org}/opportunity/{id}/payment_import/ (HTML multipart CSV upload; no REST equiv)' },
  list_flw_invites:             { backend: 'PLAYWRIGHT', restTarget: 'GET /api/opportunities/{id}/workers/ (not yet shipped — the workers table is an htmx HTML fragment; see lib/connect-flw-invites.ts)' },
  add_org_member:               { backend: 'PLAYWRIGHT', restTarget: 'POST /a/{org}/organization/member (HTML form; no REST equiv)' },
  remove_org_member:            { backend: 'PLAYWRIGHT', restTarget: 'POST /a/{org}/organization/member/remove | /organization/invite/{id}/revoke (HTML; no REST equiv)' },
  create_organization:          { backend: 'PLAYWRIGHT', restTarget: 'POST /register/organization/ (HTML form; no REST equiv) — slug from the 302 Location; refuses a same-named org the caller already belongs to (ace#3170)' },

  // Observation — still HTML-scrape; PR #1135 didn't ship reads
  list_programs:                { backend: 'PLAYWRIGHT', restTarget: 'GET /api/programs/ (not yet shipped)' },
  get_program:                  { backend: 'PLAYWRIGHT', restTarget: 'GET /api/programs/{id}/ (not yet shipped)' },
  list_delivery_types:          { backend: 'PLAYWRIGHT', restTarget: 'GET /api/delivery-types/ (not yet shipped)' },
  list_opportunities:           { backend: 'PLAYWRIGHT', restTarget: 'GET /api/opportunities/ (not yet shipped)' },
  // Reads at VIEWER tier: degrades from the org_member_required /edit form to
  // the org_viewer_required dashboard on 403/404 (ace#1461). short_description
  // and country are absent on the degraded path.
  get_opportunity:              { backend: 'PLAYWRIGHT', restTarget: 'GET /api/opportunities/{id}/ (not yet shipped)' },
  get_verification_flags:       { backend: 'PLAYWRIGHT', restTarget: 'GET /api/opportunities/{id}/verification-flags/ (not yet shipped) — read-only; same PM-only HTML page as set_verification_flags, never POSTs (ace#3161)' },
  list_deliver_units:           { backend: 'PLAYWRIGHT', restTarget: 'GET /api/opportunities/{id}/deliver-units/ (not yet shipped)' },
  sync_deliver_units:           { backend: 'PLAYWRIGHT', restTarget: 'POST /a/{org}/opportunity/{id}/sync_deliver_units/ (HTMX button; no REST equiv)' },
  request_budget_raise:         { backend: 'PLAYWRIGHT', restTarget: 'GET /a/{org}/opportunity/{id}/add_budget_new_users (reads only; the question goes to canopy-web)' },
  raise_opportunity_budget:     { backend: 'PLAYWRIGHT', restTarget: 'POST /a/{org}/opportunity/{id}/add_budget_new_users (HTMX form; no REST equiv)' },
  list_payment_units:           { backend: 'PLAYWRIGHT', restTarget: 'GET /api/opportunities/{id}/payment-units/ (not yet shipped)' },
  list_invites:                 { backend: 'PLAYWRIGHT', restTarget: 'GET /api/programs/{id}/applications/ (not yet shipped)' },
  list_invoices:                { backend: 'PLAYWRIGHT', restTarget: 'GET /api/opportunities/{id}/invoices/ (not yet shipped)' },
  get_invoice:                  { backend: 'PLAYWRIGHT', restTarget: 'GET /api/invoices/{id}/ (not yet shipped)' },
  get_learn_progress:           { backend: 'PLAYWRIGHT', restTarget: 'GET /api/opportunities/{id}/learn-progress/ (not yet shipped)' },
  get_deliver_progress:         { backend: 'PLAYWRIGHT', restTarget: 'GET /api/opportunities/{id}/deliver-progress/ (not yet shipped)' },
  list_org_members:             { backend: 'PLAYWRIGHT', restTarget: 'GET /a/{org}/organization/member_table + /pending_invites_table (HTML; no REST equiv) — read-only, never POSTs (ace#2986)' },
  list_microplanning_assignees: { backend: 'PLAYWRIGHT', restTarget: 'GET /a/{org}/microplanning/{opp}/?assignment_mode=1 json_script "assignees-data" (HTML; the token API has no full access-id map — only /export/opportunity/{id}/audit_report_entries/ for audited workers)' },
  set_microplanning: { backend: 'PLAYWRIGHT', restTarget: 'PUT /api/opportunities/{opportunity uuid}/microplanning/ {enabled} (session + CSRF; a token needs the write scope — commcare-connect #1943)' },
};
