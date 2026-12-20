/**
 * RUTF worker actions, done as each pool worker through connect-web (labs
 * `connect_web_*`), so every Learn module, the final assessment, each family
 * registration, screening, stock receipt and visit is a real form Formplayer
 * runs and HQ and Connect receive. Earlier events are backdated
 * (scripts/edesia-demo/backdate.ts). Photos go up through connect-web's page API
 * (scripts/edesia-demo/media.ts), from `photos/` (make-photos.ts).
 */
import * as path from 'node:path';
import type { AceConnectClient, LabsClient } from '../edesia-demo/clients.js';
import { FormSession, findItem, plainLabel, type AnswerRule, type Question, type Screen } from '../edesia-demo/forms.js';
import type { MediaUploader } from '../edesia-demo/media.js';
import { backdateInstance, eventTime, submitToHq } from '../edesia-demo/backdate.js';
import { CONNECT, HQ, type Family, type Persona, type Visit } from './config.js';
import { familyRules, settleAssessment, gpsFor, photoFor, screeningRules, stockRules, visitRules, type AssessRow } from './plan.js';

export type Log = (msg: string) => void;

/** The case lists, by menu path. */
export const SCREENING = 'Screen New Child > Initial Screening';
type Row = { select: string; values?: Record<string, string> };

