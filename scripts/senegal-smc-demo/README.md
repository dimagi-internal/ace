# Senegal NTD campaign coach: a messaging-only demo

Community distributors in a door-to-door mass drug administration (MDA) round for
neglected tropical diseases in Senegal (ivermectin + albendazole for lymphatic
filariasis and river blindness, praziquantel for schistosomiasis), who **do not otherwise use Connect**, reach an AI support
coach through Connect Messaging. The coach (canopy agent `connect-helper`, skill
`general-help`) remembers every earlier conversation (labs' Worker Brief carries the
last three conversation summaries and the facts it recorded; `worker_history_search`
reaches the rest) and answers with cards (`card-html`). Built for Ismaïla Diene's
Gates NTD demo, 2026-12-11 (Jon, thread `1a262170085c09b0`; first built as an SMC campaign,
switched to NTD the same evening). Everything is synthetic.

## Where it lives

| | |
|---|---|
| Connect program | "NTD Campaign Coach – Senegal (Demo)", `ace-pm-org`, UUID `2878bd9f-…`, int id **538**, XOF |
| Opportunity | "NTD Campaign Coach – Senegal · Demo", int id **2582**, held by `ace-nm-org`. A placeholder: labs only messages a program's own workers on one of its opportunities (`connect_labs/messaging/router/rules.py`). Its apps are their own copies of the Kangaroo Care apps (`connect-demo`, EU: "NTD Coach Senegal · Learn/Deliver"), because Connect will not activate an opportunity on apps another one uses, and nobody opens them. Opportunity 2581 is an inactive leftover from that refusal. |
| labs Messaging | program 538 on, channel **"NTD Campaign Coach"**, time zone Africa/Dakar; playbooks in `content.ts` |
| Personas | ACE Test 10 = Awa (zone 4, rich history); ACE Test 2 = Moussa (zone 5). Held for the canopy-web reservation `senegal-smc-demo`, whose holders must include `ace@dimagi-ai.com` or this script cannot check them out (dimagi-internal/canopy-web#3220) |
| The SMC version | program 537 / opportunity 2580, channel "SMC Campaign Coach", left as it was. A worker's channel is named once per program (labs `service.address_for`), which is why NTD has its own program. The demo workers' inboxes show both chats. |

## Before every demo: prep

```bash
npx tsx scripts/senegal-smc-demo/setup.ts --program 538 --steps prep     # about 15 minutes; exit 0 = ready
```

Run it within a few days of a demo; it also runs on a schedule (canopy schedule
`ntd-demo-prep`, Mondays and Thursdays). Why it exists, by design on both sides:

- **PersonalID deletes messages 7 days after delivery, cards included** (connect-id
  `messaging/tasks.py` `MESSAGE_RETENTION_DAYS`). labs keeps the text, but a card's page is
  fetched from PersonalID (cached only 24 hours, `connect_web/cache.py` `ATTACHMENT_TTL`), so a
  card older than a week shows blank. Never demo by scrolling back: start a new conversation.
- **The coach reads only the last 3 conversation summaries** (labs
  `messaging/canopy_bridge/brief.py`), and every demo adds one. After a couple of demos the
  refusal story falls out of view and the memory question can miss.

So `prep` closes Awa's and Moussa's open conversations (the demo's first message starts a new
one), re-sends only the refusal conversation (`SEEDS` `prep: true`), and waits until labs has
summarised it (`summarize_closed_threads`, every 10 minutes). It takes over ACE Test 10 if
someone left it checked out idle, and releases it when done.

## Reset

```bash
npx tsx scripts/senegal-smc-demo/setup.ts --program 538                     # settings, playbooks, seeds
npx tsx scripts/senegal-smc-demo/setup.ts --program 538 --steps seeds --only awa
# rehearse on another pool worker so the persona's phone stays clean:
npx tsx scripts/senegal-smc-demo/setup.ts --program 538 --steps seeds --only awa --as "ACE Test" --reservation senegal-smc-rehearsal
```

Seeds close each persona's open conversation on the program, then send each seeded
opening, answer it as the worker through connect-web, wait for the coach's answer and
close the thread. PersonalID keeps every message, so a re-run adds a second copy of the
seeds below the first: run it only when the earlier ones should be repeated.

## The live demo

The launcher is ACE's labs page "Connect demo" (`/labs/p/user/ace/demo/`), section
"Connect Messaging demos" › "NTD campaign, Senegal". Each card opens the Connect Web picker
showing only that worker; one tap on "Use for senegal-smc-demo" opens the coach chat. Run `prep`
first, then type the questions in `content.ts` `LIVE_QUESTIONS` straight away, without scrolling
back (older cards are gone after 7 days): the family that refused (memory: the coach recalls the
father's worry from the earlier conversation's summary), a dose by height in French (card), her
progress (chart card). Moussa shows a safety hand-off to a person (it lands in the labs Inbox,
`/labs/messaging/`, for members of the program's org). All four were rehearsed on ACE Test 1 on 2026-12-11 (00:36 UTC): the coach recalled the Diallo father, and the French dose and progress answers arrived as cards (`connect_web_messages_read` shows `format: card-html`; `messaging_thread_get` shows only the caption).

## Known limits

- **A new program or opportunity is invisible to labs for a while.** labs caches each
  user's view of Connect for an hour (a labs admin can clear it at Labs Admin › Access
  cache), and the worker sync learns a new opportunity's program only at its hourly
  `refresh_opportunities` (minute 17).
- **`context.program` is at most 4,096 characters** (`playbooks.py`);
  `test/scripts/senegal-smc-demo.test.ts` holds the content under it.
- **Summaries lag up to 10 minutes.** A seeded conversation reaches the coach's brief
  only once labs' `summarize_closed_threads` (every 10 minutes) has summarised it, so
  wait that long after seeding before asking the memory question.
- **Cards are the agent's choice.** The program context says which answers read best
  as cards.
- **A real phone** needs the person's PersonalID number invited to opportunity 2582
  (`connect_send_flw_invite`), the invite accepted in the app, a worker sync, then a
  `coach-welcome` start for their username.
