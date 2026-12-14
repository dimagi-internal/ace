---
name: connect-program-setup
description: >
  Create or reuse a Connect program matched to a PDD's delivery archetype and record its id. Needs
  an approved PDD.
disable-model-invocation: false
---

# Connect Program Setup

Create or select a Connect program for this opportunity.

## Inputs

| Parameter | Used for | Resolver |
|---|---|---|
| `organization_slug` | the org for every call in this skill (see **Which org** below) | explicit arg; default: `connect_orgs.pm_org` (from `/ace:doctor --preflight`, passed in by the connect-setup dispatch) |
| `archetype` | archetype-aware program naming + archetype-matched reuse | explicit arg; default: the PDD's `archetype:` frontmatter |
| `domain`, `description` | the domain match in the reuse scan, and the program description | explicit arg; default: the PDD |
| `connect_delivery_type`, `country`, `currency`, `budget`, dates | the create-time-only program fields Step 4 gates | explicit arg; default: the PDD's `program_parameters` |
| `pdd` | the resolver for every field above that the caller does not pass | explicit arg (a Drive file id); default: `1-design/idea-to-pdd.md` |
| existing programs | the reuse-vs-create decision | read live: `connect_list_programs({organization_slug})` |

Outside a run (a program project that needs a program, with no PDD), pass
the fields explicitly. Step 4's gates (`connect_delivery_type` resolved
against the live list, `checkProgramLocale` on country and currency) apply
the same way to explicit values: they are checks on the value, not on
where it came from. Step 6's `opp.yaml` write applies only when an opp
folder exists; otherwise record the program id in the program context doc.

**Which org.** `organization_slug` throughout this skill is **the configured PM
org — `connect_orgs.pm_org`** from preflight (`lib/connect-orgs.ts`; see
`playbook/integrations/connect-api.md § Which Connect orgs ACE acts in`). Never
type a slug here. On the **reuse** path the org recorded in
`opp.yaml.connect.program.url` (`/a/<org>/program/<id>/`) is **checked, never
obeyed** (ace#3128): before any call against a recorded program, run the gate

```bash
ace-tsx scripts/check-reused-program-org.ts \
  --recorded "<opp.yaml.connect.program.url>" --pm-org "<connect_orgs.pm_org>" \
  [--tenancy-pm-org "<connect_pm_org from bin/ace-bind --show, when bound>"]
```

(`resolveReusedProgramOrg` in `lib/connect-orgs.ts`). `decision: reuse` → use
the program in `org`. `decision: verify-live` (nothing usable recorded) →
the program's org is unknown and is never inferred: reuse only if
`connect_get_program({organization_slug: org, program_id})` at the PM org
succeeds, else create. Exit 2 / `code: CONNECT_PROGRAM_ORG_CONFLICT` →
**HALT the phase** with the printed `message` and `remediation` (clear
`opp.yaml.connect.program` so a fresh program is created in the PM org, or
add the program's org to the opp's tenancy on ace-web). Never fall back to the
recorded org: until ace#3128 it silently overrode the PM org, so an opp whose
program sat outside its tenancy (bednet-check-2-visit: program recorded in the
legacy default org, tenancy naming a different PM org) ran every program write
there. The same gate applies to a program found by Step 2's scan — it is in
`organization_slug` by construction. The program always lives in the PM org; when
`connect_orgs.nm_org` is configured, `connect-opp-setup` Step 3 invites that NM
org to this program and creates the run's opportunity HELD by it (the PM→NM
flow, operator decision 2026-09-26). This skill does not invite anyone — it
only creates or reuses the program.

## Phase folder anchor

