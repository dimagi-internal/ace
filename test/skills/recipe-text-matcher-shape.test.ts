/**
 * Rail for ace#3333 and ace#3350 — generated Maestro `text:` matchers that
 * fail on a healthy screen because the device renders more than the label.
 *
 * Maestro's `text:` is a FULL-match regex (`maestroTextMatches` mirrors
 * `maestro.Filters.textMatches`), so:
 *  - ace#3333 (smallholder-seasonal/20261028-1636): the Learn assessment title
 *    rendered `"Question 1 of 30 "` and `assertVisible "Question 1 of 30"`
 *    failed; `"Question 1 of 30\\s*"` passed.
 *  - ace#3350 (connect-fi/20261030-0315): the Phone option rendered `SIM registered to own ID number (star
 *    197 hash)` and the bare-label matcher died; `"<label>.*"` passed.
 *
 * Inputs come from `test/fixtures/recipe-matchers/`, transcribed from the
 * failure dumps recorded in the two issues.
 *
 * The #3333 half is prose-only (the trailing space lives in the rendered node,
 * not in anything the probe is given), so the skill rule is pinned here. The
 * #3350 half is also enforced by `recipe-sanity-probe`'s
 * `option-matcher-misses-label-suffix`.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  probeRecipeSanity,
  maestroTextMatches,
  type NovaAppSlice,
} from '../../mcp/mobile/recipe-sanity-probe.js';

const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
const skill = read('../../skills/app-test-cases/SKILL.md');
const fixture = JSON.parse(
  read('../fixtures/recipe-matchers/device-rendered-labels-3333-3350.json'),
) as {
  ace_3333_learn_title: { rendered_text: string; failed_matcher: string; passing_matcher: string };
  ace_3350_phone_screen: {
    rendered_options: string[];
    failed_matcher: string;
    passing_matcher: string;
  };
};
const title = fixture.ace_3333_learn_title;
const phone = fixture.ace_3350_phone_screen;

describe('the recorded device evidence (sanity on the fixture)', () => {
  it('#3333: the bare title fails and the \\s* form passes against the rendered node', () => {
    expect(maestroTextMatches(title.failed_matcher, title.rendered_text)).toBe(false);
    expect(maestroTextMatches(title.passing_matcher, title.rendered_text)).toBe(true);
  });

  it('#3350: the bare option fails and the .* form passes against the rendered option', () => {
    const [sim] = phone.rendered_options;
    expect(maestroTextMatches(phone.failed_matcher, sim)).toBe(false);
    expect(maestroTextMatches(phone.passing_matcher, sim)).toBe(true);
  });
});

describe('app-test-cases states the text-matcher shape (ace#3333, ace#3350)', () => {
  const section = (() => {
    const start = skill.indexOf('**Text-matcher shape — MANDATORY');
    expect(start, 'the § Text-matcher shape rule was removed or renamed').toBeGreaterThan(-1);
    return skill.slice(start, skill.indexOf('**Leading (and interior) display/label screens', start));
  })();

  it('titles and question labels get a trailing \\s*', () => {
    expect(section).toContain('trailing `\\s*`');
    expect(section).toContain('"Question 1 of 30\\\\s*"');
  });

  it('option matchers are a prefix match with metacharacters escaped', () => {
    expect(section).toContain('`"<label>.*"`');
    expect(section).toMatch(/regex\s+metacharacter/);
    expect(section).toContain('SIBLING option');
  });

  it('the canonical answer-tap example uses the prefix form', () => {
    expect(skill).toContain('text: "Public hospital.*"');
    expect(skill).not.toMatch(/text: "Public hospital"\s+#/);
  });
});

describe('recipe-sanity-probe: option-matcher-misses-label-suffix (ace#3350)', () => {
  const app: NovaAppSlice = {
    app_id: 'deliver',
    modules: [
      {
        module_name: 'Adult Enrollment',
        forms: [
          {
            form_name: 'Phone',
            fields: [
              {
                id: 'sim_owner',
                kind: 'single_select',
                label: 'SIM ownership',
                options: phone.rendered_options.map((label) => ({ label })),
              },
            ],
          },
        ],
      },
    ],
  };
  const recipeFor = (matcher: string) => ({
    name: 'journey-deliver.yaml',
    text:
      'appId: org.commcare.dalvik\n---\n' +
      `- scrollUntilVisible:\n    element:\n      text: "${matcher}"\n    direction: DOWN\n` +
      `- tapOn:\n    text: "${matcher}"\n`,
  });
  const run = (matcher: string, novaApps: NovaAppSlice[] = [app]) =>
    probeRecipeSanity({
      recipes: [recipeFor(matcher)],
      novaApps,
      connectOpp: { display_name: 'connect-fi' },
    }).failures.filter((f) => f.class === 'option-matcher-misses-label-suffix');

  it('flags the live repro: the bare label without its rendered suffix', () => {
    const hits = run(phone.failed_matcher);
    expect(hits.length).toBe(2); // the scroll and the tap
    expect(hits[0].detail).toContain(phone.rendered_options[0]);
    expect(hits[0].remediation).toContain(`"${phone.failed_matcher}.*"`);
  });

  it('does NOT flag the in-run fix (prefix match)', () => {
    expect(run(phone.passing_matcher)).toEqual([]);
  });

  it('does NOT flag a full escaped label', () => {
    expect(run('SIM registered to own ID number .star 197 hash.')).toEqual([]);
  });

  it('does NOT flag an exact sibling option or the question label', () => {
    expect(run('Cannot check')).toEqual([]);
    expect(run('SIM ownership')).toEqual([]);
  });

  it('does NOT read an inputText value as a matcher', () => {
    const v = probeRecipeSanity({
      recipes: [
        {
          name: 'journey-deliver.yaml',
          text: `appId: x\n---\n- eraseText\n- inputText:\n    text: "${phone.failed_matcher}"\n`,
        },
      ],
      novaApps: [app],
      connectOpp: { display_name: 'connect-fi' },
    });
    expect(v.failures.filter((f) => f.class === 'option-matcher-misses-label-suffix')).toEqual([]);
  });

  it('negative control: inert when no options are supplied', () => {
    const bare: NovaAppSlice = {
      app_id: 'deliver',
      modules: [{ module_name: 'Adult Enrollment', forms: [{ form_name: 'Phone' }] }],
    };
    expect(run(phone.failed_matcher, [bare])).toEqual([]);
  });
});
