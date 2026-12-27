import fs from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

// The capture script copies a plan's fields into frame.yaml / simulation.yaml one by one.
// A field it doesn't copy silently never reaches ace-web: rebuilding CON-597 lost every
// panel's `source` and the simulation's `banner` that way.
const SRC = fs.readFileSync(path.join(__dirname, '../../scripts/simulation-capture.ts'), 'utf8');

describe('simulation-capture passes the reader-facing fields through', () => {
  it.each(['source: p.source', 'banner: plan.banner', 'provenance_note: p.provenance_note', 'snapshot', 'ran_for_real: frame.ran_for_real', 'manage_links: frame.manage_links', 'gallery', 'later_state: p.later_state', 'figures_from: assertFiguresFrom(p.figures_from'])('%s', (field) => {
    expect(SRC).toContain(field);
  });
});
