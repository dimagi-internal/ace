# Claude artifacts: which login owns it, and why one goes missing

Shared rule for every ACE turn that makes, finds or edits a Claude artifact (a Slides deck, a
Design canvas, a page at `claude.ai/artifact/…`). *Enforced:* `test/skills/claude-artifacts.test.ts`.

## ACE has several Claude logins

ACE's cloud machines hold more than one Claude subscription and use them in order: when one
reaches its usage cap, the next turn runs on another. Artifacts belong to the login that made
them and start private to it. So the same conversation, or the next one, can lose sight of a deck
it was editing an hour ago (owner, 2026-12-22; the Somalia deck, `11eb3149-…`, answered
`not found` to a session on a different login). On 2026-12-22 the owner named three: ace, hal and
jjackson.

**`not found` on an artifact that a run, a card or a person names means "probably another login",
not "deleted".** Never report it as lost, and never quietly start a new deck in its place.

## Finding out which login this is

A turn cannot see which subscription it is on: the runner picks it and does not tell the turn.
Never print the environment or a token to find out. Two things do identify the login:

- `list_artifacts`: the entries marked `rel: mine` are this login's own. Name one or two of them to
  the person, who can recognise the account from those.
- `shared_by_other_organizations` in the same answer: what a person has already shared with it.

## When the artifact answers `not found`

1. Try both forms, the slug (UUID) and the `claude.ai/artifact/…` link. One may be mistyped.
2. Look for a saved copy of its source (below).
3. Ask its owner to open it, choose Share, and add **the login this session is on** as
   **Editor**. Viewer is not enough to continue the work. Give the link, and say which login by
   naming the artifacts it owns. No tool here can change sharing, so a person must do it.
4. Meanwhile do everything that does not need the artifact.

Being told it is shared is not the same as being able to open it: call `get_artifact` again. If it
still says `not found`, the invite may be waiting to be accepted on this login (a shared entry carries
an `accepted_at`), or have gone to a different login. Say so plainly and ask the owner to open
the link while signed in as this login.

Once it opens, the login is an outside Editor of an artifact in another organisation:

- `get_artifact` answers with `outside_organization: true` and the `read` value to pass as `shared_live`.
- `list_files` / `read_file` refuse it. Read with `read_shared_artifact` (`files: ["*"]` plus the
  title); the person may be asked to approve the read.
- Save with `publish_files` or `edit_version`, passing `base_version`, `shared_live` and `artifact_title`.
- `publish_files` with `remove` answers `404 not found, or not an artifact of yours` for an outside
  Editor, though access is fine (2026-12-22). Save the same files without `remove`.
- **A deck slide left out of `order` still shows, at the END of the deck.** To retire one you cannot delete,
  save its file with `<section hidden id="…">`: it is skipped. This is a limit of `publish_files`, seen twice on 2026-12-22, not of the Editor role:
  never tell a person that an Editor cannot delete slides. They can try it in the slide app, or the owner's login can `remove` the file.

## Slides that look right in a preview and wrong in the app

The slide app keeps only colour, bold, italic, underline, sup, sub and links INSIDE a line of text. Font size, padding
and backgrounds on an inline element are dropped, and table cells lose their font sizes (2026-12-22: pills and
tables rendered plain). So give a pill, a tag or a big number its own block element, build tables as rows of blocks,
keep text at 24px or more, and crop a screenshot until its text can be read at slide size.

**Before each save, and before saying a deck is ready, draw the whole deck at full size** and open each changed slide's
picture, never a sheet of thumbnails:

```bash
ace-tsx scripts/simulation-deck.ts render --project <folder with deck.json, deck.css and slides/> --pictures <folder>
```

It works on a deck made by hand. It lists what runs off a slide, text under 24px, pictures that did not load and
styling the app will drop (`problems`), and slides that changed since the last drawing (`look_different`): a style added for one slide often
reaches another. Save the deck's uploaded pictures in `--pictures` as `<id>.<ext>`. In the hand-over, say which slides you opened, and that it was ACE's
drawing and not the app, unless it was. A deck made from a simulation uses `render --dir` (`skills/simulation-to-slides`).

## When you make or change one

0. **Open every link to our own pages first**: `bin/ace-verify-links --body-file <page>`
   ([`_verify-before-send.md`](_verify-before-send.md)). A turn that publishes one it has not opened is sent back.
1. **Save the source outside Claude.** After each publish, put the content files (for a deck,
   `project/deck.json`, `project/deck.css`, `project/slides/*.html` and the images) in the run's
   Drive folder, under `claude-artifacts/<slug>/`. A deck made from a simulation keeps them in the
   simulation's own folder instead, under `deck/published/` (`skills/simulation-to-slides`). A session on another login, or a new
   machine, can then rebuild it. The scratchpad does not survive the machine.
2. **Record it** in `run_state.yaml` or on the board card: slug, link, title, live version, the Drive copy.
3. **Ask for the sharing straight away**, not when it breaks: the person who will use it adds
   ACE's other logins as Editor in one go.
