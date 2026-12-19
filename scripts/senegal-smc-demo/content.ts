/**
 * Senegal NTD campaign coach: a messaging-only Connect demo.
 *
 * The story (Jon, 2026-12-10, thread 1a262170085c09b0; switched from SMC to NTD for the
 * Gates NTD team the same evening): community distributors in a door-to-door mass drug
 * administration (MDA) round for neglected tropical diseases in Senegal do NOT otherwise
 * use Connect. Their only Connect surface is Messaging: an AI support coach (canopy agent
 * `connect-helper`) that remembers every past conversation and answers with cards
 * (`card-html`).
 *
 * Labs only messages a program's own Connect Workers on one of its opportunities
 * (connect_labs/messaging/router/rules.py), so the demo program has one placeholder
 * opportunity that enrols the distributors; nobody opens its apps. Labs names a worker's
 * channel once per program (`service.address_for`), so the NTD story has its own program;
 * the SMC one (537 / 2580) is left as it was.
 *
 * Everything here is synthetic: no real campaign, distributor, household or person.
 */

export const CONNECT = {
  pmOrg: 'ace-pm-org',
  holdingOrg: 'ace-nm-org',
  programId: '2878bd9f-b2d2-4320-9bc4-f3b46cc4b368',
  programIntId: 538,
  programName: 'NTD Campaign Coach – Senegal (Demo)',
  opportunityId: '662dacf0-b88a-4a93-87bf-eb85318373a6',
  opportunityIntId: 2582,
} as const;

export const AGENT = 'connect-helper';
export const SKILL = 'general-help';
export const CHANNEL_NAME = 'NTD Campaign Coach';
export const TIMEZONE = 'Africa/Dakar';
/** canopy-web test-worker reservation holding the demo personas (ACE Test 2 and 10). */
export const RESERVATION = 'senegal-smc-demo';

/** Every worker tool labs serves an agent (connect_labs/messaging/playbooks.py WORKER_TOOLS). */
export const WORKER_TOOLS = [
  'worker_profile', 'worker_timeline', 'worker_threads', 'worker_thread', 'worker_history_search',
  'worker_tasks', 'worker_learn', 'worker_visits', 'worker_payments', 'worker_facts',
  'worker_fact_record', 'worker_fact_retract', 'thread_record_outcome', 'thread_handoff', 'thread_close',
];

/** What the coach knows about the campaign (labs puts it in every Worker Brief). Facts, not instructions. */
export const PROGRAM_CONTEXT = `## NTD Campaign Coach – Senegal (demo)
Community distributors go door to door in a mass drug administration (MDA) round for neglected tropical diseases in Senegal: ivermectin and albendazole against lymphatic filariasis and river blindness, and praziquantel against schistosomiasis (bilharzia). One round a year, five days. They do not use Connect for their work (paper registers; the campaign pays them). This chat is their support coach, in English or French.

### The dose (by the dose pole, on the day)
- Ivermectin (3 mg): under 90 cm none; 90-119 cm 1 tablet; 120-140 cm 2; 141-158 cm 3; 159 cm and over 4.
- Albendazole (400 mg): everyone from 2 years: 1 tablet, chewed (crush it for a small child).
- Praziquantel (600 mg), school-age children 5 to 14 years only: 94-109 cm 1; 110-124 cm 1 and a half; 125-137 cm 2; 138-149 cm 2 and a half; 150-159 cm 3; 160 cm and over 4. Only after the child has eaten: it prevents most dizziness and stomach pain.
- Watch each person swallow every tablet.

### Do not give today
- Pregnant women, and women breastfeeding a baby under 1 week: none of the tablets. Refer to the health post (poste de santé) for antenatal care.
- Children under 2 years: none.
- Anyone seriously ill (in bed, high fever): none today; refer to the health post and come back after.

### After the tablets
Dizziness, headache, nausea, stomach pain or itching can happen and pass in a day or two: rest, drink water, eat. Serious: a swollen face, difficult breathing, blisters, or the person cannot stand: refer to the health post at once and tell the supervisor the same day (a serious adverse event).

### When a family refuses
Listen first and ask why. Explain that the tablets protect the whole family from swollen legs, blindness and bilharzia, that they are free, and that mild dizziness can happen and passes. If someone was dizzy or vomited last year, it is usually because praziquantel was taken on an empty stomach: come back after a meal and stay to watch. Never insist or argue. Offer to come back with the supervisor or the chef de quartier. When a distributor goes back to a family they told you about before, recall what they said then (search their history) and tailor the advice.

### Support
Zone supervisor: Mme Fatou Ndiaye (synthetic persona). Distributors reach her through this chat by asking for a person or for the supervisor.

### How distributors here read answers
They read on basic phones, outdoors. Keep prose short. Send a card when it helps: a short checklist card for what to do now (a dose by height, someone who should not take the tablets, a side effect), and a card with a small bar chart when the answer is their own figures (people treated this round against the target; coverage by year; tablets received, used and left). Answer in the language the distributor writes in (English or French).`;

