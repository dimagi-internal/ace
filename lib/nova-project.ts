//
// One Nova Project per opp (ace#3126).
//
// ## Why
//
// Until this module every ACE Nova app was born in the API key's `Personal`
// Project, and Nova scopes lookup tables (and the media library) to the whole
// Project. So every build's architect read every earlier build's tables — 56 on
// 2026-10-17, 181 on 2026-12-01 — and could bind another opp's register.
//
// ## The rule
//
// Nova's `create_project` description: *"Create one Project per program or
// team and reuse it across builds, never one per run or per app, because
// Project deletion is disabled and every Project created is permanent."* So
// ACE keeps ONE Project per opp, recorded once in `opp.yaml` as
// `nova.project_id` (like `connect.program`), and every build of that opp gives
// its apps to it at birth: `begin_work({new_app: {name, project_id}})`.
//
// ## Why a non-Personal Project still uploads to HQ (checked, not assumed)
//
// The HQ connection is the USER's, not the Project's. `get_hq_connection` takes
// no Project argument, and Nova's `upload_app_to_hq` resolves its target with
// `resolveHqTarget(ctx.userId, requested)` after a Project EDIT-access gate
// (voidcraft-labs/commcare-nova `lib/mcp/tools/uploadAppToHq.ts`, read
// 2026-12-01). The Project only decides who may edit the app; the owner of a
// Project ACE creates has that. So the same key reaches the same
// `available_domains` whichever Project the app is in.
//
// ## Restore, don't adapt
//
// `create_project` is the one irreversible call here, so the resolver never
// makes a second Project for an opp:
//  - a recorded `nova.project_id` that this key can no longer see is a HALT,
//    never a silent re-create;
//  - a Project already named for the opp is ADOPTED, so a crash between
//    `create_project` and the `opp.yaml` write is recovered rather than
//    doubled.
//
// Creating is allowed only at build time (`allowCreate`), by Phase 3.

import { novaCall, type NovaRpcOptions } from './nova-rpc.js';

/** Nova trims and caps a Project name at 64 characters. */
export const NOVA_PROJECT_NAME_MAX = 64;

/** Roles that may give an app to a Project (`begin_work new_app.project_id`). */
const EDIT_ROLES = new Set(['editor', 'admin', 'owner']);

export interface NovaProjectRow {
  project_id: string;
  name: string;
  role?: string;
  personal?: boolean;
}

/**
 * The Project name for an opp. Deterministic, because it is also how a Project
 * whose id never reached `opp.yaml` is found again. Carries the workspace so
 * two workspaces' opps with one slug never share a Project.
 */
export function novaProjectName(opp: string, workspace?: string | null): string {
  const slug = opp.trim();
  if (!slug) throw new Error('novaProjectName: opp slug is empty');
  const name = workspace && workspace.trim() ? `ACE ${workspace.trim()}/${slug}` : `ACE ${slug}`;
  return name.length > NOVA_PROJECT_NAME_MAX ? name.slice(0, NOVA_PROJECT_NAME_MAX).trimEnd() : name;
}

/** `opp.yaml`'s recorded Project id, or null. Accepts the parsed opp.yaml. */
export function recordedNovaProjectId(oppYaml: unknown): string | null {
  const nova = (oppYaml as { nova?: { project_id?: unknown } } | null | undefined)?.nova;
  const id = nova?.project_id;
  return typeof id === 'string' && id.trim() ? id.trim() : null;
}

export type NovaProjectPlan =
  | { action: 'reuse'; projectId: string; name: string }
  | { action: 'adopt'; projectId: string; name: string }
  | { action: 'create'; name: string };

export class NovaProjectError extends Error {
  constructor(
    readonly code: 'RECORDED_PROJECT_MISSING' | 'RECORDED_PROJECT_READ_ONLY' | 'RECORDED_PROJECT_PERSONAL' | 'AMBIGUOUS_PROJECT_NAME' | 'NOT_RECORDED',
    message: string,
  ) {
    super(message);
    this.name = 'NovaProjectError';
  }
}

/**
 * Decide reuse / adopt / create from `list_projects` and what `opp.yaml`
 * recorded. Pure.
 */
