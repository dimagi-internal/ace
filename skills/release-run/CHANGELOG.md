# release-run — change history

History for [`SKILL.md`](SKILL.md), kept out of the skill body so it is not loaded on every invocation. Append new rows here.

## Change Log

| Date | Change | Author |
|---|---|---|
| 2026-10-03 | Share-only release: executes the validated plan's share actions and nothing else (owner decision, ace#2620). | ACE team |
| 2026-10-05 | `--waive` (ace#2707): the plan's waived eval blockers are shown in the approval prompt; the gate refuses waivers that differ from the validated ones. | ACE team |
| 2026-10-05 | `--from-thread` derives Dimagi staff on the thread as **reviewers** (workspace invite + grants + own email), never cc; `--cc` is an explicit opt-in only (ace#2720, operator correction: "we want dimagi people to be invited into the workspace if they are on the project"). | ACE team |
| 2026-10-05 | `--cc` (ace#2706): each `email` action sends with the plan's `cc` (Dimagi staff, no grant) via `bin/ace-email --cc`; the gate refuses a cc that differs from the validated one; `--from-thread` derives reviewers + cc with `$RC thread-recipients`. | ACE team |
| 2026-10-07 | Step 4 also logs every sent email to `release-run_comms-log.md` at the run root (date, thread_id, message_id, to, cc, gist — never the body), so `inbox-triage` §b.1 routes reviewer replies by `thread_id`. A release has no phase folder, so the run root is its home; the shares-only ratchet allows exactly this write (ace#2780). | ACE team |
| 2026-10-08 | Every release `ace_web_invite` carries role `editor` (`RELEASE_ACE_WEB_ROLE`), regardless of the reviewer's `:viewer`/`:editor`; Connect org role unchanged (`viewer`). Owner directive (Jonathan): "everyone ace invites in as part of a release should be editor". Existing READY verdicts need re-validation (the plan hash changes). | ACE team |
| 2026-10-08 | Existing ace-web members (ace#2770): a reviewer the plan records as already a member gets no invite and the existing-member email (`email-body --already-member <role>`, no accept link); a member below editor is raised by the new `ace_web_role` action (`PATCH …/members/<user_id>`); an `ace_web_invite` answering 409 "already a <editor/admin/owner>" is a satisfied `already-member` grant, and that reviewer is sent the existing-member email instead of being left NOT DONE (live repro: `/ace:release spark/spark-facilitator/20261004-1706`, step 27). | ACE team |
| 2026-10-16 | Labs makes no call (ace#3020): `clone-to-new-workspace` § 4c copies the dashboards into the run's own labs program, whose labs workspace lists the clone's Connect orgs as LLOs, so the `connect_org_member` grant is the Labs grant. The old text claiming the clone had widened a domain allowlist was wrong and is gone. | ACE team |
