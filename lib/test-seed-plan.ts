/**
 * The test seed plan — the cases a Phase 3 smoke recipe needs on the phone
 * before it can walk (ace#3386).
 *
 * `app-test-cases` writes `3-commcare/test-seed-plan.md` when a Deliver smoke
 * selects records the app cannot create itself (a household the mentor
 * enrolls INTO, a woman the enumerator baselines). Until ace#3386 nothing
 * loaded that plan and nothing checked it had been loaded, so on
 * kaduna-graduation/20261105-1840 Phase 6 booted a device, walked Learn, and
 * died on the Deliver household list looking for `… TEST HH 1A-5` — a case
 * that had never been created.
 *
 * This module is the pure half of the fix:
 *   - `parseTestSeedPlan` reads the plan's CREATION blocks (CSV under an
 *     `## Import N: … (case type \`x\`)` heading whose header carries
 *     `external_id,name,owner_id`). Update-only blocks are returned separately
 *     and never seeded here.
 *   - `planSeedWaves` orders cases parents-first (households before the
 *     participants indexed to them) — HQ's create needs the parent's case_id.
 *   - `buildCaseV2Create` builds one item of the Case API v2 bulk body.
 *   - `resolveSeedPresence` turns an external_id read-back into the typed
 *     pre-boot result: `ok`, or `incomplete` / `seed-missing` naming the cases.
 *
 * HQ contract (read in upstream source 2026-12-01, dimagi/commcare-hq
 * corehq/apps/hqcase/api/updates.py + views.py; live-used on
 * kaduna-graduation/20261105-1840 per the ace#3386 comment):
 *   - `POST /a/<domain>/api/case/v2/` with a JSON LIST; each item needs a
 *     `create` flag; a creation needs case_type, case_name, owner_id; property
 *     values must be STRINGS; at most 100 items per request (CASEBLOCK_CHUNKSIZE).
 *   - an index is `{<name>: {case_id | external_id, case_type, relationship}}`.
 *   - `GET /a/<domain>/api/case/v2/ext/<external_id>/` reads the case DB
 *     (`CommCareCase.objects.get_case_by_external_id`), so unlike the list and
 *     bulk-fetch reads (Elasticsearch) it does not lag a write.
 */

/** One case the plan asks to exist. */
export interface SeedCase {
  external_id: string;
  case_type: string;
  case_name: string;
  owner_id: string;
  /** Every other non-empty column, as HQ case properties (strings). */
  properties: Record<string, string>;
  /** `parent_external_id` column, when the row is a child. */
  parent_external_id?: string;
  /** `parent_relationship_type` column; `child` when absent. */
  relationship?: 'child' | 'extension';
  /** Which `## Import …` section the row came from (for messages). */
  section: string;
}

export interface SeedPlan {
  cases: SeedCase[];
  /** Update-only blocks (no name/owner_id) — not seeded by ACE; listed so a caller can say so. */
  update_blocks: Array<{ section: string; header: string[]; rows: number }>;
}

/** Columns that are case-block attributes, not properties. */
const RESERVED = new Set(['external_id', 'name', 'owner_id', 'parent_external_id', 'parent_relationship_type', 'case_type']);

const SECTION_RE = /^##\s+Import\s+\d+[a-z]?\s*:/i;
const CASE_TYPE_RE = /case type\s+`([A-Za-z0-9_\-]+)`/gi;

/** Split one CSV line (double-quote aware; the plans ACE writes rarely need it). */
export function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  out.push(cur);
  return out.map((v) => v.trim());
}

/**
 * Read the creation rows out of a test-seed-plan.md.
 *
 * A section's creation blocks take the case types its heading names, in
 * order (`Import 5a: savings group (case type \`group\`) and 5b: business
 * group (case type \`business_group\` …)` → first block `group`, second
 * `business_group`); a `case_type` column overrides. A creation block in a
 * section that names no case type is an error — guessing one would seed the
 * wrong record type.
 */
