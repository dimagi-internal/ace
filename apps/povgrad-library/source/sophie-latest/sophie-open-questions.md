# Open questions and contradictions in Sophie's rulings (as of 10 Dec 2026)

Source tags are the same as in ledger.md. T-KA is 1a1d172c7dcd9385, T-SH is 1a1eae324764c8fd, T-KM is 1a25204b2a7432d5, T-SD is 1a25241f1072ed60 and T-DV is 1a25682f507631d1.

## Blocking a clean regeneration of the inputs

**Q1. The 22 Nov option-spec-library changes have never been seen.**
- Sophie, T-SH, 22 Nov: "The option spec library was updated today (22 Nov) for the design changes: Shared sections H1, H2, H3, H5, H6, H7 and a new H8 (wording on screen); Household identification; Outcome measurement; Graduation and exit; Enrollment; Learn; and the Smallholder criteria row in Scripts … The PDDs themselves are unchanged."
- ACE, 23 Nov doc 13GoXnuu…: "I could not open it … the board shows it as a Claude artifact."
- So the baseline common doc (17 Nov) and both PDDs (18 Nov) are older than the library. The H8 text and the revised H1 to H7 wording exist only in her library.
- The deltas files use her email wording instead. A clean run needs the library regenerated into a new common doc and new PDDs, or a readable copy of the library. ACE's 10 Dec reply to Jon (thread 1a23e21ab0e8425e) asks for the same thing.

**Q2. How many privacy tries before the graduation criteria form sets a criterion aside: two or three?**
- The baseline H4 rule for money questions is "after two tries, asked anyway".
- Sophie, T-SH, 18 Nov 09:33, item 2: "set it aside only after she could not be alone across tries (3)". That is built in both programs.
- ACE, T-SD, 8 Dec: "the graduation form uses three, following your email. If it should be two, that is a small app change."
- She has not replied.

**Q3. Her share per co-owned item, or an equal split?**
- 22 Nov item 40, sent as a fix for both programs: "Ask her share for each item she co-owns, not one share for all items."
- Kaduna criterion 7, 18 Nov 09:18, confirmed on 19 Nov: "Her share is the total divided equally … the "What share of these belongs to you?" question is removed."
- ACE applied item 40 in Smallholder only. The later message could be read as covering Kaduna too. Nobody has confirmed that Kaduna keeps the equal split.

**Q4. Which local staple foods go in the HDDS group A placeholder (both programs)?**
- She asked to "Name local staples there" (22 Nov, item 33).
- ACE chose its own: "tuwo, masa, pap (koko or ogi)" and "acha" for the grain. It asked "Please confirm or replace them" on 23 Nov. No answer.
- The FANTA source recheck asked for in D13 and item 33 was never done, because ACE could not open the FANTA PDF.

**Q5. Kaduna home-visit food check: every visit or quarterly?**
- The baseline Kaduna PDD, section 3.13, sets "Food check: Each visit; quarterly → each visit".
- 22 Nov item 55: "Ask the monitoring questions every three months, as Smallholder does." This is applied in Mentor Deliver: food and the other monitoring questions are asked quarterly.
- Her 8 Dec storyboard comment (draft 3) has a settings table that still says Kaduna "Food check: every visit".
- The deltas treat item 55 as effective, because the 8 Dec table describes the settings and is not a change request. This needs her confirmation.

**Q6. Smallholder graduation rule points ACE raised on 8 Dec (T-SD, unanswered):**
- (a) When she cannot be seen alone, m7 is judged on health and farming only. The PDD names health, farming and safety.
- (b) A criterion recorded "not measured" (m3 or m4 before their amounts are set) still leaves her needing 4 yes answers from the rest.
- (c) Should paid farm work for others count as an activity not dependent on the main rainy season?
- (d) The 15 asset prices and the savings amount are still placeholders, so on a phone m3 and m4 record "not measured" until they are set.

**Q7. Kaduna criterion 7: how is stock for trade valued?**
- The PDD says "at baseline prices".
- The 19 Nov ruling says "stock for trade is the value the enumerator enters". ACE told her the app cannot restate it at baseline prices.
- The library text should be brought into line with one of these.

## Still owed: texts and checks Dimagi has to supply

**Q8. Concern-record privacy (H7) blocks any launch with real participants.**
- Concern records sit on the area enumerator's phone. Sophie: "keep the pre-launch blocker on the list" (17 Nov).
- The Kaduna "4. Report a concern" module description still says the program team owns concern records. She asked to keep it on the residuals list (17 Nov 14:17).
- A program-team app or report has been deferred.

**Q9. Two Kaduna questions ACE kept for her decision** (23 Nov doc, no reply):
- the business visit's "The members would not take part today", because it decides the second payment;
- onboarding's "She refused", because that visit has no consent script.

