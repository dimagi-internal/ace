#!/usr/bin/env npx tsx
/**
 * Reset the Edesia Kangaroo Care demo to its starting state, whatever state it
 * is in now, and verify it.
 *
 *   npx tsx scripts/edesia-demo/reset.ts [--dry-run] [--workers 5,6,7,8] [--skip-messaging]
 *   npx tsx scripts/edesia-demo/reset.ts --steps workers,messaging,verify --opportunity <uuid>   # finish a reset in parts
 *
 * Restores (README § What a reset does): a fresh demo opportunity in program 380
 * on fresh copies of the streamlined Learn/Deliver apps (earlier demo
 * opportunities deactivated, the live opportunity 2383 untouched); Maryam
 * (ACE Test 5) certified, claimed, three families and three visits to Aminu;
 * the new recruit (ACE Test 6) invited only; the team (ACE Test 7, 8)
 * certified with a few visits; program 380's messaging playbooks and the
 * pre-seeded conversations. Then reads everything back and prints a checklist.
 * Exit 0 only when the checklist is green.
 */
import { isMain } from '../../lib/is-main.js';
import { AceConnectClient, LabsClient } from './clients.js';
import { CONNECT, LABS, MARYAM, PERSONAS, type Persona } from './config.js';
import { ConnectSetup } from './connect-setup.js';
import { MediaUploader } from './media.js';
import { LIVE_QUESTION, Messaging, SEEDS, CHANNEL_NAME, demoPlaybooks, type Seed } from './messaging.js';
import { checklistOk, formatChecklist, runStamp, seedsAlreadyShown, type Checklist } from './plan.js';
import { WorkerDriver } from './workers.js';

export const STEPS = ['create', 'workers', 'messaging', 'verify'] as const;
export type Step = (typeof STEPS)[number];

interface Args { dryRun: boolean; workers: number[]; skipMessaging: boolean; steps: Step[]; opportunity?: string }

export function parseArgs(argv: string[]): Args {
  const out: Args = { dryRun: false, workers: PERSONAS.map((p) => p.workerId), skipMessaging: false, steps: [...STEPS] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--dry-run') out.dryRun = true;
    else if (a === '--skip-messaging') out.skipMessaging = true;
    else if (a === '--workers') {
      out.workers = (argv[++i] ?? '').split(',').map((s) => Number(s.trim())).filter((n) => Number.isInteger(n));
      const known = new Set(PERSONAS.map((p) => p.workerId));
      const bad = out.workers.filter((w) => !known.has(w));
      if (bad.length || out.workers.length === 0) throw new Error(`--workers takes pool ids from ${[...known].join(',')}; got "${argv[i]}"`);
    } else if (a === '--steps') {
      const steps = (argv[++i] ?? '').split(',').map((x) => x.trim()) as Step[];
      const bad = steps.filter((x) => !STEPS.includes(x));
      if (bad.length || steps.length === 0) throw new Error(`--steps takes ${STEPS.join(',')}; got "${argv[i]}"`);
      out.steps = steps;
    } else if (a === '--opportunity') out.opportunity = argv[++i];
    else throw new Error(`unknown argument ${a}`);
  }
  if (out.skipMessaging) out.steps = out.steps.filter((x) => x !== 'messaging');
  if (!out.steps.includes('create') && !out.opportunity) throw new Error('--steps without create needs --opportunity <uuid> (the demo opportunity a create made)');
  if (out.steps.includes('create') && out.opportunity) throw new Error('--opportunity names an existing demo opportunity; leave create out of --steps');
  return out;
}

/**
 * Connect's integer id for the opportunity (labs' worker sync and messaging
 * key on it). The PM-side reads carry only the uuid; a worker who holds the
 * invite sees both.
 */
