import { describe, expect, it } from 'vitest';
import { CONTEXT, PERSONAS, SEEDS, WORKER_TOOLS, demoPlaybooks } from '../../scripts/senegal-smc-demo/content.js';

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

  it('keeps openings within labs\' 2,000-character limit', () => {
    for (const { playbook } of demoPlaybooks()) {
      if (playbook.opening) expect(String(playbook.opening).length).toBeLessThanOrEqual(2000);
    }
  });
});
