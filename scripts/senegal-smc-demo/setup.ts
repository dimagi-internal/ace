/**
 * Senegal SMC coach demo: put labs Messaging on the demo program and seed the
 * earlier conversations the coach remembers. Re-runnable: it closes the personas'
 * open conversations first, and `--steps seeds` sends the seeds again.
 *
 *   npx tsx scripts/senegal-smc-demo/setup.ts --program <connect int id> [--steps settings,playbooks,seeds] [--only awa]
 *   npx tsx scripts/senegal-smc-demo/setup.ts --program 538 --steps prep     # before every demo
 *
 * `prep` makes the live demo work whatever happened since the last one. PersonalID deletes
 * messages (and their cards) 7 days after delivery, by design (connect-id messaging/tasks.py
 * MESSAGE_RETENTION_DAYS), and the coach reads only the last 3 conversation summaries
 * (labs messaging/canopy_bridge/brief.py), which every demo pushes along. So prep closes the
 * personas' open conversations (the demo starts a new one), re-sends only the conversation the
 * memory question needs (SEEDS `prep: true`), and waits until labs has summarised it. Exit 0 =
 * ready to demo; exit 1 names what is not.
 *
 * The program's Connect int id comes from labs_context (search the program name);
 * a fresh program is invisible to labs for up to an hour (connect-program-setup § 6a).
 * The Connect program and opportunity were created once by hand (content.ts CONNECT).
 */
import { LabsClient } from '../edesia-demo/clients.js';
import { CHANNEL_NAME, CONNECT, PERSONAS, RESERVATION, SEEDS, TIMEZONE, demoPlaybooks } from './content.js';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const log = (m: string) => console.log(m);

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main(): Promise<void> {
  const program = Number(arg('program'));
  if (!program) throw new Error('--program <connect int id> is required (labs_context search "SMC Campaign Coach")');
  const steps = new Set((arg('steps') ?? 'settings,playbooks,seeds').split(','));
  const only = arg('only');
  // --as <pool worker name>: replay --only's seeds on another worker (a rehearsal that keeps the persona clean).
  const as = arg('as');
  const labs = new LabsClient(undefined, arg('reservation') ?? RESERVATION);

  if (steps.has('settings')) {
    const cur = await labs.call('labs_config_get', { namespace: 'messaging.settings', scope_type: 'program', scope_key: String(program) });
    const want = { enabled: true, channel_name: CHANNEL_NAME, timezone: TIMEZONE };
    await labs.call('labs_config_set', { namespace: 'messaging.settings', scope_type: 'program', scope_key: String(program), patch: want, expected_version: cur.version ?? 0 });
    log(`messaging on for program ${program}, channel "${CHANNEL_NAME}"`);
  }

  if (steps.has('playbooks')) {
    for (const { key, playbook } of demoPlaybooks()) {
      const r = await labs.call('messaging_playbook_set', { program_id: program, key, playbook });
      log(`playbook ${key} v${r.playbook?.version}${r.warnings?.length ? ` warnings: ${JSON.stringify(r.warnings)}` : ''}`);
    }
  }

  if (steps.has('prep')) {
    await prep(labs, program);
    return;
  }

  if (!steps.has('seeds')) return;
  await labs.call('worker_sync', { opportunity_id: CONNECT.opportunityIntId });
  const names = await usernames(labs, program, as ? [as] : PERSONAS.filter((p) => !only || p.key === only).map((p) => p.workerName));
  const pool = (await labs.call('connect_web_workers', {})).workers as any[];

  for (const persona of PERSONAS) {
    if (only && persona.key !== only) continue;
    const p = as ? { ...persona, workerName: as } : persona;
    const username = names.get(p.workerName);
    if (!username) throw new Error(`labs has no record of ${p.workerName} in program ${program} yet`);
    const open = await labs.call('messaging_thread_list', { worker: username, state: 'open', limit: 200 });
    for (const t of (open.threads ?? []) as any[]) {
      if (t.program_id === program) await labs.call('messaging_thread_close', { thread_id: t.id, reason: 'SMC demo setup' });
    }
    await labs.worker.checkout(pool.find((w) => w.name === p.workerName), { takeOver: true });
    for (const seed of SEEDS.filter((s) => s.workerKey === persona.key)) {
      const threadId = await start(labs, program, seed.playbook, username);
      log(`${seed.playbook} → ${p.workerName} (thread ${threadId})`);
      const channel = await awaitChannel(labs);
      const before = ((await labs.call('messaging_thread_get', { thread_id: threadId })).messages ?? []).length;
      await labs.call('connect_web_messages_send', { channel, text: seed.reply });
      const answer = await awaitAgentReply(labs, threadId, before + 1);
      log(`  answered: ${String(answer.text ?? '').slice(0, 120).replace(/\n/g, ' ')}`);
      await sleep(5_000);
      await labs.call('messaging_thread_close', { thread_id: threadId, reason: 'SMC demo setup: seeded' });
    }
  }
  await labs.call('connect_web_release', {});
}

