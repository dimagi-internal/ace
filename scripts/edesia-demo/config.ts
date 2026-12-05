/**
 * Everything the Edesia Kangaroo Care demo is made of: where it lives, who the
 * personas are, and the data each one carries. `reset.ts` restores exactly this,
 * whatever state it finds.
 */

export const HQ = {
  server: 'eu',
  baseUrl: 'https://eu.commcarehq.org',
  domain: 'connect-demo',
  /** Connect resolves `${…}` against the ace-connect server's env. */
  apiKeyRef: '${ACE_HQ_EU_API_KEY}',
  /** The streamlined demo apps. Never the "(original backup)" ones. */
  learnAppId: '00a9aad49f1b4dbfb8d3cb56299ef2b7',
  deliverAppId: '39ad19848bb6465997ec13fc11d980af',
  /** Each reset copies both apps under these names (§ Why the apps are copied, README). */
  learnCopyName: 'Learn Kangaroo Care · Demo',
  deliverCopyName: 'Deliver Kangaroo Care · Demo',
} as const;

export const CONNECT = {
  baseUrl: 'https://connect.dimagi.com',
  pmOrg: 'ace-pm-org',
  holdingOrg: 'kano-health-initiative',
  programId: '80524134-4899-4daa-b5db-8ce470357307',
  programIntId: 380,
  programName: 'Community Kangaroo Care – Nigeria',
  /** The real opportunity. Never touched by the reset. */
  liveOpportunityId: '73985c73-08b9-40e8-a2b7-3f2e550ca2f1',
  /** The demo opportunity's name once created (Connect requires a run-id prefix at create). */
  oppDisplayName: 'Kangaroo Care Home Visits – Kano',
  oppName: 'Kangaroo Care Home Visits – Kano · Demo',
  shortDescription: 'Home visits for small and early babies',
  description:
    'Community health workers visit mothers and their small or early babies at home. Workers first learn Kangaroo Care and pass a short test. At each home visit they check the baby for danger signs, weigh the baby, coach skin-to-skin Kangaroo Care and breastfeeding, and refer to a health facility when needed. Each completed home visit is paid.',
  learnDescription: 'Learn Kangaroo Care and pass a short test.',
  passingScore: 80,
  endDate: '2027-04-27',
  /** Payment units, modelled on the live opportunity's (NGN 1,500 a unit, no org share). */
  paymentUnits: [
    { name: 'Home Visit', description: 'A completed Kangaroo Care home visit', amount: 1500, org_amount: 0, max_total: 30, max_daily: 10, deliverUnitSlug: 'kmc_pay_visit_du' },
    { name: 'Baby Registration', description: 'A registered baby', amount: 1500, org_amount: 0, max_total: 10, max_daily: 5, deliverUnitSlug: 'new_registration_du' },
  ],
  /** Seats the budget funds: the four demo workers plus headroom for a live recruit or two. */
  seats: 8,
} as const;

export const LABS = {
  baseUrl: 'https://labs.connect.dimagi.com',
  connectWebUrl: 'https://labs.connect.dimagi.com/connect-web/',
  /**
   * The connect-web surface the demo opportunity is drawn with: set on each new
   * opportunity (labs Settings `connect_web`, `connect_web_surface_set`), so the
   * demo opens on Aiki with no `?surface=` (connect-labs#3500).
   */
  surface: 'aiki',
} as const;

export type Stage = 'invited' | 'delivering';

export interface Visit {
  weight: number;
  length: number;
  /** Plumpy'Mum sachets given today. */
  given: number;
  /** Sachets the mother ate since the last visit (asked from visit 2 on). */
  eaten?: number;
  /** Days before the reset the visit is dated (backdate.ts). */
  daysAgo: number;
}

export interface Baby {
  name: string;
  gender: 'Male' | 'Female';
  daysOld: number;
  gestationWeeks: number;
  birthWeight: number;
  regWeight: number;
  visits: Visit[];
}

export interface Family {
  mother: string;
  phone: string;
  age: number;
  lga: string;
  village: string;
  /** Where the house is, for the form's GPS: lat, lon. */
  gps: [number, number];
  /** Days before the reset the family and baby are registered (the day after the baby left hospital). */
  registeredDaysAgo: number;
  baby: Baby;
}

export interface Payment {
  amount: number;
  method: string;
  operator: string;
}

