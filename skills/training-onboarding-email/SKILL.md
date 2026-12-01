---
name: training-onboarding-email
description: >
  Internal /ace:run step — Draft the LLO onboarding email body.
user-invocable: false
disable-model-invocation: false
---

# Training Onboarding Email

Produce the onboarding email body — the message Phase 9
`llo-onboarding` sends to each LLO admin once the opportunity is
configured and ready. Audience: an LLO admin opening their inbox who
needs to (a) understand they have a new opportunity, (b) know how to
accept and start, (c) know where to ask questions.

## When to run

Phase 6 (`qa-and-training`), after the Connect opportunity exists
(Phase 4) and the OCS widget is configured (Phase 5). Phase 9
(`llo-onboarding`) reads this file and substitutes per-LLO
personalization tokens at send time.

## Inputs (read from Drive)

Pipeline-only: drafts the onboarding email from a run's PDD and training materials.

| Source | Artifact | Used for |
|---|---|---|
| Phase 1 | `ACE/<opp>/runs/<run-id>/1-design/idea-to-pdd.md` | one-paragraph opp framing for the email body |
| Phase 4 | `ACE/<opp>/runs/<run-id>/4-connect/connect-opp-setup.md` | opportunity **name only** — never its URL (see § The partner's opportunity link) |
| Phase 9 (`run_state.yaml`, if present) | `phases.solicitation-management.products.selected_llo.opportunity_url` | the partner's own opportunity link for the CTA |
| Phase 4 (`run_state.yaml`) | `connect.payment_units` | payment-summary line |
| Phase 5 | `ACE/<opp>/runs/<run-id>/5-ocs/ocs-setup_widget-handoff.md` (`widget_url`) | widget link in the email |
| Phase 6 (per-artifact training siblings) | `6-qa-and-training/training-llo-guide.md`, `training-flw-guide.md`, `training-quick-reference.md` | links to the docs LLO will use |

## Output

Single file: `ACE/<opp>/runs/<run-id>/6-qa-and-training/training-onboarding-email.md`.

## Format

Markdown email body. Phase 9 substitutes these tokens at send time:

- `{{LLO_NAME}}` — the LLO admin's display name
- `{{LLO_FIRST_NAME}}` — first name only, for the greeting
- `{{LLO_ORG}}` — the LLO's organization name

Everything else is opp-level and bakes into the source email body.

```markdown
Subject: Your new ACE opportunity is ready — <Opportunity Name>

Hi {{LLO_FIRST_NAME}},

Your team's new ACE opportunity is configured and ready for FLW
invites. Here's everything you need to start.

## What this opportunity is about

<one-paragraph opp framing from PDD intervention summary, ~3-4 sentences>

## Your one next step

**Accept the opportunity invite** here — it takes about 5 minutes, and
we'd like it done by <deadline: absolute date, or "within 3 working
days">:
<the partner's opportunity link — see § The partner's opportunity link>

## Then, before your FLWs start

- **Read the LLO Manager Guide** — your operations playbook:
  <Drive URL of training-llo-guide.md>
- **Print the FLW Quick Reference card** for each FLW:
  <Drive URL of training-quick-reference.md>
- **Send the FLW Training Guide to your roster**:
  <Drive URL of training-flw-guide.md>

## What FLWs get paid

<one-line summary from connect.payment_units — amount per visit + max-per-day;
a `[PROPOSED]` rate/fee is printed as proposed, per
`skills/_training-template.md § Payment figures and payment channel`>

## Where to ask questions

The OCS support widget at <widget_url> answers questions about this
opportunity in particular — payment rules, verification flags, the
education message script, what to do when X. Open it any time.

For platform-level questions or escalations, reply to this email.

## Next 48 hours

We'll check in once your first 5 FLW submissions land to make sure
quality looks right. If you have questions before then, ping the
widget or reply here.

Thanks for partnering with us, {{LLO_FIRST_NAME}} — looking forward
to seeing the data.

— The ACE team
ace@dimagi-ai.com
```

## The partner's opportunity link

The CTA links the **partner's own** Connect opportunity, and in Phase 6 that
opportunity does not exist yet. The Phase 4 opportunity
(`phases.connect-setup.products.connect.opportunity.url`) is ACE's build/QA
vehicle, held by ACE's own NM org (or its PM org when no NM org is
configured) — CLAUDE.md § Phases, ace#2419. A partner cannot open it. The
partner's opportunity is created in Phase 9 by `llo-onboarding` (step 2b), on
fresh app copies, and recorded at
`phases.solicitation-management.products.selected_llo.opportunity_url`
(`opportunity_id` beside it).

