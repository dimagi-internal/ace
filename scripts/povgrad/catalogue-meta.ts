/**
 * The hand-written layer of the PovGrad component catalogue: what the source documents do not
 * say in one place, written FROM them (never invented), and kept here so it is reviewable.
 *
 * - PHASES: four plain phases a non-technical reader understands.
 * - COMPONENTS: the 17 modules of Sophie's option library, each with a phase, a one-line purpose,
 *   a 2–3 sentence description paraphrasing the PDDs' "What it does" texts, an icon key, and
 *   whether it can be switched off (`required`), with the basis for that answer.
 * - VARIANTS: per option, "when to choose this" and what it adds (forms, roles).
 * - FORMS: which option sections are forms (each becomes a building block).
 * - LESSON_TAGS: the Learn lesson tags mapped to option ids (the tags use other names; ace import flags).
 * - INSTRUMENTS: the measurement instruments the PDDs name.
 * - CHOICE_TYPES: per setting, its typed kind where the allowed-values text alone does not say it.
 * - OPEN_QUESTION_LINKS: Sophie's open questions (sophie-latest/sophie-open-questions.md) linked to components.
 */

export interface PhaseMeta { key: string; name: string; description: string; order: number; icon: string }

export const PHASES: PhaseMeta[] = [
  { key: 'find', order: 1, icon: 'search', name: 'Find and enroll households',
    description: 'Get to know each community, find the poorest households, check the list with the community, enroll the women who agree and set up their phone and account.' },
  { key: 'support', order: 2, icon: 'hand-heart', name: 'Support households',
    description: 'What each woman receives while she is in the program: money for food, a savings group, a plan and a grant for her livelihood, group sessions and coaching at home.' },
  { key: 'track', order: 3, icon: 'trending-up', name: 'Track and graduate',
    description: 'Follow how her livelihood is going, measure what changed with independent surveys, and decide graduation against the program\'s criteria.' },
  { key: 'oversee', order: 4, icon: 'eye', name: 'Oversee',
    description: 'How supervisors check and support the coaches\' work.' },
];

export interface ComponentMeta {
  key: string; code: string; phase: string; icon: string; purpose: string; description: string;
  required: boolean; required_basis: string; required_confirmed: boolean;
}

const UNCLEAR = 'Unclear: both programs use it and no source says whether a program can leave it out. Shown as optional until Sophie confirms.';