export function parseTestSeedPlan(markdown: string): SeedPlan {
  const lines = markdown.split(/\r?\n/);
  const cases: SeedCase[] = [];
  const update_blocks: SeedPlan['update_blocks'] = [];
  let section: string | null = null;
  let sectionTypes: string[] = [];
  let creationIndex = 0;
  let fence: string[] | null = null;

  const flushBlock = (block: string[]) => {
    if (!section) return;
    const body = block.filter((l) => l.trim() !== '' && !l.trim().startsWith('#'));
    if (body.length < 2) return;
    const header = splitCsvLine(body[0]);
    if (!header.includes('external_id')) return;
    const rows = body.slice(1).map(splitCsvLine);
    const isCreation = header.includes('name') && header.includes('owner_id');
    if (!isCreation) {
      update_blocks.push({ section, header, rows: rows.length });
      return;
    }
    const headingType = sectionTypes[Math.min(creationIndex, sectionTypes.length - 1)];
    creationIndex++;
    for (const cells of rows) {
      const row: Record<string, string> = {};
      header.forEach((h, i) => (row[h] = cells[i] ?? ''));
      const case_type = row.case_type || headingType;
      if (!case_type) {
        throw new Error(`test-seed-plan: "${section}" has a creation block but names no \`case type\` — cannot tell which case type ${row.external_id} is.`);
      }
      if (!row.external_id || !row.name || !row.owner_id) {
        throw new Error(`test-seed-plan: a row in "${section}" is missing external_id, name or owner_id (${cells.join(',')}).`);
      }
      const properties: Record<string, string> = {};
      for (const [k, v] of Object.entries(row)) if (!RESERVED.has(k) && v !== '') properties[k] = v;
      const rel = row.parent_relationship_type;
      cases.push({
        external_id: row.external_id,
        case_type,
        case_name: row.name,
        owner_id: row.owner_id,
        properties,
        ...(row.parent_external_id ? { parent_external_id: row.parent_external_id, relationship: rel === 'extension' ? 'extension' : 'child' } : {}),
        section,
      });
    }
  };

  for (const line of lines) {
    if (fence) {
      if (line.trim().startsWith('```')) {
        flushBlock(fence);
        fence = null;
      } else fence.push(line);
      continue;
    }
    if (line.trim().startsWith('```')) {
      fence = [];
      continue;
    }
    if (/^##\s/.test(line)) {
      if (SECTION_RE.test(line)) {
        section = line.replace(/^##\s+/, '').trim();
        sectionTypes = [...line.matchAll(CASE_TYPE_RE)].map((m) => m[1]);
      } else {
        section = null;
        sectionTypes = [];
      }
      creationIndex = 0;
    }
  }

  const seen = new Set<string>();
  for (const c of cases) {
    if (seen.has(c.external_id)) throw new Error(`test-seed-plan: external_id ${c.external_id} appears twice — HQ matches on it, so the plan is ambiguous.`);
    seen.add(c.external_id);
  }
  return { cases, update_blocks };
}

/**
 * Order cases parents-first. A case whose parent is in the plan goes in a
 * later wave than its parent; a parent NOT in the plan is assumed to already
 * exist in HQ (the seeder checks and blocks the child if it does not).
 */
export function planSeedWaves(cases: SeedCase[]): SeedCase[][] {
  const byId = new Map(cases.map((c) => [c.external_id, c]));
  const depth = new Map<string, number>();
  const visiting = new Set<string>();
  const depthOf = (c: SeedCase): number => {
    const known = depth.get(c.external_id);
    if (known !== undefined) return known;
    if (visiting.has(c.external_id)) throw new Error(`test-seed-plan: parent cycle through ${c.external_id}.`);
    visiting.add(c.external_id);
    const parent = c.parent_external_id ? byId.get(c.parent_external_id) : undefined;
    const d = parent ? depthOf(parent) + 1 : 0;
    visiting.delete(c.external_id);
    depth.set(c.external_id, d);
    return d;
  };
  const waves: SeedCase[][] = [];
  for (const c of cases) {
    const d = depthOf(c);
    (waves[d] ??= []).push(c);
  }
  return waves.filter(Boolean);
}

/** One item of the Case API v2 bulk-create body. */
export interface CaseV2CreateItem {
  create: true;
  case_type: string;
  case_name: string;
  owner_id: string;
  external_id: string;
  properties: Record<string, string>;
  indices?: Record<string, { case_id: string; case_type: string; relationship: 'child' | 'extension' }>;
}

export function buildCaseV2Create(c: SeedCase, parent?: { case_id: string; case_type: string }): CaseV2CreateItem {
  if (c.parent_external_id && !parent) {
    throw new Error(`buildCaseV2Create: ${c.external_id} is a child of ${c.parent_external_id} but no parent case_id was resolved.`);
  }
  return {
    create: true,
    case_type: c.case_type,
    case_name: c.case_name,
    owner_id: c.owner_id,
    external_id: c.external_id,
    properties: { ...c.properties },
    ...(parent
      ? { indices: { parent: { case_id: parent.case_id, case_type: parent.case_type, relationship: c.relationship ?? 'child' } } }
      : {}),
  };
}

export type SeedPresence =
  | { status: 'ok'; checked: number }
  | {
      status: 'incomplete';
      reason: 'seed-missing';
      checked: number;
      missing: Array<{ external_id: string; case_type: string; case_name: string; section: string }>;
      remediation: string;
    };

/**
 * The pre-boot verdict: every case the plan creates must be present in HQ
 * (by external_id) before a device is booted for the smoke that selects it.
 */
export function resolveSeedPresence(plan: SeedPlan, presentExternalIds: Iterable<string>): SeedPresence {
  const present = new Set(presentExternalIds);
  const missing = plan.cases
    .filter((c) => !present.has(c.external_id))
    .map(({ external_id, case_type, case_name, section }) => ({ external_id, case_type, case_name, section }));
  if (missing.length === 0) return { status: 'ok', checked: plan.cases.length };
  const names = missing.map((m) => `${m.external_id} (${m.case_type} "${m.case_name}")`).join(', ');
  return {
    status: 'incomplete',
    reason: 'seed-missing',
    checked: plan.cases.length,
    missing,
    remediation:
      `${missing.length} of ${plan.cases.length} seeded case(s) in test-seed-plan.md are not in HQ: ${names}. ` +
      'Seed them with commcare_seed_cases (idempotent by external_id), fix any row it reports blocked ' +
      '(a parent the plan only describes in prose is never created), then re-run this step. Do not boot a device first: ' +
      'the Deliver smoke selects these records by name and cannot pass without them.',
  };
}
