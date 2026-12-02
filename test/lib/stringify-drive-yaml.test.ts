import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';
import { stringifyDriveYaml } from '../../lib/yaml-ambiguous-scalars.js';
import { renderShowsAddendumYaml } from '../../lib/shows-addendum.js';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

describe('stringifyDriveYaml — the one producer for Drive YAML (ace#2296)', () => {
  it('quotes YAML-1.1 booleans-in-disguise so PyYAML reads the same string', () => {
    const text = stringifyDriveYaml({ question_value: 'yes', flag: 'off' });
    expect(text).toMatch(/question_value: "yes"/);
    expect(text).toMatch(/flag: "off"/);
    expect(YAML.parse(text)).toEqual({ question_value: 'yes', flag: 'off' });
  });

  it('does not fold long prose and emits no aliases', () => {
    const shared = { a: 1 };
    const long = 'word '.repeat(60).trim();
    const text = stringifyDriveYaml({ long, x: shared, y: shared });
    expect(text).toContain(`long: ${long}`);
    expect(text).not.toMatch(/[&*]a\d/);
  });

  it('shows-addendum writes through it (it used to write bare `yes`)', () => {
    const text = renderShowsAddendumYaml({
      shows: [{ file_id: 'f1', shows: 'yes' }],
    });
    expect(text).toMatch(/"yes"/);
  });

  it('no Drive-YAML writer in lib/ or the gdrive server re-spells the options inline', () => {
    for (const rel of [
      'lib/decisions-schema.ts',
      'lib/decisions-write.ts',
      'lib/shows-addendum.ts',
      'mcp/google-drive-server.ts',
    ]) {
      const src = fs.readFileSync(path.join(REPO, rel), 'utf8');
      expect(src, rel).toContain('stringifyDriveYaml(');
      expect(src, rel).not.toMatch(/\.stringify\([^)]*version:\s*'1\.1'/);
    }
  });
});