export interface Persona {
  key: string;
  label: string;
  workerId: number;
  workerName: string;
  phone: string;
  stage: Stage;
  families: Family[];
  /** Days before the reset the worker did Learn and Get Certified (delivering workers). */
  learnedDaysAgo?: number;
  /** A payment the holding org records for the worker, left unconfirmed for the live demo. */
  payment?: Payment;
}

/** Maryam: the worker the demo is driven as. Her 4th visit to Aminu is done live (2,285 g). */
export const MARYAM: Persona = {
  key: 'maryam',
  label: 'Maryam (fast-forwarded worker)',
  workerId: 5,
  workerName: 'ACE Test 5',
  phone: '+74260000105',
  stage: 'delivering',
  learnedDaysAgo: 30,
  payment: { amount: 9000, method: 'mobile money', operator: 'MTN MoMo' },
  families: [
    {
      mother: 'Zainab Musa', phone: '8031234567', age: 24, lga: 'Gwale', village: 'Gwale', gps: [11.9921, 8.4938], registeredDaysAgo: 25,
      baby: {
        name: 'Aminu', gender: 'Male', daysOld: 28, gestationWeeks: 33, birthWeight: 1350, regWeight: 1480,
        visits: [
          { weight: 1650, length: 41.5, given: 7, daysAgo: 21 },
          { weight: 1870, length: 42.5, given: 7, eaten: 7, daysAgo: 14 },
          { weight: 2100, length: 43.5, given: 7, eaten: 6, daysAgo: 7 },
        ],
      },
    },
    {
      mother: 'Hauwa Ibrahim', phone: '8069876543', age: 19, lga: 'Dala', village: 'Dala', gps: [12.0076, 8.5031], registeredDaysAgo: 13,
      baby: {
        name: 'Fatima', gender: 'Female', daysOld: 16, gestationWeeks: 35, birthWeight: 1900, regWeight: 1960,
        visits: [{ weight: 2080, length: 44.0, given: 7, daysAgo: 6 }],
      },
    },
    {
      mother: 'Amina Sani', phone: '8125557788', age: 31, lga: 'Fagge', village: 'Fagge', gps: [12.0021, 8.5285], registeredDaysAgo: 3,
      baby: { name: 'Usman', gender: 'Male', daysOld: 9, gestationWeeks: 34, birthWeight: 2150, regWeight: 2180, visits: [] },
    },
  ],
};

/** The new recruit: invited only, so the demo can open on the job offer. */
export const RECRUIT: Persona = {
  key: 'recruit',
  label: 'New recruit (invited only)',
  workerId: 6,
  workerName: 'ACE Test 6',
  phone: '+74260000106',
  stage: 'invited',
  families: [],
};

/** The rest of Halima's team: certified, a few visits each. */
export const TEAM: Persona[] = [
  {
    key: 'team-a', label: 'Team member A', workerId: 7, workerName: 'ACE Test 7', phone: '+74260000107', stage: 'delivering', learnedDaysAgo: 24,
    families: [
      {
        mother: 'Rabi Lawal', phone: '8034445566', age: 27, lga: 'Nassarawa', village: 'Nassarawa', gps: [11.9846, 8.5402], registeredDaysAgo: 18,
        baby: {
          name: 'Khadija', gender: 'Female', daysOld: 21, gestationWeeks: 34, birthWeight: 1600, regWeight: 1690,
          visits: [{ weight: 1780, length: 42.0, given: 7, daysAgo: 14 }, { weight: 1930, length: 43.0, given: 7, eaten: 7, daysAgo: 7 }],
        },
      },
    ],
  },
  {
    key: 'team-b', label: 'Team member B', workerId: 8, workerName: 'ACE Test 8', phone: '+74260000108', stage: 'delivering', learnedDaysAgo: 15,
    families: [
      {
        mother: 'Ladi Garba', phone: '8091112233', age: 22, lga: 'Tarauni', village: 'Tarauni', gps: [11.9705, 8.5389], registeredDaysAgo: 9,
        baby: {
          name: 'Yusuf', gender: 'Male', daysOld: 12, gestationWeeks: 35, birthWeight: 2000, regWeight: 2040,
          visits: [{ weight: 2160, length: 45.0, given: 7, daysAgo: 4 }],
        },
      },
    ],
  },
];

export const PERSONAS: Persona[] = [MARYAM, RECRUIT, ...TEAM];

/** The weight Maryam records live on Aminu's 4th visit (README § The live demo). */
export const LIVE_VISIT_WEIGHT = 2285;

export const HOSPITAL = 'Murtala Muhammad Specialist Hospital';
