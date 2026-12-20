/**
 * labs Messaging for the RUTF demo program: the playbooks and the conversations
 * the reset seeds on the pool workers' phones. Same mechanics as the Kangaroo
 * Care demo (scripts/edesia-demo/messaging.ts): a card only comes from an
 * agent's reply, so each card seed is an opening the worker answers through
 * connect-web, then connect-helper's card.
 *
 * Beth asked for these messages (job offer, payment, low stock) for the Edesia
 * demo, 2026-12-19; `messaging_start` is confirmed for the demo's pool workers only.
 */
import type { LabsClient } from '../edesia-demo/clients.js';
import { seedsAlreadyShown } from '../edesia-demo/plan.js';
import { CONNECT, HADIZA, type Persona } from './config.js';
import type { RutfWorkerDriver } from './workers.js';

export const AGENT = 'connect-helper';
export const SKILL = 'general-help';
export const CHANNEL_NAME = 'Community RUTF Treatment';

const WORKER_TOOLS = [
  'worker_profile', 'worker_timeline', 'worker_learn', 'worker_visits', 'worker_payments', 'worker_tasks',
  'worker_facts', 'thread_record_outcome', 'thread_handoff', 'thread_close',
];

/** What the agent knows about the program (labs puts it in every Worker Brief). Facts, not instructions. */
export const PROGRAM_CONTEXT = `## Community RUTF Treatment – Nigeria (Bauchi), run by Bauchi Community Nutrition
Connect Workers find children aged 6–59 months with severe acute malnutrition (SAM: MUAC under 11.5 cm, or oedema) at home, enrol them, and visit every week. Each visit: danger-sign check, appetite test (1/3 of a sachet), MUAC and weight with a photo of each, the empty sachets collected and photographed, and the next week's RUTF handed over (2 sachets a day, 14 a week) and photographed in the home.
A child has recovered after two visits in a row with MUAC 12.5 cm or more, weight gained, no oedema and the appetite test passed.
Pay: family registration NGN 500; enrolment visit NGN 2,000; weekly visit NGN 1,500; recovery visit NGN 3,000; referral visit NGN 1,500.

### Danger signs (refer to a health facility now)
Unable to drink or breastfeed; vomits everything; convulsions; unusually sleepy or unconscious; chest indrawing; oedema of both feet; fails the appetite test; MUAC going down or weight going down two visits in a row.
Sachets not coming back empty (shared, sold or eaten by others) is the most common reason a child does not gain: the worker asks kindly who else eats them, explains RUTF is medicine for this child only, and tells the supervisor if it keeps happening.

### Stock
Workers record RUTF they receive in Stock Management. With fewer than 14 sachets the app hides visits and shows "Alert Low Stock" until the supervisor resupplies.

### How workers here read answers
Short checklist cards when a child may be unwell; a card with a small chart (MUAC and weight by visit against the 12.5 cm goal; earnings by kind of work; sachets received, given and left) when the answer is figures from their own caseload. Phones, bright light.

### Support
Supervisor: Aisha Bello (Bauchi Community Nutrition). Workers reach her through this chat by asking for a person.`;

export const DEMO_CASE_FACTS = `### Hadiza's caseload (demo)
- Zainab Abdullahi (girl, 14 months; mother Fatima): enrolled 4 weeks ago at MUAC 11.2 cm, 7.1 kg. Weekly visits: 11.4 cm / 7.3 kg; 11.6 cm / 7.6 kg; 11.9 cm / 7.9 kg. Empty sachets back: 14, 13, 14 of 14. Visit 5 due today. Recovery needs MUAC 12.5 cm on two visits in a row.
- Musa Garba (boy, 20 months; mother Hauwa): enrolled 2 weeks ago at MUAC 11.0 cm, 8.2 kg; last week 11.1 cm / 8.3 kg, 14 of 14 empties back. Visit 3 due today.
### Hadiza's earnings (demo)
- 2 family registrations (NGN 1,000), 2 enrolment visits (NGN 4,000), 4 weekly visits (NGN 6,000): NGN 11,000 earned.
- Paid: NGN 8,000 by mobile money (MTN MoMo), sent today; she confirms it in Connect once it arrives. Still to be paid: NGN 3,000.
### Hadiza's RUTF stock (demo)
- Received 110 sachets (60, then 50); given 84 (Zainab 56, Musa 28); 26 left. Today's two visits need 28, so she can do Zainab's (14) but not Musa's until she is resupplied. Resupply: ask Aisha.`;

