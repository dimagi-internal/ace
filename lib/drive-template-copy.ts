/**
 * Template copy restrictions in Drive: name them where they fail, and find them
 * before a run does (ace#3415, ace#3424, ace#3413).
 *
 * ## The failure class
 *
 * Every template consumer in ACE COPIES: `pdd-to-work-order` via
 * `docs_copy_template`, the deck skills via `slides_copy_template`. On
 * kaduna-graduation/20261112-2119 the work-order copy failed twice with
 * Drive's bare `This file cannot be copied by the user.`. The message named
 * no file and no restriction, so the run could not tell a copy restriction
 * (`copyRequiresWriterPermission`, or a shared-drive "restrict copy" setting)
 * from a sharing gap, and Phase 1 ended partial. The same week ace@ also got
 * `cannotDownloadFile` / `cannotExportFile` on run files in the same shared
 * drive (ace#3424, ace#3413).
 *
 * Re-probed 2026-12-01 as ace@ (files.get, then a real files.copy into a
 * scratch folder that was then trashed): the template and the #3424 archive
 * both answered `canCopy: true, canDownload: true,
 * copyRequiresWriterPermission: false` with no download restriction, and the
 * copy succeeded. The restriction was Drive-side and transient. This module
 * makes the next one name itself.
 *
 * Two halves:
 *  - `describeTemplateCopyFailure`: the error text `docs_copy_template` returns,
 *    with the template id, the Drive reason and what to change.
 *  - `assessTemplateCopyability` + `planTemplateCopyLines`: the doctor's
 *    `<label>_copyable` lines, read from `files.get` capabilities (no copy is
 *    made, so the probe leaves nothing in Drive).
 */

/** The Drive reasons a template copy hits, plus a catch-all. */
export type DriveCopyRestriction =
  | 'cannotCopyFile'
  | 'cannotDownloadFile'
  | 'cannotExportFile'
  | 'notFound'
  | 'insufficientFilePermissions'
  | 'other';

const KNOWN_REASONS: readonly DriveCopyRestriction[] = [
  'cannotCopyFile',
  'cannotDownloadFile',
  'cannotExportFile',
  'notFound',
  'insufficientFilePermissions',
];

/** The message text Drive sends for each reason, for errors whose `reason` was stripped. */
const MESSAGE_PATTERNS: ReadonlyArray<[RegExp, DriveCopyRestriction]> = [
  [/cannot be copied/i, 'cannotCopyFile'],
  [/cannot be downloaded/i, 'cannotDownloadFile'],
  [/cannot be exported/i, 'cannotExportFile'],
  [/file not found/i, 'notFound'],
  [/insufficient permissions?/i, 'insufficientFilePermissions'],
];

/**
 * The Drive `reason` behind an error from the googleapis client. Reads the
 * structured `errors[].reason` first (gaxios puts it on the error and on
 * `response.data.error.errors`), then falls back to the message text.
 */
export function resolveDriveErrorReason(err: unknown): DriveCopyRestriction {
  const e = err as any;
  const reasons: unknown[] = [
    ...(Array.isArray(e?.errors) ? e.errors : []),
    ...(Array.isArray(e?.response?.data?.error?.errors) ? e.response.data.error.errors : []),
  ].map((x: any) => x?.reason);
  for (const r of reasons) {
    if (typeof r === 'string' && (KNOWN_REASONS as readonly string[]).includes(r)) {
      return r as DriveCopyRestriction;
    }
  }
  const msg = String(e?.message ?? e ?? '');
  for (const [re, reason] of MESSAGE_PATTERNS) if (re.test(msg)) return reason;
  return 'other';
}

const REMEDY: Record<DriveCopyRestriction, string> = {
  cannotCopyFile:
    "Drive refuses to copy this file for ace@. Either the file has copyRequiresWriterPermission set (Share > settings: 'Viewers and commenters can see the option to download, print, and copy' is off) and ace@ is below Writer, or its shared drive restricts copying. Turn the setting off or make ace@ a Writer/Content manager; a shared-drive setting is the drive manager's change.",
  cannotDownloadFile:
    "Drive refuses to download this file for ace@: a download restriction on the file or its shared drive. Lift it on the file, or ask the shared drive's manager to.",
  cannotExportFile:
    "Drive refuses to export this file for ace@: a download/export restriction on the file or its shared drive. Lift it on the file, or ask the shared drive's manager to.",
  notFound:
    'ace@ cannot see this file: it is not shared with ace@, or the id is wrong. Share it with ace@ (Viewer is enough to copy unless copying is restricted), or re-point the env var.',
  insufficientFilePermissions:
    'ace@ lacks the permission this call needs on the file or the destination folder. Check ace@ is a member of both.',
  other: 'Not a known Drive copy restriction; see the Drive message above.',
};

/**
 * The error text for a failed template copy: the template id, the Drive reason
 * and the change that clears it, with Drive's own message kept verbatim.
 */
export function describeTemplateCopyFailure(templateDocId: string, err: unknown): string {
  const reason = resolveDriveErrorReason(err);
  const original = String((err as any)?.message ?? err ?? 'unknown error');
  return (
    `Copy of template ${templateDocId} failed (${reason}): ${original} ` +
    `${REMEDY[reason]} Run /ace:doctor: its *_copyable lines read canCopy for every configured template.`
  );
}

