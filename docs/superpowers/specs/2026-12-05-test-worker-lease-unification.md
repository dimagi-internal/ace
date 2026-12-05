# Test-worker lease unification: one lock per PersonalID test account

**Status:** shipped (see § What shipped). **Owner:** Jon Jackson.
**Issues:** ace#3631, dimagi-internal/canopy-web#3137 (canopy-web#3139), connect-labs#3469, connect-labs#3484.

## Problem

ACE's Connect test workers (`ACE Test`, `ACE Test 2` … `ACE Test 10`; `+74260000101…110`) are
PersonalID accounts. Any sign-in as one of them is a recovery that moves the account to the
newest device, so two users of one account break each other. Three things use them:

1. **Device sessions** (local AVD, leased emulator): `mcp/mobile` via `lib/test-worker-lease.ts`,
   locked by canopy-web's `test-worker` **pool lease** (slot `worker-N`, ace#2955).
2. **connect-web**, the worker app on the web in connect-labs (`connect_labs/connect_web/`):
   people in the browser and agents through the labs MCP `connect_web_*` tools, locked by
   connect-web's **own** `WorkerSession` checkout.
3. **Demo personas** that must stay put for days (Edesia: ACE Test 5–8; Sprouts: 3–4).

Two independent locks guard the same accounts, and neither knew about the other:

- A device sign-in strands a connect-web session; connect-web then re-signs-in with the backup
  code, which signs the device out (connect-labs#3458).
- A connect-web checkout ignored device leases, and the device auto-pick ignored connect-web.
- **Every ACE session is ONE labs user** (ACE's `LABS_MCP_TOKEN`), and connect-web allowed one
  checkout per labs user. Concurrent ACE sessions therefore shared one slot: a checkout in one
  session silently ended another's, and the other's next write landed as the wrong worker.
  Incidents: 2026-12-03 (thread `1a23dde8fa2d049b`, Sprouts recording on ACE Test 10 vs Edesia
  work on ACE Test 5–7: "Save report" failed with "This worker hasn't been invited to this
  opportunity", ace#3631); 2026-12-04 (provisioning Sprouts workers 3/4 collided with another
  session).
- Nothing reserved the demo personas: any session could take ACE Test 5 mid-demo.

Evidence the slot was per labs user, before the fix: `connect_labs/connect_web/models.py`
`UniqueConstraint(fields=["user"], condition=Q(ended_at__isnull=True), name="connect_web_one_open_session_per_user")`
and `service.check_out` ending "the user's other open session"; ace#3631 records
`connect_web_workers → "checked_out": "ACE Test 5"` while the turn needed ACE Test 10.

## The one-lock model

**canopy-web's `test-worker` lease is the single source of truth for who holds an account.**
In plain words: every test worker is checked out from canopy-web like a library book. A phone or
emulator session, an agent's script, or a person in the connect-web browser all ask canopy-web;
each worker has one holder at a time, labelled with who and why; demos keep their personas with a
named reservation that lasts days and that nobody else is handed; an idle hold returns on its own
after 15 minutes; anyone can see who holds what.

| Who | Takes | Label |
|---|---|---|
| Device session (auto-pick) | canopy lease; canopy-web picks a slot no lease holds and no reservation sets aside | `host=… pid=… session=… turn=… caller=…` |
| Person in the connect-web browser | connect-web checkout → labs takes the canopy lease on that worker's slot (signed as the `connect-labs` host site) | `<name> in connect-web (site connect-labs)` |
| Agent through labs `connect_web_*` (ACE drivers) | handled connect-web checkout → labs takes the lease | `<holder> (<labs user>) in connect-web` |
| Demo | a canopy-web **reservation** of slots; only checkouts acting for it are handed them | — |

The slot ↔ connect-web worker mapping is labs-internal: canopy slot data `public.phone` equals
`PoolWorker.phone_number` (fallback: `public.name` = `display_name`).

### connect-web checkouts are per caller, not per labs user (connect-labs#3469)

`connect_web_checkout(worker, holder="…")` returns a `checkout` handle; every other
`connect_web_*` tool takes `checkout`. A labs user may hold any number of handled checkouts and
one default checkout (the pages'); a worker is still held by exactly one checkout. A worker held
by any other checkout, including another of your own sessions, is refused, naming the holder,
unless idle and `take_over`. A call on an ended handle fails `CHECKOUT_LOST` naming who holds the
worker now and does nothing as the worker. No handle = the old default-slot behaviour (browser,
older callers).

### Reservations

On canopy-web (`CapabilityReservation`; `list_capability_reservations` / `set_capability_reservation`
/ `delete_capability_reservation`, agent `ace`, capability `test-worker`): `edesia-demo` = worker-5…8,
`sprouts` = worker-3…4. Auto-assignment never hands a reserved slot to an acquire that does not
name the reservation; naming the slot without it is 409 (`TEST_WORKER_SLOT_RESERVED` in ACE). A
reservation runs at most 90 days and is renewed by setting it again. ACE acts for one with
`ACE_TEST_WORKER_RESERVATION` (device) or `reservation` (connect-web checkout); a person in the
connect-web picker clicks "Use for <reservation>".

**Consequence to watch:** ordinary device checkouts draw from the unreserved slots. A 4-worker test
(case sharing) needs four of them free. If `TEST_WORKER_POOL_EXHAUSTED` keeps naming busy slots,
grow the pool (`skills/test-worker-pool` § Add a worker) rather than shrinking a reservation mid-demo.

## Migration (done)

1. connect-labs#3469: handled connect-web checkouts (`connect_web.0006`).
2. canopy-web#3139 (closes canopy-web#3137): reservations, a `holder` on every lease, and
   `POST /api/sites/capability-leases`, a host site taking the same lease, signed with its own key
   and allowed per capability (`PUT …/capabilities/test-worker/sites` = `["connect-labs"]`).
3. connect-labs#3484: every connect-web checkout takes/heartbeats/releases the canopy lease
   (`connect_web.0007`); the picker and `connect_web_workers` show canopy's holder and reservation.
4. ACE: reservations moved to canopy-web; `config/test-worker-reservations.json`,
   `lib/test-worker-reservations.ts` and `lib/connect-web-busy.ts` deleted; device checkouts send
   `holder` and `reservation` in the acquire body and let canopy-web pick the slot; connect-web
   drivers no longer take a lease of their own (labs does).

## What shipped

- A device session and a connect-web checkout can no longer hold one account at once, whichever
  starts first: the second is refused with the first's label.
- Reservations bind every caller, not only ACE processes.
- Still separate: connect-web holds its own copy of each worker's backup code
  (`CONNECT_WEB_POOL_JSON`, Secrets Manager `labs-jj-app-connect-web-pool`), because canopy-web's
  slot secrets are sealed to ACE's devices and labs is not one. Adding a worker therefore still
  updates that secret.
