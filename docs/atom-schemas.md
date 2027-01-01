# ACE MCP Atom Schemas

Auto-generated catalog of every registered atom across the five MCP servers. **Do not hand-edit.** Regenerate with:

```bash
npx tsx scripts/dump-atom-schemas.ts
```

Purpose: single source of truth skill authors can grep against. PR review surfaces atom-schema diffs as diffs to this file. See PR-P for full rationale.

For the deterministic atom-rename / remove drift check, see `test/skill-atom-references.test.ts` (PR-K).

## ace-gdrive

Source: `mcp/google-drive-server.ts` — 60 atoms

### `sheets_list_tabs`

List all sheet tabs in a Google Spreadsheet. Returns `{spreadsheet_id, requested_file_id, shortcut_resolved, tabs: [{sheetId, title, rowCount, columnCount}]}`. A Drive shortcut id is resolved to its target first (the Sheets/Docs/Slides/Forms APIs do not follow shortcuts); the result echoes `requested_file_id` and `shortcut_resolved`.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `spreadsheetId` | `z.string` | **required** | The spreadsheet ID from the URL (a shortcut id is resolved to its target) |

### `sheets_read`

Read a range of cells from a Google Spreadsheet. Returns `{spreadsheet_id, requested_file_id, shortcut_resolved, range, values}` with rows as arrays. A Drive shortcut id is resolved to its target first (the Sheets/Docs/Slides/Forms APIs do not follow shortcuts); the result echoes `requested_file_id` and `shortcut_resolved`.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `spreadsheetId` | `z.string` | **required** | The spreadsheet ID (a shortcut id is resolved to its target) |
| `range` | `z.string` | **required** | A1 notation range, e.g. "Sheet1!A1:D10" or just "Sheet1" |

### `sheets_write`

Write values to a range in a Google Spreadsheet

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `spreadsheetId` | `z.string` | **required** | The spreadsheet ID |
| `range` | `z.string` | **required** | A1 notation range, e.g. "Sheet1!A1:D10" |
| `values` | `z.array` | **required** | 2D array of values to write |

### `sheets_append`

Append rows to the end of a sheet

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `spreadsheetId` | `z.string` | **required** | The spreadsheet ID |
| `range` | `z.string` | **required** | Sheet name or range to append after, e.g. "Sheet1" |
| `values` | `z.array` | **required** | 2D array of rows to append |

### `sheets_info`

Get metadata about a Google Spreadsheet (title, locale, sheets). A Drive shortcut id is resolved to its target first (the Sheets/Docs/Slides/Forms APIs do not follow shortcuts); the result echoes `requested_file_id` and `shortcut_resolved`.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `spreadsheetId` | `z.string` | **required** | The spreadsheet ID (a shortcut id is resolved to its target) |

### `sheets_batch_read`

Read multiple ranges from a spreadsheet in one call. Returns `{spreadsheet_id, requested_file_id, shortcut_resolved, valueRanges: [{range, values}]}`. A Drive shortcut id is resolved to its target first (the Sheets/Docs/Slides/Forms APIs do not follow shortcuts); the result echoes `requested_file_id` and `shortcut_resolved`.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `spreadsheetId` | `z.string` | **required** | The spreadsheet ID (a shortcut id is resolved to its target) |
| `ranges` | `z.array` | **required** | Array of A1 notation ranges |

### `sheets_read_hyperlinks`

Read the hyperlink TARGETS behind cells in a range — what `sheets_read` cannot see, since it returns only the displayed text. Use when a human-maintained sheet carries meaning in the link rather than the label (the Connect LLO Directory joins an org to its EOI on the link behind the text). Read-only. Returns `{spreadsheet_id, requested_file_id, shortcut_resolved, range, total, links: [{a1, displayText, url, kind}]}`; cells with no link are omitted. `kind` says where the link came from: `cell` (a whole-cell rich-text link), `run` (a link on PART of the cell's text — one entry per linked span, `displayText` is that span), or `formula` (`=HYPERLINK(...)`). All three are covered — `--render FORMULA` and the xlsx-export workaround each see only some of them, and a plain-looking cell can hide a rich-text link. A Drive shortcut id is resolved to its target first (the Sheets/Docs/Slides/Forms APIs do not follow shortcuts); the result echoes `requested_file_id` and `shortcut_resolved`.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `spreadsheetId` | `z.string` | **required** | The spreadsheet ID (a shortcut id is resolved to its target) |
| `range` | `z.string` | **required** | A1 notation range, e.g. "'EOI/RFP'!J1:J50" or just a sheet name |

### `sheets_create_tab`

Create a new tab (sheet) in a Google Spreadsheet

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `spreadsheetId` | `z.string` | **required** | The spreadsheet ID |
| `title` | `z.string` | **required** | Name for the new tab |

### `drive_list_folder`

List files in a Google Drive folder (the first 100 by name; for a larger folder, or to find a file by name anywhere, use `drive_search`)

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `folderId` | `z.string` | **required** | The Google Drive folder ID |

### `drive_search`

Search Google Drive by file name (and optionally by words inside the file, folder, or type), across ACE's own files and the shared drives it is a member of. Returns id, name, mimeType, modifiedTime, size, parents and link, newest first (by relevance when `text` is given), one page at a time: when `has_more` is true, call again with the same arguments plus `pageToken`. Also the way to list a folder of more than 100 files (`folderId` alone). Read a result with `drive_read_file`, `docs_get_text` (Google Docs with tabs) or `slides_get_text` (Google Slides). Use this instead of calling the Drive web address by hand.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `name` | `z.string` | optional | Words in the file name, any order, never a phrase (double quotes around them are ignored). Each must match the START of a word in the name (Drive's rule): "pov" finds "PovGrad", "grad" does not. |
| `exactName` | `z.string` | optional | The whole file name. |
| `text` | `z.string` | optional | Words inside the file (or its name). Put a phrase in double quotes. |
| `folderId` | `z.string` | optional | Only files directly in this folder (not in its subfolders). |
| `mimeType` | `z.string` | optional | Only this type, e.g. application/vnd.google-apps.presentation, application/vnd.google-apps.document, application/vnd.google-apps.folder, application/pdf. |
| `pageSize` | `z.number` | optional | Files per page (default 50, at most 100). |
| `pageToken` | `z.string` | optional | `next_page_token` of the page before. |

### `drive_list_comments`

List the comment threads a reviewer left on a Drive file (Docs, Sheets, Slides). ACE publishes the PDD as a Google Doc SO THAT reviewers can comment on it and grants `commenter` for exactly that — this is the atom that reads what they wrote, so a comment no longer depends on a human noticing it and retyping it into `inputs/`. Returns `{file_id, requested_file_id, shortcut_resolved, total, comments: [{id, author, created_time, modified_time, resolved, content, quoted_text, anchor, replies: [{author, created_time, content}]}]}`. **Drive shortcuts are resolved transparently**, the same way `drive_read_file` resolves them — Drive's own `comments.list` does NOT follow a shortcut and answers `File not found`, and every componentized input under `ACE/<opp>/inputs/` is a shortcut, so the raw API would fail on exactly the common case. `file_id` is the document the threads actually live on; `requested_file_id` is what you passed, and `shortcut_resolved` says whether they differ. Pass a shortcut id or its target — either works. **`quoted_text` is the point.** Drive returns the document text the comment is anchored to (`quotedFileContent`), so a caller can bind a comment to the SECTION it sits on rather than guessing from prose. That is what makes it possible to detect a comment contradicting the text it is attached to — the failure mode a hand transcription cannot see, because transcription throws the anchor away. `resolved: true` marks a thread someone closed in the Drive UI. They are returned by default (`includeResolved`, default true) because a resolved thread is still evidence of what was asked — do not confuse resolved with honoured. Deleted comments are never returned; Drive drops them. Runs as the service account, which owns the artifacts ACE generates. Verified against a live Shared Drive file: create → list → delete round-trips, and the SA reads comments on its own PDD and Work Order. Note the SA and `ace@dimagi-ai.com` have DIFFERENT grants — `gog drive comments` (the ace@ path) 403s on SA-created files, so use this atom for anything ACE produced.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `fileId` | `z.string` | **required** | The Google Drive file ID to read comments from. A shortcut id is resolved to its target. |
| `includeResolved` | `z.boolean` | optional | Include threads marked resolved in the Drive UI. Default true — a resolved thread still records what the reviewer asked for, and "resolved" means someone closed the thread, NOT that the build honoured it. |
| `maxResults` | `z.number` | optional | Max comment threads to return (default 100, the Drive page maximum). |

### `drive_reply_to_comment`

Post a reply on a Drive comment thread, optionally resolving or reopening it. The write half of `drive_list_comments`, and the step that closes the review loop: a reviewer who commented in place should learn where their comment LANDED without having to ask. `action: 'resolve'` marks the thread resolved (verified live: Drive returns the reply with `action: resolve` and the comment then reads `resolved: true`). `action: 'reopen'` undoes it. Omit `action` to reply without changing thread state. **Resolve ONLY after the comment has been written into durable opp-level state** — a feedback record under `ACE/<opp>/feedback/`, or a decision row (an open question for a human is a decision row with `review_ask`). Each run writes a NEW PDD document, so a comment lives on a doc no later run produces: resolving a thread whose substance was not carried forward destroys the only remaining copy. Say in the reply exactly where it landed, so the thread is an audit trail pointing at the durable record rather than the record itself. **Drive shortcuts are resolved transparently** (same as `drive_list_comments` and `drive_read_file`) — the raw `replies.create` does not follow one. The result echoes `file_id` (the document the thread lives on), `requested_file_id` and `shortcut_resolved`. Runs as the service account — correct for artifacts ACE generated.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `fileId` | `z.string` | **required** | The Google Drive file ID the comment is on. A shortcut id is resolved to its target. |
| `commentId` | `z.string` | **required** | The comment thread id, from `drive_list_comments`. |
| `content` | `z.string` | **required** | The reply body. Name WHERE the comment landed (the durable record, question row, or decision id) — not just that it was handled. |
| `action` | `z.enum` | optional | Optional. 'resolve' closes the thread, 'reopen' undoes that. Omit to reply without changing state. Only resolve once the substance is in durable opp-level state. |

### `drive_read_file`

