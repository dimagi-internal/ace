# Edesia Kangaroo Care demo: reset and bootstrap

One command puts the Kangaroo Care demo on connect-web back to its starting
state, whatever state it is in, and checks the result:

```bash
npm ci                                              # once per checkout
npx tsx scripts/edesia-demo/reset.ts --dry-run      # what it would do (reads only)
npx tsx scripts/edesia-demo/reset.ts                # reset + verify (about 20 minutes)
```

> **Workers are checked out like library books (canopy-web `test-worker` lease).**
> Every `connect_web_*` call acting as a worker goes through `LabsClient.worker`
> (`lib/connect-web-checkout.ts`): a **handled** connect-web checkout (`holder` =
> `ace edesia-demo <host> pid <pid>`, acting for the canopy-web reservation
> `edesia-demo`), and the `checkout` handle on every call. connect-web takes the
> canopy-web lease on the persona's slot for that checkout, so no device session or
> other driver can use the persona at the same time. A raw `labs.call('connect_web_checkout', …)`
> throws: use `labs.worker.checkout(row, {takeOver})`. If the checkout is lost, the
> next call throws `ConnectWebCheckoutLost` instead of writing as the wrong worker.
> ACE Test 5–8 are held for the canopy-web reservation `edesia-demo`
> (`list_capability_reservations ace test-worker`; renew it with
> `set_capability_reservation` before it expires). Nobody else is handed them. Design:
> `docs/superpowers/specs/2026-12-05-test-worker-lease-unification.md`.

It ends with a checklist and `RESULT: GREEN` (exit 0), or names the row that is
not green (exit 1). It needs ACE's usual credentials on this machine: the
plugin-data `.env` (`LABS_MCP_TOKEN`, `ACE_HQ_EU_*`, Connect login) and the labs
browser login that `bin/labs-walkthrough-login.ts` refreshes at the start of the
workers step.

A reset can also be run in parts, e.g. when a step fails or a shell caps a
command's run time. The create step prints the opportunity to continue on:

```bash
npx tsx scripts/edesia-demo/reset.ts --steps create
npx tsx scripts/edesia-demo/reset.ts --steps workers --opportunity <uuid> --workers 5
npx tsx scripts/edesia-demo/reset.ts --steps workers --opportunity <uuid> --workers 6,7,8
npx tsx scripts/edesia-demo/reset.ts --steps messaging,verify --opportunity <uuid>
```

A worker step closes that worker's open cases and registers the families again,
so re-running it after a failure starts that worker over.

## What the demo is

