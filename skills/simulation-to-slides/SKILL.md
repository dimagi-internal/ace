---
name: simulation-to-slides
description: >
  Turn a simulation into slides and keep the two in step. Use when asked to present a simulation, or when either changed.
disable-model-invocation: false
---

# Simulation to Slides

A simulation (`skills/simulation-build`) is read step by step in ace-web. A deck tells the same story
to a room, in 15 to 20 slides. This skill makes the deck **from** the simulation, and records which
step each slide, picture and figure came from, so either side can change later and the other can
be brought up to date without starting again.

Do not start with a deck: the simulation is where a mistake gets found. Make one once the simulation
is published and its owner is content with it.

## How the two are tied

Everything lives in the simulation's own folder, so it travels with it. ace-web ignores `deck/` and `decks/`.

| File | What it is |
|---|---|
| `deck/deck.yaml` | **The plan.** For each slide: the `steps` it tells, its words, its pictures (a step's capture and a crop) and its figures |
| `deck/deck.lock.json` | What was last published: the artifact, and for each slide its file, its steps and every figure's value then |
| `deck/published/project/` | The deck's files as last published. Another login can rebuild the deck from these |
| `deck/hand/<id>.html` | A slide kept exactly as a person edited it |
| `deck/pictures/` | Pictures cut from the captures |

- **A figure is never typed.** Write `{{path}}` and it is read from the first named step's saved data
  (`{{fieldwork.totals.completed}}`, `{{enumerators[id=e4].flags}}`, `{{a.n - a.agree}}`, `| pct`, `| int`,
  `| one`), `{{@11-week-1 …}}` for another named step, `{{frame.as_of}}` for the step itself, `{{steps}}` for the
  count. A path with nothing at it stops the build. A typed number that no named step says is
  listed under `typed_figures_no_step_backs`: replace it, or check it and add it to `typed_ok`.
- **A typed-in figure is never shown as the product's.** Each screen of the simulation says where its
  figures came from (`figures_from`, `simulation-build`). A slide with a `product` or a `real` chip that shows
  one that was typed in is not published. Use the product's own page or data; if there is none, say so on
  the slide with `typed_in: <a sentence>`. `typed_in` in the output lists all that remain, and
  `source_not_recorded` the screens that do not say: name both when you hand the deck over.
- **A slide that shows a screen must say what the product is doing there.** `stage` marks the slide on the
  plan's `journey` bar. `product` gives the feature by the name on its own page (`name`, `in`), what it `does`, and
  `so`: what that gives the answer or the people served. `product.page` is the page the picture is cut
  from, with that part outlined (`box`). The build stops if `stage` or `product` is missing.
- **A slide must name its steps** and links to each of them in the simulation.
- The fields and layouts (`cover`, `cards`, `picture`, `blocks`, `links`) are the types at the top of
  `lib/simulation-deck.ts`. The look is `templates/simulation-deck/deck.css`, the same for every
  simulation deck: a change of look goes there, not in one deck.

## Inputs

| Parameter | Used for | Resolver |
|---|---|---|
| `opp`, `sim_id` | `ACE/<opp>/simulations/<sim-id>/`, the folder that is read and written | explicit arg |
| `workspace` | ace-web workspace whose Drive root holds `ACE/` | `ACE_WEB_WORKSPACE` ([`skills/_run-workspace.md`](../_run-workspace.md)) |
| audience and occasion | which slides, and what the last part says (§ One simulation, several audiences) | the request; ask when it is not said or says two things |

## Products

- A Claude artifact of the Slides type, private to the login that made it until a person shares it.
- `ACE/<opp>/simulations/<sim-id>/deck/`, as above.

## One simulation, several audiences

The simulation stays the same; what each audience needs from it does not. Name the audience in the plan
(`audience: ministry`, or a list when two will read it) and mark the slides that serve them (`answers: [why, role]`).
`build` and `status` list what is missing under `audience_gaps`.

**Explain first, then say why it matters.** Every deck has two parts:

1. **What we did.** What was simulated, the product's approach and the technology at each step, then the steps in
   order, ending on what is real and what is not. It is the same for every audience. Its first slides say it is a
   simulation and map each step to the approach and the technology (`answers: [what]`).
2. **Why it matters to this audience.** A section of its own after the explanation, which the presenter can show, or hide
   and say aloud: so its notes hold the whole argument.

**No ask, price or funding pitch unless the person asks for one**, whoever will read it. "It is for a funder" says who is
in the room, not that the deck should pitch.

| Audience | The second part says | Must find | Move back or leave out |
|---|---|---|---|
| `ministry` | The need in its own country, its own strategy, and what it could see and decide | Which decisions are the ministry's at each step; real results elsewhere; what the simulation does not answer (cost, data, health workers, reporting, care) | How bids are scored, how the simulation was built |
| `funder` | The need, and what has worked for real | Real results; what is simulated; who decides | Screens that make the same point twice |
| `partner` (a local organisation) | The work and where it is | What they do, are given and are paid for; how they can correct a plan | National figures, other bidders |
| `team` | What changed or what to decide | What is weak, simulated or not built yet | The introduction |

- **A second audience gets a second deck, not an edited copy.** Put its plan in `decks/<audience>/deck.yaml` and
  give every command `--audience <audience>`. A slide it shares is `- use: <id>`, plus only the fields that differ,
  so a figure corrected once is right in both. It has its own artifact, lock and pictures.
- **When a funder will read what a ministry will see,** make the ministry's deck and name both audiences.
- **Facts from outside the simulation** (the need, a strategy, real results) go on a slide with
  `outside: { source, checked }` in place of `steps`. Open the source on the day: a figure in an old deck may have
  been replaced. Quote who said it (UNICEF's account of a strategy is not the strategy). `status` lists them under
  `outside_figures`: check them again before each showing.
- **Suggestions are marked as suggestions.** A slide on what a ministry or funder would do carries a
  `Proposed` chip until they have agreed to it.
- **Cut nothing the person has not reviewed.** When they want to look first, complete and order the slides, keep the
  rest, and tell them the numbers of the slides to read.
- **Links:** Labs pages need a sign-in, and open-call pages name real applicants. For an outside audience the slide
  must work without its link.

## Make a deck

Download the simulation's folder from Drive first if it is not here. `<sim>` is that folder.

1. **Choose the story: how the product gets the programme to its outcome.** The audience has seen neither
   the programme nor the product. Open with what was simulated and why, then one
   slide that maps each stage to the product's approach and the technology behind it. After
   that, 15 to 20 slides follow the `journey`: how it is set up, what happens week by week, what
   went wrong and how it was caught, the results, **what the product added** (a doubter's questions
   and what the product can show them), and **what ran for real and what is simulated**. The part for the
   audience comes next (§ One simulation, several audiences), then links. One idea to a slide, and the title says it. Leave steps out; the
   simulation still has them. Give each slide a `chip` (`real` or `sim`): in a room nobody sees the
   simulation around the slide, so the slide must say it.
   Four slides that earn their place, when the simulation can back them:
   - **The worker's own app at the moment of service**, not only the pages a manager sees: the right
     place, the right dose, the referral (real screens: `simulation-build` § Real app screens).
   - **One problem followed through every part**: what caused it, who saw it first, who was affected, what
     fixed it, what it cost. Say only what the records link: a later fix that covered everyone was not
     made for this problem.
   - **For a ministry or a funder, the questions they could answer from a live page**, a link to each.
   - **What else it could run**: what stays the same for another programme, and what changes. It goes
     after the limits, just before the links, so the last idea is what comes next.

   Show one page in the middle of the work and one at the end. The same report on four dates is one slide.
2. **Write `deck/deck.yaml`.** Quote text that holds a comma or `{{`. Make the product the subject of the
   title ("Labs draws the households, so nobody can pick the easy ones"), and check each `does` and `so`
   against the step: claim only what it shows. Crop each picture to the part being talked about, so its
   text can be read from the back of a room; `product.page` shows what it was cut from. No worker's real name or phone
   number, in a picture either. Notes are what the speaker says, in plain sentences.
3. **Build and look.**

   ```bash
   ace-tsx scripts/simulation-deck.ts build --dir <sim>
   ace-tsx scripts/simulation-deck.ts render --dir <sim>
   ```

   `render` writes each slide at full size and lists what does not fit, and `look_different`: slides drawn before
   that have changed, by their own words or by a style meant for another. `build` lists nothing to
   publish until every slide it would send has been drawn as it is now. Open every picture, not a
   sheet of thumbnails: a crop through a line of text passes every check but this one. Then read
   one slide alone, as someone who missed the others: which product is this, what does it do, why
   does the programme need it? Rewrite any slide that does not answer. Read the titles alone, in
   order: they should tell the story, and none may claim more than its page ("every bid is
   scored" when some are not).

   `build` also waits until every link to our own pages on those slides has been opened and its words found,
   and gives the command to run. A step's link is checked for the step's name; give every other
   link `expect:` (words on the page it opens).
4. **Read it as the audience, before anyone else does.** Clear or answer
   each of the `audience_gaps`, then go
   through the slides as that reader and write down, for each, what they would think and ask:
   - **Why does this matter to me?** The second part answers this in their terms. Until then, each slide only has to be clear.
   - **Where am I in it?** A ministry that first appears near the end reads the rest as decided without it.
     Name the decisions that are theirs in the notes of the step where they fall.
   - **Has this worked anywhere for real?** A deck of simulated results needs one slide of real ones, checked
     on the day. A title never presents a figure that follows from our own settings as a result.
   - **What do they always ask?** Cost, who owns and sees the data, how it fits their staff and reporting. Answer
     it, or list it as something to agree. Never invent an answer.
   - **Is it selling?** Take out any ask, price or pitch the person did not request. Links and spare detail go in an appendix.
   - **What repeats, or is only interesting to us?** Cut it. How we built it is not their story.
   Fix what the reading finds, or report it when the change is the person's to make.
5. **Create the artifact.** Load the server's Slides type (`list_types`, then `create_from_type` with the
   deck's title). `upload_asset` the files under `upload`, then
   `simulation-deck.ts pictures --set <key>=<url> <key>=<url> …`, then `build` again.
6. **Publish** the files listed under `publish` with `publish_files` (`mode: patch`, and the version
   you last read as `base_version`), then record it:
   `simulation-deck.ts record --slug <slug> --url <link> --version <version>`. This also marks every
   saved run the deck links to as in use in Labs; relink anything it lists under `saved_runs.gone`.
   A slide dropped from the plan still shows at the end of the live deck until its file goes: pass
   `remove`, or, where that is refused (an outside Editor), publish the files under `hide`.
7. **Check the live deck.** `read_file` with `paths` (every file under `project/`) saves it to disk;
   `status --live <its project folder>` must say every slide is `current`. Then open every link:

   ```bash
   ace-tsx scripts/simulation-check-links.ts --slides <its project folder>/slides --program <id>
   ```

   Every link must be `ok`. A status of 200 proves nothing: Labs answers 200 for a saved run that is gone,
   and rebuilding the programme replaces its runs. `other_programme` lists links left on an earlier one.
   Do not link an outside audience to a page that names real applicants or workers.
8. **Save and share.** `simulation-upload.ts` puts `deck/` in Drive with the rest of the simulation. Ask
   the person at once to share the deck with ACE's other logins as Editor
   (`skills/_claude-artifacts.md`). Give the link, and say it is private until they share it.

## Bring them back in step

Read the live deck first, every time: people edit slides in the app.

```bash
ace-tsx scripts/simulation-deck.ts build --dir <sim> --live <saved project folder>
```

| It says | What happened | Do |
|---|---|---|
| `simulation_changed` | A figure or picture moved in a step (`done: 77 -> 80`) | Already rebuilt. Read the words round the figure, then publish |
| `read_the_wording_again` | The step tells a new story, but nothing on the slide moved by itself. Also a slide kept by hand whose figures moved | Read the slide beside the step. Fix the words, or `reviewed --slide <id>` |
| `plan_changed` | You changed `deck.yaml` | Publish |
| `edited_in_the_deck` | A person edited the slide; their words are listed | Never overwritten. `take --as plan` and put their words in `deck.yaml`, or `take --as hand` to keep the slide as it stands |
| `edited_and_changed` | Both | The same `take`, then publish: the new figure goes in beside their words |
| `programme.state: changed` | The programme in Labs moved after the simulation was captured, so both are behind | Capture the simulation again first (`simulation-build`), then this deck |
| `added_by_a_person`, `deleted_by_a_person` | Theirs to decide | Left alone, in the order they chose |

Prefer `take --as plan`: a slide kept by hand no longer takes new figures by itself.

**When an edit in the deck is about the programme, not the wording** (a figure is wrong, a step is
missing, a rule is different), the simulation is what needs changing. Change it there
(`simulation-build`), upload it, then build the deck again. Never correct a figure in the deck alone.

Then publish what is listed, `record`, check the live deck and upload the folder, as steps 6 to 8. A new
step changes nothing until a slide names it: say so, and offer the slide.

**Each audience's deck is brought back separately**, with its own `--audience` and `--live`.
`scripts/simulation-programme.ts` lists them all under `decks`.

**A deck made by hand** has no `deck.yaml`, so nothing says when it goes out of date. When the programme is
rebuilt, `scripts/simulation-programme.ts` says so: rebuild its simulation and that deck in the same piece
of work, and run the link check on both. Keep its source in the simulation's `deck/` folder. Move it to a plan only when it next needs a
large change.

**On another login or machine:** the folder in Drive has everything. If the artifact answers
`not found`, follow `skills/_claude-artifacts.md`; do not make a second deck. If the owner does want a new
one, remove `artifact`, `slides` and `pictures` from the lock: picture links belong to one artifact.

## MCP Tools Used

- claude-artifacts: `list_types`, `create_from_type`, `upload_asset`, `publish_files`, `read_file`, `list_files`
- Drive (via `scripts/simulation-upload.ts`)

## Mode Behavior

- **Auto:** make or update the deck, check it live, save it, and report the link, what changed and who
  can open it.
- **Review:** stop with the list of slides (title and steps) before building.
