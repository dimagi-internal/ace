#!/usr/bin/env -S npx tsx
/**
 * llo-directory-intake — carry new responses of the standing LLO intake form into the LLO Directory
 * (skills/llo-directory-add § Standing approval: the LLO intake form). Run daily.
 *
 *   npx tsx scripts/llo-directory-intake.ts run                         # plan: writes nothing
 *   npx tsx scripts/llo-directory-intake.ts run --apply                 # write, then mark them processed
 *   npx tsx scripts/llo-directory-intake.ts run --apply --decisions f   # f: {"<sheet row>": {match, name, title, hqCity}}
 *
 * New organisations go through `llo-directory.ts batch-apply`, listed ones through `enrich-apply`
 * (blank cells only, plus a "not found" HQ Basis when the form fills the blank HQ City), so there is
 * still one writer. What was processed is `canopy cursor` state in ACE's Drive; naming a row in
 * --decisions runs it again regardless. An unsure match is reported once and never written. A failed
 * write is not marked processed.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolveGogIdentity } from '../lib/gog-identity.js';
import { fold, headerIndex, headerKey } from '../lib/llo-directory.js';
import { draftIntake, enrichmentFor, isNotFoundBasis, matchListed, samePerson, type IntakeDecision, type IntakeDraft, type Listed } from '../lib/llo-intake.js';
import { loadPluginEnv } from '../lib/load-plugin-env.js';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FORM_SHEET = '1EgegGew8YgLWfEn0EFYTieTJ-0B3bmun5tEVtllm4ik';
const FORM_TAB = 'Form Responses 1';
const CURSOR = 'llo-intake';

export interface Deps {
  sheetGet: (id: string, range: string) => string[][];
  /** `llo-directory.ts <args>`; its parsed JSON output (it exits 1 for "nothing written" and still prints it). */
  directory: (args: string[]) => any;
  cursor: (verb: 'since' | 'bump', items: { id: string; ts: string }[]) => any;
  today: () => string;
}
export interface RunOptions {
  apply: boolean;
  approver: string;
  decisions: Record<string, IntakeDecision>;
  out: string;
}
interface Difference { header: string; directory: string; form: string }
export interface Report {
  responses: number;
  applied: boolean;
  added: { form_row: number; org: string; organizations_row?: number; contacts_row?: number; draft: Omit<IntakeDraft, 'id' | 'ts'> }[];
  updated: { form_row: number; org: string; organizations_row: number; matched_by: string; filled: Record<string, string>; replaced: Difference[]; kept: Difference[]; contact_note?: string }[];
  needs_decision: { form_row: number; org: string; why: string }[];
  failed: { form_row: number; org: string; why: string }[];
}

