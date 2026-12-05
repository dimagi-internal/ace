# Test-worker lease unification: one lock per PersonalID test account

**Status:** partly shipped 2026-12-05 (see § What shipped vs what's filed). **Owner:** Jon Jackson.
**Issues:** ace#3631 (closed by this work), dimagi-internal/canopy-web#3137 (the rest), connect-labs#3469.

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
Everything else is a view of it or a stopgap until canopy-web can carry it alone.

| Who | Takes | Then |
|---|---|---|
| Device session (auto-pick) | canopy lease on a slot it **chose**: not reserved for another use, not held by a lease, not in active connect-web use | signs the device in |
| connect-web driver (ACE script) | canopy lease on the worker's slot (`claimSlot`, by name) | a **handled** connect-web checkout; the handle rides on every call |
| Person in the browser | connect-web default checkout only (gap: § Filed) | — |
| Demo reservation | named reservation of slots; only checkouts acting for it may take them | — |

The slot ↔ connect-web worker mapping is by **name**: canopy slot data `public.name` equals the
connect-web `PoolWorker.display_name` (`worker-5` ↔ "ACE Test 5"). connect-web deliberately does
not expose phones (`test_workers_show_who_holds_each` asserts it), so the phone is not the key.

### connect-web checkouts are per caller, not per labs user (connect-labs#3469)

`connect_web_checkout(worker, holder="…")` returns a `checkout` handle; every other
`connect_web_*` tool takes `checkout`. A labs user may hold any number of handled checkouts and
one default checkout (the pages'); a worker is still held by exactly one checkout. A worker held
by any other checkout, including another of your own sessions, is refused, naming the holder,
unless idle and `take_over`. A call on an ended handle fails `CHECKOUT_LOST` naming who holds the
worker now and does nothing as the worker. No handle = the old default-slot behaviour (browser,
older callers).

### Reservations

`config/test-worker-reservations.json` names reserved slots (today `edesia-demo`: worker-5…8,
`sprouts`: worker-3…4). A checkout acting for a reservation (`ACE_TEST_WORKER_RESERVATION`, or a
driver's `use`) may take its slots; every other ACE checkout skips them, and asking for one by
name is `TEST_WORKER_SLOT_RESERVED`. This binds ACE processes only, which is why reservations are
filed on canopy-web.

**Consequence to watch:** ordinary device checkouts now draw from worker-1, 2, 9, 10. A 4-worker
test (case sharing) needs all four free. If `TEST_WORKER_POOL_EXHAUSTED` starts naming
reservations, grow the pool (`skills/test-worker-pool` § Add a worker) rather than shrinking a
reservation mid-demo.

## Migration

1. connect-labs#3469 deployed (migration `connect_web.0006_checkout_handles`: two columns, the
   per-user constraint narrowed to default checkouts). Existing open sessions are default ones,
   unchanged.
2. ACE drivers move to handles: `lib/connect-web-checkout.ts` (`ConnectWebCheckout`);
   `scripts/edesia-demo` uses it through `LabsClient.worker` and refuses a raw
   `connect_web_checkout`. A labs that answers without a handle is refused
   (`NO_CHECKOUT_HANDLE`): no driver runs on the shared slot again. Ad-hoc calls
   (`scripts/labs-call.ts`) pass `holder` and then `checkout` by hand.
3. The mobile MCP's checkout skips reserved slots and workers in active connect-web use
   (`lib/connect-web-busy.ts`, read through ACE's labs token; skipped with a log line when absent
   or failing). Takes effect on the next full Claude Code restart (MCP code).
4. When canopy-web#3137 lands: move reservations to canopy-web, send `holder` on acquire, have
   labs acquire the canopy lease for a **person's** connect-web checkout, then delete the ACE-side
   reservation file and `connect-web-busy` (the lease alone answers both).

## What shipped vs what's filed

Shipped (2026-12-05):
- connect-labs#3469 (merged, deployed): handled connect-web checkouts, `CHECKOUT_LOST`, holder
  shown in `connect_web_workers` and the worker picker.
- ACE (this PR): `ConnectWebCheckout` (canopy lease + handle, typed loss), reservations file and
  rules, slot-choosing auto-pick in `TestWorkerCheckout` (`claimSlot`, `slotForWorkerName`,
  `busyElsewhere`), edesia-demo driver on handles.

Filed: dimagi-internal/canopy-web#3137 — (1) named reservations with long expiry that
auto-assignment skips, (2) a holder label on a lease, (3) a scoped service credential so labs can
acquire/check the same lease when a person checks a worker out in connect-web.

Not done: a person's browser checkout does not take a canopy lease (needs #3137 part 3); until
then the device path avoids it by reading connect-web, but a person can still check out a worker
a device session holds.
