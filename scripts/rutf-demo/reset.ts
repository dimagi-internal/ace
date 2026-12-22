#!/usr/bin/env npx tsx
/**
 * Reset the RUTF phone walkthrough to its starting state and verify it.
 *
 *   npx tsx scripts/rutf-demo/reset.ts                                   # everything (about 25 minutes)
 *   npx tsx scripts/rutf-demo/reset.ts --steps create                    # prints the opportunity to continue on
 *   npx tsx scripts/rutf-demo/reset.ts --steps workers,messaging,verify --opportunity <uuid>
 *   npx tsx scripts/rutf-demo/reset.ts --steps workers --opportunity <uuid> --phase families   # learn|stock|families|payment
 *   npx tsx scripts/rutf-demo/reset.ts --steps messaging --opportunity <uuid> --reseed   # send the seeds again even if the phone shows them
 *
 * Restores (README.md): a fresh demo opportunity in "Community RUTF Treatment –
 * Nigeria (Demo)", held by the made-up Bauchi Community Nutrition, on fresh
 * copies of the RUTF apps; Hadiza (ACE Test 9) certified, claimed, stocked, two
 * children enrolled with weekly visits, an NGN payment waiting for her to
 * confirm; a new recruit (ACE Test) invited only; the messages (job offer,
 * payment, low stock, visit verified). Exit 0 only when the checklist is green.
 */
import { isMain } from '../../lib/is-main.js';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { AceConnectClient, LabsClient } from '../edesia-demo/clients.js';
import { MediaUploader } from '../edesia-demo/media.js';
import { runStamp } from '../edesia-demo/plan.js';
import { CONNECT, HADIZA, LABS, LIVE_VISIT, PERSONAS, RECRUIT, WEEKLY_SACHETS, type Persona } from './config.js';
import { RutfMessaging, CHANNEL_NAME, LIVE_QUESTION, SEEDS } from './messaging.js';
import { RutfConnectSetup, isoDaysAgo } from './setup.js';
import { RutfWorkerDriver } from './workers.js';

const STEPS = ['create', 'workers', 'messaging', 'verify'] as const;
type Step = (typeof STEPS)[number];
const PHASES = ['learn', 'stock', 'families', 'payment'] as const;

