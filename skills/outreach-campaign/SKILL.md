---
name: outreach-campaign
description: >
  Turn a reviewed contact list into personalised, deduplicated emails a person approves and sends, from
  labs or from their own mailbox. Use when a team wants to email many organisations about a Connect call.
disable-model-invocation: false
---

# Outreach campaign

Mass outreach for a Connect call (an RFI or EOI round, a program launch): many organisations, a
personal email each, nobody contacted twice, every send approved by a person and logged where the
whole team sees it. ACE drafts. **ACE never sends a campaign email.** Every path below ends with a
person pressing send.

## Inputs

- **The list**: the campaign's own Sheet (made by `rfi-outreach-list`), filtered to the rows for this
  wave (country, tab, scope). That Sheet is this campaign's ledger.
- **Other people's outreach lists** (a colleague's tracker): read-only dedupe sources. ACE never
  writes to them.
- **The call**: a labs round slug or the call's link, and its deadline.
- **The sender**: who the email comes from (a named person, or the Connect team). This decides the
  path below.
- **Templates**: one per tab and language (Applicants, Connectors, Portals, Champions × EN/FR). Each
  has a subject, a body with `{first_name}`, `{org_name}` and one sentence grounded in what the
  organisation does (from the row's Type/Notes/Source), and the call link.

## Step 1: Dedupe, against every ledger, every time

Read all of these immediately before drafting a wave, never from memory:

1. **The campaign Sheet**: skip any row whose `Status` is not `Not contacted`, or whose `Owner` is
   set.
2. **Other people's outreach lists**, read only: skip anyone they show as contacted or owned, and
   name the list that removed them. Never write to those lists.
3. **The round's respondents** (`marketplace_round_responses`, without contacts): an organisation
   that already answered gets a "thank you / anything missing?" note or nothing, never "please apply".
   Match on name, website domain and contact-email domain. A fuzzy match goes to the person to decide.
4. **Labs sends** (`communications_list`): anyone already in a labs message about this call.
5. **Within the wave**: one email per address. A person who appears on several rows gets one email
   that names every role.

Report what each ledger removed, with counts.

## Step 2: Draft — choose the path by sender

| | **A. From labs** (the organisation sends) | **B. From the person** (their own mailbox) |
|---|---|---|
| Use for | Applicants and Portals: many organisations, one call, an organisational voice | Connectors and Champions: people who forward or vouch, where a personal note works better |
| How | `communications_draft_create`, kind `general`, `params.owner_org` = the Connect org the call belongs to, `about_ref` = `solicitations.solicitation:<id>` when the call is in labs, `recipients` = one entry per contact with `name`, `org`, `label` (country/tab) and an optional own `body` or `subject`. Placeholders: `{first_name}`, `{name}`, `{org_name}` | A Google Doc of email blocks (`gdoc-email-drafts`): one block per contact, To/Cc/Subject/Body filled in. The sender clicks each block's Gmail icon, reads it and sends |
| Whose draft | As ACE by default. **"As me"** makes it the person's own labs draft, with their reply-to (`_acting-as-you.md`: check the identity first and never fall back) | Always the person's: the draft opens in their own Gmail |
| Who sends | A member of the owning org reviews the draft's recipients in labs, unticks any (`communications_draft_update` `included`), and sends | The person, block by block |
| Logged | In labs automatically (the message and its recipients), plus Step 4 | Step 4 |

Keep waves small enough to review in one sitting (about 50 recipients), and send at most a few
hundred a day from one personal mailbox.

Before any draft goes to a person, open every link in it as the recipient will
(`_verify-before-send.md`), with the call's public link most of all.

## Step 3: Approve

Show the person the wave: counts by tab and language, what dedupe removed, and three sample emails
side by side. Then hand them the labs draft URL (path A) or the doc (path B). No send happens in an
ACE turn. In an `auto` turn the drafts are still only drafts.

## Step 4: Write back to the ledger

After the person says it is sent (or labs shows it sent), update the campaign Sheet's rows (never
anyone else's list): `Status` =
`Contacted`, `Owner` = the sender, `Date contacted`, and the labs draft id or the doc link in Notes.
Replies later move rows to `Replied`, `Applied / posted`, `Forwarded` or `Shared referrals` (the
Sheet's status values). Comparing the round's response count before and after a wave is the
campaign's score. Report it per country.

## Related skills

- `rfi-outreach-list`: builds the list.
- `marketplace-outreach-doc`: one email per organisation already in the labs directory, grounded in
  its Connect history.
- `gdoc-email-drafts`: the email-block format for path B.
