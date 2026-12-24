# `training-*` skill template

Shared conventions for the per-artifact training skills under Phase 6.
Six skills (`training-llo-guide`, `training-flw-guide`,
`training-quick-reference`, `training-faq`, `training-deck-generate`,
`training-onboarding-email`) plus the renderer (`training-deck-render`)
all follow the same skeleton. This file documents the shared shape so
each skill body can reference it instead of duplicating boilerplate.

This is a **reference document**, not a skill. It is not invoked.
Excluded from the skill catalog because the filename starts with `_`.

## Skeleton

```markdown
# <Skill Name>

(1-3 sentence framing — what artifact this skill produces, who reads
the artifact, what Phase 6 sequence position the skill occupies.)

## When to run

(Phase 6 sequencing — which sibling skills must run before, which
skills consume this artifact.)

## Inputs (read from Drive)

| Source | Artifact | Used for |
|---|---|---|
| <phase> | `<path>` | <purpose> |

## Output

Single file: `ACE/<opp>/runs/<run-id>/6-qa-and-training/<artifact>.md`

## Format

(Markdown skeleton or YAML schema for the artifact. Each per-artifact
skill defines its own; do not try to share.)

## Format rules

(Per-artifact rules: word budget, voice/tone, screenshot embedding
policy, structural conventions. Each skill's audience and re-run
semantics drive different rules — do not try to share.)

## Support channel — one contract, all six skills (dimagi-internal/ace#1303)

**Worker-facing artifacts** (`training-flw-guide`, `training-quick-reference`,
`training-faq`) name a support channel the worker can actually reach:

1. a **human** — the LLO coordinator / Partner Trainer — as a labelled
   fill-in block the LLO completes at onboarding:

   ```
   Your coordinator: ______________________   Phone: ______________________
   Call them if: <the PDD's own escalation triggers>
   ```

   This needs nothing from the app, so it is true on every build. It is the
   floor, not one option of two.

2. an **in-app route ONLY when the run's own evidence shows one exists**
   (dimagi-internal/ace#2106).
   Naming a grievance/complaint menu, a "Report a problem" option, or any
   other in-app control requires BOTH: the PDD designates it, AND you have
   seen it in the app this run built — a `commcare_download_ccz` grep of
   `suite.xml` + `app_strings.txt`, or a Phase 6 ui-dump. Without both,
   **omit the bullet.** A worker sent looking for a control that is not
   there does not fall back to the coordinator; they stop escalating.

   **Assume it does NOT exist (dimagi-internal/ace#2106).** This section used
   to read *"the app's own in-app grievance route (the **GRM menu**), which
   the PDD already designates as the complaint channel"* — asserted as
   settled fact, inherited by eight skills, and false twice over:

   - **No PDD designates one, and none is asked to.**
     `$ grep -cniE "grievance|\bGRM\b|complaint" templates/pdd-template.md
     docs/examples/pdd-turmeric-market-survey.md
     docs/examples/pdd-vaccine-hesitancy.md` → `0`, `0`, `0`. The PDD
     template has no grievance section at all, so the justification had
     nothing behind it on any opportunity, not merely on the one that
     caught it.
   - **No ACE-built app has the control.** The released Deliver CCZ of
     `hh-poverty-targeting` (HQ app `ce668763ad6c4b48ac5f4cd4502f3f8c`,
     domain `connect-ace-prod`) greps zero for
     `grievance|GRM|complaint|report a problem|report an issue` across
     `suite.xml`, `modules-0/forms-0.xml` and both `app_strings.txt`; its
     menu is one module (`Household Visit`) and one form. Nova builds the
     modules and forms the PDD specifies and nothing else, so there is no
     path by which a grievance menu appears (ace#2106).

   This is the existence-side twin of the predictive-guard rule
   (`test/skills/predictive-guard-citation.advisory.test.ts`): that one refuses a
   claim that an external system *rejects* something without a reproducer;
   this refuses a claim that an external control *exists* without one.
   *Enforced:* `test/skills/in-app-control-existence-claims.test.ts`.

**Never print OCS credentials in a worker-facing artifact** — not the bare
`openchatstudio.com` host, not the chatbot `public_id` on its own, not the
`embed_key`. Those are *embed credentials*, not a destination:
`/chatbots/embed/<public_id>/` is a dead route (OCS #3540), Connect has no
per-opportunity widget field to embed the widget into (CCC-301), and a
36-character UUID cannot be transcribed mid-visit. Inventing a plausible-looking
`/chat/<id>` URL is worse than saying nothing.

**The one OCS link that IS a destination** (ace#3002): the bot's public link,
`https://www.openchatstudio.com/c/<token>/` — read it from `run_state.yaml`
`phases.ocs-setup.products.ocs_chatbot.public_url`, never build it (OCS mints
the token). You MAY give it as a link, in addition to the coordinator floor and
never instead of it. Runs recorded before 2026-10-16 carry the legacy
`https://www.openchatstudio.com/a/<team_slug>/chatbots/<public_id>/start/` page
there instead. **Never print a `/start/` URL in a worker-facing artifact**: OCS
sunsets that page on 2026-12-07 UTC and answers 410 Gone once a team's
enforcement flag is on (dimagi/open-chat-studio#4777, ace#3524), and
`checkWorkerFacingSupportChannel` refuses it (`legacy-ocs-start-url`). If that is
all the run carries, omit the link (name the coordinator only) and have the bot
re-linked with `ocs_ensure_public_link`. An earlier version of this section said
OCS had "no standalone chat page"; that is no longer true.

**A run with no public chat link (ace#3222).** When
`phases.ocs-setup.products.ocs_chatbot.public_link_withheld` is set, the run
forbade a public link and none exists. Worker-facing artifacts then name the
coordinator only, with no OCS link and no promise of one (never re-link such a
bot with `ocs_ensure_public_link`). The LLO-facing artifacts use the verbatim
`[PLACEHOLDER — how to reach the support assistant, sent once the support route for this program is decided]`
(`NO_PUBLIC_LINK_SUPPORT_PLACEHOLDER`, `lib/ocs-widget-handoff-check.ts`) where
they would give the widget link.

Credentials ARE correct in the **LLO-facing** artifacts (`training-llo-guide`,
`training-onboarding-email`) — their recipient is the person doing the
embedding.

This is shared rather than per-skill because the same run produced **three
different answers** to this one question: two artifacts printed the
credentials (flagged independently by `training-quick-reference-eval` and
`training-faq-eval`, the latter calling it "the single most important
finding") and a third declined to invent a link and routed to the coordinator.

**Check before writing:** run the pure helper over the composed markdown —

```ts
import { checkWorkerFacingSupportChannel, formatSupportChannelReport }
  from '../../lib/support-channel-guard';
const report = checkWorkerFacingSupportChannel(markdown);
```

Any finding is a rewrite-before-write, not a warning. It is string logic over
your own output, so it costs nothing and catches the class the evals otherwise
catch one artifact at a time, after the fact.

### No chatbot in scope (ace#3320)

When `run_state.yaml.scope.chatbot.included` is `false` (`lib/chatbot-scope.ts`
`isChatbotIncluded`; the dispatch says `chatbot: none — <reason>`), the
programme DECLARED it has no support chatbot. Then every one of the six
artifacts says **nothing** about one: no OCS link, no widget, no
`NO_PUBLIC_LINK_SUPPORT_PLACEHOLDER` (that line is for a bot that exists
without a public link, ace#3222), no "ask the assistant", no chatbot section.
The human channel above is the whole support route. An eval criterion or QA
check that asks for chatbot content is `n/a (chatbot not in scope)`, never a
deduction. The waiver reads `scope.chatbot` only — a skipped Phase 5 with no
declaration is not "no chatbot" (ace#2897): there, omit an absent URL and keep
everything else.

## Payment figures and payment channel — one contract, all six skills (dimagi-internal/ace#2683, #2684)

Every training artifact that states what a worker or the organization is paid
follows two rules. Both were broken in all five documents of
`spark-facilitator/20261004-1706`, and deep OCS QA traced the bot's wrong
answers back to them.

**1. A `[PROPOSED]` figure is printed as proposed — never as THE rate.** The
Connect payment unit carries ONE number, because Connect needs one to configure.
When the PDD marks the rate, organization fee, budget or dates `[PROPOSED]` (or
the matching `decisions.yaml` row has `review_ask` set / `plain_value` says
"proposed"), that configured number is a placeholder. Write the design's
proposed value or band, say who sets the final figure (usually the chosen
implementing organization, from its justified response), and, where a reader
will see the configured number in the app, name it as the value the app shows
for now. For example: *"The rate is proposed, not final: 5,000–10,000 MWK per
meeting, set by your implementing organization (the app shows 7,500 MWK for
now)."* Read `connect.payment_units` for the configured amount and the PDD
§ Program Parameters for whether it is proposed, never the payment unit alone.
A figure the PDD does NOT mark proposed is stated plainly, as before.

**2. The payment channel is described the one way that is true in Connect.**
Connect's standard worker payment works like this: Connect approves each
record against the opportunity's rules and accrues the worker's earned total
automatically, and then the holding (implementing) organization sends the
money and records the payment in Connect, where the worker confirms it.
`dimagi/commcare-connect` `opportunity/models.py` `Payment` rows carry
`date_paid`, `payment_method` and `payment_operator`, and only the org's
payment import (`opportunity/visit_import.py`) writes them. There is no Connect
payout integration. So:

- Do NOT write "Connect pays the worker automatically" or "paid by Connect
  without manual intervention" in an LLO-facing artifact. The organization
  that believes it must send no money pays no one.
- Do NOT write "you pay off-platform". The mechanism is right, but the phrase
  reads as contradicting a design that says workers are paid "through
  Connect's standard payment". It was flagged as
  `[ANSWER-KEY-CONTRADICTS-CORPUS]` on the run above.
- Say: *"Workers are paid through Connect's standard worker payment: Connect
  works out each worker's earned total from approved records, and your
  organization sends the payment and records it in Connect."* A worker-facing
  artifact may simply say the worker is paid for each verified unit.
- If the run has an open decision on an alternative channel (airtime, mobile
  money through a third party), say it is still open, and name who decides.

## Screenshot citations — canonical frames only (dimagi-internal/ace#1304)

Any skill that cites captures from `app-screenshot-capture_manifest.yaml`
selects them through `canonicalCaptures` and never by scanning `captures[]`
directly:

```ts
import { canonicalCaptures, findDuplicateCitations }
  from '../../lib/capture-manifest';
const usable = canonicalCaptures(manifest);            // aliases removed
const bad = findDuplicateCitations(manifest, citedSteps); // pre-write guard
```

A capture marked `duplicate_of: <step>` is **byte-identical** to that step's
frame — the same moment, not a second one. Captioning it as a distinct state
tells a reader the app reached a screen it never showed.

**Verifying that every `file_id` resolves is NOT this check.** Existence and
distinctness are different properties: two producers asserted the first, scored
their own `image_hygiene` near 10, and shipped alias frames captioned as
distinct states anyway — caught only by two independent `-eval` skills after
the fact (ace#1304, the consumer half of ace#866). Any `image_hygiene`-style
self-eval criterion must assert duplicate handling explicitly, or it will keep
scoring 10 on this defect.

### And CONTENT is a third property, which neither of the above touches

Existence, distinctness and resolvability all answer *"which file is this?"*.
None answers *"what is in the picture?"* — and that is the only question a
caption can get wrong.

**Run `verify_caption_backing` after publishing. This is a required step, not
advice.**

```
verify_caption_backing({
  publishedFileId: <the rendered Doc / deck spec you just wrote>,
  manifestFileId:  <6-qa-and-training/app-screenshot-capture_manifest.yaml>,
  poolFileIds:     [<shared _common frames + template artwork>],
  showsAddendumFileIds: [<6-qa-and-training/app-screenshot-capture_shows-addendum.yaml, if any>],
})
```

**Close the `no-shows` loop yourself, in the addendum (ace#2902).** The
capture producer may describe only a subset of its frames, so an
`illustrated: true` producer that cites more than that subset must open each
`no-shows` frame, write what it actually shows into the run's shows addendum
(`shows: [{step, file_id, shows}]`), and re-run with `showsAddendumFileIds`.
It never writes a `shows:` into the capture manifest, which is the producer's artifact.
The one manifest write a consumer makes is a NEW frame it created itself — the
below-the-title crop of `training-deck-generate` step 9b (ace#2660) — because a
crop is a new Drive file, and the gate reads an addendum only against frames the
manifest already has: a crop recorded only in the addendum stays `unknown-id`
(`classifyCaptionBacking`; ace#3240).
An addendum line fills only a MISSING `shows:`: it cannot make an alias
distinct or an unknown id known, and an entry matching no frame comes back in
`addendum_unmatched`.

**Writing the addendum: merge, never replace (ace#3235).** The addendum has
several writers (every illustrated producer) and Phase 6 runs them in
parallel. A whole-file upload REPLACES it: on
`bednet-check-2-visit/20261018-0554` the deck's 5 entries overwrote the FLW
guide's 12. Put only YOUR lines in a local file (`shows: [{step, file_id,
shows}]`), then:

1. Find the addendum in `6-qa-and-training/` (`drive_list_folder`). If it
   exists, `drive_read_file({fileId, writeToPath: <existing.yaml>})` and keep
   its `revisionVersion`.
2. `node "$ACE_ROOT/node_modules/tsx/dist/cli.mjs"
   "$ACE_ROOT/scripts/merge-shows-addendum.ts" --existing <existing.yaml> --add
   <mine.yaml> --out <merged.yaml>` (`ACE_ROOT` resolved as in § Illustrated
   guides below; omit `--existing` when the file is absent). It keeps every other writer's line and adds or replaces only yours.
3. Exists: `drive_update_file({fileId, localFilePath: <merged.yaml>,
   ifMatchRevisionId: <revisionVersion>})`; on `revision_conflict`, go back to
   step 1. Absent: `drive_upload_binary({name:
   "app-screenshot-capture_shows-addendum.yaml", localFilePath: <merged.yaml>,
   mimeType: "text/yaml", parentFolderId: <6-qa-and-training>})`.
4. Re-read it (`drive_read_file` with `writeToPath`) and run
   the same script with `--verify --current <reread.yaml> --add <mine.yaml>`. Exit 1 means another writer replaced the file after
   you (two writers both found it absent): go back to step 1. Never hand-write
   the addendum, and never upload your own lines over it.

It reads the PUBLISHED artifact, extracts every Drive fileId a reader can see,
and fails on `no-shows` (cited but nobody recorded what it shows),
`duplicate-cited` (an alias presented as its own moment) or `unknown-id`. **A
non-empty `findings` is a blocker: fix the caption or drop the image — do not
record it as a WARN and ship.**

**Read `manifest_frames` before you read `findings` (ace#2236).** Zero there
means the manifest itself is unreadable, and the failure presents as
`unknown-id` on *every* citation — which reads as "this producer cited bad ids"
and gets triaged at the wrong artifact. `manifest_readability` names the
container the capture producer actually wrote to; that is an
`app-screenshot-capture` defect, not yours, and the run's images cannot be
trusted until it is fixed. On `spark-facilitator/20260907-1120` this shape cost
a deck and an FLW guide their entire image audit: 60 real frames, zero visible
to any consumer, every guard reporting clean.

**A deck spec is the one artifact that carries an INVENTORY as well as
citations** (`manifest.opp`, the alias → URL resolution map). There, "what a
reader can see" is what the SLIDES place — the map is not a citation, and the
check reads it that way (ace#2238). So keep the full pool in the map; a finding
on a deck spec always names a frame some slide actually carries.

It takes the published document rather than a list you assemble, on purpose.
The first attempt at this check was a helper you called with your own list of
citations:

```ts
import { framesCitedWithoutShows } from '../../lib/capture-manifest';
const unbacked = framesCitedWithoutShows(manifest, citedSteps);   // still useful pre-write
```

That is two chances to skip it — forget the call, or hand it a curated list —
and its only callers were its own tests. Keep using it as a cheap pre-write
check if you like, but `verify_caption_backing` is the one that decides.

`framesCitedWithoutShows` returns every step this artifact cites that carries no
`shows:` — the one-line record of what someone saw when they OPENED the frame
(written by `app-screenshot-capture` § Step 5.6). **Where your prose asserts
what a screen shows, the frame must carry a `shows:` and your caption must
agree with it.** Cite freely; assert only over frames someone looked at.

Measured on turmeric-market-study/20260828-1108: an FLW guide and a 50-slide
deck passed schema validation, 100% file_id resolution, zero duplicate
citations, visual coverage 1.00 and 49 anonymously-verified inline images —
and both captioned `journey-learn-posttest-result` as the certification result.
It is the lesson menu with a "1 form sent to server!" toast; there is no score
on it, and no frame of the score existed at all. Every gate was green. Two of
the first four frames opened were wrong.

An `image_hygiene` criterion that does not assert content-backing will score 10
on this defect exactly the way the duplicate-handling one did.

## Illustrated guides — render, THEN embed (dimagi-internal/ace#1418)

Applies to the artifacts flagged `illustrated: true` in
`lib/artifact-manifest.ts` — today the FLW guide and the LLO guide. **Not**
`training-quick-reference` (a printed pocket card: no screenshots by design)
and not the FAQ or onboarding email.

Publishing one of these is a **two-step write**, and step 2 is not optional:

1. `drive_create_doc_from_markdown` — converts the prose. Every screenshot
   reference stays as it is written: a Drive link
   `[Connect home](https://drive.google.com/file/d/<fileId>/view)`, or a
   filename citation `` `learn-launch-home-tiles.png` ``. Both are legible
   captions and both survive the conversion.
2. **Embed the frames into the converted doc:**

   ```bash
   ACE_ROOT="$(ace-root)"
   ace-tsx scripts/embed-doc-screenshots.ts <docId> \
     --screenshots <drive_folders.previews_learn from app-screenshot-capture_manifest.yaml> \
     --screenshots <drive_folders.previews_deliver from app-screenshot-capture_manifest.yaml> \
     --screenshots <folderId of ACE/_common/connect-screenshots/<v>/, if the prose cites common frames>
   ```

   Pass every folder the prose can cite — the flag repeats and the script
   lists each folder recursively. There is no single "screenshots" folder
   since output previews contract v1: passing frames are split per app under
   `3-commcare/previews/`, and `app-screenshot-capture` § Step 6 records each
   id under `drive_folders` (ace#3238). Do not pass `drive_folders.forensics`
   — those are failure frames and ui-dumps, never guide illustrations.
   A manifest written before ace#3238 has no `drive_folders` block: read the
   two ids with `drive_list_folder` on the run's `3-commcare/previews/` folder
   instead of guessing one.

   It anchors on the references the prose ALREADY carries and appends those
   frames right after the citing paragraph — no prose added, moved or
   reworded — then re-reads the document and counts the images an ANONYMOUS
   reader gets. Non-zero exit means the pictures are not there. Re-running is
   safe: an already-illustrated paragraph is skipped.

**Why the images cannot just ride in the markdown.** Drive's importer *will*
fetch a real `https` image src (measured 2026-08-14 across four Drive URL
forms — all imported as real, anonymously-visible images). What it will not do
is size them: it takes the natural pixel dimensions, so a 1080x2400 phone
screenshot lands 9.4 inches wide and a page and a half tall, forty-four times
over. `insertInlineImage` takes an explicit `objectSize`. That is the entire
reason for the two-step shape. (`![alt](drive:<id>)` is a separate and older
mistake: `drive:` is an ACE-internal reference, not a URL, and the importer
drops that node silently, alt text included — ace#1338.)

**Why this is a contract and not advice.** Both guides shipped to a partner
with zero images and every word intact, twice, for two different reasons. Word
counts, section checks and all five per-artifact content evals scored them a
pass both times; a partner reading the docs found it, and then the surface
auditor's `DOC-SCREENSHOTS-ABSENT` did. A step-by-step guide whose steps are
not shown is not a step-by-step guide — for a functionally-literate CBF reading
it mid-visit, 44 links is close to useless. Enforced by
`test/lib/illustrated-artifacts.test.ts`.

## Process

1. Read inputs.
2. Compose the artifact per format rules.
3. Self-check against the four-criterion self-eval (per-skill specific).
3b. **Worker-facing skills only:** run the support-channel check above and
   rewrite any finding before writing.
4. Write to Drive.
4b. **Illustrated artifacts only:** run the embed step above and confirm it
   exits 0 with a non-zero anonymous image count.
4c. **Published-render gate (before any self-eval or `-eval`):** run
   `scripts/check-published-doc-render.ts <published Doc URL>` (add
   `--expect-images` for an illustrated artifact) — see
   `skills/_eval-template.md § Published-render gate (stock)`. Non-zero exit
   means the reader gets raw markdown or no pictures: republish via
   `drive_create_doc_from_markdown` (and re-embed) and re-run it before handing
   off. The paired `-eval` runs the same check and fails on it (ace#2213).
5. Self-evaluate via LLM-as-Judge — write
   `<artifact>_verdict.yaml` using the verdict shape from
   `skills/_eval-template.md § Verdict YAML contract`.
6. Hand off — print Drive URL + verdict summary.

## MCP Tools Used

See `skills/_eval-template.md § MCP Tools Used (stock)`.

## Mode Behavior

See `skills/_eval-template.md § Mode Behavior (stock)`.

## Dry-Run Behavior

See `skills/_eval-template.md § Dry-Run Behavior (stock)`.

## Why a separate skill

(Per-skill specific — describe this skill's audience, re-run
semantics, and why it owns one artifact instead of being merged with
siblings. Reference the sibling skills explicitly.)


## Terminology

**The platform is `Connect`, never `CommCare Connect`** — in every word this skill
puts in front of a human. The full rule, including the carve-outs for CommCare the
mobile app, CommCare HQ and code-level identifiers, is
[`skills/_terminology.md`](./_terminology.md). Read it before writing prose; it is
binding on this skill's output.


## Program facts

Facts that **more than one artifact asserts** — who pays the field worker, the caps, the payment
conditions, consent order, the name of each captured field — have exactly one correct value per
run. They are defined in [`skills/_program-facts.md`](./_program-facts.md).

Read the settled value from the PDD. Never re-derive it here, and never infer it from another
artifact — that is how drift starts. If the PDD has not settled it, propose a value there for
confirmation rather than deciding silently in this document.

Round 1 of `tekzal/20261013-2314` shipped a work order and four training documents that disagreed
on who pays the worker. The partner stopped there and rated the round 2/4.

```

## Per-artifact decomposition rationale

The legacy `training-materials` umbrella was removed in 0.10.89 in
favor of one skill per artifact. The decomposition gives:

- **Independent re-run.** Re-running the FAQ after a PDD edit doesn't
  re-emit the entire LLO guide.
- **Independent eval.** Each artifact has its own four-criterion
  self-eval — verdicts attribute cleanly per artifact.
- **Independent context budget.** Each LLM call sees only the inputs
  it needs (FAQ doesn't need deck-outline context).
- **Phase-8 boundary.** `training-onboarding-email` is consumed by
  Phase 9 LLO onboarding; isolating it from Phase-6-only siblings
  makes the cross-phase dependency explicit.

## Sibling map

| Skill | Artifact | Audience | Sequencing |
|---|---|---|---|
| `training-llo-guide` | `training-llo-guide.md` | LLOs running the deployment | Step 2 (parallel) |
| `training-flw-guide` | `training-flw-guide.md` | FLWs in the field | Step 2 (parallel) |
| `training-quick-reference` | `training-quick-reference.md` | FLWs (printed pocket card) | Step 2 (parallel) |
| `training-faq` | `training-faq.md` | LLOs and FLWs | Step 2 (parallel) |
| `training-deck-generate` | `training-deck-spec.yaml` | Phase 6 internal (input to deck-render) | Step 2 (parallel) |
| `training-onboarding-email` | `training-onboarding-email.md` | Phase 9 (consumed at LLO onboarding) | Step 3 (sequential, after siblings) |
| `training-deck-render` | Google Slides URL | LLO (presents to FLWs / records) | Step 4 (sequential, after deck-generate) |
| 2026-09-06 | **Stop routing concerns to a gate brief that does not exist (dimagi-internal/ace#1884).** 0.13.116 removed the per-skill gate-brief file class and the ace#1880 sweep removed the remaining `*.md` PATHS, but prose directives naming the gate brief as a DESTINATION survived in 15 files — a concern "surfaced in the gate brief" is surfaced nowhere. Repointed at the verdict YAML's `auto_surfaced` block, which is what the orchestrator actually renders the pause summary from. Gated by the new destination check in `test/skills/gate-brief-removal-complete.advisory.test.ts`. | ACE team |

`agents/qa-and-training.md` enforces the sequencing.

## Common Drive paths

All per-artifact training skills write to:
`ACE/<opp-name>/runs/<run-id>/6-qa-and-training/`

All consume per-opp screenshots BY `file_id` through
`ACE/<opp-name>/runs/<run-id>/6-qa-and-training/app-screenshot-capture_manifest.yaml`.
The PNGs live in `ACE/<opp-name>/runs/<run-id>/3-commcare/previews/<app-output-slug>/`
(output previews contract v1 — a preview is filed with the phase that built its
output); never build a path to them, the manifest's id is the reference.

All consume cross-opp Connect screenshots from:
`ACE/_common/connect-screenshots/<connect-version>/`
(produced by the standalone `connect-baseline-screenshots` skill —
NOT a Phase 6 dispatch).

## Machine-parsed artifacts must not be written as Google Docs

Every training skill's *MCP Tools Used* section says to write the verdict YAML
with `drive_create_file` because it is "machine-parsed, must stay literal
text". `drive_create_file` creates a **native Google Doc**, and a Doc does not
store bytes — it stores a document model. Exporting one back mangles the YAML:
**a single `\n` comes back as `\r\n\r\n\r\n`.** Observed on
turmeric-market-study/20260828-1108, whose `app-screenshot-capture_manifest.yaml`
read back with every line tripled. YAML tolerates blank lines, so this survives
by luck rather than by contract — and it is silent, which is the dangerous part.

**Write machine-parsed artifacts as real bytes:**

```
drive_upload_binary({ name: 'x_verdict.yaml', mimeType: 'text/yaml',
                      parentFolderId: <phase folder>, localFilePath: <path> })
```

`drive_read_file` handles `text/*` and YAML/JSON variants natively, so nothing
downstream changes, and the round-trip is byte-exact. `drive_upload_binary` also
find-or-creates, so a corrected re-write replaces the bytes and keeps the id.

Note `drive_create_file` has **no `mimeType` parameter** — you cannot ask it for
plain text. That is why the instruction as written could not be satisfied, and
why `drive_upload_binary` is the route. Applies to manifests, verdicts, specs
and any `.yaml`/`.json` a later step parses. It does NOT apply to the prose
deliverables themselves: those SHOULD be Docs
(`drive_create_doc_from_markdown`), with the exact source bytes persisted
alongside as `<name>.source.md` via `drive_upload_binary`
(`mimeType: 'text/markdown'`).

## Persist the source markdown (every rendered training doc)

**Then persist the source markdown — the same string, written twice.**
Immediately after the render, write the EXACT bytes you just passed to
`drive_create_doc_from_markdown` to
`ACE/<opp>/runs/<run-id>/6-qa-and-training/<skill>.source.md` via
`drive_upload_binary` with `mimeType: 'text/markdown'`. **NOT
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

## Verdict shape

Same shape as eval skills — see
`skills/_eval-template.md § Verdict YAML contract`.

The artifact-specific `dimensions` differ per skill (each has its own
four-criterion self-eval) but the verdict envelope, severity rules,
and `auto_surfaced` severity tiers follow the shared contract.

## When to update this template

Edit when:
- A new per-artifact training skill is added (update the sibling map).
- The Phase 6 dispatch order changes (update sequencing column).
- A shared contract changes (then also touch `_eval-template.md` if
  the change affects verdict shape or stock blocks).

Per-skill format rules and audience-specific concerns stay in each
skill's own file — do not pull them into this template.