/** Close every open conversation the personas have on the program, so the next message starts a new one. */
async function closeOpen(labs: LabsClient, program: number, username: string, reason: string): Promise<number> {
  const open = await labs.call('messaging_thread_list', { worker: username, state: 'open', limit: 200 });
  let n = 0;
  for (const t of (open.threads ?? []) as any[]) {
    if (t.program_id !== program) continue;
    await labs.call('messaging_thread_close', { thread_id: t.id, reason });
    n += 1;
  }
  return n;
}

/** Wait until labs has summarised a closed conversation (its `summarize_closed_threads` runs every 10 minutes). */
async function awaitSummary(labs: LabsClient, threadId: number, timeoutMs = 20 * 60_000): Promise<string> {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    const t = await labs.call('messaging_thread_get', { thread_id: threadId });
    const s = ((t.summaries ?? []) as any[])[0];
    if (s?.text) return String(s.text);
    await sleep(30_000);
  }
  throw new Error(`labs has not summarised thread ${threadId} after ${timeoutMs / 60_000} minutes: the memory question would miss it`);
}

/** Before a demo: fresh conversations, the memory seed re-sent and summarised. */
async function prep(labs: LabsClient, program: number): Promise<void> {
  await labs.call('worker_sync', { opportunity_id: CONNECT.opportunityIntId });
  const names = await usernames(labs, program, PERSONAS.map((p) => p.workerName));
  const pool = (await labs.call('connect_web_workers', {})).workers as any[];
  const seeded: Array<{ thread: number; who: string }> = [];
  for (const persona of PERSONAS) {
    const username = names.get(persona.workerName);
    if (!username) throw new Error(`labs has no record of ${persona.workerName} in program ${program} yet`);
    const closed = await closeOpen(labs, program, username, 'demo prep: start the demo in a new conversation');
    log(`${persona.workerName}: closed ${closed} open conversation(s)`);
    const seeds = SEEDS.filter((s) => s.workerKey === persona.key && s.prep);
    if (!seeds.length) continue;
    await labs.worker.checkout(pool.find((w) => w.name === persona.workerName), { takeOver: true });
    for (const seed of seeds) {
      const threadId = await start(labs, program, seed.playbook, username);
      const channel = await awaitChannel(labs);
      const before = ((await labs.call('messaging_thread_get', { thread_id: threadId })).messages ?? []).length;
      await labs.call('connect_web_messages_send', { channel, text: seed.reply });
      const answer = await awaitAgentReply(labs, threadId, before + 1);
      log(`${persona.workerName}: re-sent ${seed.playbook} (thread ${threadId}); coach: ${String(answer.text ?? '').slice(0, 100).replace(/\n/g, ' ')}`);
      await sleep(5_000);
      await labs.call('messaging_thread_close', { thread_id: threadId, reason: 'demo prep: seeded' });
      seeded.push({ thread: threadId, who: persona.workerName });
    }
    await labs.call('connect_web_release', {});
  }
  for (const s of seeded) {
    log(`waiting for labs to summarise thread ${s.thread} (up to 20 minutes)...`);
    const text = await awaitSummary(labs, s.thread);
    log(`  summarised: ${text.slice(0, 140)}`);
  }
  log('READY: open the demo page; every NTD step starts a new conversation.');
}

async function usernames(labs: LabsClient, program: number, want: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const until = Date.now() + 300_000;
  while (Date.now() < until) {
    const r = await labs.call('messaging_playbook_dry_run', { program_id: program, key: 'coach-welcome' });
    for (const w of [...(r.eligible ?? []), ...(r.not_eligible ?? [])]) if (w.name && w.username) out.set(w.name, w.username);
    if (want.every((n) => out.has(n))) return out;
    await sleep(15_000);
  }
  return out;
}

async function start(labs: LabsClient, program: number, playbook: string, username: string): Promise<number> {
  const args = { program_id: program, playbook, workers: [username] };
  const preview = await labs.call('messaging_start', args);
  const one = [...(preview.eligible ?? preview.workers ?? [])].find((w: any) => w.username === username);
  if (!one || one.eligible === false) throw new Error(`${playbook} → ${username} not eligible: ${JSON.stringify(preview).slice(0, 600)}`);
  const sent = await labs.call('messaging_start', { ...args, confirm: preview.confirm });
  const id = sent.threads?.[0]?.thread_id ?? sent.threads?.[0]?.id ?? sent.started?.[0]?.thread_id ?? sent.thread_ids?.[0];
  if (!id) throw new Error(`no thread id from messaging_start: ${JSON.stringify(sent).slice(0, 400)}`);
  return id;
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

async function awaitAgentReply(labs: LabsClient, threadId: number, afterCount: number, timeoutMs = 360_000): Promise<any> {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    const t = await labs.call('messaging_thread_get', { thread_id: threadId });
    const msgs = (t.messages ?? t.transcript ?? []) as any[];
    const fresh = msgs.slice(afterCount).filter((m) => m.direction === 'out' && m.author_kind === 'agent');
    if (fresh.length) return fresh[fresh.length - 1];
    if (t.needs_attention) throw new Error(`thread ${threadId} went to a person: ${t.attention_reason}`);
    await sleep(10_000);
  }
  throw new Error(`no agent answer on thread ${threadId} within ${timeoutMs / 1000}s`);
}

main().catch((e) => { console.error(e); process.exit(1); });
