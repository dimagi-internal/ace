/**
 * labs Messaging for program 380: the playbooks the demo shows, and the
 * conversations the reset pre-seeds on the pool workers' phones.
 *
 * Cards: labs sends a card (`card_html`) only from an AGENT's reply — the canopy
 * bridge lifts a fenced ```card-html block out of the reply text
 * (connect_labs/messaging/canopy_bridge/cards.py). A flow writes its opening as
 * text (connect_labs/messaging/flows.py), and an outbound playbook's opening is
 * sent verbatim before any agent sees the thread. So every card here is an
 * agent's answer to the worker's reply: the reset opens the thread, answers as
 * the worker through connect-web, and waits for connect-helper's card.
 *
 * Jon authorized these sends to pool workers 5–8 for this demo (2026-12-03);
 * `messaging_start` is confirmed for those workers only.
 */
import type { LabsClient } from './clients.js';
import { CONNECT } from './config.js';

export const AGENT = 'connect-helper';
export const SKILL = 'general-help';
export const CHANNEL_NAME = 'Community Kangaroo Care';

const WORKER_TOOLS = [
  'worker_profile', 'worker_timeline', 'worker_learn', 'worker_visits', 'worker_payments', 'worker_tasks',
  'worker_facts', 'thread_record_outcome', 'thread_handoff', 'thread_close',
];

/** What the agent knows about the program (labs puts it in every Worker Brief). Facts, not instructions. */
export const PROGRAM_CONTEXT = `## Community Kangaroo Care – Nigeria (Kano)
Connect Workers visit mothers of small or early babies (under 2.5 kg or born before 37 weeks) at home, check danger signs, weigh the baby, coach skin-to-skin Kangaroo Care and breastfeeding, and give the mother Plumpy'Mum (a lipid-based nutrient supplement, 1 sachet a day). Each completed home visit pays NGN 1,500; each baby registration NGN 1,500.

### How the apps work
- Learn: six short modules, then Get Certified (pass mark 8 of 10).
- Deliver: Register a Family, then Register a Baby; Home Visits records danger signs, weight (with a photo of the scale), length, the Kangaroo Care position, and Plumpy'Mum sachets eaten and given.
- A small baby doing Kangaroo Care should gain about 15–20 g a day. Continue until the baby reaches 2.5 kg.

### Danger signs (refer to a health facility right away, carried skin-to-skin)
Trouble breathing or very fast breathing; chest pulls in hard; grunting; blue lips; fits; not moving or floppy; not feeding or feeding poorly; vomits all feeds; very cold or very hot; yellow palms or soles; pus at the eyes, skin or belly button.
Feeding less than before is "feeding poorly": the worker checks the other danger signs, keeps the baby skin-to-skin and warm, helps the mother breastfeed (at least 8 times a day, or expressed milk by cup), and refers the baby to the health facility today if the baby still feeds poorly or shows any other danger sign.

### How workers here read answers
Workers in this program read a short checklist card (the danger signs to check, then the steps to take today) more easily than a paragraph when a baby may be unwell, and a card with a small chart (weights by visit against the 2,500 g goal; earnings by kind of work; sachets received, given and left) when the answer is figures from their own caseload. They work on phones in bright light.

### Support
Program supervisor: Halima (the program's network manager). Workers reach her through this chat by asking for a person.`;

/** Demo case facts the agent may quote (labs' worker tools never carry form contents). */
export const DEMO_CASE_FACTS = `### Maryam's caseload (demo)
- Zainab Musa's baby Aminu (born early at 33 weeks): birth 1,350 g; registration 1,480 g; visit 1: 1,650 g; visit 2: 1,870 g; visit 3: 2,100 g (all verified). Gain since registration: 620 g. Next goal: 2,500 g.
- Hauwa Ibrahim's baby Fatima: registration 1,960 g; visit 1: 2,080 g.
- Amina Sani's baby Usman: registered at 2,180 g; first visit due.
### Maryam's earnings (demo)
- 3 registrations and 4 home visits approved: 7 × NGN 1,500 = NGN 10,500 earned.
- Paid: NGN 9,000 by mobile money (MTN MoMo), sent today; she confirms it in Connect once it arrives. Still to be paid: NGN 1,500.
### Maryam's Plumpy'Mum stock (demo)
- Received 35 sachets; gave 28 (Zainab 21, Hauwa 7); 7 left, about 3 days at her current pace. Next resupply: ask the supervisor.`;