export function run(opts: RunOptions, deps: Deps): Report {
  const contract = deps.directory(['contract']);
  const orgs = deps.sheetGet(contract.directoryId, `'${contract.organizationsTab}'!A:ZZ`);
  const contacts = deps.sheetGet(contract.directoryId, `'${contract.contactsTab}'!A:ZZ`);
  const [header, ...rows] = deps.sheetGet(FORM_SHEET, `'${FORM_TAB}'!A:ZZ`);
  const cell = (head: string[], row: string[], name: string) => {
    const i = headerIndex(head).get(headerKey(name));
    if (i === undefined) throw new Error(`The directory has no "${name}" column; its headers changed.`);
    return String(row[i] ?? '').trim();
  };
  const people = contacts.slice(1).map((r) => ({
    org: fold(cell(contacts[0], r, contract.orgNameHeader)),
    name: cell(contacts[0], r, 'Contact Full Name'),
    email: cell(contacts[0], r, 'Email Address'),
  }));
  const listed: Listed[] = orgs.slice(1).map((r, i) => ({ row: i + 2, name: cell(orgs[0], r, contract.orgNameHeader), website: cell(orgs[0], r, 'Website'), emails: [] as string[] })).filter((o) => o.name);
  for (const o of listed) o.emails = people.filter((p) => p.org === fold(o.name)).map((p) => p.email);

  const report: Report = { responses: 0, applied: opts.apply, added: [], updated: [], needs_decision: [], failed: [] };
  const drafts: IntakeDraft[] = [];
  rows.forEach((row, i) => {
    const sheetRow = i + 2;
    if (!row?.some((c) => String(c ?? '').trim())) return;
    try {
      drafts.push(draftIntake({ header, row, sheetRow, sheetUrl: `https://docs.google.com/spreadsheets/d/${FORM_SHEET}/edit`, today: deps.today(), approver: opts.approver, decision: opts.decisions[sheetRow] }));
    } catch (err) {
      report.failed.push({ form_row: sheetRow, org: '', why: (err as Error).message });
    }
  });
  const fresh = new Set((drafts.length ? deps.cursor('since', drafts.map(({ id, ts }) => ({ id, ts }))) : []).map((x: { id: string }) => x.id));
  const todo = drafts.filter((d) => fresh.has(d.id) || opts.decisions[d.sheetRow]);
  report.responses = todo.length;

  const done: IntakeDraft[] = [];
  const toAdd: IntakeDraft[] = [];
  fs.mkdirSync(opts.out, { recursive: true });
  const file = (name: string, data: unknown) => {
    const f = path.join(opts.out, name);
    fs.writeFileSync(f, JSON.stringify(data, null, 1));
    return f;
  };

  for (const d of todo) {
    const at = { form_row: d.sheetRow, org: d.orgName };
    const want = opts.decisions[d.sheetRow]?.match;
    if (want === 'skip') {
      done.push(d);
      continue;
    }
    const named = want && want !== 'new' ? listed.filter((o) => fold(o.name) === fold(want)) : [];
    if (want && want !== 'new' && named.length !== 1) {
      report.failed.push({ ...at, why: `the decision names ${JSON.stringify(want)}, which matches ${named.length} listed organisations` });
      continue;
    }
    const m = want === 'new' ? ({ kind: 'new' } as const) : named.length ? ({ kind: 'listed', org: named[0], by: 'decision' } as const) : matchListed(d, listed);
    if (m.kind === 'unsure') {
      report.needs_decision.push({ ...at, why: m.why });
      done.push(d);
    } else if (m.kind === 'new') {
      const twin = toAdd.find((x) => matchListed(d, [{ row: x.sheetRow, name: x.orgName, website: x.org.Website ?? '', emails: [x.contact['Email Address'] ?? ''] }]).kind !== 'new');
      // Left unprocessed on purpose: the next run finds the first one listed and fills its blanks from this one.
      if (twin) report.failed.push({ ...at, why: `looks like the same organisation as form row ${twin.sheetRow}, being added now; the next run picks it up` });
      else if (!d.contact['Email Address']) {
        report.needs_decision.push({ ...at, why: 'new, but the form gives no email address, which the directory needs' });
        done.push(d);
      } else toAdd.push(d);
    } else {
      try {
        const row = orgs[m.org.row - 1];
        const org: Record<string, string> = { ...enrichmentFor(d, (h) => cell(orgs[0], row, h)), [contract.orgNameHeader]: m.org.name };
        const args = ['--org', file(`org-${d.sheetRow}.json`, org)];
        if (org['HQ Basis'] && isNotFoundBasis(cell(orgs[0], row, 'HQ Basis'))) args.push('--replace', 'HQ Basis');
        const email = d.contact['Email Address'] ?? '';
        const mine = people.filter((p) => p.org === fold(m.org.name));
        const same = mine.filter((p) => email && p.email.toLowerCase() === email.toLowerCase());
        const samePersonHit = same.length === 1 && samePerson(same[0].name, d.contact['Contact Full Name'] ?? '');
        if (samePersonHit) {
          const { 'Role / Title': title = '', 'Phone Number': phone = '' } = d.contact;
          args.push('--contact-enrich', file(`contact-${d.sheetRow}.json`, { 'Email Address': same[0].email, 'Role / Title': title, 'Phone Number': phone }));
        }
        const plan = deps.directory(['enrich-plan', ...args]);
        if (plan.problems.length) throw new Error(plan.problems.join('; '));
        const cells = [...(plan.organizations?.cells ?? []), ...(plan.contact?.cells ?? [])];
        const differences = (action: string): Difference[] =>
          cells.filter((c: any) => c.action === action).map((c: any) => ({ header: c.header, directory: c.current, form: c.proposed }));
        if (opts.apply && plan.writes.length) {
          const res = deps.directory(['enrich-apply', ...args]);
          if (!res.ok) throw new Error(`the update did not verify: ${JSON.stringify(res.verify ?? res.reason)}`);
        }
        report.updated.push({
          ...at,
          org: m.org.name,
          organizations_row: m.org.row,
          matched_by: m.by,
          filled: Object.fromEntries(cells.filter((c: any) => c.action === 'fill').map((c: any) => [c.header, c.proposed])),
          replaced: differences('replace'),
          kept: differences('kept'),
          ...(samePersonHit ? {} : { contact_note: `the form's contact, ${d.contact['Contact Full Name'] ?? '(no name)'} <${email}>, is not listed as such; Contacts not changed` }),
        });
        done.push(d);
      } catch (err) {
        report.failed.push({ ...at, why: (err as Error).message });
      }
    }
  }

  if (toAdd.length) {
    const batch = file('batch.json', toAdd.map((d) => ({ org: d.org, contact: d.contact, dates: d.dates, submitted: d.submitted, label: String(d.sheetRow) })));
    const res = deps.directory([opts.apply ? 'batch-apply' : 'batch-plan', '--batch', batch, '--skip-problem-items']);
    const refused = new Map<string, string>((res.skipped_problem_items ?? res.problems ?? []).map((p: any) => [p.label, p.problems.join('; ')]));
    for (const d of toAdd) {
      const at = { form_row: d.sheetRow, org: d.orgName };
      const { id: _id, ts: _ts, ...draft } = d;
      const placed = (res.rows ?? []).find((r: any) => r.organization === d.orgName);
      if (refused.has(String(d.sheetRow))) {
        report.needs_decision.push({ ...at, why: refused.get(String(d.sheetRow))! });
        done.push(d);
      } else if (!placed || (opts.apply && !placed.ok)) report.failed.push({ ...at, why: `not written or not verified: ${JSON.stringify(placed?.diff ?? res.reason ?? 'no row reported')}` });
      else {
        report.added.push({ ...at, organizations_row: placed.organizations_row, contacts_row: placed.contacts_row, draft });
        done.push(d);
      }
    }
  }
  if (opts.apply && done.length) deps.cursor('bump', done.map(({ id, ts }) => ({ id, ts })));
  file('report.json', report);
  return report;
}

