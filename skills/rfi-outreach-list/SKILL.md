---
name: rfi-outreach-list
description: >
  Build a sourced outreach list (portals, connectors, champions, applicants) for one country to raise
  submissions to an open Connect call. Use when a country is short of EOIs or a program needs outreach targets.
disable-model-invocation: false
---

# RFI outreach list — one country, one shot

This is a **recipe** (canopy `recipe-capture` / `recipe-iterate` / `recipe-eval`). It was captured from
the Kangaroo Care RFI outreach tracker that a 12-agent swarm built on 2026-12-03 and was improved over
v1 → v2 → v3. Its home is the canopy Recipe `rfi-outreach-list` in the `connect` workspace: its
versions, every run, and the scores and diagnosis of each are on the recipe's page on canopy
(`/w/connect/recipes/rfi-outreach-list`). `.canopy/recipes/rfi-outreach-list.yaml` is a history mirror
of the first three versions, not the log. Change the prompt below only through `recipe-iterate`, so every
change is a new version on canopy carrying the numbers behind it.

It produces a list. **It sends nothing**: outreach goes through `outreach-campaign`, which a person
approves.

## Inputs

- **Country** (one per run) and its working languages.
- **The call**: a labs marketplace round slug (`marketplace_rounds_list`), or the call's title,
  deadline and link.
- **Program focus**: one program (e.g. KC) or the call's whole scope.
- **No one else's tracker.** The recipe builds its own list, in parallel to any list a person or
  agent already made. It never writes to another tracker. A **recreate** run (scoring the recipe
  against an existing list) never reads that list either: the list is the reference `recipe-eval`
  scores against afterwards, and a run that saw it would only be copying.

## Choosing countries (when asked "where are we short?")

Read the round live: `marketplace_round_responses` for the slug, all pages until `next_offset` is null,
without contacts. Count organisations per country. The French form keeps its country in the
"dans quels pays travaillez-vous" answer and leaves `country` blank, so count from the
countries-worked answer on both forms. Rank the round's `priority_countries` by count. A country
with fewer than about 10 submissions is a candidate (10 is the per-country floor the team uses for
scoping grants). Report the counts with the read time.

## Exclusions

- Organisations that already answered the round (names, website domains, contact email domains from
  `marketplace_round_responses`), and directory organisations with a Connect history
  (`marketplace_orgs_get`). Fuzzy matches are flagged for a person, not dropped silently.

## How to run it — one country per turn

The per-turn WebSearch cap (about 200) is shared by every agent in a turn. **Run each country as its
own turn**, and inside it run the stages **in sequence** with the budgets below. Running countries in
parallel in one turn leaves the later ones with no search (v2, 2026-12-03).

Record every run on the canopy Recipe, through canopy's recipe skills:

1. **Start** with `recipes_run_create` (slug `rfi-outreach-list`, workspace `connect`; `inputs` = the
   placeholders below, one run per batch of countries) before any country starts. Its `prompt` is the
   version's prompt rendered with the inputs; render it per country. A recreate run starts `fresh` and
   its inputs never include another team's list.
2. **Run** each country as its own turn (above), stages in sequence, from that prompt.
3. **Record** each country with `recipes_run_update` as it finishes: a unit with its session id, skill
   chips from its transcript (successful `WebSearch` calls with their count, and any `Skill` calls) and
   a one-line note; the country's Sheet as an artifact.
4. **Score** with canopy `recipe-eval` (`verify_rows` on every list; `score_list` when a reference
   exists); it writes each metric as a verdict on the run.
5. **Close** the run with its headline numbers, diagnosis and next change (`recipe-iterate`); a new
   prompt is a new version (`recipes_version_add`), and the section below is updated to match.

Re-running a country or a batch is `recipes_run_copy`: `fresh` to test the recipe cleanly,
`builds_on` to extend earlier runs into a better list.

---

## The prompt (v3)

You are building an outreach list for **{country}** to raise the number of local organisations that
answer **{call_title}** (open until {deadline}). Program focus: {program} — {program_blurb}. We want
registered local organisations (NGOs, CBOs, faith-based, social enterprises) that run community health
workers or frontline workers. Already known, not to be listed as Applicants: {exclude_orgs}.
Work from public sources. Contact no one.

**Reading the web.** Search with WebSearch, then open the page. If WebFetch is refused, use
`curl -sL -A "Mozilla/5.0 (X11; Linux x86_64) Chrome/124" <url>`. Download PDFs and xlsx files and
read them (`pdftotext -q f.pdf -`, or python pypdf/openpyxl): member lists, mappings, job and tender
notices and grant annexes are where most names and emails are. Decode Cloudflare `data-cfemail`. Search
in the working languages ({languages}) as well as English.

**Stage 0: open data, no search (do first).** These return many organisations per call:
- IATI activity data through d-portal.org (`/q?from=act,country&country_code=<ISO2>`; filter
  participating orgs of type national NGO in health/nutrition sectors). UNICEF's and USAID's local
  implementing partners show up here.