/** The demo caseload the coach may quote (labs' worker tools never carry paper registers). */
export const DEMO_FACTS = `### Demo distributor: the Connect Worker named "ACE Test 10" is Awa (synthetic)
- Distributor in Kolda district, distribution zone 4 (synthetic). Her third NTD round. Reads English and French.
- This round, day 3 of 5: 118 of 160 households visited (74%); 702 people treated (ivermectin and albendazole); 211 school-age children given praziquantel; 14 people absent, to revisit; 2 refusals; 1 person referred with a side effect.
- Coverage of everyone in her zone: 2024 round 68%; 2025 round 74%; this round so far 66%. The target is 65% (the level that interrupts transmission).
- Tablets this round: praziquantel received 600, used 540, left 60. At her pace (about 180 a day) praziquantel runs out tomorrow morning: ask the supervisor for more today. Ivermectin left 410, albendazole left 180.
- Anyone else here but ACE Test 2 is a presenter's phone: treat them as Awa, greeted by name.
### Demo distributor: the Connect Worker named "ACE Test 2" is Moussa (synthetic)
- Distributor in Kolda district, zone 5. His first NTD round.
- This round, day 3 of 5: 84 of 150 households (56%); 455 people treated; 19 absent; 0 refusals; 1 referred.
- Tablets left: praziquantel 150, ivermectin 380, albendazole 210.`;

export const CONTEXT = `${PROGRAM_CONTEXT}\n\n${DEMO_FACTS}`;

function agentOutbound(label: string, opening: string): Record<string, unknown> {
  return {
    label,
    direction: 'outbound',
    trigger: { type: 'person' },
    handler: { kind: 'agent', agent: AGENT, skill: SKILL },
    opening,
    approval: { mode: 'per_batch' },
    caps: { max_turns: 30, threads_per_worker_per_week: 50 },
    exit: { keywords: ['STOP', 'ARRET'], idle_hours: 72 },
    handoffs: [{ to: 'human', when: { keywords: ['person', 'supervisor', 'superviseur', 'Ndiaye'] } }],
    context: { depth: 'program', other_programs: false, program: CONTEXT },
    tools: WORKER_TOOLS,
    enabled: true,
  };
}

export function demoPlaybooks(): Array<{ key: string; playbook: Record<string, unknown> }> {
  return [
    {
      key: 'coach-welcome',
      playbook: agentOutbound(
        'Welcome to the coach',
        "Hello! I'm the NTD campaign's support coach. Ask me anything about the round, any time, in English or French.",
      ),
    },
    {
      key: 'round-start',
      playbook: agentOutbound(
        'Round starts',
        'The NTD round starts today in your zone. Reply here with any question about doses, who should not take the tablets, refusals or your stock.',
      ),
    },
    {
      key: 'day-checkin',
      playbook: agentOutbound(
        'End-of-day check-in',
        'How did your rounds go today? Reply here if anything was difficult.',
      ),
    },
    {
      key: 'stock-check',
      playbook: agentOutbound(
        'Tablet count',
        'Your end-of-day tablet count is in. Reply here to see how many tablets you have left.',
      ),
    },
    {
      key: 'ntd-coach',
      playbook: {
        label: 'NTD campaign coach (inbound)',
        direction: 'inbound',
        priority: 50,
        handler: { kind: 'agent', agent: AGENT, skill: SKILL },
        caps: { max_turns: 30 },
        exit: { keywords: ['STOP', 'ARRET'], idle_hours: 72 },
        handoffs: [{ to: 'human', when: { keywords: ['person', 'supervisor', 'superviseur', 'Ndiaye'] } }],
        context: { depth: 'program', other_programs: false, program: CONTEXT },
        tools: WORKER_TOOLS,
        enabled: true,
      },
    },
  ];
}

export interface Persona {
  key: string;
  workerName: string;
  phone: string;
}

export const PERSONAS: Persona[] = [
  { key: 'awa', workerName: 'ACE Test 10', phone: '+74260000110' },
  { key: 'moussa', workerName: 'ACE Test 2', phone: '+74260000102' },
];

/** The earlier conversations each phone shows, oldest first; the coach remembers them. */
export interface Seed {
  workerKey: string;
  playbook: string;
  reply: string;
  /** Re-sent by `--steps prep` before every demo: the conversation the live memory question needs. */
  prep?: boolean;
}

export const SEEDS: Seed[] = [
  {
    workerKey: 'awa', playbook: 'coach-welcome',
    reply: "Hello coach. I'm Awa, a distributor in zone 4 in Kolda. This is my third NTD round. Please call me Awa. I read English and French, and when I'm tired I write in French.",
  },
  {
    workerKey: 'awa', playbook: 'round-start',
    reply: 'A boy is 4 years old and measures 98 cm on the dose pole. Which tablets does he get?',
  },
  {
    workerKey: 'awa', playbook: 'day-checkin', prep: true,
    reply: "The Diallo family near the mosque refused again. The father says last year his son Ibrahima got very dizzy and vomited after the big white tablets, so he won't let the family take them. What can I say to him? I will go back on Thursday.",
  },
  {
    workerKey: 'awa', playbook: 'stock-check',
    reply: 'How many tablets do I have left? Is it enough for tomorrow?',
  },
  {
    workerKey: 'moussa', playbook: 'round-start',
    reply: 'A woman says she is 4 months pregnant. Can I give her the tablets with the rest of the family?',
  },
];

/** What the presenter types live (on the demo page). */
export const LIVE_QUESTIONS = {
  memory: "I'm going back to the family that refused. What should I tell the father this time?",
  french: 'Un garçon de 11 ans mesure 1 m 25. Je lui donne combien de comprimés ?',
  progress: 'How am I doing this round compared with before?',
  handoff: 'A man I treated yesterday has a swollen face and is breathing badly. I need the supervisor.',
};