const defaultDeps = (): Deps => {
  const exec = (cmd: string, args: string[], input?: string) =>
    execFileSync(cmd, args, { encoding: 'utf8', input, maxBuffer: 64 * 1024 * 1024, stdio: ['pipe', 'pipe', 'inherit'] });
  return {
    sheetGet: (id, range) => {
      const { account, client } = resolveGogIdentity({ repoRoot: REPO_ROOT });
      const parsed = JSON.parse(exec('gog', ['sheets', 'get', id, range, '-a', account, '--client', client, '-j', '--results-only']));
      return Array.isArray(parsed) ? parsed : (parsed.values ?? []);
    },
    directory: (args) => {
      let out: string;
      try {
        out = exec(process.execPath, [path.join(REPO_ROOT, 'node_modules/tsx/dist/cli.mjs'), path.join(REPO_ROOT, 'scripts/llo-directory.ts'), ...args]);
      } catch (err) {
        out = String((err as { stdout?: string }).stdout ?? '');
        if (!out.includes('{')) throw err;
      }
      return JSON.parse(out.slice(out.indexOf('{')));
    },
    cursor: (verb, items) => JSON.parse(exec('canopy', ['cursor', verb, CURSOR, '--items', '-', '--repo', REPO_ROOT], JSON.stringify(items)) || 'null'),
    today: () => new Date().toLocaleDateString('en-CA'),
  };
};

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  loadPluginEnv(import.meta.url);
  const argv = process.argv.slice(2);
  const one = (flag: string) => (argv.includes(flag) ? argv[argv.indexOf(flag) + 1] : undefined);
  if (argv[0] !== 'run') {
    console.error('usage: llo-directory-intake.ts run [--apply] [--approver <name>] [--decisions f.json] [--out dir]');
    process.exitCode = 2;
  } else {
    const decisions = one('--decisions');
    const report = run(
      {
        apply: argv.includes('--apply'),
        approver: one('--approver') ?? 'Andrea King',
        decisions: decisions ? JSON.parse(fs.readFileSync(decisions, 'utf8')) : {},
        out: one('--out') ?? fs.mkdtempSync(path.join(os.tmpdir(), 'llo-intake-')),
      },
      defaultDeps(),
    );
    console.log(JSON.stringify(report, null, 2));
    process.exitCode = report.failed.length ? 1 : 0;
  }
}