So the CTA link is, in order:

1. **`selected_llo.opportunity_url`** from the current run's `run_state.yaml`,
   when it is set — the email is being (re)drafted after Phase 9 made the
   partner's opportunity.
2. Otherwise this exact labelled placeholder, verbatim:

   `[PLACEHOLDER — your organisation's Connect opportunity link, sent when your opportunity is set up]`

   `llo-onboarding` replaces it with `selected_llo.opportunity_url` at send
   time.

**Never** the Phase 4 opportunity URL, and never any URL whose `/a/<org>/`
segment is one of ACE's own Connect orgs (`connect_orgs.pm_org` /
`connect_orgs.nm_org` from `lib/connect-orgs.ts`, shown by
`bash bin/ace-doctor --preflight --no-live`; on a workspace run, the run's
`products.connect.pm_org_slug` / `holding_org_slug`). Do not type an org slug
— resolve it. (ace#3000)

## Format rules

- **Personalization tokens use `{{TOKEN}}` syntax** so Phase 9 can
  substitute. The set is fixed: `LLO_NAME`, `LLO_FIRST_NAME`,
  `LLO_ORG`. Don't introduce new tokens without coordinating a
  Phase-7-side update.
- **Every URL is a real URL** — no `<insert link here>` placeholders.
  The exceptions are the partner-opportunity placeholder in § The
  partner's opportunity link, which must appear verbatim when
  `selected_llo.opportunity_url` is not yet set, and the support-assistant
  placeholder below on a no-public-link run; every other input is
  available at the time this skill runs.
- **A run with NO chatbot in scope (ace#3320).** When
  `run_state.yaml.scope.chatbot.included` is `false` (`isChatbotIncluded`,
  `lib/chatbot-scope.ts`), the programme declared it has no support chatbot:
  drop the widget line from § Where to ask questions and "ping the widget"
  from § Next 48 hours entirely — no URL, no placeholder, no mention of an
  assistant. Questions go to the reply-to address and the named contacts.
  `skills/_training-template.md § No chatbot in scope`.
- **A run with no public chat link (ace#3222).** When
  `phases.ocs-setup.products.ocs_chatbot.public_link_withheld` is set (or
  `run_constraints.no_public_chat_link`; `resolvePublicLinkWithheld` in
  `lib/ocs-widget-handoff-check.ts` reads both), there is no widget URL to
  give. In § Where to ask questions, put this labelled placeholder in place of
  `<widget_url>`, verbatim (`NO_PUBLIC_LINK_SUPPORT_PLACEHOLDER`):

  `[PLACEHOLDER — how to reach the support assistant, sent once the support route for this program is decided]`

  Never promise a link, never print the OCS console URL or the embed
  credentials as a route the LLO can open, and never invent an ad-hoc line
  (connect-fi/20261018-1440's "Your supervisor will share…" read oddly to an
  LLO admin). Drop "ping the widget" from § Next 48 hours too.
- **One paragraph per section.** This is an email, not a manual; LLOs
  scan and click.
- **Subject line on the first line, prefixed `Subject:`** so Phase 9
  can extract.
- **Word count: 200-350 (excluding URLs).** Longer emails get skimmed
  and key links missed; shorter feels dismissive. This band is the
  eval's, not an independent judgement — `training-onboarding-email-eval`
  scores `length_discipline` 10 only inside 80–350, so 200–350 is the
  intersection of "not dismissive" and "scores clean". Do not restate it
  as a wider band here; the eval is authoritative (ace#1673).
- **Exactly ONE primary call to action, and it carries a deadline, a
  time estimate, and a real link.** Everything else is a follow-on, not
  a competing ask — a four-item numbered "getting started" list reads as
  four CTAs and the independent eval scores that shape at 3 (ace#1654).
  Preserve the "Your one next step" / "Then, before your FLWs start"
  split above; don't collapse them back into one numbered list.

## Process

1. **Read inputs.** Drive paths in the table above.

2. **Resolve the send scope FIRST — it decides which links this email carries.**
   Call `resolveSendScope` from `lib/training-send-scope.ts` with whatever
   subset the operator named for this send (`resolveSendScope(['training deck'])`
   for "send only the training deck"), or with nothing when they named no
   subset, which keeps the default: every training artifact is linked.

   **The scope governs SENDING only. Every training artifact is still
   generated** — the producers run unconditionally, and narrowing a send must
   never be implemented by skipping one. See that module's header for why
   (the two halves are routinely conflated, and the conflation deletes
   capability).

   Record the resolved scope in the phase summary via `describeSendScope`, so a
   reader can tell a deliberately-narrow email from one that lost a link.

3. **Resolve sibling-doc Drive URLs for the in-scope artifacts only.** For each
   key in `scope.keys` (canonical names map to llo-manager-guide,
   flw-training-guide, quick-reference), look up the file's
   webViewLink via `drive_list_folder` on
   `ACE/<opp>/runs/<run-id>/6-qa-and-training/`. If an **in-scope** doc
   doesn't exist yet, that's a phase-ordering bug — fail with a clear
   pointer. An out-of-scope doc that is missing is not this email's problem.

4. **Compose the email body** using the format above. Keep it tight. Omit the
   sections that would link an out-of-scope artifact rather than leaving a
   heading with nothing under it.

5. **Self-check before write.** Verify:
   - Subject line is present and ≤ 78 chars
   - Every URL is a real URL (no `<...>` placeholders, no `TODO`) — except
     the verbatim partner-opportunity placeholder and, on a no-public-link
     run, the verbatim support-assistant placeholder
   - The CTA link is `selected_llo.opportunity_url` or the verbatim
     placeholder, and **no URL in the body is under an ACE Connect org**
     (`connect_orgs.pm_org` / `connect_orgs.nm_org`) — in particular not the
     Phase 4 opportunity URL (ace#3000)
   - Word count 200-350, excluding URLs
   - Every **in-scope** sibling doc is linked, and **no out-of-scope artifact is
     linked or attached** — assert both with `assertSendScopeRespected(scope,
     <artifacts this email encloses>)`. On an unscoped send this is the previous
     behaviour: all sibling docs linked.
   - On a no-chatbot run (`scope.chatbot.included: false`, ace#3320) there is NO widget line at all and this criterion is `n/a`. Otherwise:
   - Widget URL is the actual `widget_url` from
     `5-ocs/ocs-setup_widget-handoff.md` — or, on a no-public-link run
     (`public_link_withheld` set), the verbatim support-assistant
     placeholder from § Format rules and no OCS URL at all (ace#3222)
   - The three personalization tokens are used (none more, none
     fewer)
   - Exactly one primary CTA, and it carries a deadline, a time
     estimate, and a real link (ace#1654)

6. **Write** to `ACE/<opp>/runs/<run-id>/6-qa-and-training/training-onboarding-email.md`
   **as a NATIVE Google Doc via `drive_create_doc_from_markdown`** — NOT
   `drive_create_file`, which uploads the body as `text/plain` so every `##`,
   `**`, `|` and `---` stays a literal character on the page. This document is
   read by a human (the LLO contact who receives this email body), and a partner opening it should see headings,
   bold and tables, not markdown source. The renderer round-trips: a properly
   formatted doc exports back to clean markdown via
   `drive_read_file(exportAs: 'text/markdown')`, so nothing machine-readable is
   lost — whereas a `text/plain` upload exports ESCAPED (`\---`, `run\_id`).
   Same find-or-create semantics: a same-name file under the parent is
   overwritten IN PLACE, so the fileId — and any sharing already applied to it —
   survives. (dimagi-internal/ace#1338; sibling of the PDD fix, ace#1061.)

   **Then persist the source markdown — the same string, written twice.**
   Immediately after the render, write the EXACT bytes you just passed to
   `drive_create_doc_from_markdown` to
   `ACE/<opp>/runs/<run-id>/6-qa-and-training/training-onboarding-email.source.md` via
   `drive_upload_binary` with `mimeType: 'text/markdown'` — the same atom
   `skills/_training-template.md` prescribes. **NOT
   `drive_create_doc_from_markdown`**, which renders the source copy into a
   Doc and destroys the very bytes this step exists to preserve; and **NOT
   `drive_create_file`**, which does exactly the same thing while LOOKING like
   the safe choice. `drive_create_file` always creates a Google Doc and has no
   `mimeType` to change that — the key used to be dropped by its schema, so
   this step produced a second rendered Doc and the DOC-FIDELITY check compared
   one Doc against another built by the same importer (ace#1991). It now
   refuses the key and names this call. `drive_upload_binary` uses Drive's
   media-upload path, so the file lands as `text/markdown` and
   `drive_read_file` returns it verbatim.

   Why it is not optional: the renderer CONSUMES its input. Once the Doc
   exists the markdown you composed exists nowhere, and the `.md` in the
   published name is display text, not a file — `drive_list_folder` over a
   finished run returns every one of these as
   `application/vnd.google-apps.document` with no sibling markdown. That is
   what leaves `run-surface-audit`'s `DOC-FIDELITY-UNVERIFIED` — the only
   check that compares what was PUBLISHED against what was WRITTEN, and the
   only one that could have caught a guide silently losing 44 screenshots and
   224 words with every other check green (ace#1418) — permanently
   unresolvable, because its `--doc-source` remediation has nothing real to
   point at. One extra call turns a blocking gate from decorative into
   operable. (ace#1687 half 2; declared `sourcePersisted` in
   `lib/artifact-manifest.ts`, enforced by
   `test/lib/source-persisted-artifacts.test.ts`.)

7. **Self-evaluate (LLM-as-Judge).** Five criteria:
   - **Subject + token discipline:** subject ≤ 78 chars, exactly
     `LLO_NAME`/`LLO_FIRST_NAME`/`LLO_ORG` tokens used
   - **URL hygiene:** the 3 doc URLs and the widget URL are real URLs,
     not placeholders; the opportunity link is the partner's
     `selected_llo.opportunity_url` or the verbatim partner-opportunity
     placeholder, and no URL is under an ACE Connect org
   - **Word budget:** 200-350 words, excluding URLs
   - **Audience fit:** professional but warm; no jargon-heavy
     phrasing
   - **Call to action:** grade all four of —
     1. **exactly one PRIMARY ask.** "Getting started" is a numbered
        list of four actions; name which one is the ask (accept the
        opportunity invite) and let the other three read as what
        follows, not as four competing CTAs.
     2. **a deadline.** Absolute ("by Friday 12 Sept") or relative
        ("within the next 3 working days"). "Soon" is not a deadline.
     3. **a time estimate** for the primary ask ("takes about 5
        minutes").
     4. **a named link or contact** for that ask — the partner's own
        opportunity URL (`selected_llo.opportunity_url`) or, before Phase 9
        creates it, the verbatim partner-opportunity placeholder. Either
        satisfies this item; "your Connect dashboard" does not. **A link to
        the Phase 4 opportunity, or to any URL under an ACE Connect org
        (`connect_orgs.pm_org` / `connect_orgs.nm_org`), fails this item and
        caps the criterion at 3** — the partner cannot open it (ace#3000).

     Score 10 only with all four present. Missing a deadline OR a time
     estimate caps this criterion at 6. No CTA at all, or multiple
     competing CTAs, caps it at 3 — and cap the OVERALL self-score at
     6.5, because that is where the independent eval lands.

   Verdict to `ACE/<opp>/runs/<run-id>/6-qa-and-training/training-onboarding-email_verdict.yaml`.

   **Why the CTA criterion exists (ace#1654).** This rubric had four
   criteria and none of them was CTA, while
   `training-onboarding-email-eval` weights **call-to-action
   effectiveness at 0.25** with a `-5` hard deduct — so 25% of the
   independent score rode on an axis the producer was never asked to
   check. On bednet-check-2-visit/20260825-1310 the producer self-graded
   **9.3** and the independent eval returned **6.90 / warn** (no
   deadline, no time estimate, diluted CTA): a **2.40** delta, well
   outside the ±1.5 target. The artifact was revised to **8.95 / pass**,
   so the artifact was never the defect — the missing axis was. A
   self-eval that cannot see the axis it is graded on inflates on it
   every time. The anchors above are deliberately the eval's own, so the
   two rubrics agree; **keep them in sync with
   `skills/training-onboarding-email-eval/SKILL.md § LLM-as-Judge
   Rubric` — if they diverge, the eval is authoritative.**

8. **Hand off.** Print Drive URL + verdict summary.


9. **Share it anyone-with-link.** The onboarding email is a deliverable a partner opens from
   the run summary — a private Doc opens only for accounts explicitly shared on
   it, so a recipient following the link hits *You need access*. Nothing
   upstream catches this: the doc exists, has the right words, passes every
   content eval, and returns a 401 that a link checker reasonably reads as
   "auth-gated" (the correct verdict for a Connect/HQ/OCS login gate, the wrong
   one here).

   ```
   drive_set_anyone_with_link(fileId: <docId>, role: 'commenter')
   ```

   `role: 'commenter'` rather than `reader` — a partner reviewing a training
   deliverable should be able to leave feedback on it. Do this at creation, not
   as a cleanup step: on hh-poverty-targeting/20260722-1341 all six training
   links shipped private and were shared by hand afterwards. (ace#902; enforced
   by `test/lib/recipient-facing-artifacts.test.ts`.)

## MCP Tools Used
- `ace-gdrive`: `drive_set_anyone_with_link` — share the deliverable (ace#902).

- `ace-gdrive`: `drive_read_file`, `drive_create_doc_from_markdown` (the guide —
  human-facing prose, must render), `drive_upload_binary` with `mimeType:
  'text/yaml'` (the verdict YAML — machine-parsed, so it must be stored as REAL
  BYTES; `drive_create_file` makes a Google Doc, whose export turns every `\n`
  into `\r\n\r\n\r\n`, and it has no mimeType parameter — see
  `skills/_training-template.md § Machine-parsed artifacts must not be written as
  Google Docs`), `drive_list_folder`

## Mode Behavior

- **Auto:** Run end-to-end.
- **Review:** Pause after step 4, show drafted email.
- **Dry-run:** Steps 1-4, skip write. Verdict with `dry_run: true`.

## Products

- `ACE/<opp>/runs/<run-id>/6-qa-and-training/training-onboarding-email.md`
- `ACE/<opp>/runs/<run-id>/6-qa-and-training/training-onboarding-email_verdict.yaml`
- `run_state.yaml.phases.qa-and-training.products.training.docs.onboarding_email` — `{file_id, title: "Onboarding email", web_view_link}` typed handoff. Multi-writer block: apply via read-modify-write per `skills/synthetic-data-generate/SKILL.md § Step 6`. See `agents/qa-and-training.md § Products` for the full slot table.

## Payment figures and payment channel (shared contract)

Follow `skills/_training-template.md § Payment figures and payment channel — one
contract, all six skills` (dimagi-internal/ace#2683, #2684). A rate, fee, budget
or date the PDD marks `[PROPOSED]` is printed as proposed, with who sets the
final figure — the payment unit's configured amount is named only as what the
app shows for now. The payment channel is described in the template's
canonical wording (Connect accrues the earned total; the organisation sends the
payment and records it in Connect), never as "Connect pays automatically" and
never as "off-platform".

## Phase-ordering invariant

This skill must run **after** the other per-artifact training skills
(`training-llo-guide`, `training-flw-guide`, `training-quick-reference`,
`training-faq`) because the email body links to their outputs. Phase 6
sequencing in `agents/qa-and-training.md` enforces this.

## Why a separate skill

The onboarding email is consumed by Phase 9, not Phase 6. Pulling it
into its own skill makes the Phase-6 → Phase-8 boundary cleaner: this
skill produces the artifact Phase 9 reads, with no other Phase-6
side effects.

Sixth and final of the per-artifact training skills. The legacy
`training-materials` umbrella was removed in 0.10.89; the Phase 6
agent now dispatches each child directly.


## Program facts

Facts that **more than one artifact asserts** — who pays the field worker, the caps, the payment
conditions, consent order, the name of each captured field — have exactly one correct value per
run. They are defined in [`skills/_program-facts.md`](../_program-facts.md).

Read the settled value from the PDD. Never re-derive it here, and never infer it from another
artifact — that is how drift starts. If the PDD has not settled it, propose a value there for
confirmation rather than deciding silently in this document.

Round 1 of `tekzal/20261013-2314` shipped a work order and four training documents that disagreed
on who pays the worker. The partner stopped there and rated the round 2/4.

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
