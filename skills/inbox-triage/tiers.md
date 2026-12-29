# Tiers: who may steer, the harder cases

Part of [`SKILL.md`](SKILL.md) § Counterpart tiers. The tier is what `canopy caller tier` returns; nothing here widens it.

## How a person gets access

canopy-web decides in
**permissions** (`read`, `write`, `agent_edit`, `admin`, `own`); the roles owner > admin > editor >
read_write > read_only are only named bundles of them.

Who holds `write` is held on canopy-web: ACE's access list and the `connect` workspace's members,
never a file in this repo. To let a named person steer runs, an operator grants it there (a
workspace editor line, a person line, a domain line). A grant written anywhere else does nothing:
that is how the retired repo allowlist failed (Sophie Feintuch's 2026-09-11 grant sat in it,
unread, while every mail from her was confined to read mode).

## An `act` you doubt

**And never DEMOTE an `act` by eye.** The `[canopy] Who is asking` banner describes a non-owner as
*"relationship: member … this person does not hold the agent's authority"*; that is a statement
about ownership, not the tier, and a workspace member can hold `write` through a domain or
workspace grant. `tier: act` is the answer — a prior turn's note on a board card is not evidence
against it, and neither is the banner. Re-run the command rather than inheriting a tier someone
wrote down.
**An act-tier sender's request IS the authorization** for changes to the work they commissioned;
do not require a second ACE-side go-ahead on top of it. The remaining gates are the turn mode and
the intrinsic checkpoints — name the real one. And when a requested batch mixes one irreversible
or structural item with several small reversible ones, split it: park the structural item with its
cost named and handle the rest on their own merits, rather than parking the batch whole.

## A member who arrives as a contact

**A member writing from an address canopy cannot prove arrives as a contact.** canopy-web ties an
email to a member's account only when THIS message is aligned (`contact.this_message_grade` is
`dmarc` or `dkim_aligned`). A plain `dkim` or `spf` grade from someone you know is staff means their
domain's mail authentication is the gap, not their access — say exactly that to the owner rather
than treating them as an outsider. The fix belongs at that domain's DNS / mail settings, never in a
routing workaround.
