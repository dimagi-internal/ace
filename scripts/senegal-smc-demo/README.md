# Senegal SMC campaign coach: a messaging-only demo

Community distributors in a door-to-door SMC (seasonal malaria chemoprevention)
campaign in Senegal, who **do not otherwise use Connect**, reach an AI support
coach through Connect Messaging. The coach (canopy agent `connect-helper`, skill
`general-help`) remembers every earlier conversation (labs' Worker Brief carries the
last three conversation summaries and the facts it recorded; `worker_history_search`
reaches the rest) and answers with cards (`card-html`). Built for Ismaïla Diene's
Gates demo, 2026-12-11 (Jon, thread `1a262170085c09b0`). Everything is synthetic.

## Where it lives

| | |
|---|---|
| Connect program | "SMC Campaign Coach – Senegal (Demo)", `ace-pm-org`, UUID `a8e098ae-…`, int id **537**, XOF |
| Opportunity | "SMC Campaign Coach – Senegal · Demo", int id **2580**, held by `ace-nm-org`. A placeholder: labs only messages a program's own workers on one of its opportunities (`connect_labs/messaging/router/rules.py`). Its apps are copies of the Kangaroo Care apps (`connect-demo`, EU) and nobody opens them. |
| labs Messaging | program 537 on, channel **"SMC Campaign Coach"**, time zone Africa/Dakar; playbooks in `content.ts` |
| Personas | ACE Test 10 = Awa (zone 4, rich history); ACE Test 2 = Moussa (zone 5). Held for the canopy-web reservation `senegal-smc-demo` |

## Reset

```bash
npx tsx scripts/senegal-smc-demo/setup.ts --program 537                     # settings, playbooks, seeds
npx tsx scripts/senegal-smc-demo/setup.ts --program 537 --steps seeds --only awa
```

Seeds close each persona's open conversation on the program, then send each seeded
opening, answer it as the worker through connect-web, wait for the coach's answer and
close the thread. PersonalID keeps every message, so a re-run adds a second copy of the
seeds below the first: run it only when the earlier ones should be repeated.

## The live demo

On connect-web (`/connect-web/workers/`), pick ACE Test 10 (Awa), open Messages →
"SMC Campaign Coach", scroll up through her earlier conversations, then type the
questions in `content.ts` `LIVE_QUESTIONS`: the family that refused (memory), a vomited
dose in French (language + checklist card), her progress (chart card). ACE Test 2
(Moussa) shows a hand-off to the supervisor; it lands in the labs Inbox
(`/labs/messaging/`).

## Known limits

- **A new program or opportunity is invisible to labs for a while.** labs caches each
  user's view of Connect for an hour (a labs admin can clear it at Labs Admin › Access
  cache), and the worker sync learns a new opportunity's program only at its hourly
  `refresh_opportunities` (minute 17).
- **`context.program` is at most 4,096 characters** (`playbooks.py`);
  `test/scripts/senegal-smc-demo.test.ts` holds the content under it.
- **Cards are the agent's choice.** The program context says which answers read best
  as cards.
- **A real phone** needs the person's PersonalID number invited to opportunity 2580
  (`connect_send_flw_invite`), the invite accepted in the app, a worker sync, then a
  `coach-welcome` start for their username.
