# output-preview-capture — change history

History for [`SKILL.md`](SKILL.md), kept out of the skill body so it is not loaded on every invocation. Append new rows here.

## Change Log

| Date | Change | Author |
|------|--------|--------|
| 2026-10-16 | **A cited frame is never trashed (ace#3044).** Step 4.2's "trash every child" put 198 manifest-cited Learn frames in the bin on kaduna-graduation/20261015-1411 (a failed leg's `items: []` folder). The clear is now planned by `clear-plan` (`planPreviewFolderClear`, pinned in `test/lib/preview-capture.test.ts`): a child any citing artifact names by id is kept in place; only the plan's `trash` ids are removed; no plan without a citer. | ACE team |
| 2026-09-30 | **Program card is a landscape frame (0.13.1618).** The card's half-width, PDD-length description made a 891×1570 strip; it is now clamped to 3 full-width lines (891×410 live). | ACE team |
| 2026-09-30 | **Nameless program caption (0.13.1614).** A program matched by UUID with no recorded name is captioned from its card's own heading, never `Connect program this program — …`; with no name at all the caption names nothing. | ACE team |
| 2026-09-30 | **First real run fixes (spark-facilitator/20260926-1800).** (1) The program card matched the WRONG program: run_state recorded the program with no name, the plan fell back to the gap title "Connect program", and the card shot took the first card on the page (a probe program). The card is now found by the program's UUID, else its exact recorded name, and otherwise SKIPPED — never a wrong-thing fallback. (2) The chatbot frame showed the tail of a long answer without the question: prefer the shortest-expected-answer prompt, put the question at the top, grow the viewport to fit, hide `[no tag]`. (3) Step 5 re-fetches with `--refresh` (ace-web#832). Gap `public_url` (ace-web#831) is used directly; zsh-safe loop pattern in Step 4.4. | ACE team |
| 2026-09-29 | Initial skill (ace-web output previews addendum: every output is a doc or has screenshots). Reads ace-web's `preview-gaps` list and photographs the Connect program/opportunity, the chatbot's public chat with a real Phase 2 question answered, the solicitation, labs reports, the canopy DDD package, Drive files the viewer cannot draw, and — as a fallback after Phase 6 — CommCare apps via HQ's form summary. Every frame is looked at before upload. Called at the end of Phases 3–8 and at run end. Smoke-tested live on spark-facilitator/20260926-1800's outputs (8/8 kinds captured; Drive write + readback verified in a scratch folder). | ACE team |
