/**
 * PlaywrightBackend.importPayments (connect_import_payments). Contract from
 * upstream source (dimagi/commcare-connect):
 * - views `payment_import`: multipart file field `payments`, csv|xlsx, queues
 *   `bulk_update_payments_task`, 302 → worker_payments tab `?payment_import_task_id=<id>`;
 * - views `render_payment_import_progress`: `HX-Refresh: true` when finished
 *   without row errors, else templates/opportunity/payment_import_modal.html
 *   (polls itself with `hx-trigger="every 2s"` while running);
 * - visit_import.py PAYMENT_COLS: username, payment amount, payment date
 *   (yyyy-mm-dd), payment method, payment operator (headers lowercased).
 */
import { describe, it, expect } from 'vitest';
import type { APIRequestContext, APIResponse } from 'playwright';
import { PlaywrightBackend, buildPaymentsCsv, parsePaymentImportModal } from '../../../../mcp/connect/backends/playwright.js';

interface Step { status: number; body?: string; headers?: Record<string, string> }

function ctx(steps: { get: Step[]; post: Step[] }, seen: Array<{ method: string; url: string; opts?: any }>): APIRequestContext {
  let g = 0;
  let p = 0;
  const resp = (s: Step) => ({ status: () => s.status, headers: () => s.headers ?? {}, text: async () => s.body ?? '' }) as unknown as APIResponse;
  return {
    get: async (url: string, opts?: any) => { seen.push({ method: 'GET', url, opts }); return resp(steps.get[g++]); },
    post: async (url: string, opts?: any) => { seen.push({ method: 'POST', url, opts }); return resp(steps.post[p++]); },
  } as unknown as APIRequestContext;
}

const TAB = '<form><input type="hidden" name="csrfmiddlewaretoken" value="tok123"></form>';
const RUNNING = '<div id="payment-import-modal"><div hx-get="/x" hx-trigger="every 2s">spinner</div></div>';
const FAILED = '<div id="payment-import-modal"><div><ul><li>Row 2: <b>Username</b> not found</li></ul></div></div>';

function backend(steps: { get: Step[]; post: Step[] }, seen: Array<{ method: string; url: string; opts?: any }>) {
  return new PlaywrightBackend({ baseUrl: 'https://connect.dimagi.com', csrfToken: 'fallback', request: ctx(steps, seen) });
}

describe('buildPaymentsCsv', () => {
  it('writes Connect\'s five payment columns, one row per payment', () => {
    expect(buildPaymentsCsv([{ username: 'abc', amount: 6000, payment_date: '2026-12-03', payment_method: 'mobile money', payment_operator: 'MTN, NG' }]))
      .toBe('Username,Payment Amount,Payment Date (YYYY-MM-DD),Payment Method,Payment Operator\nabc,6000,2026-12-03,mobile money,"MTN, NG"\n');
  });
  it('refuses a bad date or amount before anything is sent', () => {
    expect(() => buildPaymentsCsv([{ username: 'a', amount: 1, payment_date: '03/12/2026' }])).toThrow(/YYYY-MM-DD/);
    expect(() => buildPaymentsCsv([{ username: 'a', amount: -1 }])).toThrow(/non-negative/);
  });
});

describe('parsePaymentImportModal', () => {
  it('reads a running import as not finished', () => {
    expect(parsePaymentImportModal(RUNNING)).toEqual({ finished: false, errors: [] });
  });
  it('reads a finished import\'s row errors', () => {
    expect(parsePaymentImportModal(FAILED)).toEqual({ finished: true, errors: ['Row 2: Username not found'] });
  });
});

describe('PlaywrightBackend.importPayments', () => {
  it('uploads the CSV with the page CSRF token and reports done on HX-Refresh', async () => {
    const seen: Array<{ method: string; url: string; opts?: any }> = [];
    const b = backend({
      get: [{ status: 200, body: TAB }, { status: 200, body: RUNNING }, { status: 200, headers: { 'hx-refresh': 'true' } }],
      post: [{ status: 302, headers: { location: '/a/nm/opportunity/opp-1/workers/payments/?payment_import_task_id=task-9' } }],
    }, seen);
    const r = await b.importPayments({ organization_slug: 'nm', opportunity_id: 'opp-1', payments: [{ username: 'abc', amount: 6000 }] });
    expect(r).toEqual({ task_id: 'task-9', rows: 1, status: 'done', errors: [] });
    const post = seen.find((s) => s.method === 'POST')!;
    expect(post.url).toBe('/a/nm/opportunity/opp-1/payment_import/');
    expect(post.opts.multipart.csrfmiddlewaretoken).toBe('tok123');
    expect(post.opts.multipart.payments.buffer.toString()).toContain('abc,6000');
    expect(seen.filter((s) => s.method === 'GET').map((s) => s.url)).toEqual([
      '/a/nm/opportunity/opp-1/workers/payments/',
      '/a/nm/opportunity/payment_import_status/task-9',
      '/a/nm/opportunity/payment_import_status/task-9',
    ]);
  });

  it('reports the rows Connect refused (nothing written)', async () => {
    const seen: Array<{ method: string; url: string; opts?: any }> = [];
    const b = backend({
      get: [{ status: 200, body: TAB }, { status: 200, body: FAILED }],
      post: [{ status: 302, headers: { location: '/a/nm/opportunity/opp-1/workers/payments/?payment_import_task_id=t' } }],
    }, seen);
    const r = await b.importPayments({ organization_slug: 'nm', opportunity_id: 'opp-1', payments: [{ username: 'nobody', amount: 1 }] });
    expect(r.status).toBe('errors');
    expect(r.errors).toEqual(['Row 2: Username not found']);
  });

  it('reports an import Connect never queued', async () => {
    const seen: Array<{ method: string; url: string; opts?: any }> = [];
    const b = backend({ get: [{ status: 200, body: TAB }], post: [{ status: 302, headers: { location: '/a/nm/opportunity/opp-1/workers/payments/?' } }] }, seen);
    const r = await b.importPayments({ organization_slug: 'nm', opportunity_id: 'opp-1', payments: [{ username: 'a', amount: 1 }] });
    expect(r).toMatchObject({ task_id: null, status: 'errors' });
  });
});
