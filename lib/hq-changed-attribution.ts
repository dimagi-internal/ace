/**
 * Is every change Nova's `upload_app_to_hq` reports as `hq_changed` one that
 * ACE's own `app-hq-settings` pass made? (dimagi-internal/ace#3409)
 *
 * `app-hq-settings` writes two things straight to the HQ draft after every
 * upload, because Nova's blueprint has no field for them: camera-only capture
 * (`appearance="acquire"` on each image `<upload>`, via `commcare_patch_xform`)
 * and grid menus (`commcare_set_menu_display` on every module +
 * `commcare_set_app_menu_display`). Nova's baseline comparison sees those as
 * "changed in CommCare HQ since Nova last published it", so the NEXT upload of
 * any app that has been through the settings pass refuses with `hq_changed`
 * before sending anything. Observed live on HQ app
 * `a2e3f3f6afa7439c951e4aef7cb223f2` (thread `1a1691a41973d718`):
 *
 *   remote_changes[0].parts: ["The menu “Register a water point”",
 *     "The form “Register water point” …", "The menu “Follow-up visit”",
 *     "The form “Follow-up visit” …"]
 *
 * The resolution is to re-call with `discard_hq_changes: [{kind,
 * nova_resource_id, observed_digest}]` (shape from the Nova tool schema). That
 * WRITES OVER the HQ edit, so it is safe only when the edit is ACE's own —
 * a person's HQ edit must never be discarded unattended. This classifier is
 * that decision, and it fails closed: an entry is ours only when
 *   - it is `kind: "app"` (the settings pass never touches lookup tables or
 *     places),
 *   - Nova knows its baseline (`baseline_known !== false`),
 *   - it is measured since Nova's own publish (`since` absent or `published`
 *     — never `brought-in` / `changes-brought-in`),
 *   - it carries the three ids `discard_hq_changes` needs, and
 *   - every `parts` line is a menu or form the settings pass writes: a menu
 *     (every module is gridded) or a form with an image upload (camera-only),
 *     or the app-level part `A setting this app writes` when the footprint
 *     says the pass applied the app menu flags (`appSettings: true`, from the
 *     app-hq-settings summary `app_menu_flags: applied`; ace#3728).
 * Anything else — an unknown part shape, an app-level part the pass did not
 * write, a form without a photo — halts with the list. Discarding also reverts the settings pass's
 * writes, so `app-hq-settings` must be re-run after every discard.
 */

export interface HqRemoteChange {
  kind?: string;
  nova_resource_id?: string;
  observed_digest?: string;
  name?: string;
  hq_name?: string;
  parts?: unknown;
  baseline_known?: boolean;
  since?: unknown;
  can_bring_in?: boolean;
}

/** Display names the settings pass writes on this HQ app. */
export interface HqSettingsFootprint {
  /** Every module (menu) name — Step 4 grids all of them. */
  menus: string[];
  /** Forms carrying an image upload — Step 3 patches only these. */
  photoForms: string[];
  /**
   * The pass applied the app menu flags (`commcare_set_app_menu_display`;
   * summary `app_menu_flags: applied`), which Nova reports as the app-level
   * part `A setting this app writes`. Absent or false → that part halts.
   */
  appSettings?: boolean;
}

export interface DiscardEntry {
  kind: 'app' | 'lookup-table' | 'location';
  nova_resource_id: string;
  observed_digest: string;
}

export interface ForeignChange {
  name: string | undefined;
  reasons: string[];
}

export type HqChangedVerdict =
  /** Every entry is ACE's own settings pass: re-call with this, then re-run app-hq-settings. */
  | { action: 'discard'; discard_hq_changes: DiscardEntry[] }
  /** `remote_changes` empty: the app changed mid-publish; upload again, which lists the changes. */
  | { action: 'retry' }
  /** At least one entry is not attributable: halt and show the list to a person. */
  | { action: 'halt'; foreign: ForeignChange[] };

const PART = /^The (menu|form) “([^”]+)”/;
/** The part Nova's `upload_app_to_hq` reports for an app-level settings write (ace#3728). */
const APP_SETTINGS_PART = 'A setting this app writes';

function sinceIsPublished(since: unknown): boolean {
  if (since === undefined || since === null) return true;
  if (typeof since === 'string') return since === 'published';
  if (typeof since === 'object') {
    const kind = (since as Record<string, unknown>).kind ?? (since as Record<string, unknown>).since;
    return kind === 'published';
  }
  return false;
}

export function classifyHqChanged(
  remoteChanges: HqRemoteChange[] | undefined,
  footprint: HqSettingsFootprint,
): HqChangedVerdict {
  if (!Array.isArray(remoteChanges) || remoteChanges.length === 0) return { action: 'retry' };

  const menus = new Set(footprint.menus.map((n) => n.trim()));
  const photoForms = new Set(footprint.photoForms.map((n) => n.trim()));
  const foreign: ForeignChange[] = [];
  const discard: DiscardEntry[] = [];

  for (const c of remoteChanges) {
    const reasons: string[] = [];
    if (c.kind !== 'app') reasons.push(`kind ${JSON.stringify(c.kind)} is not the app`);
    if (c.baseline_known === false) reasons.push('Nova does not know what changed (baseline_known: false)');
    if (!sinceIsPublished(c.since)) reasons.push(`measured since ${JSON.stringify(c.since)}, not Nova's publish`);
    if (!c.nova_resource_id || !c.observed_digest) reasons.push('missing nova_resource_id / observed_digest');

    const parts = Array.isArray(c.parts) ? c.parts : [];
    if (parts.length === 0) reasons.push('no parts listed');
    for (const p of parts) {
      if (footprint.appSettings === true && typeof p === 'string' && p.trim() === APP_SETTINGS_PART) continue;
      const m = typeof p === 'string' ? PART.exec(p.trim()) : null;
      if (!m) {
        reasons.push(`part not attributable: ${JSON.stringify(p)}`);
        continue;
      }
      const [, what, name] = m;
      const known = what === 'menu' ? menus : photoForms;
      if (!known.has(name.trim())) {
        reasons.push(
          what === 'menu'
            ? `menu “${name}” is not one app-hq-settings grids`
            : `form “${name}” has no image upload app-hq-settings patches`,
        );
      }
    }

    if (reasons.length) foreign.push({ name: c.name, reasons });
    else
      discard.push({
        kind: 'app',
        nova_resource_id: c.nova_resource_id as string,
        observed_digest: c.observed_digest as string,
      });
  }

  return foreign.length ? { action: 'halt', foreign } : { action: 'discard', discard_hq_changes: discard };
}