export interface PlaybookSpec {
  key: string;
  playbook: Record<string, unknown>;
}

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
    handoffs: [{ to: 'human', when: { keywords: ['person', 'supervisor', 'Halima'] } }],
    context: { depth: 'program', other_programs: false, program: `${PROGRAM_CONTEXT}\n\n${DEMO_CASE_FACTS}` },
    tools: WORKER_TOOLS,
    enabled: true,
  };
}

/**
 * Every playbook the demo uses, keyed. Openings name no worker (pool names are "ACE Test n").
 *
 * No `eligible.stages`: labs learns a NEW opportunity's workers only after its
 * hourly `refresh_opportunities` (connect_labs/workers/tasks.py), so right after
 * a reset labs still holds each worker's stage from the previous demo
 * opportunity. These are person-started playbooks sent to named pool workers,
 * so a stage filter would only block the reset's seeds.
 */
export function demoPlaybooks(): PlaybookSpec[] {
  return [
    {
      key: 'job-offer',
      playbook: {
        label: 'Job offer (new recruit)',
        direction: 'outbound',
        trigger: { type: 'person' },
        handler: { kind: 'flow', key: 'welcome' },
        opening: 'Hello! {program} has a Kangaroo Care home-visits job for you in Kano. Open Connect to see the offer, accept it and start Learn. You can reply here any time.',
        approval: { mode: 'per_batch' },
        caps: { max_turns: 30, threads_per_worker_per_week: 50 },
        enabled: true,
      },
    },
    {
      key: 'certificate',
      playbook: {
        label: 'Certificate earned',
        direction: 'outbound',
        trigger: { type: 'person' },
        handler: { kind: 'none' },
        opening: 'Congratulations! 🎓 You passed Get Certified for {program}. You can now claim the job in Connect and start registering families.',
        approval: { mode: 'per_batch' },
        caps: { max_turns: 5, threads_per_worker_per_week: 50 },
        enabled: true,
      },
    },
    {
      key: 'visit-verified',
      playbook: agentOutbound(
        'Visit verified',
        "✅ Your home visit to Zainab Musa's baby Aminu was verified. Reply here to see how Aminu is growing.",
      ),
    },
    {
      key: 'payment-notice',
      playbook: agentOutbound(
        'Payment notice',
        '💰 A payment of NGN 9,000 for your Kangaroo Care work was sent by mobile money. Please confirm it in Connect when it arrives. Reply here to see what you have earned.',
      ),
    },
    {
      key: 'stock-low',
      playbook: agentOutbound(
        "Plumpy'Mum stock low",
        "📦 Your Plumpy'Mum stock is running low. Reply here to see your stock.",
      ),
    },
    {
      key: 'kc-assistant',
      playbook: {
        label: 'Kangaroo Care assistant (inbound)',
        direction: 'inbound',
        priority: 50,
        handler: { kind: 'agent', agent: AGENT, skill: SKILL },
        caps: { max_turns: 30 },
        exit: { keywords: ['STOP'], idle_hours: 72 },
        handoffs: [{ to: 'human', when: { keywords: ['person', 'supervisor', 'Halima'] } }],
        context: { depth: 'program', other_programs: false, program: `${PROGRAM_CONTEXT}\n\n${DEMO_CASE_FACTS}` },
        tools: WORKER_TOOLS,
        enabled: true,
      },
    },
  ];
}

/** The conversations the reset pre-seeds, in the order they should appear on each phone. */
export interface Seed {
  workerKey: string;
  playbook: string;
  /** What the worker answers (through connect-web) so the agent replies with a card. */
  reply?: string;
}

export const SEEDS: Seed[] = [
  { workerKey: 'recruit', playbook: 'job-offer' },
  { workerKey: 'team-a', playbook: 'certificate' },
  { workerKey: 'team-b', playbook: 'certificate' },
  { workerKey: 'maryam', playbook: 'visit-verified', reply: 'Yes please, how is Aminu doing?' },
  { workerKey: 'maryam', playbook: 'payment-notice', reply: 'How much have I earned so far?' },
  { workerKey: 'maryam', playbook: 'stock-low', reply: "How many Plumpy'Mum sachets do I have left?" },
];

