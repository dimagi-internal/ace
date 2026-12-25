import { describe, expect, it } from 'vitest';

import { keepRuns, linkedRuns } from '../../lib/simulation-kept.js';

const run = (id: number, rest = '&program_id=9') => `https://labs.connect.dimagi.com/labs/workflow/5/run/?run_id=${id}${rest}`;

describe('saved runs a simulation links to', () => {
  it('finds each once, in YAML and in HTML', () => {
    const text = `url: ${run(1)}\n<a href="${run(2, '&amp;opportunity_id=7')}">x</a> <a href="${run(1, '&amp;program_id=9')}">y</a> ${run(3, '')}`;
    expect(linkedRuns(text)).toEqual({
      runs: [
        { run_id: 1, scope: { program_id: 9 } },
        { run_id: 2, scope: { opportunity_id: 7 } },
      ],
      unscoped: [3],
    });
  });

  it('marks them by programme, and reports a run that is gone', async () => {
    const calls: unknown[] = [];
    const r = await keepRuns(`${run(1)} ${run(2)}`, 'Deck', 'https://example.org/d', async (tool, args) => {
      calls.push([tool, args]);
      return { kept: [1], not_found: [2] };
    });
    expect(calls).toEqual([['workflow_run_keep', { program_id: 9, run_ids: [1, 2], used_by: 'Deck', url: 'https://example.org/d' }]]);
    expect(r).toEqual({ kept: [1], gone: [2] });
  });

  it('says what it could not mark, without failing a finished publish', async () => {
    const r = await keepRuns(`${run(1)} ${run(3, '')}`, 'Deck', undefined, async () => {
      throw new Error('labs HTTP 500');
    });
    expect(r.kept).toEqual([]);
    expect(r.not_kept).toContain('run 3');
    expect(r.not_kept).toContain('labs HTTP 500');
  });
});
