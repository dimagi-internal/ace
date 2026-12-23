/**
 * The made-up families on the RUTF Deliver phone. Zainab and Musa are the live walkthrough's
 * (scripts/rutf-demo/config.ts), with the same numbers but for Zainab's weights; the others give every menu someone to show.
 * '@-7' is a date: seven days before the page is opened.
 */
import { HADIZA } from '../../rutf-demo/config.js';

const at = (d: number) => `@${d}`;
const gps = (p: [number, number]) => `${p[0]} ${p[1]} 610.0 4.5`;
/** Where the worker stands: a short walk from Zainab's home in Bauchi. */
export const HERE = '10.3121 9.8437 610 4.5';
const USER = 'u_hadiza';

interface House { id: string; father: string; mother: string; phone: string; gps: [number, number]; since: number }
const household = (h: House) => ({
  id: h.id, type: 'household',
  props: {
    case_name: `${h.father.split(' ')[0]}-${h.mother.split(' ')[0]}`.toUpperCase(), household_head_full_name: h.father, household_father_full_name: h.father,
    household_mother_full_name: h.mother, phone_number: h.phone, home_location: gps(h.gps), normalized_location: gps(h.gps),
    under_five_children_count: '1', household_delivered_children: '0', household_status: 'Not Started', multiple_wives: 'no', program_consent: 'yes', hotline_complaints_feedback: 'shared',
  },
});
const child = (h: House, name: string, gender: string, months: number, props: Record<string, string>) => ({
  id: h.id.replace('hh_', 'ch_'), type: 'child', parent: h.id, parentType: 'household',
  props: {
    case_name: name, child_full_name: name, childs_gender: gender, childs_age_in_months: String(months), childs_age_in_years: String(Math.floor(months / 12)), childs_dob: at(-Math.round(months * 30.44) - 3),
    child_reg_date: at(-h.since), age_eligible: 'yes', age_verification_source: 'clinic_card', household_father_full_name: h.father, household_mother_full_name: h.mother, household_total_children: '1',
    phone_number: h.phone, home_location: gps(h.gps), normalized_location: gps(h.gps), outcome_value: '0', ...props,
  },
});
/** A child in treatment: MUAC and weight at each weekly visit so far, oldest first. */
const treated = (visits: Array<{ daysAgo: number; muac: number; kg: number; empties?: number }>): Record<string, string> => {
  const last = visits[visits.length - 1], one = visits[0];
  const muacKey = (i: number) => (i === 0 ? 'muac_visit_1' : i === 1 ? 'muac_vist_2' : `muac_visit_${i + 1}`); // the app's own spelling
  return {
    outcome_value: 'enrolled', in_treatment: 'yes', initial_enrollment_decision: 'enrolled', enrolled_confirm: 'ok', sam_case: 'yes', chc_visit: 'no', appetite_result: 'pass',
    first_visit_date: at(-one.daysAgo), first_visit_screening: at(-one.daysAgo), last_time_screened: at(-one.daysAgo), visit_date: at(-last.daysAgo), next_visit_date: at(7 - last.daysAgo), days_before_next_visit: '7',
    visit_count: String(visits.length), first_visit_done: 'yes', screening_number: '1', initial_muac: one.muac.toFixed(1), muac_cm: last.muac.toFixed(1), muac_colour: 'Red', initial_weight: String(one.kg), weight_kg: String(last.kg),
    ...Object.fromEntries(visits.flatMap((v, i) => [[muacKey(i), v.muac.toFixed(1)], [`weight_visit_${i + 1}`, String(v.kg)]])),
    oedema_grade: 'none', enrollment_oedema_grade: 'none', rutf_calc: '14', rutf_sachets_dispensed: '14', empty_sachets: String(last.empties ?? ''), refer_on_screening: 'no', refer_on_visit_1: 'no', referral_phone_call: 'no', non_referral_phone_call: '',
    returned_from_referral_pending: '0', consecutive_missed_count: '0', consecutive_recovery_count: '0', missed_visit_count: '0', nurse_accompanying: 'no', caregiver_present: 'mother', status_since_last_visit: 'none', cough_present: 'no', next_activity: 'home_visit',
  };
};