export interface PlaybookSpec { key: string; playbook: Record<string, unknown> }

function agentOutbound(label: string, opening: string): Record<string, unknown> {
  return {
    label,
    direction: 'outbound',
    trigger: { type: 'person' },
    handler: { kind: 'agent', agent: AGENT, skill: SKILL },
    opening,
    approval: { mode: 'per_batch' },
    caps: { max_turns: 30, threads_per_worker_per_week: 50 },
    exit: { keywords: ['STOP'], idle_hours: 72 },
    handoffs: [{ to: 'human', when: { keywords: ['person', 'supervisor', 'Aisha'] } }],
    context: { depth: 'program', other_programs: false, program: `${PROGRAM_CONTEXT}\n\n${DEMO_CASE_FACTS}` },
    tools: WORKER_TOOLS,
    enabled: true,
  };
}

export function demoPlaybooks(): PlaybookSpec[] {
  return [
    {
      key: 'job-offer',
      playbook: {
        label: 'Job offer (new recruit)',
        direction: 'outbound',
        trigger: { type: 'person' },
        handler: { kind: 'flow', key: 'welcome' },
        opening: 'Hello! {program} has a job for you in Bauchi: weekly RUTF visits to children with severe acute malnutrition, paid per visit. Open Connect to see the offer, accept it and start Learn. You can reply here any time.',
        approval: { mode: 'per_batch' },
        caps: { max_turns: 30, threads_per_worker_per_week: 50 },
        enabled: true,
      },
    },
    { key: 'visit-verified', playbook: agentOutbound('Visit verified', "✅ Your visit to Zainab Abdullahi last week was verified: MUAC, weight and sachet photos all match. Reply here to see how Zainab is doing.") },
    { key: 'payment-notice', playbook: agentOutbound('Payment notice', '💰 A payment of NGN 8,000 for your RUTF visits was sent by mobile money. Please confirm it in Connect when it arrives. Reply here to see what you have earned.') },
    { key: 'stock-low', playbook: agentOutbound('RUTF stock low', '📦 Your RUTF stock is low: 26 sachets, and two children are due this week. Reply here to see your stock.') },
    {
      key: 'rutf-assistant',
      playbook: {
        label: 'RUTF assistant (inbound)',
        direction: 'inbound',
        priority: 50,
        handler: { kind: 'agent', agent: AGENT, skill: SKILL },
        caps: { max_turns: 30 },
        exit: { keywords: ['STOP'], idle_hours: 72 },
        handoffs: [{ to: 'human', when: { keywords: ['person', 'supervisor', 'Aisha'] } }],
        context: { depth: 'program', other_programs: false, program: `${PROGRAM_CONTEXT}\n\n${DEMO_CASE_FACTS}` },
        tools: WORKER_TOOLS,
        enabled: true,
      },
    },
  ];
}

export interface Seed { workerKey: string; playbook: string; reply?: string }

/** In the order they should appear on each phone. */
export const SEEDS: Seed[] = [
  { workerKey: 'recruit', playbook: 'job-offer' },
  { workerKey: 'hadiza', playbook: 'visit-verified', reply: 'Yes please, how is Zainab doing?' },
  { workerKey: 'hadiza', playbook: 'payment-notice', reply: 'How much have I earned so far?' },
  { workerKey: 'hadiza', playbook: 'stock-low', reply: 'How many RUTF sachets do I have left?' },
];

