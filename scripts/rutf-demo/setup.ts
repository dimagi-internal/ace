/**
 * Connect + HQ half of the RUTF demo reset, through ace-connect atoms (the real
 * MCP server over stdio): retire earlier demo opportunities and app copies, copy
 * and release both apps, then create, fund, activate and invite a fresh
 * opportunity held by the made-up partner org. Why fresh every time is the
 * Kangaroo Care demo's reasoning (scripts/edesia-demo/README.md § Why a fresh
 * opportunity and fresh app copies).
 */
import type { AceConnectClient } from '../edesia-demo/clients.js';
import { planOpportunityBudget } from '../../lib/opportunity-seats.js';
import { CONNECT, HQ, PERSONAS } from './config.js';

export type Log = (m: string) => void;

export interface OppRow { id: string; name: string; active?: boolean; program_name?: string }

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const STAMPED = new RegExp(`^\\d{8}-\\d{4} · ${esc(CONNECT.oppDisplayName)}$`, 'u');

/** An opportunity an earlier reset made (renamed, or still carrying the stamped create name). */
export function isDemoOpportunity(row: OppRow): boolean {
  if (row.program_name && row.program_name !== CONNECT.programName) return false;
  return row.name === CONNECT.oppName || STAMPED.test(row.name);
}

export function createName(stamp: string): string {
  return `${stamp} · ${CONNECT.oppDisplayName}`;
}

export function opportunityBudget(): number {
  return planOpportunityBudget({ paymentUnits: [...CONNECT.paymentUnits], testLogins: CONNECT.seats }).total_budget;
}

export function isoDaysAgo(days: number, now: Date): string {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - days)).toISOString().slice(0, 10);
}

export class RutfConnectSetup {
  constructor(private c: AceConnectClient, private log: Log, private dryRun = false) {}

  async preflight(): Promise<void> {
    const r = await this.c.call('commcare_preflight_connect_ready_space', { server: HQ.server, domain: HQ.domain });
    if (!r.ready) throw new Error(`HQ space ${HQ.domain} is not Connect-ready: ${r.blocker}`);
  }

  async retireOpportunities(): Promise<OppRow[]> {
    const r = await this.c.call('connect_list_opportunities', { organization_slug: CONNECT.pmOrg, name: CONNECT.oppDisplayName, hydrate: true });
    if (r.listing?.complete !== true) throw new Error('the PM org opportunity listing came back incomplete; refusing to guess which are demo opportunities');
    const demo = (r.opportunities as any[]).map((o) => ({ id: o.id, name: o.name, active: o.active, program_name: o.program_name })).filter(isDemoOpportunity);
    for (const o of demo.filter((x) => x.active)) {
      this.log(`  deactivate earlier demo opportunity ${o.id} "${o.name}"`);
      if (!this.dryRun) await this.c.call('connect_update_opportunity', { organization_slug: CONNECT.pmOrg, opportunity_id: o.id, active: false });
    }
    return demo;
  }

  async retireAppCopies(): Promise<void> {
    const r = await this.c.call('commcare_list_apps', { server: HQ.server, domain: HQ.domain });
    const copies = (r.apps as Array<{ id: string; name: string }>).filter(
      (a) => (a.name === HQ.learnCopyName || a.name === HQ.deliverCopyName) && a.id !== HQ.learnAppId && a.id !== HQ.deliverAppId,
    );
    for (const a of copies) {
      this.log(`  delete earlier app copy ${a.id} "${a.name}"`);
      if (!this.dryRun) await this.c.call('commcare_delete_app', { server: HQ.server, domain: HQ.domain, app_id: a.id, allow_foreign_domain: HQ.domain });
    }
  }

  private async copyAndRelease(sourceId: string, name: string, stamp: string): Promise<string> {
    const copy = await this.c.call('commcare_linked_app_copy', {
      server: HQ.server, upstream_domain: HQ.domain, upstream_app_id: sourceId, downstream_domain: HQ.domain, name, linked: false,
    });
    const build = await this.c.call('commcare_make_build', { server: HQ.server, domain: HQ.domain, app_id: copy.id, comment: `RUTF demo reset ${stamp}` });
    await this.c.call('commcare_release_build', { server: HQ.server, domain: HQ.domain, app_id: copy.id, build_id: build.build_id });
    this.log(`  ${name}: ${copy.id} (build ${build.version}, released)`);
    return copy.id;
  }