export const COMPONENTS: ComponentMeta[] = [
  { key: 'community-entry', code: 'b01', phase: 'find', icon: 'map',
    purpose: 'Learn each community\'s markets, services and phone signal before any household work.',
    description: 'The coach walks each community once, before any household work there, and records its markets, services, phone signal and the local detail her later work needs. It adds local detail; it is not the program\'s market assessment, which is done off-platform.',
    required: true, required_confirmed: true, required_basis: 'The PDDs say this option is "used by every program".' },
  { key: 'household-id', code: 'b02', phase: 'find', icon: 'home-search',
    purpose: 'Find the households the program will assess.',
    description: 'How the program finds the households it will assess. Either the coach visits every dwelling and surveys every cooking unit that agrees (area enumeration), or the program starts from a government social register instead of visiting every home (registry import).',
    required: false, required_confirmed: false, required_basis: UNCLEAR },
  { key: 'eligibility', code: 'b03', phase: 'find', icon: 'clipboard-check',
    purpose: 'Score each household\'s poverty so the program can rank them.',
    description: 'Asks a poverty scorecard and computes a score the program uses to rank households; the score is never shown to the coach or the household. Area enumeration asks it inside the household survey; registry import asks it in an eligibility visit.',
    required: false, required_confirmed: false, required_basis: UNCLEAR },
  { key: 'validation', code: 'b04', phase: 'find', icon: 'users',
    purpose: 'Check the list with the community before it is final.',
    description: 'The community reviews the list, raises objections and names missed households, with a separate women-only discussion. After the final selection a results meeting reads out the chosen households.',
    required: false, required_confirmed: false, required_basis: UNCLEAR },
  { key: 'enrollment', code: 'b05', phase: 'find', icon: 'user-plus',
    purpose: 'Enroll each eligible woman who agrees and orient her household.',
    description: 'The coach confirms the selected household, enrolls each eligible person who agrees, reads the orientation to the household and records government support. Each enrolled person has her own record.',
    required: false, required_confirmed: false, required_basis: UNCLEAR },
  { key: 'onboarding', code: 'b06', phase: 'find', icon: 'id-card',
    purpose: 'Make sure she has an ID, a phone, a SIM and an account before money is sent.',
    description: 'A checklist the coach works through straight after enrollment and reopens at later visits until every item is done: a national ID, a phone, a SIM in her own name and an account in her own name. Accounts that need an ID cannot be opened until she has one.',
    required: false, required_confirmed: false, required_basis: UNCLEAR },
  { key: 'consumption', code: 'b07', phase: 'support', icon: 'wallet',
    purpose: 'Send a regular amount so the household can eat without selling assets.',
    description: 'Sends each participant a flat amount on a set schedule so her household can eat without selling assets or spending the grant. There is no coach form: the transfer is sent off-platform through the payment provider and its report is imported.',
    required: false, required_confirmed: false, required_basis: UNCLEAR },
  { key: 'savings', code: 'b08', phase: 'support', icon: 'piggy-bank',
    purpose: 'Form savings groups that run their own cash box and ledger.',
    description: 'Forms participants into savings groups (VSLAs) that run their own cash box and ledger. The group meets weekly in the group session, where its savings meeting is recorded so the program can follow it.',
    required: false, required_confirmed: false, required_basis: UNCLEAR },
  { key: 'business-groups', code: 'b09', phase: 'support', icon: 'handshake',
    purpose: 'Form small groups that plan, receive a grant and run a business together.',
    description: 'Participants form small business groups during the core sessions, with the coach facilitating but not assigning. Each group then plans, receives a grant and runs a business together.',
    required: false, required_confirmed: true, required_basis: 'Smallholder Seasonal does not use it.' },
  { key: 'livelihood', code: 'b10', phase: 'support', icon: 'sprout',
    purpose: 'Plan the livelihood the grant will pay for.',
    description: 'Each participant (or business group) plans what the grant will buy. Either she builds her own plan from a menu of costed packages whose total is her grant, or a business group chooses a business from the area\'s options list and agrees how it will run.',
    required: false, required_confirmed: false, required_basis: UNCLEAR },
  { key: 'sessions', code: 'b11', phase: 'support', icon: 'calendar',
    purpose: 'Record each weekly group meeting: coaching, training, savings and share-out.',
    description: 'In the design, training and coaching are separate modules; in the build both happen in one form, the group session, because they happen in the same weekly meeting. Each meeting of a savings group is one record.',
    required: false, required_confirmed: false, required_basis: UNCLEAR },
  { key: 'asset-transfer', code: 'b12', phase: 'support', icon: 'gift',
    purpose: 'Send the grant and check in person that it arrived and that she controls it.',
    description: 'Sends the grant to the participant\'s or group\'s account when its conditions are met. The coach then follows up in person to check it arrived, who controls it, and that the plan is starting.',
    required: false, required_confirmed: false, required_basis: UNCLEAR },
  { key: 'coaching', code: 'b13', phase: 'support', icon: 'message-circle',
    purpose: 'Visit each woman at home to coach her on her goals and next steps.',
    description: 'The coach\'s one-to-one visit with a participant at her home: coaching on her goals and steps, a check on her money and livelihood, and anything the visit is due for. One form serves every home visit; programs differ in which visit reasons are on and how often visits are due.',
    required: false, required_confirmed: true, required_basis: 'The PDDs say "A model with no coaching leaves this module out."' },
  { key: 'monitoring', code: 'b14', phase: 'track', icon: 'activity',
    purpose: 'Follow how her livelihood is going after each season or grant payment.',
    description: 'Checks how each livelihood is doing between surveys. Either the coach records each crop\'s harvest, sales, food kept and losses after each cropping cycle (harvest visit), or the enumerator checks that a business group\'s business is running, with one visit deciding the next grant payment (business visit).',
    required: false, required_confirmed: false, required_basis: UNCLEAR },
  { key: 'outcomes', code: 'b15', phase: 'track', icon: 'bar-chart',
    purpose: 'Measure what changed, with the same survey at set rounds.',
    description: 'An independent enumerator asks each participant the same evaluation questions at set rounds, so the program can see what changed. It is evaluation only: graduation is decided by the separate graduation assessment, never by this survey.',
    required: true, required_confirmed: false, required_basis: 'Standard S3 makes the baseline survey part of joining the program ("Baseline required to take part"). To confirm with Sophie.' },
  { key: 'graduation', code: 'b16', phase: 'track', icon: 'award',
    purpose: 'Decide graduation against the program\'s criteria, then close coaching.',
    description: 'The enumerator decides graduation against the program\'s criteria with a graduation assessment, separate from the evaluation survey and using verifiable evidence wherever it exists. The coach then holds a closure visit. A program either assesses once at a set point, or gives extended support and reassesses those who do not graduate.',
    required: false, required_confirmed: false, required_basis: UNCLEAR },
  { key: 'supervision', code: 'b17', phase: 'oversee', icon: 'eye',
    purpose: 'Supervisors observe, back-check and support the coaches.',
    description: 'Supervisors from the implementing organization observe coaches\' sessions and visits, phone a sample of households to check work, and support coaches. Both programs do this outside the app; an in-app observation form is named in the library but not specified.',
    required: false, required_confirmed: false, required_basis: UNCLEAR },
];

