#!/usr/bin/env -S npx tsx
/**
 * llo-directory — the script half of `skills/llo-directory-add` (dimagi-internal/ace#2920).
 *
 * Every subcommand reads connect-labs `main` FIRST — the sheet id, tab names and
 * required columns come from `connect_labs/marketplace/directory.py` at run time,
 * never from ACE — then reads the live sheet as ACE's gog identity. `contract`,
 * `plan` and `verify` only read. `apply` is the one writer, and runs only after the
 * operator approved the plan.
 *
 *   npx tsx scripts/llo-directory.ts contract
 *   npx tsx scripts/llo-directory.ts plan   --org org.json --contact contact.json --dates dates.json --submitted 2026-10-05
 *   npx tsx scripts/llo-directory.ts apply  --org org.json --contact contact.json --dates dates.json --submitted 2026-10-05
 *   npx tsx scripts/llo-directory.ts verify --org org.json --org-row 242 --contact contact.json --contact-row 205 --dates dates.json --dates-row 261
 *   npx tsx scripts/llo-directory.ts enrich-plan  --org org.json [--contact-enrich c.json] [--new-contact n.json] [--replace <header>] [--append <header>]
 *   npx tsx scripts/llo-directory.ts enrich-apply (same flags)
 *
 * `enrich-plan` / `enrich-apply` add facts to an org that is ALREADY listed (ace#3277):
 * blank cells are filled, a non-blank cell is changed only when named by `--replace`
 * / `--append`, formula columns and the org name are never written.
 *
 * `org.json` / `contact.json` / `dates.json` map LIVE header text → cell value, e.g.
 * `{"Organization Name": "…", "Website": "…"}`. Unknown headers are refused, and
 * so is a value for a column the sheet fills with a formula (ace#2957).
 *
 * `dates.json` is the org's row on the dates tab (connect-labs `DATES_TAB`): labs
 * reads the join date from there, and stamps an org with no dated row with the day
 * its import first sees it. `--submitted` is the org's OWN submission date — the
 * earliest submission timestamp's date for an EOI/RFP applicant, the lead's
 * submission date for an inbound lead — or `none` when there is none. `plan`
 * refuses a join date that is not that date (today's date included).
 *
 * `apply` re-plans, refuses unless `ready`, runs the writes as argument arrays
 * (`execFileSync`, no shell — a note containing `"` or `\` reaches the sheet
 * verbatim; ace#2956), then verifies both rows itself.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadPluginEnv } from '../lib/load-plugin-env.js';
import { resolveGogIdentity } from '../lib/gog-identity.js';
import {
  CONNECT_LABS_REPO,
  DIRECTORY_MODULE,
  IMPORT_COMMAND,
  QUALITY_MODULE,
  assertUpstreamRulesUnchanged,
  batchDuplicates,
  buildRow,
  checkJoinDate,
  columnLetter,
  diffEnrichReadBack,
  diffRowReadBack,
  expectedFormulas,
  findDuplicates,
  fold,
  dataWidth,
  FORMULA_WINDOW,
  formulaColumns,
  nearestFormulaColumns,
  headerIndex,
  headerKey,
  nextEmptyRow,
  parseDirectoryContract,
  planBatchWrites,
  planEnrichment,
  planEnrichWrites,
  planRowWrites,
  requireHeaders,
  rowIsEmpty,
  rowRange,
  type DirectoryContract,
  type RowWrite,
} from '../lib/llo-directory.js';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export interface Deps {
  /** Run one command with an argument array — never a shell. */
  exec: (cmd: string, args: string[]) => string;
  identity: () => { account: string; client: string };
  log: (line: string) => void;
  /** Today's date, YYYY-MM-DD — the day ACE writes, which a join date must not default to. */
  today: () => string;
}

const defaultDeps: Deps = {
  exec: (cmd, args) =>
    execFileSync(cmd, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] }),
  identity: () => resolveGogIdentity({ repoRoot: REPO_ROOT }),
  log: (line) => console.log(line),
  today: () => new Date().toLocaleDateString('en-CA'),
};

/** The `gog sheets update` argument array for one exact-range write. */
export function gogUpdateArgs(id: string, w: RowWrite, who: { account: string; client: string }): string[] {
  return ['sheets', 'update', id, w.range, '--values-json', JSON.stringify(w.values), '--input', w.input, '-a', who.account, '--client', who.client];
}

/** Row numbers at or above this are batch items, not sheet rows (see `batchDuplicates`). */
const IN_BATCH = 1_000_000;

const quoteTab = (tab: string) => `'${tab.replace(/'/g, "''")}'`;