async function connectIntId(driver: WorkerDriver, personas: Persona[], uuid: string): Promise<number> {
  const until = Date.now() + 240_000;
  for (;;) {
    for (const p of personas) {
      await driver.checkout(p);
      const row = await driver.listed(uuid);
      if (row?.id) return Number(row.id);
    }
    if (Date.now() > until) throw new Error(`no demo worker lists opportunity ${uuid} — were the invites sent?`);
    await sleep(15_000);
  }
}

const log = (m: string) => process.stdout.write(`${m}\n`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const now = new Date();
  const stamp = runStamp(now);
  const personas = PERSONAS.filter((p) => args.workers.includes(p.workerId));
  log(`Edesia demo reset ${stamp}${args.dryRun ? ' (DRY RUN: reads only, nothing written)' : ''} — workers ${personas.map((p) => p.workerName).join(', ')}`);

  const labs = new LabsClient();
  const connect = new AceConnectClient();
  const media = new MediaUploader(() => labs.worker.checkoutHandle);
  const setup = new ConnectSetup(connect, log, args.dryRun);
  const driver = new WorkerDriver(labs, connect, media, log, now, stamp);
  const messaging = new Messaging(labs, log, args.dryRun);

  try {
    let oppId = args.opportunity;
    if (args.steps.includes('create')) {
      log('\n1. Preflight');
      await setup.preflight();
      const pool = await labs.call('connect_web_workers', {});
      for (const p of personas) {
        const w = (pool.workers as any[]).find((x) => x.worker_id === p.workerId);
        if (!w) throw new Error(`${p.workerName} is not in connect-web's pool`);
        if (w.state === 'in_use' && !w.can_take_over) throw new Error(`${p.workerName} is held by ${w.held_by} and busy; ask them to release it`);
        log(`  ${p.workerName} (${p.label}): ${w.state}${w.held_by ? ` by ${w.held_by}` : ''}`);
      }

      log('\n2. Retire earlier demo state');
      const old = await setup.retireOpportunities();
      log(`  ${old.length} earlier demo opportunit${old.length === 1 ? 'y' : 'ies'} found`);
      await setup.retireAppCopies();

      log('\n3. Fresh opportunity');
      const opp = await setup.createOpportunity(stamp, now);
      if (args.dryRun) {
        log('\nDry run complete: the plan above is what a real run would do.');
        return;
      }
      oppId = opp.id;
      log(`  continue in parts with: --opportunity ${opp.id}`);
    }
    const oppIntId = await connectIntId(driver, personas, oppId!);
    if (args.steps.includes('create')) {
      // A fresh opportunity has no surface of its own: give it the demo's (Aiki).
      const set = await labs.call('connect_web_surface_set', { surface: LABS.surface, opportunity_id: oppIntId });
      if (set.surface !== LABS.surface) throw new Error(`opportunity ${oppIntId} draws ${set.surface}, not ${LABS.surface}`);
      log(`  connect-web surface: ${set.surface} (opportunity ${oppIntId})`);
    }

    if (args.steps.includes('workers')) {
      log('\n4. Workers');
      media.restore();
      for (const p of personas) await restoreWorker(driver, p, oppId!);
      await recordPayments(setup, messaging, driver, personas, oppId!, now);
    }

    if (args.steps.includes('messaging')) {
      log('\n5. Messaging');
      await seedMessaging(labs, messaging, driver, personas, oppIntId);
    }

    if (!args.steps.includes('verify')) return;
    log('\n6. Verify');
    const checklist = await verify({ labs, setup, driver, personas, oppId: oppId!, skipMessaging: args.skipMessaging });
    log(`\n${formatChecklist(checklist)}`);
    log(`\nLive demo: check out ${MARYAM.workerName} at ${LABS.connectWebUrl}, open Home Visits → Aminu (visit 4, 2,285 g), then ask in "${CHANNEL_NAME}": "${LIVE_QUESTION}"`);
    process.exitCode = checklistOk(checklist) ? 0 : 1;
  } finally {
    await labs.call('connect_web_release', {}).catch(() => {});
    await connect.close();
  }
}