export interface VariantMeta { when_to_choose: string; forms: string[]; roles: string[] }

/** Per option: when to choose it (paraphrasing its "What it does"), the forms it adds (named as the PDDs name them) and who works it. */
export const VARIANTS: Record<string, VariantMeta> = {
  'community-entry.walk': { when_to_choose: 'Every program: it is the only option.', forms: ['Markets and services walk'], roles: ['coach'] },
  'household-id.enumeration': { when_to_choose: 'When the program must find households itself, by visiting every dwelling.', forms: ['Household survey', 'Door not completed'], roles: ['coach', 'supervisor'] },
  'household-id.registry': { when_to_choose: 'When a government social register already lists the households.', forms: [], roles: ['Dimagi staff'] },
  'eligibility.scorecard': { when_to_choose: 'Every program: it is the only option (a section inside the household survey or the eligibility visit).', forms: ['Scorecard (a section)'], roles: ['coach'] },
  'validation.meeting': { when_to_choose: 'The only option specified: the community reviews the list in a meeting.', forms: ['Community validation meeting', 'Results meeting'], roles: ['coach'] },
  'enrollment.visit': { when_to_choose: 'Every program: it is the only option.', forms: ['Enrollment visit'], roles: ['coach'] },
  'onboarding.checklist': { when_to_choose: 'Every program: it is the only option.', forms: ['Onboarding checklist'], roles: ['coach', 'implementing organization'] },
  'consumption.flat-transfer': { when_to_choose: 'When the household needs regular money for food while the livelihood starts.', forms: [], roles: ['implementing organization', 'payment provider'] },
  'savings.vsla': { when_to_choose: 'The only option specified: savings groups that run their own cash box and ledger.', forms: ['Form a group'], roles: ['coach'] },
  'business-groups.formation': { when_to_choose: 'When participants will plan and run a business together in small groups.', forms: ['Form a business group'], roles: ['coach'] },
  'livelihood.costed-menu': { when_to_choose: 'When each woman plans her own farm or activities from a menu of costed packages, and the plan\'s total is her grant.', forms: ['Farm plan', 'Menu builder', 'Market check'], roles: ['coach', 'implementing organization staff'] },
  'livelihood.business-plan': { when_to_choose: 'When a business group (or a participant) chooses one business from the area\'s options list.', forms: ['Business plan'], roles: ['coach'] },
  'sessions.group': { when_to_choose: 'The only option specified: one form records each weekly meeting.', forms: ['Group session', 'Training led by someone else'], roles: ['coach'] },
  'asset-transfer.cash-grant': { when_to_choose: 'The only option specified: a cash grant, then a follow-up visit.', forms: ['Grant follow-up'], roles: ['coach', 'implementing organization'] },
  'coaching.home-visit': { when_to_choose: 'When the program coaches each woman one to one at home.', forms: ['Home visit'], roles: ['coach'] },
  'monitoring.harvest-visit': { when_to_choose: 'When livelihoods are mostly crops: the coach visits after each harvest.', forms: ['Harvest visit'], roles: ['coach'] },
  'monitoring.business-visit': { when_to_choose: 'When business groups run a business: the enumerator checks it is running, and one visit decides the next grant payment.', forms: ['Business visit'], roles: ['enumerator'] },
  'outcomes.survey': { when_to_choose: 'Every program: it is the only option.', forms: ['Outcome survey'], roles: ['enumerator'] },
  'graduation.fixed-point': { when_to_choose: 'When every participant is assessed once, at a set point, and graduates or not.', forms: ['Graduation assessment', 'Closure visit'], roles: ['enumerator', 'coach'] },
  'graduation.extension': { when_to_choose: 'When a participant who does not graduate gets a set period of extended support and is reassessed once.', forms: ['Graduation assessment', 'Closure visit'], roles: ['enumerator', 'coach'] },
  'supervision.off-platform': { when_to_choose: 'When supervisors observe and back-check outside the app (both programs).', forms: [], roles: ['supervisor'] },
  'supervision.in-app-observation': { when_to_choose: 'Named in an "Options not used" list only; no PDD specifies it.', forms: [], roles: ['supervisor'] },
};