export function planNovaProject(input: {
  opp: string;
  workspace?: string | null;
  recordedProjectId: string | null;
  projects: NovaProjectRow[];
}): NovaProjectPlan {
  const name = novaProjectName(input.opp, input.workspace);
  const { recordedProjectId, projects } = input;

  if (recordedProjectId) {
    const row = projects.find((p) => p.project_id === recordedProjectId);
    if (!row) {
      throw new NovaProjectError(
        'RECORDED_PROJECT_MISSING',
        `opp.yaml nova.project_id ${recordedProjectId} is not among this Nova key's Projects. ` +
          'Projects cannot be deleted, so this is the wrong key or a removed membership, not a gone Project. ' +
          'Fix the key (list_projects must show it) or, if the record is wrong, clear opp.yaml nova.project_id deliberately. ' +
          'Never create a second Project for the opp to route around it.',
      );
    }
    if (row.personal) {
      throw new NovaProjectError(
        'RECORDED_PROJECT_PERSONAL',
        `opp.yaml nova.project_id ${recordedProjectId} is the key's Personal Project, which every ACE build shares (ace#3126). Clear it so the opp gets its own.`,
      );
    }
    if (row.role && !EDIT_ROLES.has(row.role)) {
      throw new NovaProjectError(
        'RECORDED_PROJECT_READ_ONLY',
        `This Nova key is a ${row.role} in Project ${recordedProjectId} ("${row.name}"); building there needs editor or higher.`,
      );
    }
    return { action: 'reuse', projectId: row.project_id, name: row.name };
  }

  const named = projects.filter((p) => !p.personal && p.name.trim() === name);
  if (named.length > 1) {
    throw new NovaProjectError(
      'AMBIGUOUS_PROJECT_NAME',
      `${named.length} Nova Projects are named "${name}" (${named.map((p) => p.project_id).join(', ')}). ` +
        'Record the right one in opp.yaml nova.project_id by hand; ACE will not guess between permanent Projects.',
    );
  }
  if (named.length === 1) return { action: 'adopt', projectId: named[0].project_id, name };
  return { action: 'create', name };
}

type Call = (name: string, args: Record<string, unknown>) => Promise<unknown>;

export interface ResolvedNovaProject {
  projectId: string;
  name: string;
  action: NovaProjectPlan['action'];
  /** True when `opp.yaml` must be written: anything but a plain reuse. */
  needsRecord: boolean;
}

/** Normalise a `list_projects` answer to its rows. */
export function projectRowsOf(raw: unknown): NovaProjectRow[] {
  const list = (raw as { projects?: unknown })?.projects;
  if (!Array.isArray(list)) throw new Error(`list_projects returned no projects array: ${JSON.stringify(raw).slice(0, 300)}`);
  return list.filter(
    (p): p is NovaProjectRow => !!p && typeof p.project_id === 'string' && typeof p.name === 'string',
  );
}

/**
 * Find or create the opp's Project. Only `allowCreate` may call
 * `create_project`; without it a `create` plan throws `NOT_RECORDED`, so a
 * read-only caller can never make a permanent Project by accident.
 */
export async function resolveNovaProject(
  input: {
    opp: string;
    workspace?: string | null;
    recordedProjectId: string | null;
    allowCreate: boolean;
  },
  opts: NovaRpcOptions & { call?: Call } = {},
): Promise<ResolvedNovaProject> {
  const call: Call = opts.call ?? ((n, a) => novaCall(n, a, opts));
  const projects = projectRowsOf(await call('list_projects', {}));
  const plan = planNovaProject({ ...input, projects });
  if (plan.action !== 'create') {
    return { projectId: plan.projectId, name: plan.name, action: plan.action, needsRecord: plan.action !== 'reuse' };
  }
  if (!input.allowCreate) {
    throw new NovaProjectError(
      'NOT_RECORDED',
      `The opp has no Nova Project yet (none recorded, none named "${plan.name}"). Phase 3 creates it at build time.`,
    );
  }
  // The tool documents "return its project_id"; the exact envelope has not been
  // observed live (no Project was created to write this), so accept it at the
  // top level or under `project`, and refuse anything else loudly.
  const created = (await call('create_project', { name: plan.name })) as {
    project_id?: unknown;
    project?: { project_id?: unknown };
  };
  const raw = created?.project_id ?? created?.project?.project_id;
  const projectId = typeof raw === 'string' && raw ? raw : null;
  if (!projectId) throw new Error(`create_project returned no project_id: ${JSON.stringify(created).slice(0, 300)}`);
  return { projectId, name: plan.name, action: 'create', needsRecord: true };
}