async function restoreWorker(driver: WorkerDriver, p: Persona, oppId: string): Promise<void> {
  log(`  ${p.workerName} — ${p.label}`);
  await driver.checkout(p);
  await driver.awaitInvite(oppId);
  if (p.stage === 'invited') {
    log('    invited only (the demo opens on the job offer)');
    return;
  }
  await driver.completeLearn(oppId, p.learnedDaysAgo ?? 0);
  await driver.claim(oppId);
  const closed = await driver.closeStaleCases(oppId);
  if (closed) log(`    closed ${closed} case(s) left from earlier resets`);
  for (const f of p.families) {
    await driver.registerFamily(oppId, f);
    for (let i = 0; i < f.baby.visits.length; i++) await driver.homeVisit(oppId, f, f.baby.visits[i], i + 1);
  }
}

async function recordPayments(setup: ConnectSetup, messaging: Messaging, driver: WorkerDriver, personas: Persona[], oppId: string, now: Date): Promise<void> {
  const paid = personas.filter((p) => p.payment);
  if (!paid.length) return;
  // The usernames come from labs' dry runs of the demo playbooks; write them first on a program that has none.
  const names = await messaging.usernames().catch(async () => {
    await messaging.enable();
    await messaging.setPlaybooks();
    return messaging.usernames();
  });
  for (const p of paid) {
    await driver.checkout(p);
    const opp = await driver.opportunity(oppId);
    if ((opp.payments ?? []).length) {
      log(`  ${p.workerName} already has ${opp.payments.length} payment(s) on this opportunity`);
      continue;
    }
    const username = names.get(p.workerName);
    if (!username) throw new Error(`no PersonalID username for ${p.workerName} in labs (needed to record the payment)`);
    await setup.pay(oppId, username, p.payment!.amount, p.payment!.method, p.payment!.operator, now.toISOString().slice(0, 10));
    log(`  paid ${p.workerName} NGN ${p.payment!.amount.toLocaleString()} (${p.payment!.method}, ${p.payment!.operator}); left unconfirmed for the demo`);
  }
}

async function seedMessaging(labs: LabsClient, messaging: Messaging, driver: WorkerDriver, personas: Persona[], oppIntId: number): Promise<void> {
  await messaging.enable();
  await messaging.setPlaybooks();
  // labs' view of each worker's stage comes from its own sync of the opportunity.
  await labs.call('worker_sync', { opportunity_id: oppIntId });
  let names = new Map<string, string>();
  const until = Date.now() + 240_000;
  while (Date.now() < until) {
    names = await messaging.usernames();
    if (personas.every((p) => names.has(p.workerName))) break;
    await sleep(15_000);
  }
  const missing = personas.filter((p) => !names.has(p.workerName));
  if (missing.length) throw new Error(`labs has no messaging record yet for ${missing.map((p) => p.workerName).join(', ')}`);
  const closed = await messaging.closeOpenThreads(personas.map((p) => names.get(p.workerName)!));
  if (closed) log(`  closed ${closed} open conversation(s) from earlier`);

  const send = await seedsToSend(labs, driver, personas);
  for (const seed of SEEDS) {
    const p = personas.find((x) => x.key === seed.workerKey);
    if (!p || !send.has(seed)) continue;
    const username = names.get(p.workerName)!;
    // labs' stage must have caught up with the worker (e.g. delivering) before it lets a playbook start.
    let threadId: number | null = null;
    const deadline = Date.now() + 60_000;
    for (;;) {
      try { threadId = await messaging.start(seed.playbook, username); break; } catch (e) {
        if (Date.now() > deadline) throw e;
        await labs.call('worker_sync', { opportunity_id: oppIntId });
        await sleep(20_000);
      }
    }
    log(`  ${seed.playbook} → ${p.workerName} (thread ${threadId})`);
    if (threadId && seed.reply) {
      await driver.checkout(p);
      const channel = await awaitChannel(labs);
      const before = ((await messaging.thread(threadId)).messages ?? []).length;
      await labs.call('connect_web_messages_send', { channel, text: seed.reply });
      const answer = await messaging.awaitAgentReply(threadId, before + 1);
      const shown = await awaitShown(labs, channel, String(answer.text ?? '').slice(0, 40));
      log(`    ${p.workerName} replied; connect-helper answered${shown.card ? ' with a card' : ' (no card)'}`);
    }
    if (threadId) await labs.call('messaging_thread_close', { thread_id: threadId, reason: 'Edesia demo reset: seeded' });
  }
}

