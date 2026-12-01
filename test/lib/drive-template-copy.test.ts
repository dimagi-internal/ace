import { describe, it, expect } from 'vitest';
import {
  assessTemplateCopyability,
  describeTemplateCopyFailure,
  planTemplateCopyLines,
  resolveDriveErrorReason,
  resolveDriveTemplateEnv,
} from '../../lib/drive-template-copy.js';

// ace#3415 / ace#3424 / ace#3413. kaduna-graduation/20261112-2119 got
// "This file cannot be copied by the user." from docs_copy_template with no
// template id and no restriction named.

/** The shape gaxios throws for a Drive 403, as googleapis surfaces it. */
function driveError(reason: string, message: string, onResponseOnly = false) {
  const e: any = new Error(message);
  e.code = 403;
  const errors = [{ domain: 'global', reason, message }];
  if (!onResponseOnly) e.errors = errors;
  e.response = { status: 403, data: { error: { code: 403, message, errors } } };
  return e;
}

const TEMPLATE = '1aQF6GvwzQerhUZJATm58dG3vqUC3IeKakjMmMrd4aOI';

describe('resolveDriveErrorReason', () => {
  it('reads the structured reason, on the error or only on the response body', () => {
    expect(resolveDriveErrorReason(driveError('cannotCopyFile', 'This file cannot be copied by the user.'))).toBe('cannotCopyFile');
    expect(resolveDriveErrorReason(driveError('cannotDownloadFile', 'x', true))).toBe('cannotDownloadFile');
  });

  it('falls back to Drive message text when the reason is missing', () => {
    expect(resolveDriveErrorReason(new Error('This file cannot be copied by the user.'))).toBe('cannotCopyFile');
    expect(resolveDriveErrorReason(new Error('This file cannot be exported by the user.'))).toBe('cannotExportFile');
    expect(resolveDriveErrorReason(new Error(`File not found: ${TEMPLATE}.`))).toBe('notFound');
  });

  it('negative control: an unrelated error is "other", not a copy restriction', () => {
    expect(resolveDriveErrorReason(new Error('socket hang up'))).toBe('other');
    expect(resolveDriveErrorReason(driveError('rateLimitExceeded', 'Rate Limit Exceeded'))).toBe('other');
  });
});

describe('describeTemplateCopyFailure', () => {
  it('names the template id, the restriction class and keeps Drive\'s message', () => {
    const msg = describeTemplateCopyFailure(TEMPLATE, driveError('cannotCopyFile', 'This file cannot be copied by the user.'));
    expect(msg).toContain(TEMPLATE);
    expect(msg).toContain('(cannotCopyFile)');
    expect(msg).toContain('This file cannot be copied by the user.');
    expect(msg).toContain('copyRequiresWriterPermission');
  });

  it('gives a sharing remedy, not a copy-restriction one, for notFound', () => {
    const msg = describeTemplateCopyFailure(TEMPLATE, driveError('notFound', `File not found: ${TEMPLATE}.`));
    expect(msg).toContain('(notFound)');
    expect(msg).not.toContain('copyRequiresWriterPermission');
  });
});

describe('assessTemplateCopyability', () => {
  it('reads canCopy true / false', () => {
    expect(assessTemplateCopyability({ capabilities: { canCopy: true } }).verdict).toBe('copyable');
    expect(assessTemplateCopyability({ capabilities: { canCopy: false }, copyRequiresWriterPermission: true })).toEqual({ verdict: 'not_copyable', copyRestricted: true });
  });

  it('negative control: a missing canCopy is unknown, not copyable (the old probe read !== false)', () => {
    expect(assessTemplateCopyability({}).verdict).toBe('unknown');
    expect(assessTemplateCopyability({ capabilities: {} }).verdict).toBe('unknown');
  });
});

describe('resolveDriveTemplateEnv', () => {
  it('returns set known templates first, then other *_TEMPLATE_ID keys, never OCS ids', () => {
    const got = resolveDriveTemplateEnv({
      WORK_ORDER_TEMPLATE_ID: TEMPLATE,
      ACE_TRAINING_DECK_TEMPLATE_ID: '',
      ACE_PARTNERSHIP_DECK_TEMPLATE_ID: 'deck1',
      OCS_GOLDEN_TEMPLATE_ID: '12345',
      ACE_FAQ_TEMPLATE_ID: 'faq1',
      UNRELATED: 'x',
    });
    expect(got.map((e) => e.envVar)).toEqual(['WORK_ORDER_TEMPLATE_ID', 'ACE_PARTNERSHIP_DECK_TEMPLATE_ID', 'ACE_FAQ_TEMPLATE_ID']);
    expect(got[2].label).toBe('ace_faq_template');
  });
});

describe('planTemplateCopyLines', () => {
  const entry = { envVar: 'WORK_ORDER_TEMPLATE_ID', label: 'work_order_template', consumer: 'pdd-to-work-order (docs_copy_template)', id: TEMPLATE };

  it('passes access and copy for a copyable template (live shape, 2026-12-01)', () => {
    const lines = planTemplateCopyLines(entry, {
      ok: true,
      meta: { name: 'ACE Work Order Template', capabilities: { canCopy: true }, copyRequiresWriterPermission: false },
    });
    expect(lines).toEqual([
      'PASS work_order_template_access: ace@dimagi-ai.com can read WORK_ORDER_TEMPLATE_ID ("ACE Work Order Template")',
      `PASS work_order_template_copyable: Drive reports canCopy=true for WORK_ORDER_TEMPLATE_ID=${TEMPLATE}`,
    ]);
  });

  it('warns with a fix line when readable but not copyable', () => {
    const lines = planTemplateCopyLines(entry, {
      ok: true,
      meta: { name: 'T', capabilities: { canCopy: false }, copyRequiresWriterPermission: true },
    });
    expect(lines[1]).toMatch(/^WARN work_order_template_copyable: .*canCopy=false \(copyRequiresWriterPermission=true/);
    expect(lines[2]).toMatch(/^ {2}fix: /);
  });

  it('warns on an unreadable template with the reason class', () => {
    const lines = planTemplateCopyLines(entry, { ok: false, error: driveError('notFound', `File not found: ${TEMPLATE}.`) });
    expect(lines[0]).toMatch(/^WARN work_order_template_access: .*\(notFound: File not found/);
    expect(lines.some((l) => l.startsWith('PASS'))).toBe(false);
  });
});