/**
 * Which option sections hold a form's content, as [section key, form name]. A section listed
 * here becomes a `form` building block, and the option's section points at it.
 */
export const FORM_SECTIONS: Record<string, [string, string][]> = {
  'community-entry.walk': [['form_content', 'Markets and services walk']],
  'household-id.enumeration': [['form_content', 'Household survey and Door not completed']],
  'eligibility.scorecard': [['form_content', 'Scorecard (a section)']],
  'validation.meeting': [['form_content', 'Community validation meeting']],
  'enrollment.visit': [['form_content', 'Enrollment visit']],
  'onboarding.checklist': [['form_content', 'Onboarding checklist']],
  'savings.vsla': [['form_content', 'Form a group']],
  'business-groups.formation': [['form_content', 'Form a business group']],
  'livelihood.costed-menu': [['form_content', 'Farm plan'], ['form_content_2', 'Menu builder'], ['form_content_3', 'Market check']],
  'livelihood.business-plan': [['form_content', 'Business plan']],
  'sessions.group': [['form_content', 'Group session']],
  'asset-transfer.cash-grant': [['form_content', 'Grant follow-up']],
  'coaching.home-visit': [['form_content', 'Home visit']],
  'monitoring.harvest-visit': [['form_content', 'Harvest visit']],
  'monitoring.business-visit': [['form_content', 'Business visit']],
  'outcomes.survey': [['form_content', 'Outcome survey']],
  'graduation.extension': [['form_content', 'Graduation assessment'], ['form_content_2', 'Closure visit']],
  'graduation.fixed-point': [['form_content', 'Graduation assessment'], ['form_content_2', 'Closure visit']],
};

/** Learn lesson tags (as the Learn lesson text writes them) → option ids (ace import flag "tag does not match"). */
export const LESSON_TAGS: Record<string, string> = {
  'b01.markets-services-walk': 'community-entry.walk', 'b02.area-enumeration': 'household-id.enumeration',
  'b02.registry-import': 'household-id.registry', 'b04.community-validation': 'validation.meeting',
  'b05.enrollment-visit': 'enrollment.visit', 'b06.onboarding-checklist': 'onboarding.checklist',
  'b08.savings-group': 'savings.vsla', 'b09.business-groups': 'business-groups.formation',
  'b10.business-plan': 'livelihood.business-plan', 'b10.costed-menu-plan': 'livelihood.costed-menu',
  'b11.group-session': 'sessions.group', 'b12.cash-grant': 'asset-transfer.cash-grant',
  'b13.home-visit': 'coaching.home-visit', 'b14.harvest-visit': 'monitoring.harvest-visit',
  'b14.business-visit': 'monitoring.business-visit', 'b15.outcome-survey': 'outcomes.survey',
  'b16.fixed-point': 'graduation.fixed-point', 'b16.extension': 'graduation.extension',
};

/**
 * The published file an instrument is digitised from, in Drive (`blocks.meta.source_file`). The start-run payload
 * names it and ace-web copies it into the opp's inputs/, where ACE's build checks every scoring constant against it
 * (pdd-to-deliver-app Step 4k: a [FIXED] instrument with no source file in inputs/ halts the build).
 */