const log = (m: string) => process.stdout.write(`${m}\n`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

/** Children's case menus a reset empties (the worker's HQ user keeps cases across opportunities). */

async function main() {
  const steps = (arg('steps')?.split(',') ?? [...STEPS]) as Step[];
  const phases = new Set(arg('phase')?.split(',') ?? PHASES);
  const only = arg('workers')?.split(',').map(Number);
  let oppId = arg('opportunity');
  if (!steps.includes('create') && !oppId) throw new Error('--steps without create needs --opportunity <uuid>');
  const now = new Date();
  const stamp = runStamp(now);
  const personas = PERSONAS.filter((p) => !only || only.includes(p.workerId));
  // Accepting work for the made-up partner org needs it on the controlled list (connect-orgs.ts).
  process.env.ACE_CONNECT_CONTROLLED_ORGS = [process.env.ACE_CONNECT_CONTROLLED_ORGS, CONNECT.pmOrg, CONNECT.holdingOrg].filter(Boolean).join(',');

  const labs = new LabsClient(undefined, LABS.use, LABS.reservation);
  const connect = new AceConnectClient();
  const media = new MediaUploader(() => labs.worker.checkoutHandle);
  const setup = new RutfConnectSetup(connect, log);
  const driver = new RutfWorkerDriver(labs, connect, media, log, now);
  const messaging = new RutfMessaging(labs, log);
  log(`RUTF demo reset ${stamp} — ${steps.join(', ')}`);
  // A run killed mid-step (a shell timeout, ^C) would otherwise leave its worker checked out, and labs
  // offers a take-over only after an hour idle (seen 2026-12-20). Keep the handle on disk, release a
  // dead run's on start, and release this run's on SIGTERM/SIGINT.
  await releaseLeftover(labs);
  driver.onCheckout = (h) => { if (h) writeFileSync(HANDLE_FILE, JSON.stringify({ checkout: h, pid: process.pid, at: new Date().toISOString() })); };
  for (const sig of ['SIGTERM', 'SIGINT'] as const) {
    process.once(sig, () => {
      log(`\n${sig}: releasing the connect-web checkout`);
      labs.call('connect_web_release', {}).catch(() => {}).finally(() => { rmSync(HANDLE_FILE, { force: true }); process.exit(130); });
    });
  }
  try {
    if (steps.includes('create')) {
      log('\n1. Connect');
      await setup.preflight();
      await setup.retireOpportunities();
      await setup.retireAppCopies();
      oppId = (await setup.createOpportunity(stamp, now)).id;
      log(`  continue in parts with: --opportunity ${oppId}`);
    }
    if (steps.includes('workers')) {
      log('\n2. Workers');
      media.restore();
      for (const p of personas) await restoreWorker(driver, p, oppId!, phases);
      if (phases.has('payment')) await recordPayment(setup, messaging, driver, oppId!, now);
    }
    if (steps.includes('create')) {
      await driver.checkout(HADIZA);
      const intId = Number((await driver.listed(oppId!))?.id);
      const set = await labs.call('connect_web_surface_set', { surface: LABS.surface, opportunity_id: intId });
      log(`  connect-web surface: ${set.surface} (opportunity ${intId})`);
    }
    if (steps.includes('messaging')) {
      log('\n3. Messaging');
      await driver.checkout(personas[0]);
      const intId = Number((await driver.listed(oppId!))?.id);
      await messaging.seed(driver, personas, intId, { force: process.argv.includes('--reseed') });
    }
    if (steps.includes('verify')) {
      log('\n4. Verify');
      process.exitCode = (await verify(labs, driver, oppId!)) ? 0 : 1;
    }
  } finally {
    await labs.call('connect_web_release', {}).catch(() => {});
    rmSync(HANDLE_FILE, { force: true });
    await connect.close();
  }
}

const HANDLE_FILE = path.join(os.homedir(), '.ace', 'rutf-demo-checkout.json');

async function releaseLeftover(labs: LabsClient): Promise<void> {
  if (!existsSync(HANDLE_FILE)) return;
  const { checkout, pid } = JSON.parse(readFileSync(HANDLE_FILE, 'utf8')) as { checkout: string; pid: number };
  const res = await labs.raw('connect_web_release', { checkout }).catch((e) => ({ error: String(e) }));
  log(`released the checkout a killed run (pid ${pid}) left: ${JSON.stringify(res).slice(0, 160)}`);
  rmSync(HANDLE_FILE, { force: true });
}

async function restoreWorker(driver: RutfWorkerDriver, p: Persona, oppId: string, phases: Set<string>): Promise<void> {
  log(`  ${p.workerName} — ${p.label}`);
  await driver.checkout(p);
  await driver.awaitInvite(oppId);
  if (p.stage === 'invited') { log('    invited only (the demo opens on the job offer)'); return; }
  if (phases.has('learn')) {
    await driver.completeLearn(oppId, p.learnedDaysAgo ?? 0);
    await driver.claim(oppId);
  }
  if (phases.has('stock') || phases.has('families')) {
    // The family form refuses a household already on the phone, so clear the earlier resets' first.
    const closed = await driver.closeStaleCases(oppId);
    if (closed) log(`    closed ${closed} case(s) left from earlier resets`);
  }
  // The families replay dispenses RUTF, and under 14 sachets the app hides its menus: restock first, always.
  if (phases.has('stock') || phases.has('families')) {
    await driver.setStock(oppId, 0);
    for (const s of p.stock ?? []) await driver.receiveStock(oppId, s.sachets, s.daysAgo);
  }
  if (phases.has('families')) {
    // Events in date order across families, so the stock and "visits due" read as they would have.
    type Ev = { daysAgo: number; run: () => Promise<void> };
    const evs: Ev[] = [];
    for (const f of p.families) {
      evs.push({ daysAgo: f.registeredDaysAgo + 0.02, run: () => driver.registerFamily(oppId, f) });
      evs.push({ daysAgo: f.child.enrol.daysAgo + 0.01, run: () => driver.screen(oppId, f) });
      f.child.followUps.forEach((v, i) => evs.push({ daysAgo: v.daysAgo, run: () => driver.followUp(oppId, f, v, i + 2) }));
    }
    for (const e of evs.sort((a, b) => b.daysAgo - a.daysAgo)) await e.run();
    const dispensed = p.families.reduce((n, f) => n + WEEKLY_SACHETS * (1 + f.child.followUps.length), 0);
    const received = (p.stock ?? []).reduce((n, s) => n + s.sachets, 0);
    log(`    stock now ${received - dispensed} sachets (received ${received}, given ${dispensed}); the live visit leaves ${received - dispensed - WEEKLY_SACHETS}`);
  }
}

async function recordPayment(setup: RutfConnectSetup, messaging: RutfMessaging, driver: RutfWorkerDriver, oppId: string, now: Date): Promise<void> {
  const p = HADIZA;
  if (!p.payment) return;
  await driver.checkout(p);
  const opp = await driver.opportunity(oppId);
  if ((opp.payments ?? []).length) { log(`  ${p.workerName} already has a payment on this opportunity`); return; }
  const intId = Number((await driver.listed(oppId))?.id);
  const username = await messaging.username(p, intId);
  await setup.pay(oppId, username, p.payment.amount, p.payment.method, p.payment.operator, isoDaysAgo(0, now));
  log(`  paid ${p.workerName} NGN ${p.payment.amount.toLocaleString()} (${p.payment.operator}); left unconfirmed for the demo`);
}

async function verify(labs: LabsClient, driver: RutfWorkerDriver, oppId: string): Promise<boolean> {
  const rows: Array<[boolean, string]> = [];
  await driver.checkout(HADIZA);
  const o = await driver.opportunity(oppId);
  const d = o.delivery ?? {};
  const pays = (o.payments ?? []) as Array<{ amount: string; state: string }>;
  rows.push([!!o.learn?.passed && !!o.claimed, `Hadiza = ${HADIZA.workerName}: certified (score ${o.learn?.latest_score}), claimed ${!!o.claimed}`]);
  // Every story visit pays once (Connect's visit count is not a count of these): check the earnings.
  const unit = (slug: string) => CONNECT.paymentUnits.find((u) => u.deliverUnitSlug === slug)!.amount;
  const earned = HADIZA.families.reduce((n, f) => n + unit('family_registration') + unit('visit_sam_enrollment') + f.child.followUps.length * unit('visit_default'), 0);
  rows.push([Number(d.accrued ?? 0) === earned, `  NGN ${Number(d.accrued ?? 0).toLocaleString()} accrued (want ${earned.toLocaleString()}), ${d.visits ?? 0} deliveries`]);
  rows.push([pays.some((x) => Number(x.amount) === HADIZA.payment!.amount && x.state === 'unconfirmed'), `  payments: ${pays.map((x) => `NGN ${Number(x.amount).toLocaleString()} ${x.state}`).join('; ') || 'none'}`]);
  const due = await driver.caseList(oppId, 'Visits Due');
  const zainab = HADIZA.families[0].child.name.split(' ')[0];
  rows.push([!!due?.rows.some((r) => JSON.stringify(r.values).includes(zainab)), `  Visits Due lists ${due?.rows.length ?? 0} child(ren)${due ? '' : ' (menu hidden: stock below 14?)'}, Zainab among them`]);
  const ch = ((await labs.call('connect_web_messages_channels', {})).channels as any[]).find((c) => c.name === CHANNEL_NAME);
  const msgs = ch ? ((await labs.call('connect_web_messages_read', { channel: ch.channel_id })).messages ?? []) as any[] : [];
  rows.push([msgs.length >= SEEDS.filter((s) => s.workerKey === 'hadiza').length, `  "${CHANNEL_NAME}": ${msgs.length} message(s), ${msgs.filter((m) => m.format === 'card-html' || m.card).length} card(s)`]);
  await driver.checkout(RECRUIT);
  const r = await driver.listed(oppId);
  rows.push([!!r && !r.claimed, `New recruit = ${RECRUIT.workerName}: ${r ? `invited, stage ${r.stage}, ${r.progress}` : 'not invited'}`]);
  const ok = rows.every(([x]) => x);
  log(rows.map(([x, t]) => `${x ? '[x]' : '[ ]'} ${t}`).join('\n'));
  log(`    Partner view: ${CONNECT.baseUrl}/a/${CONNECT.holdingOrg}/opportunity/${oppId}/`);
  log(`    connect-web:  ${LABS.connectWebUrl}`);
  log(`\nLive: check out ${HADIZA.workerName}, Visits Due → ${zainab} → Visit Form: MUAC ${LIVE_VISIT.muac}, ${LIVE_VISIT.kg} kg, ${LIVE_VISIT.empties} empties, ${WEEKLY_SACHETS} given. Then ask in "${CHANNEL_NAME}": "${LIVE_QUESTION}"`);
  log(ok ? 'RESULT: GREEN' : 'RESULT: NOT GREEN');
  return ok;
}

if (isMain(import.meta.url)) {
  main().catch((e) => { process.stderr.write(`\nRESET FAILED: ${(e as Error).stack ?? e}\n`); process.exit(1); });
}
void sleep;
