# training-onboarding-email — change history

History for [`SKILL.md`](SKILL.md), kept out of the skill body so it is not loaded on every invocation. Append new rows here.

## Change Log

- v3 (0.13.1000): Tighten the word band **200-400 → 200-350 (excluding
  URLs)** in all three places it is stated (§ Format rules, Process step 4,
  Process step 6). The producer authorised a band its own eval penalised:
  `training-onboarding-email-eval` scored `length_discipline` (0.05) 10 only
  inside 80–350, and `clarity` (0.30) capped at 6 at ≥ 350 — so an email in
  the upper half of the producer's own band lost **0.35 of total weight** for
  complying. Measured on hh-poverty-targeting/20260824-1404: a 390-word email
  scored clarity 6.5 and length_discipline 6.0, ~0.5 of overall 8.375 being
  the divergence rather than the artifact. Same class as ace#1654 (a producer
  graded on an axis it cannot see) and resolved the same way — the eval is
  authoritative, the producer moves. The eval side dropped `clarity`'s
  length anchors so length is scored in exactly one dimension. Closes
  ace#1673; enforced by `test/skills/onboarding-email-word-band.test.ts`.
- v2 (0.13.99x): Add the **call to action** criterion to the Step 6
  self-eval, and split the format template's four-item "Getting started"
  list into one primary ask plus follow-ons. Closes ace#1654 — the
  self-eval had no CTA dimension at all while
  `training-onboarding-email-eval` weights it 0.25 with a `-5` hard
  deduct, producing a 2.40 self-vs-independent delta on
  bednet-check-2-visit/20260825-1310 (9.3 self → 6.90/warn independent →
  8.95/pass after revision). The eval was NOT weakened to match.
- v1 (0.10.84): Initial skill. Owns `training-onboarding-email.md` only.
- 2026-10-15: **The CTA no longer links the Phase 4 opportunity (ace#3000).** Since the PM→NM flow (ace#2419) that opportunity is held by ACE's own NM org and the partner cannot open it; the template told the producer to link it and self-eval criterion 4 rewarded it. The CTA now carries `selected_llo.opportunity_url` when Phase 9 has recorded it, else a verbatim labelled placeholder that `llo-onboarding` fills; any URL under an ACE Connect org caps the CTA criterion at 3. Repro: `smallholder-seasonal/20261015-1402`. *Enforced:* `test/skills/partner-artifacts-no-phase4-opp-url.test.ts`.
- 2026-09-06: **The `.source.md` companion goes through `drive_upload_binary`, not `drive_create_file` (ace#1991).** `drive_create_file` ALWAYS creates a Google Doc; it has no `mimeType` that changes that, and the key a caller passed to try was dropped by the MCP schema. So this step produced a SECOND rendered Doc and `run-surface-audit`'s `DOC-FIDELITY-UNVERIFIED` compared one Doc against another built by the same importer — passing structurally while unable to detect the content loss it exists to catch. Measured on `poverty-graduation/20260905-0924`: 57,178 bytes sent, 58,470 read back, every `#`/`**`/`>`/pipe-table marker gone. `skills/_training-template.md` had prescribed `drive_upload_binary` since 2026-09-01; the six producers had not followed it. `drive_create_file` now REFUSES a `mimeType` and names the `drive_upload_binary` call in the refusal. *Enforced:* `test/lib/source-persisted-artifacts.test.ts` + `test/mcp/gdrive/create-file-mimetype.test.ts`.
