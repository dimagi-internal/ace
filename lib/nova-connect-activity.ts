/**
 * Read Connect off a Nova blueprint, in either shape Nova has served.
 *
 * `voidcraft-labs/commcare-nova#949` (merged 2026-11-27) moved Connect out of
 * a per-form `connect` block and an app-level `connect` type into FIELDS
 * (ace#3563):
 *
 *   - app:  `get_app` → `app.connectRoles: ("learn" | "deliver")[]`; no `app.connect`.
 *   - form: no `form.connect`. Each Connect marker is a field of
 *           `kind: "connect_activity"`, anywhere in the field tree (groups
 *           included), carrying an `activity` whose `kind` is one of:
 *             `learning-module` {name, description, estimatedHours}
 *             `assessment`      {score}
 *             `delivery`        {name, entityId?, entityName?, workAreaId?}
 *             `assigned-task`   {name, description}
 *
 * Observed live 2026-12-02: the `add_fields` input schema (tools/list) and
 * `get_form` read-backs on app 112e88d0-… (`chlor_visit`, a delivery) and
 * app e6bbc15e-… (`m01_program`, a learning-module; `final_quiz`, an
 * assessment with `score: "#form/user_score"`).
 *
 * Every reader of Connect markers goes through here so the legacy shape
 * (`form.connect.{learn_module, assessment, deliver_unit}`, `app.connect`)
 * keeps reading for older snapshots and fixtures, and the next reshaping is
 * one file.
 */

export type ConnectRole = 'learn' | 'deliver';

type Json = Record<string, any>;

/** The app's Connect roles: `connectRoles` (Nova ≥ #949), else legacy `connect`. */
export function appConnectRoles(app: Json | null | undefined): ConnectRole[] {
  const roles = app?.connectRoles;
  if (Array.isArray(roles)) return roles.filter((r): r is ConnectRole => r === 'learn' || r === 'deliver');
  const legacy = app?.connect;
  return legacy === 'learn' || legacy === 'deliver' ? [legacy] : [];
}

/** Human spelling for a message: `["deliver"]`, or the legacy value, or `absent`. */
export function describeAppConnect(app: Json | null | undefined): string {
  if (Array.isArray(app?.connectRoles)) return `[${app!.connectRoles.join(', ')}]`;
  return app?.connect ?? 'absent';
}

/**
 * One Connect marker, normalised. `kind` uses ACE's historical names so the
 * lint messages and the coverage skill keep one vocabulary.
 */
export interface ConnectMarker {
  kind: 'learn_module' | 'assessment' | 'deliver_unit' | 'assigned_task';
  /** The activity field's id (new shape) or the block's `id` (legacy). */
  id: string;
  name: string | null;
  /** learn_module: `estimatedHours` (new) / `time_estimate` (legacy). */
  timeEstimate: unknown;
  /** assessment: `score` (new) / `user_score` (legacy). */
  score: unknown;
  /** deliver_unit: `entityId` (new) / `entity_id` (legacy). */
  entityId: unknown;
  entityName: unknown;
  /** Where it was read: a field path like `#form/grp/chlor_visit`, or `form.connect.<kind>`. */
  source: string;
}

const ACTIVITY_KIND: Record<string, ConnectMarker['kind']> = {
  'learning-module': 'learn_module',
  assessment: 'assessment',
  delivery: 'deliver_unit',
  'assigned-task': 'assigned_task',
};

function fromActivity(field: Json, path: string): ConnectMarker | null {
  const a = field?.activity ?? {};
  const kind = ACTIVITY_KIND[a.kind];
  if (!kind) return null;
  return {
    kind,
    id: String(field?.id ?? ''),
    name: typeof a.name === 'string' ? a.name : null,
    timeEstimate: a.estimatedHours,
    score: a.score,
    entityId: a.entityId,
    entityName: a.entityName,
    source: path,
  };
}

function fromLegacy(kind: ConnectMarker['kind'], b: Json): ConnectMarker {
  return {
    kind,
    id: String(b?.id ?? ''),
    name: typeof b?.name === 'string' ? b.name : null,
    timeEstimate: b?.time_estimate ?? b?.timeEstimate,
    score: b?.user_score,
    entityId: b?.entity_id,
    entityName: b?.entity_name,
    source: `form.connect.${kind}`,
  };
}

/** Every Connect marker one form carries — activity fields (any depth) plus any legacy block. */
export function formConnectMarkers(form: Json | null | undefined): ConnectMarker[] {
  const out: ConnectMarker[] = [];
  const walk = (fields: Json[] | undefined, prefix: string) => {
    for (const f of fields ?? []) {
      const path = `${prefix}/${f?.id}`;
      if (f?.kind === 'connect_activity') {
        const m = fromActivity(f, path);
        if (m) out.push(m);
      }
      walk(f?.children, path);
    }
  };
  walk(form?.fields, '#form');
  const c = form?.connect;
  if (c && typeof c === 'object') {
    if (c.learn_module) out.push(fromLegacy('learn_module', c.learn_module));
    if (c.assessment) out.push(fromLegacy('assessment', c.assessment));
    if (c.deliver_unit) out.push(fromLegacy('deliver_unit', c.deliver_unit));
  }
  return out;
}

/** The distinct marker kinds a form carries, in a stable order. */
export function formConnectKinds(form: Json | null | undefined): ConnectMarker['kind'][] {
  const order: ConnectMarker['kind'][] = ['learn_module', 'assessment', 'deliver_unit', 'assigned_task'];
  const have = new Set(formConnectMarkers(form).map((m) => m.kind));
  return order.filter((k) => have.has(k));
}
