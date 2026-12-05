/**
 * The Connect + HQ half of the reset, all through ace-connect atoms:
 * retire earlier demo opportunities and their app copies, copy + release both
 * apps, then create, fund, activate and invite a fresh opportunity.
 *
 * Why fresh every time (README § Why a fresh opportunity and fresh app copies):
 * Learn completion is one-way per (worker, opportunity); a Deliver release's
 * DeliverUnits bind to the first opportunity's payment units in a holding org
 * (ace#573); and Connect refuses to activate an opportunity that shares a
 * Learn or Deliver app with another ACTIVE one ("Cannot reactivate opportunity
 * with reused applications", `Opportunity.shares_app_with_active_opportunity`)
 * — the live opportunity 2383 stays active on the original apps.
 */
import type { AceConnectClient } from './clients.js';
import { CONNECT, HQ, PERSONAS } from './config.js';
import { createName, isDemoOpportunity, opportunityBudget, oppStartDate, programBudgetNeeded, type OppRow } from './plan.js';
import type { Log } from './workers.js';

export interface DemoOpportunity {
  id: string;
  int_id?: number;
  learnAppId: string;
  deliverAppId: string;
  budget: number;
}

export class ConnectSetup {
  constructor(private c: AceConnectClient, private log: Log, private dryRun: boolean) {}

  async preflight(): Promise<void> {
    const r = await this.c.call('commcare_preflight_connect_ready_space', { server: HQ.server, domain: HQ.domain });
    if (!r.ready) throw new Error(`HQ space ${HQ.domain} is not Connect-ready: ${r.blocker}`);
  }

  /** Program 380's opportunities, hydrated (active is real only when hydrated). */
  async programOpportunities(): Promise<OppRow[]> {
    const r = await this.c.call('connect_list_opportunities', { organization_slug: CONNECT.pmOrg, name: CONNECT.oppDisplayName, hydrate: true });
    if (r.listing?.complete !== true) throw new Error('the PM org opportunity listing came back incomplete; refusing to guess which are demo opportunities');
    return (r.opportunities as any[]).map((o) => ({ id: o.id, name: o.name, active: o.active, program_name: o.program_name }));
  }

  /** Deactivate every earlier demo opportunity (never the live one). */
  async retireOpportunities(): Promise<OppRow[]> {
    const demo = (await this.programOpportunities()).filter(isDemoOpportunity);
    for (const o of demo.filter((x) => x.active)) {
      this.log(`  deactivate earlier demo opportunity ${o.id} "${o.name}"`);
      if (!this.dryRun) await this.c.call('connect_update_opportunity', { organization_slug: CONNECT.pmOrg, opportunity_id: o.id, active: false });
    }
    return demo;
  }

  /** Soft-delete earlier copies (names are reused, and copy recovery matches on name). */
  async retireAppCopies(): Promise<string[]> {
    const r = await this.c.call('commcare_list_apps', { server: HQ.server, domain: HQ.domain });
    const copies = (r.apps as Array<{ id: string; name: string }>).filter(
      (a) => (a.name === HQ.learnCopyName || a.name === HQ.deliverCopyName) && a.id !== HQ.learnAppId && a.id !== HQ.deliverAppId,
    );
    for (const a of copies) {
      this.log(`  delete earlier app copy ${a.id} "${a.name}"`);
      if (!this.dryRun) {
        await this.c.call('commcare_delete_app', { server: HQ.server, domain: HQ.domain, app_id: a.id, allow_foreign_domain: HQ.domain });
      }
    }
    return copies.map((a) => a.id);
  }

  private async copyAndRelease(sourceId: string, name: string, stamp: string): Promise<string> {
    const copy = await this.c.call('commcare_linked_app_copy', {
      server: HQ.server, upstream_domain: HQ.domain, upstream_app_id: sourceId, downstream_domain: HQ.domain, name, linked: false,
    });
    const build = await this.c.call('commcare_make_build', { server: HQ.server, domain: HQ.domain, app_id: copy.id, comment: `Edesia demo reset ${stamp}` });
    await this.c.call('commcare_release_build', { server: HQ.server, domain: HQ.domain, app_id: copy.id, build_id: build.build_id });
    this.log(`  ${name}: ${copy.id} (build ${build.version}, released)`);
    return copy.id;
  }

  async createOpportunity(stamp: string, now: Date): Promise<DemoOpportunity> {
    const budget = opportunityBudget();
    // Connect's own Σ for THIS program (the PM home's "Allocated Budget"). The
    // org-wide per-opportunity sum cannot place a setup-incomplete opportunity,
    // so one abandoned opportunity in ANY program of the org made it unknown
    // and blocked the reset; the program card counts exactly this program's.
    const program = await this.c.call('connect_get_program', { organization_slug: CONNECT.pmOrg, program_id: CONNECT.programId, include_allocated_budget: true });
    const sigma = await this.programSigma(program.allocated_budget);
    const need = programBudgetNeeded({ programBudget: program.budget, sigmaOtherOpps: sigma, newOppBudget: budget });
    const start = oppStartDate(program.start_date, now);
    this.log(`  opportunity budget NGN ${budget.toLocaleString()} (${CONNECT.seats} seats), start ${start}${need ? `; program budget → NGN ${need.toLocaleString()}` : ''}`);
    if (this.dryRun) return { id: '(dry-run)', learnAppId: '(dry-run)', deliverAppId: '(dry-run)', budget };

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
    if (opp.organization_slug !== CONNECT.holdingOrg) {
      throw new Error(`opportunity ${opp.id} is held by ${opp.organization_slug}, not ${CONNECT.holdingOrg}`);
    }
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
    return { id: opp.id, int_id: opp.int_id, learnAppId, deliverAppId, budget };
  }

  /**
   * Σ(total_budget) of program 380's opportunities: Connect's allocated
   * budget when the program card states it; otherwise the org-wide
   * per-opportunity sum, which must then be fully known.
   */
  private async programSigma(allocated: number | undefined): Promise<number> {
    if (typeof allocated === 'number') return allocated;
    const sum = await this.c.call('connect_list_opportunities', { organization_slug: CONNECT.pmOrg, summarize_by_program: CONNECT.programName });
    const s = sum.summary;
    if (!s?.sigma_known) throw new Error(`cannot sum program ${CONNECT.programIntId}'s opportunity budgets: Connect's program card states no allocated budget, and ${JSON.stringify(s?.sigma_unknown_reasons)}`);
    return s.sigma_total_budget;
  }

  /** Record the persona's payment through the holding org (the worker then confirms it live). */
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

  async deliverProgress(id: string): Promise<any> {
    return this.c.call('connect_get_deliver_progress', { domain: CONNECT.holdingOrg, opportunity_id: id });
  }
}
