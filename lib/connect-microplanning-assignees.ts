/**
 * Parse the worker list Connect's microplanning page embeds in assignment mode.
 *
 * Connect has no token endpoint that maps every worker's OpportunityAccess id
 * to their username. `PATCH /export/opportunity/<id>/work_areas/bulk_update/`
 * assigns a work area by that access id, so whoever assigns needs the map. The
 * only full source is the session-auth page
 * `GET /a/<org>/microplanning/<opp uuid>/?assignment_mode=1`
 * (`microplanning_home`; `@opp_admin_access_required` + the `microplanning`
 * waffle flag). In assignment mode its template renders
 * `{{ assignees_json|json_script:"assignees-data" }}`, where `assignees_json` is
 * `OpportunityAccess.objects.filter(opportunity=…, accepted=True,
 * suspended=False).values("id", "user__name", "user__username", "user__user_id")`
 * (dimagi/commcare-connect `microplanning/views.py::_get_assignment_mode_context`,
 * `templates/microplanning/home.html`, read at main d256e76 on 2026-12-10).
 * Without `assignment_mode` the block is not rendered at all.
 *
 * Django's `json_script` escapes `<`, `>` and `&` as `<` etc., which
 * `JSON.parse` decodes, so the script body is parsed as-is.
 */

export interface MicroplanningAssignee {
  /** OpportunityAccess id: the value `work_areas/bulk_update/` takes as `opportunity_access`. */
  access_id: number;
  /** Connect username (the one `work_areas/` reads back as `username`). */
  username: string;
  name: string | null;
  /** Connect user id (`user__user_id`, a uuid string upstream). */
  user_id: string | null;
}

/** The page rendered without the `assignees-data` block: not assignment mode, or the template changed. */
export class MicroplanningAssigneesMissingError extends Error {
  constructor(where: string) {
    super(
      `${where}: no <script id="assignees-data"> on the microplanning page. Connect renders it only with ` +
        `?assignment_mode=1 for an opportunity admin with the microplanning flag on; if those hold, the ` +
        `template has changed upstream (dimagi/commcare-connect templates/microplanning/home.html).`,
    );
    this.name = 'MicroplanningAssigneesMissingError';
  }
}

const SCRIPT_RE = /<script\b[^>]*\bid\s*=\s*["']assignees-data["'][^>]*>([\s\S]*?)<\/script>/i;

/**
 * Extract `[{access_id, username, name, user_id}]` from the page HTML. Throws
 * `MicroplanningAssigneesMissingError` when the block is absent, and a plain
 * Error when it is present but not the expected shape — never an empty list
 * for a page it could not read (an empty list means "no accepted workers").
 */
export function parseMicroplanningAssignees(html: string, where = 'microplanning page'): MicroplanningAssignee[] {
  const m = SCRIPT_RE.exec(html);
  if (!m) throw new MicroplanningAssigneesMissingError(where);
  let data: unknown;
  try {
    data = JSON.parse(m[1].trim());
  } catch (e) {
    throw new Error(`${where}: assignees-data is not valid JSON (${(e as Error).message})`);
  }
  if (!Array.isArray(data)) throw new Error(`${where}: assignees-data is not a list`);
  return data.map((row, i) => {
    const r = (row ?? {}) as Record<string, unknown>;
    const id = typeof r.id === 'number' ? r.id : Number(r.id);
    const username = r.user__username;
    if (!Number.isInteger(id) || typeof username !== 'string' || !username) {
      throw new Error(`${where}: assignees-data row ${i} lacks an integer id or a username: ${JSON.stringify(row)}`);
    }
    return {
      access_id: id,
      username,
      name: typeof r.user__name === 'string' && r.user__name ? r.user__name : null,
      user_id: r.user__user_id == null || r.user__user_id === '' ? null : String(r.user__user_id),
    };
  });
}
