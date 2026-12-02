# partnership-video-build — change history

History for [`SKILL.md`](SKILL.md), kept out of the skill body so it is not loaded on every invocation. Append new rows here.

## Change Log

| Date | Change | Author |
|---|---|---|
| 2026-11-30 | ace#3285: the labs server render is broken (dimagi-internal/ace-web#927). Step 5b resolves `library:` refs and Drive shortcuts to target `gdrive:<id>.mp4` before POST; step 8 polls ≥ 9 min and scans `render-log` for `Cannot render` / `Error:`; step 8b is the `video-render-local` fallback (ffmpeg + loudnorm pass); `program_url` is Connect's public site, not the prospect's. | ACE team |
| 2026-06-06 | Initial version. Produce-phase video-spec fill → POST → render → poll. Inline QA: spec_posted, render_completed, package_has_urls, no_tbd_in_narration, active_angle_valid. Hard block on [TBD] in narration pre-POST. merge: deep write-back. Phase folder: 8-video-build/. | ACE team |