const isPhoto = (q: Question) => q.type === 'image' || q.type === 'upload' || q.type === 'binary';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Open cases an HQ user owns (HQ case API v2, ACE's EU API key). */
async function hqOpenCases(ownerId: string): Promise<Array<{ case_id: string; case_type: string }>> {
  const user = process.env.ACE_HQ_EU_USERNAME, key = process.env.ACE_HQ_EU_API_KEY;
  if (!user || !key) throw new Error('ACE_HQ_EU_USERNAME / ACE_HQ_EU_API_KEY are not in the plugin-data .env');
  const out: Array<{ case_id: string; case_type: string }> = [];
  let url: string | null = `${HQ.baseUrl}/a/${HQ.domain}/api/case/v2/?owner_id=${ownerId}&closed=false&limit=100`;
  while (url) {
    const res = await fetch(url, { headers: { Authorization: `ApiKey ${user}:${key}` } });
    if (!res.ok) throw new Error(`HQ case API ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const d: any = await res.json();
    out.push(...(d.cases ?? []).filter((c: any) => !c.closed));
    url = d.next ?? null;
  }
  return out;
}

export class RutfWorkerDriver {
  private assess: AssessRow[] = [];

  constructor(
    private labs: LabsClient,
    private connect: AceConnectClient,
    private media: MediaUploader,
    private log: Log,
    private now: Date,
  ) {}

  async checkout(p: Persona): Promise<void> {
    const pool = await this.labs.call('connect_web_workers', {});
    const w = (pool.workers as any[]).find((x) => x.worker_id === p.workerId);
    if (!w) throw new Error(`pool worker ${p.workerId} (${p.workerName}) is not in connect-web's pool`);
    const takeOver = w.state === 'in_use' && !this.labs.worker.isMine(w);
    if (takeOver && !w.can_take_over) throw new Error(`${p.workerName} is in use by ${w.held_by} and not idle — wait or ask them to release it`);
    if (takeOver) this.log(`  taking over ${p.workerName} from ${w.held_by} (idle since ${w.last_used_at})`);
    await this.labs.worker.checkout(w, { takeOver });
    this.onCheckout?.(this.labs.worker.checkoutHandle);
  }

  /** Told each new checkout handle (reset.ts keeps it on disk so a killed run's checkout can be released). */
  onCheckout?: (handle: string | null) => void;

  async opportunity(oppId: string): Promise<any> {
    return this.labs.call('connect_web_opportunity', { opportunity_id: oppId });
  }

  async listed(oppId: string): Promise<any | undefined> {
    const r = await this.labs.call('connect_web_opportunities', {});
    return (r.opportunities as any[]).find((o) => o.opportunity_id === oppId);
  }

  async awaitInvite(oppId: string, timeoutMs = 240_000): Promise<void> {
    const until = Date.now() + timeoutMs;
    while (Date.now() < until) {
      if (await this.listed(oppId)) return;
      await sleep(10_000);
    }
    throw new Error(`the invite to ${oppId} never reached the worker's opportunity list`);
  }

  private async select(oppId: string, appKind: 'learn' | 'deliver', screen: Screen, selection: string, extra: Record<string, unknown> = {}): Promise<Screen> {
    return this.labs.call<Screen>('connect_web_form_select', { opportunity_id: oppId, app_kind: appKind, selection, path: screen.path ?? [], ...extra });
  }

  /** Go down a menu to its form: a module menu holding one form opens it. */
  private async toForm(oppId: string, appKind: 'learn' | 'deliver', screen: Screen): Promise<Screen> {
    let s = screen;
    for (let i = 0; i < 4 && s.screen === 'menu'; i++) s = await this.select(oppId, appKind, s, (s.items ?? [])[0].select);
    if (s.screen !== 'form') throw new Error(`expected a form, got ${s.screen} "${s.title}"`);
    return s;
  }

  // ---------------------------------------------------------------- Learn

  /** The final assessment's answer key: HQ lookup table `rutf_assess` (answer_status 1 = right). */
  private async answerKey(): Promise<AssessRow[]> {
    if (!this.assess.length) {
      const r = await this.connect.call('commcare_get_lookup_table_rows', { server: HQ.server, domain: HQ.domain, table_id_or_tag: 'rutf_assess' });
      this.assess = (r.rows as any[]).map((x) => x.fields as AssessRow);
    }
    return this.assess;
  }

  /**
   * Modules unlock one at a time (the root menu lists only those open), so
   * take the first one not yet done, fill it, submit it (dated `daysAgo`),
   * resync and repeat until the final assessment is passed.
   */
  async completeLearn(oppId: string, daysAgo: number): Promise<void> {
    try { await this.labs.call('connect_web_start_learning', { opportunity_id: oppId }); } catch (e) {
      this.log(`    start_learning: ${(e as Error).message.slice(0, 160)} (continuing)`);
    }
    let opp = await this.opportunity(oppId);
    if (opp.learn?.complete && opp.learn?.passed) { this.log('    Learn already complete and passed'); return; }
    const done = new Set<string>(((opp.learn?.modules ?? []) as any[]).filter((m) => m.done).map((m) => m.name));
    const submitted = new Set<string>();
    let minute = 0;
    for (let step = 0; step < 30; step++) {
      const root = await this.labs.call<Screen>('connect_web_form_open', { opportunity_id: oppId, app_kind: 'learn' });
      // Modules unlock in order; once all are done only the assessment can still be owed (a retake).
      const owed = opp.learn?.modules_done === opp.learn?.modules_total && !opp.learn?.passed;
      const next = (root.items ?? []).find((i) => !submitted.has(i.label) && (owed ? /assessment/i.test(i.label) : !done.has(i.label)));
      if (!next) {
        if ([...submitted].some((l) => /assessment/i.test(l))) break;
        await this.media.sync(oppId, 'learn');
        await sleep(8_000);
        continue;
      }
      const form = await this.toForm(oppId, 'learn', await this.select(oppId, 'learn', root, next.select));
      const s = new FormSession(this.labs, form.session_id!, form);
      if (/assessment/i.test(next.label)) {
        if (daysAgo <= 0) throw new Error('the final assessment is only settled on a backdated submit (learnedDaysAgo > 0)');
        const key = await this.answerKey();
        // Connect reads the LATEST assessment, so a retake is dated after every earlier attempt.
        const at = 180 + 30 * Number(opp.learn?.assessments ?? 0);
        await this.submitAt(oppId, 'learn', s, daysAgo, at, undefined, [], (xml) => {
          const settled = settleAssessment(xml, key);
          this.log(`    final assessment: ${settled.questions} questions, settled on the key's answers (100%)`);
          return settled.xml;
        });
      } else {
        await s.fill([]);
        await this.submitAt(oppId, 'learn', s, daysAgo, minute, undefined, []);
      }
      submitted.add(next.label);
      minute += 15;
      this.log(`    Learn: ${next.label}`);
      await this.media.sync(oppId, 'learn');
    }
    const until = Date.now() + 300_000;
    while (Date.now() < until) {
      opp = await this.opportunity(oppId);
      if (opp.learn?.complete && opp.learn?.passed) { this.log(`    certified (score ${opp.learn?.latest_score})`); return; }
      await sleep(15_000);
    }
    throw new Error(`Learn did not reach complete+passed on Connect: ${JSON.stringify(opp.learn).slice(0, 300)}`);
  }

  async claim(oppId: string): Promise<void> {
    const o = await this.opportunity(oppId);
    if (o.claimed) return;
    const r = await this.labs.call('connect_web_claim', { opportunity_id: oppId });
    if (!r.claimed) throw new Error(`claim refused: ${JSON.stringify(r)}`);
  }

  // ---------------------------------------------------------------- Deliver

  private async deliverRoot(oppId: string): Promise<Screen> {
    return this.labs.call<Screen>('connect_web_form_open', { opportunity_id: oppId, app_kind: 'deliver' });
  }

  private async allRows(oppId: string, list: Screen): Promise<Row[]> {
    const rows = [...((list.rows ?? []) as Row[])];
    for (let page = 1; page < Number(list.page_count ?? 0); page++) {
      const next = await this.labs.call<Screen>('connect_web_form_select', { opportunity_id: oppId, app_kind: 'deliver', path: list.path ?? [], page });
      rows.push(...((next.rows ?? []) as Row[]));
    }
    return rows;
  }

  /**
   * A case list by its menu path ("Screen New Child > Initial Screening"), or
   * null when a menu on the way is hidden (e.g. Visits Due while stock is low).
   */
  async caseList(oppId: string, menuPath: string): Promise<{ screen: Screen; rows: Row[] } | null> {
    let screen = await this.deliverRoot(oppId);
    for (const label of menuPath.split(' > ')) {
      const item = [...(screen.items ?? [])].find((i) => i.label.includes(label));
      if (!item) return null;
      screen = await this.select(oppId, 'deliver', screen, item.select);
    }
    return { screen, rows: screen.screen === 'case_list' ? await this.allRows(oppId, screen) : [] };
  }

  /**
   * The form's GPS block: the home's location goes in its manual capture
   * (home_location comes from it; meta/location is only set at submit, too late
   * for the form's own calculations).
   */
  private async answerGps(s: FormSession, gps: string): Promise<void> {
    for (const q of [...s.questions.values()]) {
      if (/geo/i.test(q.type)) await s.answer(q.ix, gps);
    }
  }

  async rootLabels(oppId: string): Promise<string[]> {
    return ((await this.deliverRoot(oppId)).items ?? []).map((i) => i.label);
  }

  /**
   * Close every case the worker's HQ user still has open from an earlier reset,
   * read from HQ by owner (not from the app's menus: a child registered but
   * never screened is listed only under its household, and an open child keeps
   * its closed household on the phone, where the family form's duplicate check
   * counts it). The user case is kept: it carries the RUTF stock.
   */
  async closeStaleCases(oppId: string): Promise<number> {
    const { userId } = await this.hqUser(oppId);
    const open = await hqOpenCases(userId);
    const ids = open.filter((c) => c.case_type !== 'commcare-user').map((c) => c.case_id);
    if (ids.length) {
      await this.connect.call('commcare_close_cases', { server: HQ.server, domain: HQ.domain, case_ids: ids, allow_foreign_domain: HQ.domain });
      // HQ's case API is search-backed and lags the close by a few seconds.
      let left = ids.map((case_id) => ({ case_id }));
      for (let i = 0; i < 12 && left.length; i++) {
        await sleep(10_000);
        left = (await hqOpenCases(userId)).filter((c) => ids.includes(c.case_id));
      }
      if (left.length) throw new Error(`closed ${ids.length} case(s) but HQ still has ${left.length} open: ${left.map((c) => c.case_id).join(', ')}`);
    }
    await this.media.sync(oppId, 'deliver');
    return ids.length;
  }

  /** The worker's HQ user (and user case), read from a Stock Management instance (the form is discarded). */
  private async hqUser(oppId: string): Promise<{ caseId: string; userId: string; username: string }> {
    const root = await this.deliverRoot(oppId);
    const item = [...(root.items ?? [])].find((i) => /Stock/.test(i.label));
    if (!item) throw new Error(`no Stock menu on the worker's home (${(root.items ?? []).map((i) => i.label).join(', ')})`);
    const form = await this.toForm(oppId, 'deliver', await this.select(oppId, 'deliver', root, item.select));
    const s = new FormSession(this.labs, form.session_id!, form);
    await s.fill(stockRules(1, this.now, 0));
    const xml = await s.instance();
    await s.discard();
    const caseId = /<(?:\w+:)?case\b[^>]*case_id="([^"]+)"[^>]*>(?:(?!<\/(?:\w+:)?case>)[\s\S])*rutf_stock_balance/.exec(xml)?.[1];
    const userId = /<(?:\w+:)?userID>([^<]+)</.exec(xml)?.[1];
    const username = /<(?:\w+:)?username>([^<]+)</.exec(xml)?.[1] ?? '';
    if (!caseId || !userId) throw new Error('the Stock Management form carries no user case');
    return { caseId, userId, username };
  }

  /**
   * Fill a form whose photo questions are required: the live Visit Form asks for
   * the MUAC, scale, empty sachets and RUTF-in-the-home photos and will not move
   * on without them. Each time fill stops at a required photo, upload the drawing
   * that matches the numbers entered and carry on; then answer any optional photo
   * left. Returns the photos uploaded, by question.
   */
  private async fillWithPhotos(oppId: string, s: FormSession, rules: AnswerRule[], gps: string, v?: Visit, given?: number): Promise<Map<string, string>> {
    const done = new Map<string, string>();
    const upload = async (q: Question) => {
      const photo = photoFor(plainLabel(q.label), v, given);
      if (!photo) throw new Error(`no drawn photo for "${plainLabel(q.label)}"`);
      await this.media.answerPhoto({ opportunityId: oppId, appKind: 'deliver', sessionId: s.sessionId, ix: q.ix, photo });
      done.set(q.ix, photo);
    };
    for (let i = 0; ; i++) {
      try {
        await s.fill(rules);
        break;
      } catch (e) {
        const ix = /required (?:image|upload|binary) question .*\(([^)]+)\)$/.exec(String((e as Error).message))?.[1];
        if (!ix || i > 12 || done.has(ix)) throw e;
        await upload(s.questions.get(ix)!);
        await this.reread(s, gps);
      }
    }
    for (const q of [...s.questions.values()]) {
      if (isPhoto(q) && !done.has(q.ix) && photoFor(plainLabel(q.label), v, given)) await upload(q);
    }
    return done;
  }

  /** Re-read the whole form after a photo answer (it went through the page API, not the session). */
  private async reread(s: FormSession, gps: string): Promise<void> {
    const geo = [...s.questions.values()].find((q) => /geo/i.test(q.type));
    if (!geo) throw new Error('no GPS question to re-read the form through');
    await s.refresh(geo.ix, gps);
  }

  /**
   * Put the worker's RUTF balance (`rutf_stock_balance` on their user case,
   * kept across opportunities) to `value`, so each reset starts from the same
   * stock. The app only ever adds stock, so this reads the user case's id and
   * the worker's ids from a Stock Management form (discarded, never submitted)
   * and sends HQ one case update as ACE's API user.
   */
  async setStock(oppId: string, value: number): Promise<void> {
    const { caseId, userId, username } = await this.hqUser(oppId);
    const t = new Date().toISOString();
    const update = `<?xml version="1.0" ?><data xmlns="http://ace.dimagi.com/rutf-demo/stock-reset">`
      + `<n0:case xmlns:n0="http://commcarehq.org/case/transaction/v2" case_id="${caseId}" date_modified="${t}" user_id="${userId}">`
      + `<n0:update><n0:rutf_stock_balance>${value}</n0:rutf_stock_balance></n0:update></n0:case>`
      + `<n1:meta xmlns:n1="http://openrosa.org/jr/xforms"><n1:deviceID>ace-rutf-demo-reset</n1:deviceID><n1:timeStart>${t}</n1:timeStart><n1:timeEnd>${t}</n1:timeEnd>`
      + `<n1:username>${username ?? ''}</n1:username><n1:userID>${userId}</n1:userID><n1:instanceID>${crypto.randomUUID()}</n1:instanceID></n1:meta></data>`;
    await submitToHq({ appId: await this.appId(oppId, 'deliver'), xml: update, attachments: [] });
    await this.media.sync(oppId, 'deliver');
    this.log(`    RUTF stock set to ${value}`);
  }

  async receiveStock(oppId: string, sachets: number, daysAgo: number): Promise<void> {
    const root = await this.deliverRoot(oppId);
    const menu = await this.select(oppId, 'deliver', root, findItem(root, 'Stock').select);
    const form = await this.toForm(oppId, 'deliver', menu);
    const s = new FormSession(this.labs, form.session_id!, form);
    await s.fill(stockRules(sachets, this.now, daysAgo));
    await this.submitAt(oppId, 'deliver', s, daysAgo, 0, undefined, []);
    // The form writes the new balance from the one on the phone: sync before the next form reads it.
    await this.awaitSync(oppId);
    this.log(`    received ${sachets} RUTF sachets (dated ${daysAgo} day(s) ago)`);
  }

  async registerFamily(oppId: string, f: Family): Promise<void> {
    const root = await this.deliverRoot(oppId);
    const menu = await this.select(oppId, 'deliver', root, findItem(root, 'Screen New Child').select);
    const reg = await this.select(oppId, 'deliver', menu, findItem(menu, 'Register a New Family').select);
    const form = await this.toForm(oppId, 'deliver', reg);
    const s = new FormSession(this.labs, form.session_id!, form);
    await s.fill(familyRules(f, this.now));
    await this.answerGps(s, gpsFor(f, 0));
    await this.submitAt(oppId, 'deliver', s, f.registeredDaysAgo, 0, gpsFor(f, 0), []);
    await this.awaitRow(oppId, SCREENING, (r) => rowNames(r, `${f.headFirst} ${f.headLast}`), `the ${f.headLast} family in Initial Screening`);
    this.log(`    registered the ${f.headLast} family + ${f.child.name} (dated ${f.registeredDaysAgo} day(s) ago)`);
  }

  /** Screening that enrols the child (visit 1: MUAC, weight, appetite test, first RUTF). */
  async screen(oppId: string, f: Family): Promise<void> {
    // Initial Screening lists households, then the household's children, then the child's forms.
    const list = await this.caseList(oppId, SCREENING);
    const home = list?.rows.find((r) => rowNames(r, `${f.headFirst} ${f.headLast}`));
    if (!home) throw new Error(`the ${f.headLast} family is not in Initial Screening`);
    const children = await this.select(oppId, 'deliver', list!.screen, home.select);
    const child = ((children.rows ?? []) as Row[]).find((r) => rowNames(r, f.child.name));
    if (!child) throw new Error(`${f.child.name} is not among the ${f.headLast} family's children`);
    const next = await this.select(oppId, 'deliver', children, child.select);
    const form = await this.toForm(oppId, 'deliver', next.screen === 'menu' ? await this.select(oppId, 'deliver', next, findItem(next, /^Screening$/).select) : next);
    const s = new FormSession(this.labs, form.session_id!, form);
    await this.answerGps(s, gpsFor(f, 1));
    const photos = [...(await this.fillWithPhotos(oppId, s, screeningRules(f.child, this.now, f.child.enrol.daysAgo), gpsFor(f, 1), f.child.enrol, 14)).values()];
    await this.submitAt(oppId, 'deliver', s, f.child.enrol.daysAgo, 30, gpsFor(f, 1), photos);
    await this.awaitRow(oppId, 'Visits Due', (r) => rowNames(r, f.child.name), `${f.child.name} in Visits Due`);
    this.log(`    enrolled ${f.child.name}: MUAC ${f.child.enrol.muac} cm, ${f.child.enrol.kg} kg (${photos.length} photo(s))`);
  }

  async followUp(oppId: string, f: Family, v: Visit, n: number): Promise<void> {
    const list = await this.caseList(oppId, 'Visits Due');
    if (!list) throw new Error(`Visits Due is hidden (stock below 14?) for visit ${n} to ${f.child.name}`);
    const row = list.rows.find((r) => rowNames(r, f.child.name));
    if (!row) throw new Error(`${f.child.name} is not in Visits Due`);
    const next = await this.select(oppId, 'deliver', list.screen, row.select);
    const form = await this.toForm(oppId, 'deliver', next.screen === 'menu' ? await this.select(oppId, 'deliver', next, findItem(next, /^Visit Form$/).select) : next);
    const s = new FormSession(this.labs, form.session_id!, form);
    await this.answerGps(s, gpsFor(f, n));
    const photos = [...(await this.fillWithPhotos(oppId, s, visitRules(v, this.now, v.daysAgo), gpsFor(f, n), v, 14)).values()];
    await this.submitAt(oppId, 'deliver', s, v.daysAgo, 0, gpsFor(f, n), photos);
    await this.awaitSync(oppId);
    this.log(`    visit ${n} to ${f.child.name}: MUAC ${v.muac} cm, ${v.kg} kg, ${v.empties} empties back, 14 given (${photos.length} photo(s), dated ${v.daysAgo} day(s) ago)`);
  }

  private async submitAt(oppId: string, appKind: 'learn' | 'deliver', s: FormSession, daysAgo: number, minute: number, location: string | undefined, photos: string[], transform: (xml: string) => string = (x) => x): Promise<void> {
    if (daysAgo <= 0) { await s.submit(location); return; }
    const b = backdateInstance(transform(await s.instance()), { now: new Date(), at: eventTime(this.now, daysAgo, minute), location });
    if (b.attachments.length !== photos.length) {
      throw new Error(`the form holds ${b.attachments.length} photo answer(s) (${b.attachments.join(', ')}) but ${photos.length} were uploaded (${photos.join(', ')})`);
    }
    await submitToHq({ appId: await this.appId(oppId, appKind), xml: b.xml, attachments: b.attachments.map((name, i) => ({ name, photo: photos.find((p) => path.basename(p) === name) ?? photos[i] })) });
    await s.discard();
  }

  private appIds = new Map<string, { learn: string; deliver: string }>();

  private async appId(oppId: string, appKind: 'learn' | 'deliver'): Promise<string> {
    let ids = this.appIds.get(oppId);
    if (!ids) {
      const o = await this.connect.call('connect_get_opportunity', { organization_slug: CONNECT.pmOrg, opportunity_id: oppId });
      ids = { learn: o.learn_app?.cc_app_id, deliver: o.deliver_app?.cc_app_id };
      if (!ids.learn || !ids.deliver) throw new Error(`opportunity ${oppId} names no Learn/Deliver app ids`);
      this.appIds.set(oppId, ids);
    }
    return ids[appKind];
  }

  private async awaitSync(oppId: string): Promise<void> {
    await sleep(5_000);
    await this.media.sync(oppId, 'deliver');
  }

  private async awaitRow(oppId: string, menu: string, match: (r: Row) => boolean, what: string): Promise<Row> {
    const until = Date.now() + 240_000;
    for (;;) {
      const row = (await this.caseList(oppId, menu))?.rows.find(match);
      if (row) return row;
      if (Date.now() > until) throw new Error(`${what}: not listed after submitting`);
      await this.media.sync(oppId, 'deliver');
      await sleep(10_000);
    }
  }
}

/** Does a case-list row name this child (any column)? */
export function rowNames(r: Row, name: string): boolean {
  return Object.values(r.values ?? {}).some((v) => String(v).toLowerCase().includes(name.toLowerCase().split(' ')[0]));
}