export interface SourceFile { drive_file_id: string; name: string; mime_type: string; published_by: string }
export interface InstrumentMeta { key: string; title: string; summary: string; match: RegExp; used_by: string[]; source_file?: SourceFile }

/** The measurement instruments the PDDs name. A block's body quotes the PDD paragraphs that mention it. */
export const INSTRUMENTS: InstrumentMeta[] = [
  { key: 'ppi', title: 'Poverty Probability Index (PPI), Nigeria 2018', match: /\bPPI\b/,
    summary: 'The national poverty scorecard: ten questions whose points give a household\'s poverty likelihood. Used at targeting and as the goal-level poverty measure.',
    used_by: ['eligibility.scorecard', 'outcomes.survey'],
    // Sophie Feintuch's PovGrad folder (1Q0bCV8RjdS1YUTF-UGH3dg_pJYVHUqm3), as IPA publishes it on povertyindex.org.
    source_file: { drive_file_id: '1UMdGQm4yj2dR0IMBU0XJK-Iahwk3qc9F',
      name: 'Nigeria 2018 PPI Scorecards and Look-up Tables (IPA, from povertyindex.org).xlsx',
      mime_type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', published_by: 'Innovations for Poverty Action (povertyindex.org)' } },
  { key: 'fies', title: 'Food Insecurity Experience Scale (FIES)', match: /\bFIES\b/,
    summary: 'Eight questions on food insecurity, asked in the outcome survey; one or two may also inform the graduation criteria.',
    used_by: ['outcomes.survey', 'graduation.extension', 'graduation.fixed-point'] },
  { key: 'hdds', title: 'Household Dietary Diversity Score (HDDS)', match: /Household Dietary Diversity|\bHDDS\b/,
    summary: 'Which food groups the household ate, asked in the outcome survey.',
    used_by: ['outcomes.survey'] },
  { key: 'washington-group', title: 'Washington Group disability questions', match: /Washington Group/,
    summary: 'The six short questions on functioning used to identify household members with a disability.',
    used_by: ['household-id.enumeration'] },
];

export type ChoiceKind = 'single_select' | 'multi_select' | 'number' | 'yes_no' | 'text' | 'money';
export interface ChoiceType { kind: ChoiceKind; unit?: string; min?: number; range?: boolean; why_text?: string }

/**
 * Settings whose allowed values do not type themselves by rule (see typeChoice in povgrad-import.ts).
 * Keyed by setting slug (the part after "/"). `why_text` says why a setting stays free text.
 */
export const CHOICE_TYPES: Record<string, ChoiceType> = {
  'come-back-attempts': { kind: 'number', unit: 'tries', min: 1 },
  'paid-surveys-per-coach-per-day': { kind: 'number', unit: 'surveys a day', min: 1 },
  'not-found-attempts': { kind: 'number', unit: 'tries', min: 1 },
  'missed-sessions-in-a-row-before-a-flagged-visit': { kind: 'number', unit: 'sessions in a row', min: 1 },
  'baseline-tries-before-she-leaves-the-program': { kind: 'number', unit: 'tries', min: 1 },
  'follow-up-due-within': { kind: 'number', unit: 'days', min: 1 },
  'due-within': { kind: 'number', unit: 'days from her harvest', min: 1 },
  'closure-visit-due-within': { kind: 'number', unit: 'days of the result', min: 1 },
  'unscheduled-visits': { kind: 'number', unit: 'paid visits per woman per month', min: 0 },
  'off-menu-proposal-deadline': { kind: 'number', unit: 'weeks before the grant list is drawn up', min: 0 },
  'group-size': { kind: 'number', unit: 'members', min: 1, range: true },
  'visits': { kind: 'number', unit: 'visits, with a schedule', min: 1 },
  'rule': { kind: 'number', unit: 'of the other criteria, besides the required ones', min: 0 },
  'extension': { kind: 'number', unit: 'months of extended support', min: 0 },
  'consumption.flat-transfer#0/amount': { kind: 'money' },
  'grant-ceiling-per-participant': { kind: 'money' },
  'core-session-attendance-for-a-grant-tranche': { kind: 'single_select' },
  'other-visits-count-as-the-month-s-visit': { kind: 'multi_select' },
  'conditions': { kind: 'multi_select' },
  'rounds': { kind: 'multi_select' },
  'what-can-happen-today': { kind: 'multi_select' },
  'objection-reasons': { kind: 'multi_select' },
  'co-wives': { kind: 'yes_no' },
  'options-shown-with-a-count': { kind: 'yes_no' },
  'coach-pay-per-graduate': { kind: 'yes_no' },
  'selection': { kind: 'yes_no' },
  'choice': { kind: 'yes_no' },
  'failed-door-rate-per-dwelling-and-cap': { kind: 'text', why_text: 'Two values in one (a pay rate and a cap), both still placeholders.' },
  'thresholds': { kind: 'text', why_text: 'The threshold amounts live in the graduation criteria themselves; this setting only says when they are set.' },
  'criteria': { kind: 'text', why_text: 'The criteria are their own records (the graduation criteria list); this setting only points to them.' },
  'group-name-in-the-app': { kind: 'text', why_text: 'Free text by definition: the name the app uses for a group.' },
  'source': { kind: 'text', why_text: 'The name of a register: free text.' },
  'fields-loaded': { kind: 'text', why_text: 'A field mapping set per program, not a choice from a list.' },
  'program-specific-questions': { kind: 'text', why_text: 'Free description of a program\'s extra survey questions.' },
};

/** For each open question in sophie-latest/sophie-open-questions.md: the components and blocks it bears on, and the programs (keys) it concerns. */
export const OPEN_QUESTION_LINKS: Record<string, { components: string[]; blocks: string[]; programs: string[] }> = {
  Q1: { components: ['household-id', 'enrollment', 'outcomes', 'graduation'], blocks: ['shared.H1', 'shared.H2', 'shared.H3', 'shared.H5', 'shared.H6', 'shared.H7', 'shared.H8'], programs: ['both'] },
  Q2: { components: ['graduation'], blocks: ['shared.H4'], programs: ['both'] },
  Q3: { components: ['graduation'], blocks: [], programs: ['both'] },
  Q4: { components: ['outcomes'], blocks: ['instrument.hdds'], programs: ['both'] },
  Q5: { components: ['coaching'], blocks: [], programs: ['kaduna'] },
  Q6: { components: ['graduation'], blocks: [], programs: ['smallholder'] },
  Q7: { components: ['graduation'], blocks: [], programs: ['kaduna'] },
  Q8: { components: [], blocks: ['shared.H7'], programs: ['both'] },
  Q9: { components: ['monitoring', 'onboarding'], blocks: [], programs: ['kaduna'] },
  Q10: { components: ['graduation', 'outcomes'], blocks: [], programs: ['kaduna'] },
  Q11: { components: ['enrollment', 'outcomes', 'coaching', 'asset-transfer', 'graduation', 'eligibility'], blocks: ['instrument.ppi', 'standard.S12'], programs: ['both'] },
  Q12: { components: ['outcomes'], blocks: ['instrument.fies'], programs: ['smallholder'] },
  Q13: { components: ['outcomes', 'graduation'], blocks: [], programs: ['both'] },
  Q14: { components: [], blocks: ['shared.H8', 'standard.S11'], programs: ['both'] },
  Q15: { components: ['coaching'], blocks: [], programs: ['both'] },
  Q16: { components: ['livelihood'], blocks: [], programs: ['smallholder'] },
  Q17: { components: ['outcomes', 'graduation'], blocks: [], programs: ['smallholder'] },
  Q18: { components: [], blocks: ['standard.S12'], programs: ['both'] },
  Q19: { components: [], blocks: ['standard.S11'], programs: ['both'] },
  Q20: { components: ['household-id', 'community-entry'], blocks: ['shared.H5'], programs: ['smallholder'] },
  Q21: { components: ['graduation', 'coaching', 'outcomes', 'savings'], blocks: ['standard.S12'], programs: ['both'] },
  Q22: { components: ['graduation'], blocks: ['standard.S12'], programs: ['smallholder'] },
  Q23: { components: ['sessions'], blocks: [], programs: ['smallholder'] },
  Q24: { components: [], blocks: [], programs: ['both'] },
};
