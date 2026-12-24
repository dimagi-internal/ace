/**
 * The pure half of scripts/rutf-demo (the Edesia RUTF live phone walkthrough):
 * which opportunities a reset may retire, the photo each question gets, the
 * per-reset phone, and the settled final assessment.
 */
import { existsSync } from 'node:fs';
import * as path from 'node:path';
import { describe, it, expect } from 'vitest';
import { CONNECT, HADIZA, LIVE_VISIT, PERSONAS, WEEKLY_SACHETS } from '../../scripts/rutf-demo/config.js';
import { photoFor, photosNeeded, resetPhone, settleAssessment, type AssessRow } from '../../scripts/rutf-demo/plan.js';
import { createName, isDemoOpportunity, isoDaysAgo } from '../../scripts/rutf-demo/setup.js';
import { CHANNEL_NAME, SEEDS, demoPlaybooks } from '../../scripts/rutf-demo/messaging.js';
import { repoPath } from '../helpers/repo';

const NOW = new Date('2026-12-20T04:30:00Z');
const PHOTOS = repoPath('scripts/edesia-demo/photos');

describe('rutf-demo opportunity matching', () => {
  it('retires only this demo’s opportunities in this program', () => {
    expect(isDemoOpportunity({ id: 'a', name: CONNECT.oppName, program_name: CONNECT.programName })).toBe(true);
    expect(isDemoOpportunity({ id: 'b', name: createName('20261220-0430'), program_name: CONNECT.programName })).toBe(true);
    expect(isDemoOpportunity({ id: 'c', name: CONNECT.oppName, program_name: 'Some other program' })).toBe(false);
    expect(isDemoOpportunity({ id: 'd', name: 'RUTF Bauchi live', program_name: CONNECT.programName })).toBe(false);
  });

  it('dates on the UTC calendar', () => {
    expect(isoDaysAgo(7, NOW)).toBe('2026-12-13');
    expect(isoDaysAgo(0, NOW)).toBe('2026-12-20');
  });
});

describe('rutf-demo photos', () => {
  it('matches each Visit Form photo question to the drawing of the number entered', () => {
    expect(photoFor('Take a photo of the MUAC', LIVE_VISIT)).toBe('rutf-live/muac-123.jpg');
    expect(photoFor('Weight photo', LIVE_VISIT)).toBe('rutf-live/scale-810.jpg');
    expect(photoFor('Photo of the empty sachets', LIVE_VISIT)).toBe('rutf-live/empty-14.jpg');
    expect(photoFor('Photo of the RUTF sachets in the home', LIVE_VISIT)).toBe(`rutf-live/full-${WEEKLY_SACHETS}.jpg`);
    expect(photoFor('Child name')).toBeNull();
  });

  it('has every photo the story needs on disk (make-photos.ts draws them)', () => {
    const need = photosNeeded(HADIZA.families, LIVE_VISIT);
    expect(need).toContain('rutf-live/muac-123.jpg');
    for (const p of need) expect(existsSync(path.join(PHOTOS, p)), p).toBe(true);
  });
});

describe('rutf-demo story', () => {
  it('leaves Hadiza below the 14-sachet alert once the live visit hands over a week of RUTF', () => {
    const received = (HADIZA.stock ?? []).reduce((n, s) => n + s.sachets, 0);
    const dispensings = HADIZA.families.reduce((n, f) => n + 1 + f.child.followUps.length, 0);
    const before = received - dispensings * WEEKLY_SACHETS;
    expect(before).toBeGreaterThanOrEqual(14); // menus open before the visit
    expect(before - WEEKLY_SACHETS).toBeLessThan(14); // the alert shows after it
  });

  it('seeds only personas that exist, with playbooks that exist', () => {
    const keys = new Set(PERSONAS.map((p) => p.key));
    const books = new Set(demoPlaybooks().map((b) => b.key));
    for (const s of SEEDS) {
      expect(keys.has(s.workerKey), s.workerKey).toBe(true);
      expect(books.has(s.playbook), s.playbook).toBe(true);
    }
    expect(CHANNEL_NAME).toBe('Community RUTF Treatment');
  });
});

describe('resetPhone', () => {
  it('keeps 11 digits and ends in the reset’s DDHHMM', () => {
    const p = resetPhone('08031234567', NOW);
    expect(p).toHaveLength(11);
    expect(p).toBe('08031200430');
  });
});

describe('settleAssessment', () => {
  const key: AssessRow[] = [
    { question_id: 'q1', question_text: 'What is SAM?', answer: 'MUAC < 11.5 cm', answer_status: '1' },
    { question_id: 'q1', question_text: 'What is SAM?', answer: 'MUAC > 13 cm', answer_status: '0' },
    { question_id: 'q2', question_text: 'Sachets a day?', answer: '2', answer_status: '1' },
  ];
  const xml = `<data><question2><selected_question_id>q1</selected_question_id><question1>MUAC &gt; 13 cm</question1><generate_answer>0</generate_answer></question2>`
    + `<question2><selected_question_id>q2</selected_question_id><question1/><generate_answer/></question2>`
    + `<generate_total_answers>0</generate_total_answers><score>0</score><pass_status>fail</pass_status>`
    + `<n1:assessment><n1:user_score>0</n1:user_score></n1:assessment></data>`;

  it('answers every drawn question right and scores it 100, namespace prefix included', () => {
    const r = settleAssessment(xml, key);
    expect(r.questions).toBe(2);
    expect(r.xml).toContain('<question1>MUAC &lt; 11.5 cm</question1>');
    expect(r.xml).toContain('<question1>2</question1>');
    expect(r.xml).not.toContain('<generate_answer>0</generate_answer>');
    expect(r.xml).toContain('<generate_total_answers>2</generate_total_answers>');
    expect(r.xml).toContain('<pass_status>pass</pass_status>');
    expect(r.xml).toContain('<n1:user_score>100</n1:user_score>');
  });

  it('refuses a drawn question the key cannot answer', () => {
    expect(() => settleAssessment(xml.replace('q2', 'q9'), key)).toThrow(/q9/);
  });
});

describe('sachetsShown', () => {
  it('answers the dispensing question with the count the form shows', async () => {
    const { sachetsShown } = await import('../../scripts/rutf-demo/plan.js');
    expect(sachetsShown({ ix: '1', type: 'int', label: '📦 **Give *13* RUTF sachets now**' })).toBe(13);
    expect(sachetsShown({ ix: '1', type: 'int', label: 'How many sachets?' })).toBe(14);
  });
});

describe('relaxDistanceGate', () => {
  it('widens only the home-distance message from 20 m to 20,000 km', async () => {
    const { relaxDistanceGate } = await import('../../scripts/rutf-demo/setup.js');
    const xml = '<bind nodeset="/data/gps_block/lbl_msg_distance_btw_child" constraint="1 = 2" relevant="/data/gps_block/distance_btw_hh_child &gt; 20"/><bind relevant="/data/x &gt; 20"/>';
    const out = relaxDistanceGate(xml);
    expect(out).toContain('distance_btw_hh_child &gt; 20000000"');
    expect(out).toContain('/data/x &gt; 20"');
    expect(relaxDistanceGate(out)).toBe(out);
  });
});
