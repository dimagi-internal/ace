# RUTF live phone walkthrough (Edesia)

The "Live phone walkthrough" section of the RUTF demo page
(<https://labs.connect.dimagi.com/labs/p/user/ace/rutf-demo/>,
`scripts/edesia-demo/rutf-launcher.jsx`): the live Nigeria RUTF app, run in
connect-web as a worker for a made-up partner, with one follow-up visit done live.
It follows the Kangaroo Care demo reset (`scripts/edesia-demo/`) and reuses its
clients, form driver, backdating and photo uploader.

```bash
npx tsx scripts/rutf-demo/reset.ts                       # everything: create, workers, messaging, verify
npx tsx scripts/rutf-demo/reset.ts --steps workers --opportunity <uuid> --workers 9 --phase families
npx tsx scripts/rutf-demo/make-photos.ts                 # redraw photos/rutf-live/
```

## What the demo is

| | |
|---|---|
| HQ | EU, `connect-demo`. Sources: "RUTF Learn - NG - CBI" (live v7) and "RUTF Deliver - NG - CBI" (live v26), copied from `connect-rutf-cbi` by Beth Geoffroy, worker names and `referral_facilities` already made generic. Each reset copies them to `RUTF Learn · Demo` / `RUTF Deliver · Demo`. The two Supervisor apps are not used: a Connect opportunity takes one Learn and one Deliver app |
| Connect | program 560 "Community RUTF Treatment – Nigeria (Demo)" (NGN) in `ace-pm-org`; the opportunity "Community RUTF Treatment – Bauchi · Demo" is held by the made-up **Bauchi Community Nutrition** (`bauchi-community-nutrition`) |
| Payment units | placeholders until opp 2230's real amounts are known (`config.ts`): family registration NGN 500, SAM enrolment visit 2,000, weekly follow-up 1,500, recovery visit 3,000, referral visit 1,500 |
| Messaging | labs Messaging on program 560, channel "Community RUTF Treatment", answered by `connect-helper` |
| Live photos | <https://drive.google.com/drive/folders/1qsfaLH9lLDk5FI4ELrq9gkvTbMwISouN> (anyone with the link): the four the live visit asks for |

| Persona | Pool worker | After a reset |
|---|---|---|
| Hadiza | ACE Test 9 | Learn done (final assessment 100), claimed; stock received 60 + 50; Zainab Abdullahi (14 months) enrolled 28 days ago at MUAC 11.2 cm, followed up 21/14/7 days ago; Musa Garba (20 months) enrolled 14 days ago, followed up 7 days ago; NGN 8,000 paid by MTN MoMo, unconfirmed |
| New recruit | ACE Test | Invited only: the job offer |

## The live demo

1. connect-web → **ACE Test 9** → the Bauchi opportunity: confirm the NGN 8,000 payment.
2. Visits Due → Zainab → Visit Form: MUAC **12.1**, weight **8.0 kg**, **14** empty
   sachets back, 14 given; the four required photos from the Drive folder. Back on the
   menu, stock has dropped under 14 and only "🚨 Alert Low Stock" shows.
3. Messages → "Community RUTF Treatment": visit verified, payment, stock low. Ask
   *"Musa's mother says his older brother has been eating some of the sachets. What
   should I do?"*
4. **ACE Test** → the job offer → accept → Learn.

## How the app is driven

- Every form is filled in Formplayer through connect-web, then submitted backdated
  (`edesia-demo/backdate.ts`). The final assessment re-draws its random questions on
  every answer, so `plan.ts settleAssessment` writes the key's right answers into the
  instance before submit; a retake is dated after every earlier attempt (Connect reads
  the latest score).
- Stock is `rutf_stock_balance` on the worker's user case. Under 14, the app hides its
  menus behind the low-stock alert, so the reset sets the balance directly.
- The family form refuses a household whose father and mother names are already on
  the phone, so a reset closes the worker's earlier cases and syncs until they are gone.
- Pool workers are not reserved: someone else can check out ACE Test 9 before a demo.