  async createOpportunity(stamp: string, now: Date): Promise<{ id: string; int_id?: number }> {
    const budget = opportunityBudget();
    const program = await this.c.call('connect_get_program', { organization_slug: CONNECT.pmOrg, program_id: CONNECT.programId, include_allocated_budget: true });
    const sigma = typeof program.allocated_budget === 'number' ? program.allocated_budget : 0;
    const need = sigma + budget > program.budget ? sigma + budget : null;
    const back = isoDaysAgo(40, now);
    const start = back < program.start_date ? program.start_date : back;
    this.log(`  opportunity budget NGN ${budget.toLocaleString()} (${CONNECT.seats} seats), start ${start}${need ? `; program budget → NGN ${need.toLocaleString()}` : ''}`);
    if (this.dryRun) return { id: '(dry-run)' };
    if (need) await this.c.call('connect_update_program', { organization_slug: CONNECT.pmOrg, program_id: CONNECT.programId, budget: need });

    const learnAppId = await this.copyAndRelease(HQ.learnAppId, HQ.learnCopyName, stamp);
    const deliverAppId = await this.copyAndRelease(HQ.deliverAppId, HQ.deliverCopyName, stamp);
    const app = (id: string) => ({ hq_server_url: HQ.baseUrl, api_key: HQ.apiKeyRef, cc_domain: HQ.domain, cc_app_id: id });
    const opp = await this.c.call('connect_create_opportunity', {
      organization_slug: CONNECT.pmOrg,
      program_id: CONNECT.programId,
      target_organization_slug: CONNECT.holdingOrg,
      name: createName(stamp),
      short_description: CONNECT.shortDescription,
      description: CONNECT.description,
      start_date: start,
      end_date: CONNECT.endDate,
      total_budget: budget,
      is_test: true,
      learn_app: { ...app(learnAppId), description: CONNECT.learnDescription, passing_score: CONNECT.passingScore },
      deliver_app: app(deliverAppId),
    });
    if (opp.organization_slug !== CONNECT.holdingOrg) throw new Error(`opportunity ${opp.id} is held by ${opp.organization_slug}, not ${CONNECT.holdingOrg}`);
    this.log(`  created opportunity ${opp.int_id} ${opp.id}`);
    const du = new Map<string, number>((opp.deliver_app?.deliver_units ?? []).map((d: any) => [d.slug, d.id]));
    await this.c.call('connect_create_payment_units', {
      organization_slug: CONNECT.pmOrg,
      opportunity_id: opp.id,
      total_budget: budget,
      payment_units: CONNECT.paymentUnits.map(({ deliverUnitSlug, ...pu }) => {
        const id = du.get(deliverUnitSlug);
        if (!id) throw new Error(`the Deliver copy has no deliver unit "${deliverUnitSlug}" (has: ${[...du.keys()].join(', ')})`);
        return { ...pu, required_deliver_units: [id] };
      }),
    });
    await this.c.call('connect_activate_opportunity', { organization_slug: CONNECT.pmOrg, opportunity_id: opp.id });
    await this.c.call('connect_update_opportunity', { organization_slug: CONNECT.pmOrg, opportunity_id: opp.id, name: CONNECT.oppName });
    const score = await this.c.call('connect_get_learn_passing_score', { organization_slug: CONNECT.pmOrg, program_id: CONNECT.programId, opportunity_id: opp.id });
    if (score.passing_score !== CONNECT.passingScore) {
      await this.c.call('connect_set_learn_passing_score', { organization_slug: CONNECT.pmOrg, program_id: CONNECT.programId, opportunity_id: opp.id, passing_score: CONNECT.passingScore });
    }
    await this.c.call('connect_send_flw_invite', { organization_slug: CONNECT.pmOrg, opportunity_id: opp.id, phone_numbers: PERSONAS.map((p) => p.phone) });
    this.log(`  activated, renamed "${CONNECT.oppName}", invited ${PERSONAS.map((p) => p.workerName).join(', ')}`);
    return { id: opp.id, int_id: opp.int_id };
  }

  /** Record the persona's payment through the holding org (the worker confirms it live). */
  async pay(oppId: string, username: string, amount: number, method: string, operator: string, date: string): Promise<void> {
    const r = await this.c.call('connect_import_payments', {
      organization_slug: CONNECT.holdingOrg,
      opportunity_id: oppId,
      payments: [{ username, amount, payment_date: date, payment_method: method, payment_operator: operator }],
    });
    if (r.status !== 'done') throw new Error(`Connect did not record the payment: ${JSON.stringify(r)}`);
  }

  async readOpportunity(id: string): Promise<any> {
    return this.c.call('connect_get_opportunity', { organization_slug: CONNECT.pmOrg, opportunity_id: id });
  }
}
