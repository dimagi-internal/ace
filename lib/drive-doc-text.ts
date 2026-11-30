/**
 * Read a native Google Doc as plain text, falling back to the Docs API when
 * Drive refuses the export (ace#3414).
 *
 * WHY: some Docs in ACE's opp folders are export-restricted for ace@ even
 * though ace@ is `fileOrganizer` on them (a "disable download/copy" setting on
 * the file or its folder). `files.export` then answers
 * `403 cannotExportFile — "This file cannot be exported by the user."`, while
 * `docs.documents.get` on the same id returns the full content. Observed on
 * kaduna-graduation/20261112-2119 (`inputs/operator-rulings.yaml`, the run's
 * `decisions.yaml`) and smallholder-seasonal `opp.yaml` (2026-11-18): one
 * unexportable inputs file blocked every `decisions_append_rows` write for the
 * run, and `drive_read_file` failed on files `docs_get` read fine.
 *
 * Contract:
 *  - try `files.export` first (the normal path, unchanged);
 *  - on a 403 `cannotExportFile` for a Google-Docs mimeType, read the doc via
 *    `documents.get` and concatenate its paragraph text runs (tables included);
 *  - if that fails too, throw an error NAMING the file and the restriction;
 *  - any other export error, or any error on a non-Docs mimeType, propagates
 *    unchanged.
 */

export const GOOGLE_DOC_MIME = 'application/vnd.google-apps.document';

/** Minimal Drive surface this helper needs (matches googleapis' drive_v3). */
export interface ExportDriveClient {
  files: {
    export: (params: any, options?: any) => Promise<{ data: unknown }>;
  };
}

/** Minimal Docs surface this helper needs (matches googleapis' docs_v1). */
export interface DocsGetClient {
  documents: {
    get: (params: any, options?: any) => Promise<{ data: unknown }>;
  };
}

export interface ReadDocTextArgs {
  fileId: string;
  mimeType: string;
  /** For error messages only. */
  name?: string;
  exportAs?: string;
  driveClient: ExportDriveClient;
  docsClient: DocsGetClient;
  /** Optional wrapper (e.g. transient retry) applied to each API call. */
  retry?: <T>(op: () => Promise<T>) => Promise<T>;
}

/** True when a googleapis error is Drive's "export refused" 403. */
export function isCannotExportError(err: unknown): boolean {
  const e = err as any;
  if (!e) return false;
  const status = e.code ?? e.status ?? e.response?.status;
  const reasons: string[] = [
    ...(Array.isArray(e.errors) ? e.errors.map((x: any) => x?.reason) : []),
    ...(Array.isArray(e.response?.data?.error?.errors)
      ? e.response.data.error.errors.map((x: any) => x?.reason)
      : []),
    e.response?.data?.error?.reason,
  ].filter(Boolean);
  const message = String(e.message ?? '');
  const reasonHit =
    reasons.includes('cannotExportFile') ||
    /cannotExportFile/.test(message) ||
    /cannot be exported by the user/i.test(message);
  // Status may be absent when the error was re-thrown as a plain Error whose
  // message is the JSON body; the reason string alone is unambiguous.
  return reasonHit && (status === undefined || Number(status) === 403 || /403/.test(message));
}

/** Concatenate every text run in a Docs API structural-element list. */
export function structuralElementsToText(content: any[] | undefined): string {
  let out = '';
  for (const el of content ?? []) {
    if (el?.paragraph) {
      for (const pe of el.paragraph.elements ?? []) {
        if (typeof pe?.textRun?.content === 'string') out += pe.textRun.content;
      }
    } else if (el?.table) {
      for (const row of el.table.tableRows ?? []) {
        for (const cell of row.tableCells ?? []) {
          out += structuralElementsToText(cell.content);
        }
      }
    } else if (el?.tableOfContents) {
      out += structuralElementsToText(el.tableOfContents.content);
    }
  }
  return out;
}

/** Plain text of a `documents.get` response (first tab / legacy body). */
export function docsDocumentToText(doc: any): string {
  const body = doc?.body ?? doc?.tabs?.[0]?.documentTab?.body;
  return structuralElementsToText(body?.content);
}

export async function readGoogleDocText(args: ReadDocTextArgs): Promise<string> {
  const { fileId, mimeType, name, exportAs = 'text/plain', driveClient, docsClient } = args;
  const retry = args.retry ?? (<T>(op: () => Promise<T>) => op());
  try {
    const resp = await retry(() =>
      driveClient.files.export({ fileId, mimeType: exportAs }, { responseType: 'text' }),
    );
    return resp.data as string;
  } catch (exportErr) {
    if (mimeType !== GOOGLE_DOC_MIME || !isCannotExportError(exportErr)) throw exportErr;
    try {
      const resp = await retry(() => docsClient.documents.get({ documentId: fileId }));
      return docsDocumentToText(resp.data);
    } catch (docsErr) {
      const label = name ? `"${name}" (${fileId})` : fileId;
      throw new Error(
        `doc_export_restricted: Google Doc ${label} cannot be exported by this account ` +
          `(Drive 403 cannotExportFile — a download/copy restriction on the file or its folder), ` +
          `and the Docs API fallback also failed: ${(docsErr as Error)?.message ?? String(docsErr)}. ` +
          `Lift the restriction or re-create the file as a normal Doc.`,
      );
    }
  }
}
