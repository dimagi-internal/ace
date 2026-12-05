/**
 * Worker actions, done as each pool worker through connect-web (labs MCP
 * `connect_web_*`), so every Learn module, assessment, registration and visit
 * is a real form that lands in HQ and on Connect.
 */
import { writeFileSync } from 'node:fs';
import type { AceConnectClient, LabsClient } from './clients.js';
import { FormSession, findItem, plainLabel, type Screen } from './forms.js';
import type { MediaUploader } from './media.js';
import { CONNECT, HQ, type Family, type Persona, type Visit } from './config.js';
import { babyRules, familyRules, gpsFor, photoFor, visitRules } from './plan.js';
import { backdateInstance, eventTime, submitToHq } from './backdate.js';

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

  async completeLearn(oppId: string, daysAgo = 0): Promise<void> {
    try {
      await this.labs.call('connect_web_start_learning', { opportunity_id: oppId });
    } catch (e) {
      this.log(`    start_learning: ${(e as Error).message.slice(0, 160)} (continuing: the invite may already be accepted)`);
    }
    let opp = await this.opportunity(oppId);
    const done = new Set<string>(((opp.learn?.modules ?? []) as any[]).filter((m) => m.done).map((m) => m.name));
    const root = await this.labs.call<Screen>('connect_web_form_open', { opportunity_id: oppId, app_kind: 'learn' });
    const menu = await this.select(oppId, 'learn', root, findItem(root, 'Learn about').select);
    let minute = 0;
    for (const item of menu.items ?? []) {
      if (done.has(item.label)) continue;
      const form = await this.select(oppId, 'learn', menu, item.select);
      const s = new FormSession(this.labs, form.session_id!, form);
      await s.fill([]);
      await this.submitAt(oppId, 'learn', s, daysAgo, minute, undefined, []);
      minute += 15;
      this.log(`    Learn: ${item.label}`);
    }
    if (!opp.learn?.passed) {
      const root2 = await this.labs.call<Screen>('connect_web_form_open', { opportunity_id: oppId, app_kind: 'learn' });
      const cert = await this.select(oppId, 'learn', root2, findItem(root2, 'Get Certified').select);
      const s = new FormSession(this.labs, cert.session_id!, cert);
      const score = await s.fillMaximizingScore();
      await this.submitAt(oppId, 'learn', s, daysAgo, 120, undefined, []);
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

  private async uploadPhotos(oppId: string, s: FormSession, weight?: number): Promise<string[]> {
    const n: string[] = [];
    for (const q of s.questions.values()) {
      if (q.type !== 'image') continue;
      const photo = photoFor(plainLabel(q.label), weight);
      if (!photo) continue;
      await this.media.answerPhoto({ opportunityId: oppId, appKind: 'deliver', sessionId: s.sessionId, ix: q.ix, photo });
      n.push(photo);
    }
    return n;
  }

  async registerFamily(oppId: string, f: Family): Promise<void> {
    const fam = await this.caseList(oppId, 'Register a Family');
    if (!fam.rows.some((r) => r.values?.["Mother's Name"] === f.mother)) {
      const form = await this.select(oppId, 'deliver', fam.screen, findItem(fam.screen, 'Register a New Family').select);
      const s = new FormSession(this.labs, form.session_id!, form);
      await s.fill(familyRules(f, this.stamp));
      const photos = await this.uploadPhotos(oppId, s);
      await this.submitAt(oppId, 'deliver', s, f.registeredDaysAgo, 0, gpsFor(f, 0), photos);
    }
    const row = await this.awaitRow(oppId, 'Register a Family', (r) => r.values?.["Mother's Name"] === f.mother, `family ${f.mother}`);
    const fam2 = await this.caseList(oppId, 'Register a Family');
    const menu = await this.select(oppId, 'deliver', fam2.screen, row.select);
    const form = await this.select(oppId, 'deliver', menu, findItem(menu, 'Register a Baby').select);
    const s = new FormSession(this.labs, form.session_id!, form);
    await s.fill(babyRules(f.baby, this.now, f.registeredDaysAgo));
    const photos = await this.uploadPhotos(oppId, s, f.baby.regWeight);
    await this.submitAt(oppId, 'deliver', s, f.registeredDaysAgo, 12, gpsFor(f, 0), photos);
    await this.awaitRow(oppId, 'Home Visits', (r) => r.values?.["Baby's Name"] === f.baby.name && r.values?.['Caregiver Name'] === f.mother, `baby ${f.baby.name}`);
    this.log(`    registered ${f.mother} + baby ${f.baby.name} (${f.baby.regWeight} g, ${photos.length} photo(s), dated ${f.registeredDaysAgo} day(s) ago)`);
  }

  async homeVisit(oppId: string, f: Family, v: Visit, n: number): Promise<void> {
    const list = await this.caseList(oppId, 'Home Visits');
    const row = list.rows.find((r) => r.values?.["Baby's Name"] === f.baby.name && r.values?.['Caregiver Name'] === f.mother);
    if (!row) throw new Error(`baby ${f.baby.name} (${f.mother}) is not in the Home Visits list`);
    const before = Number(row.values?.['Visit Number'] ?? 0);
    const form = await this.select(oppId, 'deliver', list.screen, row.select);
    const s = new FormSession(this.labs, form.session_id!, form);
    await s.fill(visitRules(v));
    const photos = await this.uploadPhotos(oppId, s, v.weight);
    await this.submitAt(oppId, 'deliver', s, v.daysAgo, 0, gpsFor(f, n), photos);
    // The next visit's form reads this one's case updates, so wait until the worker's case list has them.
    await this.awaitRow(oppId, 'Home Visits', (r) => r.values?.["Baby's Name"] === f.baby.name && r.values?.['Caregiver Name'] === f.mother && Number(r.values?.['Visit Number'] ?? 0) > before, `visit ${n} on ${f.baby.name}`);
    this.log(`    visit ${n} to ${f.baby.name}: ${v.weight} g, ${v.given} Plumpy'Mum given (${photos.length} photo(s), dated ${v.daysAgo} day(s) ago)`);
  }

  /**
   * Submit a filled form dated `daysAgo` days back (backdate.ts): read the
   * instance, move its dates, send it to HQ as ACE's API user with the photos,
   * and discard the connect-web session. `daysAgo` 0 submits through connect-web.
   */
  private async submitAt(oppId: string, appKind: 'learn' | 'deliver', s: FormSession, daysAgo: number, minute: number, location: string | undefined, photos: string[]): Promise<void> {
    if (daysAgo <= 0) {
      await s.submit(location);
      return;
    }
    const b = backdateInstance(await s.instance(), { now: new Date(), at: eventTime(this.now, daysAgo, minute), location });
    if (b.attachments.length !== photos.length) {
      if (process.env.EDESIA_DEBUG_DIR) writeFileSync(`${process.env.EDESIA_DEBUG_DIR}/instance-${Date.now()}.xml`, b.xml);
      throw new Error(`the form holds ${b.attachments.length} photo answer(s) (${b.attachments.join(', ')}) but ${photos.length} were uploaded (${photos.join(', ')})`);
    }
    await submitToHq({ appId: await this.appId(oppId, appKind), xml: b.xml, attachments: b.attachments.map((name, i) => ({ name, photo: photos[i] })) });
    await s.discard();
  }

  private appIds = new Map<string, { learn: string; deliver: string }>();

  private async appId(oppId: string, appKind: 'learn' | 'deliver'): Promise<string> {
    let ids = this.appIds.get(oppId);
    if (!ids) {
      const o = await this.connect.call('connect_get_opportunity', { organization_slug: CONNECT.pmOrg, opportunity_id: oppId });
      ids = { learn: o.learn_app?.cc_app_id, deliver: o.deliver_app?.cc_app_id };
      if (!ids.learn || !ids.deliver) throw new Error(`opportunity ${oppId} names no Learn/Deliver app ids: ${JSON.stringify(ids)}`);
      this.appIds.set(oppId, ids);
    }
    return ids[appKind];
  }

  /** Re-sync Formplayer until a case-list row appears (a form sent straight to HQ reaches the phone on its next sync). */
  private async awaitRow(oppId: string, menu: string, match: (r: { select: string; values?: Record<string, string> }) => boolean, what: string) {
    const until = Date.now() + 240_000;
    for (;;) {
      const row = (await this.caseList(oppId, menu)).rows.find(match);
      if (row) return row;
      if (Date.now() > until) throw new Error(`${what} is not in the ${menu} list after submitting`);
      await this.media.sync(oppId, 'deliver');
      await sleep(10_000);
    }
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