- OCHA: the country's pooled-fund project list (`cbpfapi.unocha.org/vo2/odata/ProjectSummary?poolfundAbbrv=<code>`),
  the Humanitarian Response Plan partner presence (humanitarianaction.info/plan/<id>/presence), and
  HDX "3W / présence opérationnelle" datasets. Filter to Health / Nutrition / Protection.
- The national NGO umbrella's member list (often an xlsx or an API behind the members page), and the
  government aid-management platform's NGO project export where one exists.
- Europe PMC REST search (`www.ebi.ac.uk/europepmc/webservices/rest/search?query=...`) for {program}
  papers with an author affiliation in {country}, for Champions.

**Stage A: Portals, Connectors, Champions (about 60 searches).**
- Portals (5–12): where the call can be posted and local orgs will see it: NGO platform news feeds,
  funding aggregators (fundsforngos, lesopportunites, yop.l-frii, opportunitydesk), opportunity/job
  boards, national newspapers, EU delegation and embassy small-grant pages, public Telegram/WhatsApp
  NGO channels.
- Connectors (15–30): bodies that can forward it: NGO coordination bodies and networks; health,
  nutrition and protection cluster coordinators (response.reliefweb.int cluster contact pages list
  them by name and email); professional associations (midwives, paediatrics, nurses, obstetricians);
  Ministry of Health community-health and newborn units; UN country offices; INGOs that sub-grant;
  SUN civil-society alliance; Global Fund CCM; faith health networks.
- Champions (5–15, {program}-specific): named people who lead or publish on {program} in the country:
  corresponding authors (national medical journals and Europe PMC give emails), neonatal or paediatric
  unit heads, national newborn focal points, people named in UNICEF or MoH news.

**Stage B: Applicants (about 80 searches).** Take organisations from the Stage 0 data and from 5–10
**list pages** (umbrella and network member lists, cluster partner lists, INGO and donor partner lists,
grant annexes, NGO directories, UN Nutrition/SUN mapping PDFs, HQAI-certified NGOs). Keep **local**
organisations doing community health, MNCH, nutrition or CHW work. Find one page of each
organisation's own (website, Facebook page, project page or news article). Aim for 30–70. A row found only on a list stays
only if the list is from 2022 or later and says what the organisation does; write "list-only" in
Notes. Write the list pages you used to `{out_path}.sources.txt` with a count for each.

**Stage C: Contacts (about 50 searches).** For each row without an email, look on the organisation's
own site (contact page, footer), its Facebook "About", job and tender PDFs, partner annexes and, for
people, journal articles. Applicants first, then Connectors, Champions, Portals.

**Rules for every row.**
- `Source` is a page that names the organisation or person. If it has no web presence, leave it out.
  Never list an acronym you could not expand.
- Put an address in `Email or contact channel` only if you saw it on a page you opened, and put that
  page in `Email source`. An address seen only in a search snippet goes in Notes as
  `SNIPPET: <address> (<url>)`. A guessed address goes in Notes as `INFERRED: <address>`. When there
  is no email, give the best other route (contact form, Facebook, phone, WhatsApp). Note any address
  older than 2022 as possibly stale.
- `Scope`: `General` (useful for any community-health call) or `{program}-specific`. `Language`: the
  language to write to them in. `Status`: `Not contacted`. Owner and Date contacted stay blank.
- No duplicates across tabs. A body that posts and forwards goes under Connectors; an organisation that
  could apply and forward goes under Applicants.

**Output.** One CSV at `{out_path}` with this header:
`Tab,Country,Name,Scope,Type / role,Contact person,Email or contact channel,Email source,Website,Source,Notes,Language,Status,Owner,Date contacted`.
`Tab` is one of `Portals`, `Connectors`, `Champions`, `Applicants`. Reply with: rows per tab, the
sourced-email count, searches used per stage, the three most productive sources, and what blocked you.

---

## Products

- A Sheet of the recipe's own, in the campaign's Drive folder: one tab per contact type, rows for
  every country, with columns `Email source`, `Found in` (which runs found the row) and `Source check`
  (the `verify_rows` verdict). It is a parallel artifact: never merged into another team's tracker.
- The run on the canopy Recipe `rfi-outreach-list`: request, countries with their sessions, Sheets, verdicts, diagnosis.

## Known limits

- A single run finds a fraction of what is out there. Independent runs for one country overlap
  little (Liberia, 2026-12-03: 5 shared applicants of 53). Deliver the deduped union of runs, and
  quote `recipe-eval`'s universe estimate.
- Directory sites (ngobase, GlobalGiving, the Stop TB directory, nutritioncluster.net) often block
  scripted reads. The open-data route in Stage 0 does not.

## Related skills

- `outreach-campaign`: turns a reviewed list into approved, deduplicated sends.
- `llo-directory-add`: adds an organisation that answers to the LLO directory.
