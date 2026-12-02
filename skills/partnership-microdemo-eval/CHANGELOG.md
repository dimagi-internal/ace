# partnership-microdemo-eval — change history

History for [`SKILL.md`](SKILL.md), kept out of the skill body so it is not loaded on every invocation. Append new rows here.

## Change Log

| Date | Change | Author |
|------|--------|--------|
| 2026-06-06 | Initial version. Three dimensions: fidelity (0.30), relevance (0.30), provenance_honesty (0.40). Hard BLOCKER on provenance_honesty ≤ 3 given misrepresentation risk. Gated by partnership-microdemo inline QA. Phase folder: 7-microdemo/. | ACE team |
| 2026-12-01 | ace#3286: step 2b — the judge downloads each clip, samples ~1 frame / 3 s with ffmpeg and views the frames; grades rest on frames, not tags. Step 4b hard floor: no producer `frame_check`, or personal data / another program's identifiers / non-public metrics in a frame → `fail` + BLOCKER. `frame_inspection` block in the verdict. | ACE team |