/** The question the presenter asks live (README § The live demo). */
export const LIVE_QUESTION = "Musa's mother says his older brother has been eating some of the sachets. What should I do?";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const PROGRAM = CONNECT.programIntId;

export class RutfMessaging {
  constructor(private labs: LabsClient, private log: (m: string) => void) {}

  async enable(): Promise<void> {
    const cur = await this.labs.call('labs_config_get', { namespace: 'messaging.settings', scope_type: 'program', scope_key: String(PROGRAM) });
    const want = { enabled: true, channel_name: CHANNEL_NAME, timezone: 'Africa/Lagos' };
    const v = cur.value ?? {};
    if (v.enabled === true && v.channel_name === want.channel_name && v.timezone === want.timezone) return;
    await this.labs.call('labs_config_set', { namespace: 'messaging.settings', scope_type: 'program', scope_key: String(PROGRAM), patch: want, expected_version: cur.version ?? 0 });
    this.log(`  messaging on for program ${PROGRAM}, channel "${CHANNEL_NAME}"`);
  }

  async setPlaybooks(): Promise<void> {
    for (const { key, playbook } of demoPlaybooks()) {
      const r = await this.labs.call('messaging_playbook_set', { program_id: PROGRAM, key, playbook });
      this.log(`  playbook ${key} v${r.playbook?.version}${r.warnings?.length ? ` warnings: ${JSON.stringify(r.warnings)}` : ''}`);
    }
  }

