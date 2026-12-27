# Connect Integration

> **Upstream repo: [`dimagi/commcare-connect`](https://github.com/dimagi/commcare-connect).** Connect ships continuously,
> so an ACE call path that has not changed in months can break because *they* shipped.
> When something that used to work starts failing — especially with an opaque error —
> run `skills/upstream-regression-triage` before concluding it needs a live probe.

## Two MCP servers, two domains

ACE talks to Connect through **two** MCP servers, each scoped to a distinct
domain:

1. **`connect-labs` MCP** (lives in the [`connect-labs` repo](https://github.com/dimagi-internal/connect-labs))
   — solicitations, reviews, awards, funds. Production-ready and unrelated to
   the Programs/Opportunities lifecycle ACE manages.

2. **`ace-connect` MCP** (in this repo, `mcp/connect-server.ts`) — Programs,
   Opportunities, invites, invoices. Drives the
   `connect-program-setup`, `connect-opp-setup`, `llo-onboarding`,
   `llo-launch`, and `opp-closeout` skills.

This document covers `ace-connect`. For `connect-labs`, see that repo's docs.

## What ace-connect exposes today

**33 `connect_*` atoms** (32 routed through `mcp/connect/capability-map.ts`, plus the
server-local `connect_preflight_learn_app_user`), and the `commcare_*` HQ atoms covered in
[`commcare-api.md`](commcare-api.md). Exact signatures are in [`docs/atom-schemas.md`
§ ace-connect](../../docs/atom-schemas.md). That file is generated and authoritative; the
tables below are a map, not a schema. Write atoms covered by commcare-connect PR #1135's
**REST automation API** go through it; everything else drives HTML pages via Playwright.
Both backends share one authenticated session (OAuth-via-CommCareHQ as
`ace@dimagi-ai.com`). REST endpoints accept the Django `sessionid` cookie + CSRF token that
DRF's `SessionAuthentication` enforces. `capability-map.ts` gives the backend for each atom.

The "Typical callers" column names skills that use the atom today. None of these atoms is
build-only: each acts on whatever program or opportunity id it is given.

### Programs

| Atom | Backend | Typical callers |
|---|---|---|
| `connect_create_program` | REST | `connect-program-setup` |
| `connect_update_program` | Playwright | `connect-program-setup` |
| `connect_list_programs` / `connect_get_program` | Playwright | `connect-program-setup` |
| `connect_list_delivery_types` | Playwright | `connect-program-setup` (resolve "Nutrition" → slug/FK) |

### Opportunities

| Atom | Backend | Typical callers |
|---|---|---|
| `connect_create_opportunity` | REST | `connect-opp-setup`, `llo-onboarding`, `clone-to-new-workspace` |
| `connect_update_opportunity` | Playwright | `connect-opp-setup`, `llo-launch` |
| `connect_list_opportunities` / `connect_get_opportunity` | Playwright | `connect-opp-setup`, `llo-launch`, `timeline-monitor` |
| `connect_activate_opportunity` | REST | `llo-launch` |

### Per-opportunity configuration

| Atom | Backend | Typical callers |
|---|---|---|
| `connect_set_verification_flags` | Playwright | `connect-opp-setup` |
| `connect_get_verification_flags` | Playwright, **read-only** (same PM-only page, never POSTs; ace#3161) | `connect-opp-modify` / `app-modify` before-reads, `app-release-qa` Step 4.7 rule-path check |
| `connect_set_learn_passing_score` / `connect_get_learn_passing_score` | Playwright (program-scoped init-edit form) | `connect-opp-setup` (repair path); see § Learn `passing_score` below |
| `connect_list_deliver_units` | Playwright | `connect-opp-setup` (also returned inline by `create_opportunity`) |
| `connect_create_payment_units` / `connect_create_payment_unit` | REST | `connect-opp-setup` (batch preferred) |
| `connect_list_payment_units` | Playwright | `connect-opp-setup`, `flw-data-review` (real `max_daily` / `max_total`) |

### Invites, applications and org membership

| Atom | Backend | Typical callers |
|---|---|---|
| `connect_send_llo_invite` | REST | `llo-onboarding`. The invite is **program-level**: it takes the program UUID as `opportunity_id` and the LLO's workspace slug as `organization_name`; read it as "invite to program" |
| `connect_accept_program_application` | REST | `connect-opp-setup` (ACE's NM org), `llo-onboarding`; gated, ace#2954 |
| `connect_list_invites` | Playwright | `llo-onboarding` (status only; it returns an integer row id, so capture the application UUID from the invite POST) |
| `connect_send_flw_invite` | REST | `connect-opp-setup` Step 7, `llo-launch` |
| `connect_list_flw_invites` / `connect_delete_unaccepted_flw_invites` | Playwright | `test-worker-pool`, `connect-opp-setup` |
| `connect_add_org_member` / `connect_list_org_members` / `connect_remove_org_member` | Playwright (HTML form; no REST) | `add-org-member`, `share-run-access`, `release` |
| `connect_create_organization` | Playwright (`/register/organization/` HTML form; no REST) | ACE-owned orgs only (the `llo_org` winner); see § The ACE-owned orgs |

### Progress and invoices

| Atom | Backend | Typical callers |
|---|---|---|
| `connect_get_learn_progress` / `connect_get_deliver_progress` | Playwright | `timeline-monitor`, `flw-data-review`, `app-screenshot-capture` |
| `connect_preflight_learn_app_user` | server-local | `connect-opp-setup` (checks the Learn-app user before create) |
| `connect_list_invoices` / `connect_get_invoice` | Playwright (stub; page shape not yet probed) | `opp-closeout` |

## Data model gotchas

### Connect reads deliver units from the RELEASED build: no release, no payment unit

Connect's `Sync Deliver Units` reads the Connect markers (`<learn:deliver>` /
`learn_module` / `assessment` blocks) from the app's **released** CCZ on CommCare HQ, not
from the draft or from Nova. It runs inside `connect_create_opportunity` and from the
opportunity wizard. If an app has no released build, or its released forms lack markers,
the deliver-unit list comes back empty. With no deliver units there is no payment unit to
create, so the opportunity is left half-configured and no error is raised. Markers are set
in Nova before upload (`skills/app-connect-coverage`). Release mechanics are in
[`commcare-api.md` § Builds and releases](commcare-api.md#builds-and-releases--the-mechanics).

### One `DeliverUnit` per (holding org, released Deliver app), so reuse cannot create payment units (ace#573)

`DeliverUnit.get_or_create(app=deliver_app, slug)` hangs off the holding org's
`CommCareApp` row for that `cc_app_id`. Within one holding org, every opportunity wired to
the same released Deliver app therefore gets the **same `DeliverUnit` PK**, and that unit
stays bound to the first opportunity's payment unit for good. A second opportunity on the
same release cannot create its payment unit (`Invalid or already-assigned deliver unit
IDs`). The fix is a fresh Deliver release (a new `cc_app_id`) for the new opportunity.
No ACE atom deletes a payment unit, so the old binding cannot be freed. The constraint does
not cross orgs; see § PM→NM org-URL matrix below.

This is also why a run ends with **two opportunities**, which is correct and not a
workaround: Phase 4's build/QA opportunity (held by ACE's NM org) and the partner
LLO's, which `llo-onboarding` creates in Phase 9 on fresh app copies after the partner
accepts.

### An opportunity cannot be activated while another ACTIVE one uses its Learn or Deliver app

`connect_activate_opportunity` refuses with `Cannot reactivate opportunity with reused
applications` when any other active opportunity, in any org, is wired to the same
`cc_app_id` for Learn or Deliver (`Opportunity.shares_app_with_active_opportunity`,
commcare_connect/opportunity/models/opportunity.py, used by both the automation API and the
web form). Observed 2026-12-03 on program 380: a demo opportunity on the live opportunity's
own Learn app could never be activated. So a second opportunity next to a live one needs
copies of BOTH apps (`commcare_linked_app_copy`, same domain, `linked: false`), not only a
fresh Deliver release; `scripts/edesia-demo/` does exactly that.

### Learn `passing_score` lives on the shared `CommCareApp` row, and a create DISCARDS it (ace#1350)

The score is not a field on the opportunity. `CommCareApp` is
`get_or_create(cc_app_id, cc_domain, organization, hq_server, defaults=...)` with
`update_existing=False` on the create path
(`commcare_connect/opportunity/forms.py:556-587`). Two consequences:

- Every opportunity in the holding org that is wired to the same HQ Learn app reads one
  score, so changing it for one opportunity changes the Learn gate for all of them.
- A `connect_create_opportunity` against an existing row throws the posted
  `passing_score` away without raising an error.

`connect_set_learn_passing_score` is the repair. `classifyPassingScoreReadback`
(`lib/passing-score-readback.ts`) names the cause when a read-back doesn't match. ACE's
builds avoid this only because every `/ace:run` builds a fresh Learn app. A fork, a
hand-wired opportunity, or a partner opportunity on a copied app does not.

### Learn completion is one-way per (worker, opportunity)

Connect shows the Deliver app only after the worker completes the Learn modules and passes
the assessment, and that pass syncs. From then on, "Continue Learning" goes to the Deliver
gate, so that worker cannot walk the Learn flow again on that opportunity. A consumed
(worker, opportunity) pair cannot be recovered; the only restore is a fresh opportunity or
a different worker. Never complete Learn out of band to "diagnose" something. The full
flow is in `docs/learnings/2026-05-18-connect-gates-deliver-on-learn-completion.md`
(jjackson/ace#568/#570); the device side is in [`mobile-integration.md`](mobile-integration.md).

### There is no per-opportunity OCS widget field (CCC-301)

`connect_update_opportunity` has no widget or chatbot parameter, and Connect has no
per-opportunity field for an OCS widget's credentials. Never tell anyone to paste a widget
key into a Connect field. ACE hands the widget off by link
([`ocs-integration.md` § Changing a live bot](ocs-integration.md#changing-a-live-bot)).
Once CCC-301 ships, this becomes a single `update_opportunity` call.

### An unfinished opportunity has NO dashboard — Connect 302s it to the payment-unit wizard

`total_budget`, `start_date` and `program_name` are rendered on exactly one
Connect surface: the opportunity dashboard (`/a/<org>/opportunity/<id>/`). No
form carries them — the edit form's field set is `name`, `short_description`,
`description`, `currency`, `country`, `end_date`, `delivery_type`,
`delivery_level`, `learn_level`, `active`, `is_test`, `users` — so if the
dashboard does not render, those three fields are unobtainable.

For an opportunity whose setup was never finished, the dashboard **never
renders**. Upstream, `commcare_connect/opportunity/views.py`:

```python
class OpportunityDashboard(OpportunityObjectMixin, OrganizationUserMixin, DetailView):
    def get(self, request, *args, **kwargs):
        self.object = self.get_object()
        if not self.object.is_setup_complete:
            messages.warning(request, "Please complete the opportunity setup to view it")
            return redirect("opportunity:add_payment_units", org_slug=request.org.slug,
                            opp_id=self.object.opportunity_id)
```

…and `Opportunity.is_setup_complete` (models.py) is:

```python
if not (self.paymentunit_set.exists() and self.total_budget
        and self.start_date and self.end_date):
    return False
for pu in self.paymentunit_set.all():
    if not (pu.max_total and pu.max_daily):
        return False
```

Measured on `ai-demo-space` 2026-09-06, with the ACE session:

```
=== the 11 rows ace#1637 called `no_cards` ===
388851ca-… dash=302->payment_units/create pu_table=200 no_payment_units=true
…  (11 of 11 identical; 10 of the 11 have zero payment units)
=== 6 known-good rows ===
ed07d5b9-… dash=200  pu_table=200 no_payment_units=false
```

Three consequences worth knowing before you debug this again:

1. **It is not a parse bug and never was.** `ace-connect` followed the redirect
   (Playwright's default), so `parseOpportunityDashboard` was handed the
   payment-unit wizard — a page with an `<h1>` and no `<h6>label</h6><p>value</p>`
   infocards. `classifyDashboardRead` correctly called that `no_cards`; the read
   was about the wrong page. `getOpportunity` now fetches the detail page with
   `maxRedirects: 0` and reports `dashboard_read: 'setup_incomplete'`
   (ace#1637). *Enforced:* `test/mcp/connect/unit/dashboard-read-honesty.test.ts`.
2. **There is no second surface to fall back to.** `/finalize/` — the only form
   with `total_budget` — redirects to the SAME wizard, because
   `OpportunityFinalize.dispatch` bounces any opportunity with no payment units.
   Verified live: `GET …/finalize/ → 302 → …/payment_units/create`.
3. **Do NOT infer `total_budget = 0`.** `is_setup_complete` is false when ANY of
   the four is missing, and `connect_create_opportunity` sets a budget through
   the REST automation API without ever touching the form that requires payment
   units. The redirect proves the setup is unfinished; it does not prove the
   budget is null. `connect-program-setup` Step 4a therefore still counts these
   rows as unreadable — it just names them now.

The standing cost: each such row adds one `EXPECTED_OPP_BUDGET` to the Σ-unknown
target on every program sized against that org, and only finishing or deleting
the opportunity removes it. On `ai-demo-space` that is 11 rows, essentially all
of them ACE's own abandoned Phase 4 runs. `sweep-connect` deactivates orphan
opportunities but a deactivated opportunity is still listed and still unreadable.

### Deliver-unit granularity is module-level, not form-level

When `connect_create_opportunity` syncs a Deliver app from CommCareHQ, it
creates **one Connect deliver unit per Deliver app module**, not per form.
A 5-form Deliver app split across 3 modules (e.g. Stage 1: F1+F2+F3,
Stage 2: F4, Shipments: F5) lands in Connect as 3 deliver units, not 5.
Verified live 2026-05-06 against `leep-paint-collection` (see
[#106 finding 12](https://github.com/jjackson/ace/issues/106)).

Practical implications:

- `payment_unit.required_deliver_units` and `payment_unit.optional_deliver_units`
  must reason about modules-as-units. Per-form differentiation isn't
  expressible at this layer — F1's submission and F2's submission both
  count toward the same Stage-1 deliver unit.
- `verification_flags.form_field_rules.deliver_unit_id` is bound to the
  module's deliver unit. A flag like "MUAC ≤ 11.5 cm on F2" applies
  whenever ANY form in the module is submitted; you can't constrain it
  to F2 alone via `form_field_rules`. Per-form gating belongs in the
  CommCareHQ form's `<bind>` constraint logic, not in Connect's
  verification flags.
- Nova's Deliver app blueprint should map "one Connect-paid unit type"
  to "one module". If a PDD's Success Metrics distinguish between
  per-form payments (e.g. "$1 per F2 submission, $0.50 per F3
  submission"), Nova should split those into separate modules so each
  becomes its own deliver unit.

This is intentional today (mirrors how Connect models module-as-task in
its Django data model), not a limitation. Documented here so the next
maintainer doesn't try to "fix" it by attempting form-level granularity
in the verification-flags layer. If Connect ships per-form deliver units
in a future release, update this section and Nova's deliver-unit
guidance together.

### A repeated `entity_id` is PAID AGAIN — the key groups visits, it does not dedup payment

**`entity_id` decides which `CompletedWork` row a visit lands on. It does
not decide how many times that row is paid.** With the opportunity's
`duplicate` verification flag off, a second visit on an existing key is
reset to `pending`, auto-approved like any clean visit, and counted again.
ACE cannot turn that flag on: `connect_set_verification_flags` refuses
`duplicate` (ace#1013), and Connect's verification form force-sets
`duplicate = False` whenever `automatic_visit_verification` is on. So on
every ACE opportunity, **treat a repeated key as a second payment.**

Source (dimagi/commcare-connect `main` @ `3c760f279`, 2026-09-25; ace#2512):

- `form_receiver/processor.py` `process_deliver_unit`: a visit whose key
  already exists gets `status = duplicate`, but only on the NOT-over-limit
  branch. `CompletedWork.objects.get_or_create(opportunity_access, entity_id,
  payment_unit)` shares the ROW, not a single payment.
- `processor.py` `clean_form_submission`: `if opportunity_flags.duplicate:`
  flag it; **`else: user_visit.status = VisitValidationStatus.pending`**.
  Then `auto_approve_visits and status == pending and not flagged` →
  `approved` / `agree`. (`auto_approve_visits` defaults to `True`,
  `duplicate` defaults to `False`, `opportunity/models.py`.)
- `opportunity/models.py` `CompletedWork.approved_count` counts every
  approved visit per deliver unit, and `payment_accrued` is
  `approved_count * payment_unit.amount` — its own docstring says
  *"Includes duplicates"*.
- `opportunity/forms.py` `OpportunityVerificationFlagsConfigForm.save`:
  `if self.auto_verify: instance.duplicate = False`.

**What actually stops a payment on the Connect side** — nothing else does:

1. **`over_limit`** — `max_daily` on the payment unit, `max_visits` on the
   claim limit, or a claim past its end date. An `over_limit` visit is not
   approved.
2. **A verification flag.** Any flag (e.g. a `form_field_rules` row that
   `form_value_not_found`s) makes the visit `flagged`, so it is never
   auto-approved, and under `automatic_visit_verification` it is
   `rejected`. **This is how a per-entity cap is enforced:** the Deliver
   form computes a field that is `yes` only for an in-cap payable encounter
   (e.g. `payable_slot`), and Phase 4 adds a `form_field_rules` row
   requiring `yes`. A clamped index in `entity_id` is belt-and-braces for
   grouping; on its own it pays the over-cap encounter.
3. A human review rejecting the visit.

**Second consequence — non-payable records consume the caps.** The daily /
total counts filter `UserVisit` on `(opportunity_access, deliver_unit)` and
exclude only `over_limit` and `trial`. A visit that is flagged, rejected, or
merely "not payable" in the design STILL counts toward `max_daily` and
`max_visits`. So a PDD that files non-payable record kinds (committee
meetings, did-not-happen reports, over-cap encounters) on the paid
deliver unit and sizes `max_total` to the number of PAYABLE units lets the
unpaid records exhaust the cap, and later payable visits go `over_limit`.
Keep non-payable record kinds on a form with **no `deliver_unit` marker**
(the marker carries no relevance condition), or size the caps for every
record that will carry the marker. On the spark-facilitator design (~13
community + ~13 committee meetings per facilitator, `max_total` 21)
payment would have stopped around week 10.

What would falsify this: on an auto-verified ACE opportunity, two visits
with the same `entity_id`, no flags, under the caps, and
`connect_get_deliver_progress` / the `CompletedWork` showing
`approved_count` 1. Read from source; not yet observed as a live double
payment. *Enforced:* `test/skills/repeat-entity-id-payment.test.ts` fails if
skill, template or playbook prose re-asserts that a repeated key is paid
once.

### A paid visit found false — what the holding org can do

Read from `dimagi/commcare-connect` main @ `27223cc5` (2026-10-02; ace#2610).
This is the mechanism that `training-llo-guide` and LLO-facing content must
describe. The intuitive answer, "reject the visit", mostly does not work on
an ACE opportunity.

- **Manual approve/reject is off under automatic verification.**
  `opportunity/decorators.py` `require_manual_visit_verification` returns 403
  when `opportunity.automatic_visit_verification` is set. It wraps
  `approve_visits`, `reject_visits`, `update_visit_status_import`,
  `review_visit_import` and `user_visit_review` (`opportunity/views.py`). The
  flag is set at create from the `automatic_visit_verification` switch
  (`opportunity/forms.py`, `program/api/serializers.py`). See the section
  above for why ACE opportunities run with it on.
- **An auto-approved visit is locked anyway.** `reject_visits` excludes
  `review_status = agree`, and `bulk_update_visit_status` puts those visits
  in `locked_visits`. Auto-approval sets exactly `approved` / `agree`
  (`form_receiver/processor.py`).
- **The lever that works is the completed-work status import, and it has
  NO UI.** `update_completed_work_status_import` is `opp_standard_access_required` and
  NOT wrapped by the manual-verification guard. `_bulk_update_completed_work_status`
  (`visit_import.py`) sets a `CompletedWork` to `rejected` with a reason.
  `tasks.bulk_update_payment_accrued` then recomputes with
  `exclude(status=rejected)`. Unverified residual: whether the worker's
  displayed earned total drops at once has not been observed live, so content
  tells the LLO to check the Worker Payments tile before paying.
  **But no Connect page links to it** (re-read on main @ `046c7fd7`,
  2026-10-05; ace#2613). `opportunity/urls.py:122-124` registers
  `completed_work_export` and `completed_work_import`. `export_completed_work`
  (`opportunity/views.py:1577`) takes a POSTed `PaymentExportForm` and
  `update_completed_work_status_import` (`:1589-1603`, `@require_POST`) reads
  `request.FILES["visits"]`. A grep of the whole repo for either route name
  or either view name hits only `urls.py` and `views.py`: no template and no
  JS. What the holding org does see is different. The Payments tab
  (`templates/opportunity/payments.html:17-20`) offers **Import Payment
  Records** (`payment_import`: "Username", "Amount", "Payment Date"), which
  RECORDS payments, and **Export Workers for Payments**. The Deliver tab's
  visit import is wrapped in `{% if not opportunity.automatic_visit_verification %}`
  (`templates/opportunity/deliver.html:8,23`), so an ACE opportunity shows
  only Export. So LLO-facing content must not describe a self-service
  rejection. The LLO **holds** the record's payment and sends the record,
  evidence and reason to the program's escalation contact, who gets the
  rejection applied. ACE has no atom that POSTs this import yet.
- **Recorded payments are records, not money.** `payment_delete` deletes a
  `Payment` row and pushes "There has been an adjustment to your earnings"
  (`key: payment_rollback`). The LLO sends workers the money itself and records each payment in
  Connect (Connect's standard worker payment — LLO-facing prose says it that
  way, not "off-platform"; ace#2684), so Connect
  cannot claw anything back.
- **Suspension is the PM's action.** `suspend_user` / `revoke_user_suspension`
  are `opportunity_pm_required`. A suspended worker's subsequent visits are
  set to `rejected` on arrival (`processor.py`: `if access.suspended`).

What would falsify this: a holding-org admin rejecting an auto-approved visit
from the Deliver view on an ACE opportunity, a completed-work status import
row set to `rejected` that leaves `saved_payment_accrued` counted in the
worker's earned total, or a Connect page that links `completed_work_import`
(then the LLO has a self-service path and
`test/skills/no-completed-work-import-ui.advisory.test.ts` should be relaxed).

### Every Connect list VIEW is paginated at 20, and the payload never says so

Connect renders its list pages through `django_tables2`, and the shared
`base_table.html` footer is the only place the pagination surfaces. A scraper
that issues one GET gets page 1 and cannot tell. This bit
`connect_list_opportunities`, whose result feeds a Sigma over `total_budget`
(dimagi-internal/ace#1590) — see `parseTablePagination` +
`test/mcp/connect/unit/list-opportunities-pagination.test.ts` for the walk and
its gate.

The contract, from upstream source (re-read it before trusting this):

| Fact | Source |
|---|---|
| `DEFAULT_PAGE_SIZE = 20`, `PAGE_SIZE_OPTIONS = [20, 30, 50, 100]` | `commcare_connect/utils/tables.py:17-18` |
| `?page_size=n` is honoured ONLY for `n` in `PAGE_SIZE_OPTIONS`; anything else silently falls back to 20 | `commcare_connect/utils/tables.py:111-116` |
| The page parameter is django-tables2 `prefixed_page_field` — per-table, not always `page` | `base_table.html`, rendered into `goToPage('<field>', n)` |
| `paginator.num_pages` is rendered as `max="<n>"` on the page input and as `of <n>` beside it | `base_table.html` |
| The footer renders ONLY when `paginator.count > DEFAULT_PAGE_SIZE`, so its absence means "20 rows or fewer", never "one page" | `base_table.html` |

The one that ruins a naive loop: **an out-of-range `page` does NOT 404.**
`django_tables2/config.py::RequestConfig.configure` runs with `silent=True`,
mapping `EmptyPage` to `paginator.page(paginator.num_pages)` — the LAST page,
HTTP 200. Walking `&page=N` until an error therefore never terminates. Stop on
the declared `num_pages`, or on a page that adds no new ids.

Not every Connect surface is a paginated table: `program_home` renders
`programs = list(programs_qs)` with no paginator
(`commcare_connect/program/views.py`), which is why `connect_list_programs`
returns a whole org in one GET.

**Still single-page as of 2026-08-23**, and liable to under-read on a large
org: `member_table` (pins `page_size=100`, no page loop), `payment_unit_table`,
`deliver_unit_table`, `workers/learn`, `workers/deliver`. Reuse
`parseTablePagination` when one of them starts mattering.

### Work areas (microplanning): pinning a visit to a place

Observed end to end on 2026-12-05 (run `rutf-followup-survey/20261205-1347`, opps 2554/2555 in the PM org; CON-597); token API + assignment added 2026-12-10. Source: commcare-connect `microplanning/{views,helpers,serializers,const}.py`, `form_receiver/processor.py`.

- **There IS a token API for work areas (read 2026-12-10 from commcare-connect main d256e76, `data_export/{urls.py,views/microplanning.py,serializer.py}`).** Same OAuth token auth as `/export/opportunity/<id>/`, path keyed by the **integer** opportunity id, and every write needs the `microplanning` flag (404 "Microplanning flag is not enabled" otherwise) plus opportunity admin:
  - `POST /export/opportunity/<id>/work_areas/bulk_create/`: a JSON list (≤500) of `{slug, ward, centroid, boundary, building_count, expected_visit_count, target_population, lga, state, work_area_group_name, implementation_area_name}`. Upstream turns it into the same CSV rows as the web upload, so the values use the CSV formats (centroid `"lon lat"`, boundary WKT). 201 = importer result; 400 = `{"errors": [...]}`.
  - `GET /export/opportunity/<id>/work_areas/` (send `version=2.0` in Accept): `{id, slug, ward, status, building_count, expected_visit_count, case_id, case_properties, work_area_group, work_area_group_name, username, centroid (GeoJSON), boundary}`. `username` is the assignee.
  - `PATCH /export/opportunity/<id>/work_areas/bulk_update/`: `[{"id": <work area id>, "opportunity_access": <OpportunityAccess id>}]` (≤100; `null` unassigns). It assigns **and** syncs the HQ `work-area` case. **Assigning 404s unless the caller is an ADMIN of a managing org other than the holding org** (`program/utils.py::user_is_opportunity_pm`: program org, supervising org or funder, minus `opportunity.organization_id`). So on an opportunity held by the PM org itself, only an admin of another managing org can assign through the token API. 400 = areas not reassignable; 502 = HQ sync failed (rolled back).
- **The OpportunityAccess id ↔ username map is the missing piece, and `connect_list_microplanning_assignees` reads it.** No token endpoint returns it for every worker: `/export/opportunity/<id>/audit_report_entries/` carries `opportunity_access` + `username`, but only for workers with an audit entry. The atom GETs the session-auth page `/a/<org>/microplanning/<opp uuid>/?assignment_mode=1` and parses its `assignees-data` json_script, which holds every accepted, non-suspended worker. **`assignment_mode=1` is required**: without it the template does not render the block, and the atom raises rather than returning `[]`. Observed on 2554, 2026-12-10: `[{access_id: 16036, username: "1277adbd0ceea89e367d", name: "ACE Test"}]`.
- **Labs drives both through the study's actions** (connect-labs #3615/#3618/#3619/#3917). `microplans_followup_action` `confirm_plan` uploads every household of the study, unassigned, as the acting user, with the planned day and ward as the work area's group name ("Week 1, Tue 10 Nov, Dalori"); `unlock_batch` then assigns one batch at a time, so assigning is the unlock and nothing in Connect had to change. The order of visits within a day is not sent, and changing the plan later leaves the first day written on areas already in Connect. `draw_backchecks` uploads the back checks. (`issue_batch` / `assign` do the same one batch at a time on older studies without a confirmed plan.) `unlock_batch` / `assign` call `bulk_update` once every username has an access id, taken from audit entries, then from the `access_ids` param (pass this atom's output; it is kept on the plan per opportunity). Otherwise they fall back to the CSV + Connect page and say why. Household ids are numbered per study (`HH-0001` …), so **give each study its own Connect opportunity**. Labs refuses a slug that Connect already holds at another place.
- **Live 2026-12-10 on ACE's build opps 2554/2555 (program 518, held by the configured PM org, `connect_orgs.pm_org` — no `nm_org` was set): the token writes are refused, for two Connect-side reasons ACE cannot fix.**
  1. *Flag scope.* `bulk_create` to 2555 returned 404 "Microplanning flag is not enabled for this opportunity", though the web upload to it had worked on 5 Dec. Upstream `flags/models.py::Flag.is_active` checks the flag's opportunities and programs, and checks organizations only through `request.org`. The token views set only `request.opportunity`, so **an org-level `microplanning` flag works for the web pages but never for the API**. **Fixed 2026-12-16 by dimagi/commcare-connect#1943:** an admin of a managing org (not the holding org) turns it on per opportunity with `PUT /api/opportunities/<uuid>/microplanning/` `{"enabled": true}`, i.e. `connect_set_microplanning`. 2554/2555 answer 404 to it for ACE, because the PM org itself holds them (cause 2).
  2. *Holding org.* Assignment through `bulk_update` needs an admin of a managing org other than the holding org (above). An opportunity held by the PM org (no `nm_org`) cannot be assigned by ACE through the token API at all. It needs ACE's two-org shape: held by the NM org, with ace@ an admin of the PM org.

  The token read works with neither: Labs' preview read `work_areas/` on 2554 as ace@. A second study on 2554 hit the household-id clash, and Labs refused it (connect-labs#3619). Until both are in place, Labs falls back to the CSV and the Connect page, and says why.
- **The two-org shape, built 2026-12-11 for the RUTF study (CON-597): opps 2586 (survey) and 2587 (back check) in program 518, held by ACE's NM org, managed by the PM org.** This fixes cause 2 above, and `connect_set_microplanning` fixes cause 1. **Run end to end 2026-12-23 on Labs plan 14010:** flag on for both, `issue_batch` uploaded 94 work areas, `assign` put all 94 on a test worker, 8 back checks the same way on 2587, then 5 surveys and 5 back checks submitted and approved in Connect. The recipe works for any existing program:
  1. `connect_send_llo_invite` from the PM org naming the NM org, then `connect_accept_program_application` at the NM org.
  2. Copy BOTH apps (`commcare_linked_app_copy`, same domain, `linked: false`), then build and release each. The old opps are active on the originals (§ An opportunity cannot be activated while another ACTIVE one uses its Learn or Deliver app), and a fresh Deliver release gives a fresh `DeliverUnit` (§ One `DeliverUnit` per …).
  3. `connect_create_opportunity` with `target_organization_slug` = the NM org; then payment units and activation at the PM org's URL.
  4. Invite a pool test worker. **Accepting the invite is `connect_web_start_learning`, not a claim**: it runs Connect's `start_learn_app`, and the worker then appears in `connect_list_microplanning_assignees` (read at the PM org's URL). An invite that is only listed, not started, returns `assignees: []`.
  5. `connect_set_microplanning` (PM org, `enabled: true`) on each opportunity, before the first upload.

  Two waits look like failures but are not (seen 2026-12-23): Connect Web's Deliver case list stays empty for up to 10 minutes after an assignment (labs re-syncs a worker's cases at most that often, on `connect_web_form_open`), and `microplans_followup_monitor` with `refresh: true` reuses any copy fetched in the last 5 minutes (`FORCED_REFRESH_REUSE_MINUTES`), so refresh after the last visit, not after the first.

  `connect_create_opportunity` can fail with **"Failed to fetch apps from CommCare HQ."** although the key is valid. Connect lists the domain's apps through HQ's application API, which ignores `limit`. On `connect-ace-prod` that list was 28 MB and took 34 s (measured 2026-12-11), so Connect's fetch can time out. The same create succeeded on the next attempt. Retry once before suspecting the key (the `${VAR}`-not-resolved cause, jjackson/ace#106 finding 6, is the other one).
- **The session-auth web upload still works** and was the path before the token API: `POST /a/<org>/microplanning/<opp_uuid>/upload_work_areas/` (multipart `csv_file`), org/opp-admin only. Connect sets no `csrftoken` cookie for ACE's session, so send the token from the page's `hx-headers` (`X-CSRFToken`) as the `X-CSRFToken` header plus `Origin`/`Referer`; a form-field token alone was refused 403 "CSRF token missing". The import is async: poll `import_status/?task_id=` (it reported "created 207 work area(s)"). CSV columns: connect-labs `microplans/CONNECT_IMPORT_CONTRACT.md`. Boundaries may not overlap one another by more than `WORK_AREA_MAX_OVERLAP_RATIO`, so one household = one small square.
- **Assignment pushes cases.** Assigning a work area to a worker who has claimed the opp (web `assignment/save/` or token `bulk_update`, both through `helpers.assign_work_areas_and_sync_to_hq`) upserts an HQ case of type `work-area` (case_name = the area slug; properties `centroid` "lat lon", `bounding_box`, `ward`, `lga`, `state`, `wa_status`, …) owned by that worker. The Deliver app lists those cases; it must never register them.
- **The planned visit day reaches the phone only if the app shows it.** The case property `work_area_group` holds the area's group name; Labs writes the day there (`2026-12-24 Thu, week 1, Mairi`), and the Deliver app needs a column on it, sorted first. Creating or updating an area with a new `work_area_group_name` makes the group; the token API cannot delete one.
- **A worker's work areas from every opportunity in one HQ domain land in ONE case list, and nothing on the case says which opportunity it came from** (seen 2026-12-23: survey households and back checks mixed on one phone). Give each app a case-list filter on its own id prefix (`HH-`, `BC-`), and unassign unvisited areas when a study ends; Labs does that on `close_fieldwork` (connect-labs#3921).
  Households of studies that closed without that unassign stay on the pool test workers' phones, and ids repeat between studies (`HH-0001` again), so match a household by its slug AND the date in its group name (seen 2026-12-25).
- **In Connect Web, a new assignment takes about 8 minutes to show, and a form's location is refused with more than 5 decimals** ("The location isn't valid."). "Could not select case" right after an assignment means wait and retry (2026-12-25, opps 2620/2621).
- **`visit_date` is the form's `timeStart`**, so interview length needs the form's own `meta.timeEnd` (connect-labs#3921).
- **The visit links by case id.** The delivery block's `work_area_id` must be the selected work-area case id (Nova: `connect_activity` delivery `workAreaId: "#work-area/case_id"`). The processor then sets `user_visit.work_area` and moves the area to `EXPECTED_VISIT_REACHED`.
- **A re-visit needs its own opportunity, even inside one organization.** A work area has one assignee and areas may not overlap, so back checks ran as a second opp with its own work areas and its own Learn + Deliver apps (an app can serve only one active opp).
- **Labs draws the back checks; the LLO assigns them, to anyone but the enumerator who did the interview** (Jon, 2026-12-23; connect-labs#3930). Same organization, different person, and the LLO has no say in which households are drawn. **How many, when, who** (J-PAL and IPA guidance, adopted by Jon 2026-12-24; connect-labs#3937): 20% of finished interviews by default (`share` changes it, and is kept on the study), drawn every 3 days or sooner while interviewing goes on, 3 field days to do them, and every enumerator checked at least once in any 7 days. Ask the LLO to name one or two people who only do back checks and pass them as `backcheckers`; Labs warns, but does not refuse, when somebody who also interviews is used. If the LLO has nobody, somebody outside its team should re-check a few. Over 10% disagreement is the red flag, shown with the number of answers it rests on and a next step. Nothing draws by itself: a person presses Draw, and the monitor shows "Next draw by". A draw writes "do not send <name>" and the due day on the work area. The LLO gets the same list as `organisation_list` (the PM passes it on: the download needs access to the plan) and assigns in Connect. Nothing in Connect stops the wrong assignment, so Labs reads it back: `check_backcheck_assignment` previews who got what, and with `run: true` unassigns what went to the original enumerator. If that person visits anyway, the visit is left out of the agreement score and the next draw picks the household again under a new `BC-` id. `assign_backchecks` only suggests who goes by distance; it assigns in Connect only with `assign_in_connect: true`, and refuses the original enumerator. Proven in Connect on 2026-12-24 with two test workers.
- **Stopping an enumerator mid-study** (connect-labs#3960, connect-labs#3961): `watch_enumerator`, then `take_off_enumerator`, then `redo_interviews` in `microplans_followup_action`. Taking somebody off reassigns only what nobody has visited; their visited areas stay theirs. A redo is a new work area (`HH-0001R`) for somebody else; the first interview is kept and the second replaces it in the results. A redo that is refused leaves the household `doubtful`, weight 0. Proven in Connect on 2026-12-25 with two test workers (survey opp 2620, back-check opp 2621).
- **The coverage counters are CHC-only.** The microplanning header metrics count only deliver units `services_delivery_unit` / `no-children-wa` (`const.REQUIRED_DELIVER_UNIT_SLUGS`); any other app shows "--" and a "missing deliver unit IDs" banner while the per-area statuses are correct.

## Changing a live opportunity

This section covers what can be changed on an opportunity that already exists, whether or
not ACE built it. **Read the current value, make the change, then read it back.**
Playwright-backed writes report the POST status, not the saved state.

| Change | How | Limits / not possible |
|---|---|---|
| Name, description, `end_date`, `active` | `connect_update_opportunity` (Playwright; no REST endpoint yet) | `short_description` and slug are truncated at 50 chars without warning (`docs/learnings/2026-05-12-connect-opp-short-description-50-char-trap.md`). **`target_organization_slug` (the holding org) can only be set at create time**, so a wrong holding org cannot be repaired; recreate the opportunity. |
| **Extend a live opportunity (work past the old `end_date`)** | `connect_update_opportunity` `end_date` moves the opportunity ONLY, and its answer lists in `end_date_warnings` the payment units and how many claimed workers still end earlier. A program manager then has to move the payment unit's `end_date` and each worker's limits in the Connect UI. **No atom for either half**, but the per-worker dates ARE readable: GET `/a/<org>/opportunity/<uuid>/add_budget_existing_users` with the Connect session lists each claimed worker's max visits, used visits and end date. Read it before saying anyone is cut off. ACE's session can also change them: POST the same URL with the page's CSRF token, `selected_users=<claim id>`, `end_date=YYYY-MM-DD` and `number_of_visits` empty, then GET it again and diff every row. Get a program manager's yes first. Run on one worker 2026-12-24: only that worker's date moved. | Each claim copies the payment unit's `end_date` into its own limit when the worker claims, and later edits to the unit leave existing limits alone (`OpportunityClaimLimit.create_claim_limits`; dimagi/commcare-connect `opportunity/PAYMENTS.md`). A visit after either the claim's or the limit's date is marked `over_limit` (`check_visit_over_limit`, `form_receiver/processor.py`), so extending only the opportunity leaves work unpaid. Check `connect_list_payment_units` `end_date` against the opportunity's after every extension. Seen on the Accra vendor survey, 2026-12-23: opportunity 31 Dec, payment unit 25 Dec; three of five workers were already on 31 Dec, which an escalation email missed by inferring from the payment unit. |
| **Give a claimed worker's place to someone else (opportunity full)** | Same page, "Existing Connect Workers": select the worker, enter their unused visits, "Decrease Visits", Save. **No atom.** Then the replacement retries the claim, and their end date needs setting if the payment unit's is earlier than the opportunity's. | `AddBudgetExistingUsersForm` lowers `OpportunityClaimLimit.max_visits`, refusing to go below visits already used, and `Opportunity.remaining_budget` is `total_budget` minus those limits. `ClaimOpportunityView` returns `OPPORTUNITY_FULL` while the remainder is below one worker's full budget, so the first trained worker to retry takes the place. Workers with no claim are absent from this page. Read from commcare-connect source and the live page, 2026-12-23; the decrease itself has not been run by ACE. |
| **Raise the total budget** | `connect_request_budget_raise` asks the person ACE is working for to approve the exact raise on canopy with their passkey; `connect_raise_opportunity_budget` then makes it and reads it back. No other atom changes the `total_budget` of an existing opportunity. | Raises only; lowering is done in the Connect UI. Program-manager org only, and never past the program's budget (`AddBudgetNewUsersForm`, dimagi/commcare-connect `opportunity/forms`). One approval is good for one raise of that opportunity from that total to that total. No person behind the turn, no raise. Not yet run on live Connect (2026-12-27). |
| **Add a worker place** | Raise the total budget (row above) by one full per-worker reservation, `Σ(max_total × (amount + org_amount))`; raise the program budget first if it has no headroom | A trained worker who sees "Unable to claim the opportunity" on Delivery is usually this: places are taken at claim time, by workers who never submit too. Count claims against `floor(total_budget / reservation)` before suggesting sync or assessment steps. A program manager can also free a place by lowering an idle worker's limit in the UI. |
| **`start_date`** | **No atom: create-time only.** `connect_update_opportunity` has no `start_date` field (`docs/atom-schemas.md`). | Connect credits no delivery made before `start_date` (job card: "The job has not started yet. You will not earn any progress for work."; `connect_get_deliver_progress` stays at `delivered: 0`). So ACE's build/QA opportunity is created with a start no later than yesterday UTC, via `qaOppStartDate` (`lib/qa-opp-start-date.ts`, `connect-opp-setup` Step 4); a future one cannot be moved and makes Phase 6 deliveries uncreditable for the run (ace#3345, `smallholder-seasonal/20261029-1243`). A program's window CAN move (`connect_update_program` `start_date`). |
| Verification flags | Read the before state with `connect_get_verification_flags`, then write with `connect_set_verification_flags` (both Playwright) | PM-only page, served only when the request org ≠ the holding org (§ PM→NM org-URL matrix). Additive: existing rules are replayed, so a rule cannot be removed — **and nor can an org admin remove one in the UI; see § A form_field_rules row cannot be deleted** |
| Learn passing score | `connect_set_learn_passing_score` | Shared by every opportunity in the holding org on the same Learn app (§ above), so changing it for one changes it for all |
| Add a payment unit | `connect_create_payment_units` | Needs an unbound deliver unit, and a reused Deliver release has none (ace#573) |
| **Change or delete a payment unit (amount, caps, deliver units)** | **No atom; ACE cannot do this.** | Do it in the Connect UI, or create a new opportunity on a fresh Deliver release. |
| **Delete an opportunity** | **No atom.** | Deactivate it (`connect_update_opportunity` `active: false`) or delete it in the Connect UI. A deactivated opportunity is still listed (§ above). |
| Invite / remove workers | `connect_send_flw_invite`, `connect_delete_unaccepted_flw_invites` | The opportunity must be `active` for `/invite_users/` |
| Add an LLO to the program | `connect_send_llo_invite` → `connect_accept_program_application`, then a new opportunity held by that org | Capture the application UUID from the invite POST; `connect_list_invites` never returns it |
| Ship a new app version to a live opportunity | Re-release the app (`commcare-api.md` § Builds and releases) | **UNVERIFIED; see below** |

### A `form_field_rules` row cannot be deleted — and never ask a partner to do it

Once a verification rule exists on an opportunity it is there for the life of that
opportunity. This is **not** an ACE-atom limitation that a human can work around in the
UI, and reading it that way has already cost a partner an impossible instruction
(ace#3410): ACE told the counterpart to "delete two verification rules on the Deliver
screen — only the page you have admin on", and no such page exists for them.

The mechanism, from upstream source:

- The verification-config page builds its rule formset with
  `modelformset_factory(FormJsonValidationRules, FormJsonValidationRulesForm, extra=1)`
  (`dimagi/commcare-connect`, `commcare_connect/opportunity/views/__init__.py:1321-1325`).
  `can_delete` is **not passed**, and Django defaults it to `False`, so the page renders
  no delete control and accepts no `DELETE` key. A Connect **org admin** therefore cannot
  remove a rule, however much admin they hold on the organization.
- **Do not implement `form_json-<i>-DELETE` in the atom.** It is the obvious guess and it
  silently does nothing: `BaseModelFormSet` only consults `DELETE` when `can_delete` is
  true, so with it false Django drops the key and the POST returns success having deleted
  nothing — the "no error means it worked" trap this repo keeps paying for. A removal path
  would need the upstream formset to pass `can_delete=True` first.
- The model *is* registered in Django admin
  (`commcare_connect/opportunity/admin.py:42`, `admin.site.register(FormJsonValidationRules)`),
  so deletion needs a Connect **superuser / staff** account — a Dimagi platform
  credential, not anything an org or program admin has.

**What to do instead.** A stale rule is usually *inert*, not harmful: it fails a visit only
when its `question_path` resolves to its `question_value`. If the question has been removed
from the form, keep a hidden field supplying the passing value and the rule can never fire —
then say so plainly rather than asking anyone to delete it. If the rule must genuinely go,
the opportunity has to be recreated (§ Changing a live opportunity above), which on ACE's
side means a fresh Deliver release and a fresh opportunity (ace#573).

**Never write "delete this rule" into an email, a work order or a training doc.** State that
it cannot be removed, say whether it can fire, and name recreation as the only real removal.

**UNVERIFIED residual: does a live opportunity pick up a re-released app?** Nothing in this
repo has observed it.

Known:
- Connect reads markers from the released build (§ above).
- The HQ app id stays the same across re-uploads.

Not known:
- Whether an existing opportunity re-syncs its deliver units on a new release, or only
  when someone clicks `Sync Deliver Units` in the wizard.
- Whether a new marker or module creates a new deliver unit that then needs its own
  payment unit.
- Whether workers' devices update to the new build before their next visit.

Until someone observes this on a real opportunity:
- After a release that changes Connect markers (forms, modules, deliver-unit slugs),
  check `connect_list_deliver_units` and `connect_list_payment_units`.
- A release that changes only form content is low risk.

Record what you observe here.

- **Observed, content-only case** (connect-fi/20261018-1440, 2026-10-19, `app-modify`):
  - A new unpaid survey module was appended to the live Deliver app. The re-upload updated HQ app `82068840…` in place, from v14 `36e6e2a9…` to v29 `58e74316…`.
  - The existing form XMLs stayed byte-identical and the `<deliver id>`s were unchanged.
  - After the release, `connect_list_deliver_units` and `connect_list_payment_units` at the program org read back exactly as before: 3 units with the same slugs, payment-unit uuids and amounts.
  - The opportunity's app wiring still named the same HQ app id, and the 7 `form_field_rules` (read with `connect_get_verification_flags`) still pointed at the same deliver-unit ids.
  - No `Sync Deliver Units` was needed or clicked.
  - This does NOT settle the marker-change case or device update timing. Both remain unobserved.
- **Observed, marker-change case: a new Learn module** (Kangaroo Care demo program, opp `73985c73…`, EU `connect-demo`, 2026-10-28):
  - A sixth Learn form with a new `kmc_learn-06` marker was added and released (Learn build 165). The released CCZ carried the marker.
  - After the release, the opportunity's learn module table still listed **5** modules. Connect did NOT pick up the new module on its own.
  - Running the opportunity's `Sync Deliver Units` action (the wizard button) brought it to **6**. Deliver units and payment units were unchanged.
  - So after any release that adds or changes Connect markers, run `connect_sync_deliver_units` (the same action), then read back the module and deliver-unit lists. Device update timing is still unobserved.

## Operator runbook

### Required env vars (stored in ACE's Canopy vault on canopy-web)

```
CONNECT_BASE_URL=https://connect.dimagi.com
ACE_HQ_USERNAME=<ace@ HQ username>
ACE_HQ_PASSWORD=<ace@ HQ password>
```

Add or rotate them in the vault (Settings → Credentials), then
`/ace:setup --force-env` and restart Claude Code.

### Establishing a session

Two paths:

- **Automated (default):** the MCP's `PlaywrightSession.getContext()` probes
  `/accounts/login/`. If the response is 200 (anonymous), it auto-runs
  `hqOAuthLogin()` with the `.env` creds. The resulting state persists to
  `~/.ace/connect-session.json` for headless reuse.
- **Manual fallback:** run `/ace:connect-login` to open a headed Chromium
  window, sign in by hand (covers MFA / SSO edge cases the automated flow
  can't handle), and save the resulting state.

`bin/ace-doctor` checks both env-var presence and session freshness.

The REST atoms reuse the same `BrowserContext.request` and the same
session-cookie + CSRF flow as the Playwright atoms — there's no separate
token-auth path today.

### Org-admin role required

For `create_program` and other write atoms to succeed, the configured account
(`ace@dimagi-ai.com` today) must be an **Admin** in the target Connect
organization. `create_program` additionally requires that the org be a
*program-manager* org (`program_manager=True`) — the new automation API
enforces this via the `IsProgramManagerAdmin` permission. Demo/testing
happens in the configured PM org (below).

To grant admin role:
1. As an existing org admin, open `https://connect.dimagi.com/a/<org>/organization/`
2. Members tab → either change the existing member's role to `Admin` or use the
   "Add Member" form (email + role=admin)

### Org setup for a partner clone

A clone (`/ace:clone-to-new-workspace`) rebuilds Connect in the partner's OWN
two orgs. **Since 2026-10-07 ACE creates them itself**: ace@ holds
`all_org_profile_edit_access` (dimagi/commcare-connect#1580, CI-995), and
`npx tsx scripts/clone-setup-checklist.ts create-orgs --workspace <ws>` makes
`<ws>-pm-test` and `<ws>-nm-test` at `/register/organization/` (only `name` is
required; the slug is `slugify_uniquely(name)`; ace@ becomes Admin; a reused
name re-renders the form with "An organization with this name already
exists."). Connect has no org delete yet, so never create probe orgs.

What ace@ still CANNOT do, live 2026-10-07: toggle **Program manager** —
ace@'s view of the org edit page omits it (staff-only fields are dropped from
`OrganizationChangeForm` without `ORG_MANAGEMENT_SETTINGS_ACCESS`). Staff
toggle it on that same edit page, `https://connect.dimagi.com/a/<org>/organization/`
— **never send an operator to Django admin for this** (owner, 2026-10-15,
ace#3014: *"you shouldn't be telling me to go through django admin, there is a
proper edit page I just need to toggle for you"*). That edit page has **no Is
test toggle** (owner, live, 2026-10-15), and a clone needs none: the
noora-health clone went on without it and every read-back passed. So the org
`is_test` flag is not on the checklist at all. The operator checklist links it —
`scripts/clone-setup-checklist.ts print` is the single source of those URLs.

**Read-backs changed with #1580.** `/a/<org>/organization/` now answers 200 for
EVERY org ace@ can profile-edit — i.e. all of them (live: `dimagi`, not a
member, 200) — so it proves only that the org exists. Admin is proven by the
admin-gated `/a/<org>/organization/member_table` (200 for ace-pm-org, 404 for
`dimagi`). `/a/<org>/program/init/` is still 200 only when the org has Program
manager on AND the user is its Admin (`OrgPMRequiredMixin`).
`connect_list_programs` alone cannot tell: `program_home` renders for any org
member.

Without admin role, ace@dimagi-ai.com's view defaults to the
network-member-side ("Apply to Program" buttons) and authoring atoms will
fail with 403.

### Which Connect orgs ACE acts in

ACE runs Connect on a program-manager / network-manager model (CLAUDE.md
§ Phases). Which orgs play those roles is a property of the **instance**, not
of ACE, so it is configuration — resolved in exactly one place,
`lib/connect-orgs.ts` (`resolveConnectOrgs(env)` → `{ pm_org, nm_org, source }`):

| Key (installed `.env`) | Role | Unset |
|---|---|---|
| `ACE_CONNECT_PM_ORG` | Program-manager org: creates programs, invites + accepts the NM org (Phase 4), sets PM-only config (verification rules), sends partner LLO invites, owns solicitations' programs. Must have Program Manager enabled. | The legacy default in `lib/connect-orgs.ts`, so an install that never set it behaves exactly as before. |
| `ACE_CONNECT_NM_ORG` | Network-manager org ACE controls. **Holds Phase 4's build/QA opportunity** (`target_organization_slug`), so every run exercises the real PM→NM flow (operator decision 2026-09-26). | `null` → Phase 4 falls back to the legacy self-managed shape (PM org holds its own opportunity; verification rules cannot be set — ace#2419). |

**Where to set them — and why not the vault.** Put the lines in the
*installed* `.env` (`${CLAUDE_PLUGIN_DATA}/.env`). They are deliberately NOT
stored in ACE's Canopy vault: `bin/ace-setup --force-env` preserves every key
the vault does not hold in its `# --- ACE local-only secrets ---` block, so a
per-instance value survives every rewrite and the vault can never silently
override it. Storing them in the vault would do the opposite — the vault value
would win on every setup.
MCP subprocesses read `.env` at startup, so restart Claude Code after changing
them (CLAUDE.md § MCP changes need a full Claude restart).

**How skills read it.** `/ace:doctor --preflight` emits a `connect_orgs:` block
(`status`, `pm_org`, `nm_org`, `source`); the orchestrator passes it into every
phase dispatch that acts in Connect, and skills say "the configured PM org
(`connect_orgs.pm_org`)" rather than naming a slug. A skill run outside
`/ace:run` gets the same block by running `bash bin/ace-doctor --preflight
--no-live`. The full `/ace:doctor` adds one live check: `GET
/a/<pm_org>/program/` with the ACE session (200 = the org resolves and ace@ can
read its programs; 404 = the slug does not resolve for ace@). The NM org has no
live doctor check yet — the Phase 4 invite (a 400 naming the org) is where a bad
NM slug surfaces. *Enforced:*
`test/lib/connect-orgs.test.ts`, and `test/skills/no-hardcoded-connect-org.test.ts`
fails on any org slug literal in skills/agents/commands/templates/mcp/playbook
outside its reasoned allowlist.

**The Phase 4 flow with `nm_org` set** (operator decision 2026-09-26; ace#2419,
observed on spark-facilitator/20260925-1536). `lib/connect-orgs.ts` `phase4Orgs()` is
the rule:
1. The PM org creates the program and invites the NM org (`connect_send_llo_invite`).
2. The application is accepted (`connect_accept_program_application`). Connect enforces
   this gate itself: `connect_create_opportunity` rejects with *"Organization must have
   an accepted application for this program"*.
3. The opportunity is created **held by the NM org** (`target_organization_slug = nm_org`).
4. Verification rules are set at the PM org's URL. Connect serves that PM-only page only
   when the request org ≠ the holding org (§ PM→NM org-URL matrix), which is why the old
   self-managed shape (PM org holding its own opportunity, still the fallback when
   `nm_org` is unset) could never carry them.

The run records both orgs (`products.connect.pm_org_slug` / `holding_org_slug`; read
them via `runConnectOrgs()`). `target_organization_slug` is create-time only and
`connect_update_opportunity` has no org field, so a wrong holding org has no repair
path. That is why the Playwright create fallback THROWS on a cross-org create instead
of silently creating under the PM org.

**An existing program's org is checked against the run's PM org, never
obeyed.** A program an opp already owns is reused via `opp.yaml.connect.program`;
its recorded URL (`/a/<org>/program/<id>/`) names the org it lives in. Reuse
proceeds only when that org IS the run's resolved `connect_orgs.pm_org` (and the
bound tenancy's PM org); otherwise Phase 4 halts with
`CONNECT_PROGRAM_ORG_CONFLICT` (`resolveReusedProgramOrg`, ace#3128) — clear the
`opp.yaml` block to create a fresh program in the PM org, or add the program's
org to the opp's tenancy. ACE never re-homes a program, and never silently runs
writes in an org outside the opp's tenancy.

### The ACE-owned orgs (pm / nm / llo)

An instance of ACE owns up to three Connect orgs. ace@ is a member (admin) of
each. They play three different parts in the same program, and those parts
cannot be shared:

| `connect_orgs` key | `.env` key | Holds | Never |
|---|---|---|---|
| `pm_org` | `ACE_CONNECT_PM_ORG` | The **program**. Solicitations, the verification-rules page (PM-only), partner invites. It owns the labs call a solicitation is published under. | Holds the build/QA opportunity when `nm_org` is set. |
| `nm_org` | `ACE_CONNECT_NM_ORG` | Phase 4's **build/QA opportunity** (`target_organization_slug`), via the real PM→NM invite + accept. | Owns a program, or wins a call. |
| `llo_org` | `ACE_CONNECT_LLO_ORG` | The **ACE-owned winner** in runs that request the optional `ace_winner` step (`/ace:run --with ace_winner` or `labs_e2e`; spec `docs/superpowers/specs/2026-10-18-optional-labs-e2e-steps.md` § C). The winner's seeded response is bound to it (via its labs org), the award goes to it, and the simulated procurement buys and receives as it. | Is the PM or the NM org. |

**Why they must be distinct.** `lib/connect-orgs.ts` refuses an `llo_org` equal to
`pm_org` or `nm_org`, and `lib/run-workspace.ts` refuses one equal to a tenancy-supplied
org (`CONNECT_ORG_CONFLICT`). The reasons:
- labs refuses to award "a response from their own side": the call's owner can never be its winner;
- a winner that was also the holding org would make the build/QA opportunity and the awarded LLO indistinguishable in every downstream read;
- an opportunity's holding org is create-time only (ace#2919), so a wrong org has no repair path.

**The winner org is instance config, never a partner's.** A partner workspace's tenancy
never supplies one (`connectOrgsFromTenancy` returns `llo_org: null`).
`aceControlledOrgs` includes it, because ace@ belongs to it, so ACE may accept a program
invitation addressed to it. That is the same authority ACE has over its own NM org.

**Preflight.** `connect_orgs:` carries `llo_org` and `source.llo_org`. When it is unset,
the block adds `llo_org_status: warn` plus a remediation. That is a warning, not a
failure, because only a run requesting `ace_winner` needs it. *Enforced:*
`test/lib/connect-orgs.test.ts`, `test/lib/run-workspace.test.ts`, and
`test/skills/no-hardcoded-connect-org.test.ts`. The last refuses the example
slug of every `ACE_CONNECT_*_ORG` key as a literal in skills, agents,
commands, templates and CLAUDE.md. Prose says `connect_orgs.llo_org`.

**Creating the winner org (one-time).** ACE does it with `connect_create_organization` (ace#3170); the mechanics below are what that atom drives.
- Connect has no REST route for creating an org.
- The only path is the HTML wizard at `GET/POST /register/organization/` (`organization_create`, `@login_required`; `dimagi/commcare-connect` `config/urls.py:41`, `commcare_connect/organization/views.py:31`).
- Any signed-in user may create one and becomes its **admin**.
- The form is `OrganizationCreateForm`:
  - `name` is required and checked unique case-insensitively;
  - every profile field is optional (`short_name`, `has_used_connect`, `year_of_establishment`, `team_size`, `flws_managed`, `countries`, `regions`, `primary_sectors`, `website`, `office_address`, `contact_emails`, `eoi_links`, `notes`);
  - `skip_membership` exists only for holders of `ORG_MANAGEMENT_SETTINGS_ACCESS`.
- **The slug is not chosen.** It is `slugify_uniquely(name)` and permanent, so pick the name with the slug in mind.
- `is_test` is not on the form.
- Success redirects to `/a/<slug>/opportunity/`.

- **The current org is not in the header's org list.** Connect's middleware sets `request.org` from the last org visited, and the selector omits it, so a name check against the selector alone can miss an org the caller is already in. The atom also reads the admin-only `member_table` at the predicted slug (200 = the caller administers an org there; 404 = none). Measured live 2026-10-18.

Steps:
1. `connect_create_organization({name, notes, dry_run: true})`, then the same without `dry_run`. Re-running is safe: an org of that name the caller belongs to comes back as `existing: true` and nothing is posted. There is no delete.
2. Put the returned slug in the installed `.env` as `ACE_CONNECT_LLO_ORG`, inside the `# --- ACE local-only secrets` block (a key the vault does not hold, so `/ace:setup --force-env` preserves it).
3. Fully restart Claude so the MCP subprocesses re-read `.env`.
4. Register it on the labs side through `supply_chain_org_upsert` with `connect_organization_id`. `supply-chain-setup` does this.

This instance's winner org: `ACE Test LLO (Synthetic)`, created 2026-10-18 by ace@ (sole member, admin). Its slug is in `.env`, not here (see the hardcoded-org rail above).

### PM→NM org-URL matrix (live, 2026-09-26)

Phase 4 in `pm-nm` mode acts on an opportunity whose program org (PM) and
holding org (NM) differ, so every opportunity-scoped atom is reachable at two
URLs. Connect's authority is `org_opportunity_access` + `is_opportunity_pm`
(`commcare_connect/program/utils.py`): the holding org AND the program org both
get ADMIN on the opportunity, but `is_opportunity_pm` — which gates PM-only
views — is `ADMIN and request.org != opportunity.organization`. The REST
automation views (`/api/opportunities/<id>/…`, `/api/programs/<id>/…`) take no
org from the URL at all and authorise an admin of either org.

**Probe objects** (throwaway, left in place, named for sweep): program
`777f9060-8f26-43bb-aad1-b8f1d7df22db` ("ACE-IT-20260926-PMNM PM→NM probe") in
the PM org `ace-pm-org`; application `68b0a689-7326-4c13-a21e-ef492db3a738`
(`ace-nm-org`, accepted); opportunity `7bfcb845-015c-416a-a200-9795c68dfc55`
(int 2297, `20260926-0000 · ACE-IT PM→NM probe`, is_test, held by `ace-nm-org`,
active); deliver unit 7084; payment unit `c4d325e3-b58f-417d-8b8c-74cc94a4cfae`
(server id 2593); one form_field_rule (`probe meeting yes`); FLW invite for the
unregistered test number `+74260009999`. Apps: spark-facilitator/20260925-1536's
released Learn `cc3aaedcfa9a47729873d4915e12d226` / Deliver
`0d877e0f7bc14382b34f4a843803ca0a` on `connect-ace-prod`.

| Atom | Transport | `/a/<pm>/…` | `/a/<nm>/…` | Evidence |
|---|---|---|---|---|
| `connect_create_program` | REST | ✅ | n/a | program above |
| `connect_send_llo_invite` (organization = nm) | REST, org-agnostic | ✅ | — | → `status: invited`, `program_application_id` returned |
| `connect_accept_program_application` | REST (`ProgramApplicationAcceptView` authorises a **program-org** admin) | ✅ | — | → `status: accepted` |
| `connect_create_opportunity` (target = nm) | REST | ✅ | — | create response `organization_slug: ace-nm-org`; DU 7084 ≠ the PM-org DU 7083 for the same app |
| `connect_get_opportunity` | HTML | ✅ | ✅ | identical fields both; `dashboard_read: setup_incomplete` pre-PU, `ok` after activation. NB the atom ECHOES the input slug as `organization_slug` — it is not the holding org |
| `connect_list_deliver_units` | HTML | ✅ | ✅ | same `server_id` 7084 |
| `connect_set_verification_flags` | HTML, **PM-only** | ✅ `form_field_rules_saved: 1` | ❌ 302 → detail (now typed `verification_page_pm_only`) | ace#2419 resolved for `pm-nm` mode |
| `connect_create_payment_unit(s)` | REST, org-agnostic | ✅ | (same endpoint) | PU 2593 on DU 7084 |
| `connect_activate_opportunity` | REST, org-agnostic | (same endpoint) | ✅ | `active: true` |
| `connect_send_flw_invite` | REST, org-agnostic | ✅ | (same endpoint) | `invited_count: 1` |
| `connect_list_flw_invites` | HTML | ✅ | ✅ | row present both |
| `connect_list_payment_units` | HTML | ✅ full row | ⚠️ row WITHOUT `payment_unit_uuid` / `amount` / `org_amount` | the NM-org table omits those columns |
| `connect_get_learn_progress` / `connect_get_deliver_progress` | HTML | ✅ | ✅ | empty worker lists both |
| `connect_list_invoices` | HTML | ✅ | ✅ | `[]` both. Upstream: `invoice_pay` / ticket-link are PM-only (`is_opportunity_pm`); invoice create/status label the actor by org |
| `connect_get_learn_passing_score` | HTML, program-scoped | ✅ 80 | ❌ 404 | the init-edit form lives under the program's org |
| `connect_list_opportunities` | HTML | ✅ lists it (`holding_organization_name: ace-nm-org`) | ✅ lists it | the two orgs render different table classes (`OpportunityList.get_table_class`); until ace#2506 the parser read only the PM one — 0 rows at the NM org, and the PM table's holding-org subtitle mislabelled `short_description` |

**Rule for ACE: act at the PM org's URL for every opportunity operation**, both in Phases 4–6 of a build and for any later change to a live opportunity. Every
surface above serves there, including the ones that do not serve at the NM org.
The holding org matters for WHERE the opportunity lives (its canonical URL,
reviewer membership — `share-run-access` grants viewer in the holding org, which
`org_opportunity_access` gives VIEW on the opp) and for `target_organization_slug`.

**ace#573 does not cross orgs.** `ManagedOpportunityCreateSerializer` keys
`CommCareApp.objects.get_or_create(...)` on the HOLDING org, and
`DeliverUnit.get_or_create(app=deliver_app, …)` hangs off that row. The probe
reused a Deliver app whose PM-org DeliverUnit (7083) was already bound to
spark-facilitator/20260925-1536's payment unit; the NM-held opportunity got a
fresh DeliverUnit (7084) and its payment unit created without touching 7083.
Within ONE holding org the constraint still applies — each run builds fresh
apps, so it does not bite Phase 4. The same keying means the Learn
`passing_score` row is per holding org too.

### Re-running probes

When Connect changes an HTML template upstream, only the *Playwright-backed*
atoms break. Each domain has a probe script under `scripts/probe-connect-*`
that documents the live HTML contract; re-run the relevant probe to update
the fixture, then update the regex in `mcp/connect/backends/html-scrape.ts`
until its unit test passes against the new fixture. REST atoms only break
when the JSON contract on `commcare-connect` changes — much less frequent.

## Adopting future REST endpoints

When commcare-connect ships an additional REST endpoint that maps to one of
the still-Playwright-backed atoms (`update_program`, `update_opportunity`,
`set_verification_flags`, the `list_*` reads, invoices):

1. Implement the method in `mcp/connect/backends/rest.ts` (replaces a stub).
2. Flip the `capability-map.ts` entry from `PLAYWRIGHT` to `REST`.
3. Flip the dispatch line in `mcp/connect/backends/composite.ts`.
4. Delete the corresponding `playwright.ts` method + its HTML fixture test.
5. Bump VERSION; ship.

When all atoms have flipped, `auth/playwright-session.ts` can be replaced
with token auth and the entire `playwright.ts` backend deleted.

## Staging

There is no separate staging instance for Connect today. Tests against
production use a name-prefix isolation pattern (`ACE-IT-<timestamp>`) to avoid
clobbering real data, and run inside the configured PM org
(`ACE_CONNECT_PM_ORG`, § Which Connect orgs ACE acts in), which is expected to
be provisioned for this kind of dogfood.

If a real staging URL becomes available, set `CONNECT_BASE_URL` in `.env`
to point at it; no other code changes needed.

## Related learnings

- `docs/learnings/2026-05-12-connect-opp-short-description-50-char-trap.md` — `short_description` silently truncated at 50
- `docs/learnings/2026-05-17-connect-slug-length-50-char-trap.md` — `LearnModule` / `DeliverUnit` slug 50-char 500
- `docs/learnings/2026-05-12-connect-uncaught-domain-exceptions.md` — view-handler exceptions surface as opaque 500s
- `docs/learnings/2026-05-18-connect-gates-deliver-on-learn-completion.md` — Learn completion gates Deliver (one-way)
- `docs/learnings/2026-05-14-invite-verification-deferred.md` — the invite-verification atom that was designed, not shipped
