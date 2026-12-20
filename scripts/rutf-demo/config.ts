/**
 * The RUTF phone walkthrough (Edesia demo): where it lives, who the personas
 * are and the data each one carries. `reset.ts` restores exactly this.
 *
 * Everything is made up: the partner org, the workers, the families and the
 * children. The apps are demo copies of Beth's copies (connect-demo, EU) of the
 * live RUTF apps.
 */

export const HQ = {
  server: 'eu',
  baseUrl: 'https://eu.commcarehq.org',
  domain: 'connect-demo',
  apiKeyRef: '${ACE_HQ_EU_API_KEY}',
  /** Beth's copies of the live apps (2026-12-19). Never edited; each reset copies them. */
  learnAppId: 'd0d5f78ca7fb48eab89a5c99484ec09c', // "RUTF Learn - NG - CBI (copy of live v7)"
  deliverAppId: '4e0500a8f1194e269972d5fd1fb9ffcf', // "RUTF Deliver - NG - CBI (copy of live v26)"
  learnCopyName: 'RUTF Learn · Demo',
  deliverCopyName: 'RUTF Deliver · Demo',
} as const;

export const CONNECT = {
  baseUrl: 'https://connect.dimagi.com',
  pmOrg: 'ace-pm-org',
  /** Made-up partner org, ACE-owned (created 2026-12-20, application 1af8fca2…). */
  holdingOrg: 'bauchi-community-nutrition',
  holdingOrgName: 'Bauchi Community Nutrition',
  programId: '1405b8cf-8220-4225-9d8e-791403495a30',
  programName: 'Community RUTF Treatment – Nigeria (Demo)',
  /** Connect's integer id (labs keys messaging on it). */
  programIntId: 560,
  oppDisplayName: 'Community RUTF Treatment – Bauchi',
  oppName: 'Community RUTF Treatment – Bauchi · Demo',
  shortDescription: 'Weekly RUTF treatment visits for children with SAM',
  description:
    'Connect Workers find children aged 6–59 months with severe acute malnutrition (SAM) at home, enrol them and give RUTF every week. At each visit they measure MUAC and weight, collect the empty sachets, hand over the next week of sachets and take a photo of each, and refer the child when a danger sign appears. Each visit is paid.',
  learnDescription: 'Learn the Connect-RUTF protocol and pass the final assessment.',
  passingScore: 80,
  endDate: '2027-06-30',
  /**
   * PLACEHOLDER amounts in naira (Beth, 2026-12-19: the real ones for opportunity 2230 are not
   * known yet). Replace them here when they arrive.
   */
  paymentUnits: [
    { name: 'Family registration', description: 'A registered family', amount: 500, org_amount: 0, max_total: 20, max_daily: 10, deliverUnitSlug: 'family_registration' },
    { name: 'SAM enrolment visit', description: 'Screening that enrols a child with SAM and gives the first RUTF', amount: 2000, org_amount: 0, max_total: 20, max_daily: 10, deliverUnitSlug: 'visit_sam_enrollment' },
    { name: 'Weekly follow-up visit', description: 'A completed weekly RUTF visit', amount: 1500, org_amount: 0, max_total: 120, max_daily: 15, deliverUnitSlug: 'visit_default' },
    { name: 'Recovery visit', description: 'The visit that discharges a recovered child', amount: 3000, org_amount: 0, max_total: 20, max_daily: 10, deliverUnitSlug: 'visit_recovered' },
    { name: 'Referral visit', description: 'A visit that refers the child to a facility', amount: 1500, org_amount: 0, max_total: 20, max_daily: 10, deliverUnitSlug: 'visit_referred' },
  ],
  seats: 6,
} as const;

export const LABS = {
  baseUrl: 'https://labs.connect.dimagi.com',
  connectWebUrl: 'https://labs.connect.dimagi.com/connect-web/',
  surface: 'aiki',
  /** The connect-web use this reset checks workers out for. No canopy-web reservation yet (README § Known limits). */
  use: 'rutf-demo',
  reservation: null as string | null,
} as const;

export interface Visit {
  daysAgo: number;
  muac: number;
  kg: number;
  /** Empty sachets the caregiver hands back (follow-up visits). */
  empties?: number;
}

export interface Child {
  name: string;
  gender: 'male' | 'female';
  ageMonths: number;
  /** The screening that enrols the child (visit 1). */
  enrol: Visit;
  followUps: Visit[];
}

export interface Family {
  headFirst: string;
  headLast: string;
  motherFirst: string;
  motherLast: string;
  phone: string;
  gps: [number, number];
  registeredDaysAgo: number;
  child: Child;
}

export interface Persona {
  key: string;
  label: string;
  workerId: number;
  workerName: string;
  phone: string;
  stage: 'invited' | 'delivering';
  learnedDaysAgo?: number;
  /** RUTF the supervisor hands the worker (Stock Management), oldest first. */
  stock?: Array<{ daysAgo: number; sachets: number }>;
  families: Family[];
  payment?: { amount: number; method: string; operator: string };
}

/** Hadiza: the worker the demo is driven as. Her visit to Zainab today is done live. */
export const HADIZA: Persona = {
  key: 'hadiza',
  label: 'Hadiza (worker, delivering)',
  workerId: 9,
  workerName: 'ACE Test 9',
  phone: '+74260000109',
  stage: 'delivering',
  learnedDaysAgo: 35,
  stock: [{ daysAgo: 30, sachets: 60 }, { daysAgo: 10, sachets: 50 }],
  payment: { amount: 8000, method: 'mobile money', operator: 'MTN MoMo' },
  families: [
    {
      headFirst: 'Ibrahim', headLast: 'Abdullahi', motherFirst: 'Fatima', motherLast: 'Abdullahi', phone: '08031234567',
      gps: [10.3105, 9.8442], registeredDaysAgo: 28,
      child: {
        name: 'Zainab Abdullahi', gender: 'female', ageMonths: 14,
        enrol: { daysAgo: 28, muac: 11.2, kg: 7.1 },
        followUps: [
          { daysAgo: 21, muac: 11.4, kg: 7.3, empties: 14 },
          { daysAgo: 14, muac: 11.6, kg: 7.5, empties: 13 },
          { daysAgo: 7, muac: 11.9, kg: 7.8, empties: 14 },
        ],
      },
    },
    {
      headFirst: 'Sani', headLast: 'Garba', motherFirst: 'Hauwa', motherLast: 'Garba', phone: '08069876543',
      gps: [10.3172, 9.8361], registeredDaysAgo: 14,
      child: {
        name: 'Musa Garba', gender: 'male', ageMonths: 20,
        enrol: { daysAgo: 14, muac: 11.0, kg: 8.2 },
        followUps: [{ daysAgo: 7, muac: 11.1, kg: 8.3, empties: 14 }],
      },
    },
  ],
};

/** The new recruit: invited only, so the demo can open on the job offer. */
export const RECRUIT: Persona = {
  key: 'recruit', label: 'New recruit (invited only)', workerId: 1, workerName: 'ACE Test', phone: '+74260000101', stage: 'invited', families: [],
};

export const PERSONAS: Persona[] = [HADIZA, RECRUIT];

/** What Hadiza records live on Zainab's 5th visit (README § The live demo). */
export const LIVE_VISIT: Visit = { daysAgo: 0, muac: 12.1, kg: 8.0, empties: 14 };
/** RUTF handed over at each weekly visit: 2 a day for 7 days (the form's own rule). */
export const WEEKLY_SACHETS = 14;
