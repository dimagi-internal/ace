import { describe, expect, it } from 'vitest';

import { runPool } from '../../lib/run-pool.js';

describe('runPool', () => {
  it('runs every item, never more than the limit at once', async () => {
    let now = 0, most = 0;
    const done: number[] = [];
    await runPool([1, 2, 3, 4, 5], 2, async (n) => {
      most = Math.max(most, ++now);
      await new Promise((r) => setTimeout(r, 5));
      now--;
      done.push(n);
    });
    expect(done.sort()).toEqual([1, 2, 3, 4, 5]);
    expect(most).toBe(2);
  });
  it('finishes the rest when some fail, then names every failure', async () => {
    const done: number[] = [];
    await expect(runPool([1, 2, 3, 4], 2, async (n) => {
      if (n % 2) throw new Error(`step ${n} refused`);
      done.push(n);
    })).rejects.toThrow('step 1 refused\nstep 3 refused');
    expect(done).toEqual([2, 4]);
  });
});
