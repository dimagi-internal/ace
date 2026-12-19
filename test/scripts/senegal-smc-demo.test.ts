import { describe, expect, it } from 'vitest';
import { CONTEXT, LIVE_QUESTIONS, PERSONAS, SEEDS, WORKER_TOOLS, demoPlaybooks } from '../../scripts/senegal-smc-demo/content.js';

describe('senegal-smc-demo content', () => {
  it('keeps the program context within labs\' 4,096-character limit (playbooks.py context.program)', () => {
    expect(CONTEXT.length).toBeLessThanOrEqual(4096);
  });

  it('grants every agent playbook the memory tools', () => {
    for (const { playbook } of demoPlaybooks()) {
      expect(playbook.tools).toEqual(WORKER_TOOLS);
      expect(WORKER_TOOLS).toEqual(expect.arrayContaining(['worker_fact_record', 'worker_history_search']));
    }
  });

  it('seeds only outbound playbooks for known personas (an inbound-first thread has no channel yet)', () => {
    const outbound = new Set(demoPlaybooks().filter((p) => p.playbook.direction === 'outbound').map((p) => p.key));
    for (const s of SEEDS) {
      expect(outbound.has(s.playbook)).toBe(true);
      expect(PERSONAS.some((p) => p.key === s.workerKey)).toBe(true);
    }
  });

  it('prep re-sends exactly the conversation the live memory question asks about', () => {
    // The coach reads only the last 3 conversation summaries (labs canopy_bridge/brief.py), and
    // PersonalID deletes messages after 7 days: prep must keep the refusal story among them, and
    // stay small (every extra seed pushes it along).
    const prep = SEEDS.filter((s) => s.prep);
    expect(prep).toHaveLength(1);
    expect(prep[0].workerKey).toBe('awa');
    expect(prep[0].reply).toMatch(/refused/);
    expect(LIVE_QUESTIONS.memory).toMatch(/refused/);
  });

  it('keeps openings within labs\' 2,000-character limit', () => {
    for (const { playbook } of demoPlaybooks()) {
      if (playbook.opening) expect(String(playbook.opening).length).toBeLessThanOrEqual(2000);
    }
  });
});
