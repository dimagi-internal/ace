import { describe, expect, it } from 'vitest';
import { parse as parseYaml } from 'yaml';
import { readRepo, readSkill } from '../helpers/repo';

/**
 * canopy refuses a demo story post that names no workspace. A post made from this
 * repo (`DDD_DIR` = `.canopy/ddd`, or cwd = the checkout) reads it from
 * `.canopy/ddd/config.yaml`. It must be the workspace ACE's other DDD writes use.
 */
describe('the repo names the workspace its demo stories are posted into', () => {
  const repoConfig = parseYaml(readRepo('.canopy/ddd/config.yaml')) as { workspace?: unknown };
  const expected = (JSON.parse(readRepo('config/canopy-web.json')) as { ddd_workspace: string }).ddd_workspace;

  it('.canopy/ddd/config.yaml workspace = config/canopy-web.json ddd_workspace', () => {
    expect(expected).toMatch(/^[a-z0-9][a-z0-9_-]*$/);
    expect(repoConfig.workspace).toBe(expected);
  });

  // The command runs from canopy's folder, where this repo's config.yaml is not found.
  it('the demo-narrative skill posts through the wrapper that names the workspace', () => {
    const step = readSkill('demo-narrative').split('4b. **')[1].split('\n5. **')[0];
    expect(step).toMatch(/bin\/ace-canopy-web"? --workspace <ws> -- uv run python -m scripts\.ddd\.narrative post/);
  });
});