The connect-setup agent passes a `phaseFolderId` (the `4-connect` folder ID,
anchored to the run folder per `docs/orchestrator-reference.md § Per-Phase
Folder Lifecycle`). **Every `drive_create_file` write in this skill MUST set
`parentFolderId = phaseFolderId`** — `drive_create_file`'s `parentFolderId` is
required and must be a folder ID, never a path string. Writing by path-string
alone makes the artifact land outside `4-connect` and fail
`verify_phase_artifacts(phase='connect')` (jjackson/ace#635).

## Products

- `4-connect/connect-program-setup.md` (written with `parentFolderId = phaseFolderId`) — program-id, decision rationale (reuse / create), admin program URL
- `opp.yaml.connect.program.{id, url, connect_int_id}` — written on first create (and refreshed on reuse with verified live values). `connect_int_id` is ConnectProd's integer program id, resolved through `labs_context` (Step 6a; no Connect create or read surface returns it, ace#3213), used by Step 7's tenancy registration and the Phase 8 solicitation surfaces. This is the single durable cross-run reference for the Connect program; every subsequent run of this opp reads it to skip program-create.

## Terminology

Every string this skill puts in front of a reader follows
[`skills/_terminology.md`](../_terminology.md): **`Connect`, never `CommCare Connect`**, and
**US spelling, always** — program, enrollment, enroll, organization, behavior, center; never
programme, enrolment, organisation (owner, 2026-10-20: *"everything should be US spelling"*,
ace#3232). Identifiers (case properties, slugs, ids, config keys) keep their spelling.

## Process

1. **Resolve the inputs.** Use each explicit parameter the caller passed; read the rest from the
   PDD (default `ACE/<opp-name>/runs/<run-id>/1-design/idea-to-pdd.md`), including the
   `archetype:` field. Program shape is mostly archetype-agnostic, but
   program NAME and DESCRIPTION should signal archetype so future opps
   under the same program can be grouped coherently. See
   `## Archetypes` below.

2. **Check for existing programs** that match this opportunity's domain/scope.
   Call `connect_list_programs({organization_slug})` **with NO `name`
   filter** and consider the full org list (dimagi-internal/ace#1252).
   A name-substring scan is structurally blind to a same-domain,
   same-archetype program under different words — live case: a
   `name: 'Bednet'` query returned 12 programs and could never return
   `Malaria ITN Exploration Multi-Stage Study`, the one same-domain
   multi-stage candidate in the org. Program names are generated
   per-archetype by this very skill, so two runs of the same real
   intervention that describe their domain differently will never find
   each other by name, by construction — and the silent miss creates
   exactly the duplicate program the reuse rule exists to prevent.

   Match candidates on **delivery type + archetype** (both structured,
   both known at this point); use the name only for ranking/display.
   Unfiltered rows carry `null` for delivery_type/budget/currency/
   country/dates — hydrate the shortlisted candidates via
   `connect_get_program` before judging fit on those.

   **Descriptions on unfiltered rows are CAPPED (ace#1799).** In a mature
   org the full prose is most of the payload and overflows the tool-result
   cap outright — measured on `ai-demo-space` 2026-09-01, 42 rows serialize
   to 57,425 chars of which 43,239 (75.3%) are `description`, and the call
   returned no usable data at all. A capped row is flagged
   `description_truncated: true` and a `description_projection` block
   reports the count. The domain signal you shortlist on is in the opening
   sentences; when you need the whole thing, read it from
   `connect_get_program` (which Step 3a does anyway). `write_to_path:
   "/abs/path.json"` writes every full row to disk and returns a handle
   instead — use it if you want to grep the whole org. (The `name` filter
   remains available as a case-insensitive substring match whose rows
   come back fully hydrated, jjackson/ace#1089 — fine for a targeted
   lookup, never for the reuse scan.)
   Prefer archetype-matched programs when reusing — running
   an FGD opp under a program whose other opps are all atomic-visit
   creates a mixed-method reporting headache downstream.

   **Record the candidate set in the artifact:** `connect-program-setup.md`
   § Reuse-vs-create decision must state how many programs were
   considered (the full org count) and on what axis they were matched,
   so "no reusable program existed" is falsifiable by a reader. A count
   that silently reflects a name-filtered subset is the #1252 defect.

3. **Decide: reuse or create**
   - If an existing program fits AND shares the archetype, note the
     program ID; run step 3a, then skip step 4.
   - If an existing program matches the domain but not the archetype,
     flag the mismatch in `auto_surfaced` / program notes; default to
     creating a new one unless the admin explicitly opts in.
   - If no match: proceed to step 4.

3a. **Reconcile reused program content against THIS run's PDD
   (jjackson/ace#1078).** Only the program's *identity* is durable
   (UUID, org, delivery type, currency, country, name — see
   `docs/orchestrator-reference.md § Fork Points`). Its *content*
   (description, budget, dates) was authored from the PDD of whichever
   run created it, and a later run's PDD can contradict it — the live,
   LLO-facing program once advertised an enforced 500m GPS payment gate
   the current PDD deliberately made non-enforcing. On every reuse:

   1. `connect_get_program({ organization_slug, program_id })` → live
      refreshable fields.
   2. **Author this run's PDD-derived description to a local file
      first** (an absolute path, e.g. `<scratch>/program-description.md`)
      and never hold it only in the conversation. A program description
      is the whole programme design in prose — measured live 2026-09-17
      on the durable `bednet-check-2-visit` program, 21,012 chars — it is
      re-derived on EVERY reuse, and it has two consumers from here: the
      reconciler just below and the update in sub-step 5. One file read
      twice costs nothing and makes those two copies identical by
      construction; two emissions of the same prose are two generations,
      which is the ace#1737 class (ace#2291).

      Then compare against this run's PDD-derived values with
      `reconcileProgramWithPdd` (`lib/program-reconcile.ts` — pure
      helper; run it via `npx tsx -e`, having the snippet `readFileSync`
      that description file rather than pasting the prose into it — or
      replicate its semantics exactly: description compares
      whitespace-normalized; budget diverges only when the live ceiling
      is *below* the PDD budget, since Step 4a deliberately raises it
      above for headroom; dates use the same CONTAINMENT rule — the
      program window holds every opportunity on the durable program, so
      `start_date` diverges only when the live start is *later* than the
      PDD start and `end_date` only when the live end is *earlier* than
      the PDD end (trimmed YYYY-MM-DD, compared lexicographically; an
      empty live date diverges). A live window wider than the PDD's is
      healthy and never narrowed (ace#2985)).
      **Pass the live `name` and the PDD's `archetype`** — they cost
      nothing and they are what powers step 3 below.
   3. **Emit every line in `warnings[]` verbatim into the program notes
      and the run summary — UNCONDITIONALLY, before branching on
      anything (ace#1966).** `inSync` is about the four REFRESHABLE
      fields only, so a program whose content this run has just brought
      fully up to date reports `inSync: true` and can still carry a
      `warnings[]` entry: `nameArchetype` fires when the durable NAME
      asserts an archetype the PDD does not declare. Gating the emit on
      `inSync` (or on the "unsafe to update" branch) drops exactly that
      case, which is how `Bednet Check Multi-Stage Study — 2026` kept
      advertising `multi-stage` on an LLO-facing surface while its own
      refreshed description said "deliberately NOT multi-stage".
      **Do not rename the program to resolve it.** The reconciler never
      puts `name` in `updateArgs`, and it is right not to:
      `connect_update_program` accepts `name`, so ACE *can* rename, but a
      live LLO-facing program name is an operator's call. Surface it and
      move on — nothing downstream reads an archetype off a name (Step 2
      matches on delivery type + archetype, never the name), so a stale
      token is a stale label, not a wrong input.
   4. If `inSync`: note "program content verified against this run's
      PDD" in the program notes and continue (having already done 3).
   5. If diverging AND updating is safe (the normal case at Phase 4 —
      this run has not published a solicitation yet): apply the
      helper's `updateArgs` via `connect_update_program({
      organization_slug, program_id, ...updateArgs })` — but **send the
      description as `description_path`, pointing at the file from
      sub-step 2, never as inline `description`** (grep
      `docs/atom-schemas.md` for the current signature; do not restate
      it here). The server reads the bytes off disk, so the prose does
      not pass through the model a second time, and the bytes sent are
      the bytes the reconciler judged. An unreadable or empty file is a
      typed refusal naming the path and nothing is sent — a blanked
      description on a live LLO-facing program is the failure this
      guards (ace#2291). Never send
      delivery_type/currency/country — durable, and `updateArgs`
      never contains `name`. Log each refreshed field (old → new) in
      the program notes.
   6. If updating is unsafe (a live solicitation or external artifact
      already references the current text, or review mode withheld
      approval): the `[WARN]` lines from step 3 are the record — one per
      diverging field, plus the name check — so the divergence lands
      somewhere visible instead of nowhere.

3b. **On the REUSE path, check the candidate's locale and delivery type
   against the PDD — and report, do not "fix".** Hydrate the chosen
   program via `connect_get_program` and compare its live
   `delivery_type` / `currency` / `country` against the PDD's
   `connect_delivery_type` / `opportunity_currency` / `opportunity_country`
   (resolve the latter pair with `resolveProgramLocale`, so a design that
   names no country compares as Nigeria/NGN, then `checkProgramLocale`). None of the three is
   updatable, so a divergence has exactly two honest outcomes — inventing
   a third is the failure mode:

   - **Emit a `[WARN]` line per diverging field** into the program notes
     and the phase summary, naming live-vs-PDD. This is the default.
   - **Escalate to the operator when the CURRENCY diverges**, because
     that one silently misprices every payment unit built on the
     program: `amount` / `org_amount` are whole-currency-unit integers,
     so rates authored in INR against a USD program are out by ~83x, not
     merely mislabelled. State the only real remedy (a replacement
     program) and let the operator decide — do not create one unprompted.

   Never send these fields to `connect_update_program` to close the gap —
   it does not accept them, and a create-time-only field cannot be
   reconciled after the fact.

4. **Create the program** via `connect_create_program`:
   - `organization_slug`: the configured PM org (`connect_orgs.pm_org`
     from preflight; must be a program-manager org)
   - `name`: archetype-signaling name (e.g. `"Vaccine Hesitancy Pilot
     (FGD) — Q2 2026"`)
   - `description`: PDD's intervention summary
   - `delivery_type`: **read `connect_delivery_type` from the PDD's
     § Program Parameters — do NOT choose one here.** Resolve it against
     `connect_list_delivery_types({organization_slug})` and **pass the
     matching row's int `id`.** **HALT if the PDD declares none, or if
     nothing in the live list matches** — list the `{id, name}` rows that
     exist and ask. Never fall back to a nearest-looking label.

     > **Pass the `id`, never a slug you derived from the name**
     > (dimagi-internal/ace#2865). The list atom deliberately returns no
     > `slug`: the only page ACE can read renders `<option value>` + label,
     > so a slug is unreadable from here, and the derived one this atom used
     > to return was right for 18 of 19 live delivery types and wrong for
     > the 19th — on which Connect's REST create answered *"delivery_type:
     > Object with slug=19 does not exist."* and Phase 4 had no working
     > value at all. Matching the PDD's `connect_delivery_type` text against
     > the live LABELS is the right move; sending your normalisation of that
     > text to Connect as if it were Connect's own slug is not. A string
     > `delivery_type` is still accepted and goes to the REST API — use it
     > only for a slug you have from Connect itself.
   - `budget`: total program budget from the PDD
   - `currency` / `country`: **read `opportunity_currency` and
     `opportunity_country` from the PDD and resolve them through
     `resolveProgramLocale` (`lib/program-locale.ts`) — the one resolver
     Phase 1 used (ace#3618) — then gate the result through
     `checkProgramLocale` before calling create.
     HALT on `ok: false`** and surface the verdict's `detail` verbatim.
     A design that names no country resolves to the owner default, Nigeria
     (`NGA` / `NG` / `NGN`, `source: default`); send that, and carry the
     resolver's `reason` into the program notes. **Never create a program
     with a placeholder country** (never USA/USD as a stand-in) — the field
     is create-time only, so on bednet-check-2-visit/20261202-1251 a
     stand-in USA/USD pair became the real program.
     The GATE works in ISO 3166-1 alpha-3 (the helper normalizes alpha-2
     and plain names, so pass through whatever the PDD wrote), but **SEND
     `country: connectCountryName(verdict.country)`, never the alpha-3.**
     Connect's create serializer matches `country` on `Country.name`, so
     alpha-3 is rejected — live 2026-09-26, spark-facilitator/20260925-1536
     Phase 4: `country: 'MWI'` → *"country: Object with name=MWI does not
     exist."*; `country: 'Malawi'` → created, and reads back as `MWI`
     (ace#2486). The write takes the name and the read returns alpha-3, so
     do not "fix" the send value to match the read-back. HALT if
     `connectCountryName` returns `null`; never type a spelling by hand.
     Send `currency` as the ISO 4217 code (`verdict.expected`).
   - `start_date` / `end_date`: PDD timeline (YYYY-MM-DD)

   > **Why these three are gated rather than defaulted.** `delivery_type`,
   > `currency` and `country` are **create-time-only** — step 3's update
   > path is explicit that `connect_update_program` must never be sent
   > them. So a wrong value is not a bug you fix next run; it is baked
   > into the program every future run of this opp reuses. Measured on
   > `ai-demo-space` 2026-09-16, with nothing binding these to the PDD:
   > seven of eleven live turmeric programs run under delivery type
   > `Interview` for a market survey, and the current one pairs
   > `country: IND` with `currency: USD` — so every payment unit on it is
   > denominated in the wrong money. Operator rule, 2026-09-16: *an
   > opportunity's amounts are always in the local currency of its
   > country.* Per the same decision these existing programs are left
   > uncorrected (fix-forward only); the gate protects new ones.

4a. **Ensure program budget headroom (runs on both the reuse and create
   paths; the raise is monotonic — it never shrinks a ceiling)
   (jjackson/ace#588).** Connect's program-budget validation on
   `connect_create_opportunity` ("Budget exceeds the program budget") sums
   the `total_budget` of **all** managed opps on the program — including
   the inactive opps left by every prior `/ace:run` — against the fixed
   program ceiling. There is no budget reclamation when a per-run opp goes
   inactive, and per-run opp accumulation is expected by design (see
   CLAUDE.md). So the ceiling monotonically fills until Phase 4 can no
   longer create *any* opp (observed on malaria-rdt 20260531-0739: even a
   2000 opp rejected against a 25000 ceiling with ~14 prior opps).

   Because this is the durable, reused program (the reuse path skips
   create, so its budget never grows on its own), size the headroom here:

   1. `connect_get_program({ organization_slug, program_id })` →
      `program.budget`.
   2. **Compute Σ(`total_budget`) over this program's opps** —
      obtainable again as of ace#1550, having been unobtainable on every
      prior run. Call

      ```
      connect_list_opportunities({
        organization_slug,
        summarize_by_program: program.name,
        duplicate_program_name: <true iff the Step 2 program list shows
                                 two or more programs by this name>,
        program_created_this_invocation: <true iff Step 4 created the
                                 program in THIS invocation — never on
                                 the reuse path>,
      })
      ```

      **On the create path, pass `program_created_this_invocation: true`
      (ace#2083).** A program Step 4 minted moments ago, before any
      opportunity was created against it, is newer than every row in the
      org — so a row whose `program_name` could not be read cannot be in
      it. The atom then rules the unreadable rows out (`unreadable_rows_ruled_out:
      true`, `sigma_known: true`, Σ = 0) instead of charging each one
      `EXPECTED_OPP_BUDGET`, but only while the listing agrees
      (`matched_rows == 0`); a readable row already naming the program
      contradicts the claim and Σ stays unknown with a reason. Measured on
      `poverty-graduation/20260905-1345`: a 40-second-old program with
      `matched_rows: 0` and 11 org-wide `setup_incomplete` rows was raised
      126,000 → 176,400 for a consumption that was provably 0. On the reuse
      path the tax is genuinely warranted — those rows may be prior runs of
      this very program — so never pass it there.

      which implies `hydrate`, does the whole classification server-side,
      and returns `{listing, summary}` with **no rows** — `sigma_total_budget`,
      `sigma_known`, `sigma_unknown_reasons[]`, `matched_rows`,
      `matched_opportunity_ids`, `excluded_outside_program`,
      `unreadable_rows`, `rows_missing_total_budget` and
      `dashboard_read_counts`. Read `summary.sigma_known` and branch; the
      four UNKNOWN conditions documented below are evaluated for you, and
      `sigma_unknown_reasons` names the ones that fired, verbatim, for the
      program notes.

      **Do NOT ask for the rows and sum them yourself (ace#1799).** The
      hydrated org-wide array measured 81,175 chars on `ai-demo-space`
      2026-09-01 — over the tool-result cap, so it returns nothing usable
      and the step degrades to the conservative Σ-unknown branch or to an
      improvised out-of-band parse of the overflow file. Both fields exist
      on the HYDRATED row only: `connect_get_opportunity` reads them off
      the opportunity dashboard (the edit form carries neither, and the
      unhydrated list page carries nothing but id/name/short_description).
      If you genuinely need to inspect rows, pass `write_to_path:
      "/abs/path.json"` and grep the file — never pull them into context.

      This Σ is the same set Connect itself sums —
      `Opportunity.objects.filter(program=program).aggregate(Sum(
      "total_budget"))` in `program/api/serializers.py`, the check that
      raises "Budget exceeds the program budget" — so an exact Σ predicts
      the create-time rejection exactly.

      **Never pass `program_id` to the atom.** The list page has no
      program column, so the atom used to silently ignore the filter and
      return the whole org; it is now refused loudly rather than dropped
      (ace#1022). Match on `program_name` instead — no opportunity read
      surface carries the program UUID.

      **Cost, stated plainly:** hydration fetches two pages per row across
      the whole org (concurrently, not serially) — the most expensive read
      in Phase 4. It buys the difference between a check and a guess: with
      Σ the raise is idempotent, without it the program ceiling inflates
      by `EXPECTED_OPP_BUDGET × 10` on *every* run of *every* opp, forever,
      on the live LLO-facing program Step 3a reconciles against the PDD.

      **First, split the rows on `dashboard_read` (ace#1637).** Every
      hydrated row carries it. `total_budget` and `program_name` are read
      off the opportunity DASHBOARD, and each degrades to `undefined`
      when its card is absent — so until this marker existed, "in no
      program / states no budget" and "we could not read the page" were
      the same bytes. On `bednet-check-2-visit/20260825-1310`, **16 of 81
      hydrated `ai-demo-space` rows** came back with the list-page key
      set only (no `program_name`, no `total_budget`, no `start_date`, no
      app ids), two of them prior runs of the very program being sized.

      - `dashboard_read: 'ok'` — the page rendered and its infocards
        parsed. A missing `program_name` on such a row is a FACT: the opp
        is in no program, so **exclude it from Σ and do not let it make Σ
        unknown**. A missing `total_budget` on such a row is likewise a
        stated zero-or-absent budget, not a read failure.
      - `dashboard_read: 'setup_incomplete'` — **Connect refuses to
        render a dashboard for this opportunity at all** (ace#1637;
        observed live 2026-09-06, 11 of 11 rows, repro below). Its setup was
        never finished, so `OpportunityDashboard.get` 302s to the
        payment-unit wizard instead (`is_setup_complete` = payment units
        + `total_budget` + `start_date` + `end_date`, each payment unit
        with `max_total`/`max_daily`). This is the ace#1637 cohort,
        root-caused 2026-09-06: 11 of 11 such rows on `ai-demo-space`
        returned `302 → …/payment_units/create` while 6 of 6 `ok` rows
        returned 200. Still counts as unreadable for Σ — see the next
        bullet — but say so by name, because it is the one unreadable
        class that **will never resolve by retrying**, and because these
        are almost entirely ACE's own abandoned half-built opportunities
        from failed Phase 4 runs.

        **Do NOT read it as budget 0.** `is_setup_complete` is false when
        ANY of the four is missing, and `connect_create_opportunity` sets
        a budget through the automation API without going near the form
        that requires payment units — so the redirect does not prove the
        budget is null. No Connect read surface states it either: the
        edit form has no budget field and `/finalize/` redirects to the
        same wizard (both verified live).
      - anything else (`no_cards`, `not_a_dashboard`, `not_fetched`) —
        the dashboard-sourced fields are UNREAD. Such a row can be
        neither assigned to nor excluded from the program. Count them as
        `unreadable_rows` and carry that count into the branch below;
        **never treat an unread field as an absent one.**

      Report the split verbatim in the program notes — `Σ over <k> rows;
      <n> excluded (no program, dashboard_read ok); <u> unreadable (<s>
      setup_incomplete)`. The atom returns `setup_incomplete_rows` next
      to `unreadable_rows` in the `summarize_by_program` summary, so this
      is a read, not a re-derivation.

      The residual this leaves is a COST, not a mystery: each
      `setup_incomplete` row adds `EXPECTED_OPP_BUDGET` to the target
      below on every REUSED program sized against that org (the create
      path rules them out, above), and finishing or deleting the
      opportunity is the only thing that removes it. ACE cannot delete
      one: Connect exposes no opportunity-delete route
      (`commcare_connect/opportunity/urls.py`), and its only deletion path
      is the `delete_stale_opportunities` task scheduled weekly by
      migration 0105 (`opportunity/tasks.py`), which removes opportunities created more
      than 6 months ago with no visits — so a `setup_incomplete` row ages
      out on its own after six months (ace#2083).
      (`active` being correlated-but-not-causal — 5 inactive rows DO
      carry the fields — is explained by the same finding: an
      opportunity can be deactivated after a complete setup.)

      **Σ is UNKNOWN — not partial — in four cases. Check each before
      trusting it:**
      - the listing itself was incomplete: the atom returns a `listing`
        block alongside `opportunities`, and **`listing.complete !== true`
        means rows exist that you did not see** — Σ over the rows you got
        is not a smaller-but-valid total, it is a number about a different
        set. Report `listing.truncated_reason` verbatim. (Connect
        paginates this view at 20 rows and said nothing about it until
        dimagi-internal/ace#1590; the walk is exhaustive now, so this
        should only fire above 5,000 opportunities in one org.);
      - a kept row carries no `total_budget` (the dashboard's "Max Budget"
        card did not parse — this is how the field silently disappears if
        Connect restyles the page);
      - a row with `dashboard_read` other than `'ok'` — its
        `program_name` and `total_budget` were not read, so it can be
        neither assigned to nor excluded from this program. **A row with
        `dashboard_read: 'ok'` and no `program_name` does NOT make Σ
        unknown** — it is definitively outside this program and is simply
        excluded (ace#1637). A `setup_incomplete` row DOES make Σ
        unknown, and permanently: nothing in Connect will ever state its
        budget;
      - more than one program in the org shares `program.name` (check the
        Step 2 `connect_list_programs` result) — the scoping is by NAME,
        so a duplicate name makes it ambiguous.
   3. **Raise the ceiling.**
      - **Σ known:** raise only when `program.budget − Σ <
        EXPECTED_OPP_BUDGET × 3` (keep room for at least a few more runs),
        via `connect_update_program({ organization_slug, program_id,
        budget: Σ + EXPECTED_OPP_BUDGET × 10 })` — a generous buffer so
        this step rarely re-fires, and a no-op when headroom is already
        ample. `EXPECTED_OPP_BUDGET` = the PDD's per-opp budget (default
        the program's own per-opp figure).
      - **Σ unknown:** raise to a computed TARGET, and only if the
        ceiling is actually below it. **Never `program.budget + …`**
        (ace#1637): a raise expressed relative to the current ceiling is
        not idempotent, so it compounds on every run of every opp on the
        shared program, forever, purely because a read failed. That is
        exactly what happened on `bednet-check-2-visit/20260825-1310`,
        which lifted `Bednet Check Multi-Stage Study — 2026` from 19,400
        to 64,400 against a KNOWN consumption of 4,062.

        Compute the worst case from what you actually know:

        ```
        target = knownΣ                                  # rows summed with dashboard_read: 'ok'
               + unreadable_rows × EXPECTED_OPP_BUDGET   # assume each unread row consumes a full opp
               + EXPECTED_OPP_BUDGET × 3                 # the same headroom the Σ-known branch keeps
        ```

        Raise only when `program.budget < target`, and then to `target`
        exactly. This is monotonic (it never shrinks a ceiling), it is
        idempotent (a second run with the same rows computes the same
        target and no-ops), and it bounds the ceiling by the number of
        opps that could plausibly exist rather than by how many times
        this step has run. If `listing.complete !== true` — the one case
        where you do not know how many rows exist at all — fall back to
        `program.budget + EXPECTED_OPP_BUDGET × 10` and say so, because
        there is genuinely no bound to compute.

      Log the before/after budget in the program notes (Step 5) **and
      which branch fired** — `Σ = <n> over <k> opps` or `Σ unknown
      (<reason>)`. Never write a computed Σ you did not actually compute:
      an unreported fallback is indistinguishable from a working check,
      which is precisely why ace#1550 went unnoticed for as long as it did.

      **Single-opp floor:** `EXPECTED_OPP_BUDGET` must itself be at least
      `min_budget_for_one_user × FUND_USERS` (= `Σ(max_total × (amount +
      org_amount))` over the planned payment units × ~3, the same floor
      `connect-opp-setup` Step 4 enforces). If the PDD's per-opp budget is
      below that floor, use the floor — the program ceiling must be able to
      fund at least one opp that funds ≥1 FLW at its payment-unit max, or
      Phase 4 will halt on the budget-funds-≥1-FLW guard.

   This makes the by-design per-run accumulation safe without a
   reclamation mechanism (none exists yet — a payment-unit-delete /
   opp-budget-zeroing capability is tracked upstream, see
   jjackson/ace#573). When Connect's budget check is changed to count
   only *active* managed opps (the real fix, jjackson/ace#588), this
   headroom step can be relaxed.

5. **Write program details** via `drive_create_file` with
   `parentFolderId = phaseFolderId` (the `4-connect` folder; surfaced at
   `ACE/<opp-name>/runs/<run-id>/4-connect/connect-program-setup.md`):
   - Program ID (UUID)
   - Program name
   - Archetype declared at program creation (if new)
   - Whether reused or newly created; note any archetype mismatch if reused
   - Configuration details (delivery_type name + id, budget, currency,
     country, dates)

6. **Persist program reference to `opp.yaml`** via
   `mcp__plugin_ace_ace-gdrive__update_yaml_file` with the default
   `shallow` merge — `connect:` is a top-level scalar key:

   ```yaml
   connect:
     program:
       id: <UUID from step 3 reuse or step 4 create>
       url: <CONNECT_BASE_URL>/a/<org>/program/<uuid>/
       connect_int_id: <integer | omit>   # ConnectProd integer program id, resolved in Step 6a. NOT a labs-minted id. Lets solicitation-create skip a Labs round-trip. Omit while Step 6a has not resolved it — solicitation-create Step 5 resolves it as a fallback.
   ```

   Write `connect_int_id` only once Step 6a has resolved it. On the reuse
   path, leave any existing `connect_int_id` in `opp.yaml` as-is (don't
   clear it). An `int_id` on a `connect_create_program` /
   `connect_get_program` result is used if present, but expect none (6a).

6a. **Resolve `connect_int_id` through labs — Connect will not hand it to
   ACE (ace#3213).** No Connect surface ACE can reach returns the program's
   integer id, so do not wait for one on the create response:

   - The REST create answers with `ProgramResponseSerializer`, whose
     `fields` are `program_id, name, slug, description, organization,
     delivery_type, budget, currency, country, start_date, end_date` — no
     `id` (`dimagi/commcare-connect`
     `commcare_connect/program/api/serializers.py`). The int-`delivery_type`
     path goes to the HTML form, whose response is a re-rendered fragment.
   - Every web program route (`init/`, `<pk>/edit`, `<pk>/view`,
     `<pk>/invite`, `<pk>/opportunity-init`) is keyed and rendered by the
     UUID (`program/urls.py`, `templates/program/pm_home.html`).
   - The only surface that emits the integer is the data export
     (`/export/opp_org_program_list/`, `ProgramDataExportSerializer`
     `fields = ["id", "name", ...]` — and no UUID), behind
     `TokenHasScope` `export`: an OAuth token, so ACE's session cookie gets
     403. Labs holds that token, which is why `labs_context` is the path.

   Call `mcp__connect-labs__labs_context({search: <exact program name>})`,
   take the organization whose `slug` is this program's org, and within it
   the program whose `name` equals the Connect program name exactly. One
   match → that `id` is `connect_int_id`: write it to
   `opp.yaml.connect.program.connect_int_id` with `update_yaml_file`
   `merge: 'deep'` (a partial patch of `connect.program`), then run Step 7.
   Zero or several → unresolved; never pick by "newest id" or a partial
   name.

   **A fresh program is invisible to labs for up to an hour.** Labs caches
   the whole org tree per user for `_ORG_DATA_CACHE_TTL = 3600` seconds
   and the `labs_context` tool has no refresh argument
   (`dimagi-internal/connect-labs`
   `connect_labs/labs/integrations/connect/oauth.py`,
   `connect_labs/mcp/tools/labs_context.py`). Observed on
   connect-fi/20261018-1440: four lookups over the 20 minutes after the
   create returned `organizations: []`. So a miss right after create is
   expected, not a sign the program is missing. Re-run the lookup at the
   END of Phase 4 (after `connect-opp-setup`), and once more ~60 minutes
   after the create if the phase is still going.
   **Fast path: clear ACE's cached view.** ACE's labs account is a labs
   admin, and Labs Admin › Access cache (`/labs/admin/access-cache/`,
   `forget_labs_context`) discards one person's cached org tree: POST
   `who=ace` with the CSRF token, using the labs session
   `bin/ace-labs-walkthrough-login` writes. The next `labs_context` asks
   Connect again and returns the program. Observed 2026-12-10: program 537
   was invisible 6 minutes after create, visible on the first lookup after
   the clear. It only discards caches, so it is safe to run. A worker sync
   still learns a NEW opportunity's program only at labs' hourly
   `refresh_opportunities` (minute 17), so messaging a new opportunity's
   workers waits for that either way. Still unresolved: leave
   `connect_int_id` unset, and record a residual naming the program name,
   the UUID, and the two commands that finish the job —
   the `labs_context` lookup and
   `bin/ace-bind --add-program <connect_int_id> <workspace>/<opp>`.
   `solicitation-create` Step 5 retries the lookup and runs the bind
   (Phase 8 starts well past the cache window).

   `opp.yaml` is the **only** cross-run identity surface for the
   Connect program — every subsequent run of this opp reads this
   block to skip program-create (Step 3 reuse path). The Connect
   *opportunity*, OCS chatbot, solicitation, etc. are per-run and
   live in the producing run's `run_state.yaml.phases.*.products.*`;
   only `program` is durable here.

   Skip this write on the reuse path **only** if the existing
   `opp.yaml.connect.program.id` value already matches what we just
   verified live — no-op writes are fine but unnecessary. On any
   value mismatch, overwrite (the live value wins; opp.yaml gets
   corrected).

7. **Register the program in the opp's tenancy** (create AND reuse
   paths), so ACE's tenancy guard checks every later program-scoped labs
   write — `create_solicitation`, `create_response`, every
   `supply_chain_*` write, most of which labs cannot delete — against it
   (ace-web#914):

   ```bash
   "$CLAUDE_PLUGIN_ROOT/bin/ace-bind" --add-program <connect_int_id> [<workspace>/<opp>]
   ```

   It adds the id to ace-web's `connect_program_ids` (an audited owner
   PATCH; a no-op when already there) and refreshes this session's
   binding, keeping its warn/enforce mode. The target defaults to the
   bound opp; pass `<workspace>/<opp>` when the session is unbound. It is
   safe because the program was just created in — or verified against —
   the opp's own PM org, which the guard checked. Without `connect_int_id`
   (Step 6a still unresolved) there is nothing to register yet: say so in
   the step's summary with the 6a residual — `solicitation-create` Step 5
   registers it once it resolves the id. A failure
   (not an owner, ace-web not yet carrying the field) does **not** fail
   this step — record it as a residual naming the command to re-run; until
   then program-scoped labs writes are refused as not set up (warn mode
   only logs them).

## MCP Tools Used
- Google Drive: `drive_read_file`, `drive_create_file` (always with `parentFolderId = phaseFolderId` — the `4-connect` folder ID, never a path string), `update_yaml_file` (write `opp.yaml.connect.program` block, `merge: 'shallow'`)
- Connect (`ace-connect` MCP, 0.10.47+):
  - `connect_list_programs` — discovery (`name` = case-insensitive substring; filtered rows hydrated with FULL descriptions). Unfiltered rows carry capped descriptions flagged `description_truncated` (ace#1799); `full_descriptions: true` or `write_to_path` opt out
  - `connect_list_delivery_types` — resolve the PDD's `connect_delivery_type` against the live `{id, name}` rows; pass the **int `id`** to create. Returns no `slug` on purpose (ace#2865)
  - `connect_create_program` — create (int `delivery_type` → the HTML form; a slug → REST `POST /api/programs/`). Returns the UUID only — no integer id on either path (Step 6a)
  - `connect_get_program` — verify after create; read live fields for reconcile (Step 3a) and `budget` for the headroom check (Step 4a)
  - `connect_list_opportunities` — prefer `summarize_by_program`, which implies hydrate and returns the Σ classification instead of the rows (ace#1799); `write_to_path` writes the rows to disk. With `hydrate: true`, the ONLY source of the headroom Σ's two inputs (`total_budget`, `program_name` — both dashboard-read per row, ace#1550); the unhydrated list page carries neither (Step 4a). Returns a `listing` completeness block; `listing.complete !== true` makes Σ UNKNOWN (ace#1590)
  - `connect_update_program` — refresh stale description/dates on reuse (Step 3a); raise the program budget ceiling, idempotently when Σ is known and on the conservative assumption when it is not (Step 4a). Send the refreshed description as `description_path` (an absolute local path the server reads off disk), never inline (ace#2291)
- Connect Labs (`connect-labs` MCP): `labs_context` — the only reachable source of the program's integer id (`connect_int_id`, Step 6a; cached up to an hour after create, ace#3213)

## Mode Behavior
- **Auto:** Create program (or reuse), proceed
- **Review:** Present program choice for approval before calling
  `connect_create_program`

## Dry-Run Behavior
When `--dry-run` is active:
- Write the program configuration (name, description, settings) to
  `comms-log/dry-run-connect-program-setup.md`
- Do not call `connect_create_program`
- State tracks as `dry-run-success`

## Archetypes

Program-level naming + description should hint the archetype for
downstream coherence:
- `atomic-visit`: prefer names like `"<Domain> Survey — <Year>"` or
  `"<Domain> Field Deployment"`. Description leads with FLW deployment.
- `focus-group`: prefer names like `"<Domain> FGD Pilot"` or
  `"<Domain> Qualitative Research"`. Description leads with discussion-
  group method.
- `longitudinal-visits`: prefer names like `"<Domain> Follow-Up Study"`
  or `"<Domain> Two-Visit Study"` — a name that signals a tracked entity
  revisited on its own clock. Description leads with the entity and its
  states (what is registered, what is revisited, what closes it).
  **Do NOT name one `"<Domain> Multi-Stage Study"`.** The two archetypes
  are routinely confused and the distinction is exactly what the name
  should carry: `multi-stage` stages the PROGRAMME (one clock, a cohort
  advancing together through a go/no-go gate, a Learn app + Deliver app
  + payment unit per stage), while `longitudinal-visits` stages the
  ENTITY (each case runs its own clock independently, and the programme
  wants exactly one of each).
- `multi-stage`: prefer names like `"<Domain> Multi-Stage Study"`.
  Description names each stage's protocol.

**A name outlives the run that chose it.** `name` is a DURABLE field
(`lib/program-reconcile.ts` § `DURABLE_PROGRAM_FIELDS`) — not because it is a
lookup key (Step 2 explicitly is not one), but because renaming a live,
LLO-facing program is an operator's call. So Step 3a refreshes `description` /
`budget` / dates against a later run's PDD but **never the name**. An archetype token
baked into a name is therefore permanent: when a later run's PDD declares a
different archetype, the description gets corrected and the name does not.
Live case — program `efb8af66-…` reads `Bednet Check Multi-Stage Study —
2026` while its own refreshed description says "deliberately NOT
multi-stage" (ace#1966). Two consequences to work with, not around:
1. **Prefer an archetype-NEUTRAL name when the archetype is at all
   contested** in the PDD (a `## Archetype` section that argues against a
   sibling archetype is the tell). `"<Domain> Follow-Up Study"` survives a
   later reclassification; `"<Domain> Multi-Stage Study"` does not.
2. **On reuse, if the live name's archetype token contradicts this run's
   PDD archetype, say so.** This is no longer yours to remember: pass the
   live `name` and the PDD `archetype` to `reconcileProgramWithPdd` and it
   returns the `[WARN]` line in `warnings[]` (`nameArchetype`), which Step
   3a.3 emits unconditionally. Do not rename the program to fix it — surface
   it and let an operator decide. **And note the reason is NOT "the name is
   the reuse-lookup key"**, which this file itself refutes at Step 2 (no
   `name` filter; match on delivery type + archetype; ace#1252). A rename
   would break no lookup. It is withheld because a live LLO-facing program
   name is an operator's decision, and because nothing needs it to be
   correct: the name is not authoritative for the archetype, the PDD is.

## Decisions Log

Rows this skill writes use `phase: "4-connect"` and `skill: "connect-program-setup"`, appended via `decisions_append_rows`.

**Review fields (schema v6 — REQUIRED)** — follow
[`skills/_decisions-review-fields.md`](../_decisions-review-fields.md): every row carries `plain`,
and `check_at` + `correct_looks_like` where a reviewer can open the choice.