/** The question the presenter asks live (README § The live demo). */
export const LIVE_QUESTION = 'Zainab says Aminu is feeding less than before. What should I do?';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class Messaging {
  constructor(private labs: LabsClient, private log: (m: string) => void, private dryRun: boolean) {}

  async enable(): Promise<void> {
    const cur = await this.labs.call('labs_config_get', { namespace: 'messaging.settings', scope_type: 'program', scope_key: String(CONNECT.programIntId) });
    const want = { enabled: true, channel_name: CHANNEL_NAME, timezone: 'Africa/Lagos' };
    const v = cur.value ?? {};
    if (v.enabled === true && v.channel_name === want.channel_name && v.timezone === want.timezone) return;
    this.log(`  messaging on for program ${CONNECT.programIntId}, channel "${CHANNEL_NAME}"`);
    if (!this.dryRun) {
      await this.labs.call('labs_config_set', { namespace: 'messaging.settings', scope_type: 'program', scope_key: String(CONNECT.programIntId), patch: want, expected_version: cur.version });
    }
  }

  async setPlaybooks(): Promise<void> {
    for (const { key, playbook } of demoPlaybooks()) {
      if (this.dryRun) { this.log(`  playbook ${key} (dry run: not written)`); continue; }
      const r = await this.labs.call('messaging_playbook_set', { program_id: CONNECT.programIntId, key, playbook });
      this.log(`  playbook ${key} v${r.playbook?.version}${r.warnings?.length ? ` warnings: ${JSON.stringify(r.warnings)}` : ''}`);
    }
  }

  /** PersonalID usernames by pool-worker name, from labs' own view of program 380 (a dry run). */
  async usernames(): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    for (const key of ['job-offer', 'certificate', 'visit-verified']) {
      const r = await this.labs.call('messaging_playbook_dry_run', { program_id: CONNECT.programIntId, key });
      for (const w of [...(r.eligible ?? []), ...(r.not_eligible ?? [])]) if (w.name && w.username) out.set(w.name, w.username);
    }
    return out;
  }

  /** Close every open conversation with these workers (labs refuses an opening while one is open). */
  async closeOpenThreads(usernames: string[]): Promise<number> {
    let n = 0;
    for (const u of usernames) {
      const r = await this.labs.call('messaging_thread_list', { worker: u, state: 'open', limit: 200 });
      for (const t of (r.threads ?? r.results ?? []) as any[]) {
        if (this.dryRun) { n++; continue; }
        await this.labs.call('messaging_thread_close', { thread_id: t.id, reason: 'Edesia demo reset' });
        n++;
      }
    }
    return n;
  }

  /** Preview, then confirm, one playbook for one worker. Returns the thread id. */
  async start(playbook: string, username: string): Promise<number | null> {
    const args = { program_id: CONNECT.programIntId, playbook, workers: [username] };
    const preview = await this.labs.call('messaging_start', args);
    const one = [...(preview.eligible ?? preview.workers ?? [])].find((w: any) => w.username === username);
    if (!one || one.eligible === false) throw new Error(`${playbook} → ${username} not eligible: ${JSON.stringify(preview).slice(0, 600)}`);
    if (this.dryRun) return null;
    const sent = await this.labs.call('messaging_start', { ...args, confirm: preview.confirm });
    const threadId = sent.threads?.[0]?.thread_id ?? sent.threads?.[0]?.id ?? sent.started?.[0]?.thread_id ?? sent.thread_ids?.[0] ?? null;
    return threadId;
  }

  async thread(id: number): Promise<any> {
    return this.labs.call('messaging_thread_get', { thread_id: id });
  }

  /** Wait for an agent message newer than `afterCount` messages; returns it. */
  async awaitAgentReply(threadId: number, afterCount: number, timeoutMs = 300_000): Promise<any> {
    const until = Date.now() + timeoutMs;
    while (Date.now() < until) {
      const t = await this.thread(threadId);
      const msgs = (t.messages ?? t.transcript ?? []) as any[];
      const fresh = msgs.slice(afterCount).filter((m) => m.direction === 'out' && (m.author_kind === 'agent' || m.author_kind === 'flow'));
      if (fresh.length) return fresh[fresh.length - 1];
      if (t.needs_attention) throw new Error(`thread ${threadId} went to a person: ${t.attention_reason}`);
      await sleep(10_000);
    }
    throw new Error(`no agent answer on thread ${threadId} within ${timeoutMs / 1000}s`);
  }
}