/**
 * Zainab's weights here, not the live walkthrough's: the scale photo the presenter gets reads 8.00 kg, and the app refers
 * a child who gained under 105 g per kg since three visits earlier (8.0 needs 7.2 or less at visit 2).
 */
export const ZAINAB_KG = [7.0, 7.2, 7.5, 7.8];
const [zainab, musa] = HADIZA.families;
const house = (id: string, f: typeof zainab): House => ({ id, father: `${f.headFirst} ${f.headLast}`, mother: `${f.motherFirst} ${f.motherLast}`, phone: f.phone, gps: f.gps, since: f.registeredDaysAgo });
const hz = house('hh_zainab', zainab), hm = house('hh_musa', musa);
const hb: House = { id: 'hh_bilkisu', father: 'Yakubu Danladi', mother: 'Rabi Danladi', phone: '08055512034', gps: [10.3089, 9.8412], since: 0 };
const ha: House = { id: 'hh_amina', father: 'Bello Usman', mother: 'Amina Usman', phone: '08055548210', gps: [10.3148, 9.8475], since: 21 };
const hs: House = { id: 'hh_salisu', father: 'Lawal Adamu', mother: 'Maryam Adamu', phone: '08055577316', gps: [10.3061, 9.8398], since: 70 };

export const DELIVER_SEED = {
  user: { id: USER, username: 'hadiza' },
  cases: [
    { id: 'usercase_demo', type: 'commcare-user', props: { case_name: 'hadiza', hq_user_id: USER, rutf_stock_balance: '60', schedule_bot: 'yes', trigger_schedule_bot: 'yes', ...Object.fromEntries([1, 2, 3, 4, 5, 6].map((n) => [`module_${n}_done`, 'yes'])) } },
    household(hz), child(hz, zainab.child.name, zainab.child.gender, zainab.child.ageMonths, treated([zainab.child.enrol, ...zainab.child.followUps].map((v, i) => ({ ...v, kg: ZAINAB_KG[i] })))),
    household(hm), child(hm, musa.child.name, musa.child.gender, musa.child.ageMonths, treated([musa.child.enrol, ...musa.child.followUps])),
    // registered today, not screened yet
    household(hb), child(hb, 'Bilkisu Danladi', 'female', 11, {}),
    // sent to a facility at the last visit
    household(ha), child(ha, 'Umar Usman', 'male', 9, { ...treated([{ daysAgo: 21, muac: 11.3, kg: 6.8 }, { daysAgo: 14, muac: 11.2, kg: 6.8, empties: 13 }, { daysAgo: 7, muac: 10.8, kg: 6.4, empties: 8 }]), outcome_value: 'visit_referred', referral_phone_call: 'yes', returned_from_referral_pending: 'yes' }),
    // recovered: weekly check-in calls
    household(hs), child(hs, 'Salisu Adamu', 'male', 26, { ...treated([{ daysAgo: 70, muac: 11.4, kg: 8.7 }, { daysAgo: 14, muac: 12.7, kg: 10.1, empties: 14 }, { daysAgo: 7, muac: 12.7, kg: 10.3, empties: 14 }]), outcome_value: 'recovered', recovered_date: at(-7), next_activity: 'call', next_activity_display: '📞 Call today', next_call_date: at(0), consecutive_recovery_count: '2' }),
  ],
};
/** The app opens each module only once the one before is done; here all seven start open, so a presenter can go straight to any. */
export const LEARN_SEED = { user: { id: USER, username: 'hadiza' }, cases: [{ id: 'usercase_demo', type: 'commcare-user', props: { case_name: 'hadiza', hq_user_id: USER, ...Object.fromEntries([1, 2, 3, 4, 5, 6].map((n) => [`module_${n}_done`, 'yes'])) } }] };