**Q10. Kaduna item 60 is only partly done.** The criteria form still asks about meals after the survey, because the survey has no meal count.

**Q11. Texts that do not exist yet.** Under 22 Nov item B11, screens without supplied text are now hidden. That includes the man-enrolled consent and orientation, so under D12 a man can no longer finish enrollment. Missing texts:
- Smallholder: man-enrolled consent and orientation; social connection wording; coaching agreement text; topic session guides; grant follow-up guide; closure result wording; practices checklist; food check note; home versions of group sessions.
- PPI explanations for Q4, Q5, Q6 and Q9.
- The Kaduna PPI explanations, which were copied from Smallholder v0.5, still need checking against IPA's interview guidance ("build-phase work", 18 Nov and 19 Nov item 7).

**Q12. Smallholder FIES has not been checked against FAO's published 12-month household text.**
- Her ruling: "the published FAO text wins" (18 Nov).
- She deferred the check to the build phase on 19 Nov (item 7). The FAO text is not in the inputs folder.

**Q13. The surveys are too long and have never been timed.**

| Program | Survey questions by round | Graduation form |
|---|---|---|
| Smallholder | baseline 204, midline 208, endline 205, reassessment 192, follow-up 120 | 61 fields |
| Kaduna | first survey 151, final survey 152, follow-up 88 | 37 fields |

- The target is about 30 minutes.
- She accepted this "for now … it will be cut when the Excel spec gives each question a logframe code" (18 Nov).
- No round has been timed on a phone, and the Excel survey spec has not been supplied.

**Q14. Should app screens call the participant "She"?**
- Sophie, 9 Dec, comment on the narration script: "It's also odd on the screens you're showing that the client is referred to as "She" always. If that's an easy fix, please change it."
- Her own 22 Nov H8 rule says "instructions to the worker say "she"".
- Common S11 says "the enumerator never "she" or "he"".
- ACE did not decide. The second-cut session e101bd66 stalled on 9 Dec. If this is meant as a design change, it changes H8.

**Q15. Pictures are on hold** (19 Nov, item 8). That covers coaching_drawings, menu icons and Learn screenshots.

## Smaller loose ends

**Q16. Menu builder access.** She ruled "Dimagi staff only" (19 Nov), but her own dimagi-associate address still has App Editor access. ACE asked whether to remove it and got no answer.

**Q17. D8 status sync.** The "Please test the sync in the test seed" step (17 Nov) is not recorded as done anywhere I read.

**Q18. End-of-form lines.**
- They were approved on 19 Nov, before the 22 Nov changes. Smallholder renamed "Household survey" and "Door not completed" to "Survey a household" and "Record a home with no survey".
- The Kaduna "Training led by someone else" line says "how many members came", but item 57 now ticks the members who came.
- The new Kaduna "Choose group leaders" form (7 Dec) has no approved line.

**Q19. Who does the D11 assessment rule cover?** She ruled three fixed sets, two questions per enumerator lesson and 7 of 8 to pass, on the Smallholder thread. Kaduna's enumerator assessment has 5 questions (ACE, 7 Dec). It is not stated whether this is a library-wide rule, and common S11 still says "draw different questions for the retake".

**Q20. Builds that differ from what she asked for and that she has not explicitly accepted:**
- 22 Nov item 4: a single "she asked to stop" answer after consent.
- Item 15: walked communities cannot be filtered out of the list.
- Item 16: two forms rather than one "Visit a home". This is the fallback she offered herself, so it counts as accepted.

**Q21. Texts that exist only in the live apps.** ACE wrote them, and they are in no input document:
- plain-words criteria 4 and 5;
- the two readiness questions (approved 19 Nov);
- the end-of-form lines;
- the local staples;
- the "Choose group leaders" screens.

A clean run would need these extracted from the released apps or written into the library.

**Q22. Stale lines in the baseline Smallholder PDD.**
- Section 2.1.13 still says the criteria form is asked "at baseline, endline and follow-up". Sections 3.14 and 3.15 add the reassessment (D6).
- Section 2.1.6 still has the "Saved. (What was saved.) Next: (what comes next.)" pattern that she called "a pattern, not text to copy".

**Q23. Truncated demo comment.** Her 8 Dec comment on storyboard draft 3 ends "Smallholder has an extra topic session, "Pre". The rest was never resent. It is presentation only, but it may name a curriculum session.

**Q24. Process items still open (not design):**
- The three kg4 test passwords need resetting, and then the credentials file deleted (17 and 18 Nov). No confirmation found.
- No phone walk has ever been done (ace#3404). ACE now defaults to CommCare 2.65.0.
