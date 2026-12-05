/**
 * Worker actions, done as each pool worker through connect-web (labs MCP
 * `connect_web_*`), so every Learn module, assessment, registration and visit
 * is a real form that lands in HQ and on Connect.
 */
import type { AceConnectClient, LabsClient } from './clients.js';
import { FormSession, findItem, plainLabel, type Screen } from './forms.js';
import type { MediaUploader } from './media.js';
import { HQ, type Family, type Persona, type Visit } from './config.js';
import { babyRules, familyRules, gpsFor, photoFor, visitRules } from './plan.js';

export type Log = (msg: string) => void;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class WorkerDriver {
  constructor(
    private labs: LabsClient,
    private connect: AceConnectClient,
    private media: MediaUploader,
    private log: Log,
    private now: Date,
    private stamp: string,
  ) {}

  /**
   * Act as the persona's pool worker: the canopy lease on its slot, then a
   * HANDLED connect-web checkout (lib/connect-web-checkout.ts, ace#3631).
   * Takes over an idle checkout; refuses an active one, naming its holder.
   */
  async checkout(p: Persona): Promise<void> {
    const pool = await this.labs.call('connect_web_workers', {});
    const w = (pool.workers as any[]).find((x) => x.worker_id === p.workerId);
    if (!w) throw new Error(`pool worker ${p.workerId} (${p.workerName}) is not in connect-web's pool`);
    const takeOver = w.state === 'in_use' && !this.labs.worker.isMine(w);
    if (takeOver && !w.can_take_over) {
      const who = w.holder ? `${w.held_by} (${w.holder})` : w.held_by;
      throw new Error(`${p.workerName} is in use by ${who} and not idle — wait or ask them to release it`);
    }
    if (takeOver) this.log(`  taking over ${p.workerName} from ${w.held_by}${w.holder ? ` (${w.holder})` : ''} (idle since ${w.last_used_at})`);
    await this.labs.worker.checkout(w, { takeOver });
  }

  async opportunity(oppId: string): Promise<any> {
    return this.labs.call('connect_web_opportunity', { opportunity_id: oppId });
  }

  async listed(oppId: string): Promise<any | undefined> {
    const r = await this.labs.call('connect_web_opportunities', {});
    return (r.opportunities as any[]).find((o) => o.opportunity_id === oppId);
  }

  /** Wait until the invite shows up for the checked-out worker (Connect's invite is queued). */
  async awaitInvite(oppId: string, timeoutMs = 240_000): Promise<void> {
    const until = Date.now() + timeoutMs;
    while (Date.now() < until) {
      if (await this.listed(oppId)) return;
      await sleep(10_000);
    }
    throw new Error(`the invite to ${oppId} never reached the worker's opportunity list`);
  }

  // ---------------------------------------------------------------- Learn

  async completeLearn(oppId: string): Promise<void> {
    try {
      await this.labs.call('connect_web_start_learning', { opportunity_id: oppId });
    } catch (e) {
      this.log(`    start_learning: ${(e as Error).message.slice(0, 160)} (continuing: the invite may already be accepted)`);
    }
    let opp = await this.opportunity(oppId);
    const done = new Set<string>(((opp.learn?.modules ?? []) as any[]).filter((m) => m.done).map((m) => m.name));
    const root = await this.labs.call<Screen>('connect_web_form_open', { opportunity_id: oppId, app_kind: 'learn' });
    const menu = await this.select(oppId, 'learn', root, findItem(root, 'Learn about').select);
    for (const item of menu.items ?? []) {
      if (done.has(item.label)) continue;
      const form = await this.select(oppId, 'learn', menu, item.select);
      const s = new FormSession(this.labs, form.session_id!, form);
      await s.fill([]);
      await s.submit();
      this.log(`    Learn: ${item.label}`);
    }
    if (!opp.learn?.passed) {
      const root2 = await this.labs.call<Screen>('connect_web_form_open', { opportunity_id: oppId, app_kind: 'learn' });
      const cert = await this.select(oppId, 'learn', root2, findItem(root2, 'Get Certified').select);
      const s = new FormSession(this.labs, cert.session_id!, cert);
      const score = await s.fillMaximizingScore();
      await s.submit();
      this.log(`    Get Certified: ${score.score}/${score.total}`);
    }
    // Connect hears about the forms from HQ within a minute or two.
    const until = Date.now() + 300_000;
    while (Date.now() < until) {
      opp = await this.opportunity(oppId);
      if (opp.learn?.complete && opp.learn?.passed) return;
      await sleep(15_000);
    }
    throw new Error(`Learn did not reach complete+passed on Connect: ${JSON.stringify(opp.learn).slice(0, 300)}`);
  }

  async claim(oppId: string): Promise<void> {
    const r = await this.labs.call('connect_web_claim', { opportunity_id: oppId });
    if (!r.claimed) throw new Error(`claim refused: ${JSON.stringify(r)}`);
  }

  // ---------------------------------------------------------------- Deliver

  private async select(oppId: string, appKind: 'learn' | 'deliver', screen: Screen, selection: string, extra: Record<string, unknown> = {}): Promise<Screen> {
    return this.labs.call<Screen>('connect_web_form_select', {
      opportunity_id: oppId, app_kind: appKind, selection, path: screen.path ?? [], ...extra,
    });
  }

  private async deliverRoot(oppId: string): Promise<Screen> {
    return this.labs.call<Screen>('connect_web_form_open', { opportunity_id: oppId, app_kind: 'deliver' });
  }

  /** Every row of a case list, across its pages. */
  private async allRows(oppId: string, list: Screen): Promise<Array<{ select: string; values?: Record<string, string> }>> {
    const rows = [...((list.rows ?? []) as any[])];
    const pages = Number(list.page_count ?? 0);
    for (let page = 1; page < pages; page++) {
      const next = await this.labs.call<Screen>('connect_web_form_select', {
        opportunity_id: oppId, app_kind: 'deliver', path: list.path ?? [], page,
      });
      rows.push(...((next.rows ?? []) as any[]));
    }
    return rows;
  }

  private async caseList(oppId: string, menuLabel: string): Promise<{ screen: Screen; rows: Array<{ select: string; values?: Record<string, string> }> }> {
    const root = await this.deliverRoot(oppId);
    const screen = await this.select(oppId, 'deliver', root, findItem(root, menuLabel).select);
    return { screen, rows: await this.allRows(oppId, screen) };
  }

  /**
   * Close every family and baby case this worker's HQ user still has open from
   * an earlier reset (one HQ user per worker per space, kept across
   * opportunities), so the case lists start empty.
   */
  async closeStaleCases(oppId: string): Promise<number> {
    const families = await this.caseList(oppId, 'Register a Family');
    const babies = await this.caseList(oppId, 'Home Visits');
    const ids = [...babies.rows, ...families.rows].map((r) => r.select);
    if (ids.length === 0) return 0;
    await this.connect.call('commcare_close_cases', {
      server: HQ.server, domain: HQ.domain, case_ids: ids, allow_foreign_domain: HQ.domain,
    });
    // Formplayer drops closed cases on its next sync; ask for one now.
    const until = Date.now() + 180_000;
    while (Date.now() < until) {
      await this.media.sync(oppId, 'deliver');
      const left = (await this.caseList(oppId, 'Register a Family')).rows.length + (await this.caseList(oppId, 'Home Visits')).rows.length;
      if (left === 0) return ids.length;
      await sleep(10_000);
    }
    throw new Error(`closed ${ids.length} stale case(s) in HQ but the worker's case lists still show some`);
  }

  private async uploadPhotos(oppId: string, s: FormSession, weight?: number): Promise<number> {
    let n = 0;
    for (const q of s.questions.values()) {
      if (q.type !== 'image') continue;
      const photo = photoFor(plainLabel(q.label), weight);
      if (!photo) continue;
      await this.media.answerPhoto({ opportunityId: oppId, appKind: 'deliver', sessionId: s.sessionId, ix: q.ix, photo });
      n++;
    }
    return n;
  }

  async registerFamily(oppId: string, f: Family): Promise<void> {
    const fam = await this.caseList(oppId, 'Register a Family');
    if (!fam.rows.some((r) => r.values?.["Mother's Name"] === f.mother)) {
      const form = await this.select(oppId, 'deliver', fam.screen, findItem(fam.screen, 'Register a New Family').select);
      const s = new FormSession(this.labs, form.session_id!, form);
      await s.fill(familyRules(f, this.stamp));
      await this.uploadPhotos(oppId, s);
      await s.submit(gpsFor(f, 0));
    }
    const fam2 = await this.caseList(oppId, 'Register a Family');
    const row = fam2.rows.find((r) => r.values?.["Mother's Name"] === f.mother);
    if (!row) throw new Error(`family ${f.mother} is not in the case list after registering`);
    const menu = await this.select(oppId, 'deliver', fam2.screen, row.select);
    const form = await this.select(oppId, 'deliver', menu, findItem(menu, 'Register a Baby').select);
    const s = new FormSession(this.labs, form.session_id!, form);
    await s.fill(babyRules(f.baby, this.now));
    const photos = await this.uploadPhotos(oppId, s, f.baby.regWeight);
    await s.submit(gpsFor(f, 0));
    this.log(`    registered ${f.mother} + baby ${f.baby.name} (${f.baby.regWeight} g, ${photos} photo(s))`);
  }

  async homeVisit(oppId: string, f: Family, v: Visit, n: number): Promise<void> {
    const list = await this.caseList(oppId, 'Home Visits');
    const row = list.rows.find((r) => r.values?.["Baby's Name"] === f.baby.name && r.values?.['Caregiver Name'] === f.mother);
    if (!row) throw new Error(`baby ${f.baby.name} (${f.mother}) is not in the Home Visits list`);
    const form = await this.select(oppId, 'deliver', list.screen, row.select);
    const s = new FormSession(this.labs, form.session_id!, form);
    await s.fill(visitRules(v));
    const photos = await this.uploadPhotos(oppId, s, v.weight);
    await s.submit(gpsFor(f, n));
    this.log(`    visit ${n} to ${f.baby.name}: ${v.weight} g, ${v.given} Plumpy'Mum given (${photos} photo(s))`);
  }

  /** The Home Visits row for a baby: its case id and the visit count the app shows. */
  async babyRow(oppId: string, f: Family): Promise<{ caseId: string; visits: number } | null> {
    const list = await this.caseList(oppId, 'Home Visits');
    const row = list.rows.find((r) => r.values?.["Baby's Name"] === f.baby.name && r.values?.['Caregiver Name'] === f.mother);
    return row ? { caseId: row.select, visits: Number(row.values?.['Visit Number'] ?? 0) } : null;
  }

  async familyRow(oppId: string, f: Family): Promise<string | null> {
    const fam = await this.caseList(oppId, 'Register a Family');
    return fam.rows.find((r) => r.values?.["Mother's Name"] === f.mother)?.select ?? null;
  }
}