  /** PersonalID usernames by pool-worker name, from labs' own view of the program (playbook dry runs). */
  async usernames(): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    for (const key of ['job-offer', 'visit-verified']) {
      const r = await this.labs.call('messaging_playbook_dry_run', { program_id: PROGRAM, key });
      for (const w of [...(r.eligible ?? []), ...(r.not_eligible ?? [])]) if (w.name && w.username) out.set(w.name, w.username);
    }
    return out;
  }

  /** One worker's username: messaging set up first, labs' worker sync run, waited for. */
  async username(p: Persona, oppIntId: number): Promise<string> {
    await this.enable();
    await this.setPlaybooks();
    await this.labs.call('worker_sync', { opportunity_id: oppIntId });
    const until = Date.now() + 300_000;
    for (;;) {
      const u = (await this.usernames()).get(p.workerName);
      if (u) return u;
      if (Date.now() > until) throw new Error(`labs has no record of ${p.workerName} in program ${PROGRAM} yet (a new program reaches labs within the hour)`);
      await sleep(20_000);
      await this.labs.call('worker_sync', { opportunity_id: oppIntId });
    }
  }

  /** Start a playbook for one worker on THIS opportunity (left to itself, labs may pick an earlier reset's). */
  async start(playbook: string, username: string, oppIntId: number): Promise<number | null> {
    const args = { program_id: PROGRAM, playbook, workers: [{ username, opportunity_id: oppIntId }] };
    const preview = await this.labs.call('messaging_start', args);
    const one = [...(preview.eligible ?? preview.workers ?? [])].find((w: any) => w.username === username);
    if (!one || one.eligible === false) throw new Error(`${playbook} → ${username} not eligible: ${JSON.stringify(preview).slice(0, 600)}`);
    const sent = await this.labs.call('messaging_start', { ...args, confirm: preview.confirm });
    return sent.threads?.[0]?.thread_id ?? sent.threads?.[0]?.id ?? sent.started?.[0]?.thread_id ?? sent.thread_ids?.[0] ?? null;
  }

  async awaitAgentReply(threadId: number, afterCount: number, timeoutMs = 300_000): Promise<any> {
    const until = Date.now() + timeoutMs;
    while (Date.now() < until) {
      const t = await this.labs.call('messaging_thread_get', { thread_id: threadId });
      const msgs = (t.messages ?? t.transcript ?? []) as any[];
      const fresh = msgs.slice(afterCount).filter((m) => m.direction === 'out' && (m.author_kind === 'agent' || m.author_kind === 'flow'));
      if (fresh.length) return fresh[fresh.length - 1];
      if (t.needs_attention) throw new Error(`thread ${threadId} went to a person: ${t.attention_reason}`);
      await sleep(10_000);
    }
    throw new Error(`no agent answer on thread ${threadId} within ${timeoutMs / 1000}s`);
  }

  private async channel(): Promise<string> {
    const until = Date.now() + 120_000;
    while (Date.now() < until) {
      const ch = ((await this.labs.call('connect_web_messages_channels', {})).channels as any[]).find((c) => c.name === CHANNEL_NAME);
      if (ch) {
        if (ch.consent === false) await this.labs.call('connect_web_messages_consent', { channel: ch.channel_id, consent: true });
        return ch.channel_id;
      }
      await sleep(10_000);
    }
    throw new Error(`the "${CHANNEL_NAME}" channel never reached the worker`);
  }

  /** Close open threads, then send each persona the seeds its phone does not already show. */
  async seed(driver: RutfWorkerDriver, personas: Persona[], oppIntId: number, opts: { force?: boolean } = {}): Promise<void> {
    const names = new Map<string, string>();
    for (const p of personas) names.set(p.workerName, await this.username(p, oppIntId));
    const openings = new Map(demoPlaybooks().map((b) => [b.key, String(b.playbook.opening ?? '')]));
    for (const p of personas) {
      const username = names.get(p.workerName)!;
      const open = await this.labs.call('messaging_thread_list', { worker: username, state: 'open', limit: 200 });
      for (const t of (open.threads ?? []) as any[]) if (t.program_id === PROGRAM) await this.labs.call('messaging_thread_close', { thread_id: t.id, reason: 'RUTF demo reset' });
      const mine = SEEDS.filter((s) => s.workerKey === p.key);
      if (!mine.length) continue;
      await driver.checkout(p);
      const ch = ((await this.labs.call('connect_web_messages_channels', {})).channels as any[]).find((c) => c.name === CHANNEL_NAME);
      const msgs = ch && ch.consent !== false ? ((await this.labs.call('connect_web_messages_read', { channel: ch.channel_id })).messages ?? []) : [];
      const shown = opts.force ? 0 : seedsAlreadyShown(mine.map((s) => ({ playbook: s.playbook, opening: openings.get(s.playbook) ?? '', reply: !!s.reply })), msgs);
      for (const seed of mine.slice(shown)) {
        let threadId: number | null = null;
        // Labs learns of a fresh opportunity's workers only from a sync, which takes minutes.
        const deadline = Date.now() + 360_000;
        for (;;) {
          try { threadId = await this.start(seed.playbook, username, oppIntId); break; } catch (e) {
            if (Date.now() > deadline) throw e;
            await this.labs.call('worker_sync', { opportunity_id: oppIntId });
            await this.labs.call('worker_sync', { username, discover: true });
            await sleep(30_000);
          }
        }
        this.log(`  ${seed.playbook} → ${p.workerName} (thread ${threadId})`);
        if (threadId && seed.reply) {
          await driver.checkout(p);
          const channel = await this.channel();
          const before = ((await this.labs.call('messaging_thread_get', { thread_id: threadId })).messages ?? []).length;
          await this.labs.call('connect_web_messages_send', { channel, text: seed.reply });
          const answer = await this.awaitAgentReply(threadId, before + 1);
          this.log(`    ${p.workerName} replied; ${AGENT} answered: ${String(answer.text ?? '').slice(0, 80).replace(/\n/g, ' ')}`);
        }
        if (threadId) await this.labs.call('messaging_thread_close', { thread_id: threadId, reason: 'RUTF demo reset: seeded' });
      }
      if (shown) this.log(`  ${p.workerName}: already showed ${mine.slice(0, shown).map((s) => s.playbook).join(', ')}`);
    }
  }
}

void HADIZA;