Read the text content of a file in Google Drive. Works with Google Docs (exported as plain text), text/* files (markdown, plain text, etc.), and JSON/YAML/XML/CSV variants. Refuses non-text mimetypes (PDF, docx/xlsx/pptx, images, audio, zip) with a typed `unsupported_binary_mimetype` error pointing at `drive_download_binary` — pre-#106-finding-4 the read returned raw binary as a JSON-corrupted string and silently fed garbage into callers. Returns revisionVersion so callers can pair the read with an optimistic-concurrency `ifMatchRevisionId` on `drive_update_file` (read-modify-write without lost updates). Transient 5xx responses are retried internally (3 attempts, 1s/2s/4s backoff). Three delivery modes — pick by how much of the document you actually need in context: - Default (no extra args): returns the whole document inline. Refused with a typed `oversized_document` error above 40,000 characters, since a larger result blows the tool-result token budget. - `writeToPath` (preferred for large or whole-document reads): writes the full text to that absolute local path and returns `{path, name, mimeType, total_length, revisionVersion}` with NO content — costs zero context regardless of file size. Then grep or read that file, ideally inside a subagent so the content never enters your context at all. Use this whenever you need the whole document, and especially when you only need a fact out of it. - `offset`/`limit` (in characters): returns one slice inline plus `{total_length, offset, returned_length, has_more}`. Walk with `offset += returned_length` until `has_more` is false. Note that paging a large document to completion still spends its full size in context — `writeToPath` is cheaper for that; paging is for a bounded peek, e.g. identifying a doc or reading one section. `writeToPath` cannot be combined with `offset`/`limit` — it always writes the complete document. `exportAs` (Google Docs only, default `text/plain`) picks the export format. Pass `text/markdown` ONLY to read a human-facing PROSE doc back as markdown — a doc written via `drive_create_doc_from_markdown` round-trips to clean markdown (headings, bold, links, tables), so this is the right way to re-read a partner-edited PDD or training guide and feed the edits back into a run. NEVER pass it for a MACHINE-PARSED doc: ACE stores `run_state.yaml`, `opp.yaml`, `decisions.yaml` and every `*_verdict.yaml` as Google Docs, and Drive's markdown exporter escapes markdown-significant characters (`---` becomes `\---`, `run_id` becomes `run\_id`), which breaks `update_yaml_file`, `validate_run_state` and every YAML parser downstream. Keep the default for anything you intend to parse. Ignored for non-Docs files (text/*, JSON, YAML), whose stored bytes are returned verbatim either way. A markdown export embeds every image as a base64 `data:` URI. An INLINE read (default or `offset`/`limit`) replaces those with `[screenshot]` placeholders and reports `images_omitted: {count, chars_removed, chars_before, mime_types, note}`; `total_length` and offsets describe the stripped text. `writeToPath` writes the verbatim export, images included (ace#3278).

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `fileId` | `z.string` | **required** | The Google Drive file ID |
| `writeToPath` | `z.string` | optional | Optional. Absolute local path to write the full document text to. When set, no content is returned inline (costs zero context regardless of file size) — the response is a {path, total_length} handle you then read or grep locally. Preferred for large files and for whole-document reads. Missing parent directories are created. Mutually exclusive with offset/limit. |
| `offset` | `z.number` | optional | Optional. Zero-based CHARACTER index of the first character to return (default 0). Use with limit to page a large document; advance by the returned `returned_length`. An offset past the end returns empty content with has_more=false rather than erroring. |
| `limit` | `z.number` | optional | Optional. Max CHARACTERS to return inline (default: to the end of the document). Must be 40,000 or less — a larger slice is refused with oversized_document, so limit cannot be used to bypass the inline budget. |
| `exportAs` | `z.enum` | optional | Optional. Export format for NATIVE GOOGLE DOCS. Default text/plain. Use text/markdown only for human-facing prose docs you want back as markdown; it ESCAPES markdown-significant characters, so it corrupts YAML/JSON docs (run_state.yaml, decisions.yaml, verdict files) — keep the default for anything that will be parsed. Ignored for non-Docs files. |

### `read_personal_drive_doc`

Read a Google Drive document via personal OAuth (gog CLI) — fallback for files shared with the human user account but not the ACE service account. The mailbox is config/agent.json `email`; the OAuth client is chosen by `canopy email client` (either fleet client, `canopy` or `canopy-web` — one app; falls back to the declared `gog_client` if canopy cannot answer). There are no env-var fallbacks (ace#1147). If the account has not yet granted Drive scope, the error names the exact `gog login` to re-run. Use only when drive_read_file fails with a permission error. With `format: md`, embedded base64 images are replaced with `[screenshot]` placeholders and reported under `images_omitted` unless `keep_images: true` (ace#3278).

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `file_id` | `z.string` | **required** | The Google Drive file ID |
| `format` | `z.enum` | optional | Export format for Google Docs/Sheets (default: txt for Docs, csv for Sheets) |
| `keep_images` | `z.boolean` | optional | Optional, md only. Default false: embedded base64 images in a markdown export are replaced with [screenshot] placeholders and reported under images_omitted, because three screenshots alone exceed the tool-result token cap (ace#3278). Pass true to get the verbatim export, payloads included. |

### `drive_update_file`

Update the text content of an existing Google Doc in Drive. Use for updating PDDs, summaries, and other docs as ACE skills produce new content. Content comes from exactly ONE of `content` (inline, small updates only — refused above 40,000 chars with a typed `oversized_inline_content` error) or `localFilePath` (preferred for anything large: the server reads the bytes off disk, so a read-modify-write via `drive_read_file writeToPath` → local edit → this call costs ~zero context regardless of file size, and the fileId — and every shared URL — is preserved, unlike `drive_upload_binary`, which mints a new file). Pass `ifMatchRevisionId` (from a prior `drive_read_file`) to opt into optimistic-concurrency CAS — the write is rejected with a typed `revision_conflict` error if another writer changed the file in between, so the caller can re-read and retry without overwriting concurrent edits. Required pattern for any read-modify-write on a shared file (e.g., opp.yaml updates from concurrent /ace:run invocations).

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `fileId` | `z.string` | **required** | The Google Drive file ID |
| `content` | `z.string` | optional | The new text content, inline. Small updates only (max 40,000 chars). Provide either this OR localFilePath, not both. |
| `localFilePath` | `z.string` | optional | Absolute path to a local file whose utf-8 content becomes the new file content. Reads directly from disk — avoids passing the whole document through the context window. Provide either this OR content, not both. Mirrors drive_upload_binary's param of the same name. |
| `ifMatchRevisionId` | `z.string` | optional | Optional. The revisionVersion returned by the prior drive_read_file. If supplied and the file's current revisionVersion no longer matches, the update is rejected with a revision_conflict error instead of overwriting the change. |

### `update_yaml_file`

Patch a YAML-content Google Doc in one MCP call: the server reads the current content + revisionVersion, parses it as YAML (treating empty/missing as `{}`), merges `patch` into the existing YAML, serializes back to YAML, and writes with optimistic-concurrency. On a `revision_conflict` (a concurrent writer landed between read and write) the call retries once with the freshly-observed revision. Three merge modes — pick one based on what you're patching. **In ALL THREE, an array value is REPLACED wholesale, never merged or appended (ace#1467)** — build the whole list and write it once: - `shallow` (default): `patch[k]` *replaces* `base[k]` for every top-level key `k`. Predictable, matches the historical behavior. Use for whole-subtree updates (e.g., `connect: { opportunity_id: 2, status: "active" }` to fully overwrite the `connect:` block). - `two-level`: for top-level keys whose value is a plain object on BOTH sides, the merge recurses one level — child keys from `patch[k]` are merged into `base[k]` (with `patch` winning on conflicts), preserving sibling child keys. For non-object values (strings, numbers, arrays) and for keys present on only one side, the behavior is identical to `shallow`. Use for incremental run_state.yaml writes where each phase agent owns one entry under `phases:` / `gates:` and must not clobber sibling entries written by other phases. - `deep`: recurses at EVERY depth for object-valued keys, so a partial nested patch preserves siblings at all levels. This is the right default for incremental run_state.yaml writes. Note the array rule above: `deep` does not deep-merge lists. Use this tool for run_state.yaml / opp.yaml updates instead of pairing drive_read_file + drive_update_file by hand: it saves one round-trip per state transition AND keeps the EXISTING file content out of the model context — you send only what you are writing, never the parts you are leaving alone. **That is not the same as "the model only sends the diff", and the gap is the array rule above (ace#2184).** An ADD is a real diff. REMOVING one element from a list is not: since arrays are replaced wholesale, the payload for deleting one entry is every SURVIVING entry, retyped. On `phases.<phase>.residuals` that is kilobytes of load-bearing prose — payment predicates, XPath carrying `!=` and `concat(...)` — routed back out through the model for nothing. So the patch comes from exactly ONE of `patch` (inline) or `localFilePath` (an absolute path to a local file holding ONE JSON object, which the server reads off disk — ~zero context regardless of size, the same handle under the same name as `drive_update_file`, `drive_upload_binary` and `drive_create_file`). To drop a list element: build the filtered array with a script, write it to a file, pass the path. The survivors never enter the context window and cannot be corrupted in transit. A file that is not parseable JSON, or whose top level is not an object, is refused with `invalid_patch_file` naming the path — never merged as an empty patch. For arbitrary text files use drive_update_file instead. **Two UNCONDITIONAL write-time guards run on any patch carrying `phases.*`, neither opt-in.** (1) A phase `status` outside the enum is refused with `INVALID_PHASE_STATUS` (ace#992). (2) On a file named `run_state.yaml`, a patch flipping a phase to `done` (or the legacy synonym `complete`) while that phase's manifest-required artifacts are ABSENT from the run folder is refused with `PHASE_ARTIFACTS_INCOMPLETE`, which names every missing path and the `producedBy` skill that makes it. No Drive write happens on either refusal. Two legal ways forward from the second: ship the artifacts (dispatch each `producedBy`, then retry), or write `status: partial` with a verdict naming the gap — `partial` is TERMINAL, does not halt downstream phases, and is deliberately ungated. Required-ness is `lib/artifact-manifest.ts`, evaluated by the same `verifyPhaseArtifacts` the boundary fence's `verify_phase_artifacts` uses, so the gate and the fence cannot disagree. ace#2174, the regression of ace#892 — which shipped this same requirement as prose in a phase agent plus two manifest rows, and did not hold. **A pause of the run is not written here.** On a file named `run_state.yaml`, a patch that changes `paused`, or gives `run_status` or the status of an `owner_change` a value that is not on a short fixed list (`lib/run-pause.ts::RUN_STATUS_VALUES`: running, in_progress, acknowledged, applied, done ...), is refused with `PAUSE_BY_COMMAND_ONLY`: call `pause_run` / `resume_run`, and put free text in a `note`.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `fileId` | `z.string` | **required** | The Google Drive file ID of the YAML doc |
| `patch` | `z.record` | optional | Object whose top-level keys are merged into the existing YAML per `merge`, inline. With `merge: "shallow"` (default) each top-level key fully replaces its base counterpart; with `merge: "two-level"` object-valued top-level keys merge one level deeper, preserving sibling child keys. Provide either this OR localFilePath, not both. |
| `localFilePath` | `z.string` | optional | Absolute path to a local file holding ONE JSON object, whose top-level keys become the patch. The server reads and parses it off disk — the payload never passes through the context window, regardless of size. Provide either this OR patch, not both. Mirrors drive_update_file's / drive_upload_binary's / drive_create_file's param of the same name. Reach for it whenever the payload is large or byte-fidelity matters, and ALWAYS when removing one element from an array: arrays are replaced wholesale (ace#1467), so the inline form makes you retype every surviving element (ace#2184). A file that is not parseable JSON, or that parses to an array/scalar/null, is refused with `invalid_patch_file` naming the path — no Drive read or write happens, and a malformed file is never silently merged as `{}`. |
| `merge` | `z.enum` | optional | Merge strategy. Defaults to `shallow` (top-level replace) for back-compat. `two-level` merges ONE level deep (top-level-key children preserved, grandchildren replaced wholesale) — use it ONLY when you resend a phase's COMPLETE child block. `deep` recursively merges OBJECT keys at every depth (preserves sibling keys at all levels) — use it when patching a nested path like `phases.<phase>.steps.<step>` or `phases.<phase>.products.<block>` without resending the whole phase block. **ARRAYS ARE REPLACED WHOLESALE UNDER EVERY MODE, `deep` INCLUDED** — recursion only happens when the value is a plain object on both sides, so an array-valued key (e.g. `phases.<phase>.residuals`) is ASSIGNED, not merged or appended. To change one element of a list, read the list, build the full intended array, and write that array once (ace#1467). Prefer `deep` for incremental run_state.yaml writes: it eliminates the lost-update footgun where a partial `two-level` phase-child patch silently dropped the rest of the block (jjackson/ace#572). |
| `validateAs` | `z.object` | optional | Opt-in contract guard for a phase-products write. When set, the server validates `patch.phases.<phase>.products` against the single-source schema (`lib/phase-products-schema.ts` — the same contract ace-web's summary page reads) BEFORE the Drive merge, and rejects the call with `INVALID_PHASE_PRODUCTS` + the offending field if the shape drifted (wrong nesting like `products.opportunity` vs `products.connect.opportunity`, a malformed URL, or an unrecognized product block). No Drive write happens on rejection. Phase agents SHOULD pass this on every `phases.<phase>.products` write-back so summary-page drift fails loud at the source (jjackson/ace#705). |
| `ifMatchRevisionId` | `z.string` | optional | Optional caller-side compare-and-swap. The revisionVersion from YOUR prior `drive_read_file` of this doc. When supplied, the server refuses with `revision_conflict` (nothing written, NO automatic retry) if the doc has changed since that read — use it when the patch is a DECISION made from what you read, e.g. a phase dispatch claim (`lib/phase-dispatch-claim.ts`, ace#3352), where re-merging onto a newer document would overwrite another writer's claim. Without it the atom re-reads and merges onto whatever is current. Drive has no native compare-and-swap: the check is the server's own read, so a writer landing between that read and the write (one Drive round-trip, sub-second) is still not detected. |

### `pause_run`

Pause a run: somebody wants it to stop and wait. Writes the one `paused` block `{by, reason, since, lifted: null}` in its run_state.yaml, which every reader goes by; `update_yaml_file` refuses a pause written any other way. Already paused: nothing is written and the pause on record is returned (`changed: false`). A finished run is refused. It stops no session: after it, dispatch nothing more for the run. To stop after a named phase instead, use `operator_stop_after_phase`.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `fileId` | `z.string` | **required** | The Google Drive fileId of run_state.yaml. |
| `by` | `z.string` | **required** | Who paused it: the email of the person who asked. |
| `reason` | `z.string` | **required** | Why, and what it waits for, in one line. |

### `resume_run`

Lift the pause on a run, only when somebody who may steer it says so. Writes `lifted: {at, by}` in the `paused` block of its run_state.yaml; a pause in an old spelling is moved into the block as lifted. A run that is not paused is left as it is (`changed: false`). It starts nothing: go on with `/ace:run <opp>/<run-id>`.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `fileId` | `z.string` | **required** | The Google Drive fileId of run_state.yaml. |
| `by` | `z.string` | **required** | Who said to resume it: their email. |

### `drive_create_file`

Create a new Google Doc in Drive with the given name and content, inside the given parent folder. Content comes from exactly ONE of `content` (inline) or `localFilePath` (the server reads the utf-8 bytes off disk, so the write costs ~zero context regardless of file size — mirrors `drive_update_file` and `drive_upload_binary`, which take the same param under the same name). Prefer `localFilePath` above roughly **40,000 characters** — measured 2026-09-02 over the live Drive corpus (1,572 text artifacts, 20 opps, 49 runs; p95 = 29,772 chars, p99 = 60,671), 3.5% of what ACE writes clears that and those are its PRIMARY artifacts: the PDD (71 KB), test prompts (60 KB), the solicitation draft + published (52 KB), the training-deck spec (56 KB), the deep OCS transcript (224 KB). No ceiling is ENFORCED here. It was sequenced behind converting the producers that legitimately write above it (ace#1907); that conversion SHIPPED in ace#1918 — every measured >40,000-char producer now passes `localFilePath`, pinned by test/skills/large-artifact-localfilepath.test.ts — so what is left is the decision to turn the refusal on, not a working phase it would break (ace#1780). Read the number as where inline stops being reasonable, not as a limit that will stop you. `localFilePath` is also REQUIRED in spirit for a companion write that must be byte-identical to another call's payload: point BOTH calls at the same local file and the two copies are identical by construction rather than by diligence (ace#1780 — `idea-to-pdd` steps 6/6b write a ~52 KB PDD twice with nothing verifying the two emissions match). By default, find-or-update: if a same-name file already exists under the parent (non-trashed), its content is replaced with `content` and its id is returned — no duplicate is created. Pass `findOrCreate:false` to force a new sibling. **A reuse REPLACES content, and it now reports what it replaced (ace#2338).** The result carries `displaced: {revisionVersion, modifiedTime, ageSeconds, lastModifiedBy, note}` describing the content that was overwritten — because `reused:true` alone is equally true for 'I re-wrote my own draft' and 'I destroyed a different agent's artifact'. (Measured: an INDEPENDENT `solicitation-create-eval` verdict, 9.17, replaced by the producer's own self-eval, 8.86, because the producer believed the dispatched grader had stalled and ran the rubric inline.) READ `displaced` — an `ageSeconds` of seconds on a file you thought did not exist is another writer's work, and its revision history is the recovery path. Authorship itself is NOT knowable here: every ACE Drive write uses one service account, so `lastModifiedBy` is the same principal for every writer — which is why this reports rather than refuses. To make a collision fail loudly instead, pass `expectAbsent: true`. **This atom ALWAYS creates a Google Doc, and it does not preserve bytes.** `text/plain; charset=utf-8` is the MEDIA type the body is decoded with on the way in (the charset hint is what makes em-dashes, accents and smart quotes decode correctly) — it is NOT the created file's type. The file lands as `application/vnd.google-apps.document`, so Drive's importer turns `#`, `**`, `>` and pipe tables into heading styles, bold runs and native tables, and a read-back returns styled text rather than the markdown you sent. That is fine for YAML and prose artifacts (readers export text and parse) and WRONG for any artifact whose purpose is byte preservation — a `.source.md` companion, most of all. For those use **`drive_upload_binary`** with `mimeType: "text/markdown"`, which uses Drive's media-upload path and lands the file as its native type. Passing `mimeType` here is REFUSED rather than silently ignored, and the refusal names that call (ace#1991). The parent MUST be a folder on a Shared Drive — Service Accounts have zero My-Drive quota, so files created in My Drive fail with a misleading "user storage quota exceeded" error. Used by ACE skills (idea-to-pdd, pdd-to-learn-app, etc.) to write artifacts to opportunity folders.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `name` | `z.string` | **required** | Name for the new file |
| `content` | `z.string` | optional | Text content for the file, inline. Provide either this OR localFilePath, not both. |
| `localFilePath` | `z.string` | optional | Absolute path to a local file whose utf-8 content becomes the file content. Reads directly from disk — avoids passing the whole document through the context window. Provide either this OR content, not both. Mirrors drive_update_file's and drive_upload_binary's param of the same name. |
| `parentFolderId` | `z.string` | **required** | Required. Parent folder ID — MUST be a folder on a Shared Drive (the MCP verifies this before writing). |
| `findOrCreate` | `z.boolean` | optional | When true (default), reuse an existing same-name file under the parent and overwrite its content; otherwise always create a new sibling. Default: true. Set to false only when you specifically want a separate sibling each call. |
| `expectAbsent` | `z.boolean` | optional | Assert that NO same-name file exists under the parent. When true and one does, the call is REFUSED with its id, revision, modifiedTime and age, and NOTHING is written — instead of silently replacing whatever another writer put there (ace#2338). Pass it whenever you believe you are the FIRST author of this artifact, most of all on a fallback/recovery path that concluded an earlier producer had stalled: that is exactly the belief that was wrong when an independent -eval verdict was overwritten by the producer's own self-eval. Default: false. Orthogonal to findOrCreate — this is an assertion about the NAME, so it is checked even with findOrCreate:false. |
| `mimeType` | `z.string` | optional | Accepted ONLY as 'application/vnd.google-apps.document' (this atom's sole outcome). Any other value is REFUSED with the drive_upload_binary call that does what you meant. Declared solely so a mistaken `mimeType: 'text/markdown'` fails loudly instead of being dropped by the schema — six skills carried that unsatisfiable instruction and every one silently produced a second Google Doc (ace#1991). |

### `drive_create_doc_from_markdown`

Create a new Google Doc by uploading markdown content and letting Drive natively convert it to a styled Google Doc. Drive interprets `# `/`## `/`### ` as Heading 1/2/3 (so the Docs outline sidebar works), `**bold**` and `*italic*` as native runs, `[text](url)` as hyperlinks, `-`/`*` lists as native bullets, fenced ``` blocks as monospace, and pipe tables as native tables. Use this instead of `drive_create_file` whenever you want a rendered gdoc — `drive_create_file` uploads as `text/plain` and the markdown markers remain literal characters. Same find-or-create semantics: by default reuses any same-name file under the parent (default true), and a reuse reports `displaced: {revisionVersion, modifiedTime, ageSeconds, lastModifiedBy, note}` naming the content it replaced (ace#2338); pass `expectAbsent: true` to refuse the write instead when you believe you are the first author. Every write is READ BACK: the response carries `readBackChars` (the Doc's plain-text length after import), and a write whose markdown had text but whose Doc reads back empty is REFUSED with `DOC_IMPORT_EMPTY` rather than reported as success (ace#2592). The parent MUST live on a Shared Drive — same Service Account quota constraint as `drive_create_file`. The body comes from exactly ONE of `markdown` (inline) or `localFilePath` (the server reads the utf-8 bytes off disk, so the write costs ~zero context regardless of document size — mirrors `drive_update_file` and `drive_upload_binary`, which take the same param under the same name). Prefer `localFilePath` above roughly **40,000 characters** (measured 2026-09-02 over the live Drive corpus: p95 = 29,772 chars, p99 = 60,671, and 3.5% of 1,572 text artifacts clear 40,000 — the PDD, the test prompts and the solicitation documents among them. No ceiling is enforced here; it was sequenced behind converting the producers that write above it, and that conversion shipped — ace#1907, ace#1918). A ~52 KB PDD emitted inline costs ~13k output tokens, and `idea-to-pdd` steps 6/6b require that document to be written TWICE — once rendered here and once as a `.source.md` companion via `drive_create_file` — with nothing verifying the two emissions match (ace#1780). Point both calls at the SAME local file and byte-identity is a property of the calls rather than of the author's diligence, which is what makes `run-surface-audit`'s DOC-FIDELITY check meaningful.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `name` | `z.string` | **required** | Name for the new Google Doc |
| `markdown` | `z.string` | optional | Markdown body, inline. Drive converts: # → H1, ## → H2, ### → H3, **bold**, *italic*, [text](url), -/* lists, ```code```, \| tables \|. Smart quotes / em-dashes / accents round-trip cleanly via UTF-8. Provide either this OR localFilePath, not both. |
| `localFilePath` | `z.string` | optional | Absolute path to a local file whose utf-8 markdown becomes the document body. Reads directly from disk — avoids passing the whole document through the context window. Provide either this OR markdown, not both. Mirrors drive_update_file's and drive_upload_binary's param of the same name. Pair it with drive_create_file's localFilePath pointing at the SAME file to make a rendered doc and its .source.md companion byte-identical by construction (ace#1780). |
| `parentFolderId` | `z.string` | **required** | Required. Parent folder ID — MUST be a folder on a Shared Drive. |
| `findOrCreate` | `z.boolean` | optional | When true (default), reuse an existing same-name file under the parent and overwrite its content; otherwise always create a new sibling. Default: true. |
| `expectAbsent` | `z.boolean` | optional | Assert that NO same-name file exists under the parent. When true and one does, the call is REFUSED with its id, revision, modifiedTime and age, and NOTHING is written (ace#2338). Same semantics as drive_create_file's parameter of the same name. Default: false. |

### `drive_copy_file`

Copy an existing Google Drive file server-side into a parent folder, optionally with a new name. Wraps Drive's native files.copy(), so a Google Doc copy stays a Google Doc, a markdown copy stays markdown, etc. — preserves mimeType and content without ferrying bytes through the model. Use this instead of drive_read_file + drive_create_file whenever the goal is "copy file X to folder Y" — it saves a full content round-trip (~6KB+ per PDD-sized doc and ~minutes of model serialization latency). The destination parent MUST live on a Shared Drive — same Service Account quota constraint as drive_create_file.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `sourceFileId` | `z.string` | **required** | The Drive file ID to copy from |
| `parentFolderId` | `z.string` | **required** | Required. Destination folder ID — MUST be a folder on a Shared Drive (the MCP verifies this before writing). |
| `name` | `z.string` | optional | Optional name for the copy (defaults to the source file's name). |

### `drive_upload_binary`

Upload a file to Google Drive inside the given parent folder, landing it as its NATIVE type. Binaries (PNG, JPG, PDF, audio, video, CCZ) and — despite the name — **TEXT whose bytes must survive**: `text/markdown`, `text/csv`, `application/json`. This is the atom for every `*.source.md` companion, because `drive_create_file` always converts to a Google Doc and loses the markdown markers (ace#1991); `drive_read_file` reads a `text/*` file back verbatim via alt=media rather than as a Doc export, which is what makes `run-surface-audit`'s DOC-FIDELITY comparison meaningful. Pair `localFilePath` here with `localFilePath` on the step-6 render, pointed at the SAME local file, and the published doc and its source companion are identical by construction (ace#1780). Accepts content via base64 string (contentBase64) OR a local file path (localFilePath) — use localFilePath for large files like videos to avoid passing megabytes through the context window. The MCP uses Drive's media-upload path with the supplied mime type, so the file lands as its native type (NOT auto-converted to a Google Doc — that's what `drive_create_file` is for). Pass `shareAnyoneWithLink: true` to atomically grant `role: reader` to `type: anyone` on the new file. By default, find-or-create: a same-name non-folder sibling under the parent has its BYTES REPLACED and keeps its id, so a corrected re-upload does not leave two files the name-matching `verify_phase_artifacts` fence would both count as present (dimagi-internal/ace#1324); pass `findOrCreate:false` to force a new sibling. **Reuse is conditional on the TYPE matching (ace#2102).** A Drive media update cannot RETYPE a file: uploading `text/markdown` into a same-name file that is already a Google Doc used to re-run the bytes through the Docs importer, return 200, and leave a Doc with every `#`/`**`/list marker converted away — which is how the ace#1991 `.source.md` fix reverted on the second run of any phase (a *create* is not an *update*). When the existing file's type differs from `mimeType`, that file is moved to the bin and a new one is created at the requested type; the response then carries `replacedMismatchedType: {from, to, trashedFileId}`, so the swap — and the new id — are visible rather than silent. The parent MUST be a folder on a Shared Drive.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `name` | `z.string` | **required** | Name for the new file (include the extension — e.g., "screen-01.png", not "screen-01") |
| `contentBase64` | `z.string` | optional | File content, base64-encoded. Provide either this OR localFilePath, not both. |
| `localFilePath` | `z.string` | optional | Absolute path to a local file to upload. Reads directly from disk — avoids passing large binaries through the context window. Provide either this OR contentBase64, not both. |
| `mimeType` | `z.string` | **required** | MIME type the file LANDS AS. Common ACE values: "image/png", "image/jpeg", "application/pdf", "audio/mpeg", "video/mp4", "application/zip" (CCZ), and for byte-preserving text: "text/markdown", "text/csv", "application/json". |
| `parentFolderId` | `z.string` | **required** | Required. Parent folder ID — MUST be a folder on a Shared Drive (the MCP verifies this before writing). |
| `shareAnyoneWithLink` | `z.boolean` | optional | When true, after a successful upload set sharing to `role: reader, type: anyone` (anyone-with-link). Required for any PNG that downstream Slides `createImage` will fetch — Slides' image-import service does not carry the SA's auth. Default: false. |
| `findOrCreate` | `z.boolean` | optional | When true (default), reuse an existing same-name non-folder file under the parent and REPLACE its bytes — the id and every already-shared URL survive, PROVIDED its mimeType already matches the one you are uploading. When it does not (classically a Google Doc left by a pre-ace#1991 run under a `.source.md` name), reuse could not honour your `mimeType` at all, so the old file is binned and a fresh one created — a NEW id, reported back as `replacedMismatchedType` (ace#2102). Otherwise always create a new sibling. Default: true. Set false only when you specifically want a separate sibling each call (e.g. timestamped captures that share a base name). |

### `drive_download_binary`

Download a binary or non-Google-Doc file from Google Drive. The companion atom to `drive_upload_binary`. Use for PDFs, docx/xlsx/pptx, images, audio, zip (CCZ), etc. — any mimeType that `drive_read_file` rejects with `unsupported_binary_mimetype`. Transient 5xx responses retried internally (3 attempts, 1s/2s/4s backoff). Tracking: jjackson/ace#106 finding 4. Two delivery modes: - `writeToPath` (STRONGLY preferred): writes the bytes to that absolute local path and returns `{id, name, mimeType, size, path}` with NO base64 — costs zero context regardless of file size. This is the mode to pair with anything that takes a local path: `ocs_upload_collection_files`' `file_path`, `commcare_validate_ccz`' `ccz_path`, or your own PDF/DOCX extractor. Mirrors `commcare_download_ccz`' `write_to_path`. - Default (no `writeToPath`): returns `content_base64`, which costs ~1.33x the file size in context and is refused above 40,000 base64 characters (~30 KB of file) with a typed `oversized_binary` error. Only use this for genuinely tiny files, or when you cannot write to disk. Caller decodes (`Buffer.from(content_base64, "base64")`, `base64.b64decode`). Server-side text extraction is intentionally NOT done here so this stays a pure transport atom — skills that need text from a PDF/DOCX should `writeToPath` and run their own extractor over the file.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `fileId` | `z.string` | **required** | The Google Drive file ID. Resolves Drive shortcuts transparently. |
| `writeToPath` | `z.string` | optional | Optional but strongly preferred. Absolute local path to write the bytes to. Returns a {path, size} handle instead of content_base64, so a large download costs zero context. Missing parent directories are created. This is what makes the documented "download to a tmp path, then pass it as file_path" recipe expressible. |

### `drive_set_anyone_with_link`

Grant an anyone-with-link permission (`type: anyone`) on an existing Drive file. Three roles, three uses: **`reader`** (default) for any PNG that downstream Slides `createImage` will fetch — Slides' image-import service does NOT carry the SA's auth, so an SA-only file renders as a blank image in the deck; **`commenter`** for a document someone is meant to read and react to — a Drive reader physically cannot comment (`skills/feedback-ledger`'s `channel: gdoc-comments` assumes they can); **`writer`** for a document a partner is meant to CO-CREATE — ACE opportunities are co-created, so feedback also arrives as revisions, and a commenter cannot edit. Verified working on the ACE Shared Drive 2026-08-14 (the tenant does not cap link sharing at commenter). ⚠ `writer` here means ANYONE with the URL can edit or delete the file — when you know who the collaborators are, prefer `drive_share_with_person` (`type: user`), which is the precise primitive for edit access. `drive_upload_binary` accepts a `shareAnyoneWithLink` flag that does the reader grant inline at upload time; use this atom when the file already exists, was uploaded without the flag, or needs a higher role. Idempotent per role: Drive ignores a duplicate `type: anyone` grant at the same role.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `fileId` | `z.string` | **required** | The Drive file ID to share. Must be a file the SA can access. |
| `role` | `z.enum` | optional | Permission role for the anyone-with-link grant. Default 'reader' (view only). 'commenter' when the recipient should be able to leave comments — a reader cannot. 'writer' when they should be able to EDIT (co-creation); note this grants edit/delete to anyone the URL is forwarded to — prefer drive_share_with_person when the collaborators are known. |

### `drive_share_with_person`

Share a Drive file with a NAMED person (`type: user`) at `role: writer` (default), `commenter`, or `reader`. This is the primitive for **co-creation**: ACE opportunities are co-created with partners, so a partner engaging with a run's artifacts should be able to EDIT them — and you know who your participants are, whereas anyone-with-link `writer` lets anyone the URL is forwarded to edit or delete the doc. Prefer this over `drive_set_anyone_with_link` whenever the collaborators are known by email. ⚠ **This atom does NOT email anyone by default.** Drive's permissions API normally sends the grantee a notification email; `sendNotificationEmail` is forced to `false` unless you explicitly pass `true`, because ACE's outbound email is gated through `bin/ace-email` and a Drive-sent notification would route around that gate. Send the person the link yourself through the normal email path. Verified against the ACE Shared Drive 2026-08-14: a `writer` grant with the notification off returns a `type: user` permission id and reads back in `permissions.list`. If Drive rejects a grant (unknown account, drive-level sharing policy), the atom returns Drive's own error rather than guessing — call it and read the result.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `fileId` | `z.string` | **required** | The Drive file ID to share. Must be a file the SA can access. |
| `email` | `z.string` | **required** | The grantee's email address (Google account). Internal or external — external partner collaborators are the whole point of this atom. |
| `role` | `z.enum` | optional | Permission role. Default 'writer' — the co-creation grant, which lets the person edit the document. Use 'commenter' for read-and-react, 'reader' for view-only. |
| `sendNotificationEmail` | `z.boolean` | optional | Whether Drive should email the grantee that the file was shared. **Defaults to false.** ACE never silently emails an external party as a side effect of a permission change — outbound email goes through bin/ace-email, which is hook-gated. Pass true ONLY when a human has explicitly approved a Drive-sent notification. |

### `drive_list_permissions`

List who can access a Drive file — every permission (`permissions.list`, all pages, Shared Drives included). Read-only. Returns `{file_id, requested_file_id, shortcut_resolved, anyone_with_link, total, permissions: [{id, type, role, email, domain, display_name, inherited, inherited_from}]}`. `anyone_with_link: true` means the file is exposed to anyone holding the URL. `inherited` permissions come from a parent folder or the Shared Drive's membership. Use it to answer "who can see this?", to check that a document is NOT exposed before it is referenced from something partner-facing, and to find the `id` that `drive_revoke_access` takes. A Drive shortcut id is resolved to its target (a shortcut's own permissions are not what anyone means by "who can see this doc").

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `fileId` | `z.string` | **required** | The Drive file ID. A shortcut id is resolved to its target. |

### `drive_revoke_access`

Withdraw a Drive grant — the inverse of `drive_set_anyone_with_link` / `drive_share_with_person` (`permissions.delete`). Select the grant by `permissionId` (from `drive_list_permissions`), or by `type`: `anyone` removes the anyone-with-link grant, `user`/`group` + `email` removes that person's or group's access, `domain` + `domain` removes a domain grant. Returns `{file_id, removed, remaining, anyone_with_link}` after READING BACK the permissions — a grant still present after the delete is an error (`revoke_not_confirmed`), not a success. Rails (ace#1112 shape): the file must be on ACE's own Shared Drive; owner / organizer / fileOrganizer, ACE's own access, and inherited permissions (revoke those on the folder named in the refusal) are refused; a selector that matches no grant is a typed refusal (`no_matching_permission`) listing what IS present — nothing is changed. A shortcut id is refused (`shortcut_not_revocable`): pass the target's id, which `drive_list_permissions` returns as `file_id`. Revoking removes access immediately and does not notify anyone.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `fileId` | `z.string` | **required** | The Drive file ID (not a shortcut). Must be on ACE's Shared Drive. |
| `permissionId` | `z.string` | optional | The permission id to remove, from drive_list_permissions. Pass this OR `type`. |
| `type` | `z.enum` | optional | Select the grant by kind instead of id. 'anyone' = the anyone-with-link grant; 'user'/'group' need `email`; 'domain' needs `domain`. |
| `email` | `z.string` | optional | The grantee's email, for type 'user' or 'group'. Matched case-insensitively. |
| `domain` | `z.string` | optional | The domain, for type 'domain'. |

### `drive_create_folder`

Create a new folder in Google Drive, inside the given parent folder. By default, find-or-create: if a same-named folder already exists under the parent, that folder is returned instead of creating a duplicate (closes the duplicate-`verdicts/` class of bug from parallel skill writes). Pass findOrCreate:false to force a new sibling. The parent MUST be a folder on a Shared Drive — when the parent is in My Drive (or unset), the new folder lands in the SA's My Drive root and every subsequent file write into it fails with a "user storage quota exceeded" error. ACE uses this to set up the per-opportunity folder structure (ACE/<opp-name>/).

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `name` | `z.string` | **required** | Name for the new folder |
| `parentFolderId` | `z.string` | **required** | Required. Parent folder ID — MUST be a folder on a Shared Drive (the MCP verifies this before writing). |
| `findOrCreate` | `z.boolean` | optional | When true (default), reuse an existing same-named folder under the parent if one exists; otherwise always create. Default: true. Set to false only when you specifically want a separate sibling. |

### `drive_create_shortcut`

Create a Google Drive shortcut (mimeType application/vnd.google-apps.shortcut) under `parentFolderId` pointing at `targetId`. The orchestrator uses this to refresh `<opp>/current/` shortcuts after each phase completes — e.g. `<opp>/current/connect-opp-summary.md → runs/<latest>/4-connect/connect-opp-setup.md`. With findOrReplace=true, any prior file/shortcut with the same `name` under the parent is deleted before the new shortcut is created (semantics: "swap the pointer atomically"). Default findOrReplace=false because Drive permits multiple same-named entries; only set it to true when you intend the shortcut to be a single canonical pointer. The parent MUST live on a Shared Drive — same Service Account quota constraint as drive_create_file / drive_create_folder.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `name` | `z.string` | **required** | Display name for the shortcut (include the extension to mirror the target — e.g., "connect-opp-summary.md"). |
| `parentFolderId` | `z.string` | **required** | Required. Parent folder ID — MUST be a folder on a Shared Drive (the MCP verifies this before writing). |
| `targetId` | `z.string` | **required** | The file or folder ID the shortcut should point at. |
| `findOrReplace` | `z.boolean` | optional | When true, delete any prior same-name file/shortcut under `parentFolderId` before creating. Default: false. Use true to make `current/` pointers idempotent. |

### `drive_move_file`

Move an existing file into a different folder in Google Drive

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `fileId` | `z.string` | **required** | The file ID to move |
| `newParentFolderId` | `z.string` | **required** | The destination folder ID |

### `drive_rename_file`

Rename an existing file or folder in Google Drive. Only the display name changes — file ID, parents, content, and web link stay the same. Useful for in-place file renames (e.g. state.yaml → run_state.yaml during the 0.11.4 migration).

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `fileId` | `z.string` | **required** | The file or folder ID to rename |
| `newName` | `z.string` | **required** | The new file/folder name |

### `drive_trash_file`

Move a file or folder to the Google Drive bin. Recoverable for 30 days via the Drive UI; after that, Drive permanently deletes it. Use this for cleanup paths where you want the operation reversible — e.g. removing the stub `state.yaml` files left after the 0.11.4 → run_state.yaml migration. Sets `trashed: true` via files.update; does NOT call files.delete (which is irreversible).

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `fileId` | `z.string` | **required** | The file or folder ID to trash |

### `drive_transfer_ownership`

Transfer ownership of a file or folder to another Google account

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `fileId` | `z.string` | **required** | The file or folder ID |
| `email` | `z.string` | **required** | Email address of the new owner |

### `drive_diagnose`

Test Drive API access - checks scopes, lists recent files the SA can see, and tests a specific file ID

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `testFileId` | `z.string` | optional | Optional file ID to test direct access |

### `docs_get`

Read the full structured JSON of a Google Doc — paragraphs, tables, smart chips, inline objects, and all element indices. Use this to inspect document structure before making edits via docs_batch_update; to read the words, or one tab, use `docs_get_text`. A Drive shortcut id is resolved to its target first (the Sheets/Docs/Slides/Forms APIs do not follow shortcuts); the result echoes `requested_file_id` and `shortcut_resolved`. Edit with the returned `documentId` (the target), not the shortcut id — `docs_batch_update` does not resolve shortcuts.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `documentId` | `z.string` | **required** | The Google Doc ID from the URL (a shortcut id is resolved to its target) |
| `tabId` | `z.string` | optional | Specific tab ID (omit for first tab) |

### `docs_get_text`

Read the words of a Google Doc as plain text: one tab (nested tabs too) or all of them, each under its heading. Lists the Doc's `tabs` (id, title, level, length); with very many tabs only the first, and `tabs_note` says so. Tables, smart chips, footnotes, headers and footers are included; suggested edits are marked. The whole answer is at most 40,000 characters: when `has_more` is true, call again with `offset` = `next_offset`, or pass `writeToPath` for the whole text in a local file. For element positions before an edit use `docs_get`; for a YAML or JSON file kept as a Doc use `drive_read_file`. A Drive shortcut id is resolved to its target first (the Sheets/Docs/Slides/Forms APIs do not follow shortcuts); the result echoes `requested_file_id` and `shortcut_resolved`.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `documentId` | `z.string` | **required** | The Google Doc ID from the URL (a shortcut id is resolved to its target) |
| `tab` | `z.string` | optional | Tab id (`t.abc`, from `?tab=t.abc` in the link) or the tab's exact title. Omit for all tabs. |
| `offset` | `z.number` | optional | Character to start at (default 0): `next_offset` of the part before. |
| `limit` | `z.number` | optional | Most characters of text to return (default and maximum 40,000; fewer come when the whole answer would pass 40,000). |
| `writeToPath` | `z.string` | optional | Absolute local path: write the whole text there and return no text, whatever its size. Not with offset/limit. |

### `docs_batch_update`

Execute raw Google Docs API batchUpdate requests. Supports all 40 request types: insertText, replaceAllText, deleteContentRange, insertTable, updateTextStyle, etc. See https://developers.google.com/docs/api/reference/rest/v1/documents/request for the full request schema. Refuses a doc that somebody other than ACE changed last: a direct edit would silently undo their words.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `documentId` | `z.string` | **required** | The Google Doc ID |
| `requests` | `z.array` | **required** | Array of Docs API request objects, e.g. [{"insertText": {"location": {"index": 1}, "text": "Hello"}}] |
| `editOverOthers` | `z.boolean` | optional | Set true only when a person asked for this edit to this doc. Without it, a doc last changed by somebody other than ACE is left alone. |

### `docs_insert_email_blocks`

Turn `@@EMAIL_<key>@@` anchor paragraphs in a Google Doc into email draft blocks — the To / Cc / Bcc / Subject / Body table Docs renders with a Gmail icon in the margin; clicking the icon opens a pre-filled Gmail draft. Write the doc first (e.g. drive_create_doc_from_markdown) with each anchor alone on a Normal-text line (blank line either side, never on a heading line), then call this ONCE with every block. It validates all anchors before writing anything, inserts last-to-first so no index arithmetic is yours, and deletes the consumed tokens. Call it LAST: re-publishing markdown over the doc afterwards wipes the blocks. Procedure: skills/gdoc-email-drafts. Ported from chrome-sales docs_insert_email_block; runs as ACE's own service account, so no sharing step.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `documentId` | `z.string` | **required** | The Google Doc ID |
| `blocks` | `z.array` | **required** | One entry per email block to insert |

### `render_decisions_log`

Render a run's decisions.yaml into its decisions.gdoc at one stable URL — read + render + clear + batchUpdate done entirely server-side. Pass the run-folder file ID; the atom reads decisions.yaml from it, renders the prose log via lib/decisions-renderer, and find-or-updates decisions.gdoc in the same folder (idempotent). Use this instead of hand-relaying renderDecisionsLog output through docs_batch_update.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `runFolderFileId` | `z.string` | **required** | Drive file ID of the run folder (ACE/<opp>/runs/<run-id>/) containing decisions.yaml |

### `docs_copy_template`

Copy a Google Doc template and optionally replace placeholder text. Smart chips (person chips, dates, building blocks) survive the copy. Use placeholders like {{NAME}} in the template, then pass replacements to fill them in. Useful for ACE training materials, PDD templates, and onboarding email templates.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `templateDocId` | `z.string` | **required** | The template Google Doc ID to copy |
| `title` | `z.string` | **required** | Title for the new document |
| `replacements` | `z.record` | optional | Key-value map of placeholder text to replace, e.g. {"{{OPP_NAME}}": "Vaccine Hesitancy Pilot", "{{LLO_NAME}}": "TestLand Health Partners"} |
| `parentFolderId` | `z.string` | optional | Destination folder ID (omit to create in same location as template) |

### `docs_finalize_bullets`

Finalize an ACE-template-rendered Google Doc by applying real Google Docs bullet styling to paragraphs enclosed in `<<<BULLETS_<NAME>_START>>>` / `<<<BULLETS_<NAME>_END>>>` anchor pairs, then deleting the two anchor paragraphs. Call AFTER `docs_copy_template` when the template wraps variable-length bulleted regions in anchor pairs (so the skill's cell-level token replacement can emit `\n`-separated bullet items without per-bullet token slots). Idempotent — re-runs are no-ops once all anchors have been processed. Returns the count of anchor pairs processed.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `documentId` | `z.string` | **required** | The Google Doc ID |

### `docs_finalize_bold`

Finalize a template-rendered Google Doc by converting literal `**markdown bold**` into real Google Docs bold and deleting the `**` markers. Call AFTER `docs_copy_template` (and after `docs_finalize_bullets`, which changes paragraph indices). `replaceAllText` is plain-text substitution and carries no character formatting, so a skill that emits markdown bold in its prose tokens otherwise ships literal asterisks to the reader — this atom is what makes emitting them safe. Walks table cells recursively, sets ONLY the bold field so template fonts/colours/sizes survive, and never pairs markers across a paragraph boundary. Idempotent — a re-run finds no markers and reports 0. Returns the count of spans bolded.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `documentId` | `z.string` | **required** | The Google Doc ID |

### `slides_get`

Read the full structured JSON of a Google Slides presentation — slides, page elements (text boxes, images, shapes), speakerNotes, masters, layouts, and all element object IDs. Use this to inspect deck structure before making edits via slides_batch_update; to read the words use `slides_get_text` (this answer is millions of characters on a large deck). A Drive shortcut id is resolved to its target first (the Sheets/Docs/Slides/Forms APIs do not follow shortcuts); the result echoes `requested_file_id` and `shortcut_resolved`. Edit with the returned `presentationId` (the target) — `slides_batch_update` does not resolve shortcuts.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `presentationId` | `z.string` | **required** | The Google Slides presentation ID from the URL (a shortcut id is resolved to its target) |

### `slides_get_text`

Read the words of a Google Slides deck: for each slide its number, title, text (groups, tables and nested shapes included) and speaker notes. Works on decks too large to export. The whole answer is at most 40,000 characters, enough for most decks: when `has_more` is true, call again with `offset` = `next_offset`, or pass `writeToPath` for the whole text in a local file. Words drawn inside a picture are not readable; such a slide says how many pictures it has. Also not included: text that stands on the layout or master instead of the slide, alt text, and videos. For object ids before an edit use `slides_get`. A .pptx file is not a Google Slides deck: use `drive_download_binary`. A Drive shortcut id is resolved to its target first (the Sheets/Docs/Slides/Forms APIs do not follow shortcuts); the result echoes `requested_file_id` and `shortcut_resolved`.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `presentationId` | `z.string` | **required** | The Google Slides presentation ID from the URL (a shortcut id is resolved to its target) |
| `offset` | `z.number` | optional | Character to start at (default 0): `next_offset` of the part before. |
| `limit` | `z.number` | optional | Most characters of text to return (default and maximum 40,000; fewer come when the whole answer would pass 40,000). |
| `writeToPath` | `z.string` | optional | Absolute local path: write the whole text there and return no text, whatever its size. Not with offset/limit. |

### `slides_batch_update`

Execute raw Google Slides API batchUpdate requests. Supports all request types: createSlide, insertText, createImage, updatePageElementTransform, updateSpeakerNotesProperties, etc. See https://developers.google.com/slides/api/reference/rest/v1/presentations/request for the full schema. For ACE training decks, the typical sequence is: createSlide (with layout) → createShape/createImage → insertText → optionally updateTextStyle.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `presentationId` | `z.string` | **required** | The Google Slides presentation ID |
| `requests` | `z.array` | **required** | Array of Slides API request objects, e.g. [{"createSlide": {"objectId": "slide1", "slideLayoutReference": {"predefinedLayout": "TITLE_AND_BODY"}}}] |

### `slides_copy_template`

Copy a Google Slides template deck into a Shared-Drive folder. Mirrors `docs_copy_template`. ACE training-deck workflow: the template contains stencil slides with placeholder text like {{TITLE}} / {{BODY}} that subsequent slides_batch_update calls fill in. Returns the new presentationId and webViewLink. Optional `replacements` runs a single deck-wide replaceAllText pass for any quick global substitutions; per-slide-scoped replacements happen via slides_batch_update.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `templatePresentationId` | `z.string` | **required** | The template Google Slides presentation ID to copy |
| `title` | `z.string` | **required** | Title for the new presentation |
| `parentFolderId` | `z.string` | **required** | Destination Shared-Drive folder ID. REQUIRED — Service Accounts cannot write to My Drive. |
| `replacements` | `z.record` | optional | Optional deck-wide replaceAllText map, e.g. {"{{OPP_NAME}}": "Turmeric Survey"}. For per-slide-scoped replacements use slides_batch_update with pageObjectIds. |

### `resolve_opp_path`

Resolve an ACE opportunity's Drive folder paths in one call. Given an opp slug (and an optional ACE root folder ID — defaults to $ACE_DRIVE_ROOT_FOLDER_ID), returns `{slug, ace_root_id, opp_root_id, inputs_id, runs_id}`. Replaces the 3-call drive_list_folder dance at run-init: list ACE root → find opp by name → list opp root → find inputs/ + runs/. `runs_id` is null on first-run opps where the runs/ subfolder doesn't exist yet (callers create it). Errors loudly on missing opp or ambiguous slug (multiple folders with the same name).

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `slug` | `z.string` | **required** | The opportunity slug (folder name under ACE root). |
| `aceRootFolderId` | `z.string` | optional | Override $ACE_DRIVE_ROOT_FOLDER_ID for tests / multi-tenant. |

### `resolve_current_run_id`

Return the most-recent run-id for opp `<slug>` plus its run-folder ID. Lists `<opp>/runs/` and picks the lexicographically-largest folder name (run-ids are `YYYYMMDD-HHMM`, so lex order matches chronological order). Returns `{slug, run_id, run_folder_id}` — both `run_id` and `run_folder_id` are `null` when the opp has no runs yet. Replaces the dead `opp.yaml.last_run_id` read pattern (the orchestrator stopped writing that field; see `lib/artifact-manifest.ts`). Used by Phase 7 synthetic skills when invoked standalone via `/ace:step` to discover which run folder to operate on; inside `/ace:run`, the phase agent already knows the current run-id and shouldn't need this call.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `slug` | `z.string` | **required** | The opportunity slug (folder name under ACE root). |
| `aceRootFolderId` | `z.string` | optional | Override $ACE_DRIVE_ROOT_FOLDER_ID for tests / multi-tenant. |

### `generate_inputs_manifest`

Generate a structured inputs manifest for an ACE opportunity's `inputs/` Drive folder. Lists every file in the folder, resolves shortcut targetIds (so a shortcut to a PDD doc surfaces the real target), and assigns each file a kebab-cased `input_key` (e.g. "sample-pdd.docx" → "sample-pdd") that downstream skills can key off. Returns `{folder_id, generated_at, files: [{file_id, name, mime_type, input_key, resolved_target_id?, resolved_target_mime_type?, modified_time?, web_view_link?}, ...]}`. Replaces the hand-assembled inputs-manifest.yaml step that ran at every /ace:run start. Snapshot semantics: returns the folder state at the moment of the call — same freshness as the prior manual process. Pass `manifestFileId` (the run's frozen inputs-manifest.yaml) to also get `since_capture.changed`: the files added or edited since the run captured its inputs, a shortcut's target included.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `folderId` | `z.string` | **required** | The Google Drive folder ID of the opp's inputs/ folder. |
| `manifestFileId` | `z.string` | optional | The run's inputs-manifest.yaml file ID: also report what was added or edited since it was captured. |

### `get_google_form_definition`

Read a Google Forms form definition via the Forms API (forms.googleapis.com/v1/forms/{formId}). Returns `{form_id, title, description?, items: [{item_id, title, description?, kind, required, options?}, ...]}` where `kind` is one of `radio | checkbox | dropdown | choice | short_answer | paragraph | scale | date | time | file_upload | grid | unknown`. Replaces the workaround of reading the linked Responses sheet — that approach is lossy (no option text, no required flag, no question kind) and only works after the form has at least one response. Use whenever a file in inputs/ has MIME `application/vnd.google-apps.form` — `drive_read_file` does NOT support Forms. A Drive shortcut id is resolved to its target first (the Sheets/Docs/Slides/Forms APIs do not follow shortcuts); the result echoes `requested_file_id` and `shortcut_resolved`.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `formId` | `z.string` | **required** | The Google Forms form ID (from the form URL or generate_inputs_manifest output). A shortcut id is resolved to its target. |

### `forms_create_from_spec`

Create a Google Form from a spec, in a folder on a Shared Drive. Creates the file with the Drive API (`files.create`, mimeType `application/vnd.google-apps.form`) after the Shared-Drive parent guard, then fills title, description and items with one `forms.batchUpdate`. `forms.forms.create` is NOT used: it lands in the service account's My Drive, which has no storage quota. Every item is validated before any write, so a bad spec creates nothing. Refuses when a same-named form already exists in the folder (names its id) rather than making a duplicate. The form comes back UNPUBLISHED (`published: false`): nobody can open it until `forms_set_publish_settings`. Returns `{form_id, name, edit_url, responder_uri, published, items: [{index, title, kind, item_id, question_id}]}` — keep `question_id` to map responses back. See playbook/integrations/google-forms.md.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `parentFolderId` | `z.string` | **required** | Required. A folder on a Shared Drive (checked before writing). |
| `name` | `z.string` | optional | Drive file name. Defaults to `title`. |
| `title` | `z.string` | **required** | The title respondents see. |
| `description` | `z.string` | optional | The description respondents see under the title (e.g. a demonstration banner). |
| `items` | `z.array` | **required** | Items in display order. |

### `forms_set_publish_settings`

Publish, close or unpublish a Google Form (`forms.setPublishSettings`, publishState), and optionally set who may respond. Live-verified 2026-10-18: publishing ALONE does not let anyone respond — an anonymous browser gets 401 on the responder link until the form has the Drive permission `{type: anyone, role: reader, view: published}`. Pass `anyoneWithLinkCanRespond: true` to add it (idempotent), `false` to remove it, or omit it to leave responder access unchanged. `isAcceptingResponses: true` with `isPublished: false` is refused (the API rejects it). To CLOSE a form, pass `isPublished: true, isAcceptingResponses: false`. Returns `{form_id, is_published, is_accepting_responses, anyone_with_link_can_respond, responder_uri}`, read back after the write. Making a form public is an outward-facing act: a caller must have the operator's decision that this form is public.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `formId` | `z.string` | **required** | The form id. |
| `isPublished` | `z.boolean` | **required** | Whether the form is published. |
| `isAcceptingResponses` | `z.boolean` | **required** | Whether it accepts responses. Must be false when isPublished is false. |
| `anyoneWithLinkCanRespond` | `z.boolean` | optional | true = anyone with the link may respond (adds the published-view permission); false = remove it; omit = unchanged. |

### `forms_list_responses`

List a Google Form's responses (`forms.responses.list`, every page). Returns `{form_id, questions: {question_id: title}, responses: [{response_id, create_time, last_submitted_time, respondent_email, answers: {question_id: string[]}}]}`. Text and choice answers are their values; file uploads are Drive file ids. `since` (RFC3339) keeps responses submitted at or after it. Read-only. A Drive shortcut id is resolved to its target first (the Sheets/Docs/Slides/Forms APIs do not follow shortcuts); the result echoes `requested_file_id` and `shortcut_resolved`.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `formId` | `z.string` | **required** | The form id. |
| `since` | `z.string` | optional | RFC3339 timestamp; only responses at or after it. |

### `validate_run_state`

Validate a run_state.yaml file's shape against the Phase Write-Back Contract. Reads the YAML from Drive (one call, with the same transient-error retry handleReadFile uses), parses it, and returns `{valid, errors, warnings}` where each issue carries `{path, message, severity, expected?, actual?}`. Use to confirm a phase actually wrote its block correctly — particularly after an `Agent(<phase>)` dispatch returns. Empty/null YAML (legal at run-init before any phase writes) returns `valid: true`. Also scans the RAW TEXT for scalars whose meaning depends on which YAML dialect reads the file — an unquoted `yes`/`no`/`on`/`off`/`y`/`n` is a string to the plugin's YAML 1.2 readers and a BOOLEAN to PyYAML on ace-web's Python side (ace#2296) — and reports each as a `warning` naming the path. Warnings never gate a boundary; `true`/`false` and ISO timestamps are deliberately not flagged. Implementation: `lib/run-state-validator.ts::validateRunState` + `lib/yaml-ambiguous-scalars.ts`.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `fileId` | `z.string` | **required** | The Google Drive fileId of run_state.yaml. |

### `classify_phase_writeback`

Single-line answer to 'did `<phaseName>` write its run_state.yaml block correctly?' Reads run_state.yaml from Drive, parses it, and returns `{status: 'ok' | 'missing' | 'in_progress' | 'error' | 'malformed', phase: <name>, operator_stop?}`. The orchestrator's silent-dispatch retry should treat 'missing', 'in_progress', and 'malformed' as retry triggers (agent claimed success but didn't write properly); 'error' is a real phase failure that halts. Cheaper than `validate_run_state` for the common case of 'I just need to know if this phase shipped' — returns one classification, not a full issue list. **When run_state.yaml carries an `operator_stop_after_phase` block, the result ALSO returns `operator_stop: {phase, status, fires_now, note}`** — `fires_now` is true iff the stop is `pending` AND names the phase checked here; while it is true do NOT dispatch the next phase on ANY fence branch, repair branches included (ace#3330). Absent block → no key. Implementation: `lib/run-state-validator.ts::classifyPhaseWriteBack` + `lib/operator-stop.ts::operatorStopFor`.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `fileId` | `z.string` | **required** | The Google Drive fileId of run_state.yaml. |
| `phaseName` | `z.string` | **required** | The phase whose write-back block to classify (e.g. "idea-to-design", "commcare-setup"). |

### `verify_phase_products`

Boundary-fence check that a phase's `phases.<phase>.products` block matches the typed-handoff contract the ace-web summary page reads (`lib/phase-products-schema.ts`). Reads run_state.yaml from Drive, parses it, and returns `{phase, status, ok, mode, issues, operator_stop?}`. `mode` is `complete` when the phase is `done`/`complete` (validates shape AND that every required handoff key is present — e.g. `connect.opportunity.url`, `qa-and-training`'s `training.docs.onboarding_email`), `fragment` when the phase is still in-flight (shape-only, so incremental writes pass), or `skipped` when the phase has no products contract. `ok:false` on a `done` phase means a handoff the summary renders is missing or malformed — the orchestrator should treat it like a `verify_phase_artifacts` miss (heal the producing skill / re-dispatch) before advancing. This is the run_state-level companion to `verify_phase_artifacts` (which checks Drive files); run BOTH in the phase boundary fence. **When run_state.yaml carries an `operator_stop_after_phase` block, the result ALSO returns `operator_stop: {phase, status, fires_now, note}`** — `fires_now` is true iff the stop is `pending` AND names the phase checked here; while it is true do NOT dispatch the next phase on ANY fence branch, repair branches included (ace#3330). Absent block → no key. Implementation: `lib/phase-products-schema.ts::classifyPhaseProducts` + `lib/operator-stop.ts::operatorStopFor`.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `fileId` | `z.string` | **required** | The Google Drive fileId of run_state.yaml. |
| `phase` | `z.string` | **required** | The phase whose products block to verify (e.g. "connect-setup", "qa-and-training"). |

### `verify_run_claims`

Boundary-fence REPORT (never a gate) on the run's frozen claim set — the statements about what THIS run's OUTPUT must look like, authored because a named counterpart decided something between runs. Reads `claims.yaml` from Drive and returns `{phase, ok, issues, due[], missing_says[], met, unmet, not_reached, indeterminate, all_met, summary}`. `due[]` is the claims whose `checkable_at` is this phase and which have no verdict yet — evaluate each against the artifacts the phase just produced, then write verdicts back with `update_yaml_file` (this atom NEVER writes; `claims` is an ARRAY, so resend the whole list via localFilePath — every merge mode replaces an array wholesale). UNMET NEVER HALTS THE RUN: what a counterpart is owed is a diff, and a halt produces no diff. Verdicts are `MET` | `UNMET` | `NOT REACHED` | `INDETERMINATE`, with `evidence_kind` (`probed` | `judged`) as an ORTHOGONAL qualifier — a claim declaring `check.kind: probe` may never be recorded `judged`; if the probe could not run that is `NOT REACHED` with the reason, and `INDETERMINATE` must name `would_settle_it`. EVERY verdict carries TWO sentences for TWO audiences: `evidence` is the internal AUDIT record (file ids, atom calls, read-path caveats) and `says` is the counterpart-facing sentence in their terms with no internal identifiers — the run's public ace-web page and the reply render `says` and NEVER `evidence`, so a verdict without one renders to the person who asked as a bare pass with nothing behind it. `missing_says[]` names claims already answered without one; it never gates (ace#2420). An ABSENT claims file is `ok` with nothing due (most opps have none); an UNREADABLE one is `ok:false` and reported, never thrown. This is the claim-level companion to `verify_phase_artifacts` (Drive files) and `verify_phase_products` (typed handoff): those answer whether ACE's own bookkeeping is complete, this answers whether the change a human asked for actually happened. Design: `docs/superpowers/specs/2026-09-15-pre-run-claims-post-run-validation-design.md`. Implementation: `lib/run-claims.ts::classifyRunClaims`.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `fileId` | `z.string` | **required** | The Google Drive fileId of the run's claims.yaml. |
| `phase` | `z.string` | **required** | The phase whose due claims to report (e.g. "commcare-setup"). Takes the run_state phase name, like classify_phase_writeback — NOT the manifest key. |

### `verify_caption_backing`

Boundary fence: does a PUBLISHED artifact only assert over screenshots someone actually looked at? Reads the published document (Doc or text) AND the capture manifest from Drive, extracts every Drive fileId the document cites, and returns `{ok, cited_total, cited_distinct, backed, findings, manifest_frames, manifest_readability?}`. A finding is `no-shows` (the frame is cited but no one recorded what it shows), `duplicate-cited` (an alias frame presented as its own moment), or `unknown-id` (an id the manifest does not contain). READ `manifest_frames` BEFORE `findings`: zero there means the MANIFEST is unreadable rather than the citations being wrong, and `manifest_readability` names the container the capture producer wrote to. That is an `app-screenshot-capture` defect, and it fails this fence on its own — even for a document citing no frames at all. On spark-facilitator/20260907-1120 the manifest held 60 uploaded frames under a top-level `screenshots:` key, the shared reader saw zero, and every caption guard reported clean over nothing (ace#2236). WHY THIS EXISTS AND WHAT IT CATCHES THAT NOTHING ELSE DOES: every other screenshot check answers "which file is this?" — alias detection, duplicate citation, fileId resolution. None answers "what is IN the picture?", and that is the only question a caption can get wrong. On turmeric-market-study/20260828-1108 an FLW guide and a 50-slide deck passed schema validation, 100% fileId resolution, zero duplicate citations, visual coverage 1.00 and 49 anonymously-verified inline images, and BOTH captioned a frame as the certification result that is actually the lesson menu with a "1 form sent to server!" toast — no score on it, and no frame of the score existed at all. It takes the PUBLISHED document rather than a caller-supplied list of citations precisely so there is nothing to curate: whatever a reader can see is what gets checked. A TRAINING-DECK SPEC is the one artifact that also carries an INVENTORY — `manifest.opp`, the alias -> URL resolution map, holding every frame the deck COULD place — and an inventory is not a citation: on a document that parses as a deck spec the citations are the SLIDES' image refs resolved through that map (plus any Drive link elsewhere in the spec), so keep the full pool in the map. Reading the map as citations made the gate unpassable by construction on a correctly-authored spec: spark-facilitator/20260907-1120 reported 91 cited and 66 no-shows over a deck that places 10 images (ace#2238). Pass `poolFileIds` for shared `_common/connect-screenshots` frames and committed deck artwork, which are not the run's work product and legitimately have no `shows`. A document citing NO frames is `ok` — text-only asserts nothing over a screen, and failing it would push producers toward decorative citations. Populate `shows:` in `app-screenshot-capture` § Step 5.6; a CONSUMER that opens a `no-shows` frame itself records the line in the run's shows addendum and passes it as `showsAddendumFileIds`, never by overwriting the producer's manifest (ace#2902).

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `publishedFileId` | `z.string` | **required** | Drive fileId of the PUBLISHED artifact (the rendered Doc, or the deck spec YAML). Not the source markdown — the point is to check what shipped. |
| `manifestFileId` | `z.string` | **required** | Drive fileId of app-screenshot-capture_manifest.yaml for the run. |
| `poolFileIds` | `z.array` | optional | fileIds legitimately outside the per-opp manifest (shared common-pool frames, committed deck-template artwork). These are counted as backed. |
| `showsAddendumFileIds` | `z.array` | optional | Drive fileIds of shows addenda (e.g. 6-qa-and-training/app-screenshot-capture_shows-addendum.yaml): `shows:` lines a CONSUMER recorded after opening frames the capture producer did not describe (ace#2902). Shape: `shows: [{step?, file_id?, shows}]` or `shows: {<step-or-file_id>: <text>}`. Each entry fills a MISSING manifest `shows:`, matched by file_id or step. The manifest wins, an alias stays duplicate-cited, and an entry matching no manifest frame is returned in `addendum_unmatched`. |

### `verify_phase_artifacts`

Verify every artifact the manifest declares required for `phase` is present in the run folder's per-phase subfolder. Returns `{phase, ok, missing, present_count, expected_count, optional_present_count, summary}` where each `missing` entry carries `{path, producedBy, description}` — `producedBy` tells the orchestrator which skill to re-dispatch to heal. Narrate from `summary` (a ready-made one-liner like "all 4 required artifacts found (+3 optional)"); do NOT pair `present_count`/`expected_count` into a fraction — present counts every file in the folder, expected counts only the required set, so the ratio routinely exceeds 1. Pair with `classify_phase_writeback` in the boundary fence's parallel block: writeback checks `run_state.yaml`, this checks Drive contents. Walks the phase subfolder two levels deep so `recipes/`, `screenshots/`, etc. children are seen. **Side effect (deliberate): it also refreshes `<run-folder>/README.md`** from the run's own `run_state.yaml` phase statuses and reports `readme_refreshed` — the README index is derived state, and making its refresh a remembered extra call is what left a finished 8-phase run with 96 rows of `pending`. Best-effort: a failed refresh sets `readme_refreshed:false` + `readme_note` and never changes `ok`. **Build phases (`commcare`, `connect`) also return `decisions: {ok, decision_phase, producers[], failures[], warnings[], summary, unreadable?}`** — the check that every build producer that ran (its summary is in Drive: pdd-to-learn-app, pdd-to-deliver-app, connect-opp-setup) wrote at least one live `decisions.yaml` row under its own `skill` tag (dimagi-internal/ace#2384), plus a warning for live partner rows with no `plain` (schema v6 — the decisions log is the review artifact; the build memo is retired). `decisions.ok:false` FAILS the boundary independently of `ok`, and it is deliberately not a `missing[]` entry: heal it by appending the producer's rows, never by re-dispatching the producer (that would rebuild the app). Absent on every other phase. **The design phase (`design`) also returns `platform_behaviour: {ok, rows, failures[], warnings[], summary, unreadable?}`** — every live `decisions.yaml` row tagged `kind: platform-behaviour` must carry `resolved_by: source|api` + a `resolution_citation` (source = pinned `<owner>/<repo>@<sha>:<path>:<line>`) before Phase 3 builds on it; `resolved_by: device` passes only as an open ask (`review_ask`) and warns (ace#3036: kaduna parked "does Connect count every Learn module?" for a device walk that came three phases later). `platform_behaviour.ok:false` FAILS the boundary; heal by answering from Connect/HQ source or a read-only API probe and appending a superseding row, never by re-running idea-to-pdd. Implementation: `lib/phase-closeout.ts::verifyPhaseArtifacts` + `lib/build-phase-decisions.ts::verifyBuildPhaseDecisions` + `lib/platform-behaviour-decisions.ts::verifyPlatformBehaviourDecisions` + `lib/run-readme.ts::phaseStatusFromRunState`. Manifest: `lib/artifact-manifest.ts`.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `runFolderId` | `z.string` | **required** | The Google Drive folder ID of the run (e.g. <opp>/runs/<run-id>/). |
| `phase` | `z.enum` | **required** | The phase whose declared required artifacts to verify (e.g. "design", "commcare", "synthetic-data-and-workflows"). |
| `mode` | `z.string` | optional | Optional override of the phase run MODE. Normally omit it: the atom reads `phases.<phase>.mode` out of the run folder's run_state.yaml itself, so a supported mode relaxes the fence without the caller having to remember. Recognized values live in `lib/artifact-manifest.ts::PHASE_MODES` (today: `app-QA-only`, `simulated`); an unrecognized string is ignored and the full required set applies, so a typo cannot skip the fence. |

### `render_run_readme`

Render the run-folder README index and, when `runFolderFileId` is supplied, WRITE it to `<run-folder>/README.md` server-side (find-or-update). Pass `runFolderFileId` — that is the intended call at RUN-INIT (orchestrator step 7b): one call renders and persists the index, and nothing has to be relayed back through `drive_create_file`. Returns `{markdown, written, fileId?}`; omitting `runFolderFileId` renders only (`written: false`) and is kept for callers that genuinely want the markdown without persisting it. Optional per-phase status overrides (keys: idea-to-design | scenarios-and-acceptance | commcare-setup | connect-setup | ocs-setup | qa-and-training | synthetic-data-and-workflows | solicitation-management | execution-management | closeout; values: pending | in-progress | done | partial | blocked | error | skipped); unspecified phases default to `pending`. You do NOT need to call this at phase boundaries: `verify_phase_artifacts` refreshes the README itself from `run_state.yaml` on every fence call. Implementation: `lib/run-readme.ts::generateRunReadme`.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `runId` | `z.string` | **required** | The run-id folder name, e.g. "20260526-1334". |
| `phaseStatus` | `z.record` | optional | Optional per-phase status overrides; unspecified phases default to "pending". |
| `runFolderFileId` | `z.string` | optional | Drive folder ID of the run (ACE/<opp>/runs/<run-id>/). When supplied, the rendered index is WRITTEN to README.md in that folder (find-or-update) and `written: true` is returned. Supply it at run-init; omit it only when you want the markdown without persisting it. |

## ace-connect

Source: `mcp/connect-server.ts` — 81 atoms

### `connect_list_programs`

List the programs on an organization. `connect-program-setup` Step 2 calls this with NO `name` filter and scans the whole org (ace#1252), which in a mature org is far more prose than any consumer reads: measured on `ai-demo-space` 2026-09-01, 42 rows serialize to 57,425 chars and 43,239 of them (75.3%) are per-row `description` — enough to overflow the harness tool-result cap and return NO usable data at all (ace#1799). So an UNHYDRATED row's `description` is capped at `PROGRAM_LIST_DESCRIPTION_SNIPPET_CHARS` chars by default and flagged `description_truncated: true`; a `description_projection` block reports how many rows were shortened. The reuse scan matches on domain + delivery type + archetype, whose signal is in the opening sentences, and Step 3a's content reconcile reads the FULL description from `connect_get_program` — not from here. Pass `full_descriptions: true` to opt out (and expect the cap), or `write_to_path` to get every field of every row on disk instead of in context. Name-filtered rows are NEVER truncated: they come back hydrated through a per-row `connect_get_program` (ace#1089) and are the targeted-lookup path. Unfiltered rows carry null, never a typed zero, for delivery_type/budget/currency/country/start_date/end_date because the list page does not render them; hydrate via `connect_get_program`.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `organization_slug` | `z.string` | **required** | _—_ |
| `name` | `z.string` | optional | Case-insensitive SUBSTRING filter on program name — a prefix of the full name matches. Name-filtered rows are hydrated to full program shape via a per-row get, and are returned with FULL descriptions. Never use this for the Step 2 reuse scan — a name scan is structurally blind to a same-domain program under different words (ace#1252). |
| `full_descriptions` | `z.boolean` | optional | Opt out of the default description cap and return every row's full prose. Only do this when a consumer genuinely reads whole descriptions off LIST rows — on a mature org this is what overflows the tool-result cap (ace#1799). Prefer `write_to_path`. |
| `write_to_path` | `z.string` | optional | If set, write the full untruncated program list to this absolute local path and return `programs_written_to` INSTEAD of `programs` — keeps the whole payload out of the model context regardless of org size. **The file contains a JSON OBJECT, `{"programs": [...]}`, not a bare array** — parse it and read `.programs` (ace#2212). The `count` + `description_projection` block is still returned inline. Same PURPOSE as `commcare_download_ccz`'s `write_to_path` (keep the payload out of context), but not the same FORMAT — that one writes raw CCZ bytes. Missing parent directories are created. |

### `connect_get_program`

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `organization_slug` | `z.string` | **required** | _—_ |
| `program_id` | `z.string` | **required** | _—_ |
| `include_allocated_budget` | `z.boolean` | optional | Also read the program-manager home page (`/a/<org>/program/`) and return `allocated_budget`: the program card's "Allocated Budget", Connect's OWN Σ(total_budget) over the program's opportunities. Unlike `connect_list_opportunities` `summarize_by_program`, it counts setup-incomplete opportunities, so one abandoned half-built opportunity elsewhere in the org cannot make the program's headroom unknown (lib/connect-program-allocated-budget.ts). Absent = the card was not found (unknown, never zero). One extra page fetch. |

### `connect_create_program`

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `organization_slug` | `z.string` | **required** | PM-side org slug (must be a program-manager org). |
| `name` | `z.string` | **required** | _—_ |
| `description` | `z.string` | **required** | _—_ |
| `delivery_type` | `z.union` | **required** | PREFERRED: the int `id` from `connect_list_delivery_types`. That is the only delivery-type value ACE can actually read from Connect — the programme-create form renders `<option value="19">Turmeric Market Study</option>` and no slug anywhere — and it is routed to the HTML form backend, which keys on it. A string is treated as a real ProgramDeliveryType.slug and sent to the REST API, which resolves delivery_type by slug; use that shape only when you know the slug from Connect itself, NOT from slugifying a display name. A slugified label matched 18 of 19 live delivery types and left the 19th with no working value on either backend (dimagi-internal/ace#2865, jjackson/ace#835). |
| `budget` | `z.coerce.number` | **required** | _—_ |
| `currency` | `z.string` | **required** | ISO 4217 code (e.g. "USD"). |
| `country` | `z.string` | **required** | Human country name as Connect renders it (e.g. "United States of America"). |
| `start_date` | `z.string` | **required** | _—_ |
| `end_date` | `z.string` | **required** | _—_ |

### `connect_update_program`

Refresh a program's per-run content. Only `name`, `description`, `budget`, `start_date` and `end_date` are accepted — `delivery_type`, `currency` and `country` are create-time-only on a Connect program and cannot be reconciled after the fact. `description` is the one large field: a program description is the full programme design in prose, and `connect-program-setup` § Step 3a refreshes it on EVERY reuse, which is the normal path for every run after an opp's first. Measured live 2026-09-17 on program efb8af66 (`ai-demo-space`): 21,012 chars, ~5.8k output tokens to re-emit. So pass `description_path` — the server reads the bytes off disk and the prose never passes through the model — and keep `description` for short text. Pointing `description_path` at the SAME file the step already authored also makes the sent bytes identical to the archived ones BY CONSTRUCTION rather than by diligence (ace#1737, ace#2291). Same purpose and same `<param>_path` shape as this server's `new_xform_xml_path` / `file_bytes_path` / `ccz_path`.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `organization_slug` | `z.string` | **required** | _—_ |
| `program_id` | `z.string` | **required** | _—_ |
| `name` | `z.string` | optional | Short enough that inline is always fine; there is deliberately no path handle for it. |
| `description` | `z.string` | optional | New description, inline. Small edits only — prefer `description_path` for a full programme description. Provide either this OR description_path, not both. |
| `description_path` | `z.string` | optional | ABSOLUTE path to a local utf-8 file whose bytes become the new description. Read off disk verbatim — no trim, no parse — so the payload never enters the model context regardless of size. Provide either this OR description, not both; omit both to leave the description untouched. A relative, unreadable or EMPTY file is a typed refusal naming the path, and nothing is sent — never a silently blanked description on a live LLO-facing surface (ace#2291). |
| `budget` | `z.coerce.number` | optional | _—_ |
| `start_date` | `z.string` | optional | _—_ |
| `end_date` | `z.string` | optional | _—_ |

### `connect_list_delivery_types`

List the delivery types this organization's programme-create form offers, as `{id, name}` per row. **There is no `slug` field, and its absence is the fix, not a gap** (dimagi-internal/ace#2865). The only source ACE can read is the form page, which renders `<option value>` + label and nothing else; `ProgramDeliveryType.slug` lives in Connect's database and is editable independently of the display name. Rows used to carry `slug: slugify(name)` — a guess, indistinguishable from a working value for the 18 delivery types where it happened to be right, and leaving the 19th ("Turmeric Market Study", id 19) with no accepted `delivery_type` on either backend. Pass the int `id` to `connect_create_program`. When a REST reads endpoint (`GET /api/delivery-types/`) ships, read the real slug from there rather than deriving one.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `organization_slug` | `z.string` | **required** | _—_ |

### `connect_list_opportunities`

List opportunities in an organization. Walks EVERY page of Connect's paginated list view (it serves 20 rows at a time and says nothing about the rest — ace#1590) and returns a `listing` block next to `opportunities`: {complete, total_count, pages_fetched, page_size, declared_pages?, truncated_reason?}. A caller that AGGREGATES these rows — connect-program-setup Step 4a sums `total_budget` — must treat `listing.complete !== true` as UNKNOWN, never as a smaller total. `hydrate: true` fetches each row through `connect_get_opportunity` so `active` and `is_test` are REAL rather than absent — the list view returns only {id, name, description, organization_slug, program_name?, holding_organization_name?} — NO `short_description` (the page never renders it). It reads BOTH of Connect's list layouts: a program-manager org's table and a non-PM (e.g. network-manager/holding) org's table (ace#2506), so an opportunity held by an NM org is listed at the NM org URL AND at the program org URL. At a PM org `holding_organization_name` is the holder's display name and `organization_slug` is the listing org, not the holder. `program_id` is NOT a filter here and is refused loudly by the backend (ace#1022): the list endpoint has no program scope, and silently ignoring it would return the whole org while the caller believed it was scoped to one program. `name` is filtered client-side over the FULL walked listing.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `organization_slug` | `z.string` | **required** | _—_ |
| `program_id` | `z.string` | optional | REFUSED by the backend — the list endpoint has no program scope (ace#1022). Present only so the refusal explains itself; filter client-side. |
| `name` | `z.string` | optional | _—_ |
| `hydrate` | `z.boolean` | optional | Fetch each row through getOpportunity so `active`, `is_test`, `total_budget` and `program_name` are real. REQUIRED by connect-program-setup Step 4a and connect-opp-setup Step 4; unreachable before ace#1448. On a mature org the hydrated array overflows the tool-result cap (measured `ai-demo-space` 2026-09-01: 71 rows = 81,175 chars) — pair it with `summarize_by_program` or `write_to_path` (ace#1799). |
| `summarize_by_program` | `z.string` | optional | Program NAME. Implies `hydrate`. Returns `{listing, summary}` and NO `opportunities` array — the whole of connect-program-setup Step 4a's computation done server-side: Σ(`total_budget`) over the rows definitively inside that program, plus `sigma_known` with verbatim `sigma_unknown_reasons`, the matched/excluded/unreadable split, and `dashboard_read_counts`. A few hundred characters instead of ~80 KB, and the ace#1637 ok / setup_incomplete / no_cards split becomes a first-class field (with `setup_incomplete_rows` naming the permanently-unreadable subset) rather than something each agent re-derives (differently). Pass `duplicate_program_name: true` when the Step 2 program list shows the org has more than one program by this name — Step 4a's fourth UNKNOWN condition, which no opportunity read surface can observe. |
| `duplicate_program_name` | `z.boolean` | optional | `summarize_by_program` only. Set when the Step 2 `connect_list_programs` result shows two or more programs sharing this name; the scoping is by NAME, so that makes Σ UNKNOWN. |
| `program_created_this_invocation` | `z.boolean` | optional | `summarize_by_program` only — the create-path narrowing (ace#2083). Pass `true` ONLY when this invocation created the program (connect-program-setup Step 4, never the reuse path) and no opportunity has been created against it since: every row in the org then predates it, so unreadable rows (incl. `setup_incomplete`) are ruled OUT of it instead of making Σ unknown. Honoured only when the listing agrees (`matched_rows == 0`); a readable row naming the program contradicts it and Σ stays unknown with a reason. Returns `unreadable_rows_ruled_out`. |
| `write_to_path` | `z.string` | optional | If set, write the full opportunity list to this absolute local path and return `opportunities_written_to` INSTEAD of `opportunities` — keeps the whole payload out of the model context regardless of org size. **The file contains a JSON OBJECT, `{"opportunities": [...]}`, not a bare array** — parse it and read `.opportunities` (ace#2212). The `listing` completeness block (and `summary`, if requested) is still returned inline. Same PURPOSE as `commcare_download_ccz`'s `write_to_path` (keep the payload out of context), but not the same FORMAT — that one writes raw CCZ bytes. Missing parent directories are created. |

### `connect_get_opportunity`

Read one opportunity from the edit form (authoritative for name/description/currency/country/end_date/active/is_test) merged with the dashboard (learn_app/deliver_app wiring, plus `total_budget`, `start_date` and `program_name`, which no form carries — ace#1550). A field the pages do not render comes back undefined: UNDEFINED MEANS UNKNOWN, NEVER ZERO. `program_id` is never populated by a read — `program_name` is the only program key any read surface carries, so scope a per-program sum by name and treat a non-unique name as unknown. Degrades to the dashboard alone on a 403/404 from the edit form (viewer tier, ace#1461). `dashboard_read` says whether the dashboard half ANSWERED, and only `ok` licenses reading an undefined field as absent. **`setup_incomplete` is not a read failure and is not worth retrying:** Connect refuses to render a dashboard for an opportunity whose setup was never finished (`OpportunityDashboard.get` -> `is_setup_complete`, i.e. payment units + total_budget + start_date + end_date) and 302s to the payment-unit wizard, so NO Connect read surface states that opportunity's budget or program — the edit form carries neither field and /finalize/ redirects to the same wizard (both verified live 2026-09-06, ace#1637). Do not read it as budget 0: `is_setup_complete` is false when ANY of the four is missing, and the automation API can set a budget without payment units.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `organization_slug` | `z.string` | **required** | _—_ |
| `opportunity_id` | `z.string` | **required** | _—_ |

### `connect_create_opportunity`

**EMAILS REAL PEOPLE.** Create a managed opportunity in a program. Connect emails EVERY member of the organization that will hold it (`target_organization_slug`, or `organization_slug` when that is left out) as soon as it is created, `is_test: true` included. There is no way to turn that off. To make a test opportunity that messages nobody, the holding organization must have no member but ACE: read them first with `connect_list_org_members`.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `organization_slug` | `z.string` | **required** | PM-side org running the program. |
| `program_id` | `z.string` | **required** | Program UUID — required (managed opportunity). |
| `name` | `z.string` | **required** | Opportunity display name. When `is_test: true` (every ACE-driven run), MUST be `"<run_id> · <PDD display name>"` — run-id `YYYYMMDD-HHMM` as a FRONT prefix, then ` · ` (space U+00B7 space), then the display name, e.g. `"20260609-0909 · Bednet Spot-Check"`. Code-enforced before the network call (INVALID_OPP_NAME_PREFIX): Phase 6 mobile recipes anchor their opp-tile match on `text: ".*${OPP_RUN_ID}.*"`, so a missing prefix deterministically breaks claim/resume. See skills/connect-opp-setup/SKILL.md § name and jjackson/ace#755. |
| `short_description` | `z.string` | **required** | Max 50 chars — DB-enforced. Connect's `Opportunity.short_description` is `CharField(max_length=50)` but the DRF serializer is wrongly typed as `max_length=255`. A 51–255 char payload validates clean at the DRF layer, then Postgres raises `DataError: value too long for type character varying(50)` inside `transaction.atomic()`. That `DataError` is NOT caught by commcare-connect/program/api/views.py:102 (which only catches httpx errors), so it bubbles up as a Django 500 with no actionable response body. Bisected deterministically 2026-05-12 against `e62dcb06-...`: 49 chars → 201; 51 chars → 500. Tightening here so we fail-loud in Zod before the network round-trip. Upstream alignment: align serializer to model in commcare-connect (or vice versa). |
| `description` | `z.string` | **required** | Full opportunity description. Connect's `Opportunity.description` is `TextField()` — no DB-enforced length. Earlier ACE versions claimed an intermittent ~250-char 500 threshold (jjackson/ace#106 finding 7 from leep-paint-collection 2026-05-06); that observation has not been reproduced under the bisect protocol that proved the short_description 50-char trap. Treat any "description 500" as suspect-misattribution and re-bisect before assuming a length cap. Long-form prose belongs in the opp's Drive summary doc; the headline lives here. |
| `target_organization_slug` | `z.string` | optional | HOLDING org slug — the org the opportunity is created under and lives in forever (create-time only; connect_update_opportunity has no org field). Phase 4 passes the configured NM org here when connect_orgs.nm_org is set (the PM->NM flow; the PM-only verification-rules page then serves at the PM org URL — ace#2419), after inviting and accepting it. Optional — if omitted, the opp is created under the PM org: the REST backend sends `organization_slug` (the program-running org) as the holding org. OMITTING DOES NOT WAIVE the accepted-application requirement — it relocates it: the HOLDING org (the PM org, when omitted) must hold an ACCEPTED ProgramApplication for this program or the create rejects with "Organization must have an accepted application for this program" (jjackson/ace#1251 — run the self-managed invite+accept round-trip first, connect-opp-setup Step 3a). The live deployment also REJECTS organization=None with "organization: This field is required" (HTTP 400, observed malaria-rdt/20260604-1604, jjackson/ace#700), so do NOT rely on a null organization. The HTML fallback cannot create cross-org and THROWS cross_org_create_unsupported rather than silently creating under the PM org. |
| `start_date` | `z.string` | **required** | Must fit inside the program window. |
| `end_date` | `z.string` | **required** | _—_ |
| `total_budget` | `z.coerce.number` | **required** | Must fit inside `program.budget − Σ(other managed opps)`. |
| `is_test` | `z.boolean` | optional | Defaults true server-side. |
| `auto_activate` | `z.boolean` | optional | When true, call `activateOpportunity` after a successful create. Defaults FALSE (0.13.x / jjackson/ace#584): Connect rejects activation with "At least one payment unit must exist before activating" and rolls back the ENTIRE create when no PaymentUnit exists yet — which is always the case at create time in the documented `connect-opp-setup` flow (create → create_payment_unit → activate). So `auto_activate: true` here collapses create+activate before the PU exists and fails transactionally, leaving the caller with no opportunity_id and a confusing orphan inactive opp. With the false default, create returns a draft opp; the skill creates the payment unit(s) and then explicitly calls `connect_activate_opportunity` (idempotent). Pass true only when you have already created the payment unit(s) inline or genuinely want a one-step activate. Downstream endpoints (`sendFlwInvite` / `invite_users/`) still require the opp to be active, so the skill MUST activate after the PU. |
| `learn_app` | `HqAppZ` | **required** | Shared schema `HqAppZ` — see its definition in the server source for the full shape. |
| `deliver_app` | `HqAppZ` | **required** | cc_app_id MUST differ from learn_app.cc_app_id. |
| `allow_existing_name` | `z.boolean` | optional | Default false: an `is_test` create first lists the org by the name's run id and REFUSES (OPPORTUNITY_ALREADY_EXISTS, naming the ids) when an opportunity with this EXACT name already exists — it is this run's own, created by an earlier dispatch, and usually setup_incomplete. Adopt it instead (connect-opp-setup Step 4.0, lib/connect-opp-resume.ts): a second create strands the first for good, because Connect has no opportunity-delete API and purges visit-free opportunities only at 6 months (ace#2083). An incomplete listing refuses too (OPPORTUNITY_EXISTENCE_UNKNOWN). Pass true only for a replacement the operator approved. |

### `connect_update_opportunity`

Change fields of an existing opportunity; what you leave out is kept. Moving `end_date` moves the OPPORTUNITY only: its payment units and the workers who have already claimed keep their own end dates, and work after those is not paid. When you pass `end_date`, the answer carries `end_date_warnings` naming each payment unit and how many workers still end earlier, or what could not be read. Nothing but the opportunity is changed; ask a program manager to move the rest (playbook/integrations/connect-api.md § Extend a live opportunity).

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `organization_slug` | `z.string` | **required** | _—_ |
| `opportunity_id` | `z.string` | **required** | _—_ |
| `name` | `z.string` | optional | _—_ |
| `short_description` | `z.string` | optional | Max 50 chars — DB-enforced (see connect_create_opportunity for the full bisect note). |
| `description` | `z.string` | optional | _—_ |
| `end_date` | `z.string` | optional | _—_ |
| `active` | `z.boolean` | optional | false deactivates the opportunity (the sweep-connect soft-delete; reversible). Omit to keep the current state. To activate, use connect_activate_opportunity, which carries the activation preconditions. |
| `is_test` | `z.boolean` | optional | _—_ |

### `connect_set_learn_passing_score`

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `organization_slug` | `z.string` | **required** | PM-side org slug that owns the program (e.g. my-pm-org) — skills pass the configured PM org, connect_orgs.pm_org. |
| `program_id` | `z.string` | **required** | Program UUID. Required because the form carrying passing_score is the PROGRAM-SCOPED init-edit form (/a/<org>/program/<program_id>/opportunity/<opp_id>/init/edit/), not the opportunity edit form connect_update_opportunity posts. |
| `opportunity_id` | `z.string` | **required** | Opportunity UUID whose Learn app gate is being changed. Note the score lives on the CommCareApp row, which is keyed (cc_app_id, cc_domain, organization, hq_server) and NOT by opportunity — so every opportunity in this org wired to the same HQ Learn app shares it. The returned previous_passing_score shows what was displaced. |
| `passing_score` | `z.coerce.number` | **required** | Learn-app passing score, 0-100 (Connect renders the input with min=0 max=100). This is the ONLY gate on Deliver unlock: Connect sets passed = score >= passing_score for every submitted form block carrying user_score. |

### `connect_get_learn_passing_score`

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `organization_slug` | `z.string` | **required** | PM-side org slug that owns the program (e.g. my-pm-org) — skills pass the configured PM org, connect_orgs.pm_org. |
| `program_id` | `z.string` | **required** | Program UUID. Required because the score is rendered ONLY on the PROGRAM-SCOPED init-edit form (/a/<org>/program/<program_id>/opportunity/<opp_id>/init/edit/). connect_get_opportunity reads the opportunity edit form plus the detail page, and the field appears on neither — which is why it does not return it. |
| `opportunity_id` | `z.string` | **required** | Opportunity UUID whose Learn gate to read. Note the score lives on the CommCareApp row, keyed (cc_app_id, cc_domain, organization, hq_server) and NOT by opportunity, so this value is shared by every opportunity in the org wired to the same HQ Learn app. |

### `connect_set_verification_flags`

Set per-opportunity verification config via the `/opportunity/<id>/verification_flags_config/` HTML form (not on the public REST API; routes through Playwright). Re-posts every existing formset row as a browser would submit it (checked boxes only; each rule keeps the CHECKED deliver unit of its checkbox group), so changes are additive. A rule can NEVER be removed: there is no delete path on this atom or in Connect itself (the page's formset has no `can_delete`, so a `form_json-<i>-DELETE` key is silently dropped and the POST succeeds having deleted nothing; only a Connect superuser via Django admin can delete one). See playbook/integrations/connect-api.md § A `form_field_rules` row cannot be deleted (ace#3410). If the replay would move an existing rule onto a different deliver unit it refuses before posting, and if the fresh read-back after the POST shows a moved rule it throws a typed `verification_rule_deliver_unit_changed` error (dimagi-internal/ace#2863). WHAT ACTUALLY WORKS TODAY (live-verified 2026-07-28, dimagi-internal/ace#1013): only `form_field_rules`, `form_submission_start` / `form_submission_end`, and the per-deliver-unit `duration` are backed by fields that still exist on the form. `duplicate`, `gps`, `catchment_areas`, `gps_radius_meters` and `deliver_unit_checks[].check_attachments` are REFUSED when truthy — WHY they are absent: Connect removes `duplicate` / `gps` / `location` (the radius) from OpportunityVerificationFlagsConfigForm and `check_attachments` from DeliverUnitFlagsForm, and forces them False/0 on save, whenever the opportunity has `automatic_visit_verification`, which new opportunities get from a site-wide switch (dimagi/commcare-connect@c7409bd35:commcare_connect/opportunity/forms.py:692-693, 1559-1561, 1580-1583, 1602-1603, 1630-1631; ace#3138) — so the fields exist on Connect but never on an ACE opportunity; `catchment_areas` is not a field of that form at all. The atom fetches the form, finds no such input, and throws a typed `unsupported_verification_flag` error BEFORE posting, because Django drops unrecognized keys and the old behaviour returned `ok: true` for a control that was never set. The support test reads the fetched page, not a hardcoded list, so it relaxes by itself if Connect restores a field. `form_field_rules` is the only surface on which a PDD Evidence-Model Layer A predicate can be enforced server-side; it is additive and idempotent, and its `name` is capped at 25 chars (a longer name silently fails the WHOLE formset). Durations are `deliver_unit_checks[].duration_minutes` (MINUTES, per the form label); the legacy `duration_seconds` spelling is rejected rather than reinterpreted. The response carries `form_field_rules_saved` — the count Connect actually persisted — which is the only evidence the write landed, plus `form_field_rules`: each persisted rule (id, name, question_path, question_value, deliver_unit_ids) read back after the write, plus `deliver_unit_checks`: `[{deliver_unit_id, duration_minutes}]`, one per deliver_unit formset row as persisted (the unit from the row's selected option). A requested `duration_minutes` that does not read back on its deliver unit (wrong value, or no row for that unit) throws a typed `verification_duration_not_persisted` error instead of returning ok (dimagi-internal/ace#2945). WHICH ORG: the page is PM-only — Connect serves it only when the requesting org manages the program AND is not the org holding the opportunity (is_opportunity_pm). Pass the PROGRAM org as `organization_slug`; at the holding org (or on a self-managed opp, where they are the same) the page redirects and this throws a typed `verification_page_pm_only` error (ace#2419; live-verified 2026-09-26 on an NM-held opportunity).

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `organization_slug` | `z.string` | **required** | _—_ |
| `opportunity_id` | `z.string` | **required** | _—_ |
| `flags` | `VerificationFlagsZ` | **required** | Shared schema `VerificationFlagsZ` — see its definition in the server source for the full shape. |

### `connect_get_verification_flags`

READ-ONLY. Read an opportunity's verification config from the same `/opportunity/<id>/verification_flags_config/` page that connect_set_verification_flags writes, parsed the same way, and NEVER POSTed (dimagi-internal/ace#3161). Use it for the before-read of any change to a live opportunity and for re-release checks (does every rule's `question_path` still exist in the new build?); calling the setter just to read is a write path. Returns `{opportunity_id, organization_slug, form_field_rules_saved, form_field_rules: [{index, id, name, question_path, question_value, deliver_unit_ids}], deliver_unit_checks: [{deliver_unit_id, duration_minutes}], form_submission_start, form_submission_end, source_path}`. `form_field_rules_saved` is `form_json-INITIAL_FORMS`, the rules Django loaded from the DB. Each rule's deliver unit comes from the CHECKED box(es) of its checkbox group (ace#2863), and each duration is in MINUTES from the row's selected deliver unit (ace#2945). Rules are returned as stored, not normalised: a `question_path` that is an XForm XPath instead of a JSONPath is a live defect to report (ace#1301). WHICH ORG: the page is PM-only. Pass the PROGRAM org as `organization_slug`; at the holding org (or on a self-managed opp) Connect redirects and this throws a typed `verification_page_pm_only` error (ace#2419). A 200 page with no verification formset throws rather than returning empty lists, because empty lists would read as "this opportunity has no rules".

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `organization_slug` | `z.string` | **required** | PROGRAM (PM) org slug; the page is PM-only (ace#2419). |
| `opportunity_id` | `z.string` | **required** | Opportunity UUID. |

### `connect_list_deliver_units`

List deliver units for an opportunity. Each entry has `id` (per-opp display index 1/2/3…), `name`, `slug`, plus `server_id` — the server-side primary key suitable for `connect_create_payment_unit.required_deliver_units` / `optional_deliver_units`. `server_id` is populated by reading the create-payment-unit form's checkbox values, which offer only units with no payment unit yet: absent on a unit that already has one (`connect_get_verification_flags` names it as `deliver_unit_id`), or when that second read fails. Pass `server_id` (not `id`) to `connect_create_payment_unit`. A form added since the opportunity was made is not listed until `connect_sync_deliver_units`.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `organization_slug` | `z.string` | **required** | _—_ |
| `opportunity_id` | `z.string` | **required** | _—_ |

### `connect_sync_deliver_units`

Make an existing opportunity pick up a new app release: Connect's `Sync Deliver Units` button (POST /a/<org>/opportunity/<id>/sync_deliver_units/). Connect re-reads the released Learn and Deliver apps and adds the learn modules and deliver units it does not have. Run it after releasing an app whose forms or Connect markers changed; `connect_list_deliver_units` does not do it on an opportunity that already has units. Safe to repeat. Adds no payment unit and changes no budget: a new deliver unit still needs `connect_create_payment_units`. Returns {organization_slug, opportunity_id, deliver_units}, listed after the sync, each new unit with its `server_id`. Throws HTTP 400 when the app has no build and 502 when CommCare HQ did not answer Connect. Pass the program-manager org.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `organization_slug` | `z.string` | **required** | Org slug of the program-manager org. |
| `opportunity_id` | `z.string` | **required** | Opportunity UUID. |

### `connect_request_budget_raise`

Step 1 of 2 to raise a live opportunity's total budget: work out the raise and ask the person this turn is for to confirm it. Changes NOTHING in Connect. Pass exactly one of `new_total_budget` or `increase`, in whole currency units. Returns the current and new totals, the difference, the currency, `buys` (workers and visits the total covers if every worker does their full limit; null when the pay is not readable), `program` (budget, allocated, left after; null when not readable, and then only Connect checks it), `asked` (the exact words the person approves), `approve_url` and `confirmation_id`. Show the person those figures and give them `approve_url`: they approve there with their canopy passkey, within 30 minutes. Refuses a total that is not higher, one over the program budget, and any turn with no verified person behind it (a schedule, a read-only sender). Do not read the request with canopy's `get_act_as_request`: that uses the confirmation up.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `organization_slug` | `z.string` | **required** | PROGRAM (PM) org slug: Connect lets only program managers change the budget. |
| `opportunity_id` | `z.string` | **required** | Opportunity UUID. |
| `new_total_budget` | `z.number` | optional | The new total, not the amount to add. |
| `increase` | `z.number` | optional | The amount to add to the current total. |

### `connect_raise_opportunity_budget`

Step 2 of 2: raise a live opportunity's total budget (Connect's Add Budget > New Connect Workers form) after the person approved it. Needs the `confirmation_id` from `connect_request_budget_raise` and the same opportunity and `new_total_budget`. Refused, with nothing sent to Connect, unless that person approved exactly this raise: not while it is pending, declined or expired, not for another amount or opportunity, not if the current total has changed since, and never twice. A refusal other than still-pending means asking again. Only raises. Afterwards it reads the total back: report `read_back_total_budget` and `message`, above all when `matches` is false.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `organization_slug` | `z.string` | **required** | PROGRAM (PM) org slug, as in the request. |
| `opportunity_id` | `z.string` | **required** | Opportunity UUID, as in the request. |
| `new_total_budget` | `z.number` | **required** | The new total the person confirmed (`new_total_budget` in the request's answer). |
| `confirmation_id` | `z.string` | **required** | `confirmation_id` from connect_request_budget_raise. |

### `connect_create_payment_units`

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `organization_slug` | `z.string` | **required** | _—_ |
| `opportunity_id` | `z.string` | **required** | _—_ |
| `total_budget` | `z.coerce.number` | optional | The opportunity's total_budget (whole-currency-unit integer — the SAME value passed to connect_create_opportunity, NOT cents). When supplied, the server enforces total_budget >= Σ(max_total × (amount + org_amount)) (number_of_users >= 1) over this request BEFORE creating any PU, rejecting with opportunity_underfunded otherwise. ALWAYS pass it — this is the code-enforced funds-≥1-FLW guard (jjackson/ace#729). |
| `payment_units` | `z.array` | **required** | Atomic batch — server validates DU assignments across the whole list and rejects the entire request if any unit is invalid. |

### `connect_create_payment_unit`

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `organization_slug` | `z.string` | **required** | _—_ |
| `opportunity_id` | `z.string` | **required** | _—_ |
| `total_budget` | `z.coerce.number` | optional | The opportunity's total_budget (whole-currency-unit integer, NOT cents). ALWAYS pass it: the server enforces number_of_users >= 1 and rejects an underfunded opp (jjackson/ace#729). |
| `name` | `z.string` | **required** | _—_ |
| `description` | `z.string` | optional | _—_ |
| `amount` | `z.coerce.number` | **required** | _—_ |
| `org_amount` | `z.coerce.number` | optional | Required for managed opportunities. |
| `max_total` | `z.coerce.number` | **required** | _—_ |
| `max_daily` | `z.coerce.number` | **required** | _—_ |
| `start_date` | `z.string` | optional | _—_ |
| `end_date` | `z.string` | optional | _—_ |
| `required_deliver_units` | `z.array` | optional | _—_ |
| `optional_deliver_units` | `z.array` | optional | _—_ |

### `connect_list_payment_units`

List payment units on an opportunity. **HTML-scraped read-back has known unreliable fields:** `amount` returns undefined (the table doesn't render it); `max_total` and `max_daily` are mislabeled / swapped on some pages (verified live on `malaria-itn-fgd/20260514-2352` Phase 4); `required_deliver_units` returns `[]` regardless of actual config. **Use `createPaymentUnit`'s response object for round-trip verification** of those fields rather than this list endpoint. Only `payment_unit_uuid` and `name` are reliable here. **`id` is a per-opp DISPLAY INDEX (the table's `#` column), NOT the server PK** — the PU that createPaymentUnit returned as `id: 2495` reads back as `id: 1` (dimagi-internal/ace#1642, observed live on `bednet-check-2-visit/20260825-1310`); passing it where a server id is required reproduces the `du.id` vs `du.server_id` "Invalid Data" rejection. **`description` is always `''`** on this scraped path — the listing does not render it. `payment_unit_uuid` is the durable identifier (it equals the create response's `payment_unit_id`). Issue tracking: jjackson/ace#106 finding 5 + turmeric-20260503-0835. When upstream ships a real GET /api/payment_units/ endpoint, all fields become reliable in one routing change.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `organization_slug` | `z.string` | **required** | _—_ |
| `opportunity_id` | `z.string` | **required** | _—_ |

### `connect_activate_opportunity`

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `organization_slug` | `z.string` | **required** | _—_ |
| `opportunity_id` | `z.string` | **required** | _—_ |

### `connect_send_llo_invite`

**EMAILS REAL PEOPLE.** Invite an organization to a program. Connect emails EVERY member of the invited organization at once, and has no normal way to withdraw the invitation. Read the members first with `connect_list_org_members`. Creating an opportunity for that organization later emails them all again. ACE can accept an invitation itself only in the cases `connect_accept_program_application` allows, so check that before inviting one of ACE's own organizations.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `organization_slug` | `z.string` | **required** | PM-side org running the program. |
| `program_id` | `z.string` | **required** | Program UUID — invite is program-level. |
| `organization` | `z.string` | **required** | LLO org slug to invite. |

### `connect_accept_program_application`

Accept a program invitation for an organization ACE controls; refused for a real partner, who accepts for themselves. Sends no email.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `organization_slug` | `z.string` | **required** | _—_ |
| `program_id` | `z.string` | **required** | _—_ |
| `application_id` | `z.string` | **required** | ProgramApplication UUID returned by `connect_send_llo_invite`. |

### `connect_list_invites`

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `organization_slug` | `z.string` | **required** | _—_ |
| `program_id` | `z.string` | **required** | _—_ |

### `connect_send_flw_invite`

**MESSAGES REAL PEOPLE.** Invite workers to an active opportunity by phone number. Each number that has a PersonalID account is sent an SMS with a link to accept.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `organization_slug` | `z.string` | **required** | _—_ |
| `opportunity_id` | `z.string` | **required** | Opportunity must be active and not ended. |
| `phone_numbers` | `z.array` | **required** | _—_ |

### `connect_list_flw_invites`

Read an opportunity's workers table and report, per phone, whether Connect actually has an FLW invite for that worker — the read-back that turns a "queued" send response into evidence (dimagi-internal/ace#824 / #855). WHY: `connect_send_flw_invite` returns `{status:"queued", invited_count:N}` even when Connect ends up with no invite for the phone, and Phase 6 then burns a full AVD session hunting a tile that cannot exist. GATE ON ROW EXISTENCE (`match !== null`), NOT on `claimed`. `claimed` reports whether the worker has already ACCEPTED/CLAIMED the opportunity (it has moved to "In Progress" on device); `status: "pending"` with `name: null` is the NORMAL state for a fresh invite, because acceptance happens on-device when `connect-claim-opp` claims the tile. Requiring `claimed` would fail every legitimate fresh run. Each row returns `{phone, name, connect_user_id, claimed, status, invited_date, completed_learn}`; `status` is `accepted` | `pending` | `unknown` read off the row status icon. Pass `phone` to get a `match` field resolved by digits-only comparison (accepts `${VAR}` env tokens such as `${ACE_E2E_PHONE}`). Read-only. Routes through Playwright to the htmx workers fragment (sends HX-Request; without it Connect returns the shell with zero rows); no REST equivalent. Throws WorkersTableSchemaError if Connect reshapes the table rather than returning wrong answers.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `organization_slug` | `z.string` | **required** | _—_ |
| `opportunity_id` | `z.string` | **required** | Opportunity UUID. |
| `phone` | `z.string` | optional | Optional phone to resolve into a `match` field. Accepts `+<digits>` or a `${VAR}` env token (e.g. ${ACE_E2E_PHONE}). |

### `connect_delete_unaccepted_flw_invites`

Hard-delete unaccepted FLW invites by integer id. Invites with `status=accepted` are silently skipped server-side (those represent real workers and cannot be deleted via this endpoint). Associated `OpportunityAccess` rows cascade-delete. Used by `/ace:sweep connect` to clean up orphan invites tied to deactivated opportunities. Routes through Playwright to the `@csrf_exempt` `/opportunity/<opp_id>/delete_invites/` HTML view; no REST equivalent. `opportunity_id` is the opportunity UUID slug; `user_invite_ids` are the integer ids returned by `connect_list_invites`.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `organization_slug` | `z.string` | **required** | _—_ |
| `opportunity_id` | `z.string` | **required** | Opportunity UUID slug (same shape used by connect_list_invites). |
| `user_invite_ids` | `z.array` | **required** | Integer ids from connect_list_invites. Accepted invites in this list are silently skipped server-side. |

### `connect_add_org_member`

Invite a human user to a Connect workspace (organization) by email. POSTs the HTML membership form at `/a/<org_slug>/organization/member` (no REST equivalent), reading BOTH the member table and the pending-invite table (`/organization/pending_invites_table`) BEFORE and AFTER so the outcome is observed rather than assumed. Connect records a new add as a PENDING INVITE (it emails an accept-invite link; the membership only appears once they accept — an address with no Connect account can be invited and signs up from the link). Returns `status`: `"invited-pending"` (absent from both before, pending invite after — this call created and sent the invite; the normal success), `"already-invited"` (a pending invite already existed; Connect re-sends it unless inside its reinvite cooldown), `"invited"` (absent before, a membership after), or `"already-member"` — plus `role` READ BACK from the member or pending row (the role Connect actually stored) alongside the `requested_role`, and `invited_on`/`expires_on` for pending invites. IMPORTANT: Connect's `OrganizationInviteForm.clean_email` REJECTS existing members (and addresses in the reinvite cooldown), and the POST is then a silent no-op returning the same 302 as success, so the requested role is NOT applied. When the stored role differs from the request on `already-member`/`already-invited`, the result carries `role_unchanged: {requested, actual, note}`; there is no add-member path that updates an existing membership's role (do it in the Connect UI). The authenticated ACE session user (ace@dimagi-ai.com) MUST be an admin of `organization_slug`, or the POST 403s. Only when the email is in NEITHER table after the POST does the atom raise a typed validation error (Connect recorded nothing — e.g. an invalid address). `role` defaults to `member`.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `organization_slug` | `z.string` | **required** | Workspace (organization) slug, e.g. "my-pm-org". |
| `email` | `z.string` | **required** | Email to invite. A Connect account is not required first — Connect creates a pending invite and the invitee signs up from its link. |
| `role` | `z.enum` | optional | Role to request for the invite. Default "member". Not applied if the person is already a member (or a pending invite is inside Connect's reinvite cooldown) — see `role_unchanged` in the result. |

### `connect_list_org_members`

READ-ONLY. List a Connect workspace's (organization's) members and its pending invites, exactly as `connect_add_org_member` / `connect_remove_org_member` read them before and after their POSTs: GET `/a/<org>/organization/member_table?page_size=100` and GET `/a/<org>/organization/pending_invites_table?page_size=100`. It NEVER posts, so it cannot create an invite or make Connect send an email. Use THIS for any verification or read-back ("is X a viewer of org Y?"); `connect_add_org_member` invites and emails anyone absent (ace#2986). Returns `{organization_slug, members: [{email, role, id}], pending_invites: [{email, role, id, invited_on, expires_on}]}`; `role` is the role Connect STORED, lowercased (`admin` | `member` | `viewer`). A person is a member only once they accept, so someone invited but not yet accepted appears in `pending_invites`, not `members`. Match emails case-insensitively. Both tables are admin-only upstream, so the ACE session user (ace@dimagi-ai.com) MUST be an admin of `organization_slug`; a non-200 read raises an error instead of returning empty lists. One page of up to 100 rows per table.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `organization_slug` | `z.string` | **required** | Workspace (organization) slug, e.g. "ace-nm-org". |

### `connect_create_organization`

Create a Connect organization (workspace) owned by the ACE session user, through Connect's only path: the `/register/organization/` HTML form (no REST route). The creator becomes its ADMIN. IRREVERSIBLE through the API — there is no delete — so it (1) GETs the form first and, if the caller already belongs to an org with this `name` (case-insensitive, read from the page header's org selector — which omits the current org — and from the admin-only member table at the predicted slug), returns it as `{created: false, existing: true, slug}` WITHOUT posting, so a retry never forks a second org; (2) on `dry_run: true` stops there and reports `slug_predicted` (Django slugify of the name; Connect suffixes `-1`… on a collision, so it is a prediction); (3) POSTs with redirects off and reads the REAL slug from the 302 `Location` (`/a/<slug>/opportunity/`) — the slug is derived from the name, cannot be chosen, and is permanent; (4) reads back the new org's member table (`members`, `admin_verified`). A 200 re-render is a rejected form and throws a typed `organization_create_rejected` with field errors — most often `name`: "An organization with this name already exists." (an org of that name the caller is NOT in). Use for ACE-owned orgs only (e.g. the synthetic winner LLO, `ACE_CONNECT_LLO_ORG`); never to stand up an org for a real partner. dimagi-internal/ace#3170.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `name` | `z.string` | **required** | Organization name. Must be unique across Connect (case-insensitive). The slug is derived from it and is permanent — keep it short (Connect's slug traps: ace 50-char learnings). |
| `short_name` | `z.string` | optional | Optional short display name (max 40). |
| `contact_emails` | `z.array` | optional | Optional contact emails, posted one per line. |
| `notes` | `z.string` | optional | Optional free-text notes stored on the org profile (e.g. "ACE-owned synthetic org for the labs E2E"). |
| `dry_run` | `z.boolean` | optional | When true: GET the form and check for an existing same-named membership, POST nothing. Default false. |

### `connect_remove_org_member`

Take a person out of a Connect workspace (organization) by email — the inverse of `connect_add_org_member`. Removes a MEMBERSHIP (POST `/a/<org>/organization/member/remove` with its membership id) or, if they never accepted, REVOKES their PENDING INVITE (POST `/a/<org>/organization/invite/<id>/revoke`). Reads both the member and pending-invite tables before and after, so the outcome is observed: `status` is `"removed"`, `"invite-revoked"`, or `"not-present"` (in neither table; nothing posted), with the `role` the row carried. Raises a typed validation error if the person is still present afterwards. Connect refuses to remove the caller, so this cannot remove ace@ itself. The ACE session user MUST be an admin of `organization_slug`. Used to revoke the interim shared-org grants recorded in `released.shared_grants` by `/ace:release --allow-shared connect`.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `organization_slug` | `z.string` | **required** | Workspace (organization) slug, e.g. "ace-nm-org". |
| `email` | `z.string` | **required** | Email of the member or pending invitee to remove. |

### `connect_list_invoices`

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `organization_slug` | `z.string` | **required** | _—_ |
| `opportunity_id` | `z.string` | **required** | _—_ |

### `connect_get_invoice`

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `organization_slug` | `z.string` | **required** | _—_ |
| `invoice_id` | `z.string` | **required** | _—_ |

### `connect_get_learn_progress`

Read each accepted worker's AUTHORITATIVE Learn progression from Connect's WorkerLearnView (GET /a/<domain>/opportunity/<opportunity_id>/workers/learn/, htmx fragment; session-cookie authed, read-only). This is the "close the loop to the source of truth" check for Phase 6: Deliver unlocks ONLY when Learn reaches 100% of modules (Connect's OpportunityAccess.learn_progress == 100 / completed_learn_date set), NOT when the assessment passes. A partial walk (e.g. 4/5 modules → 80%) returns `learn_complete: false` even though the on-device assessment screen may already read "Passed", so assert `learn_complete` / `modules_completed_pct >= 100` — never the assessment status — to confirm the Deliver gate will open. Returns `{ domain, opportunity_id, workers: [{ name, modules_completed_pct, learn_complete, completed_learning_date, assessment_status }] }`. `domain` is the Connect org slug in the /a/<domain>/ path; `opportunity_id` is the opportunity UUID. Columns are resolved by header label (the table has a leading Status column the per-worker API omits), so a live template reshape fails loud rather than shifting fields.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `domain` | `z.string` | **required** | Connect org / project-space slug in the /a/DOMAIN/ URL path, e.g. my-pm-org. |
| `opportunity_id` | `z.string` | **required** | Opportunity UUID. |

### `connect_get_deliver_progress`

Read each accepted worker's AUTHORITATIVE DELIVERY progression from Connect's WorkerDeliverView (GET /a/<domain>/opportunity/<opportunity_id>/workers/deliver/, htmx fragment; session-cookie authed, read-only). The Deliver counterpart to connect_get_learn_progress, and the server-side read dimagi-internal/ace#1066 is about: Phase 6's Deliver smoke can return pass while the visit sits UNSENT in the device's local outbox, because the device is not authoritative about whether a delivery reached Connect. Assert `delivered >= 1` for "the visit reached Connect"; assert `approved >= 1` only as a CONDITIONAL payability check (a delivery can be submitted and then REJECTED by verification, so delivered alone does not prove payability). `approved >= 1` is NOT a criterion app-test-cases.yaml declares — no such criterion exists in that artifact (ace#1667) — and it is structurally unreachable on any opportunity whose deliver_unit duration floor exceeds a machine-speed Maestro walk, because Connect correctly rejects the sub-floor visit. See skills/app-screenshot-capture/SKILL.md Step 5 deliver-gate block for the duration-floor branch. Returns `{ domain, opportunity_id, workers: [{ name, payment_unit, delivered, approved, rejected, progress_completed, progress_total, last_active }] }` — one row per worker+payment-unit. `domain` is the Connect org slug in the /a/<domain>/ path; `opportunity_id` is the opportunity UUID. Columns are resolved by header label, so a live template reshape throws WorkerDeliverTableSchemaError rather than returning shifted fields.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `domain` | `z.string` | **required** | Connect org / project-space slug in the /a/DOMAIN/ URL path, e.g. my-pm-org. |
| `opportunity_id` | `z.string` | **required** | Opportunity UUID. |

### `connect_list_microplanning_assignees`

READ-ONLY. Every accepted, non-suspended worker on an opportunity with their OpportunityAccess id: returns `{organization_slug, opportunity_id, assignees: [{access_id, username, name, user_id}]}`. `access_id` is what Connect's token API `PATCH /export/opportunity/<int id>/work_areas/bulk_update/` takes as `opportunity_access` to assign a work area (`[{"id": <work area id>, "opportunity_access": <access_id>}]`); no token endpoint maps every worker to it (`/export/opportunity/<id>/audit_report_entries/` has it only for workers with an audit entry). Reads the `assignees-data` json_script on the session-auth page GET `/a/<org>/microplanning/<opportunity uuid>/?assignment_mode=1` over ACE's Connect session; never POSTs. Needs the ACE session user to be an admin of an org with admin on the opportunity and the `microplanning` flag on; a non-200, or a page without the block, raises instead of returning an empty list. Hand the result to Labs' `microplans_followup_action` `access_ids` to let its Assign action call bulk_update. playbook/integrations/connect-api.md § Work areas.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `organization_slug` | `z.string` | **required** | Org slug in the /a/<org>/ path: the holding org, or the program-manager org (both are opportunity admins). |
| `opportunity_id` | `z.string` | **required** | Opportunity UUID (as in the Connect opportunity URL). |

### `connect_set_microplanning`

Turn microplanning (work areas) on or off for ONE opportunity: PUT /api/opportunities/<uuid>/microplanning/ (dimagi/commcare-connect#1943). Connect's work-area API (bulk_create, bulk_update) 404s "Microplanning flag is not enabled for this opportunity" until it is on. Only an admin of an org that MANAGES the opportunity may call it, never the org HOLDING it: pass the program-manager org. An opportunity held by the program-manager org itself answers 404. Safe to repeat. Returns {organization_slug, opportunity_id, enabled} as Connect reports it, and throws when that is not what was asked (off, while the program still has the flag). playbook/integrations/connect-api.md § Work areas.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `organization_slug` | `z.string` | **required** | Org slug of the program-manager (managing) org, e.g. my-pm-org. Not the holding org. |
| `opportunity_id` | `z.string` | **required** | Opportunity UUID (the endpoint takes no integer id). |
| `enabled` | `z.boolean` | **required** | true turns microplanning on, false turns it off. |

### `commcare_list_apps`

List CommCare HQ applications in a domain. Hits HQ's brief list view GET /a/<domain>/apps/api/list_apps/ (app_manager cli.py list_apps, @api_auth — the existing PlaywrightSession cookie jar authenticates, no API key needed), with a 60s per-request bound and one transient retry. Returns id and name per app (doc_type is never set). Soft-deleted apps are excluded by HQ. NOT the v0.4 REST resource /api/v0.4/application/: it dehydrates every app's modules, forms and builds and ignores limit/offset (DoesNothingPaginatorCompat), so on connect-ace-prod it reached 28 MB / 90s and timed out (ace#3131); the brief view returns the same ids and names in ~48 KB. Used by `/ace:sweep hq` to enumerate the universe of apps in the ACE-owned domain.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `server` | `z.string` | optional | CommCare HQ cluster to target — e.g. "us" or "eu". Omit to use the default server ACE_HQ_DEFAULT_SERVER. All configured clusters are live at once. |
| `domain` | `z.string` | **required** | _—_ |

### `commcare_delete_app`

Soft-delete a CommCare HQ application. POST /a/<domain>/apps/delete_app/<app_id>/ via the web view (no REST equivalent — the view soft-deletes by mutating doc_type to `<original>-Deleted` and creates a DeleteApplicationRecord for restore). Restore is possible via HQ admin UI's "deleted applications" list. Routes through the existing PlaywrightSession (session cookies + CSRF from cookie jar; API key auth is insufficient because this is a CSRF-protected Django web view). Used by `/ace:sweep hq` to clean up orphan apps in the ACE-owned domain. GUARDED: refuses any `domain` other than ACE_HQ_DOMAIN unless `allow_foreign_domain` is passed with that exact domain name.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `server` | `z.string` | optional | CommCare HQ cluster to target — e.g. "us" or "eu". Omit to use the default server ACE_HQ_DEFAULT_SERVER. All configured clusters are live at once. |
| `domain` | `z.string` | **required** | _—_ |
| `app_id` | `z.string` | **required** | _—_ |
| `allow_foreign_domain` | `z.string` | optional | Escape hatch for deleting outside ACE_HQ_DOMAIN. Must equal `domain` EXACTLY — a bare `true` is not accepted, so the override has to name what it is overriding. Bounds accidental blast radius (a stale or typo'd domain, a sweep bug); it is a rail, not an approval gate. |

### `commcare_create_domain`

Create a new CommCare HQ project space (domain). POST /register/domain/ via the DomainRegistrationForm CSRF-protected web view (no REST equivalent — corehq/apps/registration/views.py:RegisterDomainView). For an existing (non-new) user — which ACE's ace@dimagi-ai.com always is — success is a 302 to /a/<slug>/dashboard/; the returned `domain` is the slug HQ derived from `hr_name`. `hr_name` is capped at 25 chars (HQ's DomainRegistrationForm.max_name_length); pass an already-slug-shaped value (lowercase, hyphens) for predictable slug derivation. Daily-creation rate-limit and `RESTRICT_DOMAIN_CREATION` errors are surfaced explicitly. The new space is on HQ's Free plan (REST API closed); a Dimagi HQ superuser sets it to "Test or Demo Project" (Enterprise, not invoiced) — read the result back with `commcare_get_subscription` (playbook/integrations/commcare-api.md § New project spaces).

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `server` | `z.string` | optional | CommCare HQ cluster to target — e.g. "us" or "eu". Omit to use the default server ACE_HQ_DEFAULT_SERVER. All configured clusters are live at once. |
| `hr_name` | `z.string` | **required** | Human-readable project name; HQ derives the URL slug from this. Max 25 chars. Pass a slug-shaped value (lowercase + hyphens) for predictable results. |
| `org` | `z.string` | optional | Optional organization id (hidden form field; usually empty). |

### `commcare_get_subscription`

Read a CommCare HQ project space's current subscription: `edition` (Free / Standard / Pro / Advanced / Enterprise …), plan `name`, `do_not_invoice`, dates, and `is_paid_edition`. GETs /a/<domain>/settings/project/subscription/ (DomainSubscriptionView, session auth) and parses its `plan` page data, so it answers on a Free-plan space whose REST API is closed. A space `commcare_create_domain` makes starts on Free (no REST API). Setting a new ACE space to "Test or Demo Project" (Enterprise, not invoiced) is a superuser-only HQ action ace@ cannot perform; the read-back after it is this atom (see playbook/integrations/commcare-api.md § New project spaces).

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `server` | `z.string` | optional | CommCare HQ cluster to target — e.g. "us" or "eu". Omit to use the default server ACE_HQ_DEFAULT_SERVER. All configured clusters are live at once. |
| `domain` | `z.string` | **required** | Project space slug ace@ is an admin of. |

### `commcare_create_api_key`

Mint a CommCare HQ API key RESTRICTED TO ONE project space, owned by ACE's HQ user. POSTs the `/account/api_keys/` CRUD form (ApiKeyView — HQ has no REST endpoint for keys) with action=create. HQ enforces the restriction at auth: the key gets 401 on any other project space. HQ shows the plaintext ONLY in the create response, so this atom stores it owner-only under ~/.ace/hq-api-keys/<name>.key and returns a REFERENCE, `hq-key:<name>`, plus the last 4 characters — never the key. Pass the reference as `api_key` to connect_create_opportunity (and connect_preflight_learn_app_user); it is resolved server-side. Use it for a partner-scoped opportunity so the opportunity does not hold ACE's all-spaces key (clone-to-new-workspace). A key with the same name that already exists cannot be re-read: the call fails unless `replace_existing: true`, which deletes and re-mints it (rotation — only safe when nothing uses the old key yet). `domain` must be a project space ace@ belongs to.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `server` | `z.string` | optional | CommCare HQ cluster to target — e.g. "us" or "eu". Omit to use the default server ACE_HQ_DEFAULT_SERVER. All configured clusters are live at once. |
| `domain` | `z.string` | **required** | Project space the key is restricted to. |
| `name` | `z.string` | **required** | Key name, unique per HQ user; also the local store name. e.g. "ace-clone-connect-ace-spark". |
| `ip_allowlist` | `z.array` | optional | Optional IPv4 allowlist. |
| `replace_existing` | `z.boolean` | optional | Delete and re-mint a same-named key (HQ never re-shows a key). Only when nothing uses it yet. |

### `commcare_get_lookup_table`

Fetch a CommCare HQ lookup table by tag (name). GET /a/<domain>/api/v0.5/lookup_table/ via Tastypie (session auth OK). Lists all tables in the domain (every page) and returns the one whose `tag` matches; returns `{table: null}` if not found. Use this to verify a lookup table exists before appending rows (see also commcare_lookup_table_append_rows).

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `server` | `z.string` | optional | CommCare HQ cluster to target — e.g. "us" or "eu". Omit to use the default server ACE_HQ_DEFAULT_SERVER. All configured clusters are live at once. |
| `domain` | `z.string` | **required** | _—_ |
| `tag` | `z.string` | **required** | Lookup table name as the team uses it (e.g. "interview_schedule"). |

### `commcare_create_lookup_table`

Create a new CommCare HQ lookup table. POST /a/<domain>/api/v0.5/lookup_table/ via Tastypie. Body: {tag, is_global, fields: [{field_name, properties}], item_attributes}. Returns the new table's UUID hex id. Rejects with 400 if a table with the same tag already exists in the domain.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `server` | `z.string` | optional | CommCare HQ cluster to target — e.g. "us" or "eu". Omit to use the default server ACE_HQ_DEFAULT_SERVER. All configured clusters are live at once. |
| `domain` | `z.string` | **required** | _—_ |
| `tag` | `z.string` | **required** | Name for the new table (e.g. "interview_schedule"). |
| `fields` | `z.array` | **required** | _—_ |
| `is_global` | `z.boolean` | optional | If true, table is shared across the domain (default false). |
| `item_attributes` | `z.array` | optional | _—_ |

### `commcare_list_user_fields`

Read the current custom-user-data field definition for a CommCare HQ domain. GET /a/<domain>/users/user_data/ and parse the <div data-name="custom_fields"> initial_page_data div (HQ's standard Django→JS bootstrap). Returns the list of fields (slug, label, is_required, choices, regex) + the list of profiles. Requires can_edit_commcare_users permission; 302s to settings/users/ surface as a typed error.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `server` | `z.string` | optional | CommCare HQ cluster to target — e.g. "us" or "eu". Omit to use the default server ACE_HQ_DEFAULT_SERVER. All configured clusters are live at once. |
| `domain` | `z.string` | **required** | _—_ |

### `commcare_set_user_fields`

Write the full custom-user-data field definition for a domain (DESTRUCTIVE — replaces existing). POST CustomDataFieldsForm to /a/<domain>/users/user_data/ with `data_fields` JSON-encoded. Direct form POST bypasses the React/Knockout UI (verified against apps/custom_data_fields/edit_model.py:491). Callers SHOULD list_user_fields first, merge their additions, then call this. The atom doesn't do the merge — destructive semantics keep the contract clean.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `server` | `z.string` | optional | CommCare HQ cluster to target — e.g. "us" or "eu". Omit to use the default server ACE_HQ_DEFAULT_SERVER. All configured clusters are live at once. |
| `domain` | `z.string` | **required** | _—_ |
| `fields` | `z.array` | **required** | _—_ |
| `profiles` | `z.array` | optional | Profile definitions to preserve. Default: []. Get current via list_user_fields. |
| `purge_existing` | `z.boolean` | optional | If true, purge user_data on existing users for removed fields. Default false. |

### `commcare_list_ucr_expressions`

List named UCR expressions / filters on a CommCare HQ domain. POST /a/<domain>/data/ucr_expressions/ with action=paginate via CRUDPaginatedView. Returns id, name, expression_type ("named_expression" | "named_filter"), description, parsed definition JSON. Auth: session (BaseProjectDataView).

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `server` | `z.string` | optional | CommCare HQ cluster to target — e.g. "us" or "eu". Omit to use the default server ACE_HQ_DEFAULT_SERVER. All configured clusters are live at once. |
| `domain` | `z.string` | **required** | _—_ |
| `limit` | `z.number` | optional | _—_ |

### `commcare_create_ucr_expression`

Create a named UCR expression or filter on a domain. POST the UCRExpressionForm to /a/<domain>/data/ucr_expressions/ via action=create. Required fields: name, expression_type ("named_expression" | "named_filter"), definition (JSON spec). The Connect Interviews bootstrap creates 4: "Register User OCS" + "Trigger OCS Bot" (named_filter), "Session Completion API" + "24 hr Expiry API" (named_expression). Duplicate name in domain raises IntegrityError surfaced as explicit error.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `server` | `z.string` | optional | CommCare HQ cluster to target — e.g. "us" or "eu". Omit to use the default server ACE_HQ_DEFAULT_SERVER. All configured clusters are live at once. |
| `domain` | `z.string` | **required** | _—_ |
| `name` | `z.string` | **required** | _—_ |
| `expression_type` | `z.enum` | **required** | _—_ |
| `definition` | `z.record` | **required** | The UCR spec JSON object (e.g. {"type": "boolean_expression", ...}). |
| `description` | `z.string` | optional | _—_ |

### `commcare_linked_app_copy`

Pull a linked copy of an app from an upstream domain into a downstream domain. POSTs CopyApplicationForm to /a/<upstream_domain>/apps/copy_app/ (view: copy_app in corehq.apps.app_manager.views.apps). Closes the long-standing Connect Interviews atom gap — reverse-engineered from CommCare HQ source since app-copying is NOT handled by the generic linked_domain content-sync RMI (MODEL_APP is deliberately absent from that dispatch table). Returns the new app's id and name, read from HQ's success redirect (/a/<downstream>/apps/view/<new id>/) — which works on a project space whose plan has no REST API access (every space clone-to-new-workspace creates; ace#2551) — and only falls back to a re-list-by-name when the redirect is not a copy into the downstream domain (a failed LINKED copy 302s to the SOURCE app's settings). linked defaults to true (a live linked app eligible for future pulls, not a disconnected one-off copy) — this is what the Connect Interviews per-cohort flow always wants. SECOND, UNRELATED USE — pass the SAME domain for upstream and downstream with linked:false and this becomes HQ's plain "Copy Application": the supported, NON-DESTRUCTIVE way to mint a fresh cc_app_id for a new opportunity. The linked-domain pair + Pro Edition (LITE_RELEASE_MANAGEMENT) requirement binds only the linked:true path. Prefer it over commcare_delete_app -> refresh_deployment -> upload_app_to_hq: it destroys nothing (the prior opportunity keeps working apps, and any per-opp OCS TaskType survives), and because it is a document copy it PRESERVES appearance="acquire" and per-module display_style — the two settings a Nova re-upload wipes (ace#1643) — so the app-hq-settings re-apply step becomes unnecessary. TWO TRAPS on the re-list FALLBACK: (1) `name` MUST be unique in the target domain, because the fallback matches on name; (2) the fallback re-lists via commcare_list_apps (fast since ace#3131, but it is still a second request) — A TIMEOUT OR LIST ERROR DOES NOT MEAN THE POST FAILED, so re-list before retrying or you create a duplicate and break name-based recovery. Live-validated 2026-09-01 on connect-ace-prod (same-domain, linked:false, one Learn + one Deliver app, both then built and released).

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `server` | `z.string` | optional | CommCare HQ cluster to target — e.g. "us" or "eu". Omit to use the default server ACE_HQ_DEFAULT_SERVER. All configured clusters are live at once. |
| `upstream_domain` | `z.string` | **required** | Domain the source app currently lives in (the linked-domain upstream/master). |
| `upstream_app_id` | `z.string` | **required** | The source app's id, to be copied (from commcare_list_apps on the upstream domain). |
| `downstream_domain` | `z.string` | **required** | Domain to copy the app into (the linked-domain downstream). |
| `name` | `z.string` | **required** | Name for the new copy — should include the cohort id per the Connect Interviews naming convention. |
| `linked` | `z.boolean` | optional | Whether the copy stays connected to upstream as a live linked app eligible for future pulls, vs. a disconnected one-off copy. Default true. |
| `build_id` | `z.string` | optional | Specific build/version of the source app to copy. Omit for the latest saved version. |

### `commcare_list_inbound_apis`

List Inbound API configurations on a CommCare HQ domain. POST /a/<domain>/motech/inbound/ with action=paginate. Returns each API's id, name, description, api_url, edit_url. Pro Edition / DATA_FORWARDING required.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `server` | `z.string` | optional | CommCare HQ cluster to target — e.g. "us" or "eu". Omit to use the default server ACE_HQ_DEFAULT_SERVER. All configured clusters are live at once. |
| `domain` | `z.string` | **required** | _—_ |
| `limit` | `z.number` | optional | _—_ |

### `commcare_create_inbound_api`

Create an Inbound API configuration. POST the ConfigurableAPICreateForm to /a/<domain>/motech/inbound/ via CRUDPaginatedViewMixin's action=create. Requires filter_expression_id (UCR FK) and optionally transform_expression_id — these UCR expressions must exist on the domain first (typically pushed via linked_domain in the Connect Interviews flow). Returns new id and name. The Connect Interviews "Session Completion API" + "24 hr Expiry API" are created via this atom in the per-domain bootstrap.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `server` | `z.string` | optional | CommCare HQ cluster to target — e.g. "us" or "eu". Omit to use the default server ACE_HQ_DEFAULT_SERVER. All configured clusters are live at once. |
| `domain` | `z.string` | **required** | _—_ |
| `name` | `z.string` | **required** | _—_ |
| `description` | `z.string` | optional | _—_ |
| `filter_expression_id` | `z.number` | **required** | _—_ |
| `transform_expression_id` | `z.number` | optional | _—_ |
| `backend` | `z.enum` | optional | _—_ |

### `commcare_create_repeater`

Create a Data-Forwarding Repeater on a CommCare HQ domain. POST the GenericRepeaterForm (or BaseExpressionRepeaterForm for *ExpressionRepeater types) to /a/<domain>/motech/forwarding/new/<repeater_type>/. Plain FormRepeater forwards every submission; FormExpressionRepeater applies a UCR filter (configured_filter) and emits a UCR-derived payload (configured_expression) — the Connect Interviews "OCS User Registration" and "Trigger Bot" repeaters use this variant. Pro Edition required (DATA_FORWARDING privilege).

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `server` | `z.string` | optional | CommCare HQ cluster to target — e.g. "us" or "eu". Omit to use the default server ACE_HQ_DEFAULT_SERVER. All configured clusters are live at once. |
| `domain` | `z.string` | **required** | _—_ |
| `repeater_type` | `z.enum` | **required** | _—_ |
| `connection_settings_id` | `z.number` | **required** | FK to a Connection (from commcare_list_connections). |
| `name` | `z.string` | optional | _—_ |
| `request_method` | `z.enum` | optional | _—_ |
| `format` | `z.string` | optional | Payload format slug (e.g. "form_json", "form_xml"). |
| `configured_filter` | `z.record` | optional | UCR filter spec as a JSON object. Required for *ExpressionRepeater types. |
| `configured_expression` | `z.record` | optional | UCR payload-expression spec as a JSON object. Required for POST/PUT *ExpressionRepeater. |
| `url_template` | `z.string` | optional | _—_ |

### `commcare_list_connections`

List Connection settings (motech outbound connections) on a CommCare HQ domain. POST /a/<domain>/motech/conn/ with action=paginate via the CRUDPaginatedView. Returns each connection's id, name, url, notify_addresses, used_by. Gated by privileges.DATA_FORWARDING (Pro Edition) — 404s without it. Used by verifier to confirm "Connect Interviews" and "OCS Interviews Bot" connections exist.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `server` | `z.string` | optional | CommCare HQ cluster to target — e.g. "us" or "eu". Omit to use the default server ACE_HQ_DEFAULT_SERVER. All configured clusters are live at once. |
| `domain` | `z.string` | **required** | _—_ |
| `limit` | `z.number` | optional | _—_ |

### `commcare_create_connection`

Create a Connection (motech outbound connection settings). POST the ConnectionSettingsForm to /a/<domain>/motech/conn/add/ (form-encoded, CSRF-protected). Success redirects to the list view — atom re-lists by name to recover the new id. Auth types per corehq/motech/auth.py: none, basic, digest, bearer, oauth1, oauth2_pwd, oauth2_client, api_key. Pro Edition required (DATA_FORWARDING privilege).

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `server` | `z.string` | optional | CommCare HQ cluster to target — e.g. "us" or "eu". Omit to use the default server ACE_HQ_DEFAULT_SERVER. All configured clusters are live at once. |
| `domain` | `z.string` | **required** | _—_ |
| `name` | `z.string` | **required** | _—_ |
| `url` | `z.string` | **required** | Base URL of the target system (e.g. "https://connect.dimagi.com/"). |
| `auth_type` | `z.enum` | optional | _—_ |
| `username` | `z.string` | optional | _—_ |
| `plaintext_password` | `z.string` | optional | _—_ |
| `client_id` | `z.string` | optional | _—_ |
| `plaintext_client_secret` | `z.string` | optional | _—_ |
| `token_url` | `z.string` | optional | _—_ |
| `notify_addresses_str` | `z.string` | optional | Comma-separated emails for failure notifications. |
| `skip_cert_verify` | `z.boolean` | optional | _—_ |
| `plaintext_custom_headers` | `z.string` | optional | JSON string of custom headers (e.g. '{"Authorization": "Token xyz"}'). |

### `commcare_get_case`

Fetch a single CommCare HQ case by case_id. GET /a/<domain>/api/v0.5/case/<id>/?format=json via Tastypie (API-key auth — CaseResource sets RequirePermissionAuthentication(edit_data) without allow_session_auth). Returns the case's dynamic property bag (commcare-user case has session_completion / last_bot_interaction_date / interaction_validation written by OCS-to-HQ custom action). 404 surfaces as an explicit error.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `server` | `z.string` | optional | CommCare HQ cluster to target — e.g. "us" or "eu". Omit to use the default server ACE_HQ_DEFAULT_SERVER. All configured clusters are live at once. |
| `domain` | `z.string` | **required** | _—_ |
| `case_id` | `z.string` | **required** | _—_ |

### `commcare_find_cases_by_external_id`

Look CommCare HQ cases up by external_id. GET /a/<domain>/api/case/v2/ext/<external_id>/ once per id (Case API v2; API-key auth). This read is backed by the case database, so unlike the v2 list or bulk-fetch reads (Elasticsearch) it does not lag a write. Returns {found: [{external_id, case_id, case_type, case_name, owner_id, closed}], missing: [external_id]}. Pass seed_plan_path (a local copy of 3-commcare/test-seed-plan.md) to check every case the plan creates. That is the Phase 6 pre-boot seed check (ace#3386).

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `server` | `z.string` | optional | CommCare HQ cluster to target — e.g. "us" or "eu". Omit to use the default server ACE_HQ_DEFAULT_SERVER. All configured clusters are live at once. |
| `domain` | `z.string` | **required** | HQ project space |
| `external_ids` | `z.array` | optional | External ids to look up. Give this or seed_plan_path. |
| `seed_plan_path` | `z.string` | optional | Absolute local path of a test-seed-plan.md (e.g. written by drive_read_file writeToPath); every creation row's external_id is checked. |
| `api_key` | `z.string` | optional | An hq-key:<name> reference from commcare_create_api_key (owned by ACE's HQ user). Omit to use ACE's configured key. |

### `commcare_seed_cases`

Create test cases in a CommCare HQ project space over the Case API v2, IDEMPOTENT by external_id: each case is first looked up (GET /a/<domain>/api/case/v2/ext/<external_id>/) and one already in HQ is left alone and reported `existing`. The rest go as POST /a/<domain>/api/case/v2/ with a JSON list of {create: true, case_type, case_name, owner_id, external_id, properties, indices}, at most 100 per request. Parents go first (households before the participants indexed to them), so a child's `parent` index carries the parent's real case_id. A child whose parent is neither in HQ nor created here is `blocked` and never sent. owner_id may be a location id. Property values are strings. Give seed_plan_path (a local copy of 3-commcare/test-seed-plan.md; its CSV creation blocks are read and its update-only blocks are listed as not applied) or an explicit cases list. dry_run plans without writing. Backs the Phase 6 seed step (ace#3386).

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `server` | `z.string` | optional | CommCare HQ cluster to target — e.g. "us" or "eu". Omit to use the default server ACE_HQ_DEFAULT_SERVER. All configured clusters are live at once. |
| `domain` | `z.string` | **required** | HQ project space the cases are created in. |
| `seed_plan_path` | `z.string` | optional | Absolute local path of a test-seed-plan.md. Give this or cases. |
| `cases` | `z.array` | optional | Cases to create. Give this or seed_plan_path. |
| `api_key` | `z.string` | optional | An hq-key:<name> reference from commcare_create_api_key (owned by ACE's HQ user). Omit to use ACE's configured key. |
| `dry_run` | `z.boolean` | optional | Look up and plan the waves; create nothing. |

### `connect_import_payments`

Record payments made to Connect Workers on an opportunity, through Connect's worker-payments import: a CSV (username, payment amount, payment date (yyyy-mm-dd), payment method, payment operator) POSTed as multipart to /a/<org>/opportunity/<opp>/payment_import/ (HTML view, no REST equivalent; @opp_standard_access_required). Connect writes NOTHING unless every row is payable (commcare_connect/opportunity/visit_import.py bulk_update_payments), then sends each paid worker a payment notification and the payment shows on their opportunity, where the worker confirms or disputes it. REAL money records: amounts are in the opportunity's currency. Pass the HOLDING org (the one paying its workers). `username` is the worker's Connect/PersonalID username (labs messaging_playbook_dry_run lists them). Returns {task_id, rows, status: done|errors|pending, errors}: `done` = Connect's status view answered HX-Refresh (finished, no row errors); `errors` = the rows it refused, nothing written; `pending` = still running after ~60 s.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `organization_slug` | `z.string` | **required** | Holding org slug (the org that pays the workers). |
| `opportunity_id` | `z.string` | **required** | Opportunity UUID. |
| `payments` | `z.array` | **required** | One row per payment; all-or-nothing on Connect's side. |

### `commcare_close_cases`

Close CommCare HQ cases by case_id over the Case API v2: POST /a/<domain>/api/case/v2/ with a JSON list of {create: false, case_id, close: true}, at most 100 per request (API-key auth, same as commcare_seed_cases). HQ refuses the whole request when any id is not a case in the domain, so nothing is half-closed; closing a closed case is a no-op. Returns {closed: [case_id], form_ids}. A closed case leaves every Formplayer case list on its next sync. Use: resetting a demo worker whose HQ mobile user keeps its cases across opportunities in the same space (Connect links ONE HQ user per (worker, domain) — commcare_connect/users/helpers.py create_hq_user_and_link — so a fresh opportunity on a copied Deliver app still lists the old cases). GUARDED like commcare_delete_app: refuses any domain other than ACE_HQ_DOMAIN unless allow_foreign_domain names that exact domain.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `server` | `z.string` | optional | CommCare HQ cluster to target — e.g. "us" or "eu". Omit to use the default server ACE_HQ_DEFAULT_SERVER. All configured clusters are live at once. |
| `domain` | `z.string` | **required** | HQ project space the cases live in. |
| `case_ids` | `z.array` | **required** | Case ids to close (e.g. the `select` values of a connect_web case-list screen). |
| `api_key` | `z.string` | optional | An hq-key:<name> reference from commcare_create_api_key (owned by ACE's HQ user). Omit to use ACE's configured key. |
| `allow_foreign_domain` | `z.string` | optional | Escape hatch for closing cases outside ACE_HQ_DOMAIN. Must equal `domain` EXACTLY, as on commcare_delete_app. |

### `commcare_list_users`

List mobile workers (CommCareUser) in a CommCare HQ domain. GET /a/<domain>/api/v0.5/user/ via Tastypie (API key auth). Supports standard Tastypie pagination (limit/offset) and group filter. Returns each user's id, username, basic profile, and the full user_data dict (including custom fields like cohort_id). Used by verifier to confirm cohort_id is set on the right FLWs.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `server` | `z.string` | optional | CommCare HQ cluster to target — e.g. "us" or "eu". Omit to use the default server ACE_HQ_DEFAULT_SERVER. All configured clusters are live at once. |
| `domain` | `z.string` | **required** | _—_ |
| `limit` | `z.number` | optional | _—_ |
| `offset` | `z.number` | optional | _—_ |
| `group` | `z.string` | optional | _—_ |

### `commcare_invite_web_user`

Invite a WEB user (a Dimagi teammate / reviewer, not a mobile worker) to a CommCare HQ domain, or bring an existing member up to the right role. POSTs the live InviteWebUserView form at /a/<domain>/settings/users/web/invite/ and proves the result by read-back. IDEMPOTENT: an email that is already a member or already invited returns already-member / invite-pending rather than erroring. IMPORTANT — role, not membership: the default role is "App Editor" because HQ stock "Read Only" lacks view_apps, so a Read Only member gets a bare 403 on every app link ACE shares while the releases page still renders (looks like it mostly works). An existing member on a DIFFERENT role is reconciled through the edit page, re-posting the whole live form so per-project custom-data fields are not dropped. Role labels are resolved against the live select and an unknown label fails loud with the available list. Backs skills/share-run-access.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `server` | `z.string` | optional | CommCare HQ cluster to target — e.g. "us" or "eu". Omit to use the default server ACE_HQ_DEFAULT_SERVER. All configured clusters are live at once. |
| `domain` | `z.string` | **required** | HQ project space, e.g. connect-ace-prod |
| `email` | `z.string` | **required** | Email address of the person to invite. |
| `role` | `z.string` | optional | Role LABEL as HQ renders it. Defaults to "App Editor" — do not set "Read Only" for reviewers who need app links (ace#905). |

### `commcare_get_user`

Fetch a single CommCare HQ mobile worker by id. GET /a/<domain>/api/v0.5/user/<user_id>/. Returns the full record including user_data.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `server` | `z.string` | optional | CommCare HQ cluster to target — e.g. "us" or "eu". Omit to use the default server ACE_HQ_DEFAULT_SERVER. All configured clusters are live at once. |
| `domain` | `z.string` | **required** | _—_ |
| `user_id` | `z.string` | **required** | _—_ |

### `commcare_update_user_field`

Set a single custom-user-data field on a mobile worker. Implemented as GET → mutate user_data → PUT (v0_5 CommCareUserResource exposes PUT but not PATCH, so we PUT the merged user_data). Pass value=null to clear the field. Used by per-FLW cohort_id assignment after Learn completion.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `server` | `z.string` | optional | CommCare HQ cluster to target — e.g. "us" or "eu". Omit to use the default server ACE_HQ_DEFAULT_SERVER. All configured clusters are live at once. |
| `domain` | `z.string` | **required** | _—_ |
| `user_id` | `z.string` | **required** | _—_ |
| `field_slug` | `z.string` | **required** | User-data field slug (e.g. "cohort_id"). |
| `value` | `z.union` | **required** | New value, or null to clear. |

### `commcare_list_location_types`

List the project space's Organization Levels (LocationType) — code, name, parent, and the two case-sharing flags (shares_cases = "owns cases", view_descendants = "view child data"). GET /a/<domain>/api/v0.5/location_type/ via Tastypie (API-key auth; read-only — HQ offers no write API for levels). Needs the space's LOCATIONS + API_ACCESS privileges and the key owner's Edit Locations + Access APIs permissions; a bare 401/403 can mean any of the four. Use before commcare_set_location_types and to verify it.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `server` | `z.string` | optional | CommCare HQ cluster to target — e.g. "us" or "eu". Omit to use the default server ACE_HQ_DEFAULT_SERVER. All configured clusters are live at once. |
| `domain` | `z.string` | **required** | HQ project space |

### `commcare_set_location_types`

Create or amend Organization Levels (the part of location-based case sharing Nova and HQ's REST API cannot write) by posting the Organization Levels page form. HQ's POST is a FULL REPLACE — a level missing from the payload is deleted — so this reads the levels the page already renders, adds/amends only the ones you name (identity = `code`), round-trips every other level untouched, posts, then PROVES the result with a fresh REST read and returns any `problems`. Map from Nova's per-level caseFlow: ownsCases → owns_cases; descendantCases all|down-to → view_descendants (+ view_descendants_down_to_code). Needs domain-admin on the space and its LOCATIONS privilege. Use dry_run first on any shared space. Not yet live-validated (2026-10-14): the read-back is the safety net.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `server` | `z.string` | optional | CommCare HQ cluster to target — e.g. "us" or "eu". Omit to use the default server ACE_HQ_DEFAULT_SERVER. All configured clusters are live at once. |
| `domain` | `z.string` | **required** | HQ project space |
| `levels` | `z.array` | **required** | Levels to add or amend, identified by code. Levels already on the space and not named here are left untouched. |
| `dry_run` | `z.boolean` | optional | Read the page and return what would be created/amended/preserved without posting. |

### `commcare_list_locations`

List active places on a project space. GET /a/<domain>/api/v0.6/location/ via Tastypie (API-key auth; archived places are not returned). Optional filters location_type_code and parent_location_id. Use to confirm Nova's upload_app_to_hq pushed the places, and to get the location_id values commcare_assign_user_locations needs.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `server` | `z.string` | optional | CommCare HQ cluster to target — e.g. "us" or "eu". Omit to use the default server ACE_HQ_DEFAULT_SERVER. All configured clusters are live at once. |
| `domain` | `z.string` | **required** | HQ project space |
| `location_type_code` | `z.string` | optional | _—_ |
| `parent_location_id` | `z.string` | optional | _—_ |

### `commcare_assign_user_locations`

Assign a mobile worker to places — what makes HQ hand the worker commcare_primary_case_sharing_id and deliver the cases those places own. PUT /a/<domain>/api/v0.5/user/<id>/ with primary_location + locations together (HQ rejects one without the other; the primary is added to the list if missing), then re-reads the user and throws if HQ disagrees. Nova's provision_workers already does this for the accounts IT creates; use this for workers it did not create (e.g. Connect-provisioned FLWs). commcare_update_user_field does not touch assignments, so the two compose.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `server` | `z.string` | optional | CommCare HQ cluster to target — e.g. "us" or "eu". Omit to use the default server ACE_HQ_DEFAULT_SERVER. All configured clusters are live at once. |
| `domain` | `z.string` | **required** | _—_ |
| `user_id` | `z.string` | **required** | CommCare user id (the `id` from commcare_list_users). |
| `primary_location_id` | `z.string` | **required** | HQ location_id of the primary place. |
| `location_ids` | `z.array` | optional | All assigned places; the primary is included automatically. |

### `commcare_get_lookup_table_rows`

Get rows of a CommCare HQ lookup table. GET /a/<domain>/api/v0.5/lookup_table_item/ via Tastypie (API key auth). Tastypie returns rows for the whole domain in pages of 20 (no table filter); this atom reads every page and client-side filters by data_type_id resolved from the supplied tag or UUID (ace#2853: reading page one only made new tables look empty). Returns each row's fields as a flat map (column → first field_value).

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `server` | `z.string` | optional | CommCare HQ cluster to target — e.g. "us" or "eu". Omit to use the default server ACE_HQ_DEFAULT_SERVER. All configured clusters are live at once. |
| `domain` | `z.string` | **required** | _—_ |
| `table_id_or_tag` | `z.string` | **required** | Either a 32-hex table UUID or the human-readable tag (e.g. "interview_schedule"). |

### `commcare_lookup_table_append_rows`

Append rows to a CommCare HQ lookup table. POST /a/<domain>/api/lookup_table_item/v2/ once per row (no list POST; v2 returns the created row so its id is known — v0.5 answers 201 with no id). Each row is a flat field_name→string-value map, wrapped into HQ's field_list shape. Fails loud: a 2xx with no id, or a returned id missing from the table on read-back, throws (naming rows already written) — so on success row_ids.length equals rows.length. Used by the cohort-create skill to populate interview_schedule rows for a new cohort.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `server` | `z.string` | optional | CommCare HQ cluster to target — e.g. "us" or "eu". Omit to use the default server ACE_HQ_DEFAULT_SERVER. All configured clusters are live at once. |
| `domain` | `z.string` | **required** | _—_ |
| `table_id_or_tag` | `z.string` | **required** | _—_ |
| `rows` | `z.array` | **required** | List of flat row maps: each {field_name: value}. |
| `item_attributes` | `z.record` | optional | _—_ |

### `commcare_link_domains`

Set up a linked-project-spaces relationship: upstream (master) → downstream. Required before linked-app push / linked content sync. POST /a/<upstream>/linked_domain/service/ via the jQuery-RMI protocol (corehq/util/jqueryrmi.py + corehq/apps/linked_domain/views.py:DomainLinkRMIView.create_domain_link). Caller must have access in both domains. Pro Edition is required for the LITE_RELEASE_MANAGEMENT privilege that backs linked spaces — without it, the call may succeed structurally but content-push operations downstream will fail.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `server` | `z.string` | optional | CommCare HQ cluster to target — e.g. "us" or "eu". Omit to use the default server ACE_HQ_DEFAULT_SERVER. All configured clusters are live at once. |
| `upstream_domain` | `z.string` | **required** | Master domain slug (must have access). |
| `downstream_domain` | `z.string` | **required** | Downstream domain slug to attach (must also have access). |

### `commcare_make_build`

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `server` | `z.string` | optional | CommCare HQ cluster to target — e.g. "us" or "eu". Omit to use the default server ACE_HQ_DEFAULT_SERVER. All configured clusters are live at once. |
| `domain` | `z.string` | **required** | _—_ |
| `app_id` | `z.string` | **required** | _—_ |
| `comment` | `z.string` | optional | _—_ |

### `commcare_release_build`

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `server` | `z.string` | optional | CommCare HQ cluster to target — e.g. "us" or "eu". Omit to use the default server ACE_HQ_DEFAULT_SERVER. All configured clusters are live at once. |
| `domain` | `z.string` | **required** | _—_ |
| `app_id` | `z.string` | **required** | _—_ |
| `build_id` | `z.string` | **required** | _—_ |

### `commcare_download_ccz`

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `server` | `z.string` | optional | CommCare HQ cluster to target — e.g. "us" or "eu". Omit to use the default server ACE_HQ_DEFAULT_SERVER. All configured clusters are live at once. |
| `domain` | `z.string` | **required** | _—_ |
| `app_id` | `z.string` | **required** | _—_ |
| `build_id` | `z.string` | optional | _—_ |
| `include_multimedia` | `z.boolean` | optional | If true, request the full CCZ with multimedia binaries inlined under commcare/multimedia/...; default false returns the lite manifest-only response. |
| `write_to_path` | `z.string` | optional | If set, write the CCZ bytes to this local path and return `ccz_written_to` INSTEAD of `ccz_base64` — keeps the (multi-MB) base64 blob out of the model context. The `connect_markers` + `projected_connect_state` projection is still returned. Mirrors `commcare_validate_ccz`'s `ccz_path` so the download → install-sim chain (`app-release-qa`) never round-trips base64: `download_ccz(write_to_path=X)` then `validate_ccz(ccz_path=X)`. The 25 MB base64 cap does not apply when set. |

### `commcare_validate_ccz`

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `server` | `z.string` | optional | CommCare HQ cluster to target — e.g. "us" or "eu". Omit to use the default server ACE_HQ_DEFAULT_SERVER. All configured clusters are live at once. |
| `ccz_path` | `z.string` | optional | Local filesystem path to the CCZ. Preferred — avoids round-tripping ~10KB of base64 through the model context. Exactly one of `ccz_path` or `ccz_base64` must be supplied. |
| `ccz_base64` | `z.string` | optional | Base64-encoded CCZ bytes. Use when chaining directly from `commcare_download_ccz` without writing to disk. Exactly one of `ccz_path` or `ccz_base64` must be supplied. |
| `mode` | `z.enum` | optional | `validate` (default; fast, parser-class only) vs `play` (slow, catches runtime-binding defects like the bednet `entity_id` class). Use `play` as the authoritative Phase 3 install-time gate. |
| `entry_path` | `z.array` | optional | `play` mode only. Menu positions AS DISPLAYED to navigate to a form (default `[0, 0]` = first root item → first form) — not HQ module indices: child modules nest inside their parent menu, so the two diverge (ace#2784). For nested menus give the position inside each submenu (`[0, 2, 0]`). The resolved suite command comes back as `command_id`; a path that lands on no command returns `skipped`/`entry-path-unresolved` naming what the menu lists. Invoke once per form to cover every form-init. |
| `user_data` | `z.record` | optional | `play` mode only. Custom user data (`#user/<key>`) for the synthetic restore user (ace#2989). Every `session/user/data/<key>` the CCZ reads is seeded with an empty string by default; entries here override or add. The CLI evaluates menu `relevant=` (`MenuLoader.menuIsRelevant`), so role-gated menus are only visible under that value: walk each role branch with its own call, `entry_path` counted as that role sees the menu. Echoed as `seeded_user_data`. |
| `timeout_ms` | `z.number` | optional | Spawn timeout. validate default 60000ms; play default 30000ms. |

### `commcare_patch_xform`

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `server` | `z.string` | optional | CommCare HQ cluster to target — e.g. "us" or "eu". Omit to use the default server ACE_HQ_DEFAULT_SERVER. All configured clusters are live at once. |
| `domain` | `z.string` | **required** | _—_ |
| `app_id` | `z.string` | **required** | _—_ |
| `form_unique_id` | `z.string` | **required** | _—_ |
| `new_xform_xml` | `z.string` | optional | Inline XForm XML (mutually exclusive with new_xform_xml_path). |
| `new_xform_xml_path` | `z.string` | optional | Local path to the XForm XML file (mutually exclusive with new_xform_xml). Use this for large patched XML that blows past tool-call arg-size limits. |
| `sha1` | `z.string` | optional | Optional concurrency token; CCHQ rejects with XformConflictError on mismatch. |

### `commcare_upload_multimedia`

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `server` | `z.string` | optional | CommCare HQ cluster to target — e.g. "us" or "eu". Omit to use the default server ACE_HQ_DEFAULT_SERVER. All configured clusters are live at once. |
| `domain` | `z.string` | **required** | _—_ |
| `app_id` | `z.string` | **required** | _—_ |
| `media_path` | `z.string` | **required** | _—_ |
| `file_bytes_base64` | `z.string` | optional | Asset bytes, base64-encoded (mutually exclusive with file_bytes_path). |
| `file_bytes_path` | `z.string` | optional | Local path to the binary payload (mutually exclusive with file_bytes_base64). Use this for typical-sized PNGs that blow past tool-call arg-size limits. |
| `content_type` | `z.string` | **required** | _—_ |

### `commcare_get_form_source`

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `server` | `z.string` | optional | CommCare HQ cluster to target — e.g. "us" or "eu". Omit to use the default server ACE_HQ_DEFAULT_SERVER. All configured clusters are live at once. |
| `domain` | `z.string` | **required** | _—_ |
| `app_id` | `z.string` | **required** | _—_ |
| `form_unique_id` | `z.string` | **required** | _—_ |
| `write_to_path` | `z.string` | optional | If set, write the XForm XML to this absolute local path and return `xform_xml_written_to` INSTEAD of `xform_xml` — the source never enters the model context, at any form size. `sha1` (the `commcare_patch_xform` concurrency token) and `total_length` are still returned inline. PREFER THIS whenever the bytes are headed back into `commcare_patch_xform`: paired with that atom's `new_xform_xml_path` the round trip is path-to-path — `get_form_source(write_to_path=X)` then patch X on disk then `patch_xform(new_xform_xml_path=X)` — which costs zero context AND removes the transcription-fidelity risk of the model re-emitting ~30 KB of XML verbatim, where one mis-copied character corrupts a live form (ace#1795). The 40,000-char inline cap does not apply when this is set. Missing parent directories are created. Mirrors `commcare_download_ccz`'s `write_to_path`. |

### `commcare_set_menu_display`

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `server` | `z.string` | optional | CommCare HQ cluster to target — e.g. "us" or "eu". Omit to use the default server ACE_HQ_DEFAULT_SERVER. All configured clusters are live at once. |
| `domain` | `z.string` | **required** | _—_ |
| `app_id` | `z.string` | **required** | _—_ |
| `module_unique_id` | `z.string` | **required** | _—_ |
| `display_style` | `z.enum` | optional | Menu display style; defaults to "grid". |

### `commcare_set_app_menu_display`

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `server` | `z.string` | optional | CommCare HQ cluster to target — e.g. "us" or "eu". Omit to use the default server ACE_HQ_DEFAULT_SERVER. All configured clusters are live at once. |
| `domain` | `z.string` | **required** | _—_ |
| `app_id` | `z.string` | **required** | _—_ |
| `use_grid_menus` | `z.boolean` | optional | App-root "Modules Menu Display": true = grid, false = list. Defaults to true. |
| `grid_form_menus` | `z.enum` | optional | App-level "Forms Menu Display". Defaults to "some", which is what makes per-module display_style="grid" (commcare_set_menu_display) take effect in the generated suite; at "none" per-module grid settings are inert. |

### `connect_preflight_learn_app_user`

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `hq_domain` | `z.string` | **required** | HQ project space slug (e.g. `connect-ace-prod`). Same value that flows through `connect_create_opportunity` as `learn_app.cc_domain` / `deliver_app.cc_domain`. |
| `connect_username` | `z.string` | optional | ConnectID username for the FLW about to claim the opp. Optional — when omitted, the probe still validates API-key auth + domain reachability (catches the most common auth/domain failure modes at near-zero cost). Supply when you have the username in hand to additionally screen for already-linked-to-different-connect-username conflicts. |
| `api_key` | `z.string` | **required** | CCHQ REST API key. Accepts `${VAR}` syntax (same convention as `connect_create_opportunity.learn_app.api_key`); typically called as `${ACE_HQ_API_KEY}`. |
| `hq_username` | `z.string` | **required** | CCHQ username the API key belongs to. Typically `${ACE_HQ_USERNAME}`. |
| `base_url` | `z.string` | optional | Override CCHQ base URL. Defaults to https://www.commcarehq.org. |

### `commcare_preflight_connect_ready_space`

Check that a CommCare HQ project space is Connect-ready before an opportunity is created on its apps (ace#3315). Three checks: (1) HQ's commcare_connect feature flag (off → every worker's Start shows "Failed to start learning"); (2) the DATA_FORWARDING privilege (Pro/Advanced/Enterprise; without it HQ forwards no forms); (3) a Connect form forwarder — a connection to https://connect.dimagi.com/api/receiver/ used by Data Forwarding (without it no Learn or Deliver form reaches Connect). Returns {ready, checks: {connect_flag, data_forwarding, connect_forwarder} each {state: ok|missing|unknown, evidence}, not_ready[], blocker}. `unknown` is never ready. Creates nothing: the flag probe POSTs a user with a profile that cannot exist, which HQ refuses before creating. Residual: no atom reads repeaters, so (3) accepts a Data-Forwarding-used connection to the receiver without confirming it is a ConnectFormRepeater.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `server` | `z.string` | optional | CommCare HQ cluster to target — e.g. "us" or "eu". Omit to use the default server ACE_HQ_DEFAULT_SERVER. All configured clusters are live at once. |
| `domain` | `z.string` | **required** | HQ project space slug the opportunity's Learn/Deliver apps live in (learn_app.cc_domain / deliver_app.cc_domain). |
| `api_key` | `z.string` | optional | Override the cluster's API key for the flag probe: an `hq-key:<name>` reference or `${VAR}`. Omit to use the registry key for `server`. |

## ace-ocs

Source: `mcp/ocs-server.ts` — 39 atoms

### `ocs_clone_chatbot`

Clone an OCS chatbot from a template. Returns the new experiment_id, public_id, and pipeline_id.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `template_id` | `z.number` | **required** | _—_ |
| `new_name` | `z.string` | **required** | _—_ |

### `ocs_create_chatbot`

Create a brand-new OCS chatbot from scratch (not by cloning). POST /a/<team>/chatbots/new/ via the CSRF-protected ChatbotForm (apps/chatbots/views.py:CreateChatbot, apps/chatbots/forms.py:ChatbotForm — fields: name + optional description). On success, OCS auto-creates a default Pipeline with the team's first LLM provider and 302-redirects to /edit/. Returns { experiment_id, pipeline_id }. Does NOT create channels — caller follows up with createEmbeddedWidgetChannel if needed. Used by the ACE Interviews stub bot template build where the bot is the *clone source*, so channels are added on clones, not the source.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `name` | `z.string` | **required** | _—_ |
| `description` | `z.string` | optional | _—_ |

### `ocs_link_action_to_node`

Link a Custom Action operation to a pipeline node. GET/POST /a/<team>/pipelines/data/<pipeline_id>/ — appends "<custom_action_id>:<operation_id>" to the target node's data.params.custom_actions array. String format verified against apps/custom_actions/form_utils.py:make_model_id. Idempotent: skips if the model_id is already present. Typically the target node is an LLMResponseWithPrompt.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `pipeline_id` | `z.number` | **required** | _—_ |
| `node_id` | `z.string` | **required** | _—_ |
| `custom_action_id` | `z.number` | **required** | From `ocs_add_custom_action`. |
| `operation_id` | `z.string` | **required** | The operationId within the custom action's api_schema (e.g. "postSessionCompletion"). |

### `ocs_add_custom_action`

Create an OCS Custom Action (an OpenAPI-driven external tool the LLM can call). POST /a/<team>/actions/new/ via the CSRF-protected CustomActionForm (apps/custom_actions/forms.py + views.py:CreateCustomAction). The api_schema field takes an OpenAPI 3.x schema as a JSON or YAML string — operationIds within the schema become the action's allowed_operations. Returns action_id, found by scraping /a/<team>/actions/ for the row whose name matches (the create view 302s to the team-manage page without including the new id in the Location). For Connect Interviews this is how the bot posts session_completion or 24hr-expiry back to HQ's Inbound API.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `name` | `z.string` | **required** | _—_ |
| `server_url` | `z.string` | **required** | Base URL of the target API (e.g. https://www.commcarehq.org). |
| `api_schema` | `z.string` | **required** | OpenAPI 3.x schema as JSON or YAML string. operationIds become the action's allowed_operations. |
| `description` | `z.string` | optional | _—_ |
| `prompt` | `z.string` | optional | Additional instructions to the LLM about how to use this action. |
| `healthcheck_path` | `z.string` | optional | Optional health endpoint path; auto-detected from schema if omitted. |

### `ocs_add_chatbot_event`

Attach a timeout-trigger event to a chatbot. POST /a/<team>/chatbots/<experiment_id>/events/timeout/new/ via the combined _create_event_view (apps/events/views.py) which takes THREE forms in one POST: TimeoutTriggerForm (delay seconds, total_num_triggers, trigger_from_first_message), EventActionForm (action_type), and a per-action-type params form. Returns {ok: true} — the view does NOT expose the new trigger ID in the response (caller must re-list events if they need it). NOTE: OCS events CANNOT directly fire custom actions; action_type must be one of {log, send_message_to_bot, end_conversation, schedule_trigger, pipeline_start}. The Connect Interviews "24hr fires custom action" pattern requires action_type=pipeline_start pointing at a secondary pipeline that contains the custom action.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `experiment_id` | `z.number` | **required** | _—_ |
| `delay_seconds` | `z.number` | **required** | Wait time before triggering, in seconds. 86400 = 24 hours. |
| `total_num_triggers` | `z.number` | optional | Number of times to fire (default 1). |
| `trigger_from_first_message` | `z.boolean` | optional | Trigger relative to the first message vs. last interaction (default false = last). |
| `action_type` | `z.enum` | **required** | _—_ |
| `action_params` | `z.record` | optional | Action-type-specific params: pipeline_start needs {pipeline_id, input_type}; send_message_to_bot needs {message_to_bot}; schedule_trigger needs many; log/end_conversation need none. |

### `ocs_add_pipeline_node`

Add a node to a chatbot's pipeline graph. GET-mutate-POST the pipeline JSON at /a/<team>/pipelines/data/<pipeline_id>/ — same shape as the existing LLM-patch atoms. Supports splice-into-existing-edge: pass `disconnect_edge: {source:A, target:B}` + `connect_from: A` + `connect_to: B` to turn A→B into A→new→B (the typical pattern for inserting Router or Python nodes between Start and the default LLM). `node_id` is auto-generated as `<node_type>-<5hex>` (matching OCS UI convention) if omitted. Returns the chosen `node_id`. Server-side validation errors surface as PipelineValidationError.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `pipeline_id` | `z.number` | **required** | _—_ |
| `node_type` | `z.string` | **required** | OCS data.type value — e.g. "DynamicRouterNode", "PythonNode", "LLMResponseWithPrompt", "StartNode", "EndNode". |
| `node_id` | `z.string` | optional | Explicit node id; auto-generated if omitted. |
| `position` | `z.object` | optional | _—_ |
| `params` | `z.record` | optional | Node-specific config blob, passed through into data.params verbatim. |
| `connect_from` | `z.string` | optional | Existing node id; if set, creates edge connect_from→new_node. |
| `connect_to` | `z.string` | optional | Existing node id; if set, creates edge new_node→connect_to. |
| `disconnect_edge` | `z.object` | optional | Optional edge to remove before adding new wiring. Use with connect_from + connect_to to splice in. |

### `ocs_set_chatbot_system_prompt`

Update the LLMResponseWithPrompt node's prompt field for this chatbot. NOTE: when also changing collection_index_ids in the same operator-visible step, prefer ocs_set_chatbot_pipeline — it does both updates in a single transactional save and avoids the cross-field validation chicken-and-egg (e.g. setting a prompt with `{collection_index_summaries}` when no collections are attached, or vice versa).

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `experiment_id` | `z.number` | **required** | _—_ |
| `prompt` | `z.string` | **required** | _—_ |

### `ocs_set_chatbot_pipeline`

Transactional update of the LLMResponseWithPrompt node's params: prompt + collections + tools + source material in one save. Any field omitted is preserved from the existing pipeline. OCS cross-field rule (verified 2026-04-28): the FINAL prompt must contain `{collection_index_summaries}` iff FINAL collection_index_ids.length >= 2. Pre-flight raises a typed error in either violation direction. Use this when changing both prompt and collections together; use the focused atoms when only changing one.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `experiment_id` | `z.number` | **required** | _—_ |
| `prompt` | `z.string` | optional | _—_ |
| `collection_index_ids` | `z.array` | optional | _—_ |
| `max_results` | `z.number` | optional | _—_ |
| `generate_citations` | `z.boolean` | optional | _—_ |
| `source_material_id` | `z.number` | optional | _—_ |
| `tools` | `z.array` | optional | _—_ |
| `custom_actions` | `z.array` | optional | _—_ |
| `built_in_tools` | `z.array` | optional | _—_ |
| `mcp_tools` | `z.array` | optional | _—_ |

### `ocs_create_collection`

Create a new Collection (RAG knowledge base) in OCS. For indexed collections (is_index=true), llm_provider and embedding_model are required — defaults from OCS_LLM_PROVIDER_ID and OCS_EMBEDDING_MODEL_ID env vars.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `name` | `z.string` | **required** | _—_ |
| `summary` | `z.string` | **required** | _—_ |
| `is_index` | `z.boolean` | **required** | _—_ |
| `is_remote_index` | `z.boolean` | **required** | _—_ |
| `llm_provider` | `z.number` | optional | LLM provider ID. Defaults to OCS_LLM_PROVIDER_ID env var. |
| `embedding_model` | `z.number` | optional | Embedding model ID. Defaults to OCS_EMBEDDING_MODEL_ID env var. |

### `ocs_upload_collection_files`

Upload files to an existing Collection. Each file MUST supply EXACTLY ONE source: `file_path` (local filesystem path — MCP reads + base64-encodes server-side, preferred for any payload >1KB) OR `content` (caller-supplied base64 — legacy inline mode, only sensible for tiny strings). Mixing both, or supplying neither, fails fast. The file_path mode exists because emitting megabytes of base64 in the tool_use input wedges model generation (stream-idle timeout) — class-level preventer for the 2026-05-19 Phase 5 wedge (`docs/learnings/2026-05-19-ocs-upload-b64-context-wedge.md`). For files that live on Drive, `drive_download_binary` to a tmp path first, then pass that as `file_path` — keeps the b64 entirely out of agent context. Files will be chunked and embedded asynchronously. chunk_size and chunk_overlap are optional (default 800/400, matching the upstream NM Bot collection).

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `collection_id` | `z.number` | **required** | _—_ |
| `files` | `z.array` | **required** | _—_ |
| `chunk_size` | `z.number` | optional | Chunk size in tokens. Default 800. |
| `chunk_overlap` | `z.number` | optional | Chunk overlap in tokens. Must be < chunk_size. Default 400. |

### `ocs_wait_for_collection_indexing`

Poll until the specified files in a Collection have been indexed (chunked + embedded). Pass the file_ids returned by ocs_upload_collection_files.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `collection_id` | `z.number` | **required** | _—_ |
| `file_ids` | `z.array` | **required** | _—_ |
| `timeout_sec` | `z.number` | optional | _—_ |

### `ocs_attach_knowledge`

Attach one or more Collections to a chatbot's retriever node. OCS cross-field rule (verified 2026-04-28 via live probe): the prompt MUST contain `{collection_index_summaries}` if and only if `collection_index_ids.length >= 2`. Single or zero collections must NOT include the variable; multiple collections MUST include it. The MCP pre-flights both directions and fails fast with a typed PipelineValidationError if the bot's current prompt + your new collections list would violate it. Fix by either adjusting the prompt (via ocs_set_chatbot_system_prompt) or attaching a different number of collections. For atomic prompt+collections changes, prefer ocs_set_chatbot_pipeline.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `experiment_id` | `z.number` | **required** | _—_ |
| `collection_index_ids` | `z.array` | **required** | _—_ |
| `max_results` | `z.number` | optional | _—_ |
| `generate_citations` | `z.boolean` | optional | _—_ |

### `ocs_set_chatbot_tools`

Configure the chatbot's tools, custom actions, built-in tools, and MCP tools.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `experiment_id` | `z.number` | **required** | _—_ |
| `tools` | `z.array` | optional | _—_ |
| `custom_actions` | `z.array` | optional | _—_ |
| `built_in_tools` | `z.array` | optional | _—_ |
| `mcp_tools` | `z.array` | optional | _—_ |

### `ocs_set_source_material`

Point a chatbot's legacy SourceMaterial FK at a specific row. Use null to clear.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `experiment_id` | `z.number` | **required** | _—_ |
| `source_material_id` | `z.number` | optional | _—_ |

### `ocs_publish_chatbot_version`

Publish a new default version of a chatbot. Returns the version that is the DEFAULT (published) one AFTER this call — read back from the API, not the number the bot carried before it (ace#1828) and not the working/next counter (ace#891). `source` names which read answered: `api` (authoritative) or `home-page-badge` (a page scrape, used only when the API could not answer, and known to lag the publish it describes). `task_id` is always the string "none" — it is present on a publish that did real work, so it is not a signal that anything happened.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `experiment_id` | `z.number` | **required** | _—_ |
| `description` | `z.string` | **required** | _—_ |

### `ocs_get_chatbot_embed_info`

Fetch the public_id and embed_key needed to render the OCS widget, plus public_url: the chatbot's public-link page (https://<ocs>/c/<token>/), or null when it has no public-link channel yet (create one with ocs_ensure_public_link).

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `experiment_id` | `z.number` | **required** | _—_ |

### `ocs_set_chatbot_description`

Set a chatbot's description — the line OCS shows under the chatbot's name on its public-link page (ace#3045; clones otherwise inherit the golden template's "Created after LLM provider was added."). Set it BEFORE ocs_publish_chatbot_version: the public page shows the PUBLISHED version's description. Round-trips OCS's whole-form settings save, resending every other field unchanged, then re-reads the form and throws if the description did not land or any other field moved. Refuses on a chatbot with a voice provider (its synthetic_voice is client-rendered and would be cleared).

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `experiment_id` | `z.number` | **required** | _—_ |
| `description` | `z.string` | **required** | _—_ |

### `ocs_ensure_public_link`

Ensure the chatbot has an ENABLED "Public link" channel and return its URL (https://<ocs>/c/<widget_token>/) — the anonymous chat page to hand reviewers, LLOs and FLWs. This REPLACES the legacy /a/<team>/chatbots/<public_id>/start/ page, which OCS is removing (dimagi/open-chat-studio#4209, #4792). The page serves the PUBLISHED version only, so call it AFTER ocs_publish_chatbot_version. Idempotent: OCS allows one public link per chatbot, so an existing one is returned (created: false). The enabled state is read back from the channel edit-dialog; a disabled or unreadable channel throws PublicLinkChannelError. welcome_message is shown above the composer before the visitor types (one message; newlines split it into several); starter_questions become tap-to-send buttons. Both only apply when the channel is CREATED.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `experiment_id` | `z.number` | **required** | _—_ |
| `welcome_message` | `z.string` | optional | Greeting shown before the visitor types. Applied only when the channel is created. |
| `starter_questions` | `z.array` | optional | Tap-to-send first questions. Applied only when the channel is created. |

### `ocs_delete_chatbot`

Delete a chatbot (user-visible effect: the chatbot disappears from listings; mechanism is OCS setting is_archived=True server-side). SAFE PER-OPP: each ACE clone has its own Experiment row, so deleting one clone does not affect the golden template or other opps. CRITICAL — callers MUST exclude OCS_GOLDEN_TEMPLATE_ID from the set of ids passed to this atom; the atom itself has no concept of "template" and will delete any experiment_id given. The /ace:sweep ocs flow enforces this exclusion. Routes through Playwright to /a/<team>/chatbots/<pk>/delete/ (POST, returns 302 HTMX HX-Redirect). No REST equivalent.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `experiment_id` | `z.number` | **required** | _—_ |

### `ocs_get_chatbot_pipeline_id`

Resolve an experiment_id (integer chatbot id) to its working-version pipeline_id (integer). The OCS REST `/api/experiments/<id>/` response omits pipeline_id by design; this atom scrapes it from the pipeline-builder HTML (`SiteJS.pipeline.renderPipeline("#pipelineBuilder", "<team>", <pipeline_id>)`) via Playwright and caches the result per experiment_id. Used by /ace:sweep ocs to pair each orphan chatbot with its per-opp Pipeline row before deletion — without this, deleting an orphan chatbot leaves its Pipeline as a zombie row on the team (is_archived=False, no parent chatbot in the live listing). Returns `{ pipeline_id: number }`.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `experiment_id` | `z.number` | **required** | _—_ |

### `ocs_delete_pipeline`

Delete a pipeline (sets is_archived=True server-side). SAFE PER-OPP: when ACE clones a chatbot, Pipeline.create_new_version(is_copy=True) deep-clones the Pipeline row + its nodes — each clone has its own pipeline. Deleting the pipeline does NOT cascade-delete its referenced Collections — those need separate ocs_delete_collection calls. Routes through Playwright to /a/<team>/pipelines/<pk>/delete/ (HTTP DELETE method on Django View.delete(); returns 200 empty body).

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `pipeline_id` | `z.number` | **required** | _—_ |

### `ocs_delete_collection`

Delete a collection (calls Collection.archive() server-side — sets is_archived=True AND triggers delete_document_source_task to async-purge underlying File rows + object-storage blobs + FileChunkEmbedding vectors; the user-visible effect is full deletion). SAFE PER-OPP for collections created fresh by Phase 5 (those are not shared). CRITICAL — callers MUST exclude OCS_GOLDEN_TEMPLATE_COLLECTION_ID (the collection referenced by every cloned pipeline; typically id 350) from the set of ids passed to this atom. Deleting the template collection would break every clone's RAG retrieval. The /ace:sweep ocs flow enforces this exclusion. Routes through Playwright to /a/<team>/documents/collection/<pk>/delete/ (HTTP DELETE method on Django View.delete(); returns 200 empty body; async cleanup task fires after).

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `collection_id` | `z.number` | **required** | _—_ |

### `ocs_list_collection_files`

List the files in a Collection with their NAMES, so a caller can see what is actually indexed instead of inferring it from an upload log. Returns `{collection_id, files: [{collection_file_id, file_id, name}]}`, paginated over the whole listing (it serves 10 rows a page and says nothing about the rest — ace#1016). READ-ONLY. TWO ID SPACES, AND THEY DO NOT OVERLAP — this is the trap the atom exists to close: `collection_file_id` is the `collection_file_<N>` DOM row id, which is what `ocs_upload_collection_files` returns and what `ocs_wait_for_collection_indexing` polls; `file_id` is the pk in the row's own delete URL and the ONLY id `ocs_remove_collection_file` accepts. Measured live on collection 568: the two sets were 42083…42466 and 62981…63412 with ZERO overlap, and a mismatch between two ACE artifacts recording different spaces had previously been written off as one of them being imprecise. Routes through Playwright to /a/<team>/documents/collections/<cid>/files/ (no REST equivalent).

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `collection_id` | `z.number` | **required** | Collection pk to list (e.g. the `collection_id` from ocs_create_collection, or the one recorded in 5-ocs/ocs-agent-setup.md). |

### `ocs_remove_collection_file`

Remove ONE file from a Collection, leaving the collection and every other file intact. `file_id` MUST be the `file_id` from `ocs_list_collection_files` — NOT the `collection_file_id` that `ocs_upload_collection_files` returns; they are different id spaces (see that atom), and passing the wrong one targets an unrelated row or 404s. This is the atom whose absence made `ocs-knowledge-refresh` § Step 0 unfollowable: that step says to delete the previously-uploaded training files before re-uploading, because `ocs_upload_collection_files` APPENDS, and the only removal atom used to be `ocs_delete_collection` — which destroys the whole collection and its pipeline wiring, so it was never a substitute. Use this to replace a CHANGED document: remove the stale copy, upload the new one, re-index. Routes through Playwright to the row's own `hx-post /a/<team>/documents/collections/<cid>/files/<pk>/delete` affordance, i.e. exactly what the OCS UI does; 200/204/302 all mean removed. CRITICAL: this does NOT re-index. After removing and re-uploading, call `ocs_wait_for_collection_indexing` and publish a new chatbot version, or the bot keeps serving the old embeddings.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `collection_id` | `z.number` | **required** | Collection pk the file belongs to. |
| `file_id` | `z.number` | **required** | The `file_id` from ocs_list_collection_files — NOT the `collection_file_id` that ocs_upload_collection_files returns. They are separate id spaces with zero overlap (measured: 42083…42466 vs 62981…63412 on the same ten files), so reusing an upload return value here targets an unrelated row or 404s. |

### `ocs_list_chatbots`

List chatbots on the OCS team. Each entry includes both `id` (UUID public_id, used by ocs_get_chatbot/ocs_send_test_message) AND `experiment_id` (integer, used by every authoring atom: ocs_set_chatbot_system_prompt, ocs_attach_knowledge, ocs_publish_chatbot_version, etc.). Use this to find an existing bot by name and reconfigure it idempotently — no need to clone if it already exists. Optional `team_slug` targets a non-default team — when supplied the server resolves the matching `OCS_API_TOKEN_<SLUG>` env token; `experiment_id` enrichment via Playwright is skipped for non-default teams (the Playwright session is bound to the default team only). By DEFAULT each row's `versions[]` array is replaced by a two-field `versions_summary` ({count, published_version_number}). Measured on team `connect-ace` 2026-09-02, the default page is 50 rows / 87,009 chars (85.0 KB) and `versions[]` is 74,733 of them — 85.9% — which overflows the harness tool-result cap, so the DEFAULT call returned nothing usable (ace#1901). `page_size`/`next_cursor` do not mitigate that: they shrink a PAGE, and the problem is the ROW. Read a version's `version_description` from `ocs_get_chatbot({public_id})`; pass `full_versions: true` to opt out (and expect the cap), or `write_to_path` to get every field of every row on disk instead of in context. `versions_summary.published_version_number` is the entry flagged `is_default_version` — the ace#891-correct read of "what is published". The row's own `version_number` is the WORKING counter and is off by one whenever a draft is open.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `cursor` | `z.string` | optional | _—_ |
| `page_size` | `z.number` | optional | _—_ |
| `team_slug` | `z.string` | optional | Optional team slug to read from (e.g. "Vaccine_Coach"). Omit to use OCS_TEAM_SLUG. |
| `full_versions` | `z.boolean` | optional | Opt out of the default versions projection and return every row's full `versions[]`, `version_description` prose included. On a mature team this is what overflows the tool-result cap (ace#1901). Prefer `ocs_get_chatbot` for one bot, or `write_to_path` for all of them. |
| `write_to_path` | `z.string` | optional | If set, write the full unprojected `chatbots` array as JSON to this absolute local path and return `chatbots_written_to` INSTEAD of `chatbots` — keeps the whole payload out of the model context regardless of how many bots the team carries. `count` and `next_cursor` are still returned inline. Mirrors `commcare_download_ccz`'s `write_to_path` and the `connect_list_*` handles added in ace#1799. Missing parent directories are created. |

### `ocs_get_chatbot`

Retrieve a single chatbot by its public UUID (from ocs_list_chatbots). Returns both `id` (UUID) and `experiment_id` (integer) — the latter is required by every authoring atom.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `public_id` | `z.string` | **required** | _—_ |

### `ocs_inspect_chatbot`

Return the chatbot's FULL denormalized config in one read-only call via OCS v2 `/api/v2/chatbots/{id}/inspect/?version=`: settings, channels, the pipeline graph + per-node inlined resources (LLM, source material, custom actions, indexed/media collections, assistant, voice), AND experiment-level `events.static_triggers` + `events.timeout_triggers` (the latter exposes the 24-hr inactivity heartbeat that node-resource walks miss). Use this for any structural verification — Connect Interviews `/ace:interview-opp-verify` reads it for router-node keywords, the 24-hr `TimeoutTrigger`, the "Session Completion" custom action, and attached collections. The OpenAPI schema at /api/schema/ (ChatbotInspect) is the field contract — grep there before paraphrasing fields. Read-only: works with a `read_only=true` `UserAPIKey`. `version` is optional: omit for the working/draft version, pass an int for a specific published version, or `"default"` for the live default-published version. Optional `team_slug` targets a non-default team — when supplied the server resolves the matching `OCS_API_TOKEN_<SLUG>` env token; missing-team errors include the exact env-var name to add.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `public_id` | `z.string` | **required** | UUID public_id of the chatbot (from ocs_list_chatbots → id) |
| `version` | `z.union` | optional | Optional: integer version number, or "default" for the live default. Omit for working/draft. |
| `team_slug` | `z.string` | optional | Optional team slug to inspect (e.g. "Vaccine_Coach"). Omit to use OCS_TEAM_SLUG. |

### `ocs_list_sessions`

List sessions, optionally filtered by experiment, tags, or since-date. Optional `team_slug` targets a non-default team. A chatbot in another team answers with an EMPTY list, not an error, so pass its `team_slug` before reading an empty result as "no sessions".

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `experiment_id` | `z.string` | optional | _—_ |
| `since` | `z.string` | optional | _—_ |
| `tags` | `z.string` | optional | _—_ |
| `versions` | `z.string` | optional | _—_ |
| `cursor` | `z.string` | optional | _—_ |
| `page_size` | `z.number` | optional | _—_ |
| `team_slug` | `z.string` | optional | Optional team slug that owns the chatbot (e.g. "Vaccine_Coach"). Omit to use OCS_TEAM_SLUG. |

### `ocs_get_session`

Retrieve a session with its full message history AND the session `state` blob (added by OCS PR #3634, deployed 2026-06-15). The `state` field surfaces session-scoped memory the bot is holding for the participant (e.g. cohort_id, last_interview, next_interview) — useful for verifying mid-conversation state during the Connect Interviews E2E walkthrough. Read-only. Optional `team_slug` targets a non-default team.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `session_id` | `z.string` | **required** | _—_ |
| `team_slug` | `z.string` | optional | Optional team slug that owns the session (e.g. "Vaccine_Coach"). Omit to use OCS_TEAM_SLUG. |

### `ocs_end_session`

Mark a session as ended.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `session_id` | `z.string` | **required** | _—_ |

### `ocs_add_session_tags`

Add tags to a session.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `session_id` | `z.string` | **required** | _—_ |
| `tags` | `z.array` | **required** | _—_ |

### `ocs_remove_session_tags`

Remove tags from a session.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `session_id` | `z.string` | **required** | _—_ |
| `tags` | `z.array` | **required** | _—_ |

### `ocs_update_session_state`

Patch the arbitrary state blob on a session.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `session_id` | `z.string` | **required** | _—_ |
| `state` | `z.record` | **required** | _—_ |

### `ocs_send_test_message`

Send a test message to a chatbot via the anonymous widget chat API. Requires the public_id and embed_key from ocs_get_chatbot_embed_info.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `public_id` | `z.string` | **required** | UUID public_id of the chatbot |
| `embed_key` | `z.string` | **required** | Embed key (widget_token) from ocs_get_chatbot_embed_info |
| `message` | `z.string` | **required** | The message to send |

### `ocs_trigger_bot_message`

Trigger the bot to send a message to a participant on a given channel. Give exactly one of prompt_text (the bot writes the message) or message_text (sent verbatim, no LLM). HTTP 200 only means OCS accepted the request: for a commcare_connect participant OCS delivers asynchronously and records a failure as a "Message Delivery Failed" team notification, so a 200 does not prove the phone got it (ace#3348).

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `experiment_id` | `z.string` | **required** | Chatbot public_id (UUID); posted to OCS as `experiment`. |
| `identifier` | `z.string` | **required** | _—_ |
| `platform` | `z.string` | **required** | _—_ |
| `prompt_text` | `z.string` | optional | _—_ |
| `message_text` | `z.string` | optional | _—_ |
| `start_new_session` | `z.boolean` | optional | _—_ |
| `session_data` | `z.record` | optional | _—_ |
| `participant_data` | `z.record` | optional | _—_ |

### `ocs_update_participant_data`

Create or update participant data across one or more experiments.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `identifier` | `z.string` | **required** | _—_ |
| `platform` | `z.string` | **required** | _—_ |
| `data` | `z.array` | **required** | _—_ |

### `ocs_download_file`

Download a file from OCS by file ID. Two delivery modes: - `writeToPath` (STRONGLY preferred): writes the bytes to that absolute local path and returns `{filename, mime_type, size, path}` with NO base64 — costs zero context regardless of file size. Pair it with `ocs_upload_collection_files`' `file_path` to move a file inside OCS without the bytes ever entering model context. Mirrors `drive_download_binary`' and `commcare_download_ccz`' write-to-path modes. - Default (no `writeToPath`): returns `content_base64` at ~1.33x the file size in context, refused above 40,000 base64 characters (~30 KB of file) with a typed `oversized_binary` error. Only for genuinely tiny files. Tracking: dimagi-internal/ace#1182.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `file_id` | `z.number` | **required** | _—_ |
| `writeToPath` | `z.string` | optional | Optional but strongly preferred. Absolute local path to write the bytes to. Returns a {path, size} handle instead of content_base64, so a large download costs zero context. Missing parent directories are created. |

### `ocs_get_me`

Cheap "is my OCS API key live + which team is it scoped to" probe via OCS v2 `/api/v2/me/` (PR #3648). Returns `{ username, email, email_verified?, team: { name, slug }, ... }` for the user the configured API key belongs to. Pair with /ace:doctor and call this BEFORE attempting `ocs_inspect_chatbot` on a new machine — if `team.slug` doesn't match the team that owns the chatbot you're trying to inspect, the inspect call will 403 / 404. Read-only. Optional `team_slug` picks a non-default registered token.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `team_slug` | `z.string` | optional | Optional team slug to probe (e.g. "Vaccine_Coach"). Omit to use OCS_TEAM_SLUG. |

### `ocs_add_team_member`

Add a person to the OCS team so a linked chatbot page actually opens for them (dimagi-internal/ace#906). Invites via the team invite form, OR — because membership is not access — additively reconciles an EXISTING accepted member's groups through the membership page (never removes groups; MembershipForm REPLACES the m2m set so the POST is always the union). Default group is "Chatbot Admin" (the only group carrying experiments.view_experiment — the permission the linked `/a/<team>/chatbots/<id>/` page needs; a member on the wrong group 403s there). OCS permissions are TEAM-WIDE, not per chatbot: Chatbot Admin grants view + edit + delete on EVERY chatbot on the team, and even "Chat Viewer" reads every bot's transcripts. Invite Dimagi staff only — an external reviewer gets the bot's public link (no account, nothing else exposed), never a team membership. Terminal statuses: invited | already-member | groups-reconciled | invite-pending. A pending invite with the WRONG groups fails loud unless replace_invite is set (then it is cancelled, the cancel is verified, and a fresh invite is sent). Every mutation is proven against a fresh page read — a 2xx POST is never treated as proof. Requires a live OCS Playwright session with Team Admin rights.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `email` | `z.string` | **required** | Email address to invite / reconcile. |
| `group_labels` | `z.array` | optional | Group labels exactly as OCS renders them. Default: ["Chatbot Admin"]. |
| `replace_invite` | `z.boolean` | optional | Cancel a pending invite whose groups differ from the requested set, then re-invite. |

## ace-mobile

Source: `mcp/mobile-server.ts` — 19 atoms

### `mobile_ensure_avd_running`

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `avdName` | `z.string` | optional | Local: the AVD to cold-boot. Lease: a non-cc-* name leases cc-<ACE_CONNECT_APK_VERSION>, the CommCare the selector map is for (a cc-* name must match it). The lease result carries `lease` (lease_id, expires_at, idle_release_s, state, baseline parity) — a lease idle for idle_release_s (900 s) with no call is released. |
| `testUser` | `z.object` | optional | Optional per-run test-user credential override (ace#1289). Omit (the default) and the device signs in as a Connect test worker this session checks out from the pool (ace#2955; `test_worker` in the result names the slot and the lock). Passed, that identity is used UNLOCKED — no pool slot describes it. Honoured on both backends (local AVD and lease). |
| `oppSlug` | `z.string` | optional | Opportunity slug this session is driving (ace#1821). Recorded in the session lock; if another live session on this host names the same opp, a WARNING naming its pid, run and AVD is printed. Never a refusal — two sessions on one opp is a legitimate operator choice, and only same-account sessions are visible at all. Falls back to ACE_OPP_SLUG. |
| `runId` | `z.string` | optional | Run id within that opportunity, recorded in the same session lock and named in the collision warning. Only meaningful alongside oppSlug. Falls back to ACE_RUN_ID. |
| `prewarm` | `z.boolean` | optional | true = start the device booting and return AT ONCE, without waiting, registering or verifying. Lease: starts (or joins) the acquire so the multi-minute boot overlaps your other prep; the next normal call joins it and heals as usual — make that call within idle_release_s (900 s) of the machine becoming ready. Local: a no-op. Phase 6 calls this first (qa-and-training Step 0). If a pre-flight gate then halts, call mobile_stop_avd. |

### `mobile_stop_avd`

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `avdName` | `z.string` | **required** | _—_ |

### `mobile_list_avds`

_no parameters_

### `mobile_install_apk`

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `avdName` | `z.string` | **required** | _—_ |
| `apkPath` | `z.string` | **required** | Local APK path, or an https:// / s3:// URI. On the lease a local APK is uploaded and installed once per machine (cached by content hash), so a repeat call is a no-op; a new machine installs it again. |

### `mobile_uninstall_apk`

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `avdName` | `z.string` | **required** | _—_ |
| `packageId` | `z.string` | **required** | _—_ |

### `mobile_register_test_user`

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `avdName` | `z.string` | optional | _—_ |
| `slot` | `z.string` | optional | Sign the device in as this Connect test worker (e.g. "worker-3"). It MUST be a slot this session holds — check workers out first with mobile_checkout_test_workers. Takes precedence over the credential fields. Omit slot AND phone to sign in as the session's own worker (checked out from the pool if none is held, ace#2955). |
| `phone` | `z.string` | optional | Explicit identity (unlocked). Must keep the +7426 demo prefix. |
| `phoneLocal` | `z.string` | optional | _—_ |
| `countryCode` | `z.string` | optional | _—_ |
| `pin` | `z.string` | optional | _—_ |
| `backupCode` | `z.string` | optional | _—_ |
| `name` | `z.string` | optional | _—_ |

### `mobile_checkout_test_workers`

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `count` | `z.number` | **required** | Total workers this session should hold, INCLUDING the one the device is signed in as. Waits up to 10 min for queued slots, then fails TEST_WORKER_POOL_EXHAUSTED naming who holds each slot — it never shares one. More than 1 requires the pool lock to be live (TEST_WORKER_POOL_UNAVAILABLE names the publish step). |

### `mobile_release_test_workers`

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `slots` | `z.array` | optional | Slots to release. Omitted: every held worker the device is NOT signed in as. |
| `all` | `z.boolean` | optional | true = release the signed-in worker too (only when this device is done with it). mobile_stop_avd releases everything. |

### `mobile_run_recipe`

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `recipePath` | `z.string` | **required** | _—_ |
| `envVars` | `z.record` | optional | _—_ |
| `screenshotDir` | `z.string` | **required** | Run-scoped output ROOT. Artifacts land in <screenshotDir>/<recipeId>/ (dispatch-scoped, ace#1130); read them back from the returned screenshotsDir. |
| `avdName` | `z.string` | optional | _—_ |
| `captureAllBoundaries` | `z.boolean` | optional | Tier 2 of the mapping ladder. EXPENSIVE — opens an extra ui-dump window at every top-level `runFlow` boundary, not just at `takeScreenshot` (one extra `maestro test` invocation per window; measured 3→10 and 1→9 on the two calibration recipes). Default false. Only turn this on for a targeted re-walk after an atlas-report.yaml reports `classification: unmapped-surface`. |

### `mobile_capture_ui_dump`

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `avdName` | `z.string` | **required** | _—_ |

### `mobile_probe_maestro_driver`

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `avdName` | `z.string` | **required** | AVD name (e.g. ACE_Pixel_API_34). Must already be booted — this atom does not boot. |
| `timeoutMs` | `z.number` | optional | Probe timeout in ms (default 8000). On a healthy AVD `maestro hierarchy` returns ~2s; raise only if you suspect a slow first-time install of the driver app. |

### `mobile_validate_recipe`

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `yaml` | `z.string` | **required** | Maestro YAML body to validate. Standard ACE-recipe shape: appId frontmatter + `---` separator + step list. Validates step-key allowlist (${[...ALLOWED_STEP_KEYS].join(', ')}) and structural integrity (`---` separator present, appId in frontmatter, every step is a single-key object). Use this AFTER an ACE skill (running as a Claude Code session) writes Maestro YAML inline using its own LLM context — the mobile MCP does not bundle an LLM client, so YAML generation is the calling agent's responsibility, not this server's. |
| `apkVersion` | `z.string` | optional | Connect APK version whose selector map the map-aware lint rules read (mcp/mobile/selectors/connect-<apkVersion>.yaml). Used to type-check value-position `${SELECTOR:name}` placements (if the map is missing, that one rule abstains and every other check still runs) and to gate APK-specific rules such as date-picker-next-cell-tap-noop (ace#2518). |

### `mobile_resolve_selectors`

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `yaml` | `z.string` | **required** | Maestro YAML body containing `${SELECTOR:logical-name}` placeholders to resolve. |
| `apkVersion` | `z.string` | optional | Connect APK version. Maps to mcp/mobile/selectors/connect-<apkVersion>.yaml. Defaults to 2.65.0 (live-calibrated 2026-12-02 on a lease, ace#3404; 2.64.0 calibrated 2026-09-06, ace#1997). Pin only releases carrying an .apk ASSET — a stronger test than "published": 2.63.3 IS published but ships only an .aab (verified 2026-09-06), and 2.64.0 reverted to the 2.62.0 asset name app-commcare-release.apk. |

### `mobile_save_snapshot`

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `avdName` | `z.string` | **required** | _—_ |
| `snapshotName` | `z.string` | **required** | _—_ |

### `mobile_load_snapshot`

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `avdName` | `z.string` | **required** | _—_ |
| `snapshotName` | `z.string` | **required** | _—_ |

### `mobile_set_location`

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `avdName` | `z.string` | optional | _—_ |
| `longitude` | `z.number` | **required** | Longitude (X). NOTE: longitude is the FIRST coordinate (emulator `geo fix` console convention) — pass it before latitude to avoid the classic transposition footgun. |
| `latitude` | `z.number` | **required** | Latitude (Y). |
| `altitude` | `z.number` | optional | Altitude in metres (default 480). |
| `satellites` | `z.number` | optional | Number of satellites in the simulated fix (default 12). >= 4 yields a usable fix; more improves the reported accuracy shown in a CommCare geopoint accuracy readout. |

### `mobile_list_session_videos`

_no parameters_

### `mobile_clear_session_videos`

_no parameters_

### `mobile_diagnose`

_no parameters_

## ace-decisions

Source: `mcp/decisions-server.ts` — 3 atoms

### `decisions_append_rows`

Append validated load-bearing default rows to a run's decisions.yaml. The MCP transport enforces `lib/decisions-schema.ts` v6 on every row, so malformed writes (wrong field names, missing required fields, non-ordinal phase tags) are rejected at the call boundary — they never reach Drive. The tool seeds a fresh v4-compliant log header when decisions.yaml doesn't exist yet (and keeps appending to pre-existing v3 logs), and is idempotent: rows whose `id` is already present in the log are silently skipped (returned in `skipped`), so a re-run of the same skill is safe. Reviewer decision-overrides bind automatically (ace#933): if the opp has `inputs/decision-overrides.yaml` (saved by ace-web's Phases tab → Decisions panel), any appended row whose `id` matches a saved override is written with `override` + `status: overridden` + `override_reasoning` from that file, with the override value appended to the row's `options` if missing. Emitting skills need no changes and should keep sending rows as `status: ai-default` — the binding happens here. Matched ids are reported in `overridesApplied`; override ids the run never raises are ignored. A saved ruling ALSO binds by `feedback_ref` when the id does not match (v5). Run-minted ids are not stable — measured across 22 runs of two opps, one reviewer's 9 comments were raised under 22 different ids — so id-only binding silently dropped every reviewer decision. A feedback_ref match stamps `status: human-decided` with `decided_by`/`decided_at` and carries the rationale, but deliberately does NOT overwrite `ai-default`: the saved string belongs to the old row's wording, and the new row phrases the same answer its own way. Reported in `rulingsApplied`. A match with no attribution is refused and reported in `rulingsSkippedUnattributed` rather than stamped anonymously. Operator rulings bind the same way (lib/operator-rulings.ts): when the opp has `inputs/operator-rulings.yaml`, a row whose `feedback_ref` is `operator-rulings/<ruling id>` is stamped `status: human-decided` with that ruling's `decided_by`/`decided_at` (send it as `ai-default`; build it with `rulingDecisionRow`). Reported in `operatorRulingsApplied`; a ref naming no ruling is reported in `operatorRulingsUnmatched` and left `ai-default`. Field shape mirrors `DecisionRowSchema` from `lib/decisions-schema.ts`: - `id`: kebab-case (e.g. `archetype-selection`, `wo-period-of-performance`) - `phase`: `<N>-<kebab-name>` (e.g. `1-design`, `4-connect`) — ordinal-prefixed, matches the artifact-manifest folder convention - `skill`: emitter slug (e.g. `idea-to-pdd`, `pdd-to-work-order`) - `question`: the load-bearing question this row records - `ai-default`: the AI's picked value as a string (exact-match member of `options`) - `options`: array of short scannable labels for what was considered - `source`: citation only (where the info came from) - `evidence_basis` (REQUIRED, v4): how grounded the default is — `stated` (directly in a source), `inferred` (extrapolated beyond any source), or `conflicting` (resolves disagreeing sources). This forces Phase-1 to declare, per decision, whether it sourced, extrapolated, or resolved a contested fork — instead of silently presenting an inferred default as fact. - `conflict_signals` (REQUIRED iff `evidence_basis: conflicting`; >= 2 entries): the competing source readings you resolved, one per entry, each ideally citing where it came from. Omit for `stated`/`inferred`. - `status`: `ai-default` — ALWAYS, on every new row. A caller-asserted `status: human-decided` is REJECTED at this boundary (ace#2307): it is an attribution claim that `lib/decisions-ingest.ts` carries forward as BINDING into every later run of the opp, a subagent structurally cannot reach a human to originate one, and this atom cannot tell an L0 orchestrator from a subagent (these args carry no caller identity). Both legitimate routes are stamped HERE, from a saved record rather than from your prose: a `feedback_ref` match against an attributed ruling in `inputs/decision-overrides.yaml`, or an id match, which flips the row to `overridden`. To record a real human ruling, write it into that file with `decided_by` + `decided_at` (ace-web Phases tab -> Decisions panel) and send the row as `ai-default`. - `reasoning` (optional): AI's rationale (for `conflicting`, state WHY this resolution won) - `override` (optional; only with `status: overridden`) - `override_reasoning` (optional; only with `status: overridden`) - `plain` (REQUIRED v6 on partner-facing rows): one line in plain language for a programme partner — what was chosen. No field ids, no section refs, no ACE jargon (PDD, CCZ, skill names, issue numbers); quote a design rule in double quotes to keep its words. - `audience` (v6): `internal` for ACE test-harness rows (stamped here when the row is recognisably harness); absent = partner. - `check_at` + `correct_looks_like` (v6): where a reviewer spot-checks it and what right looks like. `check_at` is filled from a `Spot-check: <where>.` sentence in `reasoning` when omitted. - `review_ask: recommended-confirmation` + `confirm_reason` (v6): the run is built on this value but someone with authority should confirm it before launch (a [PROPOSED] parameter, a translation sign-off, an enforcement gap, an open design question). `decisions_enrich` derives the standard ones; set it yourself for any other. - The producer rule (replaces the retired open-questions ledger): a default you build on is a decision row. Where the sources do not settle it, add `owner` (partner | implementing-org | dimagi | free text — who answers), `needed_by` (award | go-live | closeout | extension), `answer_channel` (review | call | solicitation:<question-id>). `review_ask: required-before` REQUIRES `needed_by` and is the only gating ask (release readiness; solicitation-review refuses award while a `needed_by: award` one is unanswered). `status: deferred` + `revisit_when` (one plain sentence) for a question this pilot does not need answered — no `review_ask` on it. - `scope` + `enforcement` (v6, rule rows only): stamped here from the rule text when omitted. Full contract: docs/decisions-contract.md. Returns `{fileId, added, skipped[], total, created, modifiedTime, revisionVersion}`, plus `headerRepairs[]` when an inherited header needed repair — a SEEDED run copies the parent run's header verbatim, so its `generated_at` can arrive in a non-ISO spelling and its `run_id` can name the seed run. Both are repaired in place (the run folder is the authority on run_id) instead of rejecting the write: before ace#1029 either one rejected EVERY append for the whole run, and since this atom is the only sanctioned writer, the run silently lost its entire decisions trail. An `opportunity` mismatch is still a hard error — that one is data loss.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `runFolderId` | `z.string` | **required** | Drive file ID of the run folder (e.g. resolved via resolve_opp_path → runs/<run-id>). decisions.yaml lives at the root of this folder. |
| `opportunity` | `z.string` | **required** | Opportunity slug (e.g. `bednet-check-2-visit`). Must match an existing log's `opportunity` if one is already in place. |
| `run_id` | `z.string` | **required** | Run id (e.g. `20260525-2013`). Must match an existing log's `run_id` if one is already in place. |
| `rows` | `z.array` | **required** | Array of validated decision rows to append. Each row's `ai-default` (and `override` if set) MUST be one of the strings in its `options` array, exact-match — put rationale in `reasoning`, never in `ai-default`. Duplicate ids within the batch are rejected; ids already present in the existing log are silently skipped (idempotent re-run). |

### `decisions_enrich`

Apply the deterministic half of the decisions review contract (schema v6, docs/decisions-contract.md) to a run's decisions.yaml — the step that makes the decisions log serve as the run's review artifact (the build memo is retired). Reads decisions.yaml and run_state.yaml from the run folder and: (1) stamps `audience: internal` on ACE test-harness rows, `scope`/`enforcement` + a `plain` line on rule rows, `check_at` from a `Spot-check:` sentence; (2) folds one question asked by two skills with one answer into one live row (`also_raised_by`); (3) marks `review_ask: recommended-confirmation` + `confirm_reason` on every [PROPOSED] program parameter the build picked (rate, organisation payment, budget, dates), every machine-translated working language, every enforcement gap, every OPEN row, and every open residual in run_state that a person must decide — synthesizing a row when none carries it. Never touches a row a human ruled on. Idempotent; writes only when something changed. Run it at every phase end BEFORE render_decisions_log (skills/decisions-render). Returns the report: `stamped`, `folded`, `asked`, `appended`, `missingPlain` (live partner rows a producer left without `plain`), `jargon`, `plainLanguageGate` ({verdict: pass|fail, findings: [{id, skill, field, finding}]} — the structural plain-language gate over every reviewer-visible row, docs/decisions-contract.md § Plain-language gate; a `fail` is a FAIL for decisions-render and a release blocker), and `reviewAsks` (id + plain + confirm_reason of every live ask).

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `runFolderId` | `z.string` | **required** | Drive file ID of the run folder holding decisions.yaml and run_state.yaml. |
| `dryRun` | `z.boolean` | optional | Compute and report without writing. |

### `decisions_open_asks`

What a run still asks a person, and the one gate an ask can carry (docs/decisions-contract.md § Open asks). Open asks are a FILTER over decision rows, never a file (operator decision 2026-10-07, ace#2757): a live row with an unanswered `review_ask` or `status: deferred` (`lib/open-asks.ts` `openAsks`). Reads the run's decisions.yaml and the opp's `inputs/decision-overrides.yaml` (a saved ruling answers an ask even if the row predates it); writes nothing. Returns: `asks` (every open ask); `requiredBefore` (unanswered `review_ask: required-before` rows, filtered by `neededBy` when given — solicitation-review passes `neededBy: award` and MUST NOT call award_response while this is non-empty; release readiness blocks on them too); `closedBySolicitation` (required-before asks whose `answer_channel: solicitation:<id>` was answered by the chosen response, per `solicitationAnswered`); `carried` — only when `throughPhase` or `checkCarried` is given: the previous run's open asks (the newest older sibling run folder with a decisions.yaml, filtered the same way) compared with this run's log; null when no previous run has a decisions log. It names which previous asks this run re-derived, and `missing` + ready-made `residuals` for each one it dropped: write those into `phases.<phase>.residuals`. Values are never inherited from the previous run. Phase 1 passes `throughPhase: 1` so only asks Phase 1 owns are compared; the run-end write-back passes `checkCarried: true`.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `runFolderId` | `z.string` | **required** | Drive file ID of the run folder holding decisions.yaml. |
| `opportunity` | `z.string` | **required** | Opportunity slug; must match the log. |
| `run_id` | `z.string` | **required** | This run's id. The previous run is the newest sibling run folder older than this. |
| `neededBy` | `z.enum` | optional | Only report required-before asks needed before this gate (solicitation-review: `award`). |
| `throughPhase` | `z.number` | optional | Run the carried check against previous-run asks raised by phases up to this ordinal (Phase 1: 1). |
| `checkCarried` | `z.boolean` | optional | Run the carried check over every phase (run end). Ignored when throughPhase is set. |
| `solicitationAnswered` | `z.array` | optional | Solicitation question ids the chosen response answered (non-empty). Closes a required-before ask whose answer_channel is `solicitation:<id>`. |
