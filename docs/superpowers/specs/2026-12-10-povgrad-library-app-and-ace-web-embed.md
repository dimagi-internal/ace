# PovGrad content library: a canopy app, framed in ace-web, that starts ACE runs

Date: 2026-12-10. Asked by Jonathan Jackson (canopy chat, session 39ab94f9). Decisions taken with him:

1. Embedding: **make canopy workspace-app pages frameable** by a registered host site (a canopy-web platform change), not a native re-implementation in ace-web.
2. The app lives in the **`connect`** canopy workspace (the one ace-web already talks to).
3. Scope: build all three parts (canopy-web, the app, ace-web).

Board: DIM-570 (Trickle Up demo), Connect Enterprise project.

## Why

Sophie Feintuch's graduation programs (Smallholder Seasonal, Kaduna-adjacent) are generated from a "PovGrad option spec library v2" that lives as a Claude artifact on her side. ACE cannot read it, so builds drift, and nobody else can see or reuse it. The generated outputs are in Drive folder `1Q0bCV8RjdS1YUTF-UGH3dg_pJYVHUqm3`: both PDDs, the common build document (S1–S12, H1–H7), the Learn lesson text, both 12-session curricula and the Nigeria PPI scorecard.

Turning the library into a first-class canopy app does two jobs:

- it is the **content library**, versioned and readable by ACE;
- it is the **non-technical input UI**: switch components on and off, see the generated design doc and a plain summary, press **Start run**.

## Parts and owners

| Part | Repo | What ships |
|---|---|---|
| A. Frameable app pages + host events | canopy-web | `/embed/app/...` shell, `app.js` loader, `canopy.host.emit` in pages, `host_events` in the manifest |
| B. The PovGrad library app | canopy workspace `connect` (manifest + data import) | collections, pages, import of both programs |
| C. Program design tab + start-run endpoint | ace-web | iframe via the loader, `start-run` handler, `POST .../actions/run` |
| D. Ingest | ace | none required for v1 (the generated PDD already carries its own "Instructions to ACE"); follow-ups noted below |

## The contract (fixed here; every part builds to it)

### 1. Embedding an app page (canopy-web → host)

- Host loads `https://canopy.dimagi.com/embed/app.js` and calls

  ```js
  const handle = canopy.mountApp({
    el,                       // container element
    baseUrl: "https://canopy.dimagi.com",
    app: "ace-web",           // the host site's registered app name (AppCredential)
    tokenUrl: "/ace/api/canopy/token?page=app",   // host endpoint that returns {token} for the visitor (same contract as the chat widget)
    workspace: "connect",
    appKey: "povgrad-library",
    page: "program",          // a page key in the manifest
    params: { program: "<record id>" },            // read by the page as props.params
    height: "auto" | "<css>",
    onEvent: ({ name, payload, page, record }) => {},   // host events, see 2
  });
  handle.setParams({...}); handle.destroy();
  ```

- The framed URL is `/embed/app?app=<app>&ws=<ws>&key=<appKey>&page=<page>`. Like `/embed/chat`: exempt from `X-Frame-Options`, `frame-ancestors` built from the host site's registered origins (no origins → 404), the token arrives by `postMessage`, never in the URL. The page renders with the same sandbox and kit as on canopy, as the visitor (who must be a member of the workspace with the page's `audience`).
- Auto-height via `postMessage` resize events.

### 2. Host events (app page → host)

- Manifest gains an optional top-level `host_events: [{ name, label, description, payload_schema? }]` (max 10). Names are `[a-z][a-z0-9-]{0,40}`.
- Page code calls `canopy.host.emit(name, payload)` (JSON, ≤ 1 MiB). It must come from a click (same rule as writes). Undeclared names reject. On canopy itself (not framed), `canopy.host.available` is `false` and `emit` rejects with a sentence; pages show their own fallback.
- The embed shell forwards `{type:"canopy:app-event", name, payload, page, appKey, workspace}` to the parent with `targetOrigin` = the matched registered origin only. The loader calls `onEvent`.
- Host events carry no authority: the host re-checks everything server-side.

### 3. The PovGrad library app (canopy workspace `connect`, key `povgrad-library`)

Host event declared: `start-run` with payload