/**
 * The seeds each phone does not already show as one coherent run
 * (`seedsAlreadyShown`): a reset re-sends nothing a worker already has, so a
 * channel reads as one history rather than a copy per reset.
 */
async function seedsToSend(labs: LabsClient, driver: WorkerDriver, personas: Persona[]): Promise<Set<Seed>> {
  const openings = new Map(demoPlaybooks().map((b) => [b.key, String(b.playbook.opening ?? '')]));
  const out = new Set<Seed>();
  for (const p of personas) {
    const mine = SEEDS.filter((s) => s.workerKey === p.key);
    if (!mine.length) continue;
    await driver.checkout(p);
    const r = await labs.call('connect_web_messages_channels', {});
    const ch = (r.channels as any[]).find((c) => c.name === CHANNEL_NAME);
    const msgs = ch && ch.consent !== false ? ((await labs.call('connect_web_messages_read', { channel: ch.channel_id })).messages ?? []) : [];
    const shown = seedsAlreadyShown(mine.map((s) => ({ playbook: s.playbook, opening: openings.get(s.playbook) ?? '', reply: !!s.reply })), msgs);
    mine.slice(shown).forEach((s) => out.add(s));
    log(`  ${p.workerName}: ${shown ? `already shows ${mine.slice(0, shown).map((s) => s.playbook).join(', ')}` : 'no earlier seeds'}${shown < mine.length ? `; sending ${mine.slice(shown).map((s) => s.playbook).join(', ')}` : '; nothing to send'}`);
  }
  return out;
}

async function awaitChannel(labs: LabsClient): Promise<string> {
  const until = Date.now() + 120_000;
  while (Date.now() < until) {
    const r = await labs.call('connect_web_messages_channels', {});
    const ch = (r.channels as any[]).find((c) => c.name === CHANNEL_NAME);
    if (ch) {
      if (ch.consent === false) await labs.call('connect_web_messages_consent', { channel: ch.channel_id, consent: true });
      return ch.channel_id;
    }
    await sleep(10_000);
  }
  throw new Error(`the "${CHANNEL_NAME}" channel never reached the worker`);
}

async function awaitShown(labs: LabsClient, channel: string, textStart: string): Promise<{ card: boolean }> {
  const until = Date.now() + 120_000;
  while (Date.now() < until) {
    const r = await labs.call('connect_web_messages_read', { channel });
    const m = (r.messages as any[]).filter((x) => x.direction === 'in').pop();
    if (m && String(m.text ?? '').startsWith(textStart)) return { card: m.format === 'card-html' || !!m.card };
    await sleep(10_000);
  }
  throw new Error('the agent answer never reached the worker\'s phone');
}

