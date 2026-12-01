# One Nova Project per opp (ace#3126)

Every ACE Nova app is born in **its opp's own Nova Project**, never in the key's
shared `Personal` Project. Nova scopes lookup tables and the media library to
the whole Project, so a shared Project put every earlier build's tables (181 on
2026-12-01) in front of every new architect, including other opps' registers it
could bind.

**Where it is recorded.** `opp.yaml` `nova.project_id` (plus `nova.project_name`),
written once, like `connect.program`, and reused by every run of the opp. Phase 3
resolves it before any build (`agents/commcare-setup.md § Step 0.96`):

```bash
node "$ACE_ROOT/node_modules/tsx/dist/cli.mjs" "$ACE_ROOT/scripts/nova-project.ts" \
  --opp <opp> --workspace <ws> [--recorded <opp.yaml nova.project_id>] --create
```

`action: reuse` → use it. `adopt` / `create` (`needs_record: true`) → write
`opp.yaml` `nova: {project_id, project_name}` with `update_yaml_file`
`merge: 'deep'` **before the first build**. Exit 2 → halt with the printed
`code` and `message`; never create a second Project to get past it.
`create_project` is permanent (Nova disables Project deletion and says *one per
program or team, never one per run or per app*), so only Phase 3 passes
`--create`, and the resolver adopts a Project already named for the opp rather
than making another.

**Why this does not change HQ upload.** The HQ connection belongs to the Nova
USER, not the Project: `get_hq_connection` takes no Project, and
`upload_app_to_hq` resolves its target from the caller's stored key after a
Project edit-access gate (`voidcraft-labs/commcare-nova`
`lib/mcp/tools/uploadAppToHq.ts`, `resolveHqTarget(ctx.userId, …)`). ACE owns
the Projects it creates, so `available_domains` and every upload are the same.

**How a build uses it.**

- **The architect brief** (`pdd-to-learn-app` / `pdd-to-deliver-app` Step 3)
  carries this paragraph verbatim, in its own paragraph:

  > REQUIRED: Build this app in the Nova Project "<project_name>"
  > (project_id `<project_id>`). Begin the new app with
  > `begin_work({new_app: {name, project_id: "<project_id>"}})`, never in the
  > Personal Project. Only that Project's lookup tables and media belong to
  > this program.

- **Scripted builds** (`lib/nova-work.ts`):
  `NovaWork.begin({ newApp: { name, projectId } })`.
- **Media** (`app-media-coverage`): upload into the app's Project —
  `scripts/run-nova-media-upload.ts … --project-id <project_id>`. Media is
  Project-scoped; an asset uploaded elsewhere cannot be attached.
- **Read-back.** `list_apps` reports each app's `project_id`; after the build,
  the app's must equal `opp.yaml` `nova.project_id`. An app born in Personal is
  moved with `move_app` only while it has no lookup tables or submissions; with
  them it cannot move, so rebuild it in the right Project.

Apps built before this rule live in Personal and stay there; edits to them
(`app-modify`) work in whichever Project the app is in.