```json
{
  "program_id": "...", "program_name": "Smallholder Seasonal", "program_version": "v0.7",
  "library_version": "...",
  "documents": [
    {"kind": "pdd", "title": "Smallholder Seasonal PDD v0.7", "markdown": "..."},
    {"kind": "common", "title": "PovGrad common build document", "markdown": "..."},
    {"kind": "summary", "title": "Smallholder Seasonal at a glance", "markdown": "..."},
    {"kind": "learn", "title": "PovGrad Learn lesson text", "markdown": "..."},
    {"kind": "curriculum", "title": "...", "markdown": "..."}
  ]
}
```

The page generates the documents from records (deterministically, no model call), so the host never needs read access to the app.

Data model (from the reconstruction of Sophie's two PDDs; open ambiguities listed at the end):

- `standards` (S1–S12): code, title, text (markdown), locked, decided.
- `shared_sections` (H1–H7): code, title, included_in, text, ace_items, settings_text.
- `modules` (17, ordered): code (b01…b17), name, order.
- `options`: module ref, option id (e.g. `household-id.registry`), name, what_it_does, who_and_when, records, gates, payment, form_content, off_platform, learn, indicators, open_questions (all markdown), shared_sections (json list).
- `setting_defs`: option ref, name, allowed_values, order.
- `programs`: name, short_name, version, replaces, status, coach_display_name, group_display_name, curriculum_title, published.
- `program_choices`: program ref, module ref, option ref or empty (= not used).
- `program_settings`: program ref, setting_def ref, value.
- `scripts`: key, used_in, read_by, text (markdown with `{tokens}`), status, programs (json).
- `script_tokens`: program ref, token, value.
- `criteria`: program ref, number, criterion, question, evidence, required, alone_only.
- `lessons`: role, lesson id, title, text (markdown), included_when.
- `program_lessons`: program ref, lesson ref, order.
- `sessions`: program ref, number, part, title, text (markdown).
- `specifics`: program ref, item, value (section 5 rows).

Pages:

- `library`: browse modules → options, standards, shared sections, lessons.
- `program` (params.program): one row per module with an option picker (or "not used"), settings per chosen option, live preview of the generated PDD and summary, **Download** (markdown) and **Start a build run** (emits `start-run`; on canopy, says it runs from the opp's Program design tab in ace-web).
- `programs`: list, new program (copy from an existing one).

### 4. ace-web (Program design tab + start-run)

- New view tab `design` ("Program design") on `opps/:slug` (`VIEW_TABS` in `pages/OppRunPage.tsx`). Shows the framed `program` page; the opp stores its library program id in `OppWorkspace` (new nullable field `library_program_id`), chosen from a picker the first time.
- `onEvent('start-run')` → `POST /api/w/{ws}/opps/{slug}/actions/run` with the payload.
- Endpoint (modelled on `seed_run_for_opp`):
  1. check the caller may run this opp (same rule as `seeded-run`);
  2. write each document into `ACE/<opp>/inputs/` as a Google Doc (`<program> <kind> (library <version>, <date>)`), moving earlier library-generated docs to `inputs/superseded/`;
  3. `preflight_run_actor`, `nova_preflight`;
  4. create the Session with `/ace:run {ws}/{slug}` and a pending assistant message, `start_turn`;
  5. return 202 `{session_id, run_url}`.
- Register the ace-web host site for the app embed (frame origins `https://labs.connect.dimagi.com`, localhost for dev). The token endpoint reuses the chat widget's.

## Out of scope for v1 / follow-ups

- Record-level versioning of library pieces (v1 keeps app-level versions plus record history).
- ACE reading the library directly (`query_workspace_app`) instead of the generated docs.
- Rendering the curricula from structured fields (v1 stores each session as markdown).
- Writing back from ACE to the library (e.g. "build fixes" as proposed library changes).

## Ambiguities in Sophie's library to settle with her

Listed in the reconstruction report: option ids differ between PDDs and lesson tags; Smallholder routine-schedule conflict between PDD and lesson text; assessment-feedback conflict (S11 vs lesson text); script/lesson token names that don't match; conditional text leaking across programs; menus with no data; open questions with no status; curricula outside the library. The import keeps the source text and flags these instead of guessing.