async function verify(ctx: { labs: LabsClient; setup: ConnectSetup; driver: WorkerDriver; personas: Persona[]; oppId: string; skipMessaging: boolean }): Promise<Checklist> {
  const { labs, setup, driver, personas, oppId } = ctx;
  const opp = await setup.readOpportunity(oppId);
  const checklist: Checklist = {
    opportunity: {
      id: oppId,
      int_id: undefined,
      name: opp.name,
      active: opp.active === true,
      connectUrl: `${CONNECT.baseUrl}/a/${CONNECT.pmOrg}/opportunity/${oppId}/`,
      holdingUrl: `${CONNECT.baseUrl}/a/${CONNECT.holdingOrg}/opportunity/${oppId}/`,
    },
    connectWebUrl: LABS.connectWebUrl,
    workers: [],
    zainab: { visits: 0, expectedVisits: MARYAM.families[0].baby.visits.length, ok: false },
    messages: [],
    notes: [],
  };
  for (const p of personas) {
    await driver.checkout(p);
    const listed = await driver.listed(oppId);
    if (listed?.id) checklist.opportunity.int_id = listed.id;
    let observed = 'not invited';
    let ok = false;
    if (listed) {
      const o = await driver.opportunity(oppId);
      if (p.stage === 'invited') {
        observed = `invited, ${o.learn?.modules_done ?? 0}/${o.learn?.modules_total ?? '?'} Learn modules, not claimed`;
        ok = !o.claimed && (o.learn?.modules_done ?? 0) === 0;
      } else {
        const expected = p.families.length + p.families.reduce((n, f) => n + f.baby.visits.length, 0);
        let d = o.delivery ?? {};
        const until = Date.now() + 240_000;
        while ((d.visits ?? 0) < expected && Date.now() < until) {
          await sleep(15_000);
          d = (await driver.opportunity(oppId)).delivery ?? {};
        }
        const approved = d.statuses?.approved ?? 0;
        const pays = (o.payments ?? []) as Array<{ amount: string; state: string }>;
        const payNote = p.payment ? `, payments: ${pays.map((x) => `NGN ${Number(x.amount).toLocaleString()} ${x.state}`).join('; ') || 'none'}` : '';
        observed = `certified (score ${o.learn?.latest_score}), claimed, ${d.visits ?? 0} deliveries (${approved} approved), NGN ${Number(d.accrued ?? 0).toLocaleString()} accrued${payNote}`;
        const payOk = !p.payment || pays.some((x) => Number(x.amount) === p.payment!.amount && x.state === 'unconfirmed');
        ok = !!o.learn?.passed && !!o.claimed && (d.visits ?? 0) >= expected && payOk;
      }
    }
    checklist.workers.push({ persona: p.label, worker: p.workerName, expected: p.stage, observed, ok });
    if (p.key === MARYAM.key) {
      const zainab = MARYAM.families[0];
      checklist.zainab.familyCaseId = (await driver.familyRow(oppId, zainab)) ?? undefined;
      const baby = await driver.babyRow(oppId, zainab);
      checklist.zainab.babyCaseId = baby?.caseId;
      checklist.zainab.visits = baby?.visits ?? 0;
      checklist.zainab.ok = !!checklist.zainab.familyCaseId && !!baby && baby.visits === checklist.zainab.expectedVisits;
    }
    if (!ctx.skipMessaging) {
      const expect = SEEDS.filter((s) => s.workerKey === p.key);
      const r = await labs.call('connect_web_messages_channels', {});
      const ch = (r.channels as any[]).find((c) => c.name === CHANNEL_NAME);
      if (!ch) {
        checklist.messages.push({ worker: p.workerName, channel: CHANNEL_NAME, count: 0, cards: 0, ok: expect.length === 0 });
        continue;
      }
      const read = await labs.call('connect_web_messages_read', { channel: ch.channel_id });
      const msgs = (read.messages ?? []) as any[];
      const cards = msgs.filter((m) => m.format === 'card-html' || m.card).length;
      const needCards = expect.some((s) => s.playbook === 'visit-verified') ? 1 : 0;
      checklist.messages.push({
        worker: p.workerName, channel: CHANNEL_NAME, count: msgs.length, cards,
        ok: msgs.length >= expect.length && cards >= needCards,
        note: expect.length ? `seeded: ${expect.map((s) => s.playbook).join(', ')}` : undefined,
      });
    }
  }
  if (!checklist.opportunity.active) checklist.notes.push('the opportunity is not active on Connect');
  return checklist;
}

if (isMain(import.meta.url)) {
  main().catch((e) => {
    process.stderr.write(`\nRESET FAILED: ${(e as Error).stack ?? e}\n`);
    process.exit(1);
  });
}