| | |
|---|---|
| HQ | EU, project space `connect-demo`; the streamlined apps "Learn Kangaroo Care" (`00a9aad4…`) and "Deliver Kangaroo Care" (`39ad1984…`), never the "(original backup)" ones |
| Connect | program 380 "Community Kangaroo Care – Nigeria" (NGN) in `ace-pm-org`; the demo opportunity "Kangaroo Care Home Visits – Kano · Demo" is held by **Kano Health Initiative** (`kano-health-initiative`, Halima's org and the employer workers see). The live opportunity 2383 (held by `ace-nm-org`) is never touched |
| connect-web | <https://labs.connect.dimagi.com/connect-web/>, signed in as connect-web's pool workers |
| Messaging | labs Messaging on program 380, channel "Community Kangaroo Care", answered by canopy agent `connect-helper` (skill `general-help`) |

Personas (`config.ts`):

| Persona | Pool worker | State after a reset |
|---|---|---|
| Maryam | ACE Test 5 | Learn done, certified 10/10, claimed. Families: Zainab Musa with baby Aminu (born 28 days ago at 33 weeks, 1,350 g, discharged from Murtala Muhammad Specialist Hospital; registered 1,480 g; visits 1,650 → 1,870 → 2,100 g, Plumpy'Mum given each visit), Hauwa Ibrahim with Fatima (1 visit), Amina Sani with Usman (registered). A NGN 9,000 mobile-money payment recorded and left unconfirmed. |
| New recruit | ACE Test 6 | Invited only: the opportunity is a job offer, Learn not started. |
| Team member A | ACE Test 7 | Certified, claimed, Rabi Lawal + Khadija, 2 visits. |
| Team member B | ACE Test 8 | Certified, claimed, Ladi Garba + Yusuf, 1 visit. |

Every Learn module, assessment, registration and visit is a real form filled in
through connect-web (Formplayer runs every calculation and constraint), with
photos from `photos/`, and dated on the story's calendar (`config.ts`: Learn a
few weeks back, Aminu registered 25 days ago and visited 21, 14 and 7 days ago,
the team's visits likewise), so "days since last visit" and visit history read
naturally and today's live visit is the only one dated today. See § Dates.

Pre-seeded messages, in order on each phone:

| Worker | Playbook | What shows |
|---|---|---|
| ACE Test 6 | `job-offer` (flow `welcome`) | The job offer for Kangaroo Care home visits in Kano |
| ACE Test 7, 8 | `certificate` (no handler) | Congratulations on passing Get Certified |
| ACE Test 5 | `visit-verified` (agent) | Visit verified → Maryam asks how Aminu is doing → card with Aminu's weights against the 2,500 g goal |
| ACE Test 5 | `payment-notice` (agent) | NGN 9,000 sent → Maryam asks what she earned → earnings card |
| ACE Test 5 | `stock-low` (agent) | Plumpy'Mum running low → Maryam asks how many are left → stock card |

`kc-assistant` is the inbound playbook: anything a worker writes when no
conversation is open goes to `connect-helper`, grounded on the Kangaroo Care
protocol and the demo's case facts (`messaging.ts`).

## The live demo

1. Open connect-web and check out **ACE Test 5** (Maryam). If someone holds her,
   connect-web offers a take-over once their session is idle.
2. Halima's view: the holding-org opportunity page the checklist prints
   (`https://connect.dimagi.com/a/kano-health-initiative/opportunity/<uuid>/`) shows the team,
   their deliveries and earnings.
3. Maryam's opportunity: the NGN 9,000 payment waits for her to **confirm** it.
4. Home Visits → Aminu → record visit 4: weight **2,285 g** (`photos/scale-2285.jpg`
   is the matching scale photo), Plumpy'Mum sachets eaten and given.
5. Messages → "Community Kangaroo Care": the visit-verified, payment and stock cards
   are there. Ask: *"Zainab says Aminu is feeding less than before. What should I
   do?"* — `connect-helper` answers in about 30 s with the danger-sign steps and a
   checklist card.
6. The new recruit: check out **ACE Test 6**; the opportunity is a job offer →
   accept → Learn.

To send a playbook live (e.g. `certificate` after the recruit passes), preview and
confirm it with labs `messaging_start` for that worker.

## What a reset does

1. **Preflight**: the HQ space is Connect-ready; workers 5–8 are free in
   connect-web's pool (an idle checkout is taken over; a busy one stops the reset).
2. **Retire**: deactivates every earlier demo opportunity in program 380 and
   soft-deletes the earlier app copies. Opportunity 2383 is never touched.
3. **Create**: copies both streamlined apps (`Learn Kangaroo Care · Demo`,
   `Deliver Kangaroo Care · Demo`), builds and releases them, raises the program
   budget if the new opportunity would not fit, then creates, funds (8 seats),
   activates and renames the opportunity and invites workers 5–8, and sets
   its connect-web surface to **Aiki** (`connect_web_surface_set`; `LABS.surface`
   in `config.ts`), so the demo opens on Aiki with no `?surface=` in the URL
   (`?surface=connect-default` still shows the Android replica for one session).
4. **Workers**: as each worker in connect-web: accept the invite, every Learn
   module, Get Certified, claim; close the worker's cases left from earlier resets;
   register families and babies; home visits; photos. Then the payment.
5. **Messaging**: messaging on for program 380, the playbooks written, open
   conversations with the demo workers closed, the seeds sent and answered.
6. **Verify**: reads everything back and prints the checklist.

### Why a fresh opportunity and fresh app copies

- Learn completion is one-way per (worker, opportunity), so a worker can only be
  shown "starting Learn" again on a new opportunity.
- Connect binds a released Deliver app's deliver units to the first opportunity's
  payment units in a holding org (ace#573): a second opportunity on the same app
  cannot pay.
- Connect refuses to activate an opportunity that shares its Learn or Deliver app
  with another active opportunity ("Cannot reactivate opportunity with reused
  applications", `Opportunity.shares_app_with_active_opportunity`). The live
  opportunity 2383 stays active on the original apps, so the demo runs on copies.
- One HQ mobile user per (worker, project space) keeps its cases across
  opportunities, so the reset closes them (`commcare_close_cases`); the Deliver
  app also refuses a baby whose name and mother's phone match one already
  registered (closed ones included), so each reset ends the mothers' phone numbers
  with its own day and time.

### The holding org

The demo opportunities are held by **Kano Health Initiative**
(`kano-health-initiative`), an ACE-owned Connect org (ace@ is its admin)
standing in for the partner, so the worker's job card and Halima's view show a
real-sounding employer instead of `ace-nm-org`. It was set up once, on
2026-12-05: `connect_create_organization` → `connect_send_llo_invite` (program
380) → `connect_accept_program_application` (application `554fdb50…`), the
accept run with `ACE_CONNECT_CONTROLLED_ORGS` including the org (the accept
gate only accepts for orgs ACE controls). The holding org is create-time only,
so opportunities created before then stay with `ace-nm-org`.

### The program budget

Connect refuses an opportunity that does not fit in the program's budget less
every opportunity already in it. The reset reads that sum from Connect's own
program card ("Allocated Budget", `connect_get_program`
`include_allocated_budget`), which counts every opportunity of program 380. An
unfinished opportunity in ANOTHER program of `ace-pm-org` can no longer block
it: the org-wide per-opportunity sum cannot tell which program such an
opportunity is in (its dashboard redirects to the setup wizard), and is used
only when the card states no figure.

## Known limits

- **Dates.** Connect dates a visit by the form's `meta/timeStart` (a Learn
  module by `timeEnd`), and Formplayer stamps both with its own clock, so a form
  submitted through connect-web is always dated today. So for a past event the
  reset fills the form through connect-web, reads the finished instance
  (`connect_web_form_instance`), moves its dates back (`backdate.ts`: meta
  times, case `date_modified`, and every date on or after today; earlier dates
  are left alone), submits it to HQ's secure receiver as ACE's API user with the
  photos attached, and discards the connect-web session
  (`connect_web_form_discard`). HQ forwards it to Connect as usual; Connect then
  shows e.g. Aminu's visits on 14, 21 and 28 Nov for a 5 Dec reset (verified
  2026-12-05). Residual: values the form computed as day counts from today
  (`days_since_reg`, `visit_timeliness`) keep today's arithmetic; the claim is
  dated today (Connect sets it).
- **Message history.** PersonalID keeps every message, so a reset sends a
  worker only the seeds their channel does not already show as one run
  (`seedsAlreadyShown` in `plan.ts`): an unanswered job offer that is already
  the latest is not sent again, and Maryam's three cards are sent again only
  from the first one missing. Messages after the run (a presenter's live
  question) stay. A recruit who answered the offer gets a fresh one.
- **New opportunities reach labs hourly.** labs reads a new opportunity's workers
  only after its hourly `refresh_opportunities`, so right after a reset labs still
  holds each worker's stage from the previous demo opportunity. The demo playbooks
  therefore have no stage filter. A pool worker labs has never seen in program 380
  needs that refresh before the messaging step.
- **Cards are the agent's choice.** `connect-helper` decides whether a reply is a
  card. The program context says which answers read best as cards; the checklist
  requires the visit-verified card and reports the rest.
- **Photos** are drawn (`make-photos.ts`), not photographs: no licence question,
  and each scale photo shows the weight its form records.

## Files

| File | What |
|---|---|
| `reset.ts` | The command: steps, verification, checklist |
| `config.ts` | Where the demo lives; personas, families, visits, payment |
| `plan.ts` | Pure: demo-opportunity matching, budget, form answers, photo choice, checklist (tested in `test/scripts/edesia-demo.test.ts`) |
| `connect-setup.ts` | Connect + HQ through ace-connect atoms (the real MCP server, spawned over stdio) |
| `workers.ts` | Worker actions through labs `connect_web_*` |
| `forms.ts` | Formplayer form driver: answer rules, Learn checks, assessment scoring |
| `media.ts` | Photo answers and Formplayer sync through connect-web's page API (the MCP tools cannot upload a photo) |
| `messaging.ts` | Playbooks, program context, seeds |
| `clients.ts` | The ace-connect stdio client and the labs JSON-RPC client |
| `make-photos.ts`, `photos/` | The demo's photos and their generator |

## RUTF demo (Edesia, 14 Dec 2026): data review and launcher

A separate, synthetic-only demo: no HQ app, Connect opportunity or test worker is touched.
Its stops are the RUTF section of the shared demo launcher <https://labs.connect.dimagi.com/labs/p/user/ace/demo/>
(the standalone /rutf-demo/ page was retired on 21 Dec 2026).

- `rutf-showcase.ts`: the four showcase children on synthetic opportunity 10243 (program
  10242), all Worker 13, each one story (recovering; sachets not coming back; MUAC falling,
  referred; a weight the scale photo contradicts). `photos <folder>` cuts
  Beth's real sachet, scale and MUAC photos (Drive folder 15lrPSBL-nULLTsrwqgQWiA5u_BYBy3fW, never committed: this
  repo is public) (the value is in the blob id: `synth-rutf-scale-10680` = variant 1
  of 6.80 kg); `patch` prints the `synthetic_visits_patch`
  payload (connect-labs#3645). The photos live in the labs stock-image folder's `rutf-full`,
  `rutf-empty`, `rutf-scale` and `rutf-muac` subfolders.
- `rutf-dashboard.jsx`: workflow 14086 (run 14088), programme → partner → worker → child,
  `layout=phone|desk` (phone draws the page inside a phone-sized frame on a desktop screen); the child view is a visit review with each photo beside its number.
- `rutf-phone-apps.ts` + `phone-app/`: the RUTF Learn and Deliver apps on a phone, as personal pages
  /labs/p/user/ace/rutf-learn-app/ and /rutf-deliver-app/. `ccz.ts` turns the released app (`commcare_download_ccz`) into
  data, `phone.jsx` runs it (the Kangaroo Care Deliver mock's CommCare engine, plus repeats, nested menus and Yes/No
  grids), `rutf-seed.ts` holds the made-up families. A photo question gets the real photo nearest the number typed. After
  a change to the apps: download both again and `publish`. The built pages hold the real photos: never commit them.
- `demo-launcher.jsx`: the whole /demo/ launcher (Connect, Kangaroo care, RUTF, Messaging). RUTF has
  its own Desktop | Phone switch.
- `rutf-manager-dashboard.jsx`: workflow 14628 (run 14631) on opportunity 10243, a synthetic copy of the RUTF
  Manager Dashboard CBI uses (workflow 27846 on real opportunity 2230), read on 21 Dec 2026 with a read-only
  token Beth approved. Its seven pipelines are copies on 10243 (14621–14627). Real data the original embeds (FLW
  names, CBI's HQ referral export, exported supervisor observations) is removed; FLWs are put in a community by
  their number. Supervisor observations stay empty (they come from opportunity 2348, which has no synthetic twin).
- `rutf-stock-gps.ts`: adds what the dashboard's RUTF stock planning and screening map read and the generator does
  not emit: a sachet ledger per worker (300 opening, 300-sachet restocks, two workers with unexplained drops), visit
  times and ids, and a GPS point per child round settlements in its worker's community. Re-run after
  `rutf-publish.ts patch` whenever program 10242 is regenerated. A patch clears the visit cache: reload it with
  `data_describe load_missing`, and do not pin the cache (`workflow_ensure_visit_cache` hold) before patching, or the
  dashboard keeps serving the pinned visits until the hold runs out.
- `rutf-publish.ts patch|dashboard|launcher`: pushes each of the above to labs.

A regeneration of program 10242 replaces its visits and drops the patch: run
`rutf-publish.ts patch` again, then warm the cache (`workflow_ensure_visit_cache`
definition 14086, `include_images: true`).
