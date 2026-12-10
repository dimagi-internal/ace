/**
 * Senegal SMC campaign coach: a messaging-only Connect demo.
 *
 * The story (Jon, 2026-12-10, thread 1a262170085c09b0): community distributors in a
 * door-to-door SMC (seasonal malaria chemoprevention) mass drug administration campaign
 * in Senegal do NOT otherwise use Connect. Their only Connect surface is Messaging: an AI
 * support coach (canopy agent `connect-helper`) that remembers every past conversation
 * and answers with cards (`card-html`).
 *
 * Labs only messages a program's own Connect Workers on one of its opportunities
 * (connect_labs/messaging/router/rules.py), so the demo program has one placeholder
 * opportunity that enrols the distributors; nobody opens its apps.
 *
 * Everything here is synthetic: no real campaign, distributor, household or child.
 */

export const CONNECT = {
  pmOrg: 'ace-pm-org',
  holdingOrg: 'ace-nm-org',
  programId: 'a8e098ae-19e8-4a9f-b5ec-6763176879e1',
  programName: 'SMC Campaign Coach – Senegal (Demo)',
  opportunityId: 'b6db0353-2a44-47b7-8d26-d3bacd64fe66',
  opportunityIntId: 2580,
} as const;

export const AGENT = 'connect-helper';
export const SKILL = 'general-help';
export const CHANNEL_NAME = 'SMC Campaign Coach';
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
export const PROGRAM_CONTEXT = `## SMC Campaign Coach – Senegal (demo)
Community distributors go door to door in a seasonal malaria chemoprevention (SMC) campaign in Senegal: a mass drug administration giving children 3 to 59 months antimalarial tablets once a month in the rainy season (four cycles). They do not use Connect for their work (paper tally sheets; the campaign pays them). This chat is their support coach, in English or French.

### The dose (the campaign follows WHO SMC guidance)
- Two packs: the INFANT pack for children 3 to 11 months, the CHILD pack for children 12 to 59 months. Choose by age on the day of the visit (11 months today = infant pack, even if they turn one next week).
- Day 1: the distributor gives the first dose and watches the child take it (SP and the first amodiaquine tablet, dispersed in a little clean water; spoon or cup for infants).
- Days 2 and 3: the caregiver gives the remaining amodiaquine tablet each day at home. The distributor shows how and leaves the blister.
- If the child vomits within 30 minutes: give the day-1 dose once more. If the child vomits again: give no more, and refer the child to the health post.

### Do not give, and refer the child to the health post (poste de santé) today
- The child is sick today: fever or a hot body, or any other illness (the nurse tests for malaria and treats).
- The child is very sick (cannot drink, convulsions, very sleepy).
- Known allergy to sulfa medicines, or to SP or amodiaquine.
- The child takes cotrimoxazole.
- The child already received SP or amodiaquine in the past 4 weeks.

### After the dose
Tiredness, a stomach ache, vomiting, a mild fever or a mild rash can happen and pass. A serious skin reaction (blisters, peeling skin) or yellow eyes: stop the medicine, refer the child to the health post at once, and tell the supervisor the same day.

### When a family refuses
Listen first and ask why. Explain that SMC protects the child during the rainy season when most children fall sick with malaria, that it is free, and that a mild stomach upset can happen and passes. If a child vomited last time, explain the 30-minute rule and that the distributor will stay to watch. Never insist or argue. Offer to come back, with the supervisor or a respected community figure (the chef de quartier, or a badiénou gokh) if the family would like. Record the refusal on the tally sheet.

### Support
Zone supervisor: Mme Fatou Ndiaye (synthetic persona). Distributors reach her through this chat by asking for a person or for the supervisor.

### How distributors here read answers
They read on basic phones, outdoors. Keep prose short. Send a card when it helps: a short checklist card for what to do now (a dose question, a sick child, a vomited dose, a side effect), and a card with a small bar chart when the answer is their own figures (households and children this cycle against the target; coverage by cycle; packs received, used and left). Answer in the language the distributor writes in (English or French).`;

/** The demo caseload the coach may quote (labs' worker tools never carry paper tally sheets). */
export const DEMO_FACTS = `### Demo distributor: the Connect Worker named "ACE Test 10" is Awa (synthetic)
- Distributor in Kolda district, distribution zone 4 (synthetic). Her third SMC campaign. Reads English and French.
- Cycle 4 (the current cycle, day 3 of 4): 118 of 160 households visited (74%); 196 children dosed (31 infant packs, 165 child packs); 7 children absent, to revisit; 2 refusals; 3 children referred to the health post with fever.
- Her coverage of eligible children in earlier cycles this season: cycle 1: 89%; cycle 2: 93%; cycle 3: 95%.
- Packs this cycle: received 40 infant and 220 child packs; used 31 infant and 165 child; left 9 infant and 55 child. At her pace (about 10 infant and 55 child packs a day) the infant packs run out tomorrow morning: ask the supervisor for more today.
### Demo distributor: the Connect Worker named "ACE Test 2" is Moussa (synthetic)
- Distributor in Kolda district, zone 5. His first SMC campaign.
- Cycle 4, day 3 of 4: 84 of 150 households (56%); 139 children dosed; 11 absent; 0 refusals; 2 referred.
- Packs left: 14 infant, 61 child.`;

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
        "Hello! I'm the SMC campaign's support coach. Ask me anything about the campaign, any time, in English or French.",
      ),
    },
    {
      key: 'cycle-start',
      playbook: agentOutbound(
        'Cycle starts',
        'SMC cycle 4 starts today in your zone. Reply here with any question about doses, sick children, refusals or your packs.',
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
        'Pack count',
        'Your end-of-day pack count is in. Reply here to see how many packs you have left.',
      ),
    },
    {
      key: 'smc-coach',
      playbook: {
        label: 'SMC campaign coach (inbound)',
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
}

export const SEEDS: Seed[] = [
  {
    workerKey: 'awa', playbook: 'coach-welcome',
    reply: "Hello coach. I'm Awa, a distributor in zone 4 in Kolda. This is my third SMC campaign. Please call me Awa. I read English and French, and when I'm tired I write in French.",
  },
  {
    workerKey: 'awa', playbook: 'cycle-start',
    reply: 'A baby boy is 11 months old today and turns one next week. Infant pack or child pack?',
  },
  {
    workerKey: 'awa', playbook: 'day-checkin',
    reply: "The Diallo family near the mosque refused again. The father says last cycle his son Ibrahima vomited and had a fever after the tablets, so he won't give them. What can I say to him? I will go back on Thursday. Please remember this family.",
  },
  {
    workerKey: 'awa', playbook: 'stock-check',
    reply: 'How many packs do I have left? Is it enough for tomorrow?',
  },
  {
    workerKey: 'moussa', playbook: 'cycle-start',
    reply: 'A girl of 3 years has a hot body and is coughing. Can I give her the SMC dose?',
  },
];

/** What the presenter types live (on the demo page). */
export const LIVE_QUESTIONS = {
  memory: "I'm going back to the family that refused. What should I tell the father this time?",
  french: 'Un enfant a vomi 10 minutes après la dose. Je fais quoi ?',
  progress: 'How am I doing this cycle compared with before?',
  handoff: 'A child I dosed yesterday now has blisters on her skin. I need the supervisor.',
};