function readJson(file: string | undefined, flag: string): Record<string, string> {
  if (!file) throw new Error(`${flag} <file.json> is required`);
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function fieldFor(fields: Record<string, string>, header: string): string {
  const hit = Object.entries(fields).find(([k]) => headerKey(k) === headerKey(header));
  return hit ? hit[1] : '';
}

export function main(argv: string[], deps: Deps = defaultDeps): number {
  const arg = (name: string): string | undefined => {
    const i = argv.indexOf(name);
    return i >= 0 ? argv[i + 1] : undefined;
  };

  /** Reads only, so a retry cannot double-write; this network drops TLS handshakes. */
  const read = (cmd: string, args: string[]): string => {
    for (let attempt = 1; ; attempt++) {
      try {
        return deps.exec(cmd, args);
      } catch (err) {
        if (attempt >= 3) throw err;
      }
    }
  };
  const fetchUpstream = (file: string) =>
    read('gh', ['api', `repos/${CONNECT_LABS_REPO}/contents/${file}?ref=main`, '-H', 'Accept: application/vnd.github.raw']);
  const liveContract = (): { contract: DirectoryContract; sha: string } => {
    const sha = read('gh', ['api', `repos/${CONNECT_LABS_REPO}/commits/main`, '--jq', '.sha']).trim();
    const directoryPy = fetchUpstream(DIRECTORY_MODULE);
    const qualityPy = fetchUpstream(QUALITY_MODULE);
    fetchUpstream(IMPORT_COMMAND); // must still exist: the reply names it as the path into labs
    assertUpstreamRulesUnchanged({ [DIRECTORY_MODULE]: directoryPy, [QUALITY_MODULE]: qualityPy });
    return { contract: parseDirectoryContract(directoryPy), sha };
  };
  const sheetGet = (id: string, range: string, render: 'FORMATTED_VALUE' | 'FORMULA' = 'FORMATTED_VALUE'): string[][] => {
    const { account, client } = deps.identity();
    const out = read('gog', ['sheets', 'get', id, range, '-a', account, '--client', client, '-j', '--results-only', '--render', render]).trim();
    const parsed = out ? JSON.parse(out) : [];
    return Array.isArray(parsed) ? parsed : (parsed.values ?? []);
  };
  const print = (obj: unknown) => deps.log(JSON.stringify(obj, null, 2));

  /** Rows each tab's grid has. Reading or writing past the last one is a 400 "exceeds grid limits". */
  let grid: Map<string, number> | undefined;
  const gridRows = (sheetId: string, tab: string): number => {
    if (!grid) {
      const { account, client } = deps.identity();
      const tabs: { properties: { title: string; gridProperties: { rowCount: number } } }[] = JSON.parse(
        read('gog', ['sheets', 'metadata', sheetId, '-a', account, '--client', client, '-j', '--results-only']),
      );
      grid = new Map(tabs.map((t) => [t.properties.title, t.properties.gridProperties.rowCount]));
    }
    const rows = grid.get(tab);
    if (!rows) throw new Error(`The directory has no ${JSON.stringify(tab)} tab with rows`);
    return rows;
  };
  /** Whether rows `first`..`last` hold nothing; rows the tab does not have yet are empty. */
  const rowsAreEmpty = (sheetId: string, tab: string, header: string[], first: number, last = first): boolean => {
    const end = Math.min(last, gridRows(sheetId, tab));
    return end < first || rowIsEmpty(sheetGet(sheetId, rowRange(tab, header, first).replace(/(\d+)$/, String(end))));
  };
  /** Before a write: add the blank rows `tab` is short of, so that row `last` exists. */
  const ensureRows = (sheetId: string, tab: string, last: number): void => {
    const have = gridRows(sheetId, tab);
    if (last <= have) return;
    const { account, client } = deps.identity();
    deps.exec('gog', ['sheets', 'insert', sheetId, tab, 'rows', String(have), '--after', '--count', String(last - have), '-a', account, '--client', client]);
    grid!.set(tab, last);
  };

  const cmd = argv[0];
  const { contract, sha } = liveContract();
  const id = contract.directoryId;
  const orgTab = contract.organizationsTab;
  const contactTab = contract.contactsTab;
  const datesTab = contract.datesTab;

  /**
   * `batch-plan` / `batch-apply --batch file.json [--skip-problem-items]`: many orgs, one pass.
   * The file is `[{ org, contact, dates, submitted, label? }]` (what `llo-directory-eoi.ts draft`
   * writes). Reads each tab ONCE, gives the orgs consecutive rows, writes each tab in one call
   * (plus one per formula column) and reads each span back once — a fixed ~20 reads however many
   * orgs, where one-at-a-time plan/apply needed ~10 reads EACH and ~25 s of quota wait between.
   * All-or-nothing unless `--skip-problem-items`, which drops items with a problem (reported) and
   * writes the rest.
   */
  const runBatch = (): number => {
    const file = arg('--batch');
    if (!file) throw new Error('--batch <file.json> is required: [{org, contact, dates, submitted}]');
    type Item = { org: Record<string, string>; contact: Record<string, string>; dates: Record<string, string>; submitted: string; label?: string };
    const items: Item[] = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!Array.isArray(items) || !items.length) throw new Error('--batch must be a non-empty array');

    const orgHeader = sheetGet(id, `${quoteTab(orgTab)}!1:1`)[0] ?? [];
    const contactHeader = sheetGet(id, `${quoteTab(contactTab)}!1:1`)[0] ?? [];
    const datesHeader = sheetGet(id, `${quoteTab(datesTab)}!1:1`)[0] ?? [];
    requireHeaders(orgHeader, [...contract.orgColumns], orgTab);
    requireHeaders(contactHeader, [...contract.contactColumns], contactTab);
    requireHeaders(datesHeader, [...contract.datesColumns], datesTab);

    const orgAll = sheetGet(id, `${quoteTab(orgTab)}!A:ZZ`);
    const contactAll = sheetGet(id, `${quoteTab(contactTab)}!A:ZZ`);
    const datesAll = sheetGet(id, `${quoteTab(datesTab)}!A:ZZ`);
    const idx = headerIndex(orgHeader);
    const nameCol = idx.get(headerKey(contract.orgNameHeader))!;
    const siteCol = idx.get(headerKey('Website'));
    const existing = orgAll.slice(1).map((r, i) => ({
      row: i + 2,
      name: String(r[nameCol] ?? '').trim(),
      website: siteCol === undefined ? '' : String(r[siteCol] ?? ''),
    }));
    const dIdx = headerIndex(datesHeader).get(headerKey(contract.orgNameHeader))!;
    const existingDates = datesAll.map((r, i) => ({ row: i + 1, name: String(r[dIdx] ?? '').trim() })).filter((r) => r.row > 1 && r.name);
    const dataRows = (rows: unknown[][], header: string[]) => rows.map((r) => (r ?? []).slice(0, dataWidth(header)));

    // Per-item checks, exactly the single-org ones, plus duplicates against earlier items in the batch.
    const accepted: { item: Item; name: string }[] = [];
    const problems: { label: string; problems: string[] }[] = [];
    for (const item of items) {
      const name = fieldFor(item.org, contract.orgNameHeader);
      const label = item.label ?? name ?? '(unnamed)';
      const why: string[] = [];
      if (!name) why.push(`org must set "${contract.orgNameHeader}"`);
      if (headerKey(fieldFor(item.contact, contract.orgNameHeader)) !== headerKey(name)) why.push('the contact\'s organisation name must equal the org row\'s, or labs cannot join them');
      if (fieldFor(item.dates, contract.orgNameHeader).trim() !== name.trim()) why.push('the dates row\'s organisation name must equal the org row\'s exactly, or labs never finds the join date');
      if (!fieldFor(item.contact, 'Email Address').trim()) why.push('the contact has no email address, which labs needs to join it');
      const joinDate = checkJoinDate({
        joined: fieldFor(item.dates, contract.datesJoinedHeader),
        submitted: item.submitted ?? 'none',
        today: deps.today(),
        isoPattern: contract.isoDatePattern,
      });
      if (!joinDate.ok) why.push(...joinDate.problems);
      if (!fieldFor(item.dates, contract.datesBasisHeader).trim()) why.push(`"${contract.datesBasisHeader}" is blank`);
      if (name) {
        const dup = batchDuplicates(
          { name, website: fieldFor(item.org, 'Website') },
          existing,
          accepted.map((a) => ({ name: a.name, website: fieldFor(a.item.org, 'Website') })),
          IN_BATCH,
        );
        for (const d of dup) why.push(`duplicate of ${d.reason === 'website' ? 'the site of' : 'the organisation'} ${JSON.stringify(d.name)} (${d.row >= IN_BATCH ? 'earlier in this batch' : `Organizations row ${d.row}`}), by ${d.reason}`);
        if (existingDates.some((r) => fold(r.name) === fold(name))) why.push('the dates tab already has a row for this organisation; resolving that is the sheet owner\'s call');
      }
      if (why.length) problems.push({ label, problems: why });
      else accepted.push({ item, name });
    }
    const skipProblems = argv.includes('--skip-problem-items');
    const writeItems = skipProblems ? accepted.map((a) => a.item) : problems.length ? [] : items;

    const orgFirst = nextEmptyRow(dataRows(orgAll, orgHeader));
    const contactFirst = nextEmptyRow(dataRows(contactAll, contactHeader));
    const datesFirst = nextEmptyRow(dataRows(datesAll, datesHeader));
    const n = writeItems.length;
    const span = (tab: string, header: string[], first: number, count: number) =>
      rowRange(tab, header, first).replace(/(\d+)$/, String(first + Math.max(count, 1) - 1));
    const formulasAbove = (tab: string, header: string[], target: number) => {
      if (target <= 2) return new Map<number, string>();
      const first = Math.max(2, target - FORMULA_WINDOW);
      const range = rowRange(tab, header, first).replace(/(\d+)$/, String(target - 1));
      return nearestFormulaColumns(sheetGet(id, range, 'FORMULA'), first, target - 1);
    };
    const spansEmpty = n === 0 ? true :
      rowsAreEmpty(id, orgTab, orgHeader, orgFirst, orgFirst + n - 1) &&
      rowsAreEmpty(id, contactTab, contactHeader, contactFirst, contactFirst + n - 1) &&
      rowsAreEmpty(id, datesTab, datesHeader, datesFirst, datesFirst + n - 1);
    const rowsFor = (key: 'org' | 'contact' | 'dates', header: string[], tab: string) => writeItems.map((i) => buildRow(header, i[key], tab));
    const orgRows = rowsFor('org', orgHeader, orgTab);
    const contactRows = rowsFor('contact', contactHeader, contactTab);
    const datesRows = rowsFor('dates', datesHeader, datesTab);
    const orgFormulas = n ? formulasAbove(orgTab, orgHeader, orgFirst) : new Map<number, string>();
    const contactFormulas = n ? formulasAbove(contactTab, contactHeader, contactFirst) : new Map<number, string>();
    const datesFormulas = n ? formulasAbove(datesTab, datesHeader, datesFirst) : new Map<number, string>();
    const writes = n
      ? [
          ...planBatchWrites({ tab: orgTab, headerRow: orgHeader, rows: orgRows, firstRow: orgFirst, precedentRow: orgFirst - 1, formulas: orgFormulas }),
          ...planBatchWrites({ tab: contactTab, headerRow: contactHeader, rows: contactRows, firstRow: contactFirst, precedentRow: contactFirst - 1, formulas: contactFormulas }),
          ...planBatchWrites({ tab: datesTab, headerRow: datesHeader, rows: datesRows, firstRow: datesFirst, precedentRow: datesFirst - 1, formulas: datesFormulas }),
        ]
      : [];
    const ready = n > 0 && spansEmpty && (problems.length === 0 || skipProblems);
    const rows = writeItems.map((i, k) => ({
      organization: fieldFor(i.org, contract.orgNameHeader),
      submitted: i.submitted,
      organizations_row: orgFirst + k,
      contacts_row: contactFirst + k,
      dates_row: datesFirst + k,
    }));
    const plan = { connectLabsSha: sha, directory_id: id, count: n, spans_empty: spansEmpty, problems, ready, rows, writes: cmd === 'batch-plan' ? writes : undefined };

    if (cmd === 'batch-plan') {
      print(plan);
      return 0;
    }
    if (!ready) {
      print({ applied: false, reason: n === 0 ? 'nothing to write (every item has a problem, or the batch is empty)' : !spansEmpty ? 'a target row is not empty' : 'some items have problems: fix them or pass --skip-problem-items', ...plan });
      return 1;
    }
    ensureRows(id, orgTab, orgFirst + n - 1);
    ensureRows(id, contactTab, contactFirst + n - 1);
    ensureRows(id, datesTab, datesFirst + n - 1);
    const who = deps.identity();
    for (const w of writes) deps.exec('gog', gogUpdateArgs(id, w, who)); // one attempt each: a write is not retried blind

    // One read of each span, formatted and as formulas, then per-row diffs.
    const readBack = (tab: string, header: string[], first: number) => ({
      formatted: sheetGet(id, span(tab, header, first, n)),
      formulas: sheetGet(id, span(tab, header, first, n), 'FORMULA'),
    });
    const check = (tab: string, header: string[], first: number, written: string[][], above: Map<number, string>) => {
      const rb = readBack(tab, header, first);
      return written.map((row, k) =>
        diffRowReadBack(row, [rb.formatted[k] ?? []], expectedFormulas(above, first - 1, first + k), [rb.formulas[k] ?? []]),
      );
    };
    const orgDiffs = check(orgTab, orgHeader, orgFirst, orgRows, orgFormulas);
    const contactDiffs = check(contactTab, contactHeader, contactFirst, contactRows, contactFormulas);
    const datesDiffs = check(datesTab, datesHeader, datesFirst, datesRows, datesFormulas);
    const verified = rows.map((r, k) => ({ ...r, ok: !orgDiffs[k].length && !contactDiffs[k].length && !datesDiffs[k].length, diff: { organizations: orgDiffs[k], contacts: contactDiffs[k], dates: datesDiffs[k] } }));
    const ok = verified.every((v) => v.ok);
    print({ applied: true, ok, count: n, skipped_problem_items: problems, rows: verified, write_calls: writes.length });
    return ok ? 0 : 1;
  };

  /**
   * `enrich-plan` / `enrich-apply` (ace#3277): add facts to an org that is ALREADY listed.
   *
   *   --org f.json             header → value for the existing Organizations row; its org name
   *                            locates the row (labs' `_fold`, exactly one hit) and is never changed
   *   --contact-enrich f.json  optional: header → value for an existing Contacts row, located by
   *                            its email address under that org (exactly one hit; email + name locked)
   *   --new-contact f.json     optional: one more Contacts row, placed like `plan` places one
   *   --replace <header>       repeatable: overwrite that non-blank cell (the person confirmed it)
   *   --append <header>        repeatable: add to that non-blank cell after `; `
   *
   * Blank cells are filled; a non-blank cell holding something else is `kept` and reported, never
   * written, unless named by --replace/--append. Formula columns are refused. Each changed cell is
   * one RAW single-cell write; nothing else on the row is touched. The dates tab is not enriched.
   */
  const runEnrich = (): number => {
    const multi = (flag: string) => argv.flatMap((a, i) => (a === flag && argv[i + 1] !== undefined ? [argv[i + 1]] : []));
    const orgFields = readJson(arg('--org'), '--org');
    const contactFile = arg('--contact-enrich');
    const newContactFile = arg('--new-contact');
    const contactFields = contactFile ? readJson(contactFile, '--contact-enrich') : null;
    const newContactFields = newContactFile ? readJson(newContactFile, '--new-contact') : null;
    const replace = multi('--replace');
    const append = multi('--append');
    const problems: string[] = [];

    const name = fieldFor(orgFields, contract.orgNameHeader).trim();
    if (!name) throw new Error(`--org must set "${contract.orgNameHeader}": it locates the existing row`);

    const orgHeader = sheetGet(id, `${quoteTab(orgTab)}!1:1`)[0] ?? [];
    const contactHeader = sheetGet(id, `${quoteTab(contactTab)}!1:1`)[0] ?? [];
    requireHeaders(orgHeader, [...contract.orgColumns], orgTab);
    requireHeaders(contactHeader, [...contract.contactColumns], contactTab);

    // A --replace/--append flag must name a header drafted somewhere; each tab sees only its own.
    const draftedIn = (fields: Record<string, string> | null) => new Set(Object.keys(fields ?? {}).map(headerKey));
    const orgKeys = draftedIn(orgFields);
    const contactKeys = draftedIn(contactFields);
    for (const h of [...replace, ...append]) {
      if (!orgKeys.has(headerKey(h)) && !contactKeys.has(headerKey(h))) problems.push(`--replace/--append ${JSON.stringify(h)} names a header with no drafted value`);
    }
    const flagsFor = (flags: string[], keys: Set<string>) => flags.filter((h) => keys.has(headerKey(h)));

    // Locate the org row by labs' own fold — exactly one.
    const orgAll = sheetGet(id, `${quoteTab(orgTab)}!A:ZZ`);
    const nameCol = headerIndex(orgHeader).get(headerKey(contract.orgNameHeader))!;
    const orgHits = orgAll
      .map((r, i) => ({ row: i + 1, name: String(r[nameCol] ?? '').trim() }))
      .filter((r) => r.row > 1 && r.name && fold(r.name) === fold(name));
    if (orgHits.length !== 1) {
      problems.push(
        orgHits.length === 0
          ? `no Organizations row matches ${JSON.stringify(name)}; a new org goes through plan/apply`
          : `${orgHits.length} Organizations rows match ${JSON.stringify(name)} (rows ${orgHits.map((h) => h.row).join(', ')}); resolving that is the sheet owner's call`,
      );
    }
    const orgRowN = orgHits.length === 1 ? orgHits[0].row : 0;
    const listedName = orgHits.length === 1 ? orgHits[0].name : name;
    const orgRange = orgRowN ? rowRange(orgTab, orgHeader, orgRowN) : '';
    const org = orgRowN
      ? planEnrichment({
          tab: orgTab,
          headerRow: orgHeader,
          currentRow: sheetGet(id, orgRange)[0] ?? [],
          formulaRow: sheetGet(id, orgRange, 'FORMULA')[0] ?? [],
          fields: orgFields,
          replace: flagsFor(replace, orgKeys),
          append: flagsFor(append, orgKeys),
          lockedHeaders: [contract.orgNameHeader],
        })
      : null;
    if (org) problems.push(...org.problems);

    // An existing contact, by email under this org — exactly one.
    const contactAll = contactFields || newContactFields ? sheetGet(id, `${quoteTab(contactTab)}!A:ZZ`) : [];
    const cIdx = headerIndex(contactHeader);
    const cNameCol = cIdx.get(headerKey(contract.orgNameHeader))!;
    const cEmailCol = cIdx.get(headerKey('Email Address'));
    let contact: (ReturnType<typeof planEnrichment> & { row: number }) | null = null;
    if (contactFields) {
      const email = fieldFor(contactFields, 'Email Address').trim().toLowerCase();
      if (!email || cEmailCol === undefined) problems.push('--contact-enrich must set "Email Address": it locates the existing contact row');
      else {
        const hits = contactAll
          .map((r, i) => ({ row: i + 1, name: String(r[cNameCol] ?? '').trim(), email: String(r[cEmailCol] ?? '').trim().toLowerCase() }))
          .filter((r) => r.row > 1 && r.email === email && fold(r.name) === fold(listedName));
        if (hits.length !== 1) problems.push(`${hits.length} Contacts rows of ${JSON.stringify(listedName)} have the email ${JSON.stringify(email)}; exactly one is required`);
        else {
          const range = rowRange(contactTab, contactHeader, hits[0].row);
          const planned = planEnrichment({
            tab: contactTab,
            headerRow: contactHeader,
            currentRow: sheetGet(id, range)[0] ?? [],
            formulaRow: sheetGet(id, range, 'FORMULA')[0] ?? [],
            fields: contactFields,
            replace: flagsFor(replace, contactKeys),
            append: flagsFor(append, contactKeys),
            lockedHeaders: [contract.orgNameHeader, 'Email Address'],
          });
          problems.push(...planned.problems);
          contact = { ...planned, row: hits[0].row };
        }
      }
    }

    // One more contact, placed exactly as `plan` places a new one.
    let newContact: { row: string[]; target: number; empty: boolean; writes: RowWrite[]; formulas: Map<number, string> } | null = null;
    if (newContactFields) {
      if (fieldFor(newContactFields, contract.orgNameHeader).trim() !== listedName) {
        problems.push(`the new contact's "${contract.orgNameHeader}" must equal the listed org name ${JSON.stringify(listedName)} exactly, or labs cannot join them`);
      }
      if (!fieldFor(newContactFields, 'Email Address').trim()) problems.push('the new contact has no email address, which labs needs to join it');
      const row = buildRow(contactHeader, newContactFields, contactTab);
      const target = nextEmptyRow(contactAll.map((r) => (r ?? []).slice(0, dataWidth(contactHeader))));
      const formulas = target <= 2 ? new Map<number, string>() : (() => {
        const first = Math.max(2, target - FORMULA_WINDOW);
        return nearestFormulaColumns(sheetGet(id, rowRange(contactTab, contactHeader, first).replace(/(\d+)$/, String(target - 1)), 'FORMULA'), first, target - 1);
      })();
      const empty = rowsAreEmpty(id, contactTab, contactHeader, target);
      if (!empty) problems.push(`Contacts row ${target} is not empty`);
      const writes = planRowWrites({ tab: contactTab, headerRow: contactHeader, row, targetRow: target, precedentRow: target - 1, formulas });
      newContact = { row, target, empty, writes, formulas };
    }

    const writes: RowWrite[] = [
      ...(org && orgRowN ? planEnrichWrites(orgTab, orgRowN, org.changes) : []),
      ...(contact ? planEnrichWrites(contactTab, contact.row, contact.changes) : []),
      ...(newContact?.writes ?? []),
    ];
    const ready = problems.length === 0 && writes.length > 0;
    const plan = {
      connectLabsSha: sha,
      directory_id: id,
      organization: listedName,
      organizations: org ? { row: orgRowN, cells: org.cells } : null,
      contact: contact ? { row: contact.row, cells: contact.cells } : null,
      new_contact: newContact ? { target_row: newContact.target, target_row_empty: newContact.empty, row: newContact.row } : null,
      problems,
      ready,
      writes,
    };
    if (cmd === 'enrich-plan') {
      print(plan);
      return 0;
    }
    if (!ready) {
      print({ applied: false, reason: writes.length === 0 && problems.length === 0 ? 'nothing to write: every drafted value is already there or kept' : 'plan has problems', ...plan });
      return 1;
    }
    if (newContact) ensureRows(id, contactTab, newContact.target);
    const who = deps.identity();
    for (const w of writes) deps.exec('gog', gogUpdateArgs(id, w, who)); // one attempt each: a write is not retried blind

    const orgDiff = org && orgRowN ? diffEnrichReadBack(org.changes, sheetGet(id, orgRange)) : [];
    const contactDiff = contact ? diffEnrichReadBack(contact.changes, sheetGet(id, rowRange(contactTab, contactHeader, contact.row))) : [];
    const newContactDiff = newContact
      ? diffRowReadBack(
          newContact.row,
          sheetGet(id, rowRange(contactTab, contactHeader, newContact.target)),
          expectedFormulas(newContact.formulas, newContact.target - 1, newContact.target),
          sheetGet(id, rowRange(contactTab, contactHeader, newContact.target), 'FORMULA'),
        )
      : [];
    const ok = !orgDiff.length && !contactDiff.length && !newContactDiff.length;
    print({
      applied: true,
      ok,
      organization: listedName,
      verify: {
        organizations: orgRowN ? { row: orgRowN, diff: orgDiff } : null,
        contact: contact ? { row: contact.row, diff: contactDiff } : null,
        new_contact: newContact ? { row: newContact.target, diff: newContactDiff } : null,
      },
      writes,
    });
    return ok ? 0 : 1;
  };

  if (cmd === 'contract') {
    print({ connectLabsSha: sha, ...contract });
    return 0;
  }

  if (cmd === 'batch-plan' || cmd === 'batch-apply') {
    return runBatch();
  }

  if (cmd === 'enrich-plan' || cmd === 'enrich-apply') {
    return runEnrich();
  }
  const orgFields = readJson(arg('--org'), '--org');
  const contactFields = readJson(arg('--contact'), '--contact');
  // Every org this skill adds gets its join date written too; there is no run without it.
  const datesFields = readJson(arg('--dates'), '--dates');
  const orgHeader = sheetGet(id, `${quoteTab(orgTab)}!1:1`)[0] ?? [];
  const contactHeader = sheetGet(id, `${quoteTab(contactTab)}!1:1`)[0] ?? [];
  const datesHeader = sheetGet(id, `${quoteTab(datesTab)}!1:1`)[0] ?? [];
  requireHeaders(orgHeader, [...contract.orgColumns], orgTab);
  requireHeaders(contactHeader, [...contract.contactColumns], contactTab);
  requireHeaders(datesHeader, [...contract.datesColumns], datesTab);
  const orgRow = buildRow(orgHeader, orgFields, orgTab);
  const contactRow = buildRow(contactHeader, contactFields, contactTab);
  const datesRow = buildRow(datesHeader, datesFields, datesTab);

  /**
   * Formula columns of `tab`, from the last FORMULA_WINDOW rows above `target`
   * (nearest live formula per column), re-based to the row above. Header row has none.
   */
  const formulasAbove = (tab: string, header: string[], target: number) => {
    if (target <= 2) return new Map<number, string>();
    const first = Math.max(2, target - FORMULA_WINDOW);
    const range = rowRange(tab, header, first).replace(/(\d+)$/, String(target - 1));
    return nearestFormulaColumns(sheetGet(id, range, 'FORMULA'), first, target - 1);
  };

  const verify = (orgN: number, contactN: number, datesN: number) => {
    const check = (tab: string, header: string[], row: string[], n: number) =>
      diffRowReadBack(
        row,
        sheetGet(id, rowRange(tab, header, n)),
        expectedFormulas(formulasAbove(tab, header, n), n - 1, n),
        sheetGet(id, rowRange(tab, header, n), 'FORMULA'),
      );
    const orgDiff = check(orgTab, orgHeader, orgRow, orgN);
    const contactDiff = check(contactTab, contactHeader, contactRow, contactN);
    const datesDiff = check(datesTab, datesHeader, datesRow, datesN);
    return {
      ok: orgDiff.length === 0 && contactDiff.length === 0 && datesDiff.length === 0,
      organizations: { row: orgN, diff: orgDiff },
      contacts: { row: contactN, diff: contactDiff },
      dates: { row: datesN, diff: datesDiff },
    };
  };

  if (cmd === 'plan' || cmd === 'apply') {
    const name = fieldFor(orgFields, contract.orgNameHeader);
    if (!name) throw new Error(`--org must set "${contract.orgNameHeader}"`);
    if (headerKey(fieldFor(contactFields, contract.orgNameHeader)) !== headerKey(name)) {
      throw new Error(`The contact's "${contract.orgNameHeader}" must equal the org row's, or labs cannot join them.`);
    }
    // labs looks the join date up by the exact org name (`dates.get(row.name)`), so no folding here.
    if (fieldFor(datesFields, contract.orgNameHeader).trim() !== name.trim()) {
      throw new Error(`The dates row's "${contract.orgNameHeader}" must equal the org row's exactly, or labs never finds the join date.`);
    }
    const submitted = arg('--submitted');
    if (!submitted) throw new Error('--submitted <YYYY-MM-DD|none> is required: the org\'s own submission date, or none');
    const joinDate = checkJoinDate({
      joined: fieldFor(datesFields, contract.datesJoinedHeader),
      submitted,
      today: deps.today(),
      isoPattern: contract.isoDatePattern,
    });
    if (!fieldFor(datesFields, contract.datesBasisHeader).trim()) {
      joinDate.ok = false;
      joinDate.problems.push(`"${contract.datesBasisHeader}" is blank; say where the date came from, following the precedent rows.`);
    }

    // The whole Organizations tab, for the duplicate check by labs' own fold.
    const orgAll = sheetGet(id, `${quoteTab(orgTab)}!A:ZZ`);
    const idx = headerIndex(orgHeader);
    const nameCol = idx.get(headerKey(contract.orgNameHeader))!;
    const siteCol = idx.get(headerKey('Website'));
    const existing = orgAll.slice(1).map((r, i) => ({
      row: i + 2,
      name: String(r[nameCol] ?? '').trim(),
      website: siteCol === undefined ? '' : String(r[siteCol] ?? ''),
    }));
    const duplicates = findDuplicates({ name, website: fieldFor(orgFields, 'Website') }, existing);

    // Target rows from the real last filled row of each tab's data block — any
    // cell, not one column: a contact row can have a blank name (ace#3288).
    const dataRows = (rows: unknown[][], header: string[]) => rows.map((r) => (r ?? []).slice(0, dataWidth(header)));
    const orgTarget = nextEmptyRow(dataRows(orgAll, orgHeader));
    const contactTarget = nextEmptyRow(dataRows(sheetGet(id, `${quoteTab(contactTab)}!A:ZZ`), contactHeader));
    const dIdx = headerIndex(datesHeader).get(headerKey(contract.orgNameHeader))!;
    const datesAll = sheetGet(id, `${quoteTab(datesTab)}!A:ZZ`);
    const datesTarget = nextEmptyRow(dataRows(datesAll, datesHeader));
    // A dates row already naming this org (labs keeps the last one) is the sheet owner's to resolve.
    const existingDates = datesAll
      .map((r, i) => ({ row: i + 1, name: String(r[dIdx] ?? '').trim() }))
      .filter((r) => r.row > 1 && r.name && fold(r.name) === fold(name));

    const orgRange = rowRange(orgTab, orgHeader, orgTarget);
    const contactRange = rowRange(contactTab, contactHeader, contactTarget);
    const orgEmpty = rowsAreEmpty(id, orgTab, orgHeader, orgTarget);
    const contactEmpty = rowsAreEmpty(id, contactTab, contactHeader, contactTarget);
    const datesRange = rowRange(datesTab, datesHeader, datesTarget);
    const datesEmpty = rowsAreEmpty(id, datesTab, datesHeader, datesTarget);
    const writes = [
      ...planRowWrites({ tab: orgTab, headerRow: orgHeader, row: orgRow, targetRow: orgTarget, precedentRow: orgTarget - 1, formulas: formulasAbove(orgTab, orgHeader, orgTarget) }),
      ...planRowWrites({ tab: contactTab, headerRow: contactHeader, row: contactRow, targetRow: contactTarget, precedentRow: contactTarget - 1, formulas: formulasAbove(contactTab, contactHeader, contactTarget) }),
      ...planRowWrites({ tab: datesTab, headerRow: datesHeader, row: datesRow, targetRow: datesTarget, precedentRow: datesTarget - 1, formulas: formulasAbove(datesTab, datesHeader, datesTarget) }),
    ];
    const ready = duplicates.length === 0 && orgEmpty && contactEmpty && datesEmpty && existingDates.length === 0 && joinDate.ok;
    const plan = {
      connectLabsSha: sha,
      directory_id: id,
      name_column: columnLetter(nameCol),
      duplicates,
      organizations: { target_row: orgTarget, range: orgRange, target_row_empty: orgEmpty, row: orgRow },
      contacts: { target_row: contactTarget, range: contactRange, target_row_empty: contactEmpty, row: contactRow },
      dates: { target_row: datesTarget, range: datesRange, target_row_empty: datesEmpty, existing_rows: existingDates, row: datesRow },
      join_date: joinDate,
      ready,
      writes,
    };

    if (cmd === 'plan') {
      print(plan);
      return 0;
    }
    if (!ready) {
      print({ applied: false, reason: 'plan is not ready: a duplicate, a target row that is not empty, an existing dates row, or a join date that is not the org\'s own submission date', plan });
      return 1;
    }
    ensureRows(id, orgTab, orgTarget);
    ensureRows(id, contactTab, contactTarget);
    ensureRows(id, datesTab, datesTarget);
    const who = deps.identity();
    for (const w of writes) deps.exec('gog', gogUpdateArgs(id, w, who)); // one attempt each: a write is not retried blind
    const result = verify(orgTarget, contactTarget, datesTarget);
    print({ applied: true, writes, verify: result });
    return result.ok ? 0 : 1;
  }

  if (cmd === 'verify') {
    const orgN = Number(arg('--org-row'));
    const contactN = Number(arg('--contact-row'));
    const datesN = Number(arg('--dates-row'));
    if (!orgN || !contactN || !datesN) throw new Error('--org-row, --contact-row and --dates-row are required');
    const result = verify(orgN, contactN, datesN);
    print(result);
    return result.ok ? 0 : 1;
  }

  throw new Error(
    'usage: llo-directory.ts contract | batch-plan|batch-apply --batch f.json [--skip-problem-items] | plan --org f --contact f --dates f --submitted YYYY-MM-DD|none | apply (same as plan) | ' +
      'verify --org f --org-row n --contact f --contact-row n --dates f --dates-row n | ' +
      'enrich-plan|enrich-apply --org f [--contact-enrich f] [--new-contact f] [--replace <header>]... [--append <header>]...',
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  // Load the plugin-data `.env` before the first `gog` call (ace#2844): it holds
  // GOG_KEYRING_PASSWORD, which lives in no shell profile, and this script shells
  // out to `gog sheets` directly. `skills/llo-directory-add` invokes it with a bare
  // `node … llo-directory.ts`, so a runner-spawned session would otherwise fail with
  // `Secret not found in keyring` on every read and write.
  //
  // Inside the CLI guard, not at module scope: the unit tests import this module and
  // inject their own `exec`/`read`, and must not pick up real credentials or the
  // loader's stderr banner.
  loadPluginEnv(import.meta.url);
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (err) {
    console.error((err as Error).message);
    process.exitCode = 2;
  }
}
