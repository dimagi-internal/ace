# training-deck-render-eval — change history

History for [`SKILL.md`](SKILL.md), kept out of the skill body so it is not loaded on every invocation. Append new rows here.

## Change Log

| Date | Change | Author |
|---|---|---|
| 2026-10-01 | The overflow pre-check now catches slide 53: `estimateTextHeightPt` (lib/deck-visual-checks.ts) starts a too-long word — a raw URL — on a fresh line instead of continuing the line its label sits on. It counted 13 lines where the slide drew 17; it now counts 17 (~326pt vs ~328pt measured on the render). The same estimate now gates the SPEC (`bodyFit` in `parseTrainingSpec`), and the generator-side fixes for this eval's findings shipped with it (`training-deck-generate` step 9b). | ACE team |
| 2026-10-01 | First live grade (spark-facilitator/20260926-1800, all 54 slides): **4.66 `fail`** — slide 53's body text overlaps its title (hard gate), and 10 walkthrough / app-screen slides carry no screenshot. Rubric made explicit from the judge's notes: per-slide pass/warn/fail bands and min-of-applicable scoring, `image_placement` applicability from the spec (practice prompts excluded unless the spec says otherwise), an anchor for a present-but-uninformative screenshot, projector readiness as a formula, deck verdict bands. The overflow pre-check is now a paragraph-aware wrap estimate; it still misses slide 53 (paragraph spacing is not modelled) — the look is authoritative. *(Superseded 2026-10-01 — see the row above.)* | ACE team |
| 2026-10-01 | Initial version. Nothing judged the RENDERED deck: generate-eval grades the spec, render's self-eval counts slides. Captures slide thumbnails headlessly via the Slides API (`scripts/deck-visual-capture.ts`), pre-checks the page model (`lib/deck-visual-checks.ts`: empty, placeholder, off-page, suspected overflow), and judges each slide with canopy's Tough Judge on legibility / image placement / content presence, rolled up into projector readiness (0.40, hard gate) + image placement + legibility + content presence. Dispatched by `agents/qa-and-training.md` after `training-deck-render`. | ACE team |
