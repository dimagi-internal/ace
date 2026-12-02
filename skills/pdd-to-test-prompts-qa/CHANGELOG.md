# pdd-to-test-prompts-qa — change history

History for [`SKILL.md`](SKILL.md), kept out of the skill body so it is not loaded on every invocation. Append new rows here.

## Change Log

| Date | Change | Author |
|------|--------|--------|
| 2026-05-08 | Initial skill. Phase 1 PR #3 of the QA/Eval split migration (greenfield). 8 static checks. Companion `pdd-to-test-prompts-eval` ships in the same PR. | ACE team (0.13.90) |
| 2026-09-07 | **Step 1 now mandates `exportAs: 'text/plain'`, and `checks.ts` normalises markdown-export escaping (ace#2169).** Third instance of the class ace#1609 / ace#1617 already fixed by name in the two sibling QA skills; this one was never given a per-skill mandate. Measured on `bednet-check-2-visit/20260907-1126`: 8/8 on the plain export, 2/8 on the markdown export of the same correct 58-prompt suite (0 prompts found; the two passes vacuous). *Enforced:* `test/skills/qa-export-format.test.ts` (ratchet — a `*-qa` skill whose `checks.ts` anchors on markdown syntax must name an `exportAs`). | ACE team |