/** The fields the doctor reads with files.get. */
export const TEMPLATE_COPY_FIELDS =
  'name, capabilities(canCopy), copyRequiresWriterPermission';

export interface TemplateFileMeta {
  name?: string | null;
  capabilities?: { canCopy?: boolean | null } | null;
  copyRequiresWriterPermission?: boolean | null;
}

export type TemplateCopyVerdict = 'copyable' | 'not_copyable' | 'unknown';

/**
 * What files.get says about copying. A missing `canCopy` is `unknown`, not
 * copyable: the old inline probe read `canCopy !== false`, so a response that
 * left the field out passed.
 */
export function assessTemplateCopyability(meta: TemplateFileMeta): {
  verdict: TemplateCopyVerdict;
  copyRestricted: boolean;
} {
  const canCopy = meta.capabilities?.canCopy;
  const copyRestricted = meta.copyRequiresWriterPermission === true;
  if (canCopy === true) return { verdict: 'copyable', copyRestricted };
  if (canCopy === false) return { verdict: 'not_copyable', copyRestricted };
  return { verdict: 'unknown', copyRestricted };
}

export interface TemplateEnvEntry {
  envVar: string;
  label: string;
  consumer: string;
  id: string;
}

/** Templates ACE copies, by env var. */
export const KNOWN_DRIVE_TEMPLATES: ReadonlyArray<Omit<TemplateEnvEntry, 'id'>> = [
  { envVar: 'WORK_ORDER_TEMPLATE_ID', label: 'work_order_template', consumer: 'pdd-to-work-order (docs_copy_template)' },
  { envVar: 'ACE_TRAINING_DECK_TEMPLATE_ID', label: 'training_deck_template', consumer: 'training-deck-render (slides_copy_template)' },
  { envVar: 'ACE_PARTNERSHIP_DECK_TEMPLATE_ID', label: 'partnership_deck_template', consumer: 'partnership-deck-build (slides_copy_template)' },
];

/**
 * Env vars that name a Drive template, i.e. every `*_TEMPLATE_ID` that is set,
 * known ones first. `OCS_*` ids are OCS chatbots, not Drive files, so they are
 * left out.
 */
export function resolveDriveTemplateEnv(env: Record<string, string | undefined>): TemplateEnvEntry[] {
  const out: TemplateEnvEntry[] = [];
  const seen = new Set<string>();
  for (const t of KNOWN_DRIVE_TEMPLATES) {
    seen.add(t.envVar);
    const id = env[t.envVar]?.trim();
    if (id) out.push({ ...t, id });
  }
  for (const key of Object.keys(env).sort()) {
    if (seen.has(key) || !/_TEMPLATE_ID$/.test(key) || key.startsWith('OCS_')) continue;
    const id = env[key]?.trim();
    if (!id) continue;
    out.push({ envVar: key, label: key.toLowerCase().replace(/_id$/, ''), consumer: 'the skill that copies it', id });
  }
  return out;
}

export type TemplateProbeResult =
  | { ok: true; meta: TemplateFileMeta }
  | { ok: false; error: unknown };

/**
 * The doctor lines for one template, in pass()/warn() shape (`PASS …`,
 * `WARN …` + `  fix: …`).
 */
export function planTemplateCopyLines(
  entry: TemplateEnvEntry,
  probe: TemplateProbeResult,
  account = 'ace@dimagi-ai.com',
): string[] {
  const { envVar, label, consumer, id } = entry;
  if (!probe.ok) {
    const reason = resolveDriveErrorReason(probe.error);
    const msg = String((probe.error as any)?.message ?? probe.error);
    return [
      `WARN ${label}_access: ${envVar}=${id} is set but ${account} cannot read it (${reason}: ${msg})`,
      `  fix: ${REMEDY[reason]} Otherwise ${consumer} fails mid-run.`,
    ];
  }
  const name = probe.meta.name ?? '';
  const lines = [`PASS ${label}_access: ${account} can read ${envVar} ("${name}")`];
  const { verdict, copyRestricted } = assessTemplateCopyability(probe.meta);
  if (verdict === 'copyable') {
    lines.push(`PASS ${label}_copyable: Drive reports canCopy=true for ${envVar}=${id}`);
  } else if (verdict === 'not_copyable') {
    lines.push(
      `WARN ${label}_copyable: ${account} can READ ${envVar}=${id} but Drive reports canCopy=false` +
        (copyRestricted ? ' (copyRequiresWriterPermission=true on the file)' : ' (copyRequiresWriterPermission is off, so the restriction is on the shared drive or ace@ lacks a role)'),
      `  fix: ${REMEDY.cannotCopyFile} Otherwise ${consumer} fails mid-run with 'This file cannot be copied by the user'.`,
    );
  } else {
    lines.push(
      `WARN ${label}_copyable: Drive did not return capabilities.canCopy for ${envVar}=${id}, so copyability is unknown`,
      `  fix: re-run /ace:doctor; if it persists, copy the template once by hand as ${account} to confirm ${consumer} can.`,
    );
  }
  return lines;
}
